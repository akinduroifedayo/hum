import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, afterEach, before, test } from "node:test";
import {
  type ActorTx,
  createRecord,
  readAuditTrail,
  removeRecord,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type AutomationRuleInput,
  parseAgentWithKey,
  parseGuestInvited,
  type Role,
  type RuleCondition,
  type RuleEventKind,
  siteToday,
} from "@hum/session";
import pg, { type PoolClient } from "pg";
import {
  AUTOMATION_READER,
  runAutomationRules,
  type TakeAction,
} from "../src/automation-engine.ts";
import { previewRule } from "../src/automation-match.ts";
import { emitEvent, emitPlanChanges } from "../src/events.ts";
import { createNotificationsService } from "../src/notification-inbox.ts";
import { dispatchEvents, pruneNotifications } from "../src/notifications.ts";
import { wakeText } from "../src/push.ts";
import { insertWorkOrder } from "../src/work-orders.ts";
import { automationSteps } from "./automation-steps.ts";
import {
  callHeaders,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

/** Real events through the engine that runs automation rules, and its notices through the sender (#1494). */

let h: SyncHarness;
let steps: Awaited<ReturnType<typeof automationSteps>>;
let planner: string;
let tech: string;

before(async () => {
  h = await startSyncHarness();
  steps = await automationSteps(h.appPool, h.pool);
  planner = await h.person("Sample Planner");
  tech = await h.person("Sample Technician");
});
after(() => h?.close());

const as = <T>(actor: string, fn: (tx: ActorTx) => Promise<T>) =>
  withActor(h.appPool, actor, fn);
const make = (
  table: string,
  values: Record<string, unknown>,
  actor = h.admin,
) => as(actor, async (tx) => (await createRecord(tx, table, values)).id);
const edit = (
  table: string,
  id: string,
  values: Record<string, unknown>,
  actor = h.admin,
) => as(actor, (tx) => updateRecord(tx, table, id, values));

const HIGH = { safety: 5, production: 3, quality: 2, repairCost: 2 };
const LOW = { safety: 1, production: 1, quality: 1, repairCost: 1 };
let plants = 100;
async function plant() {
  const { id: site, organisation_id: organisation } = await h.createSite(
    `Example Plant ${++plants}`,
    [planner],
    ["Planner"],
  );
  const hall = await make("location", { site_id: site, name: "Hall" });
  const line = await make("location", {
    site_id: site,
    name: "Line 3",
    parent_id: hall,
  });
  const pump = await make("asset", {
    site_id: site,
    name: "Feed pump",
    location_id: line,
  });
  await edit("asset", pump, { criticality: HIGH });
  await member(site, tech, "Technician");
  return { site, organisation, hall, line, pump };
}
type Plant = Awaited<ReturnType<typeof plant>>;

const member = (site: string, person: string, ...roles: Role[]) =>
  make("site_member", { site_id: site, person_id: person, roles });

const insertOrder = async (at: Plant, tx: ActorTx) =>
  (
    await insertWorkOrder(tx, tx.actor, at.site, {
      asset_id: at.pump,
      location_id: at.line,
      title: "Seal leaks",
      work_type: "breakdown",
      sub_type_id: null,
      description: null,
      estimated_hours: null,
      urgency: "normal",
    })
  ).id;
const raise = (at: Plant, actor = planner) =>
  as(actor, (tx) => insertOrder(at, tx));

const eventOf = async (record: string, kind = "work_order_created") => {
  const { rows } = await h.pool.query<{ id: string }>(
    "SELECT id FROM hum_event WHERE record_id = $1 AND kind = $2 ORDER BY created_at DESC",
    [record, kind],
  );
  return rows[0]?.id ?? assert.fail(`no ${kind}`);
};

const isBreakdown: RuleCondition = { kind: "work_type", value: "breakdown" };
const ruleTelling = (
  person: string,
  over: Partial<AutomationRuleInput> = {},
): AutomationRuleInput => ({
  name: "Line 3 breakdowns",
  event: "work_order_created",
  conditions: [isBreakdown],
  actions: [{ kind: "notify", people: [person], roles: [], crews: [] }],
  ...over,
});

interface Run {
  id: string;
  rule_id: string;
  rule_version: number;
  event_id: string;
  did: unknown[];
}
const runsAt = async (site: string) =>
  (
    await h.pool.query<Run>(
      `SELECT id, rule_id, rule_version, event_id, did FROM automation_rule_run
       WHERE site_id = $1 ORDER BY created_at`,
      [site],
    )
  ).rows;
const noticesAt = async (site: string) =>
  (
    await h.pool.query<{ id: string; rule: string; payload: object }>(
      `SELECT id, caused_by_rule AS rule, payload FROM hum_event
       WHERE site_id = $1 AND kind = 'automation_rule_notice'`,
      [site],
    )
  ).rows;

/** Waits until `count` of this database's connections are held up by a lock, or `over` settles. */
async function held(count: number, over?: Promise<unknown>) {
  let done = false;
  const stop = () => {
    done = true;
  };
  over?.then(stop, stop);
  for (const end = Date.now() + 5_000; Date.now() < end && !done; ) {
    const { rows } = await h.pool.query(
      `SELECT count(*)::int AS n FROM pg_stat_activity
       WHERE datname = current_database() AND wait_event_type = 'Lock'`,
    );
    if (rows[0].n >= count) return;
  }
  if (done) return;
  assert.fail(`${count} calls should be waiting on a lock`);
}
async function holding<T>(
  sql: string,
  id: string,
  meanwhile: () => Promise<T>,
): Promise<T> {
  const client = await h.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(sql, [id]);
    return await meanwhile();
  } finally {
    await client.query("COMMIT");
    client.release();
  }
}
const SITE = "SELECT 1 FROM site WHERE id = $1 FOR NO KEY UPDATE";

