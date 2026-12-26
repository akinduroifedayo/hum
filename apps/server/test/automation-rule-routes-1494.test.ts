import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { serve } from "@hono/node-server";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type AgentKind,
  parseAgentWithKey,
  parseAutomationRules,
  parseRulePreview,
  type Role,
} from "@hum/session";
import { dispatchEvents } from "../src/notifications.ts";
import { automationSteps } from "./automation-steps.ts";
import {
  callHeaders,
  PASSWORD,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

type Headers = Record<string, string>;
type Body = Record<string, unknown>;

const isObject = (value: unknown): value is Body =>
  typeof value === "object" && value !== null && !Array.isArray(value);
function objectIn(value: unknown): Body {
  assert.ok(isObject(value), `not an object: ${JSON.stringify(value)}`);
  return value;
}

let h: SyncHarness;
let server: ReturnType<typeof serve>;
let origin: string;
let site: string;
let elsewhere: string;
let manager: Headers;
let siteAdmin: Headers;
/** One planner, signed in as the web app and as the phone. */
let browser: Headers;
let phone: Headers;

before(async () => {
  h = await startSyncHarness();
  server = serve({ fetch: h.app.fetch, port: 0, hostname: "127.0.0.1" });
  await new Promise((up) => server.once("listening", up));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  site = (await h.createSite("Example Mill", [])).id;
  elsewhere = (await h.createSite("Example Quarry", [])).id;
  const planner = await member("Sample Planner", site, "Planner");
  phone = await onPhone(planner);
  const signedIn = await fetch(`${origin}/api/auth/sign-in`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: "sample.planner@example.test",
      password: PASSWORD,
      client: "web",
      device_id: randomUUID(),
    }),
  });
  assert.equal(signedIn.status, 200, await signedIn.text());
  const cookie = signedIn.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie);
  browser = { cookie, origin };
  manager = await onPhone(await member("Sample Manager", site, "Manager"));
  siteAdmin = await onPhone(await member("Sample Admin", site, "Admin"));
});
after(async () => {
  server?.close();
  await h?.close();
});

async function join(person: string, at: string, ...roles: Role[]) {
  const { id } = await withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "site_member", {
      site_id: at,
      person_id: person,
      roles,
    }),
  );
  return id;
}
async function member(name: string, at: string, ...roles: Role[]) {
  const person = await h.person(name);
  await join(person, at, ...roles);
  return person;
}
const onPhone = async (person: string) =>
  h.bearer((await h.signIn(person)).token);

