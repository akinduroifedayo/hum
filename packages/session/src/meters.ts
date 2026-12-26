import type { AgentKind } from "./agents.ts";
import {
  comparisonPoint,
  type MeterFlag,
  type MeterForecast,
  meterFlag,
  meterForecast,
} from "./meter-forecast.ts";
import { type PmMeterInfo, pmForecastFor } from "./pm-meter.ts";
import { pmDay } from "./pm-schedule.ts";
import type { LateReason } from "./review.ts";
import { mayHere, type Session } from "./sample-session.ts";
import { siteToday } from "./schedule.ts";

export interface Meter {
  id: string;
  asset_id: string;
  name: string;
  kind: "hours" | "counter";
  unit: string;
  flag_multiple: number;
  created_at: string;
}

export interface MeterPoint {
  id: string;
  value: number;
  at: string;
  adjustment: number;
  /** A rollover or replacement, not a reading (#840). */
  reset?: boolean;
  /** The server's insertion order, for points at the same device time. */
  sync_seq?: string;
}

export interface MeterSummary extends Meter {
  last_confirmed: MeterPoint | null;
  /** Confirmed points from the 60 days before fetch, and always the last
   * one. Every forecast and flag comes from `meterForecast` and `meterFlag`
   * over these and the current time, never a fetch-time result. */
  recent_confirmed: MeterPoint[];
  flagged: number;
  /** True once any reading exists, confirmed or not: with no `last_confirmed`
   * it tells `No confirmed reading yet` from an empty history (#623). */
  has_readings: boolean;
  /** Omitted by older list responses, where linkage is unknown. */
  pm_plans?: readonly MeterPmPlan[];
}

export type ReadingSource =
  | "typed"
  | "scanned"
  | "route_checkpoint"
  | "sensor"
  /** An agent's or integration's (#1472). */
  | "api";

/** The agent or integration a reading came from (#1472). */
export interface ReadingProgram {
  id: string;
  name: string;
  kind: AgentKind;
  /** Who confirmed its proposal; null when it was recorded under a grant. */
  accepted: { by_name: string | null; edited: boolean } | null;
}

export type ReadingStatus = "confirmed" | "flagged" | "held" | "void";

export interface MeterReading {
  id: string;
  value: number;
  source: ReadingSource;
  recorded_at: string;
  actor_name: string;
  program?: ReadingProgram | null;
  flag: MeterFlag | null;
  /** What the flag was checked against (#842); null or absent on a flag
   * raised before it was stored. */
  flag_multiple?: number | null;
  flag_rate?: number | null;
  status: ReadingStatus;
  late_reason: LateReason | null;
  /** The server's insertion order, for readings at the same device time. */
  sync_seq?: string;
}

export type ReadingDecisionKind =
  | "confirm"
  | "release"
  | "void"
  | "rollover"
  | "replacement";

export interface ReadingDecision {
  id: string;
  kind: ReadingDecisionKind;
  reading_id: string | null;
  reason: string | null;
  actor_name: string;
  created_at: string;
  effective_at: string;
  old_final: number | null;
  new_start: number | null;
  /** The server's one global order (#840). */
  sync_seq?: string;
}

export interface MeterPmPlan {
  id: string;
  code: string | null;
  title: string;
  mode: "fixed" | "floating";
  meter_interval: number;
  next_due_reading: number | null;
  next_due_on: string | null;
  state: "on" | "paused" | "switched_off" | "ended";
}

export interface MeterHistory {
  meter: Meter;
  pm_plans: readonly MeterPmPlan[];
  readings: MeterReading[];
  decisions: ReadingDecision[];
  confirmed: MeterPoint[];
  last_confirmed: MeterPoint | null;
}

export function meterPmForecastOn(
  plan: MeterPmPlan,
  meter: Pick<
    PmMeterInfo,
    "last_confirmed" | "average_per_day" | "no_forecast"
  >,
  day: string,
): string | null {
  if (plan.state !== "on" || plan.next_due_reading === null) return null;
  const forecast = pmForecastFor(plan.next_due_reading, meter, pmDay(day));
  return forecast.kind === "date" ? forecast.on : null;
}

type When = string | Date;
const time = (at: When) => new Date(at).getTime();

export interface FoldReading<T extends When = When> {
  sync_seq: string;
  id: string;
  value: number;
  recorded_at: T;
  flag: MeterFlag | null;
  flag_multiple: number | null;
  flag_rate: number | null;
  status: ReadingStatus;
}

export interface FoldDecision<T extends When = When> {
  sync_seq: string;
  id: string;
  kind: ReadingDecisionKind;
  reading_id: string | null;
  effective_at: T;
  old_final: number | null;
  new_start: number | null;
  flag: MeterFlag | null;
  flag_multiple: number | null;
  flag_rate: number | null;
}

