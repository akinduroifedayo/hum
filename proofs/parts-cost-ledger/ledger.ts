import {
  RECONCILING_POLICY,
  type BinState,
  type Cents,
  type HoleEntry,
  type InvariantReport,
  type IssueRecord,
  type LateEntryRecord,
  type LedgerSpecPolicy,
  type MovementRecord,
  type PartLedgerState,
  type Reservation,
  type WorkOrderState,
  type WorkOrderStatus,
} from "./types.ts";

export interface InitPartOptions {
  readonly partId: string;
  readonly binIds: readonly string[];
  readonly hasStorekeeper?: boolean;
  readonly preferredVendorLastPriceCents?: Cents | null;
  readonly policy?: LedgerSpecPolicy;
}

export function createPartLedger(opts: InitPartOptions): PartLedgerState {
  if (
    opts.preferredVendorLastPriceCents !== undefined &&
    opts.preferredVendorLastPriceCents !== null &&
    (!Number.isInteger(opts.preferredVendorLastPriceCents) ||
      opts.preferredVendorLastPriceCents < 0)
  ) {
    throw new Error("preferredVendorLastPriceCents must be a non-negative integer");
  }

  const bins: Record<string, BinState> = {};
  for (const binId of opts.binIds) {
    bins[binId] = { binId, onHand: 0, lastCountAt: null };
  }

  const initialAvg = opts.preferredVendorLastPriceCents ?? 0;

  return {
    partId: opts.partId,
    hasStorekeeper: opts.hasStorekeeper ?? true,
    policy: opts.policy ?? RECONCILING_POLICY,
    preferredVendorLastPriceCents: opts.preferredVendorLastPriceCents ?? null,
    hasBeenReceived: false,
    noCostFlag: opts.preferredVendorLastPriceCents == null,
    flaggedForCount: false,
    bins,
    reservations: [],
    workOrders: {},
    issues: {},
    holeQueue: [],
    positiveStockValueCents: 0,
    averageCostCents: initialAvg,
    purchasesCents: 0,
    chargesCents: 0,
    pendingLateChargesCents: 0,
    costVarianceCents: 0,
    countVarianceCents: 0,
    lateEntries: [],
    movements: [],
    seq: 0,
  };
}

export function shelfOnHand(state: PartLedgerState): number {
  let total = 0;
  for (const bin of Object.values(state.bins)) {
    total += bin.onHand;
  }
  return total;
}

export function stagedQty(state: PartLedgerState): number {
  let total = 0;
  for (const r of state.reservations) {
    total += r.pickedQty;
  }
  return total;
}

export function siteTotalStock(state: PartLedgerState): number {
  return shelfOnHand(state) + stagedQty(state);
}

export function reservedInBin(state: PartLedgerState, binId: string): number {
  let total = 0;
  for (const r of state.reservations) {
    if (r.binId === binId) {
      total += r.reservedQty;
    }
  }
  return total;
}

export function availableInBin(state: PartLedgerState, binId: string): number {
  const bin = requireBin(state, binId);
  return bin.onHand - reservedInBin(state, binId);
}

export function holeQty(state: PartLedgerState): number {
  let total = 0;
  for (const h of state.holeQueue) {
    total += h.qtyRemaining;
  }
  return total;
}

export function stockValueCents(state: PartLedgerState): Cents {
  const total = siteTotalStock(state);
  if (total > 0) {
    return state.positiveStockValueCents;
  }
  if (total === 0) {
    return 0;
  }
  if (state.policy.valueNegativeStockByHoleLiabilities) {
    let liability = 0;
    for (const h of state.holeQueue) {
      liability += h.qtyRemaining * h.unitCostCents;
    }
    return -liability;
  }
  return Math.round(total * state.averageCostCents);
}

function requireBin(state: PartLedgerState, binId: string): BinState {
  const bin = state.bins[binId];
  if (!bin) {
    throw new Error(`Unknown bin: ${binId}`);
  }
  return bin;
}

function requirePositiveInt(value: number, name: string): void {
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer, got ${value}`);
  }
}

function requireNonNegativeInt(value: number, name: string): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${name} must be a non-negative integer, got ${value}`);
  }
}

/**
 * Unit cost used for below-zero issues or positive count valuation (Rule 4 + Rule 9).
 */
function fallbackUnitCostCents(state: PartLedgerState): {
  unitCostCents: Cents;
  noCost: boolean;
} {
  if (state.hasBeenReceived) {
    return { unitCostCents: Math.round(state.averageCostCents), noCost: false };
  }
  if (state.preferredVendorLastPriceCents !== null) {
    return { unitCostCents: state.preferredVendorLastPriceCents, noCost: false };
  }
  return { unitCostCents: 0, noCost: true };
}

function recomputeWorkOrderReadiness(
  workOrders: Readonly<Record<string, WorkOrderState>>,
  reservations: readonly Reservation[],
  hasStorekeeper: boolean,
): Record<string, WorkOrderState> {
  const next: Record<string, WorkOrderState> = {};
  for (const [woId, wo] of Object.entries(workOrders)) {
    const woRes = reservations.filter((r) => r.workOrderId === woId);
    if (woRes.length === 0) {
      next[woId] = { ...wo, partsKittedReady: false };
      continue;
    }
    const allCovered = woRes.every((r) =>
      hasStorekeeper
        ? r.shortageQty === 0 && r.pickedQty === r.requestedQty
        : r.shortageQty === 0 && r.reservedQty + r.pickedQty === r.requestedQty,
    );
    next[woId] = { ...wo, partsKittedReady: allCovered };
  }
  return next;
}

