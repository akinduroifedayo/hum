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

test("an upgrade keeps both live and expired claims uncertain without treating an unclaimed delivery as sent", async (t) => {
  const dispatch = "0235_webhook_dispatch.sql";
  const claims = "0237_webhook_claims.sql";
  const older = fs.mkdtempSync(path.join(os.tmpdir(), "hum-before-dispatch-"));
  for (const file of fs.readdirSync(migrationsDir))
    if (file !== dispatch && file !== claims)
      fs.copyFileSync(path.join(migrationsDir, file), path.join(older, file));
  const h = await startSyncHarness({ migrationDirectory: older });
  t.after(() => h.close());
  const at = await automationPlant(h);
  const hooks = webhookSteps(h.appPool, h.admin);
  const ids = [];
  for (const name of ["Line board", "Stores board", "Pump board"])
    ids.push(await hooks.add(at.site, name, ["work_order_created"]));
  await at.addOn(
    at.planner,
    at.site,
    at.rule({
      actions: ids.map((webhook) => ({ kind: "webhook", webhook })),
    }),
  );
  const record = await at.raise();
  // The subscription reader got here before the rules. A stopped worker
  // left two leases behind and no answers. The third was never claimed.
  await h.pool.query(
    `INSERT INTO webhook_delivery
       (webhook_id,event_id,created_at,state,due_at,claim,claimed_until)
     SELECT hook,e.id,now(),'waiting',now(),
            CASE WHEN n < 3 THEN gen_random_uuid() END,
            CASE n WHEN 1 THEN now()+interval '1 minute' WHEN 2 THEN now()-interval '1 minute' END
     FROM hum_event e CROSS JOIN unnest($1::uuid[]) WITH ORDINALITY AS w(hook,n)
     WHERE e.record_id=$2 AND e.kind='work_order_created'`,
    [ids, record],
  );
  const leases = async () =>
    (
      await h.pool.query(
        "SELECT id,claim,claimed_until,attempts,state,due_at FROM webhook_delivery ORDER BY id",
      )
    ).rows;
  const before = await leases();
  assert.equal(before.length, 3);
  assert.deepEqual(await migrate(h.pool), [dispatch, claims]);
  assert.deepEqual(await leases(), before);
  assert.deepEqual(await migrate(h.pool), []);
  const evidence = await h.pool.query(
    `SELECT claimed_at_upgrade,dispatch_started_at FROM webhook_delivery
     ORDER BY array_position($1::uuid[],webhook_id)`,
    [ids],
  );
  assert.deepEqual(
    evidence.rows,
    [true, true, null].map((claimed_at_upgrade) => ({
      claimed_at_upgrade,
      dispatch_started_at: null,
    })),
  );

  await at.run([record]);
  for (const id of ids)
    await at.edit("webhook", id, {
      off_reason: "paused",
      off_since: new Date(),
    });
  const sent: string[] = [];
  const drain = () =>
    drainWebhooks({
      pool: h.appPool,
      setup: hooks.setup,
      now: () => new Date(Date.now() + 120_000),
      maySend: async () => true,
      webhookPayload: async () => ({}),
      send: async ({ headers }) => {
        sent.push(headers["webhook-id"]);
        return { outcome: "accepted", status: 204 };
      },
    });
  await drain();
  for (const id of ids)
    await at.edit("webhook", id, { off_reason: null, off_since: null });
  await drain();
  assert.deepEqual(sent, []);
  for (const row of before) {
    const detail = await hooks.setup.delivery(h.admin, at.site, row.id);
    assert.ok("tries" in detail);
    assert.equal(
      detail.delivery.possible_dispatch,
      row.claim ? true : undefined,
    );
    assert.deepEqual(detail.tries, []);
  }
  const runs = await h.pool.query(
    "SELECT did FROM automation_rule_run WHERE record_id=$1",
    [record],
  );
  assert.deepEqual(runs.rows, [
    {
      did: ids.map((webhook, i) => ({
        kind: "webhook",
        webhook,
        skipped: i === 2 ? "paused" : "unconfirmed",
      })),
    },
  ]);
});
