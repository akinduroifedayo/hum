import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import {
  type ActorTx,
  createRecord,
  readAuditTrail,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  AUDIT_SOURCES_HEADER,
  type AuditEntryView,
  type AutomationRuleInput,
  auditSources,
  defaultPrioritySetting,
  isPlanningAction,
  parseRulePreview,
  parseWorkOrderDetail,
  type RaiseWorkOrderAction,
  type WorkOrderMove,
  type WorkOrderStatus,
} from "@hum/session";
import {
  runAutomationRules,
  type TakeAction,
} from "../src/automation-engine.ts";
import { takePlanningAction } from "../src/automation-planning-take.ts";
import { raiseWorkOrder } from "../src/automation-raise.ts";
import { raisedByRule } from "../src/automation-raised.ts";
import { createAutomationRulesService } from "../src/automation-rules.ts";
import {
  createMetersService,
  parseMeterReading,
  recordMeterReading,
} from "../src/meters.ts";
import { dispatchEvents } from "../src/notifications.ts";
import { applyWorkOrderCommand, insertWorkOrder } from "../src/work-orders.ts";
import { automationSteps } from "./automation-steps.ts";
import {
  noCloseOutRequired,
  readyToSchedule,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

/** A rule that raises a work order, run by the real engine on a real database (#1502). */

let h: SyncHarness;
let steps: Awaited<ReturnType<typeof automationSteps>>;
let planner: string;

before(async () => {
  h = await startSyncHarness();
  steps = await automationSteps(h.appPool, h.pool);
  planner = await h.person("Sample Planner");
});
after(() => h?.close());

const as = <T>(actor: string, fn: (tx: ActorTx) => Promise<T>) =>
  withActor(h.appPool, actor, fn);
const make = (table: string, values: Record<string, unknown>) =>
  as(h.admin, async (tx) => (await createRecord(tx, table, values)).id);

const HIGH = { safety: 5, production: 3, quality: 2, repairCost: 2 };
let plants = 0;
async function plant() {
  const { id: site } = await h.createSite(
    `Example Raise Plant ${++plants}`,
    [planner],
    ["Planner", "Supervisor", "Technician"],
  );
  await noCloseOutRequired(h.pool, site);
  const line = await make("location", { site_id: site, name: "Line 3" });
  const asset = (name: string) =>
    make("asset", { site_id: site, name, location_id: line });
  const oven = await asset("Tunnel oven");
  await as(h.admin, (tx) =>
    updateRecord(tx, "asset", oven, { criticality: HIGH }),
  );
  const fan = await asset("Cooling fan");
  const meter = await make("meter", {
    site_id: site,
    asset_id: oven,
    name: "Bearing temperature",
    kind: "counter",
    unit: "°C",
  });
  return { site, line, oven, fan, meter };
}
type Plant = Awaited<ReturnType<typeof plant>>;

const ACTION: RaiseWorkOrderAction = {
  kind: "raise_work_order",
  title: "Check the hot bearing",
  work_type: "corrective",
  urgency: "high",
};
const RULE: AutomationRuleInput = {
  name: "Hot bearing",
  event: "asset_changed",
  conditions: [],
  actions: [ACTION],
};
const overLimit = (
  at: Plant,
  limit = 90,
  is: "over" | "under" = "over",
): AutomationRuleInput => ({
  ...RULE,
  event: "meter_reading_confirmed",
  conditions: [
    { kind: "reading", value: { meter_id: at.meter, is, limit, unit: "°C" } },
  ],
});
/** The engine's own way to take the raise action, for a test that adds a step to it. */
const raise: TakeAction = (tx, run) => raiseWorkOrder(tx, run, ACTION);
const deliver = (...events: string[]) => steps.deliver(events);

const latestEvent = async (record: string, kind = "asset_changed") => {
  const { rows } = await h.pool.query<{ id: string }>(
    "SELECT id FROM hum_event WHERE record_id = $1 AND kind = $2 ORDER BY created_at DESC LIMIT 1",
    [record, kind],
  );
  return rows[0]?.id ?? assert.fail(`no ${kind}`);
};
let names = 0;
/** A real change to an asset, and its event. */
const changed = async (asset: string) => {
  await as(planner, (tx) =>
    updateRecord(tx, "asset", asset, { name: `Machine ${++names}` }),
  );
  return latestEvent(asset);
};

interface Order {
  id: string;
  status: WorkOrderStatus;
  [column: string]: unknown;
}
const raisedAt = async (site: string) =>
  (
    await h.pool.query<Order>(
      "SELECT * FROM work_order WHERE site_id = $1 AND created_by = 'system:automation' ORDER BY code",
      [site],
    )
  ).rows;
const onlyOrder = async (site: string) => {
  const orders = await raisedAt(site);
  assert.equal(orders.length, 1);
  return orders[0] ?? assert.fail();
};
const didAt = async (site: string) =>
  (
    await h.pool.query<{
      did: { kind: string; did?: string; why?: string }[];
    }>(
      "SELECT did FROM automation_rule_run WHERE site_id = $1 ORDER BY created_at",
      [site],
    )
  ).rows.flatMap((run) =>
    run.did.map(({ kind, did, why }) => why ?? did ?? kind),
  );

const move = (tx: ActorTx, id: string, step: WorkOrderMove) =>
  applyWorkOrderCommand(tx, planner, id, step).then((answer) =>
    assert.ok(!("error" in answer), JSON.stringify(answer)),
  );
async function start(id: string) {
  await as(planner, (tx) => move(tx, id, { kind: "plan", from: "approved" }));
  await readyToSchedule(h.pool, planner, id);
  await as(planner, async (tx) => {
    await move(tx, id, { kind: "schedule", from: "planned" });
    await move(tx, id, { kind: "start", from: "scheduled" });
  });
}
const complete = (tx: ActorTx, id: string) =>
  move(tx, id, { kind: "complete", from: "in_progress" });
const cancel = (tx: ActorTx, id: string, from: WorkOrderStatus) =>
  move(tx, id, { kind: "cancel", from, reason: "Not needed" });

const meters = () => createMetersService(h.appPool);
let minutes = 0;
const nextTime = () => new Date(Date.now() - 3_600_000 + ++minutes * 1_000);
/** A reading typed by a person, through the service that flags it. */
async function read(at: Plant, value: number) {
  const id = randomUUID();
  const answer = await meters().record(planner, at.site, at.meter, {
    id,
    value,
    source: "typed",
    recorded_at: nextTime().toISOString(),
  });
  assert.ok(!("error" in answer), JSON.stringify(answer));
  return id;
}
/** The event the meter flow gave this reading. */
const confirmation = (reading: string) =>
  latestEvent(reading, "meter_reading_confirmed");
const readAndRun = async (at: Plant, value: number) =>
  deliver(await confirmation(await read(at, value)));
const decide = async (at: Plant, decision: object) => {
  const answer = await meters().decide(planner, at.site, at.meter, decision);
  assert.ok(!("error" in answer), JSON.stringify(answer));
};
/** Whether the event is still to be read, as when the engine gave way. */
const waitingFor = async (event: string) =>
  (
    await h.pool.query(
      `SELECT 1 FROM hum_event_read
       WHERE event_id = $1 AND reader = 'automation_rules' AND read_at IS NULL`,
      [event],
    )
  ).rowCount === 1;

test("a match raises work To plan on the asset, with the table's priority, under the rule's name and author", async () => {
  const at = await plant();
  const rule = await steps.addOn(planner, at.site, RULE);
  await deliver(await changed(at.oven));

  const order = await onlyOrder(at.site);
  const { status, asset_id, location_id, title, work_type, urgency, priority } =
    order;
  assert.deepEqual(
    { status, asset_id, location_id, title, work_type, urgency, priority },
    {
      status: "approved",
      asset_id: at.oven,
      location_id: at.line,
      title: ACTION.title,
      work_type: "corrective",
      urgency: "high",
      // High on a criticality A asset.
      priority: 1,
    },
  );
  const entry = (await readAuditTrail(h.pool, "work_order", order.id))[0];
  assert.deepEqual(
    [entry?.source, entry?.source_id, entry?.source_name],
    ["automation_rule", rule, "Hot bearing"],
  );
  assert.deepEqual(
    [entry?.source_by_id, entry?.source_by_name, entry?.source_by_role],
    [planner, "Sample Planner", "Planner"],
  );

  // An unscored asset counts as C, and an Admin's own table decides.
  await deliver(await changed(at.fan));
  const { rows } = await h.pool.query(
    "SELECT priority FROM work_order WHERE site_id = $1 AND asset_id = $2",
    [at.site, at.fan],
  );
  assert.deepEqual(rows, [{ priority: 2 }]);
  const { priority_table: table, targets } = defaultPrioritySetting;
  await make("site_priority_setting", {
    site_id: at.site,
    priority_table: JSON.stringify({
      ...table,
      high: { ...table.high, C: 4 },
    }),
    targets: JSON.stringify(targets),
  });
  const pump = await make("asset", {
    site_id: at.site,
    name: "Spare pump",
    location_id: at.line,
  });
  await deliver(await changed(pump));
  assert.equal((await raisedAt(at.site)).at(-1)?.priority, 4);
});

test("while it is open further matches are listed on it, through every open status, and a new one follows Complete or Cancelled", async () => {
  const at = await plant();
  await steps.addOn(planner, at.site, RULE);
  await deliver(await changed(at.oven));
  const first = await onlyOrder(at.site);
  await deliver(await changed(at.oven));
  await start(first.id);
  await deliver(await changed(at.oven));
  assert.equal((await onlyOrder(at.site)).status, "in_progress");

  await as(planner, (tx) => complete(tx, first.id));
  await deliver(await changed(at.oven));
  const second = (await raisedAt(at.site))[1] ?? assert.fail();
  await as(planner, (tx) => cancel(tx, second.id, "approved"));
  await deliver(await changed(at.oven));
  assert.deepEqual(
    (await raisedAt(at.site)).map((o) => o.status),
    ["complete", "cancelled", "approved"],
  );
  assert.deepEqual(await didAt(at.site), [
    "raised",
    "matched_again",
    "matched_again",
    "raised",
    "raised",
  ]);
  const history = await raisedByRule(h.appPool, first.id, planner);
  assert.equal(history?.matched_again.length, 2);
  assert.equal(
    (await raisedByRule(h.appPool, second.id, planner))?.matched_again.length,
    0,
  );
});

test("one open work order is per rule and asset, and a person's own open work doesn't count", async () => {
  const at = await plant();
  await as(planner, (tx) =>
    insertWorkOrder(tx, planner, at.site, {
      ...ACTION,
      asset_id: at.oven,
      location_id: at.line,
      sub_type_id: null,
      description: null,
      estimated_hours: null,
    }),
  );
  await steps.addOn(planner, at.site, RULE);
  await steps.addOn(planner, at.site, { ...RULE, name: "Second rule" });
  const events = [
    await changed(at.oven),
    await changed(at.fan),
    await changed(at.oven),
  ];
  await deliver(...events);
  assert.deepEqual(
    (await raisedAt(at.site)).map((o) => o.asset_id),
    [at.oven, at.oven, at.fan, at.fan],
  );
});

/** Waits until something on this database is held up by a lock. */
async function waiting() {
  for (const end = Date.now() + 5_000; Date.now() < end; ) {
    const { rowCount } = await h.pool.query(
      `SELECT 1 FROM pg_stat_activity
       WHERE datname = current_database() AND wait_event_type = 'Lock'`,
    );
    if (rowCount) return;
  }
  assert.fail("nothing waited on a lock");
}

test("two servers with a match each raise one work order between them", async () => {
  const at = await plant();
  await steps.addOn(planner, at.site, RULE);
  const events = [await changed(at.oven), await changed(at.oven)];
  await steps.deliver([]);
  await h.pool.query(
    `UPDATE hum_event_read SET read_at = NULL, ready_at = now()
     WHERE reader = 'automation_rules' AND event_id = ANY ($1::uuid[])`,
    [events],
  );
  let other: Promise<number> | undefined;
  const first: TakeAction = async (tx, run, action) => {
    const done = await raise(tx, run, action);
    // The other server reaches its own match before this one commits.
    other = runAutomationRules(h.appPool, { limit: 1 });
    await waiting();
    return done;
  };
  assert.equal(
    await runAutomationRules(h.appPool, { take: first, limit: 1 }),
    1,
  );
  assert.equal(await other, 1);
  await onlyOrder(at.site);
  assert.deepEqual(await didAt(at.site), ["raised", "matched_again"]);
});

test("work being completed or cancelled as the rule matches makes the event wait, and counts as it ends", async (t) => {
  const errors = t.mock.method(console, "error", () => {});
  const at = await plant();
  await steps.addOn(planner, at.site, RULE);
  for (const end of [
    complete,
    (tx: ActorTx, id: string) => cancel(tx, id, "in_progress"),
  ]) {
    await deliver(await changed(at.oven));
    const order = (await raisedAt(at.site)).at(-1) ?? assert.fail();
    await start(order.id);
    const event = await changed(at.oven);
    await as(planner, async (tx) => {
      await end(tx, order.id);
      await deliver(event);
    });
    assert.ok(await waitingFor(event));
    assert.equal((await raisedAt(at.site)).at(-1)?.id, order.id);
    await deliver(event);
    const last = (await raisedAt(at.site)).at(-1) ?? assert.fail();
    assert.notEqual(last.id, order.id);
    await as(planner, (tx) => cancel(tx, last.id, "approved"));
  }
  assert.deepEqual(await didAt(at.site), Array(4).fill("raised"));
  assert.equal(errors.mock.callCount(), 2);
});

test("the engine gives way to a write that holds the open work and needs a lock the engine holds", async (t) => {
  t.mock.method(console, "error", () => {});
  const at = await plant();
  await steps.addOn(planner, at.site, { ...RULE, name: "Has work open" });
  await deliver(await changed(at.oven));
  const open = await onlyOrder(at.site);
  // It runs first, and holds the site's next work order code when the other looks for open work.
  const first = await steps.addOn(planner, at.site, RULE);
  const rules = await steps.rules(planner, at.site);
  await steps.reorder(planner, at.site, [
    first,
    ...rules.map((r) => r.id).filter((id) => id !== first),
  ]);
  const event = await changed(at.oven);
  let ran: Promise<number> | undefined;
  let holding = () => {};
  const held = new Promise<void>((done) => {
    holding = done;
  });
  const slow: TakeAction = async (tx, run, action) => {
    const done = await raise(tx, run, action);
    if (run.rule.id === first) {
      holding();
      await waiting();
    }
    return done;
  };
  // Confirming a close-out with a follow-up takes the same two steps.
  await as(planner, async (tx) => {
    await tx.client.query(
      "SELECT 1 FROM work_order WHERE id = $1 FOR NO KEY UPDATE",
      [open.id],
    );
    ran = steps.deliver([event], slow);
    await held;
    await insertWorkOrder(tx, planner, at.site, {
      ...ACTION,
      title: "Follow-up",
      asset_id: at.oven,
      location_id: at.line,
      follow_up_of: open.id,
      sub_type_id: null,
      description: null,
      estimated_hours: null,
    });
  });
  await ran;
  assert.ok(await waitingFor(event));
  assert.equal((await raisedAt(at.site)).length, 1);
  await deliver(event);
  await deliver(event);
  assert.equal((await raisedAt(at.site)).length, 2);
  assert.deepEqual(await didAt(at.site), ["raised", "raised", "matched_again"]);
});

/** The engine's own actions, and a pause after each. */
const pausing =
  (after: (kind: string) => Promise<void>): TakeAction =>
  async (tx, run, action) => {
    const done = isPlanningAction(action)
      ? await takePlanningAction(tx, run, action)
      : await raise(tx, run, action);
    await after(action.kind);
    return done;
  };
const newWork = (at: Plant, title: string) => ({
  ...ACTION,
  title,
  asset_id: at.oven,
  location_id: at.line,
  sub_type_id: null,
  description: null,
  estimated_hours: null,
});
const lockOrder = (tx: ActorTx, id: string) =>
  tx.client.query("SELECT 1 FROM work_order WHERE id = $1 FOR NO KEY UPDATE", [
    id,
  ]);

// A raise keeps the site's next work order code until its event ends, so a
// planning action after it must not wait for a work order someone holds: they
// may be waiting for that code. One before it holds no code, and can wait.
for (const [first, second] of [
  ["raise_work_order", "fill_lead"],
  ["fill_lead", "raise_work_order"],
] as const)
  test(`a rule that takes ${first} before another's ${second} gives way to a person, then runs once`, async (t) => {
    t.mock.method(console, "error", () => {});
    const at = await plant();
    const lead = { kind: "fill_lead" as const, value: planner };
    for (const kind of [first, second])
      await steps.addOn(planner, at.site, {
        ...RULE,
        name: kind,
        event: "work_order_created",
        actions: [kind === "fill_lead" ? lead : ACTION],
      });
    const order = await as(planner, (tx) =>
      insertWorkOrder(tx, planner, at.site, newWork(at, "Belt slips")),
    );
    const event = await latestEvent(order.id, "work_order_created");
    let holding = () => {};
    const held = new Promise<void>((done) => {
      holding = done;
    });
    const slow = pausing(async (kind) => {
      if (kind !== first) return;
      holding();
      await waiting();
    });
    let ran: Promise<number> | undefined;
    // The person has one of the two things the event needs, and asks for the other.
    const follow = (tx: ActorTx) =>
      insertWorkOrder(tx, planner, at.site, {
        ...newWork(at, "Follow-up"),
        follow_up_of: order.id,
      });
    await as(planner, async (tx) => {
      if (first === "raise_work_order") await lockOrder(tx, order.id);
      else await insertWorkOrder(tx, planner, at.site, newWork(at, "Other"));
      ran = steps.deliver([event], slow);
      await held;
      if (first === "raise_work_order") await follow(tx);
      else await lockOrder(tx, order.id);
    });
    await ran;
    assert.ok(await waitingFor(event));
    assert.deepEqual(await didAt(at.site), []);
    assert.deepEqual(await raisedAt(at.site), []);

    await deliver(event);
    await deliver(event);
    await onlyOrder(at.site);
    assert.deepEqual(
      (await didAt(at.site)).toSorted(),
      ["fill_lead", "raised"].toSorted(),
    );
    const { rows } = await h.pool.query(
      `SELECT w.lead_id, (SELECT count(*)::int FROM audit_entry e
         WHERE e.record_id = w.id AND e.source = 'automation_rule') AS changes
       FROM work_order w WHERE w.id = $1`,
      [order.id],
    );
    assert.deepEqual(rows, [{ lead_id: planner, changes: 1 }]);
  });

test("planning before a raise waits for a person's write, which can still take the next code", async () => {
  const at = await plant();
  await steps.addOn(planner, at.site, {
    ...RULE,
    event: "work_order_created",
    actions: [{ kind: "fill_lead", value: planner }, ACTION],
  });
  const order = await as(planner, (tx) =>
    insertWorkOrder(tx, planner, at.site, newWork(at, "Belt slips")),
  );
  const event = await latestEvent(order.id, "work_order_created");
  let ran: Promise<number> | undefined;
  await as(planner, async (tx) => {
    await lockOrder(tx, order.id);
    ran = deliver(event);
    await waiting();
    await insertWorkOrder(tx, planner, at.site, newWork(at, "Follow-up"));
  });
  await ran;
  assert.equal(await waitingFor(event), false);
  await onlyOrder(at.site);
  assert.deepEqual(await didAt(at.site), ["fill_lead", "raised"]);
});

test("while two are open after a reopen, matches go on the newest and nothing more is raised", async () => {
  const at = await plant();
  await steps.addOn(planner, at.site, RULE);
  await deliver(await changed(at.oven));
  const first = await onlyOrder(at.site);
  await start(first.id);
  await as(planner, async (tx) => {
    await complete(tx, first.id);
    await move(tx, first.id, { kind: "close", from: "complete" });
  });
  await deliver(await changed(at.oven));
  const second = (await raisedAt(at.site))[1] ?? assert.fail();
  await as(planner, (tx) =>
    move(tx, first.id, {
      kind: "reopen",
      from: "closed",
      reason: "Still hot",
    }),
  );
  await deliver(await changed(at.oven));
  const again = async (id: string) =>
    (await raisedByRule(h.appPool, id, planner))?.matched_again.length;
  assert.deepEqual([await again(first.id), await again(second.id)], [0, 1]);
  await as(planner, (tx) => cancel(tx, second.id, "approved"));
  await deliver(await changed(at.oven));
  assert.deepEqual([await again(first.id), await again(second.id)], [1, 1]);
  assert.equal((await raisedAt(at.site)).length, 2);
});

test("the same event delivered again raises and lists nothing more", async () => {
  const at = await plant();
  await steps.addOn(planner, at.site, RULE);
  const event = await changed(at.oven);
  await deliver(event);
  await deliver(event);
  const order = await onlyOrder(at.site);
  assert.deepEqual(
    (await raisedByRule(h.appPool, order.id, planner))?.matched_again,
    [],
  );
});

test("a reading past the limit raises work, and one just at it doesn't", async () => {
  const at = await plant();
  await steps.addOn(planner, at.site, overLimit(at));
  await steps.addOn(planner, at.site, overLimit(at, 20, "under"));
  for (const value of [20, 20.01, 89.99, 90]) await readAndRun(at, value);
  assert.deepEqual(await raisedAt(at.site), []);
  await readAndRun(at, 90.01);
  await onlyOrder(at.site);

  const cold = await plant();
  await steps.addOn(planner, cold.site, overLimit(cold, 20, "under"));
  await readAndRun(cold, 19.99);
  await onlyOrder(cold.site);
  // Another meter's reading never counts, whatever its value.
  const other = await plant();
  await steps.addOn(planner, other.site, overLimit(other));
  const spare = await make("meter", {
    site_id: other.site,
    asset_id: other.oven,
    name: "Fan speed",
    kind: "counter",
    unit: "°C",
  });
  await readAndRun({ ...other, meter: spare }, 500);
  assert.deepEqual(await didAt(other.site), []);
});

test("a limit on a kind of meter covers every meter of that kind in its unit, and no other", async () => {
  const at = await plant();
  const [condition] = overLimit(at).conditions;
  assert.ok(condition?.kind === "reading");
  const kind = (over: object) => ({
    ...overLimit(at),
    conditions: [
      {
        kind: "reading" as const,
        value: {
          meter_kind: "counter" as const,
          is: "over" as const,
          limit: 90,
          unit: "°C",
          ...over,
        },
      },
    ],
  });
  const fan = await make("meter", {
    site_id: at.site,
    asset_id: at.fan,
    name: "Bearing temperature",
    kind: "counter",
    unit: "°C",
  });
  const speed = await make("meter", {
    site_id: at.site,
    asset_id: at.fan,
    name: "Fan speed",
    kind: "counter",
    unit: "rpm",
  });
  const hours = await make("meter", {
    site_id: at.site,
    asset_id: at.fan,
    name: "Running hours",
    kind: "hours",
    unit: "hr",
  });
  await steps.addOn(planner, at.site, kind({}));
  await readAndRun({ ...at, meter: speed }, 500);
  await readAndRun({ ...at, meter: hours }, 500);
  await readAndRun(at, 90);
  assert.deepEqual(await didAt(at.site), []);
  await readAndRun(at, 91);
  await readAndRun({ ...at, meter: fan }, 92);
  assert.deepEqual(
    (await raisedAt(at.site)).map((order) => order.asset_id),
    [at.oven, at.fan],
  );
  const foreseen = await preview(at, kind({}));
  assert.deepEqual([foreseen.did, foreseen.unknown], [["raised", "raised"], 0]);

  // Kind and unit go together: no meter here counts hours in °C, or bars.
  for (const over of [{ meter_kind: "hours" }, { unit: "bar" }])
    assert.deepEqual(
      await createAutomationRulesService({ pool: h.appPool }).add(
        planner,
        at.site,
        { id: randomUUID(), ...kind(over) },
      ),
      { error: "invalid", field: "conditions" },
    );
});

test("Emergency work a rule raised keeps its urgency and is never an agent's, even from an agent's reading", async () => {
  const at = await plant();
  const urgent = { ...ACTION, urgency: "emergency" as const };
  await steps.addOn(planner, at.site, { ...overLimit(at), actions: [urgent] });
  const reading = await as(planner, async (tx) => {
    await setAuditContext(tx, { source: "agent" });
    const input = parseMeterReading(
      randomUUID(),
      {
        value: 95,
        source: "typed",
        recorded_at: nextTime().toISOString(),
        meter_id: at.meter,
      },
      null,
    );
    assert.ok(input);
    const saved = await recordMeterReading(tx, at.site, input);
    assert.ok(!("error" in saved), JSON.stringify(saved));
    return input.id;
  });
  const event = await confirmation(reading);
  const { rows: from } = await h.pool.query(
    "SELECT source FROM hum_event WHERE id = $1",
    [event],
  );
  assert.deepEqual(from, [{ source: "agent" }]);
  await deliver(event);
  const order = await onlyOrder(at.site);
  // What an approval rule reads to tell a person's Emergency from an agent's.
  const { rows } = await h.pool.query(
    `SELECT urgency, unplanned, created_by, hum_is_agent(created_by) AS by_agent
     FROM work_order WHERE id = $1`,
    [order.id],
  );
  assert.deepEqual(rows, [
    {
      urgency: "emergency",
      unplanned: false,
      created_by: "system:automation",
      by_agent: false,
    },
  ]);
});

test("a flagged reading raises work once it is confirmed, and one voided first never does", async () => {
  const at = await plant();
  await steps.addOn(planner, at.site, overLimit(at));
  await read(at, 89);
  const flagged = await read(at, 88);
  await assert.rejects(confirmation(flagged));
  await decide(at, { kind: "confirm", reading_id: flagged });
  await deliver(await confirmation(flagged));
  assert.deepEqual(await didAt(at.site), []);

  const voided = await read(at, 200);
  await decide(at, { kind: "void", reading_id: voided, reason: "Misread" });
  await deliver(await confirmation(voided));
  assert.deepEqual(await didAt(at.site), ["reading_not_confirmed"]);
  assert.deepEqual(await raisedAt(at.site), []);

  await readAndRun(at, 94);
  await readAndRun(at, 96.5);
  const low = await read(at, 93);
  await decide(at, { kind: "confirm", reading_id: low });
  await deliver(await confirmation(low));
  const order = await onlyOrder(at.site);
  assert.equal(order.asset_id, at.oven);
  const raised = await raisedByRule(h.appPool, order.id, planner);
  assert.equal(raised?.rule, "Hot bearing");
  assert.equal(raised?.author, "Sample Planner");
  assert.deepEqual(
    [raised?.match, ...(raised?.matched_again ?? [])].map((m) => [
      m?.reading?.value,
      m?.reading?.unit,
    ]),
    // The one that raised it, then the newest first.
    [
      [94, "°C"],
      [93, "°C"],
      [96.5, "°C"],
    ],
  );
});

test("a reading queued with no signal raises work when it reaches Hum, once however often it is sent", async () => {
  const at = await plant();
  await steps.addOn(planner, at.site, overLimit(at));
  const { token } = await h.signIn(planner);
  const change = {
    change_id: randomUUID(),
    site_id: at.site,
    table: "meter_reading",
    record_id: randomUUID(),
    op: "create",
    base: {},
    fields: { meter_id: at.meter, value: 95, source: "typed" },
    made_at: nextTime().toISOString(),
    made_offline: true,
  };
  for (let i = 0; i < 2; i++) {
    const res = await h.app.request("/api/sync/push", {
      method: "POST",
      headers: { ...h.bearer(token), "content-type": "application/json" },
      body: JSON.stringify({ changes: [change] }),
    });
    assert.equal(res.status, 200);
    await deliver(await confirmation(change.record_id));
  }
  await onlyOrder(at.site);
  assert.deepEqual(await didAt(at.site), ["raised"]);
});

test("a rule that tells people of a reading opens its asset, and tells only who it names", async () => {
  const at = await plant();
  const mechanic = await h.person("Sample Mechanic");
  await make("site_member", {
    site_id: at.site,
    person_id: mechanic,
    roles: ["Technician"],
  });
  await steps.addOn(planner, at.site, {
    ...overLimit(at),
    actions: [
      { kind: "notify", people: [mechanic], roles: [], crews: [] },
      ACTION,
    ],
  });
  await readAndRun(at, 95);
  await dispatchEvents(h.appPool);
  const { rows } = await h.pool.query(
    `SELECT person_id, record_table, record_id FROM notification
     WHERE site_id = $1 AND kind = 'automation_rule_notice'`,
    [at.site],
  );
  assert.deepEqual(rows, [
    { person_id: mechanic, record_table: "asset", record_id: at.oven },
  ]);
  await onlyOrder(at.site);
});

test("an action the database refuses does nothing and is not tried again, and an error that may pass is", async (t) => {
  const errors = t.mock.method(console, "error", () => {});
  const at = await plant();
  await steps.addOn(planner, at.site, RULE);
  await deliver(await changed(at.oven));

  // A value only the database refuses is given up at once.
  const refused = await changed(at.oven);
  const tooLong: TakeAction = (tx, run) =>
    raiseWorkOrder(tx, run, { ...ACTION, title: "x".repeat(201) });
  await as(planner, async (tx) => {
    for (const { id, asset_id } of await raisedAt(at.site))
      if (asset_id === at.oven) await cancel(tx, id, "approved");
  });
  assert.equal(await steps.deliver([refused], tooLong), 1);
  assert.equal(await waitingFor(refused), false);
  assert.equal((await didAt(at.site)).at(-1), "refused");
  // An error that may pass is tried again.
  const later = await changed(at.oven);
  await steps.deliver([later], async () => {
    throw new Error("connection lost");
  });
  assert.ok(await waitingFor(later));
  await deliver(later);
  assert.equal((await didAt(at.site)).at(-1), "raised");
});

test("a rule is saved only with a title, work type, urgency, limit and meter that can be used", async () => {
  const at = await plant();
  const elsewhere = await plant();
  const rules = createAutomationRulesService({ pool: h.appPool });
  const add = (rule: object) =>
    rules.add(planner, at.site, { id: randomUUID(), ...rule });
  const good = overLimit(at);
  for (const over of [
    { title: "  " },
    { title: "x".repeat(201) },
    { title: "Bad \0 title" },
    { work_type: "party" },
    { urgency: "soon" },
  ])
    assert.deepEqual(
      await add({ ...good, actions: [{ ...ACTION, ...over }] }),
      { error: "invalid", field: "actions" },
    );
  const [condition] = good.conditions;
  assert.ok(condition?.kind === "reading");
  for (const over of [
    { limit: null },
    { limit: Number.POSITIVE_INFINITY },
    { limit: "90" },
    { is: "at" },
    { unit: "°F" },
    { meter_id: elsewhere.meter },
  ])
    assert.deepEqual(
      await add({
        ...good,
        conditions: [{ ...condition, value: { ...condition.value, ...over } }],
      }),
      { error: "invalid", field: "conditions" },
    );
  // A reading fits this event alone, and this event has no work type.
  for (const rule of [
    { ...good, event: "asset_changed" },
    { ...good, conditions: [{ kind: "work_type", value: "safety" }] },
  ])
    assert.deepEqual(await add(rule), {
      error: "invalid",
      field: "conditions",
    });
  const longest = { ...ACTION, title: ` ${"x".repeat(200)} ` };
  const saved = await add({ ...good, actions: [longest] });
  assert.ok("rules" in saved);
  assert.deepEqual(saved.rules[0]?.actions, [
    { ...ACTION, title: "x".repeat(200) },
  ]);
  assert.deepEqual(saved.rules[0]?.refs, [
    {
      kind: "meter",
      id: at.meter,
      code: "AST-0001",
      name: "Bearing temperature",
      gone: false,
    },
  ]);
  const listed = await rules.list(planner, at.site);
  assert.ok("choices" in listed);
  assert.deepEqual(listed.choices?.meter, [
    {
      id: at.meter,
      code: "AST-0001",
      name: "Bearing temperature",
      work_type: null,
      parent_id: null,
      meter: { kind: "counter", unit: "°C" },
    },
  ]);
});

test("a second work order to raise is refused as a rule is added, edited and previewed", async () => {
  const at = await plant();
  const rules = createAutomationRulesService({ pool: h.appPool });
  const good = overLimit(at);
  const twice = {
    ...good,
    actions: [ACTION, { ...ACTION, title: "Grease the bearing" }],
  };
  const id = randomUUID();
  const saved = await rules.add(planner, at.site, { id, ...good });
  assert.ok("rules" in saved);
  const { name: _, ...asked } = twice;
  assert.deepEqual(
    {
      add: await rules.add(planner, at.site, { id: randomUUID(), ...twice }),
      edit: await rules.edit(planner, at.site, id, {
        version: saved.rules[0]?.version,
        ...twice,
      }),
      preview: await rules.preview(planner, at.site, asked),
    },
    {
      add: { error: "invalid", field: "actions" },
      edit: { error: "invalid", field: "actions" },
      preview: { error: "invalid", field: "actions" },
    },
  );
  const listed = await rules.list(planner, at.site);
  assert.ok("rules" in listed);
  assert.deepEqual(
    listed.rules.map(({ actions }) => actions),
    [[ACTION]],
  );
});

test("an event with no asset, or on a retired one, raises nothing and is not tried again", async (t) => {
  const errors = t.mock.method(console, "error", () => {});
  const at = await plant();
  await steps.addOn(planner, at.site, RULE);
  await steps.addOn(planner, at.site, { ...RULE, event: "location_changed" });
  await as(h.admin, (tx) =>
    updateRecord(tx, "location", at.line, { name: "Line 4" }),
  );
  await deliver(await latestEvent(at.line, "location_changed"));
  await as(h.admin, (tx) =>
    updateRecord(tx, "asset", at.fan, { state: "retired" }),
  );
  await deliver(await latestEvent(at.fan));
  assert.deepEqual(await didAt(at.site), ["no_asset", "asset_retired"]);
  assert.deepEqual(await raisedAt(at.site), []);
  assert.equal(errors.mock.callCount(), 0);
});

test("raised work starts no rule, and changes no status, stock or order", async () => {
  const at = await plant();
  await steps.addOn(planner, at.site, RULE);
  await steps.addOn(planner, at.site, { ...RULE, event: "work_order_created" });
  await deliver(await changed(at.oven));
  const order = await onlyOrder(at.site);
  await deliver(await latestEvent(order.id, "work_order_created"));
  await onlyOrder(at.site);
  const { rows } = await h.pool.query<{ table_name: string }>(
    `SELECT DISTINCT table_name FROM audit_entry
     WHERE site_id = $1 AND created_by = 'system:automation' ORDER BY 1`,
    [at.site],
  );
  assert.deepEqual(
    rows.map((r) => r.table_name),
    ["automation_rule_run", "work_order"],
  );
});

const get = async (person: string, path: string) => {
  const { token } = await h.signIn(person);
  const res = await h.app.request(`http://hum.test${path}`, {
    headers: {
      ...h.bearer(token),
      [AUDIT_SOURCES_HEADER]: auditSources.join(","),
    },
  });
  const body = (await res.json()) as Record<string, unknown>;
  return { status: res.status, body };
};

test("the work order's own answer says what raised it, with the limit as it was, to whoever may open it", async () => {
  const at = await plant();
  const id = await steps.addOn(planner, at.site, overLimit(at));
  await readAndRun(at, 94);
  const order = await onlyOrder(at.site);
  await steps.edit(planner, at.site, id, {
    ...overLimit(at, 80),
    name: "Warm bearing",
  });
  await steps.switchOn(planner, at.site, id);
  await as(h.admin, (tx) =>
    updateRecord(tx, "meter", at.meter, { name: "Renamed" }),
  );
  await readAndRun(at, 97);
  const viewer = await h.person("Sample Raise Viewer");
  await make("site_member", {
    site_id: at.site,
    person_id: viewer,
    roles: ["Viewer"],
  });
  const seen = await get(viewer, `/api/work-orders/${order.id}`);
  assert.equal(seen.status, 200);
  const raised = parseWorkOrderDetail(seen.body)?.raised_by_rule;
  assert.ok(raised);
  assert.deepEqual(
    { ...raised, match: raised.match?.reading, matched_again: [] },
    {
      rule: "Hot bearing",
      author: "Sample Planner",
      match: { meter: "Renamed", value: 94, unit: "°C" },
      limits: [{ is: "over", limit: 90, unit: "°C" }],
      again: 1,
      matched_again: [],
    },
  );
  assert.deepEqual(
    raised.matched_again.map((m) => m.reading?.value),
    [97],
  );
  // A Viewer can't open the rule, so isn't told which it is.
  assert.ok(!JSON.stringify(seen.body.raised_by_rule).includes(id));

  // Hum keeps an event for about 90 days, and the work order for good.
  await h.pool.query("DELETE FROM hum_event WHERE site_id = $1", [at.site]);
  const later = await get(viewer, `/api/work-orders/${order.id}`);
  assert.deepEqual(later.body.raised_by_rule, seen.body.raised_by_rule);

  const elsewhere = await h.person("Sample Raise Stranger");
  const other = await plant();
  await make("site_member", {
    site_id: other.site,
    person_id: elsewhere,
    roles: ["Admin"],
  });
  const refused = await get(elsewhere, `/api/work-orders/${order.id}`);
  assert.equal(refused.status, 404);
  assert.ok(!JSON.stringify(refused.body).includes("Hot bearing"));

  // A person's own work says nothing of the kind.
  const own = await as(planner, (tx) =>
    insertWorkOrder(tx, planner, at.site, newWork(at, "Belt slips")),
  );
  const plain = await get(viewer, `/api/work-orders/${own.id}`);
  assert.equal("raised_by_rule" in plain.body, false);
});

test("what the rule did lists the work it raised or matched, the asset's Activity its notices, and its history its own words", async () => {
  const at = await plant();
  const manager = await h.person("Sample Raise Manager");
  await make("site_member", {
    site_id: at.site,
    person_id: manager,
    roles: ["Manager"],
  });
  const id = await steps.addOn(planner, at.site, {
    ...overLimit(at, 90.125),
    actions: [
      ACTION,
      { kind: "notify", people: [planner], roles: [], crews: [] },
    ],
  });
  await readAndRun(at, 95);
  await readAndRun(at, 96);
  const order = await onlyOrder(at.site);
  const service = createAutomationRulesService({ pool: h.appPool });
  const page = await service.runs(planner, at.site, id, null);
  assert.ok("runs" in page);
  assert.deepEqual(
    page.runs.map((run) => [run.record_table, run.record_id, run.did]),
    [
      ["work_order", order.id, "Matched again, Notice raised"],
      ["work_order", order.id, "Work order raised, Notice raised"],
    ],
  );

  const entriesOf = async (query: string) =>
    (
      (await get(manager, `/api/sites/${at.site}/audit?${query}`)).body
        .entries as AuditEntryView[]
    ).toReversed();
  assert.deepEqual(
    (await entriesOf(`table=asset&record=${at.oven}`))
      .filter((entry) => entry.source === "Automation rule")
      .map((entry) => [entry.action, entry.table, entry.recordId]),
    [
      ["Work order created", "work_order", order.id],
      ...Array(2).fill([
        "Notice raised by rule “Hot bearing”",
        "asset",
        at.oven,
      ]),
    ],
  );
  const added = (await entriesOf(`record=${id}`))[0]?.fields ?? [];
  const words = (name: string) =>
    added.find((field) => field.name === name)?.after;
  assert.equal(
    words("If all of these match"),
    "Reading: Bearing temperature over 90.125 °C",
  );
  assert.equal(
    words("Then"),
    "Raise a work order: “Check the hot bearing”, Corrective, High · Tell Sample Planner",
  );
});

test("a work order names its rule to someone who can build rules, while the rule is on the list", async () => {
  const at = await plant();
  const tech = await h.person("Sample Raise Technician");
  await make("site_member", {
    site_id: at.site,
    person_id: tech,
    roles: ["Technician"],
  });
  const id = await steps.addOn(planner, at.site, overLimit(at));
  await readAndRun(at, 94);
  const order = await onlyOrder(at.site);
  const ruleFor = async (person: string) =>
    parseWorkOrderDetail(
      (await get(person, `/api/work-orders/${order.id}`)).body,
    )?.raised_by_rule;
  assert.equal((await ruleFor(planner))?.rule_id, id);
  const plain = await ruleFor(tech);
  assert.equal(plain?.rule, "Hot bearing");
  assert.ok(!("rule_id" in plain));

  const [rule] = await steps.rules(planner, at.site);
  const service = createAutomationRulesService({ pool: h.appPool });
  const removed = await service.remove(planner, at.site, id, {
    version: rule?.version,
  });
  assert.ok(!("error" in removed), JSON.stringify(removed));
  const after = await ruleFor(planner);
  assert.equal(after?.rule, "Hot bearing");
  assert.ok(!("rule_id" in after));
});

test("a run that had no asset to raise work on says so in the record's Activity", async () => {
  const at = await plant();
  const both = { ...RULE, event: "work_order_created" as const };
  await steps.addOn(planner, at.site, both);
  await steps.addOn(planner, at.site, {
    ...both,
    name: "Tells people",
    actions: [{ kind: "notify", people: [planner], roles: [], crews: [] }],
  });
  const add = async (asset_id: string | null) => {
    const { id } = await as(planner, (tx) =>
      insertWorkOrder(tx, planner, at.site, {
        ...newWork(at, "Belt slips"),
        asset_id,
      }),
    );
    await deliver(await latestEvent(id, "work_order_created"));
    return id;
  };
  const without = await add(null);
  const withOne = await add(at.oven);
  const linesOf = async (person: string, record: string) => {
    const { status, body } = await get(
      person,
      `/api/sites/${at.site}/audit?table=work_order&record=${record}`,
    );
    return {
      status,
      lines: ((body.entries ?? []) as AuditEntryView[])
        .filter((entry) => entry.source === "Automation rule")
        .map((e) => [e.action, e.actorName, e.table, e.recordId, e.fields]),
    };
  };
  assert.deepEqual(await linesOf(planner, without), {
    status: 200,
    lines: [
      [
        "Notice raised by rule “Tells people”",
        "Tells people",
        "work_order",
        without,
        [],
      ],
      [
        "No work order raised: there is no asset on this.",
        "Hot bearing",
        "work_order",
        without,
        [],
      ],
    ],
  });
  // The order it raised says so itself, so only the notice is here.
  assert.deepEqual(
    (await linesOf(planner, withOne)).lines.map(([action]) => action),
    ["Notice raised by rule “Tells people”"],
  );
  const requester = await h.person("Sample Raise Requester");
  await make("site_member", {
    site_id: at.site,
    person_id: requester,
    roles: ["Requester"],
  });
  const refused = await linesOf(requester, without);
  assert.notEqual(refused.status, 200);
  assert.deepEqual(refused.lines, []);
});

/** What the rules page would ask, for a rule as it is or a saved one. */
async function preview(at: Plant, rule: object) {
  const answer = await createAutomationRulesService({
    pool: h.appPool,
  }).preview(planner, at.site, rule);
  assert.ok(!("error" in answer), JSON.stringify(answer));
  const read = parseRulePreview(JSON.parse(JSON.stringify(answer)));
  return {
    ...read,
    at_least: read.raises?.at_least,
    /** Oldest first, as the engine would have met them. */
    did: read.matches
      .map(({ raise }) =>
        raise?.did === "nothing" ? raise.why : (raise?.did ?? null),
      )
      .toReversed(),
  };
}

test("the 30-day preview says what the engine then does with the same readings, and writes nothing", async () => {
  const at = await plant();
  const values = [89, 91, 90, 95, 97];
  for (const value of values) await read(at, value);
  const written = async () =>
    (
      await h.pool.query(
        `SELECT (SELECT count(*) FROM audit_entry) AS entries,
                (SELECT count(*) FROM hum_event) AS events,
                (SELECT count(*) FROM work_order) AS orders`,
      )
    ).rows;
  const before = await written();
  // 90 after 91 is flagged, so it was never confirmed.
  const foreseen = await preview(at, overLimit(at));
  assert.deepEqual(foreseen.did, ["raised", "matched_again", "matched_again"]);
  assert.equal(foreseen.at_least, 1);
  assert.equal(foreseen.unknown, 0);
  const [last] = foreseen.matches;
  assert.deepEqual(
    [last?.code, last?.title, last?.reading],
    ["AST-0001", "Bearing temperature", { value: 97, unit: "°C" }],
  );
  assert.deepEqual(await written(), before);

  const twin = await plant();
  await steps.addOn(planner, twin.site, overLimit(twin));
  for (const value of values) {
    const reading = await read(twin, value);
    const { rows } = await h.pool.query<{ id: string }>(
      "SELECT id FROM hum_event WHERE record_id = $1 AND kind = 'meter_reading_confirmed'",
      [reading],
    );
    await deliver(...rows.map((row) => row.id));
  }
  assert.deepEqual(await didAt(twin.site), foreseen.did);

  // One that raises nothing answers as before.
  const { actions: _, ...trigger } = overLimit(at);
  const plain = await preview(at, trigger);
  assert.equal(plain.raises, undefined);
  // The key is of what was previewed, its actions too (#1501).
  assert.notEqual(plain.key, foreseen.key);
  assert.deepEqual(
    await createAutomationRulesService({ pool: h.appPool }).preview(
      planner,
      at.site,
      { ...trigger, actions: [{ ...ACTION, title: "" }] },
    ),
    { error: "invalid", field: "actions" },
  );
});

test("the preview counts a saved rule's own work for as long as it was open", async () => {
  const at = await plant();
  const id = await steps.addOn(planner, at.site, overLimit(at));
  await readAndRun(at, 91);
  await readAndRun(at, 92);
  const first = await onlyOrder(at.site);
  await as(planner, (tx) => cancel(tx, first.id, "approved"));
  await readAndRun(at, 93);
  await steps.pause(planner, at.site, id);
  await read(at, 94);
  const saved = await preview(at, { ...overLimit(at), id });
  assert.deepEqual(saved.did, [
    "raised",
    "matched_again",
    "raised",
    "matched_again",
  ]);
  assert.equal(saved.at_least, 2);
  // As a new rule nothing says that its work ever ended.
  assert.equal((await preview(at, overLimit(at))).at_least, 1);
});

test("the preview judges the asset as it was, marks a reading voided since, and leaves out what kept no facts", async () => {
  const at = await plant();
  const voided = await read(at, 95);
  await decide(at, { kind: "void", reading_id: voided, reason: "Misread" });
  await as(h.admin, (tx) =>
    updateRecord(tx, "asset", at.oven, { state: "retired" }),
  );
  await read(at, 96);
  const seen = await preview(at, overLimit(at));
  assert.deepEqual(seen.did, ["raised", "asset_retired"]);
  assert.deepEqual(
    seen.matches.map((m) => m.voided_since),
    [undefined, true],
  );
  await h.pool.query(
    "UPDATE hum_event SET facts = NULL WHERE site_id = $1 AND record_id = $2",
    [at.site, voided],
  );
  const without = await preview(at, overLimit(at));
  assert.deepEqual([without.did, without.unknown], [["asset_retired"], 1]);

  const applied = await h.pool.query<{ at: Date }>(
    "SELECT applied_at AS at FROM schema_migration WHERE name = '0204_reading_confirmed.sql'",
  );
  assert.ok(applied.rows[0] && new Date(seen.from) >= applied.rows[0].at);
});

test("a rule that both plans and raises previews both, and does both", async () => {
  const at = await plant();
  const mixed: AutomationRuleInput = {
    ...RULE,
    event: "work_order_created",
    actions: [{ kind: "fill_lead", value: planner }, ACTION],
  };
  const order = await as(planner, (tx) =>
    insertWorkOrder(tx, planner, at.site, newWork(at, "Belt slips")),
  );
  const seen = await preview(at, mixed);
  assert.deepEqual(
    seen.matches.map(({ planning, raise }) => ({ planning, raise })),
    [
      {
        planning: [{ kind: "fill_lead", value: planner }],
        raise: { did: "raised" },
      },
    ],
  );
  assert.equal(seen.at_least, 1);
  await steps.addOn(planner, at.site, mixed);
  const next = await as(planner, (tx) =>
    insertWorkOrder(tx, planner, at.site, newWork(at, "Belt slips again")),
  );
  await deliver(await latestEvent(next.id, "work_order_created"));
  assert.deepEqual(await didAt(at.site), ["fill_lead", "raised"]);
  // What it raised starts no rule, this one included.
  const raised = await onlyOrder(at.site);
  await deliver(await latestEvent(raised.id, "work_order_created"));
  assert.equal(raised.lead_id, null);
  assert.equal((await didAt(at.site)).length, 2);
  assert.notEqual(order.id, next.id);
});

test("a reading can't start a planning action", async () => {
  const at = await plant();
  for (const action of [
    { kind: "fill_lead", value: planner },
    { kind: "apply_readiness", checks: ["machine_available"] },
  ])
    assert.deepEqual(
      await createAutomationRulesService({ pool: h.appPool }).add(
        planner,
        at.site,
        { id: randomUUID(), ...overLimit(at), actions: [action, ACTION] },
      ),
      { error: "invalid", field: "actions" },
    );
});
