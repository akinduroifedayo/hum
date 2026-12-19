import { type ActorTx, createRecord, updateRecord } from "@hum/db";
import { reconcilePartBinReservations } from "./part-reservation-store.ts";

export async function sourceStock(tx: ActorTx, site: string, id: string) {
  const result = await tx.client.query<{
    part_id: string;
    bin_id: string;
    on_hand: string;
    on_order: string;
    picked: string;
    tracks_serial_spares: boolean;
  }>(
    `SELECT pb.part_id, pb.bin_id, pb.on_hand, pb.on_order, p.tracks_serial_spares,
       coalesce((SELECT sum(r.picked) FROM work_order_part_reservation r
         WHERE r.part_bin_id = pb.id AND r.deleted_at IS NULL), 0) AS picked
     FROM part_bin pb JOIN part p ON p.id = pb.part_id AND p.deleted_at IS NULL
     JOIN storeroom_bin b ON b.id = pb.bin_id AND b.deleted_at IS NULL
     JOIN storeroom sr ON sr.id = pb.storeroom_id AND sr.deleted_at IS NULL
     WHERE pb.id = $1 AND pb.site_id = $2 AND pb.deleted_at IS NULL
     FOR UPDATE OF pb FOR SHARE OF p, b, sr`,
    [id, site],
  );
  return result.rows[0];
}

export async function destinationStock(
  tx: ActorTx,
  site: string,
  bin: string,
  part: string,
) {
  const result = await tx.client.query<{
    storeroom_id: string;
    part_bin_id: string | null;
    on_hand: string;
  }>(
    `SELECT b.storeroom_id, pb.id AS part_bin_id, coalesce(pb.on_hand, 0) AS on_hand
     FROM storeroom_bin b
     JOIN storeroom sr ON sr.id = b.storeroom_id AND sr.deleted_at IS NULL
     JOIN site s ON s.id = b.site_id AND s.deleted_at IS NULL
     JOIN part p ON p.id = $3 AND p.deleted_at IS NULL AND p.organisation_id = s.organisation_id
       AND (p.site_id IS NULL OR p.site_id = s.id)
     LEFT JOIN part_bin pb ON pb.bin_id = b.id AND pb.part_id = p.id AND pb.deleted_at IS NULL
     WHERE b.id = $1 AND b.site_id = $2 AND b.deleted_at IS NULL
     FOR SHARE OF b, sr, s, p`,
    [bin, site, part],
  );
  return result.rows[0];
}

export async function moveBinStock(
  tx: ActorTx,
  placement: {
    id: string | null;
    site: string;
    storeroom?: string;
    bin?: string;
    part: string;
  },
  delta: string,
) {
  const row = placement.id
    ? (
        await tx.client.query<{ id: string }>(
          "UPDATE part_bin SET on_hand = on_hand + $2::numeric WHERE id = $1 RETURNING id",
          [placement.id, delta],
        )
      ).rows[0]
    : (
        await tx.client.query<{ id: string }>(
          `INSERT INTO part_bin (site_id, storeroom_id, bin_id, part_id, on_hand)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (part_id, bin_id) WHERE deleted_at IS NULL
           DO UPDATE SET on_hand = part_bin.on_hand + EXCLUDED.on_hand
           RETURNING id`,
          [
            placement.site,
            placement.storeroom,
            placement.bin,
            placement.part,
            delta,
          ],
        )
      ).rows[0];
  if (!row) throw new Error("transfer bin missing");
  await reconcilePartBinReservations(tx, placement.site, row.id);
  return row.id;
}

export async function siteBook(tx: ActorTx, site: string, part: string) {
  const result = await tx.client.query<{
    id: string;
    on_hand: string;
    stock_value: string;
    average_cost: string;
    has_cost_basis: boolean;
    variance: string | null;
  }>(
    `SELECT id, on_hand, stock_value, average_cost, has_cost_basis,
       to_jsonb(part_site_cost) ->> 'variance' AS variance FROM part_site_cost
     WHERE site_id = $1 AND part_id = $2 AND deleted_at IS NULL FOR UPDATE`,
    [site, part],
  );
  return result.rows[0];
}

export type SiteBook = Awaited<ReturnType<typeof siteBook>> | undefined;

export async function dispatchAmounts(
  tx: ActorTx,
  book: SiteBook,
  quantity: string,
) {
  const result = await tx.client.query<{
    value: string;
    units_left: string;
    value_left: string;
  }>(
    `WITH total AS (
       SELECT CASE WHEN $1::numeric = $2::numeric THEN $3::numeric
         ELSE least($3::numeric, round($2::numeric * $4::numeric, 4)) END AS value
     )
     SELECT value, $1::numeric - $2::numeric AS units_left, $3::numeric - value AS value_left
     FROM total`,
    [
      book?.on_hand ?? "0",
      quantity,
      book?.stock_value ?? "0",
      book?.average_cost ?? "0",
    ],
  );
  return result.rows[0];
}

