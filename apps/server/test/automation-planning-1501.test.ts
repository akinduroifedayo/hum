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
import type { Role } from "@hum/session";
import {
  runAutomationRules,
  type TakeAction,
} from "../src/automation-engine.ts";
import {
  type PlanningAction,
  type PlanningRule,
  planningOverlaps,
} from "../src/automation-planning.ts";
import {
  previewPlanning,
  takePlanningAction,
} from "../src/automation-planning-take.ts";
import { applyTemplate } from "../src/checklists.ts";
import {
  applyReadinessCommand,
  applyWorkOrderUpdate,
  insertWorkOrder,
} from "../src/work-orders.ts";
import { automationSteps } from "./automation-steps.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

/**
 * Planning actions through the real engine and database (#1501). The rules'
 * page can't save these actions yet, so each rule is saved telling someone,
 * and `taken` hands the engine its planning actions instead.
 */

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

const planned = new Map<string, PlanningAction[]>();
/** A rule that is on, with planning actions. */
async function ruleOn(
  name: string,
  actions: PlanningAction[],
  {
    by = planner,
    event = "work_order_created",
  }: { by?: string; event?: PlanningRule["event"] } = {},
) {
  const id = await steps.addOn(by, site, {
    name,
    event,
    conditions: [{ kind: "work_type", value: "breakdown" }],
    actions: [{ kind: "notify", people: [tech], roles: [], crews: [] }],
  });
  planned.set(id, actions);
  return id;
}
const taken: TakeAction = async (tx, run) => {
  const did = [];
  for (const action of planned.get(run.rule.id) ?? [])
    did.push(await takePlanningAction(tx, run, action));
  return did.some((one) => one !== null) ? did : null;
};
const run = async (order: string) =>
  steps.deliver([await eventOf(order)], taken);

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
      did: [
        [
          { kind: "fill_lead", value: tech },
          { kind: "fill_crew", value: crewB },
          { kind: "fill_sub_type", value: leak },
          {
            kind: "apply_readiness",
            checks: ["machine_available", "permit_or_lockout"],
          },
          { kind: "apply_checklist", value: template },
        ],
      ],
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

  // Emptied before the rule ran.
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
  await steps.deliver([await eventOf(order, "work_order_status_moved")], taken);
  const now = await orderNow(order);
  assert.deepEqual(
    [now.lead_id, now.crew_id, now.sub_type_id],
    [null, crewA, null],
  );
  assert.deepEqual(Object.keys(now.readiness), ["permit_or_lockout"]);
  assert.equal((await stepsOn(order)).length, 2);
  assert.deepEqual(
    (await didOn(order)).map((r) => r.did.length),
    [1, 0],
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

  // Started, then moved all the way back to Planned.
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

test("nothing is taken from another site, for another work type, or for someone who can't lead", async () => {
  const here = site;
  const other = (await h.createSite("Example Annex", [planner], ["Planner"]))
    .id;
  const outsider = await h.person("Sample Outsider");
  site = other;
  await member(outsider, "Technician");
  site = here;
  const crew = await make("site_crew", { site_id: other, name: "Crew C" });
  const theirs = await make("checklist_template", {
    site_id: other,
    name: "Sample other",
    steps: JSON.stringify([STEP]),
  });
  const retired = await make("checklist_template", {
    site_id: site,
    name: "Sample retired",
    steps: JSON.stringify([STEP]),
  });
  await edit("checklist_template", retired, { retired_at: new Date() });
  await ruleOn("Names what it can't use", [
    { kind: "fill_lead", value: outsider },
    { kind: "fill_lead", value: manager },
    { kind: "fill_crew", value: crew },
    { kind: "fill_sub_type", value: guarding },
    { kind: "apply_checklist", value: theirs },
    { kind: "apply_checklist", value: retired },
  ]);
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
  const rule = { site_id: other, author_id: planner };
  const did = await as("system:automation", (tx) =>
    takePlanningAction(
      tx,
      {
        rule,
        event: { record_table: "work_order", record_id: order },
      } as never,
      { kind: "fill_crew", value: crew },
    ),
  );
  assert.equal(did, null);
});

test("an author who loses the right to build during the run fills nothing", async () => {
  const author = await h.person("Sample Author");
  const membership = await member(author, "Planner");
  await ruleOn("By the author", EVERY(), { by: author });
  const order = await raise();
  await steps.deliver([await eventOf(order)], async (tx, run) => {
    await edit("site_member", membership, { roles: ["Supervisor"] }, h.admin);
    return taken(tx, run, { kind: "notify", people: [], roles: [], crews: [] });
  });
  assert.deepEqual(await gapsOf(order), NOTHING);
  assert.deepEqual(await stepsOn(order), []);
});

test("a failure partway leaves nothing, and the next try does it all once", async (t) => {
  t.mock.method(console, "error", () => {});
  await ruleOn("Fills all", EVERY());
  await ruleOn("Fails", []);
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

  await steps.deliver([event], taken);
  await steps.deliver([event], taken);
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
    reading = steps.deliver([event], taken);
    await blocked();
  });
  await reading;
  const now = await orderNow(order);
  assert.deepEqual([now.crew_id, now.lead_id], [crewA, tech]);
});

