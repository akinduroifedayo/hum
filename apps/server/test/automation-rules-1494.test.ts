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
  type AutomationRuleInput,
  parseAgentWithKey,
  parseAutomationRules,
  parseRulePreview,
  type Role,
  type RuleCondition,
  type RuleRefKind,
  siteToday,
} from "@hum/session";
import {
  createAutomationRulesService,
  rulesOnFor,
} from "../src/automation-rules.ts";
import { asSystem } from "../src/close-out.ts";
import { emitEvent } from "../src/events.ts";
import { insertWorkOrder } from "../src/work-orders.ts";
import { webhookSteps } from "./automation-steps.ts";
import {
  callHeaders,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

type Service = ReturnType<typeof createAutomationRulesService>;

let h: SyncHarness;
let rules: Service;
let planner: string;
let manager: string;
let pumpType: string;
let leak: string;

before(async () => {
  h = await startSyncHarness();
  rules = createAutomationRulesService({ pool: h.appPool });
  planner = await h.person("Sample Planner");
  manager = await h.person("Sample Manager", "Manager");
  const org = await h.pool.query("SELECT id FROM organisation");
  leak = await make("work_sub_type", {
    organisation_id: org.rows[0].id,
    work_type: "breakdown",
    name: "Leak",
  });
  const type = await h.pool.query(
    "SELECT id FROM asset_type WHERE name = 'Pump'",
  );
  pumpType = type.rows[0].id;
});
after(() => h?.close());

const as = <T>(actor: string, fn: (tx: ActorTx) => Promise<T>) =>
  withActor(h.appPool, actor, fn);
const make = (
  table: string,
  values: Record<string, unknown>,
  actor = h.admin,
) => as(actor, async (tx) => (await createRecord(tx, table, values)).id);

/** The rules here that would run for an event every one of them was ever on for. */
async function runnable(site: string) {
  const { rows } = await h.pool.query<{ on: string[] }>(
    `SELECT coalesce(array_agg(switch_id) FILTER (WHERE switch_id IS NOT NULL), '{}') AS on
     FROM automation_rule WHERE site_id = $1`,
    [site],
  );
  return rulesOnFor(h.appPool, site, rows[0]?.on ?? []);
}

const source = (
  kind: NamedSource["kind"],
  id: string = randomUUID(),
): { source: NamedSource } => ({
  source: {
    kind,
    id,
    name: "Sample source",
    by: { personId: planner, role: { role: "Planner", company: false } },
  },
});
const HUM: [string, string, string, string] = ["system:pm", "", "", "hum"];

const causes = async (location: string) =>
  (
    await h.pool.query<{ cause: string | null }>(
      `SELECT caused_by_rule AS cause FROM hum_event
       WHERE record_id = $1 ORDER BY created_at`,
      [location],
    )
  ).rows.map((e) => e.cause);

test("an event keeps the rule that caused it from the moment of the write", async () => {
  const { id: site } = await h.createSite("Example Plant 30", [planner]);
  const [one, two] = [randomUUID(), randomUUID()];
  const add = async (tx: ActorTx, name: string) =>
    (await createRecord(tx, "location", { site_id: site, name })).id;

  const made = await as("system:automation", async (tx) => {
    const before = await add(tx, "Before the rule");
    await setAuditContext(tx, source("automation_rule", one));
    const own = await add(tx, "By rule one");
    const [nested, deeper] = await asSystem(tx, "step", HUM, async (hum) => [
      await add(hum, "Hum's step"),
      await asSystem(hum, "inner_step", HUM, async (inner) => {
        await setAuditContext(inner, { source: "person" });
        return add(inner, "Inside");
      }),
    ]);
    await tx.client.query("SAVEPOINT second_rule");
    await setAuditContext(tx, source("automation_rule", two));
    await add(tx, "Rolled back");
    await tx.client.query("ROLLBACK TO SAVEPOINT second_rule");
    const again = await add(tx, "By rule one again");
    await setAuditContext(tx, source("automation_rule", two));
    const next = await add(tx, "By rule two");
    await emitEvent(tx, {
      kind: "pm_work_orders_summary",
      siteId: site,
      recordId: site,
    });
    return { before, own, nested, deeper, again, next };
  });
  assert.deepEqual(await causes(made.before), [null]);
  assert.deepEqual(await causes(made.own), [one]);
  assert.deepEqual(await causes(made.nested), [one]);
  assert.deepEqual(await causes(made.deeper), [one]);
  assert.deepEqual(await causes(made.again), [one]);
  assert.deepEqual(await causes(made.next), [two]);
  assert.deepEqual(await causes(site), [two]);
});

test("writes to one record in one transaction make an event for each unbroken run of one cause", async () => {
  const { id: site } = await h.createSite("Example Plant 32", [planner]);
  const line = await make("location", { site_id: site, name: "Line 0" });
  const pump = await make("asset", {
    site_id: site,
    name: "Line 0",
    location_id: line,
  });
  const pm = await make("pm", {
    site_id: site,
    asset_id: pump,
    title: "Line 0",
    work_type: "preventive",
    interval_days: 30,
    lead_days: 4,
    start_on: siteToday(new Date(), "Europe/Berlin"),
  });
  const [one, two] = [randomUUID(), randomUUID()];
  let last = 0;
  for (const writers of [
    [null, one],
    [one, two],
    [null, one, null],
    [one, null, one, two],
  ])
    for (const [table, id, field] of [
      ["asset", pump, "name"],
      ["location", line, "name"],
      ["pm", pm, "title"],
    ] as const) {
      const from = last;
      await h.pool.query("DELETE FROM hum_event WHERE record_id = $1", [id]);
      await edit(table, id, { [field]: `Line ${from}` });
      await h.pool.query("DELETE FROM hum_event WHERE record_id = $1", [id]);
      await as(planner, async (tx) => {
        let to = from;
        for (const rule of writers) {
          await tx.client.query(
            "SELECT set_config('hum.caused_by_rule', $1, true)",
            [rule ?? ""],
          );
          for (let i = 0; i < 2; i++)
            await updateRecord(tx, table, id, { [field]: `Line ${++to}` });
        }
        last = to;
      });
      const { rows } = await h.pool.query(
        `SELECT caused_by_rule AS rule, changes -> 0 -> 'fields' -> $2 AS name
         FROM hum_event WHERE record_id = $1 ORDER BY created_at`,
        [id, field],
      );
      assert.deepEqual(
        rows,
        writers.map((rule, i) => ({
          rule,
          name: {
            before: `Line ${from + 2 * i}`,
            after: `Line ${from + 2 * i + 2}`,
          },
        })),
        `${table}: ${writers.length} writers`,
      );
    }

  // Work raised by a person and changed by a rule: what was raised is the person's.
  const order = await as(planner, async (tx) => {
    const id = await raise({ line, pump, site }, tx);
    await setAuditContext(tx, source("automation_rule", one));
    await updateRecord(tx, "work_order", id, { title: "Changed by a rule" });
    return id;
  });
  const created = await h.pool.query(
    `SELECT caused_by_rule AS rule, changes -> 0 -> 'fields' -> 'title' ->> 'after' AS title
     FROM hum_event WHERE record_id = $1 AND kind = 'work_order_created'`,
    [order],
  );
  assert.deepEqual(created.rows, [{ rule: null, title: "Seal leaks" }]);
});

test("an import after a rule's change is not the rule's, and a quiet step inside the rule's is", async () => {
  const { id: site } = await h.createSite("Example Plant 33", [planner]);
  const rule = randomUUID();
  for (const [context, cause] of [
    [{ source: "import" }, null],
    [source("import"), null],
    [{ quiet: true }, rule],
  ] as const) {
    const id = await as("system:automation", async (tx) => {
      await setAuditContext(tx, source("automation_rule", rule));
      await createRecord(tx, "location", { site_id: site, name: "By a rule" });
      await setAuditContext(tx, context);
      const after = { site_id: site, name: "After it" };
      return (await createRecord(tx, "location", after)).id;
    });
    const { rows } = await h.pool.query(
      "SELECT caused_by_rule AS cause FROM audit_entry WHERE record_id = $1",
      [id],
    );
    assert.deepEqual(rows, [{ cause }], JSON.stringify(context));
  }
});

test("a person's change and the pool's next transaction carry no cause, and an import raises no event", async () => {
  const { id: site } = await h.createSite("Example Plant 31", [planner]);
  const client = await h.appPool.connect();
  const release = client.release;
  const oneConnection = Object.create(h.appPool, {
    connect: {
      value: async () => Object.assign(client, { release: () => {} }),
    },
  });
  try {
    const add = (
      name: string,
      context?: Parameters<typeof setAuditContext>[1],
    ) =>
      withActor(oneConnection, planner, async (tx) => {
        if (context) await setAuditContext(tx, context);
        return (await createRecord(tx, "location", { site_id: site, name })).id;
      });
    const rule = randomUUID();
    const byRule = await add("By a rule", source("automation_rule", rule));
    assert.deepEqual(await causes(byRule), [rule]);
    assert.deepEqual(await causes(await add("By a person")), [null]);
    assert.deepEqual(await causes(await add("Import", source("import"))), []);
  } finally {
    client.release = release;
    client.release();
  }
});

const edit = (
  table: string,
  id: string,
  values: Record<string, unknown>,
  actor = h.admin,
) => as(actor, (tx) => updateRecord(tx, table, id, values));

let plants = 40;
async function plant() {
  const { id: site } = await h.createSite(
    `Example Plant ${++plants}`,
    [planner],
    ["Planner"],
  );
  const line = await make("location", { site_id: site, name: "Line 3" });
  const pump = await make("asset", {
    site_id: site,
    name: "Feed pump",
    location_id: line,
    asset_type_id: pumpType,
  });
  const crew = await make("site_crew", { site_id: site, name: "Crew A" });
  const shift = await make("site_shift", {
    site_id: site,
    name: "Early",
    start_time: "06:00",
    end_time: "14:00",
    rotation_kind: "weekly",
    days_of_week: [1, 2, 3, 4, 5, 6, 7],
    effective_on: "2000-01-01",
  });
  return { site, line, pump, crew, shift };
}
type Plant = Awaited<ReturnType<typeof plant>>;

let people = 0;
async function member(site: string, ...held: Role[]) {
  const person = await h.person(`Sample ${held.join(" ")} ${++people}`);
  const membership = await make("site_member", {
    site_id: site,
    person_id: person,
    roles: held,
  });
  return { person, membership };
}

const raise = (at: Pick<Plant, "site" | "line" | "pump">, tx: ActorTx) =>
  insertWorkOrder(tx, tx.actor, at.site, {
    asset_id: at.pump,
    location_id: at.line,
    title: "Seal leaks",
    work_type: "breakdown",
    sub_type_id: null,
    description: null,
    estimated_hours: null,
    urgency: "normal",
  }).then((order) => order.id);

const tell = (person: string): AutomationRuleInput["actions"] => [
  { kind: "notify", people: [person], roles: [], crews: [] },
];
const breakdown = (
  over: Partial<AutomationRuleInput> = {},
): AutomationRuleInput => ({
  name: "Line 3 breakdowns",
  event: "work_order_created",
  conditions: [{ kind: "work_type", value: "breakdown" }],
  actions: tell(planner),
  ...over,
});

/** The view as a client reads it. */
async function view(answer: ReturnType<Service["list"]>) {
  const got = await answer;
  assert.ok(!("error" in got), JSON.stringify(got));
  return parseAutomationRules(JSON.parse(JSON.stringify(got)));
}
async function ruleAt(site: string, id: string) {
  const rule = (await view(rules.list(planner, site))).rules.find(
    (r) => r.id === id,
  );
  assert.ok(rule);
  return rule;
}
const stateAt = async (site: string, id: string) =>
  (await ruleAt(site, id)).state;
async function add(site: string, over: Partial<AutomationRuleInput> = {}) {
  const id = randomUUID();
  await view(rules.add(planner, site, { id, ...breakdown(over) }));
  return id;
}
async function keyFor(site: string, rule: object, by = planner) {
  const got = await rules.preview(by, site, rule);
  assert.ok(!("error" in got), JSON.stringify(got));
  return parseRulePreview(JSON.parse(JSON.stringify(got))).key;
}
async function switchOn(site: string, id: string, by = planner) {
  const rule = await ruleAt(site, id);
  const body = {
    version: rule.version,
    preview_key: await keyFor(site, rule, by),
  };
  await view(rules.switchOn(by, site, id, body));
  return body;
}
const entries = async (id: string) =>
  (
    await h.pool.query(
      "SELECT 1 FROM audit_entry WHERE table_name = 'automation_rule' AND record_id = $1",
      [id],
    )
  ).rowCount;

const switchedOn = async (site: string) => {
  const id = await add(site);
  await switchOn(site, id);
  return id;
};
/** Writes what `call` writes once, however often it is sent. */
async function twice<T>(id: string, call: () => Promise<T>) {
  const first = await call();
  const written = await entries(id);
  const second = await call();
  assert.deepEqual(second, first);
  assert.equal(await entries(id), written, "the repeat wrote nothing");
  return first;
}

/** Waits until `count` of this database's connections are held up by a lock. */
async function held(count: number) {
  for (const end = Date.now() + 5_000; Date.now() < end; ) {
    const { rows } = await h.pool.query(
      `SELECT count(*)::int AS n FROM pg_stat_activity
       WHERE datname = current_database() AND wait_event_type = 'Lock'`,
    );
    if (rows[0].n >= count) return;
  }
  assert.fail(`${count} calls should be waiting on a lock`);
}

/** Holds the site's row while `calls` queue behind it in order, runs `meanwhile`, and lets go. */
async function queued<T>(
  site: string,
  calls: (() => Promise<T>)[],
  meanwhile: () => Promise<unknown> = async () => {},
): Promise<T[]> {
  const client = await h.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT 1 FROM site WHERE id = $1 FOR NO KEY UPDATE", [
      site,
    ]);
    const answers: Promise<T>[] = [];
    for (const call of calls) {
      answers.push(call());
      await held(answers.length);
    }
    await meanwhile();
    await client.query("COMMIT");
    return await Promise.all(answers);
  } finally {
    client.release();
  }
}
const errorOf = (answer: object) =>
  "error" in answer ? answer.error : undefined;

