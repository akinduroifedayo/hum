import type { BacklogFilterField, BacklogFilters } from "./backlog-report.ts";
import {
  amount,
  amountOrNull,
  bool,
  codedOrNull,
  list,
  object,
  oneOf,
  str,
  strOrNull,
  unreadable,
} from "./parse.ts";
import { weekStartOf } from "./planner-week.ts";
import type { ReportDays, ReportPeriodDates } from "./report-period.ts";
import { addDays, daysBetween } from "./schedule.ts";
import { type TitleBy, titleByOf } from "./words-by.ts";
import {
  type WorkBucketSize,
  type WorkMovementKind,
  workBucketSizes,
  workMovementKinds,
} from "./work-movement.ts";
import {
  type WorkOrderStatus,
  workOrderStatuses,
} from "./work-order-lifecycle.ts";

/**
 * The Work report (DESIGN.md › *Work report, day by day*): which dates it
 * covers, how they are cut up, how far each end can move, and what Hum answers.
 * Web and phone share it. No figure is worked out here: each comes from Hum.
 */

export const workPresets = [
  "days30",
  "today",
  "week",
  "month",
  "days84",
  "year",
] as const;
export type WorkPreset = (typeof workPresets)[number];
export const DEFAULT_WORK_PRESET: WorkPreset = "days30";

/** Dates that move on with the calendar, or two days a person chose. */
export type WorkDates = WorkPreset | ReportDays;

export interface WorkAsk {
  dates: WorkDates;
  filters: BacklogFilters;
}

export const NO_WORK_FILTERS: BacklogFilters = {
  asset: null,
  location: null,
  priority: null,
  assignee: null,
};

export const workFilterCount = (filters: BacklogFilters): number =>
  Object.values(filters).filter((id) => id !== null).length;

/** How Hum's API names each preset. */
const PRESET_QUERY: Record<WorkPreset, Record<string, string>> = {
  days30: { days: "30" },
  today: { days: "1" },
  week: { unit: "week" },
  month: { unit: "month" },
  days84: { days: "84" },
  year: { unit: "year" },
};

/** The site days asked for, before Hum has said which they are. */
export function workDays(dates: WorkDates, today: string): ReportDays {
  if (typeof dates !== "string") return dates;
  const from: Record<WorkPreset, string> = {
    days30: addDays(today, -29),
    today,
    week: weekStartOf(today),
    month: `${today.slice(0, 7)}-01`,
    days84: addDays(today, -83),
    year: `${today.slice(0, 4)}-01-01`,
  };
  return { from: from[dates], to: today };
}

export const dayCount = ({ from, to }: ReportDays): number =>
  daysBetween(from, to) + 1;

/** Bars by day up to 45 days, by week up to 26 weeks, then by month. */
export function workBarSize(days: number): WorkBucketSize {
  if (days <= 45) return "day";
  return days <= 26 * 7 ? "week" : "month";
}

/** Rows by day up to 14 days, by week up to 12 weeks, then by month. */
export function workRowSize(days: number): WorkBucketSize {
  if (days <= 14) return "day";
  return days <= 12 * 7 ? "week" : "month";
}

/** Rows shown before `Show all`. */
export const WORK_ROWS = 12;
/** Days either side of the dates, so there is somewhere to drag to. */
const QUIET_DAYS = 7;
/** Moves in one page of the list. */
export const WORK_MOVES_PAGE = 100;

const filterQuery = (filters: BacklogFilters): Record<string, string> =>
  Object.fromEntries(
    Object.entries(filters).filter(
      (entry): entry is [BacklogFilterField, string] => entry[1] !== null,
    ),
  );