test("two servers read each event once, and one rule's runs follow one another", async () => {
  const at = await plant();
  const rule = await steps.addOn(planner, at.site, ruleTelling(tech));
  const events = [
    await eventOf(await raise(at)),
    await eventOf(await raise(at)),
  ];
  await steps.deliver([]);

  // With one event waiting, a second server finds nothing to do.
  await reopen(events.slice(0, 1));
  const reads = await holding(SITE, at.site, async () => {
    const first = runAutomationRules(h.appPool);
    await held(1);
    const second = runAutomationRules(h.appPool);
    await held(2, second);
    return [first, second];
  });
  // The first also reads the notice it raised.
  assert.deepEqual(await Promise.all(reads), [2, 0]);
  assert.equal((await runsAt(at.site)).length, 1);

  // With two, the second server's run waits for the first's to commit.
  const other = [
    await eventOf(await raise(at)),
    await eventOf(await raise(at)),
  ];
  await steps.deliver([]);
  await reopen(other);
  const together = { now: 0, most: 0, waited: false };
  const take: TakeAction = async () => {
    together.most = Math.max(together.most, ++together.now);
    if (!together.waited) {
      together.waited = true;
      await held(1, secondRead);
    }
    together.now -= 1;
    return null;
  };
  const firstRead = runAutomationRules(h.appPool, { take, limit: 1 });
  const secondRead = runAutomationRules(h.appPool, { take, limit: 1 });
  assert.deepEqual(await Promise.all([firstRead, secondRead]), [1, 1]);
  assert.equal(together.most, 1);
  assert.deepEqual(
    (await runsAt(at.site)).map((r) => [r.rule_id, r.event_id]).sort(),
    [events[0], ...other].map((event) => [rule, event]).sort(),
  );
});

/** Puts events back for the engine, as a delivery whose mark was lost. */
const reopen = (ids: string[]) =>
  h.pool.query(
    `UPDATE hum_event_read SET read_at = NULL, ready_at = now()
     WHERE reader = 'automation_rules' AND event_id = ANY($1::uuid[])`,
    [ids],
  );

test("an event delivered again runs nothing twice: after an edit, a reorder, a pause and a resume, and on two servers at once", async () => {
  const at = await plant();
  const one = await steps.addOn(planner, at.site, ruleTelling(tech));
  const two = await steps.addOn(
    planner,
    at.site,
    ruleTelling(tech, { name: "Rule two" }),
  );
  const event = await eventOf(await raise(at));
  await steps.deliver([event]);
  const once = await runsAt(at.site);
  assert.deepEqual(
    once.map((r) => r.rule_id),
    [one, two],
  );

  await steps.edit(planner, at.site, one, { name: "Renamed" });
  await steps.deliver([event]);
  await steps.reorder(planner, at.site, [two, one]);
  await steps.deliver([event]);
  await steps.pause(planner, at.site, one);
  await steps.switchOn(planner, at.site, one);
  await steps.deliver([event]);
  await reopen([event]);
  await Promise.all([
    runAutomationRules(h.appPool),
    runAutomationRules(h.appPool),
  ]);
  assert.deepEqual(await runsAt(at.site), once);
  assert.equal((await noticesAt(at.site)).length, 2);

  // The database itself keeps it to one, whatever server asks.
  await assert.rejects(
    make("automation_rule_run", {
      site_id: at.site,
      rule_id: one,
      rule_version: 1,
      event_id: event,
      event: "work_order_created",
      record_table: "work_order",
      record_id: at.pump,
    }),
    { code: "23505" },
  );
});

