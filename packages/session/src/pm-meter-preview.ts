import {
  type PmMeterForecast,
  type PmMeterInfo,
  type PmNoForecast,
  type PmTriggers,
  pmForecastFor,
  pmTriggers,
} from "./pm-meter.ts";
import { pmKeptStarts, pmPlanFrom } from "./pm-plan-edit.ts";
import { pmRowPlan } from "./pm-row-facts.ts";
import {
  type PmAssetState,
  type PmPlan,
  type PmState,
  type PmStep,
  type PmTrigger,
  pmDay,
  pmIsoDay,
  pmMeterWindow,
  startPm,
  stepPm,
} from "./pm-schedule.ts";
import type {
  PmDraftCheck,
  PmOpenOrder,
  PmRow,
  PmRowOpenOrder,
  PmTolerance,
} from "./pms.ts";
import { pmOnTimeWindow } from "./work-orders.ts";

/** A meter forecast, or `behind`: the entered first due reading is already reached. */
export type PmPreviewForecast = PmMeterForecast | { kind: "behind" };

/**
 * What the note under the due points says (DESIGN.md, Schedule preview and
 * Next due): the likely first trigger, or why none is named. `forecast` is
 * a meter-only PM with a forecast date.
 */
export type PmOutlook =
  | { kind: "likely_first"; trigger: PmTrigger }
  | { kind: "same_day" }
  | { kind: "zero_use" }
  | { kind: "no_forecast"; reason: PmNoForecast }
  | { kind: "forecast" }
  | { kind: "behind" };

export function pmOutlook(facts: {
  time: boolean;
  forecast: PmPreviewForecast | null;
  likely_first: PmTrigger | null;
  same_day: boolean;
}): PmOutlook | null {
  const { forecast } = facts;
  if (!forecast) return null;
  if (forecast.kind === "behind") return { kind: "behind" };
  if (forecast.kind === "zero_use") return { kind: "zero_use" };
  if (forecast.kind === "no_forecast")
    return { kind: "no_forecast", reason: forecast.reason };
  if (!facts.time) return { kind: "forecast" };
  if (facts.same_day) return { kind: "same_day" };
  return facts.likely_first
    ? { kind: "likely_first", trigger: facts.likely_first }
    : null;
}

/** Why a meter or combined draft has no preview yet; its fields are kept. */
export type PmPreviewWait = "choose_meter" | "needs_start" | "invalid";

export function pmPreviewWait(check: PmDraftCheck): PmPreviewWait {
  const meter = check.meterProblems;
  if (meter.meter_id) return "choose_meter";
  const others =
    Object.keys(check.problems).length +
    Object.keys(meter).length -
    (meter.start_reading === "blank" ? 1 : 0);
  return meter.start_reading === "blank" && others === 0
    ? "needs_start"
    : "invalid";
}

export interface PmDuePoint {
  due_on: string | null;
  due_reading: number | null;
}

export interface PmTriggerPreview {
  kind: "triggers";
  /** The first cycle as entered, per trigger. */
  time: {
    due_on: string;
    order_on: string;
    on_time_from: string;
    on_time_through: string;
  } | null;
  meter: {
    due: number;
    order_at: number;
    on_time_from: number;
    on_time_through: number;
    forecast: PmPreviewForecast;
  };
  following:
    | { kind: "reading"; due: number }
    | { kind: "after_completion" }
    /** Fixed combined: the trigger that governs moves on, the other restarts. */
    | { kind: "set_when_cycle_ends" };
  outlook: PmOutlook | null;
  /**
   * `Current next due`: the scheduler's points now, when they differ from
   * the first cycle. `floor` names the trigger PM rule 3 moved (null on an
   * unchanged edit).
   */
  current:
    | { kind: "points"; floor: PmTrigger | "both" | null; triggers: PmTriggers }
    | { kind: "after_completion" }
    | {
        kind: "after_open_order";
        due_on: string | null;
        due_reading: number | null;
      }
    | null;
  /**
   * The due point of the work order saving opens at once. `current` is then
   * the cycle after it.
   */
  opens_order: PmDuePoint | null;
  tolerance: PmTolerance;
}

