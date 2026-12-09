import {
  type ActorTx,
  createRecord,
  type RecordFields,
  updateRecord,
  withActor,
} from "@hum/db";
import { labourAccess } from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { actAs, type HeldRoles, heldList } from "./access.ts";
import {
  BACKGROUND_EXPORT_ABOVE,
  EXPORT_LIFE_MS,
  STALE_EXPORT_MS,
} from "./audit.ts";
import {
  parseCostPeriod,
  timeSheetCsv,
  timeSheetExporter,
  timeSheetRows,
} from "./labour.ts";

export type TimeSheetExportState =
  | "counting"
  | "preparing"
  | "empty"
  | "ready"
  | "failed"
  | "expired";

const ACTIVE: readonly TimeSheetExportState[] = ["counting", "preparing"];

export type TimeSheetExportPeople = "everyone" | string[];

export interface TimeSheetPress {
  pressId: string;
  from: string;
  to: string;
  people: TimeSheetExportPeople;
}

export interface TimeSheetExportRecord {
  pressId: string;
  /** Rises with every change to the person's record; compare as a BigInt. */
  version: string;
  state: TimeSheetExportState;
  count: number | null;
  startedAt: string;
  finishedAt: string | null;
  from: string;
  to: string;
  people: TimeSheetExportPeople;
}

export type TimeSheetExportError =
  | { error: "not_found" }
  | { error: "role_refused" }
  | { error: "press_reused" }
  | { error: "expired" };

export interface TimeSheetPressAnswer {
  decision: "accepted" | "refused";
  record: TimeSheetExportRecord | null;
}

