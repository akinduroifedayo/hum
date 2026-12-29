import { type ActorTx, createRecord, updateRecord } from "@hum/db";
import {
  type ChecklistStepFields,
  checklistTemplateOf,
  normaliseStepFields,
  type PlanningAction,
  type PlanningRule,
  type RuleMatch,
  type RulePreview,
  type WorkType,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import type { RuleRun } from "./automation-engine.ts";
import {
  matchesRule,
  previewRule,
  type RuleFacts,
  ruleAccess,
} from "./automation-match.ts";
import {
  afterPlanning,
  decidePlanning,
  type PlanningDecision,
  type PlanningState,
  type PlanningThings,
} from "./automation-planning.ts";
import { emitPlanChanges, type Json, readWorkPlan } from "./events.ts";

/**
 * Takes an automation rule's planning actions on a work order, and previews
 * them (#1501). Both judge the work order from its audit trail, which keeps
 * it as it was after every change.
 */

type Db = Pool | PoolClient;

/**
 * One work order, as the transaction that wrote audit entry `entry` left it, or
 * as it is now. The entry may be another record's, such as an approval's.
 */
interface Moment {
  order: string;
  entry: string | null;
}

/**
 * Someone's own say on the checklist, in `step`, a checklist step's audit
 * entry: every change that neither a rule nor Hum made. A step that came with
 * the PM isn't one, nor is taking it off to follow the PM's new version,
 * whoever pressed the button.
 */
const CHOSE_CHECKLIST = `step.caused_by_rule IS NULL AND step.created_by NOT LIKE 'system:%'
  AND NOT (step.after_value ->> 'from_pm_version_id' IS NOT NULL AND (
    step.action = 'create'
    OR (step.after_value ->> 'deleted_at' IS NOT NULL AND EXISTS (
      SELECT 1 FROM audit_entry moved
      WHERE moved.table_name = 'work_order' AND moved.record_id = asked.record_id
        AND moved.sync_txid = step.sync_txid
        AND hum_sync_era(moved.sync_seq) = hum_sync_era(step.sync_seq)
        AND moved.before_value -> 'pm_version_id'
            IS DISTINCT FROM moved.after_value -> 'pm_version_id'))))`;

/** The work orders at `moments`, in their order; null for one that isn't there. */
async function ordersAt(
  db: Db,
  moments: readonly Moment[],
): Promise<(PlanningState | null)[]> {
  const { rows } = await db.query<{ n: number; state: PlanningState }>(
    `SELECT asked.n::int AS n, jsonb_build_object(
       'site_id', w.site_id, 'status', w.status, 'work_type', w.work_type,
       'lead_id', w.lead_id, 'crew_id', w.crew_id, 'sub_type_id', w.sub_type_id,
       'assignee_ids', w.assignee_ids,
       'begun', w.unplanned OR past.begun,
       'changed', ARRAY(SELECT jsonb_object_keys(w.field_versions)),
       'checks', ARRAY(SELECT jsonb_object_keys(w.readiness)),
       'past_checks', past.checks,
       'results', coalesce(list.results, false),
       'checklist', CASE WHEN list.chosen THEN 'person' WHEN list.by_rule THEN 'rule' END
     ) AS state
     FROM unnest($1::uuid[], $2::bigint[]) WITH ORDINALITY AS asked (record_id, entry, n)
     CROSS JOIN LATERAL (
       SELECT a.id, a.sync_txid, a.sync_seq, a.after_value FROM audit_entry a
       WHERE a.table_name = 'work_order' AND a.record_id = asked.record_id
         AND (asked.entry IS NULL OR a.id <= asked.entry
              OR EXISTS (SELECT 1 FROM audit_entry e
                         WHERE e.id = asked.entry AND e.sync_txid = a.sync_txid
                           AND hum_sync_era(e.sync_seq) = hum_sync_era(a.sync_seq)))
       ORDER BY a.id DESC LIMIT 1) was
     CROSS JOIN LATERAL jsonb_populate_record(NULL::work_order, was.after_value) w
     CROSS JOIN LATERAL (
       SELECT bool_or(a.after_value ->> 'status' IN ('in_progress', 'complete', 'closed')) AS begun,
              coalesce(array_agg(DISTINCT k.name) FILTER (WHERE k.name IS NOT NULL), '{}') AS checks
       FROM audit_entry a
       LEFT JOIN LATERAL jsonb_object_keys(a.after_value -> 'readiness') k (name) ON true
       WHERE a.table_name = 'work_order' AND a.record_id = asked.record_id
         AND a.id <= was.id) past
     CROSS JOIN LATERAL (
       SELECT bool_or(step.table_name <> 'checklist_step') AS results,
              bool_or(step.table_name = 'checklist_step' AND ${CHOSE_CHECKLIST}) AS chosen,
              bool_or(step.caused_by_rule IS NOT NULL) AS by_rule
       FROM audit_entry step
       WHERE step.after_value ->> 'work_order_id' = asked.record_id::text
         AND step.table_name IN ('checklist_step', 'checklist_result', 'checklist_signoff',
                                 'checkpoint_result')
         AND (asked.entry IS NULL OR step.id <= greatest(was.id, asked.entry)
              OR (step.sync_txid = was.sync_txid
                  AND hum_sync_era(step.sync_seq) = hum_sync_era(was.sync_seq)))) list`,
    [moments.map((m) => m.order), moments.map((m) => m.entry)],
  );
  const found = new Map(rows.map((row) => [row.n, row.state]));
  return moments.map((_, i) => found.get(i + 1) ?? null);
}

/** Which of what `actions` name the site can use now. */
async function thingsFor(
  db: Db,
  site: string,
  actions: readonly PlanningAction[],
): Promise<PlanningThings> {
  const ids = actions.flatMap((a) => ("value" in a ? [a.value] : []));
  const { rows } = await db.query<{
    kind: "lead" | "crew" | "sub_type" | "template";
    id: string;
    work_type: WorkType | null;
    row: unknown;
  }>(
    `SELECT 'lead' AS kind, p.id, NULL AS work_type, NULL::jsonb AS row
     FROM person p WHERE p.id = ANY ($2::uuid[]) AND hum_site_worker($1, p.id::text)
     UNION ALL SELECT 'crew', c.id, NULL, NULL FROM site_crew c
     WHERE c.id = ANY ($2::uuid[]) AND c.site_id = $1
       AND c.deleted_at IS NULL AND c.archived_at IS NULL
     UNION ALL SELECT 'sub_type', t.id, t.work_type, NULL FROM work_sub_type t
     JOIN site s ON s.organisation_id = t.organisation_id AND s.id = $1
     WHERE t.id = ANY ($2::uuid[]) AND t.deleted_at IS NULL
     UNION ALL SELECT 'template', t.id, NULL, to_jsonb(t) FROM checklist_template t
     WHERE t.id = ANY ($2::uuid[]) AND t.site_id = $1
       AND t.deleted_at IS NULL AND t.retired_at IS NULL`,
    [site, ids],
  );
  const of = (kind: (typeof rows)[number]["kind"]) =>
    rows.filter((row) => row.kind === kind);
  return {
    leads: new Set(of("lead").map((row) => row.id)),
    crews: new Set(of("crew").map((row) => row.id)),
    sub_types: new Map(
      of("sub_type").flatMap(({ id, work_type }) =>
        work_type ? [[id, work_type] as const] : [],
      ),
    ),
    templates: new Map<string, readonly ChecklistStepFields[]>(
      of("template").map(({ id, row }) => [
        id,
        checklistTemplateOf(row)?.steps ?? [],
      ]),
    ),
  };
}

async function writePlanning(
  tx: ActorTx,
  site: string,
  id: string,
  write: NonNullable<PlanningDecision["write"]>,
): Promise<void> {
  if ("column" in write) {
    const { column, value } = write;
    const before = await readWorkPlan(tx.client, id);
    await updateRecord(
      tx,
      "work_order",
      id,
      column === "lead_id"
        ? { lead_id: value }
        : column === "crew_id"
          ? { crew_id: value }
          : { sub_type_id: value },
    );
    await emitPlanChanges(tx, id, before);
  } else if ("checks" in write) {
    const { rows } = await tx.client.query<{ readiness: object }>(
      "SELECT readiness FROM work_order WHERE id = $1",
      [id],
    );
    const added = write.checks.map((check) => [check, { met: false }]);
    await updateRecord(tx, "work_order", id, {
      readiness: JSON.stringify({
        ...rows[0]?.readiness,
        ...Object.fromEntries(added),
      }),
    });
  } else {
    // After every step it ever had, as applying it by hand does.
    const { rows } = await tx.client.query<{ last: number }>(
      "SELECT coalesce(max(position), 0) AS last FROM checklist_step WHERE work_order_id = $1",
      [id],
    );
    for (const [i, step] of write.steps.entries())
      await createRecord(tx, "checklist_step", {
        site_id: site,
        work_order_id: id,
        position: (rows[0]?.last ?? 0) + i + 1,
        from_template_id: write.template,
        ...normaliseStepFields(step),
      });
  }
}

/** The part of an action that was written: all of it, or only the checks it added. */
const written = (
  action: PlanningAction,
  write: NonNullable<PlanningDecision["write"]>,
): PlanningAction =>
  "checks" in write
    ? { kind: "apply_readiness", checks: write.checks }
    : action;

/**
 * Takes one planning action in a run's transaction, as `TakeAction` does.
 * The engine holds the site and its rules' authors, and has named this rule
 * and its author as the change's source. Null when it leaves the work order
 * as it is, which it also does when the author may no longer build the
 * site's rules (rule 5).
 */
export async function takePlanningAction(
  tx: ActorTx,
  { rule, event }: Pick<RuleRun, "rule" | "event">,
  action: PlanningAction,
): Promise<Json> {
  if (event.record_table !== "work_order") return null;
  const { site_id: site, author_id: author } = rule;
  const access = await ruleAccess(tx.client, author, site);
  if ("error" in access || !access.builds) return null;

  // A person's change to it lands before this reads it, or after the run.
  await tx.client.query(
    "SELECT 1 FROM work_order WHERE id = $1 FOR NO KEY UPDATE",
    [event.record_id],
  );
  const [order] = await ordersAt(tx.client, [
    { order: event.record_id, entry: null },
  ]);
  if (order?.site_id !== site) return null;
  const { write } = decidePlanning(
    order,
    action,
    await thingsFor(tx.client, site, [action]),
  );
  if (!write) return null;
  await writePlanning(tx, site, event.record_id, write);
  return { ...written(action, write) };
}

/** A match, with what each of the rule's planning actions would have done, in their order. */
export interface PlanningMatch extends Omit<RuleMatch, "planning"> {
  planning: PlanningDecision[];
}
export type PlanningPreview = Omit<RulePreview, "matches"> & {
  matches: PlanningMatch[];
};

/**
 * What a rule's planning actions would have done in the last 30 days
 * (Automation rule 8), for someone who may build the site's rules: each work
 * order as it was when the event happened, after the rules `ahead` of this
 * one in the list, with the people, crews, sub-types and templates the site
 * has now. It reads only.
 */
export async function previewPlanning(
  db: Db,
  personId: string,
  site: string,
  rule: Omit<PlanningRule, "id" | "name">,
  ahead: readonly Omit<PlanningRule, "id" | "name">[],
  now: Date,
): Promise<PlanningPreview | { error: "not_found" | "role_refused" }> {
  const preview = await previewRule(db, personId, site, rule, now);
  if ("error" in preview) return preview;
  const before = ahead.filter(({ event }) => event === rule.event);
  const things = await thingsFor(db, site, [
    ...before.flatMap(({ actions }) => actions),
    ...rule.actions,
  ]);
  const matches = preview.matches.filter(
    (match) => match.record_table === "work_order",
  );
  const { rows } = await db.query<{
    id: string;
    entry: string;
    facts: RuleFacts;
  }>(
    `SELECT e.id, e.facts,
            coalesce(e.changes -> 0 ->> 'audit_entry_id', (
              SELECT max(a.id)::text FROM audit_entry a
              WHERE a.table_name = 'work_order' AND a.record_id = e.record_id
                AND a.created_at <= e.created_at)) AS entry
     FROM hum_event e WHERE e.id = ANY ($1::uuid[])`,
    [matches.map((match) => match.event_id)],
  );
  const events = new Map(rows.map((row) => [row.id, row]));
  const orders = await ordersAt(
    db,
    matches.map((match) => ({
      order: match.record_id,
      entry: events.get(match.event_id)?.entry ?? null,
    })),
  );
  return {
    ...preview,
    matches: matches.flatMap((match, i) => {
      const facts = events.get(match.event_id)?.facts;
      let order = orders[i];
      if (!order || !facts) return [];
      for (const { conditions, actions } of before)
        if (matchesRule(conditions, facts))
          for (const action of actions)
            order = afterPlanning(
              order,
              decidePlanning(order, action, things).write,
            );
      const planning: PlanningDecision[] = [];
      for (const action of rule.actions) {
        const decision = decidePlanning(order, action, things);
        planning.push(decision);
        order = afterPlanning(order, decision.write);
      }
      return [{ ...match, planning }];
    }),
  };
}

/** `previewPlanning`, with only what each match would have had filled in. */
export async function previewFilled(
  ...asked: Parameters<typeof previewPlanning>
): Promise<RulePreview | { error: "not_found" | "role_refused" }> {
  const { actions } = asked[3];
  const preview = await previewPlanning(...asked);
  if ("error" in preview) return preview;
  return {
    ...preview,
    matches: preview.matches.map((match) => ({
      ...match,
      planning: actions.flatMap((action, i) => {
        const write = match.planning[i]?.write;
        return write ? [written(action, write)] : [];
      }),
    })),
  };
}
