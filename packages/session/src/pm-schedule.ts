/**
 * PM scheduling engine (#516; PM rules 1 to 9, WO rule 1; GLOSSARY "Due
 * point", "Governing trigger", "Lead time", "Tolerance window", "Paused",
 * "Switched off", "PM compliance"). It works out every PM's due points, when
 * its work order is made and how each cycle ends. Every server path that
 * creates, completes, skips, pauses or scores a PM cycle calls it; none
 * re-derives a rule.
 *
 * Pure, like `schedule.ts`: no I/O and no clock. A PM's state is plain JSON
 * that the caller keeps; `stepPm` takes it and one event and returns the next
 * state, the cycles that ended (one outcome each) and what to do to the PM's
 * work order. Days are whole days at the site counted from 1970-01-01
 * (`pmDay`, `pmIsoDay`). Meter readings are confirmed readings only: flagging,
 * confirming and voiding them is PM rule 10's (#517), which sends the result
 * here as `advance`, `meter_shift` and `completion_reading_confirmed`.
 */

export type PmKind = "asset" | "route";
export type PmMode = "fixed" | "floating";
export type PmTrigger = "time" | "meter";
export type PmAssetState =
  | "in_service"
  | "out_of_service"
  | "in_storage"
  | "retired";

export type PmCycleOutcome =
  | "on_time"
  | "early"
  | "late"
  | "overdue"
  | "skipped"
  | "paused"
  | "switched_off";

/**
 * Why a cycle ended as it did. `person` is a skip or a person cancelling the
 * work order (PM rule 8, WO rule 1); `asset_paused` is a cycle that fell due
 * while the asset was Out of service or In storage, or a planner skipping its
 * work order for that reason (PM rule 9); `route_paused` is every asset on a
 * route paused (PM rule 1); `asset_retired` is Hum cancelling the work order
 * because the asset, or every asset on the route, was Retired.
 */
export type PmCycleCause =
  | "work_order"
  | "previous_open"
  | "person"
  | "asset_paused"
  | "route_paused"
  | "asset_retired"
  | "switched_off";

/** Default tolerance share each side and default meter lead share (PM rules 4, 7). */
export const PM_DEFAULT_SHARE = 0.1;

export interface PmTimeTrigger {
  interval_days: number;
  /** Days before the due date the work order is made; shorter than the interval. */
  lead_days: number;
  start_day: number;
  tolerance_share: number;
}

export interface PmMeterTrigger {
  interval: number;
  /** Share of the interval before the due reading the work order is made. */
  lead_share: number;
  start_reading: number;
  tolerance_share: number;
}

export interface PmPlan {
  kind: PmKind;
  mode: PmMode;
  time: PmTimeTrigger | null;
  /** Asset PMs only; a route has a time trigger only in V1 (PM rule 1). */
  meter: PmMeterTrigger | null;
  /** The asset, or the route's assets in walking order. */
  asset_ids: string[];
}

export type PmPlanError =
  | "no_trigger"
  | "route_meter_trigger"
  | "route_without_assets"
  | "asset_pm_one_asset"
  | "interval_not_positive"
  | "time_lead_not_shorter"
  | "share_out_of_range"
  | "not_whole_days"
  | "not_a_number";

/** The PM's one open work order (PM rule 5): not yet Complete, not Cancelled. */
export interface PmOpenWorkOrder {
  cycle: number;
  created_day: number;
  due_day: number | null;
  due_reading: number | null;
  /**
   * Fixed PMs: the next due point on the grid in force when this work order
   * was made (the time grid on a combined PM). Passing it records that cycle
   * as overdue, once (PM rule 5).
   */
  next_grid: number | null;
  /** The asset is not in service: the work order stays open, flagged to the planner (PM rule 9). */
  asset_paused: boolean;
  /** Route checkpoints, in walking order: the route's assets not Retired. */
  checkpoints: string[];
}

export interface PmState {
  plan: PmPlan;
  /** The last day worked out. */
  day: number;
  /** The last confirmed reading (meter PMs), else null. */
  reading: number | null;
  assets: Record<string, PmAssetState>;
  /** The current cycle's number; every ended cycle has its own. */
  cycle: number;
  time_start: number | null;
  time_due: number | null;
  meter_start: number | null;
  meter_due: number | null;
  open: PmOpenWorkOrder | null;
  switched_off: boolean;
  /** Why it was switched off; its switched-off cycles carry it (GLOSSARY "Switched off"). */
  switched_off_reason: string | null;
  /** A cycle fell due while paused or switched off, since that began (PM rule 9 Resume). */
  missed_while_off: boolean;
  /** The asset, or every asset on the route, is Retired. */
  ended: boolean;
  last_completed_day: number | null;
  last_completed_reading: number | null;
  /** The meter's start point came from the last completion's reading, so a late confirmation corrects it (PM rule 10). */
  meter_from_reading: boolean;
  /** On resume, the last completion is more than one interval old (PM rule 9). */
  needs_attention: boolean;
}

export interface PmCheckpointOutcome {
  asset_id: string;
  outcome: PmCycleOutcome;
}

