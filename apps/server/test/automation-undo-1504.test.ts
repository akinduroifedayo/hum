import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, type TestContext, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { createAutomationRulesService } from "../src/automation-rules.ts";
import { automationPlant } from "./automation-plant.ts";
import { importedAs, importSteps } from "./import-steps.ts";
import { startServer } from "./server-process.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

/** Automation rules and assets that an import undo took back (#1504, #1478), through the real import and undo. */

let h: SyncHarness;
let rules: ReturnType<typeof createAutomationRulesService>;
before(async () => {
  h = await startSyncHarness();
  rules = createAutomationRulesService({ pool: h.appPool });
});
after(() => h?.close());

const CSV =
  "A1,Coil press,Line 3,\nA2,Coil pump,Line 3,Coil press\nA3,Quench fan,Line 3,\n";

let plants = 0;
/** A plant with a rule for any change to an asset, and an import's steps. */
async function plantWithRule() {
  const at = await automationPlant(h, `Example Mill ${++plants}`);
  const rule = await at.addOn(
    at.planner,
    at.site,
    at.rule({ name: "Any asset", event: "asset_changed", conditions: [] }),
  );
  const imports = await importSteps(h, at.site);
  const bringIn = async () => {
    const report = await imports.bringIn(CSV);
    return {
      report,
      press: importedAs(report, "A1"),
      pump: importedAs(report, "A2"),
      fan: importedAs(report, "A3"),
    };
  };
  /** Changes the asset as a person and names the event it raised. */
  const touch = async (asset: string) => {
    await at.edit("asset", asset, { make: `Norvane ${randomUUID()}` });
    const { rows } = await h.pool.query<{ id: string }>(
      `SELECT id FROM hum_event WHERE record_id = $1 AND kind = 'asset_changed'
       ORDER BY created_at DESC LIMIT 1`,
      [asset],
    );
    return rows[0]?.id ?? assert.fail("no event");
  };
  const ran = async () =>
    (
      await h.pool.query<{ record: string }>(
        `SELECT record_id AS record FROM automation_rule_run
         WHERE site_id = $1 ORDER BY created_at`,
        [at.site],
      )
    ).rows.map((r) => r.record);
  const raised = async () =>
    (
      await h.pool.query<{ kind: string; record: string }>(
        `SELECT kind, record_id AS record FROM hum_event
         WHERE site_id = $1 AND kind LIKE 'automation_rule%'`,
        [at.site],
      )
    ).rows;
  const waiting = async () =>
    (
      await h.pool.query(
        `SELECT 1 FROM hum_event_read r JOIN hum_event e ON e.id = r.event_id
         WHERE e.site_id = $1 AND r.reader = 'automation_rules' AND r.read_at IS NULL`,
        [at.site],
      )
    ).rowCount;
  return {
    ...at,
    ruleId: rule,
    imports,
    bringIn,
    undo: (batch: Awaited<ReturnType<typeof bringIn>>) =>
      imports.undo(batch.report),
    retire: imports.retire,
    touch,
    ran,
    raised,
    waiting,
    state: async () =>
      (await at.rules(at.planner, at.site)).find((r) => r.id === rule)?.state
        .kind,
  };
}

const locksHeld = async (n: number) => {
  for (const end = Date.now() + 10_000; Date.now() < end; await delay(20)) {
    const { rowCount } = await h.pool.query(
      `SELECT 1 FROM pg_stat_activity
       WHERE datname = current_database() AND wait_event_type = 'Lock'`,
    );
    if ((rowCount ?? 0) >= n) return;
  }
  assert.fail(`${n} never waited`);
};

test("an asset an undo removed or hid before its event is read runs no rule, and an ordinary one does", async () => {
  const at = await plantWithRule();
  const batch = await at.bringIn();
  const ordinary: string[] = [];
  for (let i = 0; i < 100; i++) ordinary.push(await at.touch(at.pump));
  await at.deliver(ordinary);
  assert.equal((await at.ran()).length, 100);

  const waiting = [
    await at.touch(batch.press),
    await at.touch(batch.pump),
    await at.touch(batch.fan),
  ];
  await at.retire(batch.pump);
  await at.undo(batch);
  const { rows: assets } = await h.pool.query(
    `SELECT deleted_at IS NOT NULL AS removed, undone_at IS NOT NULL AS hidden, state = 'retired' AS retired
     FROM asset WHERE id = ANY($1::uuid[]) ORDER BY name`,
    [[batch.press, batch.pump, batch.fan]],
  );
  assert.deepEqual(assets, [
    { removed: false, hidden: true, retired: false },
    { removed: false, hidden: true, retired: true },
    { removed: true, hidden: false, retired: false },
  ]);

  const before = await at.raised();
  assert.equal(await at.deliver(waiting), 3);
  assert.equal(await at.waiting(), 0, "each event is marked read");
  assert.equal((await at.ran()).length, 100);
  assert.deepEqual(await at.raised(), before);
  assert.equal(await at.state(), "on");

  // The next ordinary one is the 101st: the three counted for nothing.
  await at.deliver([await at.touch(at.pump)]);
  assert.equal((await at.ran()).length, 101);
  assert.equal(await at.state(), "paused_by_hum");
});

test("a Retired asset nobody undid still runs", async () => {
  const at = await plantWithRule();
  const event = await at.touch(at.pump);
  await at.retire(at.pump);
  await at.deliver([event]);
  assert.deepEqual(await at.ran(), [at.pump]);
});

