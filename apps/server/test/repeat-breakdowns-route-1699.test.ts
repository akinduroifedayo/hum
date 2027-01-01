import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import {
  componentId,
  type FailedComponent,
  parseAgentWithKey,
  type Role,
} from "@hum/session";
import type { RepeatBreakdowns } from "../src/repeat-breakdowns.ts";
import {
  callHeaders,
  PASSWORD,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// The repeat breakdowns read over the real app. Invented sample: Pump P-204
// leaks at its seal on Friday 7 August 2026 and at its casing on Monday.

const SEAL: FailedComponent = { kind: "entry", key: "seal", text: "Seal" };
const LEAK = { key: "leaking", text: "Leaking" };
const FRIDAY = "2026-08-07";
const MONDAY = "2026-08-10";
const ON_MONDAY = `from=${MONDAY}&to=${MONDAY}`;
const NOT_FOUND = { status: 404, body: { error: "not_found" } };

type Headers = Record<string, string>;
let h: SyncHarness;
let clock = Date.parse("2026-08-12T12:00:00Z");
let site = "";
let elsewhere = "";
let line = "";
let pump = "";
let casing: FailedComponent = SEAL;
let technician = "";
const people = new Map<string, Headers>();
let codes = 0;

/** Rows a test needs in a state their own rules would take many steps to reach. */
async function direct(sql: string, values: unknown[] = []) {
  const client = await h.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL session_replication_role = replica");
    await client.query("SELECT set_config('hum.actor', $1, true)", [h.admin]);
    await client.query(sql, values);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/** A closed breakdown raised that day at noon UTC, with its close-out. */
async function job(
  day: string,
  component: FailedComponent | null = null,
  { at = site, problem = LEAK } = {},
): Promise<string> {
  const id = randomUUID();
  const raised = `${day}T12:00:00Z`;
  await direct(
    `INSERT INTO work_order (id, site_id, code, asset_id, location_id, title, work_type,
       status, status_since, urgency, priority, target_from, finish_by, created_at)
     VALUES ($1, $2, $3, $4, $5, 'Pump leaking', 'breakdown', 'closed', $6, 'normal', 3, $6, $6, $6)`,
    [id, at, `WO-${++codes}`, pump, line, raised],
  );
  await direct(
    `INSERT INTO work_order_closeout (id, site_id, problem, component) VALUES ($1, $2, $3, $4)`,
    [id, at, JSON.stringify(problem), component && JSON.stringify(component)],
  );
  return id;
}

async function request(
  method: string,
  path: string,
  headers: Headers = {},
  body?: unknown,
) {
  return h.app.request(
    `http://hum.test/api${path}`,
    {
      method,
      headers: {
        accept: "application/json, text/event-stream",
        ...callHeaders(headers),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    },
    { incoming: { socket: { remoteAddress: "192.0.2.10" } } },
  );
}
const pathOf = (query = ON_MONDAY, at = site) =>
  `/sites/${at}/repeat-breakdowns${query && `?${query}`}`;
async function read(who: string | Headers, query?: string, at?: string) {
  const headers = typeof who === "string" ? (people.get(who) ?? {}) : who;
  const res = await request("GET", pathOf(query, at), headers);
  // biome-ignore lint/suspicious/noExplicitAny: a figure or a refusal, by test
  return { status: res.status, body: (await res.json()) as any };
}
async function found(
  query?: string,
  who: string | Headers = "Technician",
): Promise<RepeatBreakdowns> {
  const { status, body } = await read(who, query);
  assert.equal(status, 200, JSON.stringify(body));
  return body as RepeatBreakdowns;
}
async function made(who: string, path: string, body: unknown) {
  const res = await request("POST", path, people.get(who), body);
  const text = await res.text();
  assert.ok(res.ok, `${path}: ${res.status} ${text}`);
  return JSON.parse(text);
}

/** An agent's key with these roles. */
async function agentKey(
  name: string,
  roles: Role[],
  at = site,
): Promise<Headers> {
  const added = parseAgentWithKey(
    await made("Admin", "/agents", {
      kind: "agent",
      name,
      acts_for_id: null,
      sites: [{ site_id: at, roles }],
      company_role: null,
    }),
  );
  return { authorization: `Bearer ${added.key.key}` };
}

async function tool(who: Headers, args: Record<string, string>) {
  const res = await request("POST", "/mcp", who, {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name: "list_repeat_breakdowns", arguments: args },
  });
  assert.equal(res.status, 200);
  const text = await res.text();
  const { result } = JSON.parse(text.match(/^data: (.+)$/m)?.[1] ?? text);
  return {
    refused: result.isError === true,
    body: JSON.parse(result.content[0].text),
  };
}

before(async () => {
  h = await startSyncHarness({ now: () => clock });
  const signIn = async (person: string) =>
    h.bearer((await h.signIn(person)).token);
  people.set("Admin", await signIn(h.admin));
  technician = await h.person("Sample Technician");
  const requester = await h.person("Sample Requester");
  const planner = await h.person("Sample Planner");
  site = (await h.createSite("Lakeside Plant", [])).id;
  elsewhere = (await h.createSite("Hillside Plant", [])).id;
  await withActor(h.pool, h.admin, async (tx) => {
    for (const [person_id, role] of [
      [technician, "Technician"],
      [requester, "Requester"],
      [planner, "Planner"],
    ] as const)
      await createRecord(tx, "site_member", {
        site_id: site,
        person_id,
        roles: [role],
      });
    line = (await createRecord(tx, "location", { site_id: site, name: "L3" }))
      .id;
    const asset = async (name: string, parent_id: string | null = null) =>
      (
        await createRecord(tx, "asset", {
          site_id: site,
          name,
          location_id: line,
          parent_id,
        })
      ).id;
    pump = await asset("Pump P-204");
    casing = {
      kind: "asset",
      asset_id: await asset("Pump casing", pump),
      text: "Pump casing",
    };
  });
  people.set("Technician", await signIn(technician));
  people.set("Requester", await signIn(requester));
  people.set("Planner", await signIn(planner));
});
after(() => h.close());
beforeEach(async () => {
  await direct("DELETE FROM work_order_closeout");
  await direct("DELETE FROM work_order");
});

describe("GET /api/sites/:siteId/repeat-breakdowns (#1699)", () => {
  it("answers Monday alone with Friday's job, both components and labels", async () => {
    const friday = await job(FRIDAY, SEAL);
    const monday = await job(MONDAY, casing);
    const res = await request("GET", pathOf(), people.get("Technician"));
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "no-store");
    const body = (await res.json()) as RepeatBreakdowns;
    const asset = body.repeats[0]?.asset;
    assert.equal(asset?.name, "Pump P-204");
    const shared = { asset, problem: LEAK, cause: null };
    assert.deepEqual(body, {
      site_id: site,
      as_of: new Date(clock).toISOString(),
      time_zone: body.time_zone,
      period: { from: MONDAY, to: MONDAY },
      component: null,
      lookback_days: 30,
      history: {
        basis: "readable_records",
        from: "2026-07-11",
        recorded_from: body.history.recorded_from,
        undated: 0,
        complete: false,
      },
      totals: { breakdowns: 1, repeats: 1 },
      repeats: [
        {
          ...shared,
          id: monday,
          code: `WO-${codes}`,
          day: MONDAY,
          component: casing,
          earlier: [
            {
              ...shared,
              id: friday,
              code: `WO-${codes - 1}`,
              day: FRIDAY,
              component: SEAL,
              outside_period: true,
              outside_component: false,
            },
          ],
        },
      ],
    });
  });

  it("takes from and to, days, or neither for the last 30 days", async () => {
    await job(FRIDAY);
    for (const [query, from] of [
      ["", "2026-07-14"],
      ["days=30", "2026-07-14"],
      ["days=7", "2026-08-06"],
      ["days=90", "2026-05-15"],
    ] as const) {
      const { period, totals } = await found(query);
      assert.deepEqual(period, { from, to: "2026-08-12" }, query);
      assert.equal(totals.breakdowns, 1);
    }
    // As on PM compliance, a range between two days has no longest length.
    for (const from of ["2001-01-01", "0001-01-01", "0000-01-01"])
      assert.equal(
        (await found(`from=${from}&to=${MONDAY}`)).totals.breakdowns,
        1,
        from,
      );
    assert.equal(
      (await found("from=0001-01-01&to=0001-01-02")).totals.breakdowns,
      0,
    );
  });

  it("refuses dates it can't use", async () => {
    for (const [query, field, problem] of [
      [`from=${MONDAY}&to=${FRIDAY}`, "from", "after_to"],
      [`from=2026-02-30&to=${MONDAY}`, "from", "not_a_date"],
      [`from=${MONDAY}&to=monday`, "to", "not_a_date"],
      [`from=&to=${MONDAY}`, "from", "not_a_date"],
      [`from=${MONDAY}`, "to", "missing"],
      [`to=${MONDAY}`, "from", "missing"],
      [`from=${MONDAY}&to=2026-08-13`, "to", "after_today"],
      ["days=366", "days", "not_allowed"],
      ["days=seven", "days", "not_allowed"],
      [`days=7&${ON_MONDAY}`, "days", "two_ranges"],
    ])
      assert.deepEqual(
        await read("Technician", query),
        { status: 400, body: { error: "bad_request", field, problem } },
        query,
      );
  });

  it("looks back 30 days, not 31", async () => {
    await job(MONDAY);
    await job("2026-07-10");
    assert.equal((await found()).totals.repeats, 0);
    const earlier = await job("2026-07-11");
    const { totals, repeats } = await found();
    assert.deepEqual(totals, { breakdowns: 1, repeats: 1 });
    assert.deepEqual(
      repeats[0]?.earlier.map(({ id }) => id),
      [earlier],
    );
  });

  it("keeps to one component and labels a match outside it", async () => {
    await job(FRIDAY, SEAL);
    await job(MONDAY, casing);
    const component = componentId(casing);
    const body = await found(
      `from=2026-08-01&to=${MONDAY}&component=${component}`,
    );
    assert.equal(body.component, component);
    assert.deepEqual(body.totals, { breakdowns: 1, repeats: 1 });
    assert.deepEqual(
      body.repeats[0]?.earlier.map((e) => [
        e.outside_period,
        e.outside_component,
      ]),
      [[false, true]],
    );
    for (const component of ["", "seal", "asset:seal"])
      assert.deepEqual(
        await read("Technician", `${ON_MONDAY}&component=${component}`),
        {
          status: 400,
          body: {
            error: "bad_request",
            field: "component",
            problem: "not_a_component",
          },
        },
      );
  });

  it("ignores a name it doesn't know and takes the first of a repeated one", async () => {
    await job(MONDAY, SEAL);
    const body = await found(
      `${ON_MONDAY}&colour=red&component=entry:seal&component=entry:none`,
    );
    assert.equal(body.component, "entry:seal");
    assert.equal(body.totals.breakdowns, 1);
  });

  it("is only for people who read this site's records", async () => {
    await job(FRIDAY);
    await job(MONDAY);
    assert.deepEqual(await read({}), {
      status: 401,
      body: { error: "signed_out" },
    });
    assert.deepEqual(await read("Requester"), NOT_FOUND);
    for (const at of [elsewhere, randomUUID(), "lakeside"])
      assert.deepEqual(await read("Technician", ON_MONDAY, at), NOT_FOUND, at);

    const invited = await made("Planner", `/sites/${site}/guests`, {
      name: "Kai Brandt",
      email: "kai.brandt@northside.example",
      ends_on: "2099-12-31",
    });
    const res = await request(
      "POST",
      `/links/${invited.link.token}`,
      {},
      {
        password: PASSWORD,
        client: "phone",
        device_id: randomUUID(),
      },
    );
    const { token } = (await res.json()) as { token: string };
    await direct("UPDATE work_order SET assignee_ids = $1", [
      JSON.stringify([invited.guest.id]),
    ]);
    assert.deepEqual(await read(h.bearer(token)), NOT_FOUND);
  });

  it("stops at the next request once access ends", async () => {
    await job(MONDAY);
    await found();
    const member = (to: string) =>
      direct(`UPDATE site_member SET deleted_at = ${to} WHERE person_id = $1`, [
        technician,
      ]);
    await member("now()");
    try {
      assert.deepEqual(await read("Technician"), NOT_FOUND);
    } finally {
      await member("NULL");
    }
  });

  it("says nothing of an earlier job the reader can't open", async () => {
    await job(MONDAY);
    const { as_of: _, ...without } = await found();
    assert.equal(without.totals.repeats, 0);
    const hidden = await job(FRIDAY);
    assert.equal((await found()).totals.repeats, 1);
    await direct("UPDATE work_order SET undone_at = now() WHERE id = $1", [
      hidden,
    ]);
    clock += 60_000;
    const { as_of, ...after } = await found();
    assert.equal(as_of, new Date(clock).toISOString());
    assert.deepEqual(after, without);
  });

  it("answers an agent's key as its role allows, over the API and MCP", async () => {
    await job(FRIDAY);
    await job("2026-08-09");
    await job(MONDAY);
    const person = await found(`days=30`);
    const reader = await agentKey("Reader", ["Technician"]);
    const whole = { ...person, next_cursor: undefined };
    const api = await found("days=30", reader);
    assert.deepEqual({ ...api, next_cursor: undefined }, whole);
    const mcp = await tool(reader, { site_id: site, days: "30" });
    assert.equal(mcp.refused, false);
    assert.deepEqual({ ...mcp.body, next_cursor: undefined }, whole);

    // A page cuts the repeats, never the totals or a repeat's own matches.
    const page = (await found(
      "days=30&limit=1",
      reader,
    )) as RepeatBreakdowns & {
      next_cursor: string;
    };
    assert.deepEqual(page.totals, { breakdowns: 3, repeats: 2 });
    assert.deepEqual(page.repeats, person.repeats.slice(0, 1));
    assert.equal(page.repeats[0]?.earlier.length, 2);
    const last = await found(
      `days=30&limit=1&cursor=${page.next_cursor}`,
      reader,
    );
    assert.deepEqual(last.repeats, person.repeats.slice(1));

    // A key for another site only. None can hold the Requester role at all.
    const neighbour = await agentKey("Neighbour", ["Technician"], elsewhere);
    const { status, body } = await read(neighbour);
    assert.deepEqual([status, body.error], [404, "not_found"]);
    const refused = await tool(neighbour, { site_id: site });
    assert.deepEqual(
      [refused.refused, refused.body.error],
      [true, "not_found"],
    );
    const bad = await read(reader, "component=seal");
    assert.deepEqual(
      [bad.status, bad.body.error, bad.body.field],
      [400, "bad_request", "component"],
    );
  });
});
