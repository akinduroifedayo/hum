import { createHash } from "node:crypto";
import {
  type ActorTx,
  createRecord,
  type RecordFields,
  updateRecord,
  withActor,
} from "@hum/db";
import type { Pool } from "pg";
import { actAs, mayDo } from "./access.ts";
import { emitEvent } from "./events.ts";
import {
  lockPartReservations,
  reconcilePartBinReservations,
} from "./part-reservation-store.ts";
import {
  lockTransferIdentity,
  publishTransfer,
  readTransfers,
  TRANSFER,
  type Transfer,
  type TransferView,
  transferForSnapshot,
  transferRecord,
  transferSite,
} from "./part-transfer-data.ts";
import {
  type TransferCommand,
  transferActions,
} from "./part-transfer-input.ts";
import {
  destinationStock,
  dispatchAmounts,
  moveBinStock,
  receiptAmounts,
  scaled,
  siteBook,
  sourceStock,
  unscale,
  writeSiteBook,
} from "./part-transfer-stock.ts";
import { shipmentValue } from "./part-transfer-value.ts";

export const transferErrorStatus = {
  bad_request: 400,
  not_found: 404,
  role_refused: 403,
  transfer_review_required: 409,
  insufficient_stock: 409,
  transfer_serials_changed: 409,
  shipment_rate_required: 409,
  transfer_already_received: 409,
  shipment_rate_fixed: 409,
  transfer_identity_conflict: 409,
  balance_out_of_range: 409,
} as const;

export type TransferError = { error: keyof typeof transferErrorStatus };
type Applied = { id: string; row: RecordFields };
type Dispatch = Extract<TransferCommand, { kind: "dispatch_part_transfer" }>;
type Receive = Extract<TransferCommand, { kind: "receive_part_transfer" }>;
type Scope = NonNullable<Awaited<ReturnType<typeof transferSite>>>;

function fingerprint(command: TransferCommand, madeAt: Date | null) {
  return createHash("sha256")
    .update(JSON.stringify([command, madeAt]))
    .digest("hex");
}

function physicalTime(madeAt: Date | null, now: number) {
  return madeAt && +madeAt <= now ? madeAt : new Date(now);
}

async function applied(
  tx: ActorTx,
  id: string,
  site: string,
): Promise<Applied> {
  const result = await tx.client.query<RecordFields>(
    "SELECT * FROM part_transfer_site WHERE transfer_id = $1 AND site_id = $2",
    [id, site],
  );
  const row = result.rows[0];
  if (!row) throw new Error("transfer projection missing");
  return { id, row };
}

