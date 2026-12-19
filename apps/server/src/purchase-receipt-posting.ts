import {
  type ActorTx,
  createRecord,
  type RecordFields,
  updateRecord,
} from "@hum/db";
import { receiptQuantities } from "@hum/session";
import { decimalText, decimalUnits } from "./part-movement-ledger.ts";
import {
  readCostBook,
  readHoleLayers,
  saveFilledHoles,
} from "./part-movements.ts";
import {
  lockPartReservations,
  reconcilePartBinReservations,
} from "./part-reservation-store.ts";
import { sourceStock } from "./part-transfer-stock.ts";
import { planPurchaseReceipt } from "./purchase-receipt-stock.ts";
import { lockPurchasing, type PurchaseDb } from "./purchasing-data.ts";

/** Call inside the purchasing transaction after validating the dispatched line
 * and reserving the receipt identity. Only accepted units change stock.
 */
export async function postPurchaseReceiptStock(
  tx: ActorTx,
  site: string,
  input: {
    bin: string;
    currency: string;
    terms: Parameters<typeof planPurchaseReceipt>[1];
    delivery: Parameters<typeof planPurchaseReceipt>[0];
    fromHeld?: boolean;
  },
) {
  await lockPartReservations(tx, site);
  const bin = await sourceStock(tx, site, input.bin);
  if (!bin) return { error: "not_found" } as const;
  if (bin.tracks_serial_spares) return { error: "serialized_stock" } as const;

  const previous = await readCostBook(tx, site, bin.part_id);
  const book = {
    onHand: decimalUnits(previous?.on_hand ?? "0", 3),
    value: decimalUnits(previous?.stock_value ?? "0", 4),
    average: previous?.has_cost_basis
      ? decimalUnits(previous.average_cost, 4)
      : null,
  };
  const holes = await readHoleLayers(tx, site, bin.part_id);
  const receipt = planPurchaseReceipt(input.delivery, input.terms, book, holes);
  if (!receipt) return { error: "invalid_receipt" } as const;
  if (!receipt.posting) return { receipt };

  const accepted = BigInt(receipt.accepted) * 1000n;
  const onHand = decimalUnits(bin.on_hand, 3) + accepted;
  const onOrder =
    decimalUnits(bin.on_order, 3) - (input.fromHeld ? 0n : accepted);
  const posting = receipt.posting;
  const variance =
    decimalUnits(previous?.variance ?? "0", 4) +
    decimalUnits(posting.variance, 4);
  const fits = (value: bigint, limit: bigint) =>
    value > -limit && value < limit;
  if (
    onOrder < 0n ||
    !fits(onHand, 10n ** 14n) ||
    !fits(decimalUnits(posting.onHand, 3), 10n ** 14n) ||
    !fits(decimalUnits(posting.average, 4), 10n ** 14n) ||
    ![
      decimalUnits(posting.value, 4),
      decimalUnits(posting.receiptValue, 4),
      variance,
    ].every((amount) => fits(amount, 10n ** 16n))
  )
    return { error: "stock_capacity" } as const;

  const fields = {
    on_hand: posting.onHand,
    stock_value: posting.value,
    average_cost: posting.average,
    variance: decimalText(variance, 4),
    has_cost_basis: true,
  };
  if (previous) await updateRecord(tx, "part_site_cost", previous.id, fields);
  else
    await createRecord(tx, "part_site_cost", {
      site_id: site,
      part_id: bin.part_id,
      currency: input.currency,
      ...fields,
    });
  await saveFilledHoles(tx, posting.filled);
  await updateRecord(tx, "part_bin", input.bin, {
    on_hand: decimalText(onHand, 3),
    on_order: decimalText(onOrder, 3),
  });
  await reconcilePartBinReservations(tx, site, input.bin);
  return { receipt };
}

export async function postPurchaseReceiptDelivery(
  tx: ActorTx,
  site: string,
  input: Omit<Parameters<typeof postPurchaseReceiptStock>[2], "bin"> & {
    bin: string | null;
  },
) {
  if (input.bin)
    return postPurchaseReceiptStock(tx, site, { ...input, bin: input.bin });
  const quantity = receiptQuantities(input.delivery, input.terms);
  if (!quantity) return { error: "invalid_receipt" } as const;
  const packSize = BigInt(input.terms.packSize);
  const amount =
    (decimalUnits(input.terms.packPrice, 4) * BigInt(quantity.accepted) +
      packSize / 2n) /
    packSize;
  if (amount >= 10n ** 16n) return { error: "stock_capacity" } as const;
  return {
    error: undefined,
    receipt: {
      delivered: quantity.delivered,
      accepted: quantity.accepted,
      remaining: quantity.due,
      excess: quantity.held,
      posting: { receiptValue: decimalText(amount, 4), variance: "0.0000" },
    },
  } as const;
}

interface LegacyReceiptRow extends RecordFields {
  order_id: string | null;
  held_source_receipt_id: string | null;
  allocation_id: string | null;
  request_id: string;
  packs: string;
  loose_units: string;
  damaged_units: string;
  accepted_units: string;
  remaining_units: string;
}