export interface FoldPoint<T extends When = When> {
  sync_seq: string;
  id: string;
  value: number;
  at: T;
  // Due points shift by new_start - old_final. Usage removes that shift.
  adjustment: number;
  // A rollover or replacement, not a reading: never a forecast endpoint (#840).
  reset: boolean;
}

export function storedStatus(row: {
  held: boolean;
  flag: MeterFlag | null;
}): ReadingStatus {
  return row.held ? "held" : row.flag === null ? "confirmed" : "flagged";
}

/**
 * One meter's history from its readings (ordered by recorded_at, sync_seq)
 * and decisions (ordered by sync_seq): each reading's status and flag after
 * the decisions on it, the confirmed points with the running rollover and
 * replacement adjustment, and the forecast at `at`.
 */
export function foldMeterHistory<
  T extends When,
  R extends FoldReading<T>,
  D extends FoldDecision<T>,
>(readings: readonly R[], decisions: readonly D[], at: When) {
  const folded = readings.map((r) => ({ ...r }));
  const byId = new Map(folded.map((r) => [r.id, r]));
  const points: FoldPoint<T>[] = [];
  const afterReset = new Map<string, string>();
  for (const d of decisions) {
    const reading = d.reading_id ? byId.get(d.reading_id) : undefined;
    if (reading) {
      if (d.kind === "release")
        Object.assign(reading, {
          flag: d.flag,
          flag_multiple: d.flag_multiple,
          flag_rate: d.flag_rate,
        });
      reading.status =
        d.kind === "void"
          ? "void"
          : d.kind === "release" && d.flag
            ? "flagged"
            : "confirmed";
    }
    if (d.new_start !== null && d.old_final !== null) {
      points.push({
        sync_seq: d.sync_seq,
        id: d.id,
        at: d.effective_at,
        value: d.new_start,
        adjustment: d.new_start - d.old_final,
        reset: true,
      });
      if (reading && time(reading.recorded_at) === time(d.effective_at))
        afterReset.set(reading.id, d.sync_seq);
    }
  }
  for (const r of folded) {
    if (r.status === "confirmed")
      points.push({
        sync_seq: afterReset.get(r.id) ?? r.sync_seq,
        id: r.id,
        at: r.recorded_at,
        value: r.value,
        adjustment: 0,
        reset: false,
      });
  }
  // At equal device times use insertion order, with the checked new-dial reading just after its reset.
  points.sort(
    (a, b) =>
      time(a.at) - time(b.at) ||
      Number(BigInt(a.sync_seq) - BigInt(b.sync_seq)),
  );
  let adjustment = 0;
  for (const p of points) {
    adjustment += p.adjustment;
    p.adjustment = adjustment;
  }
  const forecast = meterForecast(points, at);
  return {
    readings: folded,
    confirmed: points,
    last_confirmed: points.at(-1) ?? null,
    average_per_day: forecast.average,
    no_forecast: forecast.none,
    rollover_adjustment: adjustment,
  };
}

/** The confirmed points a meter summary carries for `meterForecast` and
 * `meterFlag`: 60 days, so a record form that keeps its opening time still
 * has its whole 30-day window after the list refreshes (#840), plus the point
 * in effect when those 60 days start, so a reading anywhere in them has the
 * point it is compared with even before a later reset (#844). That also keeps
 * the last point. `meterForecast` trims to the window itself. */
export function recentConfirmed<P extends { at: When }>(points: P[], at: When) {
  const from = time(at) - 60 * 86_400_000;
  const start = points.findLastIndex((p) => time(p.at) <= from);
  return points.slice(Math.max(start, 0));
}

export function meterActions(
  session: Session,
  online: boolean,
  retired: boolean,
) {
  const read = mayHere(session, "readSiteRecords");
  const write = read && online && !retired;
  const edit = mayHere(session, "editAssetsAndLocations");
  const record = mayHere(session, "recordMeterReading");
  const manage = mayHere(session, "manageMeterReadings");
  return {
    read,
    editCopy: read && !retired && edit,
    edit: write && edit,
    record: write && record,
    manage: write && manage,
    mayCheck: read && manage,
    startingReading: record,
    flagAt: (session.rolesAt[session.currentSiteCode] ?? []).includes("Admin"),
  };
}

export type ReadingFilter = "all" | "flagged" | "void";

export function readingCounts(readings: readonly MeterReading[]) {
  return {
    all: readings.length,
    flagged: readings.filter((r) => r.status === "flagged").length,
    void: readings.filter((r) => r.status === "void").length,
  };
}