test("a server that dies partway leaves no run, notice or mark, and the next server does it all once", async (t) => {
  t.mock.method(console, "error", () => {});
  const at = await plant();
  await steps.addOn(planner, at.site, ruleTelling(tech));
  await steps.addOn(planner, at.site, ruleTelling(tech, { name: "Rule two" }));
  const event = await eventOf(await raise(at));
  let actions = 0;
  const dies: TakeAction = async (tx, { event, rule }) => {
    await emitEvent(tx, {
      kind: "automation_rule_notice",
      siteId: rule.site_id,
      recordTable: "work_order",
      recordId: event.record_id,
    });
    if (++actions === 2) {
      const { rows } = await tx.client.query("SELECT pg_backend_pid() AS pid");
      await h.pool.query("SELECT pg_terminate_backend($1)", [rows[0].pid]);
    }
    return null;
  };
  await steps.deliver([]);
  await reopen([event]);
  const server = new pg.Pool({ ...h.appPool.options, max: 1 });
  // The lost connection also raises errors of its own.
  server.on("error", () => {});
  server.on("connect", (client) => client.on("error", () => {}));
  try {
    await assert.rejects(runAutomationRules(server, { take: dies }));
  } finally {
    await server.end();
  }
  assert.equal(actions, 2);
  assert.deepEqual(await runsAt(at.site), []);
  assert.deepEqual(await noticesAt(at.site), []);

  assert.ok((await runAutomationRules(h.appPool)) >= 1, "it is still waiting");
  assert.equal((await runsAt(at.site)).length, 2);
  assert.equal((await noticesAt(at.site)).length, 2);
});

test("a rule that fails takes its whole event back, now or at commit, and holds up no other event", async (t) => {
  const errors = t.mock.method(console, "error", () => {});
  const at = await plant();
  await steps.addOn(planner, at.site, ruleTelling(tech, { name: "First" }));
  const second = await steps.addOn(
    planner,
    at.site,
    ruleTelling(tech, { name: "Second" }),
  );
  const bad = await eventOf(await raise(at));
  const good = await eventOf(await raise(at));
  const failing =
    (fail: (tx: ActorTx) => Promise<unknown>): TakeAction =>
    async (tx, { rule, event }) => {
      if (event.id === bad && rule.id === second) await fail(tx);
      return { kind: "sample" };
    };
  for (const fail of [
    async () => {
      throw new Error("the action failed");
    },
    // Two rules in one place: the database refuses it only at commit.
    (tx: ActorTx) =>
      tx.client.query(
        "UPDATE automation_rule SET position = 1 WHERE site_id = $1",
        [at.site],
      ),
  ]) {
    await steps.deliver([bad, good], failing(fail));
    assert.equal(errors.mock.callCount(), 1);
    errors.mock.resetCalls();
    const ran = await runsAt(at.site);
    assert.deepEqual(new Set(ran.map((r) => r.event_id)), new Set([good]));
  }
  const waits = await h.pool.query(
    `SELECT read_at, ready_at > now() + interval '3 seconds' AS later
     FROM hum_event_read WHERE reader = 'automation_rules' AND event_id = $1`,
    [bad],
  );
  assert.deepEqual(waits.rows, [{ read_at: null, later: true }]);
  await steps.deliver([bad]);
  assert.equal((await runsAt(at.site)).length, 4);
});

test("a deadlock with another change is tried again and runs once", async (t) => {
  t.mock.method(console, "error", () => {});
  const at = await plant();
  await steps.addOn(planner, at.site, ruleTelling(tech));
  const order = await raise(at);
  const event = await eventOf(order);
  const writes: TakeAction = async (tx) => {
    await updateRecord(tx, "work_order", order, { title: "Seal leaks badly" });
    return null;
  };
  await holding(
    "SELECT 1 FROM work_order WHERE id = $1 FOR UPDATE",
    order,
    async () => {},
  );
  const client = await h.pool.connect();
  let reading: Promise<number>;
  try {
    await client.query("BEGIN");
    await client.query("SELECT 1 FROM work_order WHERE id = $1 FOR UPDATE", [
      order,
    ]);
    reading = steps.deliver([event], writes);
    await held(1);
    await client
      .query("SELECT 1 FROM site WHERE id = $1 FOR SHARE", [at.site])
      .catch((err) => assert.equal(err.code, "40P01"));
    await client.query("ROLLBACK");
    await reading;
  } finally {
    client.release();
  }
  await steps.deliver([event], writes);
  assert.equal((await runsAt(at.site)).length, 1);
});

test("only a rule that is on, set here, by an author who may still build runs", async () => {
  const at = await plant();
  const builder = async (name: string) => {
    const person = await h.person(name);
    return { person, membership: await member(at.site, person, "Planner") };
  };
  const demoted = await builder("Demoted Author");
  const left = await builder("Former Author");
  const on = async (name: string, by = planner) =>
    steps.addOn(by, at.site, ruleTelling(tech, { name }));
  const hum = {
    state: "paused_by_hum",
    state_by: null,
    state_at: new Date(),
  };
  const control = await on("On");
  await steps.add(planner, at.site, ruleTelling(tech, { name: "New" }));
  await steps.pause(planner, at.site, await on("Paused"));
  for (const hum_reason of ["too_many_runs", "author_gone"])
    await edit("automation_rule", await on(hum_reason), { ...hum, hum_reason });
  await edit("automation_rule", await on("Restored"), { state_seq: 0 });
  await on("Demoted", demoted.person);
  await on("Left", left.person);
  await edit("site_member", demoted.membership, { roles: ["Technician"] });
  await edit("person", left.person, {
    access_ended_at: new Date(),
    access_ended_by: h.admin,
  });
  await steps.addOn(
    planner,
    at.site,
    ruleTelling(tech, {
      name: "Other event",
      event: "asset_created",
      conditions: [],
    }),
  );
  const elsewhere = await plant();
  await steps.addOn(planner, elsewhere.site, ruleTelling(tech));

  await steps.deliver([await eventOf(await raise(at))]);
  assert.deepEqual(
    (await runsAt(at.site)).map((r) => r.rule_id),
    [control],
  );
  assert.deepEqual(await runsAt(elsewhere.site), []);
});

