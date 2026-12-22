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
  ids: readonly string[],
): Promise<Map<string, SavedReport>> {
  const { rows } = await db.query<ReportRow>(
    `SELECT r.id, r.version, r.name, r.definition, may.access
     FROM report r, hum_report_access(r.id, $3) AS may(access)
     WHERE r.id = ANY($1::uuid[]) AND r.site_id = $2
       AND may.access IS NOT NULL`,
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
