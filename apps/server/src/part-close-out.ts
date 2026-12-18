import type { PartUsed } from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { quantityFromMillis, quantityMillis } from "./stock-quantity.ts";

interface CatalogueLine {
  part_id: string;
  name: string;
  code: string;
  asset_id: string | null;
  issued: number;
  returned: number;
}

const normalise = (value: string) =>
  value.normalize("NFKC").trim().toLowerCase();

export function reconcileCloseOutParts(
  issued: readonly CatalogueLine[],
  typed: readonly PartUsed[],
) {
  const remaining = issued.map((line) => quantityMillis(line.issued));
  const typedUnmatched = typed.flatMap((line) => {
    const name = normalise(line.name);
    const matches = issued.flatMap((part, index) =>
      (line.asset_id === undefined || line.asset_id === part.asset_id) &&
      [part.name, part.code].some((label) => normalise(label) === name)
        ? [index]
        : [],
    );
    // A name alone cannot select between distinct catalogue parts or stops.
    const ids = new Set(matches.map((index) => issued[index]?.part_id));
    const assets = new Set(matches.map((index) => issued[index]?.asset_id));
    if (ids.size !== 1 || assets.size !== 1) return [line];
    let unmatched = quantityMillis(line.quantity);
    for (const index of matches) {
      const covered = Math.min(remaining[index] ?? 0, unmatched);
      remaining[index] = (remaining[index] ?? 0) - covered;
      unmatched -= covered;
    }
    return unmatched > 0
      ? [{ ...line, quantity: quantityFromMillis(unmatched) }]
      : [];
  });
  return {
    catalogue_parts: issued.map((line) => ({
      ...line,
      quantity: quantityFromMillis(
        quantityMillis(line.issued) - quantityMillis(line.returned),
      ),
    })),
    typed_unmatched: typedUnmatched,
  };
}

export async function readPartCloseOut(db: Pool | PoolClient, orderId: string) {
  const typed = await db.query<{ parts_used: PartUsed[] | null }>(
    "SELECT parts_used FROM work_order_closeout WHERE id = $1 AND deleted_at IS NULL",
    [orderId],
  );
  const issued = await db.query<CatalogueLine>(
    `SELECT i.part_id, p.name, p.code, i.asset_id, sum(i.quantity)::float8 AS issued,
      sum(coalesce(r.returned, 0))::float8 AS returned
     FROM part_movement i JOIN part p ON p.id = i.part_id
     LEFT JOIN LATERAL (
       SELECT sum(m.quantity) AS returned FROM part_movement m WHERE m.issue_id = i.id
       AND NOT m.pending AND m.recharged_asset_id IS NULL AND m.recharged_cost_centre IS NULL
     ) r ON true
     WHERE i.work_order_id = $1 AND i.issue_id IS NULL AND NOT i.pending
       AND i.recharged_asset_id IS NULL AND i.recharged_cost_centre IS NULL
     GROUP BY i.part_id, p.name, p.code, i.asset_id
     ORDER BY lower(p.name), i.part_id, i.asset_id`,
    [orderId],
  );
  return reconcileCloseOutParts(issued.rows, typed.rows[0]?.parts_used ?? []);
}
