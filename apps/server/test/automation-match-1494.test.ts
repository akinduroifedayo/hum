import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import {
  type ActorTx,
  createRecord,
  type NamedSource,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  addDays,
  parseAgentWithKey,
  type Role,
  type RuleCondition,
  type RuleEventKind,
  siteToday,
  type Urgency,
  type WorkType,
  wallInstant,
} from "@hum/session";
import {
  factsSince,
  matchesRule,
  previewRule,
  type RuleFacts,
} from "../src/automation-match.ts";
import { asSystem } from "../src/close-out.ts";
import { runPmSweep } from "../src/pms.ts";
import { applyPriorityChange, insertWorkOrder } from "../src/work-orders.ts";
import {
  callHeaders,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

const ZONE = "America/Chicago";
const DAY = 86_400_000;
const HIGH = { safety: 5, production: 3, quality: 2, repairCost: 2 };
const LOW = { safety: 1, production: 1, quality: 1, repairCost: 1 };

let h: SyncHarness;
let planner: string;
let pumpType: string;
let fanType: string;

before(async () => {
  h = await startSyncHarness();
  planner = await h.person("Sample Planner");
  const types = await h.pool.query<{ id: string; name: string }>(
    "SELECT id, name FROM asset_type WHERE name IN ('Pump', 'Fan or blower')",
  );
  const type = (name: string) => {
    const found = types.rows.find((t) => t.name === name);
    assert.ok(found, name);
    return found.id;
  };
  pumpType = type("Pump");
  fanType = type("Fan or blower");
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

async function plant(name: string) {
  const site = (await h.createSite(name, [planner], ["Planner"], ZONE)).id;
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
    asset_type_id: pumpType,
  });
  await edit("asset", pump, { criticality: HIGH });
  return { site, hall, line, pump };
}

interface Order {
  site: string;
  pump?: string;
  line: string;
  title?: string;
  work_type?: WorkType;
  urgency?: Urgency;
}
const insertOrder = async (tx: ActorTx, order: Order) =>
  (
    await insertWorkOrder(tx, tx.actor, order.site, {
      asset_id: order.pump ?? null,
      location_id: order.line,
      title: order.title ?? "Seal leaks",
      work_type: order.work_type ?? "breakdown",
      sub_type_id: null,
      description: null,
      estimated_hours: null,
      urgency: order.urgency ?? "normal",
    })
  ).id;
const raise = (order: Order, actor = planner) =>
  as(actor, (tx) => insertOrder(tx, order));

async function preview(
  site: string,
  event: RuleEventKind,
  conditions: RuleCondition[] = [],
  { by = planner, now = new Date() } = {},
) {
  const answer = await previewRule(
    h.appPool,
    by,
    site,
    { event, conditions },
    now,
  );
  assert.ok(!("error" in answer), JSON.stringify(answer));
  return answer;
}
const matched = async (...asked: Parameters<typeof preview>) =>
  (await preview(...asked)).matches.map((m) => m.record_id);

test("every condition must match, one false settles it, and an unknown detail never counts as a match", () => {
  const facts: RuleFacts = {
    record: { work_type: "breakdown", crew_id: null, title: "Pump P-3 leaks" },
    asset: null,
    places: ["line"],
  };
  const breakdown: RuleCondition = { kind: "work_type", value: "breakdown" };
  const safety: RuleCondition = { kind: "work_type", value: "safety" };
  const unknown: RuleCondition = { kind: "urgency", value: "high" };
  const words = (value: string): RuleCondition => ({
    kind: "title_words",
    value,
  });
  const cases: [RuleCondition[], boolean | null][] = [
    [[], true],
    [[breakdown], true],
    [[breakdown, words("leaks")], true],
    [[breakdown, safety], false],
    [[breakdown, unknown], null],
    [[unknown, safety], false],
    [[{ kind: "crew", value: "crew" }], false],
    [[{ kind: "asset", value: "pump" }], null],
    [[{ kind: "criticality", value: "A" }], null],
    [[{ kind: "location", value: "line" }], true],
    [[{ kind: "location", value: "hall" }], false],
    [[words("LEAKS p-3")], true],
    [[words("leak")], false],
    [[words("P-30")], false],
    [[words(" - ")], false],
  ];
  for (const [conditions, answer] of cases)
    assert.equal(
      matchesRule(conditions, facts),
      answer,
      JSON.stringify(conditions),
    );
});

test("each condition reads the record as it was at the event, whatever changed since", async () => {
  const { site, hall, line, pump } = await plant("Example Plant 10");
  const subType = await make("work_sub_type", {
    organisation_id: (
      await h.pool.query("SELECT organisation_id FROM site WHERE id = $1", [
        site,
      ])
    ).rows[0].organisation_id,
    work_type: "breakdown",
    name: "Leak",
  });
  const shift = await make("site_shift", {
    site_id: site,
    name: "Early",
    start_time: "06:00",
    end_time: "14:00",
    rotation_kind: "weekly",
    days_of_week: [1, 2, 3, 4, 5, 6, 7],
    effective_on: "2000-01-01",
  });
  const [crew, otherCrew] = [
    await make("site_crew", { site_id: site, name: "Crew A" }),
    await make("site_crew", { site_id: site, name: "Crew B" }),
  ];
  const elsewhere = await make("location", { site_id: site, name: "Yard" });
  const order = await as(planner, async (tx) => {
    const id = await insertOrder(tx, { site, line, pump, urgency: "high" });
    await updateRecord(tx, "work_order", id, {
      sub_type_id: subType,
      crew_id: crew,
      scheduled_day: siteToday(new Date(), ZONE),
      scheduled_shift_id: shift,
    });
    return id;
  });
  const { priority } = (
    await h.pool.query("SELECT priority FROM work_order WHERE id = $1", [order])
  ).rows[0];

  const right: RuleCondition[] = [
    { kind: "work_type", value: "breakdown" },
    { kind: "sub_type", value: subType },
    { kind: "priority", value: priority },
    { kind: "urgency", value: "high" },
    { kind: "asset", value: pump },
    { kind: "asset_type", value: pumpType },
    { kind: "location", value: line },
    { kind: "location", value: hall },
    { kind: "criticality", value: "A" },
    { kind: "crew", value: crew },
    { kind: "shift", value: shift },
    { kind: "raised_by", value: planner },
    { kind: "title_words", value: "leaks seal" },
  ];
  const later: RuleCondition[] = [
    { kind: "work_type", value: "safety" },
    { kind: "sub_type", value: randomUUID() },
    { kind: "priority", value: priority === 4 ? 3 : 4 },
    { kind: "urgency", value: "low" },
    { kind: "asset", value: randomUUID() },
    { kind: "asset_type", value: fanType },
    { kind: "location", value: elsewhere },
    { kind: "criticality", value: "D" },
    { kind: "crew", value: otherCrew },
    { kind: "shift", value: randomUUID() },
    { kind: "raised_by", value: h.admin },
    { kind: "title_words", value: "guard" },
  ];
  const check = async (when: string) => {
    assert.deepEqual(
      await matched(site, "work_order_created", right),
      [order],
      when,
    );
    for (const one of right)
      assert.deepEqual(
        await matched(site, "work_order_created", [one]),
        [order],
        `${when}: ${one.kind}`,
      );
    for (const one of later) {
      const answer = await preview(site, "work_order_created", [...right, one]);
      assert.deepEqual(
        [answer.matches, answer.unknown],
        [[], 0],
        `${when}: ${one.kind}`,
      );
    }
  };
  await check("at once");

  await edit("work_order", order, {
    title: "Fit the guard",
    work_type: "safety",
    sub_type_id: null,
    crew_id: otherCrew,
    scheduled_day: null,
    scheduled_shift_id: null,
  });
  await as(planner, async (tx) => {
    const changed = await applyPriorityChange(tx, planner, order, {
      kind: "priority",
      from: priority,
      to: priority === 4 ? 3 : 4,
      reason: "Can wait",
    });
    assert.ok(!("error" in changed), JSON.stringify(changed));
  });
  await edit("asset", pump, {
    asset_type_id: fanType,
    criticality: LOW,
    location_id: elsewhere,
  });
  await edit("location", line, { parent_id: elsewhere });
  await check("after every detail changed");

  const [example] = (await preview(site, "work_order_created", right)).matches;
  const created = await h.pool.query(
    "SELECT id, created_at FROM hum_event WHERE record_id = $1 AND kind = 'work_order_created'",
    [order],
  );
  const { code } = (
    await h.pool.query("SELECT code FROM work_order WHERE id = $1", [order])
  ).rows[0];
  assert.deepEqual(example, {
    event_id: created.rows[0].id,
    record_table: "work_order",
    record_id: order,
    code,
    title: "Seal leaks",
    at: created.rows[0].created_at.toISOString(),
    planning: [],
  });
});

test("an asset re-scored and a line moved between two work orders split them, in either order", async () => {
  const { site, hall, line, pump } = await plant("Example Plant 11");
  const annex = await make("location", { site_id: site, name: "Annex" });
  const first = await raise({ site, line, pump });
  await edit("asset", pump, { criticality: LOW });
  await edit("location", line, { parent_id: annex });
  const second = await raise({ site, line, pump });
  const on = (level: "A" | "D", place: string) =>
    matched(site, "work_order_created", [
      { kind: "criticality", value: level },
      { kind: "location", value: place },
    ]);
  assert.deepEqual(await on("A", hall), [first]);
  assert.deepEqual(await on("D", annex), [second]);
  assert.deepEqual(await on("A", annex), []);
  assert.deepEqual(await on("D", hall), []);
});

test("work on an asset is where its asset was at the event, not where the work was raised", async () => {
  const { site, hall, line, pump } = await plant("Example Plant 22");
  const other = await make("location", { site_id: site, name: "New hall" });
  const order = await raise({ site, line, pump });
  await edit("asset", pump, { location_id: other });
  await edit("work_order", order, { status: "planned" }, planner);
  const at = (kind: RuleEventKind, value: string) =>
    matched(site, kind, [{ kind: "location", value }]);
  assert.deepEqual(await at("work_order_created", hall), [order]);
  assert.deepEqual(await at("work_order_created", other), []);
  assert.deepEqual(await at("work_order_status_moved", other), [order]);
  assert.deepEqual(await at("work_order_status_moved", hall), []);
});

test("a change is judged as its writer left it, whatever a rule changed after it in one transaction", async () => {
  const { site, hall, line, pump } = await plant("Example Plant 23");
  const annex = await make("location", { site_id: site, name: "Annex" });
  await as(planner, async (tx) => {
    await updateRecord(tx, "asset", pump, { criticality: LOW });
    await updateRecord(tx, "location", line, { parent_id: annex });
    await setAuditContext(tx, {
      source: {
        kind: "automation_rule",
        id: randomUUID(),
        name: "Sample rule",
        by: { personId: planner, role: { role: "Planner", company: false } },
      },
    });
    await updateRecord(tx, "asset", pump, { criticality: HIGH });
    await updateRecord(tx, "location", line, { parent_id: hall });
  });
  const under = (value: string) =>
    matched(site, "location_changed", [{ kind: "location", value }]);
  // The asset was first scored when the plant was set up.
  const scored = await matched(site, "asset_changed", [
    { kind: "criticality", value: "A" },
  ]);
  assert.deepEqual(scored, [pump]);
  assert.deepEqual(
    await matched(site, "asset_changed", [{ kind: "criticality", value: "D" }]),
    [pump],
  );
  assert.deepEqual(await under(annex), [line]);
  assert.deepEqual(await under(hall), []);
});

test("work made a breakdown after it was raised matches its next move, not its creation", async () => {
  const { site, line, pump } = await plant("Example Plant 12");
  const breakdown: RuleCondition[] = [
    { kind: "work_type", value: "breakdown" },
  ];
  const corrective: RuleCondition[] = [
    { kind: "work_type", value: "corrective" },
  ];
  const order = await raise({ site, line, pump, work_type: "corrective" });
  await edit("work_order", order, { work_type: "breakdown" }, planner);
  await edit("work_order", order, { status: "planned" }, planner);
  await edit("work_order", order, { work_type: "corrective" }, planner);
  await as(planner, async (tx) => {
    await tx.client.query(
      "SELECT set_config('hum.reason', 'Wrong plan', true)",
    );
    await updateRecord(tx, "work_order", order, { status: "approved" });
  });

  assert.deepEqual(await matched(site, "work_order_created", breakdown), []);
  assert.deepEqual(await matched(site, "work_order_created", corrective), [
    order,
  ]);
  const moves = await h.pool.query<{ id: string }>(
    `SELECT id FROM hum_event WHERE record_id = $1 AND kind = 'work_order_status_moved'
     ORDER BY created_at`,
    [order],
  );
  const events = async (conditions: RuleCondition[]) =>
    (await preview(site, "work_order_status_moved", conditions)).matches.map(
      (m) => m.event_id,
    );
  assert.deepEqual(await events(breakdown), [moves.rows[0]?.id]);
  assert.deepEqual(await events(corrective), [moves.rows[1]?.id]);
  assert.deepEqual(
    await events([]),
    moves.rows.map((m) => m.id).reverse(),
    "newest first",
  );
});

async function post(person: string, path: string, body: object) {
  const { token } = await h.signIn(person);
  const res = await h.app.request(`http://hum.test${path}`, {
    method: "POST",
    headers: callHeaders(h.bearer(token)),
    body: JSON.stringify(body),
  });
  const answer: unknown = await res.json();
  assert.ok(res.ok, JSON.stringify(answer));
  return answer;
}

const addProgram = async (site: string, kind: "agent" | "integration") =>
  parseAgentWithKey(
    await post(h.admin, "/api/agents", {
      kind,
      name: `Sample ${kind}`,
      acts_for_id: null,
      sites: [{ site_id: site, roles: ["Planner"] }],
      company_role: null,
    }),
  ).agent.id;

test("people, agents, integrations and Hum start a rule; a rule, the steps inside it, imports and quiet changes do not", async () => {
  const { site, line, pump } = await plant("Example Plant 13");
  const named = (kind: NamedSource["kind"]): NamedSource => ({
    kind,
    id: randomUUID(),
    name: "Sample source",
    by: { personId: planner, role: { role: "Planner", company: false } },
  });
  const agent = await addProgram(site, "agent");
  const integration = await addProgram(site, "integration");
  const order = { site, line, pump };

  await post(planner, `/api/sites/${site}/pms`, {
    asset_id: pump,
    title: "Check the seal",
    interval_days: 10,
    start_on: siteToday(new Date(), ZONE),
    lead_days: 4,
  });
  await runPmSweep(h.appPool, new Date(Date.now() + 8 * DAY));
  const fromPm = await h.pool.query<{ id: string }>(
    "SELECT id FROM work_order WHERE site_id = $1",
    [site],
  );
  const pmOrder = fromPm.rows[0]?.id;
  assert.ok(pmOrder);
  const byPerson = await raise(order);
  const byAgent = await raise(order, agent);
  const byIntegration = await raise(order, integration);

  const quiet: Parameters<typeof setAuditContext>[1][] = [
    { source: "import" },
    { source: named("import") },
    { quiet: true },
  ];
  for (const context of quiet)
    await as(h.admin, async (tx) => {
      await setAuditContext(tx, context);
      await insertOrder(tx, order);
    });
  const hum: [string, string, string, string] = ["system:pm", "", "", "hum"];
  const byRule = await as("system:automation", async (tx) => {
    const before = await asSystem(tx, "step_before", hum, (inner) =>
      insertOrder(inner, order),
    );
    await setAuditContext(tx, { source: named("automation_rule") });
    const own = await insertOrder(tx, order);
    const nested = await asSystem(tx, "step_after", hum, (inner) =>
      insertOrder(inner, order),
    );
    return [before, own, nested];
  });
  const sources = await h.pool.query<{ source: string }>(
    `SELECT source FROM hum_event WHERE kind = 'work_order_created'
       AND record_id = ANY($1::uuid[]) ORDER BY created_at`,
    [byRule],
  );
  assert.deepEqual(
    sources.rows.map((e) => e.source),
    ["hum", "automation_rule", "hum"],
    "the event alone doesn't say a rule caused it",
  );
  await assert.rejects(
    as(planner, async (tx) => {
      await insertOrder(tx, order);
      throw new Error("stop");
    }),
    /stop/,
  );

  const [beforeRule] = byRule;
  assert.deepEqual(await matched(site, "work_order_created"), [
    beforeRule,
    byIntegration,
    byAgent,
    byPerson,
    pmOrder,
  ]);
  assert.equal((await preview(site, "work_order_created")).unknown, 0);
  for (const [who, raised] of [
    [planner, byPerson],
    [agent, byAgent],
    [integration, byIntegration],
    ["system:pm", pmOrder],
  ] as const)
    assert.deepEqual(
      await matched(site, "work_order_created", [
        { kind: "raised_by", value: who },
      ]),
      who === "system:pm" ? [beforeRule, raised] : [raised],
    );

  await edit("work_order", byPerson, { status: "planned" }, agent);
  const moved = (who: string) =>
    matched(site, "work_order_status_moved", [
      { kind: "raised_by", value: who },
    ]);
  assert.deepEqual(await moved(planner), [byPerson]);
  assert.deepEqual(await moved(agent), [], "who moved it is not who raised it");
});

test("a location takes in what is under it, and another branch or site stays out", async () => {
  const one = await plant("Example Plant 14");
  const two = await plant("Example Plant 15");
  const cell = await make("location", {
    site_id: one.site,
    name: "Cell 1",
    parent_id: one.line,
  });
  const store = await make("location", {
    site_id: one.site,
    name: "Store",
    parent_id: one.hall,
  });
  const inCell = await raise({ site: one.site, line: cell });
  const inStore = await raise({ site: one.site, line: store });
  const next = await raise({ site: two.site, line: two.line, pump: two.pump });
  const at = (site: string, place: string) =>
    matched(site, "work_order_created", [{ kind: "location", value: place }]);
  assert.deepEqual(await at(one.site, one.hall), [inStore, inCell]);
  assert.deepEqual(await at(one.site, one.line), [inCell]);
  assert.deepEqual(await at(one.site, two.hall), []);
  assert.deepEqual(await at(two.site, two.hall), [next]);
  assert.deepEqual(await matched(two.site, "work_order_created"), [next]);
  assert.deepEqual(
    await matched(one.site, "work_order_created", [
      { kind: "asset_type", value: pumpType },
    ]),
    [],
    "work on a location has no asset type",
  );
});

test("asset, location and PM events are judged on their own record", async () => {
  const { site, hall, line, pump } = await plant("Example Plant 16");
  const under = (place: string): RuleCondition[] => [
    { kind: "location", value: place },
  ];
  assert.deepEqual(await matched(site, "asset_created", under(hall)), [pump]);
  assert.deepEqual(await matched(site, "location_created", under(hall)), [
    line,
    hall,
  ]);
  await edit("asset", pump, { criticality: LOW });
  assert.deepEqual(
    await matched(site, "asset_changed", [
      { kind: "asset", value: pump },
      { kind: "criticality", value: "D" },
    ]),
    [pump],
  );
  const pm = await make("pm", {
    site_id: site,
    asset_id: pump,
    title: "Grease the bearings",
    work_type: "preventive",
    interval_days: 30,
    lead_days: 4,
    start_on: siteToday(new Date(), ZONE),
  });
  assert.deepEqual(
    await matched(site, "pm_created", [
      { kind: "work_type", value: "preventive" },
      { kind: "asset_type", value: pumpType },
      { kind: "title_words", value: "grease" },
      ...under(hall),
    ]),
    [pm],
  );
  const misfit = await preview(site, "location_created", [
    { kind: "urgency", value: "high" },
  ]);
  assert.deepEqual([misfit.matches, misfit.unknown], [[], 2]);
});

test("the preview covers 30 days on the site's calendar, not UTC's", async () => {
  const { site, line, pump } = await plant("Example Plant 17");
  const [early, late] = [
    await raise({ site, line, pump }),
    await raise({ site, line, pump }),
  ];
  const first = addDays(siteToday(new Date(), ZONE), 5);
  const midnight = wallInstant(`${first} 00:00`, ZONE);
  const place = (order: string, at: Date) =>
    h.pool.query("UPDATE hum_event SET created_at = $2 WHERE record_id = $1", [
      order,
      at,
    ]);
  await place(early, new Date(midnight.getTime() - 1));
  await place(late, midnight);
  assert.notEqual(midnight.getUTCHours(), 0);

  const last = wallInstant(`${addDays(first, 30)} 00:00`, ZONE).getTime() - 1;
  const full = await preview(site, "work_order_created", [], {
    now: new Date(last),
  });
  assert.deepEqual(
    [full.matches.map((m) => m.record_id), full.days, full.from],
    [[late], 30, midnight.toISOString()],
  );
  const next = await preview(site, "work_order_created", [], {
    now: new Date(last + 1),
  });
  assert.deepEqual([next.matches, next.days], [[], 30]);
  const dayBefore = await preview(site, "work_order_created", [], {
    now: wallInstant(`${addDays(first, 28)} 12:00`, ZONE),
  });
  assert.deepEqual(
    dayBefore.matches.map((m) => m.record_id),
    [late, early],
  );
});

test("with less history it says which days it covers, from the site's start or the day events began to keep their facts", async () => {
  const { site, line, pump } = await plant("Example Plant 18");
  const order = await raise({ site, line, pump });
  const { created_at } = (
    await h.pool.query("SELECT created_at FROM site WHERE id = $1", [site])
  ).rows[0];
  const now = new Date();
  const young = await preview(site, "work_order_created", [], { now });
  assert.deepEqual(
    [young.matches.length, young.days, young.from],
    [
      1,
      siteToday(created_at, ZONE) === siteToday(now, ZONE) ? 1 : 2,
      created_at.toISOString(),
    ],
  );

  const upgraded = wallInstant(
    `${addDays(siteToday(now, ZONE), 3)} 10:00`,
    ZONE,
  );
  const set = (at: Date) =>
    h.pool.query(
      `UPDATE schema_migration was SET applied_at = $1
       FROM schema_migration old
       WHERE substr(was.name, 6) = $2 AND old.name = was.name
       RETURNING old.applied_at`,
      [at, factsSince("work_order_created")],
    );
  const { applied_at } = (await set(upgraded)).rows[0];
  try {
    const twelfth = new Date(upgraded.getTime() + 11 * DAY);
    const partial = await preview(site, "work_order_created", [], {
      now: twelfth,
    });
    assert.deepEqual(partial, {
      from: upgraded.toISOString(),
      days: 12,
      matches: [],
      unknown: 0,
    });
  } finally {
    await set(applied_at);
  }
  assert.deepEqual(await matched(site, "work_order_created"), [order]);

  await h.pool.query("UPDATE hum_event SET facts = NULL WHERE record_id = $1", [
    order,
  ]);
  const bare = await preview(site, "work_order_created");
  assert.deepEqual([bare.matches, bare.unknown], [[], 1]);
});

test("an offline change counts when it reached Hum", async () => {
  const { site, line, pump } = await plant("Example Plant 19");
  const order = await as(planner, async (tx) => {
    await setAuditContext(tx, {
      device: {
        id: randomUUID(),
        changeId: randomUUID(),
        madeAt: new Date(Date.now() - 40 * DAY),
        madeOffline: true,
      },
    });
    return insertOrder(tx, { site, line, pump });
  });
  const [match] = (await preview(site, "work_order_created")).matches;
  assert.equal(match?.record_id, order);
  assert.ok(Date.now() - Date.parse(match?.at ?? "") < DAY);
});

test("only a Planner, Manager or Admin at the site gets a preview, and it writes nothing", async () => {
  const { site, line, pump } = await plant("Example Plant 20");
  const other = await plant("Example Plant 21");
  const order = await raise({ site, line, pump });
  const rule = { event: "work_order_created", conditions: [] } as const;
  const ask = (person: string, at = site) =>
    previewRule(h.appPool, person, at, rule, new Date());
  const member = async (role: Role, at = site) => {
    const person = await h.person(`${role} ${randomUUID().slice(0, 8)}`);
    await make("site_member", {
      site_id: at,
      person_id: person,
      roles: [role],
    });
    return person;
  };
  for (const role of ["Planner", "Manager", "Admin"] as const) {
    const answer = await ask(await member(role));
    assert.ok(!("error" in answer), role);
    assert.deepEqual(
      answer.matches.map((m) => m.record_id),
      [order],
    );
  }
  for (const role of [
    "Viewer",
    "Technician",
    "Team lead",
    "Storekeeper",
    "Supervisor",
  ] as const)
    assert.deepEqual(
      await ask(await member(role)),
      { error: "role_refused" },
      role,
    );
  assert.deepEqual(await ask(await member("Requester")), {
    error: "not_found",
  });
  assert.deepEqual(await ask(await member("Admin", other.site)), {
    error: "not_found",
  });
  const company = await h.person("Company manager", "Manager");
  assert.ok(!("error" in (await ask(company))));
  const gone = await member("Planner");
  await edit("person", gone, {
    access_ended_at: new Date(),
    access_ended_by: h.admin,
  });
  assert.deepEqual(await ask(gone), { error: "not_found" });

  const client = await h.appPool.connect();
  try {
    await client.query("BEGIN READ ONLY");
    const answer = await previewRule(client, planner, site, rule, new Date());
    assert.ok(!("error" in answer) && answer.matches.length === 1);
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
});
