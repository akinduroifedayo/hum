import {
  type AnswerStamps,
  type AssetImpact,
  answerStampsOf,
  type FailedAnswer,
  type FailedComponent,
  type FailedEvidence,
  type FailureVerdict,
  failedRevision,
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
import { failuresReceived, interruptionOf } from "./stop-interruption.ts";
import { readerAt } from "./stop-reasons.ts";

/** How one answer on a failure counts beside the others in its interruption. */
interface FailureShown {
  /**
   * The stop whose correction settled this answer for the counts: made on one
   * that overlaps it, and after Hum had this answer or naming it. Null when it
   * counts.
   */
  failed_settled_by: string | null;
  /**
   * What a correction sends as `evidence` to say this answer was in view. Null
   * with no answer, and on a machine where nobody corrected one.
   */
  failed_revision: string | null;
}

/** A Supervisor's correction of `failed`, with the reason it gave then. */
export interface FailedRuling {
  failed: FailedAnswer;
  reason: string | null;
  by: string;
  by_name: string | null;
  at: string;
  /** The other answers that were in view. Null when it didn't say. */
  evidence: FailedEvidence[] | null;
}

/** One stop behind the counts, as it was recorded. */
export interface StopEvidence extends FailureShown {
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
  /**
   * What its whole interruption comes to: every stop that overlaps it, with
   * those outside the dates. `disputed` when answers that count disagree.
   */
  failed_verdict: FailureVerdict;
  /** Null when no Supervisor corrected `failed` on this stop. */
  failed_ruling: FailedRuling | null;
  /** What others who reported this same stop answered. */
  also_reported: (StopAccount & FailureShown)[];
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
  /** Stops in the dates, as `stops` lists them below, with no reason recorded. */
  uncoded_stops: number;
  /**
   * Each machine's own time and failures. Never add the times up: one failure
   * can stop several machines at once, and their sum isn't time a line lost.
   */
  assets: (Omit<
    AssetImpact,
    "asset_id" | "stop_ids" | "outside_ids" | "settled_by" | "verdicts"
  > & {
    asset: { id: string; code: string | null; name: string };
    stops: StopEvidence[];
    /**
     * Stops outside the dates that overlap one in them, so they are part of the
     * same interruption and can decide whether it was a failure. No count and
     * no time here includes them.
     */
    outside_period: StopEvidence[];
  })[];
}

/** A stop as the counts judge it. The read adds what they come to. */
type Stop = Omit<
  StopEvidence,
  keyof FailureShown | "failed_verdict" | "failed_ruling" | "also_reported"
> & { also_reported: StopAccount[]; failed_evidence: FailedEvidence[] | null };

interface Row extends Omit<Stop, "work_order" | "answered"> {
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
        // The stops in the dates, and those joined to them on either side.
        const { rows } = await client.query<
          Omit<Row, "stopped_at" | "restarted_at" | "reached_at"> & {
            stopped_at: Date;
            restarted_at: Date | null;
            reached_at: Date;
          }
        >(
          `SELECT d.id, d.stopped_at, d.restarted_at, d.start_uncertain, d.planned,
             d.stop_reason, d.failed, d.component, d.answered, d.failed_evidence,
             ${ACCOUNTS} AS also_reported, d.created_by AS recorded_by_id,
             p.name AS recorded_by, d.created_at AS reached_at,
             a.id AS asset_id, a.code AS asset_code, a.name AS asset_name,
             w.id AS order_id, w.code AS order_code, w.title AS order_title
           FROM asset_downtime d
             JOIN asset a ON a.id = d.asset_id AND a.site_id = d.site_id
               AND a.deleted_at IS NULL AND a.undone_at IS NULL
             LEFT JOIN person p ON p.id::text = d.created_by
             LEFT JOIN work_order w ON w.id = ${openStopOrder("d")}
           WHERE d.site_id = $1 AND d.id IN (${interruptionOf(
             `SELECT id, asset_id, stopped_at, restarted_at FROM asset_downtime
              WHERE site_id = $1 AND deleted_at IS NULL AND stopped_at < $3
                AND (restarted_at IS NULL OR restarted_at > $2)
                AND tstzrange(stopped_at, restarted_at, '[]') && tstzrange($2, $3)`,
           )})
           ORDER BY d.stopped_at, d.id`,
          [site, period.starts_at, period.ends_at],
        );
        const names = new Map<
          string,
          StopImpactAnswer["assets"][number]["asset"]
        >();
        const evidence = new Map<string, Stop[]>();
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
            failed_evidence: row.failed_evidence,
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
        // Only a correction makes the order matter.
        const received = await failuresReceived(
          client,
          [...evidence.values()]
            .filter((stops) =>
              stops.some((stop) => stop.answered.failed?.corrected),
            )
            .flat()
            .flatMap((stop) => [stop, ...stop.also_reported])
            .map(({ id }) => id),
        );
        const inOrder = (id: string) =>
          received.get(id) ?? {
            failed_received: null,
            failed_corrected: null,
            reason: null,
          };
        const { assets, ...counts } = stopImpact(
          [...evidence].flatMap(([asset_id, stops]) =>
            stops.map((stop) => ({
              id: stop.id,
              asset_id,
              stopped_at: stop.stopped_at,
              restarted_at: stop.restarted_at,
              failed: stop.failed,
              failed_received: inOrder(stop.id).failed_received,
              failed_corrected: inOrder(stop.id).failed_corrected,
              failed_evidence: stop.failed_evidence,
              accounts: stop.also_reported.map((account) => ({
                id: account.id,
                failed: account.failed ?? "unknown",
                failed_received: inOrder(account.id).failed_received,
              })),
            })),
          ),
          { from: period.starts_at, to: period.ends_at, asOf: as_of },
        );
        const shown = assets.map(
          ({
            asset_id,
            stop_ids,
            outside_ids,
            settled_by,
            verdicts,
            ...impact
          }) => {
            const settled = <T extends { id: string }>(each: T) => ({
              ...each,
              failed_settled_by: settled_by[each.id] ?? null,
              failed_revision: failedRevision(inOrder(each.id)),
            });
            const shownAs = (ids: string[]) =>
              (evidence.get(asset_id) ?? [])
                .filter(({ id }) => ids.includes(id))
                .map(({ failed_evidence, ...stop }) => {
                  const { failed } = stop.answered;
                  return {
                    ...settled(stop),
                    failed_verdict: verdicts[stop.id] ?? "unknown",
                    failed_ruling: failed?.corrected
                      ? {
                          failed: stop.failed,
                          reason: inOrder(stop.id).reason,
                          by: failed.by,
                          by_name: failed.by_name,
                          at: failed.at,
                          evidence: failed_evidence,
                        }
                      : null,
                    also_reported: stop.also_reported.map(settled),
                  };
                });
            return {
              asset: names.get(asset_id) ?? {
                id: asset_id,
                code: null,
                name: "",
              },
              ...impact,
              stops: shownAs(stop_ids),
              outside_period: shownAs(outside_ids),
            };
          },
        );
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
