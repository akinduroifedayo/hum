import { isObject } from "./parse.ts";
import type {
  PmMeterFacts,
  PmMeterForecast,
  PmMeterInfo,
  PmMeterNote,
  PmNoForecast,
  PmOpensAt,
  PmTimeFacts,
  PmTriggers,
} from "./pm-meter.ts";
import type { PmCycleOutcome } from "./pm-schedule.ts";
import { isDay } from "./schedule.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NO_FORECAST: readonly PmNoForecast[] = [
  "few_readings",
  "short_span",
  "no_readings",
  "no_confirmed",
];
const OUTCOMES: Record<PmCycleOutcome, true> = {
  on_time: true,
  early: true,
  late: true,
  overdue: true,
  skipped: true,
  paused: true,
  switched_off: true,
};

const num = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v);
const numOrNull = (v: unknown): v is number | null => v === null || num(v);
const day = (v: unknown): v is string => typeof v === "string" && isDay(v);
const dayOrNull = (v: unknown): v is string | null => v === null || day(v);
const instant = (v: unknown): v is string =>
  typeof v === "string" &&
  /^\d{4}-\d{2}-\d{2}T/.test(v) &&
  !Number.isNaN(Date.parse(v));
const uuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
const isNoForecast = (v: unknown): v is PmNoForecast =>
  (NO_FORECAST as readonly unknown[]).includes(v);

function readForecast(v: unknown): PmMeterForecast | null {
  if (!isObject(v)) return null;
  if (v.kind === "date" && day(v.on) && num(v.average))
    return { kind: "date", on: v.on, average: v.average };
  if (v.kind === "zero_use" && num(v.average))
    return { kind: "zero_use", average: v.average };
  if (v.kind === "no_forecast" && isNoForecast(v.reason))
    return { kind: "no_forecast", reason: v.reason };
  return null;
}

function readTimeFacts(v: unknown): PmTimeFacts | null {
  if (
    !isObject(v) ||
    !day(v.start_on) ||
    !day(v.due_on) ||
    !day(v.lead_on) ||
    !num(v.interval_days) ||
    !num(v.used_days) ||
    !num(v.window_days)
  )
    return null;
  return {
    start_on: v.start_on,
    due_on: v.due_on,
    lead_on: v.lead_on,
    interval_days: v.interval_days,
    used_days: v.used_days,
    window_days: v.window_days,
  };
}

function readMeterFacts(v: unknown): PmMeterFacts | null {
  if (!isObject(v)) return null;
  const forecast = readForecast(v.forecast);
  if (
    !forecast ||
    !num(v.start) ||
    !num(v.due) ||
    !num(v.lead) ||
    !num(v.interval) ||
    !numOrNull(v.used) ||
    !num(v.window)
  )
    return null;
  return {
    start: v.start,
    due: v.due,
    lead: v.lead,
    interval: v.interval,
    used: v.used,
    window: v.window,
    forecast,
  };
}

function readTriggers(v: unknown): PmTriggers | null {
  if (!isObject(v)) return null;
  const time = v.time === null ? null : readTimeFacts(v.time);
  const meter = v.meter === null ? null : readMeterFacts(v.meter);
  if (
    (v.time !== null && !time) ||
    (v.meter !== null && !meter) ||
    (v.likely_first !== null &&
      v.likely_first !== "time" &&
      v.likely_first !== "meter") ||
    typeof v.same_day !== "boolean"
  )
    return null;
  return { time, meter, likely_first: v.likely_first, same_day: v.same_day };
}

function readMeterInfo(v: unknown): PmMeterInfo | null {
  if (
    !isObject(v) ||
    !uuid(v.id) ||
    typeof v.name !== "string" ||
    typeof v.unit !== "string" ||
    (v.kind !== "hours" && v.kind !== "counter") ||
    !numOrNull(v.average_per_day) ||
    (v.no_forecast !== null && !isNoForecast(v.no_forecast)) ||
    !Number.isInteger(v.readings_to_check)
  )
    return null;
  const last = v.last_confirmed;
  if (last !== null && !(isObject(last) && num(last.value) && instant(last.at)))
    return null;
  return {
    id: v.id.toLowerCase(),
    name: v.name,
    unit: v.unit,
    kind: v.kind,
    last_confirmed: last
      ? { value: last.value as number, at: last.at as string }
      : null,
    average_per_day: v.average_per_day,
    no_forecast: v.no_forecast,
    readings_to_check: v.readings_to_check as number,
  };
}

function readOpensAt(v: unknown): PmOpensAt | null {
  return isObject(v) && numOrNull(v.reading) && dayOrNull(v.on)
    ? { reading: v.reading, on: v.on }
    : null;
}

/**
 * The #519 facts on a PM row, kept only when well formed. `opens_at` and
 * `open_due_reading` are null when sent malformed; the others are left out.
 */
export function readPmMeterFields(row: Record<string, unknown>): {
  meter?: PmMeterInfo | null;
  triggers?: PmTriggers | null;
  opens_at?: PmOpensAt | null;
  open_due_reading?: number | null;
} {
  const out: ReturnType<typeof readPmMeterFields> = {};
  if (row.meter === null) out.meter = null;
  else {
    const meter = readMeterInfo(row.meter);
    if (meter) out.meter = meter;
  }
  if (row.triggers === null) out.triggers = null;
  else {
    const triggers = readTriggers(row.triggers);
    if (triggers) out.triggers = triggers;
  }
  if ("opens_at" in row) out.opens_at = readOpensAt(row.opens_at);
  if ("open_due_reading" in row)
    out.open_due_reading = num(row.open_due_reading)
      ? row.open_due_reading
      : null;
  return out;
}

/** The PM detail's `meter_note`, or null when absent or malformed. */
export function readPmMeterNote(v: unknown): PmMeterNote | null {
  if (!isObject(v)) return null;
  switch (v.kind) {
    case "meter_reset":
      return (v.reset === "rollover" || v.reset === "replacement") &&
        instant(v.on) &&
        num(v.due_reading) &&
        num(v.use_left)
        ? {
            kind: "meter_reset",
            reset: v.reset,
            on: v.on,
            due_reading: v.due_reading,
            use_left: v.use_left,
          }
        : null;
    case "due_point_updated": {
      const order = v.work_order;
      return isObject(order) &&
        uuid(order.id) &&
        typeof order.code === "string" &&
        num(v.from) &&
        num(v.to) &&
        instant(v.confirmed_at)
        ? {
            kind: "due_point_updated",
            work_order: { id: order.id.toLowerCase(), code: order.code },
            from: v.from,
            to: v.to,
            confirmed_at: v.confirmed_at,
          }
        : null;
    }
    case "start_corrected": {
      const order = v.work_order;
      const work_order =
        order === null
          ? null
          : isObject(order) &&
              uuid(order.id) &&
              typeof order.code === "string" &&
              typeof order.outcome === "string" &&
              Object.hasOwn(OUTCOMES, order.outcome)
            ? {
                id: order.id.toLowerCase(),
                code: order.code,
                outcome: order.outcome,
              }
            : undefined;
      return work_order !== undefined &&
        num(v.reading) &&
        instant(v.confirmed_at) &&
        numOrNull(v.next_due_reading)
        ? {
            kind: "start_corrected",
            work_order,
            reading: v.reading,
            confirmed_at: v.confirmed_at,
            next_due_reading: v.next_due_reading,
          }
        : null;
    }
    default:
      return null;
  }
}
