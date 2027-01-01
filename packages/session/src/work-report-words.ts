import { t } from "@hum/i18n/session";
import { isBacklogOrder } from "./planner-week.ts";
import { formatLocale } from "./pm-interval-proposal.ts";
import type { ReportDays } from "./report-period.ts";
import {
  addDays,
  dayLabel,
  dayMonth,
  isoWeekday,
  monthShort,
  siteToday,
  WEEKDAY_SHORT,
} from "./schedule.ts";
import { siteClock } from "./sites.ts";
import {
  type WorkBucketSize,
  type WorkMovementKind,
  workBucketDays,
  workMovementKinds,
} from "./work-movement.ts";
import { workOrderStatusLabels } from "./work-order-lifecycle.ts";
import {
  type DatedWorkReport,
  dayCount,
  knownSum,
  rowsOf,
  type WorkBucketRead,
  type WorkDates,
  type WorkEnd,
  type WorkMoveRead,
  type WorkMovesRead,
  type WorkNowRead,
  type WorkPreset,
  type WorkReportRead,
  wholeCount,
} from "./work-report.ts";

/** Every sentence on the Work report, the same on web and phone. */

/** `2,157`. */
const whole = (n: number): string => n.toLocaleString(formatLocale());
const counted = (n: number) => ({ count: n, n: whole(n) });

/** A figure as a cell shows it. Null is never 0. */
export const workFigure = (
  value: number | null,
  records: WorkBucketRead["records"] = "whole",
): string => {
  if (value !== null) return whole(value);
  return records === "none"
    ? t("session.work-report.noRecord")
    : t("session.work-report.notKnown");
};

/** Words and which of them carry the figure. */
export interface WorkSegment {
  text: string;
  strong: boolean;
}

const OPEN = "\u0001";
const CLOSE = "\u0002";
const strong = (text: string) => `${OPEN}${text}${CLOSE}`;

/** Splits a sentence at its marked words, wherever a language puts them. */
const segments = (sentence: string): WorkSegment[] =>
  sentence
    .split(new RegExp(`(${OPEN}[^${CLOSE}]*${CLOSE})`))
    .filter(Boolean)
    .map((text) =>
      text.startsWith(OPEN)
        ? { text: text.slice(1, -1), strong: true }
        : { text, strong: false },
    );

export const plainText = (words: readonly WorkSegment[]): string =>
  words.map(({ text }) => text).join("");

/* ------------------------------------------------------------------- days */

/** Adds the year when the day isn't in this one. */
const inYear = (text: string, day: string, today: string): string =>
  day.slice(0, 4) === today.slice(0, 4)
    ? text
    : t("session.work-report.dayYear", { day: text, year: day.slice(0, 4) });

/** `13 Dec`. */
const shortDate = (day: string, today: string) =>
  inYear(dayMonth(day), day, today);
/** `Sun 13 Dec`. */
export const workDay = (day: string, today: string): string =>
  inYear(dayLabel(day), day, today);

const monthName = (day: string, today: string) =>
  inYear(monthShort(day), day, today);

const range = (from: string, to: string) =>
  t("session.work-report.range", { from, to });

/** `30 Nov to 29 Dec`; one day has its weekday. */
export const workDatesText = (
  { from, to }: ReportDays,
  today: string,
): string =>
  from === to
    ? workDay(from, today)
    : range(shortDate(from, today), shortDate(to, today));

/** `21 to 27 Dec`: the month once, when both days share it. */
function tightRange({ from, to }: ReportDays, today: string): string {
  if (from === to) return shortDate(from, today);
  return from.slice(0, 7) === to.slice(0, 7)
    ? range(String(Number(from.slice(8))), shortDate(to, today))
    : workDatesText({ from, to }, today);
}

/** `Mon 21 to Sun 27 Dec`. */
function weekText({ from, to }: ReportDays, today: string): string {
  if (from === to) return workDay(from, today);
  return from.slice(0, 7) === to.slice(0, 7)
    ? range(
        `${WEEKDAY_SHORT[isoWeekday(from) - 1]} ${Number(from.slice(8))}`,
        workDay(to, today),
      )
    : range(workDay(from, today), workDay(to, today));
}

