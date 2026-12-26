import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type AddAgentRequest,
  type AgentDetail,
  type AuditExport,
  type AuditPage,
  agentCallReason,
  isAgentKey,
  parseAgentAnswer,
  parseAgentCallError,
  parseAgentDetail,
  parseAgentWithKey,
  parsePeopleAndAgentsView,
  parsePersonDetail,
  type RoleChange,
} from "@hum/session";
import type { PullResponse } from "@hum/sync";
import { createAgentsService } from "../src/agents.ts";
import { createApp, SESSION_COOKIE } from "../src/app.ts";
import { createAuditService } from "../src/audit.ts";
import { dispatchEvents } from "../src/notifications.ts";
import {
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

type Headers = Record<string, string>;
type App = ReturnType<typeof createApp>;

const sha256 = (text: string) =>
  createHash("sha256").update(text).digest("hex");

describe("outside agents with their own keys (#571, AI rule 7)", () => {
  let h: SyncHarness;
  /** The same database behind a limit of 3 calls a minute and every export in the background. */
  let low: App;
  let lowAudit: ReturnType<typeof createAuditService>;
  let ada: Headers;
  let adaToken: string;
  let home: string;
  let east: string;
  let ben: string;
  let benAt: Headers;
  let tech: Headers;
  let tia: string;
  let room: string;

  function call(
    method: string,
    path: string,
    headers: Headers,
    body?: unknown,
    app: App = h.app,
  ) {
    return app.request(`http://hum.test${path}`, {
      method,
      headers: { "content-type": "application/json", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  const key = (k: string) => ({ authorization: `Bearer ${k}` });

  const agentRequest = (
    over: Partial<AddAgentRequest> = {},
  ): AddAgentRequest => ({
    name: "Report Bot",
    acts_for_id: null,
    sites: [{ site_id: home, roles: ["Manager"] }],
    company_role: null,
    ...over,
  });

  async function added(over: Partial<AddAgentRequest> = {}, who = ada) {
    const res = await call("POST", "/api/agents", who, agentRequest(over));
    assert.equal(res.status, 201, await res.clone().text());
    assert.equal(res.headers.get("cache-control"), "no-store");
    return parseAgentWithKey(await res.json());
  }

  async function detail(who: Headers, id: string) {
    const res = await call("GET", `/api/agents/${id}`, who);
    return {
      status: res.status,
      body: (await res.json()) as AgentDetail & { error?: string },
    };
  }

  const keyRow = async (keyId: string) =>
    (
      await h.pool.query<{
        last_used_at: Date | null;
        window_calls: number;
        window_started_at: Date | null;
        revoked_at: Date | null;
        version: number;
      }>(
        "SELECT last_used_at, window_calls, window_started_at, revoked_at, version FROM agent_key WHERE id = $1",
        [keyId],
      )
    ).rows[0];

  const contains = async (table: string, text: string) =>
    Number(
      (
        await h.pool.query<{ n: string }>(
          `SELECT count(*) AS n FROM ${table} t WHERE row_to_json(t)::text LIKE '%' || $1 || '%'`,
          [text],
        )
      ).rows[0]?.n,
    );

  before(async () => {
    h = await startSyncHarness();
    adaToken = (await h.signIn(h.admin)).token;
    ada = h.bearer(adaToken);
    const session = await call("GET", "/api/session", ada);
    home = ((await session.json()) as { sites: { id: string }[] }).sites[0]
      ?.id as string;
    ben = await h.person("Ben Okafor");
    east = (await h.createSite("East Plant", [ben], ["Admin"])).id;
    benAt = h.bearer((await h.signIn(ben)).token);
    tia = await h.person("Tia Tech");
    await withActor(h.pool, h.admin, async (tx) => {
      await createRecord(tx, "site_member", {
        site_id: home,
        person_id: tia,
        roles: ["Technician"],
      });
      room = (
        await createRecord(tx, "location", { name: "Pump room", site_id: home })
      ).id;
    });
    tech = h.bearer((await h.signIn(tia)).token);
    const { relay: _, ...rest } = services(h.appPool);
    lowAudit = createAuditService({ pool: h.appPool, backgroundAbove: 0 });
    low = createApp({
      checkDatabase: async () => ({ version: "test" }),
      services: {
        ...rest,
        audit: lowAudit,
        agents: createAgentsService({ pool: h.appPool, callsPerMinute: 3 }),
      },
    });
  });
  after(() => h.close());

  it("adds an agent and its first key in one answer; the key shows once and Hum keeps only its hash", async () => {
    const { agent, key: issued } = await added({ acts_for_id: h.admin });
    assert.ok(isAgentKey(issued.key));
    assert.equal(issued.last_four, issued.key.slice(-4));
    assert.equal(agent.name, "Report Bot");
    assert.deepEqual(agent.acts_for, {
      id: h.admin,
      name: "Ada Admin",
      access_ended_at: null,
    });
    assert.equal(agent.added_by, "Ada Admin");
    assert.deepEqual(
      agent.keys.map((k) => [
        k.id,
        k.last_four,
        k.issued_by_name,
        k.last_used_at,
      ]),
      [[issued.id, issued.last_four, "Ada Admin", null]],
    );
    assert.deepEqual(
      agent.sites.map((s) => [s.id, s.roles]),
      [[home, ["Manager"]]],
    );
    assert.equal(agent.may_act, true);

    const stored = await h.pool.query<{ key_hash: string; logins: string }>(
      `SELECT k.key_hash, (SELECT count(*) FROM login l WHERE l.person_id = k.agent_id) AS logins
       FROM agent_key k WHERE k.id = $1`,
      [issued.id],
    );
    assert.equal(stored.rows[0]?.key_hash, sha256(issued.key));
    assert.equal(stored.rows[0]?.logins, "0");

    // Never again: not in the detail, nor in any table.
    const again = await call("GET", `/api/agents/${agent.id}`, ada);
    assert.equal(again.headers.get("cache-control"), "no-store");
    assert.ok(!(await again.text()).includes(issued.key));
    for (const table of ["audit_entry", "hum_event", "notification"]) {
      assert.equal(await contains(table, issued.key), 0, table);
      assert.equal(await contains(table, sha256(issued.key)), 0, table);
    }

    // The events carry ids only and are written with the change.
    const events = await h.pool.query<{
      kind: string;
      site_id: string | null;
      payload: unknown;
      source: string;
      actor: string;
    }>(
      "SELECT kind, site_id, payload, source, actor FROM hum_event WHERE record_id = $1 ORDER BY kind",
      [agent.id],
    );
    assert.deepEqual(
      events.rows.map((e) => [e.kind, e.site_id, e.payload, e.source, e.actor]),
      [
        ["agent_added", null, {}, "person", h.admin],
        ["agent_key_issued", null, { key_id: issued.id }, "person", h.admin],
      ],
    );
    const txids = await h.pool.query<{ n: string }>(
      `SELECT count(DISTINCT sync_txid) AS n FROM (
         SELECT sync_txid FROM person WHERE id = $1
         UNION ALL SELECT sync_txid FROM agent WHERE id = $1
         UNION ALL SELECT sync_txid FROM agent_key WHERE agent_id = $1) t`,
      [agent.id],
    );
    assert.equal(txids.rows[0]?.n, "1");
  });

  it("refuses an agent it can't add, and adds nothing", async () => {
    const before = await h.pool.query("SELECT 1 FROM person");
    const refusals: [Headers, Partial<AddAgentRequest>, number, unknown][] = [
      [
        ada,
        { name: "  " },
        400,
        { error: "invalid", field: "name", problem: "blank" },
      ],
      [
        ada,
        { sites: [] },
        400,
        { error: "invalid", field: "roles", problem: "no_role" },
      ],
      [
        ada,
        { acts_for_id: randomUUID() },
        400,
        { error: "invalid", field: "acts_for", problem: "acts_for_invalid" },
      ],
      [
        ada,
        { sites: [{ site_id: home, roles: ["Requester"] }] },
        400,
        { error: "invalid", field: "roles", problem: "requester_no_sign_in" },
      ],
      [tech, {}, 403, { error: "not_allowed" }],
      // A site Admin gives no company role and no role where they aren't Admin.
      [
        benAt,
        { sites: [], company_role: "Viewer" },
        403,
        { error: "not_allowed" },
      ],
      [benAt, {}, 403, { error: "not_allowed" }],
    ];
    for (const [who, over, status, body] of refusals) {
      const res = await call("POST", "/api/agents", who, agentRequest(over));
      assert.equal(res.status, status, JSON.stringify(over));
      assert.deepEqual(await res.json(), body);
    }
    // Acting for another agent, or for a person Ben can't see, is refused too.
    const bot = await added({ name: "Second Bot" });
    const forAgent = await call(
      "POST",
      "/api/agents",
      ada,
      agentRequest({ acts_for_id: bot.agent.id }),
    );
    assert.equal(forAgent.status, 400);
    const forUnseen = await call(
      "POST",
      "/api/agents",
      benAt,
      agentRequest({
        acts_for_id: tia,
        sites: [{ site_id: east, roles: ["Viewer"] }],
      }),
    );
    assert.deepEqual(await forUnseen.json(), {
      error: "invalid",
      field: "acts_for",
      problem: "acts_for_invalid",
    });
    const malformed = await call("POST", "/api/agents", ada, { name: "x" });
    assert.equal(malformed.status, 400);
    assert.equal(
      (await h.pool.query("SELECT 1 FROM person")).rowCount,
      (before.rowCount ?? 0) + 1,
    );
  });

  it("lists agents beside people at a site, and the people routes never show one", async () => {
    const { agent, key: issued } = await added({ name: "Listing Bot" });
    const res = await call("GET", `/api/people?site=${home}`, ada);
    assert.equal(res.status, 200);
    const view = parsePeopleAndAgentsView(await res.json());
    assert.ok(!view.people.some((p) => p.id === agent.id));
    assert.deepEqual(
      view.agents.find((a) => a.id === agent.id),
      {
        id: agent.id,
        name: "Listing Bot",
        kind: "agent",
        acts_for: null,
        company_role: null,
        roles: ["Manager"],
        key_endings: [issued.last_four],
        may_act: true,
        read_only: false,
        grant_count: 0,
      },
    );
    for (const [method, path] of [
      ["GET", `/api/people/${agent.id}`],
      ["PATCH", `/api/people/${agent.id}/roles`],
      ["POST", `/api/people/${agent.id}/end-access`],
      ["POST", `/api/people/${agent.id}/link`],
    ] as const) {
      const body =
        method === "PATCH"
          ? {
              scope: "site",
              site_id: home,
              roles: ["Viewer"],
              from: ["Manager"],
            }
          : undefined;
      assert.equal((await call(method, path, ada, body)).status, 404, path);
    }
  });

  it("shows an agent only to people who could view it as a person, and names unseen sites by count", async () => {
    const { agent } = await added({
      name: "Two Site Bot",
      sites: [
        { site_id: home, roles: ["Manager"] },
        { site_id: east, roles: ["Viewer"] },
      ],
    });
    assert.equal((await detail(tech, agent.id)).status, 404);
    assert.equal((await detail(ada, randomUUID())).status, 404);
    assert.equal((await detail(ada, "not-an-id")).status, 404);
    const asBen = await detail(benAt, agent.id);
    assert.equal(asBen.status, 200);
    assert.deepEqual(asBen.body.admins, {
      sites: [{ id: east, code: "S1", name: "East Plant" }],
      hidden_sites: 1,
      company: false,
      yours: [{ id: east, code: "S1", name: "East Plant" }],
    });
    // Ben is Admin at only one of its two sites, so he can't act on its keys.
    assert.equal(asBen.body.may_act, false);
    const issue = await call("POST", `/api/agents/${agent.id}/keys`, benAt);
    assert.equal(issue.status, 403);

    const homeOnly = await added({ name: "Home Bot" });
    assert.equal((await detail(benAt, homeOnly.agent.id)).status, 404);
    assert.equal(
      (await call("POST", `/api/agents/${homeOnly.agent.id}/keys`, benAt))
        .status,
      404,
    );
  });

  it("changes an agent's roles by the people rules; a company Admin still sees it with none", async () => {
    const { agent } = await added({ name: "Roles Bot" });
    const change = (who: Headers, body: RoleChange) =>
      call("PATCH", `/api/agents/${agent.id}/roles`, who, body);
    const planner = await change(ada, {
      scope: "site",
      site_id: home,
      roles: ["Manager", "Planner"],
      from: ["Manager"],
    });
    assert.equal(planner.status, 200);
    assert.deepEqual(
      parseAgentAnswer(await planner.json()).agent?.sites[0]?.roles.sort(),
      ["Manager", "Planner"],
    );
    const stale = await change(ada, {
      scope: "site",
      site_id: home,
      roles: ["Viewer"],
      from: ["Manager"],
    });
    assert.deepEqual(
      [stale.status, await stale.json()],
      [409, { error: "roles_changed" }],
    );
    assert.equal(
      (
        await change(benAt, {
          scope: "company",
          role: "Viewer",
          from: null,
        } as RoleChange)
      ).status,
      404,
    );
    const none = await change(ada, {
      scope: "site",
      site_id: home,
      roles: [],
      from: ["Manager", "Planner"],
    });
    assert.equal(none.status, 200);
    const seen = await detail(ada, agent.id);
    assert.equal(seen.status, 200);
    assert.equal(seen.body.admins.company, true);
    assert.equal(seen.body.may_act, true);
    const listed = parsePeopleAndAgentsView(
      await (await call("GET", `/api/people?site=${east}`, ada)).json(),
    );
    assert.deepEqual(listed.agents.find((a) => a.id === agent.id)?.roles, []);
    const benList = parsePeopleAndAgentsView(
      await (await call("GET", `/api/people?site=${east}`, benAt)).json(),
    );
    assert.ok(!benList.agents.some((a) => a.id === agent.id));
  });

  it("keeps a company-role agent's history for company Admins once it has no role left", async () => {
    const { agent, key: issued } = await added({
      name: "Retired Bot",
      company_role: "Viewer",
      sites: [],
    });
    const trail = async (who: Headers, site = home) => {
      const res = await call(
        "GET",
        `/api/sites/${site}/audit?table=person&record=${agent.id}`,
        who,
      );
      const entries = res.ok ? ((await res.json()) as AuditPage).entries : [];
      return { status: res.status, actions: entries.map((e) => e.action) };
    };
    const before = await trail(ada);
    assert.ok(before.actions.length > 0);
    assert.equal((await trail(benAt, east)).status, 200);
    const none = await call("PATCH", `/api/agents/${agent.id}/roles`, ada, {
      scope: "company",
      from: "Viewer",
      role: null,
    });
    assert.equal(none.status, 200);
    const revoked = await call(
      "POST",
      `/api/agents/${agent.id}/keys/${issued.id}/revoke`,
      ada,
      {},
    );
    assert.equal(revoked.status, 200);
    const after = await trail(ada);
    assert.equal(after.status, 200);
    for (const action of before.actions)
      assert.ok(after.actions.includes(action), action);
    assert.ok(after.actions.some((a) => a.startsWith("Agent key revoked")));
    // A site Admin no longer sees the agent, nor its history.
    assert.equal((await trail(benAt, east)).status, 404);
  });

  it("issues a second key, revokes one while the other works, and a second revoke changes nothing", async () => {
    const { agent, key: first } = await added({ name: "Keys Bot" });
    const res = await call("POST", `/api/agents/${agent.id}/keys`, ada);
    assert.equal(res.status, 201);
    assert.equal(res.headers.get("cache-control"), "no-store");
    const second = parseAgentWithKey(await res.json()).key;
    assert.notEqual(second.key, first.key);
    for (const k of [first, second])
      assert.equal((await call("GET", "/api/sites", key(k.key))).status, 200);

    const revokePath = (id: string) =>
      `/api/agents/${agent.id}/keys/${id}/revoke`;
    const revoked = await call("POST", revokePath(first.id), ada);
    assert.equal(revoked.status, 200);
    const after = parseAgentAnswer(await revoked.json()).agent;
    assert.deepEqual(
      after?.keys.map((k) => k.id),
      [second.id],
    );
    assert.equal(after?.revoked, null);
    const at = (await keyRow(first.id))?.revoked_at;
    assert.equal((await call("POST", revokePath(first.id), ada)).status, 200);
    assert.deepEqual((await keyRow(first.id))?.revoked_at, at);

    const refused = await call("GET", "/api/sites", key(first.key));
    assert.equal(refused.status, 401);
    assert.equal(
      parseAgentCallError(await refused.json())?.error,
      "key_refused",
    );
    assert.equal(
      (await call("GET", "/api/sites", key(second.key))).status,
      200,
    );

    const last = await call("POST", revokePath(second.id), ada);
    const none = parseAgentAnswer(await last.json()).agent;
    assert.deepEqual(none?.keys, []);
    assert.equal(none?.revoked?.by_name, "Ada Admin");
    assert.equal(
      (await call("POST", revokePath(randomUUID()), ada)).status,
      404,
    );
    const other = await added({ name: "Other Bot" });
    assert.equal(
      (
        await call(
          "POST",
          `/api/agents/${other.agent.id}/keys/${second.id}/revoke`,
          ada,
        )
      ).status,
      404,
    );

    const events = await h.pool.query<{ kind: string; payload: unknown }>(
      "SELECT kind, payload FROM hum_event WHERE record_id = $1 AND kind = 'agent_key_revoked' ORDER BY created_at",
      [agent.id],
    );
    assert.deepEqual(
      events.rows.map((e) => e.payload),
      [{ key_id: first.id }, { key_id: second.id }],
    );

    // The audit trail names the Admin and the key's last four, never its hash or use.
    const trail = await call(
      "GET",
      `/api/sites/${home}/audit?${new URLSearchParams({ table: "person", record: agent.id })}`,
      ada,
    );
    assert.equal(trail.status, 200);
    const page = (await trail.json()) as AuditPage;
    const actions = page.entries.map((e) => [e.action, e.actorName]);
    for (const line of [
      "Connected as an outside agent",
      `Agent key issued, ending ${first.last_four}`,
      `Agent key issued, ending ${second.last_four}`,
      `Agent key revoked, ending ${first.last_four}`,
      `Agent key revoked, ending ${second.last_four}`,
    ])
      assert.ok(
        actions.some(([a, by]) => a === line && by === "Ada Admin"),
        line,
      );
    const wire = JSON.stringify(page);
    assert.doesNotMatch(wire, /[0-9a-f]{64}|last_used|window_calls/);
    // Calls touch only quiet columns: the key's entries are its issue and revoke.
    const keyEntries = await h.pool.query<{ action: string }>(
      "SELECT action FROM audit_entry WHERE table_name = 'agent_key' AND record_id = $1 ORDER BY id",
      [first.id],
    );
    assert.deepEqual(
      keyEntries.rows.map((e) => e.action),
      ["create", "update"],
    );
    assert.deepEqual(
      (
        await h.pool.query(
          "SELECT 1 FROM audit_entry WHERE table_name = 'agent_key' AND after_value ? 'key_hash' AND after_value->>'key_hash' <> '[redacted]'",
        )
      ).rows,
      [],
    );
  });

  it("notifies nobody of agents and their keys", async () => {
    const { agent } = await added({ name: "Quiet Bot" });
    await dispatchEvents(h.appPool);
    const notified = await h.pool.query(
      "SELECT 1 FROM notification WHERE record_id = $1",
      [agent.id],
    );
    assert.deepEqual(notified.rows, []);
  });

  it("a key is not a session, and beats a cookie sent with it", async () => {
    const { agent, key: issued } = await added({ name: "Session Bot" });
    const k = key(issued.key);
    for (const [method, path] of [
      ["GET", "/api/session"],
      ["POST", "/api/auth/sign-out"],
      ["GET", "/api/notifications"],
      ["POST", `/api/agents/${agent.id}/keys`],
      ["GET", `/api/links/${"x".repeat(43)}`],
    ] as const) {
      const res = await call(
        method,
        path,
        k,
        method === "POST" ? {} : undefined,
      );
      assert.equal(res.status, 403, path);
      assert.equal(parseAgentCallError(await res.json())?.error, "person_only");
    }
    assert.equal((await call("GET", "/api/sites", k)).status, 200);
    const sessions = await h.pool.query(
      "SELECT 1 FROM auth_session WHERE person_id = $1",
      [agent.id],
    );
    assert.deepEqual(sessions.rows, []);

    // With Ada's cookie beside it, the call is still the agent's: a Manager sees no agent.
    const both = await call("GET", `/api/agents/${agent.id}`, {
      ...k,
      cookie: `${SESSION_COOKIE}=${adaToken}`,
    });
    assert.equal(both.status, 404);
    assert.equal(both.headers.get("set-cookie"), null);
    const asAda = await call("GET", `/api/agents/${agent.id}`, {
      cookie: `${SESSION_COOKIE}=${adaToken}`,
    });
    assert.equal(asAda.status, 200);
    // A malformed key never falls through to the cookie.
    const malformed = await call("GET", "/api/sites", {
      authorization: `bearer ${issued.key}`,
      cookie: `${SESSION_COOKIE}=${adaToken}`,
    });
    assert.equal(malformed.status, 401);
  });

  it("refuses an unknown key and touches nothing", async () => {
    const { key: issued } = await added({ name: "Untouched Bot" });
    const before = await keyRow(issued.id);
    const unknown = `${issued.key.slice(0, -4)}${issued.key.endsWith("AAAA") ? "BBBB" : "AAAA"}`;
    const res = await call("GET", "/api/sites", key(unknown));
    assert.equal(res.status, 401);
    assert.deepEqual(parseAgentCallError(await res.json()), {
      error: "key_refused",
      reason: agentCallReason("key_refused"),
    });
    assert.deepEqual(await keyRow(issued.id), before);
  });

  it("refuses writes but three, and a refused write still counts and marks the key used", async () => {
    const { key: issued } = await added({ name: "Writer Bot" });
    const k = key(issued.key);
    const before = await keyRow(issued.id);
    const write = await call("POST", `/api/sites/${home}/asset-types`, k, {
      name: "Agent type",
    });
    assert.equal(write.status, 403);
    assert.deepEqual(parseAgentCallError(await write.json()), {
      error: "not_yet_for_agents",
      reason: agentCallReason("not_yet_for_agents"),
    });
    const counted = await keyRow(issued.id);
    assert.equal(counted?.window_calls, (before?.window_calls ?? 0) + 1);
    assert.ok(counted?.last_used_at);
    // A call the CSRF or body checks refuse is still a call.
    for (const [type, status] of [
      ["application/xml", 415],
      ["text/plain", 403],
    ] as const) {
      const refused = await h.app.request(
        `http://hum.test/api/sites/${home}/labels`,
        {
          method: "POST",
          headers: { ...k, "content-type": type },
          body: "x",
        },
      );
      assert.equal(refused.status, status, type);
    }
    assert.equal((await keyRow(issued.id))?.window_calls, 3);
    const publicWrite = await call("POST", "/api/public/requests", k, {});
    assert.equal(publicWrite.status, 403);
    const head = await h.app.request("http://hum.test/api/sites", {
      method: "HEAD",
      headers: k,
    });
    assert.equal(head.status, 200);
    const shown = await detail(ada, (await added({ name: "x" })).agent.id);
    assert.equal(shown.status, 200);
  });

  it("allows 3 calls a minute here, then 429 with the seconds left, until the minute is up", async () => {
    const { key: issued } = await added({ name: "Busy Bot" });
    const k = key(issued.key);
    for (let i = 0; i < 3; i++)
      assert.equal(
        (await call("GET", "/api/sites", k, undefined, low)).status,
        200,
      );
    for (let i = 0; i < 2; i++) {
      const over = await call("GET", "/api/sites", k, undefined, low);
      assert.equal(over.status, 429);
      const wait = Number(over.headers.get("retry-after"));
      assert.ok(wait >= 1 && wait <= 60, String(wait));
      assert.deepEqual(parseAgentCallError(await over.json()), {
        error: "too_many_requests",
        reason: agentCallReason("too_many_requests"),
      });
    }
    // The count stops one past the limit, however long the agent keeps on.
    assert.equal((await keyRow(issued.id))?.window_calls, 4);
    await withActor(h.pool, "system:test", (tx) =>
      tx.client.query(
        "UPDATE agent_key SET window_started_at = clock_timestamp() - interval '50 seconds' WHERE id = $1",
        [issued.id],
      ),
    );
    const wait = Number(
      (await call("GET", "/api/sites", k, undefined, low)).headers.get(
        "retry-after",
      ),
    );
    assert.ok(wait >= 9 && wait <= 11, String(wait));
    await withActor(h.pool, "system:test", (tx) =>
      tx.client.query(
        "UPDATE agent_key SET window_started_at = clock_timestamp() - interval '61 seconds' WHERE id = $1",
        [issued.id],
      ),
    );
    assert.equal(
      (await call("GET", "/api/sites", k, undefined, low)).status,
      200,
    );
    assert.equal((await keyRow(issued.id))?.window_calls, 1);
    // Each key has its own count.
    const fresh = parseAgentWithKey(
      await (
        await call("POST", `/api/agents/${await keyAgent(issued.id)}/keys`, ada)
      ).json(),
    ).key;
    assert.equal(
      (await call("GET", "/api/sites", key(fresh.key), undefined, low)).status,
      200,
    );
  });

  async function keyAgent(keyId: string) {
    return (
      await h.pool.query<{ agent_id: string }>(
        "SELECT agent_id FROM agent_key WHERE id = $1",
        [keyId],
      )
    ).rows[0]?.agent_id;
  }

  it("a revoke that commits first wins over a call waiting on the key", async () => {
    const { key: issued } = await added({ name: "Race Bot" });
    const client = await h.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT set_config('hum.actor', $1, true)", [h.admin]);
      await client.query(
        "UPDATE agent_key SET revoked_at = now(), revoked_by = $2 WHERE id = $1",
        [issued.id, h.admin],
      );
      let settled = false;
      const pending = Promise.resolve(
        call("GET", "/api/sites", key(issued.key)),
      ).then((res) => {
        settled = true;
        return res;
      });
      await delay(300);
      assert.equal(settled, false, "the call waits for the revoke");
      await client.query("COMMIT");
      assert.equal((await pending).status, 401);
    } finally {
      client.release();
    }
    const row = await keyRow(issued.id);
    assert.equal(row?.last_used_at, null);
  });

  it("pulls a site with a key, and no agent is in any roster a pull sends", async () => {
    const { agent, key: issued } = await added({ name: "Sync Bot" });
    const pull = async (headers: Headers) => {
      const res = await call("POST", "/api/sync/pull", headers, {
        cursors: {},
      });
      assert.equal(res.status, 200);
      return (await res.json()) as PullResponse;
    };
    for (const who of [key(issued.key), ada]) {
      const pulled = await pull(who);
      assert.ok(pulled.sites.includes(home));
      const members = pulled.pages
        .flatMap((p) => p.rows)
        .filter((r) => r.table === "site_member");
      assert.ok(members.length > 0);
      const agents = await h.pool.query<{ id: string }>("SELECT id FROM agent");
      const agentIds = new Set(agents.rows.map((a) => a.id));
      assert.ok(agentIds.has(agent.id));
      assert.deepEqual(
        members.filter((m) => agentIds.has(String(m.row.person_id))),
        [],
      );
    }
  });

  it("records source agent for a background export and a label print made with a key; a direct export records nothing", async () => {
    const { agent, key: issued } = await added({ name: "Export Bot" });
    const k = key(issued.key);
    const exports = () =>
      h.pool.query("SELECT 1 FROM audit_export WHERE person_id = $1", [
        agent.id,
      ]);

    const direct = await call(
      "POST",
      `/api/sites/${home}/audit/exports`,
      k,
      {},
    );
    assert.equal(direct.status, 200);
    const csv = await direct.text();
    assert.match(csv, /Connected as an outside agent/);
    // Key entries show only to people who manage people, as Ada does.
    assert.doesNotMatch(csv, /Agent key issued/);
    assert.deepEqual((await exports()).rows, []);
    const asAda = await call(
      "POST",
      `/api/sites/${home}/audit/exports`,
      ada,
      {},
    );
    const adaCsv = await asAda.text();
    assert.match(
      adaCsv,
      new RegExp(`Agent key issued, ending ${issued.last_four}`),
    );
    for (const text of [csv, adaCsv]) {
      assert.ok(!text.includes(issued.key));
      assert.ok(!text.includes(sha256(issued.key)));
    }

    // A fresh minute for the app that allows 3.
    await withActor(h.pool, "system:test", (tx) =>
      tx.client.query("UPDATE agent_key SET window_calls = 0 WHERE id = $1", [
        issued.id,
      ]),
    );
    const start = await call(
      "POST",
      `/api/sites/${home}/audit/exports`,
      k,
      {},
      low,
    );
    assert.equal(start.status, 202);
    const job = (await start.json()) as AuditExport;
    await lowAudit.idle();
    const polled = await call(
      "GET",
      `/api/sites/${home}/audit/exports`,
      k,
      undefined,
      low,
    );
    assert.equal(((await polled.json()) as AuditExport).state, "ready");
    const file = await call(
      "GET",
      `/api/sites/${home}/audit/exports/${job.id}`,
      k,
      undefined,
      low,
    );
    assert.equal(file.status, 200);
    const background = await file.text();
    assert.ok(!background.includes(issued.key));
    assert.ok(!background.includes(sha256(issued.key)));

    const print = await call("POST", `/api/sites/${home}/labels`, k, {
      entries: [{ kind: "location", id: room, copies: 1 }],
      options: { size: "sheet", stock: "avery_5163", cut_guides: false },
      handoff: "print",
    });
    assert.equal(print.status, 200);
    const sources = await h.pool.query<{
      table_name: string;
      source: string;
      created_by: string;
    }>(
      `SELECT DISTINCT table_name, source, created_by FROM audit_entry
       WHERE table_name IN ('audit_export', 'label_print') AND created_by = $1
       ORDER BY table_name`,
      [agent.id],
    );
    assert.deepEqual(
      sources.rows.map((r) => [r.table_name, r.source]),
      [
        ["audit_export", "agent"],
        ["label_print", "agent"],
      ],
    );
    // A person's change is still the person's.
    const admins = await h.pool.query<{ source: string }>(
      "SELECT DISTINCT source FROM audit_entry WHERE table_name = 'agent' AND record_id = $1",
      [agent.id],
    );
    assert.deepEqual(admins.rows, [{ source: "person" }]);
  });

  it("records source agent on an event an agent raises", async () => {
    const { agent } = await added({ name: "Event Bot" });
    const { emitEvent } = await import("../src/events.ts");
    const org = await h.pool.query<{ organisation_id: string }>(
      "SELECT organisation_id FROM person WHERE id = $1",
      [agent.id],
    );
    await withActor(h.pool, agent.id, (tx) =>
      emitEvent(tx, {
        kind: "agent_key_issued",
        siteId: null,
        organisationId: org.rows[0]?.organisation_id as string,
        recordId: agent.id,
      }),
    );
    const raised = await h.pool.query<{ source: string }>(
      "SELECT source FROM hum_event WHERE actor = $1",
      [agent.id],
    );
    assert.deepEqual(raised.rows, [{ source: "agent" }]);
  });

  it("leaves agents out of the people who may be given work at a site", async () => {
    const { agent } = await added({
      name: "Crew Bot",
      sites: [{ site_id: home, roles: ["Technician"] }],
    });
    const worker = await h.pool.query<{ ok: boolean }>(
      "SELECT hum_site_worker($1, $2) AS ok",
      [home, agent.id],
    );
    assert.equal(worker.rows[0]?.ok, false);
    const reread = parseAgentDetail((await detail(ada, agent.id)).body);
    assert.deepEqual(reread.sites[0]?.roles, ["Technician"]);
  });

  describe("keys off while the person an agent acts for has no access (#1008)", () => {
    const sites = (who: Headers, app: App = h.app) =>
      call("GET", "/api/sites", who, undefined, app);
    const personAt = async (id: string) => {
      const res = await call("GET", `/api/people/${id}`, ada);
      assert.equal(res.status, 200, await res.clone().text());
      return parsePersonDetail(await res.json());
    };
    const act = async (id: string, action: "end-access" | "restore") =>
      assert.equal(
        (await call("POST", `/api/people/${id}/${action}`, ada, {})).status,
        200,
        action,
      );
    const issue = async (agentId: string) => {
      const res = await call("POST", `/api/agents/${agentId}/keys`, ada);
      assert.equal(res.status, 201, await res.clone().text());
      return parseAgentWithKey(await res.json()).key;
    };
    const offAnswer = {
      error: "person_access_ended",
      reason:
        "The person this agent acts for no longer has access to Hum. This key works again if an Admin restores their access.",
    };
    async function refusedOff(res: Response) {
      assert.equal(res.status, 401);
      assert.deepEqual(parseAgentCallError(await res.json()), offAnswer);
    }

    async function staff(name: string) {
      const id = await h.person(name);
      const members = await withActor(h.pool, h.admin, async (tx) => [
        await createRecord(tx, "site_member", {
          site_id: home,
          person_id: id,
          roles: ["Technician"],
        }),
        await createRecord(tx, "site_member", {
          site_id: east,
          person_id: id,
          roles: ["Technician"],
        }),
      ]);
      return { id, eastMember: members[1]?.id as string };
    }

    it("refuses every key of the agents acting for her on reads and writes, counts the call, and turns the same keys back on at a restore", async () => {
      const lena = (await staff("Lena Sample")).id;
      const helper = await added({ name: "Lena helper", acts_for_id: lena });
      const second = await issue(helper.agent.id);
      const gone = await issue(helper.agent.id);
      assert.equal(
        (
          await call(
            "POST",
            `/api/agents/${helper.agent.id}/keys/${gone.id}/revoke`,
            ada,
          )
        ).status,
        200,
      );
      const scheduler = await added({
        name: "Lena scheduler",
        acts_for_id: lena,
      });
      const service = await added({ name: "Plain service bot" });
      const others = await added({ name: "Tia helper", acts_for_id: tia });
      const lenaKeys = [helper.key, second, scheduler.key];
      for (const k of lenaKeys)
        assert.equal((await sites(key(k.key))).status, 200);
      assert.deepEqual((await personAt(lena)).agents, [
        "Lena helper",
        "Lena scheduler",
      ]);

      await act(lena, "end-access");
      for (const k of lenaKeys) {
        const before = await keyRow(k.id);
        await refusedOff(await sites(key(k.key)));
        await refusedOff(
          await call("PATCH", `/api/work-orders/${randomUUID()}`, key(k.key), {
            reason: "A write it could make",
          }),
        );
        const counted = await keyRow(k.id);
        assert.equal(counted?.window_calls, (before?.window_calls ?? 0) + 2);
        assert.ok(counted?.last_used_at);
      }
      // Off wins over the limit, however often the key calls.
      for (let i = 0; i < 5; i++)
        await refusedOff(await sites(key(scheduler.key.key), low));
      assert.equal(
        parseAgentCallError(await (await sites(key(gone.key))).json())?.error,
        "key_refused",
      );
      for (const k of [service.key, others.key])
        assert.equal((await sites(key(k.key))).status, 200);

      const shown = parseAgentDetail((await detail(ada, helper.agent.id)).body);
      assert.equal(shown.acts_for?.name, "Lena Sample");
      assert.ok(shown.acts_for?.access_ended_at);
      assert.equal(shown.revoked_keys, true);
      assert.equal(shown.waiting_proposals, 0);
      const plain = parseAgentDetail(
        (await detail(ada, service.agent.id)).body,
      );
      assert.equal(plain.revoked_keys, false);
      const listed = parsePeopleAndAgentsView(
        await (await call("GET", `/api/people?site=${home}`, ada)).json(),
      );
      assert.ok(
        listed.agents.find((a) => a.id === scheduler.agent.id)?.acts_for
          ?.access_ended_at,
      );
      assert.equal(
        listed.agents.find((a) => a.id === others.agent.id)?.acts_for
          ?.access_ended_at,
        null,
      );
      // No new key while she is ended: it would be off from its first call.
      const refused = await call(
        "POST",
        `/api/agents/${helper.agent.id}/keys`,
        ada,
      );
      assert.deepEqual(
        [refused.status, await refused.json()],
        [409, { error: "access_ended" }],
      );

      await act(lena, "restore");
      for (const k of lenaKeys)
        assert.equal((await sites(key(k.key))).status, 200);
      assert.equal((await sites(key(gone.key))).status, 401);
      assert.equal(
        parseAgentDetail((await detail(ada, helper.agent.id)).body).acts_for
          ?.access_ended_at,
        null,
      );
      for (const k of [helper.key, second])
        await call(
          "POST",
          `/api/agents/${helper.agent.id}/keys/${k.id}/revoke`,
          ada,
        );
      assert.deepEqual((await personAt(lena)).agents, ["Lena scheduler"]);
    });

    it("keeps an agent working when its person loses a role at one site", async () => {
      const ivo = await staff("Ivo Sample");
      const bot = await added({ name: "Ivo helper", acts_for_id: ivo.id });
      await withActor(h.pool, h.admin, (tx) =>
        updateRecord(tx, "site_member", ivo.eastMember, { roles: [] }),
      );
      assert.equal((await sites(key(bot.key.key))).status, 200);
      assert.equal(
        parseAgentDetail((await detail(ada, bot.agent.id)).body).acts_for
          ?.access_ended_at,
        null,
      );
    });
  });
});
