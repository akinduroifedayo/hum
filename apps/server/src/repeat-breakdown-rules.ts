import {
  type CloseOutValues,
  componentId,
  daysBetween,
  type FailedComponent,
  recordedProblem,
} from "@hum/session";

/**
 * Site calendar days, as reports count a period: a job 30 days earlier on the
 * site's calendar matches at any time of day, and one 31 days earlier never
 * does. Elapsed hours would shift with daylight saving, and imported work has
 * a day but no time.
 */
export const REPEAT_LOOKBACK_DAYS = 30;

/** A breakdown work order, with what its close-out records. */
export interface BreakdownJob {
  id: string;
  code: string;
  /** The site's day it was raised, `YYYY-MM-DD`. */
  day: string;
  /** Null for work on a location, which never matches. */
  asset: { id: string; code: string | null; name: string } | null;
  problem: CloseOutValues["problem"];
  /** Null when none was recorded. */
  component: FailedComponent | null;
  /** Null when not answered; "Cause unknown" is the key `UNKNOWN_CAUSE_KEY`. */
  cause: CloseOutValues["cause"];
}

/** A breakdown with what its order among others rests on. */
export interface DatedBreakdown extends BreakdownJob {
  /** False for imported work: the old system gave a day and no time. */
  timed: boolean;
}

/** An earlier job with the same problem. Outside either, it is in no total. */
export interface EarlierBreakdown extends BreakdownJob {
  outside_period: boolean;
  outside_component: boolean;
}

/**
 * A breakdown in the period and filter, with the earlier ones, newest first.
 * They share a recorded problem, which says nothing about a shared cause.
 */
export interface RepeatBreakdown extends BreakdownJob {
  earlier: EarlierBreakdown[];
}

export interface FoundRepeats {
  /** Jobs in the period and filter only, each counted once. */
  totals: { breakdowns: number; repeats: number };
  /** Newest first. */
  repeats: RepeatBreakdown[];
}

const outsideOf = (
  { component }: Pick<BreakdownJob, "component">,
  wanted: string | null,
) =>
  wanted !== null && (component === null || componentId(component) !== wanted);

/** What it must share with another job to match; null when it never can. */
const sharedKey = (job: Pick<BreakdownJob, "asset" | "problem">) => {
  const problem = recordedProblem(job);
  return job.asset && problem !== null ? `${job.asset.id} ${problem}` : null;
};

/**
 * Whether a breakdown with no day could change the answer if it had one: as
 * one of those counted, which needs no problem or machine, or as a match.
 */
export const couldBeMissing = (
  job: Pick<BreakdownJob, "asset" | "problem" | "component">,
  component: string | null,
): boolean => !outsideOf(job, component) || sharedKey(job) !== null;

/**
 * The breakdowns in `period` that repeat an earlier one: another job on the
 * same machine with the same specific recorded problem (`recordedProblem`).
 * `jobs` are those the reader may open, oldest first and each once, from
 * `REPEAT_LOOKBACK_DAYS` before the period to its end. Two on one day have an
 * order only when both have a time, so otherwise neither repeats the other.
 */
export function findRepeats(
  jobs: readonly DatedBreakdown[],
  period: { from: string; to: string },
  /** The `componentId` of the only failed component to count; null for all. */
  component: string | null,
): FoundRepeats {
  const outsidePeriod = ({ day }: BreakdownJob) =>
    day < period.from || day > period.to;

  const alike = new Map<string, DatedBreakdown[]>();
  const repeats: RepeatBreakdown[] = [];
  let breakdowns = 0;
  for (const job of jobs) {
    const counted = !outsidePeriod(job) && !outsideOf(job, component);
    if (counted) breakdowns++;
    const key = sharedKey(job);
    if (key === null) continue;
    const before = alike.get(key) ?? [];
    alike.set(key, before);
    if (counted) {
      const earlier = before
        .filter(
          ({ day, timed }) =>
            daysBetween(day, job.day) <= REPEAT_LOOKBACK_DAYS &&
            (day < job.day || (timed && job.timed)),
        )
        .map(({ timed: _, ...match }) => ({
          ...match,
          outside_period: outsidePeriod(match),
          outside_component: outsideOf(match, component),
        }))
        .reverse();
      const { timed: _, ...shown } = job;
      if (earlier.length > 0) repeats.push({ ...shown, earlier });
    }
    before.push(job);
  }
  return {
    totals: { breakdowns, repeats: repeats.length },
    repeats: repeats.reverse(),
  };
}
