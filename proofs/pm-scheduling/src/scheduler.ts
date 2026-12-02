import type {
  Asset,
  AssetState,
  CheckpointCycleOutcome,
  CycleOutcome,
  DueCycleRecord,
  DuePointAuditEntry,
  GoverningTrigger,
  InvariantReport,
  MeterKind,
  MeterReading,
  MeterRolloverRecord,
  PmInput,
  PmRecord,
  ReadingFlagReason,
  RouteCheckpoint,
  WorkOrder,
} from "./types.ts";

export interface ForecastResult {
  status: "forecast" | "no_forecast";
  forecastDay: number | null;
  avgPerDay: number | null;
  reason?: string;
}

export interface CheckpointDecision {
  assetId: string;
  status: "done" | "skipped";
  reason?: string;
}

export interface ComplianceSummary {
  onTime: number;
  early: number;
  late: number;
  overdue: number;
  skipped: number;
  paused: number;
  denominator: number;
  rate: number | null;
}

interface OpenFixedTrackers {
  nextTimeGridDue: number | null;
  nextMeterGridDue: number | null;
}

export interface AddAssetOptions {
  initialReading?: number;
  state?: AssetState;
  meterKind?: MeterKind;
  spikeMultiple?: number;
}

export class PmScheduler {
  currentDay: number;

  readonly assets = new Map<string, Asset>();
  readonly pms = new Map<string, PmRecord>();
  readonly workOrders = new Map<string, WorkOrder>();
  readonly dueCycles: DueCycleRecord[] = [];
  readonly duePointAudit: DuePointAuditEntry[] = [];

  private readonly openFixedTrackers = new Map<string, OpenFixedTrackers>();
  private readonly cycleIdsWithWorkOrder = new Map<string, string>();
  private duplicateWorkOrderCount = 0;
  private maxConcurrentOpenPerPm = 0;
  private seq = 0;

  constructor(startDay = 0) {
    this.currentDay = startDay;
  }

  private nextId(prefix: string): string {
    this.seq += 1;
    return `${prefix}-${this.seq}`;
  }

  addAsset(id: string, name: string, options: AddAssetOptions = {}): Asset {
    if (this.assets.has(id)) {
      throw new Error(`Asset ${id} already exists`);
    }
    const initialReading = options.initialReading ?? 0;
    const state = options.state ?? "in_service";
    const meterKind = options.meterKind ?? "hours";
    const spikeMultiple = options.spikeMultiple ?? 3;
    if (spikeMultiple <= 0) {
      throw new Error(`Asset ${id}: spikeMultiple must be positive`);
    }

    const reading: MeterReading = {
      id: this.nextId("rdg"),
      assetId: id,
      day: this.currentDay,
      value: initialReading,
      flagged: false,
      flagReason: null,
      confirmed: true,
      confirmedDay: this.currentDay,
    };
    const asset: Asset = {
      id,
      name,
      state,
      meterKind,
      spikeMultiple,
      lastConfirmedReading: initialReading,
      lastConfirmedReadingDay: this.currentDay,
      readings: [reading],
      rollovers: [],
    };
    this.assets.set(id, asset);
    return asset;
  }

  addPm(input: PmInput): PmRecord {
    if (this.pms.has(input.id)) {
      throw new Error(`PM ${input.id} already exists`);
    }
    const scheduleMode = input.scheduleMode ?? "fixed";

    let timeSpec: PmRecord["time"] = null;
    let meterSpec: PmRecord["meter"] = null;

    if (input.kind === "route") {
      if (input.assetIds.length === 0) {
        throw new Error(`Route PM ${input.id} must have at least one asset`);
      }
      for (const aid of input.assetIds) {
        if (!this.assets.has(aid)) {
          throw new Error(`Route PM ${input.id} references unknown asset ${aid}`);
        }
      }
      timeSpec = this.validateTimeTrigger(input.id, input.time);
    } else {
      const asset = this.assets.get(input.assetId);
      if (!asset) {
        throw new Error(`Asset PM ${input.id} references unknown asset ${input.assetId}`);
      }
      if (!input.time && !input.meter) {
        throw new Error(`Asset PM ${input.id} must define a time trigger, meter trigger, or both`);
      }
      if (input.time) {
        timeSpec = this.validateTimeTrigger(input.id, input.time);
      }
      if (input.meter) {
        meterSpec = this.validateMeterTrigger(input.id, input.meter);
      }
    }

    const triggerKind =
      timeSpec && meterSpec ? "combined" : timeSpec ? "time" : "meter";

    const timeDueDate = timeSpec ? timeSpec.startDate + timeSpec.intervalDays : null;
    const meterDueReading = meterSpec
      ? meterSpec.startReading + meterSpec.intervalUnits
      : null;

    const cycleId = `${input.id}:c1`;
    const pm: PmRecord = {
      kind: input.kind,
      id: input.id,
      name: input.name,
      assetId: input.kind === "asset" ? input.assetId : null,
      locationId: input.kind === "route" ? input.locationId : null,
      routeAssetIds: input.kind === "route" ? [...input.assetIds] : [],
      scheduleMode,
      triggerKind,
      time: timeSpec,
      meter: meterSpec,
      ended: false,
      endedDay: null,
      active: {
        cycleNumber: 1,
        cycleId,
        timeStartDate: timeSpec ? timeSpec.startDate : null,
        timeDueDate,
        meterStartReading: meterSpec ? meterSpec.startReading : null,
        meterDueReading,
        openWoTimeGridAnchor: null,
        lastCompletedDay: null,
        lastCompletedReading: null,
        pausedCycleRecordedSinceOutage: false,
        pendingFlaggedReadingId: null,
      },
      openWorkOrderId: null,
      resumeAttentionFlagged: false,
    };

    if (pm.kind === "asset" && pm.assetId) {
      const asset = this.getAssetOrThrow(pm.assetId);
      if (asset.state === "retired") {
        pm.ended = true;
        pm.endedDay = this.currentDay;
      }
    }

    this.pms.set(pm.id, pm);
    this.auditDuePoint(pm, "pm_created");
    this.evaluatePmAt(pm, this.currentDay);
    return pm;
  }

  private validateTimeTrigger(
    pmId: string,
    raw: { intervalDays: number; leadDays: number; startDate: number; toleranceShare?: number }
  ) {
    if (raw.intervalDays <= 0) {
      throw new Error(`PM ${pmId}: time interval must be positive`);
    }
    if (raw.leadDays < 0 || raw.leadDays >= raw.intervalDays) {
      throw new Error(
        `PM ${pmId}: time lead time (${raw.leadDays}d) must be >= 0 and strictly shorter than interval (${raw.intervalDays}d) [PM rule 4]`
      );
    }
    const toleranceShare = raw.toleranceShare ?? 0.1;
    if (toleranceShare < 0 || toleranceShare >= 1) {
      throw new Error(`PM ${pmId}: tolerance share must be in [0, 1)`);
    }
    return {
      intervalDays: raw.intervalDays,
      leadDays: raw.leadDays,
      startDate: raw.startDate,
      toleranceShare,
    };
  }

  private validateMeterTrigger(
    pmId: string,
    raw: { intervalUnits: number; leadShare?: number; startReading: number; toleranceShare?: number }
  ) {
    if (raw.intervalUnits <= 0) {
      throw new Error(`PM ${pmId}: meter interval must be positive`);
    }
    const leadShare = raw.leadShare ?? 0.1;
    if (leadShare < 0 || leadShare >= 1) {
      throw new Error(`PM ${pmId}: meter lead share (${leadShare}) must be in [0, 1) [PM rule 4]`);
    }
    const toleranceShare = raw.toleranceShare ?? 0.1;
    if (toleranceShare < 0 || toleranceShare >= 1) {
      throw new Error(`PM ${pmId}: tolerance share must be in [0, 1)`);
    }
    return {
      intervalUnits: raw.intervalUnits,
      leadShare,
      startReading: raw.startReading,
      toleranceShare,
    };
  }