/** What the page asks for: the figures, both sizes and the quiet days. */
export function workReportQuery(
  { dates, filters }: WorkAsk,
  today: string,
): string {
  const days = dayCount(workDays(dates, today));
  const bars = workBarSize(days);
  const sizes = new Set([bars, workRowSize(days)]);
  return new URLSearchParams({
    ...(typeof dates === "string"
      ? PRESET_QUERY[dates]
      : { from: dates.from, to: dates.to }),
    ...filterQuery(filters),
    compare: "none",
    series: [...sizes].join(","),
    // Seven days beside months would be a sliver too thin to drag in.
    ...(bars !== "month" && { quiet_days: String(QUIET_DAYS) }),
  }).toString();
}

/** The figures a list is opened from. With them, Hum answers for those figures or refuses. */
export interface WorkStretch extends ReportDays {
  version: string;
}

export function workMovesQuery({
  stretch,
  asOf,
  filters,
  kind,
  cursor,
}: {
  stretch: WorkStretch;
  asOf: string;
  filters: BacklogFilters;
  kind: WorkMovementKind | null;
  cursor: string | null;
}): string {
  return new URLSearchParams({
    from: stretch.from,
    to: stretch.to,
    ...filterQuery(filters),
    ...(kind && { kind }),
    as_of: asOf,
    version: stretch.version,
    limit: String(WORK_MOVES_PAGE),
    ...(cursor !== null && { cursor }),
  }).toString();
}

/* ------------------------------------------------------------------ dates */

export type WorkEnd = "start" | "end";

export interface WorkEndLimits {
  min: string;
  max: string;
}

const later = (a: string, b: string) => (a > b ? a : b);
const earlier = (a: string, b: string) => (a < b ? a : b);

/** How far each end can go: the chart's edges, Hum's first record, today and the other end. */
export function workEndLimits({
  dates,
  drawn,
  recorded,
  today,
}: {
  dates: ReportDays;
  /** The days the chart draws, quiet ones included. */
  drawn: ReportDays;
  /** The day Hum's records start, when the chart reaches back to it. */
  recorded: string | null;
  today: string;
}): Record<WorkEnd, WorkEndLimits> {
  const first = recorded ? later(drawn.from, recorded) : drawn.from;
  return {
    // A start already before the first record can only move later.
    start: { min: earlier(first, dates.from), max: dates.to },
    end: {
      min: dates.from,
      max: later(dates.to, earlier(drawn.to, today)),
    },
  };
}

/** The dates with one end on `day`, or as near as it can go. */
export function moveWorkEnd(
  dates: ReportDays,
  end: WorkEnd,
  day: string,
  limits: Record<WorkEnd, WorkEndLimits>,
): ReportDays {
  const { min, max } = limits[end];
  const at = earlier(later(day, min), max);
  return end === "start"
    ? { from: at, to: dates.to }
    : { from: dates.from, to: at };
}

export const endDay = (dates: ReportDays, end: WorkEnd): string =>
  end === "start" ? dates.from : dates.to;

/** The day a key asks an end to go to, or null for a key that doesn't move it. */
export function workEndKey(
  key: string,
  shift: boolean,
  day: string,
  { min, max }: WorkEndLimits,
): string | null {
  const step = shift ? 7 : 1;
  switch (key) {
    case "ArrowLeft":
      return addDays(day, -step);
    case "ArrowRight":
      return addDays(day, step);
    case "Home":
      return min;
    case "End":
      return max;
    default:
      return null;
  }
}

export const workEndSteps = [
  { id: "day_earlier", days: -1 },
  { id: "day_later", days: 1 },
  { id: "week_earlier", days: -7 },
  { id: "week_later", days: 7 },
] as const;
export type WorkEndStep = (typeof workEndSteps)[number]["id"];

/** The menu's rows. One that would pass a limit is off. */
export const workEndMenu = (
  day: string,
  { min, max }: WorkEndLimits,
): { id: WorkEndStep; day: string; off: boolean }[] =>
  workEndSteps.map(({ id, days }) => {
    const to = addDays(day, days);
    return { id, day: to, off: to < min || to > max };
  });

