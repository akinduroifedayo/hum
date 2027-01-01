import type { Pool, PoolClient } from "pg";

/** A live site's time zone and when its records start; null for any other. */
export async function siteHistory(
  db: Pool | PoolClient,
  site: string,
): Promise<{ time_zone: string; recorded_from: string | null } | null> {
  const { rows } = await db.query<{
    time_zone: string;
    recorded_from: Date | null;
  }>(
    `SELECT time_zone, (SELECT e.created_at FROM audit_entry e
       WHERE e.site_id = s.id ORDER BY e.id LIMIT 1) AS recorded_from
     FROM site s WHERE s.id = $1 AND s.deleted_at IS NULL`,
    [site],
  );
  const row = rows[0];
  return row
    ? {
        time_zone: row.time_zone,
        recorded_from: row.recorded_from?.toISOString() ?? null,
      }
    : null;
}
