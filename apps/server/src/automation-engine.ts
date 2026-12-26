import { type ActorTx, setAuditContext } from "@hum/db";
import { type RuleAction, ruleBuilderRoles } from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { rolesAt } from "./access.ts";
import { actingAs, matchesRule } from "./automation-match.ts";
import { type RunnableRule, runnableRules } from "./automation-rules.ts";
import {
  lockRuleAuthors,
  pauseIfRunningTooOften,
  SYSTEM_AUTOMATION,
} from "./automation-safety.ts";
import { type ReadEvent, readEvents } from "./event-readers.ts";
import { emitEvent, type Json } from "./events.ts";

/**
 * Runs automation rules (#1494, Automation rules 5 to 7, 9 and 10): each
 * committed event runs every rule that is on and matches it, once, in list
 * order. The runs, what their actions write and the event's mark are one
 * transaction, so a failure leaves none of them and the event is tried again.
 */

/** Its name in `hum_event_reader`, which migration 0205 adds, so no older event runs a rule. */
export const AUTOMATION_READER = "automation_rules";

/** One rule's run for one event, with the rule as it was matched. */
export interface RuleRun {
  id: string;
  rule: RunnableRule;
  event: ReadEvent;
}

/**
 * Takes one of a run's actions, in the run's transaction: `tx` writes as Hum,
 * with the rule as source and cause. Answers what it did, for the run's `did`,
 * in ids and codes; null when there was nothing to do.
 */
export type TakeAction = (
  tx: ActorTx,
  run: RuleRun,
  action: RuleAction,
) => Promise<Json>;

/** `notify` raises one event, about the same record; the notifications sender finds and tells the people. */
const takeAction: TakeAction = async (tx, { rule, event }, action) => {
  await emitEvent(tx, {
    kind: "automation_rule_notice",
    siteId: rule.site_id,
    recordTable: event.record_table as
      | "work_order"
      | "asset"
      | "location"
      | "pm",
    recordId: event.record_id,
    // The change's own time, so it joins that change's other notices.
    at: event.created_at,
    payload: {
      rule_id: rule.id,
      rule_name: rule.name,
      rule_version: rule.version,
      started_by: event.kind,
      person_ids: action.people,
      roles: action.roles,
      crew_ids: action.crews,
      skip_person_id: event.actor_person_id,
    },
  });
  return { kind: action.kind };
};

/**
 * Whether the asset is gone: only an import's undo removes or hides one. The
 * undo holds its assets FOR UPDATE, so it lands wholly before this or after
 * the run.
 */
async function assetGone(client: PoolClient, id: string): Promise<boolean> {
  const { rows } = await client.query<{ gone: boolean }>(
    `SELECT deleted_at IS NOT NULL OR undone_at IS NOT NULL AS gone
     FROM asset WHERE id = $1 FOR KEY SHARE`,
    [id],
  );
  return rows[0]?.gone ?? true;
}

/**
 * The same for a location. The undo's first, weaker lock on it lets this pass;
 * its FOR UPDATE, taken before it plans, then waits for the run. It never waits
 * for the site, so neither waits for the other in a circle.
 */
async function locationGone(client: PoolClient, id: string): Promise<boolean> {
  const { rows } = await client.query<{ gone: boolean }>(
    `SELECT deleted_at IS NOT NULL AS gone
     FROM location WHERE id = $1 FOR KEY SHARE`,
    [id],
  );
  return rows[0]?.gone ?? true;
}

async function runRules(
  client: PoolClient,
  event: ReadEvent,
  take: TakeAction,
): Promise<void> {
  const { site_id: site, facts, rules_on: on } = event;
  // None was on for it: also every event a rule caused (rule 6).
  if (!site || on.length === 0) return;
  // The lock a rule's change takes: no rule changes while they run, and one
  // rule's runs follow one another on every server.
  await client.query("SELECT 1 FROM site WHERE id = $1 FOR NO KEY UPDATE", [
    site,
  ]);
  await lockRuleAuthors(client, site);
  const rules = (await runnableRules(client, site)).filter(
    (rule) => rule.event === event.kind && on.includes(rule.switch_id),
  );
  if (
    event.record_table === "asset" &&
    (await assetGone(client, event.record_id))
  )
    return;
  if (
    event.record_table === "location" &&
    (await locationGone(client, event.record_id))
  )
    return;

  const tx: ActorTx = { actor: SYSTEM_AUTOMATION, client };
  await client.query("SELECT set_config('hum.actor', $1, true)", [tx.actor]);
  for (const rule of rules) {
    if (matchesRule(rule.conditions, facts) !== true) continue;
    await setAuditContext(tx, {
      source: {
        kind: "automation_rule",
        id: rule.id,
        name: rule.name,
        by: {
          personId: rule.author_id,
          role: actingAs(
            await rolesAt(client, rule.author_id, site),
            ruleBuilderRoles,
          ),
        },
      },
    });
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO automation_rule_run
         (site_id, rule_id, rule_version, event_id, event, record_table, record_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (rule_id, event_id) DO NOTHING RETURNING id`,
      [
        site,
        rule.id,
        rule.version,
        event.id,
        event.kind,
        event.record_table,
        event.record_id,
      ],
    );
    const id = rows[0]?.id;
    if (!id || (await pauseIfRunningTooOften(tx, rule, id))) continue;
    const did: Json[] = [];
    for (const action of rule.actions) {
      const done = await take(tx, { id, rule, event }, action);
      if (done !== null) did.push(done);
    }
    if (did.length > 0)
      await client.query(
        "UPDATE automation_rule_run SET did = $2 WHERE id = $1",
        [id, JSON.stringify(did)],
      );
  }
}

/** Runs the rules of every event waiting for them, up to `limit`. Returns how many events it read. */
export const runAutomationRules = (
  pool: Pool,
  {
    take = takeAction,
    limit,
  }: { take?: TakeAction | undefined; limit?: number } = {},
): Promise<number> =>
  readEvents(
    pool,
    AUTOMATION_READER,
    (client, event) => runRules(client, event, take),
    {
      limit,
    },
  );
