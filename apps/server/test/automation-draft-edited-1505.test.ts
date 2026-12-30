import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import {
  type AutomationRuleInput,
  parseAutomationRules,
  parseRuleDraftDecided,
  parseRuleDraftReply,
  parseRulePreview,
  type WorkType,
} from "@hum/session";
import { parseAiConfig } from "../src/ai.ts";
import { runAutomationRules } from "../src/automation-engine.ts";
import { dispatchEvents } from "../src/notifications.ts";
import { insertWorkOrder } from "../src/work-orders.ts";
import { automationPlant } from "./automation-plant.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

/** A rule that began as a draft (#1505) and is edited while an event waits for it (#1504). */

let h: SyncHarness;
before(async () => {
  h = await startSyncHarness({
    ai: {
      config: parseAiConfig(
        {
          install: "cloud",
          managed: {
            id: "sample",
            label: "Sample provider",
            base_url: "https://ai.example.test",
            check_path: "/check",
            request_path: "/run",
            no_training: true,
          },
        },
        { HUM_AI_MANAGED_KEY: "sample-key" },
      ),
      fetch: async () =>
        Response.json({
          outcome: "draft",
          name: "Breakdowns",
          event: { value: "work_order_created", said: "is created" },
          conditions: [
            { kind: "work_type", value: "breakdown", said: "breakdown" },
          ],
          actions: [
            {
              kind: "notify",
              said: "tell",
              recipients: [{ kind: "crew", said: "Crew B" }],
            },
          ],
        }),
    },
  });
});
after(() => h?.close());

test("an event that waits while a confirmed draft is edited runs the rule as it was confirmed", async () => {
  const at = await automationPlant(h);
  const [kit, ana, bo] = [
    await at.member("Kit Sample", "Technician"),
    await at.member("Ana Sample", "Technician"),
    await at.member("Bo Sample", "Technician"),
  ];
  await at.make("site_crew", {
    site_id: at.site,
    name: "Crew B",
    member_ids: JSON.stringify([kit.person]),
  });
  const root = `/api/sites/${at.site}/automation-rules`;
  const send = async (path: string, body: unknown, method = "POST") => {
    const got = await at.call(at.planner, method, root + path, body);
    assert.equal(got.status, 200, got.text);
    return got.json();
  };
  const ruleNow = async (id: string) => {
    const { rules } = parseAutomationRules(await at.read(at.planner, root));
    return rules.find((rule) => rule.id === id) ?? assert.fail("no rule");
  };
  const order = (title: string, work_type: WorkType = "breakdown") =>
    at.as(at.planner, (tx) =>
      insertWorkOrder(tx, at.planner, at.site, {
        asset_id: at.pump,
        location_id: at.line,
        title,
        work_type,
        sub_type_id: null,
        description: null,
        estimated_hours: null,
        urgency: "normal",
      }),
    );

  // The person tells Ana too, so what is confirmed isn't what was drafted.
  const reply = parseRuleDraftReply(
    await send("/draft", {
      request: "When a breakdown is created, tell Crew B",
    }),
  );
  assert.ok(reply.kind === "draft" && reply.preview);
  const { event, conditions, actions } = reply.draft as AutomationRuleInput;
  const confirmed = {
    id: randomUUID(),
    name: "Breakdowns",
    event,
    conditions,
    actions: actions.map((a) => ({ ...a, people: [ana.person] })),
  };
  const { decision } = parseRuleDraftDecided(
    await send("/draft/decision", {
      proof: reply.proof,
      rule: confirmed,
      preview_key: parseRulePreview(await send("/preview", confirmed)).key,
    }),
  );
  assert.equal(decision, "edited");
  await order("While it is off");

  const { key } = parseRulePreview(await send("/preview", confirmed));
  const off = await ruleNow(confirmed.id);
  assert.equal(off.state.kind, "new");
  await send(`/${off.id}/switch-on`, {
    version: off.version,
    preview_key: key,
  });
  await order("Before the edit");
  const on = await ruleNow(off.id);
  await send(
    `/${off.id}`,
    {
      version: on.version,
      name: "Safety",
      event,
      conditions: [{ kind: "work_type", value: "safety" }],
      actions: [{ kind: "notify", people: [bo.person], roles: [], crews: [] }],
    },
    "PUT",
  );
  await order("After the edit", "safety");
  await order("No longer for it");

  while ((await runAutomationRules(h.appPool)) > 0);
  await dispatchEvents(h.appPool);
  const { rows: runs } = await h.pool.query(
    `SELECT w.title, run.rule_version AS version FROM automation_rule_run run
     JOIN work_order w ON w.id = run.record_id
     WHERE run.rule_id = $1 ORDER BY run.created_at`,
    [off.id],
  );
  const { version } = await ruleNow(off.id);
  assert.deepEqual(runs, [
    { title: "Before the edit", version: on.version },
    { title: "After the edit", version },
  ]);
  const { rows: told } = await h.pool.query(
    `SELECT w.title, p.name FROM notification n
     JOIN person p ON p.id = n.person_id JOIN work_order w ON w.id = n.record_id
     WHERE n.site_id = $1 AND n.kind = 'automation_rule_notice' ORDER BY n.first_event_at, p.name`,
    [at.site],
  );
  assert.deepEqual(told, [
    { title: "Before the edit", name: "Ana Sample" },
    { title: "Before the edit", name: "Kit Sample" },
    { title: "After the edit", name: "Bo Sample" },
  ]);
  const { rows: kept } = await h.pool.query(
    "SELECT decision, edited FROM automation_rule_draft_decision WHERE rule_id = $1",
    [off.id],
  );
  assert.deepEqual(kept, [{ decision: "edited", edited: ["actions"] }]);
});
