import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { after, before, describe, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import {
  GRANT_ACTIONS,
  type GrantAction,
  parseAgentWithKey,
  type Role,
  roles,
} from "@hum/session";
import type pg from "pg";
import {
  agentCall,
  GRANT_CHECKS,
  WRITES_ALLOWED,
} from "../src/agent-policy.ts";
import {
  createOutsideWritePreview,
  type OutsideWritePreview,
  onReadOnlySnapshot,
  outsideWritePreview,
  ROUTE_PLANS,
} from "../src/outside-write-preview.ts";
import {
  callHeaders,
  PASSWORD,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// What moving outside writes to human review would change at a site (#1801):
// every route, grant check and key is accounted for, nothing private is shown
// and nothing is changed. Invented data only.

type Headers = Record<string, string>;

const src = new URL("../src/", import.meta.url);
const inventory = readFileSync(
  new URL("../../../specs/hum-ai-routes.csv", import.meta.url),
  "utf8",
)
  .trim()
  .split("\n");
const cellsOf = (line: string) =>
  // A route newer than the first inventory has no line number: its first cell is blank.
  [...line.matchAll(/(?<=^|,)(?:"((?:[^"]|"")*)"|([^,]*))(?=,|$)/g)].map(
    ([, quoted, plain]) => quoted ?? plain ?? "",
  );
const columns = cellsOf(inventory[0] as string);
/** The inventory's rows a key may write through. */
const inventoried = inventory
  .slice(1)
  .map((line) => {
    const cells = cellsOf(line);
    return Object.fromEntries(columns.map((name, i) => [name, cells[i] ?? ""]));
  })
  .filter((row) => row["agent policy"] === "write_allowed");

describe("the preview accounts for the policy the server enforces", () => {
  const empty = outsideWritePreview(randomUUID(), new Date(0), []);

  it("lists each write the policy allows a key, once, with the inventory's operations", () => {
    assert.ok(inventoried.length > 0);
    assert.equal(new Set(WRITES_ALLOWED).size, WRITES_ALLOWED.length);
    assert.deepEqual(
      Object.keys(ROUTE_PLANS).sort(),
      [...WRITES_ALLOWED].sort(),
    );
    assert.deepEqual(
      empty.routes
        .map((r) => ({
          route: `${r.method} ${r.path}`,
          operations: r.operations.join(" "),
          why_none: r.infrastructure?.replaceAll("_", " ") ?? "",
          tool: r.mcp_tool ?? "",
        }))
        .sort((a, b) => a.route.localeCompare(b.route)),
      inventoried
        .map((r) => ({
          route: `${r.method} ${r["registered path"]}`,
          operations: r["operation IDs"],
          why_none: r["excluded transport or infrastructure"]?.toLowerCase(),
          tool: r["MCP tools"],
        }))
        .sort((a, b) => a.route.localeCompare(b.route)),
    );
    for (const r of empty.routes) {
      const name = `${r.method} ${r.path}`;
      assert.equal(agentCall(r.method, r.path), "write_allowed", name);
      // An operation, or the reason it has none; never both or neither.
      assert.notEqual(r.operations.length > 0, r.infrastructure !== null, name);
      assert.ok(r.note, name);
      assert.ok(r.today.length > 0, name);
      assert.equal(r.after === null, r.change === "unsettled", name);
      if (r.change === "none") assert.deepEqual(r.after, r.today, name);
    }
    const { counts } = empty;
    assert.equal(counts.routes, inventoried.length);
    assert.equal(
      counts.routes_that_change +
        counts.routes_unchanged +
        counts.routes_unsettled,
      counts.routes,
    );
  });

  it("names every place the server asks for a live grant", () => {
    const asked: string[] = [];
    for (const file of readdirSync(src).filter((f) => f.endsWith(".ts"))) {
      const text = readFileSync(new URL(file, src), "utf8");
      for (const [, args = ""] of text.matchAll(
        /(?<!function )\bliveGrants\(([^;]*?)\)/g,
      )) {
        const [check, ...more] = Object.keys(GRANT_CHECKS).filter((name) =>
          args.includes(`"${name}"`),
        );
        assert.ok(check && more.length === 0, `${file}: liveGrants(${args})`);
        asked.push(check);
      }
      if (file !== "agent-proposals.ts")
        assert.doesNotMatch(
          text.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, ""),
          /\bliveGrants\b/,
          `${file} asks for a grant the preview can't see`,
        );
    }
    assert.deepEqual(asked.sort(), Object.keys(GRANT_CHECKS).sort());
    assert.equal(empty.counts.grant_checks, asked.length);
    for (const check of empty.grant_checks)
      assert.ok(check.routes.length > 0, check.check);
    assert.deepEqual(
      [...new Set<GrantAction>(Object.values(GRANT_CHECKS).flat())].sort(),
      [...GRANT_ACTIONS].sort(),
      "each grant an Admin can switch on is checked somewhere",
    );
  });

  it("puts withdrawal on its own line, under no grant", () => {
    const [route] = empty.routes.filter((r) => r.path.endsWith("/withdraw"));
    assert.ok(route);
    assert.equal(route.grant_check, null);
    assert.deepEqual(route.grants, []);
    assert.equal(route.change, "direct_write_ends");
    assert.equal(empty.withdrawal.operation, route.operations[0]);
    assert.equal(empty.withdrawal.grant_check, null);
  });
});

