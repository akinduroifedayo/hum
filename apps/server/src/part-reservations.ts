import { quantityFromMillis, quantityMillis } from "./stock-quantity.ts";

/** One active need or portion of a need, in the stock unit of one part. */
export interface PartReservation {
  readonly id: string;
  readonly work_order_id: string;
  /** Assigned at creation and retained by moved portions. Equal positions sort by id. */
  readonly queue_position: number;
  readonly requested: number;
  readonly picked: number;
  readonly reserved: number;
}

export interface AllocatedPartReservation extends PartReservation {
  readonly shortage: number;
}

export interface PartReservationAllocation {
  readonly reservations: readonly AllocatedPartReservation[];
  readonly on_hand: number;
  readonly reserved: number;
  readonly available: number;
}

export function comparePartReservationOrder(
  a: PartReservation,
  b: PartReservation,
): number {
  if (a.queue_position !== b.queue_position)
    return a.queue_position - b.queue_position;
  // A move can split one queue position across two reservation lines.
  if (a.id < b.id) return -1;
  if (a.id > b.id) return 1;
  return 0;
}

function checkedMillis(value: number, field: string): number {
  const millis = quantityMillis(value);
  if (!Number.isSafeInteger(millis)) throw new RangeError(field);
  return millis || 0;
}

// These helpers work in integer thousandths. Public quantities are in stock units.
function withShortage(row: PartReservation): AllocatedPartReservation {
  return { ...row, shortage: row.requested - row.picked - row.reserved };
}

function inStockUnits(row: AllocatedPartReservation): AllocatedPartReservation {
  return {
    ...row,
    requested: quantityFromMillis(row.requested),
    picked: quantityFromMillis(row.picked),
    reserved: quantityFromMillis(row.reserved),
    shortage: quantityFromMillis(row.shortage),
  };
}

/**
 * Reconcile all active reservations for a single part and bin against confirmed
 * shelf on hand. Staged, picked quantities have already left the shelf count.
 * New needs enter with zero reserved. Existing holds stand until a shortage of
 * shelf stock requires releasing them. New stock fills shortages oldest first.
 */
export function allocatePartReservations(
  onHand: number,
  reservations: readonly PartReservation[],
): PartReservationAllocation {
  const shelf = checkedMillis(onHand, "on_hand");
  const capacity = Math.max(0, shelf);
  const ids = new Set<string>();
  let reserved = 0;
  const rows = reservations.map((row) => {
    if (ids.has(row.id)) throw new RangeError("duplicate reservation id");
    ids.add(row.id);
    if (!Number.isSafeInteger(row.queue_position) || row.queue_position < 0)
      throw new RangeError("queue_position");
    const requested = checkedMillis(row.requested, "requested");
    const picked = checkedMillis(row.picked, "picked");
    const held = checkedMillis(row.reserved, "reserved");
    if (
      requested <= 0 ||
      row.picked < 0 ||
      row.reserved < 0 ||
      held > requested - picked
    )
      throw new RangeError("invalid reservation quantities");
    reserved += held;
    if (!Number.isSafeInteger(reserved)) throw new RangeError("total reserved");
    return withShortage({ ...row, requested, picked, reserved: held });
  });
  rows.sort(comparePartReservationOrder);

  if (reserved > capacity) {
    for (let index = rows.length - 1; reserved > capacity; index--) {
      const row = rows[index];
      if (!row) break;
      const release = Math.min(row.reserved, reserved - capacity);
      rows[index] = withShortage({ ...row, reserved: row.reserved - release });
      reserved -= release;
    }
  } else {
    for (const [index, row] of rows.entries()) {
      if (reserved === capacity) break;
      const fill = Math.min(row.shortage, capacity - reserved);
      rows[index] = withShortage({ ...row, reserved: row.reserved + fill });
      reserved += fill;
    }
  }

  return {
    reservations: rows.map(inStockUnits),
    on_hand: quantityFromMillis(shelf),
    reserved: quantityFromMillis(reserved),
    available: quantityFromMillis(shelf - reserved),
  };
}

/**
 * Move part or all of an unpicked hold from an allocation to a new reservation
 * line on another work order. The destination line represents its own need for
 * the transferred quantity. The source need stays and the move exposes its
 * shortage, even if there is shelf stock for a later reconciliation to fill it.
 */
