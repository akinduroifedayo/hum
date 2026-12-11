import {
  comparisonPoint,
  type LateReason,
  type MeterFlag,
  type MeterForecast,
  mayHere,
  meterFlag,
  meterForecast,
  type Session,
  siteToday,
} from "@hum/session";

export type { MeterForecast, NoForecast } from "@hum/session";

export interface Meter {
  id: string;
  asset_id: string;
  name: string;
  kind: "hours" | "counter";
  unit: string;
  flag_multiple: number;
  created_at: string;
}

export interface Point {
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
  last_confirmed: Point | null;
  /** Confirmed points from the 60 days before fetch, and always the last
   * one. Every forecast and flag on the web comes from `meterForecast` and
   * `meterFlag` over these and the current time, never a fetch-time result. */
  recent_confirmed: Point[];
  flagged: number;
}

export type Flag = MeterFlag;
export type ReadingSource = "typed" | "scanned" | "route_checkpoint" | "sensor";

export interface Reading {
  id: string;
  value: number;
  source: ReadingSource;
  recorded_at: string;
  actor_name: string;
  flag: Flag | null;
  /** What the flag was checked against (#842); null or absent on a flag
   * raised before it was stored. */
  flag_multiple?: number | null;
  flag_rate?: number | null;
  status: "confirmed" | "flagged" | "held" | "void";
  late_reason: LateReason | null;
  /** The server's insertion order, for readings at the same device time. */
  sync_seq?: string;
}

export interface Decision {
  id: string;
  kind: "confirm" | "release" | "void" | "rollover" | "replacement";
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

export interface MeterHistory {
  meter: Meter;
  pm_plans: readonly unknown[];
  readings: Reading[];
  decisions: Decision[];
  confirmed: Point[];
  last_confirmed: Point | null;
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

export function readingCounts(readings: readonly Reading[]) {
  return {
    all: readings.length,
    flagged: readings.filter((r) => r.status === "flagged").length,
    void: readings.filter((r) => r.status === "void").length,
  };
}

export function filteredReadings(
  readings: readonly Reading[],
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
  decisions: readonly Decision[],
  id: string,
  kinds: readonly Decision["kind"][],
  fallback?: string,
) {
  return (
    decisions.findLast((d) => d.reading_id === id && kinds.includes(d.kind))
      ?.sync_seq ?? fallback
  );
}

function countsAgainst(history: MeterHistory, point: Point, reading: Reading) {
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
  points: readonly Point[],
  at: number | string,
): MeterForecast<Point> {
  return meterForecast(points, new Date(at));
}

export function flagPreview(
  meter: Pick<MeterSummary, "kind" | "flag_multiple" | "recent_confirmed">,
  value: number,
  at: string,
): Flag | null {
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

export function previousPoint(points: readonly Point[], reading: Reading) {
  const index = points.findIndex((p) => p.id === reading.id);
  if (index !== -1) return index > 0 ? points[index - 1] : undefined;
  return points.findLast(
    (p) => Date.parse(p.at) < Date.parse(reading.recorded_at),
  );
}

export function useBetween(first: Point, last: Point) {
  return last.value - first.value - (last.adjustment - first.adjustment);
}

export function useForReading(points: readonly Point[], reading: Reading) {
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
  last: Point | null,
  oldFinal: number,
  newStart: number,
  at: string,
  reading: Reading | undefined,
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
