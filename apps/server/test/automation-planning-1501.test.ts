import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import {
  type ActorTx,
  createRecord,
  readAuditTrail,
  removeRecord,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  AUDIT_SOURCES_HEADER,
  type AuditEntryView,
  type AutomationRuleInput,
  addDays,
  auditSources,
  isPlanningAction,
  type PlanningAction,
  type PlanningRule,
  parseAgentWithKey,
  parseRulePreview,
  type Role,
  type RuleAction,
  siteToday,
  weekStartOf,
} from "@hum/session";
import {
  runAutomationRules,
  type TakeAction,
} from "../src/automation-engine.ts";
import {
  previewPlanning,
  takePlanningAction,
} from "../src/automation-planning-take.ts";
import { applyTemplate } from "../src/checklists.ts";
import { runPmSweep } from "../src/pms.ts";
import {
  applyReadinessCommand,
  applyWorkOrderUpdate,
  insertWorkOrder,
} from "../src/work-orders.ts";
import { automationPlant } from "./automation-plant.ts";
import { automationSteps } from "./automation-steps.ts";
import {
  noCloseOutRequired,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

/** Planning actions through the rules' own service, the real engine and database (#1501). */

let h: SyncHarness;
let steps: Awaited<ReturnType<typeof automationSteps>>;
let planner: string;
let manager: string;
let tech: string;
let site: string;
let hall: string;
let crewA: string;
let crewB: string;
let leak: string;
let guarding: string;
let template: string;

const as = <T>(actor: string, fn: (tx: ActorTx) => Promise<T>) =>
  withActor(h.appPool, actor, fn);
const make = (table: string, values: Record<string, unknown>) =>
  as(h.admin, async (tx) => (await createRecord(tx, table, values)).id);
const edit = (
  table: string,
  id: string,
  values: Record<string, unknown>,
  actor = planner,
) => as(actor, (tx) => updateRecord(tx, table, id, values));
const member = (person: string, ...roles: Role[]) =>
  make("site_member", { site_id: site, person_id: person, roles });
const STEP = {
  section: "",
  kind: "pass_fail",
  title: "Belt guard is on",
  required: true,
  reading_min: null,
  reading_max: null,
  reading_unit: null,
};

before(async () => {
  h = await startSyncHarness();
  steps = await automationSteps(h.appPool, h.pool);
  planner = await h.person("Sample Planner");
  manager = await h.person("Sample Manager");
  tech = await h.person("Sample Technician");
  const organisation_id = (
    await h.pool.query("SELECT organisation_id FROM site LIMIT 1")
  ).rows[0].organisation_id;
  leak = await make("work_sub_type", {
    organisation_id,
    work_type: "breakdown",
    name: "Sample leak",
  });
  guarding = await make("work_sub_type", {
    organisation_id,
    work_type: "safety",
    name: "Sample guarding",
  });
});
after(() => h?.close());

let plants = 500;
beforeEach(async () => {
  site = (
    await h.createSite(`Example Plant ${++plants}`, [planner], ["Planner"])
  ).id;
  await member(manager, "Manager");
  await member(tech, "Technician");
  hall = await make("location", { site_id: site, name: "Hall" });
  crewA = await make("site_crew", { site_id: site, name: "Crew A" });
  crewB = await make("site_crew", { site_id: site, name: "Crew B" });
  template = await make("checklist_template", {
    site_id: site,
    name: "Sample belt check",
    steps: JSON.stringify([STEP, { ...STEP, title: "Belt runs true" }]),
  });
});

const raise = (then?: (tx: ActorTx, id: string) => Promise<unknown>) =>
  as(planner, async (tx) => {
    const { id } = await insertWorkOrder(tx, planner, site, {
      asset_id: null,
      location_id: hall,
      title: "Belt slips",
      work_type: "breakdown",
      sub_type_id: null,
      description: null,
      estimated_hours: null,
      urgency: "normal",
    });
    await then?.(tx, id);
    return id;
  });
/** What a person does through the work order's own page. */
const byHand = (
  id: string,
  changes: Parameters<typeof applyWorkOrderUpdate>[3],
) =>
  as(planner, async (tx) => {
    const done = await applyWorkOrderUpdate(tx, planner, id, changes);
    assert.ok(!("error" in done), JSON.stringify(done));
  });
const chooseByHand = (id: string, applies: boolean) =>
  as(planner, async (tx) => {
    const done = await applyReadinessCommand(tx, planner, id, {
      kind: "readiness_applies",
      check: "machine_available",
      applies,
    });
    assert.ok(!("error" in done), JSON.stringify(done));
  });
const templateByHand = (id: string) =>
  as(planner, async (tx) => {
    const done = await applyTemplate(tx, planner, id, template);
    assert.ok("steps" in done, JSON.stringify(done));
    return done.steps;
  });

const orderNow = async (id: string) =>
  (await h.pool.query("SELECT * FROM work_order WHERE id = $1", [id])).rows[0];
const stepsOn = async (id: string) =>
  (
    await h.pool.query(
      `SELECT position, title, from_template_id FROM checklist_step
       WHERE work_order_id = $1 AND deleted_at IS NULL ORDER BY position`,
      [id],
    )
  ).rows;
const eventOf = async (record: string, kind = "work_order_created") => {
  const { rows } = await h.pool.query<{ id: string }>(
    "SELECT id FROM hum_event WHERE record_id = $1 AND kind = $2 ORDER BY created_at DESC",
    [record, kind],
  );
  return rows[0]?.id ?? assert.fail(`no ${kind}`);
};
const didOn = async (record: string) =>
  (
    await h.pool.query(
      "SELECT rule_id, did FROM automation_rule_run WHERE record_id = $1 ORDER BY created_at",
      [record],
    )
  ).rows;

const TELL: RuleAction = {
  kind: "notify",
  people: [],
  roles: ["Supervisor"],
  crews: [],
};
const ruleOf = (
  name: string,
  actions: RuleAction[],
  over: Partial<AutomationRuleInput> = {},
): AutomationRuleInput => ({
  name,
  event: "work_order_created",
  conditions: [{ kind: "work_type", value: "breakdown" }],
  actions,
  ...over,
});
/** A rule that is on, by the Planner or someone else. */
const ruleOn = (
  name: string,
  actions: RuleAction[],
  {
    by = planner,
    ...over
  }: Partial<AutomationRuleInput> & { by?: string } = {},
) => steps.addOn(by, site, ruleOf(name, actions, over));
/** As the engine takes a planning action, for a test that steps in. */
const taken: TakeAction = async (tx, run, action) =>
  isPlanningAction(action) ? takePlanningAction(tx, run, action) : null;
const run = async (order: string) => steps.deliver([await eventOf(order)]);

const EVERY = (): PlanningAction[] => [
  { kind: "fill_lead", value: tech },
  { kind: "fill_crew", value: crewB },
  { kind: "fill_sub_type", value: leak },
  {
    kind: "apply_readiness",
    checks: ["machine_available", "permit_or_lockout"],
  },
  { kind: "apply_checklist", value: template },
];
const NOTHING = {
  lead_id: null,
  crew_id: null,
  sub_type_id: null,
  readiness: {},
};
const gapsOf = async (id: string) => {
  const { lead_id, crew_id, sub_type_id, readiness } = await orderNow(id);
  return { lead_id, crew_id, sub_type_id, readiness };
};

/** Waits until a connection of this database is held up by a lock. */
async function blocked() {
  for (const end = Date.now() + 5_000; Date.now() < end; ) {
    const { rows } = await h.pool.query(
      `SELECT count(*)::int AS n FROM pg_stat_activity
       WHERE datname = current_database() AND wait_event_type = 'Lock'`,
    );
    if (rows[0].n > 0) return;
  }
  assert.fail("nothing waited on a lock");
}

test("a Manager's rule fills every gap, each in the audit trail under the rule and its author", async () => {
  const rule = await ruleOn("Line 3 breakdowns", EVERY(), { by: manager });
  const order = await raise();
  const before = await orderNow(order);
  await run(order);

  const now = await orderNow(order);
  assert.deepEqual(
    [now.lead_id, now.crew_id, now.sub_type_id],
    [tech, crewB, leak],
  );
  assert.deepEqual(
    [now.status, now.priority, now.priority_overridden, now.finish_by],
    [before.status, before.priority, false, before.finish_by],
  );
  assert.deepEqual(Object.keys(now.readiness).sort(), [
    "machine_available",
    "permit_or_lockout",
  ]);
  for (const check of Object.values<Record<string, unknown>>(now.readiness)) {
    assert.equal(check.met, false);
    assert.equal(check.marked_at, null);
    assert.equal(check.applied_by_name, null, "no person picked it");
  }
  assert.deepEqual(await stepsOn(order), [
    { position: 1, title: "Belt guard is on", from_template_id: template },
    { position: 2, title: "Belt runs true", from_template_id: template },
  ]);
  assert.deepEqual(await didOn(order), [
    {
      rule_id: rule,
      did: EVERY(),
    },
  ]);

  const step = await h.pool.query(
    "SELECT id FROM checklist_step WHERE work_order_id = $1 LIMIT 1",
    [order],
  );
  const trail = [
    ...(await readAuditTrail(h.pool, "work_order", order)).slice(1),
    ...(await readAuditTrail(h.pool, "checklist_step", step.rows[0].id)),
  ];
  assert.equal(trail.length, 5);
  for (const entry of trail)
    assert.deepEqual(
      [
        entry.created_by,
        entry.source,
        entry.source_id,
        entry.source_name,
        entry.source_by_id,
        entry.source_by_role,
        entry.caused_by_rule,
      ],
      [
        "system:automation",
        "automation_rule",
        rule,
        "Line 3 breakdowns",
        manager,
        "Manager",
        rule,
      ],
    );

  // Those it put on the work are told, and nothing it did starts a rule.
  const raised = await h.pool.query(
    `SELECT kind, payload, rules_on FROM hum_event WHERE record_id = $1 AND caused_by_rule = $2
     ORDER BY payload ->> 'crew_id' NULLS FIRST`,
    [order, rule],
  );
  assert.deepEqual(raised.rows, [
    {
      kind: "work_assigned",
      payload: { person_ids: [tech], crew_id: null },
      rules_on: [],
    },
    {
      kind: "work_assigned",
      payload: { person_ids: [], crew_id: crewB },
      rules_on: [],
    },
  ]);
});

test("a rule keeps what a person set, and what a person emptied stays empty", async () => {
  await ruleOn("Fills all", EVERY());
  const set = await raise();
  await byHand(set, { lead_id: planner, crew_id: crewA, sub_type_id: leak });
  await chooseByHand(set, true);
  const [first] = await templateByHand(set);
  assert.ok(first);
  await as(planner, (tx) => removeRecord(tx, "checklist_step", first.id));
  await run(set);
  const kept = await orderNow(set);
  assert.deepEqual([kept.lead_id, kept.crew_id], [planner, crewA]);
  assert.equal(
    kept.readiness.machine_available.applied_by_name,
    "Sample Planner",
  );
  assert.equal((await stepsOn(set)).length, 1);

  const emptied = await raise();
  await byHand(emptied, { lead_id: tech, crew_id: crewA, sub_type_id: leak });
  await byHand(emptied, { lead_id: null, crew_id: null, sub_type_id: null });
  await chooseByHand(emptied, true);
  await chooseByHand(emptied, false);
  for (const { id } of await templateByHand(emptied))
    await as(planner, (tx) => removeRecord(tx, "checklist_step", id));
  await run(emptied);
  const { readiness, ...fields } = await gapsOf(emptied);
  assert.deepEqual(fields, { lead_id: null, crew_id: null, sub_type_id: null });
  assert.deepEqual(Object.keys(readiness), ["permit_or_lockout"]);
  assert.deepEqual(await stepsOn(emptied), []);
});

test("a person undoes what a rule did, and a later event doesn't put it back", async () => {
  await ruleOn("On raising", EVERY());
  await ruleOn("On planning", EVERY(), {
    event: "work_order_status_moved",
  });
  const order = await raise();
  await run(order);
  assert.equal((await orderNow(order)).crew_id, crewB);
  await byHand(order, { lead_id: null, crew_id: crewA, sub_type_id: null });
  await chooseByHand(order, false);
  await edit("work_order", order, { status: "planned" });
  await steps.deliver([await eventOf(order, "work_order_status_moved")]);
  const now = await orderNow(order);
  assert.deepEqual(
    [now.lead_id, now.crew_id, now.sub_type_id],
    [null, crewA, null],
  );
  assert.deepEqual(Object.keys(now.readiness), ["permit_or_lockout"]);
  assert.equal((await stepsOn(order)).length, 2);
  assert.deepEqual(
    (await didOn(order)).map((r) => r.did.length),
    [5, 0],
  );
});

test("work begun, on the spot or since, is left alone, and scheduled work gets only checks and a checklist", async () => {
  await ruleOn("Fills all", EVERY());
  const pump = await make("asset", {
    site_id: site,
    name: "Sample pump",
    location_id: hall,
  });
  const onTheSpot = await as(tech, async (tx) => {
    const { id } = await createRecord(tx, "work_order", {
      site_id: site,
      asset_id: pump,
      title: "Sample stop",
      work_type: "breakdown",
      status: "in_progress",
      unplanned: true,
      lead_id: tech,
      urgency: "normal",
      priority: 3,
      target_from: new Date(),
      finish_by: new Date(),
    });
    return id;
  });
  await run(onTheSpot);
  assert.deepEqual(await gapsOf(onTheSpot), { ...NOTHING, lead_id: tech });
  assert.deepEqual(await stepsOn(onTheSpot), []);

  const shift = await make("site_shift", {
    site_id: site,
    name: "Day",
    start_time: "06:00",
    end_time: "14:00",
    rotation_kind: "weekly",
    days_of_week: [1, 2, 3, 4, 5, 6, 7],
    effective_on: "2026-01-01",
  });
  const schedule = async () => {
    const id = await raise();
    await edit("work_order", id, { status: "planned" });
    await edit("work_order", id, {
      status: "scheduled",
      scheduled_day: "2026-12-07",
      scheduled_shift_id: shift,
    });
    return id;
  };
  const scheduled = await schedule();
  await run(scheduled);
  const { readiness, ...fields } = await gapsOf(scheduled);
  assert.deepEqual(fields, { lead_id: null, crew_id: null, sub_type_id: null });
  assert.equal(Object.keys(readiness).length, 2);
  assert.equal((await stepsOn(scheduled)).length, 2);

  const begun = await schedule();
  await edit("work_order", begun, { status: "in_progress" });
  await as(planner, async (tx) => {
    await tx.client.query("SELECT set_config('hum.reason', 'Sample', true)");
    await updateRecord(tx, "work_order", begun, { status: "scheduled" });
    await updateRecord(tx, "work_order", begun, { status: "planned" });
  });
  await run(begun);
  assert.equal((await orderNow(begun)).status, "planned");
  assert.deepEqual(await gapsOf(begun), NOTHING);
  assert.deepEqual(await stepsOn(begun), []);
});

test("the first rule that can fill a gap wins it, in list order", async () => {
  const first = await ruleOn("First", [{ kind: "fill_crew", value: crewA }]);
  const second = await ruleOn("Second", [
    { kind: "fill_crew", value: crewB },
    { kind: "fill_lead", value: tech },
  ]);
  const crewOf = async () => {
    const order = await raise();
    await run(order);
    const { crew_id, lead_id } = await orderNow(order);
    assert.equal(lead_id, tech);
    return crew_id;
  };
  assert.equal(await crewOf(), crewA);
  await steps.reorder(planner, site, [second, first]);
  assert.equal(await crewOf(), crewB);
  await steps.reorder(planner, site, [first, second]);
  await edit("site_crew", crewA, { archived_at: new Date() }, h.admin);
  assert.equal(await crewOf(), crewB, "one that can't fill it gives way");
});

test("what is gone since, for another work type, or someone who can't lead any more fills nothing", async () => {
  const leaver = await h.person("Sample Leaver");
  const membership = await member(leaver, "Technician");
  await ruleOn(
    "Names what it can't use",
    [
      { kind: "fill_lead", value: leaver },
      { kind: "fill_crew", value: crewA },
      { kind: "fill_sub_type", value: guarding },
      { kind: "apply_checklist", value: template },
    ],
    { conditions: [] },
  );
  await edit("site_member", membership, { roles: ["Viewer"] }, h.admin);
  await edit("site_crew", crewA, { archived_at: new Date() }, h.admin);
  await edit("checklist_template", template, { retired_at: new Date() });
  const order = await raise();
  await run(order);
  assert.deepEqual(await gapsOf(order), NOTHING);
  assert.deepEqual(await stepsOn(order), []);
  assert.deepEqual((await didOn(order))[0]?.did, []);

  await ruleOn("Lead already on it", [{ kind: "fill_lead", value: tech }]);
  const assigned = await raise();
  await byHand(assigned, { assignee_ids: [tech] });
  await run(assigned);
  assert.equal((await orderNow(assigned)).lead_id, null);

  // An event at one site never reaches a work order at another.
  const other = (await h.createSite("Example Annex", [planner], ["Planner"]))
    .id;
  const rule = { site_id: other, author_id: planner };
  const did = await as("system:automation", (tx) =>
    takePlanningAction(
      tx,
      {
        rule,
        event: { record_table: "work_order", record_id: order },
      } as never,
      { kind: "fill_crew", value: crewB },
    ),
  );
  assert.equal(did, null);
});

test("an author's lost right waits for the run under way, and the next one fills nothing", async () => {
  const author = await h.person("Sample Author");
  const membership = await member(author, "Planner");
  await ruleOn("By the author", EVERY(), { by: author });
  const [order, next] = [await raise(), await raise()];
  let losing: Promise<unknown> | undefined;
  await steps.deliver([await eventOf(order)], async (tx, run, action) => {
    if (!losing) {
      losing = edit("site_member", membership, { roles: ["Viewer"] }, h.admin);
      await blocked();
    }
    return taken(tx, run, action);
  });
  await losing;
  assert.equal((await orderNow(order)).crew_id, crewB);

  // Asked anyway, an action looks at its author again.
  const did = await as("system:automation", (tx) =>
    takePlanningAction(
      tx,
      {
        rule: { site_id: site, author_id: author },
        event: { record_table: "work_order", record_id: next },
      } as never,
      { kind: "fill_crew", value: crewB },
    ),
  );
  assert.equal(did, null);
  await run(next);
  assert.deepEqual(await gapsOf(next), NOTHING);
});

test("a failure partway leaves nothing, and the next try does it all once", async (t) => {
  t.mock.method(console, "error", () => {});
  await ruleOn("Fills all", EVERY());
  await ruleOn("Fails", [TELL]);
  const order = await raise();
  const event = await eventOf(order);
  let wrote = false;
  await steps.deliver([event], async (tx, run, action) => {
    if (run.rule.name !== "Fails") return taken(tx, run, action);
    const { rows } = await tx.client.query(
      "SELECT crew_id FROM work_order WHERE id = $1",
      [order],
    );
    wrote = rows[0].crew_id === crewB;
    throw new Error("the second rule failed");
  });
  assert.ok(wrote, "the first rule had written");
  assert.deepEqual(await gapsOf(order), NOTHING);
  assert.deepEqual(await stepsOn(order), []);
  assert.deepEqual(await didOn(order), []);
  const told =
    "SELECT 1 FROM hum_event WHERE record_id = $1 AND kind = 'work_assigned'";
  assert.equal((await h.pool.query(told, [order])).rowCount, 0);

  await steps.deliver([event]);
  await steps.deliver([event]);
  assert.equal((await orderNow(order)).crew_id, crewB);
  assert.equal((await stepsOn(order)).length, 2);
  assert.equal((await h.pool.query(told, [order])).rowCount, 2);
});

test("a person's change under way lands first and is kept", async () => {
  await ruleOn("Crew, then lead", [
    { kind: "fill_crew", value: crewB },
    { kind: "fill_lead", value: tech },
  ]);
  const order = await raise();
  const event = await eventOf(order);
  let reading: Promise<number> | undefined;
  await as(planner, async (tx) => {
    await applyWorkOrderUpdate(tx, planner, order, { crew_id: crewA });
    reading = steps.deliver([event]);
    await blocked();
  });
  await reading;
  const now = await orderNow(order);
  assert.deepEqual([now.crew_id, now.lead_id], [crewA, tech]);
});

test("two servers fill each work order once", async () => {
  await ruleOn("Fills all", EVERY());
  await ruleOn("Second", [{ kind: "fill_crew", value: crewA }]);
  const orders = [await raise(), await raise(), await raise()];
  await steps.deliver([]);
  await h.pool.query(
    `UPDATE hum_event_read SET read_at = NULL, ready_at = now()
     WHERE reader = 'automation_rules' AND event_id = ANY ($1::uuid[])`,
    [await Promise.all(orders.map((order) => eventOf(order)))],
  );
  await Promise.all([
    runAutomationRules(h.appPool),
    runAutomationRules(h.appPool),
  ]);
  for (const order of orders) {
    assert.equal((await orderNow(order)).crew_id, crewB);
    assert.equal((await stepsOn(order)).length, 2);
    assert.deepEqual(
      (await didOn(order)).map(({ did }) => did.length),
      [5, 0],
    );
  }
});

test("the database lets a rule add checks only: none met, none taken off, and none on cancelled work", async () => {
  const rule = await ruleOn("Sample rule", [TELL]);
  const order = await raise();
  await chooseByHand(order, true);
  const write = (readiness: object, id = rule) =>
    as("system:automation", async (tx) => {
      await setAuditContext(tx, {
        source: {
          kind: "automation_rule",
          id,
          name: "Sample rule",
          by: { personId: planner, role: null },
        },
      });
      return updateRecord(tx, "work_order", order, {
        readiness: JSON.stringify(readiness),
      });
    });
  const machine = { machine_available: { met: false } };
  const refused = { message: "work_order_readiness_needs_person" };
  await assert.rejects(write({}), refused);
  await assert.rejects(write({ machine_available: { met: true } }), refused);
  const more = { ...machine, parts_kitted: { met: true } };
  await assert.rejects(write(more, randomUUID()), refused);
  await write(more);
  const { readiness } = await orderNow(order);
  assert.equal(readiness.parts_kitted.met, false);
  assert.equal(readiness.machine_available.applied_by_name, "Sample Planner");

  await as(planner, async (tx) => {
    await tx.client.query("SELECT set_config('hum.reason', 'Sample', true)");
    await updateRecord(tx, "work_order", order, { status: "cancelled" });
  });
  await assert.rejects(write({ ...more, permit_or_lockout: { met: false } }), {
    message: "work_order_locked",
  });
});

test("the preview says what each action would have done then, as the engine does it, and writes nothing", async () => {
  const conditions = [{ kind: "work_type", value: "breakdown" } as const];
  const event = "work_order_created" as const;
  const ahead = [
    {
      event,
      conditions,
      actions: [{ kind: "fill_crew" as const, value: crewA }],
    },
  ] satisfies Omit<PlanningRule, "id" | "name">[];
  const rule = { event, conditions, actions: EVERY() };

  const blank = await raise();
  // Filled by hand in the same change, so it was so when the event happened.
  const filled = await raise(async (tx, id) => {
    await applyWorkOrderUpdate(tx, planner, id, { lead_id: planner });
    await applyTemplate(tx, planner, id, template);
  });
  // Filled later: the preview still judges it as it was.
  const later = await raise();
  await byHand(later, { lead_id: planner, crew_id: crewA });
  await templateByHand(later);

  const all = async () =>
    (
      await h.pool.query(
        `SELECT (SELECT max(id) FROM audit_entry) AS audit,
                (SELECT count(*) FROM hum_event) AS events,
                (SELECT last_value FROM hum_sync_seq) AS seq`,
      )
    ).rows;
  const before = await all();
  const see = async (first: typeof ahead) => {
    const seen = await previewPlanning(
      h.appPool,
      manager,
      site,
      rule,
      first,
      new Date(),
    );
    assert.ok(!("error" in seen), JSON.stringify(seen));
    return new Map(
      seen.matches.map((m) => [
        m.record_id,
        m.planning.map(({ write, kept }) =>
          write ? "write" : kept.map((k) => `${k.target} ${k.why}`).join(),
        ),
      ]),
    );
  };
  const alone = await see([]);
  const second = await see(ahead);
  assert.deepEqual(await all(), before);

  const every = ["write", "write", "write", "write", "write"];
  assert.deepEqual(alone.get(blank), every);
  assert.deepEqual(alone.get(later), every);
  assert.deepEqual(alone.get(filled), [
    "lead_id filled",
    "write",
    "write",
    "write",
    "checklist cleared",
  ]);
  assert.equal(second.get(blank)?.[1], "crew_id filled");

  await ruleOn("Ahead", ahead[0]?.actions ?? []);
  await ruleOn("Previewed", EVERY());
  const live = await raise();
  await run(live);
  assert.deepEqual(
    (await didOn(live))[1]?.did,
    EVERY().filter((_, i) => second.get(blank)?.[i] === "write"),
  );

  assert.deepEqual(
    await previewPlanning(h.appPool, tech, site, rule, [], new Date()),
    { error: "role_refused" },
  );
});

/**
 * Everything written so far becomes a restored copy's rows, and `write` then
 * gets the transaction ID `order` was made with, as a new cluster may give it.
 */
async function reusingId(order: string, write: () => Promise<unknown>) {
  const lastId = async (where: string, values: unknown[]) =>
    (
      await h.pool.query<{ xid: string }>(
        `SELECT sync_txid::text AS xid FROM audit_entry WHERE ${where} ORDER BY id DESC LIMIT 1`,
        values,
      )
    ).rows[0]?.xid as string;
  const made = await lastId("record_id = $1", [order]);
  await h.pool.query("UPDATE sync_epoch SET id = gen_random_uuid()");
  await write();
  const reused = await lastId("site_id = $1", [site]);
  assert.notEqual(reused, made);
  const loader = await h.pool.connect();
  try {
    await loader.query("BEGIN");
    await loader.query("SET LOCAL session_replication_role = replica");
    for (const table of ["audit_entry", "work_order", "checklist_step"])
      await loader.query(
        `UPDATE ${table} SET sync_txid = $2::xid8 WHERE sync_txid = $1::xid8`,
        [reused, made],
      );
    await loader.query("COMMIT");
  } finally {
    loader.release();
  }
}

test("after a restore, a later change that reuses the event's transaction ID isn't the event's own", async () => {
  const [changed, listed] = [await raise(), await raise()];
  await reusingId(changed, () => byHand(changed, { crew_id: crewA }));
  await reusingId(listed, () => templateByHand(listed));
  const seen = await previewPlanning(
    h.appPool,
    manager,
    site,
    {
      event: "work_order_created",
      conditions: [],
      actions: [
        { kind: "fill_crew", value: crewB },
        { kind: "apply_checklist", value: template },
      ],
    },
    [],
    new Date(),
  );
  assert.ok(!("error" in seen), JSON.stringify(seen));
  const keptOn = (order: string) =>
    seen.matches
      .filter((match) => match.record_id === order)
      .map((match) => match.planning.map(({ kept }) => kept));
  assert.deepEqual(
    { changed: keptOn(changed), listed: keptOn(listed) },
    { changed: [[[], []]], listed: [[[], []]] },
  );
});

test("a person's change that waits for the run lands after it and is kept", async () => {
  await ruleOn("Fills all", EVERY());
  const order = await raise();
  let byThem: Promise<void> | undefined;
  await steps.deliver([await eventOf(order)], async (tx, run, action) => {
    const did = await taken(tx, run, action);
    if (!byThem) {
      byThem = byHand(order, { lead_id: null, crew_id: crewA });
      await blocked();
    }
    return did;
  });
  await byThem;
  const now = await orderNow(order);
  assert.deepEqual(
    [now.lead_id, now.crew_id, now.sub_type_id],
    [null, crewA, leak],
  );
  await run(order);
  assert.equal((await orderNow(order)).lead_id, null);
});

test("the run that is one too many in an hour writes nothing, and no event a rule caused starts one", async () => {
  const rule = await ruleOn("Busy", EVERY());
  const orders = [];
  for (let i = 0; i < 101; i++) orders.push(await raise());
  await steps.deliver(await Promise.all(orders.map((id) => eventOf(id))));
  const last = orders.at(-1) ?? "";
  assert.equal((await orderNow(orders[99] ?? "")).crew_id, crewB);
  assert.deepEqual(await gapsOf(last), NOTHING);
  assert.deepEqual(await stepsOn(last), []);
  assert.deepEqual((await didOn(last))[0]?.did, []);
  const { state } =
    (await steps.rules(planner, site)).find((r) => r.id === rule) ?? {};
  assert.equal(state?.kind, "paused_by_hum");

  await h.pool.query(
    "UPDATE hum_event_read SET ready_at = now() WHERE reader = 'automation_rules' AND read_at IS NULL",
  );
  await runAutomationRules(h.appPool);
  const { rows } = await h.pool.query(
    "SELECT count(*)::int AS n FROM automation_rule_run WHERE rule_id = $1",
    [rule],
  );
  assert.equal(rows[0].n, 101);
});

/** Records a result on the order's first step. */
const record = (order: string) =>
  as(tech, async (tx) => {
    await tx.client.query(
      `INSERT INTO checklist_result (site_id, work_order_id, step_id, outcome, recorded_at)
       SELECT site_id, work_order_id, id, 'pass', now() FROM checklist_step
       WHERE work_order_id = $1 AND deleted_at IS NULL ORDER BY position LIMIT 1`,
      [order],
    );
  });

test("a rule adds its checklist after the PM's steps, until a result or a person's own change", async () => {
  await noCloseOutRequired(h.appPool, site);
  const { token } = await h.signIn(planner);
  const api = async (method: string, path: string, body: unknown) => {
    const res = await h.app.request(`http://hum.test${path}`, {
      method,
      headers: { ...h.bearer(token), "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const answer = (await res.json()) as {
      pm: { id: string; version: number };
      version: { number: number };
    };
    assert.ok(res.ok, JSON.stringify(answer));
    return answer;
  };
  const pms = `/api/sites/${site}/pms`;
  /** A PM's work order with two steps of its own, as the sweep makes it. */
  const fromPm = async () => {
    const asset_id = await make("asset", {
      site_id: site,
      location_id: hall,
      name: "Sample pump",
    });
    const { pm } = await api("POST", pms, {
      asset_id,
      title: "Inspect seals",
      interval_days: 30,
      start_on: addDays(siteToday(new Date(), "Europe/Berlin"), -28),
      lead_days: 4,
      checklist: [STEP, { ...STEP, title: "Seal is dry" }],
    });
    await runPmSweep(h.appPool, new Date());
    const { rows } = await h.pool.query<{ id: string }>(
      "SELECT id FROM work_order WHERE pm_id = $1",
      [pm.id],
    );
    return { pm, order: rows[0]?.id ?? assert.fail("no work order") };
  };
  await ruleOn("PM work", [{ kind: "apply_checklist", value: template }], {
    conditions: [],
  });
  await ruleOn("Second", [{ kind: "apply_checklist", value: template }], {
    conditions: [],
  });
  const added = async (order: string) =>
    (await stepsOn(order)).filter((s) => s.from_template_id === template);

  const { order: plain } = await fromPm();
  await run(plain);
  assert.deepEqual(
    (await stepsOn(plain)).map((s) => [s.position, s.from_template_id]),
    [
      [1, null],
      [2, null],
      [3, template],
      [4, template],
    ],
    "after the PM's two steps, and only once",
  );

  // A person applies the PM's new version, which isn't a choice of steps.
  const { pm, order: moved } = await fromPm();
  const { version } = await api("PATCH", `${pms}/${pm.id}`, {
    version: pm.version,
    checklist: [{ ...STEP, title: "Seal is new" }],
  });
  await api("POST", `${pms}/${pm.id}/apply`, {
    pm_version: version.number,
    work_order_id: moved,
  });
  await run(moved);
  assert.deepEqual(
    (await stepsOn(moved)).map((s) => s.title),
    ["Seal is new", "Belt guard is on", "Belt runs true"],
  );

  const { order: recorded } = await fromPm();
  await record(recorded);
  const { order: cleared } = await fromPm();
  await record(cleared);
  // Hum keeps every result. One gone from the table still shows in the trail.
  const loader = await h.pool.connect();
  try {
    await loader.query("BEGIN");
    await loader.query("SET LOCAL session_replication_role = replica");
    const gone = await loader.query(
      "DELETE FROM checklist_result WHERE work_order_id = $1",
      [cleared],
    );
    assert.equal(gone.rowCount, 1);
    await loader.query("COMMIT");
  } finally {
    loader.release();
  }
  const firstStep = async (order: string) =>
    (
      await h.pool.query<{ id: string }>(
        `SELECT id FROM checklist_step WHERE work_order_id = $1 AND deleted_at IS NULL
         ORDER BY position LIMIT 1`,
        [order],
      )
    ).rows[0]?.id ?? assert.fail("no step");
  const { order: removed } = await fromPm();
  const off = await firstStep(removed);
  await as(planner, (tx) => removeRecord(tx, "checklist_step", off));
  const { order: edited } = await fromPm();
  await edit("checklist_step", await firstStep(edited), { title: "Seal" });
  const { order: grown } = await fromPm();
  await as(planner, (tx) =>
    createRecord(tx, "checklist_step", {
      ...STEP,
      site_id: site,
      work_order_id: grown,
      position: 3,
    }),
  );
  for (const [why, order] of Object.entries({
    recorded,
    cleared,
    removed,
    edited,
    grown,
  })) {
    await run(order);
    assert.deepEqual(await added(order), [], why);
  }

  // Steps a rule added, then taken off by a person, don't come back.
  for (const { id } of (
    await h.pool.query<{ id: string }>(
      "SELECT id FROM checklist_step WHERE work_order_id = $1 AND from_template_id = $2",
      [plain, template],
    )
  ).rows)
    await as(planner, (tx) => removeRecord(tx, "checklist_step", id));
  await ruleOn(
    "When it moves",
    [{ kind: "apply_checklist", value: template }],
    { event: "work_order_status_moved", conditions: [] },
  );
  await edit("work_order", plain, { status: "planned" });
  await steps.deliver([await eventOf(plain, "work_order_status_moved")]);
  assert.deepEqual(await added(plain), []);
});

test("a choice a phone sends late stands over what a rule filled, and a clash between people is still one", async () => {
  await ruleOn("Fills all", EVERY());
  const device = await h.signIn(planner);
  const {
    rows: [install],
  } = await h.pool.query<{ id: string }>("SELECT id FROM sync_epoch");
  const send = (id: string, fields: Record<string, string | null>) =>
    h.sync.push(
      { person_id: planner, device_id: device.device_id, client: "phone" },
      [
        {
          change_id: randomUUID(),
          site_id: site,
          table: "work_order",
          record_id: id,
          op: "update",
          fields,
          base: {},
          made_at: new Date(Date.now() - 3_600_000).toISOString(),
          made_offline: true,
          queued_install: install?.id,
        },
      ],
    );
  const order = await raise();
  await run(order);
  const [receipt] = await send(order, {
    lead_id: null,
    crew_id: crewA,
    sub_type_id: null,
  });
  assert.equal(receipt?.outcome, "applied", JSON.stringify(receipt));
  const now = await orderNow(order);
  assert.deepEqual(
    [now.lead_id, now.crew_id, now.sub_type_id],
    [null, crewA, null],
  );
  await run(order);
  assert.equal((await orderNow(order)).lead_id, null);

  // Someone else changed what the rule filled, before the phone sent this.
  const between = await raise();
  await run(between);
  await edit("work_order", between, { crew_id: null }, h.admin);
  const [clash] = await send(between, { crew_id: crewA });
  assert.equal(clash?.outcome, "conflict");
  assert.equal((await orderNow(between)).crew_id, null);
});

test("after a restore a rule switched on again leaves a person's own choices alone", async () => {
  const rule = await ruleOn("Fills all", EVERY(), {
    event: "work_order_status_moved",
  });
  const order = await raise();
  await byHand(order, { lead_id: tech, crew_id: crewA, sub_type_id: leak });
  await byHand(order, { lead_id: null, crew_id: null, sub_type_id: null });
  await chooseByHand(order, true);
  await chooseByHand(order, false);
  for (const { id } of await templateByHand(order))
    await as(planner, (tx) => removeRecord(tx, "checklist_step", id));
  // The first change after the restore reuses the ID of the one that raised it.
  await reusingId(order, () => byHand(order, { title: "Belt slips again" }));
  assert.equal(
    (await steps.rules(planner, site)).find((r) => r.id === rule)?.state.kind,
    "restored",
  );
  await steps.switchOn(h.admin, site, rule);
  await edit("work_order", order, { status: "planned" });
  await steps.deliver([await eventOf(order, "work_order_status_moved")]);
  const { readiness, ...fields } = await gapsOf(order);
  assert.deepEqual(fields, { lead_id: null, crew_id: null, sub_type_id: null });
  assert.deepEqual(Object.keys(readiness), ["permit_or_lockout"]);
  assert.deepEqual(await stepsOn(order), []);
});

test("the author's right is looked at when the rule runs: a Planner's, Manager's or Admin's, and nobody else's", async () => {
  const crew: PlanningAction[] = [{ kind: "fill_crew", value: crewB }];
  const fills = async () => {
    const order = await raise();
    await run(order);
    return (await orderNow(order)).crew_id === crewB;
  };
  const off = (rule: string) =>
    as(h.admin, (tx) => removeRecord(tx, "automation_rule", rule));
  for (const role of ["Planner", "Manager"] as const) {
    const author = await h.person(`Sample ${role} author`);
    const membership = await member(author, role);
    const rule = await ruleOn(role, crew, { by: author });
    assert.ok(await fills(), role);
    const late = await raise();
    await edit("site_member", membership, { roles: ["Supervisor"] }, h.admin);
    await run(late);
    assert.equal((await orderNow(late)).crew_id, null, `${role}, then none`);
    await edit("site_member", membership, { roles: [role] }, h.admin);
    await edit(
      "person",
      author,
      { access_ended_at: new Date(), access_ended_by: h.admin },
      h.admin,
    );
    assert.equal(await fills(), false, `${role}, access ended`);
    await off(rule);
  }
  const byAdmin = await ruleOn("Admin", crew, { by: h.admin });
  assert.ok(await fills(), "Admin");

  const { token } = await h.signIn(h.admin);
  const made = await h.app.request("http://hum.test/api/agents", {
    method: "POST",
    headers: { ...h.bearer(token), "content-type": "application/json" },
    body: JSON.stringify({
      kind: "agent",
      name: "Sample agent",
      acts_for_id: null,
      sites: [{ site_id: site, roles: ["Planner"] }],
      company_role: null,
    }),
  });
  const agent = parseAgentWithKey(await made.json()).agent.id;
  assert.deepEqual(
    await steps.service.add(agent, site, {
      id: randomUUID(),
      ...ruleOf("By an agent", crew),
    }),
    { error: "role_refused" },
  );
  await edit("automation_rule", byAdmin, { author_id: agent }, h.admin);
  assert.equal(await fills(), false, "an outside agent");

  // A rule is a Manager's only way: the work order itself still refuses them.
  const order = await raise();
  const byManager = await as(manager, (tx) =>
    applyWorkOrderUpdate(tx, manager, order, { crew_id: crewB }),
  );
  assert.ok("error" in byManager);
});

test("saving refuses what another site has, what can't be used, and a sub-type of another work type", async () => {
  const other = (await h.createSite("Example Annex", [planner], ["Planner"]))
    .id;
  const here = site;
  const outsider = await h.person("Sample Outsider");
  site = other;
  await member(outsider, "Technician");
  site = here;
  const theirs = {
    crew: await make("site_crew", { site_id: other, name: "Crew C" }),
    template: await make("checklist_template", {
      site_id: other,
      name: "Sample other",
      steps: JSON.stringify([STEP]),
    }),
  };
  const retired = await make("checklist_template", {
    site_id: site,
    name: "Sample retired",
    steps: JSON.stringify([STEP]),
  });
  await edit("checklist_template", retired, { retired_at: new Date() });
  const refused = { error: "invalid", field: "actions" };
  const save = (actions: unknown[], over: Partial<AutomationRuleInput> = {}) =>
    steps.service.add(planner, site, {
      id: randomUUID(),
      ...ruleOf("Sample", [], over),
      actions,
    });
  for (const action of [
    { kind: "fill_lead", value: outsider },
    { kind: "fill_lead", value: manager },
    { kind: "fill_crew", value: theirs.crew },
    { kind: "fill_sub_type", value: guarding },
    { kind: "apply_checklist", value: theirs.template },
    { kind: "apply_checklist", value: retired },
  ])
    assert.deepEqual(await save([action]), refused, JSON.stringify(action));
  assert.deepEqual(
    await save([{ kind: "fill_crew", value: crewB }], {
      event: "asset_created",
      conditions: [],
    }),
    refused,
  );
  const id = await steps.add(
    planner,
    site,
    ruleOf("Any type", [{ kind: "fill_sub_type", value: guarding }], {
      conditions: [],
    }),
  );
  await assert.rejects(
    steps.edit(planner, site, id, {
      conditions: [{ kind: "work_type", value: "breakdown" }],
    }),
    /"field":"actions"/,
  );
  await steps.edit(planner, site, id, {
    conditions: [{ kind: "work_type", value: "safety" }],
  });

  const list = await steps.service.list(planner, site);
  assert.ok("choices" in list && list.choices);
  const ids = (kind: "lead" | "checklist_template") =>
    list.choices?.[kind].map((c) => c.id);
  assert.deepEqual(
    ids("lead")?.toSorted(),
    [planner, tech].toSorted(),
    "who may lead here, and no Manager",
  );
  assert.deepEqual(ids("checklist_template"), [template]);
  const line = await make("location", {
    site_id: site,
    name: "Line 3",
    parent_id: hall,
  });
  const again = await steps.service.list(planner, site);
  assert.ok("choices" in again && again.choices);
  assert.equal(
    again.choices.location.find((c) => c.id === line)?.parent_id,
    hall,
  );
});

test("a preview shows what the rules above left to fill, and switching on needs one of the actions as they are", async () => {
  const order = await raise();
  const above = await ruleOn("Above", [{ kind: "fill_crew", value: crewA }]);
  const rule = ruleOf("Below", EVERY());
  const id = await steps.add(planner, site, rule);
  const preview = async (body: unknown, by = planner) => {
    const got = await steps.service.preview(by, site, body);
    assert.ok(!("error" in got), JSON.stringify(got));
    return parseRulePreview(JSON.parse(JSON.stringify(got)));
  };
  const crewIn = async (body: unknown) =>
    (await preview(body)).matches
      .find((m) => m.record_id === order)
      ?.planning.some((a) => a.kind === "fill_crew");
  assert.equal(await crewIn({ id, ...rule }), false, "rule 1 fills the crew");
  assert.equal(await crewIn(rule), false, "a new rule goes last");
  await steps.reorder(planner, site, [id, above]);
  assert.equal(await crewIn({ id, ...rule }), true);
  assert.deepEqual(
    await preview(ruleOf("None yet", [])).then((p) => p.matches[0]?.planning),
    [],
  );

  const { key } = await preview({ id, ...rule });
  const on = async (preview_key: string) => {
    const now = (await steps.rules(planner, site)).find((r) => r.id === id);
    const got = await steps.service.switchOn(planner, site, id, {
      version: now?.version,
      preview_key,
    });
    return "error" in got ? got.error : "on";
  };
  await steps.edit(planner, site, id, {
    actions: [{ kind: "fill_crew", value: crewB }],
  });
  assert.equal(await on(key), "preview_needed");
  await steps.edit(planner, site, id, { actions: EVERY() });
  await steps.reorder(planner, site, [above, id]);
  assert.equal(await on(key), "on", "a move keeps the preview");

  // Switched on before the key covered the actions.
  await edit("automation_rule", id, { previewed: "an older key" }, h.admin);
  const live = await raise();
  await run(live);
  assert.equal((await orderNow(live)).lead_id, tech, "it still runs");
  await steps.pause(planner, site, id);
  const paused = (await steps.rules(planner, site)).find((r) => r.id === id);
  assert.deepEqual(
    [paused?.state.kind, paused?.needs_preview],
    ["paused", true],
  );
});

test("a rule's change in a locked week is under the rule's name", async () => {
  await ruleOn("Line 3 breakdowns", [{ kind: "fill_crew", value: crewB }]);
  const today = siteToday(new Date(), "Europe/Berlin");
  const shift = await make("site_shift", {
    site_id: site,
    name: "Every day",
    start_time: "06:00",
    end_time: "14:00",
    rotation_kind: "weekly",
    days_of_week: [1, 2, 3, 4, 5, 6, 7],
    effective_on: "2000-01-01",
  });
  const day = addDays(weekStartOf(today), 6);
  const order = await raise((tx, id) =>
    updateRecord(tx, "work_order", id, {
      scheduled_day: day,
      scheduled_shift_id: shift,
    }),
  );
  const { token } = await h.signIn(planner);
  const locked = await h.app.request(
    `http://hum.test/api/sites/${site}/weeks/${weekStartOf(today)}/lock`,
    {
      method: "POST",
      headers: { ...h.bearer(token), "content-type": "application/json" },
      body: "{}",
    },
  );
  assert.equal(locked.status, 200);
  await run(order);
  await byHand(order, { crew_id: crewA });
  const { rows } = await h.pool.query(
    `SELECT to_crew_id, actor_name, created_by FROM planner_week_change
     WHERE work_order_id = $1 ORDER BY sync_seq`,
    [order],
  );
  assert.deepEqual(rows, [
    {
      to_crew_id: crewB,
      actor_name: "Line 3 breakdowns",
      created_by: "system:automation",
    },
    { to_crew_id: crewA, actor_name: "Sample Planner", created_by: planner },
  ]);
});

test("the record says what each action did and by which rule, to everyone who may read its activity", async () => {
  await ruleOn("Line 3 breakdowns", EVERY());
  const order = await raise();
  await run(order);
  const viewer = await h.person("Sample Viewer");
  await member(viewer, "Viewer");
  const requester = await h.person("Sample Requester");
  await member(requester, "Requester");
  const read = async (person: string) => {
    const { token } = await h.signIn(person);
    const res = await h.app.request(
      `http://hum.test/api/sites/${site}/audit?table=work_order&record=${order}`,
      {
        headers: {
          ...h.bearer(token),
          [AUDIT_SOURCES_HEADER]: auditSources.join(","),
        },
      },
    );
    return { status: res.status, body: await res.json() };
  };
  const seen = await read(viewer);
  assert.equal(seen.status, 200, JSON.stringify(seen.body));
  const { entries } = seen.body as { entries: AuditEntryView[] };
  assert.deepEqual(
    entries
      .filter((entry) => entry.source === "Automation rule")
      .map((entry) => [entry.action, entry.actorName])
      .reverse(),
    [
      "Sample Technician assigned as lead by rule “Line 3 breakdowns”",
      "Crew B assigned by rule “Line 3 breakdowns”",
      "Sub-type Sample leak set by rule “Line 3 breakdowns”",
      "Readiness checks chosen by rule “Line 3 breakdowns”: Machine available, Permit or lockout",
      "Checklist step added from Sample belt check by rule “Line 3 breakdowns”",
      "Checklist step added from Sample belt check by rule “Line 3 breakdowns”",
    ].map((action) => [action, "Line 3 breakdowns"]),
  );
  assert.notEqual((await read(requester)).status, 200);
});

test("what a rule filled is said once on the record, and listed under what the rule did", async () => {
  const at = await automationPlant(h, "Example Filler");
  const crew = await at.make("site_crew", {
    site_id: at.site,
    name: "Crew C",
    member_ids: JSON.stringify([at.tech]),
  });
  const fills: RuleAction = { kind: "fill_crew", value: crew };
  const tells: RuleAction = {
    kind: "notify",
    people: [at.tech],
    roles: [],
    crews: [],
  };
  const quiet = await at.addOn(
    at.planner,
    at.site,
    at.rule({ name: "Fills", actions: [fills] }),
  );
  const loud = await at.addOn(
    at.planner,
    at.site,
    at.rule({
      name: "Fills and tells",
      actions: [{ kind: "apply_readiness", checks: ["parts_kitted"] }, tells],
    }),
  );
  const order = await at.raise();
  await at.run([order]);
  const { entries } = await at.read(
    at.planner,
    `/api/sites/${at.site}/audit?table=work_order&record=${order}`,
  );
  assert.deepEqual(
    (entries as AuditEntryView[])
      .filter((entry) => entry.source === "Automation rule")
      .map((entry) => [entry.action, entry.ruleId])
      .sort(),
    [
      ["Crew C assigned by rule “Fills”", quiet],
      ["Notice raised by rule “Fills and tells”", loud],
      ["Readiness checks chosen by rule “Fills and tells”: Parts kitted", loud],
    ],
  );
  const did = async (rule: string) => {
    const page = await at.service.runs(at.planner, at.site, rule, null);
    assert.ok("runs" in page);
    return page.runs.map((run) => [run.record_id, run.did]);
  };
  assert.deepEqual(await did(quiet), [[order, "Crew filled in"]]);
  assert.deepEqual(await did(loud), [
    [order, "Readiness checks chosen, Notice raised"],
  ]);
  const manager = (await at.member("Mona Filler", "Manager")).person;
  const history = await at.read(
    manager,
    `/api/sites/${at.site}/audit?record=${loud}`,
  );
  assert.equal(
    (history.entries as AuditEntryView[])
      .at(-1)
      ?.fields.find((f) => f.name === "Then")?.after,
    "Choose readiness checks: Parts kitted · Tell Terry Sample",
  );
});
