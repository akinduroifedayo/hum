import {
  addDays,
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
  siteDayBoundary,
  siteToday,
} from "@hum/session";
import {
  backlogSiteReading,
  pmSiteReading,
  siteExceptions,
} from "@hum/session/site-performance";
import type { Slot } from "../pm-compliance/store.ts";

export const overviewWeeks = ["4", "8", "12"] as const;
export type OverviewWeeks = (typeof overviewWeeks)[number];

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

/** A week's reading: the start of a site day, or the live Backlog with no `at`. */
export interface TrendMoment {
  readonly day: string;
  readonly at: string | null;
}

export interface OverviewPeriod {
  readonly from: string;
  readonly to: string;
  readonly current: readonly TrendMoment[];
  readonly previous: readonly TrendMoment[];
}

export type Reading =
  | { state: "known"; orders: readonly BacklogOrder[] }
  | { state: "loading" | "failed" | "missing" };

export interface TrendPoint extends TrendMoment {
  readonly state: Reading["state"];
  /** Null is a gap, never zero. */
  readonly value: number | null;
}

export function overviewPeriod(
  weeks: OverviewWeeks,
  now: Date,
  timeZone: string,
): OverviewPeriod {
  const today = siteToday(now, timeZone);
  const count = Number(weeks);
  const line = (behind: number): TrendMoment[] =>
    Array.from({ length: count + 1 }, (_, i) => {
      const back = behind + count - i;
      const day = addDays(today, -7 * back);
      return { day, at: back === 0 ? null : siteDayBoundary(day, timeZone) };
    });
  return {
    from: addDays(today, 1 - 7 * count),
    to: today,
    current: line(0),
    previous: line(count),
  };
}

/** The dated readings a period needs, its first day before the rest. */
export function readingsFor(
  { current, previous }: OverviewPeriod,
  compare: boolean,
): string[] {
  const moments = compare ? [...current, ...previous] : current;
  return [...new Set(moments.flatMap(({ at }) => (at === null ? [] : [at])))];
}

/** With the trend hidden, only the start the measures compare with. */
export function readingsShown(
  period: OverviewPeriod,
  compare: boolean,
  trend: boolean,
): string[] {
  if (trend) return readingsFor(period, compare);
  return compare ? readingsFor(period, false).slice(0, 1) : [];
}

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

/** Five even whole-number gridlines, highest first, with every value under the top. */
export function axisTicks(values: readonly (number | null)[]): number[] {
  const least = Math.max(1, Math.max(0, ...values.map((v) => v ?? 0)) / 4);
  const unit = 10 ** Math.floor(Math.log10(least));
  const step = [1, 2, 3, 4, 5, 6, 8, 10].find((each) => each * unit >= least);
  return [4, 3, 2, 1, 0].map((line) => line * (step ?? 10) * unit);
}

/** One closed shape per unbroken run, so the fill never crosses a gap. */
export function areaPath(
  dots: readonly { at: number; x: number; y: number }[],
  floor: number,
): string {
  const runs: { at: number; x: number; y: number }[][] = [];
  for (const dot of dots) {
    const run = runs.at(-1);
    if (run && run.at(-1)?.at === dot.at - 1) run.push(dot);
    else runs.push([dot]);
  }
  return runs
    .flatMap((run) => {
      const first = run[0];
      const last = run.at(-1);
      if (!first || !last || run.length < 2) return [];
      const top = run.map(({ x, y }) => `L${x} ${y}`).join("");
      return [`M${first.x} ${floor}${top}L${last.x} ${floor}Z`];
    })
    .join("");
}

export interface PriorityPair {
  readonly priority: Priority;
  readonly orders: readonly BacklogOrder[];
  /** The work orders at the period's start; null while Hum has no reading. */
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

/** PM compliance can follow only an asset or location. */
export const pmFiltersOf = ({
  asset,
  location,
}: BacklogFilters): PmComplianceFilters | undefined =>
  asset === null && location === null
    ? undefined
    : { asset, location, crew: null, plan: null };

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

export const pmIgnores = ({ priority, assignee }: BacklogFilters): boolean =>
  priority !== null || assignee !== null;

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
