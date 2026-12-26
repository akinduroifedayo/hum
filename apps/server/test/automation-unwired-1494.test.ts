import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { createRecord, withActor } from "@hum/db";
import { AUTOMATION_READER } from "../src/automation-engine.ts";
import { automationSteps } from "./automation-steps.ts";
import { startServer } from "./server-process.ts";
import { startSyncHarness } from "./sync-harness.ts";

/**
 * A started server runs no automation rule yet (#1494), even with its reader
 * in the database. The slice that starts the engine (#1504) replaces this.
 */
test("a server started normally runs no rule that is on", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const readers = async () =>
    (
      await h.pool.query<{ name: string }>("SELECT name FROM hum_event_reader")
    ).rows.map((row) => row.name);
  assert.ok(!(await readers()).includes(AUTOMATION_READER));

  const planner = await h.person("Sample Planner");
  const { id: site } = await h.createSite(
    "Example Mill",
    [planner],
    ["Planner"],
  );
  const steps = await automationSteps(h.appPool, h.pool);
  await steps.addOn(planner, site, {
    name: "New places",
    event: "location_created",
    conditions: [],
    actions: [{ kind: "notify", people: [h.admin], roles: [], crews: [] }],
  });

  const server = startServer(h.appPool.options.connectionString ?? "");
  t.after(async () => {
    server.child.kill("SIGTERM");
    await server.exited;
  });
  await server.listening;
  /** Whether the event of the new location was dispatched, and read by the engine's reader. */
  const handled = async (id: string) =>
    (
      await h.pool.query<{ sent: boolean; engine: boolean }>(
        `SELECT e.dispatched_at IS NOT NULL AS sent, r.read_at IS NOT NULL AS engine
         FROM hum_event e JOIN hum_event_read r ON r.event_id = e.id AND r.reader = $2
         WHERE e.record_id = $1 AND e.kind = 'location_created'`,
        [id, AUTOMATION_READER],
      )
    ).rows[0];
  const { id: hall } = await withActor(h.appPool, planner, (tx) =>
    createRecord(tx, "location", { site_id: site, name: "Hall 9" }),
  );
  const until = Date.now() + 20_000;
  while (!(await handled(hall))?.sent) {
    assert.ok(Date.now() < until, server.output().stderr);
    await delay(100);
  }
  // The server's event loops run every second, so an engine's would have had its turn.
  await delay(3_000);
  assert.deepEqual(await handled(hall), { sent: true, engine: false });
  const { rows } = await h.pool.query(
    `SELECT (SELECT count(*)::int FROM automation_rule_run) AS runs,
            (SELECT count(*)::int FROM hum_event WHERE kind = 'automation_rule_notice') AS notices`,
  );
  assert.deepEqual(rows, [{ runs: 0, notices: 0 }]);
});
