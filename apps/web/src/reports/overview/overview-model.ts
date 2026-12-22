import {
  addDays,
  type Backlog,
  type BacklogAnswer,
  type BacklogJudgement,
  type BacklogOrder,
  type BacklogSort,
  type BacklogView,
  backlogChoices,
  backlogReport,
  daysBetween,
  filterBacklog,
  labourTotal,
  openingBacklogView,
  PM_COUNTED_OUTCOMES,
  type PmComplianceAnswer,
  type PmComplianceCycle,
  type PmComplianceRange,
  type PmCountedOutcome,
  pmComplianceScopeCycles,
  priorities,
  type ReportOverviewBreakdown,
  type ReportOverviewSettings,
  siteToday,
  type WorkOrder,
} from "@hum/session";

export const overviewWeeks = [4, 8, 12] as const;
export type OverviewWeeks = (typeof overviewWeeks)[number];
export type OverviewRecords = "open" | "pm";

export const overviewAges = [
  { id: "week", from: 0, to: 7 },
  { id: "fortnight", from: 8, to: 14 },
  { id: "month", from: 15, to: 28 },
  { id: "older", from: 29, to: null },
  { id: "unknown", from: null, to: null },
] as const;
export type OverviewAge = (typeof overviewAges)[number]["id"];

export interface OverviewSort {
  readonly field: BacklogSort["field"] | "opened";
  readonly direction: "asc" | "desc";
}

export interface OverviewPmSort {
  readonly field: "pm" | "due" | "result";
  readonly direction: "asc" | "desc";
}

/** What a person has chosen on the report, and what a saved view keeps. */
export interface OverviewView {
  readonly weeks: OverviewWeeks;
  readonly backlog: BacklogView;
  /** Lists work opened on or before this many weeks ago. */
  readonly openedBy: number | null;
  readonly age: OverviewAge | null;
  /** Set while the opened date orders the list, in place of Backlog's own sort. */
  readonly openedSort: OverviewSort["direction"] | null;
  readonly records: OverviewRecords;
  readonly pmSort: OverviewPmSort;
}

export const openingOverviewView: OverviewView = {
  weeks: 12,
  backlog: openingBacklogView,
  openedBy: null,
  age: null,
  openedSort: null,
  records: "open",
  pmSort: { field: "result", direction: "desc" },
};

/** When each open work order was opened, from its own record. */
export type OverviewOpened = ReadonlyMap<string, { at: number; day: string }>;

export interface OverviewOpenedOn {
  day: string;
  days: number;
}
export type OverviewOpenedLookup = (id: string) => OverviewOpenedOn | null;

/** The rows on screen, in their order, for a file. */
export type OverviewExport =
  | {
      records: "open";
      orders: readonly BacklogOrder[];
      /** Null while the opened dates aren't loaded, and the column isn't shown. */
      openedOn: OverviewOpenedLookup | null;
      day: string;
    }
  | {
      records: "pm";
      cycles: readonly PmComplianceCycle[];
      day: string;
    };

export type OverviewReadings = ReadonlyMap<string, BacklogAnswer>;

export type OverviewReading =
  | { kind: "count"; count: number }
  | { kind: "unrecorded" }
  | { kind: "unread" };

export interface OverviewDay {
  day: string;
  reading: OverviewReading;
}

export interface OverviewPoint {
  /** Weeks before today. */
  ago: number;
  current: OverviewDay;
  previous: OverviewDay;
}