/** The rules that ran for `event`, and those whose preview counts it. They must agree. */
async function matchedBy(at: Plant, event: string) {
  await steps.deliver([event]);
  const ran = (await runsAt(at.site))
    .filter((r) => r.event_id === event)
    .map((r) => r.rule_id);
  const counted: string[] = [];
  for (const rule of await steps.rules(planner, at.site)) {
    const seen = await previewRule(
      h.appPool,
      planner,
      at.site,
      rule,
      new Date(),
    );
    assert.ok(!("error" in seen));
    if (seen.matches.some((m) => m.event_id === event)) counted.push(rule.id);
  }
  assert.deepEqual(ran, counted, "the engine and the preview disagree");
  return ran;
}

const unfinished = new Set<PoolClient>();
afterEach(() => {
  for (const client of unfinished) client.release(true);
  unfinished.clear();
});
/** A transaction left open until `end`. */
async function open(actor: string) {
  const client = await h.appPool.connect();
  unfinished.add(client);
  await client.query("BEGIN");
  await client.query("SELECT set_config('hum.actor', $1, true)", [actor]);
  const tx: ActorTx = { actor, client };
  return {
    tx,
    async end(how: "COMMIT" | "ROLLBACK") {
      await client.query(how);
      unfinished.delete(client);
      client.release();
    },
  };
}

test("a change written the moment after a switch-on runs, every time", async () => {
  const at = await plant();
  const rule = await steps.add(planner, at.site, ruleTelling(tech));
  const events: string[] = [];
  for (let i = 0; i < 40; i++) {
    await steps.switchOn(planner, at.site, rule);
    const event = await eventOf(await raise(at));
    await steps.deliver([event]);
    events.push(event);
    await steps.pause(planner, at.site, rule);
  }
  assert.deepEqual(
    (await runsAt(at.site)).map((r) => r.event_id),
    events,
  );
});

test("a rule runs for what commits after its switch-on, whenever the change began or was written", async () => {
  const at = await plant();
  const rule = await steps.add(planner, at.site, ruleTelling(tech));
  const early = await raise(at);
  const [begun, written] = [await open(planner), await open(planner)];
  const before = await insertOrder(at, written.tx);
  await steps.switchOn(planner, at.site, rule);
  await written.end("COMMIT");
  const after = await insertOrder(at, begun.tx);
  await begun.end("COMMIT");
  for (const [order, ran] of [
    [early, []],
    [after, [rule]],
    [before, [rule]],
  ] as const) {
    const event = await eventOf(order);
    await steps.deliver([event]);
    const runs = (await runsAt(at.site)).filter((r) => r.event_id === event);
    assert.deepEqual(
      runs.map((r) => r.rule_id),
      ran,
    );
  }

  const waiting = await eventOf(await raise(at));
  await steps.pause(planner, at.site, rule);
  const paused = await eventOf(await raise(at));
  await steps.switchOn(planner, at.site, rule);
  const resumed = await eventOf(await raise(at));
  await steps.deliver([waiting, paused, resumed]);
  assert.deepEqual(
    (await runsAt(at.site)).slice(2).map((r) => r.event_id),
    [resumed],
  );

  const outrun = await eventOf(await raise(at));
  await steps.edit(planner, at.site, rule, {
    event: "asset_created",
    conditions: [],
  });
  await steps.deliver([outrun]);
  assert.equal((await runsAt(at.site)).length, 3, "it starts elsewhere now");
});

test("a rule moved to another event runs for none from before the move", async () => {
  const at = await plant();
  const rule = await steps.addOn(planner, at.site, ruleTelling(tech));
  const moved = async () => {
    const order = await raise(at);
    await edit("work_order", order, { status: "planned" }, planner);
    return [
      await eventOf(order),
      await eventOf(order, "work_order_status_moved"),
    ];
  };
  const before = await moved();
  await steps.edit(planner, at.site, rule, {
    event: "work_order_status_moved",
  });
  const after = await moved();
  await steps.deliver([...before, ...after]);
  assert.deepEqual(
    (await runsAt(at.site)).map((run) => run.event_id),
    after.slice(1),
  );
});

test("an event from before the engine's reader was added never runs, though its rule was on", async () => {
  await h.pool.query("DELETE FROM hum_event_reader WHERE name = $1", [
    AUTOMATION_READER,
  ]);
  const at = await plant();
  await steps.addOn(planner, at.site, ruleTelling(tech));
  await raise(at);
  assert.equal(await runAutomationRules(h.appPool), 0);

  await h.appPool.query("SELECT hum_add_event_reader($1)", [AUTOMATION_READER]);
  const order = await raise(at);
  await runAutomationRules(h.appPool);
  assert.deepEqual(
    (await runsAt(at.site)).map((run) => run.event_id),
    [await eventOf(order)],
  );
});