test("a rule is previewed and switched on against real work order, asset and PM events", async () => {
  const at = await plant();
  const order = await as(planner, (tx) => raise(at, tx));
  const pm = await make("pm", {
    site_id: at.site,
    asset_id: at.pump,
    title: "Grease the bearings",
    work_type: "preventive",
    interval_days: 30,
    lead_days: 4,
    start_on: siteToday(new Date(), "Europe/Berlin"),
  });
  const onPump: RuleCondition[] = [{ kind: "asset", value: at.pump }];
  for (const [event, record] of [
    ["work_order_created", order],
    ["asset_created", at.pump],
    ["pm_created", pm],
  ] as const) {
    const input = breakdown({ event, conditions: onPump });
    const got = await rules.preview(planner, at.site, input);
    assert.ok(!("error" in got));
    assert.deepEqual(
      parseRulePreview(got).matches.map((m) => m.record_id),
      [record],
    );
    const id = await add(at.site, input);
    assert.deepEqual(await stateAt(at.site, id), { kind: "new" });
    const before = await ruleAt(at.site, id);
    const on = await view(
      rules.switchOn(planner, at.site, id, {
        version: before.version,
        preview_key: got.key,
      }),
    );
    const rule = on.rules.at(-1);
    assert.equal(rule?.state.kind, "on");
    assert.deepEqual(rule?.author, { id: planner, name: "Sample Planner" });
  }
  const trail = await h.pool.query(
    `SELECT DISTINCT actor_role, source FROM audit_entry
     WHERE table_name = 'automation_rule' AND site_id = $1`,
    [at.site],
  );
  assert.deepEqual(trail.rows, [{ actor_role: "Planner", source: "person" }]);
});

