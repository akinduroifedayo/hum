export type AssetState = "in_service" | "out_of_service" | "in_storage" | "retired";

export type ScheduleMode = "fixed" | "floating";

export type TriggerKind = "time" | "meter" | "combined";

export type GoverningTrigger = "time" | "meter";

export type CycleOutcome =
  | "on_time"
  | "early"
  | "late"
  | "overdue"
  | "skipped"
  | "paused";

export type WorkOrderStatus = "open" | "complete" | "closed" | "cancelled";

export type CheckpointOutcome = "done" | "skipped" | "paused";

/**
 * Explicit policy choices for the 5 spec ambiguities/gaps found while auditing
 * PM rules 1-10 in specs/hum-v1.md (2026-12-02). Nothing is chosen silently:
 * callers must supply a SpecPolicy.
 */
export interface SpecPolicy {
  /**
   * SP-1 (PM rule 3 "Never behind" vs rule 5):
   * Fixed, meter-only PM completes so late that start + interval <= lastConfirmedReading.
   * Rule 3's "Never behind" clause names time triggers and meter triggers on combined PMs,
   * omitting fixed meter-only PMs.
   */
  sp1FixedMeterNeverBehind: "advance_grid" | "restart_from_completion";

  /**
   * SP-2 (PM rule 9 "Resume"):
   * Floating time PM paused and resumed BEFORE its due date arrives (no cycle fell due while paused).
   * Literal rule 9 says "A floating time PM counts one full interval from the return date."
   */
  sp2FloatingTimeResumeBeforeDue: "reset_from_return" | "keep_due_if_no_cycle_paused";

  /**
   * SP-3 (PM rule 9 "Resume"):
   * "Meter counts carry on from the current reading."
   * keep_due_point = keep existing due reading (carry on remaining hours);
   * restart_from_current_reading = set start = current reading, due = current + interval.
   */
  sp3MeterResume: "keep_due_point" | "restart_from_current_reading";

  /**
   * SP-4 (PM rule 9 + WO rule 1):
   * Asset is Retired while an asset PM work order is already open.
   * auto_cancel_as_paused = Hum cancels the open WO and records the cycle as paused;
   * leave_open_cancel_as_skipped = WO stays open; cancelling it skips the cycle (WO rule 1).
   */
  sp4RetireWithOpenWorkOrder: "auto_cancel_as_paused" | "leave_open_cancel_as_skipped";

  /**
   * SP-5 (PM rule 10):
   * A flagged reading from a completed cycle is confirmed AFTER the next cycle's WO is already open.
   * update_open_wo_due = keep open WO and move its dueReading forward;
   * cancel_and_reschedule = cancel the prematurely opened WO and recreate it at the new lead point.
   */
  sp5FlaggedConfirmWithOpenNextWo: "update_open_wo_due" | "cancel_and_reschedule";

  /**
   * Rule 10 says "flags readings that go backwards or jump oddly" without defining a threshold.
   * A reading jump > oddJumpMaxPerInterval * (max interval or default) is flagged as an odd jump.
   */
  oddJumpThreshold: number;
}

export const RECOMMENDED_SPEC_POLICY: SpecPolicy = {
  sp1FixedMeterNeverBehind: "advance_grid",
  sp2FloatingTimeResumeBeforeDue: "keep_due_if_no_cycle_paused",
  sp3MeterResume: "keep_due_point",
  sp4RetireWithOpenWorkOrder: "auto_cancel_as_paused",
  sp5FlaggedConfirmWithOpenNextWo: "update_open_wo_due",
  oddJumpThreshold: 1000,
};

export interface MeterReading {
  id: string;
  assetId: string;
  day: number;
  value: number;
  flagged: boolean;
  flagReason: "backwards" | "odd_jump" | null;
  confirmed: boolean;
  confirmedDay: number | null;
}

export interface Asset {
  id: string;
  name: string;
  state: AssetState;
  lastConfirmedReading: number;
  lastConfirmedReadingDay: number;
  readings: MeterReading[];
}

export interface TimeTriggerSpec {
  intervalDays: number;
  leadDays: number;
  startDate: number;
  toleranceShare: number;
}