/** Both dates moved by their own length. Null when the end is already today. */
export function shiftWorkDates(
  dates: ReportDays,
  way: "earlier" | "later",
  today: string,
): ReportDays | null {
  const days = dayCount(dates);
  if (way === "earlier")
    return { from: addDays(dates.from, -days), to: addDays(dates.to, -days) };
  if (dates.to >= today) return null;
  const to = earlier(addDays(dates.to, days), today);
  return { from: addDays(to, 1 - days), to };
}

/* ---------------------------------------------------------------- answers */

export interface WorkBucketRead
  extends WorkStretch,
    Record<WorkMovementKind, number | null> {
  counted_at: string;
  running: boolean;
  closing: number | null;
  may_be_short: WorkMovementKind[];
  records: "none" | "part" | "whole";
}

export interface WorkFiguresRead extends Record<WorkMovementKind, number> {
  state: "known" | "incomplete";
  why: "before_history" | "unknown_dates" | null;
  recorded_from: string | null;
  opening: number | null;
  closing: number | null;
  jobs: { moved: number; finished: number; unplaced: number };
}

export interface WorkSeriesRead {
  version: string;
  opening: number | null;
  sizes: { size: WorkBucketSize; buckets: WorkBucketRead[] }[];
  quiet: {
    opening: number | null;
    before: WorkBucketRead[];
    after: WorkBucketRead[];
  } | null;
}

export interface WorkNowRead {
  as_of: string;
  unfinished: number;
  overdue: number;
  on_hold: number;
  awaiting_sign_off: number;
  backlog: number;
  locked_plan: { finished: number; planned: number } | null;
}

export interface WorkReportRead {
  as_of: string;
  time_zone: string;
  /** Null when they haven't started at the site. */
  report:
    | (ReportDays & {
        ended: boolean;
        figures: WorkFiguresRead;
        series: WorkSeriesRead;
      })
    | null;
  now: WorkNowRead;
}

function readBucket(value: unknown, path: string): WorkBucketRead {
  const sent = object(value, path);
  return {
    from: str(sent.from, `${path}.from`),
    to: str(sent.to, `${path}.to`),
    version: str(sent.version, `${path}.version`),
    counted_at: str(sent.counted_at, `${path}.counted_at`),
    running: bool(sent.running, `${path}.running`),
    new: amountOrNull(sent.new, `${path}.new`),
    returned: amountOrNull(sent.returned, `${path}.returned`),
    finished: amountOrNull(sent.finished, `${path}.finished`),
    cancelled: amountOrNull(sent.cancelled, `${path}.cancelled`),
    closing: amountOrNull(sent.closing, `${path}.closing`),
    may_be_short: list(sent.may_be_short, `${path}.may_be_short`).map((kind) =>
      oneOf(kind, workMovementKinds, `${path}.may_be_short`),
    ),
    records: oneOf(sent.records, ["none", "part", "whole"], `${path}.records`),
  };
}

const readBuckets = (value: unknown, path: string) =>
  list(value, path).map((bucket, at) => readBucket(bucket, `${path}[${at}]`));

function readFigures(value: unknown): WorkFiguresRead {
  const sent = object(value, "current");
  const jobs = object(sent.jobs, "current.jobs");
  const state = oneOf(sent.state, ["known", "incomplete"], "current.state");
  const count = (kind: WorkMovementKind) =>
    amount(sent[kind], `current.${kind}`);
  return {
    state,
    why:
      state === "known"
        ? null
        : oneOf(sent.why, ["before_history", "unknown_dates"], "current.why"),
    recorded_from:
      state === "known"
        ? null
        : strOrNull(sent.recorded_from, "current.recorded_from"),
    opening: amountOrNull(sent.opening, "current.opening"),
    closing: amountOrNull(sent.closing, "current.closing"),
    new: count("new"),
    returned: count("returned"),
    finished: count("finished"),
    cancelled: count("cancelled"),
    jobs: {
      moved: amount(jobs.moved, "current.jobs.moved"),
      finished: amount(jobs.finished, "current.jobs.finished"),
      unplaced: amount(jobs.unplaced, "current.jobs.unplaced"),
    },
  };
}