test("switching on needs a preview of the conditions as they are now", async () => {
  const at = await plant();
  const id = await add(at.site);
  const shown = await ruleAt(at.site, id);
  const key = await keyFor(at.site, shown);
  const on = (preview_key?: string) =>
    rules.switchOn(planner, at.site, id, {
      version: shown.version,
      preview_key,
    });
  const refused = { error: "preview_needed" };
  assert.deepEqual(await on(), refused);
  const other = await plant();
  assert.deepEqual(await on(await keyFor(other.site, shown)), refused);

  const safety: RuleCondition[] = [{ kind: "work_type", value: "safety" }];
  const changed = breakdown({ conditions: safety });
  await view(
    rules.edit(manager, at.site, id, { version: shown.version, ...changed }),
  );
  shown.version = (await ruleAt(at.site, id)).version;
  assert.deepEqual(await on(key), refused, "edited after the preview");
  await view(on(await keyFor(at.site, changed)));

  const pause = async () =>
    view(rules.pause(planner, at.site, id, await ruleAt(at.site, id)));
  const resume = async () =>
    rules.switchOn(planner, at.site, id, {
      version: (await ruleAt(at.site, id)).version,
    });
  await pause();
  assert.equal((await ruleAt(at.site, id)).needs_preview, false);
  await view(resume());
  const running = await ruleAt(at.site, id);
  const point = (await runnable(at.site))[0]?.switch_id;
  await view(
    rules.edit(manager, at.site, id, {
      ...breakdown({ name: "Renamed" }),
      version: running.version,
    }),
  );
  const edited = await ruleAt(at.site, id);
  assert.equal(edited.state.kind, "on", "an edit keeps it on");
  assert.equal(edited.author.id, planner);
  assert.ok(point);
  const next = (await runnable(at.site))[0]?.switch_id;
  assert.ok(next && next !== point, "events from before keep the old rule");
  await pause();
  assert.equal((await ruleAt(at.site, id)).needs_preview, true);
  assert.deepEqual(await resume(), refused, "its conditions changed since");
});

