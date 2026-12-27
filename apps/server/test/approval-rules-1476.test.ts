import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import {
  createRecord,
  type RecordFields,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type ApprovalRulesView,
  type AuditPage,
  parseAgentWithKey,
  parseApprovalRules,
  type Role,
} from "@hum/session";
import { createAgentsService } from "../src/agents.ts";
import { firstApprovalRule } from "../src/approval-rules.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

let h: SyncHarness;
let site = "";
let elsewhere = "";
let manager = "";
let backup = "";
let viewer = "";
let requester = "";
let ended = "";
let companyManager = "";
let outsider = "";
let otherAdmin = "";
let agent = "";
let agentKey = "";
let plant = "";
let line = "";
let store = "";
let filler = "";
let pump = "";
let foreignLine = "";
const tokens = new Map<string, string>();

async function call(
  person: string,
  method: string,
  path: string,
  body?: unknown,
  at = site,
) {
  const res = await h.app.request(`/api/sites/${at}/${path}`, {
    method,
    headers: {
      ...h.bearer(tokens.get(person) ?? ""),
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, data: (await res.json()) as unknown };
}

const rules = (method: string, path = "", body?: unknown, person = h.admin) =>
  call(person, method, `approval-rules${path}`, body);

async function ok(
  sent: Promise<{ status: number; data: unknown }>,
): Promise<ApprovalRulesView> {
  const { status, data } = await sent;
  assert.equal(status, 200, JSON.stringify(data));
  return parseApprovalRules(data);
}

const rule = (over: object = {}) => ({
  name: "Big jobs",
  work_type: null,
  cost_over: null,
  location_id: null,
  asset_id: null,
  approver_person_id: manager,
  approver_role: null,
  backup_person_id: backup,
  forbid_own_request: false,
  ...over,
});

async function add(...names: string[]): Promise<ApprovalRulesView> {
  let view: ApprovalRulesView | undefined;
  for (const name of names) view = await ok(rules("POST", "", rule({ name })));
  assert.ok(view);
  return view;
}
const namesOf = (view: ApprovalRulesView) => view.rules.map((r) => r.name);

async function member(person: string, roles: Role[], at = site) {
  await withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "site_member", { site_id: at, person_id: person, roles }),
  );
}

async function setRoles(person: string, roles: Role[]) {
  const { rows } = await h.pool.query<{ id: string }>(
    "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
    [site, person],
  );
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "site_member", rows[0]?.id ?? "", { roles }),
  );
}

before(async () => {
  h = await startSyncHarness();
  manager = await h.person("Sample Manager");
  backup = await h.person("Sample Backup");
  viewer = await h.person("Sample Viewer");
  requester = await h.person("Sample Requester");
  ended = await h.person("Sample Ended");
  companyManager = await h.person("Sample Company Manager", "Manager");
  outsider = await h.person("Sample Outsider");
  otherAdmin = await h.person("Sample Other Admin");
  site = (await h.createSite("Example Mill", [manager], ["Manager"])).id;
  elsewhere = (await h.createSite("Example Elsewhere", [outsider], ["Manager"]))
    .id;
  await member(backup, ["Supervisor"]);
  await member(viewer, ["Viewer"]);
  await member(requester, ["Requester"]);
  await member(ended, ["Manager"]);
  await member(otherAdmin, ["Admin"], elsewhere);
  await withActor(h.pool, h.admin, async (tx) => {
    const place = async (
      table: "location" | "asset",
      name: string,
      fields: object = {},
    ) =>
      (
        await createRecord<RecordFields>(tx, table, {
          site_id: site,
          name,
          ...fields,
        })
      ).id;
    plant = await place("location", "Example Plant");
    line = await place("location", "Example Line", { parent_id: plant });
    store = await place("location", "Example Store", { parent_id: plant });
    filler = await place("asset", "Example Filler", { location_id: line });
    pump = await place("asset", "Example Pump", {
      location_id: line,
      parent_id: filler,
    });
    foreignLine = await place("location", "Example Far Line", {
      site_id: elsewhere,
    });
    await updateRecord(tx, "person", ended, {
      access_ended_at: new Date(),
      access_ended_by: h.admin,
    });
  });
  for (const person of [
    h.admin,
    manager,
    viewer,
    requester,
    outsider,
    otherAdmin,
  ])
    tokens.set(person, (await h.signIn(person)).token);
  const made = await createAgentsService({ pool: h.appPool }).add(h.admin, {
    name: "Example Agent",
    acts_for_id: null,
    sites: [{ site_id: site, roles: ["Planner"] }],
    company_role: null,
  });
  const added = parseAgentWithKey(made);
  agent = added.agent.id;
  agentKey = added.key.key;
});
after(() => h?.close());

