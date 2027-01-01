import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { ActorTx } from "@hum/db";
import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/server";
import {
  type Alternative,
  type AlternativeFact,
  type AlternativeGap,
  type AlternativePart,
  type AlternativePlacement,
  type AlternativesInput,
  type AssetState,
  addDays,
  alternativeFacts,
  isClock,
  isDay,
  type OpeningProblem,
  type OtherWork,
  readinessCheckLabels,
  readinessWithPartsStock,
  readyAlternatives,
  type ScheduleOpening,
  type TitleBy,
  type WorkOrder,
  weekDaysOf,
  weekStartOf,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { mayDo, rolesAt, siteVisibleTo } from "./access.ts";
import { withTitleBy } from "./agent-fields.ts";
import { lockPartReservations } from "./part-reservation-store.ts";
import { crewsOf, peopleOf, plannedWorkAt, shiftsOf } from "./schedule.ts";
import { readApprovals } from "./work-order-approvals.ts";
import { workOrdersAt } from "./work-orders.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The most ready jobs, and near matches, one answer names. The totals count them all. */
const MOST = 20;

/** What a confirmation found different from what the planner looked at. */
export type AlternativeChange = "opening" | AlternativeFact | "job";

export interface AlternativesRow {
  work_order: TitleBy &
    Pick<
      WorkOrder,
      | "id"
      | "code"
      | "title"
      | "status"
      | "priority"
      | "work_type"
      | "asset_id"
      | "location_id"
      | "estimated_hours"
      | "planned_headcount"
      | "finish_by"
      | "version"
    >;
  /** Where confirming puts it. Send it back as it is, with the token. */
  placement: AlternativePlacement;
  missing: AlternativeGap[];
  /** Only on a ready job. It stands while everything it was judged on does. */
  review_token?: string;
}

export interface AlternativesAnswer {
  opening: ScheduleOpening & {
    starts_at: string;
    ends_at: string;
    /** When a job could start: the next whole minute once the opening has begun. */
    available_from: string;
    /** From then to the end. */
    available_hours: number;
  };
  ready: AlternativesRow[];
  ready_total: number;
  near: AlternativesRow[];
  near_total: number;
  /** The jobs and people the missing checks name. */
  work_orders: (TitleBy &
    Pick<WorkOrder, "id" | "code" | "title" | "status">)[];
  people: { id: string; name: string }[];
}

type OpeningInvalid = { error: "opening_invalid"; reason: OpeningProblem };

/** An opening's length: up to a day, in hundredths of an hour as estimates are. */
export function isOpeningHours(hours: unknown): hours is number {
  return (
    typeof hours === "number" &&
    hours > 0 &&
    hours <= 24 &&
    Math.abs(hours * 100 - Math.round(hours * 100)) < 1e-6
  );
}

/** The opening a request asks about, or null when it names none in this week. */
export function readOpening(
  query: Record<string, string | undefined>,
  weekStart: string,
): ScheduleOpening | null {
  const { day, shift_id, start_time, crew_id, lead_id } = query;
  const hours = Number(query.hours);
  const ids = [shift_id, crew_id, lead_id].filter((id) => id !== undefined);
  if (
    !isDay(day) ||
    !weekDaysOf(weekStart).includes(day) ||
    !shift_id ||
    !isClock(start_time) ||
    !isOpeningHours(hours) ||
    (!crew_id && !lead_id) ||
    !ids.every((id) => UUID.test(id))
  )
    return null;
  return {
    day,
    shift_id: shift_id.toLowerCase(),
    start_time,
    hours,
    crew_id: crew_id?.toLowerCase() ?? null,
    lead_id: lead_id?.toLowerCase() ?? null,
  };
}

/** Work from the days around an opening can run into it, as `timeConflictsAt` reads it. */
const around = (day: string) => [addDays(day, -7), addDays(day, 1)] as const;

const WAITING = ["requested", "approved", "planned", "scheduled"] as const;

async function inputAt(
  db: PoolClient,
  person: string,
  site: string,
  opening: ScheduleOpening,
  now: number,
  only?: string,
): Promise<AlternativesInput> {
  const found = await workOrdersAt(
    db,
    site,
    only ? { ids: [only] } : { statuses: WAITING },
  );
  const ids = found.map((o) => o.id);
  const kits = await db.query<{ id: string; met: boolean | null }>(
    `SELECT id, parts_kitted_stock_met AS met FROM work_order
     WHERE id = ANY ($1::uuid[])`,
    [ids],
  );
  const kitMet = new Map(kits.rows.map((kit) => [kit.id, kit.met]));
  const approved = await readApprovals(
    db,
    found,
    await rolesAt(db, person, site),
  );
  // Parts a job needs count here even when nobody put the kit check on it.
  const orders = approved.map((o) => ({
    ...o,
    readiness: readinessWithPartsStock(o.readiness, kitMet.get(o.id), true),
  }));
  const planned = await plannedWorkAt(db, site, ...around(opening.day));
  const started = await db.query<OtherWork>(
    `SELECT id, status, lead_id, assignee_ids, crew_id, planned_headcount,
            scheduled_day::text AS scheduled_day, scheduled_shift_id,
            scheduled_start_time, estimated_hours::float8 AS estimated_hours
     FROM work_order
     WHERE site_id = $1 AND deleted_at IS NULL AND undone_at IS NULL
       AND status = 'in_progress' AND id <> ALL ($2::uuid[]) ORDER BY id`,
    [site, planned.map((job) => job.id)],
  );
  const parts = await db.query<AlternativePart>(
    `SELECT r.id AS reservation_id, r.work_order_id, p.id AS part_id, p.code,
            p.name, r.requested::float8, r.reserved::float8, r.shortage::float8,
            (r.picked + r.issued - r.issued_from_picks)::float8 AS picked
     FROM work_order_part_reservation r
     JOIN part_bin pb ON pb.id = r.part_bin_id JOIN part p ON p.id = pb.part_id
     WHERE r.site_id = $1 AND r.deleted_at IS NULL
       AND r.work_order_id = ANY ($2::uuid[])
     ORDER BY r.queue_position, r.id`,
    [site, ids],
  );
  const assets = await db.query<{ id: string; state: AssetState }>(
    "SELECT id, state FROM asset WHERE site_id = $1 AND id = ANY ($2::uuid[])",
    [site, [...new Set(orders.flatMap((o) => o.asset_id ?? []))]],
  );
  const zone = await db.query<{ time_zone: string }>(
    "SELECT time_zone FROM site WHERE id = $1",
    [site],
  );
  return {
    opening,
    orders,
    others: [...planned, ...started.rows],
    shifts: await shiftsOf(db, site),
    crews: await crewsOf(db, site),
    people: await peopleOf(db, site),
    parts: parts.rows,
    assetStates: new Map(assets.rows.map((a) => [a.id, a.state])),
    timeZone: zone.rows[0]?.time_zone ?? "UTC",
    now,
  };
}

const digest = (value: unknown) =>
  createHash("sha256")
    .update(JSON.stringify(value) ?? "")
    .digest("hex")
    .slice(0, 16);

const SIGNED: readonly AlternativeChange[] = [
  "opening",
  ...alternativeFacts,
  "job",
];
const TOKEN = new RegExp(`^[a-f0-9]{${SIGNED.length * 16}}$`);
export const isAlternativeToken = (token: unknown): token is string =>
  typeof token === "string" && TOKEN.test(token);

/** One digest for each thing judged, so a stale token says which one changed. */
function tokenOf(
  person: string,
  { order, placement, facts }: Alternative,
  opening: Pick<ScheduleOpening, "start_time" | "hours">,
): string {
  const scope = [
    person,
    order.id,
    opening.start_time,
    opening.hours,
    placement.day,
    placement.shift_id,
    placement.scheduled_start_time,
    placement.crew_id,
    placement.lead_id,
  ];
  return [
    digest(scope),
    ...alternativeFacts.map((fact) => digest(facts[fact])),
    digest(order.version),
  ].join("");
}

function changedSince(token: string, now: string): AlternativeChange[] {
  const part = (of: string, i: number) => of.slice(i * 16, (i + 1) * 16);
  const changed = SIGNED.filter((_, i) => part(token, i) !== part(now, i));
  if (changed.includes("opening")) return ["opening"];
  // Any edit moves the version, so it is named only when nothing else says more.
  return changed.length > 1 ? changed.filter((c) => c !== "job") : changed;
}

const CHANGED = perLanguage(
  (): Record<AlternativeChange, string> => ({
    ...readinessCheckLabels,
    opening: t("server.ready-alternatives.CHANGED.opening"),
    job: t("server.ready-alternatives.CHANGED.job"),
    planned: t("server.ready-alternatives.CHANGED.planned"),
    duration: t("server.ready-alternatives.CHANGED.duration"),
    crew_size: t("server.ready-alternatives.CHANGED.crew_size"),
    crew_time: t("server.ready-alternatives.CHANGED.crew_time"),
    assignment: t("server.ready-alternatives.CHANGED.assignment"),
    approval: t("server.ready-alternatives.CHANGED.approval"),
    machine: t("server.ready-alternatives.CHANGED.machine"),
    reservation: t("server.ready-alternatives.CHANGED.reservation"),
  }),
);

/**
 * Holds what the check reads until the confirmation is saved: stock first,
 * then the job, its machine, the shifts and crews, then the weeks around the
 * opening and the people it would take. Planned work takes its week's lock
 * shared and work under way its people's (`hum_planner_work_time`), so these
 * people can't be given or start other work here in between, while anyone
 * else starts and resumes theirs without waiting.
 */
export async function lockOpening(
  tx: ActorTx,
  site: string,
  order: string,
  { day, crew_id, lead_id }: AlternativePlacement,
): Promise<void> {
  const db = tx.client;
  await lockPartReservations(tx, site);
  const [from, to] = around(day);
  await db.query(
    `SELECT 1 FROM work_order
     WHERE site_id = $1 AND id = $2 FOR NO KEY UPDATE`,
    [site, order],
  );
  await db.query(
    `SELECT 1 FROM asset WHERE id = (SELECT asset_id FROM work_order
       WHERE id = $1 AND site_id = $2) FOR SHARE`,
    [order, site],
  );
  // Before the weeks: editing a shift or crew holds its row, then asks for one.
  for (const table of ["site_shift", "site_crew"])
    await db.query(
      `SELECT 1 FROM ${table} WHERE site_id = $1 ORDER BY id FOR SHARE`,
      [site],
    );
  for (const week of [...new Set([from, day, to].map(weekStartOf))].sort())
    await db.query(
      "SELECT pg_advisory_xact_lock(hum_planner_week_key($1, $2))",
      [site, week],
    );
  // Who it would take, and each crew that may have one of them on its work.
  await db.query(
    `WITH who AS (
       SELECT $3::text AS id WHERE $3 IS NOT NULL
       UNION SELECT jsonb_array_elements_text(assignee_ids) FROM work_order
         WHERE site_id = $1 AND id = $2
       UNION SELECT jsonb_array_elements_text(member_ids) FROM site_crew
         WHERE site_id = $1 AND id = $4::uuid
     )
     SELECT pg_advisory_xact_lock(key) FROM (
       SELECT DISTINCT hum_person_time_key($1, id) AS key FROM (
         SELECT id FROM who
         UNION SELECT c.id::text FROM site_crew c JOIN who ON c.member_ids ? who.id
           WHERE c.site_id = $1
       ) held ORDER BY key
     ) keys`,
    [site, order, lead_id, crew_id],
  );
}

export interface AlternativeRefusal {
  reason: string;
  changed: AlternativeChange[];
  /** What the job lacks now. */
  missing: AlternativeGap[];
}

/**
 * Why a reviewed job can't take its opening now, or null when it is still
 * ready and nothing it was judged on changed. The caller holds `lockOpening`.
 */
export async function alternativeRefusal(
  tx: ActorTx,
  site: string,
  order: string,
  placement: AlternativePlacement,
  reviewed: Pick<ScheduleOpening, "start_time" | "hours"> & {
    review_token: string;
  },
  now: number,
): Promise<AlternativeRefusal | null> {
  const { scheduled_start_time: _, ...where } = placement;
  const { start_time, hours, review_token } = reviewed;
  const opening: ScheduleOpening = { ...where, start_time, hours };
  const input = await inputAt(tx.client, tx.actor, site, opening, now, order);
  const answer = readyAlternatives(input);
  const gone = (change: AlternativeChange, missing: AlternativeGap[] = []) => ({
    reason: t("server.ready-alternatives.changed", { what: CHANGED[change] }),
    changed: [change],
    missing,
  });
  if ("error" in answer) return gone("opening");
  const [found] = [...answer.ready, ...answer.near];
  if (!found) {
    const [job] = input.orders;
    return job
      ? gone("planned", [
          { check: "planned", state: "not_met", status: job.status },
        ])
      : gone("job");
  }
  // What is saved is what was sent, so all of it must be what was offered and
  // checked again. The check itself fills in the lead a job already has.
  const changed: AlternativeChange[] = isDeepStrictEqual(
    found.placement,
    placement,
  )
    ? changedSince(review_token, tokenOf(tx.actor, found, opening))
    : ["opening"];
  if (!changed.length && !found.missing.length) return null;
  return {
    reason: changed.length
      ? t("server.ready-alternatives.changed", {
          what: changed.map((c) => CHANGED[c]).join(", "),
        })
      : t("server.ready-alternatives.notReady"),
    changed,
    missing: found.missing,
  };
}

/**
 * Whether this person's confirmation of this placement was already saved: one
 * transaction of theirs took the version they saw to Scheduled right there.
 * The audit trail keeps both, so a retry needs no receipt of its own.
 */
export async function alreadyPlaced(
  tx: ActorTx,
  site: string,
  order: string,
  version: number,
  placement: AlternativePlacement,
): Promise<boolean> {
  const { rowCount } = await tx.client.query(
    `SELECT 1 FROM audit_entry first
     JOIN audit_entry done ON done.table_name = first.table_name
       AND done.record_id = first.record_id AND done.sync_txid = first.sync_txid
       AND hum_sync_era(done.sync_seq) = hum_sync_era(first.sync_seq)
       AND done.after_value ->> 'status' = 'scheduled'
     WHERE first.table_name = 'work_order' AND first.record_id = $1
       AND first.site_id = $2 AND first.created_by = $3
       AND first.action = 'update'
       AND (first.before_value ->> 'version')::int = $4
       AND first.before_value ->> 'status' = 'planned'
       AND done.after_value @> $5::jsonb LIMIT 1`,
    [
      order,
      site,
      tx.actor,
      version,
      JSON.stringify({
        scheduled_day: placement.day,
        scheduled_shift_id: placement.shift_id,
        scheduled_start_time: placement.scheduled_start_time,
        crew_id: placement.crew_id,
        lead_id: placement.lead_id,
      }),
    ],
  );
  return (rowCount ?? 0) > 0;
}

export type ReadyAlternativesService = ReturnType<
  typeof createReadyAlternatives
>;

/**
 * Waiting jobs that fit an opening, and near matches with what each lacks
 * (#1705). It reads and changes nothing. A site's readers open every work
 * order there, so what it names is what the planner may see.
 */
export function createReadyAlternatives({
  pool,
  now = Date.now,
}: {
  pool: Pool;
  now?: () => number;
}) {
  async function read(
    db: PoolClient,
    person: string,
    site: string,
    opening: ScheduleOpening,
  ): Promise<
    | AlternativesAnswer
    | OpeningInvalid
    | { error: "not_found" }
    | { error: "role_refused" }
  > {
    const visible = await db.query(
      `SELECT 1 FROM site s WHERE s.id = $2 AND ${siteVisibleTo("$1")}`,
      [person, site],
    );
    const held = await rolesAt(db, person, site);
    if (!visible.rowCount || !mayDo(held, "readSiteRecords"))
      return { error: "not_found" };
    if (!mayDo(held, "planWorkOrders")) return { error: "role_refused" };
    const input = await inputAt(db, person, site, opening, now());
    const answer = readyAlternatives(input);
    if ("error" in answer) return answer;

    const ready = answer.ready.slice(0, MOST);
    const near = answer.near.slice(0, MOST);
    const gaps = near.flatMap((a) => a.missing);
    const named = new Set(
      gaps.flatMap((g) =>
        g.check === "crew_time"
          ? [g.person_id]
          : g.check === "assignment"
            ? [g.lead_id]
            : [],
      ),
    );
    const jobs = await db.query<AlternativesAnswer["work_orders"][number]>(
      `SELECT id, code, title, status FROM work_order
       WHERE id = ANY ($1::uuid[]) ORDER BY scheduled_day, code, id`,
      [gaps.flatMap((g) => (g.check === "crew_time" ? g.work_order_ids : []))],
    );
    const titled = new Map(
      (
        await withTitleBy(
          db,
          [...ready, ...near].map((a) => a.order),
          (o) => o.id,
        )
      ).map((o) => [o.id, o]),
    );
    const row = (a: Alternative): AlternativesRow => {
      const o = titled.get(a.order.id) ?? a.order;
      return {
        work_order: {
          id: o.id,
          code: o.code,
          title: o.title,
          ...(o.title_by && { title_by: o.title_by }),
          status: o.status,
          priority: o.priority,
          work_type: o.work_type,
          asset_id: o.asset_id,
          location_id: o.location_id,
          estimated_hours: o.estimated_hours,
          planned_headcount: o.planned_headcount,
          finish_by: o.finish_by,
          version: o.version,
        },
        placement: a.placement,
        missing: a.missing,
        ...(a.missing.length === 0 && {
          review_token: tokenOf(person, a, opening),
        }),
      };
    };
    return {
      opening: {
        ...opening,
        starts_at: answer.starts_at,
        ends_at: answer.ends_at,
        available_from: answer.available_from,
        available_hours: answer.available_hours,
      },
      ready: ready.map(row),
      ready_total: answer.ready.length,
      near: near.map(row),
      near_total: answer.near.length,
      work_orders: await withTitleBy(db, jobs.rows, (job) => job.id),
      people: input.people
        .filter((p) => named.has(p.id))
        .map(({ id, name }) => ({ id, name })),
    };
  }

  return {
    async alternatives(person: string, site: string, opening: ScheduleOpening) {
      // One snapshot, so a job and its parts are read as they stood together.
      const db = await pool.connect();
      try {
        await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
        const answer = await read(db, person, site, opening);
        await db.query("COMMIT");
        return answer;
      } catch (err) {
        await db.query("ROLLBACK");
        throw err;
      } finally {
        db.release();
      }
    },
  };
}
