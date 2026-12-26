import { type ActorTx, setAuditContext } from "@hum/db";
import {
  isPlanningAction,
  type NotifyAction,
  type RuleAction,
  ruleBuilderRoles,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { rolesAt } from "./access.ts";
import { actingAs, matchesRule } from "./automation-match.ts";
import { takePlanningAction } from "./automation-planning-take.ts";
import { raiseWorkOrder } from "./automation-raise.ts";
import { type RunnableRule, rulesOnFor } from "./automation-rules.ts";
import {
  lockRuleAuthors,
  pauseIfRunningTooOften,
  SYSTEM_AUTOMATION,
} from "./automation-safety.ts";
import { type ReadEvent, readEvents } from "./event-readers.ts";
import { emitEvent, type Json } from "./events.ts";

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

const takeAction: TakeAction = (tx, run, action) =>
  isPlanningAction(action)
    ? takePlanningAction(tx, run, action)
    : action.kind === "raise_work_order"
      ? raiseWorkOrder(tx, run, action)
      : notify(tx, run, action);

type NoticeRecord = "work_order" | "asset" | "location" | "pm";

/** The record a notice opens: the event's own, or the asset a reading was taken on. */
function noticeAbout(event: ReadEvent): {
  recordTable: NoticeRecord;
  recordId: string;
} | null {
  if (event.record_table !== "meter_reading")
    return {
      recordTable: event.record_table as NoticeRecord,
      recordId: event.record_id,
    };
  const asset = event.facts?.asset?.id;
  return typeof asset === "string"
    ? { recordTable: "asset", recordId: asset }
    : null;
}

/** Raises one event; the notifications sender finds and tells the people. */
async function notify(
  tx: ActorTx,
  { rule, event }: RuleRun,
  action: NotifyAction,
): Promise<Json> {
  const about = noticeAbout(event);
  if (!about) return null;
  await emitEvent(tx, {
    kind: "automation_rule_notice",
    siteId: rule.site_id,
    ...about,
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

/** The asset an event is about: its record, or the one a reading was taken on. */
const assetOfEvent = ({ record_table, record_id, facts }: ReadEvent) =>
  record_table === "asset"
    ? record_id
    : record_table === "meter_reading"
      ? facts?.asset?.id
      : undefined;

/**
 * Whether the event's asset or location is gone, or the asset its reading was
 * taken on: only an import's undo removes one, or keeps it hidden. The undo
 * holds what it takes FOR UPDATE before it plans, so it lands wholly before
 * this or after the run. A location's first, weaker lock lets this pass. The
 * undo never waits for the site or a rule's author, so neither waits for the
 * other in a circle. It locks assets before locations, as a run does.
 */
async function recordGone(
  client: PoolClient,
  event: ReadEvent,
): Promise<boolean> {
  const [table, id] =
    event.record_table === "location"
      ? ["location", event.record_id]
      : ["asset", assetOfEvent(event)];
  if (typeof id !== "string") return false;
  const { rows } = await client.query(
    `SELECT 1 FROM ${table}
     WHERE id = $1 AND deleted_at IS NULL AND undone_at IS NULL FOR KEY SHARE`,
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
  // The lock a rule's change takes: no rule changes while they run, and one
  // rule's runs follow one another on every server.
  await client.query("SELECT 1 FROM site WHERE id = $1 FOR NO KEY UPDATE", [
    site,
  ]);
  await lockRuleAuthors(client, site);
  const rules = await rulesOnFor(client, site, on);
  if (await recordGone(client, event)) return;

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