  tick(toDay: number): void {
    if (toDay < this.currentDay) {
      throw new Error(`Cannot move clock backwards from ${this.currentDay} to ${toDay}`);
    }
    for (let d = this.currentDay; d <= toDay; d += 1) {
      this.currentDay = d;
      for (const pm of this.pms.values()) {
        this.evaluatePmAt(pm, d);
      }
    }
  }

  /**
   * Computes the 30-day average daily usage for an asset from confirmed readings in [day - 30, day].
   * Adjusts for any meter rollover/replacement shifts recorded inside that window so usage stays
   * continuous across a meter swap (see SP-6 in SPEC-PROBLEMS.md).
   */
  compute30DayAverage(asset: Asset, day: number): { avgPerDay: number | null; count: number } {
    const windowStart = day - 30;
    const confirmed = asset.readings.filter(
      (r) => r.confirmed && r.day >= windowStart && r.day <= day
    );
    if (confirmed.length < 2) {
      return { avgPerDay: null, count: confirmed.length };
    }
    const first = confirmed[0]!;
    const last = confirmed[confirmed.length - 1]!;
    const spanDays = last.day - first.day;
    if (spanDays <= 0) {
      return { avgPerDay: null, count: confirmed.length };
    }
    // Subtract rollover shifts that occurred strictly after `first` within the window.
    let rolloverShiftSum = 0;
    for (let i = 1; i < confirmed.length; i += 1) {
      const r = confirmed[i]!;
      if (r.rolloverDelta !== undefined) {
        rolloverShiftSum += r.rolloverDelta;
      }
    }
    const usage = last.value - first.value - rolloverShiftSum;
    return { avgPerDay: usage / spanDays, count: confirmed.length };
  }

  recordMeterReading(assetId: string, day: number, value: number): MeterReading {
    if (day < this.currentDay) {
      throw new Error(`Reading day ${day} is behind current day ${this.currentDay}`);
    }
    if (day > this.currentDay) {
      this.tick(day);
    }
    const asset = this.getAssetOrThrow(assetId);
    const delta = value - asset.lastConfirmedReading;
    const elapsedDays = day - asset.lastConfirmedReadingDay;
    const impliedPerDay =
      delta === 0 ? 0 : elapsedDays > 0 ? delta / elapsedDays : Number.POSITIVE_INFINITY;

    let flagReason: ReadingFlagReason | null = null;
    if (value < asset.lastConfirmedReading) {
      flagReason = "backwards";
    } else if (asset.meterKind === "hours" && impliedPerDay > 24) {
      flagReason = "over_24h_per_day";
    } else {
      const { avgPerDay } = this.compute30DayAverage(asset, day);
      if (avgPerDay !== null && avgPerDay > 0 && impliedPerDay > asset.spikeMultiple * avgPerDay) {
        flagReason = "over_3x_average";
      }
    }

    const flagged = flagReason !== null;
    const reading: MeterReading = {
      id: this.nextId("rdg"),
      assetId,
      day,
      value,
      flagged,
      flagReason,
      confirmed: !flagged,
      confirmedDay: flagged ? null : day,
    };
    asset.readings.push(reading);

    if (!flagged) {
      asset.lastConfirmedReading = value;
      asset.lastConfirmedReadingDay = day;
      for (const pm of this.pms.values()) {
        if (pm.kind === "asset" && pm.assetId === assetId) {
          this.evaluatePmAt(pm, day);
        }
      }
    }
    return reading;
  }

  /**
   * PM Rule 10 (Proof fix): Meter rollover or replacement.
   * Records oldFinalReading and newStartReading; every due point on that meter
   * shifts by (newStartReading - oldFinalReading) so the amount left before each
   * PM is due does not change.
   */
  recordMeterRolloverOrReplacement(
    assetId: string,
    day: number,
    oldFinalReading: number,
    newStartReading: number
  ): MeterRolloverRecord {
    if (day < this.currentDay) {
      throw new Error(`Rollover day ${day} is behind current day ${this.currentDay}`);
    }
    if (day > this.currentDay) {
      this.tick(day);
    }
    const asset = this.getAssetOrThrow(assetId);
    if (oldFinalReading < asset.lastConfirmedReading) {
      throw new Error(
        `Old final reading (${oldFinalReading}) cannot be lower than last confirmed reading (${asset.lastConfirmedReading})`
      );
    }
    if (newStartReading < 0) {
      throw new Error(`New start reading (${newStartReading}) cannot be negative`);
    }

    // First, if the old meter accumulated additional units before removal, record that final
    // reading as confirmed and process any triggers crossed on the old meter.
    if (oldFinalReading > asset.lastConfirmedReading) {
      const finalRdg: MeterReading = {
        id: this.nextId("rdg"),
        assetId,
        day,
        value: oldFinalReading,
        flagged: false,
        flagReason: null,
        confirmed: true,
        confirmedDay: day,
      };
      asset.readings.push(finalRdg);
      asset.lastConfirmedReading = oldFinalReading;
      asset.lastConfirmedReadingDay = day;
      for (const pm of this.pms.values()) {
        if (pm.kind === "asset" && pm.assetId === assetId) {
          this.evaluatePmAt(pm, day);
        }
      }
    }

    const delta = newStartReading - oldFinalReading;
    const rollover: MeterRolloverRecord = {
      id: this.nextId("rol"),
      assetId,
      day,
      oldFinalReading,
      newStartReading,
      delta,
    };
    asset.rollovers.push(rollover);

    // Record the new meter's starting reading (tagged with rolloverDelta for 30-day usage continuity).
    const startRdg: MeterReading = {
      id: this.nextId("rdg"),
      assetId,
      day,
      value: newStartReading,
      flagged: false,
      flagReason: null,
      confirmed: true,
      confirmedDay: day,
      rolloverDelta: delta,
    };
    asset.readings.push(startRdg);
    asset.lastConfirmedReading = newStartReading;
    asset.lastConfirmedReadingDay = day;

    // Shift every due point (and start point / open WO due / fixed grid tracker) on this meter by delta.
    for (const pm of this.pms.values()) {
      if (pm.kind !== "asset" || pm.assetId !== assetId || pm.ended || !pm.meter) {
        continue;
      }
      if (pm.active.meterStartReading !== null) {
        pm.active.meterStartReading += delta;
      }
      if (pm.active.meterDueReading !== null) {
        pm.active.meterDueReading += delta;
      }
      if (pm.active.lastCompletedReading !== null) {
        pm.active.lastCompletedReading += delta;
      }
      if (pm.openWorkOrderId) {
        const wo = this.workOrders.get(pm.openWorkOrderId);
        if (wo && wo.status === "open" && wo.dueReading !== null) {
          wo.dueReading += delta;
        }
      }
      const tracker = this.openFixedTrackers.get(pm.id);
      if (tracker && tracker.nextMeterGridDue !== null) {
        tracker.nextMeterGridDue += delta;
      }
      // Audit shifted due point when no open WO holds an already-past-due cycle
      if (pm.openWorkOrderId === null) {
        this.auditDuePoint(pm, "meter_rollover_shift");
      }
      this.evaluatePmAt(pm, day);
    }

    return rollover;
  }

