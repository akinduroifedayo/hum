import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import { type AutomationRuleInput, siteToday } from "@hum/session";
import type { Pool } from "pg";
import {
  AUTOMATION_READER,
  runAutomationRules,
} from "../src/automation-engine.ts";
import { createAutomationRulesService } from "../src/automation-rules.ts";
import { hashPassword } from "../src/passwords.ts";
import { loadRestore } from "../src/restore-load.ts";
import { checkRestore } from "../src/restore-reader.ts";
import { closeRestoredList, restoredList } from "../src/restored-list.ts";
import { insertWorkOrder } from "../src/work-orders.ts";
import { automationSteps } from "./automation-steps.ts";
import { restoreDatabase } from "./restore-db.ts";
import { fixture, limits, server } from "./restore-fixture.ts";

// Automation rules through the restore itself (#1487) and its list of what is
// left (Import, export and restore rule 31). The rules' own part is in
// automation-rule-restore-1494.test.ts.

let dir: string;
let source: string;
const was = {
  admin: "",
  planner: "",
  mill: "",
  yard: "",
  gone: "",
  on: "",
  fresh: "",
  paused: "",
};

const rule = (name: string, tells: string): AutomationRuleInput => ({
  name,
  event: "work_order_created",
  conditions: [{ kind: "work_type", value: "breakdown" }],
  actions: [{ kind: "notify", people: [tells], roles: [], crews: [] }],
});

const raise = (pool: Pool, by: string, site: string, title: string) =>
  withActor(pool, by, async (tx) => {
    const { rows } = await tx.client.query<{ id: string }>(
      "SELECT id FROM location WHERE site_id = $1 AND deleted_at IS NULL LIMIT 1",
      [site],
    );
    const order = await insertWorkOrder(tx, by, site, {
      asset_id: null,
      location_id: rows[0]?.id ?? assert.fail("no location"),
      title,
      work_type: "breakdown",
      sub_type_id: null,
      description: null,
      estimated_hours: null,
      urgency: "normal",
    });
    return order.id;
  });

const removeRule = async (pool: Pool, by: string, site: string, id: string) => {
  const rules = createAutomationRulesService({ pool });
  const listed = await rules.list(by, site);
  assert.ok("rules" in listed);
  const version = listed.rules.find((r) => r.id === id)?.version;
  const answer = await rules.remove(by, site, id, { version });
  assert.ok(!answer || !("error" in answer), JSON.stringify(answer));
};

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "hum-rules-back-"));
  source = join(dir, "export.zip");
  await fixture(source, async (pool, admin, mill, _local, h) => {
    const steps = automationSteps(pool, pool);
    const yard = (await h.createSite("Alder Yard", [])).id;
    const gone = (await h.createSite("Gone Yard", [])).id;
    const planner = await h.person("Priya Sample");
    for (const site_id of [mill, yard, gone])
      await withActor(pool, admin, (tx) =>
        createRecord(tx, "site_member", {
          site_id,
          person_id: planner,
          roles: ["Planner"],
        }),
      );
    const on = await steps.addOn(planner, mill, rule("Breakdowns", planner));
    const fresh = await steps.add(planner, mill, rule("Never on", planner));
    const removed = await steps.add(planner, mill, rule("Removed", planner));
    await removeRule(pool, planner, mill, removed);
    const paused = await steps.addOn(admin, yard, rule("Paused", planner));
    await steps.pause(admin, yard, paused);
    await steps.addOn(admin, gone, rule("At a removed site", planner));
    // Left waiting for the engine when the export is made.
    await raise(pool, admin, mill, "Before the export");
    await withActor(pool, admin, (tx) =>
      tx.client.query("UPDATE site SET deleted_at = now() WHERE id = $1", [
        gone,
      ]),
    );
    Object.assign(was, { admin, planner, mill, yard, gone, on, fresh, paused });
  });
});
after(() => rm(dir, { recursive: true, force: true }));

it("brings every rule back off, counts them until they are settled, and runs none for what came before", async (t) => {
  const h = await restoreDatabase();
  const client = await h.owner.connect();
  t.after(async () => {
    client.release();
    await h.close();
  });
  const check = await checkRestore(source, server, limits);
  assert.ok(check.ok, JSON.stringify(check));
  const restoreId = randomUUID();
  const result = await loadRestore({
    client,
    check,
    admin: {
      personId: was.admin,
      passwordHash: await hashPassword("Glintmill red pin 2026!"),
    },
    restoreId,
  });
  assert.ok(result.ok, JSON.stringify(result));

  const { admin, planner, mill, yard } = was;
  const rules = createAutomationRulesService({ pool: h.app });
  const steps = automationSteps(h.app, h.owner);
  const left = async () => {
    const list = await restoredList(h.app);
    return list && [list.remaining.automations, list.sites.automations];
  };
  const runs = async () =>
    (
      await h.owner.query<{ id: string }>(
        "SELECT rule_id AS id FROM automation_rule_run",
      )
    ).rows.map((row) => row.id);

  // Not the removed one, nor the one at a removed site.
  const codes = await h.owner.query<{ id: string }>(
    "SELECT id FROM site WHERE id = ANY($1) ORDER BY code, id",
    [[mill, yard]],
  );
  assert.deepEqual(await left(), [3, codes.rows.map((s) => s.id)]);

  // Each rule's own list agrees, and dates it by the restore's own entry.
  const zone = await h.owner.query<{ time_zone: string }>(
    "SELECT time_zone FROM site WHERE id = $1",
    [mill],
  );
  const today = siteToday(new Date(), zone.rows[0]?.time_zone ?? "UTC");
  for (const site of [mill, yard])
    for (const { state } of await steps.rules(admin, site))
      assert.deepEqual(state, { kind: "restored", at: today });

  // The engine is registered, was handed no old event, and starts nothing.
  const { rows: readers } = await h.owner.query(
    "SELECT name FROM hum_event_reader",
  );
  assert.deepEqual(readers, [{ name: AUTOMATION_READER }]);
  assert.equal(await runAutomationRules(h.app), 0);
  const early = await raise(h.app, admin, mill, "While the rules are off");
  assert.ok((await runAutomationRules(h.app)) > 0);
  assert.deepEqual(await runs(), []);

  // Only an Admin switches one on; then it runs for new events alone.
  const held = (await steps.rules(planner, mill)).find((r) => r.id === was.on);
  assert.ok(held);
  const preview = await rules.preview(planner, mill, held);
  assert.ok("key" in preview);
  const ask = { version: held.version, preview_key: preview.key };
  assert.deepEqual(await rules.switchOn(planner, mill, was.on, ask), {
    error: "admin_only",
  });
  await steps.switchOn(admin, mill, was.on);
  assert.equal((await left())?.[0], 2);
  await raise(h.app, admin, mill, "After it is on");
  assert.ok((await runAutomationRules(h.app)) > 0);
  assert.deepEqual(await runs(), [was.on]);
  const { rows: again } = await h.owner.query(
    `SELECT 1 FROM automation_rule_run WHERE record_id = $1`,
    [early],
  );
  assert.equal(again.length, 0);

  // Removing one settles it too, and a site with none left goes.
  await removeRule(h.app, admin, mill, was.fresh);
  assert.deepEqual(await left(), [1, [yard]]);
  await steps.switchOn(admin, yard, was.paused);
  assert.equal((await restoredList(h.app))?.remaining.automations ?? 0, 0);

  assert.equal(await closeRestoredList(h.app, restoreId), true);
  assert.equal(await restoredList(h.app), null);
});
