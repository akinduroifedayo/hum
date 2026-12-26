import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { type ActorTx, createRecord, updateRecord, withActor } from "@hum/db";
import type { AutomationRuleInput, RaiseWorkOrderAction } from "@hum/session";
import { raisedByRule } from "../src/automation-raised.ts";
import { createMetersService } from "../src/meters.ts";
import { insertWorkOrder } from "../src/work-orders.ts";
import { automationSteps } from "./automation-steps.ts";
import {
  noCloseOutRequired,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

/**
 * A rule that plans or raises work, edited while an event it was on for still
 * waits (#1502): the edited rule is never applied to that event. Whether the
 * event then runs the rule as it was isn't held here.
 */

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
  title: "Check the bearing",
  work_type: "corrective",
  urgency: "normal",
};
const EDITED: RaiseWorkOrderAction = {
  kind: "raise_work_order",
  title: "Edited title",
  work_type: "inspection",
  urgency: "emergency",
};

let plants = 0;
async function plant() {
  const { id: site } = await h.createSite(
    `Example Edit Plant ${++plants}`,
    [planner],
    ["Planner", "Supervisor", "Technician"],
  );
  await noCloseOutRequired(h.pool, site);
  const line = await make("location", { site_id: site, name: "Line 3" });
  const oven = await make("asset", {
    site_id: site,
    name: "Tunnel oven",
    location_id: line,
  });
  const meter = await make("meter", {
    site_id: site,
    asset_id: oven,
    name: "Bearing temperature",
    kind: "counter",
    unit: "°C",
  });
  const over = (limit: number): AutomationRuleInput["conditions"] => [
    {
      kind: "reading",
      value: { meter_id: meter, is: "over", limit, unit: "°C" },
    },
  ];
  const latest = async (record: string, kind: string) =>
    (
      await h.pool.query<{ id: string }>(
        "SELECT id FROM hum_event WHERE record_id = $1 AND kind = $2 ORDER BY created_at DESC LIMIT 1",
        [record, kind],
      )
    ).rows[0]?.id ?? assert.fail(`no ${kind}`);
  const meters = createMetersService(h.appPool);
  let seconds = 0;
  return {
    site,
    line,
    oven,
    over,
    ruleOn: (over: Partial<AutomationRuleInput>) =>
      steps.addOn(planner, site, {
        name: "Hot bearing",
        event: "asset_changed",
        conditions: [],
        actions: [RAISE],
        ...over,
      }),
    editRule: (id: string, change: Partial<AutomationRuleInput>) =>
      steps.edit(planner, site, id, change),
    /** A real change to the asset, and its event. */
    async changed(name: string) {
      await as(planner, (tx) => updateRecord(tx, "asset", oven, { name }));
      return latest(oven, "asset_changed");
    },
    /** A person's breakdown, and its event. */
    async breakdown(over: { urgency?: "normal" | "high" } = {}) {
      const { id } = await as(planner, (tx) =>
        insertWorkOrder(tx, planner, site, {
          asset_id: oven,
          location_id: line,
          title: "Belt slips",
          work_type: "breakdown",
          sub_type_id: null,
          description: null,
          estimated_hours: null,
          urgency: "normal",
          ...over,
        }),
      );
      return { id, event: await latest(id, "work_order_created") };
    },
    async read(value: number) {
      const id = randomUUID();
      const answer = await meters.record(planner, site, meter, {
        id,
        value,
        source: "typed",
        recorded_at: new Date(
          Date.now() - 3_600_000 + ++seconds * 1_000,
        ).toISOString(),
      });
      assert.ok(!("error" in answer), JSON.stringify(answer));
      return id;
    },
    async confirm(reading_id: string) {
      const answer = await meters.decide(planner, site, meter, {
        kind: "confirm",
        reading_id,
      });
      assert.ok(!("error" in answer), JSON.stringify(answer));
    },
    confirmation: (reading: string) =>
      latest(reading, "meter_reading_confirmed"),
    /** The titles, work types and urgencies of what rules raised here. */
    raised: async () =>
      (
        await h.pool.query<{ id: string; words: string }>(
          `SELECT id, title || ', ' || work_type || ', ' || urgency AS words FROM work_order
           WHERE site_id = $1 AND created_by = 'system:automation' ORDER BY code`,
          [site],
        )
      ).rows,
    version: async (id: string) =>
      (
        await h.pool.query<{ version: number }>(
          "SELECT version FROM automation_rule WHERE id = $1",
          [id],
        )
      ).rows[0]?.version ?? assert.fail(),
    versionsRun: async (id: string) =>
      (
        await h.pool.query<{ rule_version: number }>(
          "SELECT rule_version FROM automation_rule_run WHERE rule_id = $1",
          [id],
        )
      ).rows.map((run) => run.rule_version),
  };
}