async function send(who: Headers, method: string, path: string, body?: string) {
  const res = await fetch(`${origin}${path}`, {
    method,
    headers: callHeaders(who),
    body,
  });
  const text = await res.text();
  assert.match(text, /^[{[]/, `${method} ${path} ${res.status} ${text}`);
  return {
    status: res.status,
    cache: res.headers.get("cache-control"),
    body: objectIn(JSON.parse(text)),
  };
}
const root = (at = site) => `/api/sites/${at}/automation-rules`;
const call = (
  who: Headers,
  method: string,
  path = "",
  body?: unknown,
  at = site,
) =>
  send(
    who,
    method,
    root(at) + path,
    body === undefined ? undefined : JSON.stringify(body),
  );

async function view(answer: ReturnType<typeof call>) {
  const { status, cache, body } = await answer;
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(cache, "no-store");
  return parseAutomationRules(body);
}
async function refused(
  answer: ReturnType<typeof call>,
  status: number,
  body: Body,
  why?: string,
) {
  const got = await answer;
  assert.deepEqual([got.status, got.body], [status, body], why);
  assert.equal(got.cache, "no-store", why);
}
async function changedBy(answer: ReturnType<typeof call>, by: string) {
  const { status, body } = await answer;
  assert.equal(status, 409);
  assert.deepEqual([body.error, body.by], ["automation_rule_changed", by]);
  assert.ok(Math.abs(Date.now() - Date.parse(String(body.at))) < 60_000);
}

const breakdown = (over: object = {}) => ({
  name: "Line 3 breakdowns",
  event: "work_order_created",
  conditions: [{ kind: "work_type", value: "breakdown" }],
  actions: [{ kind: "notify", people: [], roles: ["Manager"], crews: [] }],
  ...over,
});
async function add(over: object = {}, at = site, who = phone) {
  const id = randomUUID();
  await view(call(who, "POST", "", { id, ...breakdown(over) }, at));
  return id;
}
async function rule(id: string) {
  const found = (await view(call(phone, "GET"))).rules.find((r) => r.id === id);
  assert.ok(found);
  return found;
}
const order = async () =>
  (await view(call(phone, "GET"))).rules.map((r) => r.id);
async function previewKey(who: Headers, trigger: object) {
  const { status, cache, body } = await call(who, "POST", "/preview", trigger);
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(cache, "no-store");
  return parseRulePreview(body).key;
}
const stored = async () =>
  (
    await h.pool.query(
      `SELECT (SELECT json_agg(r ORDER BY r.id) FROM automation_rule r) AS rules,
              (SELECT count(*) FROM audit_entry WHERE table_name = 'automation_rule') AS entries`,
    )
  ).rows[0];

/** Every call but the list, on the rule `id`. */
const changes = (id: string): [string, string, unknown][] => [
  ["POST", "/preview", breakdown()],
  ["POST", "", { id: randomUUID(), ...breakdown() }],
  ["PUT", "/order", { from: [id], to: [id] }],
  ["PUT", `/${id}`, { version: 1, ...breakdown({ name: "Taken over" }) }],
  ["POST", `/${id}/switch-on`, { version: 1 }],
  ["POST", `/${id}/pause`, { version: 1 }],
  ["DELETE", `/${id}?version=1`, undefined],
];

test("a rule is added, previewed, switched on, paused, edited and moved from the web and the phone alike", async () => {
  for (const who of [browser, phone]) {
    const first = await add({}, site, who);
    const second = await add({ name: "Second" }, site, who);
    const stateOf = async (answer: ReturnType<typeof call>) =>
      (await view(answer)).rules.find((r) => r.id === first)?.state.kind;
    const on = {
      version: (await rule(first)).version,
      preview_key: await previewKey(who, breakdown()),
    };
    assert.equal(
      await stateOf(call(who, "POST", `/${first}/switch-on`, on)),
      "on",
    );
    const { version } = await rule(first);
    assert.equal(
      await stateOf(call(who, "POST", `/${first}/pause`, { version })),
      "paused",
    );
    const paused = await rule(first);
    assert.equal(
      await stateOf(
        call(who, "POST", `/${first.toUpperCase()}/switch-on`, {
          version: paused.version,
        }),
      ),
      "on",
      "a paused rule resumes without another preview",
    );
    await view(
      call(who, "PUT", `/${first}`, {
        version: (await rule(first)).version,
        ...breakdown({ name: "Renamed" }),
      }),
    );
    assert.equal((await rule(first)).name, "Renamed");
    const from = await order();
    const to = [second, ...from.filter((id) => id !== second)];
    const moved = await view(call(who, "PUT", "/order", { from, to }));
    assert.deepEqual(
      moved.rules.map((r) => r.id),
      to,
    );
  }
  const web = await call(browser, "GET");
  assert.deepEqual(web, await call(phone, "GET"));
  assert.ok(parseAutomationRules(web.body).choices);
});

test("only the site's Planners, Managers and Admins reach the rules", async () => {
  const id = await add();
  const calls: [string, string, unknown][] = [
    ["GET", "", undefined],
    ["GET", `/${id}/runs`, undefined],
    ...changes(id),
  ];
  const before = await stored();
  const reader = { status: 403, body: { error: "role_refused" } };
  const nothing = { status: 404, body: { error: "not_found" } };
  const people: [string, Headers, { status: number; body: Body }][] = [
    ["signed out", {}, { status: 401, body: { error: "signed_out" } }],
  ];
  for (const role of [
    "Viewer",
    "Technician",
    "Team lead",
    "Storekeeper",
    "Supervisor",
  ] as const)
    people.push([
      role,
      await onPhone(await member(`Sample ${role}`, site, role)),
      reader,
    ]);
  people.push(
    [
      "Requester",
      await onPhone(await member("Sample Requester", site, "Requester")),
      nothing,
    ],
    [
      "another site's Admin",
      await onPhone(await member("Sample Outsider", elsewhere, "Admin")),
      nothing,
    ],
  );
  for (const [who, headers, { status, body }] of people)
    for (const [method, path, sent] of calls)
      await refused(
        call(headers, method, path, sent),
        status,
        body,
        `${who} ${method} ${path}`,
      );
  for (const [method, path, sent] of calls)
    await refused(call(phone, method, path, sent, "not-a-site"), 404, {
      error: "not_found",
    });
  assert.deepEqual(await stored(), before);
  for (const who of [
    manager,
    siteAdmin,
    await onPhone(await h.person("Sample Company Manager", "Manager")),
  ])
    await add({}, site, who);
});

test("a call Hum can't read is refused with 400, and a rule that isn't the site's with 404", async () => {
  const id = await add();
  const far = await add({}, elsewhere, await onPhone(h.admin));
  const before = await stored();
  const invalid = (field: string) => ({ error: "invalid", field });
  const unread = { error: "bad_request" };
  for (const [method, path, answer] of [
    ["POST", "", invalid("id")],
    ["POST", "/preview", invalid("event")],
    ["PUT", "/order", unread],
    ["PUT", `/${id}`, unread],
    ["POST", `/${id}/pause`, unread],
    ["POST", `/${id}/switch-on`, unread],
  ] as const)
    for (const who of [browser, phone])
      for (const body of [undefined, "", "{", "null", "[]", '"text"', "7"])
        await refused(
          send(who, method, root() + path, body),
          400,
          answer,
          `${method} ${path} ${body}`,
        );
  for (const [over, field] of [
    [{ id: "one" }, "id"],
    [{ name: " " }, "name"],
    [{ event: "meter_reading_recorded" }, "event"],
    [{ conditions: [{ kind: "asset", value: randomUUID() }] }, "conditions"],
    [{ actions: [] }, "actions"],
  ] as const)
    await refused(
      call(phone, "POST", "", { id: randomUUID(), ...breakdown(over) }),
      400,
      invalid(field),
    );
  await refused(
    call(phone, "PUT", `/${id}`, { ...breakdown(), version: "1" }),
    400,
    unread,
  );
  for (const missing of [far, randomUUID(), "not-a-rule"])
    for (const [method, path, body] of changes(missing).slice(3))
      await refused(
        call(phone, method, path, body),
        404,
        { error: "not_found" },
        `${method} ${path}`,
      );
  assert.deepEqual(await stored(), before);
});

test("a call sent again lands once, and one made from an old view is refused with 409", async () => {
  const twice = async (method: string, path: string, body: unknown) => {
    const first = await call(browser, method, path, body);
    assert.equal(first.status, 200, JSON.stringify(first.body));
    const written = await stored();
    assert.deepEqual(await call(phone, method, path, body), first);
    assert.deepEqual(await stored(), written, `${method} ${path}`);
  };
  const id = randomUUID();
  const input = { id, ...breakdown() };
  const together = await Promise.all([
    call(browser, "POST", "", input),
    call(phone, "POST", "", input),
  ]);
  assert.deepEqual(
    together.map((r) => r.status),
    [200, 200],
  );
  await twice("POST", "", input);
  for (const [who, body] of [
    [phone, { ...input, name: "Other" }],
    [manager, input],
  ] as const)
    await refused(call(who, "POST", "", body), 400, {
      error: "invalid",
      field: "id",
    });

  await twice("PUT", `/${id}`, { version: 1, ...breakdown({ name: "Mine" }) });
  await changedBy(
    call(manager, "PUT", `/${id}`, {
      version: 1,
      ...breakdown({ name: "Theirs" }),
    }),
    "Sample Planner",
  );

  const from = await order();
  const to = [id, ...from.filter((other) => other !== id)];
  await twice("PUT", "/order", { from, to });
  await refused(
    call(manager, "PUT", "/order", { from, to: [...from].reverse() }),
    409,
    { error: "automation_order_changed" },
  );

  const { version } = await rule(id);
  await refused(call(phone, "POST", `/${id}/switch-on`, { version }), 409, {
    error: "preview_needed",
  });
  await twice("POST", `/${id}/switch-on`, {
    version,
    preview_key: await previewKey(browser, breakdown()),
  });
  const seen = { version: (await rule(id)).version };
  await twice("POST", `/${id}/pause`, seen);
  await view(
    call(manager, "POST", `/${id}/switch-on`, {
      version: (await rule(id)).version,
    }),
  );
  await changedBy(call(phone, "POST", `/${id}/pause`, seen), "Sample Manager");
});

test("after a restore only an Admin switches a rule on", async () => {
  const id = await add();
  const on = {
    version: (await rule(id)).version,
    preview_key: await previewKey(phone, breakdown()),
  };
  await h.pool.query("UPDATE sync_epoch SET id = gen_random_uuid()");
  for (const who of [browser, phone, manager])
    await refused(call(who, "POST", `/${id}/switch-on`, on), 403, {
      error: "admin_only",
    });
  await view(call(siteAdmin, "POST", `/${id}/switch-on`, on));
  assert.equal((await rule(id)).state.kind, "on");
});

test("one role that builds rules here is enough, and each change keeps the role that allowed it", async () => {
  /** The role on the entry of what `who` just did, and whether it is a company one. */
  const actedAs = async (who: Headers) => {
    const id = await add({}, site, who);
    await view(
      call(who, "PUT", `/${id}`, { version: 1, ...breakdown({ name: "B" }) }),
    );
    const { rows } = await h.pool.query(
      `SELECT DISTINCT actor_role AS role, actor_company_role AS company
       FROM audit_entry WHERE table_name = 'automation_rule' AND record_id = $1`,
      [id],
    );
    assert.equal(rows.length, 1);
    return [rows[0].role, rows[0].company];
  };
  let made = 0;
  const holding = async (roles: Role[], company?: Role) => {
    const person = await h.person(`Sample Holder ${++made}`, company);
    if (roles.length > 0) await join(person, site, ...roles);
    return onPhone(person);
  };
  for (const role of ["Planner", "Manager", "Admin"] as const) {
    assert.deepEqual(await actedAs(await holding([role])), [role, false]);
    for (const other of ["Technician", "Supervisor", "Viewer"] as const)
      for (const both of [
        [role, other],
        [other, role],
      ])
        assert.deepEqual(
          await actedAs(await holding(both)),
          [role, false],
          both.join(),
        );
  }
  assert.deepEqual(await actedAs(await holding([], "Admin")), ["Admin", true]);
  assert.deepEqual(await actedAs(await holding(["Technician"], "Manager")), [
    "Manager",
    true,
  ]);

  const away = await h.person("Sample Visitor");
  await join(away, site, "Technician");
  await join(away, elsewhere, "Admin");
  await refused(call(await onPhone(away), "GET"), 403, {
    error: "role_refused",
  });
});

test("a role taken away while the page is open ends every call", async () => {
  const id = await add();
  const person = await h.person("Sample Leaver");
  const membership = await join(person, site, "Planner", "Technician");
  const who = await onPhone(person);
  await view(call(who, "GET"));
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "site_member", membership, { roles: ["Technician"] }),
  );
  const before = await stored();
  const calls: [string, string, unknown][] = [
    ["GET", "", undefined],
    ["GET", `/${id}/runs`, undefined],
    ...changes(id),
  ];
  for (const [method, path, body] of calls)
    await refused(
      call(who, method, path, body),
      403,
      { error: "role_refused" },
      `${method} ${path}`,
    );
  assert.deepEqual(await stored(), before);
});

