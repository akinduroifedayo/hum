import type { HomeFilterField, ReportRecordField } from "@hum/session";
import type { Pool, PoolClient } from "pg";

/** The kinds of record a filter names. */
type SiteRecordField = ReportRecordField | Exclude<HomeFilterField, "priority">;

const SITE_RECORDS_INCLUDING_REMOVED: Record<SiteRecordField, string> = {
  asset: "SELECT id FROM asset WHERE id = ANY($1::uuid[]) AND site_id = $2",
  asset_type: `SELECT t.id FROM asset_type t JOIN site s ON s.id = $2
     WHERE t.id = ANY($1::uuid[]) AND t.organisation_id = s.organisation_id`,
  location:
    "SELECT id FROM location WHERE id = ANY($1::uuid[]) AND site_id = $2",
  crew: "SELECT id FROM site_crew WHERE id = ANY($1::uuid[]) AND site_id = $2",
  plan: "SELECT id FROM pm WHERE id = ANY($1::uuid[]) AND site_id = $2",
  storeroom:
    "SELECT id FROM storeroom WHERE id = ANY($1::uuid[]) AND site_id = $2",
  part: `SELECT p.id FROM part p JOIN site s ON s.id = $2
     WHERE p.id = ANY($1::uuid[]) AND p.organisation_id = s.organisation_id
       AND (p.site_id IS NULL OR p.site_id = s.id)`,
  assignee: `SELECT p.id FROM person p JOIN site s ON s.id = $2
     WHERE p.id = ANY($1::uuid[]) AND p.organisation_id = s.organisation_id
       AND (p.company_role IS NOT NULL
         OR EXISTS (SELECT 1 FROM site_member m
                    WHERE m.site_id = s.id AND m.person_id = p.id::text)
         OR EXISTS (SELECT 1 FROM work_order w
                    WHERE w.site_id = s.id
                      AND (w.lead_id::text = p.id::text
                        OR w.assignee_ids @> to_jsonb(p.id::text))))`,
};

/** Whether the site has every record named, counting removed ones. */
export async function recordsHere(
  db: Pool | PoolClient,
  site: string,
  records: readonly { field: SiteRecordField; id: string }[],
): Promise<boolean> {
  const wanted = new Map<SiteRecordField, Set<string>>();
  for (const { field, id } of records)
    wanted.set(field, (wanted.get(field) ?? new Set<string>()).add(id));
  for (const [field, ids] of wanted) {
    const found = await db.query(SITE_RECORDS_INCLUDING_REMOVED[field], [
      [...ids],
      site,
    ]);
    if (found.rowCount !== ids.size) return false;
  }
  return true;
}