export interface OverviewSource {
  backlog: Backlog;
  /** The instant the weekly readings count back from. */
  anchor: string;
  readings: OverviewReadings;
  /** Null until the work orders' own dates are in. */
  opened: OverviewOpened | null;
  view: OverviewView;
  timeZone: string;
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export const overviewInstant = (anchor: string, ago: number): string =>
  new Date(Date.parse(anchor) - ago * WEEK_MS).toISOString();

/** Every past reading the period and the one before it need, newest first. */
export const overviewInstants = (
  anchor: string,
  weeks: OverviewWeeks,
): string[] =>
  Array.from({ length: 2 * weeks - 1 }, (_, index) =>
    overviewInstant(anchor, index + 1),
  );

export const overviewPmRange = (
  today: string,
  weeks: OverviewWeeks,
): PmComplianceRange => ({
  kind: "dates",
  from: addDays(today, 1 - 7 * weeks),
  to: today,
});

const ordersIn = (
  answer: BacklogAnswer | undefined,
  view: BacklogView,
): readonly BacklogOrder[] | null =>
  answer?.state === "available"
    ? backlogReport(answer.orders, view).orders
    : null;

export function overviewReading(
  answer: BacklogAnswer | undefined,
  view: BacklogView,
): OverviewReading {
  if (!answer) return { kind: "unread" };
  const orders = ordersIn(answer, view);
  return orders
    ? { kind: "count", count: orders.length }
    : { kind: "unrecorded" };
}

export function overviewDay(source: OverviewSource, ago: number): OverviewDay {
  const { backlog, anchor, readings, view, timeZone } = source;
  const instant = ago === 0 ? backlog.as_of : overviewInstant(anchor, ago);
  return {
    day: siteToday(new Date(instant), timeZone),
    reading: overviewReading(
      ago === 0 ? backlog : readings.get(instant),
      view.backlog,
    ),
  };
}

export const overviewTrend = (source: OverviewSource): OverviewPoint[] => {
  const { weeks } = source.view;
  return Array.from({ length: weeks }, (_, index) => {
    const ago = weeks - 1 - index;
    return {
      ago,
      current: overviewDay(source, ago),
      previous: overviewDay(source, ago + weeks),
    };
  });
};

/** Why some points are blank, or null when every one shown has a reading. */
export function overviewGap(
  { anchor, readings, view, timeZone }: OverviewSource,
  compare: boolean,
): { recordedFrom: string | null } | null {
  const shown = compare ? 2 * view.weeks - 1 : view.weeks - 1;
  let gap = false;
  for (let ago = 1; ago <= shown; ago += 1) {
    const answer = readings.get(overviewInstant(anchor, ago));
    if (answer?.state !== "unavailable") continue;
    gap = true;
    if (answer.reason === "before_history" && answer.recorded_from)
      return {
        recordedFrom: siteToday(new Date(answer.recorded_from), timeZone),
      };
  }
  return gap ? { recordedFrom: null } : null;
}

/** `target_from` is when the work order was made, offline ones included. */
export function overviewOpened(
  workOrders: readonly Pick<WorkOrder, "id" | "target_from">[],
  open: readonly Pick<BacklogOrder, "id">[],
  timeZone: string,
): OverviewOpened {
  const ids = new Set(open.map(({ id }) => id));
  return new Map(
    workOrders
      .filter(({ id }) => ids.has(id))
      .map(({ id, target_from }) => {
        const at = Date.parse(target_from);
        return [id, { at, day: siteToday(new Date(at), timeZone) }];
      }),
  );
}

export function overviewOpenedOn({
  opened,
  backlog,
  timeZone,
}: OverviewSource): OverviewOpenedLookup | null {
  if (!opened) return null;
  const today = siteToday(new Date(backlog.as_of), timeZone);
  return (id) => {
    const day = opened.get(id)?.day;
    return day === undefined
      ? null
      : { day, days: Math.max(0, daysBetween(day, today)) };
  };
}

export function overviewAgeOf(opened: OverviewOpenedOn | null): OverviewAge {
  if (!opened) return "unknown";
  return (
    overviewAges.find(({ to }) => to !== null && opened.days <= to)?.id ??
    "older"
  );
}

/** Whether anything narrows the open work listed. */
export const overviewNarrowed = ({
  opened,
  view,
}: Pick<OverviewSource, "opened" | "view">): boolean =>
  (opened !== null && (view.openedBy !== null || view.age !== null)) ||
  Object.values(view.backlog.filters).some((id) => id !== null);

export interface OverviewOpenRecords {
  orders: readonly BacklogOrder[];
  /** Left out of a list by opened date because Hum has no date for them. */
  undated: number;
}

/** The open work orders listed, narrowed and ordered by opened date if chosen. */
export function overviewOpenRecords(
  source: OverviewSource,
): OverviewOpenRecords {
  const { backlog, opened, view } = source;
  const { orders } = backlogReport(backlog.orders, view.backlog);
  const openedOn = overviewOpenedOn(source);
  if (!opened || !openedOn) return { orders, undated: 0 };
  const aged =
    view.age === null
      ? orders
      : orders.filter(({ id }) => overviewAgeOf(openedOn(id)) === view.age);
  const by =
    view.openedBy === null ? null : overviewDay(source, view.openedBy).day;
  const dated =
    by === null
      ? aged
      : aged.filter(({ id }) => {
          const on = openedOn(id);
          return on !== null && on.day <= by;
        });
  const sign = view.openedSort === "desc" ? -1 : 1;
  const place = ({ id }: BacklogOrder) => {
    const at = opened.get(id)?.at;
    return at === undefined ? Number.MAX_VALUE : sign * at;
  };
  return {
    orders:
      view.openedSort === null
        ? dated
        : [...dated].sort((a, b) => place(a) - place(b)),
    undated: by === null ? 0 : aged.filter(({ id }) => !openedOn(id)).length,
  };
}

export interface OverviewGroup {
  /** The filter's own id; null for work with no one assigned. */
  id: string | null;
  name: string | null;
  orders: readonly BacklogOrder[];
  before: number | null;
}

/** The breakdown, ignoring its own filter so the other bars stay in view. */
export function overviewGroups(
  source: OverviewSource,
  by: ReportOverviewBreakdown,
): OverviewGroup[] {
  const { backlog, anchor, readings, view } = source;
  if (by === "age") {
    const openedOn = overviewOpenedOn(source);
    if (!openedOn) return [];
    const { orders } = backlogReport(backlog.orders, view.backlog);
    return overviewAges
      .map(({ id }) => ({
        id,
        name: null,
        orders: orders.filter(
          (order) => overviewAgeOf(openedOn(order.id)) === id,
        ),
        before: null,
      }))
      .filter(({ id, orders }) => id !== "unknown" || orders.length > 0);
  }
  const open = filterBacklog(view.backlog, by, null);
  const now = backlogReport(backlog.orders, open).orders;
  const then = ordersIn(
    readings.get(overviewInstant(anchor, view.weeks)),
    open,
  );
  const group = (
    id: string | null,
    name: string | null,
    has: (order: BacklogOrder) => boolean,
  ): OverviewGroup => ({
    id,
    name,
    orders: now.filter(has),
    before: then ? then.filter(has).length : null,
  });
  if (by === "priority")
    return priorities.map((level) =>
      group(String(level), null, (order) => order.priority === level),
    );
  const all = [...now, ...(then ?? [])];
  const people = backlogChoices(all, open.filters).assignee.map((person) =>
    group(person.id, person.name, (order) =>
      order.assigned.some((one) => one.id === person.id),
    ),
  );
  return all.some((order) => order.assigned.length === 0)
    ? [...people, group(null, null, (order) => order.assigned.length === 0)]
    : people;
}

export type OverviewLead = "pm" | "count" | "hours" | null;

/** The one figure that may carry amber: the largest miss as a share of its target. */
export function overviewLead(
  orders: readonly BacklogOrder[],
  backlog: BacklogJudgement | null,
  pm: Pick<PmComplianceAnswer, "site"> | null,
): OverviewLead {
  const misses: { lead: OverviewLead; share: number }[] = [];
  if (
    pm?.site.state === "below_target" &&
    pm.site.target !== null &&
    pm.site.rate !== null
  )
    misses.push({
      lead: "pm",
      share: (pm.site.target - pm.site.rate) / pm.site.target,
    });
  const worst = backlog?.lead ? backlog[backlog.lead] : null;
  if (backlog?.lead && worst?.state === "off_target") {
    const shown =
      backlog.lead === "count" ? orders.length : labourTotal(orders).hours;
    misses.push({
      lead: backlog.lead,
      share: (shown - worst.limit) / worst.limit,
    });
  }
  return misses.reduce<{ lead: OverviewLead; share: number }>(
    (most, miss) => (miss.share > most.share ? miss : most),
    { lead: null, share: 0 },
  ).lead;
}

const outcomeRank = (cycle: PmComplianceCycle): number =>
  PM_COUNTED_OUTCOMES.indexOf(cycle.outcome as PmCountedOutcome);

/** The counted cycles behind PM compliance, in the chosen order. */
export function overviewCycles(
  cycles: readonly PmComplianceCycle[],
  { field, direction }: OverviewPmSort,
): PmComplianceCycle[] {
  const sign = direction === "asc" ? 1 : -1;
  const compare: Record<
    OverviewPmSort["field"],
    (a: PmComplianceCycle, b: PmComplianceCycle) => number
  > = {
    pm: (a, b) => a.pm.name.localeCompare(b.pm.name),
    due: (a, b) => a.on.localeCompare(b.on),
    result: (a, b) => outcomeRank(a) - outcomeRank(b),
  };
  return pmComplianceScopeCycles(cycles, "due").sort(
    (a, b) => sign * compare[field](a, b) || b.on.localeCompare(a.on),
  );
}

/** The column the list is in order of; the opened date only once it is in. */
export const overviewSort = ({
  opened,
  view,
}: Pick<OverviewSource, "opened" | "view">): OverviewSort =>
  opened && view.openedSort !== null
    ? { field: "opened", direction: view.openedSort }
    : view.backlog.sort;

/** Turns the column round, or opens it with the most useful end first. */
export function sortOverview(
  view: OverviewView,
  { field, direction }: OverviewSort,
  chosen: OverviewSort["field"],
): OverviewView {
  const next =
    field === chosen
      ? direction === "asc"
        ? "desc"
        : "asc"
      : chosen === "labour"
        ? "desc"
        : "asc";
  if (chosen === "opened") return { ...view, openedSort: next };
  return {
    ...view,
    openedSort: null,
    backlog: { ...view.backlog, sort: { field: chosen, direction: next } },
  };
}

export function nextPmSort(
  { field, direction }: OverviewPmSort,
  chosen: OverviewPmSort["field"],
): OverviewPmSort {
  if (field === chosen)
    return { field, direction: direction === "asc" ? "desc" : "asc" };
  return { field: chosen, direction: chosen === "pm" ? "asc" : "desc" };
}

export const chooseOverviewWeeks = (
  view: OverviewView,
  weeks: OverviewWeeks,
): OverviewView => ({ ...view, weeks, openedBy: null });

export const chooseOverviewOpenedBy = (
  view: OverviewView,
  ago: number | null,
): OverviewView => ({
  ...view,
  records: "open",
  openedBy: ago === 0 || ago === view.openedBy ? null : ago,
});

export const overviewChosen = (
  view: OverviewView,
  by: ReportOverviewBreakdown,
): string | null => (by === "age" ? view.age : view.backlog.filters[by]);

export function toggleOverviewFilter(
  view: OverviewView,
  by: ReportOverviewBreakdown,
  id: string,
): OverviewView {
  const next = overviewChosen(view, by) === id ? null : id;
  if (by === "age")
    return {
      ...view,
      records: "open",
      age: overviewAges.find((age) => age.id === next)?.id ?? null,
    };
  return {
    ...view,
    records: "open",
    backlog: filterBacklog(view.backlog, by, next),
  };
}

/** Two layouts that would save and look the same. */
export const sameOverviewSettings = (
  a: ReportOverviewSettings,
  b: ReportOverviewSettings,
): boolean =>
  a.title.trim() === b.title.trim() &&
  a.style === b.style &&
  a.height === b.height &&
  a.compare === b.compare &&
  a.limit === b.limit &&
  a.by === b.by;

export const clearOverviewFilters = (view: OverviewView): OverviewView => ({
  ...view,
  openedBy: null,
  age: null,
  backlog: {
    ...view.backlog,
    filters: openingBacklogView.filters,
    listed: null,
  },
});

/** Whole-number ticks from zero that leave room above the highest mark. */
export function overviewTicks(peak: number): number[] {
  const rough = Math.max(1, (peak + 1) / 4);
  const size = 10 ** Math.floor(Math.log10(rough));
  const step =
    [1, 2, 4, 5, 10].map((n) => n * size).find((n) => n >= rough) ?? 10 * size;
  const count = Math.ceil((peak + 1) / step);
  return Array.from({ length: count + 1 }, (_, index) => index * step);
}
