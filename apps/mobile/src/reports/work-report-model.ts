import { t } from "@hum/i18n/mobile";
import { t as sessionText } from "@hum/i18n/session";
import {
  addDays,
  type BacklogChoice,
  type BacklogFilterField,
  type BacklogFilters,
  backlogFilterFields,
  backlogLocationText,
  backlogReportCopy,
  isBacklogOrder,
  isoWeekday,
  type Priority,
  priorities,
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
  type CountedScope,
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

import {
  moveKey,
  type RowChoice,
  type WorkChoice,
} from "./work-report-store.ts";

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
  opens: RowChoice;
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
        opens: { from: bucket.from, size },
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
    ...moves.map(({ kind, sign, count, figure }): SumRow => {
      const known = count !== null;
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
    key: moveKey(row),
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

/* ------------------------------------------------------------ old figures */

/** A filter's record as this phone names it; null where it can't. */
export type FilterName = (
  field: BacklogFilterField,
  id: string,
) => string | null;

/** Whose figures these are, in words. */
export interface FiguresFor {
  text: string;
  spoken: string;
}

/**
 * The dates and filters old figures were for. A filter only the new choice has
 * reads `All assets`, or the old figures would pass for that asset's.
 * `Right now` never follows the dates, so it says only the filters, and
 * nothing while they are the same.
 */
export function figuresFor(
  was: WorkChoice,
  chosen: WorkChoice,
  days: ReportDays,
  today: string,
  nameOf: FilterName,
): { all: FiguresFor; now: FiguresFor | null } {
  const filters = backlogFilterFields.flatMap((field) => {
    const id = was.filters[field];
    if (id !== null) return [scopeText(field, nameOf(field, id))];
    return chosen.filters[field] === null ? [] : [backlogReportCopy.all[field]];
  });
  const say = (parts: string[]): FiguresFor => ({
    text: t("mobile.workReport.figuresFor", { what: parts.join(" · ") }),
    spoken: t("mobile.workReport.figuresFor", { what: parts.join(", ") }),
  });
  const same = backlogFilterFields.every(
    (field) => was.filters[field] === chosen.filters[field],
  );
  return {
    all: say([workDatesText(days, today), ...filters]),
    now: same ? null : say(filters),
  };
}

/* --------------------------------------------------------------- filters */

export type WorkFilterChoices = Record<
  BacklogFilterField,
  readonly BacklogChoice[]
>;

/** What each filter offers: all this phone has at the site, as on the web. */
export function workFilterChoices({
  assets,
  places,
  pathOf,
  people,
  priorityName,
}: {
  assets: readonly { id: string; code: string | null; name: string }[];
  places: readonly { id: string; code: string | null; name: string }[];
  /** The locations over one, from the top. */
  pathOf: (id: string) => Parameters<typeof backlogLocationText>[0];
  people: readonly { id: string; name: string }[];
  priorityName: (priority: Priority) => string;
}): WorkFilterChoices {
  const byName = (a: BacklogChoice, b: BacklogChoice) =>
    (a.detail ?? a.name).localeCompare(b.detail ?? b.name) ||
    (a.code ?? a.id).localeCompare(b.code ?? b.id);
  return {
    asset: assets
      .map(({ id, code, name }) => ({ id, code, name }))
      .sort(byName),
    location: places
      .map((place) => ({
        id: place.id,
        code: place.code,
        name: place.name,
        detail: backlogLocationText([...pathOf(place.id), place]),
      }))
      .sort(byName),
    priority: priorities.map((priority) => ({
      id: String(priority),
      name: priorityName(priority),
    })),
    assignee: people.map(({ id, name }) => ({ id, name })).sort(byName),
  };
}

/** The filters that are on, each in words, in the order they are offered. */
export const filtersOn = (filters: BacklogFilters, nameOf: FilterName) =>
  backlogFilterFields.flatMap((field) => {
    const id = filters[field];
    return id === null
      ? []
      : [{ field, text: scopeText(field, nameOf(field, id)) }];
  });

/* -------------------------------------------------------------- right now */

export interface NowRow {
  what: WorkNowKind | "plan";
  label: string;
  figure: string;
  spoken: string;
  /** Late work there is: in red, with its icon. */
  late: boolean;
}

/**
 * The plan's row opens the whole week, which has no filters. Its spoken name
 * always says so, and its label does under the report's own filters.
 */
export function nowRows(
  now: WorkNowRead,
  filters: BacklogFilters,
  timeZone: string,
): { time: string; rows: NowRow[] } {
  const { time, counts, plan } = workNow(now, timeZone);
  const filtered = Object.values(filters).some((value) => value !== null);
  const planLabel = t("mobile.workReport.plan");
  const whole = `${planLabel} ${sessionText("session.work-report.planOpens")}`;
  const progress =
    plan && plainText(plan.filter(({ strong }: WorkSegment) => strong));
  return {
    time,
    rows: [
      ...counts.map(
        ({ kind, figure, words }): NowRow => ({
          what: kind,
          label: sentence(words),
          figure,
          spoken: [sentence(words), figure].join(", "),
          late: kind === "overdue" && now.overdue > 0,
        }),
      ),
      ...(progress
        ? [
            {
              what: "plan" as const,
              label: filtered ? whole : planLabel,
              figure: progress,
              spoken: [whole, progress].join(", "),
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
 * holds the jobs that were counted. The plan is the one that opens whole: the
 * week has no filters.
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
): NowTarget {
  if (what === "backlog") return { screen: "backlog", filters };
  if (what === "plan") return { screen: "week" };
  const scope = Object.entries(filters).flatMap(([key, id]): CountedScope[] => {
    const field = key as keyof BacklogFilters;
    if (id === null) return [];
    return [
      {
        field,
        ids: field === "location" ? site.placesUnder(id) : new Set([id]),
        label: scopeText(field, site.nameOf(field, id)),
      },
    ];
  });
  if (what === "awaiting_sign_off")
    return { screen: "work", choice: { ...completeWork, scope } };
  const counted: CountedWork = { kind: what, asOf, label: nowWords(what) };
  return { screen: "work", choice: { ...startingChoice, counted, scope } };
}

/**
 * `Asset: Line 3`, as an asset and a location can share a name. One this phone
 * can't name still shows as something to take out.
 */
export const scopeText = (field: keyof BacklogFilters, name: string | null) =>
  field === "priority" && name !== null
    ? name
    : sessionText("session.report.filter.is", {
        field: backlogReportCopy.fields[field],
        values: name ?? sessionText("session.work-report.notKnown"),
      });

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
