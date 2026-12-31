import { isObject, SessionViewError } from "./parse.ts";
import { weekStartOf } from "./planner-week.ts";
import { addDays, daysBetween, isDay, siteToday } from "./schedule.ts";
import { siteDayBoundary } from "./sites.ts";

export const reportCalendarUnits = [
  "week",
  "month",
  "quarter",
  "year",
] as const;
export type ReportCalendarUnit = (typeof reportCalendarUnits)[number];

export const MAX_REPORT_PERIOD_DAYS = 3660;
const FIRST_REPORT_DAY = "1970-01-01";

export interface ReportDays {
  from: string;
  to: string;
}

export type ReportPeriod =
  | { kind: "rolling"; days: number }
  | { kind: "to_date"; unit: ReportCalendarUnit }
  | ({ kind: "fixed" } & ReportDays);

export type ReportComparison =
  | { kind: "none" }
  | { kind: "matched_elapsed" }
  | { kind: "full_previous" }
  | ({ kind: "custom" } & ReportDays);

export interface ReportDates {
  period: ReportPeriod;
  comparison: ReportComparison;
}

export type ReportWidgetDates =
  | { kind: "inherit" }
  | { kind: "live" }
  | { kind: "own"; dates: ReportDates };

export const DEFAULT_REPORT_COMPARISON: ReportComparison = {
  kind: "matched_elapsed",
};
export const DEFAULT_WIDGET_DATES: ReportWidgetDates = { kind: "inherit" };

export interface ReportClock {
  time_zone: string;
  now: Date;
}

export interface ReportEffectivePeriod extends ReportDays {
  start: string;
  end: string;
  ended: boolean;
}

interface ReportReading {
  time_zone: string;
  as_of: string;
}

export type ReportEffectiveDates =
  | ({ state: "live" } & ReportReading)
  | ({
      state: "dated";
      current: ReportEffectivePeriod;
      previous: ReportEffectivePeriod | null;
    } & ReportReading)
  | ({
      state: "not_started";
      which: "period" | "comparison";
      from: string;
    } & ReportReading);

export type ReportPeriodDates = Exclude<
  ReportEffectiveDates,
  { state: "live" }
>;

interface ReportSpan extends ReportDays {
  previous: ReportDays;
}

const UNIT_MONTHS = { month: 1, quarter: 3, year: 12 } as const;

const monthNumber = (day: string) =>
  Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1;

function monthStart(day: string, offset = 0): string {
  const month = monthNumber(day) + offset;
  const first = Date.UTC(Math.floor(month / 12), month % 12, 1);
  return new Date(first).toISOString().slice(0, 10);
}

const isMonthStart = (day: string) => day.endsWith("-01");

function daysSpan(from: string, to: string): ReportSpan {
  return {
    from,
    to,
    previous: {
      from: addDays(from, -(daysBetween(from, to) + 1)),
      to: addDays(from, -1),
    },
  };
}

function monthsSpan(from: string, to: string): ReportSpan {
  const months = monthNumber(to) - monthNumber(from) + 1;
  return {
    from,
    to,
    previous: { from: monthStart(from, -months), to: addDays(from, -1) },
  };
}

function spanOf(period: ReportPeriod, today: string): ReportSpan {
  switch (period.kind) {
    case "rolling":
      return daysSpan(addDays(today, 1 - period.days), today);
    case "fixed":
      return isMonthStart(period.from)
        ? monthsSpan(period.from, period.to)
        : daysSpan(period.from, period.to);
    case "to_date": {
      if (period.unit === "week") {
        const from = weekStartOf(today);
        return daysSpan(from, addDays(from, 6));
      }
      const months = UNIT_MONTHS[period.unit];
      const from = monthStart(today, -(monthNumber(today) % months));
      return monthsSpan(from, addDays(monthStart(from, months), -1));
    }
  }
}