/** The day Hum's records start, for a site that has any. */
export const recordedDay = (
  report: DatedWorkReport,
  timeZone: string,
): string | null =>
  report.figures.recorded_from === null
    ? null
    : siteToday(new Date(report.figures.recorded_from), timeZone);

export interface WorkDaysAt {
  today: string;
  recorded: string | null;
  /** Days before the first record that hold moves, or may: an import can date work earlier. */
  movedBefore: ReportDays[];
}

/** The dates from the first record, when it came after they began and no move did. */
const recordedDates = (
  { from, to }: ReportDays,
  { recorded, movedBefore }: Pick<WorkDaysAt, "recorded" | "movedBefore">,
): ReportDays =>
  recorded !== null &&
  recorded > from &&
  recorded <= to &&
  !movedBefore.some((days) => days.from <= to && days.to >= from)
    ? { from: recorded, to }
    : { from, to };

/** By the smallest size Hum sent. A bucket with both sides of the first record can't tell. */
function movedBefore(report: DatedWorkReport, recorded: string): ReportDays[] {
  const [finest] = report.series.sizes.toSorted(
    (a, b) => b.buckets.length - a.buckets.length,
  );
  return (finest?.buckets ?? []).filter(
    (bucket) =>
      bucket.from < recorded && workMovementKinds.some((kind) => bucket[kind]),
  );
}

export const workDaysAt = ({
  as_of,
  time_zone,
  report,
}: WorkReportRead): WorkDaysAt => {
  const recorded = report && recordedDay(report, time_zone);
  return {
    today: siteToday(new Date(as_of), time_zone),
    recorded,
    movedBefore:
      report && recorded !== null ? movedBefore(report, recorded) : [],
  };
};

const wholeMonth = ({ from, to, running }: WorkBucketRead): boolean => {
  const [month] = workBucketDays(
    `${from.slice(0, 7)}-01`,
    addDays(from, 31),
    "month",
  );
  return month?.from === from && (running || month.to === to);
};

/** A row's name: `Sun 13 Dec`, `21 to 27 Dec`, `Dec, so far`. */
export function workRowText(
  bucket: WorkBucketRead,
  size: WorkBucketSize,
  at: WorkDaysAt,
): string {
  const { today } = at;
  const days = bucket.records === "part" ? recordedDates(bucket, at) : bucket;
  // A day has no part to name, but it can still start at the first record.
  const partial =
    bucket.records === "part" &&
    (days.from > bucket.from || bucket.from === at.recorded);
  const period =
    size === "day"
      ? workDay(bucket.from, today)
      : size === "month" && days.from === bucket.from && wholeMonth(bucket)
        ? monthName(bucket.from, today)
        : tightRange(days, today);
  const from = partial
    ? t("session.work-report.fromFirst", { period })
    : period;
  return bucket.running
    ? t("session.work-report.soFar", { period: from })
    : from;
}

/** The words under a chart label. */
export const workAxisText = (
  day: string,
  size: WorkBucketSize,
  today: string,
): string => (size === "month" ? monthName(day, today) : shortDate(day, today));

/** Over the list of jobs: the whole dates, or the chosen row. */
export function workJobsTitle(
  report: DatedWorkReport,
  row: WorkBucketRead | null,
  size: WorkBucketSize,
  at: WorkDaysAt,
): string {
  const { today } = at;
  if (!row) return workDatesText(recordedDates(report, at), today);
  const days = recordedDates(row, at);
  return size === "month" ? workDatesText(days, today) : weekText(days, today);
}

const PRESET_WORDS: Record<WorkPreset, () => string> = {
  days30: () => t("session.work-report.preset.days30"),
  today: () => t("session.work-report.preset.today"),
  week: () => t("session.work-report.preset.week"),
  month: () => t("session.work-report.preset.month"),
  days84: () => t("session.work-report.preset.days84"),
  year: () => t("session.work-report.preset.year"),
};
export const workDatesName = (dates: WorkDates): string =>
  typeof dates === "string"
    ? PRESET_WORDS[dates]()
    : t("session.work-report.preset.custom");

