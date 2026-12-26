import {
  parseSavedReport,
  type ReportAccess,
  type SavedReport,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";

export interface SavedRow {
  id: string;
  version: number;
  name: string;
  definition: unknown;
}

export const fieldsOf = ({ id, version, name, definition }: SavedRow) => ({
  id,
  revision: version,
  name,
  definition,
});

export interface ReportRow extends SavedRow {
  access: ReportAccess;
}
export const reportOf = (row: ReportRow): SavedReport =>
  parseSavedReport({ ...fieldsOf(row), access: row.access });

/** Those of these reports, as published, that are the person's own or shared with them now. */
export async function openReports(
  db: Pool | PoolClient,
  person: string,
  site: string,
  ids: readonly string[] | null,
): Promise<Map<string, SavedReport>> {
  const { rows } = await db.query<ReportRow>(
    `SELECT r.id, r.version, r.name, r.definition, may.access
     FROM report r, LATERAL (
       -- hum_report_reach deliberately leaves agents out of the people roster.
       -- A key gets only published site and role audiences, never its sponsor's grants.
       SELECT CASE WHEN EXISTS (SELECT 1 FROM agent WHERE id = $3) THEN
         CASE WHEN r.deleted_at IS NULL AND EXISTS (
           SELECT 1 FROM report_audience a
           JOIN site_member m ON m.site_id = a.site_id AND m.person_id = $3::uuid::text
           WHERE a.report_id = r.id AND a.site_id = r.site_id AND a.deleted_at IS NULL
             AND m.deleted_at IS NULL AND cardinality(m.roles) > 0
             AND (a.audience = 'site' OR (a.audience = 'role' AND a.role = ANY(m.roles)))
         ) AND NOT EXISTS (SELECT 1 FROM report_block b WHERE b.report_id = r.id
           AND b.person_id = $3 AND b.deleted_at IS NULL) THEN 'viewer' END
       ELSE hum_report_access(r.id, $3) END AS access
     ) may
     WHERE ($1::uuid[] IS NULL OR r.id = ANY($1)) AND r.site_id = $2
       AND may.access IS NOT NULL ORDER BY lower(r.name), r.id`,
    [ids, site, person],
  );
  return new Map(rows.map((row) => [row.id, reportOf(row)]));
}

/** The report as published, if it is the person's own or shared with them now. */
export const openReport = async (
  db: Pool | PoolClient,
  person: string,
  site: string,
  id: string,
): Promise<SavedReport | null> =>
  (await openReports(db, person, site, [id])).get(id) ?? null;

/**
 * Holds off publications and changes of access until this transaction ends,
 * while others may do the same. Read the person's access after it: a read in
 * the same statement could miss a revocation it waited for.
 */
export const shareReports = (client: PoolClient, ids: readonly string[]) =>
  client.query(
    "SELECT 1 FROM report WHERE id = ANY($1::uuid[]) ORDER BY id FOR SHARE",
    [ids],
  );
