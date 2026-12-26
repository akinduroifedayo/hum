import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import {
  type ActorTx,
  createRecord,
  readAuditTrail,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type AutomationRuleInput,
  defaultPrioritySetting,
  type WorkOrderMove,
  type WorkOrderStatus,
} from "@hum/session";
import { firstApprovalRule } from "../src/approval-rules.ts";
import {
  runAutomationRules,
  type TakeAction,
} from "../src/automation-engine.ts";
import {
  type AskForApproval,
  previewRaises,
  type RaiseWorkOrderAction,
  raisedByRule,
  raiseWorkOrder,
} from "../src/automation-raise.ts";
import { createMetersService, settleLateReading } from "../src/meters.ts";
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
  // Saved rules can only notify until the action joins the shared contract.
  actions: [{ kind: "notify", people: [], roles: ["Planner"], crews: [] }],
};
const nobodyAsked: AskForApproval = async () => {};
const raising =
  (ask = nobodyAsked, action = ACTION): TakeAction =>
  (tx, run) =>
    raiseWorkOrder(tx, run, action, ask);
const deliver = (...events: string[]) => steps.deliver(events, raising());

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
    await h.pool.query<{ did: { did: string; why?: string }[] }>(
      "SELECT did FROM automation_rule_run WHERE site_id = $1 ORDER BY created_at",
      [site],
    )
  ).rows.flatMap((run) => run.did.map(({ did, why }) => why ?? did));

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
/** The event a reading gives once a rule can start from it: the engine finds it as any other. */
async function readingEvent(at: Plant, reading: string) {
  const { rows } = await h.pool.query<{ id: string }>(
    `INSERT INTO hum_event (organisation_id, site_id, kind, record_table, record_id,
                            actor, source, dispatched_at, rules_on, facts)
     SELECT s.organisation_id, s.id, 'asset_changed', 'meter_reading', $2, $3, 'person', now(),
            ARRAY(SELECT switch_id FROM automation_rule WHERE site_id = s.id AND state = 'on'),
            '{"record": {}, "asset": null, "places": []}'
     FROM site s WHERE s.id = $1 RETURNING id`,
    [at.site, reading, planner],
  );
  return rows[0]?.id ?? assert.fail();
}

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
  const history = await raisedByRule(h.appPool, first.id);
  assert.equal(history?.matched_again.length, 2);
  assert.equal(
    (await raisedByRule(h.appPool, second.id))?.matched_again.length,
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
    const done = await raising()(tx, run, action);
    // The other server reaches its own match before this one commits.
    other = runAutomationRules(h.appPool, { take: raising(), limit: 1 });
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

test("work being completed or cancelled as the rule matches is waited for, and counts as it ends", async () => {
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
    let matched: Promise<number> | undefined;
    await as(planner, async (tx) => {
      await end(tx, order.id);
      matched = deliver(event);
      await waiting();
    });
    await matched;
    const last = (await raisedAt(at.site)).at(-1) ?? assert.fail();
    assert.notEqual(last.id, order.id);
    await as(planner, (tx) => cancel(tx, last.id, "approved"));
  }
  assert.deepEqual(await didAt(at.site), Array(4).fill("raised"));
});

test("the same event delivered again raises and lists nothing more", async () => {
  const at = await plant();
  await steps.addOn(planner, at.site, RULE);
  const event = await changed(at.oven);
  await deliver(event);
  await deliver(event);
  const order = await onlyOrder(at.site);
  assert.deepEqual(
    (await raisedByRule(h.appPool, order.id))?.matched_again,
    [],
  );
});

