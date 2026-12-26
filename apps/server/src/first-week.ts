import { createHmac } from "node:crypto";
import { type ActorTx, updateRecord, withActor } from "@hum/db";
import {
  type FirstWeek,
  type FirstWeekCounts,
  type FirstWeekDone,
  type FirstWeekRefusal,
  type FirstWeekStep,
  type FirstWeekStepState,
  firstWeekProgress,
  firstWeekSteps,
  type OwnReport,
  siteToday,
  weekStartOf,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { actAs, type HeldRoles, heldList, rolesAt } from "./access.ts";
import { openReport } from "./report-access.ts";
import { installKey } from "./requests.ts";

/**
 * "Your first week" (#1493, AI rule 15): the first Admin's six setup steps at
 * the organisation's first site. First run writes the one `first_week_list`
 * row; without it there is no list, and nobody else is ever its owner.
 *
 * A step is done at its first real one. Hum finds that in the audit trail and
 * keeps it on the row, where it can only be added, so the step stays done
 * whatever is later removed. An opened report isn't in the trail, so it is
 * kept as it happens. The counts are what is there now.
 */

/** Finds and keeps steps on the row. The skipping and hiding are the person's own. */
const FIRST_WEEK_ACTOR = "system:first-week";

/** A step's first real one, as the row keeps it. */
interface Occurrence {
  at: string;
  by_name: string | null;
  /** Null only for a report Hum doesn't store. */
  record_id: string | null;
  /** Which report that was, unless the client that opened it didn't say. */
  own_report?: OwnReport;
}

interface ListRow {
  id: string;
  organisation_id: string;
  site_id: string;
  person_id: string;
  skipped: FirstWeekStep[];
  hidden: boolean;
  completion_seen: boolean;
  done: Partial<Record<FirstWeekStep, Occurrence>>;
}

type Db = Pool | PoolClient;
type Owned = { list: ListRow; time_zone: string; held: HeldRoles };
type Saved = { saved: true } | FirstWeekRefusal;

const SAVED: Saved = { saved: true };
const NOT_FOUND: FirstWeekRefusal = { error: "not_found" };
const NOT_FINISHED: FirstWeekRefusal = { error: "not_finished" };
const INSTALL_CHANGED: FirstWeekRefusal = { error: "install_changed" };

/** This Hum's mark for its lists. The key itself never leaves: it makes request links. */
const installOf = async (db: Db): Promise<string> =>
  createHmac("sha256", await installKey(db))
    // i18n-ignore: domain separator for the derived mark
    .update("first-week-install:v1")
    .digest("hex");

/** SQL: a person or an agent made audit entry `e`, whatever it came through. */
// i18n-ignore: SQL syntax
const BY_SOMEONE = `EXISTS (SELECT 1 FROM person actor WHERE actor.id::text = e.created_by)`;

/** SQL: a person made it by hand; not Hum, an import, an agent or an integration. */
// i18n-ignore: SQL syntax
const BY_A_PERSON = `coalesce(e.source, 'person') = 'person' AND ${BY_SOMEONE}`;

/**
 * SQL: audit entry `e` came from a phone. Its device is the session's, so the
 * session that device last started before it says which kind of client it was.
 * A change made on the web has no device, and looks no session up.
 */
// i18n-ignore: SQL syntax
const FROM_A_PHONE = `e.device_id IS NOT NULL AND (SELECT s.after_value ->> 'client' FROM audit_entry s
  WHERE s.table_name = 'auth_session' AND s.action = 'create' AND s.id < e.id
    AND s.after_value ->> 'device_id' = e.device_id
    AND s.after_value ->> 'person_id' = e.created_by
  ORDER BY s.id DESC LIMIT 1) = 'phone'`;

/** SQL: what `holds` said of the newest matching entry `c` when entry `e`'s transaction ended. */
const then = (table: string, match: string, holds: string) =>
  // i18n-ignore: SQL syntax
  `coalesce((SELECT ${holds} FROM audit_entry c
    WHERE c.table_name = '${table}' AND ${match}
      AND (c.id < e.id OR (c.sync_txid = e.sync_txid
        AND hum_sync_era(c.sync_seq) = hum_sync_era(e.sync_seq)))
    ORDER BY c.id DESC LIMIT 1), false)`;

/**
 * SQL: entry `e` made an invitation for someone who had access to site $1 by
 * it. Every new link has its own end, so another edit of a login isn't one.
 */
// i18n-ignore: SQL syntax
const INVITED_HERE = `e.table_name = 'login' AND e.after_value ->> 'link_kind' = 'invite'
  AND e.after_value ->> 'link_expires_at' IS DISTINCT FROM e.before_value ->> 'link_expires_at'
  AND (${then(
    "person",
    "c.record_id = (e.after_value ->> 'person_id')::uuid",
    "c.after_value ->> 'company_role' IS NOT NULL",
  )} OR ${then(
    "site_member",
    "c.site_id = $1 AND c.after_value ->> 'person_id' = e.after_value ->> 'person_id'",
    "c.after_value ->> 'deleted_at' IS NULL AND jsonb_array_length(c.after_value -> 'roles') > 0",
  )} OR ${then(
    "site_guest",
    "c.site_id = $1 AND c.after_value ->> 'person_id' = e.after_value ->> 'person_id'",
    "c.after_value ->> 'deleted_at' IS NULL",
  )})`;

/** SQL: the format of a time in an answer. */
// i18n-ignore: SQL syntax
const ISO = `'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'`;

/** What does each step, as a condition on audit entry `e`, and its record. */
const FIRSTS: Record<
  Exclude<FirstWeekStep, "report">,
  { where: string; values: (list: ListRow) => string[]; record?: string }
> = {
  // An import commits with its batch, and never without something new, so the
  // batch itself is a finished one, of assets or of locations alone.
  data: {
    where: `e.site_id = $1 AND e.action = 'create'
      AND (e.table_name = 'import_batch' OR (e.table_name = 'asset' AND ${BY_A_PERSON}))`,
    values: ({ site_id }) => [site_id],
  },
  labels: {
    where: `e.site_id = $1 AND e.table_name = 'label_print' AND e.action = 'create'
      AND e.after_value -> 'entries' @> '[{"kind": "asset"}]'`,
    values: ({ site_id }) => [site_id],
  },
  people: {
    where: `e.organisation_id = $2 AND e.after_value ->> 'person_id' <> $3 AND ${INVITED_HERE}`,
    values: (list) => [list.site_id, list.organisation_id, list.person_id],
    record: "(e.after_value ->> 'person_id')::uuid",
  },
  // A PM made by hand is on from the start; one that is imported or copied
  // from an asset type waits to be switched on.
  pms: {
    where: `e.site_id = $1 AND e.table_name = 'pm'
      AND e.after_value ->> 'switched_off' = 'false'
      AND coalesce(e.before_value ->> 'switched_off', 'true') = 'true'
      AND (${BY_SOMEONE} OR e.source = 'automation_rule')`,
    values: ({ site_id }) => [site_id],
  },
  close: {
    where: `e.site_id = $1 AND e.table_name = 'work_order' AND e.action = 'update'
      AND e.after_value ->> 'status' = 'closed' AND e.before_value ->> 'status' <> 'closed'
      AND ${BY_A_PERSON} AND ${FROM_A_PHONE}`,
    values: ({ site_id }) => [site_id],
  },
};

async function findFirst(
  db: Db,
  list: ListRow,
  step: keyof typeof FIRSTS,
): Promise<Occurrence | null> {
  const { where, values, record = "e.record_id" } = FIRSTS[step];
  const { rows } = await db.query<Omit<Occurrence, "at"> & { at: Date }>(
    `SELECT coalesce(e.made_at, e.created_at) AS at,
            -- An import's source name is its file's, which is nobody's.
            coalesce(e.actor_name, CASE WHEN e.source = 'automation_rule'
              THEN e.source_name END) AS by_name, ${record} AS record_id
     FROM audit_entry e WHERE ${where} ORDER BY e.id LIMIT 1`,
    values(list),
  );
  return rows[0] ? { ...rows[0], at: rows[0].at.toISOString() } : null;
}

/** The step's first one from the row, else from what happened. */
const firstOf = (
  db: Db,
  list: ListRow,
  step: FirstWeekStep,
): Promise<Occurrence | null> | Occurrence | null =>
  list.done[step] ?? (step === "report" ? null : findFirst(db, list, step));

/**
 * What `done` holds on each list by the moment `db` reads, with the steps
 * nobody has read yet, by the list's id. It writes nothing, and throws if it
 * can't read a step. For a full export: its package leaves out the sign-in
 * sessions, so nobody could tell a phone's close from it later.
 */
export async function doneByNow(
  db: PoolClient,
): Promise<Record<string, ListRow["done"]>> {
  const { rows } = await db.query<ListRow>(
    `SELECT id, organisation_id, site_id, person_id, skipped, hidden,
            completion_seen, done FROM first_week_list`,
  );
  const lists: Record<string, ListRow["done"]> = {};
  for (const list of rows) {
    const done = { ...list.done };
    for (const step of firstWeekSteps) {
      const first = await firstOf(db, list, step);
      if (first) done[step] = first;
    }
    lists[list.id] = done;
  }
  return lists;
}

/** Adds each step's first one to the row, unless the row has that step already. */
async function keepFirsts(
  { client }: ActorTx,
  list: string,
  found: ListRow["done"],
): Promise<void> {
  await client.query(
    `UPDATE first_week_list SET done = $2::jsonb || done
     WHERE id = $1 AND NOT done ?& $3::text[]`,
    [list, JSON.stringify(found), Object.keys(found)],
  );
}

/** The person's list while they are an Admin at its site; null for anyone else, a program included. */
async function ownList(db: Db, person: string): Promise<Owned | null> {
  const { rows } = await db.query<ListRow & { time_zone: string }>(
    `SELECT l.id, l.organisation_id, l.site_id, l.person_id, l.skipped, l.hidden,
            l.completion_seen, l.done, s.time_zone
     FROM first_week_list l JOIN site s ON s.id = l.site_id AND s.deleted_at IS NULL
     WHERE l.person_id::text = $1 AND NOT hum_is_agent($1)`,
    [person],
  );
  if (!rows[0]) return null;
  const { time_zone, ...list } = rows[0];
  const held = await rolesAt(db, person, list.site_id);
  return heldList(held).includes("Admin") ? { list, time_zone, held } : null;
}

/**
 * `ownList`, holding the row and what the person's access rests on until the
 * transaction ends: a role change and ended access both lock the person. The
 * site comes first, as people's own writes lock them.
 */
async function holdList(
  { client }: ActorTx,
  person: string,
): Promise<Owned | null> {
  await client.query(
    `SELECT 1 FROM site WHERE id =
       (SELECT site_id FROM first_week_list WHERE person_id::text = $1) FOR SHARE`,
    [person],
  );
  await client.query("SELECT 1 FROM person WHERE id::text = $1 FOR SHARE", [
    person,
  ]);
  await client.query(
    "SELECT 1 FROM first_week_list WHERE person_id::text = $1 FOR UPDATE",
    [person],
  );
  return ownList(client, person);
}

/**
 * Keeps the first Admin's first opened report, in the transaction that opens
 * it. Call it only for a person's own view of a report, never for a fetch, a
 * run, a schedule or an export. False when it isn't their list or site.
 */
export async function noteReportOpened(
  tx: ActorTx,
  person: string,
  site: string,
  report: string | { own: OwnReport | null },
  at = new Date(),
): Promise<boolean> {
  // Everyone else's opens, and every later one, stop here and lock nothing.
  const seen = await ownList(tx.client, person);
  if (seen?.list.site_id !== site) return false;
  if (seen.list.done.report) return true;
  const own = await holdList(tx, person);
  if (!own) return false;
  const { rows } = await tx.client.query<{ name: string }>(
    "SELECT name FROM person WHERE id = $1",
    [person],
  );
  await keepFirsts(tx, own.list.id, {
    report: {
      at: at.toISOString(),
      by_name: rows[0]?.name ?? null,
      ...(typeof report === "string"
        ? { record_id: report }
        : { record_id: null, ...(report.own && { own_report: report.own }) }),
    },
  });
  return true;
}

/** SQL: the name of record $1 while the first Admin can read it; no row once they can't. A report's reader is $2. */
const RECORDS: Record<FirstWeekStep, string> = {
  data: `SELECT NULL AS name FROM asset WHERE id = $1 AND deleted_at IS NULL
    UNION ALL SELECT NULL FROM import_batch WHERE id = $1 AND deleted_at IS NULL`,
  labels:
    "SELECT NULL AS name FROM label_print WHERE id = $1 AND deleted_at IS NULL",
  people:
    "SELECT NULL AS name FROM person WHERE id = $1 AND deleted_at IS NULL",
  pms: "SELECT NULL AS name FROM pm WHERE id = $1 AND deleted_at IS NULL",
  close:
    "SELECT code AS name FROM work_order WHERE id = $1 AND deleted_at IS NULL",
  report:
    "SELECT name FROM report WHERE id = $1 AND hum_report_access(id, $2) IS NOT NULL",
};

export type FirstWeekService = ReturnType<typeof createFirstWeekService>;

export function createFirstWeekService({
  pool,
  now = Date.now,
  onStepError = (step, err) =>
    console.error(`could not read first week step ${step}:`, err),
}: {
  pool: Pool;
  now?: () => number;
  onStepError?: (step: FirstWeekStep, err: unknown) => void;
}) {
  /** Runs `work` on one snapshot of the database, which it can't change. */
  async function onSnapshot<T>(
    work: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  /** Keeps what a snapshot of `install` found. False, and nothing kept, if this is another Hum by now. */
  const keep = (
    install: string,
    list: ListRow,
    found: ListRow["done"],
  ): Promise<boolean> =>
    withActor(pool, FIRST_WEEK_ACTOR, async (tx) => {
      if ((await installOf(tx.client)) !== install) return false;
      await tx.client.query("SELECT set_config('hum.source', 'hum', true)");
      await keepFirsts(tx, list.id, found);
      return true;
    });

  async function shownTo(
    db: Db,
    person: string,
    step: FirstWeekStep,
    { at, by_name, record_id, own_report }: Occurrence,
  ): Promise<FirstWeekDone> {
    if (record_id === null)
      return { at, by_name, record: null, ...(own_report && { own_report }) };
    const { rows } = await db.query<{ name: string | null }>(
      RECORDS[step],
      step === "report" ? [record_id, person] : [record_id],
    );
    return rows[0]
      ? { at, by_name, record: rows[0].name }
      : { at: null, by_name: null, record: null };
  }

  /** The list as one moment had it, or null for anyone but the first Admin while they are an Admin there. */
  async function read(person: string): Promise<FirstWeek | null> {
    const seen = await onSnapshot(async (client) => {
      const own = await ownList(client, person);
      if (!own) return null;
      const { list, time_zone } = own;
      const found: ListRow["done"] = {};
      return {
        list,
        found,
        shown: await shownList(client, list, time_zone, found),
      };
    });
    if (!seen) return null;
    const { list, found, shown } = seen;
    const steps = firstWeekSteps.filter((step) => found[step]);
    if (steps.length > 0)
      // The next read finds them again, so a failure costs this one nothing.
      await keep(shown.install, list, found).catch((err) => {
        for (const step of steps) onStepError(step, err);
      });
    return shown;
  }

  /** Reads every step, and puts the first ones the row doesn't have yet in `found`. */
  async function shownList(
    client: PoolClient,
    list: ListRow,
    time_zone: string,
    found: ListRow["done"],
  ): Promise<FirstWeek> {
    /** A step that fails is not known, never not done, and leaves the others as they are. */
    async function stateOf<S extends FirstWeekStep>(
      step: S,
      sql: string,
      values: unknown[] = [list.site_id],
    ): Promise<FirstWeekStepState<S>> {
      await client.query("SAVEPOINT step");
      try {
        const first = await firstOf(client, list, step);
        const done =
          first && (await shownTo(client, list.person_id, step, first));
        const { rows } = await client.query<FirstWeekCounts[S]>(sql, values);
        await client.query("RELEASE SAVEPOINT step");
        if (first && !list.done[step]) found[step] = first;
        return {
          step,
          known: true,
          done,
          skipped: !done && list.skipped.includes(step),
          counts: rows[0],
        } as FirstWeekStepState<S>;
      } catch (err) {
        await client.query("ROLLBACK TO SAVEPOINT step");
        onStepError(step, err);
        return { step, known: false } as FirstWeekStepState<S>;
      }
    }

    const week = weekStartOf(siteToday(new Date(now()), time_zone));
    return {
      install: await installOf(client),
      site_id: list.site_id,
      hidden: list.hidden,
      completion_seen: list.completion_seen,
      steps: [
        await stateOf(
          "data",
          `SELECT
             (SELECT count(*)::int FROM asset WHERE site_id = $1
                AND deleted_at IS NULL AND state <> 'retired') AS assets,
             (SELECT count(*)::int FROM part WHERE deleted_at IS NULL
                AND organisation_id = (SELECT organisation_id FROM site WHERE id = $1)
                AND (site_id IS NULL OR site_id = $1)) AS parts,
             (SELECT count(*)::int FROM import_batch WHERE site_id = $1
                AND deleted_at IS NULL) AS imports,
             (SELECT CASE WHEN count(*) > 0 THEN jsonb_build_object(
                  'assets', count(a.id), 'locations', count(l.id),
                  'first_at', to_char(min(b.created_at) AT TIME ZONE 'UTC', ${ISO}),
                  'last_at', to_char(max(b.created_at) AT TIME ZONE 'UTC', ${ISO})) END
              FROM import_batch b
              JOIN import_batch_row r ON r.batch_id = b.id AND r.result = 'new'
              LEFT JOIN asset a ON b.kind = 'asset' AND a.id = r.record_id
                AND a.deleted_at IS NULL
              LEFT JOIN location l ON b.kind = 'location' AND l.id = r.record_id
                AND l.deleted_at IS NULL
              WHERE b.site_id = $1 AND b.deleted_at IS NULL
                AND (a.id IS NOT NULL OR l.id IS NOT NULL)) AS imported`,
        ),
        await stateOf(
          "labels",
          `SELECT count(*)::int AS assets,
             (count(*) FILTER (WHERE a.id::text IN (
                SELECT entry ->> 'id' FROM label_print l,
                  jsonb_array_elements(l.entries) entry
                WHERE l.site_id = $1 AND entry ->> 'kind' = 'asset')))::int AS labelled
           FROM asset a
           WHERE a.site_id = $1 AND a.deleted_at IS NULL AND a.state <> 'retired'`,
        ),
        await stateOf(
          "people",
          `SELECT count(*)::int AS others,
             (count(*) FILTER (WHERE invited))::int AS invited,
             (count(*) FILTER (WHERE invited AND joined))::int AS joined
           FROM (
             SELECT EXISTS (SELECT 1 FROM audit_entry e
                      WHERE e.record_id = l.id AND ${INVITED_HERE}) AS invited,
               -- Using a link clears it as the person; ending access does as an Admin.
               EXISTS (SELECT 1 FROM audit_entry u
                      WHERE u.record_id = l.id AND u.table_name = 'login'
                        AND u.created_by = p.id::text
                        AND u.before_value ->> 'link_kind' IS NOT NULL
                        AND u.after_value ->> 'link_kind' IS NULL) AS joined
             FROM person p LEFT JOIN login l ON l.person_id = p.id
             WHERE p.organisation_id = $2
               AND p.id <> $3 AND p.deleted_at IS NULL AND p.access_ended_at IS NULL
               AND NOT hum_is_agent(p.id::text)
               AND (p.company_role IS NOT NULL
                 OR EXISTS (SELECT 1 FROM site_member m WHERE m.site_id = $1
                            AND m.person_id = p.id::text AND m.deleted_at IS NULL)
                 OR EXISTS (SELECT 1 FROM site_guest g WHERE g.site_id = $1
                            AND g.person_id = p.id))) others`,
          [list.site_id, list.organisation_id, list.person_id],
        ),
        await stateOf(
          "pms",
          `SELECT count(*)::int AS pms,
             (count(*) FILTER (WHERE NOT p.switched_off))::int AS on,
             (count(*) FILTER (WHERE p.switched_off_by_import))::int AS imported_off
           FROM pm p LEFT JOIN asset a ON a.id = p.asset_id
           WHERE p.site_id = $1 AND p.deleted_at IS NULL
             AND NOT coalesce((p.schedule ->> 'ended')::boolean, false)
             AND a.state IS DISTINCT FROM 'retired'`,
        ),
        await stateOf(
          "close",
          `SELECT count(*)::int AS work_orders,
             (count(*) FILTER (WHERE status = 'complete'))::int AS complete,
             (count(*) FILTER (WHERE status = 'closed'))::int AS closed
           FROM work_order WHERE site_id = $1 AND deleted_at IS NULL`,
        ),
        await stateOf(
          "report",
          `SELECT count(DISTINCT w.id)::int AS closed_this_week
           FROM work_order w JOIN work_order_event e ON e.work_order_id = w.id
           WHERE w.site_id = $1 AND w.deleted_at IS NULL AND w.status = 'closed'
             AND e.kind = 'closed'
             AND (coalesce(e.made_at, e.created_at) AT TIME ZONE $2)::date >= $3::date`,
          [list.site_id, time_zone, week],
        ),
      ],
    };
  }

  /**
   * Writes what `change` makes of the person's own list, and nothing when it
   * is so already. `install` is the one the person's list had.
   */
  const choose = (
    person: string,
    install: string,
    change: (
      list: ListRow,
    ) => Partial<Pick<ListRow, "skipped" | "hidden" | "completion_seen">>,
  ): Promise<Saved> =>
    withActor(pool, person, async (tx) => {
      const own = await holdList(tx, person);
      if (!own) return NOT_FOUND;
      if ((await installOf(tx.client)) !== install) return INSTALL_CHANGED;
      const { list, held } = own;
      const next = change(list);
      if (JSON.stringify({ ...list, ...next }) !== JSON.stringify(list)) {
        await actAs(tx, held, "readSiteRecords");
        await updateRecord(tx, "first_week_list", list.id, next);
      }
      return SAVED;
    });

  return {
    read,
    /** Skipping a done step changes nothing a reader sees. */
    skip: (person: string, install: string, step: FirstWeekStep) =>
      choose(person, install, ({ skipped }) => ({
        skipped: firstWeekSteps.filter(
          (each) => each === step || skipped.includes(each),
        ),
      })),
    putBack: (person: string, install: string, step: FirstWeekStep) =>
      choose(person, install, ({ skipped }) => ({
        skipped: skipped.filter((each) => each !== step),
      })),
    hide: (person: string, install: string) =>
      choose(person, install, () => ({ hidden: true })),
    show: (person: string, install: string) =>
      choose(person, install, () => ({ hidden: false })),

    /** The Admin saw the finished list. Only when all six steps read as done now. */
    async markCompletionSeen(person: string, install: string): Promise<Saved> {
      const list = await read(person);
      if (!list) return NOT_FOUND;
      if (list.install !== install) return INSTALL_CHANGED;
      if (!list.completion_seen && !firstWeekProgress(list.steps).finished)
        return NOT_FINISHED;
      return choose(person, install, () => ({ completion_seen: true }));
    },

    /**
     * The first Admin chose to look at a report outside the library: the
     * screen says so, because the server can't tell that from a fetch.
     * `report` names a saved one, or says which of Hum's own it was.
     */
    recordReportOpened: (
      person: string,
      install: string,
      site: string,
      report: string | { own: OwnReport | null },
    ): Promise<Saved> =>
      withActor(pool, person, async (tx) => {
        if (!(await holdList(tx, person))) return NOT_FOUND;
        if ((await installOf(tx.client)) !== install) return INSTALL_CHANGED;
        if (
          typeof report === "string" &&
          !(await openReport(tx.client, person, site, report))
        )
          return NOT_FOUND;
        const noted = await noteReportOpened(
          tx,
          person,
          site,
          report,
          new Date(now()),
        );
        return noted ? SAVED : NOT_FOUND;
      }),
  };
}
