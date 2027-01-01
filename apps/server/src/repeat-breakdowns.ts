import {
  addDays,
  type PmComplianceRangeError,
  pmComplianceRange,
  pmDay,
  pmIsoDay,
  siteDayBoundary,
  siteToday,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { workOrderVisibleTo } from "./access.ts";
import { pmShared } from "./pms.ts";
import {
  type BreakdownJob,
  couldBeMissing,
  type DatedBreakdown,
  type FoundRepeats,
  findRepeats,
  REPEAT_LOOKBACK_DAYS,
} from "./repeat-breakdown-rules.ts";
import { siteHistory } from "./report-reliability.ts";

const { readablePmSite } = pmShared;

export interface RepeatBreakdownsQuery {
  /** As on other reports: the last `days`, or `from` to `to`, in site days. */
  days?: string;
  from?: string;
  to?: string;
  /** A failed component's `componentId`; left out for all of them. */
  component?: string;
}

export interface RepeatBreakdowns extends FoundRepeats {
  site_id: string;
  as_of: string;
  time_zone: string;
  /** Site days, both included. */
  period: { from: string; to: string };
  component: string | null;
  lookback_days: number;
  /**
   * What the answer rests on. It comes from the site, the question and work
   * this reader may open, so work they can't open never changes it.
   */
  history: {
    /** Always: only records the reader may open were looked at. */
    basis: "readable_records";
    /** The first day looked at, before the period. */
    from: string;
    /** When the site's records in Hum start; null with none. */
    recorded_from: string | null;
    /**
     * Imported breakdowns the old system gave no day for, which may belong in
     * this answer and are in none of it.
     */
    undated: number;
    /** Whether Hum was recording from the first day looked at, with none undated. */
    complete: boolean;
  };
}

export type RepeatBreakdownsRefusal =
  | { error: "not_found" }
  | ({ error: "bad_request" } & (
      | PmComplianceRangeError
      | { field: "component"; problem: "not_a_component" }
    ));

const COMPONENT_ID =
  /^(asset:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|entry:[a-z0-9][a-z0-9_-]{0,39})$/;

/** Days are read as instants from here on: no work order was raised before. */
const FIRST_DAY = "1900-01-01";

/**
 * The breakdowns the person may open that were raised from `from` to `to`,
 * oldest first, and how many more may have been. A job's day is the one
 * reports raise it on: by the device's clock when earlier, and for imported
 * work the old system's day, which has no time. Imported work with no such day
 * is only counted in `undated`, unless it was under way or already in Hum
 * before `from`.
 *
 * A site's days become instants, and instants its days, only here in Node.
 * PostgreSQL takes a repeated midnight as the second one, and its time zone
 * data can be another version.
 */
async function breakdownsOf(
  db: PoolClient,
  person: string,
  site: string,
  {
    from,
    to,
    time_zone,
    component,
  }: { from: string; to: string; time_zone: string; component: string | null },
): Promise<{ jobs: DatedBreakdown[]; undated: number }> {
  const startOf = (day: string) =>
    siteDayBoundary(day < FIRST_DAY ? FIRST_DAY : day, time_zone);
  const { rows } = await db.query<
    Omit<BreakdownJob, "day"> & {
      raised_at: Date | null;
      old_day: string | null;
    }
  >(
    `SELECT w.id, w.code, raised.at AS raised_at, i.created_on::text AS old_day,
       CASE WHEN a.id IS NOT NULL
         THEN json_build_object('id', a.id, 'code', a.code, 'name', a.name) END AS asset,
       c.problem, c.component, c.cause
     FROM work_order w
     JOIN site s ON s.id = w.site_id
     LEFT JOIN asset a ON a.id = w.asset_id
     LEFT JOIN work_order_closeout c ON c.id = w.id AND c.deleted_at IS NULL
     LEFT JOIN work_order_import i ON i.work_order_id = w.id
     CROSS JOIN LATERAL (SELECT CASE WHEN i.id IS NULL
       THEN least(w.created_at, (SELECT min(e.made_at) FROM work_order_event e
         WHERE e.work_order_id = w.id AND e.kind = 'created')) END AS at) raised
     WHERE w.site_id = $2 AND ${workOrderVisibleTo("$1")}
       AND w.work_type = 'breakdown' AND w.status <> 'cancelled' AND w.deleted_at IS NULL
       AND CASE
         WHEN i.id IS NULL THEN raised.at >= $5 AND raised.at < $6
         WHEN i.created_on IS NOT NULL THEN i.created_on BETWEEN $3::date AND $4::date
         ELSE i.created_at >= $5
           AND coalesce(least(i.started_on, i.completed_on, i.closed_on) >= $3::date, true)
       END
     ORDER BY raised.at, w.id`,
    [person, site, from, to, startOf(from), startOf(addDays(to, 1))],
  );
  const jobs: DatedBreakdown[] = [];
  let undated = 0;
  for (const { raised_at, old_day, ...job } of rows) {
    const day = raised_at ? siteToday(raised_at, time_zone) : old_day;
    if (day !== null) jobs.push({ ...job, day, timed: raised_at !== null });
    else if (couldBeMissing(job, component)) undated++;
  }
  // Within a day the query's order stands.
  jobs.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  return { jobs, undated };
}

export type RepeatBreakdownsService = ReturnType<
  typeof createRepeatBreakdownsService
>;

/**
 * Which breakdowns in a period repeat an earlier one (#1699), for someone who
 * reads the site's records. Access is checked on every read, in the snapshot
 * the records come from, and again once they are read.
 */
export function createRepeatBreakdownsService({
  pool,
  now = Date.now,
}: {
  pool: Pool;
  now?: () => number;
}) {
  async function find(
    client: PoolClient,
    person: string,
    site: string,
    { component: wanted, ...dates }: RepeatBreakdownsQuery,
  ): Promise<RepeatBreakdowns | RepeatBreakdownsRefusal> {
    if (!(await readablePmSite(client, person, site)))
      return { error: "not_found" };
    const at = await siteHistory(client, site);
    if (!at) return { error: "not_found" };
    const component = wanted ?? null;
    const clock = new Date(now());
    const range = pmComplianceRange(
      dates,
      pmDay(siteToday(clock, at.time_zone)),
    );
    if ("problem" in range) return { error: "bad_request", ...range };
    if (component !== null && !COMPONENT_ID.test(component))
      return {
        error: "bad_request",
        field: "component",
        problem: "not_a_component",
      };

    const period = { from: pmIsoDay(range.from), to: pmIsoDay(range.to) };
    const from = addDays(period.from, -REPEAT_LOOKBACK_DAYS);
    const { jobs, undated } = await breakdownsOf(client, person, site, {
      from,
      to: period.to,
      time_zone: at.time_zone,
      component,
    });
    return {
      site_id: site,
      as_of: clock.toISOString(),
      time_zone: at.time_zone,
      period,
      component,
      lookback_days: REPEAT_LOOKBACK_DAYS,
      history: {
        basis: "readable_records",
        from,
        recorded_from: at.recorded_from,
        undated,
        complete:
          undated === 0 &&
          at.recorded_from !== null &&
          from >= siteToday(new Date(at.recorded_from), at.time_zone),
      },
      ...findRepeats(jobs, period, component),
    };
  }

  return {
    async read(
      person: string,
      site: string,
      query: RepeatBreakdownsQuery,
    ): Promise<RepeatBreakdowns | RepeatBreakdownsRefusal> {
      const client = await pool.connect();
      let found: RepeatBreakdowns | RepeatBreakdownsRefusal;
      try {
        await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
        found = await find(client, person, site, query);
      } finally {
        await client.query("ROLLBACK");
        client.release();
      }
      // The snapshot can't show access that ended while it was read.
      return (await readablePmSite(pool, person, site))
        ? found
        : { error: "not_found" };
    },
  };
}