  confirmFlaggedReading(assetId: string, readingId: string, day: number): MeterReading {
    if (day > this.currentDay) {
      this.tick(day);
    }
    const asset = this.getAssetOrThrow(assetId);
    const reading = asset.readings.find((r) => r.id === readingId);
    if (!reading) {
      throw new Error(`Reading ${readingId} not found on asset ${assetId}`);
    }
    if (reading.confirmed) {
      return reading;
    }
    reading.confirmed = true;
    reading.confirmedDay = day;
    if (reading.value > asset.lastConfirmedReading) {
      asset.lastConfirmedReading = reading.value;
      asset.lastConfirmedReadingDay = Math.max(asset.lastConfirmedReadingDay, reading.day);
    }

    for (const pm of this.pms.values()) {
      if (pm.kind !== "asset" || pm.assetId !== assetId || pm.ended || !pm.meter) {
        continue;
      }
      if (pm.active.pendingFlaggedReadingId === readingId) {
        pm.active.pendingFlaggedReadingId = null;
        // Rule 10 (Proof fix): later confirmation corrects the start point for the next cycle
        // without re-scoring the finished one. If the next WO is already open, it stays open
        // and its due point is updated; Hum never cancels and recreates it.
        if (pm.scheduleMode === "floating" || pm.triggerKind === "combined") {
          const newStart = reading.value;
          const newDue = newStart + pm.meter.intervalUnits;
          pm.active.meterStartReading = newStart;
          pm.active.meterDueReading = newDue;
          this.auditDuePoint(pm, "flagged_reading_confirmed_correction");

          if (pm.openWorkOrderId) {
            const wo = this.workOrders.get(pm.openWorkOrderId);
            if (wo && wo.status === "open") {
              wo.dueReading = newDue;
            }
          }
        }
      }
      this.evaluatePmAt(pm, day);
    }
    return reading;
  }

  forecastDueDate(pmId: string, day = this.currentDay): ForecastResult {
    const pm = this.getPmOrThrow(pmId);
    if (pm.kind !== "asset" || !pm.assetId || !pm.meter || pm.active.meterDueReading === null) {
      return { status: "no_forecast", forecastDay: null, avgPerDay: null, reason: "no_meter_trigger" };
    }
    const asset = this.getAssetOrThrow(pm.assetId);
    const { avgPerDay, count } = this.compute30DayAverage(asset, day);

    if (count < 2) {
      return {
        status: "no_forecast",
        forecastDay: null,
        avgPerDay: null,
        reason: "fewer_than_two_confirmed_readings",
      };
    }
    if (avgPerDay === null) {
      return { status: "no_forecast", forecastDay: null, avgPerDay: null, reason: "zero_day_span" };
    }
    if (avgPerDay <= 0) {
      return {
        status: "no_forecast",
        forecastDay: null,
        avgPerDay,
        reason: "non_positive_usage",
      };
    }
    const remaining = Math.max(0, pm.active.meterDueReading - asset.lastConfirmedReading);
    return {
      status: "forecast",
      forecastDay: day + remaining / avgPerDay,
      avgPerDay,
    };
  }

  completeWorkOrder(
    woId: string,
    day: number,
    checkpointDecisions?: CheckpointDecision[]
  ): DueCycleRecord {
    if (day > this.currentDay) {
      this.tick(day);
    }
    const wo = this.getWorkOrderOrThrow(woId);
    if (wo.status !== "open") {
      throw new Error(`Work order ${woId} is not open (status=${wo.status})`);
    }
    const pm = this.getPmOrThrow(wo.pmId);

    // Ensure any due points that arrived up to `day` while WO was open are recorded first.
    this.evaluatePmAt(pm, day);

    let checkpointOutcomes: CheckpointCycleOutcome[] = [];
    if (pm.kind === "route") {
      const decisionMap = new Map<string, CheckpointDecision>();
      for (const dec of checkpointDecisions ?? []) {
        decisionMap.set(dec.assetId, dec);
      }
      for (const cp of wo.checkpoints) {
        const asset = this.getAssetOrThrow(cp.assetId);
        if (asset.state === "retired") {
          continue;
        }
        if (this.isAssetPaused(asset)) {
          cp.status = "paused";
          checkpointOutcomes.push({ assetId: cp.assetId, outcome: "paused", reason: "Asset paused" });
          continue;
        }
        const dec = decisionMap.get(cp.assetId);
        if (!dec) {
          throw new Error(
            `Route WO ${wo.id}: checkpoint for active asset ${cp.assetId} must be done or skipped with a reason [PM rule 1]`
          );
        }
        if (dec.status === "skipped") {
          if (!dec.reason || dec.reason.trim().length === 0) {
            throw new Error(
              `Route WO ${wo.id}: skipped checkpoint for asset ${cp.assetId} requires a reason [PM rule 1]`
            );
          }
          cp.status = "skipped";
          cp.skipReason = dec.reason;
        } else {
          cp.status = "done";
          cp.skipReason = null;
        }
      }
    }

    const confirmedReading =
      pm.kind === "asset" && pm.assetId
        ? this.getAssetOrThrow(pm.assetId).lastConfirmedReading
        : null;

    const governing = this.computeGoverningTrigger(pm, day, confirmedReading);
    const outcome = this.scoreCompletionOutcome(pm, governing, day, confirmedReading);

    if (pm.kind === "route") {
      checkpointOutcomes = [];
      for (const cp of wo.checkpoints) {
        const asset = this.getAssetOrThrow(cp.assetId);
        if (asset.state === "retired") {
          continue;
        }
        if (cp.status === "paused" || this.isAssetPaused(asset)) {
          checkpointOutcomes.push({ assetId: cp.assetId, outcome: "paused", reason: "Asset paused" });
        } else if (cp.status === "skipped") {
          checkpointOutcomes.push({
            assetId: cp.assetId,
            outcome: "skipped",
            reason: cp.skipReason,
          });
        } else {
          checkpointOutcomes.push({ assetId: cp.assetId, outcome, reason: null });
        }
      }
    }

    wo.status = "complete";
    wo.completedDay = day;
    wo.completedReading = confirmedReading;
    pm.openWorkOrderId = null;
    this.openFixedTrackers.delete(pm.id);

    const record: DueCycleRecord = {
      cycleId: wo.cycleId,
      pmId: pm.id,
      cycleNumber: wo.cycleNumber,
      kind: pm.kind,
      assetId: pm.assetId,
      dueDate: wo.dueDate,
      dueReading: wo.dueReading,
      governingTrigger: governing,
      outcome,
      workOrderId: wo.id,
      reason: null,
      resolvedDay: day,
      resolvedReading: confirmedReading,
      checkpointOutcomes,
    };
    this.dueCycles.push(record);

    pm.active.lastCompletedDay = day;
    pm.active.lastCompletedReading = confirmedReading;
    pm.resumeAttentionFlagged = false;

    if (pm.kind === "asset" && pm.assetId && pm.meter) {
      const asset = this.getAssetOrThrow(pm.assetId);
      const unconfirmedFlagged = [...asset.readings]
        .reverse()
        .find((r) => r.flagged && !r.confirmed && r.day <= day);
      pm.active.pendingFlaggedReadingId = unconfirmedFlagged ? unconfirmedFlagged.id : null;
    }

    if (!pm.ended) {
      this.advanceCycleAfterCompletion(pm, governing, day, confirmedReading);
      this.evaluatePmAt(pm, day);
    }

    return record;
  }

  closeWorkOrder(woId: string, day: number): WorkOrder {
    if (day > this.currentDay) {
      this.tick(day);
    }
    const wo = this.getWorkOrderOrThrow(woId);
    if (wo.status !== "complete") {
      throw new Error(`Work order ${woId} must be complete before closing (status=${wo.status})`);
    }
    wo.status = "closed";
    wo.closedDay = day;
    return wo;
  }

  cancelWorkOrder(woId: string, day: number, reason: string): DueCycleRecord {
    const wo = this.getWorkOrderOrThrow(woId);
    if (wo.status !== "open") {
      throw new Error(`Cannot cancel work order ${woId} with status=${wo.status}`);
    }
    return this.skipCycle(wo.pmId, day, reason, { pausedAssetSkip: false });
  }

