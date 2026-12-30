import type { ActorTx } from "@hum/db";
import type {
  RaiseOutcome,
  RaiseWorkOrderAction,
  RuleMatch,
  RulePreview,
} from "@hum/session";
import pg, { type Pool, type PoolClient } from "pg";
import type { RuleRun } from "./automation-engine.ts";
import type { RuleFacts } from "./automation-match.ts";
import { withoutContents } from "./event-readers.ts";
import { insertWorkOrder } from "./work-orders.ts";

/**
 * An automation rule's action that raises a work order on the asset its event
 * is about (#1502, Automation rule 3), and how often it would have in the last
 * 30 days.
 */

type Db = Pool | PoolClient;

const DONE: readonly unknown[] = ["complete", "closed", "cancelled"];

/** What the action did, as its run's `did` keeps it. */
export type RaiseDid = { kind: "raise_work_order" } & (
  | (Extract<RaiseOutcome, { did: "raised" | "matched_again" }> & {
      work_order_id: string;
      /** The reading behind it. Its run is listed on the asset, and its event goes in time. */
      reading_id?: string;
    })
  | Extract<RaiseOutcome, { did: "nothing" }>
  /** The database would never take the work order as the rule has it. */
  | { did: "nothing"; why: "refused" }
);

/**
 * An error no retry can change: a value the database won't hold, or a record
 * one of its checks refuses. Any other, such as a lock or a lost connection,
 * may pass, so its event is tried again.
 */
const REFUSED_FOR_GOOD = /^(?:22...|23502|23503|23514|P0001)$/;

const assetOf = (facts: RuleFacts | null): string | null => {
  const id = facts?.asset?.id;
  return typeof id === "string" ? id : null;
};

/**
 * Raises the work order, or lists the match on the newest one this rule has
 * open on the asset. The engine holds the site's row, so two matches can't
 * both find none open.
 *
 * It waits for no lock. A person's write can hold the open work and wait for
 * the site's next code, which this may hold from an earlier rule, and the one
 * that then loses must never be the person's. So the event gives way: it is
 * tried again a little later, and work that was being completed or cancelled
 * counts as it ended.
 */
export async function raiseWorkOrder(
  tx: ActorTx,
  { rule, event }: RuleRun,
  action: RaiseWorkOrderAction,
): Promise<RaiseDid> {
  const { kind } = action;
  const reading =
    event.record_table === "meter_reading"
      ? { reading_id: event.record_id }
      : {};
  // For the locks this can't ask for with NOWAIT, such as one a trigger takes.
  await tx.client.query("SET LOCAL lock_timeout = '10ms'");
  // A confirmed reading can still be voided before its event is read.
  const voided = await tx.client.query(
    `SELECT 1 FROM meter_reading r JOIN meter_decision d
       ON d.site_id = r.site_id AND d.meter_id = r.meter_id AND d.reading_id = r.id
     WHERE $1 = 'meter_reading' AND r.id = $2 AND d.kind = 'void'`,
    [event.record_table, event.record_id],
  );
  if (voided.rowCount)
    return { kind, did: "nothing", why: "reading_not_confirmed" };
  const assetId = assetOf(event.facts);
  if (!assetId) return { kind, did: "nothing", why: "no_asset" };

  const open = await tx.client.query<{ id: string }>(
    `SELECT w.id FROM work_order w
     WHERE w.site_id = $1 AND w.asset_id = $2 AND w.deleted_at IS NULL
       AND w.status <> ALL ($4::text[])
       AND EXISTS (SELECT 1 FROM audit_entry made
                   WHERE made.table_name = 'work_order' AND made.record_id = w.id
                     AND made.action = 'create' AND made.source = 'automation_rule'
                     AND made.source_id = $3)
     ORDER BY w.created_at DESC, w.id LIMIT 1
     FOR SHARE OF w NOWAIT`,
    [rule.site_id, assetId, rule.id, DONE],
  );
  if (open.rows[0])
    return {
      kind,
      did: "matched_again",
      work_order_id: open.rows[0].id,
      ...reading,
    };

  const found = await tx.client.query<{
    location_id: string;
    retired: boolean;
  }>(
    `SELECT a.location_id, a.state = 'retired' AS retired
     FROM asset a JOIN location l ON l.id = a.location_id
     WHERE a.id = $1 AND a.site_id = $2 AND a.deleted_at IS NULL AND a.undone_at IS NULL
       AND l.deleted_at IS NULL AND l.undone_at IS NULL
     FOR SHARE OF a, l NOWAIT`,
    [assetId, rule.site_id],
  );
  const asset = found.rows[0];
  if (!asset) return { kind, did: "nothing", why: "no_asset" };
  if (asset.retired) return { kind, did: "nothing", why: "asset_retired" };

  // The lock `hum_work_order_rules` takes for the next code.
  const { rows } = await tx.client.query<{ free: boolean }>(
    "SELECT pg_try_advisory_xact_lock(hashtextextended('code:' || $1::text || ':work_order', 0)) AS free",
    [rule.site_id],
  );
  if (!rows[0]?.free) throw new Error("the next work order code is taken");
  // Approval rules apply here as to any new work: `insertWorkOrder` is the one
  // place that asks for approval (#1481), so nothing here asks again.
  await tx.client.query("SAVEPOINT raise_work_order");
  try {
    const { id } = await insertWorkOrder(tx, tx.actor, rule.site_id, {
      asset_id: assetId,
      location_id: asset.location_id,
      title: action.title,
      work_type: action.work_type,
      sub_type_id: null,
      description: null,
      estimated_hours: null,
      urgency: action.urgency,
    });
    return { kind, did: "raised", work_order_id: id, ...reading };
  } catch (err) {
    if (
      !(err instanceof pg.DatabaseError) ||
      !REFUSED_FOR_GOOD.test(err.code ?? "")
    )
      throw err;
    await tx.client.query("ROLLBACK TO SAVEPOINT raise_work_order");
    console.error(
      `automation rule ${rule.id} can't raise work for event ${event.id}:`,
      withoutContents(err),
    );
    return { kind, did: "nothing", why: "refused" };
  }
}