test("no clock decides what runs", async () => {
  const at = await plant();
  const rule = await steps.addOn(planner, at.site, ruleTelling(tech));
  const event = await eventOf(await raise(at));
  // The event an hour before the switch-on, by every time the two rows hold.
  const move = async (table: string, id: string, by: string) => {
    const { rows } = await h.pool.query<{ sets: string }>(
      `SELECT string_agg(format('%1$I = %1$I + interval %2$L', column_name, $2::text), ', ') AS sets
       FROM information_schema.columns
       WHERE table_name = $1 AND data_type LIKE 'timestamp%'
         AND column_name NOT IN ('updated_at', 'deleted_at')`,
      [table, by],
    );
    await as(h.admin, (tx) =>
      tx.client.query(`UPDATE ${table} SET ${rows[0]?.sets} WHERE id = $1`, [
        id,
      ]),
    );
  };
  await move("hum_event", event, "-1 hour");
  await move("automation_rule", rule, "1 hour");
  await steps.deliver([event]);
  assert.equal((await runsAt(at.site)).length, 1);
});

test("an event is judged on what was committed when it happened, not on a change still open then", async () => {
  const at = await plant();
  const annex = await make("location", { site_id: at.site, name: "Annex" });
  const on = (name: string, condition: RuleCondition) =>
    steps.addOn(
      planner,
      at.site,
      ruleTelling(tech, {
        name,
        event: "work_order_status_moved",
        conditions: [condition],
      }),
    );
  const [critical, low, inHall, inAnnex] = [
    await on("Critical", { kind: "criticality", value: "A" }),
    await on("Low", { kind: "criticality", value: "D" }),
    await on("Hall", { kind: "location", value: at.hall }),
    await on("Annex", { kind: "location", value: annex }),
  ];
  const changes: [string, string, Record<string, unknown>][] = [
    ["asset", at.pump, { criticality: LOW }],
    ["location", at.line, { parent_id: annex }],
  ];
  const moved = async (order: string) => {
    await edit("work_order", order, { status: "planned" }, planner);
    return eventOf(order, "work_order_status_moved");
  };
  for (const how of ["ROLLBACK", "COMMIT"] as const) {
    const order = await raise(at);
    const opened = [];
    for (const change of changes) {
      const other = await open(h.admin);
      await updateRecord(other.tx, ...change);
      opened.push(other);
    }
    const event = await moved(order);
    for (const other of opened) await other.end(how);
    assert.deepEqual(await matchedBy(at, event), [critical, inHall], how);
  }
  assert.deepEqual(await matchedBy(at, await moved(await raise(at))), [
    low,
    inAnnex,
  ]);
});

test("work on an asset is where the asset was when the event happened", async () => {
  const at = await plant();
  const other = await make("location", { site_id: at.site, name: "New hall" });
  const on = (name: string, value: string, event: RuleEventKind) =>
    steps.addOn(
      planner,
      at.site,
      ruleTelling(tech, {
        name,
        event,
        conditions: [{ kind: "location", value }],
      }),
    );
  const raisedOld = await on("Raised, old", at.hall, "work_order_created");
  await on("Raised, new", other, "work_order_created");
  await on("Moved, old", at.hall, "work_order_status_moved");
  const movedNew = await on("Moved, new", other, "work_order_status_moved");
  const order = await raise(at);
  await edit("asset", at.pump, { location_id: other });
  await edit("work_order", order, { status: "planned" }, planner);
  assert.deepEqual(
    await matchedBy(at, await eventOf(order, "work_order_status_moved")),
    [movedNew],
  );
  assert.deepEqual(await matchedBy(at, await eventOf(order)), [raisedOld]);
});

test("a pause waits for a run under way, and one already waiting is heard first", async () => {
  const at = await plant();
  const rule = await steps.addOn(planner, at.site, ruleTelling(tech));
  const event = await eventOf(await raise(at));
  let pausing: Promise<unknown> = Promise.resolve();
  let paused = false;
  await steps.deliver([event], async () => {
    pausing = steps.pause(planner, at.site, rule).then(() => {
      paused = true;
    });
    await held(1, pausing);
    assert.equal(paused, false, "the pause landed in the middle of the run");
    return { kind: "sample" };
  });
  await pausing;
  assert.equal((await runsAt(at.site)).length, 1);

  await steps.switchOn(planner, at.site, rule);
  const next = await eventOf(await raise(at));
  await steps.deliver([]);
  await reopen([next]);
  await holding(SITE, at.site, async () => {
    pausing = steps.pause(planner, at.site, rule);
    await held(1);
    const reading = runAutomationRules(h.appPool);
    await held(2);
    pausing = Promise.all([pausing, reading]);
  });
  await pausing;
  assert.equal((await runsAt(at.site)).length, 1);
});

