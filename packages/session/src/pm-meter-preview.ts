import {
  type PmMeterForecast,
  type PmMeterInfo,
  type PmNoForecast,
  type PmTriggers,
  pmForecastFor,
  pmTriggers,
} from "./pm-meter.ts";
import {
  type PmAssetState,
  type PmPlan,
  type PmState,
  type PmTrigger,
  pmDay,
  pmIsoDay,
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
    source: "site" | "pm";
    changed: boolean;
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
  const meterWindow = meterPlan.tolerance_share * meterPlan.interval;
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
  const openOn = at.open?.due_on ?? saved?.open_due_on ?? null;
  const openReading =
    (at.open && "due_reading" in at.open ? at.open.due_reading : null) ??
    saved?.open_due_reading ??
    null;
  if (saved && (openOn || openReading !== null))
    return {
      kind: "after_open_order",
      due_on: openOn,
      due_reading: openReading,
    };
  const asset = plan.asset_ids[0] as string;
  const now = startPm(plan, {
    day: Math.max(today, at.lastDue ? pmDay(at.lastDue) + 1 : 0),
    reading: at.meter?.last_confirmed?.value ?? plan.meter?.start_reading,
    assets: { [asset]: at.assetState ?? "in_service" },
  }).state;
  const timeMoved = now.time_due !== begun.time_due;
  const meterMoved = now.meter_due !== begun.meter_due;
  if (!timeMoved && !meterMoved) return null;
  return {
    kind: "points",
    floor: timeMoved && meterMoved ? "both" : timeMoved ? "time" : "meter",
    triggers: pmTriggers(now, at.meter ?? null, today),
  };
}