async function dispatch(
  tx: ActorTx,
  site: string,
  id: string,
  command: Dispatch,
  source: Scope,
  madeAt: Date | null,
  now: number,
): Promise<Applied | TransferError> {
  const destination =
    command.destination === site
      ? source
      : await transferSite(tx.client, tx.actor, command.destination);
  if (!destination) return { error: "not_found" };
  await lockTransferIdentity(tx, id);
  const key = fingerprint(command, madeAt);
  const existing = await transferRecord(tx.client, id);
  if (existing) {
    return existing.site_id === site &&
      existing.created_by === tx.actor &&
      existing.dispatch_key === key
      ? applied(tx, id, site)
      : { error: "transfer_identity_conflict" };
  }
  for (const end of [...new Set([site, command.destination])].sort())
    await lockPartReservations(tx, end);
  const bin = await sourceStock(tx, site, command.source);
  if (!bin) return { error: "not_found" };
  const receivingBin = await destinationStock(
    tx,
    command.destination,
    command.bin,
    bin.part_id,
  );
  if (!receivingBin) return { error: "not_found" };
  if (bin.bin_id === command.bin) return { error: "bad_request" };
  if (Number(bin.on_hand) !== command.expected)
    return { error: "transfer_review_required" };
  const quantity = command.units.toFixed(3);
  if (scaled(bin.on_hand, 3) - scaled(bin.picked, 3) < scaled(quantity, 3))
    return { error: "insufficient_stock" };

  if (bin.tracks_serial_spares !== Boolean(command.serials))
    return { error: "bad_request" };
  if (command.serials) {
    const available = await tx.client.query(
      `SELECT 1 FROM available_part_serial
       WHERE site_id = $1 AND part_bin_id = $2 AND part_id = $3
         AND serial_number = ANY($4::text[])`,
      [site, command.source, bin.part_id, command.serials],
    );
    if (available.rowCount !== command.serials.length)
      return { error: "transfer_serials_changed" };
  }

  const book = await siteBook(tx, site, bin.part_id);
  if (book && Number(book.on_hand) < command.units)
    return { error: "balance_out_of_range" };
  const amounts = await dispatchAmounts(tx, book, quantity);
  if (!amounts || Number(amounts.value) < 0 || Number(amounts.value) >= 1e12)
    return { error: "balance_out_of_range" };
  const dispatchedAt = physicalTime(madeAt, now);
  const day = await tx.client.query<{ day: string }>(
    "SELECT to_char($1::timestamptz AT TIME ZONE $2, 'YYYY-MM-DD') AS day",
    [dispatchedAt, source.time_zone],
  );
  const shipmentDate = day.rows[0]?.day;
  if (!shipmentDate) throw new Error("shipment date missing");
  const sameCurrency = source.currency === destination.currency;
  const converted = sameCurrency
    ? shipmentValue({
        receivingSiteId: command.destination,
        shipmentDate,
        originalCurrency: source.currency,
        receivingCurrency: destination.currency,
        originalValue: scaled(amounts.value, 4),
      }).convertedValue
    : null;

  await createRecord(tx, TRANSFER, {
    id,
    site_id: site,
    destination_site_id: command.destination,
    part_id: bin.part_id,
    source_part_bin_id: command.source,
    destination_bin_id: command.bin,
    quantity,
    source_on_hand: bin.on_hand,
    ...(command.serials && { serial_numbers: command.serials }),
    dispatch_key: key,
    dispatched_at: dispatchedAt,
    shipment_date: shipmentDate,
    original_currency: source.currency,
    receiving_currency: destination.currency,
    original_value: amounts.value,
    has_cost_basis: book?.has_cost_basis ?? false,
    converted_value: converted === null ? null : unscale(converted, 4),
  });
  await moveBinStock(
    tx,
    { id: command.source, site, part: bin.part_id },
    `-${quantity}`,
  );
  if (book)
    await writeSiteBook(tx, site, bin.part_id, source.currency, book, {
      on_hand: amounts.units_left,
      stock_value: amounts.value_left,
      average_cost: book.average_cost,
      has_cost_basis: book.has_cost_basis,
    });
  if (receivingBin.part_bin_id)
    await reconcilePartBinReservations(
      tx,
      command.destination,
      receivingBin.part_bin_id,
    );
  const projections = await publishTransfer(tx, id);
  const receiving = projections.get(command.destination);
  if (!receiving) throw new Error("receiving projection missing");
  await emitEvent(tx, {
    kind: "part_transfer_dispatched",
    recordId: receiving.id,
    siteId: command.destination,
    payload: { transfer_id: id },
  });
  return applied(tx, id, site);
}