beforeEach(async () => {
  for (const { id } of (await ok(rules("GET"))).rules)
    await ok(rules("DELETE", `/${id}`));
  await ok(rules("PATCH", "", { on: false }));
});

it("is off with no rules, and only the site's Admin sets it up", async () => {
  const fresh = await ok(
    call(otherAdmin, "GET", "approval-rules", undefined, elsewhere),
  );
  assert.equal(fresh.on, false);
  assert.deepEqual(fresh.rules, []);

  const view = await add("Big jobs");
  const id = view.rules[0]?.id ?? "";
  const writes: [string, string, unknown][] = [
    ["PATCH", "", { on: true }],
    ["POST", "", rule()],
    ["PUT", "/order", { from: [id], to: [id] }],
    ["PUT", `/${id}`, { ...rule({ name: "Taken over" }), version: 1 }],
    ["PATCH", `/${id}`, { enabled: false }],
    ["DELETE", `/${id}`, undefined],
  ];
  for (const person of [manager, viewer, otherAdmin])
    for (const [method, path, body] of writes) {
      const { status } = await rules(method, path, body, person);
      assert.ok(
        status === 403 || status === 404,
        `${method} ${path} ${status}`,
      );
    }
  assert.deepEqual(await ok(rules("GET")), view);

  const read = await ok(rules("GET", "", undefined, viewer));
  assert.deepEqual(read.rules, view.rules);
  assert.equal(read.choices, undefined, "only an Admin gets the people list");
  assert.equal((await rules("GET", "", undefined, outsider)).status, 404);
});

it("refuses a rule, place or person of another site", async () => {
  const id = (await add("Big jobs")).rules[0]?.id;
  for (const [method, path, body] of [
    ["PUT", `/${id}`, { ...rule(), version: 1 }],
    ["PATCH", `/${id}`, { enabled: false }],
    ["DELETE", `/${id}`, undefined],
  ] as const) {
    const res = await call(
      otherAdmin,
      method,
      `approval-rules${path}`,
      body,
      elsewhere,
    );
    assert.equal(res.status, 404, `${method} ${JSON.stringify(res.data)}`);
  }
  assert.deepEqual(
    (await rules("POST", "", rule({ location_id: foreignLine }))).data,
    { error: "invalid", field: "place" },
  );
  assert.deepEqual(
    (await rules("POST", "", rule({ approver_person_id: outsider }))).data,
    { error: "invalid", field: "approver" },
  );
  await assert.rejects(
    withActor(h.pool, h.admin, (tx) =>
      createRecord<RecordFields>(tx, "approval_rule", {
        ...rule({ location_id: foreignLine }),
        site_id: site,
        position: 9,
      }),
    ),
    /approval_rule_place_other_site/,
  );
});

