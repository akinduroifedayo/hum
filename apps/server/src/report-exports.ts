import { createRecord, updateRecord, withActor } from "@hum/db";
import { t as sessionText } from "@hum/i18n/session";
import type { LabelFonts } from "@hum/labels/pdf";
import { reportPdf } from "@hum/labels/report-pdf";
import {
  parseReportDefinition,
  previousReportResult,
  projectReportHandover,
  type ReportExport,
  type ReportExportEntry,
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
import { limitsOf } from "./backlog.ts";
import { emitEvent } from "./events.ts";
import type { OrganisationLogos } from "./organisation-logos.ts";
import { pmShared } from "./pms.ts";
import { brokenConstraint } from "./report-builder.ts";
import {
  type LabourView,
  reportResultsNow,
  withholdsLabour,
} from "./report-cost.ts";
import {
  type ReportExportInput,
  type ReportHandoverExport,
  reportDetailCsv,
  reportHandoverPdfContent,
  reportPdfContent,
  reportSummaryCsv,
} from "./report-export-content.ts";
import {
  type CheckedHandover,
  checkedHandover,
  handoverOpen,
} from "./report-handover.ts";
import { siteTargetsNow } from "./site-targets.ts";

const { readablePmSite } = pmShared;

type Db = Pool | PoolClient;

const LISTED_EXPORTS = 50;
const REPORTS_ACTOR = "system:reports";
const NOT_FOUND: ReportRefusal = { error: "not_found" };
const RUN_NOT_READY: ReportRefusal = { error: "run_not_ready" };
const EXPORT_ACTIVE: ReportRefusal = { error: "export_active" };
const CHANGED: ReportRefusal = { error: "changed" };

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

/** What a file holds: the chosen charts, or a handover and the charts it cites. */
type Contents =
  | { readonly charts: readonly string[] }
  | { readonly handover: string };

/** What an export was started with. A file made or handed over must still match it. */
interface StartedWith {
  charts: string[];
  labour_view: LabourView | null;
  handover_id: string | null;
  handover_digest: string | null;
}

const contentsOf = ({ charts, handover_id }: StartedWith): Contents =>
  handover_id === null ? { charts } : { handover: handover_id };

interface OwnRun {
  held: HeldRoles;
  report_id: string | null;
  name: string;
  definition: unknown;
  /** Finished, and its results not yet expired. */
  kept: boolean;
}

interface OpenRun extends OwnRun {
  charts: readonly string[];
  results: ReportResult[];
  labour: LabourView | null;
  handover: CheckedHandover | null;
}

/** Whether the handover still checks out as it did when the export started. */
const sameHandover = (
  { handover }: OpenRun,
  { handover_digest }: Pick<StartedWith, "handover_digest">,
) => (handover?.digest ?? null) === handover_digest;

interface RunRow {
  report_id: string | null;
  name: string;
  state: ReportRunState;
  expires_at: Date | null;
  definition: unknown;
}

interface ExportRow extends StartedWith {
  id: string;
  run_id: string;
  format: ReportExportFormat;
  handoff: ReportExportHandoff;
  state: ReportExportState;
  record_count: number;
  created_at: Date;
  finished_at: Date | null;
}

interface StoredExport {
  made: ReportExport;
  with: StartedWith;
}

interface ExportSource {
  input: ReportExportInput;
  handover: ReportHandoverExport | null;
  organisationId: string;
}

interface SiteRow {
  author: string;
  site: string;
  organisation_id: string;
  organisation: string;
  time_zone: string;
  target: number | null;
}

const withPrevious = (results: readonly ReportResult[]): ReportResult[] =>
  results.flatMap((result) => {
    const previous = previousReportResult(result);
    return previous ? [result, previous] : [result];
  });

/** Whether every record behind the results is still one of this site's. */
async function recordsHere(
  db: Db,
  site: string,
  results: readonly ReportResult[],
): Promise<boolean> {
  const orders = new Set<string>();
  const assets = new Set<string>();
  const plans = new Set<string>();
  const locations = new Set<string>();
  const storerooms = new Set<string>();
  const parts = new Set<string>();
  for (const result of withPrevious(results))
    switch (result.source) {
      case "backlog":
        for (const { id } of result.backlog.orders) orders.add(id);
        break;
      case "pm_compliance":
        for (const cycle of result.compliance.cycles) {
          plans.add(cycle.pm.id);
          assets.add(cycle.asset.id);
          if (cycle.work_order) orders.add(cycle.work_order.id);
        }
        break;
      case "asset_stops":
        for (const { asset, stops } of result.reliability.events) {
          assets.add(asset.id);
          for (const { work_order } of stops)
            if (work_order) orders.add(work_order.id);
        }
        break;
      case "maintenance_cost":
        for (const posting of result.cost.postings) {
          if (posting.work_order) orders.add(posting.work_order.id);
          for (const { id } of posting.assets) assets.add(id);
          for (const { id } of posting.locations) locations.add(id);
        }
        break;
      case "part_usage":
        for (const movement of result.usage.movements) {
          parts.add(movement.part.id);
          storerooms.add(movement.storeroom.id);
          if (movement.work_order) orders.add(movement.work_order.id);
          if (movement.asset) assets.add(movement.asset.id);
        }
        break;
      case "unavailable":
        break;
    }
  const { rows } = await db.query<{ here: number }>(
    `SELECT (
       (SELECT count(*) FROM work_order WHERE site_id = $1 AND id = ANY($2::uuid[]))
       + (SELECT count(*) FROM asset WHERE site_id = $1 AND id = ANY($3::uuid[]))
       + (SELECT count(*) FROM pm WHERE site_id = $1 AND id = ANY($4::uuid[]))
       + (SELECT count(*) FROM location WHERE site_id = $1 AND id = ANY($5::uuid[]))
       + (SELECT count(*) FROM storeroom WHERE site_id = $1 AND id = ANY($6::uuid[]))
       + (SELECT count(*) FROM part p JOIN site s ON s.id = $1
          WHERE p.id = ANY($7::uuid[]) AND p.organisation_id = s.organisation_id
            AND (p.site_id IS NULL OR p.site_id = s.id))
     )::int AS here`,
    [
      site,
      [...orders],
      [...assets],
      [...plans],
      [...locations],
      [...storerooms],
      [...parts],
    ],
  );
  const behind = [orders, assets, plans, locations, storerooms, parts];
  return rows[0]?.here === behind.reduce((sum, { size }) => sum + size, 0);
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
     UNION ALL SELECT id::text, concat_ws(' ', code, title) FROM pm
       WHERE site_id = $1 AND id = ANY($2::uuid[])
     UNION ALL SELECT id::text, name FROM storeroom
       WHERE site_id = $1 AND id = ANY($2::uuid[])
     UNION ALL SELECT p.id::text, concat_ws(' ', p.code, p.name) FROM part p
       JOIN site s ON s.id = $1 AND s.organisation_id = p.organisation_id
         AND (p.site_id IS NULL OR p.site_id = s.id)
       WHERE p.id = ANY($2::uuid[])
     UNION ALL SELECT a.id::text, a.name FROM asset_type a
       JOIN site s ON s.id = $1 AND s.organisation_id = a.organisation_id
       WHERE a.id = ANY($2::uuid[])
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
): Promise<StoredExport | null> {
  const { rows } = await db.query<ExportRow>(
    `SELECT id, run_id, format, handoff, state, record_count, charts,
       labour_view, handover_id, handover_digest, created_at, finished_at
     FROM report_export
     WHERE id = $1 AND run_id = $2 AND site_id = $3 AND person_id = $4`,
    [id, run, site, person],
  );
  if (!rows[0]) return null;
  const {
    created_at,
    finished_at,
    charts,
    labour_view,
    handover_id,
    handover_digest,
    ...row
  } = rows[0];
  return {
    made: {
      ...row,
      started_at: created_at.toISOString(),
      finished_at: finished_at?.toISOString() ?? null,
    },
    with: { charts, labour_view, handover_id, handover_digest },
  };
}

/** Whether the export holds labour cost its person may not see any more. */
const withheld = (
  db: Db,
  { person, site }: Job,
  { labour_view }: Pick<StartedWith, "labour_view">,
) => withholdsLabour(db, person, site, labour_view);

/**
 * Makes files from a person's finished report run outside the request. Access
 * is checked when an export starts, when it finishes and at every retrieval.
 * A file is kept as long as its run's results are.
 */
export function createReportExports({
  pool,
  fonts,
  logoOf = async () => null,
  backgroundAbove = BACKGROUND_EXPORT_ABOVE,
  staleAfterMs = STALE_EXPORT_MS,
  now = Date.now,
  schedule = (job) => setImmediate(job),
}: {
  pool: Pool;
  fonts: () => Promise<LabelFonts>;
  /** Asked only for the organisation of the site the run belongs to. */
  logoOf?: OrganisationLogos;
  /** Above this many records the person is told when the file is finished. */
  backgroundAbove?: number;
  staleAfterMs?: number;
  now?: () => number;
  schedule?: (job: () => void) => void;
}) {
  const running = new Set<Promise<void>>();

  /** The person's run, while they may still open what it was prepared from. */
  async function ownRun(
    db: Db,
    { person, site, run }: Job,
  ): Promise<OwnRun | null> {
    const held = await readablePmSite(db, person, site);
    if (!held) return null;
    const { rows } = await db.query<RunRow>(
      `SELECT report_id, name, state, expires_at, definition FROM report_run
       WHERE id = $1 AND site_id = $2 AND hum_report_run_open(id, $3)`,
      [run, site, person],
    );
    const row = rows[0];
    if (!row) return null;
    const { report_id, name, definition } = row;
    const kept =
      row.state === "ready" &&
      row.expires_at !== null &&
      row.expires_at.getTime() > now();
    return { held, report_id, name, definition, kept };
  }

  /** The handover against everything the run found that its person may see now. */
  async function handoverIn(
    db: Db,
    { person, site, run }: Job,
    id: string,
    report_id: string | null,
    content: ReportResult[],
  ): Promise<CheckedHandover | null> {
    const seen = await reportResultsNow(db, person, site, content);
    if (!seen) return null;
    const { results } = seen;
    return checkedHandover(db, person, site, id, {
      id: run,
      report_id,
      results,
    });
  }

  /** The results a file of these contents needs, or why it can't be made now. */
  async function openRun(
    db: Db,
    job: Job,
    contents: Contents,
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
    let charts: readonly string[];
    let handover: CheckedHandover | null = null;
    if ("handover" in contents) {
      const { report_id } = own;
      const id = contents.handover;
      handover = await handoverIn(db, job, id, report_id, content);
      if (!handover) return NOT_FOUND;
      const { summary } = handover.handover;
      charts = [...new Set(summary.map(({ chart }) => chart))];
    } else charts = contents.charts;
    const chosen = content.filter(({ chart }) => charts.includes(chart.id));
    if (chosen.length !== charts.length) return NOT_FOUND;
    const seen = await reportResultsNow(db, job.person, job.site, chosen);
    if (!seen) return NOT_FOUND;
    return (await recordsHere(db, job.site, seen.results))
      ? { ...own, ...seen, charts, handover }
      : CHANGED;
  }

  /** The run a file may be handed over from now, or why it can't be. */
  async function openFile(
    db: Db,
    job: Job,
    asked: StartedWith,
  ): Promise<OpenRun | ReportRefusal> {
    const open = await openRun(db, job, contentsOf(asked));
    if ("error" in open) return open;
    return !sameHandover(open, asked) || (await withheld(db, job, asked))
      ? CHANGED
      : open;
  }

  /**
   * The export to answer with; its record count alone can tell of labour. One
   * of a discarded or closed handover is gone with it, and one is `ready` only
   * while its file would be handed over.
   */
  async function shownExport(
    db: Db,
    job: Job,
  ): Promise<ReportExport | ReportRefusal> {
    if (!(await ownRun(db, job))) return NOT_FOUND;
    const stored = await exportOf(db, job);
    if (!stored) return NOT_FOUND;
    const { made, with: asked } = stored;
    const { handover_id } = asked;
    if (
      handover_id !== null &&
      !(await handoverOpen(db, job.person, job.site, handover_id))
    )
      return NOT_FOUND;
    if (await withheld(db, job, asked)) return CHANGED;
    if (made.state !== "ready") return made;
    const open = await openFile(db, job, asked);
    if (!("error" in open)) return made;
    return open.error === "run_not_ready"
      ? { ...made, state: "expired" }
      : open;
  }

  /** What to make the file from; null once it can't be what was asked for. */
  async function inputOf(
    job: Job,
    asked: StartedWith,
  ): Promise<ExportSource | null> {
    const open = await openRun(pool, job, contentsOf(asked));
    if (
      "error" in open ||
      open.labour !== asked.labour_view ||
      !sameHandover(open, asked)
    )
      return null;
    const { name, definition, results, handover, labour } = open;
    const { rows } = await pool.query<SiteRow>(
      `SELECT s.name AS site, o.id::text AS organisation_id,
         o.name AS organisation, s.time_zone,
         s.pm_compliance_target AS target, p.name AS author
       FROM site s JOIN organisation o ON o.id = s.organisation_id
       JOIN person p ON p.id = $2
       WHERE s.id = $1`,
      [job.site, job.person],
    );
    const place = rows[0];
    const backlogLimits = await limitsOf(pool, job.site);
    const seesCost = labour !== null && labour !== "none";
    const siteTargets = await siteTargetsNow(pool, job.site, seesCost);
    return place && backlogLimits && siteTargets
      ? {
          input: {
            organisation: place.organisation,
            site: place.site,
            timeZone: place.time_zone,
            target: place.target,
            backlogLimits,
            siteTargets,
            name,
            pages: parseReportDefinition(definition).pages,
            results,
            names: await filterNames(pool, job.site, results),
            at: new Date(now()),
          },
          handover: handover && {
            author: place.author,
            shown: projectReportHandover(handover.handover, handover.run),
          },
          organisationId: place.organisation_id,
        }
      : null;
  }

  async function render(
    format: ReportExportFormat,
    { input, handover, organisationId }: ExportSource,
  ): Promise<Buffer> {
    switch (format) {
      case "summary_csv":
        return Buffer.from(reportSummaryCsv(input));
      case "detail_csv":
        return Buffer.from(reportDetailCsv(input));
      case "pdf":
        return Buffer.from(
          await reportPdf({
            ...(handover
              ? reportHandoverPdfContent(input, handover)
              : reportPdfContent(input)),
            fonts: await fonts(),
            logo: await logoOf(organisationId),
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
      const { rows } = await client.query<
        StartedWith & { record_count: number }
      >(
        `SELECT charts, record_count, labour_view, handover_id, handover_digest
         FROM report_export
         WHERE id = $1 AND state = 'preparing'
           AND ($2::timestamptz IS NULL OR updated_at < $2)
         FOR UPDATE`,
        [job.id, before ?? null],
      );
      const row = rows[0];
      if (!row) return;
      await client.query("SELECT set_config('hum.source', 'hum', true)");
      const ready =
        content !== null && !("error" in (await openFile(client, job, row)));
      await updateRecord(tx, "report_export", job.id, {
        state: ready ? "ready" : "failed",
        content: ready ? content : null,
        finished_at: new Date(now()),
      });
      if (row.record_count <= backgroundAbove) return;
      const about = {
        siteId: job.site,
        recordId: job.run,
        changed: [{ table: "report_export", id: job.id }],
      };
      await emitEvent(
        tx,
        ready
          ? { kind: "report_export_ready", ...about }
          : { kind: "report_export_failed", ...about },
      );
    });
  }

  async function prepare(job: Job): Promise<void> {
    const stored = await exportOf(pool, job);
    if (stored?.made.state !== "preparing") return;
    const from = await inputOf(job, stored.with);
    await settle(job, from && (await render(stored.made.format, from)));
  }

  function begin(job: Job): void {
    const work = new Promise<void>((resolve) => schedule(resolve))
      .then(() => prepare(job))
      .catch(async (err) => {
        console.error("report export failed:", err);
        await settle(job, null);
      })
      .catch((err) => console.error("could not fail report export:", err))
      .finally(() => running.delete(work));
    running.add(work);
  }

  const read = (
    person: string,
    site: string,
    run: string,
    id: string,
  ): Promise<ReportExport | ReportRefusal> =>
    shownExport(pool, { id, person, site, run });

  return {
    read,

    /**
     * The person's exports of this run, the newest first, without those they
     * cancelled. Says which charts were asked for, never what a file holds:
     * `read` checks that.
     */
    async list(
      person: string,
      site: string,
      run: string,
    ): Promise<{ exports: ReportExportEntry[] } | ReportRefusal> {
      const own = await ownRun(pool, { id: run, person, site, run });
      if (!own) return NOT_FOUND;
      const { rows } = await pool.query<
        Omit<ReportExportEntry, "left_out"> & Pick<StartedWith, "charts">
      >(
        `SELECT id, format, handoff, handover_id AS handover, charts
         FROM report_export
         WHERE run_id = $1 AND site_id = $2 AND person_id = $3
           AND state <> 'cancelled'
         ORDER BY created_at DESC, id
         LIMIT ${LISTED_EXPORTS}`,
        [run, site, person],
      );
      const all = parseReportDefinition(own.definition).charts;
      return {
        exports: rows.map(({ charts, ...entry }) => ({
          ...entry,
          left_out:
            entry.handover === null
              ? all.flatMap(({ id }) => (charts.includes(id) ? [] : [id]))
              : [],
        })),
      };
    },

    /** A repeat of a start that already landed answers with that export. */
    async start(
      person: string,
      site: string,
      run: string,
      asked: StartReportExport,
    ): Promise<ReportExport | ReportRefusal> {
      const { id, format, handoff } = asked;
      const job = { id, person, site, run };
      try {
        const started = await withActor(pool, person, async (tx) => {
          const { client } = tx;
          await holdRun(client, job);
          if (await exportOf(client, job)) {
            const known = await shownExport(client, job);
            return "error" in known ? known : { made: known, begins: false };
          }
          const open = await openRun(client, job, asked);
          if ("error" in open) return open;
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
            charts: open.charts,
            handover_id: open.handover?.handover.id ?? null,
            handover_digest: open.handover?.digest ?? null,
            record_count: withPrevious(open.results).reduce(
              (count, result) => count + reportEvidence(result).length,
              0,
            ),
            labour_view: open.labour,
          });
          const made = await shownExport(client, job);
          return "error" in made ? made : { made, begins: true };
        });
        if ("error" in started) return started;
        if (started.begins) begin(job);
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
        return shownExport(client, job);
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
        const { rows } = await client.query<
          StartedWith & {
            format: ReportExportFormat;
            handoff: ReportExportHandoff;
            content: Uint8Array<ArrayBuffer> | null;
          }
        >(
          `SELECT format, handoff, charts, labour_view, handover_id,
             handover_digest, content
           FROM report_export
           WHERE id = $1 AND run_id = $2 AND site_id = $3 AND person_id = $4
           FOR UPDATE`,
          [id, run, site, person],
        );
        const row = rows[0];
        if (!row) return NOT_FOUND;
        const open = await openFile(client, job, row);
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