function readSeries(value: unknown): WorkSeriesRead {
  const sent = object(value, "series");
  const quiet = sent.quiet === null ? null : object(sent.quiet, "series.quiet");
  return {
    version: str(sent.version, "series.version"),
    opening: amountOrNull(sent.opening, "series.opening"),
    sizes: list(sent.sizes, "series.sizes").map((each, at) => {
      const path = `series.sizes[${at}]`;
      const { size, buckets } = object(each, path);
      return {
        size: oneOf(size, workBucketSizes, `${path}.size`),
        buckets: readBuckets(buckets, `${path}.buckets`),
      };
    }),
    quiet: quiet && {
      opening: amountOrNull(quiet.opening, "series.quiet.opening"),
      before: readBuckets(quiet.before, "series.quiet.before"),
      after: readBuckets(quiet.after, "series.quiet.after"),
    },
  };
}

function readNow(value: unknown): WorkNowRead {
  const sent = object(value, "now");
  const plan =
    sent.locked_plan === null
      ? null
      : object(sent.locked_plan, "now.locked_plan");
  const count = (field: string) => amount(sent[field], `now.${field}`);
  return {
    as_of: str(sent.as_of, "now.as_of"),
    unfinished: count("unfinished"),
    overdue: count("overdue"),
    on_hold: count("on_hold"),
    awaiting_sign_off: count("awaiting_sign_off"),
    backlog: count("backlog"),
    locked_plan: plan && {
      finished: amount(plan.finished, "now.locked_plan.finished"),
      planned: amount(plan.planned, "now.locked_plan.planned"),
    },
  };
}

export function parseWorkReport(body: unknown): WorkReportRead {
  const sent = object(body, "report");
  const dates = object(sent.dates, "dates");
  const state = oneOf(
    dates.state,
    ["dated", "not_started"] satisfies ReportPeriodDates["state"][],
    "dates.state",
  );
  const current = state === "dated" ? object(dates.current, "dates") : null;
  return {
    as_of: str(sent.as_of, "as_of"),
    time_zone: str(dates.time_zone, "dates.time_zone"),
    report: current && {
      from: str(current.from, "dates.from"),
      to: str(current.to, "dates.to"),
      ended: bool(current.ended, "dates.ended"),
      figures: readFigures(sent.current),
      series: readSeries(sent.series),
    },
    now: readNow(sent.now),
  };
}

export interface WorkMoveTotalRead {
  moves: number | null;
  jobs: number | null;
  may_be_short: boolean;
}

export interface WorkMoveTotalsRead
  extends Record<WorkMovementKind | "all", WorkMoveTotalRead> {
  unfinished_before: number | null;
  unfinished_after: number | null;
}

export interface WorkMoveRead extends TitleBy {
  id: string;
  code: string | null;
  title: string;
  status: WorkOrderStatus;
  asset: { id: string; code: string | null; name: string } | null;
  location: { id: string; code: string | null; name: string } | null;
  scheduled_day: string | null;
  scheduled_shift_id: string | null;
  unfinished_at_start: boolean | null;
  moves: { kind: WorkMovementKind; at: string | null }[];
  kind: WorkMovementKind;
  at: string | null;
  index: number;
}

export interface WorkMovesRead {
  totals: WorkMoveTotalsRead;
  total: number;
  moves: WorkMoveRead[];
  next_cursor: string | null;
}

function readTotals(value: unknown): WorkMoveTotalsRead {
  const sent = object(value, "totals");
  const total = (kind: string): WorkMoveTotalRead => {
    const each = object(sent[kind], `totals.${kind}`);
    return {
      moves: amountOrNull(each.moves, `totals.${kind}.moves`),
      jobs: amountOrNull(each.jobs, `totals.${kind}.jobs`),
      may_be_short: bool(each.may_be_short, `totals.${kind}.may_be_short`),
    };
  };
  return {
    unfinished_before: amountOrNull(
      sent.unfinished_before,
      "totals.unfinished_before",
    ),
    unfinished_after: amountOrNull(
      sent.unfinished_after,
      "totals.unfinished_after",
    ),
    all: total("all"),
    new: total("new"),
    returned: total("returned"),
    finished: total("finished"),
    cancelled: total("cancelled"),
  };
}

