import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { migrate, migrationsDir } from "@hum/db";
import { runAutomationRules } from "../src/automation-engine.ts";
import { FACTS_SINCE } from "../src/automation-match.ts";
import { emitEvent } from "../src/events.ts";
import { automationPlant } from "./automation-plant.ts";
import { startSyncHarness } from "./sync-harness.ts";

/** An install whose rules were saved, and on, before migration 0229 (#1494). */
test("rules from before 0229 stay as they were, finish what waited, and run beside a new event's rule", async (t) => {
  const older = fs.mkdtempSync(path.join(os.tmpdir(), "hum-before-0229-"));
  for (const file of fs.readdirSync(migrationsDir))
    if (file !== FACTS_SINCE)
      fs.copyFileSync(path.join(migrationsDir, file), path.join(older, file));
  const h = await startSyncHarness({ migrationDirectory: older });
  t.after(() => h.close());
  const at = await automationPlant(h);
  const { planner, site } = at;

  // Today's preview dates its facts from 0229; the Hum before it had its own.
  await h.pool.query("INSERT INTO schema_migration (name) VALUES ($1)", [
    FACTS_SINCE,
  ]);
  const on = await at.addOn(planner, site, at.rule());
  await h.pool.query("DELETE FROM schema_migration WHERE name = $1", [
    FACTS_SINCE,
  ]);
  const unread = await at.add(planner, site, at.rule({ name: "Newer" }));
  await at.edit("automation_rule", unread, {
    actions: JSON.stringify([{ kind: "future" }]),
  });
  const waiting = await at.raise("Seal leaks");

  const rules = async () =>
    (await h.pool.query("SELECT * FROM automation_rule ORDER BY position"))
      .rows;
  const events = async () =>
    (await h.pool.query("SELECT * FROM hum_event ORDER BY created_at, id"))
      .rows;
  const before = [await rules(), await events()];
  assert.deepEqual(await migrate(h.pool), [FACTS_SINCE]);
  assert.deepEqual([await rules(), await events()], before);
  assert.deepEqual(await migrate(h.pool), []);

  const read = async () => {
    while ((await runAutomationRules(h.appPool)) > 0);
    const { rows } = await h.pool.query<{ rule: string; record: string }>(
      `SELECT rule_id AS rule, record_id AS record FROM automation_rule_run
       WHERE site_id = $1 ORDER BY created_at`,
      [site],
    );
    return rows.map((r) => [r.rule, r.record]);
  };
  const expected = [[on, waiting]];
  assert.deepEqual(await read(), expected);

  const approval = await at.addOn(
    planner,
    site,
    at.rule({ name: "Approvals", event: "approval_waiting" }),
  );
  const next = await at.raise("Belt slips");
  await at.as(planner, (tx) =>
    emitEvent(tx, { kind: "approval_waiting", siteId: site, recordId: next }),
  );
  expected.push([on, next], [approval, next]);
  assert.deepEqual((await read()).sort(), expected.sort());
  assert.deepEqual(
    (await at.rules(planner, site)).map((r) => [r.id, r.state.kind]),
    [
      [on, "on"],
      [approval, "on"],
    ],
  );
});
