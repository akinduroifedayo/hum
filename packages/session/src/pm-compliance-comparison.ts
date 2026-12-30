import {
  type PmComplianceFacts,
  type PmCompliancePeriod,
  type PmComplianceReport,
  type PmComplianceTotals,
  placingDay,
  pmComplianceBuckets,
  pmComplianceReport,
  pmComplianceShare,
} from "./pm-compliance.ts";
import {
  type PmComplianceMoment,
  pmComplianceAsOf,
} from "./pm-compliance-as-of.ts";
import { pmDay, pmIsoDay } from "./pm-schedule.ts";

type Days = PmComplianceFacts["range"];

export interface PmComplianceComparison {
  /** The same number of site days, ending the day before the report starts, or the days asked for. */
  previous: PmCompliancePeriod & {
    left_out: number;
    /**
     * For days asked for: the moment they are measured to, as far into their
     * last day as now is into today. Null when they are measured whole.
     */
    until?: string | null;
  };
  /** The first day with a PM or a PM cycle on record; null with neither. */
  recorded_from: string | null;
  /** Equal steps from each period's first day, so the two line up by place. */
  trend: { current: PmCompliancePeriod[]; previous: PmCompliancePeriod[] };
}

const EARLIEST = pmDay("0100-01-01");
const TREND_STEPS = 10;

/** Null when the period before would start before any date Hum can ask for. */
export function pmCompliancePreviousRange({ from, to }: Days): Days | null {
  const previous = { from: from - (to - from + 1), to: from - 1 };
  return previous.from < EARLIEST ? null : previous;
}

function trendOf(
  { from, to }: Days,
  cycles: PmComplianceReport["cycles"],
): PmCompliancePeriod[] {
  const width = Math.ceil((to - from + 1) / TREND_STEPS);
  return pmComplianceBuckets({ from, to }, { start: from, width }, cycles);
}

/**
 * `facts` must cover `before` as well as the report's own range. With `until`,
 * `before` counts only what had happened by then.
 */
export function pmComplianceComparison(
  facts: PmComplianceFacts,
  before: Days,
  current: Pick<PmComplianceReport, "cycles">,
  until?: PmComplianceMoment,
): PmComplianceComparison {
  const previous = pmComplianceReport({
    ...facts,
    range: before,
    ...(until && {
      today: until.day,
      pms: pmComplianceAsOf(facts.pms, until),
    }),
  });
  // Work done before a PM was entered in Hum is on record from its own day.
  const first = facts.pms.flatMap((pm) => [
    ...(pm.versions[0] ? [pm.versions[0].day] : []),
    ...(pm.first_cycle_day != null ? [pm.first_cycle_day] : []),
    ...pm.ended.map((e) => placingDay(e.due_day, e.governing, e.ended_day)),
  ]);
  return {
    previous: {
      from: previous.range.from,
      to: previous.range.to,
      due: previous.site.due,
      on_time: previous.site.counts.on_time,
      left_out: previous.site.left_out,
    },
    recorded_from:
      first.length > 0
        ? pmIsoDay(first.reduce((a, b) => Math.min(a, b)))
        : null,
    trend: {
      current: trendOf(facts.range, current.cycles),
      previous: trendOf(before, previous.cycles),
    },
  };
}

export type PmComplianceChange =
  /** The displayed rate now less the displayed rate before. */
  | { kind: "points"; points: number }
  | { kind: "no_history"; recorded_from: string | null }
  | { kind: "partial_history"; recorded_from: string }
  | { kind: "nothing_due_now" }
  | { kind: "nothing_due_before" };

export function pmComplianceChange(
  site: Pick<PmComplianceTotals, "rate">,
  {
    previous,
    recorded_from,
  }: Pick<PmComplianceComparison, "previous" | "recorded_from">,
): PmComplianceChange {
  if (recorded_from === null || recorded_from > previous.to)
    return { kind: "no_history", recorded_from };
  if (recorded_from > previous.from)
    return { kind: "partial_history", recorded_from };
  if (site.rate === null) return { kind: "nothing_due_now" };
  const before = pmComplianceShare(previous.on_time, previous.due);
  return before === null
    ? { kind: "nothing_due_before" }
    : { kind: "points", points: site.rate - before };
}

export interface PmComplianceTrendPoint {
  period: PmCompliancePeriod;
  /** Null with nothing due: a gap, never 0%. */
  rate: number | null;
  /** False when the whole step is before the site's first PM. */
  recorded: boolean;
}

export interface PmComplianceTrendRow {
  current: PmComplianceTrendPoint;
  previous: PmComplianceTrendPoint;
}

export function pmComplianceTrendPoint(
  period: PmCompliancePeriod,
  { recorded_from }: Pick<PmComplianceComparison, "recorded_from">,
): PmComplianceTrendPoint {
  return {
    period,
    rate: pmComplianceShare(period.on_time, period.due),
    recorded: recorded_from !== null && recorded_from <= period.to,
  };
}

/** Both whole periods, each with the number of cycles left out of it. */
export function pmCompliancePeriodPair(
  { range, site }: Pick<PmComplianceReport, "range" | "site">,
  comparison: PmComplianceComparison,
) {
  const { left_out, ...previous } = comparison.previous;
  const current = {
    from: range.from,
    to: range.to,
    due: site.due,
    on_time: site.counts.on_time,
  };
  return {
    current: {
      ...pmComplianceTrendPoint(current, comparison),
      left_out: site.left_out,
    },
    previous: { ...pmComplianceTrendPoint(previous, comparison), left_out },
  };
}

export function pmComplianceTrend(
  comparison: PmComplianceComparison,
): PmComplianceTrendRow[] {
  const { current, previous } = comparison.trend;
  return current.flatMap((period, i) => {
    const before = previous[i];
    return before
      ? [
          {
            current: pmComplianceTrendPoint(period, comparison),
            previous: pmComplianceTrendPoint(before, comparison),
          },
        ]
      : [];
  });
}

export function pmComplianceTrendDraws(
  rows: readonly PmComplianceTrendRow[],
): boolean {
  return (["current", "previous"] as const).some(
    (series) => rows.filter((row) => row[series].rate !== null).length > 1,
  );
}