/**
 * Rule 2: Reservations are filled in the order they were made (FIFO).
 */
function fillShortagesFifo(
  bins: Readonly<Record<string, BinState>>,
  reservations: readonly Reservation[],
  binId: string,
): Reservation[] {
  const bin = bins[binId];
  let currentlyReserved = 0;
  for (const r of reservations) {
    if (r.binId === binId) {
      currentlyReserved += r.reservedQty;
    }
  }
  let free = Math.max(0, bin.onHand - currentlyReserved);
  if (free <= 0) {
    return [...reservations];
  }

  const orderedIds = reservations
    .filter((r) => r.binId === binId && r.shortageQty > 0)
    .sort((a, b) => a.createdSeq - b.createdSeq)
    .map((r) => r.id);

  const fillById = new Map<string, number>();
  for (const id of orderedIds) {
    if (free <= 0) break;
    const res = reservations.find((r) => r.id === id)!;
    const take = Math.min(free, res.shortageQty);
    fillById.set(id, take);
    free -= take;
  }

  return reservations.map((r) => {
    const add = fillById.get(r.id) ?? 0;
    if (add === 0) return r;
    return {
      ...r,
      reservedQty: r.reservedQty + add,
      shortageQty: r.shortageQty - add,
    };
  });
}

/**
 * Rule 5: When stock drops below reserved, the newest unpicked reservation
 * loses cover first, becomes a shortage, and its work order goes back to Not ready.
 * Picked kits keep their parts.
 */
function shedUnpickedReservationsNewestFirst(
  bins: Readonly<Record<string, BinState>>,
  reservations: readonly Reservation[],
  binId: string,
): Reservation[] {
  const bin = bins[binId];
  let totalReserved = 0;
  for (const r of reservations) {
    if (r.binId === binId) {
      totalReserved += r.reservedQty;
    }
  }
  const maxReservable = Math.max(0, bin.onHand);
  let excess = totalReserved - maxReservable;
  if (excess <= 0) {
    return [...reservations];
  }

  const newestFirstIds = reservations
    .filter((r) => r.binId === binId && r.reservedQty > 0)
    .sort((a, b) => b.createdSeq - a.createdSeq)
    .map((r) => r.id);

  const dropById = new Map<string, number>();
  for (const id of newestFirstIds) {
    if (excess <= 0) break;
    const res = reservations.find((r) => r.id === id)!;
    const drop = Math.min(excess, res.reservedQty);
    dropById.set(id, drop);
    excess -= drop;
  }

  return reservations.map((r) => {
    const drop = dropById.get(r.id) ?? 0;
    if (drop === 0) return r;
    return {
      ...r,
      reservedQty: r.reservedQty - drop,
      shortageQty: r.shortageQty + drop,
    };
  });
}

interface StockInResult {
  readonly holeQueue: HoleEntry[];
  readonly positiveStockValueCents: Cents;
  readonly averageCostCents: number;
  readonly costVarianceDeltaCents: Cents;
}

/**
 * Core Rule 9 stock-in valuation used by receipts, returns, and positive count adjustments.
 */
function applyStockInValuation(
  state: PartLedgerState,
  qty: number,
  totalInCostCents: Cents,
): StockInResult {
  const beforeTotal = siteTotalStock(state);
  const unitPrice = totalInCostCents / qty;

  if (beforeTotal < 0) {
    const holeToFill = Math.min(qty, -beforeTotal);
    const remPositive = qty - holeToFill;
    const filledCostCents =
      holeToFill === qty
        ? totalInCostCents
        : Math.round((totalInCostCents * holeToFill) / qty);
    const remPositiveCostCents = totalInCostCents - filledCostCents;

    let remainingToFill = holeToFill;
    let filledHoleOriginalCostCents = 0;
    const nextHoleQueue: HoleEntry[] = [];

    for (const h of state.holeQueue) {
      if (remainingToFill <= 0) {
        nextHoleQueue.push(h);
        continue;
      }
      const take = Math.min(remainingToFill, h.qtyRemaining);
      filledHoleOriginalCostCents += take * h.unitCostCents;
      remainingToFill -= take;
      if (h.qtyRemaining - take > 0) {
        nextHoleQueue.push({ ...h, qtyRemaining: h.qtyRemaining - take });
      }
    }

    const costVarianceDeltaCents = filledCostCents - filledHoleOriginalCostCents;
    return {
      holeQueue: nextHoleQueue,
      positiveStockValueCents: remPositive > 0 ? remPositiveCostCents : 0,
      // Rule 9 bullet 4: Any receipt arriving at or below zero sets average to receipt price.
      averageCostCents: unitPrice,
      costVarianceDeltaCents,
    };
  }

  if (beforeTotal === 0) {
    return {
      holeQueue: [],
      positiveStockValueCents: totalInCostCents,
      averageCostCents: unitPrice,
      costVarianceDeltaCents: 0,
    };
  }

  const nextPosVal = state.positiveStockValueCents + totalInCostCents;
  return {
    holeQueue: [],
    positiveStockValueCents: nextPosVal,
    averageCostCents: nextPosVal / (beforeTotal + qty),
    costVarianceDeltaCents: 0,
  };
}

interface StockOutResult {
  readonly holeQueue: HoleEntry[];
  readonly positiveStockValueCents: Cents;
  readonly averageCostCents: number;
  readonly outCostCents: Cents;
  readonly noCost: boolean;
}

/**
 * Core Rule 4 + Rule 9 stock-out valuation used by issues, kit issues, and negative count adjustments.
 */
