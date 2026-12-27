import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import { after, before, describe, it } from "node:test";
import {
  type ActorTx,
  createRecord,
  removeRecord,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type AddAgentRequest,
  AGENT_KEY_PREFIX,
  parseAgentWithKey,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { createAgentsService } from "../src/agents.ts";
import { createApp } from "../src/app.ts";
import { createAuditService } from "../src/audit.ts";
import {
  API_VERSION_HEADER,
  KEY_ERROR_CODES,
  shapeKeyError,
} from "../src/key-errors.ts";
import { itemKey } from "../src/key-pages.ts";
import { pruneKeyCalls, REQUEST_ID_HEADER } from "../src/key-requests.ts";
import { runPmSweep } from "../src/pms.ts";
import {
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

type Headers = Record<string, string>;
type Item = { id: string; name: string; status?: string };
type Listed<Field extends string> = Record<Field, Item[]> & {
  next_cursor: string | null;
};
type Written = { written: { target: string } };
interface Refusal {
  error: string;
  message: string;
  field?: string;
  retry_after?: number;
}
interface ToolList {
  result: {
    tools: {
      name: string;
      annotations: { readOnlyHint: boolean };
      inputSchema: { properties: Record<string, unknown>; required: string[] };
    }[];
  };
}
type App = ReturnType<typeof createApp>;
interface Sent {
  /** The caller's own request ID; a new one for each write unless given, none when null. */
  requestId?: string | null;
  headers?: Headers;
  on?: App;
}

/** A JSON body, or the last message of an MCP event stream. */
function jsonOf(type: string, text: string): unknown {
  if (/json/.test(type)) return JSON.parse(text);
  const sent = text.split("\n").filter((line) => /^data: ./.test(line));
  return /event-stream/.test(type)
    ? JSON.parse(sent.at(-1)?.slice(6) ?? "null")
    : null;
}

const why = { reason: "Bearing noise rose on the last three rounds" };

describe("the contract of every key call (#1456)", () => {
  let h: SyncHarness;
  let app: App;
  let small: App;
  let low: App;
  let audit: ReturnType<typeof createAuditService>;
  let ada: Headers;
  let north: string;
  let south: string;
  let bay: string;
  let filler: string;
  const keys = new Map<string, Headers>();
  const agents = new Map<string, string>();

  const as = (who: string) => keys.get(who) as Headers;
  const agentId = (name: string) => agents.get(name) as string;

  async function call<Body = unknown>(
    who: Headers,
    method: string,
    path: string,
    body?: unknown,
    { requestId, headers, on = app }: Sent = {},
  ) {
    const res = await on.request(
      `http://hum.test${path}`,
      {
        method,
        headers: {
          "content-type": "application/json",
          ...(who === ada || method === "GET" || requestId === null
            ? {}
            : { [REQUEST_ID_HEADER]: requestId ?? randomUUID() }),
          ...headers,
          ...who,
        },
        body:
          body === undefined
            ? undefined
            : typeof body === "string"
              ? body
              : JSON.stringify(body),
      },
      { incoming: { socket: { remoteAddress: "192.0.2.10" } } },
    );
    const text = await res.text();
    return {
      status: res.status,
      headers: res.headers,
      text,
      body: jsonOf(res.headers.get("content-type") ?? "", text) as Body,
    };
  }

  async function addAgent(name: string, sites: AddAgentRequest["sites"]) {
    const res = await call(ada, "POST", "/api/agents", {
      name,
      acts_for_id: null,
      sites,
      company_role: null,
    });
    assert.equal(res.status, 201, `adding ${name}`);
    const added = parseAgentWithKey(res.body);
    agents.set(name, added.agent.id);
    keys.set(name, { authorization: `Bearer ${added.key.key}` });
  }

  const grant = async (agent: string, action: string, on = true) => {
    const res = await call(ada, "PUT", `/api/agents/${agentId(agent)}/grants`, {
      site_id: north,
      action,
      on,
    });
    assert.equal(res.status, 200, res.text);
  };

  const readOnly = async (agent: string, on: boolean) => {
    const path = `/api/agents/${agentId(agent)}/read-only`;
    assert.equal((await call(ada, "PUT", path, { on })).status, 200);
  };

  async function roles(agent: string, held: string[] | null) {
    const found = await h.pool.query<{ id: string }>(
      "SELECT id FROM site_member WHERE person_id = $1 AND site_id = $2",
      [agentId(agent), north],
    );
    const id = found.rows[0]?.id as string;
    await withActor(h.pool, h.admin, (tx) =>
      held
        ? updateRecord(tx, "site_member", id, { roles: held })
        : removeRecord(tx, "site_member", id),
    );
  }

  const location = (name: string) => ({ ...why, name, parent_id: null });
  const locations = (site = () => north) => `/api/sites/${site()}/locations`;
  const named = async (name: string) =>
    (
      await h.pool.query<{ id: string }>(
        "SELECT id FROM location WHERE name = $1",
        [name],
      )
    ).rows.map((r) => r.id);
  const proposalsFor = async (name: string) =>
    (
      await h.pool.query(
        "SELECT 1 FROM agent_proposal WHERE proposed ->> 'name' = $1",
        [name],
      )
    ).rowCount;

  async function mcp<Body = unknown>(
    who: Headers,
    name: string,
    args: object,
    on = app,
  ) {
    const res = await call<{
      result: { isError: boolean; content: [{ text: string }] };
    }>(
      who,
      "POST",
      "/api/mcp",
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name, arguments: args },
      },
      {
        requestId: null,
        on,
        headers: {
          accept: "application/json, text/event-stream",
          "mcp-protocol-version": "2025-06-18",
        },
      },
    );
    assert.equal(res.status, 200, res.text);
    const { isError, content } = res.body.result;
    return { isError, body: JSON.parse(content[0].text) as Body };
  }

  function assertError(answer: { body: unknown; text?: string }, code: string) {
    const body = answer.body as Refusal | null;
    assert.ok(body, answer.text);
    assert.equal(body.error, code, answer.text);
    assert.equal(typeof body.message, "string");
    assert.ok(body.message.length > 0);
    assert.ok(
      (KEY_ERROR_CODES as string[]).includes(code),
      `${code} is listed`,
    );
    return body;
  }

  before(async () => {
    h = await startSyncHarness();
    const svc = services(h.appPool);
    const { relay: _, ...rest } = svc;
    audit = createAuditService({ pool: h.appPool, backgroundAbove: 2 });
    const build = (callsPerMinute: number, more: object = {}) =>
      createApp({
        checkDatabase: async () => ({ version: "test" }),
        services: {
          ...rest,
          audit,
          agents: createAgentsService({ pool: h.appPool, callsPerMinute }),
        },
        ...more,
      });
    app = build(100_000);
    small = build(100_000, { pageSizes: { size: 3, max: 5 } });
    low = build(2);
    ada = h.bearer((await h.signIn(h.admin)).token);
    north = (await h.createSite("North Works", [])).id;
    south = (await h.createSite("South Works", [])).id;
    await withActor(h.pool, h.admin, async (tx) => {
      bay = (
        await createRecord(tx, "location", { site_id: north, name: "Bay 2" })
      ).id;
      filler = (
        await createRecord(tx, "asset", {
          site_id: north,
          name: "Filler F-12",
          location_id: bay,
        })
      ).id;
      await createRecord(tx, "location", { site_id: south, name: "Hall 1" });
    });
    const both = (role: "Planner" | "Admin" | "Technician") =>
      [north, south].map((site_id) => ({ site_id, roles: [role] }));
    for (const name of [
      "Plant Copilot",
      "Second Bot",
      "Demoted Bot",
      "Gone Bot",
      "Quiet Bot",
      "Ungranted Bot",
    ])
      await addAgent(name, both("Planner"));
    await addAgent("Records Bot", both("Admin"));
    await addAgent("Round Bot", both("Technician"));
    await addAgent("Busy Bot", both("Planner"));
    for (const name of ["Plant Copilot", "Ungranted Bot", "Quiet Bot"])
      await grant(name, "editAssetsAndLocations");
  });
  after(() => h.close());

  describe("one error shape (rule 5)", () => {
    it("gives every refusal a listed code and plain words, whichever layer refused", async () => {
      const bot = as("Plant Copilot");
      const wrong = { authorization: `Bearer ${AGENT_KEY_PREFIX}wrong` };
      const nothing = randomUUID();
      const cases: [
        string,
        number,
        string,
        Headers,
        string,
        string,
        unknown?,
      ][] = [
        ["a bad key", 401, "key_refused", wrong, "GET", "/api/sites"],
        ["no route", 404, "not_found", bot, "GET", "/api/nothing-here"],
        ["no record", 404, "not_found", bot, "GET", `/api/assets/${nothing}`],
        [
          "a person's call",
          403,
          "person_only",
          bot,
          "GET",
          "/api/notifications",
        ],
        [
          "no such write",
          403,
          "not_yet_for_agents",
          bot,
          "POST",
          `/api/assets/${filler}/retire`,
          {},
        ],
        [
          "a role",
          403,
          "role_refused",
          as("Round Bot"),
          "POST",
          locations(),
          location("Bay 9"),
        ],
        [
          "no reason",
          400,
          "reason_required",
          bot,
          "POST",
          locations(),
          { name: "Bay 9" },
        ],
        ["not an object", 400, "bad_request", bot, "POST", locations(), "[1"],
        [
          "a blank name",
          400,
          "invalid",
          bot,
          "POST",
          locations(),
          location(" "),
        ],
        [
          "a rule of the record",
          409,
          "location_parent_missing",
          bot,
          "POST",
          locations(),
          { ...location("Bay 9"), parent_id: nothing },
        ],
        [
          "a read's own check",
          400,
          "bad_request",
          bot,
          "GET",
          `/api/sites/${north}/audit?colour=red`,
        ],
        [
          "the phone's own protocol",
          400,
          "bad_request",
          bot,
          "POST",
          "/api/sync/pull",
          {},
        ],
        [
          "MCP opened as a stream",
          405,
          "method_not_allowed",
          bot,
          "GET",
          "/api/mcp",
        ],
      ];
      for (const [what, status, code, who, method, path, body] of cases) {
        const res = await call(who, method, path, body);
        assert.equal(res.status, status, `${what}: ${res.text}`);
        assertError(res, code);
        assert.equal(res.headers.get(API_VERSION_HEADER), "1", what);
      }
      for (const [type, status, code] of [
        ["text/plain", 403, "forbidden"],
        ["application/xml", 415, "unsupported_media_type"],
      ] as const) {
        const other = await call(bot, "POST", locations(), "name=x", {
          headers: { "content-type": type },
        });
        assert.equal(other.status, status);
        assertError(other, code);
      }
      const invalid = await call(bot, "POST", locations(), location(" "));
      const { field, message } = assertError(invalid, "invalid");
      assert.equal(field, "name");
      assert.match(message, /name/);
    });

    it("turns a code outside the list into its status's, and never repeats a fault's words", () => {
      assert.deepEqual(shapeKeyError(409, { error: "drawer_stuck", n: 1 }), {
        error: "conflict",
        message: shapeKeyError(409, null).message,
        detail: "drawer_stuck",
        n: 1,
      });
      const fault = shapeKeyError(500, { error: "relation x does not exist" });
      assert.equal(fault.error, "internal_error");
      assert.doesNotMatch(JSON.stringify(fault), /relation/);
      assert.equal(shapeKeyError(404, "404 Not Found").error, "not_found");
    });

    it("lists every code in the docs, and no other", () => {
      const docs = fs.readFileSync(
        new URL("../../../docs/api-version-1.md", import.meta.url),
        "utf8",
      );
      const table = docs.split("## Error codes")[1]?.split("\n## ")[0] ?? "";
      assert.deepEqual(
        [...table.matchAll(/^\| `(\w+)` \|/gm)].map((m) => m[1]),
        KEY_ERROR_CODES,
      );
    });

    it("leaves a person's answers as they were", async () => {
      const missing = await call(ada, "GET", `/api/assets/${randomUUID()}`);
      assert.deepEqual(missing.body, { error: "not_found" });
      assert.equal(missing.headers.get(API_VERSION_HEADER), null);
      const noRoute = await call(ada, "GET", "/api/nothing-here");
      assert.equal(noRoute.text, "404 Not Found");
      const list = await call<object>(ada, "GET", locations(), undefined, {
        on: small,
      });
      assert.equal("next_cursor" in list.body, false);
      const made = await call(ada, "POST", locations(), { name: "Bay 1" });
      assert.equal(made.status, 201, made.text);
    });

    it("says to slow down, and for how many seconds, over the API and MCP (rule 4)", async () => {
      const bot = as("Busy Bot");
      for (let i = 0; i < 2; i++)
        await call(bot, "GET", "/api/sites", undefined, { on: low });
      for (const [method, path] of [
        ["GET", "/api/sites"],
        ["POST", "/api/mcp"],
      ] as const) {
        const res = await call(
          bot,
          method,
          path,
          method === "POST" ? {} : undefined,
          { on: low },
        );
        assert.equal(res.status, 429);
        const refusal = assertError(res, "too_many_requests");
        const wait = Number(res.headers.get("retry-after"));
        assert.ok(wait >= 1 && wait <= 60, `${wait}`);
        assert.equal(refusal.retry_after, wait);
        assert.match(refusal.message, new RegExp(`\\b${wait} second`));
        assert.equal(res.headers.get(API_VERSION_HEADER), "1");
      }
    });
  });

  describe("safe repeats (rule 5)", () => {
    const send = (
      who: string,
      name: string,
      requestId: string | null,
      more: Sent = {},
    ) =>
      call<Written>(as(who), "POST", locations(), location(name), {
        requestId,
        ...more,
      });

    it("refuses a write with no request ID, or one it can't keep, and does nothing", async () => {
      const none = await send("Plant Copilot", "Bay 20", null);
      assert.equal(none.status, 400);
      assertError(none, "request_id_required");
      for (const id of ["", "has space", "x".repeat(129)]) {
        const res = await send("Plant Copilot", "Bay 20", id);
        assert.equal(res.status, 400);
        assertError(res, "request_id_invalid");
      }
      assert.deepEqual(await named("Bay 20"), []);
    });

    it("gives the same request its first answer and makes no second change", async () => {
      const id = randomUUID();
      const first = await send("Plant Copilot", "Bay 21", id);
      assert.equal(first.status, 200, first.text);
      assert.equal(first.body.written.target, "location");
      const again = await send("Plant Copilot", "Bay 21", id);
      assert.deepEqual([again.status, again.text], [first.status, first.text]);
      const reordered = await call(
        as("Plant Copilot"),
        "POST",
        `/api/sites/${north.toUpperCase()}/locations`,
        `{ "parent_id": null, "name": "Bay 21",  "reason": ${JSON.stringify(why.reason)} }`,
        { requestId: id },
      );
      assert.equal(reordered.text, first.text);
      assert.equal((await named("Bay 21")).length, 1);
    });

    it("keeps a proposal's first answer too, 202 and all", async () => {
      const id = randomUUID();
      const first = await send("Second Bot", "Bay 22", id);
      assert.equal(first.status, 202, first.text);
      const again = await send("Second Bot", "Bay 22", id);
      assert.deepEqual([again.status, again.text], [202, first.text]);
      assert.equal(await proposalsFor("Bay 22"), 1);
    });

    it("refuses the ID with different content, on any route", async () => {
      const id = randomUUID();
      await send("Plant Copilot", "Bay 23", id);
      const other = await send("Plant Copilot", "Bay 24", id);
      assert.equal(other.status, 409);
      assertError(other, "request_id_reused");
      const [made] = await named("Bay 23");
      const elsewhere = await call(
        as("Plant Copilot"),
        "PATCH",
        `/api/locations/${made}`,
        location("Bay 23"),
        { requestId: id },
      );
      assertError(elsewhere, "request_id_reused");
      assert.deepEqual(await named("Bay 24"), []);
    });

    it("keeps each agent's IDs apart, and one agent's across its keys", async () => {
      const id = randomUUID();
      const first = await send("Plant Copilot", "Bay 25", id);
      const other = await send("Second Bot", "Bay 25", id);
      assert.equal(other.status, 202, "another agent's own first use");
      const issued = await call(
        ada,
        "POST",
        `/api/agents/${agentId("Plant Copilot")}/keys`,
        {},
      );
      const next = {
        authorization: `Bearer ${parseAgentWithKey(issued.body).key.key}`,
      };
      const retried = await call(
        next,
        "POST",
        locations(),
        location("Bay 25"),
        {
          requestId: id,
        },
      );
      assert.equal(retried.text, first.text);
    });

    it("repeats a refusal of what was asked, and judges the caller afresh", async () => {
      const id = randomUUID();
      const refused = { ...location("Bay 26"), parent_id: randomUUID() };
      const body = { requestId: id };
      const first = await call(
        as("Plant Copilot"),
        "POST",
        locations(),
        refused,
        body,
      );
      assert.equal(first.status, 409);
      const again = await call(
        as("Plant Copilot"),
        "POST",
        locations(),
        refused,
        body,
      );
      assert.equal(again.text, first.text);
      await readOnly("Second Bot", true);
      const later = randomUUID();
      assertError(await send("Second Bot", "Bay 27", later), "agent_read_only");
      await readOnly("Second Bot", false);
      assert.equal((await send("Second Bot", "Bay 27", later)).status, 202);
    });

    it("doesn't answer again about an asset an undone import removed or hid (#1478)", async () => {
      for (const undo of [
        (tx: ActorTx, asset: string) =>
          updateRecord(tx, "asset", asset, { undone_at: new Date() }),
        (tx: ActorTx, asset: string) => removeRecord(tx, "asset", asset),
      ]) {
        const { id: asset } = await withActor(h.pool, h.admin, (tx) =>
          createRecord(tx, "asset", {
            site_id: north,
            location_id: bay,
            name: "Coil press",
          }),
        );
        const id = randomUUID();
        const edit = () =>
          call(
            as("Second Bot"),
            "PATCH",
            `/api/assets/${asset}`,
            { ...why, make: "Kilnworks" },
            { requestId: id },
          );
        const first = await edit();
        assert.equal(first.status, 202, first.text);
        assert.equal((await edit()).text, first.text);
        await withActor(h.pool, h.admin, (tx) => undo(tx, asset));
        const again = await edit();
        assert.equal(again.status, 404, again.text);
        assertError(again, "not_found");
      }
    });

    it("makes one change of many sent at once on different connections", async () => {
      const id = randomUUID();
      const answers = await Promise.all(
        Array.from({ length: 8 }, () => send("Plant Copilot", "Bay 28", id)),
      );
      assert.equal(new Set(answers.map((a) => a.text)).size, 1);
      assert.deepEqual([...new Set(answers.map((a) => a.status))], [200]);
      assert.equal((await named("Bay 28")).length, 1);

      const mixed = randomUUID();
      const race = await Promise.all(
        Array.from({ length: 8 }, (_, i) =>
          send("Plant Copilot", i % 2 ? "Bay 29" : "Bay 30", mixed),
        ),
      );
      const made = [...(await named("Bay 29")), ...(await named("Bay 30"))];
      assert.equal(made.length, 1);
      assert.equal(race.filter((a) => a.status === 200).length, 4);
      assert.equal(
        race.filter((a) => a.text.includes('"request_id_reused"')).length,
        4,
      );
    });

    /** The same Hum, with `before` run ahead of each statement of a transaction. */
    const appWith = (before: (sql: string) => Promise<void>) => {
      const watched = new Proxy(h.appPool, {
        get(pool, name) {
          if (name !== "connect") {
            const held = Reflect.get(pool, name);
            return typeof held === "function" ? held.bind(pool) : held;
          }
          return async () => {
            const client = await pool.connect();
            const query = client.query;
            const release = client.release;
            client.query = (async (...args: unknown[]) => {
              await before(String(args[0]));
              return Reflect.apply(query, client, args);
            }) as PoolClient["query"];
            client.release = (err) => {
              client.query = query;
              client.release = release;
              release.call(client, err);
            };
            return client;
          };
        },
      }) as Pool;
      const { relay: _, ...rest } = services(watched);
      return createApp({
        checkDatabase: async () => ({ version: "test" }),
        services: {
          ...rest,
          agents: createAgentsService({
            pool: h.appPool,
            callsPerMinute: 1000,
          }),
        },
      });
    };

    it("keeps neither the change nor the answer when the commit fails, so a retry makes it", async () => {
      let fail = true;
      const on = appWith(async (sql) => {
        if (!fail || sql !== "COMMIT") return;
        fail = false;
        throw new Error("the connection was lost");
      });
      const id = randomUUID();
      const log = console.error;
      console.error = () => {};
      const lost = await send("Plant Copilot", "Bay 31", id, { on });
      console.error = log;
      assert.equal(lost.status, 500);
      assertError(lost, "internal_error");
      assert.deepEqual(await named("Bay 31"), []);
      assert.equal((await send("Plant Copilot", "Bay 31", id)).status, 200);
      assert.equal((await named("Bay 31")).length, 1);
    });

    it("undoes a write when a refusal with its ID is answered first", async () => {
      for (const who of ["Plant Copilot", "Second Bot"]) {
        const id = randomUUID();
        const name = `Late bay of ${who}`;
        const refuse = () => send(who, " ", id);
        let refused: Awaited<ReturnType<typeof refuse>> | undefined;
        const on = appWith(async (sql) => {
          if (!refused && sql.includes("INSERT INTO api_request"))
            refused = await refuse();
        });
        const late = await send(who, name, id, { on });
        assert.equal(refused?.status, 400, "refused mid-write");
        assert.equal(late.status, 409, late.text);
        assertError(late, "request_id_reused");
        assert.deepEqual(await named(name), []);
        assert.equal(await proposalsFor(name), 0);
        const again = await refuse();
        assert.deepEqual([again.status, again.text], [400, refused?.text]);
        assert.ok((await send(who, name, randomUUID())).status < 300);
      }
    });

    it("repeats a refusal of a call whose path names no record", async () => {
      const nothing = randomUUID();
      for (const id of ["not-a-uuid", nothing])
        for (const [method, path] of [
          ["POST", `/api/sites/${id}/audit/exports`],
          ["POST", `/api/sites/${id}/labels`],
          ["POST", `/api/sites/${id}/work-orders`],
          ["POST", `/api/sites/${id}/assets`],
          ["POST", `/api/sites/${id}/locations`],
          ["PATCH", `/api/work-orders/${id}`],
          ["POST", `/api/work-orders/${id}/priority`],
          ["PATCH", `/api/assets/${id}`],
          ["PATCH", `/api/locations/${id}`],
          ["POST", `/api/requests/${id}/decision`],
        ] as const)
          for (const body of [{}, location(" ")]) {
            const send = () =>
              call(as("Plant Copilot"), method, path, body, { requestId });
            const requestId = randomUUID();
            const what = `${method} ${path} ${JSON.stringify(body)}`;
            const first = await send();
            if (id === nothing) assert.ok([400, 404].includes(first.status));
            else assert.equal(first.status, 404, what + first.text);
            const again = await send();
            assert.deepEqual(
              [again.status, again.text],
              [first.status, first.text],
              what,
            );
          }
    });

    it("checks the agent's site, role, grant and read-only switch before repeating anything", async () => {
      const cases: [string, string, number, () => Promise<unknown>][] = [
        [
          "Demoted Bot",
          "role_refused",
          403,
          () => roles("Demoted Bot", ["Technician"]),
        ],
        ["Gone Bot", "not_found", 404, () => roles("Gone Bot", null)],
        [
          "Quiet Bot",
          "agent_read_only",
          403,
          () => readOnly("Quiet Bot", true),
        ],
        [
          "Ungranted Bot",
          "grant_ended",
          403,
          () => grant("Ungranted Bot", "editAssetsAndLocations", false),
        ],
      ];
      for (const [who, code, status, change] of cases) {
        const id = randomUUID();
        const name = `Bay of ${who}`;
        const first = await send(who, name, id);
        assert.ok([200, 202].includes(first.status), first.text);
        await change();
        const again = await send(who, name, id);
        assert.equal(again.status, status, `${who}: ${again.text}`);
        assertError(again, code);
        assert.doesNotMatch(again.text, /written|proposal"/);
      }
    });

    it("repeats a label print byte for byte and records one", async () => {
      const print = {
        entries: [{ kind: "asset", id: filler, copies: 1 }],
        options: { size: "standard", stock: "avery_5163", cut_guides: false },
        handoff: "download",
      };
      const id = randomUUID();
      const path = `/api/sites/${north}/labels`;
      const bot = as("Records Bot");
      const first = await call(bot, "POST", path, print, { requestId: id });
      assert.equal(first.status, 200, first.text.slice(0, 200));
      const again = await call(bot, "POST", path, print, { requestId: id });
      assert.equal(again.text, first.text);
      assert.equal(again.headers.get("content-type"), "application/pdf");
      assert.equal(again.headers.get("x-hum-labels"), "1");
      const made = await h.pool.query("SELECT 1 FROM label_print");
      assert.equal(made.rowCount, 1);
    });

    it("starts one audit export, and makes a small CSV again rather than keep it", async () => {
      const path = `/api/sites/${north}/audit/exports`;
      const bot = as("Records Bot");
      const id = randomUUID();
      const [first, twin] = await Promise.all([
        call(bot, "POST", path, {}, { requestId: id }),
        call(bot, "POST", path, {}, { requestId: id }),
      ]);
      assert.equal(first.status, 202, first.text);
      assert.equal(twin.text, first.text);
      const jobs = await h.pool.query("SELECT 1 FROM audit_export");
      assert.equal(jobs.rowCount, 1);

      const csv = randomUUID();
      const filter = { q: "nothing says this" };
      const small = await call(as("Round Bot"), "POST", path, filter, {
        requestId: csv,
      });
      assertError(small, "not_allowed");
      await audit.idle();
      const sheet = await call(bot, "POST", path, filter, { requestId: csv });
      assert.equal(sheet.status, 200, sheet.text);
      const kept = await h.pool.query<{
        status: number | null;
        body: Buffer | null;
      }>("SELECT status, body FROM api_request WHERE request_id = $1", [csv]);
      assert.deepEqual(kept.rows, [{ status: null, body: null }]);
      assertError(
        await call(bot, "POST", path, { q: "other" }, { requestId: csv }),
        "request_id_reused",
      );
    });

    it("takes one content for an ID when small CSVs race with different filters", async () => {
      const requestId = randomUUID();
      const sheets = await Promise.all(
        Array.from({ length: 8 }, (_, i) =>
          call(
            as("Records Bot"),
            "POST",
            `/api/sites/${north}/audit/exports`,
            { q: i % 2 ? "nothing says this" : "nor this" },
            { requestId },
          ),
        ),
      );
      const refused = sheets.filter((sheet) => sheet.status !== 200);
      assert.equal(refused.length, 4);
      for (const sheet of refused) assertError(sheet, "request_id_reused");
    });

    it("stores a hash of the request and never its words, the key or an audit entry", async () => {
      const id = randomUUID();
      const secret = "Badge code 4471 behind the panel";
      await call(
        as("Plant Copilot"),
        "POST",
        locations(),
        { ...location("Bay 32"), reason: secret },
        { requestId: id },
      );
      const row = (
        await h.pool.query<{ body: Buffer }>(
          "SELECT * FROM api_request WHERE request_id = $1",
          [id],
        )
      ).rows[0];
      const words = JSON.stringify({ ...row, body: row?.body.toString() });
      assert.doesNotMatch(words, /4471/);
      assert.doesNotMatch(words, /hum_sa_|Bearer/);
      const audited = await h.pool.query(
        "SELECT 1 FROM audit_entry WHERE table_name IN ('api_request', 'api_page')",
      );
      assert.equal(audited.rowCount, 0);
    });

    it("remembers an ID for at least 24 hours, then forgets it", async () => {
      const id = randomUUID();
      const first = await send("Plant Copilot", "Bay 33", id);
      const age = (interval: string) =>
        h.pool.query(
          "UPDATE api_request SET created_at = now() - $2::interval WHERE request_id = $1",
          [id, interval],
        );
      await age("23 hours 59 minutes");
      await pruneKeyCalls(h.appPool);
      assert.equal(
        (await send("Plant Copilot", "Bay 33", id)).text,
        first.text,
      );
      await age("24 hours 1 minute");
      await pruneKeyCalls(h.appPool);
      const left = await h.pool.query(
        "SELECT 1 FROM api_request WHERE request_id = $1",
        [id],
      );
      assert.equal(left.rowCount, 0);
    });
  });

  describe("pages (rule 4)", () => {
    type Page = { items: Item[]; next: string | null };

    async function pages<Field extends string>(
      who: Headers,
      path: string,
      field: Field,
      {
        on = small,
        between = async () => {},
      }: { on?: App; between?: (page: number) => Promise<unknown> } = {},
    ) {
      const read: Page[] = [];
      let cursor: string | null = null;
      do {
        const join = path.includes("?") ? "&" : "?";
        const at: string = cursor
          ? `${path}${join}cursor=${encodeURIComponent(cursor)}`
          : path;
        const res = await call<Listed<Field>>(who, "GET", at, undefined, {
          on,
        });
        assert.equal(res.status, 200, res.text);
        cursor = res.body.next_cursor;
        assert.ok(cursor === null || typeof cursor === "string", res.text);
        read.push({ items: res.body[field], next: cursor });
        assert.ok(read.length < 200, "paging ends");
        if (cursor) await between(read.length);
      } while (cursor !== null);
      return read;
    }

    const list = (who: Headers, path: string, sent?: Sent) =>
      call<Listed<"locations">>(who, "GET", path, undefined, sent);

    const ids = (read: Page[]) => read.flatMap((p) => p.items.map((i) => i.id));

    /** Locations with names that tie: the list sorts by name. */
    async function add(names: string[], site = south) {
      const made: string[] = [];
      await withActor(h.pool, h.admin, async (tx) => {
        for (const name of names)
          made.push(
            (await createRecord(tx, "location", { site_id: site, name })).id,
          );
      });
      return made;
    }

    before(async () => {
      for (let i = 0; i < 8; i++) await add([`Same name ${i % 2}`], south);
    });

    it("gives 100 unless asked, at most 500, and refuses any other number", async () => {
      await add(
        Array.from({ length: 130 }, (_, i) => `Shelf ${i}`),
        north,
      );
      const bot = as("Plant Copilot");
      const all = (await list(ada, locations())).body.locations;
      assert.ok(all.length > 130);
      const usual = await list(bot, locations());
      assert.equal(usual.body.locations.length, 100);
      assert.equal(typeof usual.body.next_cursor, "string");
      const most = await list(bot, `${locations()}?limit=500`);
      assert.equal(most.body.locations.length, all.length);
      assert.equal(most.body.next_cursor, null);
      for (const limit of ["501", "0", "-1", "ten", "", "1.5"]) {
        const res = await call(bot, "GET", `${locations()}?limit=${limit}`);
        assert.equal(res.status, 400, limit);
        assert.match(assertError(res, "page_limit_invalid").message, /500/);
      }
      const read = await pages(bot, locations(), "locations", { on: app });
      assert.deepEqual(
        ids(read),
        all.map((l) => l.id),
      );
    });

    it("neither skips nor repeats while records with the same sort value are added", async () => {
      const path = locations(() => south);
      const before = (await list(ada, path)).body.locations.map((l) => l.id);
      const read = await pages(as("Plant Copilot"), path, "locations", {
        between: () => add(["Same name 0", "Same name 1", "AAA first"]),
      });
      assert.deepEqual(ids(read), before);
      assert.ok(read.length >= 3);
    });

    it("shows a record as it now is, leaves out one that is gone, and keeps the rest", async () => {
      const path = locations(() => south);
      const all = (await list(ada, path)).body.locations;
      const [renamed, removed] = [
        all.at(-1)?.id as string,
        all.at(-2)?.id as string,
      ];
      const read = await pages(as("Plant Copilot"), path, "locations", {
        between: async (n) => {
          if (n !== 1) return;
          await withActor(h.pool, h.admin, async (tx) => {
            await updateRecord(tx, "location", renamed, { name: "AAA moved" });
            await removeRecord(tx, "location", removed);
          });
        },
      });
      assert.deepEqual(
        ids(read),
        all.map((l) => l.id).filter((id) => id !== removed),
      );
      assert.equal(read.at(-1)?.items.at(-1)?.name, "AAA moved");
    });

    it("refuses a cursor that is made up, another list's, another agent's or expired", async () => {
      const path = locations(() => south);
      const bot = as("Plant Copilot");
      const at = (cursor: string | null, on = path, who = bot) =>
        call(who, "GET", `${on}?cursor=${cursor}`, undefined, { on: small });
      const { next_cursor: cursor } = (await list(bot, path, { on: small }))
        .body;
      assertError(await at("nonsense"), "cursor_invalid");
      assertError(await at(cursor, locations()), "cursor_invalid");
      assertError(await at(cursor, path, as("Second Bot")), "cursor_expired");
      assert.equal((await at(cursor)).status, 200);
      await h.pool.query(
        "UPDATE api_page SET used_at = now() - interval '61 minutes'",
      );
      await pruneKeyCalls(h.appPool);
      const late = await at(cursor);
      assert.equal(late.status, 400);
      assertError(late, "cursor_expired");
    });

    it("reads each later page as the agent may now, not as it could at the first", async () => {
      const path = locations();
      const bot = as("Round Bot");
      const first = await list(bot, path, { on: small });
      await roles("Round Bot", null);
      const next = await call(
        bot,
        "GET",
        `${path}?cursor=${first.body.next_cursor}`,
        undefined,
        { on: small },
      );
      assert.equal(next.status, 404);
      assertError(next, "not_found");
    });

    it("remembers only the order, never what the list said", async () => {
      await call(
        as("Plant Copilot"),
        "GET",
        locations(() => south),
        undefined,
        { on: small },
      );
      const kept = await h.pool.query<{ items: Record<string, string> }>(
        "SELECT items FROM api_page ORDER BY used_at DESC LIMIT 1",
      );
      const items = kept.rows[0]?.items ?? {};
      assert.deepEqual(Object.keys(items), ["locations"]);
      assert.match(items.locations ?? "", /^[\w-]+$/);
      assert.doesNotMatch(items.locations ?? "", /Same|AAA/);
    });

    it("pages the lists whose own query pages, at the key's sizes", async () => {
      const bot = as("Records Bot");
      const audit = `/api/sites/${north}/audit`;
      const entries = (who: Headers, path: string) =>
        call<Listed<"entries">>(who, "GET", path);
      const first = await entries(bot, audit);
      assert.equal(first.body.entries.length, 100);
      const two = await entries(bot, `${audit}?limit=2`);
      assert.equal(two.body.entries.length, 2);
      const next = await entries(
        bot,
        `${audit}?limit=2&cursor=${encodeURIComponent(two.body.next_cursor ?? "")}`,
      );
      assert.deepEqual(
        [...two.body.entries, ...next.body.entries].map((e) => e.id),
        first.body.entries.slice(0, 4).map((e) => e.id),
      );
      assert.equal((await entries(ada, audit)).body.entries.length, 50);

      const mine = await pages(
        as("Second Bot"),
        "/api/agent-proposals/mine",
        "proposals",
      );
      const made = await h.pool.query(
        "SELECT id FROM agent_proposal WHERE agent_id = $1 ORDER BY created_at DESC, id DESC",
        [agentId("Second Bot")],
      );
      assert.ok(made.rows.length > 1);
      assert.deepEqual(
        ids(mine),
        made.rows.map((r) => r.id),
      );
    });

    it("keeps a route's stops apart when a stop is added", async () => {
      let clock = Date.now();
      const { relay: _, ...rest } = services(
        h.appPool,
        undefined,
        undefined,
        () => clock,
      );
      const on = createApp({
        checkDatabase: async () => ({ version: "test" }),
        services: rest,
      });
      const site = await h.createSite("Route Works", [], [], "UTC");
      const ivo = await h.person("Ivo Lind");
      const hall = await withActor(h.pool, h.admin, async (tx) => {
        for (const [person_id, role] of [
          [ivo, "Planner"],
          [agentId("Second Bot"), "Viewer"],
        ])
          await createRecord(tx, "site_member", {
            site_id: site.id,
            person_id,
            roles: [role],
          });
        return createRecord(tx, "location", {
          site_id: site.id,
          name: "Hall 4",
        });
      });
      const planner = h.bearer((await h.signIn(ivo)).token);
      const asset = async (name: string) =>
        withActor(h.pool, h.admin, (tx) =>
          createRecord(tx, "asset", {
            site_id: site.id,
            name,
            location_id: hall.id,
          }),
        );
      const [bearing, coupling, actuator] = [
        await asset("Bearing B"),
        await asset("Coupling C"),
        await asset("Actuator A"),
      ];
      const stops = (...assets: { id: string }[]) =>
        assets.map(({ id }) => ({ asset_id: id }));
      const day = 24 * 60 * 60 * 1000;
      const base = `/api/sites/${site.id}`;
      const made = await call<{ pm: { id: string; version: number } }>(
        planner,
        "POST",
        `${base}/routes`,
        {
          location_id: hall.id,
          title: "Hall 4 round",
          interval_days: 10,
          lead_days: 4,
          start_on: new Date(clock - 6 * day).toISOString().slice(0, 10),
          checkpoints: stops(bearing, coupling),
        },
        { on },
      );
      assert.equal(made.status, 201, made.text);
      const { pm } = made.body;
      clock += 8 * day;
      type Cycles = { cycles: { asset: Item }[]; next_cursor: string | null };
      const cycles = `${base}/pm-compliance/cycles?plan=${pm.id}`;
      const read = async (more: string) => {
        const { body, status, text } = await call<Cycles>(
          as("Second Bot"),
          "GET",
          `${cycles}&limit=1${more}`,
          undefined,
          { on },
        );
        assert.equal(status, 200, text);
        return {
          names: body.cycles.map((c) => c.asset.name),
          next: body.next_cursor,
        };
      };
      const first = await read("");
      assert.deepEqual(first.names, ["Bearing B"]);
      type Stops = {
        stops: { asset_name: string }[];
        next_cursor: string | null;
      };
      const readStops = async (cursor: string | null) => {
        const more = cursor === null ? "" : `&cursor=${cursor}`;
        const res = await call<Stops>(
          as("Second Bot"),
          "GET",
          `${base}/routes/${pm.id}?limit=1${more}`,
          undefined,
          { on },
        );
        assert.equal(res.status, 200, res.text);
        return {
          names: res.body.stops.map((s) => s.asset_name),
          next: res.body.next_cursor,
        };
      };
      const firstStop = await readStops(null);
      assert.deepEqual(firstStop.names, ["Bearing B"]);

      const { body: open } = await call<{ open_work_order: { id: string } }>(
        planner,
        "GET",
        `${base}/pms/${pm.id}`,
        undefined,
        { on },
      );
      const edited = await call<{ version: { number: number } }>(
        planner,
        "PATCH",
        `${base}/routes/${pm.id}`,
        {
          version: pm.version,
          checkpoints: stops(actuator, bearing, coupling),
        },
        { on },
      );
      assert.equal(edited.status, 200, edited.text);
      const applied = await call(
        planner,
        "POST",
        `${base}/pms/${pm.id}/apply`,
        {
          pm_version: edited.body.version.number,
          work_order_id: open.open_work_order.id,
        },
        { on },
      );
      assert.equal(applied.status, 200, applied.text);
      const fresh = await call<Cycles>(planner, "GET", cycles, undefined, {
        on,
      });
      assert.deepEqual(
        fresh.body.cycles.map((c) => c.asset.name),
        ["Actuator A", "Bearing B", "Coupling C"],
      );
      assert.deepEqual(await read(`&cursor=${first.next}`), {
        names: ["Coupling C"],
        next: null,
      });
      assert.deepEqual((await readStops(firstStop.next)).names, ["Coupling C"]);
    });

    it("pages the lists beside one whose own query pages, each item once", async () => {
      const bot = as("Records Bot");
      const audit = `/api/sites/${north}/audit`;
      type Audit = Listed<"entries"> & { people: Item[] };
      for (let n = 0; n < 7; n++) {
        const person = await h.person(`Reader ${n}`);
        await withActor(h.pool, person, (tx) =>
          createRecord(tx, "location", { site_id: north, name: `Nook ${n}` }),
        );
      }
      const { people } = (await call<Audit>(ada, "GET", audit)).body;
      assert.ok(people.length > 5, `${people.length} people`);
      for (const [query, limit] of [
        ["?", 5],
        ["?q=Nook&", 2],
      ] as const) {
        const entries: string[] = [];
        const names: string[] = [];
        let next: string | null = null;
        let pages = 0;
        do {
          const at: string =
            next === null ? "" : `&cursor=${encodeURIComponent(next)}`;
          const res = await call<Audit>(
            bot,
            "GET",
            `${audit}${query}limit=${limit}${at}`,
            undefined,
            { on: small },
          );
          assert.equal(res.status, 200, res.text);
          assert.ok(res.body.entries.length <= limit);
          assert.ok(res.body.people.length <= limit);
          entries.push(...res.body.entries.map((e) => e.id));
          names.push(...res.body.people.map((p) => p.id));
          next = res.body.next_cursor;
          pages += 1;
        } while (next !== null && pages < 200);
        assert.equal(next, null, "paging ends");
        assert.deepEqual(
          names,
          people.map((p) => p.id),
          query,
        );
        assert.equal(new Set(entries).size, entries.length, query);
        const whole = await call<Audit>(
          bot,
          "GET",
          `${audit}${query}limit=500`,
        );
        assert.deepEqual(
          entries.slice(0, 500),
          whole.body.entries.map((e) => e.id),
          query,
        );
      }
    });

    it("neither skips nor repeats a cost group that a new line moves up", async () => {
      const mia = await h.person("Mia Holt");
      await withActor(h.pool, h.admin, (tx) =>
        createRecord(tx, "site_member", {
          site_id: north,
          person_id: mia,
          roles: ["Planner"],
        }),
      );
      const planner = h.bearer((await h.signIn(mia)).token);
      const spend = async (order: string, minutesAgo: number) => {
        const res = await call(
          planner,
          "POST",
          `/api/work-orders/${order}/other-costs`,
          {
            id: randomUUID(),
            description: "Drive belt",
            amount: "1.00",
            category_key: "consumables",
            receipt_media_id: null,
            recorded_at: new Date(
              Date.now() - minutesAgo * 60_000,
            ).toISOString(),
          },
        );
        assert.equal(res.status, 201, res.text);
      };
      const orders: string[] = [];
      for (let n = 0; n < 5; n++) {
        const made = await call<{ work_order: Item }>(
          planner,
          "POST",
          `/api/sites/${north}/work-orders`,
          {
            asset_id: filler,
            location_id: null,
            title: `Belt ${n}`,
            work_type: "corrective",
            urgency: "normal",
          },
        );
        assert.equal(made.status, 201, made.text);
        orders.push(made.body.work_order.id);
        await spend(made.body.work_order.id, 10 + n);
      }
      for (let n = 0; n < 4; n++)
        await withActor(h.pool, h.admin, (tx) =>
          createRecord(tx, "asset", {
            site_id: north,
            name: `Filler head ${n}`,
            location_id: bay,
            parent_id: filler,
          }),
        );
      const day = (from: number) =>
        new Date(Date.now() + from * 24 * 60 * 60 * 1000)
          .toISOString()
          .slice(0, 10);
      const lines = `/api/assets/${filler}/cost/lines?from=${day(-2)}&to=${day(1)}&limit=2`;
      const groups: string[] = [];
      const scopes: string[] = [];
      const more: number[] = [];
      let next: string | null = null;
      do {
        const res: {
          status: number;
          text: string;
          body: {
            groups: { work_order: { id: string } }[];
            scopes: { asset_id: string }[];
            more: number;
            next_cursor: string | null;
          };
        } = await call(
          as("Records Bot"),
          "GET",
          next === null ? lines : `${lines}&cursor=${next}`,
        );
        assert.equal(res.status, 200, res.text);
        if (next === null) await spend(orders[4] as string, 0);
        groups.push(...res.body.groups.map((g) => g.work_order.id));
        scopes.push(...res.body.scopes.map((s) => s.asset_id));
        more.push(res.body.more);
        next = res.body.next_cursor;
      } while (next !== null);
      assert.deepEqual(groups, orders);
      assert.deepEqual(more, [3, 1, 0]);
      assert.equal(scopes[0], filler);
      assert.equal(new Set(scopes).size, 5);
      assert.equal(scopes.length, 5);
    });

    it("names an item with no id by what it is, so a change to it is no new item", () => {
      const cases: [string, object, object][] = [
        ["people", { person_id: "p", rate: 1 }, { person_id: "p", rate: 2 }],
        ["open", { row: { id: "r", v: 1 } }, { row: { id: "r", v: 2 } }],
        ["pms", { work_order_id: "w", day: 1 }, { work_order_id: "w", day: 2 }],
        [
          "cycles",
          { pm: { id: "p" }, cycle: 3, on: 1 },
          { pm: { id: "p" }, cycle: 3, on: 2 },
        ],
      ];
      cases.push(
        ["crews", { crew: null, due: 1 }, { crew: null, due: 2 }],
        ["scopes", { asset_id: "a", total: 1 }, { asset_id: "a", total: 2 }],
        ["late_time", { review_id: "r", at: 1 }, { review_id: "r", at: 2 }],
      );
      for (const [field, one, two] of cases)
        assert.equal(itemKey(field, one), itemKey(field, two), field);
      const apart: [string, object, object][] = [
        [
          "cycles",
          { pm: { id: "p" }, cycle: 3, asset: { id: "a" } },
          { pm: { id: "p" }, cycle: 3, asset: { id: "b" } },
        ],
        [
          "stops",
          { position: 1, asset_id: "a" },
          { position: 1, asset_id: "b" },
        ],
        [
          "parts",
          { part_id: "p", name: "Belt", quantity: 1 },
          { part_id: "p", name: "Belt", quantity: 2 },
        ],
      ];
      for (const [field, one, two] of apart)
        assert.notEqual(itemKey(field, one), itemKey(field, two), field);
      assert.notEqual(itemKey("rows", { a: 1 }), itemKey("rows", { a: 2 }));
    });
  });

  it("pages, filters and repeats with the work order status a key reads (#1453)", async () => {
    const bot = as("Plant Copilot");
    const lena = await h.person("Lena Ward");
    const { id: site } = await h.createSite(
      "Status Works",
      [lena],
      ["Planner"],
    );
    const planner = h.bearer((await h.signIn(lena)).token);
    const [hall, pump] = await withActor(h.pool, h.admin, async (tx) => {
      await createRecord(tx, "site_member", {
        site_id: site,
        person_id: agentId("Plant Copilot"),
        roles: ["Planner"],
      });
      const place = await createRecord(tx, "location", {
        site_id: site,
        name: "Hall 6",
      });
      const asset = await createRecord(tx, "asset", {
        site_id: site,
        name: "Pump P-6",
        location_id: place.id,
      });
      return [place.id, asset.id];
    });
    const base = `/api/sites/${site}`;
    const path = `${base}/work-orders`;
    type Orders = Listed<"work_orders">;
    const order = async (title: string) => {
      const made = await call<{ work_order: Item }>(planner, "POST", path, {
        location_id: null,
        asset_id: pump,
        title,
        work_type: "corrective",
        urgency: "normal",
      });
      assert.equal(made.status, 201, made.text);
      return made.body.work_order.id;
    };
    const plan = async (id: string) => {
      const moved = await call(planner, "POST", `/api/work-orders/${id}/plan`, {
        from: "approved",
      });
      assert.equal(moved.status, 200, moved.text);
    };
    const waiting: string[] = [];
    for (let n = 0; n < 7; n++) {
      waiting.push(await order(`Reseat valve ${n}`));
      await plan(await order(`Align coupling ${n}`));
    }
    // A session reads the stored value, has no pages, and its filter does nothing.
    const { body: whole } = await call<Orders>(
      planner,
      "GET",
      `${path}?status=to_plan&limit=1`,
    );
    assert.equal(whole.work_orders.length, 14);
    assert.equal("next_cursor" in whole, false);
    // A key isn't told of approvals (#1481), so its rows leave out the null.
    const expected = whole.work_orders
      .filter((o) => o.status === "approved")
      .map(({ approval, ...o }: Item & { approval?: unknown }) => {
        assert.equal(approval, null);
        return { ...o, status: "to_plan" };
      });
    assert.deepEqual(expected.map((o) => o.id).sort(), waiting.toSorted());

    const byApi = async (filter: object, on = small) => {
      const query = new URLSearchParams({ ...filter });
      const { body } = await call<Orders & Refusal>(
        bot,
        "GET",
        `${path}?${query}`,
        undefined,
        { on },
      );
      return body;
    };
    const byTool = async (filter: object) =>
      (
        await mcp<Orders & Refusal>(
          bot,
          "list_work_orders",
          { site_id: site, ...filter },
          small,
        )
      ).body;
    const status = "to_plan";
    for (const [name, read, other] of [
      ["API", byApi, byTool],
      ["MCP", byTool, byApi],
    ] as const) {
      const first = await read({ status });
      assert.equal(first.work_orders.length, 3, name);
      const cursor = first.next_cursor as string;
      // Neither a new order nor one in another status takes a place.
      await order(`Added while reading by ${name}`);
      const second = await read({ status, cursor });
      assert.deepEqual(await other({ status, cursor }), second, name);
      const third = await read({ status, cursor: second.next_cursor });
      const listed = [first, second, third].flatMap((p) => p.work_orders);
      assert.ok(listed.every((o) => o.status === status));
      const all = await read({ status, limit: 5 });
      assert.equal(new Set(listed.map((o) => o.id)).size, listed.length);
      if (name === "API") assert.deepEqual(listed, expected);
      assert.equal(all.work_orders.length, 5);
      for (const changed of [{}, { status: "planned" }])
        assertError(
          { body: await read({ ...changed, cursor }) },
          "cursor_invalid",
        );
      for (const refused of ["approved", "nonsense"])
        assertError({ body: await read({ status: refused }) }, "bad_request");
    }

    // An order that leaves the status between pages leaves the filtered list.
    const page = await byApi({ status });
    const rest = await byApi({ status, cursor: page.next_cursor });
    const gone = rest.work_orders[0]?.id as string;
    await plan(gone);
    const after = await byApi({ status, cursor: page.next_cursor });
    assert.deepEqual(after.work_orders, rest.work_orders.slice(1));

    // The detail: its events page beside the renamed order.
    const at = `/api/work-orders/${gone}`;
    type Detail = {
      work_order: Item;
      events: { from_status: string | null; to_status: string }[];
      next_cursor: string | null;
    };
    const moves: unknown[] = [];
    let next: string | null = null;
    do {
      const more: string = next === null ? "" : `&cursor=${next}`;
      const { body, text } = await call<Detail>(
        bot,
        "GET",
        `${at}?limit=1${more}`,
        undefined,
        { on: small },
      );
      assert.equal(body.work_order.status, "planned", text);
      moves.push(...body.events.map((e) => [e.from_status, e.to_status]));
      next = body.next_cursor;
    } while (next !== null);
    assert.deepEqual(moves, [
      [null, "to_plan"],
      ["to_plan", "planned"],
    ]);
    assert.deepEqual(
      (await call<Detail>(planner, "GET", at)).body.events.map((e) => [
        e.from_status,
        e.to_status,
      ]),
      [
        [null, "approved"],
        ["approved", "planned"],
      ],
    );

    // A PM and a route, each in its list and its detail.
    const day = 24 * 60 * 60 * 1000;
    const due = {
      interval_days: 10,
      lead_days: 4,
      start_on: new Date(Date.now() - 6 * day).toISOString().slice(0, 10),
    };
    type Plan = { id: string; open_work_order: Item | null };
    for (const [kind, body] of [
      ["pms", { asset_id: pump }],
      ["routes", { location_id: hall, checkpoints: [{ asset_id: pump }] }],
    ] as const) {
      const made = await call<{ pm: Item }>(
        planner,
        "POST",
        `${base}/${kind}`,
        { ...due, ...body, title: `Check ${kind}` },
      );
      assert.equal(made.status, 201, made.text);
      const { id } = made.body.pm;
      await runPmSweep(h.appPool, new Date());
      const open = async (who: Headers) => {
        const list = await call<Record<string, Plan[]>>(
          who,
          "GET",
          `${base}/${kind}`,
        );
        const detail = await call<Plan>(who, "GET", `${base}/${kind}/${id}`);
        return [list.body[kind]?.find((p) => p.id === id), detail.body].map(
          (p) => p?.open_work_order?.status,
        );
      };
      assert.deepEqual(await open(bot), ["to_plan", "to_plan"], kind);
      assert.deepEqual(await open(planner), ["approved", "approved"], kind);
    }

    // A write on a route whose answers are renamed repeats word for word.
    const requestId = randomUUID();
    const send = () =>
      call(
        bot,
        "PATCH",
        `/api/work-orders/${waiting[0]}`,
        { ...why, title: "Reseat both valves" },
        { requestId },
      );
    const first = await send();
    assert.equal(first.status, 202, first.text);
    const again = await send();
    assert.deepEqual([again.status, again.text], [202, first.text]);
    assert.equal(again.headers.get(API_VERSION_HEADER), "1");
  });

  describe("the same promises over MCP", () => {
    it("needs call_id, repeats the first answer and refuses other content", async () => {
      const bot = as("Plant Copilot");
      const args = { site_id: north, ...location("Bay 40") };
      const none = await mcp(bot, "propose_location", args);
      assert.equal(none.isError, true);
      assertError(none, "request_id_required");
      assertError(
        await mcp(bot, "propose_location", { ...args, call_id: "line\nbreak" }),
        "request_id_invalid",
      );
      const call_id = randomUUID();
      const first = await mcp(bot, "propose_location", { ...args, call_id });
      assert.equal(first.isError, false, JSON.stringify(first.body));
      const again = await mcp(bot, "propose_location", { ...args, call_id });
      assert.deepEqual(again, first);
      const api = await call(bot, "POST", locations(), location("Bay 40"), {
        requestId: call_id,
      });
      assert.deepEqual(api.body, first.body);
      assertError(
        await mcp(bot, "propose_location", {
          ...args,
          name: "Bay 41",
          call_id,
        }),
        "request_id_reused",
      );
      assert.equal((await named("Bay 40")).length, 1);
      assert.deepEqual(await named("Bay 41"), []);
    });

    it("pages every list tool with limit and cursor, and says it is version 1", async () => {
      const bot = as("Plant Copilot");
      const args = { site_id: south, limit: 4 };
      const first = await mcp<Listed<"locations">>(
        bot,
        "list_locations",
        args,
        small,
      );
      assert.equal(first.body.locations.length, 4);
      const next = await mcp<Listed<"locations">>(
        bot,
        "list_locations",
        { ...args, cursor: first.body.next_cursor },
        small,
      );
      const seen = new Set(
        [...first.body.locations, ...next.body.locations].map((l) => l.id),
      );
      assert.equal(seen.size, 8);
      assertError(
        await mcp(bot, "list_locations", { ...args, limit: 6 }, small),
        "page_limit_invalid",
      );
      const hello = await call<{
        result: { serverInfo: { version: string } };
      }>(
        bot,
        "POST",
        "/api/mcp",
        {
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: {
            protocolVersion: "2025-06-18",
            capabilities: {},
            clientInfo: { name: "test", version: "1" },
          },
        },
        {
          requestId: null,
          headers: { accept: "application/json, text/event-stream" },
        },
      );
      assert.equal(hello.body.result.serverInfo.version, "1");
      assert.equal(hello.headers.get(API_VERSION_HEADER), "1");
      const tools = await call<ToolList>(
        bot,
        "POST",
        "/api/mcp",
        { jsonrpc: "2.0", id: 1, method: "tools/list" },
        {
          requestId: null,
          headers: {
            accept: "application/json, text/event-stream",
            "mcp-protocol-version": "2025-06-18",
          },
        },
      );
      for (const tool of tools.body.result.tools) {
        const { properties, required } = tool.inputSchema;
        if (tool.annotations.readOnlyHint)
          assert.ok(properties.limit && properties.cursor, tool.name);
        else assert.ok(required.includes("call_id"), tool.name);
      }
    });
  });
});
