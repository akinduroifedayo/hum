import {
  addDays,
  type PmComplianceRangeError,
  pmComplianceRange,
  pmDay,
  pmIsoDay,
  siteToday,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { workOrderVisibleTo } from "./access.ts";
import { pmShared } from "./pms.ts";
import {
  type BreakdownJob,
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
   * What the answer rests on. It comes from the site and the dates alone, so
   * it is the same whether or not there is work this reader can't open.
   */
  history: {
    /** Always: only records the reader may open were looked at. */
    basis: "readable_records";
    /** The first day looked at, before the period. */
    from: string;
    /** When the site's records in Hum start; null with none. */
    recorded_from: string | null;
    /** Whether Hum was recording from the first day looked at. */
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

/**
 * The breakdowns the person may open that were raised from `from` to `to`,
 * oldest first. A job's day is the one reports raise it on: by the device's
 * clock when earlier, and for imported work the old system's day. Imported
 * work with no such day is left out: nothing says when it was.
 */
async function breakdownsOf(
  db: PoolClient,
  person: string,
  site: string,
  from: string,
  to: string,
): Promise<BreakdownJob[]> {
  const { rows } = await db.query<BreakdownJob>(
    `SELECT w.id, w.code, (raised.at AT TIME ZONE s.time_zone)::date::text AS day,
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
         WHERE e.work_order_id = w.id AND e.kind = 'created'))
       ELSE i.created_on::timestamp AT TIME ZONE s.time_zone END AS at) raised
     WHERE w.site_id = $2 AND ${workOrderVisibleTo("$1")}
       AND w.work_type = 'breakdown' AND w.status <> 'cancelled' AND w.deleted_at IS NULL
       AND raised.at >= ($3::date::timestamp AT TIME ZONE s.time_zone)
       AND raised.at < (($4::date + 1)::timestamp AT TIME ZONE s.time_zone)
     ORDER BY raised.at, w.id`,
    [person, site, from, to],
  );
  return rows;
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
    const jobs = await breakdownsOf(client, person, site, from, period.to);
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
        complete:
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