function applyStockOutValuation(
  state: PartLedgerState,
  qty: number,
  issueId: string,
): StockOutResult {
  const beforeTotal = siteTotalStock(state);
  const fromPositive = Math.min(qty, Math.max(0, beforeTotal));
  const intoHole = qty - fromPositive;

  let positiveChargeCents = 0;
  let nextPositiveStockValue = state.positiveStockValueCents;
  let nextAvg = state.averageCostCents;

  if (fromPositive > 0) {
    positiveChargeCents =
      fromPositive === beforeTotal
        ? state.positiveStockValueCents
        : Math.round((state.positiveStockValueCents * fromPositive) / beforeTotal);
    nextPositiveStockValue = state.positiveStockValueCents - positiveChargeCents;
    const remainingPositive = beforeTotal - fromPositive;
    if (remainingPositive > 0) {
      nextAvg = nextPositiveStockValue / remainingPositive;
    }
  }

  const nextHoleQueue = [...state.holeQueue];
  let holeChargeCents = 0;
  let noCost = false;

  if (intoHole > 0) {
    const fb = fallbackUnitCostCents(state);
    noCost = fb.noCost;
    holeChargeCents = intoHole * fb.unitCostCents;
    nextHoleQueue.push({
      issueId,
      qtyRemaining: intoHole,
      unitCostCents: fb.unitCostCents,
    });
  }

  return {
    holeQueue: nextHoleQueue,
    positiveStockValueCents: nextPositiveStockValue,
    averageCostCents: nextAvg,
    outCostCents: positiveChargeCents + holeChargeCents,
    noCost,
  };
}

export function ensureWorkOrder(
  state: PartLedgerState,
  workOrderId: string,
  status: WorkOrderStatus = "Open",
): PartLedgerState {
  if (state.workOrders[workOrderId]) {
    return state;
  }
  return {
    ...state,
    workOrders: {
      ...state.workOrders,
      [workOrderId]: { workOrderId, status, partsKittedReady: false },
    },
  };
}

export function setWorkOrderStatus(
  state: PartLedgerState,
  workOrderId: string,
  status: WorkOrderStatus,
): PartLedgerState {
  const existing = state.workOrders[workOrderId] ?? {
    workOrderId,
    status,
    partsKittedReady: false,
  };
  return {
    ...state,
    workOrders: {
      ...state.workOrders,
      [workOrderId]: { ...existing, status },
    },
  };
}

export function receiveStock(
  state: PartLedgerState,
  args: {
    readonly binId: string;
    readonly qty: number;
    readonly unitPriceCents: Cents;
    readonly happenedAt: number;
  },
): PartLedgerState {
  const bin = requireBin(state, args.binId);
  requirePositiveInt(args.qty, "qty");
  requireNonNegativeInt(args.unitPriceCents, "unitPriceCents");

  const receiptTotalCents = args.qty * args.unitPriceCents;
  const val = applyStockInValuation(state, args.qty, receiptTotalCents);

  const nextBins: Record<string, BinState> = {
    ...state.bins,
    [args.binId]: { ...bin, onHand: bin.onHand + args.qty },
  };
  const nextReservations = fillShortagesFifo(nextBins, state.reservations, args.binId);
  const nextWorkOrders = recomputeWorkOrderReadiness(
    state.workOrders,
    nextReservations,
    state.hasStorekeeper,
  );
  const seq = state.seq + 1;

  return {
    ...state,
    hasBeenReceived: true,
    noCostFlag: false,
    bins: nextBins,
    reservations: nextReservations,
    workOrders: nextWorkOrders,
    holeQueue: val.holeQueue,
    positiveStockValueCents: val.positiveStockValueCents,
    averageCostCents: val.averageCostCents,
    purchasesCents: state.purchasesCents + receiptTotalCents,
    costVarianceCents: state.costVarianceCents + val.costVarianceDeltaCents,
    movements: [
      ...state.movements,
      {
        seq,
        kind: "receipt",
        binId: args.binId,
        qtyDelta: args.qty,
        happenedAt: args.happenedAt,
        recordedAt: args.happenedAt,
        note: `Receipt ${args.qty} @ ${args.unitPriceCents}c`,
      },
    ],
    seq,
  };
}

export function reservePart(
  state: PartLedgerState,
  args: {
    readonly reservationId: string;
    readonly workOrderId: string;
    readonly binId: string;
    readonly qty: number;
  },
): PartLedgerState {
  requireBin(state, args.binId);
  requirePositiveInt(args.qty, "qty");

  const withWo = ensureWorkOrder(state, args.workOrderId, "Open");
  const avail = Math.max(0, availableInBin(withWo, args.binId));
  const reservedQty = Math.min(args.qty, avail);
  const shortageQty = args.qty - reservedQty;
  const seq = withWo.seq + 1;

  const nextReservations: Reservation[] = [
    ...withWo.reservations,
    {
      id: args.reservationId,
      workOrderId: args.workOrderId,
      binId: args.binId,
      requestedQty: args.qty,
      reservedQty,
      pickedQty: 0,
      shortageQty,
      createdSeq: seq,
    },
  ];
  const nextWorkOrders = recomputeWorkOrderReadiness(
    withWo.workOrders,
    nextReservations,
    withWo.hasStorekeeper,
  );

  return {
    ...withWo,
    reservations: nextReservations,
    workOrders: nextWorkOrders,
    seq,
  };
}

