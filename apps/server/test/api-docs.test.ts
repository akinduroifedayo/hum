import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import { after, before, describe, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import {
  NOTIFICATION_EVENTS,
  notOffered,
  parseAgentWithKey,
} from "@hum/session";
import { agentCall } from "../src/agent-policy.ts";
import { createAgentsService } from "../src/agents.ts";
import { createApp } from "../src/app.ts";
import {
  API_VERSION,
  API_VERSION_HEADER,
  KEY_ERROR_CODES,
  keyError,
} from "../src/key-errors.ts";
import { REQUEST_ID_HEADER } from "../src/key-requests.ts";
import { keyWorkOrderStatuses } from "../src/key-status.ts";
import { MCP_TOOL_NAMES } from "../src/mcp.ts";
import { ROUTE_RULES } from "../src/permissions.ts";
import {
  createPurchasingService,
  signedInPurchasing,
} from "../src/purchasing.ts";
import {
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

interface Schema {
  $ref?: string;
  allOf?: Schema[];
  anyOf?: Schema[];
  type?: string | string[];
  enum?: unknown[];
  properties?: Record<string, Schema>;
  additionalProperties?: unknown;
}
interface Call {
  parameters?: { name: string; in: string; required: boolean }[];
  responses: Record<
    string,
    {
      $ref?: string;
      content?: Record<string, { schema: Schema }>;
      "x-hum-errors"?: { code: string }[];
    }
  >;
}
interface Reference {
  paths: Record<string, Record<string, Call>>;
  components: {
    schemas: Record<string, Schema>;
    responses: Record<
      string,
      { description: string; "x-hum-errors": { code: string }[] }
    >;
  };
  "x-hum-errors": { code: string }[];
  "x-hum-events": { name: string }[];
  "x-hum-mcp-tools": { name: string }[];
  "x-hum-changelog": { title: string }[];
}

const bare = createApp({
  checkDatabase: () => {
    throw new Error("the docs asked the database");
  },
});
const get = (path: string, headers = {}) =>
  bare.request(`http://hum.test${path}`, { headers });
const reference: Reference = JSON.parse(
  fs.readFileSync(new URL("../data/api/openapi.json", import.meta.url), "utf8"),
);
const documented = new Map(
  Object.entries(reference.paths).flatMap(([path, calls]) =>
    Object.entries(calls).map(([verb, call]) => [
      `${verb.toUpperCase()} ${path.replace(/\{(\w+)\}/g, ":$1")}`,
      call,
    ]),
  ),
);

/** The events a webhook can pick (#1490). */
const offers = (name: string) => !(notOffered as ReadonlySet<string>).has(name);
const WEBHOOK_EVENTS = Object.keys(NOTIFICATION_EVENTS).filter(offers);

describe("the API docs every Hum serves (#1468)", () => {
  it("are readable with no sign-in and load nothing", async () => {
    const res = await get("/api/docs");
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type") ?? "", /^text\/html/);
    assert.match(
      res.headers.get("content-security-policy") ?? "",
      /default-src 'none'/,
    );
    assert.equal(res.headers.get("set-cookie"), null);
    const page = await res.text();
    assert.doesNotMatch(page, /<(?:script|img|link|iframe|form)\b|url\(/i);
    for (const [, href] of page.matchAll(/\b(?:href|src)="([^"]*)"/g))
      assert.match(href as string, /^#|^\/api\/openapi\.json$/);
    const again = await get("/api/docs", {
      "if-none-match": res.headers.get("etag"),
    });
    assert.equal(again.status, 304);
    assert.ok(documented.get("GET /api/docs")?.responses[again.status]);
    const open = await get("/api/openapi.json");
    assert.deepEqual(await open.json(), reference);
  });

  it("explain the 429 wait and label the wire message as an example", async () => {
    const page = await (await get("/api/docs")).text();
    const example = keyError("too_many_requests", { retry_after: 12 }).message;
    const guidance = `retry_after in the body and the Retry-After header both give the seconds to wait. Example message: ${example}`;
    assert.ok(
      reference.components.responses[429]?.description.includes(guidance),
    );
    const common = page.split('id="errors-any-call"')[1]?.split("</ul>")[0];
    const row = page
      .split('id="error-too_many_requests"')[1]
      ?.split("</tr>")[0];
    assert.ok(common?.includes(guidance));
    assert.ok(row?.includes(guidance));
  });

  it("name a work order's statuses as a key reads them (#1453)", () => {
    const status = reference.components.schemas.WorkOrder?.properties?.status;
    assert.deepEqual(status?.enum, [...keyWorkOrderStatuses].sort());
  });

  it("have a place to link to for a read, a write, a tool and each event", async () => {
    const page = await (await get("/api/docs")).text();
    for (const id of [
      "get-api-sites-siteid-work-orders",
      "post-api-sites-siteid-locations",
      "tool-propose_triage",
      ...WEBHOOK_EVENTS.map((name) => `event-${name}`),
    ])
      assert.ok(page.includes(`id="${id}"`), id);
  });

  it("list every event, tool and error code, and promise no webhook format yet", async () => {
    const names = (list: { name: string }[]) => list.map((item) => item.name);
    assert.deepEqual(names(reference["x-hum-events"]), WEBHOOK_EVENTS);
    assert.deepEqual(names(reference["x-hum-mcp-tools"]), MCP_TOOL_NAMES);
    assert.deepEqual(
      reference["x-hum-errors"].map((e) => e.code),
      KEY_ERROR_CODES,
    );
    assert.equal(reference["x-hum-changelog"].at(-1)?.title, "Version 1");
    const page = await (await get("/api/docs")).text();
    assert.match(page, /without 90 days' notice/);
    assert.match(page, /The format of a delivery isn’t described yet/);
  });
});

describe("what a running Hum answers a key, against the docs", () => {
  let h: SyncHarness;
  let app: ReturnType<typeof createApp>;
  let site: string;
  const ids = new Map<string, string>();
  const bots = new Map<string, string>();

  before(async () => {
    h = await startSyncHarness();
    const purchasing = createPurchasingService({
      pool: h.appPool,
      policy: signedInPurchasing,
    });
    const { relay: _, ...rest } = services(
      h.appPool,
      undefined,
      undefined,
      undefined,
      undefined,
      purchasing,
    );
    app = createApp({
      checkDatabase: async () => ({ version: "test" }),
      services: {
        ...rest,
        purchasing,
        agents: createAgentsService({
          pool: h.appPool,
          callsPerMinute: 100_000,
        }),
      },
    });
    site = (await h.createSite("North Works", [])).id;
    await withActor(h.pool, h.admin, async (tx) => {
      const location = await createRecord(tx, "location", {
        site_id: site,
        name: "Bay 2",
      });
      const asset = await createRecord(tx, "asset", {
        site_id: site,
        name: "Filler F-12",
        location_id: location.id,
      });
      ids.set("locations", location.id).set("assets", asset.id);
    });
    const ada = h.bearer((await h.signIn(h.admin)).token);
    for (const role of ["Admin", "Manager", "Storekeeper", "Viewer"]) {
      const res = await app.request("http://hum.test/api/agents", {
        method: "POST",
        headers: { "content-type": "application/json", ...ada },
        body: JSON.stringify({
          name: `${role} Bot`,
          acts_for_id: null,
          sites: [{ site_id: site, roles: [role] }],
          company_role: null,
        }),
      });
      const added = parseAgentWithKey(await res.json());
      bots.set(role, added.key.key);
      ids.set("agents", added.agent.id);
    }
  });
  after(() => h.close());

  const queries: Record<string, string> = {
    from: "2026-12-01",
    to: "2026-12-02",
    table: "asset",
  };
  function address(key: string, call: Call | undefined, real: boolean) {
    const route = key.split(" ")[1] as string;
    const path = route.replace(
      /([\w-]+)\/:(\w+)/g,
      (_, before: string, name: string) => {
        if (name === "siteId") return `${before}/${site}`;
        if (name === "weekStart") return `${before}/2026-12-21`;
        if (name === "measure") return `${before}/backlog`;
        return `${before}/${(real && ids.get(before)) || randomUUID()}`;
      },
    );
    const query = new URLSearchParams(
      (call?.parameters ?? [])
        .filter((p) => p.in === "query" && p.required)
        .map(({ name }): [string, string] => [
          name,
          name === "site"
            ? site
            : name === "record"
              ? (ids.get("assets") as string)
              : (queries[name] ?? randomUUID()),
        ]),
    );
    return `http://hum.test${path}?${query}`;
  }
  const send = (key: string, role: string, url: string) =>
    app.request(url, {
      method: key.split(" ")[0],
      headers: {
        authorization: `Bearer ${bots.get(role)}`,
        ...(key.startsWith("GET")
          ? {}
          : {
              "content-type": "application/json",
              [REQUEST_ID_HEADER]: randomUUID(),
            }),
      },
      ...(key.startsWith("GET") ? {} : { body: "{}" }),
    });

  it("holds every call a key can make, and leaves out only those every key is refused", async () => {
    const possible = Object.keys(ROUTE_RULES).filter((key) => {
      const [verb = "", route = ""] = key.split(" ");
      return ["read", "write_allowed"].includes(agentCall(verb, route));
    });
    assert.deepEqual(
      [...documented.keys()].filter((key) => !possible.includes(key)),
      [],
    );
    const served = new Set(app.routes.map((r) => `${r.method} ${r.path}`));
    for (const key of possible.filter((k) => !documented.has(k))) {
      assert.ok(served.has(key), `${key} is served here`);
      for (const role of bots.keys()) {
        const res = await send(key, role, address(key, undefined, false));
        assert.equal(res.status, 403, `${key} is missing from the docs`);
        const { error } = (await res.json()) as { error: string };
        assert.equal(error, "role_refused", key);
      }
    }
  });

  const shapeOf = (schema: Schema): Schema[] => {
    const name = schema.$ref?.split("/").at(-1);
    if (name) return shapeOf(reference.components.schemas[name] as Schema);
    if (schema.anyOf) return schema.anyOf.flatMap(shapeOf);
    if (schema.allOf) {
      const [own, page] = schema.allOf.map(shapeOf);
      return (own ?? []).map((s) => ({
        ...s,
        properties: { ...s.properties, ...page?.[0]?.properties },
      }));
    }
    return [schema];
  };

  it("answers public request refusals in the format for each credential", async () => {
    const key = "GET /api/public/requests/:token";
    const url = address(key, documented.get(key), false);
    const anonymous = await app.request(url);
    assert.equal(anonymous.status, 404);
    assert.equal(anonymous.headers.get(API_VERSION_HEADER), null);
    assert.deepEqual(await anonymous.json(), { error: "not_found" });

    const authenticated = await send(key, "Admin", url);
    assert.equal(authenticated.status, 404);
    assert.equal(authenticated.headers.get(API_VERSION_HEADER), API_VERSION);
    const body: unknown = await authenticated.json();
    assert.ok(body && typeof body === "object");
    assert.ok("error" in body && "message" in body);
    assert.equal(body.error, "not_found");
    assert.equal(typeof body.message, "string");
  });

  it("documents JSON-RPC transport responses and pagination validation on a single-record read", async () => {
    const rpc = documented.get("POST /api/mcp");
    const post = (body: string) =>
      app.request("http://hum.test/api/mcp", {
        method: "POST",
        headers: {
          authorization: `Bearer ${bots.get("Admin")}`,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "mcp-protocol-version": "2025-11-25",
        },
        body,
      });
    for (const [body, status, code] of [
      ['{"jsonrpc":"2.0","method":"notifications/initialized"}', 202, null],
      ["[]", 400, -32600],
      ["{", 400, -32700],
      [" ".repeat(1024 * 1024 + 1), 413, -32000],
    ] as const) {
      const res = await post(body);
      assert.equal(res.status, status);
      assert.ok(rpc?.responses[status]);
      if (code === null) {
        assert.equal(await res.text(), "");
        assert.equal(rpc.responses[status].content, undefined);
      } else {
        const response = (await res.json()) as {
          jsonrpc: string;
          error: { code: number };
        };
        assert.equal(response.jsonrpc, "2.0");
        assert.equal(response.error.code, code);
        assert.ok(rpc.responses[status].content?.["application/json"]);
      }
    }
    const route = "GET /api/sites/:siteId/pm-tolerance";
    const call = documented.get(route);
    for (const [query, error] of [
      ["limit=0", "page_limit_invalid"],
      ["cursor=bad", "cursor_invalid"],
    ]) {
      const res = await send(
        route,
        "Admin",
        `http://hum.test/api/sites/${site}/pm-tolerance?${query}`,
      );
      assert.equal(res.status, 400);
      assert.equal(((await res.json()) as { error: string }).error, error);
      assert.ok(
        call?.responses[400]?.["x-hum-errors"]?.some(
          (item) => item.code === error,
        ),
      );
    }
  });

  it("answers each read with a status, code and fields the docs give", async () => {
    const served = new Set(app.routes.map((r) => `${r.method} ${r.path}`));
    const seen = new Map<number, number>();
    const wrong: string[] = [];
    for (const [key, call] of documented)
      if (key.startsWith("GET ") && key !== "GET /api/mcp" && served.has(key))
        for (const role of bots.keys())
          for (const real of [true, false]) {
            const res = await send(key, role, address(key, call, real));
            seen.set(res.status, (seen.get(res.status) ?? 0) + 1);
            const said = call.responses[res.status];
            const type = res.headers.get("content-type") ?? "";
            const body = type.startsWith("application/json")
              ? ((await res.json()) as { error?: string })
              : null;
            const at = `${key} as ${role}: ${res.status} ${body?.error ?? ""}`;
            if (!said) wrong.push(at);
            else if (res.status >= 400 && said["x-hum-errors"]) {
              if (!said["x-hum-errors"].some((e) => e.code === body?.error))
                wrong.push(at);
            } else if (body !== null && !key.endsWith("openapi.json")) {
              const shapes = shapeOf(
                said.content?.["application/json"]?.schema as Schema,
              );
              const missing = (s: Schema) =>
                Object.keys(body).filter((f) => !(f in (s.properties ?? {})));
              if (!shapes.some((s) => missing(s).length === 0))
                wrong.push(`${at} ${shapes.map(missing)}`);
            }
          }
    assert.deepEqual([...new Set(wrong)], []);
    assert.ok((seen.get(200) ?? 0) > 200, "most reads found something");
  });

  it("names the columns of the rows it sends as stored", async () => {
    for (const table of ["comment", "comment_version", "media"]) {
      const found = await h.pool.query<{ name: string }>(
        `SELECT column_name AS name FROM information_schema.columns
         WHERE table_name = $1 AND column_name <> ALL('{sync_txid,peaks}')`,
        [table],
      );
      assert.deepEqual(
        Object.keys(
          reference.components.schemas[`${table}_row`]?.properties ?? {},
        ).sort(),
        [
          ...found.rows.map((r) => r.name),
          // What Hum adds to a program's own comment (#1473).
          ...(table === "comment" ? ["program_name", "program_kind"] : []),
          ...(table === "comment_version" ? ["confirmed"] : []),
        ].sort(),
      );
    }
  });
});
