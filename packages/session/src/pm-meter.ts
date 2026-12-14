import {
  comparisonPoint,
  type ForecastPoint,
  meterForecast,
  type NoForecast,
} from "./meter-forecast.ts";
import {
  type PmCycleRecord,
  type PmEffect,
  type PmEvent,
  type PmState,
  type PmStep,
  type PmTrigger,
  pmIsoDay,
  pmNextDue,
  stepPm,
} from "./pm-schedule.ts";

export interface PmMeterHistory<P extends ForecastPoint = ForecastPoint> {
  confirmed: readonly P[];
  rollover_adjustment: number;
}

/**
 * The confirmed reading in force at `at`, on today's dial: a rollover or
 * replacement since then shifts it as it shifts every due point. Null
 * before the first confirmed reading.
 */
export function pmReadingAt(
  history: PmMeterHistory,
  at: string | Date,
): number | null {
  const point = comparisonPoint(history.confirmed, at);
  return point
    ? point.value + history.rollover_adjustment - point.adjustment
    : null;
}

const differs = (a: number, b: number) =>
  Math.abs(a - b) > 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

/**
 * Brings a meter PM up to date with its meter's history (PM rule 10): a new
 * rollover or replacement shifts every due point, a changed reading at the
 * last completion corrects the next start point, and the schedule advances
 * to the last confirmed reading and `day`. `applied` is the adjustment the
 * state already carries; the result gives the one it carries after. Sent
 * twice with the same history, the second changes nothing.
 */
export function settlePmMeter(
  state: PmState,
  facts: {
    applied: number;
    completed_at: string | Date | null;
    day: number;
    history: PmMeterHistory;
  },
): PmStep & { adjustment: number } {
  const records: PmCycleRecord[] = [];
  const effects: PmEffect[] = [];
  let current = state;
  const apply = (event: PmEvent) => {
    const step = stepPm(current, event);
    current = step.state;
    records.push(...step.records);
    effects.push(...step.effects);
  };
  const { history } = facts;
  if (!state.plan.meter || state.ended)
    return { state, records, effects, adjustment: facts.applied };
  const delta = history.rollover_adjustment - facts.applied;
  if (differs(delta, 0)) apply({ type: "meter_shift", delta });
  const last = history.confirmed.at(-1);
  const day = Math.max(facts.day, current.day);
  const reading = facts.completed_at
    ? pmReadingAt(history, facts.completed_at)
    : null;
  if (
    reading !== null &&
    last &&
    current.last_completed_reading !== null &&
    differs(reading, current.last_completed_reading)
  )
    apply({
      type: "completion_reading_confirmed",
      reading,
      current: last.value,
      day,
    });
  // With every confirmed reading voided, the PM stands as one with none yet.
  apply({
    type: "advance",
    day,
    reading: last ? last.value : state.plan.meter.start_reading,
  });
  return {
    state: current,
    records,
    effects,
    adjustment: history.rollover_adjustment,
  };
}

export interface PmMeterSide {
  meter_id: string | null;
  meter_adjustment: number;
  schedule: PmState | null;
}

/**
 * What a settle did that the PM page notes (DESIGN.md, Meter states):
 * - `meter_reset`: a rollover or replacement moved every due point;
 * - `due_point_updated`: the open order's due reading moved;
 * - `start_corrected`: with no order open, a changed completion reading
 *   moved the next due reading.
 */
export type PmMeterChange =
  | { kind: "meter_reset" }
  | { kind: "due_point_updated"; cycle: number; from: number; to: number }
  | { kind: "start_corrected"; reading: number };

/**
 * The PM page's note for the latest meter change (DESIGN.md, Meter states),
 * in the REST detail's `meter_note`:
 * - `meter_reset`: `Meter replaced on 3 Dec`, the due point now and the use
 *   left to it;
 * - `due_point_updated`: the open order, its due reading before and after,
 *   and when the reading that moved it was confirmed;
 * - `start_corrected`: the order whose completion reading was confirmed,
 *   with its outcome, the reading, when, and the next due reading.
 */