export function moveReservation(
  state: PartLedgerState,
  args: {
    readonly fromReservationId: string;
    readonly toReservationId: string;
    readonly toWorkOrderId: string;
    readonly qty: number;
  },
): PartLedgerState {
  requirePositiveInt(args.qty, "qty");
  const source = state.reservations.find((r) => r.id === args.fromReservationId);
  if (!source) {
    throw new Error(`Unknown reservation: ${args.fromReservationId}`);
  }
  if (args.qty > source.reservedQty) {
    throw new Error(
      `Cannot move ${args.qty} unpicked reserved units; only ${source.reservedQty} available on ${args.fromReservationId}`,
    );
  }

  const withWo = ensureWorkOrder(state, args.toWorkOrderId, "Open");
  const seq = withWo.seq + 1;

  const nextReservations: Reservation[] = withWo.reservations.map((r) =>
    r.id === source.id
      ? {
          ...r,
          reservedQty: r.reservedQty - args.qty,
          shortageQty: r.shortageQty + args.qty,
        }
      : r,
  );
  nextReservations.push({
    id: args.toReservationId,
    workOrderId: args.toWorkOrderId,
    binId: source.binId,
    requestedQty: args.qty,
    reservedQty: args.qty,
    pickedQty: 0,
    shortageQty: 0,
    createdSeq: seq,
  });

  const nextWorkOrders = recomputeWorkOrderReadiness(
    withWo.workOrders,
    nextReservations,
    withWo.hasStorekeeper,
  );

  return {
    ...withWo,
    reservations: nextReservations,
    workOrders: nextWorkOrders,
    seq,
  };
}

/**
 * Rule 5: Storekeeper picks reserved parts to a staging spot and marks the kit ready.
 * Picked parts leave bin.onHand into exclusive staging (still site inventory until issued).
 */
export function pickKit(
  state: PartLedgerState,
  args: {
    readonly workOrderId: string;
    readonly happenedAt: number;
  },
): PartLedgerState {
  const woRes = state.reservations.filter((r) => r.workOrderId === args.workOrderId);
  if (woRes.length === 0) {
    throw new Error(`No reservations found for work order ${args.workOrderId}`);
  }
  if (woRes.some((r) => r.shortageQty > 0)) {
    throw new Error(`Cannot pick kit for ${args.workOrderId}: unresolved shortage`);
  }

  const nextBins: Record<string, BinState> = { ...state.bins };
  const newMovements: MovementRecord[] = [];
  let seq = state.seq;

  const nextReservations = state.reservations.map((r) => {
    if (r.workOrderId !== args.workOrderId || r.reservedQty === 0) {
      return r;
    }
    const bin = nextBins[r.binId];
    if (bin.onHand < r.reservedQty) {
      throw new Error(
        `Bin ${r.binId} has ${bin.onHand} on hand, cannot pick ${r.reservedQty} for ${args.workOrderId}`,
      );
    }
    nextBins[r.binId] = { ...bin, onHand: bin.onHand - r.reservedQty };
    seq += 1;
    newMovements.push({
      seq,
      kind: "kit_pick",
      binId: r.binId,
      qtyDelta: -r.reservedQty,
      happenedAt: args.happenedAt,
      recordedAt: args.happenedAt,
      note: `Picked ${r.reservedQty} to kit for ${args.workOrderId}`,
    });
    return {
      ...r,
      pickedQty: r.pickedQty + r.reservedQty,
      reservedQty: 0,
    };
  });

  const nextWorkOrders = recomputeWorkOrderReadiness(
    state.workOrders,
    nextReservations,
    state.hasStorekeeper,
  );

  return {
    ...state,
    bins: nextBins,
    reservations: nextReservations,
    workOrders: nextWorkOrders,
    movements: [...state.movements, ...newMovements],
    seq,
  };
}

/**
 * Issue parts that were already picked to a work order's kit.
 */
export function issueFromKit(
  state: PartLedgerState,
  args: {
    readonly issueId: string;
    readonly workOrderId: string;
    readonly happenedAt: number;
  },
): PartLedgerState {
  const woRes = state.reservations.filter(
    (r) => r.workOrderId === args.workOrderId && r.pickedQty > 0,
  );
  if (woRes.length === 0) {
    throw new Error(`No picked kit units for work order ${args.workOrderId}`);
  }

  const totalPicked = woRes.reduce((acc, r) => acc + r.pickedQty, 0);
  const out = applyStockOutValuation(state, totalPicked, args.issueId);
  const seq = state.seq + 1;

  const nextReservations = state.reservations.filter(
    (r) => !(r.workOrderId === args.workOrderId && r.pickedQty > 0),
  );
  const nextWorkOrders = recomputeWorkOrderReadiness(
    state.workOrders,
    nextReservations,
    state.hasStorekeeper,
  );

  const issueRecord: IssueRecord = {
    issueId: args.issueId,
    workOrderId: args.workOrderId,
    binId: woRes[0].binId,
    qty: totalPicked,
    returnedQty: 0,
    totalCostCents: out.outCostCents,
    unitCostCents: out.outCostCents / totalPicked,
    noCost: out.noCost,
    happenedAt: args.happenedAt,
  };

  return {
    ...state,
    noCostFlag: state.noCostFlag || out.noCost,
    reservations: nextReservations,
    workOrders: nextWorkOrders,
    issues: { ...state.issues, [args.issueId]: issueRecord },
    holeQueue: out.holeQueue,
    positiveStockValueCents: out.positiveStockValueCents,
    averageCostCents: out.averageCostCents,
    chargesCents: state.chargesCents + out.outCostCents,
    movements: [
      ...state.movements,
      {
        seq,
        kind: "kit_issue",
        binId: woRes[0].binId,
        qtyDelta: -totalPicked,
        happenedAt: args.happenedAt,
        recordedAt: args.happenedAt,
        note: `Issued ${totalPicked} from kit for ${args.workOrderId}`,
      },
    ],
    seq,
  };
}