export interface PmCycleRecord {
  cycle: number;
  due_day: number | null;
  due_reading: number | null;
  governing: PmTrigger;
  outcome: PmCycleOutcome;
  cause: PmCycleCause;
  /** The person's reason, for a skip or a skipped checkpoint. */
  reason: string | null;
  /** When the cycle ended. */
  day: number;
  reading: number | null;
  /** The cycle had a work order (numbered by `cycle`). */
  work_order: boolean;
  /** Routes only: scored per checkpoint, against each asset (PM rule 1). */
  checkpoints: PmCheckpointOutcome[];
}

export type PmEffect =
  | { type: "create_work_order"; work_order: PmOpenWorkOrder }
  | {
      type: "cancel_work_order";
      cycle: number;
      cause: PmCycleCause;
      reason: string | null;
    }
  | { type: "update_work_order"; work_order: PmOpenWorkOrder };

export interface PmCheckpointDecision {
  asset_id: string;
  status: "done" | "skipped";
  reason?: string;
  /** The day it was done: scored by that day, within the work order's life (DESIGN.md Routes). */
  day?: number;
}

export type PmEvent =
  /** Time passes, and maybe a new last confirmed reading (#517). */
  | { type: "advance"; day: number; reading?: number }
  | {
      type: "complete";
      day: number;
      reading?: number;
      checkpoints?: PmCheckpointDecision[];
    }
  /**
   * A person skips the cycle, or cancels its work order (WO rule 1). With
   * `asset_not_in_service`, while the asset is paused, the cycle is paused.
   */
  | {
      type: "skip";
      day: number;
      reason: string;
      because?: "person" | "asset_not_in_service";
    }
  | {
      type: "asset_state";
      day: number;
      asset_id: string;
      state: PmAssetState;
    }
  | { type: "switch_off"; day: number; reason: string }
  | { type: "switch_on"; day: number }
  | { type: "raise_now"; day: number }
  /** A route's stops changed: its assets in walking order, with each one's state. */
  | {
      type: "route_assets";
      day: number;
      asset_ids: string[];
      assets: Record<string, PmAssetState>;
    }
  /** A meter rollover or replacement: new start minus old final (PM rule 10). */
  | { type: "meter_shift"; delta: number }
  /** A flagged reading the last cycle completed at is confirmed (PM rule 10). */
  | { type: "completion_reading_confirmed"; reading: number };

export interface PmStep {
  state: PmState;
  records: PmCycleRecord[];
  effects: PmEffect[];
}

export type PmScheduleErrorCode =
  | PmPlanError
  | "trigger_out_of_range"
  | "day_behind"
  | "no_meter"
  | "no_open_work_order"
  | "checkpoint_undecided"
  | "reason_required"
  | "pm_ended"
  | "unknown_asset"
  | "asset_retired"
  | "already_switched_off"
  | "not_switched_off"
  | "work_order_open"
  | "pm_paused"
  | "pm_switched_off"
  | "not_overdue_for_completion";

export class PmScheduleError extends Error {
  readonly code: PmScheduleErrorCode;
  constructor(code: PmScheduleErrorCode) {
    super(code);
    this.code = code;
  }
}

const DAY_MS = 86_400_000;

/** `YYYY-MM-DD` at the site to the engine's day number. */
export function pmDay(isoDay: string): number {
  const [y, m, d] = isoDay.split("-").map(Number);
  return Math.round(Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1) / DAY_MS);
}

