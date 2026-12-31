import { t } from "@hum/i18n/mobile";
import { t as sessionText } from "@hum/i18n/session";
import {
  addDays,
  type BacklogFilters,
  isBacklogOrder,
  isoWeekday,
} from "@hum/session";
import type { ReportDays } from "@hum/session/report-period";
import {
  type WorkMovementKind,
  workMovementKinds,
} from "@hum/session/work-movement";
import {
  type DatedWorkReport,
  dayCount,
  rowsOf,
  type WorkBucketRead,
  type WorkDates,
  type WorkMoveRead,
  type WorkMoveTotalsRead,
  type WorkNowRead,
  type WorkPreset,
  wholeCount,
  workDays,
  workFilterCount,
  workRowSize,
} from "@hum/session/work-report";
import {
  plainText,
  type WorkDaysAt,
  type WorkNowKind,
  type WorkSegment,
  workDatesText,
  workDay,
  workFigure,
  workHeadline,
  workKindText,
  workMoveTime,
  workNow,
  workPath,
  workRowText,
  workStatusText,
  workSum,
  workWhy,
} from "@hum/session/work-report-words";
import { workOrderStatusIcon } from "@hum/tokens";
import type { IconName } from "../shell/icons";
import {
  type CountedWork,
  completeWork,
  type ListChoice,
  startingChoice,
} from "../work-orders/list.ts";

/* ------------------------------------------------------------------- rows */

const KIND_WORDS: Record<WorkMovementKind, (count: number) => string> = {
  new: (count) => sessionText("session.work-report.sum.new", { count }),
  returned: (count) =>
    sessionText("session.work-report.sum.returned", { count }),
  finished: (count) =>
    sessionText("session.work-report.sum.finished", { count }),
  cancelled: (count) =>
    sessionText("session.work-report.sum.cancelled", { count }),
};

/** A label that starts its row. */
const sentence = (words: string): string =>
  words.charAt(0).toLocaleUpperCase() + words.slice(1);

/**
 * `12 new, 6 finished`. A kind Hum can't count says so, and a stretch it has
 * no count for at all is never `No moves`.
 */
export function splitText(bucket: WorkBucketRead): string {
  const unknown = workMovementKinds.filter((kind) => bucket[kind] === null);
  if (unknown.length === workMovementKinds.length)
    return workFigure(null, bucket.records);
  const known = workMovementKinds.flatMap((kind) => {
    const count = bucket[kind];
    return count ? [`${workFigure(count)} ${KIND_WORDS[kind](count)}`] : [];
  });
  const words = [
    ...known,
    ...unknown.map((kind) =>
      t("mobile.workReport.kindUnknown", { kind: KIND_WORDS[kind](0) }),
    ),
  ];
  return words.join(", ") || t("mobile.workReport.noMoves");
}

export interface PeriodRow {
  key: string;
  period: string;
  split: string;
  /** Unfinished at the end, as the row shows it. */
  figure: string;
  known: boolean;
  /** The figure in a sentence, for the largest text and a screen reader. */
  end: string;
  spoken: string;
}

/** The exact figures, newest first. */
export function periodRows(
  report: DatedWorkReport,
  at: WorkDaysAt,
): PeriodRow[] {
  const size = workRowSize(dayCount(report));
  return rowsOf(report)
    .toReversed()
    .map((bucket) => {
      const period = workRowText(bucket, size, at);
      const split = splitText(bucket);
      const figure = workFigure(bucket.closing, bucket.records);
      const end =
        bucket.closing === null
          ? t("mobile.workReport.atEndUnknown", { figure })
          : t("mobile.workReport.atEnd", { n: figure });
      return {
        key: bucket.from,
        period,
        split,
        figure,
        known: bucket.closing !== null,
        end,
        spoken: [period, split, end].join(", "),
      };
    });
}

export interface SumRow {
  /** Null for the start and the end, which open nothing. */
  kind: WorkMovementKind | null;
  label: string;
  figure: string;
  known: boolean;
  spoken: string;
}

/** The sum as rows: the start, the four moves and the end. */
export function sumRows(report: DatedWorkReport, at: WorkDaysAt): SumRow[] {
  const { start, moves, end } = workSum(report, at);
  const side = (
    { figure, words }: { figure: string; words: string },
    value: number | null,
  ): SumRow => {
    const label = t("mobile.workReport.unfinishedWhen", { when: words });
    return {
      kind: null,
      label,
      figure,
      known: value !== null,
      spoken: [label, figure].join(", "),
    };
  };
  return [
    side(start, report.figures.opening),
    ...moves.map(({ kind, sign, figure }): SumRow => {
      const known = wholeCount(report, kind) !== null;
      const label = workKindText(kind);
      return {
        kind,
        label,
        figure: sign && known ? `${sign} ${figure}` : figure,
        known,
        spoken: [label, figure].join(", "),
      };
    }),
    side(end, report.figures.closing),
  ];
}