export function filteredReadings<R extends MeterReading>(
  readings: readonly R[],
  filter: ReadingFilter,
) {
  return filter === "all"
    ? readings
    : readings.filter((r) => r.status === filter);
}

const DAY = 86_400_000;
export const forecastWindow = 30 * DAY;

// At the same device time, a confirmed point counts against a flag only if
// the server confirmed it before it judged the flag, in its one global
// order (#840). A reading is judged when saved, or again when released; a
// reading becomes confirmed when saved, confirmed, released or named by a
// rollover. A reset counts from its own decision. Without a sync_seq (older
// cached data) a point at the same time counts.
function decidedSeq(
  decisions: readonly ReadingDecision[],
  id: string,
  kinds: readonly ReadingDecisionKind[],
  fallback?: string,
) {
  return (
    decisions.findLast((d) => d.reading_id === id && kinds.includes(d.kind))
      ?.sync_seq ?? fallback
  );
}

function countsAgainst(
  history: MeterHistory,
  point: MeterPoint,
  reading: MeterReading,
) {
  const t = Date.parse(point.at);
  const at = Date.parse(reading.recorded_at);
  if (t !== at) return t < at;
  const judged = decidedSeq(
    history.decisions,
    reading.id,
    ["release"],
    reading.sync_seq,
  );
  const confirmed = point.reset
    ? point.sync_seq
    : decidedSeq(
        history.decisions,
        point.id,
        ["confirm", "release", "rollover", "replacement"],
        point.sync_seq,
      );
  return !judged || !confirmed || BigInt(confirmed) < BigInt(judged);
}

export function elapsedDays(from: string, to: string) {
  return (Date.parse(to) - Date.parse(from)) / DAY;
}

export function numberInput(text: string): number | null {
  const trimmed = text.trim();
  if (!/^-?(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?|\.\d+)$/.test(trimmed))
    return null;
  const value = Number(trimmed.replaceAll(",", ""));
  return Number.isFinite(value) ? value : null;
}

/** PM rule 10 for the confirmed readings a surface holds, at `at` (#840). */
export function forecastAt(
  points: readonly MeterPoint[],
  at: number | string,
): MeterForecast<MeterPoint> {
  return meterForecast(points, new Date(at));
}

export function flagPreview(
  meter: Pick<MeterSummary, "kind" | "flag_multiple" | "recent_confirmed">,
  value: number,
  at: string,
): MeterFlag | null {
  return meterFlag(meter, meter.recent_confirmed, value, at);
}

/** The confirmed point the preview checks and explains against (#844). */
export function previewPoint(
  meter: Pick<MeterSummary, "recent_confirmed">,
  at: string,
) {
  return comparisonPoint(meter.recent_confirmed, at) ?? null;
}

export function forecastValue(average: number | null) {
  return average === null
    ? { kind: "none" as const }
    : { kind: "rate" as const, average };
}

export function previousPoint(
  points: readonly MeterPoint[],
  reading: MeterReading,
) {
  const index = points.findIndex((p) => p.id === reading.id);
  if (index !== -1) return index > 0 ? points[index - 1] : undefined;
  return points.findLast(
    (p) => Date.parse(p.at) < Date.parse(reading.recorded_at),
  );
}

export function useBetween(first: MeterPoint, last: MeterPoint) {
  return last.value - first.value - (last.adjustment - first.adjustment);
}

export function useForReading(
  points: readonly MeterPoint[],
  reading: MeterReading,
) {
  const before = previousPoint(points, reading);
  const point = points.find((p) => p.id === reading.id);
  if (!before || reading.status === "held" || reading.status === "void")
    return null;
  return point ? useBetween(before, point) : reading.value - before.value;
}

/** The readings the forecast measured, or null with no forecast. Readings
 * at the same time count as the last of them, as on main: a same-time step
 * draws no bar of its own, and the day before it ends at the last value. */
function chartPoints(history: MeterHistory, now: number) {
  const forecast = forecastAt(history.confirmed, now);
  if (forecast.average === null) return null;
  const readings = forecast.readings;
  return readings.filter((p, i) => p.at !== readings[i + 1]?.at);
}