test("what a rule changes starts no rule, and every other event is read and left alone", async () => {
  const at = await plant();
  const rule = await steps.addOn(planner, at.site, ruleTelling(tech));
  const event = await eventOf(await raise(at));
  let made = "";
  await steps.deliver([event], async (tx) => {
    made = await insertOrder(at, tx);
    return { kind: "sample" };
  });
  const own = await h.pool.query(
    "SELECT kind, caused_by_rule AS rule, rules_on FROM hum_event WHERE record_id = $1",
    [made],
  );
  assert.deepEqual(own.rows, [
    { kind: "work_order_created", rule, rules_on: [] },
  ]);
  const byHand = await eventOf(await raise(at));
  await as(planner, (tx) =>
    emitEvent(tx, {
      kind: "home_default_changed",
      siteId: null,
      organisationId: at.organisation,
      recordId: at.pump,
    }),
  );
  for (;;) if ((await runAutomationRules(h.appPool)) === 0) break;
  assert.deepEqual(
    (await runsAt(at.site)).map((r) => r.event_id),
    [event, byHand],
  );
  const { rows } = await h.pool.query(
    `SELECT count(*)::int AS waiting FROM hum_event_read
     WHERE reader = 'automation_rules' AND read_at IS NULL AND ready_at <= now()`,
  );
  assert.deepEqual(rows, [{ waiting: 0 }]);
});

test("each rule's run is Hum's, under its own name, author and cause, and says what it did and not who heard", async () => {
  const at = await plant();
  const manager = await h.person("Sample Company Manager", "Manager");
  const one = await steps.addOn(
    planner,
    at.site,
    ruleTelling(tech, { name: "One" }),
  );
  const two = await steps.add(
    manager,
    at.site,
    ruleTelling(tech, { name: "Two" }),
  );
  await steps.edit(manager, at.site, two, { name: "Rule two" });
  await steps.switchOn(manager, at.site, two);
  const order = await raise(at);
  await steps.deliver([await eventOf(order)]);
  await dispatchEvents(h.appPool);

  const runs = await runsAt(at.site);
  assert.deepEqual(
    runs.map((r) => [r.rule_id, r.did]),
    [
      [one, [{ kind: "notify" }]],
      [two, [{ kind: "notify" }]],
    ],
  );
  const versions = (await steps.rules(planner, at.site)).map((r) => r.version);
  assert.deepEqual(
    runs.map((r) => r.rule_version),
    versions,
  );
  const authors = [
    [one, "One", planner, "Planner", false],
    [two, "Rule two", manager, "Manager", true],
  ] as const;
  for (const [i, run] of runs.entries()) {
    const [rule, name, author, role, company] = authors[i] ?? assert.fail();
    const trail = await readAuditTrail(h.pool, "automation_rule_run", run.id);
    assert.deepEqual(
      trail.map((e) => e.action),
      ["create", "update"],
    );
    for (const entry of trail) {
      assert.equal(entry.created_by, "system:automation");
      assert.deepEqual(
        [
          entry.source,
          entry.source_id,
          entry.source_name,
          entry.caused_by_rule,
        ],
        ["automation_rule", rule, name, rule],
      );
      assert.deepEqual(
        [
          entry.source_by_id,
          entry.source_by_role,
          entry.source_by_company_role,
        ],
        [author, role, company],
      );
    }
  }
  assert.deepEqual(
    new Set((await noticesAt(at.site)).map((e) => [e.rule, e.payload])),
    new Set(
      runs.map((run) => [
        run.rule_id,
        {
          rule_id: run.rule_id,
          rule_name: run.rule_id === one ? "One" : "Rule two",
          rule_version: run.rule_version,
          started_by: "work_order_created",
          person_ids: [tech],
          roles: [],
          crew_ids: [],
          skip_person_id: planner,
        },
      ]),
    ),
  );
  const { rows } = await h.pool.query(
    `SELECT DISTINCT table_name FROM audit_entry
     WHERE site_id = $1 AND created_by = 'system:automation'`,
    [at.site],
  );
  assert.deepEqual(rows, [{ table_name: "automation_rule_run" }]);
});

/** Hands every waiting event to the sender, `servers` of them at once. Returns whom it would push to. */
async function dispatch(servers = 1): Promise<string[]> {
  const pushed: string[] = [];
  for (;;) {
    for (const sent of await Promise.all(
      Array.from({ length: servers }, () =>
        dispatchEvents(h.appPool, { batch: 1 }),
      ),
    ))
      pushed.push(...sent.map((p) => p.person_id));
    const { rowCount } = await h.pool.query(
      "SELECT 1 FROM hum_event WHERE dispatched_at IS NULL AND dispatch_after <= now()",
    );
    if (!rowCount) return pushed;
  }
}
const inboxOf = async (person: string, site: string) => {
  const page = await createNotificationsService({ pool: h.appPool }).list(
    person,
    "all",
    null,
    site,
  );
  assert.ok(!("error" in page));
  return page.notifications;
};

