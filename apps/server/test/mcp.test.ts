import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { after, before, describe, it } from "node:test";
import { createRecord, removeRecord, withActor } from "@hum/db";
import {
  type AddAgentRequest,
  AGENT_KEY_PREFIX,
  agentCallReason,
  dayIn,
  labelToken,
  newReportChart,
  parseAgentWithKey,
  type Role,
} from "@hum/session";
import { createAgentsService } from "../src/agents.ts";
import { createAiService, loadAiConfig } from "../src/ai.ts";
import { createApp, SESSION_COOKIE } from "../src/app.ts";
import { createAssetTypesService } from "../src/asset-types.ts";
import { MCP_TOOL_NAMES } from "../src/mcp.ts";
import { MCP_READS } from "../src/mcp-reads.ts";
import {
  createPurchasingService,
  signedInPurchasing,
} from "../src/purchasing.ts";
import { createTimeSheetExports } from "../src/time-sheet-exports.ts";
import { REVIEW_UNDO_GRACE_MS } from "../src/undo-time.ts";
import { purchasePhoneData } from "./purchase-phone-data.ts";
import {
  callHeaders,
  noonZone,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

// Hum's MCP server (#574): raw JSON-RPC over app.request, in both protocol
// eras, on the same key and the same /api path as the API. Agent keys stay in
// memory and are never printed.

type Headers = Record<string, string>;
// biome-ignore lint/suspicious/noExplicitAny: test answers vary by route
type Answer = any;
type App = ReturnType<typeof createApp>;

const MODERN = "2026-07-28";
const LEGACY = "2025-06-18";
const META = {
  "io.modelcontextprotocol/protocolVersion": MODERN,
  "io.modelcontextprotocol/clientCapabilities": {},
};
const ENV = { incoming: { socket: { remoteAddress: "192.0.2.10" } } };
const zone = noonZone();
const minutesAgo = (n: number) =>
  new Date(Date.now() - n * 60_000).toISOString();

const TOOLS = [
  ...MCP_READS.map((t) => t.name),
  "list_comments",
  "propose_asset",
  "propose_asset_changes",
  "propose_location",
  "propose_location_changes",
  "propose_work_order_status",
  "propose_meter_reading",
  "submit_fixed_meter_reading",
  "propose_request",
  "propose_priority",
  "propose_triage",
  "propose_work_order",
  "propose_work_order_changes",
  "propose_work_order_comment",
  "propose_work_order_comment_edit",
  "withdraw_work_order_comment",
].sort();

describe("Hum's MCP server on the agent key (#574)", () => {
  let h: SyncHarness;
  let app: App;
  let low: App;
  let proposals: ReturnType<typeof services>["agentProposals"];
  let clock = Date.now();
  let aiCalls = 0;
  let ada: Headers;
  let north: string;
  let south: string;
  let filler: string;
  let bay: string;
  let shift: string;
  const people = new Map<string, string>();
  const tokens = new Map<string, Headers>();
  const keys = new Map<string, Headers>();
  const agents = new Map<string, { id: string; keyId: string }>();
  const orders = new Map<string, string>();

  const id = (who: string) => people.get(who) as string;
  const as = (who: string) => (tokens.get(who) ?? keys.get(who)) as Headers;
  const why = { reason: "Bearing noise rose on the last three rounds" };

  async function api(
    who: Headers,
    method: string,
    path: string,
    body?: unknown,
    on = app,
  ) {
    const res = await on.request(
      `http://hum.test${path}`,
      {
        method,
        headers: callHeaders(who),
        body: body === undefined ? undefined : JSON.stringify(body),
      },
      ENV,
    );
    const text = await res.text();
    return {
      status: res.status,
      retryAfter: res.headers.get("retry-after"),
      body: (text ? JSON.parse(text) : null) as Answer,
    };
  }

  function post(who: Headers, body: string, headers: Headers = {}, on = app) {
    return on.request(
      "http://hum.test/api/mcp",
      {
        method: "POST",
        headers: { "content-type": "application/json", ...headers, ...who },
        body,
      },
      ENV,
    );
  }

  const withCallId = (params: Record<string, unknown>) =>
    String(params.name).startsWith("propose_")
      ? {
          ...params,
          arguments: { call_id: randomUUID(), ...(params.arguments as object) },
        }
      : params;

  /** A 2026-07-28 request: the envelope in `_meta` and the standard headers. */
  async function modern(
    who: Headers,
    method: string,
    params: Record<string, unknown> = {},
    on = app,
  ) {
    const name = typeof params.name === "string" ? params.name : undefined;
    const res = await post(
      who,
      JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method,
        params: { ...withCallId(params), _meta: META },
      }),
      {
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": MODERN,
        "mcp-method": method,
        ...(name ? { "mcp-name": name } : {}),
      },
      on,
    );
    const text = await res.text();
    return {
      status: res.status,
      retryAfter: res.headers.get("retry-after"),
      body: (text ? JSON.parse(text) : null) as Answer,
    };
  }

  /** A 2025-era request, answered as a short SSE stream. */
  async function legacy(
    who: Headers,
    method: string,
    params: Record<string, unknown> = {},
    notification = false,
  ) {
    const res = await post(
      who,
      JSON.stringify({
        jsonrpc: "2.0",
        ...(notification ? {} : { id: 7 }),
        method,
        params,
      }),
      {
        accept: "application/json, text/event-stream",
        ...(method === "initialize" ? {} : { "mcp-protocol-version": LEGACY }),
      },
    );
    const text = await res.text();
    const data = text
      .split("\n")
      .filter((line) => line.startsWith("data: ") && line.length > 6)
      .map((line) => JSON.parse(line.slice(6)));
    return { status: res.status, body: data.at(-1) as Answer };
  }

  async function tool(who: Headers, name: string, args?: unknown, on = app) {
    const res = await modern(
      who,
      "tools/call",
      {
        name,
        ...(args === undefined ? {} : { arguments: args }),
      },
      on,
    );
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const result = res.body.result;
    assert.equal(result.content.length, 1);
    assert.equal(result.content[0].type, "text");
    return {
      isError: result.isError as boolean,
      body: JSON.parse(result.content[0].text) as Answer,
    };
  }

  const asTool = (res: { status: number; body: Answer }) => ({
    isError: res.status >= 400,
    body: res.body,
  });

  /** Starts the key's minute now, so a slow run can't reset the count midway. */
  const startMinute = (keyId: string) =>
    withActor(h.pool, h.admin, (tx) =>
      tx.client.query(
        "UPDATE agent_key SET window_started_at = clock_timestamp(), window_calls = 0 WHERE id = $1",
        [keyId],
      ),
    );

  const keyRow = async (keyId: string) =>
    (
      await h.pool.query<{ last_used_at: Date | null; window_calls: number }>(
        "SELECT last_used_at, window_calls FROM agent_key WHERE id = $1",
        [keyId],
      )
    ).rows[0];

  /**
   * An answer with the ids of twin records, codes, proposal ids and times
   * made alike, so a call through MCP compares with the same call through
   * the API on its own copy of the record.
   */
  const twins = (body: Answer, ids: readonly string[]) => {
    let text = JSON.stringify(body);
    for (const twin of ids) text = text.replaceAll(twin, "<record>");
    return JSON.parse(
      text
        .replace(/"(\w*_)?code":"[^"]*"/g, '"$1code":"<code>"')
        .replace(
          /"id":"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"/g,
          '"id":"<id>"',
        )
        .replace(
          /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:?\d{2})/g,
          "<time>",
        ),
    );
  };

  const auditMark = async () =>
    (
      await h.pool.query<{ n: string; top: string | null }>(
        "SELECT count(*) AS n, max(id)::text AS top FROM audit_entry",
      )
    ).rows[0];

  async function addAgent(name: string, sites: AddAgentRequest["sites"]) {
    const res = await api(ada, "POST", "/api/agents", {
      name,
      acts_for_id: null,
      sites,
      company_role: null,
    });
    assert.equal(res.status, 201, `adding ${name}`);
    const added = parseAgentWithKey(res.body);
    agents.set(name, { id: added.agent.id, keyId: added.key.id });
    keys.set(name, { authorization: `Bearer ${added.key.key}` });
  }

  async function member(site: string, who: string, roles: Role[]) {
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site,
        person_id: id(who),
        roles,
      }),
    );
  }

  async function newOrder(site: string, title: string, asset: string) {
    const made = await api(
      as("Priya"),
      "POST",
      `/api/sites/${site}/work-orders`,
      {
        asset_id: asset,
        location_id: null,
        title,
        work_type: "corrective",
        urgency: "normal",
      },
    );
    assert.equal(made.status, 201, JSON.stringify(made.body));
    return made.body.work_order.id as string;
  }

  before(async () => {
    const now = () => clock;
    h = await startSyncHarness({ now });
    const svc = services(h.appPool, undefined, undefined, now);
    proposals = svc.agentProposals;
    const { relay: _, ...rest } = svc;
    const base = {
      ...rest,
      assetTypes: createAssetTypesService({ pool: h.appPool }),
      timeSheetExports: createTimeSheetExports({ pool: h.appPool }),
      ai: createAiService({
        pool: h.appPool,
        config: loadAiConfig({}),
        fetch: async () => {
          aiCalls++;
          throw new Error("no AI provider here");
        },
      }),
    };
    const check = async () => ({ version: "test" });
    app = createApp({
      checkDatabase: check,
      services: {
        ...base,
        agents: createAgentsService({
          pool: h.appPool,
          callsPerMinute: 10_000,
        }),
      },
    });
    low = createApp({
      checkDatabase: check,
      services: {
        ...base,
        agents: createAgentsService({ pool: h.appPool, callsPerMinute: 3 }),
      },
    });
    ada = h.bearer((await h.signIn(h.admin)).token);
    north = (await h.createSite("North Works", [], undefined, zone)).id;
    south = (await h.createSite("South Works", [], undefined, zone)).id;
    const assets = new Map<string, string>();
    await withActor(h.pool, h.admin, async (tx) => {
      for (const site of [north, south]) {
        const room = await createRecord(tx, "location", {
          site_id: site,
          name: "Bay 2",
        });
        const asset = await createRecord(tx, "asset", {
          site_id: site,
          name: site === north ? "Filler F-12" : "Pump P-4",
          location_id: room.id,
        });
        assets.set(site, asset.id);
        if (site === north) bay = room.id;
      }
    });
    filler = assets.get(north) as string;
    const staff: [string, string][] = [
      ["Priya", "Priya Nair"],
      ["Dan", "Dan Field"],
      ["Sam", "Sam Okoro"],
      ["Mona", "Mona Pell"],
    ];
    for (const [who, name] of staff) {
      people.set(who, await h.person(name));
      tokens.set(who, h.bearer((await h.signIn(id(who))).token));
    }
    for (const site of [north, south]) {
      await member(site, "Priya", ["Planner"]);
      await member(site, "Dan", ["Technician"]);
      await member(site, "Sam", ["Supervisor"]);
    }
    await member(north, "Mona", ["Manager"]);

    // Two minutes of Dan's time at each site; labour cost open at North only.
    const today = dayIn(zone, new Date());
    for (const site of [north, south]) {
      const rate = await api(ada, "POST", `/api/sites/${site}/labour-rates`, {
        target: { kind: "site_default" },
        rate: "40",
        from: today,
      });
      assert.equal(rate.status, 200, JSON.stringify(rate.body));
      const wo = await newOrder(
        site,
        "Reseat filler valve",
        assets.get(site) as string,
      );
      orders.set(site, wo);
      const led = await api(as("Priya"), "PATCH", `/api/work-orders/${wo}`, {
        lead_id: id("Dan"),
        assignee_ids: [],
      });
      assert.equal(led.status, 200, JSON.stringify(led.body));
      const time = await api(as("Dan"), "POST", `/api/work-orders/${wo}/time`, {
        kind: "manual",
        started_at: minutesAgo(3),
        ended_at: minutesAgo(1),
      });
      assert.equal(time.status, 201, JSON.stringify(time.body));
    }
    const setting = (await api(ada, "GET", `/api/sites/${north}/labour`)).body
      .setting;
    const opened = await api(ada, "PUT", `/api/sites/${north}/labour`, {
      version: setting.version,
      labour_cost_open: true,
      categories: setting.categories.map((c: Answer) => ({
        key: c.key,
        name: c.name,
        multiplier: c.multiplier,
        retired: c.retired_at !== null,
      })),
    });
    assert.equal(opened.status, 200, JSON.stringify(opened.body));

    const comment = await api(as("Priya"), "POST", "/api/comments", {
      id: randomUUID(),
      table: "work_order",
      record: orders.get(north),
      body: "Valve seat looks scored",
    });
    assert.equal(comment.status, 201, JSON.stringify(comment.body));
    const sent = await api(as("Dan"), "POST", "/api/requester/requests", {
      id: randomUUID(),
      label: labelToken({ kind: "asset", id: filler }),
      description: "Guard on the capper is cracked",
      photos: [],
    });
    assert.equal(sent.status, 201, JSON.stringify(sent.body));
    const day = await api(as("Priya"), "POST", `/api/sites/${north}/shifts`, {
      name: "Day shift",
      start_time: "06:00",
      end_time: "14:00",
      rotation_kind: "weekly",
      days_of_week: [1, 2, 3, 4, 5],
      effective_on: "2026-11-30",
    });
    assert.equal(day.status, 201, JSON.stringify(day.body));
    shift = day.body.id;

    await addAgent("Plant Copilot", [
      { site_id: north, roles: ["Planner"] },
      { site_id: south, roles: ["Planner"] },
    ]);
    await addAgent("Round Bot", [{ site_id: north, roles: ["Technician"] }]);
    await addAgent("Cost Bot", [
      { site_id: north, roles: ["Supervisor"] },
      { site_id: south, roles: ["Supervisor"] },
    ]);
    await addAgent("Manager Bot", [{ site_id: north, roles: ["Manager"] }]);
  });
  after(() => h.close());

  it("shakes hands in the 2025 era with a key: initialize, tools/list and tools/call", async () => {
    const bot = as("Plant Copilot");
    const hello = await legacy(bot, "initialize", {
      protocolVersion: LEGACY,
      capabilities: {},
      clientInfo: { name: "Test Client", version: "1.0.0" },
    });
    assert.equal(hello.status, 200);
    assert.equal(hello.body.result.protocolVersion, LEGACY);
    assert.equal(hello.body.result.serverInfo.name, "hum");
    assert.match(hello.body.result.instructions, /proposal/);
    assert.match(
      hello.body.result.instructions,
      /direct-write grant saves a change immediately only when the site policy allows it/,
    );
    assert.match(
      hello.body.result.instructions,
      /sites that review outside writes, set `accept_proposal: true` on propose_request and propose_triage to acknowledge that the result is a pending proposal/,
    );
    assert.match(hello.body.result.instructions, /not yet for agents/);
    const ready = await legacy(bot, "notifications/initialized", {}, true);
    assert.equal(ready.status, 202);
    const list = await legacy(bot, "tools/list");
    assert.deepEqual(
      list.body.result.tools.map((t: Answer) => t.name).sort(),
      TOOLS,
    );
    const sites = await legacy(bot, "tools/call", {
      name: "list_sites",
      arguments: {},
    });
    assert.equal(sites.body.result.isError, false);
    assert.deepEqual(
      JSON.parse(sites.body.result.content[0].text),
      (await api(bot, "GET", "/api/sites")).body,
    );
  });

  it("serves the 2026-07-28 era statelessly: discover, tools/list and tools/call, and refuses a subscription", async () => {
    const bot = as("Plant Copilot");
    const found = await modern(bot, "server/discover");
    assert.equal(found.status, 200, JSON.stringify(found.body));
    assert.deepEqual(found.body.result.supportedVersions, [MODERN]);
    assert.match(found.body.result.instructions, /a reason/);
    const list = await modern(bot, "tools/list");
    assert.equal(list.status, 200);
    const tools = list.body.result.tools as Answer[];
    assert.deepEqual(tools.map((t) => t.name).sort(), TOOLS);
    for (const t of tools) {
      const write = t.name.startsWith("propose_");
      const final = t.name === "withdraw_work_order_comment";
      assert.deepEqual(
        t.annotations,
        write || final || t.name === "submit_fixed_meter_reading"
          ? { readOnlyHint: false, destructiveHint: final }
          : { readOnlyHint: true },
        t.name,
      );
      assert.equal(t.inputSchema.type, "object", t.name);
      if (write) {
        assert.ok(t.inputSchema.required.includes("reason"), t.name);
        assert.equal(t.inputSchema.properties.override, undefined, t.name);
        assert.equal(t.inputSchema.properties.follow_up_of, undefined, t.name);
        assert.equal(t.inputSchema.properties.sources.maxItems, 20, t.name);
      }
    }
    const sites = await tool(bot, "list_sites");
    assert.deepEqual(sites, asTool(await api(bot, "GET", "/api/sites")));
    const listen = await modern(bot, "subscriptions/listen");
    assert.equal(listen.body.error.code, -32603);
  });

  it("refuses no key, a person's session and a revoked key with the API's own 401", async () => {
    const refused = {
      status: 401,
      retryAfter: null,
      body: {
        error: "key_refused",
        reason: agentCallReason("key_refused"),
        message: agentCallReason("key_refused"),
      },
    };
    const noKey = {
      ...refused,
      body: { error: "key_refused", reason: agentCallReason("key_refused") },
    };
    assert.deepEqual(await modern({}, "tools/list"), noKey);
    assert.deepEqual(await modern(as("Priya"), "tools/list"), noKey);
    const cookie = (await h.signIn(id("Priya"))).token;
    assert.deepEqual(
      await modern({ cookie: `${SESSION_COOKIE}=${cookie}` }, "tools/list"),
      noKey,
    );

    await addAgent("Short Bot", [{ site_id: north, roles: ["Planner"] }]);
    const bot = as("Short Bot");
    assert.equal((await modern(bot, "tools/list")).status, 200);
    const { id: agent, keyId } = agents.get("Short Bot") as {
      id: string;
      keyId: string;
    };
    const revoked = await api(
      ada,
      "POST",
      `/api/agents/${agent}/keys/${keyId}/revoke`,
      {},
    );
    assert.equal(revoked.status, 200);
    const onApi = await api(bot, "GET", "/api/sites");
    assert.deepEqual(onApi, refused);
    assert.deepEqual(await modern(bot, "tools/list"), onApi);
    assert.deepEqual(
      await modern(bot, "tools/call", { name: "list_sites" }),
      onApi,
    );

    const madeUp = {
      authorization: `Bearer ${AGENT_KEY_PREFIX}${"S".repeat(43)}`,
    };
    assert.deepEqual(await modern(madeUp, "tools/list"), refused);
    assert.deepEqual(
      await modern(madeUp, "tools/call", { name: "list_sites" }),
      refused,
    );
    for (const [who, answer] of [
      [madeUp, refused],
      [bot, refused],
      [as("Priya"), noKey],
      [{ cookie: `${SESSION_COOKIE}=${cookie}` }, noKey],
    ] as const)
      assert.deepEqual(await api(who, "GET", "/api/mcp"), answer);
  });

  it("refuses every MCP call while the person the agent acts for has no access, and serves it again after a restore (#1008)", async () => {
    people.set("Nia", await h.person("Nia Sample"));
    await member(north, "Nia", ["Technician"]);
    const added = await api(ada, "POST", "/api/agents", {
      name: "Nia helper",
      acts_for_id: id("Nia"),
      sites: [{ site_id: north, roles: ["Planner"] }],
      company_role: null,
    });
    assert.equal(added.status, 201);
    const bot = {
      authorization: `Bearer ${parseAgentWithKey(added.body).key.key}`,
    };
    assert.equal((await modern(bot, "tools/list")).status, 200);
    const nia = (action: string) =>
      api(ada, "POST", `/api/people/${id("Nia")}/${action}`, {});
    assert.equal((await nia("end-access")).status, 200);

    const off = {
      status: 401,
      retryAfter: null,
      body: {
        error: "person_access_ended",
        reason: agentCallReason("person_access_ended"),
        message: agentCallReason("person_access_ended"),
      },
    };
    const hello = await post(
      bot,
      JSON.stringify({
        jsonrpc: "2.0",
        id: 7,
        method: "initialize",
        params: {
          protocolVersion: LEGACY,
          capabilities: {},
          clientInfo: { name: "Test Client", version: "1.0.0" },
        },
      }),
      { accept: "application/json, text/event-stream" },
    );
    assert.equal(hello.status, 401);
    assert.deepEqual(await hello.json(), off.body);
    assert.deepEqual(await modern(bot, "tools/list"), off);
    assert.deepEqual(
      await modern(bot, "tools/call", { name: "list_sites" }),
      off,
    );
    assert.deepEqual(
      await modern(bot, "tools/call", {
        name: "propose_priority",
        arguments: { ...why },
      }),
      off,
    );
    assert.deepEqual(await api(bot, "GET", "/api/sites"), off);

    assert.equal((await nia("restore")).status, 200);
    assert.equal((await modern(bot, "tools/list")).status, 200);
    assert.equal(
      (await modern(bot, "tools/call", { name: "list_sites" })).status,
      200,
    );
  });

  it("shares the key's limit with the API and answers it the same way, Retry-After included", async () => {
    await addAgent("Busy Bot", [{ site_id: north, roles: ["Planner"] }]);
    const bot = as("Busy Bot");
    assert.equal(
      (await api(bot, "GET", "/api/sites", undefined, low)).status,
      200,
    );
    assert.equal(
      (await modern(bot, "tools/call", { name: "list_sites" }, low)).status,
      200,
    );
    assert.equal((await modern(bot, "tools/list", {}, low)).status, 200);
    const overMcp = await modern(bot, "tools/list", {}, low);
    const overApi = await api(bot, "GET", "/api/sites", undefined, low);
    assert.equal(overApi.status, 429);
    const wait = Number(overApi.retryAfter);
    const slowDown = (seconds: number) => ({
      error: "too_many_requests",
      reason: agentCallReason("too_many_requests"),
      message: `Slow down. Try again in ${seconds} ${seconds === 1 ? "second" : "seconds"}.`,
      retry_after: seconds,
    });
    assert.deepEqual(overApi.body, slowDown(wait));
    assert.ok(wait >= 1 && wait <= 60, String(wait));
    assert.equal(overMcp.status, overApi.status);
    assert.deepEqual(overMcp.body, slowDown(Number(overMcp.retryAfter)));
    assert.ok(Math.abs(Number(overMcp.retryAfter) - wait) <= 1);
  });

  it("counts one call per request, a tool call included, updates last used and keeps no read log", async () => {
    const { keyId } = agents.get("Plant Copilot") as { keyId: string };
    const bot = as("Plant Copilot");
    await startMinute(keyId);
    const mark = await auditMark();
    let was = await keyRow(keyId);
    for (const step of [
      () =>
        legacy(bot, "initialize", {
          protocolVersion: LEGACY,
          capabilities: {},
          clientInfo: { name: "Test Client", version: "1.0.0" },
        }),
      () => modern(bot, "server/discover"),
      () => tool(bot, "list_sites"),
      () => tool(bot, "list_work_orders", { site_id: north }),
      () => tool(bot, "get_work_order", { work_order_id: orders.get(north) }),
      () =>
        tool(bot, "list_comments", {
          record_type: "work_order",
          record_id: orders.get(north),
        }),
    ]) {
      await step();
      const now = await keyRow(keyId);
      assert.equal(now?.window_calls, (was?.window_calls ?? 0) + 1);
      assert.ok(now?.last_used_at);
      assert.ok(
        (now?.last_used_at?.getTime() ?? 0) >=
          (was?.last_used_at?.getTime() ?? 0),
      );
      was = now;
    }
    assert.deepEqual(await auditMark(), mark);
  });

  it("keeps the status tool on the move routes (#1474)", async () => {
    const bot = as("Plant Copilot");
    for (const move of ["priority", "undo-hold", "readiness", null]) {
      const reply = await tool(bot, "propose_work_order_status", {
        work_order_id: orders.get(north),
        move,
        ...why,
      });
      assert.deepEqual(
        [reply.isError, reply.body.error],
        [true, "bad_request"],
      );
    }
  });

  it("refuses a tool call outside the agent's role, as the API does", async () => {
    const tech = as("Round Bot");
    const wo = orders.get(north) as string;
    const priority = (await api(as("Priya"), "GET", `/api/work-orders/${wo}`))
      .body.work_order.priority;
    const args = { ...why, from: priority, to: priority === 1 ? 2 : 1 };
    const byTool = await tool(tech, "propose_priority", {
      work_order_id: wo,
      ...args,
    });
    assert.equal(byTool.isError, true);
    assert.equal(byTool.body.error, "role_refused");
    assert.deepEqual(
      byTool,
      asTool(await api(tech, "POST", `/api/work-orders/${wo}/priority`, args)),
    );
    // No role at South: South's work order is not found.
    const away = await tool(tech, "get_work_order", {
      work_order_id: orders.get(south),
    });
    assert.deepEqual([away.isError, away.body.error], [true, "not_found"]);
  });

  it("returns a typed estimated cost on a permitted key read without granting edits", async () => {
    const bot = as("Plant Copilot");
    const wo = orders.get(north) as string;
    const path = `/api/work-orders/${wo}`;
    await startMinute((agents.get("Plant Copilot") as { keyId: string }).keyId);
    const saved = await api(as("Priya"), "PATCH", path, { estimated_cost: 0 });
    assert.equal(saved.status, 200);
    const read = await tool(bot, "get_work_order", { work_order_id: wo });
    assert.equal(read.isError, false);
    assert.equal(read.body.work_order.estimated_cost, 0);
    // The suggestion helps a person type; a key hears so, on GET and HEAD.
    const offered = await api(bot, "GET", `${path}/estimated-cost-suggestion`);
    assert.deepEqual(
      [offered.status, offered.body.error],
      [403, "person_only"],
    );
    const head = await api(bot, "HEAD", `${path}/estimated-cost-suggestion`);
    assert.equal(head.status, 403);
    const refused = await api(bot, "PATCH", path, {
      estimated_cost: 10,
      ...why,
    });
    assert.equal(refused.status, 403);
    const cleared = await api(as("Priya"), "PATCH", path, {
      estimated_cost: null,
    });
    assert.equal(cleared.status, 200);
  });

  it("shows labour money where the site opens it and hides it where it doesn't", async () => {
    const bot = as("Cost Bot");
    const open = await tool(bot, "get_work_order_labour", {
      work_order_id: orders.get(north),
    });
    assert.equal(open.isError, false);
    assert.equal(open.body.excludes_labour, false);
    assert.equal(open.body.total_cost, "1.33");
    const closed = await tool(bot, "get_work_order_labour", {
      work_order_id: orders.get(south),
    });
    assert.equal(closed.body.excludes_labour, true);
    assert.equal(closed.body.total_cost, undefined);
    assert.ok(closed.body.lines.length > 0);
    for (const line of closed.body.lines) {
      assert.equal(line.cost, undefined);
      assert.equal(line.rate, undefined);
    }
    for (const site of [north, south]) {
      const byHand = await api(
        as("Sam"),
        "GET",
        `/api/work-orders/${orders.get(site)}/labour`,
      );
      assert.deepEqual(
        await tool(bot, "get_work_order_labour", {
          work_order_id: orders.get(site),
        }),
        asTool({ ...byHand, body: { ...byHand.body, next_cursor: null } }),
      );
    }
  });

  const reads = (): [string, Record<string, unknown>, string][] => [
    ["list_sites", {}, "/api/sites"],
    ["list_work_orders", { site_id: north }, `/api/sites/${north}/work-orders`],
    [
      "get_work_order",
      { work_order_id: orders.get(north) },
      `/api/work-orders/${orders.get(north)}`,
    ],
    [
      "get_work_order_labour",
      { work_order_id: orders.get(north) },
      `/api/work-orders/${orders.get(north)}/labour`,
    ],
    ["list_assets", { site_id: north }, `/api/sites/${north}/assets`],
    ["get_asset", { asset_id: filler }, `/api/assets/${filler}`],
    ["list_locations", { site_id: north }, `/api/sites/${north}/locations`],
    ["list_requests", { site_id: north }, `/api/sites/${north}/requests`],
    [
      "list_comments",
      { record_type: "work_order", record_id: orders.get(north) },
      `/api/comments?table=work_order&record=${orders.get(north)}`,
    ],
    ["list_my_proposals", {}, "/api/agent-proposals/mine"],
  ];

  it("answers the original read tools exactly as their API calls, and hides emails as the API does", async () => {
    for (const agent of ["Plant Copilot", "Manager Bot", "Cost Bot"]) {
      const bot = as(agent);
      for (const [name, args, path] of reads()) {
        const byTool = await tool(bot, name, args);
        assert.deepEqual(
          byTool,
          asTool(await api(bot, "GET", path)),
          `${agent} ${name}`,
        );
        assert.doesNotMatch(
          JSON.stringify(byTool.body),
          /@example\.test/,
          `${agent} ${name}`,
        );
      }
    }
    const bot = as("Plant Copilot");
    const counts = await tool(bot, "list_work_orders", { site_id: north });
    for (const field of ["shifts", "crews", "people", "sub_types"])
      assert.ok(Array.isArray(counts.body[field]), field);
    assert.ok(
      (await tool(bot, "list_requests", { site_id: north })).body.requests
        .length > 0,
    );
    assert.ok(
      (
        await tool(bot, "list_comments", {
          record_type: "work_order",
          record_id: orders.get(north),
        })
      ).body.comments.length > 0,
    );
  });

  it("gives the same answer through MCP as through the API for each proposal case", async () => {
    const wo = await newOrder(north, "Replace drive belt", filler);
    const safe = await newOrder(
      north,
      "Isolate filler for seal change",
      filler,
    );
    const { organisation_id } = (
      await h.pool.query<{ organisation_id: string }>(
        "SELECT organisation_id FROM site WHERE id = $1",
        [north],
      )
    ).rows[0] as { organisation_id: string };
    await withActor(h.pool, h.admin, async (tx) => {
      await createRecord(tx, "document", {
        id: randomUUID(),
        organisation_id,
        site_id: north,
        work_order_id: safe,
        kind: "instruction",
        safety: true,
        title: "Lockout procedure",
      });
    });
    const shut = await newOrder(north, "Fit hopper sensor", filler);
    const cancelled = await api(
      as("Priya"),
      "POST",
      `/api/work-orders/${shut}/cancel`,
      { from: "approved", reason: "Raised twice" },
    );
    assert.equal(cancelled.status, 200, JSON.stringify(cancelled.body));
    const priority = (await api(as("Priya"), "GET", `/api/work-orders/${wo}`))
      .body.work_order.priority;
    const create = {
      asset_id: filler,
      location_id: null,
      title: "Guard cracked on capper",
      work_type: "corrective",
      urgency: "high",
    };
    const { urgency: _, ...noUrgency } = create;

    type Case = {
      name: string;
      who?: string;
      tool: string;
      args: Record<string, unknown>;
      method: string;
      path: string;
      body: Record<string, unknown>;
      status: number;
    };
    const change = (
      args: Record<string, unknown>,
      status: number,
      name: string,
      on = wo,
    ): Case => ({
      name,
      tool: "propose_work_order_changes",
      args: { work_order_id: on, ...args },
      method: "PATCH",
      path: `/api/work-orders/${on}`,
      body: args,
      status,
    });
    const newOne = (
      args: Record<string, unknown>,
      status: number,
      name: string,
    ): Case => ({
      name,
      tool: "propose_work_order",
      args: { site_id: north, ...args },
      method: "POST",
      path: `/api/sites/${north}/work-orders`,
      body: args,
      status,
    });
    const cases: Case[] = [
      change({ ...why, estimated_hours: 3 }, 202, "a reason and no sources"),
      change(
        {
          ...why,
          estimated_hours: 4,
          sources: [{ kind: "asset", id: filler }],
        },
        202,
        "a reason and a source",
      ),
      change({ estimated_hours: 3 }, 400, "no reason"),
      change({ reason: "   ", estimated_hours: 3 }, 400, "a blank reason"),
      newOne(
        { ...why, ...create, override: { priority: 1, reason: "Line down" } },
        400,
        "an override on a create",
      ),
      change(
        { ...why, title: "Isolate and drain" },
        403,
        "safety content",
        safe,
      ),
      newOne({ ...why, ...noUrgency }, 400, "a create with no urgency"),
      newOne({ ...why, ...create }, 202, "a create with a suggested urgency"),
      {
        name: "a priority outside the role",
        who: "Round Bot",
        tool: "propose_priority",
        args: {
          work_order_id: wo,
          ...why,
          from: priority,
          to: priority === 1 ? 2 : 1,
        },
        method: "POST",
        path: `/api/work-orders/${wo}/priority`,
        body: { ...why, from: priority, to: priority === 1 ? 2 : 1 },
        status: 403,
      },
      change({ ...why, estimated_hours: 6 }, 409, "a closed work order", shut),
      change({ ...why, colour: "red" }, 400, "an unknown field"),
      newOne({ ...why, ...create, follow_up_of: wo }, 403, "a follow-up"),
    ];
    const proposalIds = new Set<string>();
    const scrub = (body: Answer) => {
      let text = JSON.stringify(body);
      if (body?.proposal?.id) proposalIds.add(body.proposal.id);
      for (const generated of proposalIds)
        text = text.replaceAll(generated, "<proposal>");
      return JSON.parse(
        text.replace(
          /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:?\d{2})/g,
          "<time>",
        ),
      );
    };
    for (const c of cases) {
      const who = as(c.who ?? "Plant Copilot");
      const viaApi = await api(who, c.method, c.path, c.body);
      assert.equal(
        viaApi.status,
        c.status,
        `${c.name}: ${JSON.stringify(viaApi.body)}`,
      );
      const viaMcp = await tool(who, c.tool, c.args);
      assert.deepEqual(
        { isError: viaMcp.isError, body: scrub(viaMcp.body) },
        { isError: viaApi.status >= 400, body: scrub(viaApi.body) },
        c.name,
      );
    }
  });

  it("gives the same answer through MCP as through the API for work orders and each new kind: proposed, granted, read-only and role refused (#575)", async () => {
    await addAgent("Grant All Bot", [{ site_id: north, roles: ["Planner"] }]);
    await addAgent("Paused Bot", [{ site_id: north, roles: ["Planner"] }]);
    for (const action of [
      "editWorkOrders",
      "editAssetsAndLocations",
      "triageRequests",
    ]) {
      const given = await api(
        ada,
        "PUT",
        `/api/agents/${agents.get("Grant All Bot")?.id}/grants`,
        { site_id: north, action, on: true },
      );
      assert.equal(given.status, 200, JSON.stringify(given.body));
    }
    const paused = await api(
      ada,
      "PUT",
      `/api/agents/${agents.get("Paused Bot")?.id}/read-only`,
      { on: true },
    );
    assert.equal(paused.status, 200, JSON.stringify(paused.body));

    const made = (table: "asset" | "location", fields: object) =>
      withActor(h.pool, h.admin, async (tx) => {
        const row = await createRecord(tx, table, {
          site_id: north,
          ...fields,
        });
        return row.id as string;
      });
    const sentRequest = async () => {
      const request = randomUUID();
      await withActor(h.pool, `request:${request}`, (tx) =>
        createRecord(tx, "request", {
          id: request,
          site_id: north,
          asset_id: filler,
          location_id: bay,
          description: "Guard on the labeller is loose",
          token_hash: createHash("sha256").update(randomUUID()).digest("hex"),
          device_hash: "b".repeat(64),
          ip_hash: "b".repeat(64),
        }),
      );
      return request;
    };
    const into = await newOrder(north, "Labeller guard rattles", filler);

    type Call = {
      tool: string;
      args: Record<string, unknown>;
      method: string;
      path: string;
      body: Record<string, unknown>;
    };
    type Kind = {
      name: string;
      target: () => Promise<string>;
      call: (id: string) => Call;
      /** A triage approve stays a proposal under a grant. */
      granted: number;
    };
    const onRecord = (
      tool: string,
      key: string,
      path: (id: string) => string,
      body: Record<string, unknown>,
      method = "PATCH",
    ) => ({
      call: (id: string) => ({
        tool,
        args: { [key]: id, ...why, ...body },
        method,
        path: path(id),
        body: { ...why, ...body },
      }),
    });
    const created = (
      tool: string,
      path: string,
      body: Record<string, unknown>,
    ) => ({
      target: async () => randomUUID(),
      call: (id: string) => ({
        tool,
        args: { site_id: north, id, ...why, ...body },
        method: "POST",
        path,
        body: { id, ...why, ...body },
      }),
    });
    const kinds: Kind[] = [
      {
        name: "a work order change",
        target: () => newOrder(north, "Tension capper chain", filler),
        ...onRecord(
          "propose_work_order_changes",
          "work_order_id",
          (id) => `/api/work-orders/${id}`,
          { estimated_hours: 2 },
        ),
        granted: 200,
      },
      {
        name: "an asset create",
        ...created("propose_asset", `/api/sites/${north}/assets`, {
          name: "Labeller L-2",
          location_id: bay,
        }),
        granted: 200,
      },
      {
        name: "an asset change",
        target: () => made("asset", { name: "Capper C-3", location_id: bay }),
        ...onRecord(
          "propose_asset_changes",
          "asset_id",
          (id) => `/api/assets/${id}`,
          { name: "Capper C-3 (rebuilt)" },
        ),
        granted: 200,
      },
      {
        name: "a location create",
        ...created("propose_location", `/api/sites/${north}/locations`, {
          name: "Bay 7",
          parent_id: bay,
        }),
        granted: 200,
      },
      {
        name: "a location change",
        target: () => made("location", { name: "Bay 8", parent_id: bay }),
        ...onRecord(
          "propose_location_changes",
          "location_id",
          (id) => `/api/locations/${id}`,
          { name: "Bay 8 East" },
        ),
        granted: 200,
      },
      {
        name: "a triage reject",
        target: sentRequest,
        ...onRecord(
          "propose_triage",
          "request_id",
          (id) => `/api/requests/${id}/decision`,
          { kind: "reject", requester_reason: "The guard was refitted today." },
          "POST",
        ),
        granted: 200,
      },
      {
        name: "a triage merge",
        target: sentRequest,
        ...onRecord(
          "propose_triage",
          "request_id",
          (id) => `/api/requests/${id}/decision`,
          { kind: "merge", work_order_id: into },
          "POST",
        ),
        granted: 200,
      },
      {
        name: "a triage approve",
        target: sentRequest,
        ...onRecord(
          "propose_triage",
          "request_id",
          (id) => `/api/requests/${id}/decision`,
          {
            kind: "approve",
            title: "Refit labeller guard",
            work_type: "corrective",
          },
          "POST",
        ),
        granted: 202,
      },
    ];
    const outcomes = (k: Kind) => [
      { who: "Plant Copilot", what: "proposed", status: 202 },
      { who: "Grant All Bot", what: "granted", status: k.granted },
      { who: "Paused Bot", what: "read-only", status: 403 },
      { who: "Round Bot", what: "role refused", status: 403 },
    ];
    for (const kind of kinds)
      for (const { who, what, status } of outcomes(kind)) {
        const name = `${kind.name}, ${what}`;
        const [apiTarget, mcpTarget] = [
          await kind.target(),
          await kind.target(),
        ];
        const viaApiCall = kind.call(apiTarget);
        const viaApi = await api(
          as(who),
          viaApiCall.method,
          viaApiCall.path,
          viaApiCall.body,
        );
        assert.equal(
          viaApi.status,
          status,
          `${name}: ${JSON.stringify(viaApi.body)}`,
        );
        const mcpCall = kind.call(mcpTarget);
        const viaMcp = await tool(as(who), mcpCall.tool, mcpCall.args);
        const ids = [apiTarget, mcpTarget];
        assert.deepEqual(
          { isError: viaMcp.isError, body: twins(viaMcp.body, ids) },
          { isError: viaApi.status >= 400, body: twins(viaApi.body, ids) },
          name,
        );
        if (what === "read-only")
          assert.equal(viaApi.body.error, "agent_read_only", name);
        if (what === "role refused")
          assert.equal(viaApi.body.error, "role_refused", name);
        if (what === "granted")
          assert.equal(
            "written" in viaApi.body,
            status === 200,
            `${name}: written only when saved`,
          );
      }

    // The main photo is a person's through MCP too, alone or riding along.
    const photo = await made("asset", { name: "Mixer M-2", location_id: bay });
    for (const who of ["Plant Copilot", "Grant All Bot"])
      for (const with_ of [{}, { name: "Mixer M-2b" }]) {
        const body = { ...why, ...with_, main_photo: null };
        const viaApi = await api(
          as(who),
          "PATCH",
          `/api/assets/${photo}`,
          body,
        );
        const viaMcp = await tool(as(who), "propose_asset_changes", {
          asset_id: photo,
          ...body,
        });
        assert.equal(viaApi.status, 403, who);
        assert.deepEqual(
          [viaMcp.isError, viaMcp.body],
          [true, viaApi.body],
          who,
        );
        assert.equal(viaMcp.body.error, "person_only", who);
      }
    const kept = await h.pool.query<{ name: string; proposals: number }>(
      `SELECT name, (SELECT count(*)::int FROM agent_proposal WHERE asset_id = $1)
              AS proposals
       FROM asset WHERE id = $1`,
      [photo],
    );
    assert.deepEqual(kept.rows[0], { name: "Mixer M-2", proposals: 0 });
  });

  it("lists in the README exactly the tools it serves (#575)", async () => {
    const readme = await readFile(
      new URL("../../../README.md", import.meta.url),
      "utf8",
    );
    const section = readme.slice(
      readme.indexOf("Its tools, each one API call"),
    );
    const listed = [
      ...section
        .slice(0, section.indexOf("\n\nThe purchase request list"))
        .matchAll(/`([a-z_]+)`/g),
    ].map((m) => m[1]);
    assert.deepEqual([...listed].sort(), [...MCP_TOOL_NAMES].sort());
    assert.deepEqual([...MCP_TOOL_NAMES].sort(), TOOLS);
  });

  it("answers a bad or tricky id with the API's own not_found, never another route", async () => {
    const bot = as("Plant Copilot");
    const wo = orders.get(north) as string;
    const notFound = await api(bot, "GET", "/api/work-orders/nope");
    assert.equal(notFound.status, 404);
    for (const trick of [
      "nope",
      "../..",
      "..%2F..",
      `${wo}/../../sites`,
      `..%2F..%2Fsites%2F${north}%2Fwork-orders`,
      `${wo}?x=1`,
      "",
      42,
      null,
    ]) {
      assert.deepEqual(
        await tool(bot, "get_work_order", { work_order_id: trick }),
        asTool(notFound),
        String(trick),
      );
      const priority = await tool(bot, "propose_priority", {
        work_order_id: trick,
        ...why,
        from: 2,
        to: 1,
      });
      assert.deepEqual(
        priority,
        asTool(
          await api(bot, "POST", "/api/work-orders/nope/priority", {
            ...why,
            from: 2,
            to: 1,
          }),
        ),
        String(trick),
      );
    }
    assert.deepEqual(
      await tool(bot, "list_comments", {
        record_type: "work_order&table=x",
        record_id: wo,
      }),
      asTool(await api(bot, "GET", `/api/comments?table=nope&record=${wo}`)),
    );
    assert.deepEqual(
      await tool(bot, "list_sites"),
      await tool(bot, "list_sites", {}),
    );
    assert.deepEqual(await tool(bot, "get_work_order"), asTool(notFound));
  });

  it("puts an MCP proposal in the Agent proposals queue, and in list_my_proposals with its outcome once decided", async () => {
    const bot = as("Plant Copilot");
    const wo = await newOrder(north, "Align filler drive", filler);
    const made = await tool(bot, "propose_work_order_changes", {
      work_order_id: wo,
      ...why,
      scheduled_day: "2027-01-12",
      scheduled_shift_id: shift,
    });
    assert.equal(made.isError, false, JSON.stringify(made.body));
    const proposal = made.body.proposal.id as string;
    const queue = await api(
      as("Priya"),
      "GET",
      `/api/sites/${north}/agent-proposals`,
    );
    assert.equal(queue.status, 200);
    assert.ok(
      JSON.stringify(queue.body).includes(proposal),
      "the proposal waits in the Agent proposals tab",
    );
    const waiting = (await tool(bot, "list_my_proposals")).body.proposals.find(
      (p: Answer) => p.id === proposal,
    );
    assert.equal(waiting.state, "waiting");

    const view = await api(
      as("Priya"),
      "GET",
      `/api/agent-proposals/${proposal}`,
    );
    const confirmed = await api(
      as("Priya"),
      "POST",
      `/api/agent-proposals/${proposal}/confirm`,
      { seen: view.body.proposal.seen },
    );
    assert.equal(confirmed.status, 200, JSON.stringify(confirmed.body));
    clock += REVIEW_UNDO_GRACE_MS + 1;
    await proposals.finalizeDue();
    const mine = await tool(bot, "list_my_proposals");
    assert.deepEqual(
      mine,
      asTool(await api(bot, "GET", "/api/agent-proposals/mine")),
    );
    const decided = mine.body.proposals.find((p: Answer) => p.id === proposal);
    assert.equal(decided.state, "confirmed");
  });

  it("saves a granted change at once, and refuses every write while the agent is read-only (#573)", async () => {
    await addAgent("Grant Bot", [{ site_id: north, roles: ["Planner"] }]);
    const bot = as("Grant Bot");
    const agent = `/api/agents/${agents.get("Grant Bot")?.id}`;
    const wo = await newOrder(north, "Grease capper turret", filler);
    const granted = await api(ada, "PUT", `${agent}/grants`, {
      site_id: north,
      action: "editWorkOrders",
      on: true,
    });
    assert.equal(granted.status, 200, JSON.stringify(granted.body));
    const change = (args: Record<string, unknown>) =>
      tool(bot, "propose_work_order_changes", {
        work_order_id: wo,
        ...why,
        ...args,
      });
    const hours = async () =>
      (await api(as("Priya"), "GET", `/api/work-orders/${wo}`)).body.work_order
        .estimated_hours;

    // The same calls through the API, on a twin work order, answer alike.
    const twin = await newOrder(north, "Grease capper turret", filler);
    const viaApi = (body: Record<string, unknown>) =>
      api(bot, "PATCH", `/api/work-orders/${twin}`, { ...why, ...body });
    const alike = (
      mcp: { isError: boolean; body: Answer },
      res: { status: number; body: Answer },
      what: string,
    ) =>
      assert.deepEqual(
        { isError: mcp.isError, body: twins(mcp.body, [wo, twin]) },
        { isError: res.status >= 400, body: twins(res.body, [wo, twin]) },
        what,
      );

    const saved = await change({ estimated_hours: 3 });
    assert.equal(saved.isError, false, JSON.stringify(saved.body));
    assert.ok(saved.body.written);
    assert.equal(saved.body.proposal, undefined);
    assert.equal(Number(await hours()), 3);
    const savedApi = await viaApi({ estimated_hours: 3 });
    assert.equal(savedApi.status, 200, JSON.stringify(savedApi.body));
    alike(saved, savedApi, "a granted change");
    const worded = await change({ title: "Grease the capper turret" });
    assert.ok(worded.body.proposal, JSON.stringify(worded.body));
    const wordedApi = await viaApi({ title: "Grease the capper turret" });
    assert.equal(wordedApi.status, 202, JSON.stringify(wordedApi.body));
    alike(worded, wordedApi, "a change outside the grant");

    const paused = await api(ada, "PUT", `${agent}/read-only`, { on: true });
    assert.equal(paused.status, 200, JSON.stringify(paused.body));
    const refused = await change({ estimated_hours: 5 });
    assert.equal(refused.isError, true);
    assert.equal(refused.body.error, "agent_read_only");
    assert.equal(Number(await hours()), 3);
    const refusedApi = await viaApi({ estimated_hours: 5 });
    assert.equal(refusedApi.status, 403, JSON.stringify(refusedApi.body));
    alike(refused, refusedApi, "a write while read-only");
    const read = await tool(bot, "get_work_order", { work_order_id: wo });
    assert.equal(read.isError, false, JSON.stringify(read.body));
  });

  it("refuses a batch, bad JSON and a GET, and still counts each as one call", async () => {
    const bot = as("Plant Copilot");
    const { keyId } = agents.get("Plant Copilot") as { keyId: string };
    await startMinute(keyId);
    const was = (await keyRow(keyId))?.window_calls ?? 0;
    const one = {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "list_sites", arguments: {} },
    };
    const batch = await post(bot, JSON.stringify([one, { ...one, id: 2 }]), {
      accept: "application/json, text/event-stream",
    });
    assert.equal(batch.status, 400);
    assert.equal(((await batch.json()) as Answer).error.code, -32600);
    const bad = await post(bot, "{not json", {
      accept: "application/json, text/event-stream",
    });
    assert.equal(bad.status, 400);
    assert.equal(((await bad.json()) as Answer).error.code, -32700);
    const get = await app.request(
      "http://hum.test/api/mcp",
      { method: "GET", headers: bot },
      ENV,
    );
    assert.equal(get.status, 405);
    assert.equal(get.headers.get("allow"), "POST");
    assert.equal((await keyRow(keyId))?.window_calls, was + 3);
    const anon = await app.request(
      "http://hum.test/api/mcp",
      { method: "GET" },
      ENV,
    );
    assert.equal(anon.status, 401);
  });

  it("works with the site's AI off and no provider", async () => {
    const bot = as("Plant Copilot");
    const made = await tool(bot, "propose_work_order", {
      site_id: north,
      ...why,
      location_id: bay,
      title: "Check bay lighting",
      work_type: "inspection",
      urgency: "low",
    });
    assert.equal(made.isError, false, JSON.stringify(made.body));
    assert.equal(aiCalls, 0);
  });
  it("matches the Planner session across record families and follows pages after deletion (#1467)", async () => {
    const bot = as("Plant Copilot"),
      person = as("Priya");
    const root = `/api/sites/${north}`;
    const request = (await api(person, "GET", `${root}/requests`)).body
      .requests[0].id;
    const order = orders.get(north);
    const { type, document } = await withActor(h.pool, h.admin, async (tx) => {
      const { organisation_id } = (
        await tx.client.query("SELECT organisation_id FROM site WHERE id=$1", [
          north,
        ])
      ).rows[0];
      const type = await createRecord(tx, "asset_type", {
        organisation_id,
        name: "Rotary filler",
      });
      const document = await createRecord(tx, "document", {
        id: randomUUID(),
        organisation_id,
        site_id: north,
        work_order_id: order,
        kind: "instruction",
        safety: false,
        title: "Filler inspection",
      });
      return { type, document };
    });
    const meter = (
      await api(person, "POST", `${root}/assets/${filler}/meters`, {
        name: "Drive hours",
        kind: "hours",
        unit: "hr",
      })
    ).body.meter.id;
    for (const value of [1, 2]) {
      const sent = await api(
        as("Dan"),
        "POST",
        `${root}/meters/${meter}/readings`,
        {
          id: randomUUID(),
          value,
          recorded_at: minutesAgo(5 - value),
          source: "typed",
        },
      );
      assert.ok(sent.status < 300, JSON.stringify(sent.body));
    }
    const pm = await api(person, "POST", `${root}/pms`, {
      asset_id: filler,
      title: "Review drive",
      interval_days: 10,
      start_on: dayIn(zone, new Date()),
      lead_days: 4,
    });
    assert.equal(pm.status, 201, JSON.stringify(pm.body));
    for (const path of [
      `${root}/work-orders`,
      `/api/work-orders/${order}`,
      `/api/comments?table=work_order&record=${order}`,
      `${root}/requests`,
      `${root}/requests/${request}`,
      `${root}/locations`,
      `${root}/locations/${bay}`,
      `${root}/assets`,
      `/api/assets/${filler}`,
      `${root}/asset-types`,
      `${root}/asset-types/${type.id}`,
      `${root}/pms`,
      `${root}/pms/${pm.body.pm.id}`,
      `${root}/assets/${filler}/meters`,
      `${root}/meters/${meter}`,
      `/api/work-orders/${order}/documents`,
      `/api/documents/${document.id}`,
      `${root}/part-transfers`,
    ]) {
      const human = await api(person, "GET", path);
      const key = await api(bot, "GET", path);
      assert.equal(human.status, 200, path);
      assert.equal(key.status, 200, path);
      const { next_cursor, ...data } = key.body;
      assert.ok(next_cursor == null, path);
      // A key doesn't read approvals: they are people's (#1481, #1488).
      for (const row of human.body.work_orders ?? [human.body.work_order])
        delete row?.approval;
      delete human.body.approval_asks_on;
      // Work orders and PMs name the stored `approved` to_plan for a key (#1453).
      const named = path.includes("/work-orders") || path.includes("/pms");
      assert.deepEqual(
        named
          ? JSON.parse(
              JSON.stringify(data).replaceAll('"to_plan"', '"approved"'),
            )
          : data,
        human.body,
        path,
      );
    }
    const args = { site_id: north, meter_id: meter, limit: 1 };
    const first = await tool(bot, "get_meter", args);
    assert.equal(first.body.readings.length, 1);
    assert.ok(first.body.next_cursor);
    const second = await tool(bot, "get_meter", {
      ...args,
      cursor: first.body.next_cursor,
    });
    assert.equal(second.body.next_cursor, null);
    assert.deepEqual(
      [...first.body.readings, ...second.body.readings],
      (await api(person, "GET", `${root}/meters/${meter}`)).body.readings,
    );
    assert.equal(
      (await tool(bot, "get_meter", { ...args, limit: 501 })).body.error,
      "page_limit_invalid",
    );
    assert.equal(
      (await tool(bot, "get_meter", { ...args, site_id: south })).body.error,
      "not_found",
    );
    const locations = await withActor(h.pool, h.admin, async (tx) => {
      const ids = [];
      for (const name of ["000 Fixture", "001 Fixture", "002 Fixture"])
        ids.push(
          (await createRecord(tx, "location", { name, site_id: north })).id,
        );
      return ids;
    });
    const page = await tool(bot, "list_locations", {
      site_id: north,
      limit: 1,
    });
    assert.equal(page.body.locations[0].id, locations[0]);
    await withActor(h.pool, h.admin, (tx) =>
      removeRecord(tx, "location", locations[1] as string),
    );
    const next = await tool(bot, "list_locations", {
      site_id: north,
      limit: 2,
      cursor: page.body.next_cursor,
    });
    assert.deepEqual(
      next.body.locations.map((l: Answer) => l.id),
      [locations[2]],
    );
    assert.equal(
      (
        await tool(bot, "get_location", {
          site_id: north,
          location_id: locations[1],
        })
      ).body.error,
      "not_found",
    );
  });

  it("reads published numbers only while the role is in the audience, without storing runs (#1467)", async () => {
    const report = randomUUID(),
      root = `/api/sites/${north}/reports`,
      path = `${root}/${report}`;
    const bot = as("Plant Copilot"),
      actor = as("Priya");
    const made = await api(as("Mona"), "PUT", path, {
      revision: 0,
      name: "Drive totals",
      definition: {
        charts: [
          newReportChart(randomUUID(), "backlog_count"),
          newReportChart(randomUUID(), "cost_total"),
        ],
      },
    });
    assert.equal(made.status, 200, JSON.stringify(made.body));
    const args = { site_id: north, report_id: report };
    const numbers = () => tool(bot, "get_report_numbers", args);
    assert.equal((await numbers()).body.error, "not_found");
    assert.equal(
      (await tool(bot, "list_reports", args)).body.reports.length,
      0,
    );
    const share = async (access: string | null) => {
      const res = await api(as("Mona"), "PUT", `${path}/audiences`, {
        audience: { kind: "role", role: "Planner" },
        access,
      });
      assert.equal(res.status, 200, JSON.stringify(res.body));
    };
    await share("viewer");
    const mark = await auditMark();
    const human = await api(actor, "GET", `${path}/numbers`);
    assert.equal(human.status, 200, JSON.stringify(human.body));
    assert.equal(human.body.results.length, 2);
    assert.equal(human.body.results[0].measure, "backlog_count");
    assert.equal(typeof human.body.results[0].figures.total.value, "number");
    const page = await tool(bot, "get_report_numbers", { ...args, limit: 1 });
    assert.equal(page.body.results.length, 1);
    assert.ok(page.body.next_cursor);
    const rest = await tool(bot, "get_report_numbers", {
      ...args,
      limit: 1,
      cursor: page.body.next_cursor,
    });
    assert.deepEqual(rest.body.results, human.body.results.slice(1));
    assert.equal(rest.body.next_cursor, null);
    assert.deepEqual((await numbers()).body, {
      ...human.body,
      next_cursor: null,
    });
    assert.equal(human.body.labour, "cost");
    assert.deepEqual(
      (await tool(bot, "list_reports", args)).body.reports,
      (await api(actor, "GET", root)).body.reports,
    );
    assert.equal(
      (await tool(as("Round Bot"), "get_report_numbers", args)).body.error,
      "not_found",
    );
    assert.equal(
      (await tool(bot, "get_report_numbers", { ...args, site_id: south })).body
        .error,
      "not_found",
    );
    assert.equal(
      (await api(bot, "GET", `/api/sites/${north}/report-drafts`)).body.error,
      "person_only",
    );
    assert.equal(
      (
        await h.pool.query("SELECT 1 FROM report_run WHERE report_id=$1", [
          report,
        ])
      ).rowCount,
      0,
    );
    assert.deepEqual(await auditMark(), mark);
    await share(null);
    assert.equal((await numbers()).body.error, "not_found");
    assert.equal(
      (
        await tool(bot, "get_report_numbers", {
          ...args,
          cursor: page.body.next_cursor,
        })
      ).body.error,
      "not_found",
    );
  });

  it("excludes labour from site-shared numbers when the site keeps it private (#1467)", async () => {
    const id = randomUUID();
    const path = `/api/sites/${south}/reports/${id}`;
    const report = await api(ada, "PUT", path, {
      revision: 0,
      name: "Packing costs",
      definition: { charts: [newReportChart(randomUUID(), "cost_labour")] },
    });
    assert.equal(report.status, 200, JSON.stringify(report.body));
    const share = await api(ada, "PUT", `${path}/audiences`, {
      audience: { kind: "site" },
      access: "viewer",
    });
    assert.equal(share.status, 200, JSON.stringify(share.body));
    const byHand = await api(as("Priya"), "GET", `${path}/numbers`);
    const key = await tool(as("Plant Copilot"), "get_report_numbers", {
      site_id: south,
      report_id: id,
    });
    assert.deepEqual(key.body, { ...byHand.body, next_cursor: null });
    assert.equal(key.body.labour, "none");
    assert.equal(key.body.results[0].figures.total.value, null);
  });

  it("matches site Admin people and Manager rates, keeping Planner restrictions (#1467)", async () => {
    const administrator = await h.person("Aria Vale");
    people.set("Aria", administrator);
    await member(north, "Aria", ["Admin"]);
    const human = h.bearer((await h.signIn(administrator)).token);
    await addAgent("Directory Reader", [{ site_id: north, roles: ["Admin"] }]);
    const key = as("Directory Reader");
    const list = await tool(key, "list_people", { site_id: north });
    assert.equal(list.isError, false, JSON.stringify(list.body));
    const person = id("Dan");
    const expected = await api(human, "GET", `/api/people?site=${north}`);
    assert.ok(list.body.people.some((p: Answer) => p.id === person));
    assert.deepEqual(
      list.body.people.find((p: Answer) => p.id === person),
      expected.body.people.find((p: Answer) => p.id === person),
    );
    const detail = await tool(key, "get_person", { person_id: person });
    assert.equal(detail.isError, false);
    const { next_cursor, ...data } = detail.body;
    assert.deepEqual(
      data,
      (await api(human, "GET", `/api/people/${person}`)).body,
    );
    const rates = await tool(as("Manager Bot"), "get_site_labour", {
      site_id: north,
    });
    assert.deepEqual(
      rates.body.rates,
      (await api(as("Mona"), "GET", `/api/sites/${north}/labour`)).body.rates,
    );
    assert.ok(rates.body.rates.length);
    for (const name of ["list_people", "get_site_labour"]) {
      const denied = await tool(as("Plant Copilot"), name, { site_id: north });
      assert.ok(denied.isError && denied.body.error && denied.body.message);
      assert.equal(denied.body.rates, undefined);
      assert.equal(denied.body.people, undefined);
    }
  });

  it("reads stock and the purchasing queue and order as a Manager, never as a Technician (#1467)", async () => {
    const {
      h: db,
      site,
      buyer,
      reviewer,
      lead,
      fixture,
      other,
    } = await purchasePhoneData();
    try {
      const pool = db.appPool;
      const purchasing = createPurchasingService({
        pool,
        policy: signedInPurchasing,
      });
      const svc = services(
        pool,
        undefined,
        undefined,
        Date.now,
        undefined,
        purchasing,
      );
      const server = createApp({
        checkDatabase: async () => ({ version: "test" }),
        services: { ...svc, purchasing },
      });
      const submitted = await purchasing.submit(buyer, site.id, {
        part_bin_id: fixture.placement.id,
        part_vendor_id: fixture.first.id,
        units: 8,
        jobs: [],
      });
      assert.ok("request" in submitted, JSON.stringify(submitted));
      const request = submitted.request;
      const approved = await purchasing.decideRequest(
        reviewer,
        site.id,
        request.id,
        request.version,
        { decision: "approve", reason: null },
      );
      assert.ok("request" in approved);
      const created = await purchasing.createOrder(
        buyer,
        site.id,
        request.id,
        approved.request.version,
      );
      assert.ok("request" in created && created.request.order);
      const order = created.request.order;
      const root = `/api/sites/${site.id}`;
      for (const [role, person] of [
        ["Manager", reviewer],
        ["Technician", lead],
      ] as const) {
        const agent = await svc.agents.add(db.admin, {
          name: `${role} Reader`,
          acts_for_id: null,
          sites: [{ site_id: site.id, roles: [role] }],
          company_role: null,
        });
        assert.ok("key" in agent);
        const key = db.bearer(agent.key.key);
        const session = db.bearer((await db.signIn(person)).token);
        for (const [name, path, params] of [
          ["list_parts", "parts", {}],
          [
            "get_part",
            `parts/${fixture.part.id}`,
            { part_id: fixture.part.id },
          ],
          ["list_storerooms", "storerooms", {}],
          ["list_purchase_requests", "purchase-requests", {}],
          [
            "get_purchase_request",
            `purchase-requests/${request.id}`,
            { request_id: request.id },
          ],
          [
            "get_purchase_order",
            `purchase-orders/${order.id}`,
            { order_id: order.id },
          ],
        ] as const) {
          const url = `${root}/${path}`;
          const byHand = await api(session, "GET", url, undefined, server);
          const byKey = await api(key, "GET", url, undefined, server);
          assert.equal(byKey.status, byHand.status, path);
          const byTool = await tool(
            key,
            name,
            { site_id: site.id, ...params },
            server,
          );
          assert.deepEqual(byTool, asTool(byKey), name);
          if (role === "Technician" && path.startsWith("purchase")) {
            assert.ok(byTool.isError && byTool.body.message);
            assert.ok(!JSON.stringify(byTool.body).includes(order.code));
          } else {
            assert.equal(byKey.status, 200, path);
            const { next_cursor, ...data } = byKey.body;
            assert.deepEqual(data, byHand.body, name);
          }
        }
        assert.equal(
          (
            await tool(
              key,
              "get_purchase_order",
              { site_id: other.id, order_id: order.id },
              server,
            )
          ).body.error,
          "not_found",
        );
        assert.equal(
          (await api(key, "POST", `${root}/purchase-requests`, {}, server))
            .status,
          403,
        );
      }
    } finally {
      await db.close();
    }
  });
});