/**
 * Cancel a work order's kit/reservations, returning picked units to their bins.
 */
export function cancelKit(
  state: PartLedgerState,
  args: {
    readonly workOrderId: string;
    readonly happenedAt: number;
  },
): PartLedgerState {
  const nextBins: Record<string, BinState> = { ...state.bins };
  const touchedBins = new Set<string>();
  const newMovements: MovementRecord[] = [];
  let seq = state.seq;

  for (const r of state.reservations) {
    if (r.workOrderId !== args.workOrderId) continue;
    touchedBins.add(r.binId);
    if (r.pickedQty > 0) {
      const bin = nextBins[r.binId];
      nextBins[r.binId] = { ...bin, onHand: bin.onHand + r.pickedQty };
      seq += 1;
      newMovements.push({
        seq,
        kind: "kit_cancel",
        binId: r.binId,
        qtyDelta: r.pickedQty,
        happenedAt: args.happenedAt,
        recordedAt: args.happenedAt,
        note: `Returned ${r.pickedQty} from cancelled kit ${args.workOrderId}`,
      });
    }
  }

  let nextReservations = state.reservations.filter(
    (r) => r.workOrderId !== args.workOrderId,
  );
  for (const binId of touchedBins) {
    nextReservations = fillShortagesFifo(nextBins, nextReservations, binId);
  }

  const withStatus = setWorkOrderStatus(state, args.workOrderId, "Cancelled");
  const nextWorkOrders = recomputeWorkOrderReadiness(
    withStatus.workOrders,
    nextReservations,
    state.hasStorekeeper,
  );

  return {
    ...withStatus,
    bins: nextBins,
    reservations: nextReservations,
    workOrders: nextWorkOrders,
    movements: [...state.movements, ...newMovements],
    seq,
  };
}

/**
 * Rule 3, 4, 5, 9 + Work Order Rule 18:
 * Issue stock directly from a bin (online or offline/late).
 */
export function issuePart(
  state: PartLedgerState,
  args: {
    readonly issueId: string;
    readonly binId: string;
    readonly qty: number;
    readonly workOrderId?: string | null;
    readonly happenedAt: number;
    readonly arrivedAt?: number;
    readonly forceLate?: boolean;
  },
): PartLedgerState {
  const bin = requireBin(state, args.binId);
  requirePositiveInt(args.qty, "qty");

  const arrivedAt = args.arrivedAt ?? args.happenedAt;
  const wo = args.workOrderId ? state.workOrders[args.workOrderId] : undefined;
  const isLate =
    Boolean(args.forceLate) ||
    (wo !== undefined &&
      (wo.status === "Closed" || wo.status === "Cancelled" || wo.status === "Complete"));

  const isPreCount = bin.lastCountAt !== null && args.happenedAt < bin.lastCountAt;
  const seq = state.seq + 1;

  if (isPreCount) {
    // Work Order Rule 18: dated before a later count of the same bin -> does not move onHand again.
    const fb = fallbackUnitCostCents(state);
    const chargeCents = args.qty * fb.unitCostCents;

    const issueRecord: IssueRecord = {
      issueId: args.issueId,
      workOrderId: args.workOrderId ?? null,
      binId: args.binId,
      qty: args.qty,
      returnedQty: 0,
      totalCostCents: chargeCents,
      unitCostCents: fb.unitCostCents,
      noCost: fb.noCost,
      happenedAt: args.happenedAt,
    };

    const nextLateEntries = isLate
      ? [
          ...state.lateEntries,
          {
            id: `late-${args.issueId}`,
            kind: "issue" as const,
            workOrderId: args.workOrderId ?? "unassigned",
            binId: args.binId,
            qty: args.qty,
            happenedAt: args.happenedAt,
            arrivedAt,
            appliedToOnHand: false,
            signedCostCents: chargeCents,
            status: "pending" as const,
            dispositionTarget: null,
            reason: null,
            reopenedClosedWo: false,
          },
        ]
      : state.lateEntries;

    const addChargeNow = !isLate || state.policy.includePendingLateChargesInLedger;
    const countVarOffset = state.policy.offsetCountVarianceOnPreCountLateMovement
      ? -chargeCents
      : 0;

    return {
      ...state,
      noCostFlag: state.noCostFlag || fb.noCost,
      issues: { ...state.issues, [args.issueId]: issueRecord },
      chargesCents: state.chargesCents + (addChargeNow ? chargeCents : 0),
      pendingLateChargesCents: state.pendingLateChargesCents + (isLate ? chargeCents : 0),
      countVarianceCents: state.countVarianceCents + countVarOffset,
      lateEntries: nextLateEntries,
      movements: [
        ...state.movements,
        {
          seq,
          kind: "issue",
          binId: args.binId,
          qtyDelta: 0,
          happenedAt: args.happenedAt,
          recordedAt: arrivedAt,
          note: `Pre-count issue ${args.qty} (onHand unchanged; already in count)`,
        },
      ],
      seq,
    };
  }

  // Physical movement applies immediately on arrival (Rules 4, 5, 9, WO 18).
  const out = applyStockOutValuation(state, args.qty, args.issueId);
  const newBinOnHand = bin.onHand - args.qty;
  const nextBins: Record<string, BinState> = {
    ...state.bins,
    [args.binId]: { ...bin, onHand: newBinOnHand },
  };
  const nextReservations = shedUnpickedReservationsNewestFirst(
    nextBins,
    state.reservations,
    args.binId,
  );
  const nextWorkOrders = recomputeWorkOrderReadiness(
    state.workOrders,
    nextReservations,
    state.hasStorekeeper,
  );

  const issueRecord: IssueRecord = {
    issueId: args.issueId,
    workOrderId: args.workOrderId ?? null,
    binId: args.binId,
    qty: args.qty,
    returnedQty: 0,
    totalCostCents: out.outCostCents,
    unitCostCents: out.outCostCents / args.qty,
    noCost: out.noCost,
    happenedAt: args.happenedAt,
  };

  const nextLateEntries = isLate
    ? [
        ...state.lateEntries,
        {
          id: `late-${args.issueId}`,
          kind: "issue" as const,
          workOrderId: args.workOrderId ?? "unassigned",
          binId: args.binId,
          qty: args.qty,
          happenedAt: args.happenedAt,
          arrivedAt,
          appliedToOnHand: true,
          signedCostCents: out.outCostCents,
          status: "pending" as const,
          dispositionTarget: null,
          reason: null,
          reopenedClosedWo: false,
        },
      ]
    : state.lateEntries;

  const addChargeNow = !isLate || state.policy.includePendingLateChargesInLedger;

  return {
    ...state,
    noCostFlag: state.noCostFlag || out.noCost,
    flaggedForCount: state.flaggedForCount || newBinOnHand < 0,
    bins: nextBins,
    reservations: nextReservations,
    workOrders: nextWorkOrders,
    issues: { ...state.issues, [args.issueId]: issueRecord },
    holeQueue: out.holeQueue,
    positiveStockValueCents: out.positiveStockValueCents,
    averageCostCents: out.averageCostCents,
    chargesCents: state.chargesCents + (addChargeNow ? out.outCostCents : 0),
    pendingLateChargesCents:
      state.pendingLateChargesCents + (isLate ? out.outCostCents : 0),
    lateEntries: nextLateEntries,
    movements: [
      ...state.movements,
      {
        seq,
        kind: "issue",
        binId: args.binId,
        qtyDelta: -args.qty,
        happenedAt: args.happenedAt,
        recordedAt: arrivedAt,
        note: `Issued ${args.qty} (cost ${out.outCostCents}c)`,
      },
    ],
    seq,
  };
}

