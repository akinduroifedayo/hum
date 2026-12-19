import type { Pool } from "pg";

export async function readStockTargetSuggestion(
  pool: Pool,
  site: string,
  part: string,
  room: string,
  at: Date,
) {
  const { rows } = await pool.query<{
    from_day: string;
    through_day: string;
    from: Date;
    until: Date;
    placement_day: string | null;
    issue_days: number;
    active_blocks: number;
    net_used: string;
    lead_days: number | null;
    minimum: string | null;
    maximum: string | null;
  }>(
    `WITH place AS (
       SELECT s.time_zone, ($4::timestamptz AT TIME ZONE s.time_zone)::date AS today
       FROM site s
       JOIN storeroom r ON r.site_id = s.id AND r.id = $3 AND r.deleted_at IS NULL
       JOIN part p ON p.organisation_id = s.organisation_id AND p.id = $2
         AND (p.site_id IS NULL OR p.site_id = s.id) AND p.deleted_at IS NULL
       WHERE s.id = $1 AND s.deleted_at IS NULL
     ), bins AS (
       SELECT b.id, b.created_at
       FROM part_bin b
       WHERE b.site_id = $1 AND b.part_id = $2 AND b.storeroom_id = $3
     ), period AS (
       SELECT time_zone, today - 90 AS first_day, today - 1 AS last_day,
              (today - 90)::timestamp AT TIME ZONE time_zone AS starts_at,
              today::timestamp AT TIME ZONE time_zone AS ends_at
       FROM place
     ), evidence AS (
       SELECT count(DISTINCT day) FILTER (WHERE issued)::int AS issue_days,
              count(DISTINCT ((day - first_day) / 30)) FILTER (WHERE issued)::int AS active_blocks,
              coalesce(sum(quantity), 0.000) AS net
       FROM (
         SELECT (m.made_at AT TIME ZONE p.time_zone)::date AS day, p.first_day,
                m.issue_id IS NULL AS issued,
                CASE WHEN m.issue_id IS NULL THEN m.quantity ELSE -m.quantity END AS quantity
         FROM period p CROSS JOIN bins b
         JOIN part_movement m ON m.part_bin_id = b.id
         WHERE m.site_id = $1 AND m.made_at >= p.starts_at AND m.made_at < p.ends_at
       ) movements
     ), inputs AS (
       SELECT p.*, e.*,
              (SELECT (min(b.created_at) AT TIME ZONE p.time_zone)::date FROM bins b) AS placement,
              (SELECT pv.lead_time_days
               FROM part_vendor pv JOIN vendor v ON v.id = pv.vendor_id AND v.deleted_at IS NULL
               WHERE pv.site_id = $1 AND pv.part_id = $2 AND pv.is_preferred
                 AND pv.deleted_at IS NULL) AS lead_days
       FROM period p CROSS JOIN evidence e
     )
     SELECT first_day::text AS from_day, last_day::text AS through_day,
            starts_at AS "from", ends_at AS until, placement::text AS placement_day,
            issue_days, active_blocks, net::text AS net_used, lead_days,
            CASE WHEN placement <= first_day AND issue_days >= 3 AND active_blocks >= 2
                 AND net > 0 AND lead_days IS NOT NULL
                 THEN ceil(net * (lead_days + 7) / 90)::text END AS minimum,
            CASE WHEN placement <= first_day AND issue_days >= 3 AND active_blocks >= 2
                 AND net > 0 AND lead_days IS NOT NULL
                 THEN ceil(net * (lead_days + 37) / 90)::text END AS maximum
     FROM inputs`,
    [site, part, room, at],
  );
  const row = rows[0];
  if (!row) return { error: "not_found" } as const;
  return {
    ...row,
    observed_at: at.toISOString(),
    minimum: row.minimum === null ? null : Number(row.minimum),
    maximum: row.maximum === null ? null : Number(row.maximum),
  };
}
