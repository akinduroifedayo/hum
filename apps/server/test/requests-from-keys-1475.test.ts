import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import { pseudo } from "@hum/i18n";
import { forReader } from "@hum/i18n/server";
import {
  AGENT_WRITES_HEADER,
  type AgentKind,
  AUDIT_SOURCES_HEADER,
  agentWrites,
  auditSources,
  GRANT_ACTIONS,
  MAX_REQUEST_TEXT,
  parseAgentOwnProposals,
  parseAgentProposalDetail,
  parseAgentProposalError,
  parseAgentProposalQueue,
  parseAgentWithKey,
  parseAgentWrittenAnswer,
  parseWorkOrderDetail,
  type Role,
  siteRequestOf,
} from "@hum/session";
import { createAgentProposalsService } from "../src/agent-proposals.ts";
import { createAgentsService } from "../src/agents.ts";
import { createApp } from "../src/app.ts";
import { REVIEW_UNDO_GRACE_MS } from "../src/undo-time.ts";
import {
  callHeaders,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

// Agents and integrations raise requests (#1475): a proposal a person
// confirms, or straight to triage under its own grant. Undo runs on an
// injected clock. Keys stay in memory and are never printed.

type Headers = Record<string, string>;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

/** What an answer holds at `path`; a step that isn't there fails the test. */
function at(answer: unknown, ...path: string[]): unknown {
  let here = answer;
  for (const key of path) {
    assert.ok(isObject(here), `no ${key} in ${JSON.stringify(answer)}`);
    here = here[key];
  }
  return here;
}

function textAt(answer: unknown, ...path: string[]): string {
  const text = at(answer, ...path);
  assert.ok(typeof text === "string", `${path.join(".")} is not text`);
  return text;
}

function listAt(answer: unknown, ...path: string[]): unknown[] {
  const list = at(answer, ...path);
  assert.ok(Array.isArray(list), `${path.join(".")} is not a list`);
  return list;
}

const errorOf = (res: { body: unknown }) => at(res.body, "error");
const proposalId = (res: { body: unknown }) =>
  textAt(res.body, "proposal", "id");
const writtenId = (res: { body: unknown }) =>
  parseAgentWrittenAnswer(res.body).written.record_id;

const ENV = { incoming: { socket: { remoteAddress: "192.0.2.10" } } };
const NEW_CLIENT = { [AGENT_WRITES_HEADER]: agentWrites.join(",") };
const READINGS_CLIENT = { [AGENT_WRITES_HEADER]: "meter_reading" };
const WRONG = "Outfeed bearing is running hot";
const why = { reason: "Bearing at 92 °C, over its 80 °C limit for 20 minutes" };

describe("requests from a key (#1475)", () => {
  let h: SyncHarness;
  let app: ReturnType<typeof createApp>;
  let proposals: ReturnType<typeof services>["agentProposals"];
  let clock = Date.now();
  let reviewedSite: string | undefined;
  let ada: Headers;
  let north: string;
  let south: string;
  let bay: string;
  let southBay: string;
  let filler: { id: string; code: string };
  const people = new Map<string, string>();
  const who = new Map<string, Headers>();
  const programs = new Map<string, string>();

  const as = (name: string) => who.get(name) as Headers;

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
    const answer: unknown = text ? JSON.parse(text) : null;
    return { status: res.status, body: answer };
  }

  async function addProgram(
    name: string,
    roles: Role[],
    kind: AgentKind = "agent",
    site_id = north,
  ) {
    const res = await call(ada, "POST", "/api/agents", {
      name,
      kind,
      acts_for_id: null,
      sites: [{ site_id, roles }],
      company_role: null,
    });
    assert.equal(res.status, 201, `adding ${name}`);
    const added = parseAgentWithKey(res.body);
    programs.set(name, added.agent.id);
    who.set(name, { authorization: `Bearer ${added.key.key}` });
    return added.key.id;
  }

  const grant = (
    program: string,
    action = "sendAppRequest",
    on = true,
    site_id = north,
  ) =>
    call(ada, "PUT", `/api/agents/${programs.get(program)}/grants`, {
      site_id,
      action,
      on,
    });

  /** One JSON-RPC tool call over the MCP endpoint. */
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
    const answer: unknown = JSON.parse(data.slice(6));
    const [content] = listAt(answer, "result", "content");
    const body: unknown = JSON.parse(textAt(content, "text"));
    return { isError: at(answer, "result", "isError"), body };
  }

  async function makeAsset(name: string, site = north) {
    const { id } = await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "asset", {
        site_id: site,
        location_id: site === north ? bay : southBay,
        name,
      }),
    );
    const { rows } = await h.pool.query(
      "SELECT code FROM asset WHERE id = $1",
      [id],
    );
    return { id, code: rows[0].code as string };
  }

  const raise = (
    program: string,
    more: object = {},
    site = north,
    headers: Headers = {},
  ) =>
    call(
      { ...as(program), ...headers },
      "POST",
      `/api/sites/${site}/requests`,
      { asset_id: filler.id, description: WRONG, ...why, ...more },
    );

  async function propose(program: string, more: object = {}) {
    const res = await raise(program, more);
    assert.equal(res.status, 202, JSON.stringify(res.body));
    return proposalId(res);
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

  const decide = (
    id: string,
    verb: "confirm" | "reject" | "undo",
    body: object = {},
    name = "Tess",
  ) =>
    call(
      { ...as(name), ...NEW_CLIENT },
      "POST",
      `/api/agent-proposals/${id}/${verb}`,
      body,
    );
  const confirm = (id: string, body: object = {}, name = "Tess") =>
    decide(id, "confirm", { seen: {}, ...body }, name);

  const requestRow = async (id: string) =>
    (
      await h.pool.query(
        `SELECT asset_id, location_id, description, state, created_by, from_staff
         FROM request WHERE id = $1`,
        [id],
      )
    ).rows[0];
  const count = async (sql: string) =>
    Number((await h.pool.query(`SELECT count(*) AS n FROM ${sql}`)).rows[0].n);

  async function inTriage(id: string, name = "Priya") {
    const res = await call(as(name), "GET", `/api/sites/${north}/requests`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const found = listAt(res.body, "requests").find((r) => at(r, "id") === id);
    return found ? siteRequestOf(found) : undefined;
  }

  before(async () => {
    const now = () => clock;
    h = await startSyncHarness({ now });
    const svc = services(h.appPool, undefined, undefined, now);
    proposals = createAgentProposalsService({
      pool: h.appPool,
      now,
      reviewOutsideWrites: (siteId) => siteId === reviewedSite,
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
    const staff: [string, Role[], string][] = [
      ["Tess", ["Technician"], north],
      ["Marco", ["Technician"], north],
      ["Priya", ["Planner"], north],
      ["Vic", ["Viewer"], north],
      ["Sol", ["Technician"], south],
    ];
    for (const [name, roles, site_id] of staff) {
      const person = await h.person(`${name} Sample`);
      people.set(name, person);
      who.set(name, h.bearer((await h.signIn(person)).token));
      await withActor(h.pool, h.admin, (tx) =>
        createRecord(tx, "site_member", { site_id, person_id: person, roles }),
      );
    }
    await withActor(h.pool, h.admin, async (tx) => {
      const place = (site_id: string) =>
        createRecord(tx, "location", { site_id, name: "Bay 2" });
      bay = (await place(north)).id;
      southBay = (await place(south)).id;
    });
    filler = await makeAsset("Filler");
    await addProgram("Round Bot", ["Technician"]);
    await addProgram("Line Watch", ["Technician"], "integration");
    await addProgram("Direct Watch", ["Technician"], "integration");
    await addProgram("Report Bot", ["Viewer"]);
    assert.equal((await grant("Direct Watch")).status, 200);
  });
  after(() => h?.close());

  it("keeps a request waiting for a person, then sends it at once as the program's", async () => {
    const id = await propose("Line Watch");
    assert.equal(await requestRow(id), undefined, "no request yet");

    const seen = await view(id);
    assert.equal(seen.kind, "request_create");
    assert.equal(seen.may_decide, true);
    assert.equal(seen.place?.asset?.code, filler.code);
    assert.equal(seen.urgency, null);
    assert.ok(!seen.needs.roles.includes("Requester"));
    assert.deepEqual(
      seen.rows.map((r) => [r.field, r.proposed.value]),
      [["description", WRONG]],
    );
    const hidden = await call(
      { ...as("Vic"), ...NEW_CLIENT },
      "GET",
      `/api/agent-proposals/${id}`,
    );
    assert.equal(hidden.status, 403, "a Viewer can't send requests");

    const queue = await call(
      { ...as("Tess"), ...NEW_CLIENT },
      "GET",
      `/api/sites/${north}/agent-proposals`,
    );
    const row = parseAgentProposalQueue(queue.body).proposals.find(
      (r) => r.id === id,
    );
    assert.equal(row?.place_name, filler.code);
    assert.equal(row?.record, null);

    const done = await confirm(id);
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.deepEqual(at(done.body, "record"), {
      target: "request",
      id,
      code: filler.code,
    });
    assert.equal(at(done.body, "proposal", "undo_until"), null, "no Undo");
    assert.deepEqual(await requestRow(id), {
      asset_id: filler.id,
      location_id: bay,
      description: WRONG,
      state: "sent",
      created_by: programs.get("Line Watch"),
      from_staff: true,
    });
    assert.deepEqual((await inTriage(id))?.raised_by, {
      agent_id: programs.get("Line Watch"),
      agent_name: "Line Watch",
      kind: "integration",
      confirmed_by_name: "Tess Sample",
      edited: false,
    });
    const undone = await decide(id, "undo");
    assert.equal(errorOf(undone), "undo_too_late");
    assert.equal((await requestRow(id)).state, "sent");

    const own = parseAgentOwnProposals(
      (await call(as("Line Watch"), "GET", "/api/agent-proposals/mine")).body,
    ).proposals.find((p) => p.id === id);
    assert.equal(own?.state, "confirmed");
    assert.deepEqual(own?.record, { id, code: null });
  });

  it("sends a granted one straight to triage, marked as the program's", async () => {
    const before = await count("agent_proposal");
    const res = await raise("Direct Watch");
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const { written } = parseAgentWrittenAnswer(res.body);
    assert.equal(written.target, "request");
    assert.deepEqual(written.under_grants, ["sendAppRequest"]);
    assert.ok(!JSON.stringify(res.body).includes("token"));
    assert.equal(await count("agent_proposal"), before);
    const shown = await inTriage(written.record_id);
    assert.equal(shown?.state, "sent");
    assert.equal(shown?.raised_by?.agent_name, "Direct Watch");
    assert.equal(shown?.raised_by?.confirmed_by_name, null);
    const events = await h.pool.query(
      "SELECT kind FROM hum_event WHERE record_id = $1",
      [written.record_id],
    );
    assert.deepEqual(
      events.rows.map((e) => e.kind),
      ["request_waiting"],
    );
  });

  it("says in the audit trail who raised it and who confirmed it, or the grant used", async () => {
    const id = await propose("Line Watch");
    await confirm(id, { edits: { description: "Bearing hot at the outfeed" } });
    const direct = writtenId(await raise("Direct Watch"));
    const entries = async (record: string) =>
      (
        await call(
          { ...as("Priya"), [AUDIT_SOURCES_HEADER]: auditSources.join(",") },
          "GET",
          `/api/sites/${north}/audit?table=request&record=${record}`,
        )
      ).body;
    const raised = listAt(await entries(id), "entries").find(
      (e) => at(e, "action") === "Request raised",
    );
    assert.equal(at(raised, "actorName"), "Line Watch");
    assert.equal(at(raised, "source"), "Integration");
    assert.equal(at(raised, "proposedBy"), undefined);
    assert.ok(
      listAt(raised, "fields").some(
        (f) =>
          at(f, "name") === "Edited and confirmed by" &&
          at(f, "after") === "Tess Sample",
      ),
      JSON.stringify(raised),
    );
    // Its fields are drawn as they come, so no screen looks for the label.
    assert.equal(at(raised, "created"), false);
    const translated = await forReader("pseudo", () => entries(id));
    assert.ok(
      listAt(translated, "entries").some((e) =>
        listAt(e, "fields").some(
          (f) =>
            at(f, "name") === pseudo("Edited and confirmed by") &&
            at(f, "after") === "Tess Sample",
        ),
      ),
    );
    const granted = listAt(await entries(direct), "entries").find(
      (e) => at(e, "action") === "Request raised",
    );
    assert.equal(at(granted, "actorName"), "Direct Watch");
    assert.deepEqual(at(granted, "underGrant"), ["Raise requests"]);
    assert.ok(!JSON.stringify(granted).includes("hash"));
    assert.equal((await inTriage(id))?.raised_by?.edited, true);
    assert.equal(
      (await requestRow(id)).description,
      "Bearing hot at the outfeed",
    );
  });

  it("goes through triage as any other: a person's approve makes the work order", async () => {
    const id = writtenId(await raise("Direct Watch"));
    const order = randomUUID();
    const refused = await call(
      as("Tess"),
      "POST",
      `/api/requests/${id}/decision`,
      {
        kind: "approve",
        work_order_id: order,
        title: WRONG,
        work_type: "corrective",
        urgency: "normal",
      },
    );
    assert.equal(refused.status, 403, "a Technician doesn't triage");
    const approved = await call(
      as("Priya"),
      "POST",
      `/api/requests/${id}/decision`,
      {
        kind: "approve",
        work_order_id: order,
        title: WRONG,
        work_type: "corrective",
        urgency: "normal",
      },
    );
    assert.equal(approved.status, 200, JSON.stringify(approved.body));
    const shown = await inTriage(id);
    assert.equal(shown?.state, "approved");
    assert.equal(shown?.agent_decision, undefined, "the person decided it");
    const made = await h.pool.query(
      "SELECT created_by FROM work_order WHERE id = $1",
      [order],
    );
    assert.equal(made.rows[0].created_by, people.get("Priya"));

    const proposed = await propose("Line Watch");
    await confirm(proposed);
    const rejected = await call(
      as("Priya"),
      "POST",
      `/api/requests/${proposed}/decision`,
      { kind: "reject", reason: "Already fixed" },
    );
    assert.equal(rejected.status, 200);
    assert.equal(
      (await inTriage(proposed))?.agent_decision,
      undefined,
      "confirming the request isn't deciding it",
    );
  });

  it("keeps the program's name with its words on the work order, until someone rewrites them", async () => {
    const approve = async (id: string) => {
      const order = randomUUID();
      const res = await call(
        as("Priya"),
        "POST",
        `/api/requests/${id}/decision`,
        {
          kind: "approve",
          work_order_id: order,
          title: "Check the outfeed bearing",
          work_type: "corrective",
          urgency: "normal",
        },
      );
      assert.equal(res.status, 200, JSON.stringify(res.body));
      return order;
    };
    const raisedOn = async (order: string, name = "Priya") => {
      const res = await call(as(name), "GET", `/api/work-orders/${order}`);
      assert.equal(res.status, 200);
      return parseWorkOrderDetail(res.body)?.work_order.request_raised_by;
    };
    const confirmed = await propose("Line Watch");
    await confirm(confirmed);
    const order = await approve(confirmed);
    const by = await raisedOn(order);
    assert.deepEqual(
      [by?.agent_name, by?.kind, by?.confirmed_by_name, by?.edited],
      ["Line Watch", "integration", "Tess Sample", false],
    );
    assert.equal(by?.raised_at, (await inTriage(confirmed))?.created_at);
    for (const path of [
      `/api/sites/${north}/work-orders`,
      `/api/assets/${filler.id}/work-orders`,
    ]) {
      const { body } = await call(as("Tess"), "GET", path);
      const row = listAt(body, "work_orders").find(
        (w) => at(w, "id") === order,
      );
      assert.equal(
        at(row, "request_raised_by", "agent_name"),
        "Line Watch",
        path,
      );
    }

    const direct = await approve(writtenId(await raise("Direct Watch")));
    assert.equal((await raisedOn(direct))?.agent_name, "Direct Watch");
    assert.equal((await raisedOn(direct))?.confirmed_by_name, null);

    // A merge copies no words, so the order it goes into stays as it was.
    const merged = writtenId(await raise("Direct Watch"));
    const own = randomUUID();
    const made = await call(
      as("Priya"),
      "POST",
      `/api/sites/${north}/work-orders`,
      {
        id: own,
        title: "Grease the outfeed",
        description: "Grease is dry",
        work_type: "corrective",
        asset_id: filler.id,
        urgency: "normal",
      },
    );
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const into = await call(
      as("Priya"),
      "POST",
      `/api/requests/${merged}/decision`,
      { kind: "merge", work_order_id: own },
    );
    assert.equal(into.status, 200, JSON.stringify(into.body));
    assert.equal(await raisedOn(own), undefined);

    // Its Activity says a program raised what the planner approved or merged.
    const raisedIn = async (record: string) => {
      const res = await call(
        { ...as("Priya"), [AUDIT_SOURCES_HEADER]: auditSources.join(",") },
        "GET",
        `/api/sites/${north}/audit?table=work_order&record=${record}`,
      );
      assert.equal(res.status, 200, JSON.stringify(res.body));
      return listAt(res.body, "entries")
        .filter((e) => at(e, "action") === "Request raised")
        .map((e) => [at(e, "actorName"), at(e, "source")]);
    };
    assert.deepEqual(await raisedIn(order), [["Line Watch", "Integration"]]);
    assert.deepEqual(await raisedIn(own), [["Direct Watch", "Integration"]]);

    const rewritten = await call(
      as("Priya"),
      "PATCH",
      `/api/work-orders/${order}`,
      { description: "Bearing at the outfeed end is worn" },
    );
    assert.equal(rewritten.status, 200, JSON.stringify(rewritten.body));
    assert.equal(await raisedOn(order), undefined);

    // A contractor guest is told the program, and no person who confirmed it.
    const invited = await call(ada, "POST", `/api/sites/${north}/guests`, {
      name: "Emery Contractor",
      email: "emery@example.test",
      ends_on: "2099-12-31",
    });
    assert.equal(invited.status, 201, JSON.stringify(invited.body));
    const joined = await call(
      {},
      "POST",
      `/api/links/${textAt(invited.body, "link", "token")}`,
      {
        device_id: randomUUID(),
        client: "phone",
        password: "correct horse battery",
      },
    );
    assert.equal(joined.status, 200, JSON.stringify(joined.body));
    who.set("Emery", {
      authorization: `Bearer ${textAt(joined.body, "token")}`,
    });
    const assigned = await call(
      as("Priya"),
      "PATCH",
      `/api/work-orders/${direct}`,
      { assignee_ids: [at(invited.body, "guest", "id")] },
    );
    assert.equal(assigned.status, 200, JSON.stringify(assigned.body));
    const told = await raisedOn(direct, "Emery");
    assert.equal(told?.agent_name, "Direct Watch");
    assert.equal(told?.confirmed_by_name, null);
  });

  it("names the program on every read of its request, decided or not, and on a phone with no signal", async () => {
    const waiting = await propose("Line Watch");
    await confirm(waiting);
    const granted = writtenId(await raise("Direct Watch"));
    const rejected = writtenId(await raise("Direct Watch"));
    const decision = await call(
      as("Priya"),
      "POST",
      `/api/requests/${rejected}/decision`,
      { kind: "reject", reason: "Already fixed" },
    );
    assert.equal(decision.status, 200, JSON.stringify(decision.body));
    const vic = await call(as("Vic"), "GET", `/api/sites/${north}/requests`);
    const listed = listAt(vic.body, "requests").map((row) => {
      const request = siteRequestOf(row);
      assert.ok(request);
      return request;
    });
    const programIds = [...programs.values()];
    const theirs = listed.filter((r) =>
      programIds.includes(r.created_by ?? ""),
    );
    assert.ok(theirs.length >= 3);
    for (const r of theirs) assert.ok(r.raised_by, `${r.state} ${r.id}`);

    const own = await withActor(h.pool, people.get("Marco") as string, (tx) =>
      createRecord(tx, "request", {
        id: randomUUID(),
        site_id: north,
        asset_id: filler.id,
        location_id: bay,
        description: "Guard rattles",
        token_hash: randomBytes(32).toString("hex"),
        device_hash: "a".repeat(64),
        ip_hash: "b".repeat(64),
        from_staff: true,
      }),
    );
    const phone = await h.device(people.get("Priya") as string, "priya-phone");
    await phone.engine.syncUntilDrained();
    const held = (id: string) =>
      siteRequestOf(phone.store.record("request", id)?.data)?.raised_by;
    assert.deepEqual(held(waiting), {
      agent_id: programs.get("Line Watch"),
      agent_name: "Line Watch",
      kind: "integration",
      confirmed_by_name: "Tess Sample",
      edited: false,
    });
    assert.equal(held(granted)?.confirmed_by_name, null);
    assert.equal(held(rejected)?.agent_name, "Direct Watch");
    const theirOwn = phone.store.record("request", own.id)?.data;
    assert.equal(theirOwn?.description, "Guard rattles");
    assert.ok(!("raised_by" in theirOwn), "a person's row gains nothing");
  });

  it("keeps a new work order a proposal whatever grants the program holds", async () => {
    await addProgram("Every Grant", ["Planner"]);
    for (const action of GRANT_ACTIONS)
      assert.equal((await grant("Every Grant", action)).status, 200, action);
    const before = await count("work_order");
    const order = await call(
      as("Every Grant"),
      "POST",
      `/api/sites/${north}/work-orders`,
      {
        id: randomUUID(),
        title: "Replace the outfeed bearing",
        work_type: "corrective",
        asset_id: filler.id,
        urgency: "normal",
        ...why,
      },
    );
    assert.equal(order.status, 202, JSON.stringify(order.body));
    assert.equal(at(order.body, "proposal", "state"), "waiting");
    const request = writtenId(await raise("Every Grant"));
    const approve = await call(
      as("Every Grant"),
      "POST",
      `/api/requests/${request}/decision`,
      {
        kind: "approve",
        title: WRONG,
        work_type: "corrective",
        ...why,
      },
    );
    assert.equal(approve.status, 202, JSON.stringify(approve.body));
    assert.equal(await count("work_order"), before);
    assert.equal((await requestRow(request)).state, "sent");
    const rejected = await call(
      as("Every Grant"),
      "POST",
      `/api/requests/${request}/decision`,
      { kind: "reject", requester_reason: "Already fixed", ...why },
    );
    assert.equal(rejected.status, 200, "the triage grant still rejects");
  });

  it("isn't covered by any earlier grant, and its own needs a role that sends requests", async () => {
    await addProgram("Old Grants", ["Planner"]);
    for (const action of GRANT_ACTIONS)
      if (action !== "sendAppRequest") await grant("Old Grants", action);
    assert.equal((await raise("Old Grants")).status, 202);
    assert.equal(
      errorOf(await grant("Report Bot")),
      "role_refused",
      "only where its role sends requests",
    );
    await grant("Old Grants");
    assert.equal((await raise("Old Grants")).status, 200);
    await grant("Old Grants", "sendAppRequest", false);
    assert.equal((await raise("Old Grants")).status, 202);
  });

  it("raises one request for a repeated request ID, over HTTP and MCP", async () => {
    const requests = await count("request");
    const id = randomUUID();
    const same = { "x-hum-request-id": id };
    const answers = await Promise.all([
      raise("Direct Watch", {}, north, same),
      raise("Direct Watch", {}, north, same),
      raise("Direct Watch", {}, north, same),
    ]);
    answers.push(await raise("Direct Watch", {}, north, same));
    for (const a of answers) assert.deepEqual(a, answers[0]);
    assert.equal(answers[0]?.status, 200);
    assert.equal(await count("request"), requests + 1);
    const other = await raise(
      "Direct Watch",
      { description: "Another problem" },
      north,
      same,
    );
    assert.equal(errorOf(other), "request_id_reused");

    const waiting = await count("agent_proposal");
    const args = {
      call_id: "belt-7",
      site_id: north,
      location_id: bay,
      description: "Water on the floor",
      ...why,
    };
    const [one, two] = await Promise.all([
      tool("propose_request", args, as("Round Bot")),
      tool("propose_request", args, as("Round Bot")),
    ]);
    assert.equal(one.isError, false, JSON.stringify(one.body));
    assert.deepEqual(one.body, two.body);
    assert.equal(await count("agent_proposal"), waiting + 1);
    const direct = { ...args, call_id: "belt-8" };
    const sent = await tool("propose_request", direct, as("Direct Watch"));
    assert.deepEqual(
      (await tool("propose_request", direct, as("Direct Watch"))).body,
      sent.body,
    );
    assert.equal(await count("request"), requests + 2);
    const made = await requestRow(writtenId(sent));
    assert.equal(made.asset_id, null);
    assert.equal(made.location_id, bay);
  });

  it("sends one request when two people confirm at once, and refuses the second", async () => {
    const id = await propose("Round Bot");
    const both = await Promise.all([
      confirm(id, {}, "Tess"),
      confirm(id, {}, "Marco"),
    ]);
    assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
    const lost = both.find((r) => r.status === 409);
    assert.equal(parseAgentProposalError(lost?.body)?.error, "already_decided");
    assert.equal((await inTriage(id))?.raised_by?.agent_name, "Round Bot");
  });

  it("sends nothing when rejected, and lets the reject be undone", async () => {
    const id = await propose("Round Bot");
    assert.equal(
      (await decide(id, "reject", { reason: "Seen already" })).status,
      200,
    );
    assert.equal((await decide(id, "undo")).status, 200);
    assert.equal((await view(id)).state, "waiting");
    await decide(id, "reject", { reason: "Seen already" });
    clock += REVIEW_UNDO_GRACE_MS + 1;
    await proposals.finalizeDue();
    assert.equal((await view(id)).state, "rejected");
    assert.equal(errorOf(await confirm(id)), "already_decided");
    assert.equal(await requestRow(id), undefined);
  });

  it("refuses what a person's request would be refused, and anything it doesn't take", async () => {
    const before = [await count("request"), await count("agent_proposal")];
    const south_asset = await makeAsset("Mixer", south);
    const cases: [object, number, string][] = [
      [{ description: "  " }, 400, "invalid"],
      [{ description: "x".repeat(MAX_REQUEST_TEXT + 1) }, 400, "invalid"],
      [{ location_id: bay }, 400, "bad_request"],
      [{ asset_id: null }, 400, "bad_request"],
      [{ photos: [] }, 400, "bad_request"],
      [{ urgency: "emergency" }, 400, "bad_request"],
      [{ email: "someone@example.test" }, 400, "bad_request"],
      [{ id: randomUUID() }, 400, "bad_request"],
      [{ asset_id: south_asset.id }, 409, "request_place_missing"],
      [{ asset_id: randomUUID() }, 409, "request_place_missing"],
      [{ reason: "" }, 400, "reason_required"],
      [
        { sources: [{ kind: "asset", id: south_asset.id }] },
        400,
        "source_refused",
      ],
    ];
    for (const program of ["Line Watch", "Direct Watch"])
      for (const [more, status, error] of cases) {
        const res = await raise(program, more);
        assert.equal(res.status, status, JSON.stringify([more, res.body]));
        assert.equal(errorOf(res), error);
        assert.ok(at(res.body, "message"), "plain words");
      }
    assert.equal(errorOf(await raise("Report Bot")), "role_refused");
    assert.equal((await raise("Line Watch", {}, south)).status, 404);
    const person = await call(
      as("Tess"),
      "POST",
      `/api/sites/${north}/requests`,
      { asset_id: filler.id, description: WRONG, ...why },
    );
    assert.equal(person.status, 404, "a person has their own way to send one");
    assert.deepEqual(
      [await count("request"), await count("agent_proposal")],
      before,
    );
  });

  it("refuses a confirm once the place is paused or retired, and keeps it waiting", async () => {
    const asset = await makeAsset("Capper");
    const id = await propose("Line Watch", { asset_id: asset.id });
    const paused = (requests_paused: boolean) =>
      withActor(h.pool, h.admin, (tx) =>
        updateRecord(tx, "asset", asset.id, { requests_paused }),
      );
    await paused(true);
    const refused = await confirm(id);
    assert.equal(refused.status, 409);
    assert.equal(
      parseAgentProposalError(refused.body)?.error,
      "request_paused",
    );
    assert.equal(
      errorOf(await raise("Line Watch", { asset_id: asset.id })),
      "request_paused",
    );
    assert.equal((await view(id)).state, "waiting");
    await paused(false);
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "asset", asset.id, { state: "retired" }),
    );
    const gone = await confirm(id);
    assert.equal(
      parseAgentProposalError(gone.body)?.error,
      "request_place_missing",
      JSON.stringify(gone.body),
    );
    assert.equal((await view(id)).state, "waiting");
    assert.equal(await requestRow(id), undefined);
    assert.equal(
      (await decide(id, "reject", { reason: "Retired" })).status,
      200,
    );
  });

  it("refuses an edit that isn't a request's words", async () => {
    const id = await propose("Round Bot");
    for (const body of [
      { edits: { description: " " } },
      { edits: { description: "x".repeat(MAX_REQUEST_TEXT + 1) } },
      { edits: { title: "Hot bearing" } },
      { urgency: "emergency" },
      { choices: { description: "now" } },
    ])
      assert.equal((await confirm(id, body)).status, 400, JSON.stringify(body));
    assert.equal(await requestRow(id), undefined);
    assert.equal((await confirm(id)).status, 200);
  });

  it("keeps it from people at another site or whose role can't send one", async () => {
    const id = await propose("Round Bot");
    assert.equal((await confirm(id, {}, "Sol")).status, 404);
    assert.equal((await confirm(id, {}, "Vic")).status, 403);
    assert.equal(
      errorOf(
        await call(
          as("Round Bot"),
          "POST",
          `/api/agent-proposals/${id}/confirm`,
          { seen: {} },
        ),
      ),
      "person_only",
      "a program never confirms its own",
    );
    const member = await h.pool.query(
      "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
      [north, people.get("Marco")],
    );
    const roles = (list: Role[]) =>
      withActor(h.pool, h.admin, (tx) =>
        updateRecord(tx, "site_member", member.rows[0].id, { roles: list }),
      );
    await roles(["Viewer"]);
    assert.equal((await confirm(id, {}, "Marco")).status, 403, "stale access");
    await roles(["Technician"]);
    assert.equal((await confirm(id, {}, "Marco")).status, 200);
  });

  it("stops at read-only and at a revoked key", async () => {
    const key = await addProgram("Stop Bot", ["Technician"]);
    await grant("Stop Bot");
    const agent = `/api/agents/${programs.get("Stop Bot")}`;
    await call(ada, "PUT", `${agent}/read-only`, { on: true });
    const before = await count("request");
    assert.equal(errorOf(await raise("Stop Bot")), "agent_read_only");
    await call(ada, "PUT", `${agent}/read-only`, { on: false });
    assert.equal((await raise("Stop Bot")).status, 200);
    await grant("Stop Bot", "sendAppRequest", false);
    const id = await propose("Stop Bot");
    await call(ada, "POST", `${agent}/keys/${key}/revoke`);
    assert.equal((await raise("Stop Bot")).status, 401);
    assert.equal((await confirm(id)).status, 200, "a person still decides it");
    assert.equal(await count("request"), before + 2);
  });

  it("lets a key read back what became of a request, as docs/api-version-1.md says", async () => {
    const setting = (request_sign_in_required: boolean) =>
      withActor(h.pool, h.admin, (tx) =>
        updateRecord(tx, "site", north, { request_sign_in_required }),
      );
    const decision = async (id: string, body: object) => {
      const res = await call(
        as("Priya"),
        "POST",
        `/api/requests/${id}/decision`,
        body,
      );
      assert.equal(res.status, 200, JSON.stringify(res.body));
    };
    /** The same read through the API and through MCP, which agree. */
    const both = async (
      name: string,
      path: string,
      toolName: string,
      args: object,
    ) => {
      const res = await call(as(name), "GET", path);
      const said = await tool(toolName, args, as(name));
      assert.equal(said.isError, res.status !== 200, `${name} ${path}`);
      assert.deepEqual(said.body, res.body, `${name} ${path}`);
      return res;
    };
    await setting(true);
    await addProgram("Read Tech", ["Technician"]);
    await addProgram("Read Requester", ["Requester"]);
    for (const raiser of ["Read Tech", "Read Requester"])
      for (const granted of [false, true]) {
        await grant(raiser, "sendAppRequest", granted);
        const ids: string[] = [];
        for (const _ of ["approved", "rejected"]) {
          const sent = await raise(raiser);
          const id = granted ? writtenId(sent) : proposalId(sent);
          if (!granted) assert.equal((await confirm(id)).status, 200);
          ids.push(id);
        }
        const [approved = "", rejected = ""] = ids;
        const order = randomUUID();
        await decision(approved, {
          kind: "approve",
          work_order_id: order,
          title: WRONG,
          work_type: "corrective",
          urgency: "normal",
        });
        await decision(rejected, { kind: "reject", reason: "Already fixed" });
        const said = await call(as("Priya"), "POST", "/api/comments", {
          id: randomUUID(),
          table: "request",
          record: approved,
          body: "We come at noon",
          mentions: [],
          to_requester: true,
          photos: [],
        });
        assert.equal(said.status, 201, JSON.stringify(said.body));

        for (const reader of [raiser, "Report Bot"]) {
          const requester = reader === "Read Requester";
          const request = (id: string) =>
            both(reader, `/api/sites/${north}/requests/${id}`, "get_request", {
              site_id: north,
              request_id: id,
            });
          const yes = at((await request(approved)).body, "request");
          assert.equal(at(yes, "state"), "approved");
          assert.equal(at(yes, "work_order_id"), requester ? null : order);
          const no = at((await request(rejected)).body, "request");
          assert.equal(at(no, "state"), "rejected");
          assert.equal(at(no, "reject_reason"), "Already fixed");
          const people = JSON.stringify([yes, no]);
          assert.equal(people.includes("Sample"), !requester, people);

          const work = await both(
            reader,
            `/api/work-orders/${order}`,
            "get_work_order",
            { work_order_id: order },
          );
          assert.equal(work.status, requester ? 404 : 200);
          if (!requester)
            assert.equal(at(work.body, "work_order", "status"), "to_plan");

          const comments = await both(
            reader,
            `/api/comments?table=request&record=${approved}`,
            "list_comments",
            { record_type: "request", record_id: approved },
          );
          assert.deepEqual(
            listAt(comments.body, "versions").map((v) => at(v, "body")),
            ["We come at noon"],
          );
          const own = await call(
            as(reader),
            "GET",
            `/api/sites/${north}/my-requests`,
          );
          assert.equal(errorOf(own), "person_only");
        }
      }
    const others = await call(
      as("Read Requester"),
      "GET",
      `/api/sites/${north}/requests`,
    );
    assert.deepEqual(
      new Set(
        listAt(others.body, "requests").map((row) => at(row, "created_by")),
      ),
      new Set([programs.get("Read Requester")]),
      "a Requester's key reads its own only",
    );
    await setting(false);
  });

  it("lets a Requester's program raise one only where the site requires sign-in", async () => {
    const setting = (request_sign_in_required: boolean) =>
      withActor(h.pool, h.admin, (tx) =>
        updateRecord(tx, "site", north, { request_sign_in_required }),
      );
    await setting(true);
    await addProgram("Desk Bot", ["Requester"]);
    const same = { "x-hum-request-id": "desk-1" };
    const first = await raise("Desk Bot", {}, north, same);
    assert.equal(first.status, 202, JSON.stringify(first.body));
    assert.deepEqual(await raise("Desk Bot", {}, north, same), first);
    const id = proposalId(first);
    assert.equal((await confirm(id)).status, 200);
    assert.equal((await requestRow(id)).from_staff, false);

    await grant("Desk Bot");
    const sent = [];
    for (let i = 0; i < 6; i++) sent.push((await raise("Desk Bot")).status);
    assert.equal(sent[0], 200);
    assert.equal(sent.at(-1), 429, "a Requester's hourly limit");
    await setting(false);
    assert.equal(errorOf(await raise("Desk Bot")), "role_refused");
  });

  it("keeps older clients whole: none sees the new kind, grant or write", async () => {
    const id = await propose("Round Bot");
    const queue = `/api/sites/${north}/agent-proposals`;
    const get = (path: string, headers: Headers, name = "Tess") =>
      call({ ...as(name), ...headers }, "GET", path);
    assert.equal((await get(queue, {})).status, 403, "as before #1472");
    for (const old of [{}, READINGS_CLIENT]) {
      const res = await get(queue, old, "Priya");
      assert.equal(res.status, 200);
      assert.ok(!JSON.stringify(res.body).includes("request_create"));
      parseAgentProposalQueue(res.body);
      assert.equal((await get(`/api/agent-proposals/${id}`, old)).status, 404);
      const program = await call(
        { ...ada, ...old },
        "GET",
        `/api/agents/${programs.get("Direct Watch")}`,
      );
      assert.equal(program.status, 200);
      assert.ok(!JSON.stringify(program.body).includes("sendAppRequest"));
      assert.ok(!JSON.stringify(program.body).includes('"description"'));
    }
    assert.equal((await get(queue, READINGS_CLIENT)).status, 200);
    const waiting = async (headers: Headers) =>
      Number(
        at(
          (await get(`/api/notifications/waiting?site=${north}`, headers)).body,
          "agent_proposals",
          "count",
        ),
      );
    assert.ok((await waiting(NEW_CLIENT)) > (await waiting(READINGS_CLIENT)));
    // The full value counts in any order, and without spaces or with them.
    const { request_create: _, ...rest } = Object.fromEntries(
      agentWrites.map((kind) => [kind, kind]),
    );
    const older = Object.keys(rest).join();
    const whole = await get(queue, NEW_CLIENT);
    assert.ok(JSON.stringify(whole.body).includes(id));
    for (const value of [
      [...agentWrites].reverse().join(),
      ["request_create", ...Object.keys(rest)].join(", "),
    ]) {
      const any = { [AGENT_WRITES_HEADER]: value };
      assert.deepEqual((await get(queue, any)).body, whole.body, value);
      assert.equal(await waiting(any), await waiting(NEW_CLIENT), value);
    }
    const before1475 = { [AGENT_WRITES_HEADER]: older };
    assert.ok(
      !JSON.stringify((await get(queue, before1475)).body).includes(
        "request_create",
      ),
    );
    assert.equal(
      (await waiting(NEW_CLIENT)) - (await waiting(before1475)),
      await count(
        `agent_proposal WHERE site_id = '${north}' AND kind = 'request_create'
           AND status = 'waiting' AND pending IS NULL`,
      ),
    );
    const seen = await call(
      { ...ada, ...NEW_CLIENT },
      "GET",
      `/api/agents/${programs.get("Direct Watch")}`,
    );
    assert.ok(JSON.stringify(seen.body).includes("sendAppRequest"));
    assert.ok(JSON.stringify(seen.body).includes('"description"'));
  });

  it("reviews granted request intake after site opt-in, through REST and MCP (#1806)", async (t) => {
    await addProgram("Intake Robot", ["Planner"]);
    assert.equal((await grant("Intake Robot", "triageRequests")).status, 200);
    assert.equal((await grant("Intake Robot")).status, 200);
    await addProgram("South Intake", ["Technician"], "integration", south);
    assert.equal(
      (await grant("South Intake", "sendAppRequest", true, south)).status,
      200,
    );
    const tech = as("Direct Watch");
    const planner = as("Intake Robot");
    const create = {
      asset_id: filler.id,
      description: "Guide roller squeaks",
      ...why,
    };
    const legacy = await raise("Direct Watch", create);
    assert.equal(legacy.status, 200);
    const legacyRequest = writtenId(legacy);
    const legacyDecision = {
      kind: "reject",
      requester_reason: "The roller was replaced.",
      ...why,
    };
    const legacyPath = `/api/requests/${legacyRequest}/decision`;
    const agentPath = `/api/agents/${programs.get("Intake Robot")}`;
    const readGrant = async (headers: Record<string, string> = NEW_CLIENT) => {
      const result = await call({ ...ada, ...headers }, "GET", agentPath);
      assert.equal(result.status, 200);
      return listAt(result.body, "grants").find(
        (site) => at(site, "site_id") === north,
      );
    };
    const readCount = async (headers: Record<string, string> = NEW_CLIENT) => {
      const result = await call(
        { ...ada, ...headers },
        "GET",
        `/api/people?site=${north}&include=not_invited`,
      );
      assert.equal(result.status, 200);
      return listAt(result.body, "agents").find(
        (agent) => at(agent, "id") === programs.get("Intake Robot"),
      );
    };
    const readRail = async (id: string, reader = "Priya") => {
      const result = await call(
        { ...as(reader), ...NEW_CLIENT },
        "GET",
        `/api/agent-proposals/${id}`,
      );
      assert.equal(result.status, 200);
      assert.deepEqual(Object.keys(result.body as object).sort(), [
        "earlier",
        "effective_grant_count",
        "proposal",
      ]);
      return parseAgentProposalDetail(result.body);
    };
    const configuredGrants = (site: unknown) =>
      listAt(site, "grants").map((grant) => at(grant, "action"));
    const legacyGrant = await readGrant();
    assert.deepEqual(configuredGrants(legacyGrant), [
      "sendAppRequest",
      "triageRequests",
    ]);
    assert.deepEqual(configuredGrants(await readGrant({})), ["triageRequests"]);
    assert.equal(
      Object.hasOwn(legacyGrant as object, "reviewed_actions"),
      false,
    );
    assert.equal(at(await readCount(), "grant_count"), 2);
    assert.equal(at(await readCount({}), "grant_count"), 1);
    const legacyApproval = await call(planner, "POST", legacyPath, {
      kind: "approve",
      title: "Inspect guide roller",
      work_type: "corrective",
      ...why,
    });
    assert.equal(legacyApproval.status, 202);
    const legacyProposal = proposalId(legacyApproval);
    assert.equal((await readRail(legacyProposal)).effective_grant_count, 2);
    const noGrant = await propose("Line Watch");
    assert.equal((await readRail(noGrant, "Tess")).effective_grant_count, 0);
    const pause = (on: boolean) =>
      call(ada, "PUT", `${agentPath}/read-only`, { on });
    assert.equal((await pause(true)).status, 200);
    assert.equal((await readRail(legacyProposal)).effective_grant_count, 0);
    assert.equal((await pause(false)).status, 200);

    assert.equal(
      (await call(planner, "POST", legacyPath, legacyDecision)).status,
      200,
    );
    t.diagnostic(`V1 request and rejection: ${legacyRequest}`);

    reviewedSite = north;
    try {
      const reviewedGrant = await readGrant();
      assert.deepEqual(
        listAt(reviewedGrant, "grants"),
        listAt(legacyGrant, "grants"),
      );
      assert.ok(
        listAt(reviewedGrant, "reviewed_actions").includes("triageRequests"),
      );
      const reviewedCount = await readCount();
      assert.equal(at(reviewedCount, "grant_count"), 2);
      assert.equal(at(reviewedCount, "effective_grant_count"), 0);
      const olderCount = await readCount({});
      assert.equal(at(olderCount, "grant_count"), 1);
      assert.equal(at(olderCount, "effective_grant_count"), 0);
      assert.deepEqual(configuredGrants(await readGrant({})), [
        "triageRequests",
      ]);
      const restricted = await call(
        { ...as("Priya"), ...NEW_CLIENT },
        "GET",
        agentPath,
      );
      assert.ok(!JSON.stringify(restricted.body).includes("reviewed_actions"));
      const unchangedSite = await raise(
        "South Intake",
        { asset_id: null, location_id: southBay },
        south,
      );
      assert.equal(unchangedSite.status, 200);
      t.diagnostic(`V1 non-opted site request: ${writtenId(unchangedSite)}`);
      const alreadyDecided = await call(planner, "POST", legacyPath, {
        ...legacyDecision,
        accept_proposal: true,
      });
      assert.equal(alreadyDecided.status, 409);
      assert.equal(errorOf(alreadyDecided), "request_decided");
      const creates = await count("request");
      const pending = await count("agent_proposal");
      const refused = await raise("Direct Watch", create);
      assert.equal(refused.status, 406);
      assert.equal(errorOf(refused), "proposal_client_required");
      const mcpCreate = {
        ...create,
        site_id: north,
        call_id: "issue-1806-create",
      };
      const incompatible = await tool("propose_request", mcpCreate, tech);
      assert.equal(incompatible.isError, true);
      assert.equal(errorOf(incompatible), "proposal_client_required");
      assert.equal(await count("request"), creates);
      assert.equal(await count("agent_proposal"), pending);

      async function report(description: string) {
        const args = {
          ...mcpCreate,
          description,
          call_id: randomUUID(),
          accept_proposal: true,
        };
        const first = await tool("propose_request", args, tech);
        assert.equal(first.isError, false, JSON.stringify(first.body));
        assert.deepEqual(await tool("propose_request", args, tech), first);
        const request = proposalId(first);
        assert.equal(await requestRow(request), undefined);
        assert.equal((await confirm(request, {}, "Vic")).status, 403);
        assert.equal((await confirm(request, {}, "Sol")).status, 404);
        const result = await confirm(request);
        assert.equal(result.status, 200, JSON.stringify(result.body));
        assert.equal(
          (await requestRow(request)).created_by,
          programs.get("Direct Watch"),
        );
        t.diagnostic(`MCP create ${args.call_id}: ${request}`);
        return request;
      }

      const approve = await report("Roller squeaks under load");
      assert.equal(await count("agent_proposal"), pending + 1);
      assert.equal(await count("request"), creates + 1);
      const body = {
        ...why,
        kind: "approve",
        title: "Inspect guide roller",
        work_type: "corrective",
        urgency: "high",
        accept_proposal: true,
      };
      const approvePath = `/api/requests/${approve}/decision`;
      const operation = randomUUID();
      const headers = { ...planner, "x-hum-request-id": operation };
      assert.equal((await call(tech, "POST", approvePath, body)).status, 403);
      const approval = await call(headers, "POST", approvePath, body);
      assert.equal(approval.status, 202, JSON.stringify(approval.body));
      const order = proposalId(approval);
      assert.deepEqual(
        await call(headers, "POST", approvePath, body),
        approval,
      );
      assert.equal((await requestRow(approve)).state, "sent");
      assert.equal(await count(`work_order WHERE id = '${order}'`), 0);
      const rail = await readRail(order);
      assert.equal(rail.effective_grant_count, 0);
      const preview = rail.proposal;
      const missing = await confirm(order, { seen: preview.seen }, "Priya");
      assert.equal(missing.status, 400);
      assert.equal(at(missing.body, "field"), "urgency");
      const choice = preview.urgency?.options.find(
        (o) => o.urgency === "normal",
      );
      assert.ok(choice);
      assert.equal(
        (
          await confirm(
            order,
            {
              seen: preview.seen,
              urgency: choice.urgency,
              priority: choice.priority,
            },
            "Priya",
          )
        ).status,
        200,
      );
      assert.equal((await requestRow(approve)).state, "approved");
      assert.equal(
        await count(`work_order WHERE id = '${order}' AND urgency = 'normal'`),
        1,
      );
      t.diagnostic(`REST approve ${operation}: ${order}`);

      for (const kind of ["merge", "reject"] as const) {
        const request = await report(`Roller inspection follow-up for ${kind}`);
        const triage =
          kind === "merge"
            ? { work_order_id: order }
            : { requester_reason: "No defect found on inspection." };
        const args = {
          ...why,
          ...triage,
          request_id: request,
          kind,
          call_id: randomUUID(),
        };
        const before = await count("agent_proposal");
        const refused = await tool("propose_triage", args, planner);
        assert.equal(refused.isError, true);
        assert.equal(errorOf(refused), "proposal_client_required");
        assert.equal(await count("agent_proposal"), before);
        assert.equal((await requestRow(request)).state, "sent");
        const accepted = {
          ...args,
          call_id: randomUUID(),
          accept_proposal: true,
        };
        const result = await tool("propose_triage", accepted, planner);
        assert.equal(result.isError, false, JSON.stringify(result.body));
        assert.deepEqual(
          await tool("propose_triage", accepted, planner),
          result,
        );
        assert.equal(await count("agent_proposal"), before + 1);
        const proposal = proposalId(result);
        const preview = await view(proposal, "Priya");
        assert.equal(
          (await confirm(proposal, { seen: preview.seen }, "Priya")).status,
          200,
        );
        assert.equal((await requestRow(request)).state, "sent");
        clock += REVIEW_UNDO_GRACE_MS + 1;
        await proposals.finalizeDue();
        assert.equal(
          (await requestRow(request)).state,
          kind === "merge" ? "merged" : "rejected",
        );
        t.diagnostic(
          `MCP ${kind} ${accepted.call_id}: ${proposal}, request ${request}`,
        );
      }
    } finally {
      reviewedSite = undefined;
    }
  });
});