/** The engine's day number to `YYYY-MM-DD`. */
export function pmIsoDay(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

const share = (n: number) => Number.isFinite(n) && n >= 0 && n < 1;

/** Why Hum won't save this PM, or null (PM rules 1, 4). */
export function pmPlanError(plan: PmPlan): PmPlanError | null {
  if (!plan.time && !plan.meter) return "no_trigger";
  if (plan.kind === "route") {
    if (plan.meter) return "route_meter_trigger";
    if (plan.asset_ids.length === 0) return "route_without_assets";
  } else if (plan.asset_ids.length !== 1) return "asset_pm_one_asset";
  const { time, meter } = plan;
  if (time) {
    if (
      !Number.isInteger(time.interval_days) ||
      !Number.isInteger(time.lead_days) ||
      !Number.isInteger(time.start_day)
    )
      return "not_whole_days";
    if (time.interval_days <= 0) return "interval_not_positive";
    if (time.lead_days < 0 || time.lead_days >= time.interval_days)
      return "time_lead_not_shorter";
    if (!share(time.tolerance_share)) return "share_out_of_range";
  }
  if (meter) {
    if (!Number.isFinite(meter.start_reading)) return "not_a_number";
    if (!(meter.interval > 0) || !Number.isFinite(meter.interval))
      return "interval_not_positive";
    if (!share(meter.lead_share) || !share(meter.tolerance_share))
      return "share_out_of_range";
  }
  return null;
}

/**
 * A new PM's state, worked out to `day`. `reading` is the asset's last
 * confirmed reading (meter PMs; defaults to the start reading); `assets`
 * holds the state of the PM's asset or of each asset on the route.
 */
export function startPm(
  plan: PmPlan,
  at: {
    day: number;
    reading?: number | null;
    assets: Record<string, PmAssetState>;
  },
): PmStep {
  const error = pmPlanError(plan);
  if (error) throw new PmScheduleError(error);
  for (const id of plan.asset_ids)
    if (!at.assets[id]) throw new PmScheduleError("unknown_asset");
  if (!Number.isInteger(at.day)) throw new PmScheduleError("not_whole_days");
  if (at.reading != null && !Number.isFinite(at.reading))
    throw new PmScheduleError("not_a_number");
  const { time, meter } = plan;
  const assets: Record<string, PmAssetState> = {};
  for (const id of plan.asset_ids) assets[id] = at.assets[id] as PmAssetState;
  const state: PmState = {
    plan: clone(plan),
    day: at.day,
    reading: meter ? (at.reading ?? meter.start_reading) : null,
    assets,
    cycle: 1,
    time_start: null,
    time_due: null,
    meter_start: null,
    meter_due: null,
    open: null,
    switched_off: false,
    switched_off_reason: null,
    missed_while_off: false,
    ended: false,
    last_completed_day: null,
    last_completed_reading: null,
    meter_from_reading: false,
    needs_attention: false,
  };
  // PM rule 3, Never behind: a start point already passed (a PM set up from
  // its last service) is due at its next point not behind now. No backlog of
  // missed cycles is made for the time before Hum knew the PM (PM rule 5).
  if (time) {
    const first = firstDue(time.start_day, time.interval_days, at.day);
    state.time_start = first.start;
    state.time_due = first.next;
  }
  if (meter) {
    const first = firstDue(
      meter.start_reading,
      meter.interval,
      state.reading ?? meter.start_reading,
    );
    state.meter_start = first.start;
    state.meter_due = first.next;
  }
  state.ended = liveAssets(state).length === 0;
  const out = run(state);
  evaluate(out, at.day);
  return out;
}

/** The PM after one event. The state passed in is never changed. */
export function stepPm(state: PmState, event: PmEvent): PmStep {
  const out = run(clone(state));
  switch (event.type) {
    case "advance":
      advanceTo(out, event.day, event.reading);
      break;
    case "complete":
      complete(out, event);
      break;
    case "skip":
      skip(out, event.day, event.reason, event.because ?? "person");
      break;
    case "asset_state":
      assetState(out, event.day, event.asset_id, event.state);
      break;
    case "switch_off":
      switchOff(out, event.day, event.reason);
      break;
    case "switch_on":
      switchOn(out, event.day);
      break;
    case "raise_now":
      raiseNow(out, event.day);
      break;
    case "route_assets":
      routeAssets(out, event.day, event.asset_ids, event.assets);
      break;
    case "meter_shift":
      meterShift(out, event.delta);
      break;
    case "completion_reading_confirmed":
      completionReadingConfirmed(out, event.reading);
      break;
  }
  return out;
}

/** PM compliance (PM rule 7; GLOSSARY): on-time cycles over due cycles, paused and switched-off left out. */
export interface PmCompliance {
  on_time: number;
  early: number;
  late: number;
  overdue: number;
  skipped: number;
  paused: number;
  switched_off: number;
  /** Cycles that count: all but paused and switched off. */
  due: number;
  /** Null with nothing due. */
  rate: number | null;
}

/**
 * Compliance over ended cycles. A route's cycle is scored per checkpoint;
 * `assetId` keeps only that asset's cycles and checkpoints.
 */
export function pmCompliance(
  records: readonly PmCycleRecord[],
  assetId?: string,
  assetOf?: (record: PmCycleRecord) => string | null,
): PmCompliance {
  const c: PmCompliance = {
    on_time: 0,
    early: 0,
    late: 0,
    overdue: 0,
    skipped: 0,
    paused: 0,
    switched_off: 0,
    due: 0,
    rate: null,
  };
  const bump = (o: PmCycleOutcome) => {
    c[o] += 1;
  };
  for (const r of records) {
    if (r.checkpoints.length > 0) {
      for (const cp of r.checkpoints)
        if (assetId === undefined || cp.asset_id === assetId) bump(cp.outcome);
    } else if (assetId === undefined || assetOf?.(r) === assetId)
      bump(r.outcome);
  }
  c.due = c.on_time + c.early + c.late + c.overdue + c.skipped;
  c.rate = c.due > 0 ? c.on_time / c.due : null;
  return c;
}

/**
 * PM rule 6: open PM work orders on one asset due in the same week stay
 * separate and show grouped. The groups of two or more, by week starting
 * `weekStart` (a day number) and every 7 days on.
 */
export function samePmWeek<T extends { due_day: number | null }>(
  workOrders: readonly T[],
  weekStart: number,
): T[][] {
  const weeks = new Map<number, T[]>();
  for (const wo of workOrders) {
    if (wo.due_day === null) continue;
    const week = Math.floor((wo.due_day - weekStart) / 7);
    weeks.set(week, [...(weeks.get(week) ?? []), wo]);
  }
  return [...weeks.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, group]) =>
      [...group].sort((a, b) => (a.due_day ?? 0) - (b.due_day ?? 0)),
    )
    .filter((group) => group.length > 1);
}

// ——— the engine ———

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function run(state: PmState): PmStep {
  return { state, records: [], effects: [] };
}

const isPaused = (s: PmAssetState | undefined) =>
  s === "out_of_service" || s === "in_storage";

function liveAssets(s: PmState): string[] {
  return s.plan.asset_ids.filter((id) => s.assets[id] !== "retired");
}

/** The asset, or every asset left on the route, is paused. */
function assetsPaused(s: PmState): boolean {
  const live = liveAssets(s);
  return live.length > 0 && live.every((id) => isPaused(s.assets[id]));
}

