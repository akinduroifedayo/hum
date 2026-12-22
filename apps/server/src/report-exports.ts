import { createRecord, updateRecord, withActor } from "@hum/db";
import { t as sessionText } from "@hum/i18n/session";
import type { LabelFonts } from "@hum/labels/pdf";
import { reportPdf } from "@hum/labels/report-pdf";
import {
  parseReportDefinition,
  type ReportAccess,
  type ReportExport,
  type ReportExportFormat,
  type ReportExportHandoff,
  type ReportExportState,
  type ReportRefusal,
  type ReportResult,
  type ReportRunState,
  reportEvidence,
  reportRecordFilters,
  type StartReportExport,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { actAs, type HeldRoles } from "./access.ts";
import { BACKGROUND_EXPORT_ABOVE, STALE_EXPORT_MS } from "./audit.ts";
import { emitEvent } from "./events.ts";
import { pmShared } from "./pms.ts";
import { brokenConstraint } from "./report-builder.ts";
import {
  type ReportExportInput,
  reportDetailCsv,
  reportPdfContent,
  reportSummaryCsv,
} from "./report-export-content.ts";

const { readablePmSite } = pmShared;

type Db = Pool | PoolClient;

const REPORTS_ACTOR = "system:reports";
const NOT_FOUND: ReportRefusal = { error: "not_found" };
const RUN_NOT_READY: ReportRefusal = { error: "run_not_ready" };
const EXPORT_ACTIVE: ReportRefusal = { error: "export_active" };

export type ReportExportsService = ReturnType<typeof createReportExports>;

export interface ReportExportFile {
  format: ReportExportFormat;
  handoff: ReportExportHandoff;
  body: Uint8Array<ArrayBuffer>;
}

interface Job {
  id: string;
  person: string;
  site: string;
  run: string;
}

interface OwnRun {
  held: HeldRoles;
  name: string;
  definition: unknown;
  /** Finished, and its results not yet expired. */
  kept: boolean;
}

interface OpenRun extends OwnRun {
  results: ReportResult[];
}

interface RunRow {
  name: string;
  state: ReportRunState;
  expires_at: Date | null;
  definition: unknown;
  report_id: string | null;
  from_draft: boolean;
  access: ReportAccess | null;
}

interface ExportRow {
  id: string;
  run_id: string;
  format: ReportExportFormat;
  handoff: ReportExportHandoff;
  state: ReportExportState;
  record_count: number;
  created_at: Date;
  finished_at: Date | null;
}

interface SiteRow {
  site: string;
  organisation: string;
  time_zone: string;
  target: number | null;
}

/** Whether every record behind the results is still one of this site's. */
async function recordsHere(
  db: Db,
  site: string,
  results: readonly ReportResult[],
): Promise<boolean> {
  const orders = new Set<string>();
  const assets = new Set<string>();
  const plans = new Set<string>();
  for (const result of results) {
    if (result.source === "backlog")
      for (const { id } of result.backlog.orders) orders.add(id);
    if (result.source === "pm_compliance")
      for (const cycle of result.compliance.cycles) {
        plans.add(cycle.pm.id);
        assets.add(cycle.asset.id);
        if (cycle.work_order) orders.add(cycle.work_order.id);
      }
  }
  const { rows } = await db.query<{ here: number }>(
    `SELECT (
       (SELECT count(*) FROM work_order WHERE site_id = $1 AND id = ANY($2::uuid[]))
       + (SELECT count(*) FROM asset WHERE site_id = $1 AND id = ANY($3::uuid[]))
       + (SELECT count(*) FROM pm WHERE site_id = $1 AND id = ANY($4::uuid[]))
     )::int AS here`,
    [site, [...orders], [...assets], [...plans]],
  );
  return rows[0]?.here === orders.size + assets.size + plans.size;
}

async function filterNames(
  db: Db,
  site: string,
  results: readonly ReportResult[],
): Promise<Map<string, string>> {
  const ids = results.flatMap(({ chart }) =>
    reportRecordFilters(chart).map(({ id }) => id),
  );
  if (ids.length === 0) return new Map();
  const { rows } = await db.query<{ id: string; name: string }>(
    `SELECT id::text, concat_ws(' ', code, name) AS name FROM asset
       WHERE site_id = $1 AND id = ANY($2::uuid[])
     UNION ALL SELECT id::text, hum_location_name(location, $3) FROM location
       WHERE site_id = $1 AND id = ANY($2::uuid[])
     UNION ALL SELECT id::text, name FROM site_crew
       WHERE site_id = $1 AND id = ANY($2::uuid[])
     UNION ALL SELECT p.id::text, p.name FROM person p
       JOIN site s ON s.id = $1 AND s.organisation_id = p.organisation_id
       WHERE p.id = ANY($2::uuid[])`,
    [site, ids, sessionText("session.records.unplacedAssets")],
  );
  return new Map(rows.map(({ id, name }) => [id, name]));
}

/**
 * Holds the run until the transaction ends. Losing the site or the report ends
 * the run, so it lands wholly before this, and is seen by the reads after it,
 * or wholly after. The report itself isn't locked: a revocation holds it while
 * it waits for the run.
 */
const holdRun = (client: PoolClient, { run }: Job) =>
  client.query("SELECT 1 FROM report_run WHERE id = $1 FOR SHARE", [run]);

/** The person's export as stored, whatever they may read now. */
async function exportOf(
  db: Db,
  { id, person, site, run }: Job,
): Promise<ReportExport | null> {
  const { rows } = await db.query<ExportRow>(
    `SELECT id, run_id, format, handoff, state, record_count, created_at,
       finished_at
     FROM report_export
     WHERE id = $1 AND run_id = $2 AND site_id = $3 AND person_id = $4`,
    [id, run, site, person],
  );
  if (!rows[0]) return null;
  const { created_at, finished_at, ...row } = rows[0];
  return {
    ...row,
    started_at: created_at.toISOString(),
    finished_at: finished_at?.toISOString() ?? null,
  };
}

/**
 * Makes files from a person's finished report run outside the request. Access
 * is checked when an export starts, when it finishes and at every retrieval.
 * A file is kept as long as its run's results are.
 */
export function createReportExports({
  pool,
  fonts,
  backgroundAbove = BACKGROUND_EXPORT_ABOVE,
  staleAfterMs = STALE_EXPORT_MS,
  now = Date.now,
  schedule = (job) => setImmediate(job),
}: {
  pool: Pool;
  fonts: () => Promise<LabelFonts>;
  /** Above this many records the person is told when the file is finished. */
  backgroundAbove?: number;
  staleAfterMs?: number;
  now?: () => number;
  schedule?: (job: () => void) => void;
}) {
  const running = new Set<Promise<void>>();

  /**
   * The person's run, unless its report is closed to them now. A run of a
   * draft shows unpublished changes, so a viewer's access isn't enough.
   */
  async function ownRun(
    db: Db,
    { person, site, run }: Job,
  ): Promise<OwnRun | null> {
    const held = await readablePmSite(db, person, site);
    if (!held) return null;
    const { rows } = await db.query<RunRow>(
      `SELECT name, state, expires_at, definition, report_id, from_draft,
         hum_report_access(report_id, $3) AS access
       FROM report_run WHERE id = $1 AND site_id = $2 AND person_id = $3`,
      [run, site, person],
    );
    const row = rows[0];
    if (!row) return null;
    const { name, definition, access } = row;
    const closed = access === null || (row.from_draft && access === "viewer");
    if (row.report_id !== null && closed) return null;
    const kept =
      row.state === "ready" &&
      row.expires_at !== null &&
      row.expires_at.getTime() > now();
    return { held, name, definition, kept };
  }

  /** The chosen charts' results, or why they can't be exported now. */
  async function openRun(
    db: Db,
    job: Job,
    charts: readonly string[],
  ): Promise<OpenRun | ReportRefusal> {
    const own = await ownRun(db, job);
    if (!own) return NOT_FOUND;
    if (!own.kept) return RUN_NOT_READY;
    const { rows } = await db.query<{ content: ReportResult[] | null }>(
      "SELECT content FROM report_run WHERE id = $1",
      [job.run],
    );
    const content = rows[0]?.content;
    if (!content) return RUN_NOT_READY;
    const results = content.filter(({ chart }) => charts.includes(chart.id));
    if (results.length !== charts.length) return NOT_FOUND;
    return (await recordsHere(db, job.site, results))
      ? { ...own, results }
      : { error: "changed" };
  }

  async function inputOf(
    job: Job,
    charts: readonly string[],
  ): Promise<ReportExportInput | null> {
    const open = await openRun(pool, job, charts);
    if ("error" in open) return null;
    const { name, definition, results } = open;
    const { rows } = await pool.query<SiteRow>(
      `SELECT s.name AS site, o.name AS organisation, s.time_zone,
         s.pm_compliance_target AS target
       FROM site s JOIN organisation o ON o.id = s.organisation_id
       WHERE s.id = $1`,
      [job.site],
    );
    const place = rows[0];
    return place
      ? {
          organisation: place.organisation,
          site: place.site,
          timeZone: place.time_zone,
          target: place.target,
          name,
          pages: parseReportDefinition(definition).pages,
          results,
          names: await filterNames(pool, job.site, results),
          at: new Date(now()),
        }
      : null;
  }

  async function render(
    format: ReportExportFormat,
    input: ReportExportInput,
  ): Promise<Buffer> {
    switch (format) {
      case "summary_csv":
        return Buffer.from(reportSummaryCsv(input));
      case "detail_csv":
        return Buffer.from(reportDetailCsv(input));
      case "pdf":
        return Buffer.from(
          await reportPdf({
            ...reportPdfContent(input),
            fonts: await fonts(),
          }),
        );
    }
  }

  /** Keeps the finished file, or fails the export; one already ended stays as it is. */
  function settle(
    job: Job,
    content: Buffer | null,
    before?: Date,
  ): Promise<void> {
    return withActor(pool, REPORTS_ACTOR, async (tx) => {
      const { client } = tx;
      await holdRun(client, job);
      const { rows } = await client.query<{
        charts: string[];
        record_count: number;
      }>(
        `SELECT charts, record_count FROM report_export
         WHERE id = $1 AND state = 'preparing'
           AND ($2::timestamptz IS NULL OR updated_at < $2)
         FOR UPDATE`,
        [job.id, before ?? null],
      );
      const row = rows[0];
      if (!row) return;
      await client.query("SELECT set_config('hum.source', 'hum', true)");
      const ready =
        content !== null &&
        !("error" in (await openRun(client, job, row.charts)));
      await updateRecord(tx, "report_export", job.id, {
        state: ready ? "ready" : "failed",
        content: ready ? content : null,
        finished_at: new Date(now()),
      });
      if (row.record_count <= backgroundAbove) return;
      const about = { siteId: job.site, recordId: job.run };
      await emitEvent(
        tx,
        ready
          ? { kind: "report_export_ready", ...about }
          : { kind: "report_export_failed", ...about },
      );
    });
  }

  async function prepare(job: Job, asked: StartReportExport): Promise<void> {
    if ((await exportOf(pool, job))?.state !== "preparing") return;
    const input = await inputOf(job, asked.charts);
    await settle(job, input && (await render(asked.format, input)));
  }

  function begin(job: Job, asked: StartReportExport): void {
    const work = new Promise<void>((resolve) => schedule(resolve))
      .then(() => prepare(job, asked))
      .catch(async (err) => {
        console.error("report export failed:", err);
        await settle(job, null);
      })
      .catch((err) => console.error("could not fail report export:", err))
      .finally(() => running.delete(work));
    running.add(work);
  }

  async function read(
    person: string,
    site: string,
    run: string,
    id: string,
  ): Promise<ReportExport | ReportRefusal> {
    const job = { id, person, site, run };
    const own = await ownRun(pool, job);
    if (!own) return NOT_FOUND;
    const made = await exportOf(pool, job);
    if (!made) return NOT_FOUND;
    return made.state === "ready" && !own.kept
      ? { ...made, state: "expired" }
      : made;
  }

  return {
    read,

    /** A repeat of a start that already landed answers with that export. */
    async start(
      person: string,
      site: string,
      run: string,
      asked: StartReportExport,
    ): Promise<ReportExport | ReportRefusal> {
      const { id, format, handoff, charts } = asked;
      const job = { id, person, site, run };
      try {
        const started = await withActor(pool, person, async (tx) => {
          const { client } = tx;
          await holdRun(client, job);
          const open = await openRun(client, job, charts);
          if ("error" in open) return open;
          const known = await exportOf(client, job);
          if (known) return { made: known, begins: false };
          const active = await client.query(
            `SELECT 1 FROM report_export
             WHERE person_id = $1 AND state = 'preparing'`,
            [person],
          );
          if (active.rowCount) return EXPORT_ACTIVE;
          await actAs(tx, open.held, "readSiteRecords");
          await createRecord(tx, "report_export", {
            id,
            site_id: site,
            person_id: person,
            run_id: run,
            format,
            handoff,
            charts,
            record_count: open.results.reduce(
              (count, result) => count + reportEvidence(result).length,
              0,
            ),
          });
          const made = await exportOf(client, job);
          return made ? { made, begins: true } : NOT_FOUND;
        });
        if ("error" in started) return started;
        if (started.begins) begin(job, asked);
        return started.made;
      } catch (err) {
        switch (brokenConstraint(err)) {
          case "report_export_one_active":
            return EXPORT_ACTIVE;
          case "report_export_pkey":
            return read(person, site, run, id);
        }
        throw err;
      }
    },

    /** Stops the export for good; one already finished stays as it is. */
    cancel(
      person: string,
      site: string,
      run: string,
      id: string,
    ): Promise<ReportExport | ReportRefusal> {
      const job = { id, person, site, run };
      return withActor(pool, person, async (tx) => {
        const { client } = tx;
        const own = await ownRun(client, job);
        if (!own) return NOT_FOUND;
        const open = await client.query(
          `SELECT 1 FROM report_export
           WHERE id = $1 AND run_id = $2 AND person_id = $3
             AND state = 'preparing' FOR UPDATE`,
          [id, run, person],
        );
        if (open.rowCount) {
          await actAs(tx, own.held, "readSiteRecords");
          await updateRecord(tx, "report_export", id, {
            state: "cancelled",
            finished_at: new Date(now()),
          });
        }
        return (await exportOf(client, job)) ?? NOT_FOUND;
      });
    },

    /** The finished file, checked again and logged each time it is handed over. */
    file(
      person: string,
      site: string,
      run: string,
      id: string,
    ): Promise<ReportExportFile | ReportRefusal> {
      const job = { id, person, site, run };
      return withActor(pool, person, async (tx) => {
        const { client } = tx;
        await holdRun(client, job);
        const { rows } = await client.query<{
          format: ReportExportFormat;
          handoff: ReportExportHandoff;
          charts: string[];
          content: Uint8Array<ArrayBuffer> | null;
        }>(
          `SELECT format, handoff, charts, content FROM report_export
           WHERE id = $1 AND run_id = $2 AND site_id = $3 AND person_id = $4
           FOR UPDATE`,
          [id, run, site, person],
        );
        const row = rows[0];
        if (!row) return NOT_FOUND;
        const open = await openRun(client, job, row.charts);
        if ("error" in open) return open;
        const { format, handoff, content } = row;
        if (!content) return { error: "export_not_ready" };
        await actAs(tx, open.held, "readSiteRecords");
        await updateRecord(tx, "report_export", id, {
          retrieved_at: new Date(now()),
        });
        return { format, handoff, body: content };
      });
    },

    /** Fails exports no process finished in time. Files go with their run's results. */
    async sweep(): Promise<void> {
      const before = new Date(now() - staleAfterMs);
      const stale = await pool.query<Job>(
        `SELECT id, person_id AS person, site_id AS site, run_id AS run
         FROM report_export WHERE state = 'preparing' AND updated_at < $1`,
        [before],
      );
      for (const job of stale.rows) await settle(job, null, before);
    },

    /** Resolves when no export is going in this process (tests). */
    async idle(): Promise<void> {
      while (running.size > 0) await Promise.all([...running]);
    },
  };
}
