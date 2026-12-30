import { type ActorTx, setAuditContext } from "@hum/db";
import {
  isPlanningAction,
  type NotifyAction,
  type RuleAction,
  ruleBuilderRoles,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { rolesAt } from "./access.ts";
import { actingAs, matchesRule, ruleSubject } from "./automation-match.ts";
import { takePlanningAction } from "./automation-planning-take.ts";
import { suggestPurchase } from "./automation-purchase.ts";
import { raiseWorkOrder } from "./automation-raise.ts";
import { type RunnableRule, rulesOnFor } from "./automation-rules.ts";
import {
  lockRuleAuthors,
  pauseIfRunningTooOften,
  SYSTEM_AUTOMATION,
} from "./automation-safety.ts";
import { type ReadEvent, readEvents } from "./event-readers.ts";
import { emitEvent, type Json } from "./events.ts";
import { callWebhook } from "./webhook-delivery.ts";

/**
 * Runs automation rules (#1494, Automation rules 5 to 7, 9 and 10): each
 * committed event runs every rule that was on for it, still is and matches it,
 * once, in list order, as the rule was when the event was written. One this
 * Hum can't read is skipped and logged, and never holds up the event. The runs,
 * what their actions write and the event's mark are one transaction, so a
 * failure leaves none of them and the event is tried again.
 */

/** Its name in `hum_event_reader`, which migration 0205 adds, so no older event runs a rule. */
export const AUTOMATION_READER = "automation_rules";

type Subject = NonNullable<ReturnType<typeof ruleSubject>>;

/** One rule's run for one event, with the rule as it was matched. */
export interface RuleRun {
  id: string;
  rule: RunnableRule;
  /** The record it acts on. */
  subject: Subject;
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

/** What Hum takes for each kind of action. */
const takeAction: TakeAction = (tx, run, action) => {
  if (isPlanningAction(action)) return takePlanningAction(tx, run, action);
  switch (action.kind) {
    case "raise_work_order":
      return raiseWorkOrder(tx, run, action);
    case "suggest_purchase":
      return suggestPurchase(tx, run, action);
    case "notify":
      return notify(tx, run, action);
    case "webhook":
      // Queued for the webhook worker, which sends it once this run is committed.
      return callWebhook(tx.client, {
        site: run.rule.site_id,
        event: run.event.id,
        run: run.id,
        webhook: action.webhook,
      });
  }
};

/** Raises one event, about the same record; the notifications sender finds and tells the people. */
async function notify(
  tx: ActorTx,
  { rule, event, subject }: RuleRun,
  action: NotifyAction,
): Promise<Json> {
  await emitEvent(tx, {
    kind: "automation_rule_notice",
    siteId: rule.site_id,
    recordTable: subject.record_table as
      | "work_order"
      | "asset"
      | "location"
      | "pm",
    recordId: subject.record_id,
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
}

/** What is true of each kind of record while a rule may act on it. An undo never keeps a PM hidden, only removes it. */
const STILL_HERE: Record<string, string> = {
  work_order: "deleted_at IS NULL AND undone_at IS NULL",
  pm: "deleted_at IS NULL",
  asset: "deleted_at IS NULL AND undone_at IS NULL",
  location: "deleted_at IS NULL AND undone_at IS NULL",
};

/**
 * Whether the work order, PM, asset or location a rule would act on is gone:
 * only an import's undo removes one, or keeps it hidden. The undo holds what it
 * takes FOR UPDATE before it plans, so it lands wholly before this or after the
 * run. A location's first, weaker lock lets this pass, as does the lock the
 * scheduler or an edit holds on a PM. The undo never waits for the site or a
 * rule's author, so neither waits for the other in a circle. It locks work
 * orders, then PMs, assets and locations; a run that then needs one of an
 * earlier kind doesn't wait for it (`raiseWorkOrder`).
 */
async function recordGone(
  client: PoolClient,
  { record_table: table, record_id: id }: Subject,
): Promise<boolean> {
  const here = STILL_HERE[table];
  if (!here) return false;
  const { rows } = await client.query(
    `SELECT 1 FROM ${table} WHERE id = $1 AND ${here} FOR KEY SHARE`,
    [id],
  );
  return rows.length === 0;
}

async function runRules(
  client: PoolClient,
  event: ReadEvent,
  take: TakeAction,
): Promise<void> {
  const { site_id: site, facts, rules_on: on } = event;
  // None was on for it: also every event a rule caused (rule 6).
  if (!site || on.length === 0) return;
  const subject = ruleSubject(event);
  if (!subject) return;
  // The lock a rule's change takes: no rule changes while they run, and one
  // rule's runs follow one another on every server.
  await client.query("SELECT 1 FROM site WHERE id = $1 FOR NO KEY UPDATE", [
    site,
  ]);
  await lockRuleAuthors(client, site);
  const rules = await rulesOnFor(client, site, on);
  if (await recordGone(client, subject)) return;

  const tx: ActorTx = { actor: SYSTEM_AUTOMATION, client };
  await client.query("SELECT set_config('hum.actor', $1, true)", [tx.actor]);
  for (const rule of rules) {
    if (rule.conditions === null) {
      // Trying again wouldn't make it read, so the event goes on without it.
      console.error(
        `${AUTOMATION_READER} skipped rule ${rule.id} for event ${event.id}: ${rule.unreadable} does not read`,
      );
      continue;
    }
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
        subject.record_table,
        subject.record_id,
      ],
    );
    const id = rows[0]?.id;
    if (!id || (await pauseIfRunningTooOften(tx, rule, id))) continue;
    const did: Json[] = [];
    for (const action of rule.actions) {
      const done = await take(tx, { id, rule, event, subject }, action);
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