function effectivePeriod(
  { from, to }: ReportDays,
  { time_zone, now }: ReportClock,
): ReportEffectivePeriod {
  const today = siteToday(now, time_zone);
  const ended = to < today;
  return {
    from,
    to: ended ? to : today,
    start: siteDayBoundary(from, time_zone),
    end: ended ? siteDayBoundary(addDays(to, 1), time_zone) : now.toISOString(),
    ended,
  };
}

/** As far into the site day `day` as now is into today, and never past its end. */
export function matchedInstant(
  day: string,
  { time_zone, now }: ReportClock,
): Date {
  const at = (of: string) => Date.parse(siteDayBoundary(of, time_zone));
  const elapsed = now.getTime() - at(siteToday(now, time_zone));
  return new Date(Math.min(at(day) + elapsed, at(addDays(day, 1))));
}

function matchedPeriod(
  { previous }: ReportSpan,
  current: ReportEffectivePeriod,
  clock: ReportClock,
): ReportEffectivePeriod {
  const to = addDays(previous.from, daysBetween(current.from, current.to));
  const endedWithItsMonth =
    current.ended && isMonthStart(addDays(current.to, 1));
  if (endedWithItsMonth || to > previous.to)
    return effectivePeriod(previous, clock);
  const matched = effectivePeriod({ from: previous.from, to }, clock);
  return current.ended
    ? matched
    : { ...matched, end: matchedInstant(to, clock).toISOString() };
}

export function resolveReportDates(
  { period, comparison }: ReportDates,
  clock: ReportClock,
): ReportPeriodDates {
  const { time_zone, now } = clock;
  const today = siteToday(now, time_zone);
  const reading: ReportReading = { time_zone, as_of: now.toISOString() };
  const span = spanOf(period, today);
  if (span.from > today)
    return {
      state: "not_started",
      ...reading,
      which: "period",
      from: span.from,
    };
  if (comparison.kind === "custom" && comparison.from > today)
    return {
      state: "not_started",
      ...reading,
      which: "comparison",
      from: comparison.from,
    };
  const current = effectivePeriod(span, clock);
  const previous = (): ReportEffectivePeriod | null => {
    switch (comparison.kind) {
      case "none":
        return null;
      case "matched_elapsed":
        return matchedPeriod(span, current, clock);
      case "full_previous":
        return effectivePeriod(span.previous, clock);
      case "custom":
        return effectivePeriod(comparison, clock);
    }
  };
  return { state: "dated", ...reading, current, previous: previous() };
}

/** The dates a widget follows: the dashboard's unless it chose; null for live. */
export function widgetDatesIn(
  widget: ReportWidgetDates | null,
  dashboard: ReportDates | null,
): ReportDates | null {
  if (widget?.kind === "live") return null;
  return widget?.kind === "own" ? widget.dates : dashboard;
}

export function resolveWidgetDates(
  widget: ReportWidgetDates,
  dashboard: ReportDates,
  clock: ReportClock,
): ReportEffectiveDates {
  const dates = widgetDatesIn(widget, dashboard);
  return dates
    ? resolveReportDates(dates, clock)
    : {
        state: "live",
        time_zone: clock.time_zone,
        as_of: clock.now.toISOString(),
      };
}

export type ReportDatesField = "dates" | "period" | "comparison";

export class ReportDatesProblem extends SessionViewError {
  readonly field: ReportDatesField;
  constructor(field: ReportDatesField) {
    super(field);
    this.field = field;
  }
}

function exactly<K extends string>(
  value: unknown,
  keys: readonly K[],
  field: ReportDatesField,
): Record<K, unknown> {
  if (
    !isObject(value) ||
    Object.keys(value).length !== keys.length ||
    !keys.every((key) => key in value)
  )
    throw new ReportDatesProblem(field);
  return value as Record<K, unknown>;
}

const kindOf = (value: unknown) => (isObject(value) ? value.kind : undefined);

const isReportDay = (value: unknown): value is string =>
  isDay(value) && value >= FIRST_REPORT_DAY;