/** What a cycle falling due now is recorded as, if not a work order. Paused wins over switched off. */
function offOutcome(s: PmState): "paused" | "switched_off" | null {
  if (assetsPaused(s)) return "paused";
  return s.switched_off ? "switched_off" : null;
}

function offCause(s: PmState, off: "paused" | "switched_off"): PmCycleCause {
  if (off === "switched_off") return "switched_off";
  return s.plan.kind === "route" ? "route_paused" : "asset_paused";
}

function routeOutcomes(
  s: PmState,
  outcome: PmCycleOutcome,
): PmCheckpointOutcome[] {
  if (s.plan.kind !== "route") return [];
  return liveAssets(s).map((asset_id) => ({
    asset_id,
    // Paused wins over switched off (PM rule 9).
    outcome: isPaused(s.assets[asset_id]) ? "paused" : outcome,
  }));
}

function record(out: PmStep, r: Omit<PmCycleRecord, "day" | "reading">) {
  out.records.push({ ...r, day: out.state.day, reading: out.state.reading });
}

function advanceTo(out: PmStep, day: number, reading?: number) {
  const s = out.state;
  if (!Number.isInteger(day)) throw new PmScheduleError("not_whole_days");
  if (reading !== undefined && !Number.isFinite(reading))
    throw new PmScheduleError("not_a_number");
  if (day < s.day) throw new PmScheduleError("day_behind");
  while (s.day < day) {
    s.day += 1;
    evaluate(out, s.day);
  }
  if (reading !== undefined) {
    if (!s.plan.meter) throw new PmScheduleError("no_meter");
    s.reading = reading;
    evaluate(out, day);
  }
}

/** Works the PM out at `day`: overdue and paused cycles, then the work order at its lead point. */
function evaluate(out: PmStep, day: number) {
  const s = out.state;
  if (s.ended) return;
  const off = offOutcome(s);
  const r = s.reading;
  const { time, meter } = s.plan;

  if (s.open) {
    // Fixed catch-up (PM rule 5): each due point passed while the work order
    // is open is recorded once, as overdue, or as paused while paused (PM
    // rule 9). Floating records nothing meanwhile.
    if (s.plan.mode !== "fixed" || s.open.next_grid === null) return;
    const onMeter = !time && meter !== null;
    const at = onMeter ? r : day;
    const step = onMeter ? (meter?.interval ?? 0) : (time?.interval_days ?? 0);
    while (at !== null && s.open.next_grid !== null && at >= s.open.next_grid) {
      const due: number = s.open.next_grid;
      s.cycle += 1;
      const outcome: PmCycleOutcome = off ?? "overdue";
      record(out, {
        cycle: s.cycle,
        due_day: onMeter ? null : due,
        due_reading: onMeter ? due : null,
        governing: onMeter ? "meter" : "time",
        outcome,
        cause: off ? offCause(s, off) : "previous_open",
        reason: off === "switched_off" ? s.switched_off_reason : null,
        work_order: false,
        checkpoints: routeOutcomes(s, outcome),
      });
      if (off) s.missed_while_off = true;
      s.open.next_grid = due + step;
    }
    return;
  }

  if (off) {
    // A cycle that falls due while paused or switched off makes no work order.
    for (;;) {
      const timeDue = s.time_due !== null && day >= s.time_due;
      const meterDue = s.meter_due !== null && r !== null && r >= s.meter_due;
      if (!timeDue && !meterDue) break;
      const gov: PmTrigger =
        timeDue && !meterDue
          ? "time"
          : meterDue && !timeDue
            ? "meter"
            : governing(s, day);
      record(out, {
        cycle: s.cycle,
        due_day: s.time_due,
        due_reading: s.meter_due,
        governing: gov,
        outcome: off,
        cause: offCause(s, off),
        reason: off === "switched_off" ? s.switched_off_reason : null,
        work_order: false,
        checkpoints: routeOutcomes(s, off),
      });
      s.missed_while_off = true;
      advanceAfterOff(s, gov, day);
      if (s.plan.mode === "floating") break;
    }
    return;
  }

  const timeLead =
    time !== null && s.time_due !== null && day >= s.time_due - time.lead_days;
  const meterLead =
    meter !== null &&
    s.meter_due !== null &&
    r !== null &&
    r >= s.meter_due - meter.lead_share * meter.interval;
  if (timeLead || meterLead) createWorkOrder(out, day);
}

function createWorkOrder(out: PmStep, day: number) {
  const s = out.state;
  const { time, meter } = s.plan;
  let next_grid: number | null = null;
  if (s.plan.mode === "fixed") {
    if (time && s.time_due !== null)
      next_grid = s.time_due + time.interval_days;
    else if (meter && s.meter_due !== null)
      next_grid = s.meter_due + meter.interval;
  }
  const work_order: PmOpenWorkOrder = {
    cycle: s.cycle,
    created_day: day,
    due_day: s.time_due,
    due_reading: s.meter_due,
    next_grid,
    asset_paused: false,
    checkpoints: s.plan.kind === "route" ? liveAssets(s) : [],
  };
  s.open = work_order;
  out.effects.push({
    type: "create_work_order",
    work_order: clone(work_order),
  });
}