/**
 * Rule 9 bullet 5: A return is treated as a receipt at the cost it was issued at.
 */
export function returnPart(
  state: PartLedgerState,
  args: {
    readonly issueId: string;
    readonly binId: string;
    readonly qty: number;
    readonly happenedAt: number;
    readonly arrivedAt?: number;
    readonly forceLate?: boolean;
  },
): PartLedgerState {
  const bin = requireBin(state, args.binId);
  requirePositiveInt(args.qty, "qty");

  const issue = state.issues[args.issueId];
  if (!issue) {
    throw new Error(`Unknown issueId for return: ${args.issueId}`);
  }
  const returnable = issue.qty - issue.returnedQty;
  if (args.qty > returnable) {
    throw new Error(
      `Cannot return ${args.qty} from ${args.issueId}; only ${returnable} remaining`,
    );
  }

  const arrivedAt = args.arrivedAt ?? args.happenedAt;
  const wo = issue.workOrderId ? state.workOrders[issue.workOrderId] : undefined;
  const isLate =
    Boolean(args.forceLate) ||
    (wo !== undefined &&
      (wo.status === "Closed" || wo.status === "Cancelled" || wo.status === "Complete"));

  // Compute exact return cost so returning all units matches original totalCostCents exactly.
  const prevReturnedCost = Math.round(
    (issue.totalCostCents * issue.returnedQty) / issue.qty,
  );
  const nextReturnedQty = issue.returnedQty + args.qty;
  const nextReturnedCost =
    nextReturnedQty === issue.qty
      ? issue.totalCostCents
      : Math.round((issue.totalCostCents * nextReturnedQty) / issue.qty);
  const returnCostCents = nextReturnedCost - prevReturnedCost;

  const updatedIssue: IssueRecord = { ...issue, returnedQty: nextReturnedQty };
  const isPreCount = bin.lastCountAt !== null && args.happenedAt < bin.lastCountAt;
  const seq = state.seq + 1;

  if (isPreCount) {
    const nextLateEntries = isLate
      ? [
          ...state.lateEntries,
          {
            id: `late-ret-${seq}`,
            kind: "return" as const,
            workOrderId: issue.workOrderId ?? "unassigned",
            binId: args.binId,
            qty: args.qty,
            happenedAt: args.happenedAt,
            arrivedAt,
            appliedToOnHand: false,
            signedCostCents: -returnCostCents,
            status: "pending" as const,
            dispositionTarget: null,
            reason: null,
            reopenedClosedWo: false,
          },
        ]
      : state.lateEntries;

    const applyCreditNow = !isLate || state.policy.includePendingLateChargesInLedger;
    const countVarOffset = state.policy.offsetCountVarianceOnPreCountLateMovement
      ? returnCostCents
      : 0;

    return {
      ...state,
      issues: { ...state.issues, [args.issueId]: updatedIssue },
      chargesCents: state.chargesCents - (applyCreditNow ? returnCostCents : 0),
      pendingLateChargesCents:
        state.pendingLateChargesCents - (isLate ? returnCostCents : 0),
      countVarianceCents: state.countVarianceCents + countVarOffset,
      lateEntries: nextLateEntries,
      movements: [
        ...state.movements,
        {
          seq,
          kind: "return",
          binId: args.binId,
          qtyDelta: 0,
          happenedAt: args.happenedAt,
          recordedAt: arrivedAt,
          note: `Pre-count return ${args.qty} (onHand unchanged; already in count)`,
        },
      ],
      seq,
    };
  }

  const val = applyStockInValuation(state, args.qty, returnCostCents);
  const nextBins: Record<string, BinState> = {
    ...state.bins,
    [args.binId]: { ...bin, onHand: bin.onHand + args.qty },
  };
  const nextReservations = fillShortagesFifo(nextBins, state.reservations, args.binId);
  const nextWorkOrders = recomputeWorkOrderReadiness(
    state.workOrders,
    nextReservations,
    state.hasStorekeeper,
  );

  const nextLateEntries = isLate
    ? [
        ...state.lateEntries,
        {
          id: `late-ret-${seq}`,
          kind: "return" as const,
          workOrderId: issue.workOrderId ?? "unassigned",
          binId: args.binId,
          qty: args.qty,
          happenedAt: args.happenedAt,
          arrivedAt,
          appliedToOnHand: true,
          signedCostCents: -returnCostCents,
          status: "pending" as const,
          dispositionTarget: null,
          reason: null,
          reopenedClosedWo: false,
        },
      ]
    : state.lateEntries;

  const applyCreditNow = !isLate || state.policy.includePendingLateChargesInLedger;

  return {
    ...state,
    bins: nextBins,
    reservations: nextReservations,
    workOrders: nextWorkOrders,
    issues: { ...state.issues, [args.issueId]: updatedIssue },
    holeQueue: val.holeQueue,
    positiveStockValueCents: val.positiveStockValueCents,
    averageCostCents: val.averageCostCents,
    chargesCents: state.chargesCents - (applyCreditNow ? returnCostCents : 0),
    pendingLateChargesCents:
      state.pendingLateChargesCents - (isLate ? returnCostCents : 0),
    costVarianceCents: state.costVarianceCents + val.costVarianceDeltaCents,
    lateEntries: nextLateEntries,
    movements: [
      ...state.movements,
      {
        seq,
        kind: "return",
        binId: args.binId,
        qtyDelta: args.qty,
        happenedAt: args.happenedAt,
        recordedAt: arrivedAt,
        note: `Returned ${args.qty} from ${args.issueId} (credit ${returnCostCents}c)`,
      },
    ],
    seq,
  };
}