  skipCycle(
    pmId: string,
    day: number,
    reason: string,
    options?: { pausedAssetSkip?: boolean }
  ): DueCycleRecord {
    if (!reason || reason.trim().length === 0) {
      throw new Error(`Skipping PM ${pmId} requires a reason [PM rule 8]`);
    }
    if (day > this.currentDay) {
      this.tick(day);
    }
    const pm = this.getPmOrThrow(pmId);
    if (pm.ended && !pm.openWorkOrderId) {
      throw new Error(`PM ${pmId} has ended`);
    }

    const pausedAssetSkip = options?.pausedAssetSkip ?? false;
    const isPaused = this.isPmPaused(pm);
    const outcome: CycleOutcome = pausedAssetSkip && isPaused ? "paused" : "skipped";

    let workOrderId: string | null = null;
    let cycleId = pm.active.cycleId;
    let cycleNumber = pm.active.cycleNumber;
    let dueDate = pm.active.timeDueDate;
    let dueReading = pm.active.meterDueReading;

    if (pm.openWorkOrderId) {
      const wo = this.getWorkOrderOrThrow(pm.openWorkOrderId);
      wo.status = "cancelled";
      wo.cancelledDay = day;
      wo.cancelReason = reason;
      workOrderId = wo.id;
      cycleId = wo.cycleId;
      cycleNumber = wo.cycleNumber;
      dueDate = wo.dueDate;
      dueReading = wo.dueReading;
      pm.openWorkOrderId = null;
      this.openFixedTrackers.delete(pm.id);
    }

    const confirmedReading =
      pm.kind === "asset" && pm.assetId
        ? this.getAssetOrThrow(pm.assetId).lastConfirmedReading
        : null;

    const governing = this.computeGoverningTrigger(pm, day, confirmedReading);
    const checkpointOutcomes = this.buildRouteUniformCheckpointOutcomes(pm, outcome, reason);

    const record: DueCycleRecord = {
      cycleId,
      pmId: pm.id,
      cycleNumber,
      kind: pm.kind,
      assetId: pm.assetId,
      dueDate,
      dueReading,
      governingTrigger: governing,
      outcome,
      workOrderId,
      reason,
      resolvedDay: day,
      resolvedReading: confirmedReading,
      checkpointOutcomes,
    };
    this.dueCycles.push(record);

    if (outcome === "paused") {
      pm.active.pausedCycleRecordedSinceOutage = true;
    }

    if (!pm.ended) {
      this.advanceCycleAfterSkip(pm, governing, day, confirmedReading);
      this.evaluatePmAt(pm, day);
    }
    return record;
  }

  setAssetState(assetId: string, newState: AssetState, day: number): void {
    if (day > this.currentDay) {
      this.tick(day);
    }
    const asset = this.getAssetOrThrow(assetId);
    const oldState = asset.state;
    if (oldState === "retired" && newState !== "retired") {
      throw new Error(`Asset ${assetId} is retired and cannot leave retired state`);
    }
    if (oldState === newState) {
      return;
    }

    const routeWasPaused = new Map<string, boolean>();
    for (const pm of this.pms.values()) {
      if (pm.kind === "route" && pm.routeAssetIds.includes(assetId)) {
        routeWasPaused.set(pm.id, this.isPmPaused(pm));
      }
    }

    asset.state = newState;

    if (newState === "out_of_service" || newState === "in_storage") {
      for (const pm of this.pms.values()) {
        if (pm.ended) continue;
        if (pm.kind === "asset" && pm.assetId === assetId) {
          pm.active.pausedCycleRecordedSinceOutage = false;
          if (pm.openWorkOrderId) {
            const wo = this.getWorkOrderOrThrow(pm.openWorkOrderId);
            wo.flaggedAssetPaused = true;
          }
        } else if (pm.kind === "route" && pm.routeAssetIds.includes(assetId)) {
          if (pm.openWorkOrderId) {
            const wo = this.getWorkOrderOrThrow(pm.openWorkOrderId);
            const cp = wo.checkpoints.find((c) => c.assetId === assetId);
            if (cp) cp.status = "paused";
          }
          if (this.isPmPaused(pm)) {
            pm.active.pausedCycleRecordedSinceOutage = false;
            if (pm.openWorkOrderId) {
              const wo = this.getWorkOrderOrThrow(pm.openWorkOrderId);
              wo.status = "cancelled";
              wo.cancelledDay = day;
              wo.cancelReason = "Every asset on route paused";
              pm.openWorkOrderId = null;
              this.openFixedTrackers.delete(pm.id);
              this.dueCycles.push({
                cycleId: wo.cycleId,
                pmId: pm.id,
                cycleNumber: wo.cycleNumber,
                kind: "route",
                assetId: null,
                dueDate: wo.dueDate,
                dueReading: null,
                governingTrigger: "time",
                outcome: "paused",
                workOrderId: wo.id,
                reason: "Every asset on route paused",
                resolvedDay: day,
                resolvedReading: null,
                checkpointOutcomes: this.buildRouteUniformCheckpointOutcomes(
                  pm,
                  "paused",
                  "Every asset on route paused"
                ),
              });
              pm.active.pausedCycleRecordedSinceOutage = true;
              this.advanceAfterPausedCycle(pm, day, null);
            }
          }
        }
      }
      return;
    }

    if (newState === "in_service" && (oldState === "out_of_service" || oldState === "in_storage")) {
      for (const pm of this.pms.values()) {
        if (pm.ended) continue;
        if (pm.kind === "asset" && pm.assetId === assetId) {
          this.resumePm(pm, day, asset.lastConfirmedReading);
        } else if (pm.kind === "route" && pm.routeAssetIds.includes(assetId)) {
          if (routeWasPaused.get(pm.id) && !this.isPmPaused(pm)) {
            this.resumePm(pm, day, null);
          } else if (pm.openWorkOrderId) {
            const wo = this.getWorkOrderOrThrow(pm.openWorkOrderId);
            const cp = wo.checkpoints.find((c) => c.assetId === assetId);
            if (cp && cp.status === "paused") {
              cp.status = "pending";
            }
          }
        }
      }
      return;
    }

    if (newState === "retired") {
      for (const pm of this.pms.values()) {
        if (pm.ended) continue;
        if (pm.kind === "asset" && pm.assetId === assetId) {
          pm.ended = true;
          pm.endedDay = day;
          // Rule 9 (Proof fix): retiring an asset with an open PM WO cancels it
          // and records its cycle as paused, not missed.
          if (pm.openWorkOrderId) {
            const wo = this.getWorkOrderOrThrow(pm.openWorkOrderId);
            wo.status = "cancelled";
            wo.cancelledDay = day;
            wo.cancelReason = "Asset retired";
            pm.openWorkOrderId = null;
            this.openFixedTrackers.delete(pm.id);
            this.dueCycles.push({
              cycleId: wo.cycleId,
              pmId: pm.id,
              cycleNumber: wo.cycleNumber,
              kind: "asset",
              assetId: pm.assetId,
              dueDate: wo.dueDate,
              dueReading: wo.dueReading,
              governingTrigger: this.computeGoverningTrigger(pm, day, asset.lastConfirmedReading),
              outcome: "paused",
              workOrderId: wo.id,
              reason: "Asset retired",
              resolvedDay: day,
              resolvedReading: asset.lastConfirmedReading,
              checkpointOutcomes: [],
            });
          }
        } else if (pm.kind === "route" && pm.routeAssetIds.includes(assetId)) {
          pm.routeAssetIds = pm.routeAssetIds.filter((id) => id !== assetId);
          if (pm.openWorkOrderId) {
            const wo = this.getWorkOrderOrThrow(pm.openWorkOrderId);
            wo.checkpoints = wo.checkpoints.filter((c) => c.assetId !== assetId);
          }
          if (pm.routeAssetIds.length === 0) {
            pm.ended = true;
            pm.endedDay = day;
            if (pm.openWorkOrderId) {
              const wo = this.getWorkOrderOrThrow(pm.openWorkOrderId);
              wo.status = "cancelled";
              wo.cancelledDay = day;
              wo.cancelReason = "All route assets retired";
              pm.openWorkOrderId = null;
              this.openFixedTrackers.delete(pm.id);
              this.dueCycles.push({
                cycleId: wo.cycleId,
                pmId: pm.id,
                cycleNumber: wo.cycleNumber,
                kind: "route",
                assetId: null,
                dueDate: wo.dueDate,
                dueReading: null,
                governingTrigger: "time",
                outcome: "paused",
                workOrderId: wo.id,
                reason: "All route assets retired",
                resolvedDay: day,
                resolvedReading: null,
                checkpointOutcomes: [],
              });
            }
          } else if (this.isPmPaused(pm) && pm.openWorkOrderId) {
            const wo = this.getWorkOrderOrThrow(pm.openWorkOrderId);
            wo.status = "cancelled";
            wo.cancelledDay = day;
            wo.cancelReason = "Every remaining asset on route paused";
            pm.openWorkOrderId = null;
            this.openFixedTrackers.delete(pm.id);
            this.dueCycles.push({
              cycleId: wo.cycleId,
              pmId: pm.id,
              cycleNumber: wo.cycleNumber,
              kind: "route",
              assetId: null,
              dueDate: wo.dueDate,
              dueReading: null,
              governingTrigger: "time",
              outcome: "paused",
              workOrderId: wo.id,
              reason: "Every remaining asset on route paused",
              resolvedDay: day,
              resolvedReading: null,
              checkpointOutcomes: this.buildRouteUniformCheckpointOutcomes(
                pm,
                "paused",
                "Every remaining asset on route paused"
              ),
            });
            pm.active.pausedCycleRecordedSinceOutage = true;
            this.advanceAfterPausedCycle(pm, day, null);
          }
        }
      }
    }
  }