export interface MeterTriggerSpec {
  intervalUnits: number;
  leadShare: number;
  startReading: number;
  toleranceShare: number;
}

export interface AssetPmInput {
  kind: "asset";
  id: string;
  name: string;
  assetId: string;
  scheduleMode?: ScheduleMode;
  time?: {
    intervalDays: number;
    leadDays: number;
    startDate: number;
    toleranceShare?: number;
  };
  meter?: {
    intervalUnits: number;
    leadShare?: number;
    startReading: number;
    toleranceShare?: number;
  };
}

export interface RoutePmInput {
  kind: "route";
  id: string;
  name: string;
  locationId: string;
  assetIds: string[];
  scheduleMode?: ScheduleMode;
  time: {
    intervalDays: number;
    leadDays: number;
    startDate: number;
    toleranceShare?: number;
  };
}

export type PmInput = AssetPmInput | RoutePmInput;

export interface ActiveCycleState {
  cycleNumber: number;
  cycleId: string;
  timeStartDate: number | null;
  timeDueDate: number | null;
  meterStartReading: number | null;
  meterDueReading: number | null;
  /**
   * On a combined PM, fixed catch-up counts overdue cycles on the time grid
   * in force when the open WO was created (PM rule 5).
   */
  openWoTimeGridAnchor: number | null;
  lastCompletedDay: number | null;
  lastCompletedReading: number | null;
  /**
   * Tracks whether at least one cycle fell due while paused (used by SP-2).
   */
  pausedCycleRecordedSinceOutage: boolean;
  /**
   * Flagged reading ID present when the previous cycle completed (Rule 10).
   */
  pendingFlaggedReadingId: string | null;
}

export interface PmRecord {
  kind: "asset" | "route";
  id: string;
  name: string;
  assetId: string | null;
  locationId: string | null;
  routeAssetIds: string[];
  scheduleMode: ScheduleMode;
  triggerKind: TriggerKind;
  time: TimeTriggerSpec | null;
  meter: MeterTriggerSpec | null;
  ended: boolean;
  endedDay: number | null;
  active: ActiveCycleState;
  openWorkOrderId: string | null;
  /**
   * Rule 9 resume alert: PMs whose last completion is more than one interval old on resume.
   */
  resumeAttentionFlagged: boolean;
}

export interface RouteCheckpoint {
  assetId: string;
  status: "pending" | CheckpointOutcome;
  skipReason: string | null;
}

export interface WorkOrder {
  id: string;
  pmId: string;
  cycleId: string;
  cycleNumber: number;
  assetId: string | null;
  status: WorkOrderStatus;
  createdDay: number;
  dueDate: number | null;
  dueReading: number | null;
  flaggedAssetPaused: boolean;
  completedDay: number | null;
  completedReading: number | null;
  closedDay: number | null;
  cancelledDay: number | null;
  cancelReason: string | null;
  checkpoints: RouteCheckpoint[];
}

export interface CheckpointCycleOutcome {
  assetId: string;
  outcome: CycleOutcome;
  reason: string | null;
}

export interface DueCycleRecord {
  cycleId: string;
  pmId: string;
  cycleNumber: number;
  kind: "asset" | "route";
  assetId: string | null;
  dueDate: number | null;
  dueReading: number | null;
  governingTrigger: GoverningTrigger | null;
  outcome: CycleOutcome;
  workOrderId: string | null;
  reason: string | null;
  resolvedDay: number;
  resolvedReading: number | null;
  checkpointOutcomes: CheckpointCycleOutcome[];
}

export interface DuePointAuditEntry {
  pmId: string;
  cycleId: string;
  createdAtDay: number;
  lastConfirmedReadingAtCreation: number | null;
  dueDate: number | null;
  dueReading: number | null;
  behindDate: boolean;
  behindReading: boolean;
  context: string;
}

export interface InvariantReport {
  ok: boolean;
  totalCyclesRecorded: number;
  cyclesWithExactlyOneOutcome: number;
  duplicateCycleIds: string[];
  duplicateWorkOrders: number;
  maxConcurrentOpenWorkOrdersPerPm: number;
  duePointsCreated: number;
  duePointsBehindDate: number;
  duePointsBehindReading: number;
  violations: string[];
}