export type PmMeterNote =
  | {
      kind: "meter_reset";
      reset: "rollover" | "replacement";
      on: string;
      due_reading: number;
      use_left: number;
    }
  | {
      kind: "due_point_updated";
      work_order: { id: string; code: string };
      from: number;
      to: number;
      confirmed_at: string;
    }
  | {
      kind: "start_corrected";
      work_order: { id: string; code: string; outcome: string } | null;
      reading: number;
      confirmed_at: string;
      next_due_reading: number | null;
    };

/**
 * The note a stored change of a meter PM makes, from its row before and
 * after the settle, or null when the change ended or opened a cycle, or
 * moved nothing the page names.
 */
export function pmMeterChange(
  before: PmMeterSide,
  after: PmMeterSide,
): PmMeterChange | null {
  const was = before.schedule;
  const now = after.schedule;
  if (!was || !now?.plan.meter || before.meter_id !== after.meter_id)
    return null;
  if (differs(before.meter_adjustment, after.meter_adjustment))
    return { kind: "meter_reset" };
  if (
    was.cycle !== now.cycle ||
    was.last_completed_day !== now.last_completed_day
  )
    return null;
  const from = was.open?.due_reading ?? null;
  const to = now.open?.due_reading ?? null;
  if (now.open) {
    if (was.open?.cycle !== now.open.cycle || from === null || to === null)
      return null;
    return differs(from, to)
      ? { kind: "due_point_updated", cycle: now.open.cycle, from, to }
      : null;
  }
  const reading = now.last_completed_reading;
  if (
    was.open ||
    reading === null ||
    was.last_completed_reading === null ||
    !differs(reading, was.last_completed_reading) ||
    was.meter_due === now.meter_due
  )
    return null;
  return { kind: "start_corrected", reading };
}

export type PmNoForecast = NoForecast | "no_readings" | "no_confirmed";

export type PmMeterForecast =
  /** About this day, from the average use a day. */
  | { kind: "date"; on: string; average: number }
  /** The confirmed readings show no use in the last 30 days: a rate, no date. */
  | { kind: "zero_use"; average: number }
  | { kind: "no_forecast"; reason: PmNoForecast };

export interface PmMeterInfo {
  id: string;
  name: string;
  unit: string;
  kind: "hours" | "counter";
  last_confirmed: { value: number; at: string } | null;
  average_per_day: number | null;
  no_forecast: PmNoForecast | null;
  readings_to_check: number;
}

export interface PmTimeFacts {
  start_on: string;
  due_on: string;
  /** The work order is made on this day (PM rule 4). */
  lead_on: string;
  interval_days: number;
  used_days: number;
  window_days: number;
}

export interface PmMeterFacts {
  start: number;
  due: number;
  /** The work order is made at a confirmed reading of this (PM rule 4). */
  lead: number;
  interval: number;
  /** Use since the cycle's start, from the last confirmed reading; null without one. */
  used: number | null;
  window: number;
  forecast: PmMeterForecast;
}

/**
 * Each trigger's next due point, as the PM page and register draw it. A
 * combined fixed PM with its order open has the next time-grid date and no
 * meter point (PM rule 5); a floating one with its order open has neither.
 */
export interface PmTriggers {
  time: PmTimeFacts | null;
  meter: PmMeterFacts | null;
  /** Combined PMs: the trigger whose projected due date is earlier. Null with no forecast date, or the same day. */
  likely_first: PmTrigger | null;
  same_day: boolean;
}

export interface PmOpensAt {
  reading: number | null;
  on: string | null;
}

/** The no-forecast reason for a meter: no entries, no confirmed reading (#1016), or the #517 reason. */
export function pmNoForecast(meter: {
  has_readings: boolean;
  last_confirmed: unknown | null;
  no_forecast: NoForecast | null;
}): PmNoForecast | null {
  if (!meter.has_readings) return "no_readings";
  if (meter.last_confirmed === null) return "no_confirmed";
  return meter.no_forecast;
}

/**
 * The projected day a due reading falls due, from today at the average use
 * a day (DESIGN.md: 120 hr left at 11.3 hr a day is about 11 days). A due
 * reading already reached is due today.
 */