/** What the rule's own work order was from `at` on, until its next step. */
interface Step {
  id: string;
  /** The event it was raised for. */
  raised_for: string;
  at: Date;
  asset_id: string | null;
  open: boolean;
}

/** The steps of each work order the rule raised, oldest first. */
async function stepsOf(
  db: Db,
  site: string,
  ruleId: string,
): Promise<Step[][]> {
  const { rows } = await db.query<Step>(
    `SELECT a.record_id AS id, own.event_id AS raised_for, a.created_at AS at,
            a.after_value ->> 'asset_id' AS asset_id,
            a.after_value ->> 'deleted_at' IS NULL
              AND a.after_value ->> 'status' <> ALL ($3::text[]) AS open
     FROM (SELECT run.event_id, (done ->> 'work_order_id')::uuid AS id
           FROM automation_rule_run run CROSS JOIN LATERAL jsonb_array_elements(run.did) done
           WHERE run.rule_id = $1 AND run.site_id = $2 AND done ->> 'did' = 'raised') own
     JOIN audit_entry a ON a.table_name = 'work_order' AND a.record_id = own.id
     ORDER BY a.id`,
    [ruleId, site, DONE],
  );
  const orders = new Map<string, Step[]>();
  for (const step of rows)
    orders.set(step.id, [...(orders.get(step.id) ?? []), step]);
  return [...orders.values()];
}

interface Then {
  id: string;
  asset_id: string | null;
  /** The asset's state as the event reached Hum; null when it is gone, which only an import's undo makes it. */
  state: string | null;
  voided: boolean;
}

/** Each event's asset as it was then, and whether its reading is void now. */
async function thenOf(
  db: Db,
  events: readonly string[],
): Promise<Map<string, Then>> {
  const { rows } = await db.query<Then>(
    `SELECT e.id, e.facts #>> '{asset,id}' AS asset_id,
            CASE WHEN a.deleted_at IS NULL AND a.undone_at IS NULL
              THEN was.after_value ->> 'state' END AS state,
            EXISTS (SELECT 1 FROM meter_reading r JOIN meter_decision d
                      ON d.site_id = r.site_id AND d.meter_id = r.meter_id AND d.reading_id = r.id
                    WHERE e.record_table = 'meter_reading' AND r.id = e.record_id
                      AND d.kind = 'void') AS voided
     FROM hum_event e
     LEFT JOIN asset a ON a.id = (e.facts #>> '{asset,id}')::uuid
     LEFT JOIN LATERAL (
       SELECT entry.after_value FROM audit_entry entry
       WHERE entry.table_name = 'asset' AND entry.record_id = a.id
         AND entry.created_at <= e.created_at
       ORDER BY entry.id DESC LIMIT 1) was ON true
     WHERE e.id = ANY ($1::uuid[])`,
    [events],
  );
  return new Map(rows.map((row) => [row.id, row]));
}

/**
 * A rule's 30-day preview (Automation rule 8) with what raising a work order
 * would have done at each match, judged on the records as they were then. It
 * writes nothing. `ruleId` is the saved rule's, whose own work orders count
 * for as long as they were open.
 */
export async function withRaises<P extends RulePreview>(
  db: Db,
  site: string,
  ruleId: string | null,
  preview: P,
): Promise<P> {
  const events = await thenOf(
    db,
    preview.matches.map((match) => match.event_id),
  );
  const orders = ruleId ? await stepsOf(db, site, ruleId) : [];
  /** Assets with work that was never raised, which stays open. */
  const assumed = new Set<string>();
  const passed = new Set<string>();
  const wasOpen = (asset: string, at: Date) =>
    orders.some((steps) => {
      const last = steps.findLast((step) => step.at <= at);
      // Its rule ran a moment after the event it was raised for.
      const now =
        last ?? (passed.has(steps[0]?.raised_for ?? "") ? steps[0] : null);
      return now?.open === true && now.asset_id === asset;
    });
  const raiseAt = (match: RuleMatch): RaiseOutcome => {
    const then = events.get(match.event_id);
    if (!then?.asset_id || !then.state)
      return { did: "nothing", why: "no_asset" };
    if (then.state === "retired")
      return { did: "nothing", why: "asset_retired" };
    if (
      assumed.has(then.asset_id) ||
      wasOpen(then.asset_id, new Date(match.at))
    )
      return { did: "matched_again" };
    if (!orders.some((steps) => steps[0]?.raised_for === match.event_id))
      assumed.add(then.asset_id);
    return { did: "raised" };
  };
  const matches = preview.matches
    .toReversed()
    .map((match) => {
      const raise = raiseAt(match);
      passed.add(match.event_id);
      return {
        ...match,
        raise,
        ...(events.get(match.event_id)?.voided
          ? { voided_since: true as const }
          : {}),
      };
    })
    .reverse();
  const at_least = matches.filter(({ raise }) => raise.did === "raised").length;
  return { ...preview, matches, raises: { at_least } };
}
