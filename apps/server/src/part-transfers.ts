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
import { shipmentValue } from "./part-transfer-value.ts";
import {
  decimalText,
  decimalUnits,
  moneyMicros,
  qtyMillis,
  stockLedger,
} from "./stock-ledger.ts";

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
  const ledger = stockLedger(tx);
  await ledger.lockSites([site, command.destination]);
  const bin = await ledger.lockBin(site, command.source);
  if (!bin) return { error: "not_found" };
  const receivingBin = await ledger.lockPlacement(
    command.destination,
    command.bin,
    bin.part,
  );
  if (!receivingBin) return { error: "not_found" };
  if (bin.bin === command.bin) return { error: "bad_request" };
  if (Number(bin.onHand) / 1000 !== command.expected)
    return { error: "transfer_review_required" };
  const quantity = qtyMillis(command.units.toFixed(3));
  if (bin.onHand - bin.picked < quantity)
    return { error: "insufficient_stock" };

  if (bin.tracksSerialSpares !== Boolean(command.serials))
    return { error: "bad_request" };
  if (command.serials) {
    const available = await tx.client.query(
      `SELECT 1 FROM available_part_serial
       WHERE site_id = $1 AND part_bin_id = $2 AND part_id = $3
         AND serial_number = ANY($4::text[])`,
      [site, command.source, bin.part, command.serials],
    );
    if (available.rowCount !== command.serials.length)
      return { error: "transfer_serials_changed" };
  }

  const dispatched = await ledger.dispatchTransfer(bin, {
    quantity,
    destination: {
      site: command.destination,
      partBin: receivingBin.partBin,
    },
  });
  if ("error" in dispatched) return dispatched;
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
        originalValue: dispatched.value,
      }).convertedValue
    : null;

  await createRecord(tx, TRANSFER, {
    id,
    site_id: site,
    destination_site_id: command.destination,
    part_id: bin.part,
    source_part_bin_id: command.source,
    destination_bin_id: command.bin,
    quantity: decimalText(quantity, 3),
    source_on_hand: decimalText(bin.onHand, 3),
    ...(command.serials && { serial_numbers: command.serials }),
    dispatch_key: key,
    dispatched_at: dispatchedAt,
    shipment_date: shipmentDate,
    original_currency: source.currency,
    receiving_currency: destination.currency,
    original_value: decimalText(dispatched.value, 4),
    has_cost_basis: dispatched.hasCostBasis,
    converted_value: converted === null ? null : decimalText(converted, 4),
  });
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
  const ledger = stockLedger(tx);
  await ledger.lockSites([site, transfer.site_id]);
  const bin = await ledger.lockPlacement(
    site,
    transfer.destination_bin_id,
    transfer.part_id,
  );
  if (!bin) return { error: "not_found" };
  if (Number(bin.onHand) / 1000 !== command.expected)
    return { error: "transfer_review_required" };

  const received = await ledger.receiveTransfer(bin, {
    quantity: qtyMillis(transfer.quantity),
    value: moneyMicros(transfer.converted_value),
    hasCostBasis: transfer.has_cost_basis,
    currency: transfer.receiving_currency,
    source: { site: transfer.site_id, partBin: transfer.source_part_bin_id },
  });
  if ("error" in received) return received;
  await updateRecord(tx, TRANSFER, id, {
    received_at: receivedAt,
    received_by: tx.actor,
    receipt_change_id: changeId,
    receipt_key: key,
    destination_on_hand: decimalText(bin.onHand, 3),
    destination_part_bin_id: received.partBin,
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
  if (transfer.rate && decimalUnits(transfer.rate, 8) === numerator)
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
      originalValue: decimalUnits(transfer.original_value, 4),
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
    rate: decimalText(numerator, 8),
    converted_value: decimalText(convertedValue, 4),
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