/**
 * Rule 10: Cycle count on a bin. Differences become adjustments with a reason and name.
 */
export function cycleCount(
  state: PartLedgerState,
  args: {
    readonly binId: string;
    readonly countedQty: number;
    readonly countedAt: number;
    readonly reason: string;
    readonly counterName: string;
  },
): PartLedgerState {
  const bin = requireBin(state, args.binId);
  requireNonNegativeInt(args.countedQty, "countedQty");

  const delta = args.countedQty - bin.onHand;
  const seq = state.seq + 1;
  const nextBins: Record<string, BinState> = {
    ...state.bins,
    [args.binId]: {
      ...bin,
      onHand: args.countedQty,
      lastCountAt:
        bin.lastCountAt === null
          ? args.countedAt
          : Math.max(bin.lastCountAt, args.countedAt),
    },
  };

  if (delta === 0) {
    return {
      ...state,
      bins: nextBins,
      movements: [
        ...state.movements,
        {
          seq,
          kind: "cycle_count",
          binId: args.binId,
          qtyDelta: 0,
          happenedAt: args.countedAt,
          recordedAt: args.countedAt,
          note: `Cycle count by ${args.counterName}: no diff (${args.reason})`,
        },
      ],
      seq,
    };
  }

  if (delta < 0) {
    const loss = -delta;
    const out = applyStockOutValuation(state, loss, `count-loss-${seq}`);
    const nextReservations = shedUnpickedReservationsNewestFirst(
      nextBins,
      state.reservations,
      args.binId,
    );
    const nextWorkOrders = recomputeWorkOrderReadiness(
      state.workOrders,
      nextReservations,
      state.hasStorekeeper,
    );
    const countVarDelta = state.policy.bookCountAdjustmentToVariance
      ? out.outCostCents
      : 0;

    return {
      ...state,
      bins: nextBins,
      reservations: nextReservations,
      workOrders: nextWorkOrders,
      holeQueue: out.holeQueue,
      positiveStockValueCents: out.positiveStockValueCents,
      averageCostCents: out.averageCostCents,
      countVarianceCents: state.countVarianceCents + countVarDelta,
      movements: [
        ...state.movements,
        {
          seq,
          kind: "cycle_count",
          binId: args.binId,
          qtyDelta: delta,
          happenedAt: args.countedAt,
          recordedAt: args.countedAt,
          note: `Cycle count by ${args.counterName}: ${delta} (${args.reason})`,
        },
      ],
      seq,
    };
  }

  // delta > 0 (surplus)
  const fb = fallbackUnitCostCents(state);
  const gainCostCents = delta * fb.unitCostCents;
  const val = applyStockInValuation(state, delta, gainCostCents);
  const nextReservations = fillShortagesFifo(nextBins, state.reservations, args.binId);
  const nextWorkOrders = recomputeWorkOrderReadiness(
    state.workOrders,
    nextReservations,
    state.hasStorekeeper,
  );
  const countVarDelta = state.policy.bookCountAdjustmentToVariance ? -gainCostCents : 0;

  return {
    ...state,
    bins: nextBins,
    reservations: nextReservations,
    workOrders: nextWorkOrders,
    holeQueue: val.holeQueue,
    positiveStockValueCents: val.positiveStockValueCents,
    averageCostCents: val.averageCostCents,
    costVarianceCents: state.costVarianceCents + val.costVarianceDeltaCents,
    countVarianceCents: state.countVarianceCents + countVarDelta,
    movements: [
      ...state.movements,
      {
        seq,
        kind: "cycle_count",
        binId: args.binId,
        qtyDelta: delta,
        happenedAt: args.countedAt,
        recordedAt: args.countedAt,
        note: `Cycle count by ${args.counterName}: +${delta} (${args.reason})`,
      },
    ],
    seq,
  };
}