it("takes only people who may decide at the site now", async () => {
  const { choices } = await ok(rules("GET"));
  assert.deepEqual(
    choices?.people.map((p) => [p.name, p.roles]),
    [
      ["Ada Admin", ["Admin"]],
      ["Sample Backup", ["Supervisor"]],
      ["Sample Company Manager", ["Manager"]],
      ["Sample Manager", ["Manager"]],
    ],
  );
  for (const person of [
    viewer,
    requester,
    ended,
    outsider,
    agent,
    randomUUID(),
  ])
    for (const [field, body] of [
      ["approver", rule({ approver_person_id: person })],
      ["backup", rule({ backup_person_id: person })],
    ] as const) {
      const { status, data } = await rules("POST", "", body);
      assert.equal(status, 400);
      assert.deepEqual(data, { error: "invalid", field });
    }
  const byRole = await ok(
    rules(
      "POST",
      "",
      rule({
        approver_person_id: null,
        approver_role: "Manager",
        backup_person_id: companyManager,
      }),
    ),
  );
  assert.deepEqual(byRole.rules[0]?.approver, {
    kind: "role",
    role: "Manager",
    holders: 2,
  });
});

it("shows when the person who decides no longer may", async () => {
  await add("Big jobs");
  await setRoles(manager, ["Viewer"]);
  try {
    const [shown] = (await ok(rules("GET"))).rules;
    assert.deepEqual(shown?.approver, {
      kind: "person",
      id: manager,
      name: "Sample Manager",
      can_decide: false,
    });
    assert.equal(shown?.backup.can_decide, true);
  } finally {
    await setRoles(manager, ["Manager"]);
  }
});

it("shows when the backup no longer may decide, and saves only with another", async () => {
  const [made] = (await add("Big jobs")).rules;
  await setRoles(backup, ["Viewer"]);
  try {
    const [shown] = (await ok(rules("GET"))).rules;
    assert.deepEqual(shown?.backup, {
      id: backup,
      name: "Sample Backup",
      can_decide: false,
    });
    const save = (over: object) =>
      rules("PUT", `/${made?.id}`, {
        ...rule({ name: "Bigger jobs", ...over }),
        version: shown?.version,
      });
    const kept = await save({});
    assert.equal(kept.status, 400);
    assert.deepEqual(kept.data, { error: "invalid", field: "backup" });
    const [saved] = (await ok(save({ backup_person_id: companyManager })))
      .rules;
    assert.equal(saved?.backup.can_decide, true);
  } finally {
    await setRoles(backup, ["Supervisor"]);
  }
});

it("applies the first rule in the list that matches, once the site is on", async () => {
  for (const over of [
    { name: "Dear pump work", asset_id: filler, cost_over: 1000 },
    { name: "Safety on the line", location_id: line, work_type: "safety" },
    { name: "Dear plant work", location_id: plant, cost_over: 500 },
  ])
    await ok(rules("POST", "", rule(over)));
  const first = async (work: object) =>
    (
      await firstApprovalRule(h.appPool, site, {
        work_type: "corrective",
        estimated_cost: null,
        location_id: line,
        asset_id: null,
        ...work,
      })
    )?.rule.name ?? null;

  const dear = { asset_id: pump, estimated_cost: 1000.01 };
  assert.equal(await first(dear), null, "the site is off");
  await ok(rules("PATCH", "", { on: true }));
  assert.equal(await first(dear), "Dear pump work");
  assert.equal(
    await first({ ...dear, estimated_cost: 1000 }),
    "Dear plant work",
  );
  assert.equal(
    await first({ ...dear, estimated_cost: 1000, work_type: "safety" }),
    "Safety on the line",
  );
  assert.equal(
    await first({ location_id: store, estimated_cost: 501 }),
    "Dear plant work",
  );
  assert.equal(await first({ location_id: store, estimated_cost: 500 }), null);
  assert.equal(await first({ location_id: store, work_type: "safety" }), null);
  assert.equal(await first({ asset_id: pump }), null, "no cost was typed");

  const { rules: list } = await ok(rules("GET"));
  await ok(rules("PATCH", `/${list[0]?.id}`, { enabled: false }));
  assert.equal(await first(dear), "Dear plant work", "a rule that is off");
});

