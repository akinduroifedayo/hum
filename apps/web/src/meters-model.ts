import {
  type LateReason,
  mayHere,
  type Session,
  siteToday,
} from "@hum/session";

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
}

/** Why there's no forecast (PM rule 10); null when `average_per_day` is set. */
export type NoForecast = "few_readings" | "short_span";

export interface MeterSummary extends Meter {
  last_confirmed: Point | null;
  average_per_day: number | null;
  no_forecast: NoForecast | null;
  flagged: number;
}

export type Flag = "lower" | "hours_per_day" | "high_use";
export type ReadingSource = "typed" | "scanned" | "route_checkpoint" | "sensor";

export interface Reading {
  id: string;
  value: number;
  source: ReadingSource;
  recorded_at: string;
  actor_name: string;
  flag: Flag | null;
  status: "confirmed" | "flagged" | "held" | "void";
  late_reason: LateReason | null;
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
}

export interface MeterHistory {
  meter: Meter;
  pm_plans: readonly unknown[];
  readings: Reading[];
  decisions: Decision[];
  confirmed: Point[];
  last_confirmed: Point | null;
  average_per_day: number | null;
  no_forecast: NoForecast | null;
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

export function flagPreview(
  meter: Pick<
    MeterSummary,
    "kind" | "flag_multiple" | "average_per_day" | "last_confirmed"
  >,
  value: number,
  at: string,
): Flag | null {
  const last = meter.last_confirmed;
  if (value < 0 || (last && value < last.value)) return "lower";
  if (!last) return null;
  const days = elapsedDays(last.at, at);
  if (days <= 0) return null;
  const rate = (value - last.value) / days;
  if (meter.kind === "hours" && rate > 24) return "hours_per_day";
  const average = meter.average_per_day;
  return average !== null && average > 0 && rate > meter.flag_multiple * average
    ? "high_use"
    : null;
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

/** Confirmed readings in the chart's window, or null when PM rule 10 gives
 * no forecast for them: no rate from the server, fewer than two, or under a
 * day apart now (cached history can age past the window's start). */
function chartPoints(history: MeterHistory, now: number) {
  const start = now - forecastWindow;
  const points = history.confirmed.filter(
    (p, index) =>
      Date.parse(p.at) >= start &&
      Date.parse(p.at) <= now &&
      p.at !== history.confirmed[index + 1]?.at,
  );
  const first = points[0];
  const last = points.at(-1);
  if (history.average_per_day === null || !first || !last) return null;
  return elapsedDays(first.at, last.at) >= 1 ? points : null;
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
    const before = previousPoint(history.confirmed, reading);
    if (!before) continue;
    const days = elapsedDays(before.at, reading.recorded_at);
    const use = reading.value - before.value;
    // #826: below the last confirmed reading there's no usable rate until
    // someone confirms it or records a rollover, so it draws no bar.
    if (days > 0 && use > 0)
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
  const average = history.average_per_day;
  if (average === null || !chartPoints(history, now)) return null;
  return { bars: usageBars(history, now, timeZone), average };
}

export function usageScale(bars: readonly { rate: number }[], average: number) {
  // Use never goes below 0 on this chart.
  return Math.max(1, average, ...bars.map((bar) => bar.rate));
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
