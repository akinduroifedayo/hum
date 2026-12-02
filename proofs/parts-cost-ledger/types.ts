export type Cents = number;

export type WorkOrderStatus = "Open" | "Complete" | "Closed" | "Cancelled";

export interface BinState {
  readonly binId: string;
  readonly onHand: number;
  readonly lastCountAt: number | null;
}

export interface Reservation {
  readonly id: string;
  readonly workOrderId: string;
  readonly binId: string;
  readonly requestedQty: number;
  readonly reservedQty: number;
  readonly pickedQty: number;
  readonly shortageQty: number;
  readonly createdSeq: number;
}

export interface WorkOrderState {
  readonly workOrderId: string;
  readonly status: WorkOrderStatus;
  readonly partsKittedReady: boolean;
}

export interface IssueRecord {
  readonly issueId: string;
  readonly workOrderId: string | null;
  readonly binId: string;
  readonly qty: number;
  readonly returnedQty: number;
  readonly totalCostCents: Cents;
  readonly unitCostCents: number;
  readonly noCost: boolean;
  readonly happenedAt: number;
}

export interface HoleEntry {
  readonly issueId: string;
  readonly qtyRemaining: number;
  readonly unitCostCents: number;
}

export interface LateEntryRecord {
  readonly id: string;
  readonly kind: "issue" | "return";
  readonly workOrderId: string;
  readonly binId: string;
  readonly qty: number;
  readonly happenedAt: number;
  readonly arrivedAt: number;
  readonly appliedToOnHand: boolean;
  readonly signedCostCents: Cents;
  readonly status: "pending" | "accepted" | "rejected_recharged";
  readonly dispositionTarget: string | null;
  readonly reason: string | null;
  readonly reopenedClosedWo: boolean;
}

export interface MovementRecord {
  readonly seq: number;
  readonly kind:
    | "receipt"
    | "issue"
    | "return"
    | "cycle_count"
    | "kit_pick"
    | "kit_issue"
    | "kit_cancel";
  readonly binId: string;
  readonly qtyDelta: number;
  readonly happenedAt: number;
  readonly recordedAt: number;
  readonly note: string;
}

/**
 * Explicit policy toggles for the spec ambiguities discovered during proof #37.
 * Each toggle defaults to the reconciling behavior needed to test the invariants,
 * and can be switched to the naive/literal reading in spec-gap reproducer tests.
 */
export interface LedgerSpecPolicy {
  /** Spec Problem 1: book cycle count adjustment value (-delta * avg) to countVarianceCents. */
  readonly bookCountAdjustmentToVariance: boolean;
  /** Spec Problem 2: below-zero stock value = -sum(hole liabilities) instead of onHand * avgCost. */
  readonly valueNegativeStockByHoleLiabilities: boolean;
  /** Spec Problem 3a: offset countVarianceCents when a pre-count late movement is costed without moving onHand. */
  readonly offsetCountVarianceOnPreCountLateMovement: boolean;
  /** Spec Problem 3b: include pending review-queue late charges in chargesCents immediately on arrival. */
  readonly includePendingLateChargesInLedger: boolean;
}

export const RECONCILING_POLICY: LedgerSpecPolicy = {
  bookCountAdjustmentToVariance: true,
  valueNegativeStockByHoleLiabilities: true,
  offsetCountVarianceOnPreCountLateMovement: true,
  includePendingLateChargesInLedger: true,
};

export interface PartLedgerState {
  readonly partId: string;
  readonly hasStorekeeper: boolean;
  readonly policy: LedgerSpecPolicy;
  readonly preferredVendorLastPriceCents: Cents | null;
  readonly hasBeenReceived: boolean;
  readonly noCostFlag: boolean;
  readonly flaggedForCount: boolean;
  readonly bins: Readonly<Record<string, BinState>>;
  readonly reservations: readonly Reservation[];
  readonly workOrders: Readonly<Record<string, WorkOrderState>>;
  readonly issues: Readonly<Record<string, IssueRecord>>;
  readonly holeQueue: readonly HoleEntry[];
  readonly positiveStockValueCents: Cents;
  readonly averageCostCents: number;
  readonly purchasesCents: Cents;
  readonly chargesCents: Cents;
  readonly pendingLateChargesCents: Cents;
  readonly costVarianceCents: Cents;
  readonly countVarianceCents: Cents;
  readonly lateEntries: readonly LateEntryRecord[];
  readonly movements: readonly MovementRecord[];
  readonly seq: number;
}

export interface InvariantReport {
  readonly ok: boolean;
  readonly purchasesCents: Cents;
  readonly stockValueCents: Cents;
  readonly chargesCents: Cents;
  readonly varianceCents: Cents;
  readonly reconciliationDiffCents: Cents;
  readonly averageCostCents: number;
  readonly doubleKittedUnits: number;
  readonly overReservedUnits: number;
  readonly violations: readonly string[];
}
