import type { ApprovalReservedParts } from "@hum/session";
import type { Pool, PoolClient } from "pg";

/**
 * The parts reserved for a work order and what they come to at the site's own
 * cost, or else its preferred vendor's price.
 */
export async function reservedParts(
  db: Pool | PoolClient,
  site: string,
  order: string,
): Promise<ApprovalReservedParts> {
  const { rows } = await db.query<ApprovalReservedParts>(
    `WITH reserved AS (
       SELECT bin.part_id, sum(r.reserved) AS quantity
       FROM work_order_part_reservation r
       JOIN part_bin bin ON bin.id = r.part_bin_id AND bin.site_id = r.site_id
       WHERE r.site_id = $1 AND r.work_order_id = $2
         AND r.deleted_at IS NULL AND r.reserved > 0
       GROUP BY bin.part_id
     ), priced AS (
       SELECT r.part_id, r.quantity, part.name, part.stock_unit,
         coalesce(book.average_cost,
           round(preferred.last_price / preferred.pack_size, 4)) AS price
       FROM reserved r
       JOIN part ON part.id = r.part_id
       LEFT JOIN part_site_cost book ON book.site_id = $1 AND book.part_id = r.part_id
         AND book.has_cost_basis AND book.deleted_at IS NULL
       LEFT JOIN part_vendor preferred ON preferred.site_id = $1 AND preferred.part_id = r.part_id
         AND preferred.is_preferred AND preferred.deleted_at IS NULL
         AND EXISTS (SELECT 1 FROM vendor v WHERE v.id = preferred.vendor_id AND v.deleted_at IS NULL)
     )
     SELECT coalesce(jsonb_agg(jsonb_build_object('part_id', part_id, 'name', name,
         'quantity', quantity, 'unit', stock_unit) ORDER BY name, part_id), '[]') AS lines,
       round(sum(round(quantity * price, 4)), 2)::float8 AS amount,
       count(*) FILTER (WHERE price IS NULL)::int AS unpriced
     FROM priced`,
    [site, order],
  );
  return rows[0] as ApprovalReservedParts;
}