const program = async (site: string) => {
  const { token } = await h.signIn(h.admin);
  const res = await h.app.request("http://hum.test/api/agents", {
    method: "POST",
    headers: callHeaders(h.bearer(token)),
    body: JSON.stringify({
      kind: "agent",
      name: "Sample agent",
      acts_for_id: null,
      sites: [{ site_id: site, roles: ["Planner"] }],
      company_role: null,
    }),
  });
  return parseAgentWithKey(await res.json()).agent.id;
};
const guest = async (site: string, by: string) => {
  const { token } = await h.signIn(by);
  const res = await h.app.request(`http://hum.test/api/sites/${site}/guests`, {
    method: "POST",
    headers: callHeaders(h.bearer(token)),
    body: JSON.stringify({
      name: "Sample Contractor",
      email: "sample.contractor@example.test",
      ends_on: "2099-12-31",
    }),
  });
  const answer: unknown = await res.json();
  assert.equal(res.status, 201, JSON.stringify(answer));
  return parseGuestInvited(answer).guest.id;
};

test("whoever the action names and may read the record hears once, for work, assets, locations and PMs", async () => {
  const at = await plant();
  const elsewhere = await plant();
  const joins = async (name: string, ...roles: Role[]) => {
    const person = await h.person(name);
    return { person, membership: await member(at.site, person, ...roles) };
  };
  const every = await joins("Named Every Way", "Supervisor");
  const viewer = await joins("Sample Viewer", "Viewer");
  const inCrew = await joins("Crew Member", "Technician");
  const requester = await joins("Sample Requester", "Requester");
  const both = await joins("Requester And Viewer", "Requester", "Viewer");
  const left = await joins("Left The Company", "Supervisor");
  const moved = await joins("Left The Site", "Technician");
  const archived = await joins("Archived Crew Member", "Technician");
  const stranger = await h.person("Other Site");
  await member(elsewhere.site, stranger, "Supervisor");
  const outside = [await program(at.site), await guest(at.site, planner)];
  const crew = async (name: string, members: string[], site = at.site) =>
    make("site_crew", {
      site_id: site,
      name,
      member_ids: JSON.stringify(members),
    });
  const live = await crew("Crew A", [every.person, inCrew.person, planner]);
  const old = await crew("Crew B", [archived.person]);
  await member(elsewhere.site, archived.person, "Technician");
  const theirs = await crew("Crew C", [archived.person], elsewhere.site);
  const pm = await make("pm", {
    site_id: at.site,
    asset_id: at.pump,
    title: "Grease the bearings",
    work_type: "preventive",
    interval_days: 30,
    lead_days: 4,
    start_on: siteToday(new Date(), "America/Chicago"),
  });

  const kinds = [
    "work_order_created",
    "asset_changed",
    "location_changed",
    "pm_changed",
  ] as const;
  for (const event of kinds) {
    const id = await steps.addOn(
      planner,
      at.site,
      ruleTelling(tech, { name: `On ${event}`, event, conditions: [] }),
    );
    // Some of these can't be chosen today: they could once, or came with a restore.
    const people = [
      every.person,
      viewer.person,
      requester.person,
      both.person,
      left.person,
      moved.person,
      stranger,
      planner,
      ...outside,
    ];
    await edit("automation_rule", id, {
      actions: JSON.stringify([
        {
          kind: "notify",
          people: people.sort(),
          roles: ["Planner", "Supervisor"],
          crews: [live, old, theirs].sort(),
        },
      ]),
    });
  }
  await edit("site_crew", old, { archived_at: new Date() });
  await edit("person", left.person, {
    access_ended_at: new Date(),
    access_ended_by: h.admin,
  });
  await as(h.admin, (tx) =>
    removeRecord(tx, "site_member", moved.membership, { roles: [] }),
  );

  const order = await raise(at);
  for (const [table, id, values] of [
    ["asset", at.pump, { name: "Feed pump 2" }],
    ["location", at.line, { name: "Line 4" }],
    ["pm", pm, { title: "Grease both bearings" }],
  ] as const)
    await edit(table, id, values, planner);
  const events: string[] = [];
  for (const [i, id] of [order, at.pump, at.line, pm].entries())
    events.push(await eventOf(id, kinds[i]));
  await dispatch();
  await steps.deliver(events);
  const told = [every.person, viewer.person, inCrew.person, both.person].sort();
  assert.deepEqual(
    (await dispatch(2)).sort(),
    [...told, ...told, ...told, ...told].sort(),
  );

  const { rows } = await h.pool.query(
    `SELECT record_id, array_agg(person_id::text ORDER BY person_id::text) AS people
     FROM notification WHERE site_id = $1 GROUP BY record_id`,
    [at.site],
  );
  assert.deepEqual(
    new Map(rows.map((r) => [r.record_id, r.people])),
    new Map([order, at.pump, at.line, pm].map((id) => [id, told])),
  );

  const codes = new Map<string, string | null>();
  for (const [table, id] of [
    ["work_order", order],
    ["asset", at.pump],
    ["location", at.line],
    ["pm", pm],
  ])
    codes.set(
      id ?? "",
      (await h.pool.query(`SELECT code FROM ${table} WHERE id = $1`, [id]))
        .rows[0].code,
    );
  const seen = await inboxOf(viewer.person, at.site);
  assert.deepEqual(
    seen.map((row) => [row.code, row.title, wakeText(row).body]).sort(),
    [
      [
        codes.get(order),
        "Seal leaks",
        "Work order created · rule “On work_order_created”",
      ],
      [
        codes.get(at.pump),
        "Feed pump 2",
        "Asset changed · rule “On asset_changed”",
      ],
      [
        codes.get(at.line),
        "Line 4",
        "Location changed · rule “On location_changed”",
      ],
      [
        codes.get(pm),
        "Grease both bearings",
        "PM changed · rule “On pm_changed”",
      ],
    ].sort(),
  );
  assert.ok(seen.every((row) => row.unread && row.update_count === 1));
});

