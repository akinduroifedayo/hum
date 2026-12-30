import { type ActorTx, updateRecord } from "@hum/db";
import { AUTOMATION_ACTOR, MOST_RUNS_AN_HOUR } from "@hum/session";
import type { PoolClient } from "pg";
import { heldAt, mayDo, personRoles } from "./access.ts";
import { asSystem } from "./close-out.ts";
import { emitEvent } from "./events.ts";

/**
 * Hum pausing an automation rule by itself (#1504, Automation rules 5 and
 * 9): it ran too often, or its author may no longer build rules at its site.
 */

/** Signs what the engine writes and what is written here. */
export const SYSTEM_AUTOMATION = AUTOMATION_ACTOR;

/**
 * Keeps the access of everyone who wrote a rule at the site, and of
 * `actor`, as it is until the transaction ends. Whoever runs or changes the
 * site's rules calls it after locking the site and before reading a rule, so
 * a change to an author's access, which locks the person, comes wholly before
 * or after.
 */
export async function lockRuleAuthors(
  client: PoolClient,
  site: string,
  actor: string | null = null,
): Promise<void> {
  await client.query(
    `SELECT 1 FROM person WHERE id IN (
       SELECT author_id FROM automation_rule WHERE site_id = $1 AND deleted_at IS NULL
       UNION SELECT $2::uuid)
     ORDER BY id FOR SHARE`,
    [site, actor],
  );
}

interface RuleToPause {
  id: string;
  site_id: string;
  author_id: string;
  name: string;
}

/** Pauses a rule that is on and raises its one notice, as Hum's own change whatever the transaction was doing. */
async function pauseByHum(
  tx: ActorTx,
  rule: RuleToPause,
  reason: "too_many_runs" | "author_gone",
): Promise<void> {
  await asSystem(
    tx,
    "automation_pause",
    [SYSTEM_AUTOMATION, "", "", "hum"],
    async (system) => {
      // `asSystem` leaves the cause alone, which may be the rule that ran before.
      const { rows } = await system.client.query<{ at: Date }>(
        "SELECT clock_timestamp() AS at, set_config('hum.caused_by_rule', '', true)",
      );
      await updateRecord(system, "automation_rule", rule.id, {
        state: "paused_by_hum",
        hum_reason: reason,
        state_at: rows[0]?.at,
        state_by: null,
      });
      await emitEvent(system, {
        kind: "automation_rule_paused",
        siteId: rule.site_id,
        recordId: rule.id,
        payload: {
          reason,
          rule_name: rule.name,
          author_id: rule.author_id,
          person_ids: reason === "too_many_runs" ? [rule.author_id] : [],
          // i18n-ignore: a role code
          roles: ["Admin"],
        },
      });
    },
  );
}

/**
 * Pauses the rule when `run`, just written under the site's lock, is one too
 * many in the hour up to it. True when it did: the run then takes no action.
 * Runs from before Hum last paused the rule for this don't count, or a
 * resumed one would pause again at once.
 */
export async function pauseIfRunningTooOften(
  tx: ActorTx,
  rule: RuleToPause,
  run: string,
): Promise<boolean> {
  const { rows } = await tx.client.query<{ over: boolean }>(
    `SELECT count(*) > $2 AS over
     FROM automation_rule_run this JOIN automation_rule_run r ON r.rule_id = this.rule_id
     WHERE this.id = $1 AND r.created_at > greatest(
       this.created_at - interval '1 hour',
       (SELECT max(e.created_at) FROM audit_entry e
        WHERE e.table_name = 'automation_rule' AND e.record_id = this.rule_id
          AND e.after_value ->> 'hum_reason' = 'too_many_runs'))`,
    [run, MOST_RUNS_AN_HOUR],
  );
  if (!rows[0]?.over) return false;
  await pauseByHum(tx, rule, "too_many_runs");
  return true;
}

/**
 * Pauses each rule that is on here whose author, `personId`, may no longer build
 * rules at its site. Call it after the write that ended their access or
 * changed their role, in that transaction, which holds the person's lock
 * (`lockPerson`). A rule off since a restore stays so, for an Admin.
 */
export async function pauseRulesWithoutAuthor(
  tx: ActorTx,
  personId: string,
): Promise<void> {
  const { rows } = await tx.client.query<RuleToPause>(
    `SELECT id, site_id, author_id, name FROM automation_rule
     WHERE author_id = $1 AND state = 'on' AND deleted_at IS NULL
       AND state_seq > (SELECT base_seq FROM sync_epoch)
     ORDER BY site_id, position`,
    [personId],
  );
  if (rows.length === 0) return;
  const person = await personRoles(tx.client, personId);
  for (const rule of rows)
    if (!mayDo(heldAt(person, rule.site_id), "buildAutomationRules"))
      await pauseByHum(tx, rule, "author_gone");
}