it("changes no work order when the rules change", async () => {
  await withActor(h.pool, h.admin, (tx) =>
    createRecord<RecordFields>(tx, "work_order", {
      site_id: site,
      location_id: line,
      title: "Example Belt Change",
      status: "approved",
      work_type: "corrective",
      urgency: "normal",
      priority: 3,
      target_from: new Date(),
      finish_by: new Date(Date.now() + 86_400_000),
    }),
  );
  const orders = async () =>
    (await h.pool.query("SELECT * FROM work_order ORDER BY id")).rows;
  const before = await orders();
  await ok(rules("PATCH", "", { on: true }));
  const { rules: list } = await add("Everything", "Again");
  await ok(rules("PATCH", `/${list[0]?.id}`, { enabled: false }));
  await ok(rules("DELETE", `/${list[1]?.id}`));
  await ok(rules("PATCH", "", { on: false }));
  assert.deepEqual(await orders(), before);
});

it("keeps one order through moves made at the same time", async () => {
  const { rules: list } = await add("A", "B", "C", "D");
  const from = list.map((r) => r.id);
  const [a, b, c, d] = from;
  const moves = await Promise.all(
    [
      [b, a, c, d],
      [a, b, d, c],
      [d, a, b, c],
    ].map((to) => rules("PUT", "/order", { from, to })),
  );
  assert.deepEqual(moves.map((m) => m.status).sort(), [200, 409, 409]);
  const won = moves.find((m) => m.status === 200);
  assert.deepEqual(await ok(rules("GET")), parseApprovalRules(won?.data));
  for (const lost of moves.filter((m) => m.status === 409))
    assert.deepEqual(lost.data, { error: "approval_order_changed" });

  assert.equal((await rules("PUT", "/order", { from, to: [a] })).status, 400);
  const added = await Promise.all([
    rules("POST", "", rule({ name: "E" })),
    rules("POST", "", rule({ name: "F" })),
  ]);
  assert.deepEqual(
    added.map((r) => r.status),
    [200, 200],
  );
  await ok(rules("DELETE", `/${b}`));
  const { rows } = await h.pool.query<{ position: number }>(
    `SELECT position FROM approval_rule
     WHERE site_id = $1 AND deleted_at IS NULL ORDER BY position`,
    [site],
  );
  assert.deepEqual(
    rows.map((r) => r.position),
    [1, 2, 3, 4, 5],
  );
});

it("puts a saved rule above the one named, wherever that one is by then", async () => {
  const [inspection, all] = (await add("Inspection", "All")).rules;
  // Someone else moves All to the top while a new rule is being typed.
  await ok(
    rules("PUT", "/order", {
      from: [inspection?.id, all?.id],
      to: [all?.id, inspection?.id],
    }),
  );
  const added = await ok(
    rules("POST", "", { ...rule({ name: "Safety" }), above: all?.id }),
  );
  assert.deepEqual(namesOf(added), ["Safety", "All", "Inspection"]);

  const safety = added.rules[0];
  const save = (of: typeof safety, above: string | undefined, over = {}) =>
    rules("PUT", `/${of?.id}`, {
      ...rule({ name: of?.name, ...over }),
      version: of?.version,
      above,
    });
  const kept = await ok(save(safety, inspection?.id));
  assert.deepEqual(
    namesOf(kept),
    ["Safety", "All", "Inspection"],
    "a rule already above it stays where it is",
  );
  const moved = await ok(save(kept.rules[2], all?.id, { cost_over: 50 }));
  assert.deepEqual(namesOf(moved), ["Safety", "Inspection", "All"]);
  assert.equal(moved.rules[1]?.cost_over, 50);
});

it("changes nothing when the rule to go above is gone", async () => {
  const [kept, gone] = (await add("Kept", "Gone")).rules;
  await ok(rules("DELETE", `/${gone?.id}`));
  const before = await ok(rules("GET"));
  for (const sent of [
    rules("POST", "", { ...rule({ name: "New" }), above: gone?.id }),
    rules("PUT", `/${kept?.id}`, {
      ...rule({ name: "Renamed" }),
      version: kept?.version,
      above: gone?.id,
    }),
  ]) {
    const { status, data } = await sent;
    assert.equal(status, 409, JSON.stringify(data));
    assert.deepEqual(data, { error: "approval_order_changed" });
  }
  const wrong = await rules("POST", "", { ...rule(), above: 1 });
  assert.equal(wrong.status, 400);
  assert.deepEqual(await ok(rules("GET")), before);
});

