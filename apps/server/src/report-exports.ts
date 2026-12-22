import { createRecord, withActor } from "@hum/db";
import { t as sessionText } from "@hum/i18n/session";
import type { LabelFonts } from "@hum/labels/pdf";
import { reportPdf } from "@hum/labels/report-pdf";
import {
  parseReportDefinition,
  type ReportExportFormat,
  type ReportExportRequest,
  type ReportRefusal,
  type ReportResult,
  type ReportRunState,
  reportEvidence,
  reportRecordFilters,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { actAs } from "./access.ts";
import { pmShared } from "./pms.ts";
import {
  type ReportExportInput,
  reportDetailCsv,
  reportPdfContent,
  reportSummaryCsv,
} from "./report-export-content.ts";

const { readablePmSite } = pmShared;

const NOT_FOUND: ReportRefusal = { error: "not_found" };

export type ReportExportsService = ReturnType<typeof createReportExports>;

export interface ReportExportFile {
  format: ReportExportFormat;
  body: string | Uint8Array;
}

interface RunRow {
  name: string;
  state: ReportRunState;
  expires_at: Date | null;
  definition: unknown;
  content: ReportResult[] | null;
}

interface SiteRow {
  site: string;
  organisation: string;
  time_zone: string;
  target: number | null;
}

/** Whether every record behind the results is still one of this site's. */
async function recordsHere(
  client: PoolClient,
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
  const { rows } = await client.query<{ here: number }>(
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
  client: PoolClient,
  site: string,
  results: readonly ReportResult[],
): Promise<Map<string, string>> {
  const ids = results.flatMap(({ chart }) =>
    reportRecordFilters(chart).map(({ id }) => id),
  );
  if (ids.length === 0) return new Map();
  const { rows } = await client.query<{ id: string; name: string }>(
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

/** Makes files from a person's finished report run, checking and logging each one. */
export function createReportExports({
  pool,
  fonts,
  now = Date.now,
}: {
  pool: Pool;
  fonts: () => Promise<LabelFonts>;
  now?: () => number;
}) {
  async function render(
    format: ReportExportFormat,
    input: ReportExportInput,
  ): Promise<ReportExportFile["body"]> {
    switch (format) {
      case "summary_csv":
        return reportSummaryCsv(input);
      case "detail_csv":
        return reportDetailCsv(input);
      case "pdf":
        return reportPdf({
          ...reportPdfContent(input),
          fonts: await fonts(),
        });
    }
  }

  return {
    /**
     * Holds the run until the file is logged. Taking away the person's access
     * ends the run, so it lands wholly before this, and is seen below, or
     * wholly after. The report itself isn't locked: a revocation holds it
     * while it waits for the run.
     */
    make(
      person: string,
      site: string,
      run: string,
      { format, handoff, charts }: ReportExportRequest,
    ): Promise<ReportExportFile | ReportRefusal> {
      return withActor(pool, person, async (tx) => {
        const { client } = tx;
        await client.query(
          `SELECT 1 FROM report_run
           WHERE id = $1 AND site_id = $2 AND person_id = $3 FOR SHARE`,
          [run, site, person],
        );
        const held = await readablePmSite(client, person, site);
        if (!held) return NOT_FOUND;
        const found = await client.query<RunRow>(
          `SELECT name, state, expires_at, definition, content FROM report_run
           WHERE id = $1 AND site_id = $2 AND person_id = $3
             AND (report_id IS NULL
               OR hum_report_access(report_id, $3) IS NOT NULL)`,
          [run, site, person],
        );
        const row = found.rows[0];
        if (!row) return NOT_FOUND;
        if (
          row.state !== "ready" ||
          !row.content ||
          !row.expires_at ||
          row.expires_at.getTime() <= now()
        )
          return { error: "run_not_ready" };
        const results = row.content.filter(({ chart }) =>
          charts.includes(chart.id),
        );
        if (results.length !== charts.length) return NOT_FOUND;
        if (!(await recordsHere(client, site, results)))
          return { error: "changed" };
        const places = await client.query<SiteRow>(
          `SELECT s.name AS site, o.name AS organisation, s.time_zone,
             s.pm_compliance_target AS target
           FROM site s JOIN organisation o ON o.id = s.organisation_id
           WHERE s.id = $1`,
          [site],
        );
        const place = places.rows[0];
        if (!place) return NOT_FOUND;
        const body = await render(format, {
          organisation: place.organisation,
          site: place.site,
          timeZone: place.time_zone,
          target: place.target,
          name: row.name,
          pages: parseReportDefinition(row.definition).pages,
          results,
          names: await filterNames(client, site, results),
          at: new Date(now()),
        });
        await actAs(tx, held, "readSiteRecords");
        await createRecord(tx, "report_export", {
          site_id: site,
          person_id: person,
          run_id: run,
          format,
          handoff,
          charts,
          record_count: results.reduce(
            (count, result) => count + reportEvidence(result).length,
            0,
          ),
        });
        return { format, body };
      });
    },
  };
}