/**
 * Work Order Rule 18: Supervisor accepts or rejects a late entry in the review queue.
 */
export function reviewLateEntry(
  state: PartLedgerState,
  args:
    | { readonly lateEntryId: string; readonly decision: "accept" }
    | {
        readonly lateEntryId: string;
        readonly decision: "reject";
        readonly reason: string;
        readonly rechargeTarget: string;
      },
): PartLedgerState {
  const entry = state.lateEntries.find((e) => e.id === args.lateEntryId);
  if (!entry) {
    throw new Error(`Unknown late entry: ${args.lateEntryId}`);
  }
  if (entry.status !== "pending") {
    throw new Error(`Late entry ${args.lateEntryId} already reviewed (${entry.status})`);
  }

  if (args.decision === "reject") {
    if (!args.reason.trim() || !args.rechargeTarget.trim()) {
      throw new Error(
        "Rejected late entry requires a reason and an asset/cost-centre rechargeTarget",
      );
    }
  }

  const wo = state.workOrders[entry.workOrderId];
  const reopenedClosedWo =
    args.decision === "accept" && wo !== undefined && wo.status === "Closed";

  const nextLateEntries: LateEntryRecord[] = state.lateEntries.map((e) => {
    if (e.id !== args.lateEntryId) return e;
    if (args.decision === "accept") {
      return {
        ...e,
        status: "accepted",
        dispositionTarget: e.workOrderId,
        reason: reopenedClosedWo ? "late offline entry" : null,
        reopenedClosedWo,
      };
    }
    return {
      ...e,
      status: "rejected_recharged",
      dispositionTarget: args.rechargeTarget,
      reason: args.reason,
      reopenedClosedWo: false,
    };
  });

  const deferredChargeToAdd = state.policy.includePendingLateChargesInLedger
    ? 0
    : entry.signedCostCents;

  return {
    ...state,
    chargesCents: state.chargesCents + deferredChargeToAdd,
    pendingLateChargesCents: state.pendingLateChargesCents - entry.signedCostCents,
    lateEntries: nextLateEntries,
  };
}

/**
 * Check all pass-check invariants on the current ledger state.
 */
export function checkInvariants(state: PartLedgerState): InvariantReport {
  const violations: string[] = [];

  const sv = stockValueCents(state);
  const totalVariance = state.costVarianceCents + state.countVarianceCents;
  const rhs = sv + state.chargesCents + totalVariance;
  const diff = state.purchasesCents - rhs;
  if (diff !== 0) {
    violations.push(
      `Accounting mismatch: purchases(${state.purchasesCents}) != stockValue(${sv}) + charges(${state.chargesCents}) + variance(${totalVariance}) [diff=${diff}]`,
    );
  }

  if (!Number.isFinite(state.averageCostCents) || state.averageCostCents < 0) {
    violations.push(`Invalid averageCostCents: ${state.averageCostCents}`);
  }

  // Check reservation and kitting exclusivity per bin.
  let overReservedUnits = 0;
  for (const bin of Object.values(state.bins)) {
    const resQty = reservedInBin(state, bin.binId);
    const maxReservable = Math.max(0, bin.onHand);
    if (resQty > maxReservable) {
      overReservedUnits += resQty - maxReservable;
      violations.push(
        `Bin ${bin.binId} over-reserved: reserved(${resQty}) > max(0, onHand(${bin.onHand}))`,
      );
    }
  }

  // Check no two work orders share a kitted unit:
  // Every picked unit sits in its own WO's staging slot (removed from bin.onHand),
  // and unpicked reservations cannot exceed max(0, bin.onHand).
  // Thus total (reserved + picked) across all WOs must not exceed sum(max(0, bin.onHand)) + totalPicked.
  let totalReserved = 0;
  let totalPicked = 0;
  for (const r of state.reservations) {
    totalReserved += r.reservedQty;
    totalPicked += r.pickedQty;
  }
  let positiveShelf = 0;
  for (const bin of Object.values(state.bins)) {
    positiveShelf += Math.max(0, bin.onHand);
  }
  const doubleKittedUnits = Math.max(
    0,
    totalReserved + totalPicked - (positiveShelf + totalPicked),
  );
  if (doubleKittedUnits > 0) {
    violations.push(`Double-kitted/over-allocated units detected: ${doubleKittedUnits}`);
  }

  // Internal hole consistency when siteTotalStock < 0
  const siteTotal = siteTotalStock(state);
  if (siteTotal < 0 && holeQty(state) !== -siteTotal) {
    violations.push(
      `Hole queue mismatch: holeQty(${holeQty(state)}) != -siteTotalStock(${-siteTotal})`,
    );
  }
  if (siteTotal >= 0 && holeQty(state) !== 0) {
    violations.push(`Hole queue non-empty while siteTotalStock=${siteTotal}`);
  }

  return {
    ok: violations.length === 0,
    purchasesCents: state.purchasesCents,
    stockValueCents: sv,
    chargesCents: state.chargesCents,
    varianceCents: totalVariance,
    reconciliationDiffCents: diff,
    averageCostCents: state.averageCostCents,
    doubleKittedUnits,
    overReservedUnits,
    violations,
  };
}