describe("an add sent again after its answer was lost", () => {
  const creates = async (id: string) =>
    (
      await h.pool.query(
        `SELECT 1 FROM audit_entry
         WHERE table_name = 'approval_rule' AND record_id = $1 AND action = 'create'`,
        [id],
      )
    ).rows.length;

  it("adds the rule once, where it was put, and leaves later edits alone", async () => {
    const [all] = (await add("All")).rules;
    const id = randomUUID();
    const body = { ...rule({ name: "Safety", cost_over: 99.5 }), id };
    const sent = { ...body, above: all?.id };
    const first = await ok(rules("POST", "", sent));
    assert.deepEqual(namesOf(first), ["Safety", "All"]);
    assert.equal(first.rules[0]?.id, id);
    assert.deepEqual(await ok(rules("POST", "", sent)), first);
    assert.equal(await creates(id), 1);

    await ok(
      rules("PUT", `/${id}`, { ...body, name: "Safety jobs", version: 1 }),
    );
    const again = await ok(rules("POST", "", sent));
    assert.deepEqual(namesOf(again), ["Safety jobs", "All"]);

    await ok(rules("DELETE", `/${all?.id}`));
    assert.deepEqual(namesOf(await ok(rules("POST", "", sent))), [
      "Safety jobs",
    ]);
    await ok(rules("DELETE", `/${id}`));
    const gone = await rules("POST", "", sent);
    assert.equal(gone.status, 404);
    assert.deepEqual((await ok(rules("GET"))).rules, []);
  });

  it("adds once when both arrive together, and twice under two ids", async () => {
    const id = randomUUID();
    const both = await Promise.all([
      rules("POST", "", { ...rule(), id }),
      rules("POST", "", { ...rule(), id }),
    ]);
    assert.deepEqual(
      both.map((r) => r.status),
      [200, 200],
    );
    assert.equal((await ok(rules("GET"))).rules.length, 1);
    const other = await ok(rules("POST", "", { ...rule(), id: randomUUID() }));
    assert.deepEqual(namesOf(other), ["Big jobs", "Big jobs"]);
    assert.equal((await rules("POST", "", { ...rule(), id: "1" })).status, 400);
  });

  it("refuses the id for anything but the same add", async () => {
    const [all] = (await add("All")).rules;
    const id = randomUUID();
    const before = await ok(rules("POST", "", { ...rule(), id }));
    const taken = { error: "id_taken" };
    for (const body of [
      { ...rule({ name: "Bigger jobs" }), id },
      { ...rule({ cost_over: 5 }), id },
      { ...rule(), id, above: all?.id },
    ]) {
      const { status, data } = await rules("POST", "", body);
      assert.equal(status, 409);
      assert.deepEqual(data, taken);
    }
    const far = {
      ...rule({
        approver_person_id: outsider,
        backup_person_id: companyManager,
      }),
      id,
    };
    const { status, data } = await call(
      otherAdmin,
      "POST",
      "approval-rules",
      far,
      elsewhere,
    );
    assert.equal(status, 409);
    assert.deepEqual(data, taken, "nothing about the other site's rule");
    assert.deepEqual(await ok(rules("GET")), before);
    assert.equal(await creates(id), 1);
  });
});

