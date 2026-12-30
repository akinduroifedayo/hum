import {
  type Backlog,
  type BacklogAnswer,
  type BacklogFilters,
  type BacklogMeasure,
  type BacklogOrder,
  type BacklogView,
  backlogReport,
  daysBetween,
  labourTotal,
  PM_COUNTED_OUTCOMES,
  type PmComplianceAnswer,
  type PmComplianceCycle,
  type PmComplianceCyclesAnswer,
  type PmComplianceFilters,
  type PmComplianceGroup,
  type PmComplianceScope,
  type Priority,
  pmComplianceScopeCycles,
  pmComplianceTotals,
  priorities,
  siteToday,
} from "@hum/session";
import {
  DEFAULT_OVERVIEW_PERIOD,
  overviewPmFilters,
  type ReportOverviewDates,
  type ReportOverviewMoment,
  reportOverviewDates,
} from "@hum/session/report-overview-dates";
import {
  parseReportPeriod,
  type ReportPeriod,
} from "@hum/session/report-period";
import {
  backlogSiteReading,
  pmSiteReading,
  siteExceptions,
} from "@hum/session/site-performance";
import type { Slot } from "../pm-compliance/store.ts";

export const overviewSections = [
  "measures",
  "trend",
  "priority",
  "records",
] as const;
export type OverviewSection = (typeof overviewSections)[number];

export interface Arrangement {
  readonly order: readonly OverviewSection[];
  readonly hidden: readonly OverviewSection[];
}

export const openingArrangement: Arrangement = {
  order: overviewSections,
  hidden: [],
};

export type TrendMoment = ReportOverviewMoment;

/** The dates as the person chose them, kept on this phone. */
export interface ChosenDates {
  readonly period: ReportPeriod;
  readonly compare: boolean;
}

export const openingDates: ChosenDates = {
  period: DEFAULT_OVERVIEW_PERIOD,
  compare: true,
};

export const periodChoices: readonly { id: string; period: ReportPeriod }[] = [
  { id: "today", period: { kind: "rolling", days: 1 } },
  { id: "week", period: { kind: "to_date", unit: "week" } },
  { id: "month", period: { kind: "to_date", unit: "month" } },
  { id: "days", period: DEFAULT_OVERVIEW_PERIOD },
  { id: "weeks", period: { kind: "rolling", days: 84 } },
];

export interface OverviewPeriod {
  readonly from: string;
  readonly to: string;
  readonly dates: ReportOverviewDates;
  readonly current: readonly TrendMoment[];
  /** Beside each current moment; null where the earlier period has no such day. */
  readonly previous: readonly (TrendMoment | null)[];
  /** What now compares with: nothing once the period has ended. */
  readonly earlier: TrendMoment | null;
}

export type Reading =
  | { state: "known"; orders: readonly BacklogOrder[] }
  | { state: "loading" | "failed" | "missing" };

export interface TrendPoint extends TrendMoment {
  readonly state: Reading["state"];
  /** Null is a gap, never zero. */
  readonly value: number | null;
}

/**
 * The moment every figure follows: the live reading's own, so a refresh moves
 * now and what it compares with together. Before one, the phone's, held for
 * the site day so a redraw asks for nothing new.
 */
export function overviewClock(
  asOf: string | null,
  held: number,
  now: number,
  timeZone: string,
): Date {
  if (asOf !== null) return new Date(asOf);
  const dayOf = (at: number) => siteToday(new Date(at), timeZone);
  return new Date(dayOf(held) === dayOf(now) ? held : now);
}

export function overviewPeriod(
  { period, compare }: ChosenDates,
  now: Date,
  timeZone: string,
): OverviewPeriod {
  const dates = reportOverviewDates(period, compare, {
    time_zone: timeZone,
    now,
  });
  const { from, to, ended } = dates.current;
  const previous = dates.points.map((point) => point.previous);
  return {
    from,
    to,
    dates,
    current: dates.points.map((point) => point.current),
    previous,
    earlier: ended ? null : (previous.at(-1) ?? null),
  };
}

/** The dated readings a period needs, the one now compares with before the rest. */
export function readingsFor({
  current,
  previous,
  earlier,
}: OverviewPeriod): string[] {
  const moments = [earlier, ...current, ...previous];
  return [...new Set(moments.flatMap((each) => each?.at ?? []))];
}

/** With the trend hidden, only the one the measures compare with. */
export const readingsShown = (
  period: OverviewPeriod,
  trend: boolean,
): string[] => {
  if (trend) return readingsFor(period);
  const at = period.earlier?.at;
  return at ? [at] : [];
};

export function readingOf(slot: Slot<BacklogAnswer>, online: boolean): Reading {
  if (slot.saved)
    return slot.saved.value.state === "available"
      ? { state: "known", orders: slot.saved.value.orders }
      : { state: "missing" };
  return {
    state: slot.status === "failed" || !online ? "failed" : "loading",
  };
}

export const matchingOrders = (
  orders: readonly BacklogOrder[],
  view: BacklogView,
): readonly BacklogOrder[] =>
  backlogReport(orders, { ...view, listed: null }).orders;

/** Hours are unknown, not zero, when no work order has an estimate. */
export function measuredValue(
  orders: readonly BacklogOrder[],
  measure: BacklogMeasure,
): number | null {
  if (measure === "count") return orders.length;
  const { hours, missing } = labourTotal(orders);
  return missing > 0 && missing === orders.length ? null : hours;
}