export function pmForecastFor(
  due: number,
  meter: Pick<
    PmMeterInfo,
    "last_confirmed" | "average_per_day" | "no_forecast"
  >,
  today: number,
): PmMeterForecast {
  const last = meter.last_confirmed;
  const average = meter.average_per_day;
  if (!last || average === null)
    return {
      kind: "no_forecast",
      reason: meter.no_forecast ?? (last ? "few_readings" : "no_confirmed"),
    };
  const left = due - last.value;
  if (left <= 0) return { kind: "date", on: pmIsoDay(today), average };
  if (average <= 0) return { kind: "zero_use", average };
  return {
    kind: "date",
    on: pmIsoDay(today + Math.max(0, Math.round(left / average))),
    average,
  };
}

export function pmMeterFacts<P extends ForecastPoint & { at: string | Date }>(
  confirmed: readonly P[],
  at: string | Date,
) {
  const last = confirmed.at(-1);
  const forecast = meterForecast(confirmed, at);
  return {
    last_confirmed: last
      ? { value: last.value, at: new Date(last.at).toISOString() }
      : null,
    average_per_day: forecast.average,
    no_forecast: forecast.none,
  };
}

export function pmTriggers(
  state: PmState,
  meter: PmMeterInfo | null,
  today: number,
): PmTriggers {
  return pmTriggersAt(pmNextDue(state), state.plan, meter, today);
}

/** The facts for known next due points. */
export function pmTriggersAt(
  next: ReturnType<typeof pmNextDue>,
  { time, meter: plan }: Pick<PmState["plan"], "time" | "meter">,
  meter: PmMeterInfo | null,
  today: number,
): PmTriggers {
  const timeFacts: PmTimeFacts | null =
    next.time && time
      ? {
          start_on: pmIsoDay(next.time.start),
          due_on: pmIsoDay(next.time.due),
          lead_on: pmIsoDay(next.time.lead),
          interval_days: time.interval_days,
          used_days: Math.max(0, today - next.time.start),
          window_days: time.tolerance_share * time.interval_days,
        }
      : null;
  const last = meter?.last_confirmed?.value ?? null;
  const meterFacts: PmMeterFacts | null =
    next.meter && plan
      ? {
          start: next.meter.start,
          due: next.meter.due,
          lead: next.meter.lead,
          interval: plan.interval,
          used: last === null ? null : Math.max(0, last - next.meter.start),
          window: plan.tolerance_share * plan.interval,
          forecast: meter
            ? pmForecastFor(next.meter.due, meter, today)
            : { kind: "no_forecast", reason: "no_readings" },
        }
      : null;
  let likely: PmTrigger | null = null;
  let sameDay = false;
  if (timeFacts && meterFacts?.forecast.kind === "date") {
    const forecastOn = meterFacts.forecast.on;
    if (forecastOn === timeFacts.due_on) sameDay = true;
    else likely = forecastOn < timeFacts.due_on ? "meter" : "time";
  }
  return {
    time: timeFacts,
    meter: meterFacts,
    likely_first: likely,
    same_day: sameDay,
  };
}

/** The lead points a PM's next work order opens at, or null when the page names none (DESIGN.md #622). */
export function pmOpensAt(
  state: PmState,
  shown: "on" | "paused" | "switched_off" | "ended",
): PmOpensAt | null {
  if (shown !== "on" || !state.plan.meter || state.open || state.ended)
    return null;
  const next = pmNextDue(state);
  if (!next.meter && !next.time) return null;
  return {
    reading: next.meter?.lead ?? null,
    on: next.time ? pmIsoDay(next.time.lead) : null,
  };
}

export interface PmDueSortable {
  id: string;
  title: string;
  due_on: string | null;
  forecast_on?: string | null;
}

export function pmSortDay(row: PmDueSortable): string | null {
  const a = row.due_on;
  const b = row.forecast_on ?? null;
  if (a === null) return b;
  if (b === null || a <= b) return a;
  return b;
}

/**
 * The register order within an asset (DESIGN.md, PM register): dated rows
 * first by their earliest date, undated rows after, then title and id.
 */
export function pmDueOrder(a: PmDueSortable, b: PmDueSortable): number {
  const da = pmSortDay(a);
  const db = pmSortDay(b);
  if (da !== db) {
    if (da === null) return 1;
    if (db === null) return -1;
    return da < db ? -1 : 1;
  }
  return a.title.localeCompare(b.title) || a.id.localeCompare(b.id);
}
