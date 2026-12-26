import { randomUUID } from "node:crypto";
import { type ActorTx, withActor } from "@hum/db";
import {
  FULL_EXPORT_GROUPS,
  type FullExport,
  type FullExportContents,
  type FullExportFailure,
  type FullExportGroup,
  type FullExportPage,
  formatLocale,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import {
  actAs,
  type HeldRoles,
  heldAt,
  mayMakeFullExport,
  personRoles,
} from "./access.ts";
import { firstSiteWithMail } from "./account-mail.ts";
import { createFirstWeekService } from "./first-week.ts";
import { type PackageProgress, writePackage } from "./full-export-build.ts";
import { enqueueMail } from "./mail-delivery.ts";
import type { DueMail } from "./mail-dispatch.ts";
import { fullExportEmail } from "./mail-templates.ts";

/** How long a finished file is kept (Import, export and restore rule 30). */
const KEEP = "7 days";
/** One stored piece of the file; a download reads one at a time. */
const PART_BYTES = 1024 * 1024;
const PROGRESS_EVERY_MS = 1000;
/** A build nobody holds the lock of is dead; a new one may not hold it yet. */
const DEAD_AFTER = "1 minute";
const SHOWN = 50;

type Db = Pool | PoolClient;

export type FullExportsService = ReturnType<typeof createFullExports>;

/** The person who started it may no longer make one, or may no longer sign in. */
class AccessLost extends Error {}
/** Its row is no longer being built: the sweep settled it. */
class Settled extends Error {}

interface Row {
  id: string;
  state: FullExport["state"];
  person_id: string;
  person_name: string;
  started_at: Date;
  snapshot_at: Date | null;
  contents: FullExportContents | null;
  step: FullExportGroup | null;
  step_done: string;
  step_total: string;
  done: string;
  total: string;
  finished_at: Date | null;
  failure: FullExportFailure | null;
  needed_bytes: string | null;
  byte_size: string | null;
  expires_at: Date | null;
  file_deleted_at: Date | null;
}

// A file past its time is expired whether or not the sweep has run.
const ROW = `e.id::text, e.person_id::text, p.name AS person_name, e.started_at,
  CASE WHEN e.state = 'ready' AND e.expires_at <= now() THEN 'expired' ELSE e.state END AS state,
  e.snapshot_at, e.contents, e.step, e.step_done::text, e.step_total::text,
  e.done::text, e.total::text, e.finished_at, e.failure,
  e.needed_bytes::text, e.byte_size::text, e.expires_at,
  CASE WHEN e.state = 'ready' AND e.expires_at <= now() THEN e.expires_at
       ELSE e.file_deleted_at END AS file_deleted_at`;

/** The order that makes one the newest, on the page and for a start that follows it. */
// i18n-ignore: SQL
const NEWEST_FIRST = "e.started_at DESC, e.id";

const iso = (at: Date | null) => at?.toISOString() ?? null;
const size = (bytes: string | null) => (bytes === null ? null : Number(bytes));

function shown(row: Row): FullExport {
  const building = row.state === "building";
  return {
    id: row.id,
    state: row.state,
    started_at: row.started_at.toISOString(),
    started_by: { id: row.person_id, name: row.person_name },
    snapshot_at: iso(row.snapshot_at),
    contents: row.contents,
    step:
      building && row.step
        ? {
            group: row.step,
            done: Number(row.step_done),
            total: Number(row.step_total),
          }
        : null,
    progress:
      building && Number(row.total) > 0
        ? Math.min(1, Number(row.done) / Number(row.total))
        : 0,
    finished_at: iso(row.finished_at),
    failure: row.failure,
    needed_bytes: size(row.needed_bytes),
    byte_size: size(row.byte_size),
    expires_at: iso(row.expires_at),
    file_deleted_at: iso(row.file_deleted_at),
  };
}

async function mayNow(db: Db, person: string): Promise<boolean> {
  return mayMakeFullExport(heldAt(await personRoles(db, person), null));
}

/**
 * Asked just before a full export's email is sent: the person is still a
 * company-level Admin, signs in with the address it was queued for, and the
 * file it speaks of, if it speaks of one, can still be downloaded.
 */
export async function fullExportMailLive(
  db: PoolClient,
  mail: DueMail,
): Promise<boolean> {
  if (!mail.recipient_person_id) return false;
  const live = await db.query(
    `SELECT 1 FROM login l JOIN full_export e ON e.id = $3
     WHERE l.person_id = $1 AND l.email = $2 AND l.deleted_at IS NULL
       AND (e.state = 'failed' OR (e.state = 'ready' AND e.expires_at > now()))`,
    [mail.recipient_person_id, mail.recipient_address, mail.record_id],
  );
  return (
    (live.rowCount ?? 0) > 0 && (await mayNow(db, mail.recipient_person_id))
  );
}

/** What each row of `What's in it` counts, as the package holds it. */
const CONTENTS: Record<FullExportGroup, string> = {
  people:
    "(SELECT count(*) FROM person WHERE deleted_at IS NULL) + (SELECT count(*) FROM site_crew WHERE deleted_at IS NULL)",
  assets:
    "(SELECT count(*) FROM asset WHERE deleted_at IS NULL) + (SELECT count(*) FROM location WHERE deleted_at IS NULL)",
  work: "(SELECT count(*) FROM work_order WHERE deleted_at IS NULL) + (SELECT count(*) FROM request WHERE deleted_at IS NULL)",
  pms: "(SELECT count(*) FROM pm WHERE deleted_at IS NULL)",
  parts:
    "(SELECT count(*) FROM part WHERE deleted_at IS NULL) + (SELECT count(*) FROM purchase_order WHERE deleted_at IS NULL) + (SELECT count(*) FROM purchase_allocated_order WHERE deleted_at IS NULL)",
  files: `(SELECT count(*) FROM media WHERE verified_at IS NOT NULL AND purged_at IS NULL)
    + (SELECT count(*) FROM document_version WHERE verified_at IS NOT NULL)
    + (SELECT count(*) FROM equipment_flag_photo)`,
  audit: "(SELECT count(*) FROM audit_entry)",
};

/** Of the live tables, or on a build's own transaction of the moment it holds. */
async function contentsOf(db: Db): Promise<FullExportContents> {
  const { rows } = await db.query<Record<FullExportGroup, string>>(
    `SELECT ${FULL_EXPORT_GROUPS.map((g) => `(${CONTENTS[g]})::text AS ${g}`).join(", ")}`,
  );
  const counts = rows[0];
  if (!counts) throw new Error("no counts");
  return Object.fromEntries(
    FULL_EXPORT_GROUPS.map((g) => [g, Number(counts[g])]),
  ) as FullExportContents;
}

export function createFullExports({
  pool,
  mail = null,
  humVersion = "0.0.0",
}: {
  pool: Pool;
  /** The mail key and Hum's web address; null when this server can't email links. */
  mail?: { secretKey: Buffer; publicUrl: string } | null;
  humVersion?: string;
}) {
  const firstWeek = createFirstWeekService({ pool });
  const running = new Map<string, Promise<void>>();
  /** Why a build stopped, while the database couldn't be told. */
  const untold = new Map<string, FullExportFailure>();
  let stopping = false;

  async function deleteFiles(): Promise<void> {
    await pool.query("SELECT hum_delete_full_export_files()");
  }

  /** Emails the person who started it, through the first site that can. */
  async function tell(
    db: PoolClient,
    id: string,
    outcome: "ready" | "failed",
  ): Promise<void> {
    if (!mail) return;
    const { rows } = await db.query<{
      person_id: string;
      email: string;
      organisation: string;
      sites: string[];
      byte_size: string | null;
      expires_at: Date | null;
    }>(
      `SELECT e.person_id::text, l.email, o.name AS organisation,
         e.byte_size::text, e.expires_at,
         ARRAY(SELECT s.id::text FROM site s WHERE s.deleted_at IS NULL
               ORDER BY s.id IS DISTINCT FROM e.site_id, s.created_at, s.id) AS sites
       FROM full_export e JOIN organisation o ON o.id = e.organisation_id
       JOIN login l ON l.person_id = e.person_id AND l.deleted_at IS NULL
       WHERE e.id = $1`,
      [id],
    );
    const to = rows[0];
    if (!to || !(await mayNow(db, to.person_id))) return;
    const site = await firstSiteWithMail(db, to.sites);
    if (!site) return;
    const place = await db.query<{ name: string; time_zone: string }>(
      "SELECT name, time_zone FROM site WHERE id = $1",
      [site],
    );
    const at = place.rows[0];
    if (!at) return;
    await enqueueMail(db, mail.secretKey, {
      id: randomUUID(),
      siteId: site,
      event: "full_export",
      record: { table: "full_export", id },
      recipientPersonId: to.person_id,
      recipientAddress: to.email,
      message: fullExportEmail({
        organisationName: to.organisation,
        siteName: at.name,
        pageUrl: `${mail.publicUrl}/?page=full-export`,
        downloadBy:
          outcome === "ready" && to.expires_at
            ? new Intl.DateTimeFormat(formatLocale(), {
                dateStyle: "medium",
                timeStyle: "short",
                timeZone: at.time_zone,
              }).format(to.expires_at)
            : null,
      }),
    });
  }

  /** Ends a build that didn't finish and frees its room. False when it was already settled. */
  async function fail(id: string, reason: FullExportFailure): Promise<void> {
    untold.set(id, reason);
    const failed = await pool.query(
      `UPDATE full_export SET state = 'failed', failure = $2, finished_at = clock_timestamp()
       WHERE id = $1 AND state = 'building'`,
      [id, reason],
    );
    untold.delete(id);
    await deleteFiles();
    if (failed.rowCount && reason !== "access")
      await inTransaction((db) => tell(db, id, "failed"));
  }

  async function inTransaction<T>(
    run: (db: PoolClient) => Promise<T>,
  ): Promise<T> {
    const db = await pool.connect();
    try {
      await db.query("BEGIN");
      const result = await run(db);
      await db.query("COMMIT");
      return result;
    } catch (err) {
      await db.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      db.release();
    }
  }

  /** Stores the ZIP as it is written, in pieces of `PART_BYTES`. */
  function storedParts(id: string) {
    const stored = { bytes: 0, parts: 0 };
    let waiting: Uint8Array[] = [];
    let held = 0;
    async function flush() {
      if (held === 0) return;
      const data = Buffer.concat(waiting, held);
      waiting = [];
      held = 0;
      const kept = await pool.query(
        `INSERT INTO full_export_part (export_id, part_index, data)
         SELECT id, $2, $3 FROM full_export WHERE id = $1 AND state = 'building'`,
        [id, stored.parts, data],
      );
      if (!kept.rowCount) throw new Settled();
      stored.parts++;
      stored.bytes += data.length;
    }
    const out = new WritableStream<Uint8Array>({
      async write(chunk) {
        for (let from = 0; from < chunk.length; ) {
          const piece = chunk.slice(from, from + PART_BYTES - held);
          waiting.push(piece);
          held += piece.length;
          from += piece.length;
          if (held === PART_BYTES) await flush();
        }
      },
      close: flush,
    });
    return { out, stored };
  }

  async function finish(
    tx: ActorTx,
    id: string,
    stored: { bytes: number; parts: number },
  ): Promise<void> {
    const held = heldAt(await personRoles(tx.client, tx.actor), null);
    if (!mayMakeFullExport(held)) throw new AccessLost();
    await actAs(tx, held, "makeFullExport");
    const ready = await tx.client.query(
      `UPDATE full_export SET state = 'ready', byte_size = $2, part_count = $3,
         finished_at = now(), expires_at = now() + interval '${KEEP}'
       WHERE id = $1 AND state = 'building'`,
      [id, stored.bytes, stored.parts],
    );
    if (!ready.rowCount) throw new Settled();
    await tx.client.query(
      `INSERT INTO audit_entry (organisation_id, table_name, record_id, action,
         after_value, sync_seq, created_at, created_by)
       SELECT e.organisation_id, 'full_export', e.id, 'create',
         jsonb_build_object('id', e.id, 'snapshot_at', e.snapshot_at,
           'byte_size', e.byte_size, 'expires_at', e.expires_at),
         nextval('hum_sync_seq'), now(), $2
       FROM full_export e WHERE e.id = $1`,
      [id, tx.actor],
    );
    await tell(tx.client, id, "ready");
  }

  /**
   * Reads everything in one repeatable read transaction, so the package holds
   * one moment while people keep working, and stores the file outside it as it
   * goes. `begun` answers once that moment is fixed.
   */
  async function build(
    id: string,
    person: string,
    begun: () => void,
  ): Promise<void> {
    // The package leaves out the sessions that tell a phone's close from the web's.
    await firstWeek.settle();
    const reader = await pool.connect();
    try {
      await reader.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      await reader.query(
        `SET LOCAL TIME ZONE 'UTC'; SET LOCAL DateStyle = 'ISO, YMD';
         SET LOCAL statement_timeout = 0;
         SET LOCAL idle_in_transaction_session_timeout = 0`,
      );
      const { rows } = await reader.query<{ at: Date }>(
        `SELECT statement_timestamp() AS at
         FROM pg_advisory_xact_lock(hashtextextended('full_export:' || $1, 0))`,
        [id],
      );
      const snapshotAt = rows[0]?.at ?? new Date();
      await pool.query(
        "UPDATE full_export SET snapshot_at = $2, contents = $3 WHERE id = $1",
        [id, snapshotAt, JSON.stringify(await contentsOf(reader))],
      );
      begun();

      let told = 0;
      const progress = async (at: PackageProgress) => {
        if (stopping) throw new Error("the server is stopping");
        if (Date.now() - told < PROGRESS_EVERY_MS) return;
        told = Date.now();
        if (!(await mayNow(pool, person))) throw new AccessLost();
        const kept = await pool.query(
          `UPDATE full_export SET step = $2, step_done = $3, step_total = $4,
             done = $5, total = $6, needed_bytes = $6
           WHERE id = $1 AND state = 'building'`,
          [
            id,
            at.step.group,
            at.step.done,
            at.step.total,
            Math.round(at.done),
            at.total,
          ],
        );
        if (!kept.rowCount) throw new Settled();
      };
      const { out, stored } = storedParts(id);
      await writePackage(
        { db: reader, snapshotAt, humVersion, madeBy: person, progress },
        out,
      );
      await withActor(pool, person, (tx) => finish(tx, id, stored));
    } finally {
      await reader.query("ROLLBACK").catch(() => {});
      reader.release();
    }
  }

  /** Runs a build to its end, whatever that is; `begun` always answers. */
  async function run(id: string, person: string, begun: () => void) {
    try {
      await build(id, person, begun);
    } catch (err) {
      if (!(err instanceof Settled || err instanceof AccessLost))
        console.error("could not finish a full export:", err);
      if (!(err instanceof Settled))
        await fail(id, reasonOf(err)).catch((failed) =>
          console.error("could not settle a full export:", failed),
        );
    } finally {
      begun();
      running.delete(id);
    }
  }

  async function page(person: string): Promise<FullExportPage> {
    const [exports, about] = await Promise.all([
      pool.query<Row>(
        `SELECT ${ROW} FROM full_export e JOIN person p ON p.id = e.person_id
         ORDER BY ${NEWEST_FIRST} LIMIT ${SHOWN}`,
      ),
      pool.query<{ name: string; emails: boolean; minutes: number | null }>(
        `SELECT o.name,
           EXISTS (SELECT 1 FROM site_mail_setting m JOIN site s ON s.id = m.site_id
                   WHERE m.deleted_at IS NULL AND s.deleted_at IS NULL)
             AND EXISTS (SELECT 1 FROM login WHERE person_id = $1 AND deleted_at IS NULL) AS emails,
           (SELECT greatest(1, round(extract(epoch FROM finished_at - started_at) / 60))::integer
            FROM full_export WHERE state IN ('ready', 'expired')
            ORDER BY started_at DESC LIMIT 1) AS minutes
         FROM organisation o`,
        [person],
      ),
    ]);
    const [latest = null, ...older] = exports.rows.map(shown);
    return {
      organisation: about.rows[0]?.name ?? "",
      emails: mail !== null && (about.rows[0]?.emails ?? false),
      latest,
      earlier: older.filter(({ state }) => state !== "failed"),
      last_minutes: about.rows[0]?.minutes ?? null,
    };
  }

  return {
    page,

    contents: (): Promise<FullExportContents> => contentsOf(pool),

    /**
     * Starts the export that follows `after`, the newest one the person saw,
     * or null for none. Once any other follows it this starts nothing, so a
     * request sent again can't make a second one, however late it arrives.
     */
    async start(
      person: string,
      held: HeldRoles,
      { siteId, after }: { siteId: string | null; after: string | null },
    ): Promise<FullExportPage | null> {
      if (!mayMakeFullExport(held)) return null;
      const id = await inTransaction(async (db) => {
        // Its own statement: the next one must see what the last start did.
        await db.query(
          "SELECT pg_advisory_xact_lock(hashtextextended('full_export_start', 0))",
        );
        // Dated after the one it follows, even if the server's clock went back.
        const { rows } = await db.query<{ id: string }>(
          `INSERT INTO full_export (organisation_id, person_id, site_id, started_at)
           SELECT p.organisation_id, p.id,
             (SELECT s.id FROM site s WHERE s.id = $2 AND s.deleted_at IS NULL),
             greatest(now(), newest.started_at + interval '1 microsecond')
           FROM person p LEFT JOIN (
             SELECT e.id, e.started_at FROM full_export e ORDER BY ${NEWEST_FIRST} LIMIT 1
           ) newest ON true
           WHERE p.id = $1 AND newest.id IS NOT DISTINCT FROM $3::uuid
           ON CONFLICT (organisation_id) WHERE state = 'building' DO NOTHING
           RETURNING id::text`,
          [person, siteId, after],
        );
        return rows[0]?.id;
      });
      if (id)
        await new Promise<void>((begun) => {
          running.set(id, run(id, person, begun));
        });
      return page(person);
    },

    /**
     * A finished file and its bytes, read as they are sent. Each piece asks
     * again whether the person may have it and the file is still kept, so
     * taking the role away stops a download that is under way.
     */
    async download(
      person: string,
      id: string,
    ): Promise<{
      bytes: number;
      snapshotAt: Date;
      body: ReadableStream<Uint8Array>;
    } | null> {
      const { rows } = await pool.query<{
        byte_size: string;
        part_count: number;
        snapshot_at: Date;
      }>(
        `SELECT byte_size::text, part_count, snapshot_at FROM full_export
         WHERE id = $1 AND state = 'ready' AND expires_at > now()`,
        [id],
      );
      const file = rows[0];
      if (!file || !(await mayNow(pool, person))) return null;
      async function* pieces() {
        for (let index = 0; index < (file?.part_count ?? 0); index++) {
          const [allowed, part] = await Promise.all([
            mayNow(pool, person),
            pool.query<{ data: Buffer }>(
              `SELECT p.data FROM full_export_part p JOIN full_export e ON e.id = p.export_id
               WHERE p.export_id = $1 AND p.part_index = $2
                 AND e.state = 'ready' AND e.expires_at > now()`,
              [id, index],
            ),
          ]);
          const data = part.rows[0]?.data;
          if (!allowed || !data)
            throw new Error("the full export can no longer be downloaded");
          yield new Uint8Array(data);
        }
      }
      return {
        bytes: Number(file.byte_size),
        snapshotAt: file.snapshot_at,
        body: ReadableStream.from(pieces()),
      };
    },

    /** Deletes files past their time and settles builds whose server stopped. */
    async sweep(): Promise<void> {
      await pool.query(
        `UPDATE full_export SET state = 'expired', file_deleted_at = expires_at
         WHERE state = 'ready' AND expires_at <= now()`,
      );
      for (const [id, reason] of untold) await fail(id, reason);
      const { rows } = await pool.query<{ id: string }>(
        `SELECT id::text FROM full_export
         WHERE state = 'building' AND started_at < now() - interval '${DEAD_AFTER}'`,
      );
      for (const { id } of rows) {
        if (running.has(id)) continue;
        const { rows: lock } = await pool.query<{ free: boolean }>(
          "SELECT pg_try_advisory_xact_lock(hashtextextended('full_export:' || $1, 0)) AS free",
          [id],
        );
        if (lock[0]?.free) await fail(id, "unknown");
      }
      await deleteFiles();
    },

    /** Ends builds under way as failed, so the server can stop. */
    stop(): void {
      stopping = true;
    },

    /** Resolves when no export is being built here. For tests and shutdown. */
    async idle(): Promise<void> {
      await Promise.all(running.values());
    },
  };
}

/** PostgreSQL's own code for a full disk. */
const DISK_FULL = "53100";

function reasonOf(err: unknown): FullExportFailure {
  if (err instanceof AccessLost) return "access";
  for (let cause = err; cause instanceof Error; cause = cause.cause) {
    if (cause instanceof AccessLost) return "access";
    if ("code" in cause && cause.code === DISK_FULL) return "no_room";
  }
  return "unknown";
}