/** The chart in words. Its rows and the sum below say every figure. */
export function chartText(report: DatedWorkReport, at: WorkDaysAt): string {
  const { start, end } = workSum(report, at);
  const why = workWhy(report, at);
  const none = rowsOf(report).filter(({ records }) => records === "none");
  const [first] = none;
  const last = none.at(-1);
  return [
    sessionText("session.work-report.chart"),
    workDatesText(report, at.today),
    workHeadline(report, at),
    ...(why ? [plainText(why)] : []),
    ...[start, end].map(
      ({ figure, words }) =>
        `${t("mobile.workReport.unfinishedWhen", { when: words })}, ${figure}`,
    ),
    ...(first && last
      ? [
          t("mobile.workReport.noRecordFrom", {
            dates: workDatesText({ from: first.from, to: last.to }, at.today),
          }),
        ]
      : []),
  ].join(". ");
}

/* ------------------------------------------------------------------- jobs */

export interface KindChoice {
  kind: WorkMovementKind | null;
  name: string;
  /** Left out until the list has said how many moves there are in all. */
  figure: string | null;
}

/**
 * The kinds a list can be narrowed to. One with no moves is left out unless it
 * is chosen; one Hum can't count stays, and says so.
 */
export function kindChoices(
  report: DatedWorkReport,
  row: WorkBucketRead | null,
  totals: WorkMoveTotalsRead | null,
  chosen: WorkMovementKind | null,
): KindChoice[] {
  const countOf = (kind: WorkMovementKind) =>
    totals ? totals[kind].moves : row ? row[kind] : wholeCount(report, kind);
  return [
    {
      kind: null,
      name: workKindText(null),
      figure: totals && workFigure(totals.all.moves),
    },
    ...workMovementKinds
      .filter((kind) => countOf(kind) !== 0 || kind === chosen)
      .map((kind) => ({
        kind,
        name: workKindText(kind),
        figure: workFigure(countOf(kind)),
      })),
  ];
}

export interface JobRow {
  key: string;
  id: string;
  title: string;
  move: string;
  when: string;
  place: string | null;
  icon: IconName;
  status: string;
  path: string | null;
  spoken: string;
}

const statusIcon = (row: WorkMoveRead): IconName =>
  isBacklogOrder(row)
    ? "status-approved"
    : row.status === "complete"
      ? "clock"
      : workOrderStatusIcon[row.status];

export function jobRow(
  row: WorkMoveRead,
  {
    kind,
    timeZone,
    today,
  }: { kind: WorkMovementKind | null; timeZone: string; today: string },
): JobRow {
  const move = workKindText(row.kind);
  const when = workMoveTime(row.at, timeZone, today);
  const place = (row.asset ?? row.location)?.name ?? null;
  const status = workStatusText(row);
  const path = kind === "returned" ? workPath(row, timeZone, today) : null;
  return {
    key: `${row.id}:${row.index}`,
    id: row.id,
    title: row.title,
    move,
    when,
    place,
    icon: statusIcon(row),
    status,
    path,
    spoken: [
      row.title,
      `${move} ${when}`,
      place,
      `${sessionText("session.work-report.now")} ${status}`,
      path,
    ]
      .filter(Boolean)
      .join(", "),
  };
}

/* -------------------------------------------------------------- right now */

export interface NowRow {
  what: WorkNowKind | "plan";
  label: string;
  figure: string;
  /** Late work there is: in red, with its icon. */
  late: boolean;
}

export function nowRows(
  now: WorkNowRead,
  timeZone: string,
): { time: string; rows: NowRow[] } {
  const { time, counts, plan } = workNow(now, timeZone);
  return {
    time,
    rows: [
      ...counts.map(
        ({ kind, figure, words }): NowRow => ({
          what: kind,
          label: sentence(words),
          figure,
          late: kind === "overdue" && now.overdue > 0,
        }),
      ),
      ...(plan
        ? [
            {
              what: "plan" as const,
              label: t("mobile.workReport.plan"),
              figure: plainText(
                plan.filter(({ strong }: WorkSegment) => strong),
              ),
              late: false,
            },
          ]
        : []),
    ],
  };
}

/** Where a `Right now` row goes, with what the list there must keep to. */
export type NowTarget =
  | { screen: "backlog"; filters: BacklogFilters }
  | { screen: "week" }
  | { screen: "work"; choice: ListChoice };

/**
 * The list behind a `Right now` count, under the report's own filters, so it
 * holds the jobs that were counted. Null where no list on the phone can: the
 * week shows the whole plan, whatever the filters.
 */
