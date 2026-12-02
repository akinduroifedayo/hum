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

export interface PartLedgerState {
  readonly partId: string;
  readonly hasStorekeeper: boolean;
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
  /** Accepted/applied charges net of accepted returns (excludes pending review-queue charges). */
  readonly chargesCents: Cents;
  /** Charges/credits of late entries currently waiting in the supervisor review queue. */
  readonly pendingChargesCents: Cents;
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
  readonly pendingChargesCents: Cents;
  readonly varianceCents: Cents;
  readonly reconciliationDiffCents: Cents;
  readonly averageCostCents: number;
  readonly doubleKittedUnits: number;
  readonly overReservedUnits: number;
  readonly violations: readonly string[];
}