const waitingFor = async (event: string) =>
  (
    await h.pool.query(
      `SELECT 1 FROM hum_event_read
       WHERE event_id = $1 AND reader = 'automation_rules' AND read_at IS NULL`,
      [event],
    )
  ).rowCount === 1;
const orderNow = async (id: string) =>
  (
    await h.pool.query<{
      crew_id: string | null;
      lead_id: string | null;
      readiness: Record<string, unknown>;
    }>("SELECT crew_id, lead_id, readiness FROM work_order WHERE id = $1", [id])
  ).rows[0] ?? assert.fail();
const wordsOf = ({ title, work_type, urgency }: RaiseWorkOrderAction) =>
  `${title}, ${work_type}, ${urgency}`;

test("a limit lowered while a reading waits doesn't raise work for that reading", async () => {
  const at = await plant();
  const id = await at.ruleOn({
    event: "meter_reading_confirmed",
    conditions: at.over(90),
  });
  const event = await at.confirmation(await at.read(85));
  await at.editRule(id, { conditions: at.over(80) });
  await steps.deliver([event]);
  assert.deepEqual(await at.raised(), []);
  assert.deepEqual(await at.versionsRun(id), []);
});

test("a condition widened while a work order waits doesn't plan it", async () => {
  const at = await plant();
  const crew = await make("site_crew", { site_id: at.site, name: "Crew A" });
  const id = await at.ruleOn({
    event: "work_order_created",
    conditions: [{ kind: "urgency", value: "high" }],
    actions: [{ kind: "fill_crew", value: crew }],
  });
  const order = await at.breakdown();
  await at.editRule(id, {
    conditions: [{ kind: "urgency", value: "normal" }],
  });
  await steps.deliver([order.event]);
  assert.equal((await orderNow(order.id)).crew_id, null);
});

test("a crew, a lead and checks edited while a work order waits aren't given to it", async () => {
  const at = await plant();
  const crewA = await make("site_crew", { site_id: at.site, name: "Crew A" });
  const crewB = await make("site_crew", { site_id: at.site, name: "Crew B" });
  const lead = await h.person("Sample Edited Lead");
  await make("site_member", {
    site_id: at.site,
    person_id: lead,
    roles: ["Technician"],
  });
  const id = await at.ruleOn({
    event: "work_order_created",
    actions: [
      { kind: "fill_lead", value: planner },
      { kind: "fill_crew", value: crewA },
      { kind: "apply_readiness", checks: ["parts_kitted"] },
    ],
  });
  const order = await at.breakdown();
  await at.editRule(id, {
    actions: [
      { kind: "fill_lead", value: lead },
      { kind: "fill_crew", value: crewB },
      { kind: "apply_readiness", checks: ["machine_available"] },
    ],
  });
  await steps.deliver([order.event]);
  const now = await orderNow(order.id);
  assert.notEqual(now.crew_id, crewB);
  assert.notEqual(now.lead_id, lead);
  assert.ok(!("machine_available" in now.readiness));
});

for (const [name, change] of [
  ["urgency", { urgency: "emergency" }],
  ["title", { title: "Edited title" }],
  ["work type", { work_type: "inspection" }],
] as const)
  test(`the ${name} of the work to raise, edited while a match waits, isn't what is raised for it`, async () => {
    const at = await plant();
    const id = await at.ruleOn({});
    const event = await at.changed("Tunnel oven 2");
    const edited = { ...RAISE, ...change };
    await at.editRule(id, { actions: [edited] });
    const now = await at.version(id);
    await steps.deliver([event]);
    assert.ok(
      !(await at.raised()).some(({ words }) => words === wordsOf(edited)),
    );
    assert.ok(!(await at.versionsRun(id)).includes(now));
  });