test("no answer or event holds what Hum keeps to itself about a rule", async () => {
  const id = await add({ conditions: [], event: "location_created" });
  await view(
    call(phone, "POST", `/${id}/switch-on`, {
      version: 1,
      preview_key: await previewKey(
        phone,
        breakdown({ conditions: [], event: "location_created" }),
      ),
    }),
  );
  const steps = await automationSteps(h.appPool, h.pool);
  const { id: hall } = await withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "location", { site_id: site, name: "Hall 9" }),
  );
  const { rows } = await h.pool.query(
    `SELECT r.switch_id, r.previewed, r.state_seq, e.rules_on, e.changes, e.payload
     FROM automation_rule r JOIN hum_event e ON e.record_id = $2 WHERE r.id = $1`,
    [id, hall],
  );
  const [kept] = rows;
  assert.deepEqual(kept.rules_on, [kept.switch_id]);
  const { rows: events } = await h.pool.query<{ id: string }>(
    "SELECT id FROM hum_event WHERE record_id = $1",
    [hall],
  );
  await steps.deliver(events.map((e) => e.id));
  await dispatchEvents(h.appPool);
  const admin = await onPhone(h.admin);
  const ran = await call(phone, "GET", `/${id}/runs`);
  assert.ok(Array.isArray(ran.body.runs));
  assert.equal(ran.body.runs.length, 1);
  await call(phone, "POST", `/${id}/pause`, await rule(id));
  await call(phone, "DELETE", `/${await add()}?version=1`);
  const exported = await fetch(`${origin}/api/sites/${site}/audit/exports`, {
    method: "POST",
    headers: callHeaders(admin),
    body: "{}",
  });
  assert.equal(exported.status, 200);
  const { rows: epoch } = await h.pool.query<{ id: string }>(
    "SELECT id FROM sync_epoch",
  );
  const install = epoch[0]?.id ?? assert.fail();
  const { key: agent } = await connect(admin, "agent", "Manager");
  const byTool = await Promise.all(
    [
      ["list_automation_rules", {}],
      ["list_automation_rule_runs", { rule_id: id }],
      ["list_audit_entries", {}],
    ].map(async ([name, more]) =>
      JSON.stringify(
        await mcp(agent, "tools/call", {
          name,
          arguments: { site_id: site, ...objectIn(more) },
        }),
      ),
    ),
  );
  const reads: [Headers, string][] = [
    [phone, root()],
    [phone, `${root()}/${id}/runs`],
    [admin, `/api/sites/${site}/audit?record=${id}`],
    [admin, `/api/sites/${site}/audit`],
    [admin, `/api/sites/${site}/audit?table=location&record=${hall}`],
    [admin, `/api/locations/${hall}/activity`],
    [admin, `/api/sites/${site}/delivery-log`],
    [phone, "/api/notifications"],
  ];
  const answers = [
    JSON.stringify([kept.changes, kept.payload]),
    await exported.text(),
    ...byTool,
    ...(await Promise.all(
      reads.map(async ([who, path]) => {
        const answer = await send(who, "GET", path);
        assert.equal(answer.status, 200, path);
        return JSON.stringify(answer.body);
      }),
    )),
  ];
  for (const text of answers) {
    assert.doesNotMatch(
      text,
      /\b(state_seq|switch_id|previewed|rules_on|facts)\b/,
    );
    for (const secret of [kept.switch_id, kept.previewed, install])
      assert.ok(!text.includes(secret));
  }
});