test("the six states are stored, listed and switched on by their own rules", async () => {
  const at = await plant();
  const admin = (await member(at.site, "Admin")).person;
  const hum = { state: "paused_by_hum", state_by: null, state_at: new Date() };
  const cases = [
    ["new", {}],
    ["on", null],
    ["paused", { state: "paused" }],
    ["too_many_runs", { ...hum, hum_reason: "too_many_runs" }],
    ["author_gone", { ...hum, hum_reason: "author_gone" }],
    ["restored", { state_seq: 0 }],
  ] as const;
  const ids: string[] = [];
  for (const [name, values] of cases) {
    const id = await add(at.site, { name });
    ids.push(id);
    if (name !== "new") await switchOn(at.site, id);
    if (values && name !== "new")
      await edit("automation_rule", id, values, "system:sample");
  }
  const listed = (await view(rules.list(planner, at.site))).rules;
  assert.deepEqual(
    listed.map(({ state }) =>
      state.kind === "paused_by_hum" ? state.reason : state.kind,
    ),
    cases.map(([name]) => name),
  );
  assert.deepEqual(
    listed.map((r) => r.needs_preview),
    [true, true, false, true, true, true],
  );
  assert.deepEqual(
    (await runnable(at.site)).map((r) => r.id),
    [ids[1]],
  );
  for (const [index, rule] of listed.entries()) {
    const { version } = rule;
    const preview_key = await keyFor(at.site, rule);
    const on = (by: string, body: object) =>
      rules.switchOn(by, at.site, rule.id, { version, ...body });
    if (rule.state.kind === "restored") {
      assert.deepEqual(await on(planner, { preview_key }), {
        error: "admin_only",
      });
      assert.deepEqual(await on(admin, {}), { error: "preview_needed" });
      await view(on(admin, { preview_key }));
      continue;
    }
    const without = await on(planner, {});
    assert.equal(
      errorOf(without),
      index === 1 || index === 2 ? undefined : "preview_needed",
    );
    await view(on(planner, { preview_key }));
  }
  assert.deepEqual(
    (await runnable(at.site)).map((r) => r.id),
    ids,
  );
});