/** Every row of every table, and where each sequence stands. */
async function everything(pool: pg.Pool) {
  const { rows } = await pool.query<{ name: string }>(
    `SELECT format('%I.%I', table_schema, table_name) AS name
     FROM information_schema.tables
     WHERE table_type = 'BASE TABLE'
       AND table_schema NOT IN ('pg_catalog', 'information_schema')
     ORDER BY 1`,
  );
  const found: Record<string, string[]> = {};
  for (const { name } of rows)
    found[name] = (
      await pool.query<{ row: string }>(
        `SELECT t::text AS row FROM ${name} t ORDER BY 1`,
      )
    ).rows.map((r) => r.row);
  found.sequences = (
    await pool.query<{ row: string }>(
      `SELECT format('%s.%s %s', schemaname, sequencename, last_value) AS row
       FROM pg_sequences ORDER BY 1`,
    )
  ).rows.map((r) => r.row);
  return found;
}

describe("the preview at a site", () => {
  let h: SyncHarness;
  let ada: Headers;
  let north: string;
  let south: string;
  let empty: string;
  let order: string;
  const ids = new Map<string, string>();
  const secrets = new Map<string, string>();
  const keyIds = new Map<string, string>();

  const id = (name: string) => {
    const found = ids.get(name);
    assert.ok(found, name);
    return found;
  };
  const program = (name: string) => ({
    authorization: `Bearer ${secrets.get(name)}`,
  });

  async function ask(
    who: Headers,
    method: string,
    path: string,
    body?: unknown,
  ) {
    const res = await h.app.request(`http://hum.test${path}`, {
      method,
      headers: callHeaders(who),
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, text, headers: res.headers };
  }
  async function ok(who: Headers, method: string, path: string, body?: object) {
    const res = await ask(who, method, path, body);
    assert.ok(res.status < 300, `${method} ${path}: ${res.status} ${res.text}`);
    return JSON.parse(res.text);
  }
  const at = (site: string) => `/api/sites/${site}/outside-write-preview`;
  async function preview(site = north, who = ada) {
    const res = await ask(who, "GET", at(site));
    assert.equal(res.status, 200, res.text);
    assert.equal(res.headers.get("cache-control"), "no-store");
    return {
      text: res.text,
      body: JSON.parse(res.text) as OutsideWritePreview,
    };
  }

  /** Writes what Hum itself refuses to, as a restore or an old row would leave it. */
  async function asTheDatabase(sql: string, values: unknown[] = []) {
    const client = await h.pool.connect();
    try {
      await client.query("SET session_replication_role = replica");
      await client.query(sql, values);
    } finally {
      await client.query("RESET session_replication_role");
      client.release();
    }
  }

  async function person(name: string, site: string, held: Role[]) {
    const made = await h.person(name);
    ids.set(name, made);
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site,
        person_id: made,
        roles: held,
      }),
    );
    return h.bearer((await h.signIn(made)).token);
  }

  async function agent(
    name: string,
    held: Role[],
    grants: GrantAction[] = [],
    more: { site?: string; kind?: string; acts_for_id?: string } = {},
  ) {
    const site = more.site ?? north;
    const added = parseAgentWithKey(
      await ok(ada, "POST", "/api/agents", {
        name,
        kind: more.kind ?? "agent",
        acts_for_id: more.acts_for_id ?? null,
        sites: [{ site_id: site, roles: held }],
        company_role: null,
      }),
    );
    ids.set(name, added.agent.id);
    secrets.set(name, added.key.key);
    keyIds.set(name, added.agent.keys[0]?.id ?? "");
    for (const action of grants)
      await ok(ada, "PUT", `/api/agents/${added.agent.id}/grants`, {
        site_id: site,
        action,
        on: true,
      });
  }

  const ALL: GrantAction[] = [...GRANT_ACTIONS];
  const WORDS = "Zorblatt seal wept at dawn";

  before(async () => {
    h = await startSyncHarness();
    ada = h.bearer((await h.signIn(h.admin)).token);
    north = (await h.createSite("Quillfeather North", [])).id;
    south = (await h.createSite("Marrowgate South", [])).id;
    empty = (await h.createSite("Hollowbrook", [])).id;
    const place = await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "location", { site_id: north, name: "Vexley Bay" }),
    );
    await person("Wrenna Okonjo-Vale", north, ["Technician"]);

    await agent("Brisket Courier", ["Planner"], ALL);
    await agent("Tumbrel Gateway", ["Planner"], ["planWorkOrders"], {
      kind: "integration",
    });
    await agent("Plain Lantern", ["Technician"]);
    await agent("Looking Glass Only", ["Viewer"]);
    await agent("Demoted Magpie", ["Planner"], ["editWorkOrders"]);
    await agent("Muzzled Heron", ["Planner"], ["editWorkOrders"]);
    await agent("Keyless Otter", ["Planner"], ["editWorkOrders"]);
    await agent("Revoked Lynx", ["Planner"], ["editWorkOrders"]);
    await agent("Restored Badger", ["Planner"], ["editWorkOrders"]);
    await agent("Orphan Stoat", ["Technician"], ["commentOnWorkOrders"], {
      acts_for_id: id("Wrenna Okonjo-Vale"),
    });
    await agent("Shuttered Finch", ["Planner"], ["editWorkOrders"]);
    await agent("Hooked Pelican", ["Planner"], ["editWorkOrders"]);
    await agent("Departed Newt", ["Planner"], ["editWorkOrders"]);
    await agent("Southern Ferret", ["Planner"], ["triageRequests"], {
      site: south,
    });

    order = (
      await ok(
        await person("Priya Sandoval-Quist", north, ["Planner"]),
        "POST",
        `/api/sites/${north}/work-orders`,
        {
          asset_id: null,
          location_id: place.id,
          title: "Ganglewick guard",
          work_type: "corrective",
          urgency: "normal",
        },
      )
    ).work_order.id;
    for (const name of ["Brisket Courier", "Plain Lantern"]) {
      const sent = await ask(
        program(name),
        "POST",
        `/api/work-orders/${order}/comments`,
        { body: WORDS, mentions: [], reason: "Mirefall shift note" },
      );
      assert.equal(sent.status, name === "Brisket Courier" ? 200 : 202);
    }

    await ok(ada, "PATCH", `/api/agents/${id("Demoted Magpie")}/roles`, {
      scope: "site",
      site_id: north,
      roles: ["Viewer"],
      from: ["Planner"],
    });
    for (const name of ["Muzzled Heron", "Restored Badger"])
      await ok(ada, "PUT", `/api/agents/${id(name)}/read-only`, { on: true });
    await ok(
      ada,
      "POST",
      `/api/agents/${id("Revoked Lynx")}/keys/${keyIds.get("Revoked Lynx")}/revoke`,
    );
    await ok(ada, "POST", `/api/people/${id("Wrenna Okonjo-Vale")}/end-access`);
    for (const name of ["Keyless Otter", "Restored Badger", "Hooked Pelican"])
      await asTheDatabase("DELETE FROM agent_key WHERE agent_id = $1", [
        id(name),
      ]);
    await asTheDatabase(
      "INSERT INTO restore_off (kind, record_id) VALUES ('agent', $1)",
      [id("Restored Badger")],
    );
    await asTheDatabase(
      "UPDATE person SET access_ended_at = now(), access_ended_by = $2 WHERE id = $1",
      [id("Shuttered Finch"), h.admin],
    );
    await asTheDatabase("UPDATE agent SET kind = 'webhook' WHERE id = $1", [
      id("Hooked Pelican"),
    ]);
    await asTheDatabase(
      "UPDATE site_member SET deleted_at = now() WHERE person_id = $1",
      [id("Departed Newt")],
    );
    // No ID Hum makes can hold these four, so a find is a leak.
    await asTheDatabase("UPDATE agent_key SET last_four = 'zQ9x'");
  });
  after(() => h?.close());

  it("ties each live grant to its checks and lists those with no effect apart, each with its reason", async () => {
    const { grants, counts } = (await preview()).body;
    const agents = (rows: { agent: string }[]) => [
      ...new Set(rows.map((r) => r.agent)),
    ];
    assert.deepEqual(
      agents(grants.in_effect).sort(),
      [id("Brisket Courier"), id("Tumbrel Gateway")].sort(),
    );
    const all = grants.in_effect.filter(
      (g) => g.agent === id("Brisket Courier"),
    );
    assert.deepEqual(all.map((g) => g.grant).sort(), [...ALL].sort());
    assert.deepEqual(
      [...new Set(all.flatMap((g) => g.checks))].sort(),
      Object.keys(GRANT_CHECKS).sort(),
      "one agent with every grant reaches every check",
    );
    for (const g of grants.in_effect) {
      assert.equal(g.site, north);
      assert.ok(g.routes.length > 0, g.grant);
    }
    const comment = all.find((g) => g.grant === "commentOnWorkOrders");
    assert.equal(comment?.recorded_writes, 1);
    assert.ok(comment?.last_recorded_write);

    const why = (name: string) =>
      grants.without_effect
        .filter((g) => g.agent === id(name))
        .map((g) => g.reasons);
    for (const [name, reasons] of [
      ["Demoted Magpie", ["role_not_held"]],
      ["Muzzled Heron", ["read_only"]],
      ["Keyless Otter", ["key_missing"]],
      ["Revoked Lynx", ["key_revoked"]],
      ["Restored Badger", ["read_only", "key_missing", "off_since_restore"]],
      ["Orphan Stoat", ["person_access_ended"]],
      ["Shuttered Finch", ["agent_access_ended"]],
      ["Hooked Pelican", ["webhook_account", "key_missing"]],
      ["Departed Newt", ["role_not_held"]],
    ] as const)
      assert.deepEqual(why(name), [reasons], name);
    assert.equal(counts.grants_in_effect, ALL.length + 1);
    assert.equal(counts.grants_without_effect, 9);
  });

  it("counts withdrawal by agents with no grant, and not by those refused today", async () => {
    const { withdrawal, counts } = (await preview()).body;
    const listed = (name: string) =>
      withdrawal.agents.find((a) => a.agent === id(name));
    assert.deepEqual(listed("Plain Lantern"), {
      agent: id("Plain Lantern"),
      has_grants: false,
      comments_it_could_withdraw: 0,
      recorded_withdrawals: 0,
    });
    assert.equal(listed("Brisket Courier")?.comments_it_could_withdraw, 1);
    assert.equal(counts.agents_that_can_withdraw, 3);
    assert.equal(counts.agents_affected, 3);
    assert.deepEqual(
      withdrawal.refused_today.find((a) => a.agent === id("Muzzled Heron"))
        ?.reasons,
      ["read_only"],
    );
    assert.deepEqual(
      withdrawal.refused_today.find((a) => a.agent === id("Looking Glass Only"))
        ?.reasons,
      ["role_not_held"],
    );
  });

  it("lists the live keys, all of uncertain origin, and gives no estimate", async () => {
    const { keys, impact, notice, counts } = (await preview()).body;
    const key = (name: string) =>
      keys.live.find((k) => k.key === keyIds.get(name));
    assert.deepEqual(key("Brisket Courier")?.changes, [
      "direct_writes",
      "withdrawal",
    ]);
    assert.ok(key("Brisket Courier")?.last_used_at);
    assert.deepEqual(key("Plain Lantern")?.changes, ["withdrawal"]);
    assert.equal(key("Looking Glass Only")?.affected, false);
    assert.equal(key("Tumbrel Gateway")?.kind, "integration");
    for (const gone of ["Revoked Lynx", "Keyless Otter", "Departed Newt"])
      assert.equal(key(gone), undefined, gone);
    for (const k of keys.live) assert.equal(k.origin, "uncertain");
    assert.equal(counts.live_keys_affected, 3);
    assert.equal(impact.expected_usage.future_writes, "not_recorded");
    assert.equal(impact.destinations.where_programs_send_data, "not_recorded");
    assert.deepEqual(
      [notice.days, notice.issued, notice.clock_started],
      [90, false, false],
    );
  });

  it("shows an Admin their own site only, and the same to that site's Admin as to the company's", async () => {
    const southern = await person("Sable Underhill", south, ["Admin"]);
    const mine = await preview(south, southern);
    const inSouth = id("Southern Ferret");
    assert.deepEqual(
      mine.body.grants.in_effect.map((g) => [g.agent, g.site, g.grant]),
      [[inSouth, south, "triageRequests"]],
    );
    for (const [name, agentId] of ids)
      if (agentId !== inSouth) assert.ok(!mine.text.includes(agentId), name);
    assert.ok(!(await preview()).text.includes(inSouth));
    const made = ({ made_at: _, ...rest }: OutsideWritePreview) => rest;
    assert.deepEqual(made(mine.body), made((await preview(south)).body));
    // The label is one an Admin of the site can look up.
    const found = await ok(southern, "GET", `/api/agents/${inSouth}`);
    assert.equal(found.name, "Southern Ferret");
    const other = await ask(southern, "GET", at(north));
    assert.deepEqual(
      [other.status, JSON.parse(other.text)],
      [404, { error: "not_found" }],
    );
  });

  it("holds no name, email, key, hash, last four or words anyone wrote", async () => {
    const { text } = await preview();
    const private_ = await h.pool.query<{ value: string }>(
      `SELECT name AS value FROM person
       UNION SELECT email FROM login
       UNION SELECT key_hash FROM agent_key
       UNION SELECT last_four FROM agent_key
       UNION SELECT token_hash FROM auth_session
       UNION SELECT name FROM site
       UNION SELECT name FROM organisation
       UNION SELECT name FROM location
       UNION SELECT title FROM work_order
       UNION SELECT body FROM comment_version WHERE body IS NOT NULL`,
    );
    const values = [
      ...private_.rows.map((r) => r.value),
      ...secrets.values(),
      WORDS,
      "Mirefall",
      ada.authorization?.slice("Bearer ".length) ?? "",
    ];
    assert.ok(values.includes("zQ9x") && values.includes("Brisket Courier"));
    for (const value of values) {
      assert.ok(value);
      assert.ok(!text.includes(value), `shows ${value.slice(0, 12)}`);
      for (const word of value.split(/[\s@.-]+/).filter((w) => w.length > 6))
        if (/^[A-Z]/.test(word)) assert.ok(!text.includes(word), word);
    }
  });

  it("refuses everyone but an Admin of the site, and every key", async () => {
    const answer = async (who: Headers, site = north) => {
      const res = await ask(who, "GET", at(site));
      return [res.status, JSON.parse(res.text).error];
    };
    for (const role of roles.filter((r) => r !== "Admin"))
      assert.deepEqual(
        await answer(await person(`Staff ${role}`, north, [role])),
        role === "Requester" ? [404, "not_found"] : [403, "role_refused"],
        role,
      );
    const everyOther = roles.filter((r) => r !== "Admin");
    assert.deepEqual(
      await answer(await person("Staff Everything", north, everyOther)),
      [403, "role_refused"],
    );
    assert.deepEqual(await answer({}), [401, "signed_out"]);
    for (const nowhere of [randomUUID(), "not-a-site"])
      assert.deepEqual(await answer(ada, nowhere), [404, "not_found"]);

    const invited = await ok(ada, "POST", `/api/sites/${north}/guests`, {
      name: "Visiting Fitter",
      email: "visiting.fitter@example.test",
      ends_on: "2099-12-31",
    });
    const guest = await ok({}, "POST", `/api/links/${invited.link.token}`, {
      password: PASSWORD,
      client: "phone",
      device_id: randomUUID(),
    });
    assert.deepEqual(await answer(h.bearer(guest.token)), [404, "not_found"]);

    await agent("Crowned Jackdaw", ["Admin"]);
    for (const name of ["Brisket Courier", "Crowned Jackdaw"]) {
      assert.deepEqual(await answer(program(name)), [403, "person_only"]);
      const mcp = async (method: string, params: object) => {
        const res = await h.app.request("http://hum.test/api/mcp", {
          method: "POST",
          headers: {
            ...program(name),
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
            "mcp-protocol-version": "2025-11-25",
          },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        });
        return { status: res.status, text: await res.text() };
      };
      const tools = await mcp("tools/list", {});
      assert.match(tools.text, /propose_work_order/);
      assert.doesNotMatch(tools.text, /outside.write.preview/);
      const called = await mcp("tools/call", {
        name: "get_outside_write_preview",
        arguments: { site_id: north },
      });
      assert.equal(called.status, 200);
      assert.match(called.text, /"error"|"isError":true/);
      assert.doesNotMatch(called.text, /grant_checks/);
    }
  });

  it("changes no row and no sequence, but for when the reader's own session was last seen", async () => {
    const service = createOutsideWritePreview({ pool: h.appPool });
    const before = await everything(h.pool);
    assert.ok(Object.keys(before).length > 50);
    for (const site of [north, south, empty]) await service.read(site);
    assert.deepEqual(await everything(h.pool), before, "the preview itself");

    for (const site of [north, south, empty]) await preview(site);
    assert.deepEqual(await everything(h.pool), before, "over the API");

    // After a quiet spell any signed-in call, a plain read too, stamps its own
    // session, which takes one number of the sync sequence. This is no different.
    const stamped = async (path: string) => {
      const reader = await h.signIn(h.admin);
      const own = "FROM auth_session WHERE device_id = $1";
      await asTheDatabase(
        `UPDATE auth_session SET last_seen_at = now() - interval '20 minutes'
         WHERE device_id = $1`,
        [reader.device_id],
      );
      const look = async () => ({
        all: await everything(h.pool),
        session: (
          await h.pool.query(`SELECT to_jsonb(auth_session) AS row ${own}`, [
            reader.device_id,
          ])
        ).rows[0].row as Record<string, unknown>,
      });
      const was = await look();
      const res = await ask(h.bearer(reader.token), "GET", path);
      assert.equal(res.status, 200);
      const is = await look();
      const moved = Object.keys(is.all).filter(
        (t) => JSON.stringify(is.all[t]) !== JSON.stringify(was.all[t]),
      );
      const changedRows = (is.all["public.auth_session"] ?? []).filter(
        (row) => !was.all["public.auth_session"]?.includes(row),
      );
      const numbers = (is.all.sequences ?? []).filter(
        (row) => !was.all.sequences?.includes(row),
      );
      return {
        moved,
        rows: changedRows.length,
        columns: Object.keys(is.session)
          .filter(
            (c) =>
              JSON.stringify(is.session[c]) !== JSON.stringify(was.session[c]),
          )
          .sort(),
        numbers: numbers.map((row) => row.split(" ")[0]),
      };
    };
    const plain = await stamped("/api/sites");
    assert.deepEqual(await stamped(at(north)), plain);
    assert.deepEqual(plain, {
      moved: ["public.auth_session", "sequences"],
      rows: 1,
      // All but when it was last seen is what Hum keeps about a change to any row.
      columns: [
        "field_versions",
        "last_seen_at",
        "sync_seq",
        "sync_txid",
        "updated_at",
        "version",
      ],
      numbers: ["public.hum_sync_seq"],
    });
  });

  it("runs where PostgreSQL refuses a write", async () => {
    for (const pool of [h.appPool, h.pool])
      await assert.rejects(
        onReadOnlySnapshot(pool, (client) =>
          client.query("UPDATE agent_key SET last_used_at = now()"),
        ),
        { code: "25006" },
      );
    const { rows } = await h.appPool.query("SHOW transaction_read_only");
    assert.equal(rows[0].transaction_read_only, "off", "only inside it");
  });

  it("answers for a site with no agents, with AI off and nothing sent out", async (t) => {
    const out = t.mock.method(globalThis, "fetch", async () => {
      throw new Error("the preview called out");
    });
    const { counts, grants, keys, impact } = (await preview(empty)).body;
    assert.equal(out.mock.callCount(), 0);
    assert.equal(counts.routes, WRITES_ALLOWED.length);
    for (const [name, n] of Object.entries(counts))
      if (/^(grants|agents|live)/.test(name)) assert.equal(n, 0, name);
    assert.deepEqual(grants, { in_effect: [], without_effect: [] });
    assert.deepEqual(keys.live, []);
    assert.deepEqual(impact.data.calls, []);
  });
});
