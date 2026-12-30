import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import {
  type ActorTx,
  createRecord,
  removeRecord,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type AutomationRuleInput,
  type RaiseWorkOrderAction,
  type RuleCondition,
  siteToday,
} from "@hum/session";
import pg from "pg";
import type { TakeAction } from "../src/automation-engine.ts";
import { raiseWorkOrder } from "../src/automation-raise.ts";
import { createMetersService } from "../src/meters.ts";
import { automationSteps } from "./automation-steps.ts";
import { importedAs, importSteps } from "./import-steps.ts";
import {
  callHeaders,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

/** Readings and raised work on assets an import undo took back (#1502, #1478), by the real import, undo and engine. */

let h: SyncHarness;
let steps: ReturnType<typeof automationSteps>;
let planner: string;
before(async () => {
  h = await startSyncHarness();
  steps = automationSteps(h.appPool, h.pool);
  planner = await h.person("Sample Planner");
});
after(() => h?.close());

const as = <T>(actor: string, fn: (tx: ActorTx) => Promise<T>) =>
  withActor(h.appPool, actor, fn);
const make = (table: string, values: Record<string, unknown>) =>
  as(h.admin, async (tx) => (await createRecord(tx, table, values)).id);

const RAISE: RaiseWorkOrderAction = {
  kind: "raise_work_order",
  title: "Check the hot bearing",
  work_type: "corrective",
  urgency: "high",
};
const raise: TakeAction = (tx, run) => raiseWorkOrder(tx, run, RAISE);
const hot = (value: object): RuleCondition =>
  ({
    kind: "reading",
    value: { is: "over", limit: 90, unit: "°C", ...value },
  }) as RuleCondition;
const ruleOf = (over: Partial<AutomationRuleInput>): AutomationRuleInput => ({
  name: "Hot bearing",
  event: "asset_changed",
  conditions: [],
  actions: [RAISE],
  ...over,
});

let plants = 0;
/** A plant whose fan stays and whose oven an import brought in, with its pump. The fan and oven have a temperature meter each. */
async function plant() {
  const { id: site } = await h.createSite(
    `Example Undo Plant ${++plants}`,
    [planner],
    ["Planner", "Technician"],
  );
  const line = await make("location", { site_id: site, name: "Line 3" });
  const fan = await make("asset", {
    site_id: site,
    name: "Cooling fan",
    location_id: line,
  });
  const imports = await importSteps(h, site);
  const batch = await imports.bringIn(
    "A1,Tunnel oven,Line 3,\nA2,Oven pump,Line 3,Tunnel oven\n",
  );
  const oven = importedAs(batch, "A1");
  const meterOn = (asset_id: string, name: string) =>
    make("meter", {
      site_id: site,
      asset_id,
      name,
      kind: "counter",
      unit: "°C",
    });
  return {
    site,
    line,
    fan,
    oven,
    batch,
    imports,
    ovenMeter: await meterOn(oven, "Oven bearing"),
    fanMeter: await meterOn(fan, "Fan bearing"),
  };
}
type Plant = Awaited<ReturnType<typeof plant>>;

let seconds = 0;
const latest = async (record: string, kind: string) => {
  const { rows } = await h.pool.query<{ id: string }>(
    "SELECT id FROM hum_event WHERE record_id = $1 AND kind = $2 ORDER BY created_at DESC LIMIT 1",
    [record, kind],
  );
  return rows[0]?.id ?? assert.fail(`no ${kind}`);
};
const read = async (at: Plant, meter: string, value: number) => {
  const id = randomUUID();
  const answer = await createMetersService(h.appPool).record(
    planner,
    at.site,
    meter,
    {
      id,
      value,
      source: "typed",
      recorded_at: new Date(
        Date.now() - 3_600_000 + ++seconds * 1_000,
      ).toISOString(),
    },
  );
  assert.ok(!("error" in answer), JSON.stringify(answer));
  return latest(id, "meter_reading_confirmed");
};
const changed = async (asset: string) => {
  await as(planner, (tx) =>
    updateRecord(tx, "asset", asset, { make: `Norvane ${randomUUID()}` }),
  );
  return latest(asset, "asset_changed");
};
/** The event of a PM made on the asset, then moved to the fan so it doesn't stop the undo. */
const passingPm = async (at: Plant, asset_id: string) => {
  const id = await make("pm", {
    site_id: at.site,
    asset_id,
    title: "Grease the bearings",
    work_type: "preventive",
    interval_days: 30,
    lead_days: 4,
    start_on: siteToday(new Date(), "America/Chicago"),
  });
  await as(h.admin, (tx) => updateRecord(tx, "pm", id, { asset_id: at.fan }));
  return latest(id, "pm_created");
};
/** Takes the oven's meter off, then undoes the import; Hum hides or removes the oven. */
async function undoOven(at: Plant, how: "hidden" | "removed") {
  await as(h.admin, (tx) => removeRecord(tx, "meter", at.ovenMeter));
  // A Retired asset can't be removed, so it stays with the one it sits under.
  if (how === "hidden") await at.imports.retire(importedAs(at.batch, "A2"));
  await at.imports.undo(at.batch);
  const { rows } = await h.pool.query(
    "SELECT undone_at IS NOT NULL AS hidden, deleted_at IS NOT NULL AS removed FROM asset WHERE id = $1",
    [at.oven],
  );
  assert.deepEqual(rows, [
    { hidden: how === "hidden", removed: how === "removed" },
  ]);
}
const raisedOn = async (at: Plant) =>
  (
    await h.pool.query<{ asset: string }>(
      `SELECT asset_id AS asset FROM work_order
       WHERE site_id = $1 AND created_by = 'system:automation' ORDER BY code`,
      [at.site],
    )
  ).rows.map(({ asset }) => asset);
const didAt = async (at: Plant) =>
  (
    await h.pool.query<{ did: { did?: string; why?: string }[] }>(
      "SELECT did FROM automation_rule_run WHERE site_id = $1 ORDER BY created_at",
      [at.site],
    )
  ).rows.flatMap((run) => run.did.map(({ did, why }) => why ?? did));
const waitingFor = async (event: string) =>
  (
    await h.pool.query(
      `SELECT 1 FROM hum_event_read
       WHERE event_id = $1 AND reader = 'automation_rules' AND read_at IS NULL`,
      [event],
    )
  ).rowCount === 1;

/** Waits until `n` connections are held up by a lock. */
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
const deadlocks = async () =>
  Number(
    (
      await h.pool.query(
        "SELECT pg_stat_force_next_flush(), deadlocks FROM pg_stat_database WHERE datname = current_database()",
      )
    ).rows[0].deadlocks,
  );

for (const how of ["hidden", "removed"] as const)
  test(`a reading, a change or a PM on an asset an undo ${how} before the run raises nothing, and an ordinary one does`, async () => {
    const at = await plant();
    const onReading = await steps.addOn(
      planner,
      at.site,
      ruleOf({
        event: "meter_reading_confirmed",
        conditions: [hot({ meter_kind: "counter" })],
      }),
    );
    await steps.addOn(planner, at.site, ruleOf({}));
    await steps.addOn(planner, at.site, ruleOf({ event: "pm_created" }));
    const events = [
      await read(at, at.ovenMeter, 95),
      await changed(at.oven),
      await passingPm(at, at.oven),
    ];
    await undoOven(at, how);
    await steps.deliver(events);
    assert.deepEqual(await raisedOn(at), []);
    // The PM's event is about the PM, so its rule ran.
    assert.deepEqual(await didAt(at), ["no_asset"]);
    for (const event of events) assert.equal(await waitingFor(event), false);

    await steps.deliver([await read(at, at.fanMeter, 95)]);
    assert.deepEqual(await raisedOn(at), [at.fan]);
    const { rows } = await h.pool.query(
      "SELECT rule_id FROM automation_rule_run WHERE rule_id = $1",
      [onReading],
    );
    assert.equal(rows.length, 1);
  });

test("the preview leaves out readings on an asset an undo took back, and raises nothing on one", async () => {
  const at = await plant();
  await read(at, at.ovenMeter, 95);
  await read(at, at.fanMeter, 96);
  await passingPm(at, at.oven);
  const preview = async (over: Partial<AutomationRuleInput>) => {
    const answer = await steps.service.preview(planner, at.site, ruleOf(over));
    assert.ok("matches" in answer, JSON.stringify(answer));
    return [
      answer.matches.map((m) => m.reading?.value ?? m.record_table),
      answer.unknown,
      answer.raises?.at_least,
    ];
  };
  const readings: Partial<AutomationRuleInput> = {
    event: "meter_reading_confirmed",
    conditions: [hot({ meter_kind: "counter" })],
  };
  assert.deepEqual(await preview(readings), [[96, 95], 0, 2]);
  assert.deepEqual(await preview({ event: "pm_created" }), [["pm"], 0, 1]);
  await undoOven(at, "hidden");
  assert.deepEqual(await preview(readings), [[96], 0, 1]);
  assert.deepEqual(await preview({ event: "pm_created" }), [["pm"], 0, 0]);
});

test("a meter on an undone asset isn't offered, reads as gone in a saved rule and doesn't count for its kind", async () => {
  const at = await plant();
  await as(h.admin, (tx) => removeRecord(tx, "meter", at.fanMeter));
  const rule = ruleOf({
    event: "meter_reading_confirmed",
    conditions: [hot({ meter_id: at.ovenMeter })],
  });
  const saved = await steps.add(planner, at.site, rule);
  const ofKind = ruleOf({
    event: "meter_reading_confirmed",
    conditions: [hot({ meter_kind: "counter" })],
  });
  const seen = async () => {
    const view = await steps.service.list(planner, at.site);
    assert.ok("rules" in view && view.choices);
    const added = await steps.service.add(planner, at.site, {
      id: randomUUID(),
      ...ofKind,
    });
    return {
      meters: view.choices.meter.map(({ id }) => id),
      assets: view.choices.asset.map(({ id }) => id).sort(),
      gone: view.rules
        .find(({ id }) => id === saved)
        ?.refs.find(({ id }) => id === at.ovenMeter)?.gone,
      kind: "error" in added ? added : "saved",
    };
  };
  assert.deepEqual(await seen(), {
    meters: [at.ovenMeter],
    assets: [at.fan, at.oven, importedAs(at.batch, "A2")].sort(),
    gone: false,
    kind: "saved",
  });
  await undoOven(at, "removed");
  // An undo stops for a meter that is still there, so no call leaves one on a
  // hidden asset. A restored database could.
  await withActor(h.pool, h.admin, async ({ client }) => {
    await client.query(
      "UPDATE asset SET deleted_at = NULL, undone_at = now() WHERE id = $1",
      [at.oven],
    );
    await client.query("UPDATE meter SET deleted_at = NULL WHERE id = $1", [
      at.ovenMeter,
    ]);
  });
  assert.deepEqual(await seen(), {
    meters: [],
    assets: [at.fan],
    gone: true,
    kind: { error: "invalid", field: "conditions" },
  });
});

test("an undo between the preview and the switch-on leaves a rule that is on, says what is gone and raises nothing", async () => {
  const at = await plant();
  const rule = ruleOf({ conditions: [{ kind: "asset", value: at.oven }] });
  const id = await steps.add(planner, at.site, rule);
  const looked = await steps.service.preview(planner, at.site, { id, ...rule });
  assert.ok("key" in looked);
  await undoOven(at, "removed");
  const [saved] = await steps.rules(planner, at.site);
  const on = await steps.service.switchOn(planner, at.site, id, {
    version: saved?.version,
    preview_key: looked.key,
  });
  assert.ok("rules" in on, JSON.stringify(on));
  assert.equal(on.rules[0]?.state.kind, "on");
  assert.deepEqual(
    on.rules[0]?.refs.map(({ id, gone }) => [id, gone]),
    [[at.oven, true]],
  );
  await steps.deliver([await changed(at.oven), await changed(at.fan)]);
  assert.deepEqual(await raisedOn(at), []);
  assert.deepEqual(await didAt(at), []);
});

test("a change to a location an undo took back starts no rule, is in no preview, and the location reads as gone", async () => {
  const at = await plant();
  const place = await make("location", { site_id: at.site, name: "Bay 9" });
  const tell = ruleOf({
    event: "location_changed",
    conditions: [{ kind: "location", value: place }],
    actions: [{ kind: "notify", people: [planner], roles: [], crews: [] }],
  });
  const rule = await steps.addOn(planner, at.site, tell);
  const rename = (name: string) =>
    as(planner, (tx) => updateRecord(tx, "location", place, { name }));
  const seen = async () => {
    const view = await steps.service.list(planner, at.site);
    const preview = await steps.service.preview(planner, at.site, tell);
    assert.ok("rules" in view && view.choices && "matches" in preview);
    const { rowCount } = await h.pool.query(
      "SELECT 1 FROM automation_rule_run WHERE rule_id = $1",
      [rule],
    );
    return {
      offered: view.choices.location.some(({ id }) => id === place),
      gone: view.rules[0]?.refs.find(({ id }) => id === place)?.gone,
      matches: preview.matches.length,
      runs: rowCount,
    };
  };
  await rename("Bay 10");
  await steps.deliver([await latest(place, "location_changed")]);
  assert.deepEqual(await seen(), {
    offered: true,
    gone: false,
    matches: 1,
    runs: 1,
  });
  await rename("Bay 11");
  const late = await latest(place, "location_changed");
  // The write an undo makes to a location it keeps.
  await as(h.admin, (tx) =>
    updateRecord(tx, "location", place, { undone_at: new Date() }),
  );
  await steps.deliver([late]);
  assert.deepEqual(await seen(), {
    offered: false,
    gone: true,
    matches: 0,
    runs: 1,
  });
});

/** A person's undo of the import, as the page sends it. Its plan was read before the race. */
async function readyUndo(at: Plant) {
  const headers = callHeaders(h.bearer((await h.signIn(h.admin)).token));
  const path = `http://hum.test/api/sites/${at.site}/imports/${at.batch.id}/undo`;
  const plan = (await (await h.app.request(path, { headers })).json()) as {
    state: string;
    digest: string;
  };
  assert.equal(plan.state, "ready", JSON.stringify(plan));
  return async () => {
    const res = await h.app.request(path, {
      method: "POST",
      headers,
      body: JSON.stringify({ digest: plan.digest }),
    });
    const body = (await res.json()) as { undo?: { state: string } };
    return [res.status, body.undo?.state ?? "undone"];
  };
}
const ready = async (at: Plant) => {
  await as(h.admin, (tx) => removeRecord(tx, "meter", at.ovenMeter));
  return readyUndo(at);
};

for (const from of ["reading", "PM"] as const)
  test(`an undo that comes while a run raises work from a ${from} waits, then says what is in its way`, async () => {
    const at = await plant();
    const event =
      from === "reading"
        ? ("meter_reading_confirmed" as const)
        : ("pm_created" as const);
    // Two rules, so the second raises under the first's short lock timeout with the undo waiting.
    for (const name of ["First", "Second"])
      await steps.addOn(planner, at.site, ruleOf({ name, event }));
    const started =
      from === "reading"
        ? await read(at, at.ovenMeter, 95)
        : await passingPm(at, at.oven);
    const undo = await ready(at);
    const before = await deadlocks();
    let undoing: Promise<unknown> | undefined;
    await steps.deliver([started], async (tx, run, action) => {
      const did = await raise(tx, run, action);
      if (!undoing) {
        undoing = undo();
        await locksHeld(1);
      }
      return did;
    });
    assert.deepEqual(await undoing, [409, "blocked"]);
    assert.deepEqual(await raisedOn(at), [at.oven, at.oven]);
    assert.deepEqual(await didAt(at), ["raised", "raised"]);
    assert.equal(await waitingFor(started), false);
    assert.equal(await deadlocks(), before);
  });

for (const from of ["reading", "PM"] as const)
  test(`a run that comes while an undo is under way gives way to it, and raises nothing from a ${from}`, async (t) => {
    const errors = t.mock.method(console, "error", () => {});
    const at = await plant();
    const event =
      from === "reading"
        ? ("meter_reading_confirmed" as const)
        : ("pm_created" as const);
    for (const name of ["First", "Second"])
      await steps.addOn(planner, at.site, ruleOf({ name, event }));
    const started =
      from === "reading"
        ? await read(at, at.ovenMeter, 95)
        : await passingPm(at, at.oven);
    const undo = await ready(at);
    const before = await deadlocks();
    // Stops the undo once it holds its assets.
    const holder = await h.pool.connect();
    let undoing: Promise<unknown> | undefined;
    try {
      await holder.query("BEGIN");
      await holder.query(
        "SELECT pg_advisory_xact_lock(hashtextextended('location:' || $1::text, 0))",
        [at.site],
      );
      undoing = undo();
      await locksHeld(1);
      const running = steps.deliver([started]);
      // A reading's run waits for the undo; a PM's gives up and is tried again.
      if (from === "reading") await locksHeld(2);
      else await running;
      await holder.query("COMMIT");
      await running;
    } finally {
      holder.release();
    }
    assert.deepEqual(await undoing, [200, "undone"]);
    assert.equal(await waitingFor(started), from === "PM");
    assert.equal(errors.mock.callCount(), from === "PM" ? 1 : 0);
    await steps.deliver([started]);
    assert.deepEqual(await raisedOn(at), []);
    assert.deepEqual(
      await didAt(at),
      from === "PM" ? ["no_asset", "no_asset"] : [],
    );
    assert.equal(await deadlocks(), before);
  });

for (const kind of [
  "asset_changed",
  "location_changed",
  "meter_reading_confirmed",
] as const)
  test(`an unreadable rule beside a healthy one: a lock delays ${kind}, then undo stops both`, async (t) => {
    const errors = t.mock.method(console, "error", () => {});
    const at = await plant();
    const place = kind === "location_changed";
    const batch = place
      ? await at.imports.bringIn("L1,Paint bay,\n", "location")
      : at.batch;
    const record = place ? importedAs(batch, "L1") : at.oven;
    const on = (name: string) =>
      steps.addOn(
        planner,
        at.site,
        ruleOf({
          name,
          event: kind,
          actions: [
            { kind: "notify", people: [planner], crews: [], roles: [] },
          ],
        }),
      );
    const bad = await on("Future");
    const good = await on("Healthy");
    await as(h.admin, (tx) =>
      updateRecord(tx, "automation_rule", bad, {
        actions: JSON.stringify([{ kind: "future_action" }]),
        switch_id: randomUUID(),
      }),
    );
    if (place)
      await as(planner, (tx) =>
        updateRecord(tx, "location", record, { name: "Paint shed" }),
      );
    const event = place
      ? await latest(record, kind)
      : kind === "asset_changed"
        ? await changed(record)
        : await read(at, at.ovenMeter, 95);
    const check = async () => {
      assert.deepEqual(await didAt(at), []);
      for (const sql of [
        "SELECT 1 FROM automation_rule_run WHERE rule_id=ANY($1)",
        "SELECT 1 FROM audit_entry WHERE source_id=ANY($1) OR caused_by_rule=ANY($1)",
        "SELECT 1 FROM hum_event WHERE caused_by_rule=ANY($1)",
      ])
        assert.equal((await h.pool.query(sql, [[bad, good]])).rowCount, 0, sql);
    };
    const pool = new pg.Pool({ ...h.appPool.options, lock_timeout: 200 });
    try {
      await as(h.admin, async (tx) => {
        await tx.client.query(
          `SELECT 1 FROM ${place ? "location" : "asset"} WHERE id=$1 FOR UPDATE`,
          [record],
        );
        await automationSteps(pool, h.pool).deliver([event]);
      });
    } finally {
      await pool.end();
    }
    assert.equal(await waitingFor(event), true);
    assert.ok(
      errors.mock.calls.some((c) =>
        c.arguments
          .join(" ")
          .includes(`could not read event ${event}: error 55P03`),
      ),
    );
    await check();
    if (place) await at.imports.undo(batch);
    else await undoOven(at, "removed");
    errors.mock.resetCalls();
    await steps.deliver([event]);
    assert.equal(await waitingFor(event), false);
    assert.equal(errors.mock.callCount(), 0);
    await check();
  });