  private resumePm(pm: PmRecord, day: number, confirmedReading: number | null): void {
    // Rule 9: show the planner every PM whose last completion is more than one interval old.
    const timeStale =
      pm.time !== null &&
      pm.active.lastCompletedDay !== null &&
      day - pm.active.lastCompletedDay > pm.time.intervalDays;
    const meterStale =
      pm.meter !== null &&
      confirmedReading !== null &&
      pm.active.lastCompletedReading !== null &&
      confirmedReading - pm.active.lastCompletedReading > pm.meter.intervalUnits;
    pm.resumeAttentionFlagged = timeStale || meterStale;

    if (pm.openWorkOrderId) {
      const wo = this.getWorkOrderOrThrow(pm.openWorkOrderId);
      wo.flaggedAssetPaused = false;
      this.evaluatePmAt(pm, day);
      return;
    }

    let changed = false;

    if (pm.time) {
      if (pm.scheduleMode === "fixed") {
        let start = pm.active.timeStartDate ?? pm.time.startDate;
        let due = pm.active.timeDueDate ?? start + pm.time.intervalDays;
        while (due <= day) {
          start = due;
          due = start + pm.time.intervalDays;
          changed = true;
        }
        pm.active.timeStartDate = start;
        pm.active.timeDueDate = due;
      } else {
        // Rule 9 (Proof fix): floating time PM keeps its due date if no cycle fell due
        // during the pause; if one did, it counts one full interval from the return date.
        const shouldReset =
          pm.active.timeDueDate === null ||
          pm.active.timeDueDate <= day ||
          pm.active.pausedCycleRecordedSinceOutage;
        if (shouldReset) {
          pm.active.timeStartDate = day;
          pm.active.timeDueDate = day + pm.time.intervalDays;
          changed = true;
        }
      }
    }

    if (pm.meter && confirmedReading !== null) {
      // Rule 9 (Proof fix): a meter trigger keeps the due reading it had before the pause,
      // advancing/restarting only if a cycle fell due (or reading surpassed due) while paused.
      const currentDue = pm.active.meterDueReading;
      if (currentDue === null || currentDue <= confirmedReading) {
        if (pm.scheduleMode === "fixed" && pm.triggerKind === "meter" && currentDue !== null) {
          let start = pm.active.meterStartReading ?? pm.meter.startReading;
          let due = currentDue;
          while (due <= confirmedReading) {
            start = due;
            due = start + pm.meter.intervalUnits;
          }
          pm.active.meterStartReading = start;
          pm.active.meterDueReading = due;
        } else {
          pm.active.meterStartReading = confirmedReading;
          pm.active.meterDueReading = confirmedReading + pm.meter.intervalUnits;
        }
        changed = true;
      }
    }

    pm.active.pausedCycleRecordedSinceOutage = false;

    if (changed) {
      this.auditDuePoint(pm, "resume");
    }
    this.evaluatePmAt(pm, day);
  }

  private evaluatePmAt(pm: PmRecord, day: number): void {
    if (pm.ended) {
      return;
    }

    const paused = this.isPmPaused(pm);
    const confirmedReading =
      pm.kind === "asset" && pm.assetId
        ? this.getAssetOrThrow(pm.assetId).lastConfirmedReading
        : null;

    if (pm.openWorkOrderId !== null) {
      if (pm.scheduleMode !== "fixed") {
        return;
      }
      const tracker = this.openFixedTrackers.get(pm.id);
      if (!tracker) {
        return;
      }

      if (pm.time && tracker.nextTimeGridDue !== null) {
        while (tracker.nextTimeGridDue !== null && day >= tracker.nextTimeGridDue) {
          const gridDue: number = tracker.nextTimeGridDue;
          pm.active.cycleNumber += 1;
          const cycleId = `${pm.id}:c${pm.active.cycleNumber}`;
          const outcome: CycleOutcome = paused ? "paused" : "overdue";
          const checkpointOutcomes =
            pm.kind === "route"
              ? this.buildRouteGridCheckpointOutcomes(pm, paused)
              : [];

          this.dueCycles.push({
            cycleId,
            pmId: pm.id,
            cycleNumber: pm.active.cycleNumber,
            kind: pm.kind,
            assetId: pm.assetId,
            dueDate: gridDue,
            dueReading: null,
            governingTrigger: "time",
            outcome,
            workOrderId: null,
            reason: paused
              ? "Due while paused (paused wins over overdue)"
              : "Previous work order still open",
            resolvedDay: day,
            resolvedReading: confirmedReading,
            checkpointOutcomes,
          });
          if (paused) {
            pm.active.pausedCycleRecordedSinceOutage = true;
          }
          tracker.nextTimeGridDue = gridDue + pm.time.intervalDays;
        }
      } else if (
        pm.triggerKind === "meter" &&
        pm.meter &&
        confirmedReading !== null &&
        tracker.nextMeterGridDue !== null
      ) {
        while (
          tracker.nextMeterGridDue !== null &&
          confirmedReading >= tracker.nextMeterGridDue
        ) {
          const gridDue: number = tracker.nextMeterGridDue;
          pm.active.cycleNumber += 1;
          const cycleId = `${pm.id}:c${pm.active.cycleNumber}`;
          const outcome: CycleOutcome = paused ? "paused" : "overdue";

          this.dueCycles.push({
            cycleId,
            pmId: pm.id,
            cycleNumber: pm.active.cycleNumber,
            kind: "asset",
            assetId: pm.assetId,
            dueDate: null,
            dueReading: gridDue,
            governingTrigger: "meter",
            outcome,
            workOrderId: null,
            reason: paused
              ? "Due while paused (paused wins over overdue)"
              : "Previous work order still open",
            resolvedDay: day,
            resolvedReading: confirmedReading,
            checkpointOutcomes: [],
          });
          if (paused) {
            pm.active.pausedCycleRecordedSinceOutage = true;
          }
          tracker.nextMeterGridDue = gridDue + pm.meter.intervalUnits;
        }
      }
      return;
    }

    if (paused) {
      while (true) {
        const timeDueArrived =
          pm.time !== null && pm.active.timeDueDate !== null && day >= pm.active.timeDueDate;
        const meterDueArrived =
          pm.meter !== null &&
          confirmedReading !== null &&
          pm.active.meterDueReading !== null &&
          confirmedReading >= pm.active.meterDueReading;

        if (!timeDueArrived && !meterDueArrived) {
          break;
        }

        const governing: GoverningTrigger =
          timeDueArrived && !meterDueArrived
            ? "time"
            : meterDueArrived && !timeDueArrived
              ? "meter"
              : this.computeGoverningTrigger(pm, day, confirmedReading);

        this.dueCycles.push({
          cycleId: pm.active.cycleId,
          pmId: pm.id,
          cycleNumber: pm.active.cycleNumber,
          kind: pm.kind,
          assetId: pm.assetId,
          dueDate: pm.active.timeDueDate,
          dueReading: pm.active.meterDueReading,
          governingTrigger: governing,
          outcome: "paused",
          workOrderId: null,
          reason: "Due while asset paused",
          resolvedDay: day,
          resolvedReading: confirmedReading,
          checkpointOutcomes: this.buildRouteUniformCheckpointOutcomes(
            pm,
            "paused",
            "Due while asset paused"
          ),
        });
        pm.active.pausedCycleRecordedSinceOutage = true;
        this.advanceAfterPausedCycle(pm, day, confirmedReading);
        if (pm.scheduleMode === "floating") {
          break;
        }
      }
      return;
    }

    const timeLeadReached =
      pm.time !== null &&
      pm.active.timeDueDate !== null &&
      day >= pm.active.timeDueDate - pm.time.leadDays;
    const meterLeadReached =
      pm.meter !== null &&
      confirmedReading !== null &&
      pm.active.meterDueReading !== null &&
      confirmedReading >= pm.active.meterDueReading - pm.meter.leadShare * pm.meter.intervalUnits;

    if (timeLeadReached || meterLeadReached) {
      this.createWorkOrder(pm, day);
    }
  }

