import {
  type AnswerStamps,
  type AssetImpact,
  answerStampsOf,
  type FailedAnswer,
  type FailedComponent,
  type PickValue,
  type Planned,
  type PmComplianceRangeError,
  pmComplianceRange,
  pmDay,
  type StopAccount,
  type StopImpact,
  siteToday,
  stopImpact,
} from "@hum/session";
import { reliabilityPeriods } from "@hum/session/report-reliability";
import type { Pool } from "pg";
import { openStopOrder } from "./access.ts";
import { ACCOUNTS } from "./asset-downtime.ts";
import { siteHistory } from "./site-history.ts";
import { readerAt } from "./stop-reasons.ts";

/** One stop behind the counts, as it was recorded. */
export interface StopEvidence {
  id: string;
  stopped_at: string;
  restarted_at: string | null;
  start_uncertain: boolean;
  planned: Planned;
  /** Null when nobody recorded a reason. "Unknown reason" is a reason. */
  stop_reason: PickValue | null;
  failed: FailedAnswer;
  component: FailedComponent | null;
  answered: AnswerStamps;
  /** What others who reported this same stop answered. */
  also_reported: StopAccount[];
  recorded_by_id: string;
  recorded_by: string | null;
  reached_at: string;
  /** Null with none, and when this reader can't open it. */
  work_order: { id: string; code: string | null; title: string } | null;
}

export interface StopImpactAnswer extends Omit<StopImpact, "assets"> {
  site_id: string;
  as_of: string;
  /** When this site's records start, so an empty answer isn't read as no stops. */
  recorded_from: string | null;
  period: {
    from: string;
    to: string;
    starts_at: string;
    ends_at: string;
    so_far: boolean;
  };
  /** Stops listed below with no reason recorded. */
  uncoded_stops: number;
  /**
   * Each machine's own time and failures. Never add the times up: one failure
   * can stop several machines at once, and their sum isn't time a line lost.
   */
  assets: (Omit<AssetImpact, "asset_id" | "stop_ids"> & {
    asset: { id: string; code: string | null; name: string };
    stops: StopEvidence[];
  })[];
}

interface Row extends Omit<StopEvidence, "work_order" | "answered"> {
  asset_id: string;
  asset_code: string | null;
  asset_name: string;
  answered: Record<string, unknown>;
  order_id: string | null;
  order_code: string | null;
  order_title: string | null;
}

export function createStopImpactService({
  pool,
  now = Date.now,
}: {
  pool: Pool;
  now?: () => number;
}) {
  return {
    /** Which machines stopped in these site dates, and which of them failed. */
    async read(
      person: string,
      site: string,
      query: { days?: string; from?: string; to?: string },
    ): Promise<
      | StopImpactAnswer
      | { error: "not_found" }
      | ({ error: "bad_request" } & PmComplianceRangeError)
    > {
      const client = await pool.connect();
      try {
        await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
        if (!(await readerAt(client, person, site)))
          return { error: "not_found" };
        const at = await siteHistory(client, site);
        if (!at) return { error: "not_found" };
        const clock = new Date(now());
        const range = pmComplianceRange(
          query,
          pmDay(siteToday(clock, at.time_zone)),
        );
        if ("problem" in range) return { error: "bad_request", ...range };
        const as_of = clock.toISOString();
        const { period } = reliabilityPeriods(range, clock, at.time_zone);
        // An earlier stop can join one that began in the dates only by
        // reaching them, so none that ended before is needed. One that ended
        // just as they began is left out below when nothing goes on from it.
        const { rows } = await client.query<
          Omit<Row, "stopped_at" | "restarted_at" | "reached_at"> & {
            stopped_at: Date;
            restarted_at: Date | null;
            reached_at: Date;
          }
        >(
          `SELECT d.id, d.stopped_at, d.restarted_at, d.start_uncertain, d.planned,
             d.stop_reason, d.failed, d.component, d.answered,
             ${ACCOUNTS} AS also_reported, d.created_by AS recorded_by_id,
             p.name AS recorded_by, d.created_at AS reached_at,
             a.id AS asset_id, a.code AS asset_code, a.name AS asset_name,
             w.id AS order_id, w.code AS order_code, w.title AS order_title
           FROM asset_downtime d
             JOIN asset a ON a.id = d.asset_id AND a.site_id = d.site_id
               AND a.deleted_at IS NULL AND a.undone_at IS NULL
             LEFT JOIN person p ON p.id::text = d.created_by
             LEFT JOIN work_order w ON w.id = ${openStopOrder("d")}
           WHERE d.site_id = $1 AND d.deleted_at IS NULL AND d.stopped_at < $3
             AND (d.restarted_at IS NULL OR d.restarted_at >= $2)
           ORDER BY d.stopped_at, d.id`,
          [site, period.starts_at, period.ends_at],
        );
        const names = new Map<
          string,
          StopImpactAnswer["assets"][number]["asset"]
        >();
        const evidence = new Map<string, StopEvidence[]>();
        for (const row of rows) {
          names.set(row.asset_id, {
            id: row.asset_id,
            code: row.asset_code,
            name: row.asset_name,
          });
          const stops = evidence.get(row.asset_id) ?? [];
          evidence.set(row.asset_id, stops);
          stops.push({
            id: row.id,
            stopped_at: row.stopped_at.toISOString(),
            restarted_at: row.restarted_at?.toISOString() ?? null,
            start_uncertain: row.start_uncertain,
            planned: row.planned,
            stop_reason: row.stop_reason,
            failed: row.failed,
            component: row.component,
            answered: answerStampsOf(row.answered),
            also_reported: row.also_reported,
            recorded_by_id: row.recorded_by_id,
            recorded_by: row.recorded_by,
            reached_at: row.reached_at.toISOString(),
            work_order: row.order_id
              ? {
                  id: row.order_id,
                  code: row.order_code,
                  title: row.order_title ?? "",
                }
              : null,
          });
        }
        const { assets, ...counts } = stopImpact(
          [...evidence].flatMap(([asset_id, stops]) =>
            stops.map((stop) => ({
              id: stop.id,
              asset_id,
              stopped_at: stop.stopped_at,
              restarted_at: stop.restarted_at,
              failed: stop.failed,
              failed_corrected_at: stop.answered.failed?.corrected
                ? stop.answered.failed.at
                : null,
              accounts: stop.also_reported.map((account) => ({
                failed: account.failed ?? "unknown",
                reached_at: account.reached_at,
              })),
            })),
          ),
          { from: period.starts_at, to: period.ends_at, asOf: as_of },
        );
        const shown = assets.map(({ asset_id, stop_ids, ...impact }) => ({
          asset: names.get(asset_id) ?? { id: asset_id, code: null, name: "" },
          ...impact,
          stops: (evidence.get(asset_id) ?? []).filter(({ id }) =>
            stop_ids.includes(id),
          ),
        }));
        return {
          site_id: site,
          as_of,
          recorded_from: at.recorded_from,
          period,
          ...counts,
          uncoded_stops: shown
            .flatMap(({ stops }) => stops)
            .filter((stop) => stop.stop_reason === null).length,
          assets: shown,
        };
      } finally {
        await client.query("ROLLBACK");
        client.release();
      }
    },
  };
}