test("a new install identity turns every rule off, and an Admin switches them on one at a time", async () => {
  const at = await plant();
  const admin = (await member(at.site, "Admin")).person;
  const [first, second] = [await add(at.site), await add(at.site)];
  await switchOn(at.site, first);
  const { rows } = await h.pool.query("SELECT id FROM sync_epoch");
  await h.pool.query("UPDATE sync_epoch SET id = gen_random_uuid()");
  const off = { kind: "restored", at: null };
  try {
    for (const id of [first, second])
      assert.deepEqual(await stateAt(at.site, id), off);
    assert.deepEqual(await runnable(at.site), []);
    const shown = await ruleAt(at.site, first);
    await view(
      rules.edit(planner, at.site, first, { ...shown, name: "Renamed" }),
    );
    assert.deepEqual(await stateAt(at.site, first), off);
    await switchOn(at.site, first, admin);
    assert.equal((await stateAt(at.site, first)).kind, "on");
    assert.deepEqual(await stateAt(at.site, second), off);
    assert.equal((await ruleAt(at.site, first)).author.id, planner);
  } finally {
    await h.pool.query("UPDATE sync_epoch SET id = $1", [rows[0].id]);
  }
});

test("only people who may build rules here now reach them", async () => {
  const at = await plant();
  const other = await plant();
  const id = await add(at.site);
  const { version } = await ruleAt(at.site, id);
  const calls = (by: string, site = at.site) => [
    rules.preview(by, site, breakdown()),
    rules.add(by, site, { id: randomUUID(), ...breakdown() }),
    rules.edit(by, site, id, { ...breakdown({ name: "Mine" }), version }),
    rules.switchOn(by, site, id, { version }),
    rules.pause(by, site, id, { version }),
    rules.reorder(by, site, { from: [id], to: [id] }),
  ];
  const refused = async (by: string, error: string) => {
    for (const answer of await Promise.all(calls(by)))
      assert.deepEqual(answer, { error });
  };
  const technician = (await member(at.site, "Technician")).person;
  const elsewhere = (await member(other.site, "Admin")).person;
  const requester = (await member(at.site, "Requester")).person;
  for (const [by, error] of [
    [technician, "role_refused"],
    [elsewhere, "not_found"],
    [requester, "not_found"],
  ] as const) {
    await refused(by, error);
    assert.deepEqual(await rules.list(by, at.site), { error });
  }
  const { token } = await h.signIn(h.admin);
  const made = await h.app.request("http://hum.test/api/agents", {
    method: "POST",
    headers: callHeaders(h.bearer(token)),
    body: JSON.stringify({
      kind: "integration",
      name: "Sample program",
      acts_for_id: null,
      sites: [{ site_id: at.site, roles: ["Planner"] }],
      company_role: null,
    }),
  });
  const program = parseAgentWithKey(await made.json()).agent.id;
  await refused(program, "role_refused");
  assert.equal((await view(rules.list(program, at.site))).choices, undefined);

  assert.deepEqual(
    errorOf(await rules.pause(planner, other.site, id, { version })),
    "not_found",
    "another site's rule",
  );
  assert.deepEqual((await view(rules.list(planner, other.site))).rules, []);
});

test("access that ends while a change waits refuses it", async () => {
  const at = await plant();
  const id = await add(at.site);
  await switchOn(at.site, id);
  const { version } = await ruleAt(at.site, id);
  const demoted = await member(at.site, "Planner");
  const ended = await member(at.site, "Planner");
  await view(rules.list(demoted.person, at.site));
  const pause = (by: string) => () => rules.pause(by, at.site, id, { version });
  const answers = await queued(
    at.site,
    [pause(demoted.person), pause(ended.person)],
    async () => {
      await edit("site_member", demoted.membership, { roles: ["Technician"] });
      await edit("person", ended.person, {
        access_ended_at: new Date(),
        access_ended_by: h.admin,
      });
    },
  );
  assert.deepEqual(answers, [
    { error: "role_refused" },
    { error: "not_found" },
  ]);
  assert.deepEqual(await rules.list(demoted.person, at.site), {
    error: "role_refused",
  });

  const leaving = await member(at.site, "Planner");
  let late: ReturnType<Service["pause"]> | undefined;
  await as(h.admin, async (tx) => {
    await updateRecord(tx, "person", leaving.person, {
      access_ended_at: new Date(),
      access_ended_by: h.admin,
    });
    late = pause(leaving.person)();
    await held(1);
  });
  assert.deepEqual(await late, { error: "not_found" });
  assert.equal((await stateAt(at.site, id)).kind, "on");
});