test("only a confirmed reading raises work, and it says which readings matched", async () => {
  const at = await plant();
  const rule = await steps.addOn(planner, at.site, RULE);
  const decide = async (decision: object) => {
    const answer = await meters().decide(planner, at.site, at.meter, decision);
    assert.ok(!("error" in answer), JSON.stringify(answer));
  };
  await read(at, 500);
  const flagged = await read(at, 94);
  await deliver(await readingEvent(at, flagged));
  assert.deepEqual(await didAt(at.site), ["reading_not_confirmed"]);

  const heldReading = async () => {
    const id = randomUUID();
    await as(planner, (tx) =>
      tx.client.query(
        `INSERT INTO meter_reading (id, site_id, meter_id, value, source, recorded_at, held)
         VALUES ($1, $2, $3, 501, 'typed', $4, true)`,
        [id, at.site, at.meter, nextTime()],
      ),
    );
    return id;
  };
  const settle = (reading: string, reason: string | null) =>
    as(planner, (tx) => settleLateReading(tx, at.site, reading, reason));
  const held = await heldReading();
  await deliver(await readingEvent(at, held));
  const refused = await heldReading();
  await settle(refused, "Wrong machine");
  await deliver(await readingEvent(at, refused));
  const voided = await read(at, 502);
  await decide({ kind: "void", reading_id: voided, reason: "Misread" });
  await deliver(await readingEvent(at, voided));
  assert.deepEqual(
    await didAt(at.site),
    Array(4).fill("reading_not_confirmed"),
  );
  assert.deepEqual(await raisedAt(at.site), []);

  await decide({ kind: "confirm", reading_id: flagged });
  await deliver(await readingEvent(at, flagged));
  const plain = await read(at, 503);
  await deliver(await readingEvent(at, plain));
  const order = await onlyOrder(at.site);
  assert.equal(order.asset_id, at.oven);
  const raised = await raisedByRule(h.appPool, order.id);
  assert.deepEqual(raised?.rule, { id: rule, name: "Hot bearing" });
  assert.deepEqual(raised?.author, { id: planner, name: "Sample Planner" });
  assert.deepEqual(
    [raised?.match, ...(raised?.matched_again ?? [])].map((m) => [
      m?.reading?.value,
      m?.reading?.unit,
    ]),
    [
      [94, "°C"],
      [503, "°C"],
    ],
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

test("the approver is asked once, in the transaction that raises the work", async (t) => {
  t.mock.method(console, "error", () => {});
  const at = await plant();
  await steps.addOn(planner, at.site, RULE);
  await make("approval_rule", {
    site_id: at.site,
    position: 1,
    name: "Corrective work",
    work_type: "corrective",
    approver_role: "Planner",
    backup_person_id: planner,
  });
  await as(h.admin, (tx) =>
    updateRecord(tx, "site", at.site, { approval_rules_on: true }),
  );
  const asked: [string, string | undefined][] = [];
  const ask: AskForApproval = async (tx, id, before) => {
    assert.equal(before, null);
    const { rows } = await tx.client.query(
      "SELECT work_type, location_id, asset_id FROM work_order WHERE id = $1",
      [id],
    );
    const rule = await firstApprovalRule(tx.client, at.site, {
      ...rows[0],
      estimated_cost: null,
    });
    asked.push([id, rule?.name]);
  };
  const events = [await changed(at.oven), await changed(at.oven)];
  await steps.deliver(
    events.slice(0, 1),
    raising(async () => {
      throw new Error("the approval could not be asked for");
    }),
  );
  assert.deepEqual(await raisedAt(at.site), []);
  await steps.deliver(events, raising(ask));
  const order = await onlyOrder(at.site);
  assert.deepEqual(asked, [[order.id, "Corrective work"]]);
});

test("the 30-day preview counts what it would have raised and writes nothing", async () => {
  const at = await plant();
  const elsewhere = await plant();
  const oven = await changed(at.oven);
  const again = await changed(at.oven);
  const stranger = await h.person("Sample Stranger");
  const fan = await changed(at.fan);
  await changed(elsewhere.oven);
  const written = async () =>
    (
      await h.pool.query(
        `SELECT (SELECT count(*) FROM audit_entry) AS entries,
                (SELECT count(*) FROM hum_event) AS events,
                (SELECT count(*) FROM work_order) AS orders`,
      )
    ).rows;
  const before = await written();
  const preview = (person: string, now = new Date()) =>
    previewRaises(
      h.appPool,
      person,
      at.site,
      {
        event: "asset_changed",
        conditions: [{ kind: "location", value: at.line }],
      },
      now,
    );
  const answer = await preview(planner);
  assert.ok(!("error" in answer));
  assert.equal(answer.raised, 2);
  assert.deepEqual(
    answer.matches.slice(0, 3).map((m) => [m.event_id, m.did]),
    [
      [fan, "raised"],
      [again, "matched_again"],
      [oven, "matched_again"],
    ],
  );
  // Setting the oven's criticality was its first change.
  assert.equal(answer.matches.length, 4);
  assert.equal(answer.matches[3]?.did, "raised");
  const later = await preview(planner, new Date(Date.now() + 31 * 86_400_000));
  assert.ok(!("error" in later));
  assert.equal(later.raised, 0);
  assert.deepEqual(await preview(stranger), {
    error: "not_found",
  });
  assert.deepEqual(await written(), before);
});