  private createWorkOrder(pm: PmRecord, day: number): WorkOrder {
    if (pm.openWorkOrderId !== null) {
      this.duplicateWorkOrderCount += 1;
      throw new Error(`Invariant violation: attempted duplicate open WO for PM ${pm.id}`);
    }
    if (this.cycleIdsWithWorkOrder.has(pm.active.cycleId)) {
      this.duplicateWorkOrderCount += 1;
      throw new Error(`Invariant violation: attempted duplicate WO for cycle ${pm.active.cycleId}`);
    }

    const checkpoints: RouteCheckpoint[] =
      pm.kind === "route"
        ? pm.routeAssetIds
            .map((aid) => this.getAssetOrThrow(aid))
            .filter((a) => a.state !== "retired")
            .map((a) => ({
              assetId: a.id,
              status: this.isAssetPaused(a) ? "paused" : "pending",
              skipReason: null,
            }))
        : [];

    const wo: WorkOrder = {
      id: this.nextId("wo"),
      pmId: pm.id,
      cycleId: pm.active.cycleId,
      cycleNumber: pm.active.cycleNumber,
      assetId: pm.assetId,
      status: "open",
      createdDay: day,
      dueDate: pm.active.timeDueDate,
      dueReading: pm.active.meterDueReading,
      flaggedAssetPaused: false,
      completedDay: null,
      completedReading: null,
      closedDay: null,
      cancelledDay: null,
      cancelReason: null,
      checkpoints,
    };

    this.workOrders.set(wo.id, wo);
    this.cycleIdsWithWorkOrder.set(wo.cycleId, wo.id);
    pm.openWorkOrderId = wo.id;

    if (pm.scheduleMode === "fixed") {
      pm.active.openWoTimeGridAnchor = pm.active.timeDueDate;
      this.openFixedTrackers.set(pm.id, {
        nextTimeGridDue:
          pm.time && pm.active.timeDueDate !== null
            ? pm.active.timeDueDate + pm.time.intervalDays
            : null,
        nextMeterGridDue:
          pm.triggerKind === "meter" && pm.meter && pm.active.meterDueReading !== null
            ? pm.active.meterDueReading + pm.meter.intervalUnits
            : null,
      });
    }

    let openForPm = 0;
    for (const w of this.workOrders.values()) {
      if (w.pmId === pm.id && w.status === "open") {
        openForPm += 1;
      }
    }
    if (openForPm > this.maxConcurrentOpenPerPm) {
      this.maxConcurrentOpenPerPm = openForPm;
    }

    return wo;
  }

  private advanceCycleAfterCompletion(
    pm: PmRecord,
    governing: GoverningTrigger,
    day: number,
    confirmedReading: number | null
  ): void {
    pm.active.cycleNumber += 1;
    pm.active.cycleId = `${pm.id}:c${pm.active.cycleNumber}`;
    pm.active.openWoTimeGridAnchor = null;

    if (pm.triggerKind === "time" && pm.time) {
      if (pm.scheduleMode === "fixed") {
        let start = pm.active.timeDueDate!;
        let due = start + pm.time.intervalDays;
        while (due <= day) {
          start = due;
          due = start + pm.time.intervalDays;
        }
        pm.active.timeStartDate = start;
        pm.active.timeDueDate = due;
      } else {
        pm.active.timeStartDate = day;
        pm.active.timeDueDate = day + pm.time.intervalDays;
      }
    } else if (pm.triggerKind === "meter" && pm.meter && confirmedReading !== null) {
      if (pm.scheduleMode === "fixed") {
        // Rule 3 (Proof fix): fixed meter-only PM moves to its next step still ahead.
        let start = pm.active.meterDueReading!;
        let due = start + pm.meter.intervalUnits;
        while (due <= confirmedReading) {
          start = due;
          due = start + pm.meter.intervalUnits;
        }
        pm.active.meterStartReading = start;
        pm.active.meterDueReading = due;
      } else {
        pm.active.meterStartReading = confirmedReading;
        pm.active.meterDueReading = confirmedReading + pm.meter.intervalUnits;
      }
    } else if (pm.triggerKind === "combined" && pm.time && pm.meter && confirmedReading !== null) {
      if (pm.scheduleMode === "floating") {
        pm.active.timeStartDate = day;
        pm.active.timeDueDate = day + pm.time.intervalDays;
        pm.active.meterStartReading = confirmedReading;
        pm.active.meterDueReading = confirmedReading + pm.meter.intervalUnits;
      } else {
        if (governing === "time") {
          let tStart = pm.active.timeDueDate!;
          let tDue = tStart + pm.time.intervalDays;
          while (tDue <= day) {
            tStart = tDue;
            tDue = tStart + pm.time.intervalDays;
          }
          pm.active.timeStartDate = tStart;
          pm.active.timeDueDate = tDue;
          pm.active.meterStartReading = confirmedReading;
          pm.active.meterDueReading = confirmedReading + pm.meter.intervalUnits;
        } else {
          let mStart = pm.active.meterDueReading!;
          let mDue = mStart + pm.meter.intervalUnits;
          if (mDue <= confirmedReading) {
            mStart = confirmedReading;
            mDue = confirmedReading + pm.meter.intervalUnits;
          }
          pm.active.meterStartReading = mStart;
          pm.active.meterDueReading = mDue;
          pm.active.timeStartDate = day;
          pm.active.timeDueDate = day + pm.time.intervalDays;
        }
      }
    }

    this.auditDuePoint(pm, "cycle_completed");
  }