const readMove = (value: unknown, path: string) => {
  const sent = object(value, path);
  const { kind, at } = sent;
  return {
    kind: oneOf(kind, workMovementKinds, `${path}.kind`),
    at: strOrNull(at, `${path}.at`),
  };
};

export function parseWorkMoves(body: unknown): WorkMovesRead {
  const sent = object(body, "moves");
  return {
    totals: readTotals(sent.totals),
    total: amount(sent.total, "total"),
    moves: list(sent.moves, "moves").map((value, n) => {
      const path = `moves[${n}]`;
      const row = object(value, path);
      const { unfinished_at_start: began } = row;
      return {
        ...readMove(row, path),
        ...titleByOf(row),
        id: str(row.id, `${path}.id`),
        code: strOrNull(row.code, `${path}.code`),
        title: str(row.title, `${path}.title`),
        status: oneOf(row.status, workOrderStatuses, `${path}.status`),
        asset: codedOrNull(row.asset, `${path}.asset`),
        location: codedOrNull(row.location, `${path}.location`),
        scheduled_day: strOrNull(row.scheduled_day, `${path}.scheduled_day`),
        scheduled_shift_id: strOrNull(
          row.scheduled_shift_id,
          `${path}.scheduled_shift_id`,
        ),
        unfinished_at_start:
          began === null || typeof began === "boolean"
            ? began
            : unreadable(`${path}.unfinished_at_start`),
        moves: list(row.moves, `${path}.moves`).map((each, at) =>
          readMove(each, `${path}.moves[${at}]`),
        ),
        index: amount(row.index, `${path}.index`),
      };
    }),
    next_cursor: strOrNull(sent.next_cursor, "next_cursor"),
  };
}

/* ------------------------------------------------------- reading an answer */

export type DatedWorkReport = NonNullable<WorkReportRead["report"]>;
type Dated = DatedWorkReport;

export const bucketsOf = (
  { series }: Dated,
  size: WorkBucketSize,
): WorkBucketRead[] =>
  series.sizes.find((each) => each.size === size)?.buckets ?? [];

export const barsOf = (report: Dated): WorkBucketRead[] =>
  bucketsOf(report, workBarSize(dayCount(report)));

/** Oldest first, as Hum sends them. */
export const rowsOf = (report: Dated): WorkBucketRead[] =>
  bucketsOf(report, workRowSize(dayCount(report)));

/** The whole of the dates, as a stretch to open. */
export const wholeStretch = ({ from, to, series }: Dated): WorkStretch => ({
  from,
  to,
  version: series.version,
});

/** Quiet days before the start that Hum has any record of. */
export const quietBefore = ({ series: { quiet } }: Dated): WorkBucketRead[] =>
  quiet?.before.filter(({ records }) => records !== "none") ?? [];
export const quietAfter = ({ series: { quiet } }: Dated): WorkBucketRead[] =>
  quiet?.after ?? [];

/** The days the chart draws. */
export const drawnDays = (report: Dated): ReportDays => ({
  from: quietBefore(report)[0]?.from ?? report.from,
  to: quietAfter(report).at(-1)?.to ?? report.to,
});

/**
 * A kind's count over the dates. Null when none was seen and one may be
 * missing, which is how Hum says it of each bucket.
 */
export const wholeCount = (
  report: Dated,
  kind: WorkMovementKind,
): number | null => {
  const seen = report.figures[kind];
  return seen === 0 &&
    rowsOf(report).some(({ may_be_short }) => may_be_short.includes(kind))
    ? null
    : seen;
};

/** Two counts together: what is known of them, or null when neither is. */
export const knownSum = (a: number | null, b: number | null): number | null =>
  a === null && b === null ? null : (a ?? 0) + (b ?? 0);
