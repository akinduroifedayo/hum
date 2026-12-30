import type { BacklogFilters } from "./backlog-report.ts";
import type { PmComplianceComparison } from "./pm-compliance-comparison.ts";
import type { PmComplianceFilters } from "./pm-compliance-saved-view.ts";
import type {
  PmComplianceAnswer,
  PmComplianceRange,
} from "./pm-compliance-view.ts";
import {
  DEFAULT_REPORT_COMPARISON,
  type ReportClock,
  type ReportDays,
  type ReportEffectivePeriod,
  type ReportPeriod,
  resolveReportDates,
} from "./report-period.ts";
import { addDays, daysBetween } from "./schedule.ts";
import { siteDayBoundary } from "./sites.ts";

export const DEFAULT_OVERVIEW_PERIOD: ReportPeriod = {
  kind: "rolling",
  days: 30,
};

/** Twelve moments a line, so two lines fit in one Backlog history request. */
const MOST_POINTS = 12;
const STEPS = [1, 2, 3, 7, 14, 28] as const;

/** The close of a site day, or the live reading with no `at`. */
export interface ReportOverviewMoment {
  readonly day: string;
  readonly at: string | null;
}

export interface ReportOverviewPoint {
  readonly current: ReportOverviewMoment;
  /** Null with comparison off, or before a shorter earlier period starts. */
  readonly previous: ReportOverviewMoment | null;
}

/** One reading of the overview's dates; everything it shows follows this. */
export interface ReportOverviewDates {
  readonly period: ReportPeriod;
  readonly current: ReportEffectivePeriod;
  readonly previous: ReportEffectivePeriod | null;
  /** Oldest first. */
  readonly points: readonly ReportOverviewPoint[];
}

function stepOver(days: number): number {
  return (
    STEPS.find((step) => days <= step * MOST_POINTS) ??
    7 * Math.ceil(days / (7 * MOST_POINTS))
  );
}

function momentBack(
  { from, to, end }: ReportEffectivePeriod,
  back: number,
  time_zone: string,
): ReportOverviewMoment | null {
  if (back === 0) return { day: to, at: end };
  const day = addDays(to, -back);
  return day < from
    ? null
    : { day, at: siteDayBoundary(addDays(day, 1), time_zone) };
}

export function reportOverviewDates(
  period: ReportPeriod,
  compare: boolean,
  clock: ReportClock,
): ReportOverviewDates {
  const resolved = resolveReportDates(
    {
      period,
      comparison: compare ? DEFAULT_REPORT_COMPARISON : { kind: "none" },
    },
    clock,
  );
  // A fixed day chosen further east can still be ahead at this site.
  if (resolved.state === "not_started")
    return reportOverviewDates(DEFAULT_OVERVIEW_PERIOD, compare, clock);
  const { current, previous } = resolved;
  const days = daysBetween(current.from, current.to) + 1;
  const step = stepOver(days);
  const points = Array.from({ length: Math.ceil(days / step) }, (_, i) => {
    const back = i * step;
    const moment = momentBack(current, back, clock.time_zone);
    return moment
      ? [
          {
            current:
              back === 0 && !current.ended ? { ...moment, at: null } : moment,
            previous: previous && momentBack(previous, back, clock.time_zone),
          },
        ]
      : [];
  }).flat();
  return { period, current, previous, points: points.reverse() };
}

/** The dated Backlog readings the points need. */
export const reportOverviewInstants = ({
  points,
}: Pick<ReportOverviewDates, "points">): string[] => [
  ...new Set(
    points
      .flatMap(({ current, previous }) => [current.at, previous?.at ?? null])
      .filter((at) => at !== null),
  ),
];

/** PM compliance can follow only an asset or location. */
export const overviewPmFilters = ({
  asset,
  location,
}: BacklogFilters): PmComplianceFilters | undefined =>
  asset === null && location === null
    ? undefined
    : { asset, location, crew: null, plan: null };

const UNFOLLOWED = ["priority", "assignee"] as const;

/** The active filters PM compliance can't follow. */
export const overviewPmUnfollowed = (
  filters: BacklogFilters,
): (typeof UNFOLLOWED)[number][] =>
  UNFOLLOWED.filter((field) => filters[field] !== null);

/** The range the PM compliance report opens on: rolling days stay rolling where it offers them. */
export function overviewPmReportRange({
  period,
  current: { from, to },
}: Pick<ReportOverviewDates, "period" | "current">): PmComplianceRange {
  if (period.kind === "rolling") {
    const days = ([7, 30, 90] as const).find((days) => days === period.days);
    if (days) return { kind: "days", days };
  }
  return { kind: "dates", from, to };
}

type EarlierPms = Pick<PmComplianceComparison, "previous" | "recorded_from">;

/** The earlier PM cycles, only when they cover the previous period the report names. */
export function overviewPmComparison(
  answer: Pick<PmComplianceAnswer, "comparison">,
  { previous }: Pick<ReportOverviewDates, "previous">,
  earlier: {
    range: ReportDays;
    site: Pick<PmComplianceAnswer["site"], "due" | "left_out"> & {
      counts: { on_time: number };
    };
  } | null,
): EarlierPms | null {
  const { comparison } = answer;
  if (!previous || !comparison) return null;
  const covers = ({ from, to }: ReportDays) =>
    from === previous.from && to === previous.to;
  if (covers(comparison.previous)) return comparison;
  if (!earlier || !covers(earlier.range)) return null;
  const { from, to } = earlier.range;
  const { due, left_out, counts } = earlier.site;
  return {
    previous: { from, to, due, on_time: counts.on_time, left_out },
    recorded_from: comparison.recorded_from,
  };
}