test("a location or PM removed before the notice is sent tells nobody", async () => {
  const at = await plant();
  const store = await make("location", { site_id: at.site, name: "Store" });
  const pm = await make("pm", {
    site_id: at.site,
    asset_id: at.pump,
    title: "Grease the bearings",
    work_type: "preventive",
    interval_days: 30,
    lead_days: 4,
    start_on: siteToday(new Date(), "America/Chicago"),
  });
  await dispatch();
  for (const [table, id, values] of [
    ["location", store, { name: "Store 2" }],
    ["pm", pm, { title: "Grease both bearings" }],
  ] as const) {
    const event = `${table}_changed` as const;
    await steps.addOn(
      planner,
      at.site,
      ruleTelling(tech, { name: event, event, conditions: [] }),
    );
    await edit(table, id, values, planner);
    await steps.deliver([await eventOf(id, event)]);
    await as(h.admin, (tx) => removeRecord(tx, table, id));
    assert.deepEqual(await dispatch(), [], table);
  }
  assert.equal((await noticesAt(at.site)).length, 2);
  assert.deepEqual(await inboxOf(tech, at.site), []);
});

test("two rules and Hum's own notice about one event make one row, one badge and one push, whichever is sent first", async () => {
  const at = await plant();
  await steps.addOn(planner, at.site, ruleTelling(tech, { name: "One" }));
  await steps.addOn(planner, at.site, ruleTelling(tech, { name: "Two" }));
  await dispatch();
  const assigned = () =>
    as(planner, async (tx) => {
      const id = await insertOrder(at, tx);
      await updateRecord(tx, "work_order", id, { lead_id: tech });
      await emitPlanChanges(tx, id, null);
      return id;
    });
  const wait = (kind: string, record: string, by: string) =>
    h.pool.query(
      `UPDATE hum_event SET dispatch_after = now() + $3::interval
       WHERE kind = $1 AND record_id = $2`,
      [kind, record, by],
    );
  const orders = {
    "Hum's first": async (id: string) => {
      const first = await dispatch();
      await steps.deliver([await eventOf(id)]);
      return [first, await dispatch()];
    },
    "the rules' first": async (id: string) => {
      await wait("work_assigned", id, "1 hour");
      await steps.deliver([await eventOf(id)]);
      const first = await dispatch();
      await wait("work_assigned", id, "-1 hour");
      return [first, await dispatch()];
    },
    "two servers at once": async (id: string) => {
      await steps.deliver([await eventOf(id)]);
      return [await dispatch(3)];
    },
    "the rules an hour late": async (id: string) => {
      const first = await dispatch();
      await h.pool.query(
        "UPDATE hum_event SET created_at = created_at - interval '1 hour' WHERE record_id = $1",
        [id],
      );
      await h.pool.query(
        `UPDATE notification SET first_event_at = first_event_at - interval '1 hour',
                last_event_at = last_event_at - interval '1 hour',
                pushed_at = pushed_at - interval '1 hour' WHERE record_id = $1`,
        [id],
      );
      await steps.deliver([await eventOf(id)]);
      return [first, await dispatch()];
    },
  };
  for (const [name, send] of Object.entries(orders)) {
    const id = await assigned();
    const pushed = await send(id);
    assert.deepEqual(pushed.flat(), [tech], name);
    const rows = (await inboxOf(tech, at.site)).filter(
      (row) => row.record_id === id,
    );
    assert.deepEqual(
      rows.map((row) => [row.unread, row.update_count]),
      [[true, 3]],
      name,
    );
  }
});

test("events older than 90 days go and their runs stay", async () => {
  const at = await plant();
  await steps.addOn(planner, at.site, ruleTelling(tech));
  const order = await raise(at);
  await steps.deliver([await eventOf(order)]);
  await dispatch();
  const runs = await runsAt(at.site);
  assert.equal(runs.length, 1);
  await h.pool.query(
    `UPDATE hum_event SET created_at = created_at - interval '91 days' WHERE site_id = $1`,
    [at.site],
  );
  await h.pool.query(
    `UPDATE notification SET first_event_at = first_event_at - interval '91 days',
            last_event_at = last_event_at - interval '91 days' WHERE site_id = $1`,
    [at.site],
  );
  const pruned = await pruneNotifications(h.appPool);
  assert.ok(pruned.events >= 2);
  const left = await h.pool.query("SELECT 1 FROM hum_event WHERE id = $1", [
    runs[0]?.event_id,
  ]);
  assert.equal(left.rowCount, 0);
  assert.deepEqual(await runsAt(at.site), runs);
});