test("switching on refuses a rule that changed after the person saw it, and a new order is no change", async () => {
  const at = await plant();
  const admin = (await member(at.site, "Admin")).person;
  const hum = { state: "paused_by_hum", state_by: null, state_at: new Date() };
  const crew: AutomationRuleInput["actions"] = [
    { kind: "notify", people: [], roles: [], crews: [at.crew] },
  ];
  const changes: Partial<AutomationRuleInput>[] = [
    { name: "Renamed" },
    { event: "work_order_status_moved" },
    { conditions: [{ kind: "work_type", value: "safety" }] },
    { actions: crew },
  ];
  for (const [name, values] of [
    ["new", null],
    ["paused", { state: "paused" }],
    ["too_many_runs", { ...hum, hum_reason: "too_many_runs" }],
    ["author_gone", { ...hum, hum_reason: "author_gone" }],
    ["restored", { state_seq: 0 }],
  ] as const)
    for (const change of changes) {
      const id = await add(at.site, { name });
      if (values) {
        await switchOn(at.site, id);
        await edit("automation_rule", id, values, "system:sample");
      }
      const seen = await ruleAt(at.site, id);
      const was = seen.state;
      await view(
        rules.edit(manager, at.site, id, {
          ...breakdown({ name, ...change }),
          version: seen.version,
        }),
      );
      const on = async (version: number) =>
        rules.switchOn(admin, at.site, id, {
          version,
          preview_key: await keyFor(at.site, await ruleAt(at.site, id)),
        });
      const refused = await on(seen.version);
      assert.equal(
        errorOf(refused),
        "automation_rule_changed",
        `${name}, ${Object.keys(change)}`,
      );
      assert.ok("by" in refused && refused.by === "Sample Manager");
      assert.deepEqual((await ruleAt(at.site, id)).state, was);

      const { version } = await ruleAt(at.site, id);
      const from = (await view(rules.list(planner, at.site))).rules.map(
        (r) => r.id,
      );
      const to = [id, ...from.filter((other) => other !== id)];
      await view(rules.reorder(manager, at.site, { from, to }));
      await twice(id, () => on(version));
      assert.equal((await ruleAt(at.site, id)).state.kind, "on");
    }

  const running = await ruleAt(at.site, await switchedOn(at.site));
  await view(
    rules.edit(manager, at.site, running.id, {
      ...breakdown({ actions: crew }),
      version: running.version,
    }),
  );
  await view(rules.pause(planner, at.site, running.id, running));
  assert.equal((await ruleAt(at.site, running.id)).state.kind, "paused");
});

test("whoever resumes a rule paused for its author's sake writes it from then on; any other resume leaves the author", async () => {
  const at = await plant();
  const author = (await member(at.site, "Planner")).person;
  const admin = (await member(at.site, "Admin")).person;
  const hum = { state: "paused_by_hum", state_by: null, state_at: new Date() };
  for (const [name, values, by, writes] of [
    ["paused", { state: "paused" }, manager, author],
    ["too_many_runs", { ...hum, hum_reason: "too_many_runs" }, manager, author],
    ["restored", { state_seq: 0 }, admin, author],
    // Its author may build rules again.
    ["author_gone", { ...hum, hum_reason: "author_gone" }, manager, manager],
    [
      "author_gone, restored",
      { ...hum, hum_reason: "author_gone", state_seq: 0 },
      admin,
      admin,
    ],
  ] as const) {
    const id = randomUUID();
    await view(rules.add(author, at.site, { id, ...breakdown({ name }) }));
    await switchOn(at.site, id, author);
    await edit("automation_rule", id, values, "system:sample");
    await switchOn(at.site, id, by);
    const { state, author: now } = await ruleAt(at.site, id);
    assert.deepEqual([state.kind, now.id], ["on", writes], name);
  }
});

test("a rule whose author can't build is never on, and whoever resumes it becomes its author", async () => {
  const at = await plant();
  const author = await member(at.site, "Planner");
  const id = randomUUID();
  await view(rules.add(author.person, at.site, { id, ...breakdown() }));
  await switchOn(at.site, id);
  assert.equal((await ruleAt(at.site, id)).author.id, author.person);
  await edit("site_member", author.membership, { roles: ["Technician"] });
  assert.deepEqual(await stateAt(at.site, id), {
    kind: "paused_by_hum",
    reason: "author_gone",
    at: null,
  });
  assert.deepEqual(await runnable(at.site), []);
  const { version } = await ruleAt(at.site, id);
  assert.deepEqual(await rules.switchOn(planner, at.site, id, { version }), {
    error: "preview_needed",
  });
  await switchOn(at.site, id);
  const resumed = await ruleAt(at.site, id);
  assert.deepEqual([resumed.author.id, resumed.state.kind], [planner, "on"]);
});

test("a repeated call leaves the same state and no extra entry", async () => {
  const at = await plant();
  const other = await plant();
  const id = randomUUID();
  const input = { id, ...breakdown() };
  await twice(id, () => rules.add(planner, at.site, input));
  const taken = { error: "invalid", field: "id" };
  assert.deepEqual(await rules.add(manager, at.site, input), taken);
  assert.deepEqual(
    await rules.add(planner, at.site, { ...input, name: "Other" }),
    taken,
  );
  assert.deepEqual(await rules.add(planner, other.site, input), taken);

  const change = { ...breakdown({ name: "Renamed" }), version: 1 };
  await twice(id, () => rules.edit(planner, at.site, id, change));
  await view(rules.add(planner, at.site, input));
  assert.equal((await ruleAt(at.site, id)).name, "Renamed");

  const next = await add(at.site);
  const move = { from: [id, next], to: [next, id] };
  await twice(id, () => rules.reorder(planner, at.site, move));

  const on = {
    version: (await ruleAt(at.site, id)).version,
    preview_key: await keyFor(at.site, input),
  };
  await twice(id, () => rules.switchOn(planner, at.site, id, on));
  const pause = { version: (await ruleAt(at.site, id)).version };
  await twice(id, () => rules.pause(planner, at.site, id, pause));
  const stale = async (call: typeof rules.pause, body: object) => {
    const was = await stateAt(at.site, id);
    const answer = await call(planner, at.site, id, body);
    assert.ok("error" in answer && answer.error === "automation_rule_changed");
    assert.equal(answer.by, "Sample Manager");
    assert.ok("at" in was && Date.parse(answer.at) >= Date.parse(was.at ?? ""));
    assert.deepEqual(await stateAt(at.site, id), was);
  };
  await view(
    rules.switchOn(manager, at.site, id, {
      version: (await ruleAt(at.site, id)).version,
    }),
  );
  await stale(rules.pause, pause);
  await view(
    rules.pause(manager, at.site, id, {
      version: (await ruleAt(at.site, id)).version,
    }),
  );
  await stale(rules.switchOn, on);
});