/** By an end while it moves: `From Mon 7 Dec, 23 days`. */
export function workEndTip(
  end: WorkEnd,
  dates: ReportDays,
  today: string,
): string {
  const days = counted(dayCount(dates));
  return end === "start"
    ? t("session.work-report.tipFrom", {
        ...days,
        day: workDay(dates.from, today),
      })
    : t("session.work-report.tipTo", {
        ...days,
        day: workDay(dates.to, today),
      });
}

/** The menu's heading: `From Mon 30 Nov`. */
export const workEndTitle = (
  end: WorkEnd,
  dates: ReportDays,
  today: string,
): string =>
  end === "start"
    ? t("session.work-report.fromDay", { day: workDay(dates.from, today) })
    : t("session.work-report.toDay", { day: workDay(dates.to, today) });

/* ----------------------------------------------------------------- answer */

const came = (report: DatedWorkReport) =>
  knownSum(wholeCount(report, "new"), wholeCount(report, "returned"));
const went = (report: DatedWorkReport) =>
  knownSum(wholeCount(report, "finished"), wholeCount(report, "cancelled"));
const cameText = (n: number) => t("session.work-report.came", counted(n));
const wentText = (n: number) => t("session.work-report.went", counted(n));

/** `28 unfinished, up 10`. Says no change when either side isn't known. */
export function workHeadline(
  report: DatedWorkReport,
  { today }: WorkDaysAt,
): string {
  const { opening, closing } = report.figures;
  if (closing === null) {
    const [inward, outward] = [came(report), went(report)];
    return inward === null || outward === null
      ? t("session.work-report.headline.unknown")
      : t("session.work-report.headline.moves", {
          came: cameText(inward),
          went: wentText(outward),
        });
  }
  const unfinished = report.ended
    ? t("session.work-report.headline.unfinishedOn", {
        n: whole(closing),
        day: shortDate(report.to, today),
      })
    : t("session.work-report.headline.unfinished", { n: whole(closing) });
  if (opening === null) return unfinished;
  const change = closing - opening;
  if (change === 0)
    return t("session.work-report.headline.same", { unfinished });
  const n = whole(Math.abs(change));
  return change > 0
    ? t("session.work-report.headline.up", { unfinished, n })
    : t("session.work-report.headline.down", { unfinished, n });
}

/** `Since Mon 30 Nov, 52 came in and 42 went out`. Null when it can't be said. */
export function workWhy(
  report: DatedWorkReport,
  at: WorkDaysAt,
): WorkSegment[] | null {
  const { today } = at;
  const [inward, outward] = [came(report), went(report)];
  if (inward === null || outward === null) return null;
  const figures = {
    came: strong(cameText(inward)),
    went: strong(wentText(outward)),
  };
  const { from } = recordedDates(report, at);
  const day = workDay(from, today);
  if (!report.ended)
    return segments(t("session.work-report.why.since", { day, ...figures }));
  return segments(
    from === report.from
      ? t("session.work-report.why.days", {
          ...counted(dayCount(report)),
          ...figures,
        })
      : t("session.work-report.why.from", { day, ...figures }),
  );
}

const MOVED_WORDS: Record<WorkMovementKind, (n: number) => string> = {
  new: (count) => t("session.work-report.sum.new", { count }),
  returned: (count) => t("session.work-report.sum.returned", { count }),
  finished: (count) => t("session.work-report.sum.finished", { count }),
  cancelled: (count) => t("session.work-report.sum.cancelled", { count }),
};

export interface WorkSum {
  start: { figure: string; words: string };
  moves: {
    kind: WorkMovementKind;
    /** Null when an end isn't known: then nothing can be added up. */
    sign: "+" | "−" | null;
    /** Null when Hum can't tell: `figure` then says so, and no name may say 0. */
    count: number | null;
    figure: string;
    words: string;
  }[];
  end: { figure: string; words: string };
  known: boolean;
}