function daysOf(value: unknown, field: "period" | "comparison"): ReportDays {
  const { from, to } = exactly(value, ["kind", "from", "to"], field);
  if (
    !isReportDay(from) ||
    !isReportDay(to) ||
    to < from ||
    daysBetween(from, to) >= MAX_REPORT_PERIOD_DAYS
  )
    throw new ReportDatesProblem(field);
  return { from, to };
}

export function parseReportPeriod(value: unknown): ReportPeriod {
  switch (kindOf(value)) {
    case "rolling": {
      const { days } = exactly(value, ["kind", "days"], "period");
      if (
        typeof days !== "number" ||
        !Number.isInteger(days) ||
        days < 1 ||
        days > MAX_REPORT_PERIOD_DAYS
      )
        break;
      return { kind: "rolling", days };
    }
    case "to_date": {
      const given = exactly(value, ["kind", "unit"], "period");
      const unit = reportCalendarUnits.find((known) => known === given.unit);
      if (!unit) break;
      return { kind: "to_date", unit };
    }
    case "fixed":
      return { kind: "fixed", ...daysOf(value, "period") };
  }
  throw new ReportDatesProblem("period");
}

const undatedComparisons = [
  "none",
  "matched_elapsed",
  "full_previous",
] as const;

export function parseReportComparison(value: unknown): ReportComparison {
  if (kindOf(value) === "custom")
    return { kind: "custom", ...daysOf(value, "comparison") };
  const given = exactly(value, ["kind"], "comparison");
  const kind = undatedComparisons.find((known) => known === given.kind);
  if (!kind) throw new ReportDatesProblem("comparison");
  return { kind };
}

export function parseReportDates(value: unknown): ReportDates {
  const given = exactly(value, ["period", "comparison"], "dates");
  return {
    period: parseReportPeriod(given.period),
    comparison: parseReportComparison(given.comparison),
  };
}

export function parseWidgetDates(value: unknown): ReportWidgetDates {
  if (kindOf(value) === "own") {
    const { dates } = exactly(value, ["kind", "dates"], "dates");
    return { kind: "own", dates: parseReportDates(dates) };
  }
  const { kind } = exactly(value, ["kind"], "dates");
  if (kind === "inherit") return { kind: "inherit" };
  if (kind === "live") return { kind: "live" };
  throw new ReportDatesProblem("dates");
}

function instantFrom(value: unknown): string {
  if (typeof value !== "string" || Number.isNaN(Date.parse(value)))
    throw new ReportDatesProblem("dates");
  return value;
}

function dayFrom(value: unknown): string {
  if (!isDay(value)) throw new ReportDatesProblem("dates");
  return value;
}

export function parseEffectivePeriod(value: unknown): ReportEffectivePeriod {
  const { from, to, start, end, ended } = exactly(
    value,
    ["from", "to", "start", "end", "ended"],
    "dates",
  );
  if (typeof ended !== "boolean") throw new ReportDatesProblem("dates");
  return {
    from: dayFrom(from),
    to: dayFrom(to),
    start: instantFrom(start),
    end: instantFrom(end),
    ended,
  };
}

/** Reads back the dates a report run resolved for a chart. */
export function parsePeriodDates(value: unknown): ReportPeriodDates {
  if (!isObject(value) || typeof value.time_zone !== "string")
    throw new ReportDatesProblem("dates");
  const reading: ReportReading = {
    time_zone: value.time_zone,
    as_of: instantFrom(value.as_of),
  };
  if (value.state === "dated")
    return {
      state: "dated",
      ...reading,
      current: parseEffectivePeriod(value.current),
      previous:
        value.previous === null ? null : parseEffectivePeriod(value.previous),
    };
  const { state, which } = value;
  if (state !== "not_started" || (which !== "period" && which !== "comparison"))
    throw new ReportDatesProblem("dates");
  return { state, ...reading, which, from: dayFrom(value.from) };
}
