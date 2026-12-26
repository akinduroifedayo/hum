import type { ActorTx } from "@hum/db";
import type {
  RuleCondition,
  RuleEventKind,
  RuleMatch,
  RulePreview,
  Urgency,
  WorkType,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import type { RuleRun } from "./automation-engine.ts";
import { previewRule } from "./automation-match.ts";
import { insertWorkOrder } from "./work-orders.ts";

/**
 * An automation rule's action that raises a work order on the asset its event
 * is about (#1502, Automation rule 3), how often it would have in the last 30
 * days, and what a work order it raised says about its rule.
 */

type Db = Pool | PoolClient;

/** What the author picks. The priority comes from the site's table (WO rule 6). */
export interface RaiseWorkOrderAction {
  kind: "raise_work_order";
  title: string;
  work_type: WorkType;
  urgency: Urgency;
}

/** What the action did, as its run's `did` keeps it. */
export type RaiseOutcome = { kind: "raise_work_order" } & (
  | { did: "raised" | "matched_again"; work_order_id: string }
  | {
      did: "nothing";
      why: "no_asset" | "asset_retired" | "reading_not_confirmed";
    }
);

/**
 * Asks the approver when an approval rule matches new work (Approval rule
 * 12), in the transaction that raises it. The shape is #1481's
 * `askForApproval`, whose `before` is null for a new work order.
 */
export type AskForApproval = (
  tx: ActorTx,
  workOrderId: string,
  before: null,
) => Promise<void>;

interface Subject {
  asset_id: string | null;
  /** False for a reading that is held, flagged or void now. */
  counts: boolean;
}

/** The asset each event is about: a reading's is its meter's. A decision about a reading replaces its first flag. */
async function subjectsOf(
  db: Db,
  events: readonly string[],
): Promise<Map<string, Subject>> {
  const { rows } = await db.query<Subject & { id: string }>(
    `SELECT e.id, coalesce(m.asset_id, (e.facts #>> '{asset,id}')::uuid) AS asset_id,
            e.record_table <> 'meter_reading' OR coalesce(
              (SELECT NOT (d.kind = 'void' OR (d.kind = 'release' AND d.flag IS NOT NULL))
               FROM meter_decision d
               WHERE d.site_id = r.site_id AND d.meter_id = r.meter_id AND d.reading_id = r.id
               ORDER BY d.sync_seq DESC LIMIT 1),
              NOT r.held AND r.flag IS NULL, false) AS counts
     FROM hum_event e
     LEFT JOIN meter_reading r
       ON e.record_table = 'meter_reading' AND r.id = e.record_id AND r.site_id = e.site_id
     LEFT JOIN meter m ON m.id = r.meter_id
     WHERE e.id = ANY ($1::uuid[])`,
    [events],
  );
  return new Map(rows.map(({ id, ...subject }) => [id, subject]));
}

/**
 * Raises the work order, or lists the match on the one this rule already has
 * open on the asset. For the engine's `TakeAction`: the engine holds the
 * site's row, so two matches can't both find none open. A move under way on
 * the open one is waited for, so work being completed or cancelled counts as
 * it ends.
 */
export async function raiseWorkOrder(
  tx: ActorTx,
  { rule, event }: RuleRun,
  action: RaiseWorkOrderAction,
  askForApproval: AskForApproval,
): Promise<RaiseOutcome> {
  const { kind } = action;
  const subject = (await subjectsOf(tx.client, [event.id])).get(event.id);
  if (subject && !subject.counts)
    return { kind, did: "nothing", why: "reading_not_confirmed" };
  const assetId = subject?.asset_id;
  if (!assetId) return { kind, did: "nothing", why: "no_asset" };

  const open = await tx.client.query<{ id: string }>(
    `SELECT w.id FROM work_order w
     WHERE w.site_id = $1 AND w.asset_id = $2 AND w.deleted_at IS NULL
       AND w.status NOT IN ('complete', 'closed', 'cancelled')
       AND EXISTS (SELECT 1 FROM audit_entry made
                   WHERE made.table_name = 'work_order' AND made.record_id = w.id
                     AND made.action = 'create' AND made.source = 'automation_rule'
                     AND made.source_id = $3)
     ORDER BY w.created_at DESC, w.id LIMIT 1
     FOR SHARE OF w`,
    [rule.site_id, assetId, rule.id],
  );
  if (open.rows[0])
    return { kind, did: "matched_again", work_order_id: open.rows[0].id };

  const found = await tx.client.query<{
    location_id: string;
    retired: boolean;
  }>(
    `SELECT location_id, state = 'retired' AS retired FROM asset
     WHERE id = $1 AND site_id = $2 AND deleted_at IS NULL FOR SHARE`,
    [assetId, rule.site_id],
  );
  const asset = found.rows[0];
  if (!asset) return { kind, did: "nothing", why: "no_asset" };
  if (asset.retired) return { kind, did: "nothing", why: "asset_retired" };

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
  await askForApproval(tx, id, null);
  return { kind, did: "raised", work_order_id: id };
}

export interface RaisePreview extends Omit<RulePreview, "matches"> {
  /** Newest first, each with what the action would have done. */
  matches: (RuleMatch & { did: RaiseOutcome["did"] })[];
  /** How many work orders it would have raised. */
  raised: number;
}

/**
 * The rule's 30-day preview (Automation rule 8) with the work orders it would
 * have raised. It writes nothing. Nobody knows when work that was never
 * raised would have ended, so each counts as open to the end: `raised` is the
 * fewest it could be.
 */
export async function previewRaises(
  db: Db,
  personId: string,
  siteId: string,
  rule: { event: RuleEventKind; conditions: readonly RuleCondition[] },
  now: Date,
): Promise<RaisePreview | { error: "not_found" | "role_refused" }> {
  const preview = await previewRule(db, personId, siteId, rule, now);
  if ("error" in preview) return preview;
  const subjects = await subjectsOf(
    db,
    preview.matches.map((match) => match.event_id),
  );
  const open = new Set<string>();
  const matches = preview.matches
    .toReversed()
    .map((match): RaisePreview["matches"][number] => {
      const subject = subjects.get(match.event_id);
      if (!subject?.counts || !subject.asset_id)
        return { ...match, did: "nothing" };
      const did = open.has(subject.asset_id) ? "matched_again" : "raised";
      open.add(subject.asset_id);
      return { ...match, did };
    })
    .reverse();
  return { ...preview, matches, raised: open.size };
}

/** One match of the rule, with the reading that made it, if one did. */
export interface RaiseMatch {
  event_id: string;
  /** When the rule ran. */
  at: Date;
  reading: { value: number; unit: string; recorded_at: string } | null;
}

export interface RaisedByRule {
  /** The rule and its author, as they were named when it raised the work. */
  rule: { id: string; name: string };
  author: { id: string; name: string };
  /** What raised it; null when its run isn't there. */
  match: RaiseMatch | null;
  /** The matches since, while it was open: newest first. */
  matched_again: RaiseMatch[];
}

/**
 * The rule behind a work order and what it matched, or null when no rule
 * raised it. The caller has checked that the reader may open the work order.
 */
export async function raisedByRule(
  db: Db,
  workOrderId: string,
): Promise<RaisedByRule | null> {
  const made = await db.query<{
    rule_id: string;
    rule_name: string;
    author_id: string;
    author_name: string;
  }>(
    `SELECT source_id AS rule_id, source_name AS rule_name,
            source_by_id AS author_id, source_by_name AS author_name
     FROM audit_entry
     WHERE table_name = 'work_order' AND record_id = $1
       AND action = 'create' AND source = 'automation_rule'`,
    [workOrderId],
  );
  const from = made.rows[0];
  if (!from) return null;
  const { rows } = await db.query<RaiseMatch & { did: RaiseOutcome["did"] }>(
    `SELECT run.event_id, run.created_at AS at, done ->> 'did' AS did,
            CASE WHEN r.id IS NOT NULL THEN jsonb_build_object(
              'value', r.value, 'unit', m.unit, 'recorded_at', r.recorded_at) END AS reading
     FROM automation_rule_run run
     CROSS JOIN LATERAL jsonb_array_elements(run.did) WITH ORDINALITY AS x (done, position)
     LEFT JOIN meter_reading r ON run.record_table = 'meter_reading' AND r.id = run.record_id
     LEFT JOIN meter m ON m.id = r.meter_id
     WHERE run.rule_id = $1 AND done ->> 'kind' = 'raise_work_order'
       AND done ->> 'work_order_id' = $2
     ORDER BY run.created_at DESC, run.sync_seq DESC, x.position DESC`,
    [from.rule_id, workOrderId],
  );
  const matches = rows.map(({ did, ...match }) => ({ did, match }));
  return {
    rule: { id: from.rule_id, name: from.rule_name },
    author: { id: from.author_id, name: from.author_name },
    match: matches.find(({ did }) => did === "raised")?.match ?? null,
    matched_again: matches
      .filter(({ did }) => did === "matched_again")
      .map(({ match }) => match),
  };
}