  private advanceCycleAfterSkip(
    pm: PmRecord,
    governing: GoverningTrigger,
    day: number,
    confirmedReading: number | null
  ): void {
    pm.active.cycleNumber += 1;
    pm.active.cycleId = `${pm.id}:c${pm.active.cycleNumber}`;
    pm.active.openWoTimeGridAnchor = null;

    if (pm.triggerKind === "time" && pm.time) {
      if (pm.scheduleMode === "fixed") {
        let start = pm.active.timeDueDate!;
        let due = start + pm.time.intervalDays;
        while (due <= day) {
          start = due;
          due = start + pm.time.intervalDays;
        }
        pm.active.timeStartDate = start;
        pm.active.timeDueDate = due;
      } else {
        const base = Math.max(pm.active.timeDueDate ?? day, day);
        pm.active.timeStartDate = base;
        pm.active.timeDueDate = base + pm.time.intervalDays;
      }
    } else if (pm.triggerKind === "meter" && pm.meter && confirmedReading !== null) {
      if (pm.scheduleMode === "fixed") {
        let start = pm.active.meterDueReading!;
        let due = start + pm.meter.intervalUnits;
        while (due <= confirmedReading) {
          start = due;
          due = start + pm.meter.intervalUnits;
        }
        pm.active.meterStartReading = start;
        pm.active.meterDueReading = due;
      } else {
        const base = Math.max(pm.active.meterDueReading ?? confirmedReading, confirmedReading);
        pm.active.meterStartReading = base;
        pm.active.meterDueReading = base + pm.meter.intervalUnits;
      }
    } else if (pm.triggerKind === "combined" && pm.time && pm.meter && confirmedReading !== null) {
      if (governing === "time") {
        if (pm.scheduleMode === "fixed") {
          let tStart = pm.active.timeDueDate!;
          let tDue = tStart + pm.time.intervalDays;
          while (tDue <= day) {
            tStart = tDue;
            tDue = tStart + pm.time.intervalDays;
          }
          pm.active.timeStartDate = tStart;
          pm.active.timeDueDate = tDue;
        } else {
          const base = Math.max(pm.active.timeDueDate ?? day, day);
          pm.active.timeStartDate = base;
          pm.active.timeDueDate = base + pm.time.intervalDays;
        }
        pm.active.meterStartReading = confirmedReading;
        pm.active.meterDueReading = confirmedReading + pm.meter.intervalUnits;
      } else {
        if (pm.scheduleMode === "fixed") {
          let mStart = pm.active.meterDueReading!;
          let mDue = mStart + pm.meter.intervalUnits;
          if (mDue <= confirmedReading) {
            mStart = confirmedReading;
            mDue = confirmedReading + pm.meter.intervalUnits;
          }
          pm.active.meterStartReading = mStart;
          pm.active.meterDueReading = mDue;
        } else {
          const base = Math.max(pm.active.meterDueReading ?? confirmedReading, confirmedReading);
          pm.active.meterStartReading = base;
          pm.active.meterDueReading = base + pm.meter.intervalUnits;
        }
        pm.active.timeStartDate = day;
        pm.active.timeDueDate = day + pm.time.intervalDays;
      }
    }

    this.auditDuePoint(pm, "cycle_skipped");
  }

  private advanceAfterPausedCycle(
    pm: PmRecord,
    day: number,
    confirmedReading: number | null
  ): void {
    pm.active.cycleNumber += 1;
    pm.active.cycleId = `${pm.id}:c${pm.active.cycleNumber}`;
    pm.active.openWoTimeGridAnchor = null;

    if (pm.scheduleMode === "fixed") {
      if (pm.time && pm.active.timeDueDate !== null && day >= pm.active.timeDueDate) {
        pm.active.timeStartDate = pm.active.timeDueDate;
        pm.active.timeDueDate = pm.active.timeStartDate + pm.time.intervalDays;
      }
      if (
        pm.meter &&
        confirmedReading !== null &&
        pm.active.meterDueReading !== null &&
        confirmedReading >= pm.active.meterDueReading
      ) {
        pm.active.meterStartReading = pm.active.meterDueReading;
        pm.active.meterDueReading = pm.active.meterStartReading + pm.meter.intervalUnits;
      }
      if (
        (pm.active.timeDueDate === null || pm.active.timeDueDate > day) &&
        (pm.active.meterDueReading === null ||
          confirmedReading === null ||
          pm.active.meterDueReading > confirmedReading)
      ) {
        this.auditDuePoint(pm, "paused_cycle_advanced");
      }
    } else {
      pm.active.timeStartDate = null;
      pm.active.timeDueDate = null;
      if (
        pm.meter &&
        confirmedReading !== null &&
        pm.active.meterDueReading !== null &&
        confirmedReading >= pm.active.meterDueReading
      ) {
        pm.active.meterStartReading = null;
        pm.active.meterDueReading = null;
      }
    }
  }

  private computeGoverningTrigger(
    pm: PmRecord,
    day: number,
    confirmedReading: number | null
  ): GoverningTrigger {
    if (pm.triggerKind === "time") return "time";
    if (pm.triggerKind === "meter") return "meter";
    const timeStart = pm.active.timeStartDate ?? day;
    const meterStart = pm.active.meterStartReading ?? (confirmedReading ?? 0);
    const timeShare = (day - timeStart) / pm.time!.intervalDays;
    const meterShare = ((confirmedReading ?? meterStart) - meterStart) / pm.meter!.intervalUnits;
    return meterShare > timeShare ? "meter" : "time";
  }

  private scoreCompletionOutcome(
    pm: PmRecord,
    governing: GoverningTrigger,
    day: number,
    confirmedReading: number | null
  ): "on_time" | "early" | "late" {
    if (governing === "time") {
      const due = pm.active.timeDueDate!;
      const window = pm.time!.toleranceShare * pm.time!.intervalDays;
      if (day < due - window) return "early";
      if (day > due + window) return "late";
      return "on_time";
    }
    const due = pm.active.meterDueReading!;
    const window = pm.meter!.toleranceShare * pm.meter!.intervalUnits;
    const actual = confirmedReading!;
    if (actual < due - window) return "early";
    if (actual > due + window) return "late";
    return "on_time";
  }

  private auditDuePoint(pm: PmRecord, context: string): void {
    const confirmedReading =
      pm.kind === "asset" && pm.assetId
        ? this.getAssetOrThrow(pm.assetId).lastConfirmedReading
        : null;
    const behindDate = pm.active.timeDueDate !== null && pm.active.timeDueDate < this.currentDay;
    const behindReading =
      pm.active.meterDueReading !== null &&
      confirmedReading !== null &&
      pm.active.meterDueReading < confirmedReading;

    this.duePointAudit.push({
      pmId: pm.id,
      cycleId: pm.active.cycleId,
      createdAtDay: this.currentDay,
      lastConfirmedReadingAtCreation: confirmedReading,
      dueDate: pm.active.timeDueDate,
      dueReading: pm.active.meterDueReading,
      behindDate,
      behindReading,
      context,
    });
  }

  private isAssetPaused(asset: Asset): boolean {
    return asset.state === "out_of_service" || asset.state === "in_storage";
  }

  private isPmPaused(pm: PmRecord): boolean {
    if (pm.kind === "asset" && pm.assetId) {
      return this.isAssetPaused(this.getAssetOrThrow(pm.assetId));
    }
    const remaining = pm.routeAssetIds
      .map((id) => this.getAssetOrThrow(id))
      .filter((a) => a.state !== "retired");
    return remaining.length > 0 && remaining.every((a) => this.isAssetPaused(a));
  }

  private buildRouteUniformCheckpointOutcomes(
    pm: PmRecord,
    outcome: CycleOutcome,
    reason: string | null
  ): CheckpointCycleOutcome[] {
    if (pm.kind !== "route") return [];
    return pm.routeAssetIds
      .map((id) => this.getAssetOrThrow(id))
      .filter((a) => a.state !== "retired")
      .map((a) => ({
        assetId: a.id,
        outcome: this.isAssetPaused(a) ? "paused" : outcome,
        reason: this.isAssetPaused(a) ? "Asset paused" : reason,
      }));
  }