interface CostAmounts {
  on_hand: string;
  stock_value: string;
  average_cost: string;
  variance?: string;
}

export async function receiptAmounts(
  tx: ActorTx,
  site: string,
  part: string,
  book: SiteBook,
  quantity: string,
  value: string,
): Promise<CostAmounts | undefined> {
  if (book && Number(book.on_hand) < 0)
    return receiptIntoIssueHoles(tx, site, part, book, quantity, value);

  const result = await tx.client.query<CostAmounts>(
    `WITH total AS (
       SELECT $1::numeric + $2::numeric AS on_hand, $3::numeric + $4::numeric AS stock_value
     )
     SELECT on_hand, stock_value, round(stock_value / on_hand, 4) AS average_cost
     FROM total WHERE on_hand > 0 AND on_hand < 1e11 AND stock_value >= 0
       AND stock_value < 1e12 AND round(stock_value / on_hand, 4) < 1e10`,
    [book?.on_hand ?? "0", quantity, book?.stock_value ?? "0", value],
  );
  return result.rows[0];
}

/** A receipt fills #1108's negative layers oldest first, keeping their issue prices fixed. */
async function receiptIntoIssueHoles(
  tx: ActorTx,
  site: string,
  part: string,
  book: NonNullable<SiteBook>,
  quantity: string,
  value: string,
): Promise<CostAmounts | undefined> {
  if (book.variance === null) return undefined;
  const { rows } = await tx.client.query<{
    issue_id: string;
    remaining: string;
    unit_cost: string;
  }>(
    `SELECT h.id AS issue_id, h.remaining, m.unit_cost FROM part_issue_hole h
     JOIN part_movement m ON m.id = h.id
     WHERE h.site_id = $1 AND h.part_id = $2 AND h.remaining > 0
     ORDER BY h.position FOR UPDATE OF h`,
    [site, part],
  );
  const units = scaled(quantity, 3);
  const incoming = scaled(value, 4);
  const original = scaled(book.stock_value, 4);
  const onHand = scaled(book.on_hand, 3);
  const valueAt = (units: bigint, price: bigint) =>
    (units * price + 500n) / 1000n;
  const layers = rows.map((row) => ({
    id: row.issue_id,
    units: scaled(row.remaining, 3),
    price: scaled(row.unit_cost, 4),
  }));
  if (
    layers.reduce((sum, row) => sum + row.units, 0n) !== -onHand ||
    layers.reduce((sum, row) => sum + valueAt(row.units, row.price), 0n) !==
      -original
  )
    return undefined;
  let remaining = units;
  let released = 0n;
  const filled = [];
  for (const layer of layers) {
    if (remaining === 0n) break;
    let used = layer.units;
    if (remaining < used) used = remaining;
    const left = layer.units - used;
    released += valueAt(layer.units, layer.price) - valueAt(left, layer.price);
    remaining -= used;
    filled.push({ id: layer.id, left });
  }
  // Apportion the shipment total once, including its FX rounding remainder.
  const stored =
    original + released + (remaining * incoming + units / 2n) / units;
  const average = (incoming * 1000n + units / 2n) / units;
  const variance = scaled(book.variance, 4) + incoming + original - stored;
  const fits = (n: bigint, limit: bigint) => n > -limit && n < limit;
  if (
    !fits(stored, 10n ** 16n) ||
    !fits(variance, 10n ** 16n) ||
    !fits(onHand + units, 10n ** 14n) ||
    !fits(average, 10n ** 14n)
  )
    return undefined;
  for (const layer of filled)
    await tx.client.query(
      "UPDATE part_issue_hole SET remaining = $2 WHERE id = $1",
      [layer.id, unscale(layer.left, 3)],
    );
  return {
    on_hand: unscale(onHand + units, 3),
    stock_value: unscale(stored, 4),
    average_cost: unscale(average, 4),
    variance: unscale(variance, 4),
  };
}

export async function writeSiteBook(
  tx: ActorTx,
  site: string,
  part: string,
  currency: string,
  previous: SiteBook,
  fields: CostAmounts & { has_cost_basis: boolean },
) {
  if (previous)
    await updateRecord(tx, "part_site_cost", previous.id, { ...fields });
  else
    await createRecord(tx, "part_site_cost", {
      site_id: site,
      part_id: part,
      currency,
      ...fields,
    });
}

export function scaled(value: string, decimals: number) {
  const negative = value.startsWith("-");
  const [whole, fraction = ""] = (negative ? value.slice(1) : value).split(".");
  return BigInt(whole + fraction.padEnd(decimals, "0")) * (negative ? -1n : 1n);
}

export function unscale(value: bigint, decimals: number) {
  const negative = value < 0n;
  const digits = (negative ? -value : value)
    .toString()
    .padStart(decimals + 1, "0");
  return `${negative ? "-" : ""}${digits.slice(0, -decimals)}.${digits.slice(-decimals)}`;
}