it("refuses a save over someone else's change, but not over a move", async () => {
  const [one, two] = (await add("One", "Two")).rules;
  const path = `/${two?.id}`;
  const version = two?.version;
  await ok(
    rules("PUT", "/order", {
      from: [one?.id, two?.id],
      to: [two?.id, one?.id],
    }),
  );
  await ok(rules("PATCH", path, { enabled: false }));
  const saved = await ok(
    rules("PUT", path, { ...rule({ name: "Two b" }), version }),
  );
  assert.deepEqual(namesOf(saved), ["Two b", "One"]);
  assert.equal(saved.rules[0]?.enabled, false);

  const late = await rules("PUT", path, {
    ...rule({ name: "Two c" }),
    version,
  });
  assert.equal(late.status, 409);
  const clash = late.data as { error: string; by: string; at: string };
  assert.equal(clash.error, "approval_rule_changed");
  assert.equal(clash.by, "Ada Admin");
  assert.ok(Math.abs(Date.parse(clash.at) - Date.now()) < 60_000);
  assert.deepEqual(namesOf(await ok(rules("GET"))), ["Two b", "One"]);
});

it("keeps every change in the audit trail with who, their role, and both values", async () => {
  const { rows: from } = await h.pool.query<{ id: string }>(
    "SELECT coalesce(max(id), 0) AS id FROM audit_entry",
  );
  await ok(rules("PATCH", "", { on: true }));
  const [one, two] = (await add("One", "Two")).rules;
  await ok(
    rules("PUT", `/${two?.id}`, {
      ...rule({
        name: "Two",
        cost_over: 5000,
        approver_person_id: null,
        approver_role: "Manager",
      }),
      version: two?.version,
    }),
  );
  await ok(
    rules("PUT", "/order", {
      from: [one?.id, two?.id],
      to: [two?.id, one?.id],
    }),
  );
  await ok(rules("DELETE", `/${one?.id}`));

  const { rows } = await h.pool.query<{ by: string; role: string }>(
    `SELECT DISTINCT created_by AS by, actor_role AS role FROM audit_entry
     WHERE id > $1 AND table_name IN ('site', 'approval_rule')`,
    [from[0]?.id],
  );
  assert.deepEqual(rows, [{ by: h.admin, role: "Admin" }]);

  const { data } = await call(
    h.admin,
    "GET",
    `audit?${new URLSearchParams({ table: "site", record: site })}`,
  );
  const shown = (data as AuditPage).entries.slice(0, 7);
  assert.deepEqual(
    shown.map((e) => e.action),
    [
      "Approval rule “One” removed",
      "Approval rule “One” moved in the list",
      "Approval rule “Two” moved in the list",
      "Approval rule “Two” changed",
      "Approval rule “Two” added",
      "Approval rule “One” added",
      shown[6]?.action,
    ],
  );
  assert.deepEqual(shown[3]?.fields, [
    { name: "Who decides", before: "Sample Manager", after: null },
    { name: "Role that decides", before: null, after: "Manager" },
    { name: "Estimated cost over", before: null, after: "5000.00" },
  ]);
  assert.deepEqual(shown[6]?.fields, [
    { name: "Approval rules on", before: "No", after: "Yes" },
  ]);
});

it("lets an agent's key read the rules and change none", async () => {
  await add("Big jobs", "Small jobs");
  tokens.set(agent, agentKey);
  const view = await ok(rules("GET", "", undefined, agent));
  assert.deepEqual(namesOf(view), ["Big jobs", "Small jobs"]);
  const page = await ok(rules("GET", "?limit=1", undefined, agent));
  assert.deepEqual(namesOf(page), ["Big jobs"]);
  assert.equal(view.choices, undefined);
  assert.equal((await rules("POST", "", rule(), agent)).status, 403);
  const far = await call(agent, "GET", "approval-rules", undefined, elsewhere);
  assert.equal(far.status, 404);
  try {
    for (const role of ["Viewer", "Technician", "Manager"] as const) {
      await setRoles(agent, [role]);
      const seen = await ok(rules("GET", "", undefined, agent));
      assert.deepEqual(namesOf(seen), ["Big jobs", "Small jobs"], role);
    }
    await setRoles(agent, ["Requester"]);
    assert.equal((await rules("GET", "", undefined, agent)).status, 404);
  } finally {
    await setRoles(agent, ["Planner"]);
  }
});