  private buildRouteGridCheckpointOutcomes(
    pm: PmRecord,
    allPaused: boolean
  ): CheckpointCycleOutcome[] {
    return pm.routeAssetIds
      .map((id) => this.getAssetOrThrow(id))
      .filter((a) => a.state !== "retired")
      .map((a) => {
        const assetPaused = allPaused || this.isAssetPaused(a);
        return {
          assetId: a.id,
          outcome: assetPaused ? "paused" : "overdue",
          reason: assetPaused ? "Asset paused" : "Previous route work order still open",
        };
      });
  }

  getCompliance(filter?: { assetId?: string; pmId?: string }): ComplianceSummary {
    const counts = {
      onTime: 0,
      early: 0,
      late: 0,
      overdue: 0,
      skipped: 0,
      paused: 0,
    };

    const bump = (outcome: CycleOutcome) => {
      if (outcome === "on_time") counts.onTime += 1;
      else if (outcome === "early") counts.early += 1;
      else if (outcome === "late") counts.late += 1;
      else if (outcome === "overdue") counts.overdue += 1;
      else if (outcome === "skipped") counts.skipped += 1;
      else if (outcome === "paused") counts.paused += 1;
    };

    for (const c of this.dueCycles) {
      if (filter?.pmId && c.pmId !== filter.pmId) continue;
      if (c.kind === "route") {
        for (const cp of c.checkpointOutcomes) {
          if (filter?.assetId && cp.assetId !== filter.assetId) continue;
          bump(cp.outcome);
        }
      } else {
        if (filter?.assetId && c.assetId !== filter.assetId) continue;
        bump(c.outcome);
      }
    }

    const denominator =
      counts.onTime + counts.early + counts.late + counts.overdue + counts.skipped;
    return {
      ...counts,
      denominator,
      rate: denominator > 0 ? counts.onTime / denominator : null,
    };
  }

  getSameWeekGroupedWorkOrders(assetId: string, weekStartDay: number): WorkOrder[] {
    const weekEndDay = weekStartDay + 6;
    const grouped: WorkOrder[] = [];
    for (const wo of this.workOrders.values()) {
      if (wo.status !== "open" || wo.assetId !== assetId) continue;
      if (wo.dueDate !== null && wo.dueDate >= weekStartDay && wo.dueDate <= weekEndDay) {
        grouped.push(wo);
      }
    }
    return grouped.sort((a, b) => (a.dueDate ?? 0) - (b.dueDate ?? 0));
  }

  checkInvariants(): InvariantReport {
    const violations: string[] = [];
    const seenCycleIds = new Map<string, number>();
    const validOutcomes = new Set<CycleOutcome>([
      "on_time",
      "early",
      "late",
      "overdue",
      "skipped",
      "paused",
    ]);

    for (const c of this.dueCycles) {
      seenCycleIds.set(c.cycleId, (seenCycleIds.get(c.cycleId) ?? 0) + 1);
      if (!validOutcomes.has(c.outcome)) {
        violations.push(`Cycle ${c.cycleId} has invalid outcome ${String(c.outcome)}`);
      }
      if (c.kind === "route") {
        const seenAssets = new Set<string>();
        for (const cp of c.checkpointOutcomes) {
          if (seenAssets.has(cp.assetId)) {
            violations.push(
              `Route cycle ${c.cycleId} has duplicate checkpoint outcome for ${cp.assetId}`
            );
          }
          seenAssets.add(cp.assetId);
          if (!validOutcomes.has(cp.outcome)) {
            violations.push(
              `Route cycle ${c.cycleId} asset ${cp.assetId} has invalid outcome ${String(cp.outcome)}`
            );
          }
        }
      }
    }

    const duplicateCycleIds: string[] = [];
    for (const [cid, count] of seenCycleIds.entries()) {
      if (count !== 1) {
        duplicateCycleIds.push(cid);
        violations.push(`Cycle ${cid} recorded ${count} times (expected exactly 1)`);
      }
    }

    const openByPm = new Map<string, number>();
    for (const wo of this.workOrders.values()) {
      if (wo.status === "open") {
        openByPm.set(wo.pmId, (openByPm.get(wo.pmId) ?? 0) + 1);
      }
    }
    for (const [pmId, count] of openByPm.entries()) {
      if (count > 1) {
        violations.push(`PM ${pmId} has ${count} concurrent open work orders`);
      }
    }

    let duePointsBehindDate = 0;
    let duePointsBehindReading = 0;
    for (const entry of this.duePointAudit) {
      if (entry.behindDate) {
        duePointsBehindDate += 1;
        violations.push(
          `Due point behind date: ${entry.pmId} ${entry.cycleId} dueDate=${entry.dueDate} < day=${entry.createdAtDay} (${entry.context})`
        );
      }
      if (entry.behindReading) {
        duePointsBehindReading += 1;
        violations.push(
          `Due point behind reading: ${entry.pmId} ${entry.cycleId} dueReading=${entry.dueReading} < reading=${entry.lastConfirmedReadingAtCreation} (${entry.context})`
        );
      }
    }

    if (this.duplicateWorkOrderCount > 0) {
      violations.push(`Duplicate work order creations attempted: ${this.duplicateWorkOrderCount}`);
    }

    // Zero-miss check: no active PM may have an unrecorded due point at or behind currentDay / lastConfirmedReading.
    for (const pm of this.pms.values()) {
      if (pm.ended) continue;
      const reading =
        pm.kind === "asset" && pm.assetId
          ? this.getAssetOrThrow(pm.assetId).lastConfirmedReading
          : null;
      if (pm.openWorkOrderId === null) {
        if (pm.active.timeDueDate !== null && pm.active.timeDueDate <= this.currentDay) {
          violations.push(
            `Missed time cycle: ${pm.id} ${pm.active.cycleId} dueDate=${pm.active.timeDueDate} <= day=${this.currentDay} with no open WO`
          );
        }
        if (
          pm.active.meterDueReading !== null &&
          reading !== null &&
          pm.active.meterDueReading <= reading
        ) {
          violations.push(
            `Missed meter cycle: ${pm.id} ${pm.active.cycleId} dueReading=${pm.active.meterDueReading} <= reading=${reading} with no open WO`
          );
        }
      } else if (pm.scheduleMode === "fixed") {
        const tracker = this.openFixedTrackers.get(pm.id);
        if (tracker && tracker.nextTimeGridDue !== null && tracker.nextTimeGridDue <= this.currentDay) {
          violations.push(
            `Unrecorded fixed time grid cycle: ${pm.id} nextTimeGridDue=${tracker.nextTimeGridDue} <= day=${this.currentDay}`
          );
        }
        if (
          tracker &&
          tracker.nextMeterGridDue !== null &&
          reading !== null &&
          tracker.nextMeterGridDue <= reading
        ) {
          violations.push(
            `Unrecorded fixed meter grid cycle: ${pm.id} nextMeterGridDue=${tracker.nextMeterGridDue} <= reading=${reading}`
          );
        }
      }
    }

    return {
      ok: violations.length === 0,
      totalCyclesRecorded: this.dueCycles.length,
      cyclesWithExactlyOneOutcome: seenCycleIds.size - duplicateCycleIds.length,
      duplicateCycleIds,
      duplicateWorkOrders: this.duplicateWorkOrderCount,
      maxConcurrentOpenWorkOrdersPerPm: this.maxConcurrentOpenPerPm,
      duePointsCreated: this.duePointAudit.length,
      duePointsBehindDate,
      duePointsBehindReading,
      violations,
    };
  }

  private getAssetOrThrow(id: string): Asset {
    const a = this.assets.get(id);
    if (!a) throw new Error(`Unknown asset: ${id}`);
    return a;
  }

  private getPmOrThrow(id: string): PmRecord {
    const pm = this.pms.get(id);
    if (!pm) throw new Error(`Unknown PM: ${id}`);
    return pm;
  }

  private getWorkOrderOrThrow(id: string): WorkOrder {
    const wo = this.workOrders.get(id);
    if (!wo) throw new Error(`Unknown work order: ${id}`);
    return wo;
  }
}