function updateOpen(out: PmStep) {
  const open = out.state.open;
  if (open)
    out.effects.push({ type: "update_work_order", work_order: clone(open) });
}

/** The trigger further through its interval now, as a share; a tie goes to time (PM rule 3). */
function governing(s: PmState, day: number): PmTrigger {
  const { time, meter } = s.plan;
  if (!meter) return "time";
  if (!time) return "meter";
  const timeShare = (day - (s.time_start ?? day)) / time.interval_days;
  const reading = s.reading ?? s.meter_start ?? 0;
  const meterShare = (reading - (s.meter_start ?? reading)) / meter.interval;
  return meterShare > timeShare ? "meter" : "time";
}

/** On time, early or late on the governing trigger's window (PM rule 7). */
function score(
  s: PmState,
  gov: PmTrigger,
  day: number,
): "on_time" | "early" | "late" {
  const { time, meter } = s.plan;
  let due: number;
  let at: number;
  let window: number;
  if (gov === "time" && time && s.time_due !== null) {
    due = s.time_due;
    at = day;
    window = time.tolerance_share * time.interval_days;
  } else if (meter && s.meter_due !== null) {
    due = s.meter_due;
    at = s.reading ?? due;
    window = meter.tolerance_share * meter.interval;
  } else return "on_time";
  if (at < due - window) return "early";
  if (at > due + window) return "late";
  return "on_time";
}

/** A new PM's first due point: one interval from its start, moved on by whole intervals until it is not behind `now`. */
function firstDue(start: number, interval: number, now: number) {
  const distance = now - start;
  const intervals = Number.isFinite(distance)
    ? distance / interval
    : now / interval - start / interval;
  const steps = Math.max(0, Math.ceil(intervals) - 1);
  const advance = steps * interval;
  let from = Number.isFinite(advance)
    ? start + advance
    : now - (intervals - steps) * interval;
  if (!Number.isFinite(from)) throw new PmScheduleError("trigger_out_of_range");
  while (from > start && from >= now) {
    const previous = Math.max(start, from - interval);
    if (previous === from) throw new PmScheduleError("trigger_out_of_range");
    from = previous;
  }
  let next = from + interval;
  while (next < now && next > from) {
    from = next;
    next = from + interval;
  }
  if (!Number.isFinite(next) || next <= from)
    throw new PmScheduleError("trigger_out_of_range");
  return { start: from, next };
}

/** The next fixed step strictly ahead of `now`, from a due point (PM rule 3, Never behind). */
function stepAhead(due: number, interval: number, now: number) {
  let start = due;
  let next = due + interval;
  while (next <= now) {
    start = next;
    next += interval;
  }
  return { start, next };
}

function setTime(s: PmState, start: number, interval: number) {
  s.time_start = start;
  s.time_due = start + interval;
}

function setMeter(s: PmState, start: number, interval: number) {
  s.meter_start = start;
  s.meter_due = start + interval;
}

/** PM rule 3: the start points after a completed cycle. */
function advanceAfterCompletion(s: PmState, gov: PmTrigger, day: number) {
  s.cycle += 1;
  const { time, meter } = s.plan;
  const r = s.reading;
  s.meter_from_reading = false;
  if (s.plan.mode === "floating") {
    if (time) setTime(s, day, time.interval_days);
    if (meter && r !== null) {
      setMeter(s, r, meter.interval);
      s.meter_from_reading = true;
    }
    return;
  }
  if (time && !meter) {
    const next = stepAhead(s.time_due ?? day, time.interval_days, day);
    s.time_start = next.start;
    s.time_due = next.next;
  } else if (meter && !time && r !== null) {
    // A 500-hour PM completed at 1,100 hours is next due at 1,500.
    const next = stepAhead(s.meter_due ?? r, meter.interval, r);
    s.meter_start = next.start;
    s.meter_due = next.next;
  } else if (time && meter && r !== null) {
    if (gov === "time") {
      const next = stepAhead(s.time_due ?? day, time.interval_days, day);
      s.time_start = next.start;
      s.time_due = next.next;
      setMeter(s, r, meter.interval);
      s.meter_from_reading = true;
    } else {
      // A meter trigger on a combined PM restarts from the reading when it would be behind.
      const due = s.meter_due ?? r;
      if (due + meter.interval <= r) {
        setMeter(s, r, meter.interval);
        s.meter_from_reading = true;
      } else setMeter(s, due, meter.interval);
      setTime(s, day, time.interval_days);
    }
  }
}

/** PM rule 8: the start points after a skipped cycle. */
function advanceAfterSkip(s: PmState, gov: PmTrigger, day: number) {
  s.cycle += 1;
  s.meter_from_reading = false;
  const { time, meter } = s.plan;
  const r = s.reading;
  const fixed = s.plan.mode === "fixed";
  const moveTime = () => {
    if (!time) return;
    if (fixed) {
      const next = stepAhead(s.time_due ?? day, time.interval_days, day);
      s.time_start = next.start;
      s.time_due = next.next;
    } else setTime(s, Math.max(s.time_due ?? day, day), time.interval_days);
  };
  const moveMeter = (combined: boolean) => {
    if (!meter || r === null) return;
    const due = s.meter_due ?? r;
    if (!fixed) setMeter(s, Math.max(due, r), meter.interval);
    else if (combined) {
      if (due + meter.interval <= r) setMeter(s, r, meter.interval);
      else setMeter(s, due, meter.interval);
    } else {
      const next = stepAhead(due, meter.interval, r);
      s.meter_start = next.start;
      s.meter_due = next.next;
    }
  };
  if (time && !meter) moveTime();
  else if (meter && !time) moveMeter(false);
  else if (time && meter && r !== null) {
    if (gov === "time") {
      moveTime();
      setMeter(s, r, meter.interval);
    } else {
      moveMeter(true);
      setTime(s, day, time.interval_days);
    }
  }
}

