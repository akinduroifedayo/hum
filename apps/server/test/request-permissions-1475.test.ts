import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, removeRecord, updateRecord, withActor } from "@hum/db";
import {
  AGENT_WRITES_HEADER,
  AUDIT_SOURCES_HEADER,
  agentWrites,
  auditSources,
  can,
  GRANT_ACTIONS,
  type GrantAction,
  parseAgentWithKey,
  type Role,
  roles,
} from "@hum/session";
import type { SyncedRow } from "@hum/sync";
import { createAgentsService } from "../src/agents.ts";
import { createApp } from "../src/app.ts";
import { ROUTE_RULES } from "../src/permissions.ts";
import {
  callHeaders,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

// What each of the nine grants lets a program write, who sends and decides a
// request a program raises, and what a repeated call does (#1475). Every call
// goes through the app or its MCP endpoint, with a key Hum issued. Invented
// sample data only.

type Headers = Record<string, string>;
type Place = "north" | "south";
interface Answer {
  status: number;
  body: unknown;
}

const ENV = { incoming: { socket: { remoteAddress: "192.0.2.10" } } };
const NEW_CLIENT = { [AGENT_WRITES_HEADER]: agentWrites.join() };
const reason = "The run log shows the same fault twice";
const SEND = "sendAppRequest";

function at(value: unknown, ...path: string[]): unknown {
  let found = value;
  for (const key of path) {
    if (found === null || typeof found !== "object") return undefined;
    found = Reflect.get(found, key);
  }
  return found;
}
function textAt(value: unknown, ...path: string[]): string {
  const found = at(value, ...path);
  assert.ok(typeof found === "string", `${path.join(".")} is not text`);
  return found;
}

/** What a write did, or the code it was refused with. */
const got = ({ body }: Answer): string =>
  at(body, "written")
    ? "written"
    : at(body, "proposal")
      ? "proposal"
      : textAt(body, "error");

describe("a program's requests, its other writes and its grants (#1475)", () => {
  let h: SyncHarness;
  let app: ReturnType<typeof createApp>;
  let ada: Headers;
  const site = { north: "", south: "" };
  const bay = { north: "", south: "" };
  const asset = { north: "", south: "" };
  const meter = { north: "", south: "" };
  const who = new Map<string, { id: string; headers: Headers; key: string }>();
  let made = 0;

  const as = (name: string) => who.get(name)?.headers ?? {};
  const idOf = (name: string) => who.get(name)?.id ?? "";
  const fresh = (id = randomUUID() as string) => ({ "x-hum-request-id": id });

  async function call(
    headers: Headers,
    method: string,
    path: string,
    body?: object,
  ): Promise<Answer> {
    const res = await app.request(
      `http://hum.test${path}`,
      {
        method,
        headers: callHeaders(headers),
        ...(body && { body: JSON.stringify(body) }),
      },
      ENV,
    );
    const text = await res.text();
    const answer: unknown = text ? JSON.parse(text) : null;
    return { status: res.status, body: answer };
  }
  async function ok(...sent: Parameters<typeof call>) {
    const res = await call(...sent);
    assert.ok(
      res.status < 300,
      `${sent[1]} ${sent[2]}: ${JSON.stringify(res)}`,
    );
    return res.body;
  }
  /** One tool call. A refused key gets no MCP answer, only its HTTP status. */
  async function tool(
    headers: Headers,
    name: string,
    args: object,
    call_id: string = randomUUID(),
  ): Promise<Answer> {
    const res = await app.request(
      "http://hum.test/api/mcp",
      {
        method: "POST",
        headers: {
          ...headers,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "mcp-protocol-version": "2025-11-25",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name, arguments: { call_id, ...args } },
        }),
      },
      ENV,
    );
    const text = await res.text();
    const data = text.split("\n").find((line) => line.startsWith("data: {"));
    const answer: unknown = JSON.parse(data?.slice(6) ?? text);
    const content = at(answer, "result", "content", "0", "text");
    const body: unknown =
      typeof content === "string" ? JSON.parse(content) : answer;
    return { status: res.status, body };
  }

  async function person(name: string, held: Partial<Record<Place, Role>>) {
    const id = await h.person(`${name} Sample`);
    for (const place of ["north", "south"] as const) {
      const role = held[place];
      if (role)
        await withActor(h.pool, h.admin, (tx) =>
          createRecord(tx, "site_member", {
            site_id: site[place],
            person_id: id,
            roles: [role],
          }),
        );
    }
    const headers = h.bearer((await h.signIn(id)).token);
    who.set(name, { id, headers, key: "" });
  }
  async function program(
    name: string,
    held: Partial<Record<Place, Role>>,
    acts_for_id: string | null = null,
  ) {
    const { agent, key } = parseAgentWithKey(
      await ok(ada, "POST", "/api/agents", {
        name,
        kind: "agent",
        acts_for_id,
        sites: Object.entries(held).map(([place, role]) => ({
          site_id: place === "north" ? site.north : site.south,
          roles: [role],
        })),
        company_role: null,
      }),
    );
    who.set(name, {
      id: agent.id,
      headers: { authorization: `Bearer ${key.key}` },
      key: key.id,
    });
  }
  const grant = (
    name: string,
    action: string = SEND,
    on = true,
    place: Place = "north",
  ) =>
    call({ ...ada, ...NEW_CLIENT }, "PUT", `/api/agents/${idOf(name)}/grants`, {
      site_id: site[place],
      action,
      on,
    });

  const order = async (place: Place): Promise<string> =>
    textAt(
      await ok(as("Priya"), "POST", `/api/sites/${site[place]}/work-orders`, {
        asset_id: asset[place],
        location_id: null,
        title: "Belt slips at speed",
        work_type: "corrective",
        sub_type_id: null,
        description: null,
        estimated_hours: null,
        urgency: "normal",
      }),
      "work_order",
      "id",
    );
  const staffRequest = (place: Place): Promise<string> =>
    withActor(h.pool, h.admin, async (tx) => {
      const { id } = await createRecord(tx, "request", {
        id: randomUUID(),
        site_id: site[place],
        asset_id: asset[place],
        location_id: bay[place],
        description: "Guard rattles",
        token_hash: randomUUID().replaceAll("-", "").repeat(2),
        device_hash: "a".repeat(64),
        ip_hash: "b".repeat(64),
        from_staff: true,
      });
      return id;
    });
  const reading = () => ({
    value: 1000 + ++made,
    recorded_at: new Date(Date.now() - 3_600_000 + made * 1000).toISOString(),
  });
  const words = () => `Seen again, ${++made}`;

  /** For each grant, one write it covers, on a record of its own. */
  type Write = {
    method: string;
    path: string;
    body: object;
    tool: string;
    args: object;
  };
  const onOrder = (
    id: string,
    method: string,
    path: string,
    toolName: string,
    body: object,
    more: object = {},
  ): Write => ({
    method,
    path: `/api/work-orders/${id}${path}`,
    body: { ...body, reason },
    tool: toolName,
    args: { work_order_id: id, ...more, ...body, reason },
  });
  const WRITES: Record<GrantAction, (place: Place) => Promise<Write>> = {
    planWorkOrders: async (place) =>
      onOrder(await order(place), "PATCH", "", "propose_work_order_changes", {
        lead_id: idOf("Priya"),
      }),
    editWorkOrders: async (place) =>
      onOrder(await order(place), "PATCH", "", "propose_work_order_changes", {
        estimated_hours: 3,
      }),
    overridePriority: async (place) => {
      const id = await order(place);
      const { rows } = await h.pool.query<{ priority: number }>(
        "SELECT priority FROM work_order WHERE id = $1",
        [id],
      );
      const from = rows[0]?.priority ?? 0;
      return onOrder(id, "POST", "/priority", "propose_priority", {
        from,
        to: from === 1 ? 2 : 1,
      });
    },
    moveWorkOrderStatus: async (place) =>
      onOrder(
        await order(place),
        "POST",
        "/plan",
        "propose_work_order_status",
        { from: "to_plan" },
        { move: "plan" },
      ),
    editAssetsAndLocations: async (place) => {
      const body = { name: `Hall ${++made}`, reason };
      return {
        method: "PATCH",
        path: `/api/locations/${bay[place]}`,
        body,
        tool: "propose_location_changes",
        args: { location_id: bay[place], ...body },
      };
    },
    sendAppRequest: async (place) => {
      const body = { asset_id: asset[place], description: words(), reason };
      return {
        method: "POST",
        path: `/api/sites/${site[place]}/requests`,
        body,
        tool: "propose_request",
        args: { site_id: site[place], ...body },
      };
    },
    triageRequests: async (place) => {
      const id = await staffRequest(place);
      const body = { kind: "reject", requester_reason: "Fixed", reason };
      return {
        method: "POST",
        path: `/api/requests/${id}/decision`,
        body,
        tool: "propose_triage",
        args: { request_id: id, ...body },
      };
    },
    recordMeterReading: async (place) => {
      const body = { ...reading(), reason };
      return {
        method: "POST",
        path: `/api/sites/${site[place]}/meters/${meter[place]}/readings`,
        body,
        tool: "propose_meter_reading",
        args: { site_id: site[place], meter_id: meter[place], ...body },
      };
    },
    commentOnWorkOrders: async (place) =>
      onOrder(
        await order(place),
        "POST",
        "/comments",
        "propose_work_order_comment",
        { body: words() },
      ),
  };
  const send = (name: string, w: Write, id?: string) =>
    call({ ...as(name), ...fresh(id) }, w.method, w.path, w.body);
  const sendTool = (name: string, w: Write, id?: string) =>
    tool(as(name), w.tool, w.args, id);

  const count = async (from: string) =>
    Number((await h.pool.query(`SELECT count(*) AS n FROM ${from}`)).rows[0].n);
  /** Everything a program's write could add. */
  const held = async () =>
    Promise.all(
      [
        "request",
        "agent_proposal",
        "comment",
        "meter_reading",
        "hum_event",
        "audit_entry WHERE table_name <> 'agent_key'",
      ].map(count),
    );

  before(async () => {
    h = await startSyncHarness();
    const { relay: _, ...rest } = services(h.appPool);
    app = createApp({
      checkDatabase: async () => ({ version: "test" }),
      services: {
        ...rest,
        agents: createAgentsService({
          pool: h.appPool,
          callsPerMinute: 100_000,
        }),
      },
    });
    ada = h.bearer((await h.signIn(h.admin)).token);
    site.north = (await h.createSite("North Works", [])).id;
    site.south = (await h.createSite("South Works", [])).id;
    await person("Priya", { north: "Planner", south: "Planner" });
    for (const place of ["north", "south"] as const) {
      const ids = await withActor(h.pool, h.admin, async (tx) => {
        const location = await createRecord(tx, "location", {
          site_id: site[place],
          name: "Bay 2",
        });
        const pump = await createRecord(tx, "asset", {
          site_id: site[place],
          location_id: location.id,
          name: "Feed pump",
        });
        return { location: location.id, asset: pump.id };
      });
      bay[place] = ids.location;
      asset[place] = ids.asset;
      meter[place] = textAt(
        await ok(
          ada,
          "POST",
          `/api/sites/${site[place]}/assets/${ids.asset}/meters`,
          { name: "Run hours", kind: "hours", unit: "hr", flag_multiple: 10 },
        ),
        "meter",
        "id",
      );
    }
    await person("Tess", { north: "Technician" });
    await person("Lena", { north: "Technician" });
  });
  after(() => h?.close());

  for (const only of GRANT_ACTIONS)
    it(`${only} on its own writes that one kind, at its own site`, async () => {
      const name = `Only ${only}`;
      await program(name, { north: "Planner", south: "Planner" });
      assert.equal((await grant(name, only)).status, 200);
      for (const action of GRANT_ACTIONS) {
        const wanted = action === only ? "written" : "proposal";
        const [http, mcp] = [
          await WRITES[action]("north"),
          await WRITES[action]("north"),
        ];
        assert.equal(got(await send(name, http)), wanted, action);
        assert.equal(got(await sendTool(name, mcp)), wanted, `${action}, MCP`);
      }
      for (const how of [send, sendTool])
        assert.equal(
          got(await how(name, await WRITES[only]("south"))),
          "proposal",
          "the other site",
        );
    });

  const changeRoles = (name: string, role: Role | null) =>
    withActor(h.pool, h.admin, async (tx) => {
      const { rows } = await tx.client.query<{ id: string }>(
        "SELECT id FROM site_member WHERE person_id = $1 AND site_id = $2",
        [idOf(name), site.north],
      );
      const id = rows[0]?.id as string;
      if (role) await updateRecord(tx, "site_member", id, { roles: [role] });
      else await removeRecord(tx, "site_member", id);
    });
  const agentAt = (name: string) => `/api/agents/${idOf(name)}`;
  /** Each way to stop a program: a new call's answer, and a repeat's. */
  const STOPS: {
    how: string;
    stop: (name: string) => Promise<unknown>;
    next: string;
    repeat: string;
  }[] = [
    {
      how: "its grant switched off",
      stop: (name) => grant(name, SEND, false),
      next: "proposal",
      repeat: "grant_ended",
    },
    {
      how: "read-only",
      stop: (name) =>
        ok(ada, "PUT", `${agentAt(name)}/read-only`, { on: true }),
      next: "agent_read_only",
      repeat: "agent_read_only",
    },
    {
      how: "its key revoked",
      stop: (name) =>
        ok(ada, "POST", `${agentAt(name)}/keys/${who.get(name)?.key}/revoke`),
      next: "key_refused",
      repeat: "key_refused",
    },
    {
      how: "the person it acts for leaving",
      stop: () => ok(ada, "POST", `/api/people/${idOf("Lena")}/end-access`),
      next: "person_access_ended",
      repeat: "person_access_ended",
    },
    {
      how: "a role that sends no requests",
      stop: (name) => changeRoles(name, "Viewer"),
      next: "role_refused",
      repeat: "role_refused",
    },
    {
      how: "no role at the site",
      stop: (name) => changeRoles(name, null),
      next: "not_found",
      repeat: "not_found",
    },
  ];
  for (const { how, stop, next, repeat } of STOPS)
    it(`stops at once at ${how}, for a new call and a repeat`, async () => {
      const name = `Stopped by ${how}`;
      await program(
        name,
        { north: "Technician" },
        how.includes("person") ? idOf("Lena") : null,
      );
      assert.equal((await grant(name)).status, 200);
      const [http, mcp] = [
        await WRITES[SEND]("north"),
        await WRITES[SEND]("north"),
      ];
      const [first, second] = [randomUUID(), randomUUID()];
      assert.equal(got(await send(name, http, first)), "written");
      assert.equal(got(await sendTool(name, mcp, second)), "written");
      await stop(name);
      const before = await held();
      assert.equal(got(await send(name, http, first)), repeat);
      assert.equal(got(await sendTool(name, mcp, second)), repeat);
      assert.deepEqual(await held(), before, "a repeat writes nothing");
      const requests = await count("request");
      assert.equal(got(await send(name, await WRITES[SEND]("north"))), next);
      assert.equal(
        got(await sendTool(name, await WRITES[SEND]("north"))),
        next,
      );
      assert.equal(await count("request"), requests);
    });

  const signIn = (request_sign_in_required: boolean) =>
    withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site", site.north, { request_sign_in_required }),
    );

  it("lets the roles that send requests propose one, and no other", async () => {
    const wanted: Record<Role, [string, string]> = {
      // Without the site's sign-in, then with it.
      Requester: ["role_refused", "proposal"],
      Viewer: ["role_refused", "role_refused"],
      Technician: ["proposal", "proposal"],
      "Team lead": ["proposal", "proposal"],
      Planner: ["proposal", "proposal"],
      Storekeeper: ["proposal", "proposal"],
      Supervisor: ["proposal", "proposal"],
      Manager: ["proposal", "proposal"],
      Admin: ["proposal", "proposal"],
    };
    // A Requester's program can be added only where the site asks for sign-in.
    await signIn(true);
    for (const role of roles) await program(`Role ${role}`, { north: role });
    for (const [i, required] of [false, true].entries()) {
      await signIn(required);
      for (const role of roles)
        for (const how of [send, sendTool])
          assert.equal(
            got(await how(`Role ${role}`, await WRITES[SEND]("north"))),
            wanted[role][i],
            `${role}, sign-in ${required}`,
          );
    }
    await signIn(false);
  });

  const page = (name: string, id: string) =>
    call({ ...as(name), ...NEW_CLIENT }, "GET", `/api/agent-proposals/${id}`);
  const decide = (name: string, id: string, verb: string, body: object) =>
    call(
      { ...as(name), ...NEW_CLIENT },
      "POST",
      `/api/agent-proposals/${id}/${verb}`,
      body,
    );
  /** A guest at North Works, assigned to `work`. */
  async function guest(name: string, work: string) {
    const invited = await ok(ada, "POST", `/api/sites/${site.north}/guests`, {
      name: `${name} Sample`,
      email: `${name.toLowerCase()}.guest@example.test`,
      ends_on: "2099-12-31",
    });
    const joined = await ok(
      {},
      "POST",
      `/api/links/${textAt(invited, "link", "token")}`,
      {
        device_id: randomUUID(),
        client: "phone",
        password: "sample password for guests",
      },
    );
    const id = textAt(joined, "person", "id");
    who.set(name, {
      id,
      headers: h.bearer(textAt(joined, "token")),
      key: "",
    });
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "work_order", work, {
        assignee_ids: JSON.stringify([id]),
      }),
    );
  }
  const propose = async (name: string): Promise<string> =>
    textAt(
      (await send(name, await WRITES[SEND]("north"))).body,
      "proposal",
      "id",
    );

  it("lets people whose role sends requests at the site see and decide one, and no one else", async () => {
    await program("Line Watch", { north: "Technician" });
    const people: [string, Partial<Record<Place, Role>>, string][] = [
      ["Tom", { north: "Technician" }, "ok"],
      ["Lea", { north: "Team lead" }, "ok"],
      ["Stan", { north: "Storekeeper" }, "ok"],
      ["Sam", { north: "Supervisor" }, "ok"],
      ["Mona", { north: "Manager" }, "ok"],
      ["Paul", { north: "Planner" }, "ok"],
      ["Vic", { north: "Viewer" }, "role_refused"],
      ["Sue", { south: "Technician" }, "not_found"],
      ["Remy", { north: "Requester" }, "not_found"],
      ["Gus", {}, "not_found"],
    ];
    await guest("Gus", await order("north"));
    for (const [name, held] of people)
      if (name !== "Gus") await person(name, held);
    for (const required of [false, true]) {
      await signIn(required);
      for (const [name, , wanted] of people) {
        const [confirmed, edited, rejected] = [
          await propose("Line Watch"),
          await propose("Line Watch"),
          await propose("Line Watch"),
        ];
        const before = await count("request");
        const answer = ({ status, body }: Answer) =>
          status === 200 ? "ok" : textAt(body, "error");
        assert.equal(answer(await page(name, confirmed)), wanted, name);
        const queue = await call(
          { ...as(name), ...NEW_CLIENT },
          "GET",
          `/api/sites/${site.north}/agent-proposals`,
        );
        assert.equal(
          JSON.stringify(queue.body).includes(confirmed),
          wanted === "ok",
          `${name}'s queue`,
        );
        for (const [id, verb, body] of [
          [confirmed, "confirm", { seen: {} }],
          [
            edited,
            "confirm",
            { seen: {}, edits: { description: "Guard is loose" } },
          ],
          [rejected, "reject", { reason: "Seen already" }],
        ] as const)
          assert.equal(
            answer(await decide(name, id, verb, body)),
            wanted,
            `${name} ${verb}`,
          );
        assert.equal(
          (await count("request")) - before,
          wanted === "ok" ? 2 : 0,
          name,
        );
      }
    }
    await signIn(false);
    assert.ok(!can("Viewer", SEND));
  });

  it("gives who confirmed to staff, and never to a guest, a Requester or a Requester's key", async () => {
    await signIn(true);
    await program("Desk Watch", { north: "Requester" });
    await person("Rhea", { north: "Requester" });
    const id = await propose("Desk Watch");
    assert.equal(
      (
        await decide("Tess", id, "confirm", {
          seen: {},
          edits: { description: "Guard is loose at the outfeed" },
        })
      ).status,
      200,
    );
    const job = randomUUID();
    await ok(as("Priya"), "POST", `/api/requests/${id}/decision`, {
      kind: "approve",
      work_order_id: job,
      title: "Guard is loose at the outfeed",
      work_type: "corrective",
      urgency: "normal",
    });
    await guest("Gina", job);
    // Off the site, so no list of people to mention holds the name.
    await changeRoles("Tess", null);

    const NAME = "Tess Sample";
    const ids = [id, job, asset.north, bay.north, idOf("Desk Watch")];
    const paths = Object.keys(ROUTE_RULES)
      .filter((route) => route.startsWith("GET /api/"))
      .flatMap((route) => {
        const path = route.slice(4).replace(":siteId", site.north);
        return path.includes(":")
          ? ids.map((one) => path.replace(/:[a-zA-Z]+/g, one))
          : [path];
      })
      .concat(
        ["request", "work_order", "agent_proposal"].flatMap((table) =>
          ids.flatMap((one) => [
            `/api/sites/${site.north}/audit?table=${table}&record=${one}`,
            `/api/comments?table=${table}&record=${one}`,
          ]),
        ),
      );
    const told = async (name: string) => {
      const naming: string[] = [];
      const answered: string[] = [];
      for (const path of paths) {
        const res = await app.request(
          `http://hum.test${path}`,
          {
            headers: callHeaders({
              ...as(name),
              ...NEW_CLIENT,
              [AUDIT_SOURCES_HEADER]: auditSources.join(),
            }),
          },
          ENV,
        );
        if (res.status === 200) answered.push(path);
        if ((await res.text()).includes(NAME)) naming.push(path);
      }
      return { naming, answered };
    };
    for (const [name, reads] of [
      ["Gina", `/api/work-orders/${job}`],
      ["Rhea", `/api/sites/${site.north}/my-requests`],
      ["Desk Watch", `/api/sites/${site.north}/requests/${id}`],
      ["Desk Watch", "/api/agent-proposals/mine"],
    ] as const) {
      const { naming, answered } = await told(name);
      assert.ok(answered.includes(reads), `${name} reads ${reads}`);
      assert.deepEqual(naming, [], name);
    }
    const staff = await told("Priya");
    assert.ok(
      staff.naming.includes(
        `/api/sites/${site.north}/audit?table=request&record=${id}`,
      ),
    );
    assert.ok(staff.naming.includes(`/api/sites/${site.north}/requests`));

    for (const [name, args] of [
      ["get_request", { site_id: site.north, request_id: id }],
      ["list_requests", { site_id: site.north }],
      ["get_work_order", { work_order_id: job }],
      ["list_comments", { record_type: "request", record_id: id }],
      ["list_my_proposals", {}],
    ] as const) {
      const { body } = await tool(as("Desk Watch"), name, args);
      assert.ok(!JSON.stringify(body).includes(NAME), name);
    }
    /** Every row a phone of theirs pulls, except the people themselves. */
    const pulled = async (name: string) => {
      const token = (as(name).authorization ?? "").replace("Bearer ", "");
      const phone = h.httpTransport(token);
      const cursors: Record<string, string> = {};
      const rows: SyncedRow[] = [];
      for (let more = true; more; ) {
        const { pages } = await phone.pull({ cursors });
        more = pages.some((p) => p.more);
        for (const p of pages) {
          cursors[p.site_id] = p.cursor;
          rows.push(...p.rows.filter((row) => row.table !== "person"));
        }
      }
      return rows;
    };
    const naming = async (name: string) =>
      (await pulled(name))
        .filter((row) => JSON.stringify(row).includes(NAME))
        .map((row) => row.table);
    assert.ok((await naming("Priya")).includes("request"));
    assert.deepEqual(await naming("Gina"), []);
    assert.deepEqual(await naming("Rhea"), []);
    assert.ok((await pulled("Gina")).some((row) => row.row.id === job));
    await signIn(false);
  });

  it("gives a key no email, link or token with a request it raised", async () => {
    await program("Plain Bot", { north: "Technician" });
    const proposed = await send("Plain Bot", await WRITES[SEND]("north"));
    await grant("Plain Bot");
    const written = await send("Plain Bot", await WRITES[SEND]("north"));
    const id = textAt(written.body, "written", "record_id");
    const answers = [
      proposed,
      written,
      await call(as("Plain Bot"), "GET", "/api/agent-proposals/mine"),
      await call(
        as("Plain Bot"),
        "GET",
        `/api/sites/${site.north}/requests/${id}`,
      ),
      await tool(as("Plain Bot"), "get_request", {
        site_id: site.north,
        request_id: id,
      }),
    ];
    const keys = (value: unknown): string[] =>
      value !== null && typeof value === "object"
        ? Object.entries(value).flatMap(([key, held]) => [key, ...keys(held)])
        : [];
    for (const { status, body } of answers) {
      assert.ok(status < 300, JSON.stringify(body));
      assert.deepEqual(
        keys(body).filter((key) => /mail|token|link|hash/.test(key)),
        [],
      );
      assert.ok(!/https?:|@example/.test(JSON.stringify(body)));
    }
  });

  /** One write sent again: the first answer, and what it added. */
  const HOW = [
    ["HTTP", send],
    ["MCP", sendTool],
  ] as const;
  for (const [label, how] of HOW)
    it(`answers a repeat over ${label} as it answered first, whatever its grant is by then`, async () => {
      const name = `Repeat ${label}`;
      await program(name, { north: "Technician" });
      const twice = async (between: () => Promise<unknown>) => {
        const [write, id] = [await WRITES[SEND]("north"), randomUUID()];
        const first = await how(name, write, id);
        await between();
        const before = await held();
        return { write, id, first, before };
      };
      const same = async (
        sent: Awaited<ReturnType<typeof twice>>,
        wanted: string,
      ) => {
        assert.equal(got(sent.first), wanted);
        assert.deepEqual(await how(name, sent.write, sent.id), sent.first);
        assert.deepEqual(await held(), sent.before, "nothing more is written");
      };
      await same(await twice(async () => {}), "proposal");
      const waiting = await twice(() => grant(name));
      await same(waiting, "proposal");
      await same(await twice(async () => {}), "written");
      const written = await twice(() => grant(name, SEND, false));
      assert.equal(
        got(await how(name, written.write, written.id)),
        "grant_ended",
      );
      assert.deepEqual(await held(), written.before);
      await grant(name);
      assert.deepEqual(
        await how(name, written.write, written.id),
        written.first,
      );

      const bad = {
        ...(await WRITES[SEND]("north")),
        body: { asset_id: randomUUID(), description: "Hot", reason },
      };
      bad.args = { site_id: site.north, ...bad.body };
      const id = randomUUID();
      const refused = await how(name, bad, id);
      assert.equal(got(refused), "request_place_missing");
      const before = await held();
      assert.deepEqual(await how(name, bad, id), refused);
      assert.deepEqual(await held(), before);

      for (const on of [true, false]) {
        await grant(name, SEND, on);
        const write = await WRITES[SEND]("north");
        const [requests, asked] = [
          await count("request"),
          await count("agent_proposal"),
        ];
        const both = randomUUID();
        const answers = await Promise.all(
          [0, 1, 2].map(() => how(name, write, both)),
        );
        for (const answer of answers) assert.deepEqual(answer, answers[0]);
        assert.equal(await count("request"), requests + (on ? 1 : 0));
        assert.equal(await count("agent_proposal"), asked + (on ? 0 : 1));
      }
    });

  it("refuses an id used for one write when it comes back for another", async () => {
    const name = "Reuse";
    await program(name, { north: "Planner" });
    await program("Reuse two", { north: "Planner" });
    for (const on of [false, true]) {
      for (const action of GRANT_ACTIONS) await grant(name, action, on);
      for (const [, how] of HOW) {
        const used = async (first: Write, second: Write) => {
          const id = randomUUID();
          const answer = got(await how(name, first, id));
          assert.ok(["written", "proposal"].includes(answer), answer);
          const before = await held();
          assert.equal(got(await how(name, second, id)), "request_id_reused");
          assert.deepEqual(await held(), before);
          return id;
        };
        for (const other of [
          "commentOnWorkOrders",
          "moveWorkOrderStatus",
          "recordMeterReading",
        ] as const) {
          await used(await WRITES[other]("north"), await WRITES[SEND]("north"));
          await used(await WRITES[SEND]("north"), await WRITES[other]("north"));
        }
        const first = await WRITES[SEND]("north");
        const id = await used(first, await WRITES[SEND]("north"));
        assert.equal(
          got(await how("Reuse two", first, id)),
          "proposal",
          "another program's ids are its own",
        );
      }
    }
  });
});