export interface TimeSheetExportService {
  press(
    personId: string,
    siteId: string,
    press: TimeSheetPress,
  ): Promise<TimeSheetPressAnswer | TimeSheetExportError>;
  latest(
    personId: string,
    siteId: string,
  ): Promise<{ record: TimeSheetExportRecord | null } | TimeSheetExportError>;
  download(
    personId: string,
    siteId: string,
    pressId: string,
  ): Promise<{ csv: string; from: string; to: string } | TimeSheetExportError>;
  /** Fails exports no process finished in time and clears expired files. */
  sweep(): Promise<void>;
  /** Resolves when no export runs in this process (tests). */
  idle(): Promise<void>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A press from the request body, people sorted and deduplicated, or null. */
export function parseTimeSheetPress(body: unknown): TimeSheetPress | null {
  if (typeof body !== "object" || body === null) return null;
  const { pressId, from, to, people } = body as Record<string, unknown>;
  if (typeof pressId !== "string" || !UUID.test(pressId)) return null;
  const period = parseCostPeriod({ from, to });
  if (!period) return null;
  if (people === "everyone")
    return { pressId: pressId.toLowerCase(), ...period, people };
  if (
    !Array.isArray(people) ||
    people.length === 0 ||
    !people.every((p) => typeof p === "string" && UUID.test(p))
  )
    return null;
  return {
    pressId: pressId.toLowerCase(),
    ...period,
    people: [...new Set(people.map((p: string) => p.toLowerCase()))].sort(),
  };
}

interface Job {
  id: string;
  pressId: string;
  personId: string;
  siteId: string;
  from: string;
  to: string;
  people: string[] | null;
  withNoRate: boolean;
}

interface RecordRow {
  press_id: string;
  version: string;
  state: TimeSheetExportState;
  entry_count: number | null;
  created_at: Date;
  finished_at: Date | null;
  period_from: string;
  period_to: string;
  people: string[] | null;
}

const noRate = (held: HeldRoles) =>
  labourAccess({ roles: heldList(held) }, false).no_rate;

async function latestRecord(
  db: PoolClient,
  personId: string,
  siteId: string,
): Promise<TimeSheetExportRecord | null> {
  const res = await db.query<RecordRow>(
    `SELECT press_id::text, sync_seq::text AS version, state, entry_count,
            created_at, finished_at, period_from::text, period_to::text, people::text[]
     FROM time_sheet_export
     WHERE person_id = $1 AND site_id = $2 AND decision = 'accepted'
     ORDER BY admitted DESC LIMIT 1`,
    [personId, siteId],
  );
  const row = res.rows[0];
  if (!row) return null;
  return {
    pressId: row.press_id,
    version: row.version,
    state: row.state,
    count: row.entry_count,
    startedAt: row.created_at.toISOString(),
    finishedAt: row.finished_at?.toISOString() ?? null,
    from: row.period_from,
    to: row.period_to,
    people: row.people ?? "everyone",
  };
}

const samePeople = (stored: string[] | null, asked: TimeSheetExportPeople) =>
  asked === "everyone"
    ? stored === null
    : stored !== null &&
      stored.length === asked.length &&
      stored.every((p, i) => p === asked[i]);

export function createTimeSheetExports({
  pool,
  preparingAbove = BACKGROUND_EXPORT_ABOVE,
  staleAfterMs = STALE_EXPORT_MS,
  lifeMs = EXPORT_LIFE_MS,
  now = Date.now,
  schedule = (job) => setImmediate(job),
  step,
}: {
  pool: Pool;
  /** Above this many rows the record shows Preparing before Ready. */
  preparingAbove?: number;
  staleAfterMs?: number;
  lifeMs?: number;
  now?: () => number;
  /** Runs a job after the press commits; a throw fails the export. */
  schedule?: (job: () => void) => void;
  /** Tests: held or thrown at `count` (Counting) and `render` (Preparing). */
  step?: (at: "count" | "render", pressId: string) => Promise<void>;
}): TimeSheetExportService {
  const running = new Set<Promise<void>>();

  /**
   * One transaction holding the person's export lock, then their person
   * row shared, so admission, every state change and a role change are
   * judged one at a time. Stale and expired exports settle first.
   */
  function withSettledExports<T>(
    personId: string,
    fn: (tx: ActorTx) => Promise<T>,
  ): Promise<T> {
    return withActor(pool, personId, async (tx) => {
      await tx.client.query(
        "SELECT pg_advisory_xact_lock(hashtextextended('time-sheet-export:' || $1, 0))",
        [personId],
      );
      await tx.client.query("SELECT 1 FROM person WHERE id = $1 FOR SHARE", [
        personId,
      ]);
      await tx.client.query(
        `UPDATE time_sheet_export SET state = 'failed', finished_at = $3
         WHERE person_id = $1 AND state IN ('counting', 'preparing') AND updated_at < $2`,
        [personId, new Date(now() - staleAfterMs), new Date(now())],
      );
      await tx.client.query(
        `UPDATE time_sheet_export SET state = 'expired', content = NULL
         WHERE person_id = $1 AND state = 'ready' AND expires_at <= $2`,
        [personId, new Date(now())],
      );
      return fn(tx);
    });
  }

  function transitionOrFail(
    job: Job,
    from: readonly TimeSheetExportState[],
    changes: { state: TimeSheetExportState } & Record<string, unknown>,
  ): Promise<boolean> {
    return withSettledExports(job.personId, async (tx) => {
      const open = await tx.client.query(
        "SELECT 1 FROM time_sheet_export WHERE id = $1 AND state = ANY ($2) FOR UPDATE",
        [job.id, from],
      );
      if (!open.rowCount) return false;
      const found = await timeSheetExporter(
        tx.client,
        job.personId,
        job.siteId,
      );
      const allowed =
        !("error" in found) && noRate(found.held) === job.withNoRate;
      const next = allowed ? changes : { state: "failed" as const };
      await updateRecord(tx, "time_sheet_export", job.id, {
        ...next,
        ...(next.state === "preparing" ? {} : { finished_at: new Date(now()) }),
      });
      return next.state !== "failed";
    });
  }

  async function prepare(job: Job): Promise<void> {
    try {
      await step?.("count", job.pressId);
      const found = await timeSheetExporter(pool, job.personId, job.siteId);
      if ("error" in found) {
        await transitionOrFail(job, ACTIVE, { state: "failed" });
        return;
      }
      const rows = await timeSheetRows(
        pool,
        job.siteId,
        found.site,
        found.held,
        job,
        job.people,
      );
      if (rows.length === 0) {
        await transitionOrFail(job, ["counting"], {
          state: "empty",
          entry_count: 0,
        });
        return;
      }
      if (rows.length > preparingAbove) {
        const moved = await transitionOrFail(job, ["counting"], {
          state: "preparing",
          entry_count: rows.length,
        });
        if (!moved) return;
        await step?.("render", job.pressId);
      }
      await transitionOrFail(job, ACTIVE, {
        state: "ready",
        entry_count: rows.length,
        expires_at: new Date(now() + lifeMs),
        content: timeSheetCsv(found.site, found.held, rows),
      });
    } catch (err) {
      console.error("time sheet export failed:", err);
      await transitionOrFail(job, ACTIVE, { state: "failed" }).catch((e) =>
        console.error("could not fail time sheet export:", e),
      );
    }
  }

  function start(job: Job): void {
    const work = new Promise<void>((resolve) => schedule(resolve))
      .then(
        () => prepare(job),
        async (err) => {
          console.error("could not start time sheet export:", err);
          await transitionOrFail(job, ACTIVE, { state: "failed" });
        },
      )
      .catch((err) => console.error("time sheet export failed:", err))
      .finally(() => running.delete(work));
    running.add(work);
  }

  return {
    async press(personId, siteId, press) {
      const answer = await withSettledExports(personId, async (tx) => {
        const found = await timeSheetExporter(tx.client, personId, siteId);
        if ("error" in found) return found;
        const earlier = await tx.client.query<{
          site_id: string;
          period_from: string;
          period_to: string;
          people: string[] | null;
          decision: "accepted" | "refused";
        }>(
          `SELECT site_id::text, period_from::text, period_to::text, people::text[], decision
           FROM time_sheet_export WHERE person_id = $1 AND press_id = $2`,
          [personId, press.pressId],
        );
        const seen = earlier.rows[0];
        if (seen) {
          const same =
            seen.site_id === siteId &&
            seen.period_from === press.from &&
            seen.period_to === press.to &&
            samePeople(seen.people, press.people);
          if (!same) return { error: "press_reused" } as const;
          return {
            decision: seen.decision,
            record: await latestRecord(tx.client, personId, siteId),
            job: null,
          };
        }
        const active = await tx.client.query(
          "SELECT 1 FROM time_sheet_export WHERE person_id = $1 AND state = ANY ($2)",
          [personId, ACTIVE],
        );
        const decision: TimeSheetPressAnswer["decision"] = active.rowCount
          ? "refused"
          : "accepted";
        const people = press.people === "everyone" ? null : press.people;
        const withNoRate = noRate(found.held);
        await actAs(tx, found.held, "seeLabourCost");
        const made = await createRecord<RecordFields>(tx, "time_sheet_export", {
          site_id: siteId,
          person_id: personId,
          press_id: press.pressId,
          period_from: press.from,
          period_to: press.to,
          people,
          decision,
          state: decision === "accepted" ? "counting" : null,
          with_no_rate: withNoRate,
        });
        return {
          decision,
          record: await latestRecord(tx.client, personId, siteId),
          job:
            decision === "accepted"
              ? {
                  id: made.id,
                  pressId: press.pressId,
                  personId,
                  siteId,
                  from: press.from,
                  to: press.to,
                  people,
                  withNoRate,
                }
              : null,
        };
      });
      if ("error" in answer) return answer;
      if (answer.job) start(answer.job);
      return { decision: answer.decision, record: answer.record };
    },

    latest(personId, siteId) {
      return withSettledExports(personId, async (tx) => {
        const found = await timeSheetExporter(tx.client, personId, siteId);
        if ("error" in found) return found;
        return { record: await latestRecord(tx.client, personId, siteId) };
      });
    },

    download(personId, siteId, pressId) {
      return withSettledExports(personId, async (tx) => {
        const found = await timeSheetExporter(tx.client, personId, siteId);
        if ("error" in found) return found;
        const res = await tx.client.query<{
          press_id: string;
          state: TimeSheetExportState;
          with_no_rate: boolean;
          content: string | null;
          period_from: string;
          period_to: string;
        }>(
          `SELECT press_id::text, state, with_no_rate, content,
                  period_from::text, period_to::text
           FROM time_sheet_export
           WHERE person_id = $1 AND site_id = $2 AND decision = 'accepted'
           ORDER BY admitted DESC LIMIT 1`,
          [personId, siteId],
        );
        const row = res.rows[0];
        if (row?.press_id !== pressId) return { error: "not_found" } as const;
        if (row.with_no_rate !== noRate(found.held))
          return { error: "role_refused" } as const;
        if (row.state === "expired") return { error: "expired" } as const;
        if (row.state !== "ready" || row.content === null)
          return { error: "not_found" } as const;
        return { csv: row.content, from: row.period_from, to: row.period_to };
      });
    },

    async sweep() {
      const due = await pool.query<{ person_id: string }>(
        `SELECT DISTINCT person_id::text FROM time_sheet_export
         WHERE (state IN ('counting', 'preparing') AND updated_at < $1)
            OR (state = 'ready' AND expires_at <= $2)`,
        [new Date(now() - staleAfterMs), new Date(now())],
      );
      for (const { person_id } of due.rows)
        await withSettledExports(person_id, async () => {});
    },

    async idle() {
      while (running.size > 0) await Promise.all([...running]);
    },
  };
}