/** `18 at the start + 50 new + 2 returned − 40 finished − 2 cancelled = 28 now`. */
export function workSum(
  report: DatedWorkReport,
  { today }: WorkDaysAt,
): WorkSum {
  const { state, opening, closing } = report.figures;
  const known = state === "known";
  return {
    known,
    start: {
      figure: workFigure(opening),
      words: t("session.work-report.sum.start"),
    },
    moves: workMovementKinds.map((kind) => {
      const count = wholeCount(report, kind);
      return {
        kind,
        sign: !known ? null : kind === "new" || kind === "returned" ? "+" : "−",
        count,
        figure: workFigure(count),
        words: MOVED_WORDS[kind](count ?? 0),
      };
    }),
    end: {
      figure: workFigure(closing),
      words: report.ended
        ? t("session.work-report.sum.end", {
            day: shortDate(report.to, today),
          })
        : t("session.work-report.sum.now"),
    },
  };
}

const byJobs = (moves: string, jobs: number) =>
  t("session.work-report.by", {
    moves,
    jobs: t("session.work-report.jobs", counted(jobs)),
  });
const movesText = (n: number) => t("session.work-report.moves", counted(n));
const finishesText = (n: number) =>
  t("session.work-report.finishes", counted(n));

/** Tells moves from jobs, and says what Hum can't. Null with nothing to say. */
export function workNote(
  report: DatedWorkReport,
  at: WorkDaysAt,
): string | null {
  const { today, recorded } = at;
  const { figures } = report;
  const { jobs, why, finished } = figures;
  const total = workMovementKinds.reduce((sum, kind) => sum + figures[kind], 0);
  const moves = byJobs(movesText(total), jobs.moved);
  const finishes = byJobs(finishesText(finished), jobs.finished);
  const notes: string[] = [];
  const day =
    why === "before_history" && recorded !== null
      ? workDay(recorded, today)
      : null;
  if (day !== null && total > 0 && recordedDates(report, at).from === recorded)
    notes.push(
      wholeCount(report, "finished") === null
        ? t("session.work-report.note.beforeMoves", { day, moves })
        : t("session.work-report.note.before", { day, moves, finishes }),
    );
  else {
    if (day !== null)
      notes.push(t("session.work-report.note.beforeOnly", { day }));
    if (total > 0) {
      notes.push(t("session.work-report.note.moves", { moves }));
      const repeats = finished - jobs.finished;
      if (finished > 0)
        notes.push(
          repeats === 0
            ? t("session.work-report.note.finishes", { finishes })
            : repeats === 1
              ? t("session.work-report.note.twice", { finishes })
              : t("session.work-report.note.repeats", {
                  finishes,
                  n: whole(repeats),
                }),
        );
    }
  }
  if (jobs.unplaced > 0)
    notes.push(t("session.work-report.note.undated", counted(jobs.unplaced)));
  return notes.join(" ") || null;
}

export const workUnitText = (size: WorkBucketSize): string =>
  ({
    day: () => t("session.work-report.unit.day"),
    week: () => t("session.work-report.unit.week"),
    month: () => t("session.work-report.unit.month"),
  })[size]();

export const workShowAllText = (size: WorkBucketSize, rows: number): string => {
  const n = whole(rows);
  return {
    day: () => t("session.work-report.showAll.day", { n }),
    week: () => t("session.work-report.showAll.week", { n }),
    month: () => t("session.work-report.showAll.month", { n }),
  }[size]();
};

export const workKindText = (kind: WorkMovementKind | null): string =>
  ({
    all: () => t("session.work-report.kind.all"),
    new: () => t("session.work-report.kind.new"),
    returned: () => t("session.work-report.kind.returned"),
    finished: () => t("session.work-report.kind.finished"),
    cancelled: () => t("session.work-report.kind.cancelled"),
  })[kind ?? "all"]();