/** After a cycle recorded while paused or switched off (PM rule 9). */
function advanceAfterOff(s: PmState, gov: PmTrigger, day: number) {
  s.cycle += 1;
  const { time, meter } = s.plan;
  const r = s.reading;
  const combined = time !== null && meter !== null;
  if (s.plan.mode === "fixed") {
    // One cycle covers both triggers (PM rule 3): the governing one moves on
    // by one interval and the other restarts from where the cycle ended.
    if (
      time &&
      s.time_due !== null &&
      (combined ? gov === "time" : day >= s.time_due)
    )
      setTime(s, s.time_due, time.interval_days);
    else if (time && combined) setTime(s, day, time.interval_days);
    if (
      meter &&
      s.meter_due !== null &&
      r !== null &&
      (combined ? gov === "meter" : r >= s.meter_due)
    )
      setMeter(s, s.meter_due, meter.interval);
    else if (meter && combined && r !== null) setMeter(s, r, meter.interval);
    s.meter_from_reading = false;
    return;
  }
  // Floating: the next due point is set on resume, for both triggers of a
  // combined PM, since one cycle covers both.
  s.time_start = null;
  s.time_due = null;
  if (
    meter &&
    (combined || (s.meter_due !== null && r !== null && r >= s.meter_due))
  ) {
    s.meter_start = null;
    s.meter_due = null;
  }
}

export function pmNeedsAttention(s: PmState, day: number): boolean {
  const { time, meter } = s.plan;
  if (s.ended) return false;
  return (
    (time !== null &&
      s.last_completed_day !== null &&
      day - s.last_completed_day > time.interval_days) ||
    (meter !== null &&
      s.reading !== null &&
      s.last_completed_reading !== null &&
      s.reading - s.last_completed_reading > meter.interval)
  );
}

/** PM rule 9 Resume, on return to In service or switching back on. */
function resume(out: PmStep, day: number) {
  const s = out.state;
  const { time, meter } = s.plan;
  const r = s.reading;
  s.needs_attention = pmNeedsAttention(s, day);
  if (s.open) {
    if (s.open.asset_paused) {
      s.open.asset_paused = false;
      updateOpen(out);
    }
    s.missed_while_off = false;
    evaluate(out, day);
    return;
  }
  if (time) {
    if (s.plan.mode === "fixed") {
      // Picks up at its next future grid point.
      const start = s.time_start ?? time.start_day;
      const next = stepAhead(
        (s.time_due ?? start + time.interval_days) - time.interval_days,
        time.interval_days,
        day,
      );
      s.time_start = next.start;
      s.time_due = next.next;
    } else if (
      s.time_due === null ||
      s.time_due <= day ||
      (s.missed_while_off && s.time_due < day + time.interval_days)
    )
      // Keeps its due date unless a cycle fell due during the pause, and never
      // pulls back a due point a skip-ahead already moved past (PM rule 8).
      setTime(s, day, time.interval_days);
  }
  if (meter && r !== null) {
    // Keeps the due reading it had before the pause.
    const due = s.meter_due;
    if (due === null || due <= r) {
      if (s.plan.mode === "fixed" && !time && due !== null) {
        const next = stepAhead(due, meter.interval, r);
        s.meter_start = next.start;
        s.meter_due = next.next;
      } else setMeter(s, r, meter.interval);
    }
  }
  s.missed_while_off = false;
  evaluate(out, day);
}

function complete(out: PmStep, event: Extract<PmEvent, { type: "complete" }>) {
  advanceTo(out, event.day, event.reading);
  const s = out.state;
  const open = s.open;
  if (s.ended) throw new PmScheduleError("pm_ended");
  if (!open) throw new PmScheduleError("no_open_work_order");
  const day = s.day;

  // PM rule 1: every checkpoint not on a paused asset is done or skipped with a reason.
  const decided = new Map(
    (event.checkpoints ?? []).map((d) => [d.asset_id, d] as const),
  );
  const steps: {
    asset_id: string;
    paused: boolean;
    skipped: string | null;
    day?: number;
  }[] = [];
  for (const asset_id of open.checkpoints) {
    if (s.assets[asset_id] === "retired") continue;
    if (isPaused(s.assets[asset_id])) {
      steps.push({ asset_id, paused: true, skipped: null });
      continue;
    }
    const d = decided.get(asset_id);
    if (!d) throw new PmScheduleError("checkpoint_undecided");
    if (d.status === "skipped" && !d.reason?.trim())
      throw new PmScheduleError("reason_required");
    if (d.day !== undefined && !Number.isInteger(d.day))
      throw new PmScheduleError("not_whole_days");
    steps.push({
      asset_id,
      paused: false,
      skipped: d.status === "skipped" ? (d.reason?.trim() ?? "") : null,
      ...(d.day === undefined ? {} : { day: d.day }),
    });
  }

  const gov = governing(s, day);
  const outcome = score(s, gov, day);
  record(out, {
    cycle: open.cycle,
    due_day: open.due_day,
    due_reading: open.due_reading,
    governing: gov,
    outcome,
    cause: "work_order",
    reason: null,
    work_order: true,
    checkpoints: steps.map((cp) => ({
      asset_id: cp.asset_id,
      outcome: cp.paused
        ? "paused"
        : cp.skipped !== null
          ? "skipped"
          : cp.day === undefined
            ? outcome
            : score(s, gov, Math.min(day, Math.max(open.created_day, cp.day))),
    })),
  });
  s.open = null;
  s.last_completed_day = day;
  s.last_completed_reading = s.reading;
  s.needs_attention = false;
  advanceAfterCompletion(s, gov, day);
  evaluate(out, day);
}

