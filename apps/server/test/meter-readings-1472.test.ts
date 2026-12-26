import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type AddAgentRequest,
  AGENT_WRITES_HEADER,
  type AgentKind,
  AUDIT_SOURCES_HEADER,
  agentRowLabel,
  agentWrites,
  auditSources,
  parseAgentOwnProposals,
  parseAgentProposalDetail,
  parseAgentProposalError,
  parseAgentProposalQueue,
  parseAgentWithKey,
  parseAgentWrittenAnswer,
  parseRecordProposals,
  type Role,
} from "@hum/session";
import { createAgentsService } from "../src/agents.ts";
import { createApp } from "../src/app.ts";
import { REVIEW_UNDO_GRACE_MS } from "../src/undo-time.ts";
import {
  callHeaders,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

// Agents and integrations record meter readings (#1472): a proposal a person
// confirms, or saved at once under the reading grant. Undo runs on an
// injected clock. Keys stay in memory and are never printed.

type Headers = Record<string, string>;
// biome-ignore lint/suspicious/noExplicitAny: test answers vary by route
type Answer = any;

const HOUR = 3_600_000;
const ENV = { incoming: { socket: { remoteAddress: "192.0.2.10" } } };
const NEW_CLIENT = { [AGENT_WRITES_HEADER]: agentWrites.join(",") };

describe("meter readings from a key (#1472)", () => {
  let h: SyncHarness;
  let app: ReturnType<typeof createApp>;
  let proposals: ReturnType<typeof services>["agentProposals"];
  let clock = Date.now();
  let ada: Headers;
  let north: string;
  let south: string;
  let bay: string;
  let southBay: string;
  const people = new Map<string, string>();
  const who = new Map<string, Headers>();
  const programs = new Map<string, string>();

  const as = (name: string) => who.get(name) as Headers;
  const why = { reason: "Read from the line controller" };

  async function call(
    headers: Headers,
    method: string,
    path: string,
    body?: unknown,
  ) {
    const res = await app.request(
      `http://hum.test${path}`,
      {
        method,
        headers: callHeaders(headers),
        body: body === undefined ? undefined : JSON.stringify(body),
      },
      ENV,
    );
    const text = await res.text();
    return {
      status: res.status,
      body: (text ? JSON.parse(text) : null) as Answer,
    };
  }

  async function addProgram(
    name: string,
    roles: Role[],
    kind: AgentKind = "agent",
    acts_for_id: string | null = null,
  ) {
    const sites: AddAgentRequest["sites"] = [{ site_id: north, roles }];
    const res = await app.request("http://hum.test/api/agents", {
      method: "POST",
      headers: { "content-type": "application/json", ...ada },
      body: JSON.stringify({
        name,
        kind,
        acts_for_id,
        sites,
        company_role: null,
      }),
    });
    assert.equal(res.status, 201, `adding ${name}`);
    const added = parseAgentWithKey(await res.json());
    programs.set(name, added.agent.id);
    who.set(name, { authorization: `Bearer ${added.key.key}` });
  }

  const grant = (program: string, action: string, on = true) =>
    call(ada, "PUT", `/api/agents/${programs.get(program)}/grants`, {
      site_id: north,
      action,
      on,
    });

  async function tool(name: string, args: object, headers: Headers) {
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
          params: { name, arguments: args },
        }),
      },
      ENV,
    );
    const data = (await res.text())
      .split("\n")
      .find((line) => line.startsWith("data: {"));
    assert.ok(data, `no MCP answer, status ${res.status}`);
    const { result } = JSON.parse(data.slice(6));
    return {
      isError: result.isError as boolean,
      body: JSON.parse(result.content[0].text) as Answer,
    };
  }

  /** An asset at `site` with an hour meter whose last reading, a day ago, was `last`. */
  async function makeMeter(name: string, last = 1000, site = north) {
    const asset = await withActor(h.pool, h.admin, async (tx) =>
      createRecord(tx, "asset", {
        site_id: site,
        location_id: site === north ? bay : southBay,
        name,
      }),
    );
    const made = await call(
      as("Priya"),
      "POST",
      `/api/sites/${site}/assets/${asset.id}/meters`,
      {
        name: "Run hours",
        kind: "hours",
        unit: "hr",
        flag_multiple: 10,
        starting_reading: {
          id: randomUUID(),
          value: last,
          source: "typed",
          recorded_at: at(-24),
        },
      },
    );
    assert.ok(made.status < 300, JSON.stringify(made.body));
    return { asset: asset.id as string, meter: made.body.meter.id as string };
  }

  const at = (hours: number) =>
    new Date(clock + hours * HOUR - 60_000).toISOString();
  const readingsPath = (meter: string, site = north) =>
    `/api/sites/${site}/meters/${meter}/readings`;
  const send = (
    program: string,
    meter: string,
    value: number,
    more: object = {},
  ) =>
    call(as(program), "POST", readingsPath(meter), {
      value,
      recorded_at: at(0),
      ...why,
      ...more,
    });

  async function propose(program: string, meter: string, value: number) {
    const res = await send(program, meter, value);
    assert.equal(res.status, 202, JSON.stringify(res.body));
    return res.body.proposal.id as string;
  }

  async function view(id: string, name = "Tess") {
    const res = await call(
      { ...as(name), ...NEW_CLIENT },
      "GET",
      `/api/agent-proposals/${id}`,
    );
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return parseAgentProposalDetail(res.body).proposal;
  }

  const confirm = async (id: string, body: object = {}, name = "Tess") =>
    call(
      { ...as(name), ...NEW_CLIENT },
      "POST",
      `/api/agent-proposals/${id}/confirm`,
      { seen: (await view(id, name)).seen, ...body },
    );

  const pastUndo = async () => {
    clock += REVIEW_UNDO_GRACE_MS + 1;
    return proposals.finalizeDue();
  };

  const rows = async (meter: string) =>
    (
      await h.pool.query(
        `SELECT id, value::float8 AS value, source, flag, held, work_order_id, created_by
         FROM meter_reading WHERE meter_id = $1 ORDER BY recorded_at, sync_seq`,
        [meter],
      )
    ).rows;

  async function history(meter: string, headers: Headers = NEW_CLIENT) {
    const res = await call(
      { ...as("Tess"), ...headers },
      "GET",
      `/api/sites/${north}/meters/${meter}`,
    );
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body;
  }

  const events = async (meter: string) =>
    (
      await h.pool.query(
        `SELECT e.kind, e.payload, r.value::float8 AS value FROM hum_event e
         JOIN meter_reading r ON r.id = e.record_id
         WHERE r.meter_id = $1 AND e.record_table = 'meter_reading'
         ORDER BY r.recorded_at, e.kind`,
        [meter],
      )
    ).rows;

  before(async () => {
    const now = () => clock;
    h = await startSyncHarness({ now });
    const svc = services(h.appPool, undefined, undefined, now);
    proposals = svc.agentProposals;
    const { relay: _, ...rest } = svc;
    app = createApp({
      checkDatabase: async () => ({ version: "test" }),
      services: {
        ...rest,
        agents: createAgentsService({
          pool: h.appPool,
          callsPerMinute: 10_000,
        }),
      },
    });
    ada = h.bearer((await h.signIn(h.admin)).token);
    north = (await h.createSite("North Works", [])).id;
    south = (await h.createSite("South Works", [])).id;
    const staff: [string, Role[]][] = [
      ["Tess", ["Technician"]],
      ["Marco", ["Technician"]],
      ["Priya", ["Planner", "Admin"]],
      ["Vic", ["Viewer"]],
    ];
    for (const [name, roles] of staff) {
      const person = await h.person(`${name} Sample`);
      people.set(name, person);
      who.set(name, h.bearer((await h.signIn(person)).token));
      await withActor(h.pool, h.admin, async (tx) => {
        await createRecord(tx, "site_member", {
          site_id: north,
          person_id: person,
          roles,
        });
        if (name === "Priya")
          await createRecord(tx, "site_member", {
            site_id: south,
            person_id: person,
            roles,
          });
      });
    }
    await withActor(h.pool, h.admin, async (tx) => {
      const place = (site_id: string) =>
        createRecord(tx, "location", { site_id, name: "Bay 2" });
      bay = (await place(north)).id;
      southBay = (await place(south)).id;
    });
    await addProgram("Round Bot", ["Technician"]);
    await addProgram("Line Gateway", ["Technician"], "integration");
    await addProgram("Report Bot", ["Viewer"]);
  });
  after(() => h?.close());

  it("keeps a reading waiting, then saves it as the program's once a person's Undo closes", async () => {
    const { asset, meter } = await makeMeter("Filler F-12");
    const id = await propose("Line Gateway", meter, 1010);
    assert.equal((await rows(meter)).length, 1, "nothing is saved yet");

    const seen = await view(id);
    assert.equal(seen.kind, "meter_reading");
    assert.equal(seen.may_decide, true);
    assert.equal(seen.reading?.meter.name, "Run hours");
    assert.equal(seen.reading?.last?.value, 1000);
    assert.equal((await view(id, "Vic")).may_decide, false);

    const queue = await call(
      { ...as("Tess"), ...NEW_CLIENT },
      "GET",
      `/api/sites/${north}/agent-proposals`,
    );
    const row = parseAgentProposalQueue(queue.body).proposals.find(
      (r) => r.id === id,
    );
    assert.equal(row?.meter_name, "Run hours");
    const onAsset = await call(
      { ...as("Tess"), ...NEW_CLIENT },
      "GET",
      `/api/assets/${asset}/agent-proposals`,
    );
    assert.deepEqual(
      parseRecordProposals(onAsset.body).proposals.map((p) => p.id),
      [id],
    );

    const done = await confirm(id);
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal((await rows(meter)).length, 1, "not before its Undo closes");
    assert.equal(await pastUndo(), 1);
    const saved = (await rows(meter)).at(-1);
    assert.deepEqual(saved, {
      id,
      value: 1010,
      source: "api",
      flag: null,
      held: false,
      work_order_id: null,
      created_by: programs.get("Line Gateway"),
    });

    const shown = (await history(meter)).readings.find(
      (r: Answer) => r.id === id,
    );
    assert.equal(shown.source, "api");
    assert.deepEqual(shown.program, {
      id: programs.get("Line Gateway"),
      name: "Line Gateway",
      kind: "integration",
      accepted: { by_name: "Tess Sample", edited: false },
    });

    const trail = await call(
      { ...as("Priya"), [AUDIT_SOURCES_HEADER]: auditSources.join(",") },
      "GET",
      `/api/sites/${north}/audit?table=asset&record=${asset}`,
    );
    const entry = trail.body.entries.find(
      (e: Answer) =>
        e.action === "Meter reading recorded" && e.source === "Integration",
    );
    assert.ok(
      entry,
      JSON.stringify(trail.body.entries.map((e: Answer) => e.action)),
    );
    assert.equal(entry.actorName, "Line Gateway", JSON.stringify(entry));
    assert.equal(entry.underGrant, undefined, "a person confirmed it");
    assert.ok(
      entry.fields.some(
        (f: Answer) => f.name === "Confirmed by" && f.after === "Tess Sample",
      ),
      JSON.stringify(entry.fields),
    );
    const decided = trail.body.entries.find((e: Answer) =>
      e.action.startsWith("Integration proposal confirmed"),
    );
    assert.equal(decided.actorName, "Tess Sample");

    const own = parseAgentOwnProposals(
      (await call(as("Line Gateway"), "GET", "/api/agent-proposals/mine")).body,
    ).proposals.find((p) => p.id === id);
    assert.equal(own?.state, "confirmed");
  });

  it("saves nothing when the confirm is undone", async () => {
    const { meter } = await makeMeter("Filler F-13");
    const id = await propose("Round Bot", meter, 1010);
    assert.equal((await confirm(id)).status, 200);
    const undone = await call(
      { ...as("Tess"), ...NEW_CLIENT },
      "POST",
      `/api/agent-proposals/${id}/undo`,
    );
    assert.equal(undone.status, 200, JSON.stringify(undone.body));
    await pastUndo();
    assert.equal((await rows(meter)).length, 1);
    assert.equal((await view(id)).state, "waiting");
  });

  it("keeps an edited reading the program's, and says who edited it", async () => {
    const { meter } = await makeMeter("Filler F-14");
    const id = await propose("Round Bot", meter, 1010);
    const done = await confirm(id, { edits: { value: 1008 } });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    await pastUndo();
    const saved = (await rows(meter)).at(-1);
    assert.equal(saved.value, 1008);
    assert.equal(saved.created_by, programs.get("Round Bot"));
    const shown = (await history(meter)).readings.find(
      (r: Answer) => r.id === id,
    );
    assert.deepEqual(shown.program.accepted, {
      by_name: "Tess Sample",
      edited: true,
    });
    const other = await propose("Round Bot", meter, 1012);
    for (const edits of [{ recorded_at: at(-1) }, { meter_id: meter }])
      assert.ok(
        (await confirm(other, { edits })).status >= 400,
        "only the value can be edited",
      );
  });

  it("records at once only under its own grant, and no older grant covers it", async () => {
    const { asset, meter } = await makeMeter("Filler F-15");
    await addProgram("Planner Bot", ["Technician", "Planner"]);
    assert.equal((await grant("Planner Bot", "editWorkOrders")).status, 200);
    assert.equal((await grant("Planner Bot", "planWorkOrders")).status, 200);
    await propose("Planner Bot", meter, 1001);
    assert.equal((await rows(meter)).length, 1);

    assert.equal(
      (await grant("Planner Bot", "recordMeterReading")).status,
      200,
    );
    const res = await send("Planner Bot", meter, 1010);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const { written } = parseAgentWrittenAnswer(res.body);
    assert.equal(written.record_id, asset);
    assert.deepEqual(written.under_grants, ["recordMeterReading"]);
    assert.equal(written.reading?.flag, null);
    const shown = (await history(meter)).readings.find(
      (r: Answer) => r.id === written.reading?.id,
    );
    assert.equal(shown.program.name, "Planner Bot");
    assert.equal(shown.program.accepted, null);
    const trail = await call(
      as("Priya"),
      "GET",
      `/api/sites/${north}/audit?table=asset&record=${asset}&activity=Readings`,
    );
    const entry = trail.body.entries.find(
      (e: Answer) => e.underGrant?.length > 0,
    );
    assert.equal(entry.actorName, "Planner Bot");
    assert.deepEqual(entry.underGrant, [agentRowLabel("recordMeterReading")]);

    assert.equal(
      (await grant("Planner Bot", "recordMeterReading", false)).status,
      200,
    );
    await propose("Planner Bot", meter, 1011);
  });

  it("flags a direct reading as a person's is flagged, and only a person settles it", async () => {
    const { meter } = await makeMeter("Filler F-16");
    await addProgram("Fast Bot", ["Technician", "Planner"], "integration");
    await grant("Fast Bot", "recordMeterReading");
    const res = await send("Fast Bot", meter, 1054);
    assert.equal(res.body.written.reading.flag, "hours_per_day");
    assert.equal((await history(meter)).last_confirmed?.value, 1000);
    for (const kind of ["confirm", "void", "rollover"]) {
      const refused = await call(
        as("Fast Bot"),
        "POST",
        `/api/sites/${north}/meters/${meter}/decisions`,
        { id: randomUUID(), kind, reading_id: res.body.written.reading.id },
      );
      assert.equal(refused.status, 403, JSON.stringify(refused.body));
    }
  });

  it("keeps the flag when a person confirms a proposal that looks wrong", async () => {
    const { meter } = await makeMeter("Filler F-17");
    const id = await propose("Round Bot", meter, 1054);
    assert.equal((await confirm(id)).status, 200);
    await pastUndo();
    assert.equal((await rows(meter)).at(-1).flag, "hours_per_day");
    assert.equal((await history(meter)).last_confirmed?.value, 1000);
  });

  it("refuses a confirm made before a newer reading, and sends one back when the flag changed inside its Undo", async () => {
    const { meter } = await makeMeter("Filler F-18");
    const id = await propose("Round Bot", meter, 1010);
    const stale = (await view(id)).seen;
    const typed = (value: number) =>
      call(as("Marco"), "POST", readingsPath(meter), {
        id: randomUUID(),
        value,
        source: "typed",
        recorded_at: at(-1),
      });
    assert.ok((await typed(1005)).status < 300);
    const refused = await call(
      { ...as("Tess"), ...NEW_CLIENT },
      "POST",
      `/api/agent-proposals/${id}/confirm`,
      { seen: stale },
    );
    assert.equal(refused.status, 409);
    const error = parseAgentProposalError(refused.body);
    assert.equal(error?.error, "proposal_changed");
    const drifted = await view(id);
    assert.equal(drifted.reading?.last?.value, 1005);
    assert.equal(drifted.reading?.changed, true);

    assert.equal((await confirm(id)).status, 200);
    assert.ok((await typed(1012)).status < 300);
    await pastUndo();
    const back = await view(id);
    assert.equal(back.state, "waiting");
    assert.equal(back.returned_as, "flag_changed");
    assert.equal(
      (await rows(meter)).some((r) => r.id === id),
      false,
    );
    assert.equal((await confirm(id)).status, 200);
    await pastUndo();
    assert.equal((await rows(meter)).find((r) => r.id === id)?.flag, "lower");
  });

  it("sends the reading back when the person lost the role inside the Undo", async () => {
    const { meter } = await makeMeter("Filler F-19");
    const id = await propose("Round Bot", meter, 1010);
    assert.equal((await confirm(id, {}, "Marco")).status, 200);
    const roles = (list: Role[]) =>
      withActor(h.pool, h.admin, async (tx) => {
        const { rows } = await tx.client.query(
          "SELECT id FROM site_member WHERE person_id = $1 AND site_id = $2",
          [people.get("Marco"), north],
        );
        await updateRecord(tx, "site_member", rows[0].id, { roles: list });
      });
    await roles(["Viewer"]);
    await pastUndo();
    assert.equal((await rows(meter)).length, 1);
    assert.equal((await view(id)).returned_as, "role_refused");
    await roles(["Technician"]);
  });

  it("closes a waiting reading when its asset is retired, and refuses a new one", async () => {
    const { asset, meter } = await makeMeter("Filler F-20");
    const id = await propose("Round Bot", meter, 1010);
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "asset", asset, { state: "retired" }),
    );
    const refused = await confirm(id);
    assert.equal(refused.status, 409);
    assert.equal(refused.body.error, "asset_retired");
    assert.equal((await view(id)).closed_as, "retired");
    assert.equal(
      (await send("Round Bot", meter, 1011)).body.error,
      "asset_retired",
    );
    assert.equal((await rows(meter)).length, 1);
  });

  it("holds a program to its role, its site and the fields a reading has", async () => {
    const { meter } = await makeMeter("Filler F-21");
    const away = await makeMeter("Pump P-4", 1000, south);
    assert.equal((await send("Report Bot", meter, 1010)).status, 403);
    const other = await call(
      as("Round Bot"),
      "POST",
      readingsPath(away.meter, south),
      { value: 1010, recorded_at: at(0), ...why },
    );
    assert.equal(other.status, 403, JSON.stringify(other.body));
    assert.equal(
      (
        await call(as("Round Bot"), "POST", readingsPath(away.meter), {
          value: 1010,
          recorded_at: at(0),
          ...why,
        })
      ).status,
      404,
    );
    for (const extra of [
      { source: "typed" },
      { created_by: people.get("Tess") },
      { id: randomUUID() },
      { held: true },
      { work_order_id: randomUUID() },
      { value: "1010" },
      { recorded_at: "yesterday" },
    ]) {
      const bad = await send("Round Bot", meter, 1010, extra);
      assert.equal(bad.status, 400, JSON.stringify(extra));
      assert.equal(bad.body.error, "meter_input_invalid");
    }
    const noReason = await call(as("Round Bot"), "POST", readingsPath(meter), {
      value: 1010,
      recorded_at: at(0),
    });
    assert.equal(noReason.status, 400);
    assert.equal((await rows(meter)).length, 1);
  });

  it("leaves every decision about a reading, a meter and a proposal to a person", async () => {
    const { asset, meter } = await makeMeter("Filler F-24");
    await grant("Round Bot", "recordMeterReading");
    assert.equal((await send("Round Bot", meter, 1054)).status, 200);
    await grant("Round Bot", "recordMeterReading", false);
    const id = await propose("Round Bot", meter, 1010);
    const before = await rows(meter);
    const flagged = before.find((r) => r.value === 1054);
    const meters = `/api/sites/${north}/meters/${meter}`;
    for (const [path, body, error] of [
      [`${meters}/decisions`, { kind: "confirm", reading_id: flagged?.id }],
      [`${meters}/decisions`, { kind: "void", reading_id: flagged?.id }],
      [`${meters}/decisions`, { kind: "rollover" }],
      [
        `/api/sites/${north}/assets/${asset}/meters/readings`,
        { readings: [{ meter_id: meter, value: 1011 }] },
      ],
      [`/api/agent-proposals/${id}/confirm`, { seen: null }, "person_only"],
      [`/api/agent-proposals/${id}/reject`, { reason: "No" }, "person_only"],
      [`/api/agent-proposals/${id}/undo`, {}, "person_only"],
    ] as [string, object, string?][]) {
      const res = await call(as("Round Bot"), "POST", path, body);
      assert.equal(res.status, 403, `${path}: ${JSON.stringify(res.body)}`);
      if (error) assert.equal(res.body.error, error);
    }
    assert.deepEqual(await rows(meter), before);
    assert.equal((await view(id)).state, "waiting");
  });

  it("saves one reading when a person's Confirm is sent again", async () => {
    const { meter } = await makeMeter("Filler F-25");
    const id = await propose("Round Bot", meter, 1010);
    const { seen } = await view(id);
    const press = () =>
      call(
        { ...as("Tess"), ...NEW_CLIENT },
        "POST",
        `/api/agent-proposals/${id}/confirm`,
        { seen },
      );
    assert.equal((await press()).status, 200);
    const again = await press();
    assert.equal(again.status, 409, JSON.stringify(again.body));
    assert.equal(again.body.error, "already_decided");
    await pastUndo();
    await pastUndo();
    assert.deepEqual(
      (await rows(meter)).map((r) => r.value),
      [1000, 1010],
    );
  });

  it("stops a read-only or revoked program, while its waiting reading can still be confirmed", async () => {
    await addProgram("Night Bot", ["Technician"]);
    await grant("Night Bot", "recordMeterReading");
    const { meter } = await makeMeter("Filler F-22");
    await grant("Night Bot", "recordMeterReading", false);
    const id = await propose("Night Bot", meter, 1010);
    await grant("Night Bot", "recordMeterReading");
    const agentPath = `/api/agents/${programs.get("Night Bot")}`;
    const readOnly = await call(ada, "PUT", `${agentPath}/read-only`, {
      on: true,
    });
    assert.equal(readOnly.status, 200, JSON.stringify(readOnly.body));
    assert.equal((await send("Night Bot", meter, 1011)).status, 403);
    const detail = await call(ada, "GET", agentPath);
    const key = detail.body.keys.find((k: Answer) => !k.revoked_at);
    assert.ok(
      (await call(ada, "POST", `${agentPath}/keys/${key.id}/revoke`)).status <
        300,
    );
    assert.equal((await send("Night Bot", meter, 1011)).status, 401);
    assert.equal((await confirm(id)).status, 200);
    await pastUndo();
    assert.deepEqual(
      (await rows(meter)).map((r) => r.value),
      [1000, 1010],
    );
  });

  it("records one reading and one event chain for a repeat, over the API and MCP", async () => {
    await addProgram("Repeat Bot", ["Technician"], "integration");
    await grant("Repeat Bot", "recordMeterReading");
    const { meter } = await makeMeter("Filler F-23");
    const body = { value: 1010, recorded_at: at(0), ...why };
    const repeat = {
      ...as("Repeat Bot"),
      "x-hum-request-id": randomUUID(),
    };
    const first = await call(repeat, "POST", readingsPath(meter), body);
    const once = await events(meter);
    const again = await call(repeat, "POST", readingsPath(meter), body);
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.deepEqual(again.body, first.body);
    assert.equal((await rows(meter)).length, 2);
    assert.deepEqual(await events(meter), once);

    const args = {
      call_id: randomUUID(),
      site_id: north,
      meter_id: meter,
      value: 1011,
      recorded_at: at(0),
      ...why,
    };
    const run = () => tool("propose_meter_reading", args, as("Repeat Bot"));
    const [a, b] = [await run(), await run()];
    assert.equal(a.isError, false, JSON.stringify(a.body));
    assert.deepEqual(b.body, a.body);
    assert.equal((await rows(meter)).length, 3);

    await grant("Repeat Bot", "recordMeterReading", false);
    const waits = { ...args, call_id: randomUUID(), value: 1012 };
    const kept = [
      await tool("propose_meter_reading", waits, as("Repeat Bot")),
      await tool("propose_meter_reading", waits, as("Repeat Bot")),
    ];
    assert.equal(kept[0]?.body.proposal.id, kept[1]?.body.proposal.id);
    const { rows: held } = await h.pool.query(
      "SELECT count(*)::int AS n FROM agent_proposal WHERE meter_id = $1",
      [meter],
    );
    assert.equal(held[0].n, 1);
  });

  it("produces the events a person's reading does, plain and flagged", async () => {
    await addProgram("Event Bot", ["Technician"]);
    await grant("Event Bot", "recordMeterReading");
    for (const value of [1010, 1054]) {
      const typed = await makeMeter(`Typed ${value}`);
      const sent = await makeMeter(`Sent ${value}`);
      const mine = await call(as("Tess"), "POST", readingsPath(typed.meter), {
        id: randomUUID(),
        value,
        source: "typed",
        recorded_at: at(0),
      });
      assert.ok(mine.status < 300, JSON.stringify(mine.body));
      assert.equal((await send("Event Bot", sent.meter, value)).status, 200);
      const confirmed = await makeMeter(`Confirmed ${value}`);
      const id = await propose("Round Bot", confirmed.meter, value);
      await confirm(id);
      await pastUndo();
      const expected = await events(typed.meter);
      assert.ok(expected.length > 0);
      assert.deepEqual(await events(sent.meter), expected);
      assert.deepEqual(await events(confirmed.meter), expected);
    }
  });

  it("makes a meter PM's work order as a person's reading does, and a flagged reading makes none", async () => {
    await addProgram("Pm Bot", ["Technician"], "integration");
    await grant("Pm Bot", "recordMeterReading");
    const orders = async (kind: string, value: number) => {
      const { asset, meter } = await makeMeter(`Compressor ${kind} ${value}`);
      const pm = await call(as("Priya"), "POST", `/api/sites/${north}/pms`, {
        asset_id: asset,
        title: "Change compressor oil",
        mode: "fixed",
        meter_id: meter,
        meter_interval: 15,
        start_reading: 1000,
      });
      assert.equal(pm.status, 201, JSON.stringify(pm.body));
      if (kind === "typed")
        await call(as("Tess"), "POST", readingsPath(meter), {
          id: randomUUID(),
          value,
          source: "typed",
          recorded_at: at(0),
        });
      else if (kind === "direct") await send("Pm Bot", meter, value);
      else {
        await confirm(await propose("Round Bot", meter, value));
        await pastUndo();
      }
      const { rows } = await h.pool.query(
        `SELECT status, pm_cycle_index, pm_due_reading::float8 AS due
         FROM work_order WHERE pm_id = $1 ORDER BY pm_cycle_index`,
        [pm.body.pm.id],
      );
      const raised = await h.pool.query(
        `SELECT e.kind, e.actor, e.source FROM hum_event e
         JOIN work_order w ON w.id = e.record_id
         WHERE w.pm_id = $1 ORDER BY e.kind`,
        [pm.body.pm.id],
      );
      return { orders: rows, events: raised.rows };
    };
    for (const [value, made] of [
      [1016, 1],
      [1054, 0],
    ] as const) {
      const typed = await orders("typed", value);
      assert.equal(typed.orders.length, made);
      assert.equal(
        typed.events.filter((e) => e.kind === "work_order_created").length,
        made,
      );
      assert.deepEqual(await orders("direct", value), typed);
      assert.deepEqual(await orders("confirmed", value), typed);
    }
  });

  it("counts an earlier reading, a void and a rollover as it would a person's", async () => {
    await addProgram("Gauge Bot", ["Technician"], "integration");
    await grant("Gauge Bot", "recordMeterReading");
    const settle = async (kind: "typed" | "direct") => {
      const { meter } = await makeMeter(`Mixer ${kind}`);
      const record = async (value: number, hours: number) => {
        const res =
          kind === "direct"
            ? await send("Gauge Bot", meter, value, { recorded_at: at(hours) })
            : await call(as("Tess"), "POST", readingsPath(meter), {
                id: randomUUID(),
                value,
                source: "typed",
                recorded_at: at(hours),
              });
        assert.equal(res.status, 200, JSON.stringify(res.body));
      };
      const decide = async (body: object) => {
        const res = await call(
          as("Priya"),
          "POST",
          `/api/sites/${north}/meters/${meter}/decisions`,
          { id: randomUUID(), ...body },
        );
        assert.equal(res.status, 200, JSON.stringify(res.body));
      };
      const seen: unknown[] = [];
      const look = async () => {
        const h = await history(meter);
        seen.push({
          last: h.last_confirmed?.value,
          average: h.average_per_day,
          readings: h.readings.map((r: Answer) => [r.value, r.status, r.flag]),
          confirmed: h.confirmed.map((p: Answer) => [p.value, p.adjustment]),
        });
      };
      await record(1010, 0);
      await record(1004, -12);
      await look();
      const latest = (await rows(meter)).at(-1).id;
      await decide({ kind: "void", reading_id: latest, reason: "Misread" });
      await look();
      await decide({
        kind: "rollover",
        old_final: 1005,
        new_start: 0,
        effective_at: at(-6),
      });
      await record(3, -1);
      await look();
      return seen;
    };
    const typed = await settle("typed");
    assert.deepEqual(await settle("direct"), typed);
    assert.deepEqual(
      typed.map((s) => (s as Answer).last),
      [1010, 1004, 3],
    );
  });

  it("stops a program whose person's access ended", async () => {
    const lena = await h.person("Lena Sample");
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: north,
        person_id: lena,
        roles: ["Technician"],
      }),
    );
    await addProgram("Lena Bot", ["Technician"], "agent", lena);
    await grant("Lena Bot", "recordMeterReading");
    const { meter } = await makeMeter("Filler F-31");
    assert.equal((await send("Lena Bot", meter, 1005)).status, 200);
    const ended = await call(ada, "POST", `/api/people/${lena}/end-access`, {});
    assert.ok(ended.status < 300, JSON.stringify(ended.body));
    assert.equal((await send("Lena Bot", meter, 1006)).status, 401);
    assert.deepEqual(
      (await rows(meter)).map((r) => r.value),
      [1000, 1005],
    );
  });

  it("keeps the new kind, grant and source from a client that hasn't said it reads them", async () => {
    const { asset, meter } = await makeMeter("Filler F-24");
    const id = await propose("Round Bot", meter, 1010);
    const get = (path: string, headers: Headers = {}, name = "Tess") =>
      call({ ...as(name), ...headers }, "GET", path);
    const queue = `/api/sites/${north}/agent-proposals`;
    const ids = (body: Answer) => body.proposals.map((p: Answer) => p.id);
    assert.equal((await get(queue)).status, 403, "as before #1472");
    assert.ok(!ids((await get(queue, {}, "Priya")).body).includes(id));
    assert.ok(ids((await get(queue, NEW_CLIENT)).body).includes(id));
    assert.equal((await get(`/api/agent-proposals/${id}`)).status, 404);
    assert.deepEqual(
      (await get(`/api/assets/${asset}/agent-proposals`)).body.proposals,
      [],
    );
    const count = async (headers: Headers) =>
      JSON.stringify(
        (await get(`/api/notifications/waiting?site=${north}`, headers)).body,
      );
    assert.notEqual(await count({}), await count(NEW_CLIENT));

    await grant("Round Bot", "recordMeterReading");
    const agent = `/api/agents/${programs.get("Round Bot")}`;
    const old = await call(ada, "GET", agent);
    const now = await call({ ...ada, ...NEW_CLIENT }, "GET", agent);
    assert.ok(!JSON.stringify(old.body).includes("recordMeterReading"));
    assert.ok(JSON.stringify(now.body).includes("recordMeterReading"));
    const direct = await send("Round Bot", meter, 1011);
    await grant("Round Bot", "recordMeterReading", false);
    const readings = (await history(meter, {})).readings;
    assert.equal(
      readings.find((r: Answer) => r.id === direct.body.written.reading.id)
        .source,
      "sensor",
      "an old client still gets the reading",
    );

    const phone = await h.device(people.get("Tess") as string, "tess-phone");
    await phone.engine.syncUntilDrained();
    const synced = phone.store
      .records("meter_reading")
      .find((r) => r.id === direct.body.written.reading.id);
    assert.equal(
      synced?.data.source,
      "sensor",
      "a phone drops one it can't read",
    );
    assert.equal(synced?.data.stored_source, "api");
    assert.equal(synced?.data.program_name, "Round Bot");
  });

  it("records one reading each when a confirm closes beside a direct write", async () => {
    await addProgram("Race Bot", ["Technician"]);
    await grant("Race Bot", "recordMeterReading");
    const { meter } = await makeMeter("Filler F-25");
    const id = await propose("Round Bot", meter, 1010);
    assert.equal((await confirm(id)).status, 200);
    clock += REVIEW_UNDO_GRACE_MS + 1;
    const [, , direct] = await Promise.all([
      proposals.finalizeDue(),
      proposals.finalizeDue(),
      send("Race Bot", meter, 1011),
    ]);
    assert.equal(direct.status, 200, JSON.stringify(direct.body));
    await proposals.finalizeDue();
    assert.deepEqual(
      (await rows(meter)).map((r) => r.value).sort(),
      [1000, 1010, 1011],
    );
  });
});