test("an undone asset can't be chosen, reads as gone, and is in no preview and no list of runs", async () => {
  const at = await plantWithRule();
  const batch = await at.bringIn();
  const assets = [batch.press, batch.pump, batch.fan];
  const events: string[] = [];
  for (const asset of [...assets, at.pump]) events.push(await at.touch(asset));
  await at.deliver(events);
  const watching = await at.add(
    at.planner,
    at.site,
    at.rule({
      name: "Coil press",
      conditions: [{ kind: "asset", value: batch.press }],
    }),
  );
  const seen = async () => {
    const view = await rules.list(at.planner, at.site);
    assert.ok("rules" in view && view.choices);
    const preview = await rules.preview(at.planner, at.site, {
      event: "asset_changed",
      conditions: [],
    });
    assert.ok("matches" in preview);
    const runs = await rules.runs(at.planner, at.site, at.ruleId, null);
    assert.ok("runs" in runs);
    return {
      choices: view.choices.asset.map((a) => a.id).sort(),
      gone: view.rules
        .find((r) => r.id === watching)
        ?.refs.find((r) => r.id === batch.press)?.gone,
      preview: [...new Set(preview.matches.map((m) => m.record_id))].sort(),
      runs: runs.runs.map((r) => r.record_id).sort(),
    };
  };
  const all = [...assets, at.pump].sort();
  assert.deepEqual(await seen(), {
    choices: all,
    gone: false,
    preview: all,
    runs: all,
  });

  await at.retire(batch.pump);
  await at.undo(batch);
  assert.deepEqual(await seen(), {
    choices: [at.pump],
    gone: true,
    preview: [at.pump],
    runs: [at.pump],
  });
  for (const value of assets) {
    const answer = await rules.add(at.planner, at.site, {
      id: randomUUID(),
      ...at.rule({ conditions: [{ kind: "asset", value }] }),
    });
    assert.ok("error" in answer, "it can be chosen");
  }
});

test("an undo waits for a run under way on its asset, and a run waits for an undo under way", async () => {
  const at = await plantWithRule();
  const first = await at.bringIn();
  let undoing: Promise<unknown> | undefined;
  await at.deliver([await at.touch(first.fan)], async () => {
    undoing = at.undo(first);
    await locksHeld(1);
    return { kind: "notify" };
  });
  await undoing;
  assert.deepEqual(await at.ran(), [first.fan], "the run came first");

  const second = await at.bringIn();
  const event = await at.touch(second.fan);
  // Stops the undo once it holds its assets.
  const holder = await h.pool.connect();
  try {
    await holder.query("BEGIN");
    await holder.query(
      "SELECT pg_advisory_xact_lock(hashtextextended('location:' || $1::text, 0))",
      [at.site],
    );
    undoing = at.undo(second);
    await locksHeld(1);
    const running = at.deliver([event]);
    await locksHeld(2);
    await holder.query("COMMIT");
    await Promise.all([undoing, running]);
  } finally {
    holder.release();
  }
  assert.deepEqual(await at.ran(), [first.fan], "the undo came first");
  assert.equal(await at.waiting(), 0);
});

test("undos race a running server with no deadlock, and no run follows one", async (t: TestContext) => {
  const at = await plantWithRule();
  const deadlocks = async () =>
    Number(
      (
        await h.pool.query(
          "SELECT pg_stat_force_next_flush(), deadlocks FROM pg_stat_database WHERE datname = current_database()",
        )
      ).rows[0].deadlocks,
    );
  const before = await deadlocks();
  const server = startServer(h.appPool.options.connectionString ?? "");
  t.after(async () => {
    server.child.kill("SIGKILL");
    await server.exited;
  });
  await server.listening;
  await at.addOn(
    at.planner,
    at.site,
    at.rule({ name: "Any place", event: "location_changed", conditions: [] }),
  );
  for (let i = 0; i < 6; i++) {
    const batch = await at.imports.bringInBoth({
      location: `H1-${i},Press hall ${i},\nH2,Paint bay,\n`,
      asset: `${CSV}A4-${i},Old lathe ${i},Press hall ${i},\n`,
    });
    const id = (source: string) => importedAs(batch, source);
    // The undo keeps the hall, hidden, and removes the bay.
    await at.retire(id(`A4-${i}`));
    await Promise.all([
      ...["A1", "A2", "A3"].map((source) => at.touch(id(source))),
      ...[`H1-${i}`, "H2"].map((source) =>
        at.edit("location", id(source), { name: `Hall ${randomUUID()}` }),
      ),
    ]);
    // A different moment of the server's second each time.
    await delay(i * 170);
    await Promise.all([at.imports.undo(batch), at.touch(at.pump)]);
  }
  for (const end = Date.now() + 20_000; await at.waiting(); await delay(50))
    assert.ok(Date.now() < end, server.output().stderr);
  assert.equal(await deadlocks(), before);
  assert.doesNotMatch(server.output().stderr, /automation/);
  assert.equal((await at.ran()).filter((r) => r === at.pump).length, 6);
  const { rows } = await h.pool.query(
    `SELECT r.record_id FROM automation_rule_run r
     JOIN import_batch_row b ON b.record_id = r.record_id
     JOIN import_batch i ON i.id = b.batch_id
     WHERE r.site_id = $1 AND r.created_at > i.undone_at`,
    [at.site],
  );
  assert.deepEqual(rows, []);
});
