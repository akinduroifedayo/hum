import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { migrate, migrationsDir } from "@hum/db";
import { drainWebhooks } from "../src/webhook-delivery.ts";
import { automationPlant } from "./automation-plant.ts";
import { webhookSteps } from "./automation-steps.ts";
import { startSyncHarness } from "./sync-harness.ts";

const RULE_CALLS = "0233_automation_rule_webhook.sql";

/** An install with rules, and webhooks that had deliveries, before migration 0233 (#1503). */
test("webhooks from before 0233 keep their deliveries, and a rule that was on can call one from then on", async (t) => {
  const older = fs.mkdtempSync(path.join(os.tmpdir(), "hum-before-0233-"));
  t.after(() => fs.rmSync(older, { recursive: true, force: true }));
  for (const file of fs.readdirSync(migrationsDir))
    if (file !== RULE_CALLS)
      fs.copyFileSync(path.join(migrationsDir, file), path.join(older, file));
  const h = await startSyncHarness({ migrationDirectory: older });
  t.after(() => h.close());
  const at = await automationPlant(h);
  const { planner, site } = at;
  const hooks = webhookSteps(h.appPool, h.admin);
  const hook = await hooks.add(site, "Line board", ["work_order_created"]);
  const quiet = await hooks.add(site, "Stores board");
  const rule = await at.addOn(planner, site, at.rule());
  const waiting = await at.raise("Seal leaks");
  // What a delivery queued by the release before looks like.
  await h.pool.query(
    `INSERT INTO webhook_delivery (webhook_id, event_id, created_at, state, due_at)
     SELECT $1, e.id, now(), 'waiting', now() FROM hum_event e
     WHERE e.record_id = $2 AND e.kind = 'work_order_created'`,
    [hook, waiting],
  );

  const kept = async () =>
    (
      await h.pool.query(
        `SELECT d.id, d.state, d.due_at, s.subscribed, s.switched_off, s.paused
         FROM webhook_delivery d JOIN webhook_event s USING (event_id)`,
      )
    ).rows;
  const before = await kept();
  assert.equal(before.length, 1);
  assert.deepEqual(await migrate(h.pool), [RULE_CALLS]);
  assert.deepEqual(await kept(), before);
  assert.deepEqual(await migrate(h.pool), []);

  const sent: string[] = [];
  const drain = () =>
    drainWebhooks({
      pool: h.appPool,
      setup: hooks.setup,
      now: () => new Date(),
      maySend: async () => true,
      webhookPayload: async () => ({}),
      send: async ({ headers }) => {
        sent.push(headers["webhook-id"]);
        return { outcome: "accepted", status: 204 };
      },
    });
  await drain();
  assert.deepEqual(sent, [before[0].id]);

  await at.edit("automation_rule", rule, {
    actions: JSON.stringify([{ kind: "webhook", webhook: quiet }]),
  });
  const next = await at.raise("Belt slips");
  const { rows } = await h.pool.query<{ id: string }>(
    "SELECT id FROM hum_event WHERE record_id = $1 AND kind = 'work_order_created'",
    [next],
  );
  await at.deliver([rows[0]?.id ?? ""]);
  await drain();
  await drain();
  assert.equal(sent.length, 3, "its own delivery, and the rule's call");
  const { rows: runs } = await h.pool.query(
    "SELECT did FROM automation_rule_run WHERE record_id = $1",
    [next],
  );
  assert.deepEqual(runs, [
    { did: [{ kind: "webhook", webhook: quiet, skipped: null }] },
  ]);
});
