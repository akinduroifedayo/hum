/**
 * The query for a site's stock below its minimum, one row per part and
 * storeroom, for every screen that shows or counts it. A minimum is enough
 * here; `part_stock_below_minimum` also needs a maximum, to raise an alert and
 * suggest a purchase.
 */
export const stockBelowMinimum = (site: string) => `
  SELECT t.id AS target_id, t.part_id, t.storeroom_id, t.minimum, t.maximum,
         sum(pb.on_hand - pb.reserved) AS available
  FROM part_stock_target t
  JOIN part p ON p.id = t.part_id AND p.deleted_at IS NULL
  JOIN storeroom r ON r.id = t.storeroom_id AND r.deleted_at IS NULL
  JOIN part_bin pb ON pb.site_id = t.site_id AND pb.part_id = t.part_id
    AND pb.storeroom_id = t.storeroom_id AND pb.deleted_at IS NULL
  JOIN storeroom_bin b ON b.id = pb.bin_id AND b.deleted_at IS NULL
  WHERE t.site_id = ${site} AND t.minimum IS NOT NULL
  GROUP BY t.id
  HAVING sum(pb.on_hand - pb.reserved) < t.minimum`;
