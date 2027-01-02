import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type AddAgentRequest,
  AGENT_WRITES_HEADER,
  type AgentKind,
  AUDIT_SOURCES_HEADER,
  agentWrites,
  auditSources,
  parseAgentDetail,
  parseAgentProposalAnswer,
  parseAgentProposalDetail,
  parseAgentProposalQueue,
  parseAgentProposalView,
  parseAgentWithKey,
  parseAgentWrittenAnswer,
  parseRecordProposals,
  type Role,
} from "@hum/session";
import { createAgentProposalsService } from "../src/agent-proposals.ts";
import { createAgentsService } from "../src/agents.ts";
import { createApp } from "../src/app.ts";
import { REVIEW_UNDO_GRACE_MS } from "../src/undo-time.ts";
import {
  callHeaders,
  closeOutRuleAt,
  noCloseOutRequired,
  readyToSchedule,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

type Headers = Record<string, string>;

function record(value: unknown): Record<string, unknown> {
  assert.ok(value && typeof value === "object" && !Array.isArray(value));
  return value as Record<string, unknown>;
}

function rows(value: unknown) {
  assert.ok(Array.isArray(value));
  return value.map(record);
}

function textField(value: unknown) {
  assert.ok(typeof value === "string");
  return value;
}

const ENV = { incoming: { socket: { remoteAddress: "192.0.2.10" } } };
const NEW_CLIENT = { [AGENT_WRITES_HEADER]: agentWrites.join(",") };

describe("work order status from a key (#1474)", () => {
  let h: SyncHarness;
  let app: ReturnType<typeof createApp>;
  let proposals: ReturnType<typeof services>["agentProposals"];
  let clock = Date.now();
  let ada: Headers;
  let north: string;
  let south: string;
  let review = false;
  let bay: string;
  let southBay: string;
  const people = new Map<string, string>();
  const who = new Map<string, Headers>();
  const programs = new Map<string, string>();

  const as = (name: string) => who.get(name) as Headers;
  const why = { reason: "Shift handover" };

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
      body: text ? record(JSON.parse(text)) : null,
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

  async function tool(
    name: string,
    args: object,
    headers: Headers,
    expectError = false,
  ) {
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
    const result = record(record(JSON.parse(data.slice(6))).result);
    assert.equal(
      Boolean(result.isError),
      expectError,
      JSON.stringify(result.content),
    );
    const [content] = rows(result.content);
    assert.ok(content);
    assert.equal(content.type, "text");
    return { body: JSON.parse(textField(content.text)) as unknown };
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

  before(async () => {
    const now = () => clock;
    h = await startSyncHarness({ now });
    const svc = services(h.appPool, undefined, undefined, now);
    proposals = createAgentProposalsService({
      pool: h.appPool,
      now,
      reviewOutsideWrites: (siteId) => review && siteId === north,
    });
    const { relay: _, ...rest } = svc;
    app = createApp({
      checkDatabase: async () => ({ version: "test" }),
      services: {
        ...rest,
        agentProposals: proposals,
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
      ["Priya", ["Planner", "Admin"]],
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
    await addProgram("Shift Log", ["Planner", "Supervisor"], "integration");
    await addProgram("Watch", ["Planner"]);
    await addProgram("Crew", ["Technician"]);
    await addProgram("Look", ["Viewer"]);
  });
  after(() => h?.close());
  const order = async (site = north, urgency = "normal") => {
    const made = await call(
      as("Priya"),
      "POST",
      `/api/sites/${site}/work-orders`,
      {
        asset_id: null,
        location_id: site === north ? bay : southBay,
        title: "Check the guard",
        work_type: "corrective",
        sub_type_id: null,
        description: null,
        estimated_hours: 2,
        urgency,
      },
    );
    assert.equal(made.status, 201, JSON.stringify(made.body));
    return textField(record(made.body?.work_order).id);
  };
  const move = (
    id: string,
    kind: string,
    from: string,
    by = "Shift Log",
    more: object = {},
  ) =>
    call(as(by), "POST", `/api/work-orders/${id}/${kind}`, {
      from,
      ...why,
      ...more,
    });
  const status = async (id: string) =>
    (await h.pool.query("SELECT status FROM work_order WHERE id=$1", [id]))
      .rows[0].status;
  const audit = async (id: string) =>
    (
      await h.pool.query(
        "SELECT source,actor_name,grant_actions FROM audit_entry WHERE table_name='work_order' AND record_id=$1 AND before_value->>'status' IS DISTINCT FROM after_value->>'status' AND before_value IS NOT NULL ORDER BY id",
        [id],
      )
    ).rows;
  const statusEvents = async (id: string) =>
    (
      await h.pool.query(
        `SELECT actor, source, actor_role, changes->0->'fields'->'status' AS status
       FROM hum_event WHERE record_id=$1 AND kind='work_order_status_moved'
       ORDER BY (changes->0->>'audit_entry_id')::bigint`,
        [id],
      )
    ).rows;
  const activity = async (id: string) => {
    const res = await call(
      { ...as("Priya"), [AUDIT_SOURCES_HEADER]: auditSources.join(",") },
      "GET",
      `/api/sites/${north}/audit?record=${id}&table=work_order`,
    );
    assert.equal(res.status, 200);
    return rows(res.body?.entries).filter(
      (e) => e.table === "work_order" && e.recordId === id,
    );
  };
  const grantMove = "moveWorkOrderStatus";
  it("filters readings, comments and moves independently in the same queue", async () => {
    const name = "Day Shift";
    await addProgram(name, ["Planner", "Technician"]);
    const id = await order();
    const pump = await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "asset", {
        site_id: north,
        location_id: bay,
        name: "Pump 7",
      }),
    );
    const made = await call(
      ada,
      "POST",
      `/api/sites/${north}/assets/${pump.id}/meters`,
      { name: "Run hours", kind: "hours", unit: "hr", flag_multiple: 2 },
    );
    const meter = textField(record(made.body?.meter).id);
    const answers = [
      await call(
        as(name),
        "POST",
        `/api/sites/${north}/meters/${meter}/readings`,
        { value: 12, recorded_at: new Date(clock).toISOString(), ...why },
      ),
      await call(as(name), "POST", `/api/work-orders/${id}/comments`, {
        body: "Pump inspected",
        mentions: [],
        ...why,
      }),
      await move(id, "plan", "to_plan", name),
    ];
    const ids = answers.map((answer) => {
      assert.equal(answer.status, 202, JSON.stringify(answer.body));
      return parseAgentProposalAnswer(answer.body).proposal.id;
    });
    const actions = ["recordMeterReading", "commentOnWorkOrders", grantMove];
    for (const action of actions)
      assert.equal((await grant(name, action)).status, 200);
    for (const [reads, expected] of [
      ["", [false, false, false]],
      ["meter_reading", [true, false, false]],
      ["meter_reading,comment,comment_edit", [true, true, false]],
      ["meter_reading,status_move", [true, false, true]],
      [agentWrites.join(","), [true, true, true]],
    ] as const) {
      const get = async (headers: Headers, path: string) => {
        const res = await call(
          { ...headers, [AGENT_WRITES_HEADER]: reads },
          "GET",
          path,
        );
        assert.equal(res.status, 200);
        return JSON.stringify(res.body);
      };
      const queue = await get(
        as("Priya"),
        `/api/sites/${north}/agent-proposals`,
      );
      const page = await get(ada, `/api/agents/${programs.get(name)}`);
      assert.deepEqual(
        ids.map((p) => queue.includes(p)),
        expected,
        reads,
      );
      assert.deepEqual(
        actions.map((action) => page.includes(action)),
        expected,
        reads,
      );
    }
  });

  it("keeps planning separate, waits through Undo and records a person confirming once", async () => {
    const id = await order();
    await grant("Watch", "planWorkOrders");
    const sent = await move(id, "plan", "to_plan", "Watch");
    assert.equal(sent.status, 202, JSON.stringify(sent.body));
    const p = parseAgentProposalAnswer(sent.body).proposal.id;
    assert.equal((await view(p, "Tess")).may_decide, false);
    assert.equal((await confirm(p)).status, 403);
    assert.equal((await confirm(p, {}, "Priya")).status, 200);
    assert.equal(await status(id), "approved");
    assert.equal(
      (
        await call(
          { ...as("Priya"), ...NEW_CLIENT },
          "POST",
          `/api/agent-proposals/${p}/undo`,
        )
      ).status,
      200,
    );
    await pastUndo();
    assert.equal(await status(id), "approved");
    assert.equal((await confirm(p, {}, "Priya")).status, 200);
    clock += 9999;
    await proposals.finalizeDue();
    assert.equal((await audit(id)).length, 0);
    assert.deepEqual(await statusEvents(id), []);
    clock += 2000;
    await Promise.all([proposals.finalizeDue(), proposals.finalizeDue()]);
    assert.equal(await status(id), "planned");
    assert.deepEqual(
      (await audit(id)).map((r) => r.actor_name),
      ["Priya Sample"],
    );
    assert.deepEqual(await statusEvents(id), [
      {
        actor: people.get("Priya"),
        source: "person",
        actor_role: "Planner",
        status: { before: "approved", after: "planned" },
      },
    ]);
    const entry = (await activity(id)).find((e) => e.proposedBy === "Watch");
    assert.equal(entry?.actorId, people.get("Priya"));
    assert.equal(entry?.underGrant, undefined);
  });
  it("checks role, site, spelling, and rejects extra fields", async () => {
    const id = await order();
    assert.equal((await grant("Look", grantMove)).status, 403);
    assert.equal((await move(id, "plan", "to_plan", "Crew")).status, 403);
    assert.equal(
      (await move(await order(south), "plan", "to_plan")).status,
      404,
    );
    assert.equal(
      (await move(id, "start", "to_plan")).body?.error,
      "work_order_move_invalid",
    );
    assert.equal((await move(id, "plan", "approved")).status, 400);
    for (const field of [
      "readiness",
      "emergency",
      "signoff",
      "permit",
      "lockout",
      "safety_steps",
      "urgency",
      "kind",
    ])
      assert.equal(
        (await move(id, "plan", "to_plan", "Watch", { [field]: true })).status,
        400,
      );
    assert.equal(await status(id), "approved");
  });
  it("edits only to an eligible move and hides new proposals and grants from a readings-only client", async () => {
    const id = await order();
    const p = parseAgentProposalAnswer(
      (await move(id, "plan", "to_plan", "Watch")).body,
    ).proposal.id;
    const old = { ...as("Priya"), [AGENT_WRITES_HEADER]: "meter_reading" };
    const path = `/api/sites/${north}/agent-proposals`;
    const queue = async (headers: Headers) =>
      parseAgentProposalQueue((await call(headers, "GET", path)).body);
    assert.ok(
      (await queue({ ...as("Priya"), ...NEW_CLIENT })).proposals.some(
        (r) => r.id === p,
      ),
    );
    assert.ok(!(await queue(old)).proposals.some((r) => r.id === p));
    const record = await call(
      old,
      "GET",
      `/api/work-orders/${id}/agent-proposals`,
    );
    assert.deepEqual(parseRecordProposals(record.body).proposals, []);
    assert.equal(
      (
        await call(old, "POST", `/api/agent-proposals/${p}/confirm`, {
          seen: { status: 0 },
        })
      ).status,
      404,
    );
    assert.equal(
      (await call(old, "GET", `/api/agent-proposals/${p}`)).status,
      404,
    );
    assert.equal(
      (await confirm(p, { edits: { status: "closed" } }, "Priya")).status,
      400,
    );
    assert.equal(
      (
        await confirm(
          p,
          { edits: { status: "cancelled", move_reason: "Duplicate" } },
          "Priya",
        )
      ).status,
      200,
    );
    await pastUndo();
    assert.equal(await status(id), "cancelled");
  });
  it("does not borrow the confirmer’s role when the program loses its own during Undo", async () => {
    await addProgram("Roster", ["Planner"]);
    const id = await order();
    const p = parseAgentProposalAnswer(
      (await move(id, "plan", "to_plan", "Roster")).body,
    ).proposal.id;
    assert.equal((await confirm(p, {}, "Priya")).status, 200);
    const member = await h.pool.query(
      "SELECT id FROM site_member WHERE person_id=$1 AND site_id=$2",
      [programs.get("Roster"), north],
    );
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site_member", member.rows[0].id, { roles: ["Viewer"] }),
    );
    await pastUndo();
    assert.equal(await status(id), "approved");
    const v = await view(p, "Priya");
    assert.equal(v.state, "waiting");
    assert.ok(v.move?.returned);
    assert.equal((await confirm(p, {}, "Priya")).status, 403);
  });
  it("rechecks changes while waiting and returns the proposal with a reason", async () => {
    const id = await order();
    const p = parseAgentProposalAnswer(
      (await move(id, "plan", "to_plan", "Watch")).body,
    ).proposal.id;
    assert.equal((await confirm(p, {}, "Priya")).status, 200);
    assert.equal(
      (
        await call(as("Priya"), "POST", `/api/work-orders/${id}/plan`, {
          from: "approved",
        })
      ).status,
      200,
    );
    await pastUndo();
    const v = await view(p, "Priya");
    assert.ok(v.move?.blocked);
    assert.ok(v.move?.returned);
    assert.equal(v.state, "waiting");
    assert.equal((await audit(id)).length, 1);
  });
  it("accepts a named program proposal once over MCP and keeps it decidable when read-only or revoked", async () => {
    await addProgram("Logbook", ["Planner"], "agent", people.get("Priya"));
    const id = await order();
    const args = {
      work_order_id: id,
      move: "hold",
      from: "to_plan",
      reason_key: "parts",
      note: "Waiting on seal",
      ...why,
      call_id: randomUUID(),
    };
    const send = () => tool("propose_work_order_status", args, as("Logbook"));
    const answer = await send();
    assert.deepEqual(await send(), answer);
    const p = parseAgentProposalAnswer(answer.body).proposal.id;
    const path = `/api/agents/${programs.get("Logbook")}`;
    const detail = await call(ada, "GET", path);
    await call(ada, "PUT", `${path}/read-only`, { on: true });
    assert.equal(
      (await move(id, "plan", "to_plan", "Logbook")).body?.error,
      "agent_read_only",
    );
    const [key] = parseAgentDetail(detail.body).keys;
    assert.ok(key);
    await call(ada, "POST", `${path}/keys/${key.id}/revoke`);
    assert.equal(
      (await move(id, "plan", "to_plan", "Logbook")).body?.error,
      "key_refused",
    );
    assert.equal((await confirm(p, {}, "Priya")).status, 200);
    const count = async () =>
      Number(
        (
          await h.pool.query(
            "SELECT count(*) FROM hum_event WHERE record_id=$1 AND kind='work_on_hold'",
            [id],
          )
        ).rows[0].count,
      );
    assert.equal(await count(), 0);
    await pastUndo();
    assert.equal(await count(), 1);
    assert.equal(await status(id), "on_hold");
  });

  it("moves once per HTTP request or MCP call and uses the existing hold, resume, close-out and reopen commands", async () => {
    const id = await order();
    const g = await grant("Shift Log", grantMove);
    assert.equal(g.status, 200, JSON.stringify(g.body));
    const old = await call(
      { ...ada, [AGENT_WRITES_HEADER]: "meter_reading" },
      "GET",
      `/api/agents/${programs.get("Shift Log")}`,
    );
    assert.equal(old.status, 200);
    assert.ok(!JSON.stringify(parseAgentDetail(old.body)).includes(grantMove));
    const headers = { ...as("Shift Log"), "x-hum-request-id": randomUUID() };
    const plan = () =>
      call(headers, "POST", `/api/work-orders/${id}/plan`, {
        from: "to_plan",
        ...why,
      });
    const [one, two] = await Promise.all([plan(), plan()]);
    assert.equal(one.status, 200, JSON.stringify(one.body));
    assert.deepEqual(one, two);
    assert.ok(parseAgentWrittenAnswer(one.body));
    assert.deepEqual(
      (await audit(id)).map((r) => [r.source, r.grant_actions]),
      [["integration", [grantMove]]],
    );
    const entry = (await activity(id)).find((e) => e.underGrant);
    assert.equal(entry?.actorName, "Shift Log");
    assert.equal(entry?.source, "Integration");
    assert.deepEqual(entry?.underGrant, ["Move a work order’s status"]);
    assert.equal(
      (await move(id, "schedule", "planned")).body?.error,
      "work_order_needs_schedule",
    );
    await readyToSchedule(h.pool, h.admin, id);
    const args = {
      work_order_id: id,
      move: "schedule",
      from: "planned",
      ...why,
      call_id: randomUUID(),
    };
    const mcp = () => tool("propose_work_order_status", args, as("Shift Log"));
    const result = await mcp();
    assert.equal(
      parseAgentWrittenAnswer(result.body).written.work_order_id,
      id,
    );
    assert.deepEqual(await mcp(), result);
    assert.deepEqual(
      await statusEvents(id),
      ["approved", "planned"].map((before, i) => ({
        actor: programs.get("Shift Log"),
        source: "integration",
        actor_role: "Planner",
        status: { before, after: i === 0 ? "planned" : "scheduled" },
      })),
    );
    assert.equal((await move(id, "start", "scheduled")).status, 200);
    assert.equal(
      (
        await move(id, "hold", "in_progress", "Shift Log", {
          reason_key: "parts",
        })
      ).status,
      200,
    );
    const hold = (
      await h.pool.query(
        "SELECT id FROM work_order_hold WHERE work_order_id=$1",
        [id],
      )
    ).rows[0];
    assert.equal(
      (
        await call(as("Shift Log"), "POST", `/api/work-orders/${id}/resume`, {
          hold_id: hold.id,
          ...why,
        })
      ).status,
      200,
    );
    assert.equal(await status(id), "in_progress");
    assert.equal(
      (await move(id, "complete", "in_progress")).body?.error,
      "work_order_closeout_incomplete",
    );
    await noCloseOutRequired(h.pool, north);
    for (const [kind, from] of [
      ["complete", "in_progress"],
      ["close", "complete"],
      ["reopen", "closed"],
      ["back", "in_progress"],
      ["cancel", "scheduled"],
    ] as const) {
      const saved = await move(id, kind, from);
      assert.equal(saved.status, 200, JSON.stringify(saved.body));
    }
    assert.equal((await audit(id)).length, 10);
    assert.equal((await statusEvents(id)).length, 10);
  });

  it("starts a person’s emergency once under a grant, only after the permit is met", async () => {
    const id = await order(north, "emergency");
    await addProgram("Night watch", ["Planner"]);
    const by = "Night watch";
    assert.equal((await grant(by, grantMove)).status, 200);
    assert.equal((await move(id, "plan", "to_plan", by)).status, 200);
    await readyToSchedule(h.pool, h.admin, id);
    assert.equal((await move(id, "schedule", "planned", by)).status, 200);
    const path = `/api/work-orders/${id}`;
    const permit = `${path}/readiness/permit_or_lockout`;
    assert.equal(
      (await call(as("Priya"), "PUT", permit, { applies: true })).status,
      200,
    );
    assert.equal(
      (await move(id, "start", "scheduled", by)).body?.error,
      "work_order_permit_not_met",
    );
    assert.equal(
      (await call(as(by), "POST", `${permit}/mark`, { met: true, note: null }))
        .status,
      403,
    );
    assert.equal(
      (
        await call(as("Tess"), "POST", `${permit}/mark`, {
          met: true,
          note: null,
        })
      ).status,
      200,
    );
    for (const extra of [
      { urgency: "emergency" },
      { attestation: true },
      { safety_steps: ["Isolate"] },
    ])
      assert.equal(
        (await move(id, "start", "scheduled", by, extra)).status,
        400,
      );
    assert.equal((await statusEvents(id)).length, 2);
    const headers = { ...as(by), "x-hum-request-id": randomUUID() };
    const start = () =>
      call(headers, "POST", `${path}/start`, { from: "scheduled", ...why });
    const [first, again] = await Promise.all([start(), start()]);
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.deepEqual(again, first);
    assert.equal((await grant(by, grantMove, false)).status, 200);
    assert.equal((await start()).body?.error, "grant_ended");
    const events = await statusEvents(id);
    assert.equal(events.length, 3);
    assert.deepEqual(events[2], {
      actor: programs.get(by),
      source: "agent",
      actor_role: "Planner",
      status: { before: "scheduled", after: "in_progress" },
    });
  });

  it("rechecks a permit throughout Undo and never supplies a checklist signature", async () => {
    const id = await order();
    await grant("Shift Log", grantMove);
    await move(id, "plan", "to_plan");
    await readyToSchedule(h.pool, h.admin, id);
    await move(id, "schedule", "planned");
    const rules = await h.pool.query(
      "SELECT 1 FROM site_closeout_setting WHERE site_id=$1",
      [north],
    );
    if (!rules.rowCount) await noCloseOutRequired(h.pool, north);
    const path = `/api/work-orders/${id}`;
    const permit = `${path}/readiness/permit_or_lockout`;
    const p = parseAgentProposalAnswer(
      (await move(id, "start", "scheduled", "Crew")).body,
    ).proposal.id;
    assert.equal(
      (await call(as("Priya"), "PUT", permit, { applies: true })).status,
      200,
    );
    const refuse = await move(id, "start", "scheduled");
    assert.equal(refuse.body?.error, "work_order_permit_not_met");
    assert.match(textField(refuse.body?.message), /permit/);
    assert.equal((await confirm(p)).body?.error, refuse.body?.error);
    const mark = (by: string, met: boolean) =>
      call(as(by), "POST", `${permit}/mark`, { met, note: null });
    assert.equal((await mark("Shift Log", true)).status, 403);
    assert.equal((await mark("Tess", true)).status, 200);
    assert.equal((await confirm(p)).status, 200);
    assert.equal((await mark("Tess", false)).status, 200);
    await pastUndo();
    assert.equal(await status(id), "scheduled");
    assert.equal((await statusEvents(id)).length, 2);
    const blocked = (await view(p)).move;
    assert.equal(blocked?.blocked_code, "work_order_permit_not_met");
    assert.match(blocked?.blocked ?? "", /permit/);
    assert.equal(blocked?.returned, blocked?.blocked);
    await mark("Tess", true);
    const resolved = (await view(p)).move;
    assert.equal(resolved?.blocked, null);
    assert.equal(resolved?.blocked_code, undefined);
    assert.equal(resolved?.returned, blocked?.returned);
    assert.equal((await confirm(p)).status, 200);
    await pastUndo();
    assert.equal(await status(id), "in_progress");
    await proposals.finalizeDue();
    const events = await statusEvents(id);
    assert.equal(events.length, 3);
    assert.deepEqual(events[2], {
      actor: people.get("Tess"),
      source: "person",
      actor_role: "Technician",
      status: { before: "scheduled", after: "in_progress" },
    });
    const assign = await call(as("Priya"), "PATCH", path, {
      lead_id: people.get("Tess"),
    });
    assert.equal(assign.status, 200, JSON.stringify(assign.body));
    assert.equal(
      (await move(id, "complete", "in_progress", "Crew")).body?.error,
      "work_order_not_assigned",
    );
    const step = await call(as("Priya"), "POST", `${path}/checklist/steps`, {
      kind: "pass_fail",
      required: true,
      title: "Guard in place",
    });
    assert.equal(step.status, 201, JSON.stringify(step.body));
    const complete = () => move(id, "complete", "in_progress");
    assert.equal(
      (await complete()).body?.error,
      "work_order_closeout_incomplete",
    );
    const [guard] = rows(step.body?.steps);
    assert.ok(guard);
    await call(as("Tess"), "POST", `${path}/checklist/results`, {
      id: randomUUID(),
      step_id: textField(guard.id),
      outcome: "pass",
    });
    await addProgram("Review", ["Supervisor"]);
    for (const by of ["Review", "Shift Log"])
      assert.equal(
        (await move(id, "complete", "in_progress", by)).body?.error,
        "checklist_not_signed",
      );
    assert.equal(await status(id), "in_progress");
    const sign = (by: string) =>
      call(as(by), "POST", `${path}/checklist/sign-off`, { id: randomUUID() });
    assert.equal((await sign("Shift Log")).status, 403);
    const signed = await sign("Tess");
    assert.equal(signed.status, 201, JSON.stringify(signed.body));
    assert.equal((await complete()).status, 200);
  });
  for (const via of ["REST", "MCP"] as const) {
    const outside = (
      name: string,
      toolName: string,
      method: string,
      path: string,
      target: object,
      body: object,
      requestId: string = randomUUID(),
      errorStatus?: number,
    ) => {
      if (via === "MCP")
        return tool(
          toolName,
          { ...target, ...body, call_id: requestId },
          as(name),
          errorStatus !== undefined,
        );
      return call(
        { ...as(name), "x-hum-request-id": requestId },
        method,
        path,
        body,
      ).then((answer) => {
        assert.equal(
          answer.status,
          errorStatus ?? 202,
          JSON.stringify(answer.body),
        );
        return { body: answer.body };
      });
    };
    const compatible = { ...why, accept_proposal: true };
    const sendMove = (
      id: string,
      kind: string,
      body: object,
      requestId?: string,
      errorStatus?: number,
    ) =>
      outside(
        "Shift Log",
        "propose_work_order_status",
        "POST",
        `/api/work-orders/${id}/${kind}`,
        { work_order_id: id, move: kind },
        body,
        requestId,
        errorStatus,
      );
    const proposalCount = async (id: string) =>
      (
        await h.pool.query(
          "SELECT id FROM agent_proposal WHERE work_order_id=$1",
          [id],
        )
      ).rowCount;

    it(`#1804 ${via}: refreshes an automatic-close proposal and checks its outcome across both policy switches`, async (t) => {
      const settings = await h.pool.query(
        "SELECT 1 FROM site_closeout_setting WHERE site_id=$1",
        [north],
      );
      if (!settings.rowCount) await noCloseOutRequired(h.pool, north);
      const automatic = (close: boolean) =>
        closeOutRuleAt(h.pool, north, "corrective", {
          required: [],
          close_automatically: close,
        });
      await automatic(true);
      t.after(async () => {
        review = false;
        await automatic(false);
      });
      const working = async () => {
        const id = await order();
        const command = (kind: string, from: string) =>
          call(as("Priya"), "POST", `/api/work-orders/${id}/${kind}`, { from });
        assert.equal((await command("plan", "approved")).status, 200);
        await readyToSchedule(h.pool, h.admin, id);
        assert.equal((await command("schedule", "planned")).status, 200);
        assert.equal((await command("start", "scheduled")).status, 200);
        return id;
      };
      await grant("Shift Log", grantMove, false);
      const oldDecision = await working();
      const oldAnswer = await sendMove(oldDecision, "complete", {
        ...why,
        from: "in_progress",
      });
      const oldProposal = parseAgentProposalAnswer(oldAnswer.body).proposal.id;
      assert.equal((await confirm(oldProposal, {}, "Priya")).status, 200);
      review = true;
      await pastUndo();
      assert.equal(await status(oldDecision), "in_progress");
      assert.equal(
        (await view(oldProposal, "Priya")).move?.expected_status,
        "closed",
      );
      review = false;

      const legacy = await working();
      const asked = await sendMove(legacy, "complete", {
        ...why,
        from: "in_progress",
      });
      const pending = parseAgentProposalAnswer(asked.body).proposal.id;
      const destination = (proposal: Awaited<ReturnType<typeof view>>) =>
        proposal.rows.find((field) => field.field === "status")?.proposed.value;
      assert.equal(destination(await view(pending, "Priya")), "complete");

      review = true;
      const changes = (await audit(legacy)).length;
      const stale = await confirm(pending, {}, "Priya");
      assert.equal(stale.status, 409);
      assert.equal(stale.body?.error, "proposal_changed");
      const refreshed = parseAgentProposalView(stale.body?.proposal);
      assert.equal(destination(refreshed), "closed");
      assert.equal(refreshed.move?.expected_status, "closed");
      assert.ok(refreshed.move?.targets.includes("closed"));
      assert.ok(!refreshed.move?.targets.includes("complete"));

      assert.equal(
        (
          await confirm(
            pending,
            { expected_status: refreshed.move?.expected_status },
            "Priya",
          )
        ).status,
        200,
      );
      review = false;
      await automatic(false);
      await pastUndo();
      assert.equal(await status(legacy), "in_progress");
      assert.equal((await audit(legacy)).length, changes);
      assert.equal((await view(pending, "Priya")).state, "waiting");

      review = true;
      assert.equal(destination(await view(pending, "Priya")), "complete");
      await automatic(true);
      // Stale Complete would now close. The conflict gives a usable fresh card.
      const drift = await confirm(
        pending,
        { expected_status: "complete" },
        "Priya",
      );
      assert.equal(drift.body?.error, "proposal_changed");
      assert.equal(await status(legacy), "in_progress");
      const current = parseAgentProposalView(drift.body?.proposal);
      assert.equal(
        (
          await confirm(
            pending,
            { expected_status: current.move?.expected_status },
            "Priya",
          )
        ).status,
        200,
      );
      await pastUndo();
      assert.equal(await status(legacy), "closed");
      assert.equal((await audit(legacy)).length, changes + 2);

      const revised = await working();
      const hold = await sendMove(revised, "hold", {
        ...compatible,
        from: "in_progress",
        reason_key: "parts",
      });
      const revise = parseAgentProposalAnswer(hold.body).proposal.id;
      const editor = await view(revise, "Priya");
      assert.ok(editor.move?.targets.includes("closed"));
      assert.ok(!editor.move?.targets.includes("complete"));
      assert.equal(
        (await confirm(revise, { edits: { status: "complete" } }, "Priya")).body
          ?.error,
        "proposal_changed",
      );
      review = false;
      assert.equal(
        (
          await confirm(
            revise,
            {
              edits: { status: "closed" },
              expected_status: "closed",
            },
            "Priya",
          )
        ).status,
        200,
      );
      await pastUndo();
      assert.equal(await status(revised), "closed");
      const done = await view(revise, "Priya");
      assert.equal(
        done.rows.find((field) => field.field === "status")?.saved?.value,
        "closed",
      );
    });

    it(`#1804 ${via}: reviews all ten moves once despite the existing status grant`, async (t) => {
      review = true;
      t.after(() => {
        review = false;
      });
      const settings = await h.pool.query(
        "SELECT 1 FROM site_closeout_setting WHERE site_id=$1",
        [north],
      );
      if (!settings.rowCount) await noCloseOutRequired(h.pool, north);
      const id = await order();
      assert.equal((await grant("Shift Log", grantMove)).status, 200);
      const moves = [
        ["OP-460", "plan", "to_plan", "planned"],
        ["OP-048", "schedule", "planned", "scheduled"],
        ["OP-147", "start", "scheduled", "in_progress"],
        ["OP-148", "hold", "in_progress", "on_hold"],
        ["OP-149", "resume", "on_hold", "in_progress"],
        ["OP-040", "complete", "in_progress", "complete"],
        ["OP-044", "close", "complete", "closed"],
        ["OP-151", "reopen", "closed", "in_progress"],
        ["OP-461", "back", "in_progress", "scheduled"],
        ["OP-150", "cancel", "scheduled", "cancelled"],
      ] as const;
      const incompatible = await sendMove(
        id,
        "plan",
        { ...why, from: "to_plan" },
        undefined,
        406,
      );
      assert.equal(record(incompatible.body).error, "proposal_client_required");
      assert.equal(await proposalCount(id), 0);
      assert.equal((await audit(id)).length, 0);
      for (const [i, [operation, kind, from, to]] of moves.entries()) {
        const before = await status(id);
        const auditBefore = (await audit(id)).length;
        if (kind === "schedule") {
          const refused = await sendMove(
            id,
            kind,
            { ...compatible, from },
            undefined,
            409,
          );
          assert.equal(record(refused.body).error, "work_order_needs_schedule");
          await readyToSchedule(h.pool, h.admin, id);
        }
        const input =
          kind === "resume"
            ? {
                hold_id: (
                  await h.pool.query(
                    "SELECT id FROM work_order_hold WHERE work_order_id=$1",
                    [id],
                  )
                ).rows[0].id,
              }
            : {
                from,
                ...(kind === "hold"
                  ? { reason_key: "parts", note: "Awaiting seal" }
                  : {}),
              };
        const body = { ...compatible, ...input };
        const requestId = randomUUID();
        const send = () => sendMove(id, kind, body, requestId);
        const [first, replay] = await Promise.all([send(), send()]);
        assert.deepEqual(replay, first, operation);
        const proposal = parseAgentProposalAnswer(first.body).proposal;
        assert.equal(proposal.state, "waiting", operation);
        assert.equal(await status(id), before, operation);
        assert.equal(await proposalCount(id), i + 1, operation);
        assert.equal((await audit(id)).length, auditBefore, operation);
        const preview = await view(proposal.id, "Priya");
        assert.equal(
          preview.rows.find((field) => field.field === "status")?.proposed
            .value,
          to,
          operation,
        );
        assert.equal(
          (
            await confirm(
              proposal.id,
              { seen: { status: (preview.seen.status ?? 0) + 1 } },
              "Priya",
            )
          ).status,
          409,
          operation,
        );
        assert.equal(
          (await confirm(proposal.id, {}, "Priya")).status,
          200,
          operation,
        );
        assert.equal(await status(id), before, operation);
        clock += REVIEW_UNDO_GRACE_MS + 1;
        await Promise.all([proposals.finalizeDue(), proposals.finalizeDue()]);
        assert.equal(await status(id), to, operation);
        assert.equal((await audit(id)).length, auditBefore + 1, operation);
        assert.equal((await audit(id)).at(-1)?.source, "person", operation);
        assert.deepEqual(await send(), first, operation);
      }
    });

    it(`#1804 ${via}: returns a pending decision after reviewer role loss and replays without a second proposal`, async (t) => {
      review = true;
      t.after(() => {
        review = false;
      });
      const id = await order();
      const by = await h.person(`Relief Planner ${via}`);
      const reviewer = {
        ...h.bearer((await h.signIn(by)).token),
        ...NEW_CLIENT,
      };
      const member = await withActor(h.pool, h.admin, (tx) =>
        createRecord(tx, "site_member", {
          site_id: north,
          person_id: by,
          roles: ["Planner"],
        }),
      );
      const body = { ...compatible, from: "to_plan" };
      const requestId = randomUUID();
      const send = () => sendMove(id, "plan", body, requestId);
      const answer = await send();
      const proposal = parseAgentProposalAnswer(answer.body).proposal.id;
      const seen = (await view(proposal, "Priya")).seen;
      const confirmPath = `/api/agent-proposals/${proposal}/confirm`;
      assert.equal(
        (await call(reviewer, "POST", confirmPath, { seen })).status,
        200,
      );
      await withActor(h.pool, h.admin, (tx) =>
        updateRecord(tx, "site_member", member.id, { roles: ["Viewer"] }),
      );
      await pastUndo();
      assert.equal((await view(proposal, "Priya")).state, "waiting");
      assert.equal(
        (await call(reviewer, "POST", confirmPath, { seen })).status,
        403,
      );
      assert.equal(await status(id), "approved");
      assert.deepEqual(await send(), answer);
      const replay =
        via === "REST"
          ? await tool(
              "propose_work_order_status",
              { ...body, work_order_id: id, move: "plan", call_id: requestId },
              as("Shift Log"),
            )
          : await call(
              { ...as("Shift Log"), "x-hum-request-id": requestId },
              "POST",
              `/api/work-orders/${id}/plan`,
              body,
            );
      assert.deepEqual(replay.body, answer.body);
      assert.equal(await proposalCount(id), 1);
      assert.equal((await confirm(proposal, {}, "Priya")).status, 200);
      await pastUndo();
      assert.equal(await status(id), "planned");
      assert.equal((await audit(id)).length, 1);
    });

    it(`#1804 ${via}: previews assignment, priority and create urgency with human controls`, async (t) => {
      review = true;
      t.after(() => {
        review = false;
      });
      const id = await order();
      const path = `/api/work-orders/${id}`;
      const read = async () =>
        (
          await h.pool.query(
            "SELECT lead_id, priority, version FROM work_order WHERE id=$1",
            [id],
          )
        ).rows[0];
      const original = await read();
      const assign = (body: object, requestId?: string, errorStatus?: number) =>
        outside(
          "Shift Log",
          "propose_work_order_changes",
          "PATCH",
          path,
          { work_order_id: id },
          body,
          requestId,
          errorStatus,
        );
      assert.equal((await grant("Shift Log", "planWorkOrders")).status, 200);
      assert.equal((await grant("Shift Log", "overridePriority")).status, 200);
      const lead = people.get("Tess");
      const payload = { ...compatible, lead_id: lead };
      const mixed = await assign({ ...payload, priority: 1 }, undefined, 400);
      assert.equal(record(mixed.body).error, "bad_request");
      assert.deepEqual(await read(), original);
      const assignmentRequest = randomUUID();
      const assigned = await assign(payload, assignmentRequest);
      assert.deepEqual(await assign(payload, assignmentRequest), assigned);
      const assignment = parseAgentProposalAnswer(assigned.body).proposal.id;
      assert.equal(
        (await view(assignment, "Priya")).rows.find(
          (f) => f.field === "lead_id",
        )?.proposed.value,
        lead,
      );
      assert.equal((await confirm(assignment)).status, 403);
      assert.equal((await confirm(assignment, {}, "Priya")).status, 200);
      assert.deepEqual(await read(), original);
      await pastUndo();
      assert.equal((await read()).lead_id, lead);
      assert.equal((await read()).version, original.version + 1);
      assert.deepEqual(await assign(payload, assignmentRequest), assigned);
      const reassignment = parseAgentProposalAnswer(
        (await assign({ ...compatible, lead_id: null })).body,
      ).proposal.id;
      const human = { ...as("Priya"), ...NEW_CLIENT };
      assert.equal(
        (
          await call(
            human,
            "POST",
            `/api/agent-proposals/${reassignment}/reject`,
            { reason: "Keep the assigned lead" },
          )
        ).status,
        200,
      );
      await pastUndo();
      assert.equal((await read()).lead_id, lead);
      assert.equal((await view(reassignment, "Priya")).state, "rejected");

      const priorityRequest = randomUUID();
      const priorityBody = { ...compatible, from: original.priority, to: 1 };
      const setPriority = () =>
        outside(
          "Shift Log",
          "propose_priority",
          "POST",
          `${path}/priority`,
          { work_order_id: id },
          priorityBody,
          priorityRequest,
        );
      const first = await setPriority();
      const priority = parseAgentProposalAnswer(first.body).proposal.id;
      const shown = await view(priority, "Priya");
      assert.equal(
        shown.rows.find((f) => f.field === "priority")?.proposed.value,
        1,
      );
      assert.equal((await read()).priority, original.priority);
      assert.equal(
        (
          await confirm(
            priority,
            { seen: { priority: (shown.seen.priority ?? 0) + 1 } },
            "Priya",
          )
        ).body?.error,
        "proposal_changed",
      );
      assert.equal((await confirm(priority, {}, "Priya")).status, 200);
      assert.equal(
        (await call(human, "POST", `/api/agent-proposals/${priority}/undo`))
          .status,
        200,
      );
      await pastUndo();
      assert.equal((await read()).priority, original.priority);
      assert.equal((await confirm(priority, {}, "Priya")).status, 200);
      await pastUndo();
      assert.equal((await read()).priority, 1);
      assert.equal((await read()).version, original.version + 2);
      assert.deepEqual(await setPriority(), first);
      assert.equal(await proposalCount(id), 3);

      const createId = randomUUID();
      const createRequest = randomUUID();
      const raise = () =>
        outside(
          "Shift Log",
          "propose_work_order",
          "POST",
          `/api/sites/${north}/work-orders`,
          { site_id: north },
          {
            ...compatible,
            id: createId,
            location_id: bay,
            title: "Inspect drive guard",
            work_type: "corrective",
            urgency: "emergency",
          },
          createRequest,
        );
      const submitted = await raise();
      assert.equal(
        parseAgentProposalAnswer(submitted.body).proposal.id,
        createId,
      );
      assert.equal(
        (
          await h.pool.query("SELECT id FROM work_order WHERE id=$1", [
            createId,
          ])
        ).rowCount,
        0,
      );
      const urgency = (await view(createId, "Priya")).urgency;
      assert.equal(urgency?.suggested, "emergency");
      assert.equal(
        (await confirm(createId, {}, "Priya")).body?.field,
        "urgency",
      );
      const normal = urgency?.options.find(
        (option) => option.urgency === "normal",
      );
      assert.ok(normal);
      assert.equal(
        (
          await confirm(
            createId,
            { urgency: normal.urgency, priority: normal.priority },
            "Priya",
          )
        ).status,
        200,
      );
      const result = await h.pool.query(
        "SELECT urgency, priority, status FROM work_order WHERE id=$1",
        [createId],
      );
      assert.deepEqual(result.rows, [
        { urgency: "normal", priority: normal.priority, status: "approved" },
      ]);
      assert.deepEqual(await raise(), submitted);
    });
  }
});