test("two servers fill each work order once", async () => {
  await ruleOn("Fills all", EVERY());
  const orders = [await raise(), await raise(), await raise()];
  await steps.deliver([], taken);
  await h.pool.query(
    `UPDATE hum_event_read SET read_at = NULL, ready_at = now()
     WHERE reader = 'automation_rules' AND event_id = ANY ($1::uuid[])`,
    [await Promise.all(orders.map((order) => eventOf(order)))],
  );
  await Promise.all([
    runAutomationRules(h.appPool, { take: taken }),
    runAutomationRules(h.appPool, { take: taken }),
  ]);
  for (const order of orders) {
    assert.equal((await orderNow(order)).crew_id, crewB);
    assert.equal((await stepsOn(order)).length, 2);
    assert.equal((await didOn(order)).length, 1);
  }
});

test("the database lets a rule add checks only: none met, none taken off, and none on cancelled work", async () => {
  const rule = await ruleOn("Sample rule", []);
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
    { event, conditions, actions: [{ kind: "fill_crew", value: crewA }] },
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
    "checklist filled",
  ]);
  assert.equal(second.get(blank)?.[1], "crew_id filled");

  await ruleOn("Ahead", ahead[0]?.actions ?? []);
  await ruleOn("Previewed", EVERY());
  const live = await raise();
  await run(live);
  const did = (await didOn(live))[1]?.did[0] as unknown[];
  assert.deepEqual(
    did.map((one) => one !== null),
    second.get(blank)?.map((one) => one === "write"),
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

test("rules that may fill the same gap for one event are named, the earlier first", () => {
  const rule = (
    name: string,
    over: Partial<PlanningRule> = {},
  ): PlanningRule => ({
    id: name,
    name,
    event: "work_order_created",
    conditions: [{ kind: "work_type", value: "breakdown" }],
    actions: [
      { kind: "fill_crew", value: "crew" },
      { kind: "apply_readiness", checks: ["parts_kitted"] },
    ],
    ...over,
  });
  const found = planningOverlaps(
    [
      rule("A"),
      rule("Other type", {
        conditions: [{ kind: "work_type", value: "safety" }],
      }),
      rule("Other event", { event: "work_order_status_moved" }),
      rule("Other gap", { actions: [{ kind: "fill_lead", value: "lead" }] }),
      rule("Any place", {
        conditions: [{ kind: "location", value: "hall" }],
        actions: [{ kind: "fill_crew", value: "crew" }],
      }),
    ],
    new Map(),
  ).map(({ target, first, second }) => [target, first.name, second.name]);
  assert.deepEqual(found, [
    ["crew_id", "A", "Any place"],
    ["crew_id", "Other type", "Any place"],
  ]);
  assert.deepEqual(
    planningOverlaps([rule("A"), rule("B")], new Map()).map((o) => o.target),
    ["crew_id", "readiness:parts_kitted"],
  );
});

test("rules for two locations overlap only when one location is, or is above, the other", () => {
  const parents = new Map([
    ["hall", null],
    ["line 3", "hall"],
    ["line 4", "hall"],
    ["cell", "line 3"],
    ["yard", null],
    ["stray", "not listed"],
    ["loop", "loop"],
  ]);
  const overlap = (...places: [string, string]) =>
    planningOverlaps(
      places.map((value) => ({
        id: value,
        name: value,
        event: "work_order_created",
        conditions: [{ kind: "location", value }],
        actions: [{ kind: "fill_crew", value: "crew" }],
      })),
      parents,
    ).length > 0;
  for (const [a, b, warns] of [
    ["line 3", "line 4", false],
    ["cell", "line 4", false],
    ["hall", "yard", false],
    ["line 3", "line 3", true],
    ["hall", "line 3", true],
    ["hall", "cell", true],
    ["unknown", "line 3", true],
    ["stray", "line 3", true],
    ["loop", "line 3", true],
  ] as const) {
    assert.equal(overlap(a, b), warns, `${a}, then ${b}`);
    assert.equal(overlap(b, a), warns, `${b}, then ${a}`);
  }
});