/** What a figure that opens its jobs is called: `6 finished, 21 to 27 Dec`. */
export const workFigureName = (
  value: number | null,
  records: WorkBucketRead["records"],
  kind: WorkMovementKind,
  period: string,
): string =>
  t("session.work-report.openFigure", {
    n: workFigure(value, records),
    kind: MOVED_WORDS[kind](value ?? 0),
    period,
  });

/* ------------------------------------------------------------------- jobs */

const KIND_COUNTS: Record<WorkMovementKind, (n: number) => string> = {
  new: (n) => t("session.work-report.newJobs", counted(n)),
  returned: (n) => t("session.work-report.returns", counted(n)),
  finished: finishesText,
  cancelled: (n) => t("session.work-report.cancellations", counted(n)),
};

/** The lines under the list's title. `now` when its dates run to now. */
export function workJobsCounts(
  { totals }: WorkMovesRead,
  kind: WorkMovementKind | null,
  now: boolean,
): string[] {
  const { moves, jobs } = totals[kind ?? "all"];
  const count =
    moves === null || jobs === null
      ? t("session.work-report.countsUnknown")
      : kind === "new"
        ? // A job is new once, so moves and jobs are the same number.
          KIND_COUNTS.new(moves)
        : byJobs(kind ? KIND_COUNTS[kind](moves) : movesText(moves), jobs);
  if (kind) return [count];
  const { unfinished_before, unfinished_after } = totals;
  const before =
    unfinished_before === null
      ? t("session.work-report.before.unknown")
      : t("session.work-report.before.known", { n: whole(unfinished_before) });
  const n = unfinished_after === null ? null : whole(unfinished_after);
  const after =
    n === null
      ? t("session.work-report.after.unknown")
      : now
        ? t("session.work-report.after.now", { n })
        : t("session.work-report.after.known", { n });
  return [count, t("session.work-report.beforeAfter", { before, after })];
}

/** In place of the list when it has no rows. Says nothing moved only when Hum knows. */
export function workJobsEmpty(
  totals: WorkMovesRead["totals"],
  kind: WorkMovementKind | null,
): string {
  if (totals[kind ?? "all"].moves === null) return workFigure(null);
  return kind
    ? t("session.work-report.noKind")
    : t("session.work-report.noMoves");
}

export const workMoreText = (left: number): string =>
  t("session.work-report.showMore", { n: whole(left) });

/** `Sun 27 Dec, 13:40`, on the site's clock. */
export function workMoveTime(
  at: string | null,
  timeZone: string,
  today: string,
): string {
  if (at === null) return t("session.work-report.noDate");
  const day = siteToday(new Date(at), timeZone);
  return `${workDay(day, today)}, ${siteClock(at, timeZone)}`;
}

/** Its status today, in the words Hum uses for work that waits. */
export const workStatusText = (row: WorkMoveRead): string =>
  isBacklogOrder(row)
    ? t("session.work-report.inBacklog")
    : row.status === "complete"
      ? t("session.work-report.waiting")
      : workOrderStatusLabels[row.status];

const PATH_FIRST: Record<WorkMovementKind, (day: string) => string> = {
  new: (day) => t("session.work-report.path.first.new", { day }),
  returned: (day) => t("session.work-report.path.first.returned", { day }),
  finished: (day) => t("session.work-report.path.first.finished", { day }),
  cancelled: (day) => t("session.work-report.path.first.cancelled", { day }),
};
const PATH_THEN: Record<WorkMovementKind, (day: string) => string> = {
  new: (day) => t("session.work-report.path.then.new", { day }),
  returned: (day) => t("session.work-report.path.then.returned", { day }),
  finished: (day) => t("session.work-report.path.then.finished", { day }),
  cancelled: (day) => t("session.work-report.path.then.cancelled", { day }),
};
const PATH_AGAIN: Record<WorkMovementKind, (day: string) => string> = {
  new: (day) => t("session.work-report.path.again.new", { day }),
  returned: (day) => t("session.work-report.path.again.returned", { day }),
  finished: (day) => t("session.work-report.path.again.finished", { day }),
  cancelled: (day) => t("session.work-report.path.again.cancelled", { day }),
};