async function receive(
  tx: ActorTx,
  site: string,
  transfer: Transfer,
  changeId: string,
  command: Receive,
  madeAt: Date | null,
  now: number,
): Promise<Applied | TransferError> {
  const key = fingerprint(command, madeAt);
  const id = transfer.id;
  if (transfer.receipt_change_id === changeId)
    return transfer.receipt_key === key && transfer.received_by === tx.actor
      ? applied(tx, id, site)
      : { error: "transfer_identity_conflict" };
  if (transfer.received_at) return { error: "transfer_already_received" };
  if (transfer.converted_value === null)
    return { error: "shipment_rate_required" };
  const receivedAt = physicalTime(madeAt, now);
  if (receivedAt < transfer.dispatched_at)
    return { error: "transfer_review_required" };

  const used = await tx.client.query(
    "SELECT 1 FROM part_transfer WHERE receipt_change_id = $1",
    [changeId],
  );
  if (used.rows.length) return { error: "transfer_identity_conflict" };
  for (const end of [...new Set([site, transfer.site_id])].sort())
    await lockPartReservations(tx, end);
  const bin = await destinationStock(
    tx,
    site,
    transfer.destination_bin_id,
    transfer.part_id,
  );
  if (!bin) return { error: "not_found" };
  if (Number(bin.on_hand) !== command.expected)
    return { error: "transfer_review_required" };
  if (
    scaled(bin.on_hand, 3) + scaled(transfer.quantity, 3) >=
    100_000_000_000_000n
  )
    return { error: "balance_out_of_range" };

  const book = await siteBook(tx, site, transfer.part_id);
  const amounts = await receiptAmounts(
    tx,
    site,
    transfer.part_id,
    book,
    transfer.quantity,
    transfer.converted_value,
  );
  if (!amounts) return { error: "balance_out_of_range" };
  await writeSiteBook(
    tx,
    site,
    transfer.part_id,
    transfer.receiving_currency,
    book,
    {
      ...amounts,
      has_cost_basis:
        transfer.has_cost_basis || (book?.has_cost_basis ?? false),
    },
  );
  const partBin = await moveBinStock(
    tx,
    {
      id: bin.part_bin_id,
      site,
      part: transfer.part_id,
      bin: transfer.destination_bin_id,
      storeroom: bin.storeroom_id,
    },
    transfer.quantity,
  );
  await reconcilePartBinReservations(
    tx,
    transfer.site_id,
    transfer.source_part_bin_id,
  );
  await updateRecord(tx, TRANSFER, id, {
    received_at: receivedAt,
    received_by: tx.actor,
    receipt_change_id: changeId,
    receipt_key: key,
    destination_on_hand: bin.on_hand,
    destination_part_bin_id: partBin,
  });
  const projections = await publishTransfer(tx, id);
  const source = projections.get(transfer.site_id);
  if (!source) throw new Error("source projection missing");
  await emitEvent(tx, {
    kind: "part_transfer_received",
    siteId: transfer.site_id,
    recordId: source.id,
    payload: { transfer_id: id },
  });
  return applied(tx, id, site);
}

export async function lockTransferCommand(
  tx: ActorTx,
  site: string,
  id: string,
  changeId: string,
  command: TransferCommand,
  sync: boolean,
) {
  if (command.kind === "dispatch_part_transfer") {
    await lockTransferIdentity(tx, id);
    return id;
  }
  // The receipt identity is global, independently of the shipment it names.
  await tx.client.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('part-transfer-receipt:' || $1::uuid::text, 0))",
    [changeId],
  );
  const canonical = sync ? await transferForSnapshot(tx.client, site, id) : id;
  if (canonical) await lockTransferIdentity(tx, canonical);
  return canonical;
}

export async function applyTransferCommand(
  tx: ActorTx,
  site: string,
  id: string,
  changeId: string,
  command: TransferCommand,
  madeAt: Date | null,
  now: number,
  sync = false,
): Promise<Applied | TransferError> {
  const scope = await transferSite(tx.client, tx.actor, site);
  if (!scope) return { error: "not_found" };
  const action = transferActions[command.kind];
  if (!mayDo(scope.roles, action)) return { error: "role_refused" };
  await actAs(
    tx,
    scope.roles,
    action,
    sync ? { siteId: site, madeAt } : undefined,
  );
  if (command.kind === "dispatch_part_transfer")
    return dispatch(tx, site, id, command, scope, madeAt, now);
  const canonical = await lockTransferCommand(
    tx,
    site,
    id,
    changeId,
    command,
    sync,
  );
  if (!canonical) return { error: "not_found" };
  const transfer = await transferRecord(tx.client, canonical);
  if (!transfer || transfer.destination_site_id !== site)
    return { error: "not_found" };
  if (scope.currency !== transfer.receiving_currency)
    return { error: "balance_out_of_range" };
  return receive(tx, site, transfer, changeId, command, madeAt, now);
}

