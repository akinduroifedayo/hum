import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type AddAgentRequest,
  parseAgentOwnProposals,
  parseAgentProposalDecision,
  parseAgentProposalDetail,
  parseAgentWithKey,
  parseRecordProposals,
  type Role,
} from "@hum/session";
import { createAgentsService } from "../src/agents.ts";
import { createAiService, loadAiConfig } from "../src/ai.ts";
import { createApp } from "../src/app.ts";
import { createAssetTypesService } from "../src/asset-types.ts";
import { createTimeSheetExports } from "../src/time-sheet-exports.ts";
import { REVIEW_UNDO_GRACE_MS } from "../src/undo-time.ts";
import {
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

// Outside agents add and edit assets and locations, and triage requests
// (#575): each kind waits for a person whose role could make it by hand,
// or is written at once under an Admin's grant. A triage approve always
// waits, since a person picks its urgency. Undo runs on an injected clock.
// Agent keys stay in memory and are never printed.

type Headers = Record<string, string>;
// biome-ignore lint/suspicious/noExplicitAny: test answers vary by route
type Answer = any;

describe("outside agents' asset, location and triage proposals (#575)", () => {
  let h: SyncHarness;
  let app: ReturnType<typeof createApp>;
  let proposals: ReturnType<typeof services>["agentProposals"];
  let clock = Date.now();
  let ada: Headers;
  let north: string;
  let bay: string;
  let filler: string;
  let pumpType: string;
  const people = new Map<string, string>();
  const tokens = new Map<string, Headers>();
  const agents = new Map<string, string>();
  const keys = new Map<string, Headers>();

  const id = (who: string) => people.get(who) as string;
  const as = (who: string) => (tokens.get(who) ?? keys.get(who)) as Headers;
  const why = { reason: "Seen on the last three rounds" };

  async function call(
    who: Headers,
    method: string,
    path: string,
    body?: unknown,
  ) {
    const res = await app.request(
      `http://hum.test${path}`,
      {
        method,
        headers: { "content-type": "application/json", ...who },
        body: body === undefined ? undefined : JSON.stringify(body),
      },
      { incoming: { socket: { remoteAddress: "192.0.2.10" } } },
    );
    const text = await res.text();
    return {
      status: res.status,
      body: (text ? JSON.parse(text) : null) as Answer,
    };
  }

  /** Adds an agent and keeps its key in memory only. */
  async function addAgent(name: string, sites: AddAgentRequest["sites"]) {
    const res = await app.request("http://hum.test/api/agents", {
      method: "POST",
      headers: { "content-type": "application/json", ...ada },
      body: JSON.stringify({
        name,
        acts_for_id: null,
        sites,
        company_role: null,
      }),
    });
    assert.equal(res.status, 201, `adding ${name}`);
    const added = parseAgentWithKey(await res.json());
    agents.set(name, added.agent.id);
    keys.set(name, { authorization: `Bearer ${added.key.key}` });
  }

  async function grant(agent: string, action: string) {
    const res = await call(
      ada,
      "PUT",
      `/api/agents/${agents.get(agent)}/grants`,
      {
        site_id: north,
        action,
        on: true,
      },
    );
    assert.equal(res.status, 200, JSON.stringify(res.body));
  }

  const member = (who: string, roles: Role[]) =>
    withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: north,
        person_id: id(who),
        roles,
      }),
    );

  const made = (table: "asset" | "location", fields: object) =>
    withActor(h.pool, h.admin, async (tx) => {
      const row = await createRecord(tx, table, { site_id: north, ...fields });
      return row.id as string;
    });

  /** A Sent request; by Rita's own account when `own`, else by someone with none. Its status-page token. */
  async function sentRequest(own = false) {
    const request = randomUUID();
    const token = randomBytes(16).toString("base64url");
    await withActor(h.pool, own ? id("Rita") : `request:${request}`, (tx) =>
      createRecord(tx, "request", {
        id: request,
        site_id: north,
        asset_id: filler,
        location_id: bay,
        description: "Guard on the labeller is loose",
        token_hash: createHash("sha256").update(token).digest("hex"),
        device_hash: "b".repeat(64),
        ip_hash: "b".repeat(64),
      }),
    );
    return { request, token };
  }

  async function newOrder(title: string) {
    const res = await call(
      as("Priya"),
      "POST",
      `/api/sites/${north}/work-orders`,
      {
        asset_id: filler,
        location_id: null,
        title,
        work_type: "corrective",
        sub_type_id: null,
        description: null,
        estimated_hours: 2,
        urgency: "normal",
      },
    );
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return res.body.work_order.id as string;
  }

  /** An agent's call that must wait for a person; the proposal's id. */
  async function proposed(
    agent: string,
    method: string,
    path: string,
    body: object,
  ) {
    const res = await call(as(agent), method, path, { ...why, ...body });
    assert.equal(res.status, 202, JSON.stringify(res.body));
    return res.body.proposal.id as string;
  }

  const triage = (agent: string, request: string, body: object) =>
    proposed(agent, "POST", `/api/requests/${request}/decision`, body);

  async function viewOf(who: string, proposal: string) {
    const res = await call(as(who), "GET", `/api/agent-proposals/${proposal}`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return parseAgentProposalDetail(res.body).proposal;
  }

  async function confirm(who: string, proposal: string, body: object = {}) {
    const view = await viewOf(who, proposal);
    return call(as(who), "POST", `/api/agent-proposals/${proposal}/confirm`, {
      seen: view.seen,
      ...body,
    });
  }

  /** Moves Hum's clock past the Undo, then writes what is due. */
  const pastUndo = async () => {
    clock += REVIEW_UNDO_GRACE_MS + 1;
    return proposals.finalizeDue();
  };

  const kinds = async (record: string) =>
    (
      await h.pool.query<{ kind: string }>(
        "SELECT kind FROM hum_event WHERE record_id = $1 ORDER BY created_at, id",
        [record],
      )
    ).rows.map((r) => r.kind);

  const requestRow = async (request: string) =>
    (
      await h.pool.query<{
        state: string;
        work_order_id: string | null;
        reject_reason: string | null;
      }>(
        "SELECT state, work_order_id, reject_reason FROM request WHERE id = $1",
        [request],
      )
    ).rows[0];

  const assetDetail = async (who: string, asset: string) => {
    const res = await call(as(who), "GET", `/api/assets/${asset}`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body.asset;
  };

  const locationRow = async (who: string, location: string) => {
    const res = await call(as(who), "GET", `/api/sites/${north}/locations`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body.locations.find((l: { id: string }) => l.id === location);
  };

  const fieldsOf = (marks: { field: string }[] | undefined) =>
    (marks ?? []).map((m) => m.field).sort();

  /** The agent's own read of one of its proposals, as `list_my_proposals` gives it. */
  async function ownView(agent: string, proposal: string) {
    const res = await call(as(agent), "GET", "/api/agent-proposals/mine");
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const own = parseAgentOwnProposals(res.body).proposals.find(
      (p) => p.id === proposal,
    );
    assert.ok(own, proposal);
    return own;
  }

  /** A record's grant marks as `[field, agent, time]`, by field. */
  const grantMarks = (record: {
    agent_grant_fields?: { field: string; agent_name: string; at: string }[];
  }) =>
    (record.agent_grant_fields ?? [])
      .map((m) => [m.field, m.agent_name, m.at])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0])));

  /** When a record's insert entry was written. */
  const createdAt = async (table: string, record: string) =>
    (
      await h.pool.query<{ at: Date }>(
        `SELECT created_at AS at FROM audit_entry
         WHERE table_name = $1 AND record_id = $2 AND action = 'create'`,
        [table, record],
      )
    ).rows[0]?.at.toISOString();

  /** The priority Hum shows for an urgency on a triage approve. */
  async function priorityFor(who: string, proposal: string, urgency: string) {
    const view = await viewOf(who, proposal);
    const option = view.urgency?.options.find((o) => o.urgency === urgency);
    assert.ok(option, JSON.stringify(view.urgency));
    return option.priority;
  }

  const retire = (asset: string) =>
    call(as("Mona"), "POST", `/api/assets/${asset}/retire`, {
      reason: "Replaced",
      children: "move_up",
      child_ids: [],
    });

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
        timeSheetExports: createTimeSheetExports({ pool: h.appPool }),
        assetTypes: createAssetTypesService({ pool: h.appPool }),
        // Site AI off, as on an install with no HUM_AI_CONFIG.
        ai: createAiService({
          pool: h.appPool,
          config: loadAiConfig({}),
          fetch: async () => {
            throw new Error("no AI provider here");
          },
        }),
      },
    });
    ada = h.bearer((await h.signIn(h.admin)).token);
    north = (await h.createSite("North Works", [])).id;
    bay = await made("location", { name: "Bay 2" });
    filler = await made("asset", { name: "Filler F-12", location_id: bay });
    const types = await h.pool.query<{ id: string }>(
      "SELECT id FROM asset_type WHERE name = 'Pump'",
    );
    pumpType = types.rows[0]?.id as string;
    const staff: [string, string, Role][] = [
      ["Priya", "Priya Nair", "Planner"],
      ["Lena", "Lena Okafor", "Planner"],
      ["Mona", "Mona Berg", "Manager"],
      ["Rita", "Rita Vance", "Requester"],
      ["Dana", "Dana Reyes", "Technician"],
      ["Vic", "Vic Moreau", "Viewer"],
    ];
    for (const [who, name, role] of staff) {
      people.set(who, await h.person(name));
      tokens.set(who, h.bearer((await h.signIn(id(who))).token));
      await member(who, [role]);
    }
    await addAgent("Plant Copilot", [{ site_id: north, roles: ["Planner"] }]);
    await addAgent("Grant Bot", [{ site_id: north, roles: ["Planner"] }]);
    await addAgent("Paused Bot", [{ site_id: north, roles: ["Planner"] }]);
    await addAgent("Round Bot", [{ site_id: north, roles: ["Technician"] }]);
    for (const action of [
      "editAssetsAndLocations",
      "triageRequests",
      "editWorkOrders",
    ])
      await grant("Grant Bot", action);
    const paused = await call(
      ada,
      "PUT",
      `/api/agents/${agents.get("Paused Bot")}/read-only`,
      { on: true },
    );
    assert.equal(paused.status, 200, JSON.stringify(paused.body));
  });
  after(() => h.close());

  it("proposes, confirms and grants an asset create; the confirmed one marks its fields, its link opens it, and edits go through the person's form checks", async () => {
    const asset = randomUUID();
    const body = { id: asset, name: "Labeller L-2", location_id: bay };
    await proposed("Plant Copilot", "POST", `/api/sites/${north}/assets`, body);
    assert.equal(
      (await h.pool.query("SELECT 1 FROM asset WHERE id = $1", [asset]))
        .rowCount,
      0,
      "nothing is written while it waits",
    );
    const queue = await call(
      as("Priya"),
      "GET",
      `/api/sites/${north}/agent-proposals`,
    );
    assert.ok(
      queue.body.proposals.some((p: { id: string }) => p.id === asset),
      "it waits in the tab",
    );
    const blank = await confirm("Priya", asset, { edits: { name: " " } });
    assert.equal(blank.status, 400, JSON.stringify(blank.body));
    assert.deepEqual([blank.body.error, blank.body.field], ["invalid", "name"]);
    const done = await confirm("Priya", asset);
    assert.equal(done.status, 200, JSON.stringify(done.body));
    const decision = parseAgentProposalDecision(done.body);
    assert.equal(decision.proposal.state, "confirmed");
    assert.equal(decision.record?.target, "asset");
    assert.equal(decision.record?.id, asset);
    const opened = await assetDetail("Vic", asset);
    assert.equal(opened.name, "Labeller L-2");
    assert.equal(opened.code, decision.record?.code);
    assert.ok(fieldsOf(opened.agent_fields).includes("name"));

    const granted = randomUUID();
    const written = await call(
      as("Grant Bot"),
      "POST",
      `/api/sites/${north}/assets`,
      { ...why, id: granted, name: "Labeller L-3", location_id: bay },
    );
    assert.equal(written.status, 200, JSON.stringify(written.body));
    assert.equal(written.body.written.target, "asset");
    assert.equal(written.body.written.record_id, granted);
    const made = await assetDetail("Vic", granted);
    assert.equal(made.name, "Labeller L-3");
    // Each value the create wrote is marked, its default state too; never the code.
    const at = await createdAt("asset", granted);
    assert.deepEqual(grantMarks(made), [
      ["location_id", "Grant Bot", at],
      ["name", "Grant Bot", at],
      ["state", "Grant Bot", at],
    ]);
    assert.deepEqual(opened.agent_grant_fields, [], "a confirmed create");
    const renamed = await call(as("Priya"), "PATCH", `/api/assets/${granted}`, {
      name: "Labeller L-3b",
    });
    assert.equal(renamed.status, 200, JSON.stringify(renamed.body));
    assert.deepEqual(grantMarks(await assetDetail("Vic", granted)), [
      ["location_id", "Grant Bot", at],
      ["state", "Grant Bot", at],
    ]);
    const own = await call(as("Priya"), "POST", `/api/sites/${north}/assets`, {
      name: "Labeller L-4",
      location_id: bay,
    });
    assert.equal(own.status, 201, JSON.stringify(own.body));
    assert.deepEqual(
      (await assetDetail("Vic", own.body.asset.id)).agent_grant_fields,
      [],
    );
  });

  it("copies the type's default PMs on a granted asset create, as a person's create does", async () => {
    const asset = randomUUID();
    const res = await call(
      as("Grant Bot"),
      "POST",
      `/api/sites/${north}/assets`,
      {
        ...why,
        id: asset,
        name: "Feed pump FP-1",
        location_id: bay,
        asset_type_id: pumpType,
      },
    );
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const pms = await h.pool.query<{ title: string }>(
      "SELECT title FROM pm WHERE asset_id = $1 ORDER BY copied_position",
      [asset],
    );
    assert.deepEqual(
      pms.rows.map((p) => p.title),
      ["Pump inspection", "Pump yearly service"],
    );
  });

  it("lists only the fields an asset create's agent filled in", async () => {
    const asset = randomUUID();
    await proposed("Plant Copilot", "POST", `/api/sites/${north}/assets`, {
      ...why,
      id: asset,
      name: "Labeller L-9",
      location_id: bay,
    });
    const queue = await call(
      as("Priya"),
      "GET",
      `/api/sites/${north}/agent-proposals`,
    );
    assert.deepEqual(
      queue.body.proposals.find((p: { id: string }) => p.id === asset).fields,
      ["name", "state", "location_id"],
    );
  });

  it("asks for a choice only on the asset field whose value differs from the proposal", async () => {
    const asset = await made("asset", { name: "Sealer S-1", location_id: bay });
    const proposal = await proposed(
      "Plant Copilot",
      "PATCH",
      `/api/assets/${asset}`,
      { ...why, make: "Northfan", model: "NF-2" },
    );
    const edited = await call(as("Priya"), "PATCH", `/api/assets/${asset}`, {
      make: "Northfan",
      model: "NF-3",
    });
    assert.equal(edited.status, 200, JSON.stringify(edited.body));
    const view = await viewOf("Priya", proposal);
    assert.deepEqual(
      view.rows.map((r) => [r.field, r.changed_since !== null]),
      [
        ["make", false],
        ["model", true],
      ],
    );
    const unchosen = await confirm("Priya", proposal);
    assert.deepEqual([unchosen.status, unchosen.body.field], [400, "choices"]);
    const chosen = await confirm("Priya", proposal, {
      choices: { model: "proposed" },
    });
    assert.equal(chosen.status, 200, JSON.stringify(chosen.body));
  });

  it("proposes, confirms after Undo and grants an asset change, with confirmed and grant marks", async () => {
    const asset = await made("asset", { name: "Capper C-3", location_id: bay });
    const proposal = await proposed(
      "Plant Copilot",
      "PATCH",
      `/api/assets/${asset}`,
      { name: "Capper C-3 (rebuilt)" },
    );
    assert.equal((await assetDetail("Vic", asset)).name, "Capper C-3");
    const blank = await confirm("Priya", proposal, { edits: { name: "" } });
    assert.equal(blank.status, 400, JSON.stringify(blank.body));
    assert.equal(blank.body.error, "invalid");
    const done = await confirm("Priya", proposal);
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal((await assetDetail("Vic", asset)).name, "Capper C-3");
    assert.ok((await pastUndo()) >= 1);
    const after = await assetDetail("Vic", asset);
    assert.equal(after.name, "Capper C-3 (rebuilt)");
    assert.deepEqual(fieldsOf(after.agent_fields), ["name"]);

    const granted = await call(
      as("Grant Bot"),
      "PATCH",
      `/api/assets/${asset}`,
      {
        ...why,
        make: "Krones",
      },
    );
    assert.equal(granted.status, 200, JSON.stringify(granted.body));
    const marked = await assetDetail("Vic", asset);
    assert.equal(marked.make, "Krones");
    assert.deepEqual(fieldsOf(marked.agent_grant_fields), ["make"]);
    assert.equal(marked.agent_grant_fields[0].agent_name, "Grant Bot");
  });

  /** A new asset type with a live `Stroke rate` and a removed `Liner`, and an asset holding both. */
  async function pressWithRemovedField(typeName: string, assetName: string) {
    const added = await call(ada, "POST", `/api/sites/${north}/asset-types`, {
      name: typeName,
      drawing: null,
    });
    assert.equal(added.status, 201, JSON.stringify(added.body));
    let type = added.body.type;
    for (const field of [
      { name: "Stroke rate", kind: "number", required: false, unit: "spm" },
      { name: "Liner", kind: "text", required: false },
    ]) {
      const res = await call(
        ada,
        "PATCH",
        `/api/sites/${north}/asset-types/${type.id}`,
        { version: type.version, command: { kind: "add-field", field } },
      );
      assert.equal(res.status, 200, JSON.stringify(res.body));
      type = res.body.type;
    }
    const [stroke, liner] = type.fields.map((f: { id: string }) => f.id);
    const asset = await made("asset", {
      name: assetName,
      location_id: bay,
      asset_type_id: type.id,
      field_values: { [stroke]: 40, [liner]: "Bronze" },
    });
    const removed = await call(
      ada,
      "PATCH",
      `/api/sites/${north}/asset-types/${type.id}`,
      {
        version: type.version,
        command: { kind: "remove-field", fieldId: liner },
      },
    );
    assert.equal(removed.status, 200, JSON.stringify(removed.body));
    return { asset, stroke: stroke as string };
  }

  it("shows each side's extra fields by their own type's names, a removed field's too, and never an id", async () => {
    const { asset } = await pressWithRemovedField("Crimper", "Crimper K-1");
    const pump = await call(
      ada,
      "GET",
      `/api/sites/${north}/asset-types/${pumpType}`,
    );
    assert.equal(pump.status, 200, JSON.stringify(pump.body));
    const flow = pump.body.type.fields.find(
      (f: { name: string }) => f.name === "Flow rate",
    ).id;
    const proposal = await proposed(
      "Plant Copilot",
      "PATCH",
      `/api/assets/${asset}`,
      { asset_type_id: pumpType, field_values: { [flow]: 45 } },
    );
    const row = (await viewOf("Priya", proposal)).rows.find(
      (r) => r.field === "field_values",
    );
    const labels = (v: { parts?: { label: string }[] } | null | undefined) =>
      (v?.parts ?? []).map((p) => p.label);
    assert.deepEqual(
      {
        base: labels(row?.base),
        now: labels(row?.now),
        proposed: labels(row?.proposed),
      },
      {
        base: ["Stroke rate", "Liner"],
        now: ["Stroke rate", "Liner"],
        proposed: ["Flow rate"],
      },
    );
  });

  it("marks no extra fields confirmed when the person keeps the live values and a removed field holds one", async () => {
    const { asset, stroke } = await pressWithRemovedField("Baler", "Baler B-1");
    const proposal = await proposed(
      "Plant Copilot",
      "PATCH",
      `/api/assets/${asset}`,
      { name: "Baler B-1 (rebuilt)", field_values: { [stroke]: 55 } },
    );
    const done = await confirm("Priya", proposal, {
      edits: { field_values: { [stroke]: 40 } },
    });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    await pastUndo();
    const after = await assetDetail("Vic", asset);
    assert.equal(after.name, "Baler B-1 (rebuilt)");
    assert.deepEqual(fieldsOf(after.agent_fields), ["name"]);
  });

  it("refuses the main photo to an agent as a person's, under a grant too, and keeps nothing", async () => {
    const asset = await made("asset", { name: "Mixer M-1", location_id: bay });
    // Alone, and riding along with a field an agent may change.
    for (const agent of ["Plant Copilot", "Grant Bot"])
      for (const with_ of [{}, { name: "Mixer M-1b" }]) {
        const res = await call(as(agent), "PATCH", `/api/assets/${asset}`, {
          ...why,
          ...with_,
          main_photo: null,
        });
        assert.equal(res.status, 403, `${agent}: ${JSON.stringify(res.body)}`);
        assert.equal(res.body.error, "person_only", agent);
      }
    assert.equal((await assetDetail("Vic", asset)).name, "Mixer M-1");
    assert.equal(
      (
        await h.pool.query("SELECT 1 FROM agent_proposal WHERE asset_id = $1", [
          asset,
        ])
      ).rowCount,
      0,
    );
  });

  it("refuses a proposal on a Retired asset, and closes one as retired when the asset is retired while it waits", async () => {
    const gone = await made("asset", {
      name: "Old belt B-1",
      location_id: bay,
    });
    assert.equal((await retire(gone)).status, 200);
    for (const agent of ["Plant Copilot", "Grant Bot"]) {
      const res = await call(as(agent), "PATCH", `/api/assets/${gone}`, {
        ...why,
        name: "Old belt B-1 (spare)",
      });
      assert.deepEqual(
        [res.status, res.body.error],
        [409, "asset_retired"],
        agent,
      );
    }

    const asset = await made("asset", {
      name: "Old belt B-2",
      location_id: bay,
    });
    const proposal = await proposed(
      "Plant Copilot",
      "PATCH",
      `/api/assets/${asset}`,
      { name: "Old belt B-2 (spare)" },
    );
    assert.equal((await retire(asset)).status, 200);
    const late = await confirm("Priya", proposal);
    assert.equal(late.status, 409, JSON.stringify(late.body));
    assert.equal(late.body.error, "asset_retired");
    assert.deepEqual(
      [late.body.proposal.state, late.body.proposal.closed_as],
      ["closed", "retired"],
    );
    assert.equal((await assetDetail("Vic", asset)).name, "Old belt B-2");
    const { code } = await assetDetail("Vic", asset);
    const own = await ownView("Plant Copilot", proposal);
    assert.deepEqual(
      [own.state, own.closed_reason],
      [
        "closed",
        `${code} is Retired, so this can’t be confirmed. Nothing changed.`,
      ],
    );
  });

  it("proposes, confirms and grants a location create; confirmed with no urgency, its link opens the location", async () => {
    const location = randomUUID();
    await proposed("Plant Copilot", "POST", `/api/sites/${north}/locations`, {
      id: location,
      name: "Bay 7",
      parent_id: bay,
    });
    assert.equal(await locationRow("Vic", location), undefined);
    const view = await viewOf("Priya", location);
    assert.equal(view.urgency, null, "no urgency to pick");
    const blank = await confirm("Priya", location, { edits: { name: " " } });
    assert.deepEqual(
      [blank.status, blank.body.error, blank.body.field],
      [400, "invalid", "name"],
    );
    const done = await confirm("Priya", location);
    assert.equal(done.status, 200, JSON.stringify(done.body));
    const decision = parseAgentProposalDecision(done.body);
    assert.equal(decision.proposal.state, "confirmed");
    assert.deepEqual(
      { target: decision.record?.target, id: decision.record?.id },
      { target: "location", id: location },
    );
    const row = await locationRow("Vic", location);
    assert.deepEqual([row.name, row.parent_id], ["Bay 7", bay]);
    assert.ok(fieldsOf(row.agent_fields).includes("name"));

    const granted = randomUUID();
    const written = await call(
      as("Grant Bot"),
      "POST",
      `/api/sites/${north}/locations`,
      { ...why, id: granted, name: "Bay 9", parent_id: bay },
    );
    assert.equal(written.status, 200, JSON.stringify(written.body));
    const made = await locationRow("Vic", granted);
    assert.equal(made.name, "Bay 9");
    const at = await createdAt("location", granted);
    assert.deepEqual(grantMarks(made), [
      ["name", "Grant Bot", at],
      ["parent_id", "Grant Bot", at],
    ]);
    assert.deepEqual(grantMarks(row), [], "a confirmed create");
    const renamed = await call(
      as("Priya"),
      "PATCH",
      `/api/locations/${granted}`,
      { name: "Bay 9 North" },
    );
    assert.equal(renamed.status, 200, JSON.stringify(renamed.body));
    assert.deepEqual(grantMarks(await locationRow("Vic", granted)), [
      ["parent_id", "Grant Bot", at],
    ]);
    const own = await call(
      as("Priya"),
      "POST",
      `/api/sites/${north}/locations`,
      {
        name: "Bay 10",
        parent_id: bay,
      },
    );
    assert.equal(own.status, 201, JSON.stringify(own.body));
    assert.deepEqual(
      grantMarks(await locationRow("Vic", own.body.location.id)),
      [],
    );
  });

  it("proposes, confirms after Undo and grants a location change, with confirmed and grant marks", async () => {
    const location = await made("location", { name: "Bay 8", parent_id: bay });
    const proposal = await proposed(
      "Plant Copilot",
      "PATCH",
      `/api/locations/${location}`,
      { name: "Bay 8 East" },
    );
    const done = await confirm("Priya", proposal);
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal((await locationRow("Vic", location)).name, "Bay 8");
    await pastUndo();
    const row = await locationRow("Vic", location);
    assert.equal(row.name, "Bay 8 East");
    assert.deepEqual(fieldsOf(row.agent_fields), ["name"]);

    const granted = await call(
      as("Grant Bot"),
      "PATCH",
      `/api/locations/${location}`,
      { ...why, name: "Bay 8 West" },
    );
    assert.equal(granted.status, 200, JSON.stringify(granted.body));
    const marked = await locationRow("Vic", location);
    assert.equal(marked.name, "Bay 8 West");
    assert.deepEqual(fieldsOf(marked.agent_grant_fields), ["name"]);
    assert.equal(marked.agent_fields, undefined, "never both on one field");
  });

  it("refuses a read-only agent and a role without the action, as a person in that role is refused, and keeps nothing", async () => {
    const asset = await made("asset", { name: "Sealer S-4", location_id: bay });
    const location = await made("location", { name: "Bay 11", parent_id: bay });
    const { request } = await sentRequest();
    const tries = (agent: string) => [
      call(as(agent), "POST", `/api/sites/${north}/assets`, {
        ...why,
        id: randomUUID(),
        name: "Sealer S-5",
        location_id: bay,
      }),
      call(as(agent), "PATCH", `/api/assets/${asset}`, {
        ...why,
        name: "Sealer S-4b",
      }),
      call(as(agent), "POST", `/api/sites/${north}/locations`, {
        ...why,
        id: randomUUID(),
        name: "Bay 12",
        parent_id: bay,
      }),
      call(as(agent), "PATCH", `/api/locations/${location}`, {
        ...why,
        name: "Bay 11b",
      }),
      call(as(agent), "POST", `/api/requests/${request}/decision`, {
        ...why,
        kind: "reject",
        requester_reason: "Fixed on the night shift.",
      }),
    ];
    for (const [agent, error] of [
      ["Paused Bot", "agent_read_only"],
      ["Round Bot", "role_refused"],
    ] as const)
      for (const res of await Promise.all(tries(agent)))
        assert.deepEqual(
          [res.status, res.body.error],
          [403, error],
          `${agent}: ${JSON.stringify(res.body)}`,
        );
    const kept = await h.pool.query(
      `SELECT 1 FROM agent_proposal
       WHERE agent_id = ANY($1::uuid[])`,
      [[agents.get("Paused Bot"), agents.get("Round Bot")]],
    );
    assert.equal(kept.rowCount, 0);
    assert.equal((await requestRow(request))?.state, "sent");
    assert.equal((await assetDetail("Vic", asset)).name, "Sealer S-4");
  });

  it("keeps a triage approve as a proposal under a grant, while a granted reject and merge are written", async () => {
    const approve = await sentRequest();
    const waiting = await triage("Grant Bot", approve.request, {
      kind: "approve",
      title: "Refit labeller guard",
      work_type: "corrective",
    });
    assert.equal((await requestRow(approve.request))?.state, "sent");
    assert.equal((await viewOf("Priya", waiting)).state, "waiting");

    const reject = await sentRequest();
    const rejected = await call(
      as("Grant Bot"),
      "POST",
      `/api/requests/${reject.request}/decision`,
      { ...why, kind: "reject", requester_reason: "Refitted this morning." },
    );
    assert.equal(rejected.status, 200, JSON.stringify(rejected.body));
    assert.deepEqual(
      [rejected.body.written.target, rejected.body.written.record_id],
      ["request", reject.request],
    );
    assert.deepEqual(await requestRow(reject.request), {
      state: "rejected",
      work_order_id: null,
      reject_reason: "Refitted this morning.",
    });
    const told = async (request: string, token: string) => ({
      events: (await kinds(request)).filter((k) => k === "request_decided"),
      page: (await call({}, "GET", `/api/public/requests/${token}`)).body
        .decision,
    });
    const toldReject = await told(reject.request, reject.token);
    assert.deepEqual(toldReject.events, ["request_decided"]);
    assert.deepEqual(
      [toldReject.page?.state, toldReject.page?.reason],
      ["rejected", "Refitted this morning."],
    );

    const into = await newOrder("Labeller guard loose");
    const merge = await sentRequest();
    const merged = await call(
      as("Grant Bot"),
      "POST",
      `/api/requests/${merge.request}/decision`,
      { ...why, kind: "merge", work_order_id: into },
    );
    assert.equal(merged.status, 200, JSON.stringify(merged.body));
    assert.equal((await requestRow(merge.request))?.state, "merged");
    const toldMerge = await told(merge.request, merge.token);
    assert.deepEqual(toldMerge.events, ["request_decided"]);
    assert.equal(toldMerge.page?.state, "merged");
  });

  it("confirms a triage approve with no Undo and one work order, only with an urgency picked and the priority shown", async () => {
    const { request } = await sentRequest();
    const proposal = await triage("Plant Copilot", request, {
      kind: "approve",
      title: "Refit labeller guard",
      work_type: "corrective",
      urgency: "high",
    });
    const unpicked = await confirm("Priya", proposal);
    assert.deepEqual(unpicked, {
      status: 400,
      body: { error: "invalid", field: "urgency", problem: "required" },
    });
    const noPriority = await confirm("Priya", proposal, { urgency: "high" });
    assert.deepEqual(noPriority, {
      status: 400,
      body: { error: "invalid", field: "priority", problem: "required" },
    });
    const priority = await priorityFor("Priya", proposal, "high");
    const stale = await confirm("Priya", proposal, {
      urgency: "high",
      priority: priority === 1 ? 2 : priority - 1,
    });
    assert.equal(stale.status, 409, JSON.stringify(stale.body));
    assert.equal(stale.body.error, "priority_changed");
    assert.equal(
      (await h.pool.query("SELECT 1 FROM work_order WHERE id = $1", [proposal]))
        .rowCount,
      0,
      "a changed priority creates nothing",
    );
    assert.equal((await requestRow(request))?.state, "sent");

    const done = await confirm("Priya", proposal, {
      urgency: "high",
      priority,
    });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    const decision = parseAgentProposalDecision(done.body);
    assert.equal(decision.proposal.state, "confirmed");
    assert.equal(decision.proposal.final, true, "written at once");
    assert.equal(decision.work_order?.id, proposal);
    const orders = await h.pool.query<{
      id: string;
      urgency: string;
      priority: number;
      created_by: string;
    }>(
      `SELECT w.id, w.urgency, w.priority, w.created_by FROM work_order w
       JOIN request r ON r.work_order_id = w.id WHERE r.id = $1`,
      [request],
    );
    assert.deepEqual(orders.rows, [
      { id: proposal, urgency: "high", priority, created_by: id("Priya") },
    ]);
    assert.equal((await requestRow(request))?.state, "approved");
    assert.deepEqual(
      await call(as("Priya"), "POST", `/api/agent-proposals/${proposal}/undo`),
      { status: 409, body: { error: "undo_too_late" } },
      "a confirmed approve has no Undo",
    );
    await pastUndo();
    assert.deepEqual(
      (await kinds(request)).filter((k) => k === "request_decided"),
      ["request_decided"],
    );
    const order = await call(as("Vic"), "GET", `/api/work-orders/${proposal}`);
    assert.equal(order.status, 200);
    assert.deepEqual(fieldsOf(order.body.agent_fields), ["title", "work_type"]);
    assert.equal(order.body.agent_fields[0].agent_name, "Plant Copilot");
  });

  it("leaves the request Sent with no event on Undo of a confirmed reject, and writes exactly one event once the window ends", async () => {
    const { request } = await sentRequest();
    const proposal = await triage("Plant Copilot", request, {
      kind: "reject",
      requester_reason: "Fixed on the night shift.",
    });
    const done = await confirm("Priya", proposal);
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(done.body.proposal.final, false, "inside its Undo");
    assert.equal((await requestRow(request))?.state, "sent");
    const undone = await call(
      as("Priya"),
      "POST",
      `/api/agent-proposals/${proposal}/undo`,
    );
    assert.equal(undone.status, 200, JSON.stringify(undone.body));
    await pastUndo();
    assert.equal((await requestRow(request))?.state, "sent");
    assert.deepEqual(
      (await kinds(request)).filter((k) => k === "request_decided"),
      [],
    );
    assert.equal((await viewOf("Priya", proposal)).state, "waiting");

    const again = await confirm("Priya", proposal);
    assert.equal(again.status, 200, JSON.stringify(again.body));
    await pastUndo();
    await pastUndo();
    assert.deepEqual(await requestRow(request), {
      state: "rejected",
      work_order_id: null,
      reject_reason: "Fixed on the night shift.",
    });
    assert.deepEqual(
      (await kinds(request)).filter((k) => k === "request_decided"),
      ["request_decided"],
    );
  });

  it("leaves the request Sent on Undo of a confirmed merge, then merges it once with one event", async () => {
    const into = await newOrder("Labeller guard rattles");
    const { request } = await sentRequest();
    const proposal = await triage("Plant Copilot", request, {
      kind: "merge",
      work_order_id: into,
    });
    const decided = async () =>
      (await kinds(request)).filter((k) => k === "request_decided");
    const done = await confirm("Priya", proposal);
    assert.equal(done.status, 200, JSON.stringify(done.body));
    const undone = await call(
      as("Priya"),
      "POST",
      `/api/agent-proposals/${proposal}/undo`,
    );
    assert.equal(undone.status, 200, JSON.stringify(undone.body));
    await pastUndo();
    assert.equal((await requestRow(request))?.state, "sent");
    assert.deepEqual(await decided(), []);

    const again = await confirm("Priya", proposal);
    assert.equal(again.status, 200, JSON.stringify(again.body));
    await pastUndo();
    await pastUndo();
    assert.deepEqual(await requestRow(request), {
      state: "merged",
      work_order_id: into,
      reject_reason: null,
    });
    assert.deepEqual(await decided(), ["request_decided"]);
  });

  it("closes a triage proposal whose request a person decided by hand while it waited, naming who", async () => {
    const { request } = await sentRequest();
    const proposal = await triage("Plant Copilot", request, {
      kind: "reject",
      requester_reason: "Not maintenance work.",
    });
    const byHand = await call(
      as("Lena"),
      "POST",
      `/api/requests/${request}/decision`,
      {
        kind: "approve",
        work_order_id: randomUUID(),
        title: "Refit labeller guard",
        work_type: "corrective",
        urgency: "normal",
      },
    );
    assert.equal(byHand.status, 200, JSON.stringify(byHand.body));
    // The hand decision closes it at once, as decided by Lena.
    const closed = await viewOf("Priya", proposal);
    assert.deepEqual(
      [
        closed.state,
        closed.closed_as,
        closed.request_decision?.state,
        closed.request_decision?.by_name,
      ],
      ["closed", "request_decided", "approved", "Lena Okafor"],
    );
    const outcome = async () => ({
      row: await requestRow(request),
      events: await kinds(request),
      orders: (await h.pool.query("SELECT 1 FROM work_order")).rowCount,
    });
    const before = await outcome();
    const late = await confirm("Priya", proposal);
    assert.deepEqual(
      [late.status, late.body.error],
      [409, "already_decided"],
      JSON.stringify(late.body),
    );
    await pastUndo();
    assert.deepEqual(await outcome(), before, "no order, no second event");
    // It names the request's decider and the time they decided it.
    const decided = await h.pool.query<{ at: Date }>(
      "SELECT decided_at AS at FROM request WHERE id = $1",
      [request],
    );
    assert.deepEqual(late.body.decided, {
      by_name: "Lena Okafor",
      at: decided.rows[0]?.at.toISOString(),
    });
    const own = await ownView("Plant Copilot", proposal);
    assert.deepEqual(
      [own.state, own.closed_reason],
      ["closed", "This request was already decided by Lena Okafor."],
    );
    assert.equal((await requestRow(request))?.state, "approved");
  });

  it("lists a record's waiting proposals to its readers on its own route, and none to a Requester", async () => {
    const asset = await made("asset", {
      name: "Wrapper W-1",
      location_id: bay,
    });
    const location = await made("location", { name: "Bay 14", parent_id: bay });
    const { request } = await sentRequest(true);
    const onAsset = await proposed(
      "Plant Copilot",
      "PATCH",
      `/api/assets/${asset}`,
      { name: "Wrapper W-1b" },
    );
    const onLocation = await proposed(
      "Plant Copilot",
      "PATCH",
      `/api/locations/${location}`,
      { name: "Bay 14 North" },
    );
    const onRequest = await triage("Plant Copilot", request, {
      kind: "reject",
      requester_reason: "Raised twice.",
    });
    const routes = [
      [`/api/assets/${asset}/agent-proposals`, onAsset],
      [`/api/locations/${location}/agent-proposals`, onLocation],
      [`/api/requests/${request}/agent-proposals`, onRequest],
    ] as const;
    for (const [path, proposal] of routes) {
      const read = await call(as("Vic"), "GET", path);
      assert.equal(read.status, 200, `${path}: ${JSON.stringify(read.body)}`);
      assert.deepEqual(
        parseRecordProposals(read.body).proposals.map((p) => [p.id, p.state]),
        [[proposal, "waiting"]],
        path,
      );
      // Rita reads only her own requests, so none of these, her own included.
      assert.deepEqual(
        await call(as("Rita"), "GET", path),
        { status: 404, body: { error: "not_found" } },
        path,
      );
    }

    // Grant Bot's approve waits too; a hand reject closes both, and the
    // request's route ends with the newest, as decided by the person.
    const newest = await triage("Grant Bot", request, {
      kind: "approve",
      title: "Refit labeller guard",
      work_type: "corrective",
    });
    const byHand = await call(
      as("Lena"),
      "POST",
      `/api/requests/${request}/decision`,
      { kind: "reject", reason: "Raised twice" },
    );
    assert.equal(byHand.status, 200, JSON.stringify(byHand.body));
    const decided = await call(as("Vic"), "GET", routes[2][0]);
    assert.equal(decided.status, 200, JSON.stringify(decided.body));
    const shown = parseRecordProposals(decided.body).proposals;
    assert.deepEqual(
      shown.map((p) => [
        p.id,
        p.closed_as,
        p.request_decision?.state,
        p.request_decision?.by_name,
      ]),
      [[newest, "request_decided", "rejected", "Lena Okafor"]],
    );
  });

  it("shows staff the agent waiting on a Sent request in the site list, never inside its Undo or to a Requester", async () => {
    const { request } = await sentRequest();
    const { request: mine } = await sentRequest(true);
    const proposal = await triage("Plant Copilot", request, {
      kind: "reject",
      requester_reason: "Fixed on the night shift.",
    });
    const onMine = await triage("Plant Copilot", mine, {
      kind: "merge",
      work_order_id: await newOrder("Labeller guard bent"),
    });
    const rowOf = async (who: string, id: string) => {
      const res = await call(as(who), "GET", `/api/sites/${north}/requests`);
      assert.equal(res.status, 200, JSON.stringify(res.body));
      const row = res.body.requests.find((r: { id: string }) => r.id === id);
      assert.ok(row, `${who} reads ${id}`);
      return row;
    };
    const agent = agents.get("Plant Copilot");
    assert.deepEqual((await rowOf("Vic", request)).agent_waiting, {
      proposal_id: proposal,
      agent_id: agent,
      agent_name: "Plant Copilot",
      decision: "reject",
    });
    assert.equal((await rowOf("Vic", mine)).agent_waiting?.proposal_id, onMine);
    const own = await rowOf("Rita", mine);
    assert.equal("agent_waiting" in own, false);
    assert.doesNotMatch(
      JSON.stringify(own),
      new RegExp(`Plant Copilot|${agent}|${onMine}`),
    );

    assert.equal((await confirm("Priya", proposal)).status, 200);
    assert.equal(
      "agent_waiting" in (await rowOf("Vic", request)),
      false,
      "inside its Undo",
    );
    const undone = await call(
      as("Priya"),
      "POST",
      `/api/agent-proposals/${proposal}/undo`,
    );
    assert.equal(undone.status, 200, JSON.stringify(undone.body));
    assert.equal(
      (await rowOf("Vic", request)).agent_waiting?.proposal_id,
      proposal,
    );
  });

  it("names no agent to the requester: their status page and their own list show the decision and the reason only", async () => {
    const { request, token } = await sentRequest(true);
    const proposal = await triage("Plant Copilot", request, {
      kind: "reject",
      requester_reason: "The guard was refitted today.",
    });
    assert.equal((await confirm("Priya", proposal)).status, 200);
    await pastUndo();

    const page = await call({}, "GET", `/api/public/requests/${token}`);
    assert.equal(page.status, 200, JSON.stringify(page.body));
    assert.equal(page.body.decision.state, "rejected");
    assert.equal(page.body.decision.reason, "The guard was refitted today.");
    const own = await call(as("Rita"), "GET", `/api/sites/${north}/requests`);
    assert.equal(own.status, 200, JSON.stringify(own.body));
    const row = own.body.requests.find((r: { id: string }) => r.id === request);
    assert.equal(row.state, "rejected");
    assert.equal(row.reject_reason, "The guard was refitted today.");
    assert.equal(row.agent_decision, undefined);
    const agent = agents.get("Plant Copilot") as string;
    for (const [what, body] of [
      ["status page", page.body],
      ["own list", row],
    ] as const)
      assert.doesNotMatch(
        JSON.stringify(body),
        new RegExp(`Plant Copilot|${agent}|${proposal}`),
        what,
      );

    const staff = await call(as("Vic"), "GET", `/api/sites/${north}/requests`);
    const read = staff.body.requests.find(
      (r: { id: string }) => r.id === request,
    );
    assert.deepEqual(read.agent_decision, {
      agent_id: agent,
      agent_name: "Plant Copilot",
      proposal_id: proposal,
      confirmed_by_name: "Priya Nair",
    });
  });

  it("gives a contractor guest on a work order an approved triage made no proposal and no agent or grant mark", async () => {
    const { request } = await sentRequest();
    const approve = await triage("Plant Copilot", request, {
      kind: "approve",
      title: "Refit infeed guard",
      work_type: "corrective",
    });
    const priority = await priorityFor("Priya", approve, "normal");
    const done = await confirm("Priya", approve, {
      urgency: "normal",
      priority,
    });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    const wo = approve;
    const granted = await call(
      as("Grant Bot"),
      "PATCH",
      `/api/work-orders/${wo}`,
      {
        ...why,
        estimated_hours: 3,
      },
    );
    assert.equal(granted.status, 200, JSON.stringify(granted.body));
    await proposed("Plant Copilot", "PATCH", `/api/work-orders/${wo}`, {
      description: "Guard hinge cracked through",
    });
    const staff = await call(as("Vic"), "GET", `/api/work-orders/${wo}`);
    assert.ok(staff.body.agent_fields.length > 0, "a Viewer sees the marks");
    assert.ok(staff.body.agent_grant_fields.length > 0);

    const invited = await call(
      as("Priya"),
      "POST",
      `/api/sites/${north}/guests`,
      {
        name: "Emery Contractor",
        email: "emery@example.test",
        ends_on: "2099-12-31",
      },
    );
    assert.equal(invited.status, 201, JSON.stringify(invited.body));
    const joined = await call(
      {},
      "POST",
      `/api/links/${invited.body.link.token}`,
      {
        device_id: randomUUID(),
        client: "phone",
        password: "correct horse battery",
      },
    );
    assert.equal(joined.status, 200, JSON.stringify(joined.body));
    const guest = { authorization: `Bearer ${joined.body.token}` };
    const assigned = await call(
      as("Priya"),
      "PATCH",
      `/api/work-orders/${wo}`,
      { assignee_ids: [invited.body.guest.id] },
    );
    assert.equal(assigned.status, 200, JSON.stringify(assigned.body));

    const order = await call(guest, "GET", `/api/work-orders/${wo}`);
    assert.equal(order.status, 200, "the guest reads their work order");
    assert.deepEqual(
      [order.body.agent_fields, order.body.agent_grant_fields],
      [[], []],
    );
    assert.deepEqual(
      await call(guest, "GET", `/api/work-orders/${wo}/agent-proposals`),
      { status: 200, body: { proposals: [] } },
    );
    // An asset's own route refuses them, as the asset page does.
    assert.deepEqual(
      await call(guest, "GET", `/api/assets/${filler}/agent-proposals`),
      { status: 404, body: { error: "not_found" } },
    );
    assert.doesNotMatch(
      JSON.stringify(order.body),
      /Plant Copilot|Grant Bot|Guard hinge/,
    );
  });

  it("leaves one outcome with no deadlock when a person decides a request by hand as another confirms the agent's approve", async () => {
    for (let round = 0; round < 3; round++) {
      const { request } = await sentRequest();
      const proposal = await triage("Plant Copilot", request, {
        kind: "approve",
        title: `Refit guard ${round}`,
        work_type: "corrective",
      });
      const priority = await priorityFor("Priya", proposal, "normal");
      const view = await viewOf("Priya", proposal);
      const [confirmed, byHand] = await Promise.all([
        call(as("Priya"), "POST", `/api/agent-proposals/${proposal}/confirm`, {
          seen: view.seen,
          urgency: "normal",
          priority,
        }),
        call(as("Lena"), "POST", `/api/requests/${request}/decision`, {
          kind: "reject",
          reason: "Raised twice",
        }),
      ]);
      const statuses = [confirmed.status, byHand.status];
      assert.ok(
        (statuses[0] === 200 && statuses[1] === 409) ||
          (statuses[0] === 409 && statuses[1] === 200),
        `round ${round}: ${JSON.stringify([confirmed.body, byHand.body])}`,
      );
      const row = await requestRow(request);
      const orders = await h.pool.query(
        "SELECT 1 FROM work_order WHERE id = $1",
        [proposal],
      );
      if (confirmed.status === 200) {
        assert.equal(row?.state, "approved");
        assert.equal(orders.rowCount, 1);
        assert.equal(byHand.body.error, "request_decided");
      } else {
        assert.equal(row?.state, "rejected");
        assert.equal(orders.rowCount, 0);
        // Closed by the hand decision, before or after the confirm read it.
        assert.ok(
          ["request_decided", "already_decided"].includes(confirmed.body.error),
          JSON.stringify(confirmed.body),
        );
        assert.equal(
          (await viewOf("Priya", proposal)).closed_as,
          "request_decided",
        );
      }
      assert.deepEqual(
        (await kinds(request)).filter((k) => k === "request_decided"),
        ["request_decided"],
      );
    }
  });

  it("leaves one outcome with no deadlock when a Manager retires an asset as a person confirms a change to it", async () => {
    for (let round = 0; round < 3; round++) {
      const asset = await made("asset", {
        name: `Conveyor CV-${round}`,
        location_id: bay,
      });
      const proposal = await proposed(
        "Plant Copilot",
        "PATCH",
        `/api/assets/${asset}`,
        { name: `Conveyor CV-${round} (rebuilt)` },
      );
      const view = await viewOf("Priya", proposal);
      const [confirmed, retired] = await Promise.all([
        call(as("Priya"), "POST", `/api/agent-proposals/${proposal}/confirm`, {
          seen: view.seen,
        }),
        retire(asset),
      ]);
      assert.equal(retired.status, 200, JSON.stringify(retired.body));
      assert.ok(
        confirmed.status === 200 ||
          (confirmed.status === 409 &&
            confirmed.body.error === "asset_retired"),
        `round ${round}: ${JSON.stringify(confirmed.body)}`,
      );
      await pastUndo();
      const closed = await viewOf("Priya", proposal);
      assert.deepEqual([closed.state, closed.closed_as], ["closed", "retired"]);
      const row = await h.pool.query<{ name: string; state: string }>(
        "SELECT name, state FROM asset WHERE id = $1",
        [asset],
      );
      assert.deepEqual(row.rows[0], {
        name: `Conveyor CV-${round}`,
        state: "retired",
      });
    }
  });

  // Last: it leaves fifty waiting proposals on requests no person decided.
  it("closes a proposal whose request a person decided behind fifty whose request names no person", async () => {
    const decide = (actor: string, request: string) =>
      withActor(h.pool, actor, (tx) =>
        updateRecord(tx, "request", request, {
          state: "rejected",
          reject_reason: "Raised twice",
        }),
      );
    const unnamed: string[] = [];
    for (let i = 0; i < 50; i++) {
      const { request } = await sentRequest();
      unnamed.push(
        await triage("Plant Copilot", request, {
          kind: "reject",
          requester_reason: "Raised twice.",
        }),
      );
      await decide("mail", request);
    }
    // Decided by a person outside the service, so it is still stored waiting.
    const { request } = await sentRequest();
    const named = await triage("Plant Copilot", request, {
      kind: "reject",
      requester_reason: "Raised twice.",
    });
    await decide(id("Lena"), request);
    await proposals.finalizeDue();
    const stored = async (ids: string[]) =>
      (
        await h.pool.query<{ status: string }>(
          "SELECT DISTINCT status FROM agent_proposal WHERE id = ANY($1::uuid[])",
          [ids],
        )
      ).rows.map((r) => r.status);
    assert.deepEqual(await stored([named]), ["closed"]);
    assert.deepEqual(await stored(unnamed), ["waiting"]);
    const shown = await viewOf("Priya", unnamed[0] as string);
    assert.deepEqual(
      [shown.state, shown.closed_as],
      ["closed", "request_decided"],
    );
  });
});