test("an action added while an event waits isn't taken for it", async () => {
  const at = await plant();
  const crew = await make("site_crew", { site_id: at.site, name: "Crew A" });
  const id = await at.ruleOn({
    event: "work_order_created",
    actions: [{ kind: "apply_readiness", checks: ["parts_kitted"] }],
  });
  const order = await at.breakdown();
  await at.editRule(id, {
    actions: [{ kind: "fill_crew", value: crew }, RAISE],
  });
  await steps.deliver([order.event]);
  assert.equal((await orderNow(order.id)).crew_id, null);
  assert.deepEqual(await at.raised(), []);
});

test("an edit made while a raise gives way to a busy record isn't raised when the event is tried again", async (t) => {
  t.mock.method(console, "error", () => {});
  const at = await plant();
  const id = await at.ruleOn({});
  const event = await at.changed("Tunnel oven 2");
  // Someone's write holds the asset's place, so the raise gives way.
  await as(h.admin, async (tx) => {
    await tx.client.query("SELECT 1 FROM location WHERE id = $1 FOR UPDATE", [
      at.line,
    ]);
    await steps.deliver([event]);
  });
  assert.ok(await waitingFor(event), "it is still to be read");
  assert.deepEqual(await at.raised(), []);
  await at.editRule(id, { actions: [EDITED] });
  await steps.deliver([event]);
  assert.ok(!(await waitingFor(event)));
  assert.ok(
    !(await at.raised()).some(({ words }) => words === wordsOf(EDITED)),
  );
});

test("an edit made while planning gives way to a raise that is busy isn't what the retry fills in", async (t) => {
  t.mock.method(console, "error", () => {});
  const at = await plant();
  const crewA = await make("site_crew", { site_id: at.site, name: "Crew A" });
  const crewB = await make("site_crew", { site_id: at.site, name: "Crew B" });
  const id = await at.ruleOn({
    event: "work_order_created",
    actions: [{ kind: "fill_crew", value: crewA }, RAISE],
  });
  const order = await at.breakdown();
  await as(h.admin, async (tx) => {
    await tx.client.query("SELECT 1 FROM location WHERE id = $1 FOR UPDATE", [
      at.line,
    ]);
    await steps.deliver([order.event]);
  });
  assert.ok(await waitingFor(order.event));
  assert.equal((await orderNow(order.id)).crew_id, null, "nothing was kept");
  await at.editRule(id, {
    actions: [{ kind: "fill_crew", value: crewB }, EDITED],
  });
  await steps.deliver([order.event]);
  assert.notEqual((await orderNow(order.id)).crew_id, crewB);
  assert.ok(
    !(await at.raised()).some(({ words }) => words === wordsOf(EDITED)),
  );
});

test("an edit after a held reading is confirmed isn't applied to it, whatever was edited before", async () => {
  const at = await plant();
  const id = await at.ruleOn({
    event: "meter_reading_confirmed",
    conditions: at.over(90),
  });
  await at.read(95);
  // Lower than the last one, so it waits for someone to check it.
  const flagged = await at.read(85);
  await at.editRule(id, { conditions: at.over(88) });
  await at.confirm(flagged);
  const event = await at.confirmation(flagged);
  await at.editRule(id, { conditions: at.over(80), actions: [EDITED] });
  await steps.deliver([event]);
  assert.deepEqual(await at.raised(), []);
  assert.deepEqual(await at.versionsRun(id), []);
});

test("what a raised work order and its run say of the rule is never the edit's", async () => {
  const at = await plant();
  const id = await at.ruleOn({
    event: "meter_reading_confirmed",
    conditions: at.over(90),
  });
  const event = await at.confirmation(await at.read(94));
  await at.editRule(id, { conditions: at.over(80), actions: [EDITED] });
  const edited = await at.version(id);
  await steps.deliver([event]);
  assert.ok(!(await at.versionsRun(id)).includes(edited));
  for (const order of await at.raised()) {
    assert.notEqual(order.words, wordsOf(EDITED));
    const said = await raisedByRule(h.appPool, order.id);
    assert.ok(!said?.limits.some(({ limit }) => limit === 80));
  }
});