export function movePartReservation(
  allocation: PartReservationAllocation,
  move: {
    readonly source_id: string;
    readonly destination_id: string;
    readonly destination_work_order_id: string;
    readonly quantity: number;
  },
): PartReservationAllocation {
  const source = allocation.reservations.find(
    (row) => row.id === move.source_id,
  );
  if (!source) throw new RangeError("source reservation");
  if (allocation.reservations.some((row) => row.id === move.destination_id))
    throw new RangeError("duplicate reservation id");
  if (source.work_order_id === move.destination_work_order_id)
    throw new RangeError("destination work order");

  const quantity = checkedMillis(move.quantity, "quantity");
  const held = quantityMillis(source.reserved);
  if (quantity <= 0 || quantity > held)
    throw new RangeError("unpicked reserved quantity");

  const remaining = inStockUnits(
    withShortage({
      ...source,
      requested: quantityMillis(source.requested),
      picked: quantityMillis(source.picked),
      reserved: held - quantity,
    }),
  );
  const moved: AllocatedPartReservation = {
    id: move.destination_id,
    work_order_id: move.destination_work_order_id,
    queue_position: source.queue_position,
    requested: quantityFromMillis(quantity),
    picked: 0,
    reserved: quantityFromMillis(quantity),
    shortage: 0,
  };
  return {
    ...allocation,
    reservations: [
      ...allocation.reservations.map((row) =>
        row.id === source.id ? remaining : row,
      ),
      moved,
    ].sort(comparePartReservationOrder),
  };
}

/**
 * Give part or all of an unpicked hold to a need already waiting in the same
 * bin. Unlike a move it adds no demand: both needs keep what they asked for
 * and their place in the queue, and the source shows what it now lacks.
 */
export function fillShortage(
  allocation: PartReservationAllocation,
  fill: {
    readonly source_id: string;
    readonly demand_id: string;
    readonly quantity: number;
  },
): PartReservationAllocation {
  const { reservations } = allocation;
  const source = reservations.find((row) => row.id === fill.source_id);
  const demand = reservations.find((row) => row.id === fill.demand_id);
  if (!source) throw new RangeError("source reservation");
  if (!demand || demand.work_order_id === source.work_order_id)
    throw new RangeError("destination reservation");
  const quantity = checkedMillis(fill.quantity, "quantity");
  if (quantity <= 0 || quantity > quantityMillis(source.reserved))
    throw new RangeError("unpicked reserved quantity");
  if (quantity > quantityMillis(demand.shortage))
    throw new RangeError("missing quantity");

  const change = (row: AllocatedPartReservation, by: number) =>
    inStockUnits(
      withShortage({
        ...row,
        requested: quantityMillis(row.requested),
        picked: quantityMillis(row.picked),
        reserved: quantityMillis(row.reserved) + by,
      }),
    );
  return {
    ...allocation,
    reservations: reservations.map((row) =>
      row === source
        ? change(row, -quantity)
        : row === demand
          ? change(row, quantity)
          : row,
    ),
  };
}

/** Transfer held shelf stock to this job's kit. Neither free stock nor need changes. */
export function pickPartReservation(
  allocation: PartReservationAllocation,
  pick: {
    readonly work_order_id: string;
    readonly reservation_id: string;
    readonly quantity: number;
  },
): PartReservationAllocation {
  const line = allocation.reservations.find(
    (row) =>
      row.id === pick.reservation_id &&
      row.work_order_id === pick.work_order_id,
  );
  if (!line) throw new RangeError("kit reservation");
  const quantity = checkedMillis(pick.quantity, "quantity");
  const held = quantityMillis(line.reserved);
  if (
    quantity <= 0 ||
    quantityFromMillis(quantity) !== pick.quantity ||
    quantity > held
  )
    throw new RangeError("unpicked reserved quantity");

  return {
    ...allocation,
    on_hand: quantityFromMillis(quantityMillis(allocation.on_hand) - quantity),
    reserved: quantityFromMillis(
      quantityMillis(allocation.reserved) - quantity,
    ),
    reservations: allocation.reservations.map((row) =>
      row === line
        ? {
            ...line,
            picked: quantityFromMillis(quantityMillis(line.picked) + quantity),
            reserved: quantityFromMillis(held - quantity),
          }
        : row,
    ),
  };
}