export function nowTarget(
  what: WorkNowKind | "plan",
  filters: BacklogFilters,
  asOf: string,
  site: {
    /** The location and every one under it. */
    placesUnder: (id: string) => ReadonlySet<string>;
    nameOf: (field: keyof BacklogFilters, id: string) => string | null;
  },
): NowTarget | null {
  const filtered = workFilterCount(filters) > 0;
  if (what === "backlog") return { screen: "backlog", filters };
  if (what === "plan") return filtered ? null : { screen: "week" };
  if (what === "awaiting_sign_off" && !filtered)
    return { screen: "work", choice: completeWork };
  const names = Object.entries(filters).flatMap(([field, id]) =>
    id === null ? [] : (site.nameOf(field as keyof BacklogFilters, id) ?? []),
  );
  const words = nowWords(what);
  const counted: CountedWork = {
    kind: what,
    asOf,
    asset: filters.asset,
    places:
      filters.location === null ? null : site.placesUnder(filters.location),
    priority: filters.priority === null ? null : Number(filters.priority),
    assignee: filters.assignee,
    label: names.length
      ? t("mobile.workReport.narrowed", {
          what: words,
          names: names.join(", "),
        })
      : words,
  };
  return { screen: "work", choice: { ...startingChoice, counted } };
}

const nowWords = (kind: CountedWork["kind"]): string => {
  const count = 2;
  return sentence(
    {
      unfinished: () =>
        sessionText("session.work-report.nowCount.unfinished", { count }),
      overdue: () =>
        sessionText("session.work-report.nowCount.overdue", { count }),
      on_hold: () =>
        sessionText("session.work-report.nowCount.on_hold", { count }),
      awaiting_sign_off: () =>
        sessionText("session.work-report.nowCount.awaiting_sign_off", {
          count,
        }),
    }[kind](),
  );
};

/* ------------------------------------------------------------------ dates */

/** What the dates sheet holds until `Show` is pressed. */
export interface DatesDraft extends ReportDays {
  /** The ready-made dates it stands for, which move on with the calendar. */
  preset: WorkPreset | null;
  end: "from" | "to";
  /** The month on the calendar, as its first day. */
  month: string;
}

export const FIRST_PRESETS: readonly WorkPreset[] = ["days30", "month"];

const monthOf = (day: string): string => `${day.slice(0, 7)}-01`;

export function openDatesDraft(dates: WorkDates, today: string): DatesDraft {
  const days = workDays(dates, today);
  return {
    ...days,
    preset: typeof dates === "string" ? dates : null,
    end: "from",
    month: monthOf(days.from),
  };
}

export const pickPreset = (preset: WorkPreset, today: string): DatesDraft =>
  openDatesDraft(preset, today);

export const pickEnd = (
  draft: DatesDraft,
  end: DatesDraft["end"],
): DatesDraft => ({ ...draft, end, month: monthOf(draft[end]) });

/** A day for the end being chosen. The other end gives way rather than cross. */
export function pickDay(draft: DatesDraft, day: string): DatesDraft {
  const picked = { ...draft, preset: null };
  return draft.end === "from"
    ? {
        ...picked,
        from: day,
        to: day > draft.to ? day : draft.to,
        end: "to",
      }
    : { ...picked, to: day, from: day < draft.from ? day : draft.from };
}

export const draftDates = ({ preset, from, to }: DatesDraft): WorkDates =>
  preset ?? { from, to };

/** The month before or after. Null past today's, or before the first record. */
export function monthStep(
  month: string,
  way: "previous" | "next",
  { today, recorded }: WorkDaysAt,
): string | null {
  const to =
    way === "previous"
      ? monthOf(addDays(month, -1))
      : monthOf(addDays(month, 31));
  if (way === "next") return to > today ? null : to;
  return recorded !== null && to < monthOf(recorded) ? null : to;
}

export interface CalendarDay {
  day: string;
  number: string;
  mark: "only" | "from" | "to" | "between" | null;
  /** To come, or before Hum's first record: it can't be chosen. */
  off: "later" | "no_record" | null;
  spoken: string;
}

/** The month in weeks from Monday; null is a day of another month. */
export function calendarWeeks(
  { from, to, month }: DatesDraft,
  { today, recorded }: WorkDaysAt,
): (CalendarDay | null)[][] {
  const cells: (CalendarDay | null)[] = Array.from(
    { length: isoWeekday(month) - 1 },
    () => null,
  );
  for (
    let day = month;
    day.slice(0, 7) === month.slice(0, 7);
    day = addDays(day, 1)
  ) {
    const off =
      day > today
        ? "later"
        : recorded !== null && day < recorded
          ? "no_record"
          : null;
    const mark =
      day === from && day === to
        ? "only"
        : day === from
          ? "from"
          : day === to
            ? "to"
            : day > from && day < to
              ? "between"
              : null;
    const name = workDay(day, today);
    cells.push({
      day,
      number: String(Number(day.slice(8))),
      mark,
      off,
      spoken:
        off === "no_record"
          ? t("mobile.workReport.day.noRecord", { day: name })
          : mark === "only"
            ? t("mobile.workReport.day.only", { day: name })
            : mark === "from"
              ? t("mobile.workReport.day.start", { day: name })
              : mark === "to"
                ? t("mobile.workReport.day.end", { day: name })
                : mark === "between"
                  ? t("mobile.workReport.day.between", { day: name })
                  : name,
    });
  }
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, week) =>
    cells.slice(week * 7, week * 7 + 7),
  );
}