/** `New Thu 3 Dec, finished Wed 9 Dec, returned Fri 11 Dec, finished again Sat 12 Dec.` */
export function workPath(
  { moves, unfinished_at_start: began }: WorkMoveRead,
  timeZone: string,
  today: string,
): string {
  const seen = new Set<WorkMovementKind>();
  const steps: string[] = [];
  // Work comes back only after it was finished, so that much is certain.
  if (moves[0]?.kind === "returned") {
    steps.push(t("session.work-report.path.finishedBefore"));
    seen.add("finished");
  } else if (began) steps.push(t("session.work-report.path.unfinishedBefore"));
  for (const { kind, at } of moves) {
    const day =
      at === null
        ? t("session.work-report.noDate")
        : workDay(siteToday(new Date(at), timeZone), today);
    const words = !steps.length
      ? PATH_FIRST
      : seen.has(kind)
        ? PATH_AGAIN
        : PATH_THEN;
    steps.push(words[kind](day));
    seen.add(kind);
  }
  return t("session.work-report.path.end", {
    path: steps.reduce((first, next) =>
      t("session.work-report.path.join", { first, next }),
    ),
  });
}

/* -------------------------------------------------------------- right now */

export const workNowKinds = [
  "unfinished",
  "overdue",
  "on_hold",
  "backlog",
  "awaiting_sign_off",
] as const;
export type WorkNowKind = (typeof workNowKinds)[number];

const NOW_WORDS: Record<WorkNowKind, (count: number) => string> = {
  unfinished: (count) =>
    t("session.work-report.nowCount.unfinished", { count }),
  overdue: (count) => t("session.work-report.nowCount.overdue", { count }),
  on_hold: (count) => t("session.work-report.nowCount.on_hold", { count }),
  backlog: (count) => t("session.work-report.nowCount.backlog", { count }),
  awaiting_sign_off: (count) =>
    t("session.work-report.nowCount.awaiting_sign_off", { count }),
};

export interface WorkNowText {
  time: string;
  counts: { kind: WorkNowKind; figure: string; words: string }[];
  /** Null when this week's plan isn't locked. */
  plan: WorkSegment[] | null;
}

export function workNow(now: WorkNowRead, timeZone: string): WorkNowText {
  const today = siteToday(new Date(now.as_of), timeZone);
  const { locked_plan: plan } = now;
  return {
    time: workMoveTime(now.as_of, timeZone, today),
    counts: workNowKinds.map((kind) => ({
      kind,
      figure: whole(now[kind]),
      words: NOW_WORDS[kind](now[kind]),
    })),
    plan:
      plan &&
      segments(
        t("session.work-report.plan", {
          progress: strong(
            t("session.work-report.planProgress", {
              done: whole(plan.finished),
              n: whole(plan.planned),
            }),
          ),
        }),
      ),
  };
}

/* ------------------------------------------------------------------- file */

/** The table as a file: every row, newest first, with its dates in full. */
export function workFileRows(
  report: DatedWorkReport,
  size: WorkBucketSize,
  at: WorkDaysAt,
): string[][] {
  const figure = (bucket: WorkBucketRead, value: number | null) =>
    value === null ? workFigure(null, bucket.records) : String(value);
  return [
    [
      workUnitText(size),
      t("session.work-report.file.from"),
      t("session.work-report.file.to"),
      ...workMovementKinds.map(workKindText),
      t("session.work-report.atEnd"),
    ],
    ...rowsOf(report)
      .toReversed()
      .map((bucket) => [
        workRowText(bucket, size, at),
        bucket.from,
        bucket.to,
        ...workMovementKinds.map((kind) => figure(bucket, bucket[kind])),
        figure(bucket, bucket.closing),
      ]),
  ];
}

export const workFileName = ({ from, to }: ReportDays): string =>
  t("session.work-report.file.name", { from, to });
