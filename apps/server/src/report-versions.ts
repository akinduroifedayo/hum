import {
  compareReportContent,
  parsePastReportDefinition,
  type ReportRefusal,
  type ReportVersion,
  type ReportVersions,
  type RestoreReport,
  resolvedReportDefinition,
  resolveReportDefinition,
  type SavedReport,
  type SavedReportDraft,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { pmShared } from "./pms.ts";
import { shareReports } from "./report-access.ts";
import {
  editable,
  planHere,
  type ReportBuilderService,
  type RunPlan,
} from "./report-builder.ts";

const { readablePmSite } = pmShared;

type Db = Pool | PoolClient;

const NOT_FOUND: ReportRefusal = { error: "not_found" };
const PAGE = 50;

export type ReportVersionsService = ReturnType<
  typeof createReportVersionsService
>;

interface Row {
  revision: number;
  name: string;
  definition: unknown;
  was_name: string | null;
  was_definition: unknown;
  at: Date;
  by_name: string | null;
}

/** Each publication of report `$1`, so no transfer: the audit trail keeps every one whole. */
const PUBLISHED = `
  SELECT (after_value ->> 'version')::int AS revision,
    after_value ->> 'name' AS name, after_value -> 'definition' AS definition,
    before_value ->> 'name' AS was_name,
    before_value -> 'definition' AS was_definition,
    created_at AS at, actor_name AS by_name
  FROM audit_entry
  WHERE table_name = 'report' AND record_id = $1
    AND action IN ('create', 'update')
    AND (before_value IS NULL
      OR before_value ->> 'person_id' = after_value ->> 'person_id')`;

function versionOf(row: Row): ReportVersion {
  const { revision, name } = row;
  const definition = parsePastReportDefinition(row.definition);
  return {
    revision,
    name,
    at: row.at.toISOString(),
    by: row.by_name,
    changes:
      row.was_name === null
        ? null
        : compareReportContent(
            {
              name: row.was_name,
              definition: parsePastReportDefinition(row.was_definition),
            },
            { name, definition },
          ),
    definition,
  };
}

async function versionAt(
  db: Db,
  report: string,
  revision: number,
): Promise<ReportVersion | null> {
  const { rows } = await db.query<Row>(
    `${PUBLISHED} AND (after_value ->> 'version')::int = $2::bigint`,
    [report, revision],
  );
  return rows[0] ? versionOf(rows[0]) : null;
}

/** The report, for a person who may edit it now: only they read its past. */
async function withHistory(
  db: Db,
  person: string,
  site: string,
  id: string,
): Promise<SavedReport | ReportRefusal> {
  const target = await editable(db, person, site, id);
  return "error" in target ? target : (target.report ?? NOT_FOUND);
}

/** What a preview of a past version prepares. */
export async function reportVersionToRun(
  db: PoolClient,
  person: string,
  site: string,
  { report_id, revision }: { report_id: string; revision: number },
): Promise<RunPlan | ReportRefusal> {
  await shareReports(db, [report_id]);
  const report = await withHistory(db, person, site, report_id);
  if ("error" in report) return report;
  const version = await versionAt(db, report_id, revision);
  if (!version) return NOT_FOUND;
  const definition = resolvedReportDefinition(version.definition);
  if (!definition) return { error: "chart_unresolved" };
  return planHere(db, site, {
    report_id,
    name: version.name,
    definition: resolveReportDefinition(definition),
    published: false,
  });
}

/** A report's past publications, for its owner and editors; every call checks they are one now. */
export function createReportVersionsService({
  pool,
  reports,
}: {
  pool: Pool;
  reports: Pick<ReportBuilderService, "restoreDraft">;
}) {
  async function history(
    person: string,
    site: string,
    id: string,
  ): Promise<SavedReport | ReportRefusal> {
    if (!(await readablePmSite(pool, person, site))) return NOT_FOUND;
    return withHistory(pool, person, site, id);
  }

  return {
    async list(
      person: string,
      site: string,
      id: string,
      before: number | null,
    ): Promise<ReportVersions | ReportRefusal> {
      const report = await history(person, site, id);
      if ("error" in report) return report;
      const { rows } = await pool.query<Row>(
        `${PUBLISHED}
           AND ($2::bigint IS NULL OR (after_value ->> 'version')::int < $2)
         ORDER BY id DESC LIMIT $3`,
        [id, before, PAGE + 1],
      );
      const versions = rows.slice(0, PAGE).map((row) => {
        const { definition: _, ...summary } = versionOf(row);
        return summary;
      });
      return {
        versions,
        next: rows.length > PAGE ? (versions.at(-1)?.revision ?? null) : null,
      };
    },

    async open(
      person: string,
      site: string,
      id: string,
      revision: number,
    ): Promise<ReportVersion | ReportRefusal> {
      const report = await history(person, site, id);
      if ("error" in report) return report;
      return (await versionAt(pool, id, revision)) ?? NOT_FOUND;
    },

    /**
     * Puts a whole past version in the person's private draft, to preview and
     * publish like any other. An editor's keeps the name its owner gives it.
     */
    async restore(
      person: string,
      site: string,
      id: string,
      revision: number,
      { draft_id, ...draft }: RestoreReport,
    ): Promise<SavedReportDraft | ReportRefusal> {
      const report = await history(person, site, id);
      if ("error" in report) return report;
      const version = await versionAt(pool, id, revision);
      if (!version) return NOT_FOUND;
      return reports.restoreDraft(person, site, draft_id, {
        ...draft,
        report_id: id,
        name: report.access === "owner" ? version.name : report.name,
        definition: version.definition,
      });
    },
  };
}
