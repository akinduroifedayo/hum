import { type ActorTx, createRecord, removeRecord, withActor } from "@hum/db";
import {
  type Action,
  firstReportPage,
  parseReportSnapshotContent,
  REPORT_PAGE_ROWS,
  type ReportEvidenceAsk,
  type ReportEvidencePage,
  type ReportMeasure,
  type ReportRefusal,
  type ReportSnapshot,
  type ReportSnapshotContent,
  type ReportSnapshotHead,
  type ReportSnapshotPerson,
  reportEvidencePage,
  type SaveReportSnapshot,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { actAs, type HeldRoles, mayDo } from "./access.ts";
import { pmShared } from "./pms.ts";
import { brokenConstraint, shareReport } from "./report-builder.ts";

const { readablePmSite } = pmShared;

type Db = Pool | PoolClient;

const NOT_FOUND: ReportRefusal = { error: "not_found" };
const CHANGED: ReportRefusal = { error: "changed" };
const NOTHING: ReportRefusal = { error: "nothing_to_capture" };

/** What a reader needs now to see a measure's past results. */
const NEEDED: Record<ReportMeasure, Action> = {
  backlog_count: "readSiteRecords",
  backlog_hours: "readSiteRecords",
  pm_compliance: "readSiteRecords",
};

export type ReportSnapshotsService = ReturnType<
  typeof createReportSnapshotsService
>;

interface HeadRow {
  id: string;
  report_id: string;
  run_id: string;
  name: string;
  prepared_at: Date;
  created_at: Date;
  captor: string;
  captor_name: string;
  mine: boolean;
}
interface Row extends HeadRow {
  definition: unknown;
  results: unknown;
}
interface Opened {
  row: Row;
  content: ReportSnapshotContent | null;
}
interface Readers {
  readers: ReportSnapshotPerson[];
}

/** The site's snapshots a person may open now: site $1, person $2. */
const OPEN_TO = `SELECT s.id, s.report_id, s.run_id, s.name, s.prepared_at,
    s.created_at, s.person_id AS captor, p.name AS captor_name,
    s.person_id = $2 AS mine
  FROM report_snapshot s JOIN person p ON p.id = s.person_id
  WHERE s.site_id = $1 AND hum_report_access(s.report_id, $2) IS NOT NULL
    AND (s.person_id = $2
      OR EXISTS (SELECT 1 FROM report_snapshot_reader r
                 WHERE r.snapshot_id = s.id AND r.person_id = $2
                   AND r.deleted_at IS NULL))`;

const headOf = (row: HeadRow): ReportSnapshotHead => ({
  id: row.id,
  report_id: row.report_id,
  name: row.name,
  prepared_at: row.prepared_at.toISOString(),
  captured_at: row.created_at.toISOString(),
  captured_by: { person_id: row.captor, name: row.captor_name },
  mine: row.mine,
});

const snapshotOf = (
  { row, content }: Opened,
  limit = REPORT_PAGE_ROWS,
): ReportSnapshot => ({
  ...headOf(row),
  content: content && {
    definition: content.definition,
    results: content.results.map((result) => firstReportPage(result, limit)),
  },
});

/** Everything or nothing: content Hum can't read, or a measure the reader may not see, is withheld whole. */
function safeContent(
  held: HeldRoles,
  { definition, results }: Row,
): ReportSnapshotContent | null {
  let content: ReportSnapshotContent;
  try {
    content = parseReportSnapshotContent({ definition, results });
  } catch {
    return null;
  }
  return [
    ...content.definition.charts,
    ...content.results.map(({ chart }) => chart),
  ].every(({ measure }) => mayDo(held, NEEDED[measure]))
    ? content
    : null;
}

async function openSnapshot(
  db: Db,
  person: string,
  site: string,
  id: string,
): Promise<Opened | null> {
  const held = await readablePmSite(db, person, site);
  if (!held) return null;
  const { rows } = await db.query<Row>(
    `SELECT h.*, c.definition, c.results
     FROM (${OPEN_TO}) h JOIN report_snapshot c ON c.id = h.id
     WHERE h.id = $3`,
    [site, person, id],
  );
  const row = rows[0];
  return row ? { row, content: safeContent(held, row) } : null;
}

/** What a repeated capture answers: the snapshot it made, if it asked the same. */
async function repeated(
  db: Db,
  person: string,
  site: string,
  id: string,
  { name, run_id }: SaveReportSnapshot,
): Promise<ReportSnapshot | ReportRefusal> {
  const opened = await openSnapshot(db, person, site, id);
  if (!opened?.row.mine) return NOT_FOUND;
  return opened.row.name === name && opened.row.run_id === run_id
    ? snapshotOf(opened)
    : CHANGED;
}

async function readersOf(db: Db, snapshot: string): Promise<Readers> {
  const { rows } = await db.query<ReportSnapshotPerson>(
    `SELECT r.person_id, p.name
     FROM report_snapshot_reader r JOIN person p ON p.id = r.person_id
     WHERE r.snapshot_id = $1 AND r.deleted_at IS NULL
     ORDER BY lower(p.name), r.person_id`,
    [snapshot],
  );
  return { readers: rows };
}

/** Reports kept as they were; every call checks the person may open the site, the report and the snapshot now. */
export function createReportSnapshotsService({
  pool,
  now = Date.now,
}: {
  pool: Pool;
  now?: () => number;
}) {
  /** Reads or changes who a snapshot is open to, holding it, for its captor only. */
  function asCaptor(
    person: string,
    site: string,
    id: string,
    use: (
      tx: ActorTx,
      held: HeldRoles,
      report: string,
    ) => Promise<Readers | ReportRefusal>,
  ): Promise<Readers | ReportRefusal> {
    return withActor(pool, person, async (tx) => {
      const { client } = tx;
      const held = await readablePmSite(client, person, site);
      if (!held) return NOT_FOUND;
      await client.query(
        "SELECT 1 FROM report_snapshot WHERE id = $1 FOR UPDATE",
        [id],
      );
      const { rows } = await client.query<HeadRow>(
        `SELECT h.* FROM (${OPEN_TO}) h WHERE h.id = $3`,
        [site, person, id],
      );
      const row = rows[0];
      if (!row) return NOT_FOUND;
      return row.mine
        ? use(tx, held, row.report_id)
        : { error: "access_refused" };
    });
  }

  return {
    async list(
      person: string,
      site: string,
      report: string,
    ): Promise<{ snapshots: ReportSnapshotHead[] } | ReportRefusal> {
      if (!(await readablePmSite(pool, person, site))) return NOT_FOUND;
      const source = await pool.query(
        `SELECT 1 FROM report WHERE id = $1 AND site_id = $2
           AND hum_report_access(id, $3) IS NOT NULL`,
        [report, site, person],
      );
      if (!source.rowCount) return NOT_FOUND;
      const { rows } = await pool.query<HeadRow>(
        `SELECT h.* FROM (${OPEN_TO}) h WHERE h.report_id = $3
         ORDER BY h.created_at DESC, h.id`,
        [site, person, report],
      );
      return { snapshots: rows.map(headOf) };
    },

    async read(
      person: string,
      site: string,
      id: string,
      limit?: number,
    ): Promise<ReportSnapshot | ReportRefusal> {
      const opened = await openSnapshot(pool, person, site, id);
      return opened ? snapshotOf(opened, limit) : NOT_FOUND;
    },

    async evidence(
      person: string,
      site: string,
      id: string,
      chart: string,
      ask: ReportEvidenceAsk,
    ): Promise<ReportEvidencePage | ReportRefusal> {
      const opened = await openSnapshot(pool, person, site, id);
      const result = opened?.content?.results.find(
        (each) => each.chart.id === chart,
      );
      return result ? reportEvidencePage(result, ask) : NOT_FOUND;
    },

    /** Keeps the results of the person's finished run. A repeat answers with the snapshot it made. */
    async capture(
      person: string,
      site: string,
      id: string,
      asked: SaveReportSnapshot,
    ): Promise<ReportSnapshot | ReportRefusal> {
      try {
        return await withActor(pool, person, async (tx) => {
          const { client } = tx;
          await client.query("SELECT 1 FROM person WHERE id = $1 FOR SHARE", [
            person,
          ]);
          if (!(await readablePmSite(client, person, site))) return NOT_FOUND;
          const taken = await client.query(
            "SELECT 1 FROM report_snapshot WHERE id = $1",
            [id],
          );
          if (taken.rowCount) return repeated(client, person, site, id, asked);

          const mine = [asked.run_id, site, person];
          const source = await client.query<{ report_id: string | null }>(
            `SELECT report_id FROM report_run
             WHERE id = $1 AND site_id = $2 AND person_id = $3`,
            mine,
          );
          if (!source.rows[0]) return NOT_FOUND;
          const { report_id } = source.rows[0];
          if (report_id === null) return NOTHING;
          await shareReport(client, report_id);
          const { rows } = await client.query<{
            definition: unknown;
            finished_at: Date | null;
            results: unknown;
          }>(
            `SELECT definition, finished_at,
               CASE WHEN state = 'ready' AND expires_at > $4
                 THEN content END AS results
             FROM report_run
             WHERE id = $1 AND site_id = $2 AND person_id = $3
               AND hum_report_access(report_id, $3) IS NOT NULL
             FOR SHARE`,
            [...mine, new Date(now())],
          );
          const run = rows[0];
          if (!run) return NOT_FOUND;
          if (run.results === null) return NOTHING;
          const { definition, results } = parseReportSnapshotContent({
            definition: run.definition,
            results: run.results,
          });
          const targetUnknown = results.some(
            (result) =>
              result.source === "pm_compliance" &&
              result.compliance.target === undefined,
          );
          if (targetUnknown) return NOTHING;
          await createRecord(tx, "report_snapshot", {
            id,
            site_id: site,
            person_id: person,
            report_id,
            run_id: asked.run_id,
            name: asked.name,
            prepared_at: run.finished_at,
            definition: JSON.stringify(definition),
            results: JSON.stringify(results),
          });
          return repeated(client, person, site, id, asked);
        });
      } catch (err) {
        if (brokenConstraint(err) === "report_snapshot_pkey")
          return repeated(pool, person, site, id, asked);
        throw err;
      }
    },

    readers: (person: string, site: string, id: string) =>
      asCaptor(person, site, id, ({ client }) => readersOf(client, id)),

    /** Opens the snapshot to one person who can open its report now. */
    addReader: (person: string, site: string, id: string, reader: string) =>
      asCaptor(person, site, id, async (tx, held, report) => {
        const { client } = tx;
        const source = await client.query<{ access: string | null }>(
          "SELECT hum_report_access($1, $2) AS access",
          [report, reader],
        );
        if (
          reader === person ||
          !source.rows[0]?.access ||
          !(await readablePmSite(client, reader, site))
        )
          return { error: "person_not_here" };
        const { readers } = await readersOf(client, id);
        if (!readers.some(({ person_id }) => person_id === reader)) {
          await actAs(tx, held, "readSiteRecords");
          await createRecord(tx, "report_snapshot_reader", {
            site_id: site,
            snapshot_id: id,
            person_id: reader,
          });
        }
        return readersOf(client, id);
      }),

    removeReader: (person: string, site: string, id: string, reader: string) =>
      asCaptor(person, site, id, async (tx, held) => {
        const { client } = tx;
        const { rows } = await client.query<{ id: string }>(
          `SELECT id FROM report_snapshot_reader
           WHERE snapshot_id = $1 AND person_id = $2 AND deleted_at IS NULL`,
          [id, reader],
        );
        if (rows[0]) {
          await actAs(tx, held, "readSiteRecords");
          await removeRecord(tx, "report_snapshot_reader", rows[0].id);
        }
        return readersOf(client, id);
      }),
  };
}