const tidy = (n: number) => Math.round(n * 1e9) / 1e9;

/**
 * The meter or combined setup preview, from the engine (`startPm`,
 * `stepPm`). The first cycle counts from the start date and reading as
 * entered; `current` follows the rules of the time preview in `pmPreview`.
 */
export function pmTriggerPreview(
  plan: PmPlan,
  at: {
    today: string;
    siteShare: number;
    source: "site" | "pm";
    changed: boolean;
    /** The draft reads the meter the PM is saved with. */
    same_meter: boolean;
    meter?: PmMeterInfo | null;
    assetState?: PmAssetState;
    current?: PmRow;
    open?: PmOpenOrder | PmRowOpenOrder | null;
    lastDue?: string | null;
  },
): PmTriggerPreview {
  const meterPlan = plan.meter;
  if (!meterPlan) throw new Error("pmTriggerPreview needs a meter trigger");
  const asset = plan.asset_ids[0] as string;
  const today = pmDay(at.today);
  const last = at.meter?.last_confirmed?.value ?? null;
  const begun = startPm(plan, {
    day: plan.time?.start_day ?? today,
    reading: meterPlan.start_reading,
    assets: { [asset]: "in_service" },
  }).state;
  const meterDue = begun.meter_due as number;
  const meterWindow = pmMeterWindow(meterPlan);
  const forecast: PmPreviewForecast =
    last !== null && meterDue <= last
      ? { kind: "behind" }
      : at.meter
        ? pmForecastFor(meterDue, at.meter, today)
        : { kind: "no_forecast", reason: "no_readings" };
  let time: PmTriggerPreview["time"] = null;
  if (plan.time && begun.time_due !== null) {
    const window = pmOnTimeWindow(
      pmIsoDay(begun.time_due),
      plan.time.tolerance_share * plan.time.interval_days,
    );
    time = {
      due_on: pmIsoDay(begun.time_due),
      order_on: pmIsoDay(begun.time_due - plan.time.lead_days),
      on_time_from: window.from,
      on_time_through: window.through,
    };
  }
  let likely: PmTrigger | null = null;
  let sameDay = false;
  if (time && forecast.kind === "date") {
    if (forecast.on === time.due_on) sameDay = true;
    else likely = forecast.on < time.due_on ? "meter" : "time";
  }
  return {
    kind: "triggers",
    time,
    meter: {
      due: tidy(meterDue),
      order_at: tidy(meterDue - meterPlan.lead_share * meterPlan.interval),
      on_time_from: tidy(meterDue - meterWindow),
      on_time_through: tidy(meterDue + meterWindow),
      forecast,
    },
    following: following(plan, begun),
    outlook: pmOutlook({
      time: time !== null,
      forecast,
      likely_first: likely,
      same_day: sameDay,
    }),
    current: current(plan, begun, at),
    opens_order:
      !at.changed || at.current?.switched_off || openPoint(at)
        ? null
        : pmOpenedBy(pmSaveStep(plan, at).step),
    tolerance: {
      share: meterPlan.tolerance_share,
      source: at.source,
      days: plan.time ? plan.time.tolerance_share * plan.time.interval_days : 0,
      reading: tidy(meterWindow),
    },
  };
}

function following(
  plan: PmPlan,
  begun: PmState,
): PmTriggerPreview["following"] {
  if (plan.mode === "floating") return { kind: "after_completion" };
  if (plan.time) return { kind: "set_when_cycle_ends" };
  const reached = stepPm(begun, {
    type: "advance",
    day: begun.day,
    reading: begun.meter_due as number,
  }).state.open?.next_grid;
  return reached == null
    ? { kind: "after_completion" }
    : { kind: "reading", due: tidy(reached) };
}

