export type AssetState = "in_service" | "out_of_service" | "in_storage" | "retired";

export type MeterKind = "hours" | "counter";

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

export type ReadingFlagReason = "backwards" | "over_3x_average" | "over_24h_per_day";

export interface MeterReading {
  id: string;
  assetId: string;
  day: number;
  value: number;
  flagged: boolean;
  flagReason: ReadingFlagReason | null;
  confirmed: boolean;
  confirmedDay: number | null;
  /**
   * Present on the synthetic starting reading recorded by a meter rollover or replacement.
   * Equals (newStartReading - oldFinalReading).
   */
  rolloverDelta?: number;
}

export interface MeterRolloverRecord {
  id: string;
  assetId: string;
  day: number;
  oldFinalReading: number;
  newStartReading: number;
  delta: number;
}

export interface Asset {
  id: string;
  name: string;
  state: AssetState;
  meterKind: MeterKind;
  /**
   * Rule 10: admin-configurable multiple of the 30-day daily average (default 3).
   */
  spikeMultiple: number;
  lastConfirmedReading: number;
  lastConfirmedReadingDay: number;
  readings: MeterReading[];
  rollovers: MeterRolloverRecord[];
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
   * Tracks whether at least one cycle fell due while paused (PM rule 9 Resume).
   */
  pausedCycleRecordedSinceOutage: boolean;
  /**
   * Flagged reading ID present when the previous cycle completed (PM rule 10).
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
