import type { ReportDays } from "./report-period.ts";
import { addDays, daysBetween, siteToday } from "./schedule.ts";
import { siteDayBoundary } from "./sites.ts";
import { type WorkBucketSize, workBucketDays } from "./work-movement.ts";
import {
  barsOf,
  type DatedWorkReport,
  dayCount,
  knownSum,
  quietAfter,
  quietBefore,
  type WorkBucketRead,
  type WorkEnd,
  type WorkReportRead,
  workBarSize,
} from "./work-report.ts";

/**
 * The Work report's chart, before it has a size. Everything sits on one
 * calendar axis measured in bars: a day, a week or a month each. Web and phone
 * turn it into pixels, so both draw the same marks in the same places.
 */

export interface WorkPoint {
  at: number;
  /** Null breaks the line: Hum can't tell how much was unfinished. */
  value: number | null;
}

export interface WorkBar {
  /** Its room on the axis. */
  from: number;
  to: number;
  /** Null when Hum can't tell. */
  came: number | null;
  went: number | null;
  /** Outside the chosen dates. */
  quiet: boolean;
}

export interface WorkAxisLabel {
  at: number;
  day: string;
  size: WorkBucketSize;
  /** The newest one, when the dates end today. */
  latest: boolean;
}

export interface WorkChart {
  axis: WorkAxis;
  /** How far the axis goes; it starts at 0. */
  length: number;
  start: number;
  end: number;
  line: WorkPoint[];
  before: WorkPoint[];
  after: WorkPoint[];
  bars: WorkBar[];
  lineTicks: number[];
  /** The top of the bars' scale, up and down alike. */
  barTop: number;
  labels: WorkAxisLabel[];
  /** Days with no record at the start of the dates. */
  gap: { from: number; to: number } | null;
}

/** Places a site day on the chart and finds the day at a place. */
export interface WorkAxis {
  /** Where a day begins. */
  startOf: (day: string) => number;
  /** Where a day ends: now, when it is today. */
  endOf: (day: string) => number;
  /** The day an end would land on. */
  dayAt: (end: WorkEnd, at: number) => string;
}

const monthDays = (month: string): number =>
  Number(workBucketDays(`${month}-01`, `${month}-31`, "month")[0]?.to.slice(8));

const monthIndex = (day: string): number =>
  Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1;

const monthAt = (index: number): string =>
  `${String(Math.floor(index / 12)).padStart(4, "0")}-${String((index % 12) + 1).padStart(2, "0")}`;

/** How much of a site's day has passed. A day can be 23 or 25 hours long. */
export function dayPart(asOf: string, timeZone: string): number {
  const today = siteToday(new Date(asOf), timeZone);
  const start = Date.parse(siteDayBoundary(today, timeZone));
  const end = Date.parse(siteDayBoundary(addDays(today, 1), timeZone));
  return Math.min(Math.max((Date.parse(asOf) - start) / (end - start), 0), 1);
}

export function workAxis({
  first,
  size,
  asOf,
  timeZone,
}: {
  /** The day the axis starts on. */
  first: string;
  size: WorkBucketSize;
  asOf: string;
  timeZone: string;
}): WorkAxis {
  const today = siteToday(new Date(asOf), timeZone);
  const passed = dayPart(asOf, timeZone);
  const inMonths = (day: string) =>
    monthIndex(day) + (Number(day.slice(8)) - 1) / monthDays(day.slice(0, 7));
  const unit = size === "week" ? 7 : 1;
  const startOf = (day: string) =>
    size === "month"
      ? inMonths(day) - inMonths(first)
      : daysBetween(first, day) / unit;
  const endOf = (day: string) => {
    const next = startOf(addDays(day, 1));
    if (day !== today) return next;
    const start = startOf(day);
    return start + (next - start) * passed;
  };
  const nearest = (at: number) => {
    if (size !== "month") return addDays(first, Math.round(at * unit));
    const place = at + inMonths(first);
    const month = monthAt(Math.floor(place));
    const days = Math.round((place % 1) * monthDays(month));
    return addDays(`${month}-01`, days);
  };
  return {
    startOf,
    endOf,
    dayAt: (end, at) => {
      const day = nearest(at);
      if (end === "start") return day;
      // The end day whose own end is nearest, so today can be let go of and
      // taken hold of again.
      return [addDays(day, -1), day].reduce((best, each) =>
        Math.abs(endOf(each) - at) < Math.abs(endOf(best) - at) ? each : best,
      );
    },
  };
}

const LINE_STEPS = [1, 2, 2.5, 5, 10];
const BAR_TOPS = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];

/** The first round number at or over `least`, always whole. */
function roundUp(least: number, rounds: readonly number[]): number {
  for (let power = 1; ; power *= 10)
    for (const round of rounds) {
      const value = round * power;
      if (value >= least && Number.isInteger(value)) return value;
    }
}

/** At most four marks up the line's scale, the last at or over `most`. */
export function lineTicksFor(most: number): number[] {
  const step = roundUp(Math.max(most, 1) / 4, LINE_STEPS);
  const count = Math.max(1, Math.ceil(most / step));
  return Array.from({ length: count }, (_, n) => (n + 1) * step);
}