function skip(
  out: PmStep,
  day: number,
  reason: string,
  because: "person" | "asset_not_in_service",
) {
  const why = reason.trim();
  if (!why) throw new PmScheduleError("reason_required");
  advanceTo(out, day);
  const s = out.state;
  if (s.ended) throw new PmScheduleError("pm_ended");
  const paused = because === "asset_not_in_service" && assetsPaused(s);
  const outcome: PmCycleOutcome = paused ? "paused" : "skipped";
  const cause: PmCycleCause = paused ? offCause(s, "paused") : "person";
  const open = s.open;
  if (open) {
    out.effects.push({
      type: "cancel_work_order",
      cycle: open.cycle,
      cause,
      reason: why,
    });
    s.open = null;
  }
  const gov = governing(s, s.day);
  record(out, {
    cycle: open ? open.cycle : s.cycle,
    due_day: open ? open.due_day : s.time_due,
    due_reading: open ? open.due_reading : s.meter_due,
    governing: gov,
    outcome,
    cause,
    reason: why,
    work_order: open !== null,
    checkpoints: routeOutcomes(s, outcome),
  });
  if (paused) s.missed_while_off = true;
  advanceAfterSkip(s, gov, s.day);
  evaluate(out, s.day);
}

/** Hum cancels the open work order and records its cycle as paused (PM rules 1, 9). */
function cancelAsPaused(
  out: PmStep,
  cause: PmCycleCause,
): PmOpenWorkOrder | null {
  const s = out.state;
  const open = s.open;
  if (!open) return null;
  out.effects.push({
    type: "cancel_work_order",
    cycle: open.cycle,
    cause,
    reason: null,
  });
  s.open = null;
  record(out, {
    cycle: open.cycle,
    due_day: open.due_day,
    due_reading: open.due_reading,
    governing: governing(s, s.day),
    outcome: "paused",
    cause,
    reason: null,
    work_order: true,
    checkpoints: routeOutcomes(s, "paused"),
  });
  return open;
}

function assetState(
  out: PmStep,
  day: number,
  assetId: string,
  next: PmAssetState,
) {
  advanceTo(out, day);
  const s = out.state;
  const was = s.assets[assetId];
  if (!was) throw new PmScheduleError("unknown_asset");
  if (was === "retired" && next !== "retired")
    throw new PmScheduleError("asset_retired");
  if (was === next || s.ended) {
    s.assets[assetId] = next;
    return;
  }
  const wasPaused = assetsPaused(s);
  const wasOff = wasPaused || s.switched_off;
  s.assets[assetId] = next;

  if (next === "retired") {
    if (liveAssets(s).length === 0) {
      // PMs end when the asset, or every asset on the route, is Retired.
      s.ended = true;
      cancelAsPaused(out, "asset_retired");
      return;
    }
    // A Retired asset drops off the route.
    if (s.open) {
      s.open.checkpoints = s.open.checkpoints.filter((id) => id !== assetId);
      if (assetsPaused(s)) cancelRouteAsPaused(out);
      else updateOpen(out);
    }
    return;
  }

  pausedChanged(out, day, wasPaused, wasOff);
}

/** The asset, or every asset on the route, became paused or stopped being so (PM rule 9). */
function pausedChanged(
  out: PmStep,
  day: number,
  wasPaused: boolean,
  wasOff: boolean,
) {
  const s = out.state;
  const nowPaused = assetsPaused(s);
  if (nowPaused && !wasPaused) {
    if (!wasOff) s.missed_while_off = false;
    if (s.open) {
      if (s.plan.kind === "route") {
        // Every asset on the route is paused: no route work order.
        cancelRouteAsPaused(out);
      } else {
        s.open.asset_paused = true;
        updateOpen(out);
      }
    }
    return;
  }
  if (!nowPaused && wasPaused) {
    if (s.switched_off) {
      if (s.open?.asset_paused) {
        s.open.asset_paused = false;
        updateOpen(out);
      }
      return;
    }
    resume(out, day);
  }
}

/**
 * A route's stops changed (PM rule 1): an edit with no work order open, or
 * the edit applied to the open one, whose checkpoints follow. Pausing and
 * resuming go the way an asset's state change takes them.
 */