// Internal step. The calling purchasing service must authorize the actor and site
// in this transaction before making a receipt visible to a client.
export async function postPurchaseReceipt(
  tx: ActorTx,
  site: string,
  orderId: string,
  operationId: string,
  delivery: Parameters<typeof planPurchaseReceipt>[0],
  dueBefore?: number,
  allocationId: string | null = null,
) {
  const { packs, looseUnits, damagedUnits } = delivery;
  if (
    ![packs, looseUnits, damagedUnits].every(
      (n) => Number.isSafeInteger(n) && n >= 0,
    )
  )
    return { error: "invalid_receipt" } as const;

  await lockPurchasing(tx, site, true);
  const {
    rows: [saved],
  } = await tx.client.query<LegacyReceiptRow>(
    "SELECT * FROM purchase_receipt WHERE site_id = $1 AND operation_id = $2",
    [site, operationId],
  );
  if (saved) {
    if (
      saved.held_source_receipt_id !== null ||
      saved.order_id !== (allocationId ? null : orderId) ||
      saved.allocation_id !== allocationId ||
      saved.created_by !== tx.actor ||
      Number(saved.packs) !== delivery.packs ||
      Number(saved.loose_units) !== delivery.looseUnits ||
      Number(saved.damaged_units) !== delivery.damagedUnits
    )
      return { error: "receipt_conflict" } as const;
    return { receipt: saved, posted: false };
  }

  const order = await dispatchedReceiptLine(
    tx.client,
    site,
    orderId,
    allocationId,
  );
  if (!order) return { error: "not_found" } as const;
  const outstanding = Number(order.outstanding);
  if (dueBefore !== undefined && dueBefore !== outstanding)
    return { error: "version_changed" } as const;
  if (outstanding === 0) return { error: "invalid_state" } as const;

  const result = await postPurchaseReceiptDelivery(tx, site, {
    bin: order.part_bin_id,
    currency: order.currency,
    terms: {
      packSize: order.pack_size,
      packPrice: order.pack_price,
      wholePackOnly: order.whole_pack_only,
      outstanding,
    },
    delivery,
  });
  if (!result.receipt) return result;
  const { receipt } = result;
  return {
    posted: true,
    receipt: await createRecord<LegacyReceiptRow>(tx, "purchase_receipt", {
      site_id: site,
      operation_id: operationId,
      order_id: allocationId ? null : orderId,
      allocation_id: allocationId,
      request_id: order.request_id,
      packs: delivery.packs,
      loose_units: delivery.looseUnits,
      damaged_units: delivery.damagedUnits,
      delivered_units: receipt.delivered,
      accepted_units: receipt.accepted,
      excess_units: receipt.excess,
      remaining_units: receipt.remaining,
      receipt_value: receipt.posting?.receiptValue ?? "0.0000",
      variance: receipt.posting?.variance ?? "0.0000",
    }),
  };
}

export async function dispatchedReceiptLine(
  db: PurchaseDb,
  site: string,
  orderId: string,
  allocationId: string | null,
) {
  const {
    rows: [order],
  } = await db.query<{
    request_id: string;
    terms_id: string;
    part_bin_id: string | null;
    currency: string;
    pack_size: number;
    whole_pack_only: boolean;
    pack_price: string;
    outstanding: string;
  }>(
    allocationId
      ? `SELECT a.request_id, a.terms_id, q.part_bin_id, t.currency, t.pack_size, t.whole_pack_only, t.pack_price,
                 t.stock_units - COALESCE((
                   SELECT SUM(r.accepted_units) FROM purchase_receipt r
                   WHERE r.site_id = a.site_id AND r.allocation_id = a.id AND r.held_source_receipt_id IS NULL
                 ), 0) - COALESCE((
                   SELECT c.units FROM purchase_balance_closure c
                   WHERE c.site_id = a.site_id AND c.allocation_id = a.id
                 ), 0) AS outstanding
          FROM purchase_order_allocation a
          JOIN purchase_allocated_order o ON o.site_id = a.site_id AND o.id = a.order_id
          JOIN purchase_request q ON q.site_id = a.site_id AND q.id = a.request_id
          JOIN purchase_terms t ON t.site_id = a.site_id AND t.id = a.terms_id
          WHERE o.site_id = $1 AND o.id = $2 AND a.id = $3
            AND o.status = 'dispatched' AND o.deleted_at IS NULL AND a.deleted_at IS NULL AND q.deleted_at IS NULL`
      : `SELECT o.request_id, o.terms_id, q.part_bin_id, t.currency, t.pack_size, t.whole_pack_only, t.pack_price,
            t.stock_units - COALESCE((
              SELECT SUM(r.accepted_units) FROM purchase_receipt r
              WHERE r.site_id = o.site_id AND r.order_id = o.id AND r.held_source_receipt_id IS NULL
            ), 0) - COALESCE((
              SELECT c.units FROM purchase_balance_closure c
              WHERE c.site_id = o.site_id AND c.order_id = o.id
            ), 0) AS outstanding
     FROM purchase_order o
     JOIN purchase_request q ON q.site_id = o.site_id AND q.id = o.request_id
     JOIN purchase_terms t ON t.site_id = o.site_id AND t.id = o.terms_id
     WHERE o.site_id = $1 AND o.id = $2 AND o.status = 'dispatched' AND o.deleted_at IS NULL AND q.deleted_at IS NULL`,
    allocationId ? [site, orderId, allocationId] : [site, orderId],
  );
  return order;
}