export const barTopFor = (most: number): number =>
  roundUp(Math.max(most, 1), BAR_TOPS);

/** The last day of the day, week or month a bucket belongs to. */
const unitEnd = (day: string, size: WorkBucketSize): string =>
  workBucketDays(day, addDays(day, 31), size)[0]?.to ?? day;

/** Labels every week under days, else one under each bar. */
function axisLabels(
  report: DatedWorkReport,
  size: WorkBucketSize,
  { startOf }: WorkAxis,
  drawn: ReportDays,
): WorkAxisLabel[] {
  const days: string[] = [];
  if (size === "day") {
    const early = Math.floor(daysBetween(drawn.from, report.from) / 7) * 7;
    for (
      let day = addDays(report.from, -early);
      day <= drawn.to;
      day = addDays(day, 7)
    )
      days.push(day);
    // The last day too, when it has the room of nearly a week.
    const last = days.at(-1);
    if (last && daysBetween(last, drawn.to) >= 6) days.push(drawn.to);
  } else
    days.push(
      // The quiet days beside months are part of no month's bar.
      ...(size === "week" && drawn.from < report.from ? [drawn.from] : []),
      ...barsOf(report).map(({ from }) => from),
    );
  return days.map((day, n) => ({
    at: startOf(day),
    day,
    size,
    latest: !report.ended && n === days.length - 1,
  }));
}

/**
 * The labels with room for their words, given the pixels each bar has and how
 * much each label takes before the next can start. The last one always has
 * room: its words start at `last`, which can be before its own day.
 */
export function labelsThatFit(
  labels: readonly WorkAxisLabel[],
  pixels: number,
  room: number | ((label: WorkAxisLabel) => number),
  last?: number,
): WorkAxisLabel[] {
  const kept: WorkAxisLabel[] = [];
  const roomFor = typeof room === "number" ? () => room : room;
  // From the newest back: it is the one that matters.
  let next = Number.POSITIVE_INFINITY;
  for (const label of labels.toReversed()) {
    if ((next - label.at) * pixels < roomFor(label)) continue;
    next = kept.length === 0 ? (last ?? label.at) : label.at;
    kept.unshift(label);
  }
  return kept;
}

export function workChart(
  { as_of, time_zone }: Pick<WorkReportRead, "as_of" | "time_zone">,
  report: DatedWorkReport,
): WorkChart {
  const size = workBarSize(dayCount(report));
  const before = quietBefore(report);
  const after = quietAfter(report);
  const buckets = barsOf(report);
  const drawn = {
    from: before[0]?.from ?? report.from,
    to: after.at(-1)?.to ?? report.to,
  };
  const axis = workAxis({
    first: drawn.from,
    size,
    asOf: as_of,
    timeZone: time_zone,
  });
  const { startOf, endOf } = axis;

  const barOf =
    (each: WorkBucketSize, quiet: boolean) =>
    (bucket: WorkBucketRead): WorkBar => ({
      from: startOf(bucket.from),
      // One still running keeps the room its whole day, week or month takes.
      to: startOf(
        addDays(bucket.running ? unitEnd(bucket.to, each) : bucket.to, 1),
      ),
      came: knownSum(bucket.new, bucket.returned),
      went: knownSum(bucket.finished, bucket.cancelled),
      quiet,
    });
  // Beside months a day's bar would be a sliver, so only the line is quiet there.
  const quietBars = (days: WorkBucketRead[]) =>
    size === "month" ? [] : days.map(barOf("day", true));
  const bars = [
    ...quietBars(before),
    ...buckets.map(barOf(size, false)),
    ...quietBars(after),
  ];

  const closings = (list: readonly WorkBucketRead[]): WorkPoint[] =>
    list.map(({ to, closing }) => ({ at: endOf(to), value: closing }));
  const start = startOf(report.from);
  const end = endOf(report.to);
  const line = [
    { at: start, value: report.series.opening },
    ...closings(buckets),
  ];
  const early = before[0]
    ? [
        { at: 0, value: report.series.quiet?.opening ?? null },
        ...closings(before),
      ]
    : [];
  const late = after.length
    ? [{ at: end, value: report.figures.closing }, ...closings(after)]
    : [];

  const none = buckets.filter(({ records }) => records === "none");
  const most = (values: (number | null)[]) =>
    values.reduce<number>((top, value) => Math.max(top, value ?? 0), 0);
  return {
    axis,
    length: Math.max(
      ...bars.map(({ to }) => to),
      end,
      ...late.map(({ at }) => at),
    ),
    start,
    end,
    line,
    before: early,
    after: late,
    bars,
    lineTicks: lineTicksFor(
      most([...early, ...line, ...late].map(({ value }) => value)),
    ),
    barTop: barTopFor(most(bars.flatMap(({ came, went }) => [came, went]))),
    labels: axisLabels(report, size, axis, drawn),
    gap: none[0]
      ? { from: start, to: startOf(addDays(none.at(-1)?.to ?? "", 1)) }
      : null,
  };
}

/** Where a chosen row sits on the chart. */
export const chosenRoom = (
  { axis: { startOf }, length }: WorkChart,
  { from, to }: ReportDays,
): { from: number; to: number } => ({
  from: startOf(from),
  to: Math.min(startOf(addDays(to, 1)), length),
});