test("changes made at once are settled in turn", async () => {
  const at = await plant();
  const ids = [await add(at.site), await add(at.site), await add(at.site)];
  const [a = "", b = "", c = ""] = ids;
  const moves = await queued(at.site, [
    () => rules.reorder(planner, at.site, { from: ids, to: [c, a, b] }),
    () => rules.reorder(manager, at.site, { from: ids, to: [b, a, c] }),
  ]);
  assert.deepEqual(moves.map(errorOf), [undefined, "automation_order_changed"]);
  const placed = await h.pool.query(
    "SELECT id, position FROM automation_rule WHERE site_id = $1 ORDER BY position",
    [at.site],
  );
  assert.deepEqual(
    placed.rows.map((r) => [r.id, r.position]),
    [
      [c, 1],
      [a, 2],
      [b, 3],
    ],
  );
  const shown = [c, a, b];
  for (const wrong of [
    [c, a],
    [c, a, a],
    [c, a, b, randomUUID()],
  ])
    assert.ok(
      errorOf(
        await rules.reorder(planner, at.site, { from: wrong, to: wrong }),
      ),
    );
  assert.equal(
    errorOf(await rules.reorder(planner, at.site, { from: shown, to: [c, a] })),
    "bad_request",
  );

  const { version } = await ruleAt(at.site, a);
  const preview_key = await keyFor(at.site, breakdown());
  const safety: RuleCondition[] = [{ kind: "work_type", value: "safety" }];
  const save = () =>
    rules.edit(manager, at.site, a, {
      ...breakdown({ conditions: safety }),
      version,
    });
  const on = () =>
    rules.switchOn(planner, at.site, a, { version, preview_key });
  assert.deepEqual((await queued(at.site, [save, on])).map(errorOf), [
    undefined,
    "automation_rule_changed",
  ]);

  await switchOn(at.site, a);
  const seen = await ruleAt(at.site, a);
  await view(rules.pause(planner, at.site, a, seen));
  const resumed = await queued(at.site, [
    () => rules.switchOn(manager, at.site, a, { version: seen.version + 1 }),
    () => rules.pause(planner, at.site, a, seen),
  ]);
  assert.deepEqual(resumed.map(errorOf), [
    undefined,
    "automation_rule_changed",
  ]);
  assert.equal((await stateAt(at.site, a)).kind, "on");
});

test("a save over someone's change names them, and a rename keeps clear of a reorder", async () => {
  const at = await plant();
  const id = await add(at.site);
  const next = await add(at.site);
  const shown = await ruleAt(at.site, id);
  await view(
    rules.reorder(planner, at.site, { from: [id, next], to: [next, id] }),
  );
  await view(rules.edit(manager, at.site, id, { ...shown, name: "Theirs" }));
  const answer = await rules.edit(planner, at.site, id, {
    ...shown,
    name: "Mine",
  });
  assert.ok("error" in answer && answer.error === "automation_rule_changed");
  assert.equal(answer.by, "Sample Manager");
  assert.ok(Math.abs(Date.now() - Date.parse(answer.at)) < 60_000);
  assert.equal((await ruleAt(at.site, id)).name, "Theirs");
});

