import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  after,
  before,
  beforeEach,
  describe,
  it,
  type TestContext,
} from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import type {
  PrivateAddressesAnswer,
  Role,
  WebhookAccounts,
  WebhookDetail,
  WebhookList,
  WebhookSecretIssued,
  WebhookSettings,
  WebhookView,
} from "@hum/session";
import { Hono } from "hono";
import { createApp } from "../src/app.ts";
import { ROUTE_RULES } from "../src/permissions.ts";
import { createRouteGate } from "../src/route-gate.ts";
import { mountWebhookRoutes } from "../src/webhook-routes.ts";
import {
  createWebhookSaveCheck,
  type WebhookSaveCheckResult,
} from "../src/webhook-send.ts";
import { createWebhookSetup, type WebhookSetup } from "../src/webhook-setup.ts";
import { startServer } from "./server-process.ts";
import {
  callHeaders,
  count,
  PASSWORD,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

// The Admin routes for webhooks (#1490), through the app on PostgreSQL. No
// name is looked up and nothing is dialled. Invented data: Example Foods Ltd.

type Headers = Record<string, string>;
type Call = readonly [method: string, path: string, body?: unknown];

const HOUR = 60 * 60_000;
const canary = () => `canary${randomBytes(12).toString("hex")}`;

describe("webhook routes", () => {
  let h: SyncHarness;
  let home: string;
  let east: string;
  let ada: Headers;
  let lineWatch: string;

  const secretKey = randomBytes(32);
  let clock = new Date();
  let checks = 0;
  let check: () => WebhookSaveCheckResult | Promise<WebhookSaveCheckResult>;
  let reached: string[] = [];
  let app: ReturnType<typeof createApp>;

  function appWith(
    options: Partial<Parameters<typeof createWebhookSetup>[0]> = {},
  ) {
    const setup = createWebhookSetup({
      pool: h.appPool,
      statement: { stated: "self_host" },
      secretKey,
      check: async () => {
        checks++;
        return check();
      },
      now: () => clock,
      ...options,
    });
    return createApp({
      checkDatabase: async () => ({ version: "test" }),
      services: {
        ...services(h.appPool),
        webhookSetup: new Proxy(setup, {
          get(target, name: keyof WebhookSetup) {
            reached.push(name);
            return target[name];
          },
        }),
      },
    });
  }

  /** One call, whose answer is never to be kept, whatever it is. */
  async function send(
    who: Headers,
    [method, path, body]: Call,
    to: { request: typeof app.request } = app,
  ) {
    const res = await to.request(`http://hum.test${path}`, {
      method,
      headers: callHeaders(who),
      ...(method === "GET" ? {} : { body: JSON.stringify(body ?? {}) }),
    });
    assert.equal(
      res.headers.get("cache-control"),
      "no-store",
      `${method} ${path}`,
    );
    const text = await res.text();
    return { status: res.status, text };
  }
  async function ask<T = unknown>(who: Headers, ...call: Call) {
    const { status, text } = await send(who, call);
    return { status, body: JSON.parse(text) as T };
  }
  async function ok<T>(...call: Call): Promise<T> {
    const { status, body } = await ask<T>(ada, ...call);
    assert.equal(status, 200, JSON.stringify(body));
    return body;
  }
  const at = (rest = "", site = home) => `/api/sites/${site}/webhooks${rest}`;

  const wanted = (over: Partial<WebhookSettings> = {}): WebhookSettings => ({
    name: "Line board",
    address: "https://hooks.example.test/in",
    events: ["work_order_created"],
    account: { id: lineWatch },
    ...over,
  });
  const made = async (over: Partial<WebhookSettings> = {}) =>
    ok<WebhookSecretIssued>("POST", at(), {
      ...wanted(over),
      intent: randomUUID(),
    });

  /** The ten routes, as an Admin would call each. */
  const everyCall = (on: WebhookView, off: string, site = home): Call[] => {
    const change = () => ({ ...wanted(), intent: randomUUID() });
    const intent = randomUUID();
    return [
      ["GET", at("", site)],
      ["GET", at("/accounts", site)],
      ["GET", at("/private-addresses", site)],
      [
        "PUT",
        at("/private-addresses", site),
        { intent, private_addresses: "https", version: 0 },
      ],
      ["GET", at(`/${on.id}`, site)],
      ["POST", at("", site), change()],
      ["PUT", at(`/${on.id}`, site), { ...change(), version: on.version }],
      ["POST", at(`/${on.id}/new-secret`, site), { intent: randomUUID() }],
      ["POST", at(`/${off}/switch-on`, site), { intent: randomUUID() }],
      ["DELETE", at(`/${on.id}?intent=${randomUUID()}`, site)],
    ];
  };

  const asAda = <T>(run: Parameters<typeof withActor<T>>[2]) =>
    withActor(h.pool, h.admin, run);
  async function roles(person: string, site: string, held: Role[]) {
    await asAda(async (tx) => {
      const { rows } = await tx.client.query<{ id: string }>(
        "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2 AND deleted_at IS NULL",
        [site, person],
      );
      const fields = { site_id: site, person_id: person, roles: held };
      if (rows[0]) await updateRecord(tx, "site_member", rows[0].id, fields);
      else await createRecord(tx, "site_member", fields);
    });
  }
  const signedIn = async (person: string) =>
    h.bearer((await h.signIn(person)).token);
  async function keyOf(kind: "agent" | "integration", role: Role) {
    const res = await app.request("http://hum.test/api/agents", {
      method: "POST",
      headers: callHeaders(ada),
      body: JSON.stringify({
        kind,
        name: `${kind} ${role}`,
        acts_for_id: null,
        sites: [{ site_id: home, roles: [role] }],
        company_role: null,
      }),
    });
    const text = await res.text();
    assert.equal(res.status, 201, text);
    const { agent, key } = JSON.parse(text);
    return {
      id: agent.id as string,
      headers: { authorization: `Bearer ${key.key}` },
    };
  }
  /** A webhook as a restore leaves it: its settings, off, and no secret. */
  async function restored() {
    const id = randomUUID();
    await asAda((tx) =>
      createRecord(tx, "webhook", {
        id,
        site_id: home,
        name: "Line board",
        address: "https://hooks.example.test/in",
        events: ["work_order_created"],
        address_host: "hooks.example.test",
        address_needs: "nothing",
        account_id: lineWatch,
        last_intent: id,
        off_reason: "restore",
        off_since: new Date("2026-12-24T07:00:00Z"),
      }),
    );
    return id;
  }

  /** Every change to a record leaves an audit entry, so none means no write. */
  async function writesNothing<T>(run: () => Promise<T>): Promise<T> {
    const entries = () =>
      count(
        h.pool,
        `SELECT (SELECT count(*) FROM audit_entry) + (SELECT count(*) FROM webhook)
              + (SELECT count(*) FROM webhook_secret) AS n`,
      );
    const before = await entries();
    const answer = await run();
    assert.equal(await entries(), before, "nothing is written");
    return answer;
  }

  function printedBy(t: TestContext): () => string {
    const printed: string[] = [];
    for (const stream of [process.stdout, process.stderr]) {
      const write = stream.write.bind(stream);
      t.mock.method(stream, "write", ((...args: Parameters<typeof write>) => {
        printed.push(String(args[0]));
        return write(...args);
      }) as typeof stream.write);
    }
    return () => printed.join("");
  }

  before(async () => {
    h = await startSyncHarness();
    app = appWith();
    ada = await signedIn(h.admin);
    home = (await h.pool.query("SELECT id FROM site")).rows[0].id;
    east = (await h.createSite("East Plant", [])).id;
    lineWatch = (await keyOf("integration", "Planner")).id;
  });
  after(() => h?.close());
  beforeEach(() => {
    clock = new Date();
    checks = 0;
    check = () => ({ outcome: "ok", needs: "nothing" });
    app = appWith();
    reached = [];
  });

  it("opens every route to the site's Admins and to nobody else", async () => {
    const { webhook } = await made();
    const off = await restored();

    const refused: [
      who: string,
      headers: Headers,
      status: number,
      code: string,
    ][] = [["signed out", {}, 401, "signed_out"]];
    for (const role of [
      "Requester",
      "Viewer",
      "Technician",
      "Team lead",
      "Planner",
      "Storekeeper",
      "Supervisor",
      "Manager",
    ] as const) {
      const person = await h.person(`A ${role}`);
      await roles(person, home, [role]);
      const [status, code] =
        role === "Requester"
          ? ([404, "not_found"] as const)
          : ([403, "role_refused"] as const);
      refused.push([role, await signedIn(person), status, code]);
    }
    const elsewhere = await h.person("East Admin");
    await roles(elsewhere, east, ["Admin"]);
    refused.push(["East Admin", await signedIn(elsewhere), 404, "not_found"]);
    for (const kind of ["agent", "integration"] as const) {
      const { headers } = await keyOf(kind, "Admin");
      refused.push([kind, headers, 403, "person_only"]);
    }

    const post = (path: string, who: Headers, body: object) =>
      app.request(`http://hum.test${path}`, {
        method: "POST",
        headers: callHeaders(who),
        body: JSON.stringify(body),
      });
    const invited = await post(`/api/sites/${home}/guests`, ada, {
      name: "Gus Guest",
      email: "gus@example.test",
      ends_on: "2030-01-01",
    });
    const { link } = (await invited.json()) as { link: { token: string } };
    const used = await post(
      `/api/links/${link.token}`,
      {},
      {
        password: PASSWORD,
        client: "phone",
        device_id: randomUUID(),
      },
    );
    const { token } = (await used.json()) as { token: string };
    assert.ok(token, "the guest is signed in");
    refused.push(["guest", h.bearer(token), 404, "not_found"]);

    reached = [];
    checks = 0;
    await writesNothing(async () => {
      for (const [who, headers, status, code] of refused)
        for (const call of everyCall(webhook, off)) {
          const answer = await ask<{ error: string }>(headers, ...call);
          const name = `${call[0]} ${call[1]} as ${who}`;
          assert.deepEqual(
            [answer.status, answer.body.error],
            [status, code],
            name,
          );
        }
    });
    assert.deepEqual(reached, [], "the gate refuses before the service");
    assert.equal(checks, 0);

    const priya = await h.person("Priya Natarajan");
    await roles(priya, home, ["Admin"]);
    const headers = await signedIn(priya);
    for (const [method, path, body] of everyCall(webhook, off)) {
      const { status, text } = await send(headers, [method, path, body]);
      assert.equal(status, 200, `${method} ${path}: ${text}`);
    }
  });

  it("asks for the Set up webhooks row on each route, reads too", () => {
    const rules = Object.entries(ROUTE_RULES).filter(([route]) =>
      /\/webhooks(?:\/|$)/.test(route),
    );
    assert.equal(rules.length, 16);
    for (const [route, rule] of rules)
      assert.deepEqual(
        rule,
        { kind: "action", action: "setUpWebhooks" },
        route,
      );
  });

  it("keeps an agent out at its own gate, whatever let it through before", async () => {
    const bare = new Hono();
    const { middleware, routes } = createRouteGate(bare, {
      pool: h.appPool,
      identify: async () => ({
        identity: { person_id: h.admin, device_id: h.admin, client: "web" },
        agent: true,
      }),
      endedGuest: async (c) => c.json({ error: "signed_out" }, 401),
    });
    bare.use("/api/*", middleware);
    mountWebhookRoutes(
      routes,
      new Proxy({} as WebhookSetup, {
        get: (_, name) => assert.fail(`${String(name)} ran for an agent`),
      }),
    );
    const { webhook } = await made();
    for (const call of everyCall(webhook, webhook.id)) {
      const { status, text } = await send({}, call, bare);
      assert.deepEqual(
        [status, JSON.parse(text)],
        [403, { error: "role_refused" }],
        `${call[0]} ${call[1]}`,
      );
    }
  });

  it("answers its fixed paths before a webhook's id", async () => {
    const { accounts } = await ok<WebhookAccounts>("GET", at("/accounts"));
    assert.ok(accounts.some(({ id }) => id === lineWatch));
    const { setting } = await ok<PrivateAddressesAnswer>(
      "GET",
      at("/private-addresses"),
    );
    assert.ok(setting);
    const change = {
      intent: randomUUID(),
      private_addresses: "http",
      version: setting.version,
    };
    assert.deepEqual(await ok("PUT", at("/private-addresses"), change), {
      setting: { private_addresses: "http", version: setting.version + 1 },
      replayed: false,
    });
    assert.partialDeepStrictEqual(
      await ok("PUT", at("/private-addresses"), change),
      { replayed: true },
    );
  });

  it("takes only a body of the right shape, and repeats none of another", async () => {
    const { webhook } = await made();
    const intent = randomUUID();
    const create = { ...wanted(), intent };
    const edit = { ...create, version: webhook.version };
    const setting = { intent, private_addresses: "https", version: 0 };
    const hook = at(`/${webhook.id}`);
    const secret = canary();
    const without = (body: object, field: string) =>
      Object.fromEntries(Object.entries(body).filter(([k]) => k !== field));

    const bad: Call[] = [];
    const extra = [
      { install: "self_host" },
      { key: secret },
      { secret },
      {
        policy: {
          statement: { stated: "self_host" },
          privateAddresses: "http",
        },
      },
      { off: null },
      { off_reason: null },
      { address_needs: "nothing" },
      { site_id: east },
    ];
    for (const [method, path, body] of [
      ["POST", at(), create],
      ["PUT", hook, edit],
      ["POST", `${hook}/new-secret`, { intent }],
      ["POST", `${hook}/switch-on`, { intent }],
      ["PUT", at("/private-addresses"), setting],
    ] as const) {
      for (const field of Object.keys(body))
        bad.push([method, path, without(body, field)]);
      for (const more of extra) bad.push([method, path, { ...body, ...more }]);
      for (const other of [null, [], [body], secret, 1, true])
        bad.push([method, path, other]);
      for (const wrong of [null, 1, secret, "", {}, [intent]])
        bad.push([method, path, { ...body, intent: wrong }]);
    }
    for (const over of [
      { name: 1 },
      { name: `${secret}\0` },
      { name: `${secret}\ud800` },
      { address: null },
      { address: { href: secret } },
      { events: secret },
      { events: [secret, 1] },
      { events: { 0: secret } },
      { account: null },
      { account: secret },
      { account: {} },
      { account: { id: 1 } },
      { account: { role: ["Admin"] } },
      { account: { id: lineWatch, role: "Admin" } },
      { account: { id: lineWatch, kind: secret } },
    ])
      bad.push(
        ["POST", at(), { ...create, ...over }],
        ["PUT", hook, { ...edit, ...over }],
      );
    for (const version of ["1", 1.5, -1, null, 2 ** 60])
      bad.push(
        ["PUT", hook, { ...edit, version }],
        ["PUT", at("/private-addresses"), { ...setting, version }],
      );
    for (const over of [
      { private_addresses: secret },
      { private_addresses: true },
      { confirmed: webhook.id },
      { confirmed: [secret] },
    ])
      bad.push(["PUT", at("/private-addresses"), { ...setting, ...over }]);
    bad.push(
      ["DELETE", hook, { intent }],
      ["DELETE", `${hook}?intent=${secret}`],
      ["DELETE", `${hook}?intent=${intent}&install=cloud`],
      ["POST", at(), { ...create, name: secret.repeat(4000) }],
    );

    reached = [];
    await writesNothing(async () => {
      for (const call of bad) {
        const { status, text } = await send(ada, call);
        assert.deepEqual(
          [status, text],
          [400, '{"error":"bad_request"}'],
          `${call[0]} ${call[1]} ${JSON.stringify(call[2])?.slice(0, 300)}`,
        );
      }
      // Sent in pieces, a body says nothing of its size.
      for (const body of [
        `{"name":"${secret}`,
        JSON.stringify({ ...create, name: secret.repeat(4000) }),
      ]) {
        const res = await app.request(
          new Request(`http://hum.test${at()}`, {
            method: "POST",
            headers: callHeaders(ada),
            body: new Blob([body]).stream(),
            duplex: "half",
          } as RequestInit),
        );
        assert.deepEqual(
          [res.status, await res.text()],
          [400, '{"error":"bad_request"}'],
        );
      }
    });
    assert.deepEqual(reached, []);
  });

  it("gives each refusal its status, and what the web needs to word it", async () => {
    const { webhook } = await made();
    const create = (over: Partial<WebhookSettings> = {}) =>
      ask(ada, "POST", at(), { ...wanted(over), intent: randomUUID() });
    assert.deepEqual(await create({ name: " " }), {
      status: 400,
      body: { error: "invalid", field: "name", problem: "blank" },
    });
    assert.deepEqual(await create({ account: { id: randomUUID() } }), {
      status: 409,
      body: { error: "account_unavailable" },
    });
    check = () => ({
      outcome: "refused",
      reason: "certificate",
      problem: "expired",
      expiredAt: new Date("2026-12-02T00:00:00Z"),
    });
    assert.deepEqual(await create(), {
      status: 400,
      body: {
        error: "address_refused",
        reason: "certificate",
        problem: "expired",
        expired_at: "2026-12-02T00:00:00.000Z",
      },
    });
    check = () => ({ outcome: "no_answer" });
    assert.deepEqual(await create(), {
      status: 503,
      body: { error: "address_no_answer" },
    });
    assert.partialDeepStrictEqual(
      await ask(ada, "PUT", at(`/${webhook.id}`), {
        ...wanted(),
        version: webhook.version + 1,
        intent: randomUUID(),
      }),
      { status: 409, body: { error: "changed", by_name: "Ada Admin" } },
    );
    assert.deepEqual(
      await ask(ada, "POST", at(`/${webhook.id}/switch-on`), {
        intent: randomUUID(),
      }),
      { status: 409, body: { error: "webhook_on" } },
    );
  });

  it("answers for another site's webhook as for one that never was", async () => {
    const { webhook } = await made({ name: canary() });
    const off = await restored();
    const calls = everyCall(webhook, off, east).filter(([, path]) =>
      /webhooks\/[0-9a-f]{8}-/.test(path),
    );
    assert.equal(calls.length, 5);
    await writesNothing(async () => {
      for (const [method, path, body] of calls)
        for (const id of [null, randomUUID(), "not-an-id"]) {
          const asked = id
            ? path.replace(/webhooks\/[^/?]+/, `webhooks/${id}`)
            : path;
          assert.deepEqual(
            await ask(ada, method, asked, body),
            { status: 404, body: { error: "not_found" } },
            `${method} ${asked}`,
          );
        }
    });
    assert.deepEqual(await ok<WebhookList>("GET", at("", east)), {
      webhooks: [],
    });
    assert.equal(checks, 1, "only its own create made Hum look");
  });

  describe("while the address is checked", () => {
    /** Each save that checks an address, `change` made during its check. */
    async function interrupted(
      who: Headers,
      save: "create" | "edit" | "switch-on",
      change: () => Promise<unknown>,
      expected: object,
    ) {
      const intent = randomUUID();
      const call: Call =
        save === "create"
          ? ["POST", at(), { ...wanted(), intent }]
          : save === "edit"
            ? await made().then(({ webhook }) => [
                "PUT",
                at(`/${webhook.id}`),
                // Even a save that leaves the address alone checks it.
                {
                  ...wanted({ name: "Dock" }),
                  version: webhook.version,
                  intent,
                },
              ])
            : ["POST", at(`/${await restored()}/switch-on`), { intent }];
      checks = 0;
      check = async () => {
        await change();
        return { outcome: "ok", needs: "nothing" };
      };
      const rows = () =>
        h.pool.query(
          "SELECT (SELECT jsonb_agg(w ORDER BY w.id) FROM webhook w) AS w, (SELECT jsonb_agg(s ORDER BY s.id) FROM webhook_secret s) AS s",
        );
      const before = (await rows()).rows;
      const answer = await ask(who, ...call);
      check = () => ({ outcome: "ok", needs: "nothing" });
      assert.deepEqual(answer, expected, save);
      assert.deepEqual((await rows()).rows, before, `${save} writes nothing`);
      assert.equal(checks, 1, `${save} checks the address`);
    }
    const saves = ["create", "edit", "switch-on"] as const;

    it("saves nothing once the role is taken away", async () => {
      for (const save of saves) {
        const person = await h.person(`Demoted ${save}`);
        await roles(person, home, ["Admin"]);
        await interrupted(
          await signedIn(person),
          save,
          () => roles(person, home, ["Manager"]),
          { status: 403, body: { error: "role_refused" } },
        );
      }
    });

    it("saves nothing once the private setting has changed", async () => {
      for (const save of saves)
        await interrupted(
          ada,
          save,
          async () => {
            const { setting } = await ok<PrivateAddressesAnswer>(
              "GET",
              at("/private-addresses"),
            );
            await ok("PUT", at("/private-addresses"), {
              intent: randomUUID(),
              version: setting?.version,
              private_addresses:
                setting?.private_addresses === "https" ? "http" : "https",
            });
          },
          { status: 409, body: { error: "settings_changed" } },
        );
    });
  });

  describe("a lost answer", () => {
    const secretsOf = (id: string) =>
      count(
        h.pool,
        "SELECT count(*) AS n FROM webhook_secret WHERE webhook_id = $1",
        [id],
      );

    /**
     * Sends a call whose first answer never arrives, then again: that says the
     * secret was made, isn't shown, and from when a new one can be asked for.
     */
    async function lost(call: Call, id: string) {
      const first = await ok<WebhookSecretIssued>(...call);
      assert.match(first.secret ?? "", /^whsec_/);
      const made = await secretsOf(id);
      checks = 0;
      const again = await writesNothing(() => ok<WebhookSecretIssued>(...call));
      assert.deepEqual(again, { ...first, secret: null, replayed: true });
      assert.equal(await secretsOf(id), made, "no second secret is made");
      assert.equal(checks, 0);
      return again.webhook.old_secret_works_until;
    }
    const newSecret = (id: string, intent = randomUUID()): Call => [
      "POST",
      at(`/${id}/new-secret`),
      { intent },
    ];

    it("of a create or a switch-on lets the Admin ask for a new secret now", async () => {
      const created = randomUUID();
      const off = await restored();
      for (const [id, call] of [
        [created, ["POST", at(), { ...wanted(), intent: created }]],
        [off, ["POST", at(`/${off}/switch-on`), { intent: randomUUID() }]],
      ] as const) {
        assert.equal(await lost(call, id), null);
        const next = await ok<WebhookSecretIssued>(...newSecret(id));
        assert.match(next.secret ?? "", /^whsec_/);
      }
    });

    it("of a new secret says when the next can be asked for, and the wait stays", async () => {
      const { webhook } = await made();
      const until = await lost(newSecret(webhook.id), webhook.id);
      assert.equal(until, new Date(clock.getTime() + 24 * HOUR).toISOString());
      await writesNothing(async () => {
        assert.deepEqual(await ask(ada, ...newSecret(webhook.id)), {
          status: 409,
          body: { error: "rotation_waits", until },
        });
      });
      clock = new Date(until as string);
      const next = await ok<WebhookSecretIssued>(...newSecret(webhook.id));
      assert.match(next.secret ?? "", /^whsec_/);
    });

    it("of an edit or a removal has no secret to lose", async () => {
      const { webhook } = await made();
      const edit: Call = [
        "PUT",
        at(`/${webhook.id}`),
        { ...wanted({ name: "Dock" }), version: 1, intent: randomUUID() },
      ];
      const edited = await ok<object>(...edit);
      assert.deepEqual(Object.keys(edited), ["webhook", "replayed"]);
      assert.deepEqual(await ok(...edit), { ...edited, replayed: true });
      const remove: Call = [
        "DELETE",
        at(`/${webhook.id}?intent=${randomUUID()}`),
      ];
      assert.deepEqual(await ok(...remove), { replayed: false });
      assert.deepEqual(await ok(...remove), { replayed: true });
    });
  });

  it("keeps an address and a secret out of a refusal, a failure, the console, the audit trail and sync", async (t) => {
    const printed = printedBy(t);
    const [user, password, inPath, inQuery, inBroken, inThrown] = Array.from(
      { length: 6 },
      canary,
    ) as [string, string, string, string, string, string];
    const answers: string[] = [];

    app = appWith({
      check: createWebhookSaveCheck({
        resolve: async () => assert.fail("nothing is looked up"),
      }),
    });
    const post = async (address: string, name = "Line board") => {
      const answer = await send(ada, [
        "POST",
        at(),
        { ...wanted({ address, name }), intent: randomUUID() },
      ]);
      answers.push(answer.text);
      return answer;
    };
    assert.deepEqual(
      await post(`https://${user}:${password}@hooks.example.test/`),
      {
        status: 400,
        text: '{"error":"address_refused","reason":"invalid_address"}',
      },
    );
    const tokens = `/${inPath}?token=${inQuery}`;
    assert.equal((await post(`http://192.0.2.7${tokens}`)).status, 400);

    app = appWith();
    const secrets: string[] = [];
    // A person's call with a request ID leaves no receipt of its answer.
    const created = await send({ ...ada, "x-hum-request-id": randomUUID() }, [
      "POST",
      at(),
      {
        ...wanted({ address: `https://hooks.example.test${tokens}` }),
        intent: randomUUID(),
      },
    ]);
    const first = JSON.parse(created.text) as WebhookSecretIssued;
    const second = await ok<WebhookSecretIssued>(
      "POST",
      at(`/${first.webhook.id}/new-secret`),
      { intent: randomUUID() },
    );
    for (const { secret } of [first, second]) {
      assert.ok(secret);
      secrets.push(secret);
    }
    for (const path of ["", `/${first.webhook.id}`]) {
      const { text } = await send(ada, ["GET", at(path)]);
      for (const secret of secrets) assert.ok(!text.includes(secret), path);
    }

    await h.pool.query(
      "ALTER TABLE webhook ADD CONSTRAINT webhook_test CHECK (name <> 'Broken')",
    );
    try {
      const broken = await post(
        `https://hooks.example.test/${inBroken}`,
        "Broken",
      );
      assert.deepEqual(broken, { status: 500, text: "Internal Server Error" });
    } finally {
      await h.pool.query("ALTER TABLE webhook DROP CONSTRAINT webhook_test");
    }
    assert.match(printed(), /23514, webhook_test/, "the failure is reported");
    app = appWith({
      check: (address) => {
        throw new TypeError(`Invalid URL: ${address}`);
      },
    });
    assert.deepEqual(await post(`https://hooks.example.test/${inThrown}`), {
      status: 500,
      text: "Internal Server Error",
    });
    app = appWith();

    const pull = await app.request("http://hum.test/api/sync/pull", {
      method: "POST",
      headers: callHeaders(ada),
      body: JSON.stringify({ site_id: home, cursors: {} }),
    });
    const synced = await pull.text();
    assert.equal(pull.status, 200, synced);
    const audit = await app.request(`http://hum.test/api/sites/${home}/audit`, {
      headers: ada,
    });
    const auditPage = await audit.text();
    assert.equal(audit.status, 200, auditPage);

    const refused = [user, password, inBroken, inThrown, ...secrets];
    for (const [where, text] of Object.entries({
      answers: answers.join(""),
      printed: printed(),
      synced,
      auditPage,
    }))
      for (const hidden of [...refused, inPath, inQuery])
        assert.ok(!text.includes(hidden), `${where} holds a secret`);

    const { rows: tables } = await h.pool.query<{ name: string }>(
      `SELECT table_name AS name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`,
    );
    assert.ok(tables.length > 100);
    for (const { name } of tables)
      assert.equal(
        await count(
          h.pool,
          `SELECT count(*) AS n FROM "${name}" t
           WHERE EXISTS (SELECT 1 FROM unnest($1::text[]) x WHERE strpos(to_jsonb(t)::text, x) > 0)`,
          [name === "webhook" ? refused : [...refused, inPath, inQuery]],
        ),
        0,
        name,
      );
  });

  it("without a key reads and removes, and makes or opens no secret", async () => {
    const { webhook } = await made();
    const off = await restored();
    app = appWith({ secretKey: null });
    const unavailable = {
      status: 503,
      body: { error: "webhook_secret_unavailable" },
    };
    const intent = randomUUID();
    await writesNothing(async () => {
      for (const [path, body] of [
        ["", { ...wanted(), intent }],
        [`/${webhook.id}/new-secret`, { intent }],
        [`/${off}/switch-on`, { intent }],
      ] as const)
        assert.deepEqual(await ask(ada, "POST", at(path), body), unavailable);
    });
    await ok("GET", at());
    await ok<WebhookDetail>("GET", at(`/${webhook.id}`));
    await ok("GET", at("/accounts"));
    await ok("GET", at("/private-addresses"));
    await ok("DELETE", at(`/${webhook.id}?intent=${intent}`));
  });

  for (const [where, stated, install, error] of [
    ["on Hum Cloud", "cloud", "cloud", "cloud_install"],
    ["on an unstated install", null, "unstated", "install_unstated"],
  ] as const)
    it(`has no private setting ${where}`, async () => {
      app = appWith({ statement: { stated } });
      assert.deepEqual(await ok("GET", at("/private-addresses")), {
        setting: null,
        install,
      });
      await writesNothing(async () => {
        assert.deepEqual(
          await ask(ada, "PUT", at("/private-addresses"), {
            intent: randomUUID(),
            private_addresses: "https",
            version: 0,
          }),
          { status: 409, body: { error } },
        );
      });
    });

  describe("on the running server", () => {
    const run = (key: string) =>
      startServer(h.appPool.options.connectionString ?? "", {
        HUM_WEBHOOK_SECRET_KEY: key,
      });

    it("reads its key from HUM_WEBHOOK_SECRET_KEY, and starts without one", async () => {
      for (const [key, expected] of [
        // An address of the machine itself is refused before anything is dialled.
        [
          randomBytes(32).toString("base64"),
          [400, { error: "address_refused", reason: "cloud_internal" }],
        ],
        ["", [503, { error: "webhook_secret_unavailable" }]],
      ] as const) {
        const server = run(key);
        try {
          const base = await server.listening;
          assert.equal((await fetch(`${base}${at()}`)).status, 401);
          assert.equal(
            (await fetch(`${base}${at()}`, { headers: ada })).status,
            200,
          );
          const res = await fetch(`${base}${at()}`, {
            method: "POST",
            headers: callHeaders(ada),
            body: JSON.stringify({
              ...wanted({ address: "https://127.0.0.1/" }),
              intent: randomUUID(),
            }),
          });
          assert.deepEqual([res.status, await res.json()], expected);
          assert.equal(res.headers.get("cache-control"), "no-store");
        } finally {
          server.child.kill("SIGTERM");
          await server.exited;
        }
      }
    });

    it("allows private addresses only where the config file says self-host", async () => {
      const folder = await mkdtemp(path.join(tmpdir(), "hum-install-"));
      const file = path.join(folder, "hum.json");
      for (const [config, has, install] of [
        [null, false, "unstated"],
        [{}, false, "unstated"],
        [{ install: "cloud" }, false, "cloud"],
        [{ install: "self_host" }, true, undefined],
      ] as const) {
        if (config) await writeFile(file, JSON.stringify(config));
        const server = startServer(h.appPool.options.connectionString ?? "", {
          HUM_AI_CONFIG: config ? file : "",
        });
        try {
          const base = await server.listening;
          const get = async (path: string) =>
            (await fetch(`${base}${path}`, { headers: ada })).json() as Promise<
              Record<string, unknown>
            >;
          const answer = await get(at("/private-addresses"));
          assert.equal(answer.setting !== null, has);
          assert.equal(answer.install, install);
          if (install !== "cloud")
            assert.partialDeepStrictEqual(await get(`/api/sites/${home}/ai`), {
              status: { kind: "off" },
            });
        } finally {
          server.child.kill("SIGTERM");
          await server.exited;
        }
        const { stdout, stderr } = server.output();
        const notices = `${stdout}${stderr}`
          .split("\n")
          .filter((line) => line.startsWith("Webhooks: "));
        assert.equal(notices.length, install === "unstated" ? 1 : 0);
        for (const line of notices) {
          assert.match(line, /HUM_AI_CONFIG file states "install"/);
          assert.ok(!line.includes("/"), line);
        }
      }
    });

    it("stops for a key of another length, and doesn't print it", async () => {
      const key = randomBytes(31).toString("base64");
      const server = run(key);
      try {
        await assert.rejects(server.listening);
      } finally {
        server.child.kill("SIGTERM");
      }
      assert.equal(await server.exited, 1);
      const { stdout, stderr } = server.output();
      assert.match(stderr, /HUM_WEBHOOK_SECRET_KEY must be 32 bytes in base64/);
      assert.ok(!(stdout + stderr).includes(key));
    });
  });
});