/** The due point of the order open on the PM being edited, or null. */
function openPoint(
  at: Pick<Parameters<typeof pmTriggerPreview>[1], "current" | "open">,
): PmDuePoint | null {
  if (!at.current) return null;
  const due_on = at.open?.due_on ?? at.current.open_due_on ?? null;
  const due_reading =
    (at.open && "due_reading" in at.open ? at.open.due_reading : null) ??
    at.current.open_due_reading ??
    null;
  return due_on || due_reading !== null ? { due_on, due_reading } : null;
}

function current(
  plan: PmPlan,
  begun: PmState,
  at: Parameters<typeof pmTriggerPreview>[1],
): PmTriggerPreview["current"] {
  const saved = at.current;
  if (saved?.switched_off) return null;
  const today = pmDay(at.today);
  const differs = (t: PmTriggers) =>
    (t.time !== null && t.time.due_on !== pmIsoDay(begun.time_due ?? 0)) ||
    (t.meter !== null && t.meter.due !== begun.meter_due);
  if (saved && !at.changed) {
    const t = saved.triggers;
    if (t && (t.time || t.meter))
      return differs(t) ? { kind: "points", floor: null, triggers: t } : null;
    return saved.mode === "floating" &&
      (saved.open_due_on || saved.open_due_reading != null)
      ? { kind: "after_completion" }
      : null;
  }
  const open = openPoint(at);
  if (open) return { kind: "after_open_order", ...open };
  const { step: now, kept } = pmSaveStep(plan, at);
  const timeMoved = now.state.time_due !== begun.time_due;
  const meterMoved = now.state.meter_due !== begun.meter_due;
  if (!timeMoved && !meterMoved) return null;
  const time = timeMoved && !kept.time;
  const meter = meterMoved && !kept.meter;
  return {
    kind: "points",
    floor: time && meter ? "both" : time ? "time" : meter ? "meter" : null,
    triggers: pmTriggers(now.state, at.meter ?? null, today),
  };
}

/**
 * The schedule a save would start now, as the server works it out
 * (`startPmSchedule`, `editPmSchedule`). A row has no running start point,
 * but a cycle always runs one interval, so its next due point gives it.
 */
export function pmSaveStep(
  plan: PmPlan,
  at: {
    today: string;
    siteShare: number;
    same_meter: boolean;
    meter?: PmMeterInfo | null;
    assetState?: PmAssetState;
    current?: PmRow;
    lastDue?: string | null;
  },
): { step: PmStep; kept: { time: boolean; meter: boolean } } {
  const saved = at.current;
  const kept = saved
    ? pmKeptStarts(pmRowPlan(saved, at.siteShare), plan, at.same_meter)
    : { time: false, meter: false };
  const start = {
    time:
      kept.time && saved?.next_due_on && saved.interval_days !== null
        ? pmDay(saved.next_due_on) - saved.interval_days
        : null,
    meter:
      kept.meter &&
      saved?.next_due_reading != null &&
      saved.meter_interval != null
        ? tidy(saved.next_due_reading - saved.meter_interval)
        : null,
  };
  const asset = plan.asset_ids[0] as string;
  return {
    kept,
    step: startPm(pmPlanFrom(plan, start), {
      day: Math.max(pmDay(at.today), at.lastDue ? pmDay(at.lastDue) + 1 : 0),
      reading: at.meter?.last_confirmed?.value ?? null,
      assets: { [asset]: at.assetState ?? "in_service" },
    }),
  };
}

/** The due point of the work order this step opens, or null. */
export function pmOpenedBy(step: PmStep): PmDuePoint | null {
  const made = step.effects.find((e) => e.type === "create_work_order");
  if (made?.type !== "create_work_order") return null;
  const { due_day, due_reading } = made.work_order;
  return {
    due_on: due_day === null ? null : pmIsoDay(due_day),
    due_reading: due_reading === null ? null : tidy(due_reading),
  };
}