const MCP_VERSION = "2026-07-28";
async function mcp(who: Headers, method: string, params: Body = {}) {
  const res = await fetch(`${origin}/api/mcp`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": MCP_VERSION,
      "mcp-method": method,
      ...(typeof params.name === "string" ? { "mcp-name": params.name } : {}),
      ...who,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method,
      params: {
        ...params,
        _meta: {
          "io.modelcontextprotocol/protocolVersion": MCP_VERSION,
          "io.modelcontextprotocol/clientCapabilities": {},
        },
      },
    }),
  });
  assert.equal(res.status, 200, await res.clone().text());
  return objectIn(objectIn(await res.json()).result);
}

/** An outside program with a key, in `role` at the site. */
async function connect(admin: Headers, kind: AgentKind, role: Role) {
  const made = await send(
    admin,
    "POST",
    "/api/agents",
    JSON.stringify({
      kind,
      name: `Sample ${kind} ${role}`,
      acts_for_id: null,
      sites: [{ site_id: site, roles: [role] }],
      company_role: null,
    }),
  );
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const { agent, key } = parseAgentWithKey(made.body);
  return { id: agent.id, key: h.bearer(key.key) };
}

test("a key reads the rules its role may see, the same over MCP, and changes, previews and runs none", async () => {
  await add();
  await add({ name: "Second" });
  const admin = await onPhone(h.admin);
  const read = async (
    who: Headers,
    at = site,
    page: { limit?: number; cursor?: string } = {},
  ) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(page))
      query.set(key, String(value));
    const byKey = await call(who, "GET", `?${query}`, undefined, at);
    const result = await mcp(who, "tools/call", {
      name: "list_automation_rules",
      arguments: { site_id: at, ...page },
    });
    assert.ok(Array.isArray(result.content));
    const { text } = objectIn(result.content[0]);
    assert.ok(typeof text === "string");
    assert.deepEqual(JSON.parse(text), byKey.body);
    assert.equal(result.isError, byKey.status >= 400);
    return byKey;
  };
  const { rules } = (await call(phone, "GET")).body;
  assert.ok(Array.isArray(rules));
  for (const kind of ["agent", "integration"] as const) {
    const { id, key } = await connect(admin, kind, "Planner");
    const seen = await read(key);
    assert.equal(seen.status, 200);
    assert.deepEqual(
      seen.body,
      { rules, next_cursor: null },
      "every rule as a person reads it, without what they pick from",
    );
    const first = await read(key, site, { limit: 1 });
    assert.deepEqual(first.body.rules, rules.slice(0, 1));
    const { next_cursor: cursor } = first.body;
    assert.ok(typeof cursor === "string");
    const next = await read(key, site, { limit: 1, cursor });
    assert.deepEqual(next.body.rules, rules.slice(1, 2));
    const far = await read(key, elsewhere);
    assert.deepEqual([far.status, far.body.error], [404, "not_found"]);

    const before = await stored();
    const [target] = await order();
    for (const [method, path, body] of changes(target ?? "")) {
      const got = await call(key, method, path, body);
      assert.deepEqual(
        [got.status, got.body.error],
        [403, "not_yet_for_agents"],
        `${method} ${path}`,
      );
    }
    assert.deepEqual(await stored(), before);
    const { tools } = await mcp(key, "tools/list");
    assert.ok(Array.isArray(tools));
    assert.deepEqual(
      tools
        .map((tool) => objectIn(tool).name)
        .filter((name) => /automation/.test(String(name))),
      ["list_automation_rules", "list_automation_rule_runs"],
    );

    const { rows } = await h.pool.query<{ id: string }>(
      "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
      [site, id],
    );
    for (const [roles, status, error] of [
      [["Technician"], 403, "role_refused"],
      [["Requester"], 404, "not_found"],
      [["Technician", "Supervisor"], 403, "role_refused"],
      [["Technician", "Planner"], 200, undefined],
      [["Planner", "Technician"], 200, undefined],
      [["Manager"], 200, undefined],
    ] as const) {
      await withActor(h.pool, h.admin, (tx) =>
        updateRecord(tx, "site_member", rows[0]?.id ?? "", { roles }),
      );
      const now = await read(key);
      assert.deepEqual(
        [now.status, now.body.error],
        [status, error],
        roles.join(),
      );
    }
  }
});
