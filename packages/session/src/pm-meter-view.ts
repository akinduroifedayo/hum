import { elapsedDays, forecastWindow } from "./meters.ts";
import type { PmMeterForecast, PmNoForecast } from "./pm-meter.ts";
import { type PmOutlook, pmOutlook } from "./pm-meter-preview.ts";
import type { PmRow, PmShownState } from "./pms.ts";

export type PmDueRow =
  | {
      kind: "time";
      due_on: string;
      start_on: string;
      interval: number;
      used: number;
      /** Days from the cycle's start to the lead tick. */
      lead_after: number;
      /** Null while the PM makes no work orders. */
      order_on: string | null;
      likely_first: boolean;
      /** The meter has no forecast date, so this is the only date Hum can give yet. */
      only_date: boolean;
    }
  | {
      kind: "meter";
      due: number;
      start: number;
      interval: number;
      /** Null before a confirmed reading: no bar progress. */
      used: number | null;
      lead_after: number;
      order_at: number | null;
      likely_first: boolean;
      forecast:
        | Exclude<PmMeterForecast, { kind: "no_forecast" }>
        | {
            kind: "no_forecast";
            reason: PmNoForecast;
            /** The last confirmed reading, when it is older than the forecast window. */
            stale: { value: number; at: string; days_ago: number } | null;
          };
      meter: { name: string; unit: string; kind: "hours" | "counter" };
    }
  /** A fixed combined PM with its order open: the meter point is set when the cycle ends. */
  | { kind: "meter_later" };

export interface PmDueView {
  next: "points" | "after_completion" | "none";
  /** Ordered by projected due date; time leads with no meter date. */
  rows: PmDueRow[];
  outlook: PmOutlook | { kind: "open_time_only" } | null;
  /** The server's `opens_at`, only while the PM is On. */
  opens_at: { reading: number | null; on: string | null } | null;
  readings_to_check: number;
  state: PmShownState;
  /** `held`: the next lead point is reached, and the open order holds the next one back. */
  open_order: {
    due_on: string | null;
    due_reading: number | null;
    held: boolean;
  } | null;
}

const tidy = (n: number) => Math.round(n * 1e9) / 1e9;
const DAY = 86_400_000;

/**
 * The `Next due` rows on the PM page, the register's due cell and a phone
 * list row (DESIGN.md, Next due on the PM page, PM register, Meter states),
 * from the server's `triggers`, `meter`, `opens_at` and open due points.
 */
export function pmDueView(
  pm: PmRow,
  now: string,
  /** The site's calendar day. */
  today: string,
): PmDueView {
  const state = pm.state ?? (pm.switched_off ? "switched_off" : "on");
  const on = state === "on";
  const t = pm.triggers ?? null;
  const info = pm.meter ?? null;
  const last = info?.last_confirmed ?? null;
  const openOn = pm.open_due_on ?? null;
  const openReading = pm.open_due_reading ?? null;
  const open = openOn !== null || openReading !== null;
  const meterForecast = t?.meter?.forecast ?? null;
  const rows: PmDueRow[] = [];
  if (state !== "ended" && t?.time)
    rows.push({
      kind: "time",
      due_on: t.time.due_on,
      start_on: t.time.start_on,
      interval: t.time.interval_days,
      used: t.time.used_days,
      lead_after: Math.round(
        (Date.parse(t.time.lead_on) - Date.parse(t.time.start_on)) / DAY,
      ),
      order_on: on ? t.time.lead_on : null,
      likely_first: t.likely_first === "time",
      only_date: meterForecast !== null && meterForecast.kind !== "date",
    });
  if (state !== "ended" && t?.meter && info) {
    const m = t.meter;
    const f = m.forecast;
    const stale =
      f.kind === "no_forecast" &&
      f.reason === "few_readings" &&
      last &&
      elapsedDays(last.at, now) * DAY > forecastWindow
        ? {
            value: last.value,
            at: last.at,
            days_ago: Math.floor(elapsedDays(last.at, now)),
          }
        : null;
    const meterRow: PmDueRow = {
      kind: "meter",
      due: m.due,
      start: m.start,
      interval: m.interval,
      used: m.used,
      lead_after: tidy(m.lead - m.start),
      order_at: on ? m.lead : null,
      likely_first: t.likely_first === "meter",
      forecast: f.kind === "no_forecast" ? { ...f, stale } : f,
      meter: { name: info.name, unit: info.unit, kind: info.kind },
    };
    if (t.likely_first === "meter") rows.unshift(meterRow);
    else rows.push(meterRow);
  }
  const meterLater =
    state !== "ended" &&
    pm.mode === "fixed" &&
    open &&
    !!pm.meter_id &&
    !!t?.time &&
    !t.meter;
  if (meterLater) rows.push({ kind: "meter_later" });
  const held =
    open &&
    ((t?.meter && last !== null && last.value >= t.meter.lead) ||
      (t?.time && today >= t.time.lead_on));
  return {
    next:
      rows.length > 0
        ? "points"
        : state !== "ended" && pm.mode === "floating" && open
          ? "after_completion"
          : "none",
    rows,
    outlook: meterLater
      ? { kind: "open_time_only" }
      : state === "ended" || !t
        ? null
        : pmOutlook({
            time: t.time !== null,
            forecast: meterForecast,
            likely_first: t.likely_first,
            same_day: t.same_day,
          }),
    opens_at: on ? (pm.opens_at ?? null) : null,
    readings_to_check: info?.readings_to_check ?? 0,
    state,
    open_order: open
      ? { due_on: openOn, due_reading: openReading, held: !!held }
      : null,
  };
}