export function usageBars(
  history: MeterHistory,
  now: number,
  timeZone: string,
) {
  const start = now - forecastWindow;
  const firstDay = siteToday(new Date(start), timeZone);
  function bar(at: string, rate: number, id: string, flagged: boolean) {
    const day =
      (Date.parse(siteToday(new Date(at), timeZone)) - Date.parse(firstDay)) /
      DAY;
    return { id, at, rate, flagged, day };
  }
  const bars = [];
  const points = chartPoints(history, now);
  if (!points) return [];
  for (const [i, point] of points.entries()) {
    const before = points[i - 1];
    if (!before) continue;
    const days = elapsedDays(before.at, point.at);
    // #840: confirmed readings under a day apart give no usable rate.
    if (days >= 1)
      bars.push(
        bar(point.at, useBetween(before, point) / days, point.id, false),
      );
  }
  for (const reading of history.readings) {
    const at = Date.parse(reading.recorded_at);
    if (reading.status !== "flagged" || at < start || at > now) continue;
    // #842: the rate the flag was checked at, whatever was confirmed since.
    // A lower flag has no rate, so it never draws.
    if (reading.flag === "lower" || reading.flag_rate != null) {
      if (reading.flag_rate != null && reading.flag_rate > 0)
        bars.push(
          bar(reading.recorded_at, reading.flag_rate, reading.id, true),
        );
      continue;
    }
    // #826: below the last confirmed point there's no usable rate until
    // someone confirms it or records a rollover, so it draws no bar. At the
    // same time it counts only if the server confirmed it first.
    const last = history.confirmed.findLast((p) =>
      countsAgainst(history, p, reading),
    );
    if (last && reading.value < last.value) continue;
    // #840: like every bar, it starts at a reading the forecast measured,
    // never at a reset, with the adjustment carried across.
    const before = points.findLast((p) => Date.parse(p.at) < at);
    if (!before) continue;
    const days = elapsedDays(before.at, reading.recorded_at);
    const use =
      reading.value -
      before.value -
      ((last?.adjustment ?? 0) - before.adjustment);
    if (days >= 1 && use > 0)
      bars.push(bar(reading.recorded_at, use / days, reading.id, true));
  }
  return bars;
}

/** DESIGN Use per day: the chart shows whenever there is a forecast, even with
 * no usable bar, so the average line stays; with no forecast there is none. */
export function usageChart(
  history: MeterHistory,
  now: number,
  timeZone: string,
) {
  const { average } = forecastAt(history.confirmed, now);
  if (average === null) return null;
  return { bars: usageBars(history, now, timeZone), average };
}

/** Keep the plot chronological even when flagged points arrive separately.
 * Bars on one site day share a lane, so a flag never obscures a reading. */
export function usageColumns(bars: ReturnType<typeof usageBars>) {
  const counts = new Map<number, number>();
  let days = 31;
  for (const { day } of bars) {
    counts.set(day, (counts.get(day) ?? 0) + 1);
    days = Math.max(days, day + 1);
  }
  const lane = 465 / days;
  let start = 0;
  return [...bars]
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    .map((bar, i, all) => {
      if (all[i - 1]?.day !== bar.day) start = i;
      const slot = lane / (counts.get(bar.day) ?? 1);
      const left = bar.day * lane + (i - start) * slot;
      const gap = Math.min(2, slot * 0.1);
      return { ...bar, left, slot, x: left + gap, width: slot - 2 * gap };
    });
}

/**
 * The scale follows the confirmed bars and the average, so a high flagged
 * reading can't shrink them. Use never goes below 0 on this chart.
 */
export function usageScale(
  bars: readonly { rate: number; flagged: boolean }[],
  average: number,
) {
  return Math.max(
    1,
    average,
    ...bars.filter((bar) => !bar.flagged).map((bar) => bar.rate),
  );
}

/**
 * A bar's height in a plot `plot` tall. Only a flagged bar can pass the
 * scale, so only a flagged bar is capped and marked.
 */
export function usageBarHeight(
  bar: { rate: number; flagged: boolean },
  scale: number,
  plot: number,
) {
  const height = (Math.max(0, bar.rate) * plot) / scale;
  return {
    height: Math.min(plot, Math.max(1, height)),
    capped: bar.flagged && bar.rate > scale,
  };
}

export function shiftedDuePoint(
  oldDue: number,
  oldFinal: number,
  newStart: number,
) {
  return oldDue - oldFinal + newStart;
}

export function rolloverPreview(
  last: MeterPoint | null,
  oldFinal: number,
  newStart: number,
  at: string,
  reading: MeterReading | undefined,
) {
  const when = Date.parse(at);
  if (
    !Number.isFinite(when) ||
    oldFinal < (last?.value ?? 0) ||
    oldFinal < 0 ||
    newStart < 0 ||
    (last && when < Date.parse(last.at))
  )
    return null;
  const counts =
    !!reading &&
    reading.status === "flagged" &&
    Date.parse(reading.recorded_at) >= when &&
    reading.value >= newStart;
  const before = last ? oldFinal - last.value : 0;
  const after = counts && reading ? reading.value - newStart : 0;
  return {
    before,
    after,
    use: before + after,
    counts,
    shift: shiftedDuePoint(0, oldFinal, newStart),
  };
}