function routeAssets(
  out: PmStep,
  day: number,
  assetIds: readonly string[],
  states: Record<string, PmAssetState>,
) {
  advanceTo(out, day);
  const s = out.state;
  if (s.plan.kind !== "route") throw new PmScheduleError("asset_pm_one_asset");
  if (s.ended) throw new PmScheduleError("pm_ended");
  const error = pmPlanError({ ...s.plan, asset_ids: [...assetIds] });
  if (error) throw new PmScheduleError(error);
  for (const id of assetIds) {
    const next = states[id];
    if (!next) throw new PmScheduleError("unknown_asset");
    if (s.assets[id] === "retired" && next !== "retired")
      throw new PmScheduleError("asset_retired");
  }
  const wasPaused = assetsPaused(s);
  const wasOff = wasPaused || s.switched_off;
  s.plan.asset_ids = [...assetIds];
  s.assets = Object.fromEntries(
    assetIds.map((id) => [id, states[id] as PmAssetState]),
  );
  if (liveAssets(s).length === 0) {
    s.ended = true;
    cancelAsPaused(out, "asset_retired");
    return;
  }
  if (s.open) {
    s.open.checkpoints = liveAssets(s);
    updateOpen(out);
  }
  pausedChanged(out, day, wasPaused, wasOff);
}

/**
 * Hum cancelled a route's work order because every asset on it is paused:
 * that cycle is recorded as paused, and the next due point is the first one
 * not yet recorded (fixed) or set on resume (floating).
 */
function cancelRouteAsPaused(out: PmStep) {
  const s = out.state;
  const open = cancelAsPaused(out, "route_paused");
  const time = s.plan.time;
  if (!open || !time) return;
  s.missed_while_off = true;
  s.cycle += 1;
  if (s.plan.mode === "fixed") {
    const next = open.next_grid ?? (s.time_due ?? s.day) + time.interval_days;
    setTime(s, next - time.interval_days, time.interval_days);
  } else {
    s.time_start = null;
    s.time_due = null;
  }
}

function switchOff(out: PmStep, day: number, reason: string) {
  if (!reason.trim()) throw new PmScheduleError("reason_required");
  advanceTo(out, day);
  const s = out.state;
  if (s.ended) throw new PmScheduleError("pm_ended");
  if (s.switched_off) throw new PmScheduleError("already_switched_off");
  if (!assetsPaused(s)) s.missed_while_off = false;
  // An open work order stays open; no new one is made while off.
  s.switched_off = true;
  s.switched_off_reason = reason.trim();
}

function switchOn(out: PmStep, day: number) {
  advanceTo(out, day);
  const s = out.state;
  if (s.ended) throw new PmScheduleError("pm_ended");
  if (!s.switched_off) throw new PmScheduleError("not_switched_off");
  s.switched_off = false;
  s.switched_off_reason = null;
  if (!assetsPaused(s)) resume(out, day);
}

function raiseNow(out: PmStep, day: number) {
  if (out.state.open) throw new PmScheduleError("work_order_open");
  advanceTo(out, day);
  const s = out.state;
  if (s.ended) throw new PmScheduleError("pm_ended");
  if (assetsPaused(s)) throw new PmScheduleError("pm_paused");
  if (s.switched_off) throw new PmScheduleError("pm_switched_off");
  if (!pmNeedsAttention(s, day))
    throw new PmScheduleError("not_overdue_for_completion");
  const raisedAtLeadPoint = s.open !== null;
  if (!raisedAtLeadPoint) createWorkOrder(out, day);
}

/** Every due point on the meter shifts by the difference, so what is left before each is unchanged. */
function meterShift(out: PmStep, delta: number) {
  const s = out.state;
  if (!s.plan.meter) throw new PmScheduleError("no_meter");
  if (!Number.isFinite(delta)) throw new PmScheduleError("not_a_number");
  const shift = (n: number | null) => (n === null ? null : n + delta);
  s.reading = shift(s.reading);
  s.meter_start = shift(s.meter_start);
  s.meter_due = shift(s.meter_due);
  s.last_completed_reading = shift(s.last_completed_reading);
  if (s.open) {
    s.open.due_reading = shift(s.open.due_reading);
    if (!s.plan.time) s.open.next_grid = shift(s.open.next_grid);
    updateOpen(out);
  }
  evaluate(out, s.day);
}

/**
 * PM rule 10, Confirmed late: a later confirmation corrects the start point
 * for the next cycle and does not re-score the finished one. An open work
 * order stays open and its due point is updated; Hum never cancels and
 * recreates it.
 */
function completionReadingConfirmed(out: PmStep, reading: number) {
  const s = out.state;
  const meter = s.plan.meter;
  if (!meter) throw new PmScheduleError("no_meter");
  if (!Number.isFinite(reading)) throw new PmScheduleError("not_a_number");
  if (s.ended) return;
  if (s.reading === null || reading > s.reading) s.reading = reading;
  // Only a start point taken from the completion reading is corrected; a
  // fixed meter that moved on by its interval keeps its grid.
  if (s.meter_from_reading) {
    let start = reading;
    // Never behind the last confirmed reading.
    while (start + meter.interval <= (s.reading ?? reading))
      start += meter.interval;
    setMeter(s, start, meter.interval);
    s.last_completed_reading = reading;
    if (s.open) {
      s.open.due_reading = s.meter_due;
      updateOpen(out);
    }
  }
  evaluate(out, s.day);
}
