import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import type { AutomationRuleInput, AutomationRulesError } from "@hum/session";
import type { Pool } from "pg";
import {
  AUTOMATION_READER,
  runAutomationRules,
  type TakeAction,
} from "../src/automation-engine.ts";
import { createAutomationRulesService } from "../src/automation-rules.ts";
import { createWebhookSetup } from "../src/webhook-setup.ts";

/** Webhooks set up as an Admin does, with nothing on the network checked. */
export function webhookSteps(pool: Pool, admin: string, now?: () => Date) {
  const setup = createWebhookSetup({
    pool,
    install: "self_host",
    secretKey: randomBytes(32),
    check: async () => ({ outcome: "ok", needs: "nothing" }),
    ...(now ? { now } : {}),
  });
  return {
    setup,
    async add(site: string, name = "Line board", events: string[] = []) {
      const intent = randomUUID();
      const address = `https://board.example.test/${intent}`;
      const account = { role: "Planner" as const };
      const saved = await setup.create(admin, site, {
        intent,
        name,
        address,
        events,
        account,
      });
      if (!("webhook" in saved)) assert.fail(JSON.stringify(saved));
      return saved.webhook.id;
    },
  };
}

/** Rules changed as their page changes them, and events handed to the engine one by one. Adds its reader, as its loop's migration will. */
export async function automationSteps(
  pool: Pool,
  /** May change the marks the engine leaves on events. */
  owner: Pool,
) {
  await pool.query("SELECT hum_add_event_reader($1)", [AUTOMATION_READER]);
  const rules = createAutomationRulesService({ pool });
  const done = <T extends object>(answer: T | AutomationRulesError): T => {
    if ("error" in answer) assert.fail(JSON.stringify(answer));
    return answer;
  };
  const at = async (by: string, site: string, id: string) => {
    const rule = done(await rules.list(by, site)).rules.find(
      (r) => r.id === id,
    );
    assert.ok(rule);
    return rule;
  };

  const add = async (by: string, site: string, rule: AutomationRuleInput) => {
    const id = randomUUID();
    done(await rules.add(by, site, { id, ...rule }));
    return id;
  };
  const switchOn = async (by: string, site: string, id: string) => {
    const rule = await at(by, site, id);
    const { key } = done(await rules.preview(by, site, rule));
    const { version } = rule;
    done(await rules.switchOn(by, site, id, { version, preview_key: key }));
  };
  return {
    add,
    switchOn,
    rules: async (by: string, site: string) =>
      done(await rules.list(by, site)).rules,
    async addOn(by: string, site: string, rule: AutomationRuleInput) {
      const id = await add(by, site, rule);
      await switchOn(by, site, id);
      return id;
    },
    async pause(by: string, site: string, id: string) {
      const { version } = await at(by, site, id);
      done(await rules.pause(by, site, id, { version }));
    },
    async edit(
      by: string,
      site: string,
      id: string,
      change: Partial<AutomationRuleInput>,
    ) {
      const { version, name, event, conditions, actions } = await at(
        by,
        site,
        id,
      );
      const rule = { name, event, conditions, actions, ...change };
      done(await rules.edit(by, site, id, { version, ...rule }));
    },
    async reorder(by: string, site: string, to: string[]) {
      const from = done(await rules.list(by, site)).rules.map((r) => r.id);
      done(await rules.reorder(by, site, { from, to }));
    },
    /** Hands the engine these events alone, in this order, handled before or not. Returns how many it read. */
    async deliver(ids: readonly string[], take?: TakeAction) {
      await owner.query(
        `UPDATE hum_event_read SET read_at = clock_timestamp()
         WHERE reader = $1 AND read_at IS NULL`,
        [AUTOMATION_READER],
      );
      await owner.query(
        `UPDATE hum_event_read r
         SET read_at = NULL, ready_at = now() - interval '1 hour' + x.at * interval '1 ms'
         FROM unnest($1::uuid[]) WITH ORDINALITY AS x (id, at)
         WHERE r.reader = $2 AND r.event_id = x.id`,
        [ids, AUTOMATION_READER],
      );
      return runAutomationRules(pool, { take, limit: ids.length });
    },
  };
}