/** The one figure that may carry amber (Metric target rule 8); null leaves a source out. */
export function overviewLead(
  backlog: Backlog | null,
  pm: PmComplianceAnswer | null,
): BacklogMeasure | "pm" | null {
  const [worst] = siteExceptions([
    ...(pm ? pmSiteReading(pm).figures : []),
    ...(backlog ? backlogSiteReading(backlog, null).figures : []),
  ]);
  switch (worst?.id) {
    case "pm_compliance":
      return "pm";
    case "backlog_count":
      return "count";
    case "backlog_hours":
      return "hours";
    default:
      return null;
  }
}

export function trendPoints(
  moments: readonly TrendMoment[],
  read: (moment: TrendMoment) => Reading,
  amountOf: (orders: readonly BacklogOrder[]) => number | null,
): TrendPoint[] {
  return moments.map((moment) => {
    const reading = read(moment);
    return {
      ...moment,
      state: reading.state,
      value: reading.state === "known" ? amountOf(reading.orders) : null,
    };
  });
}

/** Site days since the work was last opened, or null when Hum doesn't know. */
export function daysOpen(
  { opened_at }: BacklogOrder,
  now: Date,
  timeZone: string,
): number | null {
  if (!opened_at) return null;
  const opened = siteToday(new Date(opened_at), timeZone);
  return Math.max(0, daysBetween(opened, siteToday(now, timeZone)));
}

export interface PriorityPair {
  readonly priority: Priority;
  readonly orders: readonly BacklogOrder[];
  /** The work orders at the earlier moment; null while Hum has no reading. */
  readonly before: readonly BacklogOrder[] | null;
}

export const priorityPairs = (
  now: readonly BacklogOrder[],
  before: readonly BacklogOrder[] | null,
): PriorityPair[] =>
  priorities.map((priority) => ({
    priority,
    orders: now.filter((order) => order.priority === priority),
    before: before?.filter((order) => order.priority === priority) ?? null,
  }));

/** Narrows the records only: the measures above keep their own numbers. */
export function narrowRecords(
  orders: readonly BacklogOrder[],
  priority: Priority | null,
  then: readonly BacklogOrder[] | null,
): readonly BacklogOrder[] {
  const ids = then && new Set(then.map((order) => order.id));
  return orders.filter(
    (order) =>
      (priority === null || order.priority === priority) &&
      (ids === null || ids.has(order.id)),
  );
}

export const pmFiltersOf: (
  filters: BacklogFilters,
) => PmComplianceFilters | undefined = overviewPmFilters;

/** One cycle request takes one group, so with an asset its location waits for `pmDueCycles`. */
export function pmScopeOf({
  asset,
  location,
}: BacklogFilters): PmComplianceScope {
  const name = "";
  const group: PmComplianceGroup =
    asset !== null
      ? { kind: "asset", asset: { id: asset, name, code: null } }
      : location !== null
        ? { kind: "location", location: { id: location, name } }
        : { kind: "site" };
  return { number: "due", group };
}

/** The due cycles the summary counted, or null when the two disagree. */
export function pmDueCycles(
  { cycles }: PmComplianceCyclesAnswer,
  { site }: PmComplianceAnswer,
  { location }: BacklogFilters,
): PmComplianceCycle[] | null {
  const due = pmComplianceScopeCycles(cycles, "due").filter(
    ({ asset }) => location === null || asset.location?.id === location,
  );
  const { counts } = pmComplianceTotals(due);
  return PM_COUNTED_OUTCOMES.every(
    (outcome) => counts[outcome] === site.counts[outcome],
  )
    ? due
    : null;
}

export function moveSection(
  arrangement: Arrangement,
  section: OverviewSection,
  by: -1 | 1,
): Arrangement {
  const order = [...arrangement.order];
  const from = order.indexOf(section);
  const other = order[from + by];
  if (from < 0 || other === undefined) return arrangement;
  order[from + by] = section;
  order[from] = other;
  return { ...arrangement, order };
}

/** The last section left stays: an empty report has no way back. */
export function toggleSection(
  arrangement: Arrangement,
  section: OverviewSection,
): Arrangement {
  const { order, hidden } = arrangement;
  if (hidden.includes(section))
    return { order, hidden: hidden.filter((each) => each !== section) };
  return hidden.length >= order.length - 1
    ? arrangement
    : { order, hidden: [...hidden, section] };
}

const isSection = (value: unknown): value is OverviewSection =>
  overviewSections.some((section) => section === value);

/** The dates beside a saved arrangement; ones Hum can't read open the default. */
export function parseChosenDates(saved: string | null): ChosenDates {
  if (saved === null) return openingDates;
  try {
    const value: unknown = JSON.parse(saved);
    if (typeof value !== "object" || value === null) return openingDates;
    const { period, compare } = value as Record<string, unknown>;
    return {
      period: parseReportPeriod(period),
      compare: typeof compare === "boolean" ? compare : openingDates.compare,
    };
  } catch {
    return openingDates;
  }
}

export function parseArrangement(saved: string | null): Arrangement {
  if (saved === null) return openingArrangement;
  try {
    const value: unknown = JSON.parse(saved);
    if (typeof value !== "object" || value === null) return openingArrangement;
    const { order, hidden } = value as Record<string, unknown>;
    if (!Array.isArray(order) || !Array.isArray(hidden))
      return openingArrangement;
    const kept = [...new Set(order.filter(isSection))];
    const all = [
      ...kept,
      ...overviewSections.filter((section) => !kept.includes(section)),
    ];
    const away = [...new Set(hidden.filter(isSection))];
    return { order: all, hidden: away.length < all.length ? away : [] };
  } catch {
    return openingArrangement;
  }
}
