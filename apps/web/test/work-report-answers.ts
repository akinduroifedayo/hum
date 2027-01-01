// What Hum answers the Work report with, for tests that run its page.
import { addDays } from "@hum/session";
import { workBucketDays } from "@hum/session/work-movement";

export const SITE = "0b8f6c1e-5a52-4d0c-9f3e-2f1f6f0a7c11";
export const TODAY = "2026-12-29";

/** The answer Hum gives for a query: two moves a day, or no record at all. */
export function report(
  query: URLSearchParams,
  asOf: string,
  recorded = true,
  version = asOf,
) {
  const from =
    query.get("from") ??
    (query.get("unit") === "year" ? "2026-01-01" : "2026-11-30");
  const to = query.get("to") ?? TODAY;
  const n = recorded ? 1 : null;
  const bucket = (days: { from: string; to: string }) => ({
    ...days,
    version: `${version}:${days.from}`,
    counted_at: asOf,
    running: days.to === TODAY,
    new: n,
    returned: n,
    finished: n,
    cancelled: n,
    closing: recorded ? 20 : null,
    may_be_short: recorded ? [] : ["new", "returned", "finished", "cancelled"],
    records: recorded ? "whole" : "none",
  });
  const seen = recorded ? 1 : 0;
  return {
    site_id: SITE,
    as_of: asOf,
    dates: {
      state: "dated",
      time_zone: "America/Chicago",
      current: { from, to, ended: to < TODAY },
    },
    current: {
      state: recorded ? "known" : "incomplete",
      why: "before_history",
      recorded_from: "2026-12-29T01:00:00.000Z",
      opening: recorded ? 20 : null,
      closing: recorded ? 20 : null,
      new: seen,
      returned: seen,
      finished: seen,
      cancelled: seen,
      jobs: { moved: seen, finished: seen, unplaced: 0 },
    },
    series: {
      version,
      opening: recorded ? 20 : null,
      sizes: (query.get("series") ?? "").split(",").map((size) => ({
        size,
        buckets: workBucketDays(from, to, size as "day").map(bucket),
      })),
      quiet: query.has("quiet_days")
        ? {
            opening: 20,
            before: workBucketDays(
              addDays(from, -7),
              addDays(from, -1),
              "day",
            ).map(bucket),
            after: [],
          }
        : null,
    },
    now: {
      as_of: asOf,
      unfinished: 28,
      overdue: 2,
      on_hold: 1,
      awaiting_sign_off: 1,
      backlog: 1,
      locked_plan: null,
    },
  };
}

export const page = (moves: number | null) => {
  const each = { moves, jobs: moves, may_be_short: moves === null };
  return {
    totals: {
      unfinished_before: moves,
      unfinished_after: moves,
      all: each,
      new: each,
      returned: each,
      finished: each,
      cancelled: each,
    },
    total: 0,
    moves: [],
    next_cursor: null,
  };
};