async function recordRate(
  tx: ActorTx,
  site: string,
  id: string,
  numerator: bigint,
  now: number,
) {
  const scope = await transferSite(tx.client, tx.actor, site);
  if (!scope) return { error: "not_found" } as const;
  if (!mayDo(scope.roles, "recordPartTransferRate"))
    return { error: "role_refused" } as const;
  await lockTransferIdentity(tx, id);
  const transfer = await transferRecord(tx.client, id);
  if (!transfer || transfer.destination_site_id !== site)
    return { error: "not_found" } as const;
  if (transfer.rate && scaled(transfer.rate, 8) === numerator)
    return applied(tx, id, site);
  if (transfer.converted_value !== null)
    return { error: "shipment_rate_fixed" } as const;

  const shipmentDate = transfer.shipment_day;
  const { convertedValue } = shipmentValue(
    {
      receivingSiteId: site,
      shipmentDate,
      originalCurrency: transfer.original_currency,
      receivingCurrency: transfer.receiving_currency,
      originalValue: scaled(transfer.original_value, 4),
    },
    {
      siteId: site,
      canManageCost: true,
      rateDate: shipmentDate,
      numerator,
      denominator: 100_000_000n,
    },
  );
  if (convertedValue >= 10_000_000_000_000_000n)
    return { error: "balance_out_of_range" } as const;
  await actAs(tx, scope.roles, "recordPartTransferRate");
  await updateRecord(tx, TRANSFER, id, {
    rate: unscale(numerator, 8),
    converted_value: unscale(convertedValue, 4),
    rate_recorded_at: new Date(now),
    rate_recorded_by: tx.actor,
  });
  const projections = await publishTransfer(tx, id);
  const receiving = projections.get(site);
  if (!receiving) throw new Error("receiving projection missing");
  await emitEvent(tx, {
    kind: "part_transfer_rate_recorded",
    siteId: site,
    recordId: receiving.id,
    payload: { transfer_id: id },
  });
  return applied(tx, id, site);
}

export function createPartTransfersService(pool: Pool, now = Date.now) {
  async function write(
    person: string,
    site: string,
    operation: (tx: ActorTx) => Promise<Applied | TransferError>,
  ): Promise<TransferView | TransferError> {
    return withActor(pool, person, async (tx) => {
      const result = await operation(tx);
      if ("error" in result) return result;
      const roles = await transferSite(tx.client, person, site);
      const rows = await readTransfers(
        tx.client,
        site,
        !!roles && mayDo(roles.roles, "bookOpeningBalances"),
        result.id,
        null,
      );
      return rows[0] ?? { error: "not_found" };
    });
  }
  return {
    async list(
      person: string,
      site: string,
      id: string | null,
      part: string | null,
    ) {
      const scope = await transferSite(pool, person, site);
      if (!scope) return { error: "not_found" } as const;
      const rows = await readTransfers(
        pool,
        site,
        mayDo(scope.roles, "bookOpeningBalances"),
        id,
        part,
      );
      return id
        ? (rows[0] ?? ({ error: "not_found" } as const))
        : { transfers: rows };
    },
    move(
      person: string,
      site: string,
      id: string,
      changeId: string,
      command: TransferCommand,
      madeAt: Date | null,
    ) {
      return write(person, site, (tx) =>
        applyTransferCommand(tx, site, id, changeId, command, madeAt, now()),
      );
    },
    rate(person: string, site: string, id: string, numerator: bigint) {
      return write(person, site, (tx) =>
        recordRate(tx, site, id, numerator, now()),
      );
    },
  };
}

export type PartTransfersService = ReturnType<
  typeof createPartTransfersService
>;