test("every id must be usable here, and a refusal names only the field", async () => {
  const at = await plant();
  const other = await plant();
  const technician = (await member(at.site, "Technician")).person;
  const requester = (await member(at.site, "Requester")).person;
  const away = (await member(other.site, "Planner")).person;
  const invited = (await member(at.site, "Technician")).person;
  const login = await h.pool.query(
    "SELECT id FROM login WHERE person_id = $1",
    [invited],
  );
  await edit("login", login.rows[0].id, { password_hash: null });
  const gone = async (table: string, values: Record<string, unknown>) => {
    const id = await make(table, values);
    await edit(table, id, { archived_at: new Date() });
    return id;
  };
  const archived = await gone("site_crew", {
    site_id: at.site,
    name: "Crew Z",
  });
  const template = {
    site_id: at.site,
    name: "Sample checks",
    steps: JSON.stringify([
      {
        section: "",
        kind: "pass_fail",
        title: "Guard is on",
        required: true,
        reading_min: null,
        reading_max: null,
        reading_unit: null,
      },
    ]),
  };
  const list = await make("checklist_template", template);
  const retired = await make("checklist_template", {
    ...template,
    name: "Sample old checks",
  });
  await edit("checklist_template", retired, { retired_at: new Date() });
  const meterOf = (site_id: string, asset_id: string) =>
    make("meter", {
      site_id,
      asset_id,
      name: "Bearing temperature",
      kind: "counter",
      unit: "°C",
    });
  const partOf = async (site: string) => {
    const { rows } = await h.pool.query(
      "SELECT organisation_id FROM site WHERE id = $1",
      [site],
    );
    return make("part", {
      organisation_id: rows[0].organisation_id,
      site_id: site,
      name: "Shaft seal",
      stock_unit: "each",
    });
  };
  const hook = webhookSteps(h.appPool, h.admin);
  const good: Record<RuleRefKind, string> = {
    sub_type: leak,
    asset: at.pump,
    asset_type: pumpType,
    location: at.line,
    crew: at.crew,
    shift: at.shift,
    raised_by: technician,
    person: technician,
    lead: technician,
    checklist_template: list,
    meter: await meterOf(at.site, at.pump),
    part: await partOf(at.site),
    webhook: await hook.add(at.site),
  };
  const bad: Record<RuleRefKind, string[]> = {
    sub_type: [pumpType],
    asset: [other.pump],
    asset_type: [leak],
    location: [other.line],
    crew: [other.crew, archived],
    shift: [other.shift],
    raised_by: [away, requester],
    person: [away, requester, invited],
    lead: [away, requester],
    checklist_template: [retired],
    meter: [await meterOf(other.site, other.pump)],
    part: [await partOf(other.site)],
    webhook: [await hook.add(other.site)],
  };
  const actionNaming = (
    kind: RuleRefKind,
    value: string,
  ): AutomationRuleInput["actions"] | null => {
    switch (kind) {
      case "person":
        return tell(value);
      case "part":
        return [{ kind: "suggest_purchase", part: value, quantity: 1 }];
      case "lead":
        return [{ kind: "fill_lead", value }];
      case "checklist_template":
        return [{ kind: "apply_checklist", value }];
      case "webhook":
        return [{ kind, webhook: value }];
      default:
        return null;
    }
  };
  const naming = (
    kind: RuleRefKind,
    value: string,
  ): Partial<AutomationRuleInput> => {
    const actions = actionNaming(kind, value);
    if (actions) return { actions };
    if (kind !== "meter")
      return { conditions: [{ kind, value } as RuleCondition] };
    const reading = {
      meter_id: value,
      is: "over",
      limit: 90,
      unit: "°C",
    } as const;
    return {
      event: "meter_reading_confirmed",
      conditions: [{ kind: "reading", value: reading }],
    };
  };
  const save = (kind: RuleRefKind, value: string) =>
    rules.add(planner, at.site, {
      id: randomUUID(),
      ...breakdown(naming(kind, value)),
    });
  for (const kind of Object.keys(good) as RuleRefKind[]) {
    await view(save(kind, good[kind]));
    const field = actionNaming(kind, "") ? "actions" : "conditions";
    for (const value of [...bad[kind], randomUUID(), "P-3"])
      assert.deepEqual(
        await save(kind, value),
        { error: "invalid", field },
        `${kind} ${value}`,
      );
  }
  const { choices } = await view(rules.list(planner, at.site));
  assert.ok(choices);
  for (const kind of Object.keys(good) as RuleRefKind[]) {
    const offered = choices[kind].map((c) => c.id);
    assert.ok(offered.includes(good[kind]), kind);
    for (const id of bad[kind]) assert.ok(!offered.includes(id), kind);
  }

  const invalid = async (over: object, field: string) =>
    assert.deepEqual(
      await rules.add(planner, at.site, {
        id: randomUUID(),
        ...breakdown(),
        ...over,
      }),
      { error: "invalid", field },
    );
  const nobody = { kind: "notify", people: [], roles: [], crews: [] };
  await invalid({ actions: [] }, "actions");
  await invalid({ actions: [nobody] }, "actions");
  await invalid({ actions: [{ ...nobody, roles: ["Requester"] }] }, "actions");
  await invalid({ actions: [{ ...nobody, crews: [other.crew] }] }, "actions");
  await invalid({ actions: [{ ...nobody, kind: "close" }] }, "actions");
  await invalid({ event: "meter_reading_recorded" }, "event");
  await invalid({ event: "asset_created" }, "conditions");
  await invalid({ name: "  " }, "name");
  await invalid({ id: "one" }, "id");
});

test("something archived later shows as gone and leaves the list and a rename working", async () => {
  const at = await plant();
  const crews = { kind: "notify" as const, people: [], roles: [] };
  const id = await add(at.site, {
    conditions: [{ kind: "crew", value: at.crew }],
    actions: [{ ...crews, roles: ["Viewer"], crews: [at.crew] }],
  });
  await edit("site_crew", at.crew, { archived_at: new Date() });
  const rule = await ruleAt(at.site, id);
  assert.deepEqual(rule.refs, [
    { kind: "crew", id: at.crew, code: null, name: "Crew A", gone: true },
  ]);
  await view(rules.edit(planner, at.site, id, { ...rule, name: "Renamed" }));
  const renamed = await ruleAt(at.site, id);
  assert.equal(renamed.name, "Renamed");
  assert.deepEqual(
    await rules.edit(planner, at.site, id, {
      ...renamed,
      conditions: [...rule.conditions, { kind: "urgency", value: "high" }],
    }),
    { error: "invalid", field: "conditions" },
  );
});
