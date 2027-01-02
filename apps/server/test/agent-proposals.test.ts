import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type AddAgentRequest,
  type AgentProposalView,
  type AuditEntryView,
  parseAgentProposalDecision,
  parseAgentProposalDetail,
  parseAgentProposalQueue,
  parseAgentWithKey,
  parseWorkOrderProposals,
  type Role,
} from "@hum/session";
import { createAgentsService } from "../src/agents.ts";
import { createAiService, loadAiConfig } from "../src/ai.ts";
import { createApp } from "../src/app.ts";
import { dispatchEvents } from "../src/notifications.ts";
import { createTimeSheetExports } from "../src/time-sheet-exports.ts";
import { REVIEW_UNDO_GRACE_MS } from "../src/undo-time.ts";
import {
  callHeaders,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

// An outside agent's proposals (#572; AI rules 2, 3, 6 and 7): an agent's
// create, edit or priority call waits for a person whose role could make
// it by hand, who confirms, edits or rejects it. Undo runs on an injected
// clock. Agent keys stay in memory and are never printed.

type Headers = Record<string, string>;
// biome-ignore lint/suspicious/noExplicitAny: test answers vary by route
type Answer = any;

const DAY_1 = "2027-01-12";
const DAY_2 = "2027-01-13";
const DAY_3 = "2027-01-14";

describe("outside agents' proposals (#572)", () => {
  let h: SyncHarness;
  let app: ReturnType<typeof createApp>;
  let proposals: ReturnType<typeof services>["agentProposals"];
  let clock = Date.now();
  let aiCalls = 0;
  let ada: Headers;
  let north: string;
  let south: string;
  let shift: string;
  let filler: string;
  let southPump: string;
  const people = new Map<string, string>();
  const members = new Map<string, string>();
  const tokens = new Map<string, Headers>();
  const agents = new Map<string, { id: string; keyId: string }>();
  const keys = new Map<string, Headers>();

  const id = (who: string) => people.get(who) as string;
  const as = (who: string) => (tokens.get(who) ?? keys.get(who)) as Headers;
  const agentId = (name: string) => agents.get(name)?.id as string;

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
        headers: callHeaders(who),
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
    agents.set(name, { id: added.agent.id, keyId: added.key.id });
    keys.set(name, { authorization: `Bearer ${added.key.key}` });
  }

  async function member(site: string, who: string, roles: Role[]) {
    const made = await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site,
        person_id: id(who),
        roles,
      }),
    );
    members.set(`${who}@${site}`, made.id);
  }

  const setRoles = (who: string, site: string, roles: Role[]) =>
    withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site_member", members.get(`${who}@${site}`) as string, {
        roles,
      }),
    );

  async function newOrder(title: string, asset = filler) {
    const made = await call(
      as("Priya"),
      "POST",
      `/api/sites/${north}/work-orders`,
      {
        asset_id: asset,
        location_id: null,
        title,
        work_type: "corrective",
        sub_type_id: null,
        description: null,
        estimated_hours: 2,
        urgency: "normal",
      },
    );
    assert.equal(made.status, 201, JSON.stringify(made.body));
    return made.body.work_order.id as string;
  }

  /** The work order as stored: what a proposal must never change by itself. */
  const stored = async (wo: string) =>
    (
      await h.pool.query(
        `SELECT title, description, estimated_hours::float8 AS estimated_hours,
                scheduled_day::text AS scheduled_day, scheduled_shift_id, lead_id,
                assignee_ids, priority, status, version, updated_at
         FROM work_order WHERE id = $1`,
        [wo],
      )
    ).rows[0];

  const kinds = async (record: string) =>
    (
      await h.pool.query<{ kind: string }>(
        "SELECT kind FROM hum_event WHERE record_id = $1 ORDER BY created_at, id",
        [record],
      )
    ).rows.map((r) => r.kind);

  const told = async (record: string) =>
    (
      await h.pool.query<{ person_id: string; kind: string }>(
        "SELECT person_id, kind FROM notification WHERE record_id = $1 ORDER BY person_id",
        [record],
      )
    ).rows;

  const why = { reason: "Bearing noise rose on the last three rounds" };

  async function proposeChange(agent: string, wo: string, body: object) {
    const res = await call(as(agent), "PATCH", `/api/work-orders/${wo}`, {
      ...why,
      ...body,
    });
    assert.equal(res.status, 202, JSON.stringify(res.body));
    return res.body.proposal.id as string;
  }

  async function block(who: string, wo: string): Promise<AgentProposalView[]> {
    const res = await call(
      as(who),
      "GET",
      `/api/work-orders/${wo}/agent-proposals`,
    );
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return parseWorkOrderProposals(res.body).proposals;
  }

  async function detailOf(who: string, proposal: string) {
    const res = await call(as(who), "GET", `/api/agent-proposals/${proposal}`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body;
  }

  async function viewOf(who: string, proposal: string) {
    return parseAgentProposalDetail(await detailOf(who, proposal)).proposal;
  }

  async function confirm(who: string, proposal: string, body: object = {}) {
    const view = await viewOf(who, proposal);
    return call(as(who), "POST", `/api/agent-proposals/${proposal}/confirm`, {
      seen: view.seen,
      ...body,
    });
  }

  const mine = async (agent: string) => {
    const res = await call(as(agent), "GET", "/api/agent-proposals/mine");
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body.proposals as Answer[];
  };

  /** Moves Hum's clock past the Undo, then writes what is due. */
  const pastUndo = async () => {
    clock += REVIEW_UNDO_GRACE_MS + 1;
    return proposals.finalizeDue();
  };

  const fromProposal = (e: AuditEntryView) =>
    e.action.startsWith("Agent proposal");

  async function activity(who: string, wo: string): Promise<AuditEntryView[]> {
    const res = await call(
      as(who),
      "GET",
      `/api/sites/${north}/audit?record=${wo}&table=work_order`,
    );
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body.entries;
  }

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
        // Site AI off, as on an install with no HUM_AI_CONFIG, and no provider.
        ai: createAiService({
          pool: h.appPool,
          config: loadAiConfig({}),
          fetch: async () => {
            aiCalls++;
            throw new Error("no AI provider here");
          },
        }),
      },
    });
    ada = h.bearer((await h.signIn(h.admin)).token);
    north = (await h.createSite("North Works", [])).id;
    south = (await h.createSite("South Works", [])).id;
    await withActor(h.pool, h.admin, async (tx) => {
      for (const site of [north, south]) {
        const bay = await createRecord(tx, "location", {
          site_id: site,
          name: "Bay 2",
        });
        const asset = await createRecord(tx, "asset", {
          site_id: site,
          name: site === north ? "Filler F-12" : "Pump P-4",
          location_id: bay.id,
        });
        if (site === north) filler = asset.id;
        else southPump = asset.id;
      }
    });
    const staff: [string, string][] = [
      ["Priya", "Priya Nair"],
      ["Lena", "Lena Okafor"],
      ["Omar", "Omar Haddad"],
      ["Dana", "Dana Reyes"],
      ["Marco", "Marco Velez"],
      ["Sam", "Sam Kim"],
      ["Vic", "Vic Moreau"],
      ["Tess", "Tess Lund"],
    ];
    for (const [who, name] of staff) {
      people.set(who, await h.person(name));
      tokens.set(who, h.bearer((await h.signIn(id(who))).token));
    }
    await member(north, "Priya", ["Planner"]);
    await member(north, "Lena", ["Planner"]);
    await member(north, "Omar", ["Planner"]);
    await member(south, "Omar", ["Planner"]);
    await member(north, "Dana", ["Technician"]);
    await member(north, "Marco", ["Technician"]);
    await member(north, "Sam", ["Supervisor"]);
    await member(north, "Vic", ["Viewer"]);
    await member(south, "Tess", ["Planner"]);
    const day = await call(as("Priya"), "POST", `/api/sites/${north}/shifts`, {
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
    await addAgent("Shift Report Bot", [
      { site_id: north, roles: ["Planner"] },
    ]);
    await addAgent("Round Bot", [{ site_id: north, roles: ["Technician"] }]);
    await dispatchEvents(h.appPool);
  });
  after(() => h.close());

  it("keeps an agent's edit as a waiting proposal and changes no work order row; proposing tells nobody", async () => {
    const wo = await newOrder("Replace bearing on F-12");
    await dispatchEvents(h.appPool);
    const was = await stored(wo);
    const res = await call(
      as("Plant Copilot"),
      "PATCH",
      `/api/work-orders/${wo}`,
      {
        ...why,
        sources: [
          { kind: "asset", id: filler },
          { kind: "work_order", id: wo },
        ],
        scheduled_day: DAY_1,
        scheduled_shift_id: shift,
        lead_id: id("Dana"),
      },
    );
    assert.equal(res.status, 202, JSON.stringify(res.body));
    const own = res.body.proposal;
    assert.equal(own.state, "waiting");
    assert.equal(own.work_order_id, wo);
    assert.deepEqual(
      own.fields.map((f: Answer) => [f.field, f.proposed, f.saved]),
      [
        ["scheduled_day", DAY_1, null],
        ["scheduled_shift_id", shift, null],
        ["lead_id", id("Dana"), null],
      ],
    );
    assert.deepEqual(await stored(wo), was, "the record is unchanged");

    assert.deepEqual(await kinds(own.id), ["agent_proposal_made"]);
    assert.deepEqual(
      (await kinds(wo)).filter((k) => k !== "work_order_created"),
      [],
      "no work order event",
    );
    await dispatchEvents(h.appPool);
    assert.deepEqual(await told(own.id), []);
    assert.deepEqual(await told(wo), [], "no notification on proposing");
  });

  it("never names an agent in who a proposal waits for, though its role could confirm it", async () => {
    const wo = await newOrder("Check filler seals");
    const proposal = await proposeChange("Plant Copilot", wo, {
      estimated_hours: 3,
    });
    const [view] = await block("Dana", wo);
    assert.equal(view?.id, proposal);
    assert.deepEqual(view?.needs, { roles: ["Planner"], site_code: "S1" });
    assert.deepEqual(view?.waits_for, {
      names: ["Lena Okafor", "Omar Haddad", "Priya Nair"],
      more: 0,
    });
  });

  it("refuses a proposal outside the agent's role, as a person in that role is refused, and keeps nothing", async () => {
    const wo = await newOrder("Tighten guard bolts");
    const was = await stored(wo);
    const edit = await call(
      as("Round Bot"),
      "PATCH",
      `/api/work-orders/${wo}`,
      {
        ...why,
        title: "Tighten all guard bolts",
      },
    );
    const byHand = await call(as("Dana"), "PATCH", `/api/work-orders/${wo}`, {
      title: "Tighten all guard bolts",
    });
    const reason = "This agent’s role can’t make this change at this site.";
    assert.deepEqual(edit, {
      status: byHand.status,
      body: { ...byHand.body, reason, message: reason },
    });
    assert.deepEqual([edit.status, edit.body.error], [403, "role_refused"]);
    const schedule = await call(
      as("Round Bot"),
      "PATCH",
      `/api/work-orders/${wo}`,
      {
        ...why,
        scheduled_day: DAY_1,
        scheduled_shift_id: shift,
      },
    );
    assert.deepEqual(
      [schedule.status, schedule.body.error],
      [403, "role_refused"],
    );
    const priority = await call(
      as("Round Bot"),
      "POST",
      `/api/work-orders/${wo}/priority`,
      {
        ...why,
        from: was.priority,
        to: 1,
      },
    );
    assert.deepEqual(
      [priority.status, priority.body.error],
      [403, "role_refused"],
    );
    const create = await call(
      as("Round Bot"),
      "POST",
      `/api/sites/${north}/work-orders`,
      {
        ...why,
        asset_id: filler,
        location_id: null,
        title: "Guard cracked",
        work_type: "corrective",
        urgency: "normal",
      },
    );
    assert.deepEqual([create.status, create.body.error], [403, "role_refused"]);
    for (const refused of [schedule, priority, create])
      assert.equal(refused.body.reason, reason);
    const kept = await h.pool.query(
      "SELECT 1 FROM agent_proposal WHERE agent_id = $1",
      [agentId("Round Bot")],
    );
    assert.equal(kept.rowCount, 0);
    assert.deepEqual(await stored(wo), was);
  });

  it("refuses a proposal with no reason, with the reason in words", async () => {
    const wo = await newOrder("Lubricate chain");
    for (const reason of [undefined, "", "   "]) {
      const res = await call(
        as("Plant Copilot"),
        "PATCH",
        `/api/work-orders/${wo}`,
        {
          ...(reason === undefined ? {} : { reason }),
          estimated_hours: 4,
        },
      );
      assert.equal(res.status, 400, String(reason));
      assert.equal(res.body.error, "reason_required");
      assert.equal(
        res.body.reason,
        "Every proposal must say why. Send a reason.",
      );
    }
    assert.equal((await block("Priya", wo)).length, 0);
  });

  it("refuses planned labour from an agent, and keeps nothing (#1251)", async () => {
    const wo = await newOrder("Grease the infeed");
    const was = await stored(wo);
    for (const labour of [
      { planned_headcount: 2 },
      { labour_hours_override: 6.5 },
      { labour_hours_override: null },
    ]) {
      const res = await call(
        as("Plant Copilot"),
        "PATCH",
        `/api/work-orders/${wo}`,
        { ...why, ...labour },
      );
      assert.equal(res.body.error, "not_yet_for_agents");
    }
    assert.deepEqual(await stored(wo), was);
    assert.equal((await block("Priya", wo)).length, 0);
  });

  it("refuses the never-proposable rows, and choosing a readiness check is refused with “a person always does this”", async () => {
    const wo = await newOrder("Swap conveyor belt");
    const was = await stored(wo);
    for (const [method, path, body] of [
      ["PUT", `/api/work-orders/${wo}/readiness/parts`, { applies: true }],
      ["POST", `/api/work-orders/${wo}/readiness/parts/mark`, { ready: true }],
    ] as const) {
      const res = await call(as("Plant Copilot"), method, path, body);
      assert.deepEqual(
        res,
        {
          status: 403,
          body: {
            error: "person_only",
            reason: "A person always does this.",
            message: "A person always does this.",
          },
        },
        path,
      );
    }
    for (const move of ["plan", "schedule", "cancel"]) {
      const res = await call(
        as("Plant Copilot"),
        "POST",
        `/api/work-orders/${wo}/${move}`,
        {
          ...why,
          from: "approved",
        },
      );
      // The key API accepts to_plan, never the internal spelling approved.
      assert.equal(res.status, 400, move);
      assert.equal(res.body.error, "bad_request", move);
    }
    assert.deepEqual(await stored(wo), was);
  });

  it("changes no work order row through any registered write route called with an agent's key", async () => {
    const wo = await newOrder("Walk every write route");
    const snapshot = async () =>
      (
        await h.pool.query(
          "SELECT id, version, updated_at FROM work_order ORDER BY id",
        )
      ).rows;
    const was = await snapshot();
    const routes = new Map<string, { method: string; path: string }>();
    for (const r of app.routes)
      if (r.method !== "ALL" && r.method !== "GET")
        routes.set(`${r.method} ${r.path}`, r);
    assert.ok(routes.size > 100, "the walk saw the whole app");
    for (const { method, path } of routes.values()) {
      const concrete = path
        .replace(":siteId", north)
        .replace(":id", wo)
        .replace(/:[A-Za-z]+/g, () => randomUUID());
      const res = await call(as("Plant Copilot"), method, concrete, {});
      assert.ok(res.status >= 200, `${method} ${path}`);
    }
    assert.deepEqual(await snapshot(), was);
  });

  it("refuses a title or description change on a work order with a safety procedure, while its schedule may still be proposed", async () => {
    const wo = await newOrder("Isolate filler for seal change");
    await withActor(h.pool, h.admin, async (tx) => {
      const { organisation_id } = (
        await tx.client.query(
          "SELECT organisation_id FROM site WHERE id = $1",
          [north],
        )
      ).rows[0];
      await createRecord(tx, "document", {
        id: randomUUID(),
        organisation_id,
        site_id: north,
        work_order_id: wo,
        kind: "instruction",
        safety: true,
        title: "Lockout procedure",
      });
    });
    for (const change of [
      { title: "Isolate filler and drain" },
      { description: "Drain the bowl first" },
    ]) {
      const res = await call(
        as("Plant Copilot"),
        "PATCH",
        `/api/work-orders/${wo}`,
        {
          ...why,
          ...change,
        },
      );
      assert.deepEqual(res, {
        status: 403,
        body: {
          error: "person_only",
          reason: "A person always does this.",
          message: "A person always does this.",
        },
      });
    }
    await proposeChange("Plant Copilot", wo, {
      scheduled_day: DAY_1,
      scheduled_shift_id: shift,
    });
    assert.deepEqual(
      (await block("Priya", wo)).map((p) => p.rows.map((r) => r.field)),
      [["scheduled_day", "scheduled_shift_id"]],
    );
  });

  it("records the proposal made in the audit trail with source Agent, and the decider's entries naming the agent", async () => {
    const wo = await newOrder("Align filler drive");
    const proposal = await proposeChange("Plant Copilot", wo, {
      estimated_hours: 5,
      scheduled_day: DAY_1,
      scheduled_shift_id: shift,
    });
    const made = (await activity("Priya", wo)).find(fromProposal);
    assert.ok(made, "the made entry is on the work order's Activity");
    assert.equal(made.action, "Agent proposal made · 3 fields");
    assert.equal(made.source, "Agent");
    assert.equal(made.actorName, "Plant Copilot");
    assert.equal(made.actorRole, "Planner");
    assert.deepEqual(made.fields.at(-1), {
      name: "Agent’s reason",
      before: null,
      after: why.reason,
    });

    assert.equal((await confirm("Priya", proposal)).status, 200);
    assert.equal(
      (await activity("Priya", wo)).filter(fromProposal).length,
      1,
      "a decision inside its Undo is not in the trail",
    );
    assert.equal(await pastUndo(), 1);
    const entries = await activity("Priya", wo);
    const confirmed = entries.find(
      (e) => fromProposal(e) && e.action !== made.action,
    );
    assert.ok(confirmed);
    assert.equal(
      confirmed.action,
      "Agent proposal confirmed · Estimate, scheduled and shift",
    );
    assert.equal(confirmed.source, "Person");
    assert.equal(confirmed.actorName, "Priya Nair");
    assert.equal(confirmed.fields[0]?.name, "Proposed by");
    assert.equal(confirmed.fields[0]?.after, "Plant Copilot");
    const change = entries.find(
      (e) => e.table === "work_order" && e.proposedBy,
    );
    assert.ok(change, "the work order's own change names the agent");
    assert.equal(change.proposedBy, "Plant Copilot");
    assert.equal(change.actorName, "Priya Nair");
    assert.equal(change.source, "Person");
  });

  it("shows the block to everyone who reads the work order, Confirm and the tab and the count only to who could confirm; a Viewer sees the block but not the tab", async () => {
    const wo = await newOrder("Re-tension filler belt");
    const proposal = await proposeChange("Plant Copilot", wo, {
      scheduled_day: DAY_2,
      scheduled_shift_id: shift,
    });
    for (const [who, decides] of [
      ["Priya", true],
      ["Dana", false],
      ["Vic", false],
      ["Sam", false],
    ] as const) {
      const views = await block(who, wo);
      assert.deepEqual(
        views.map((v) => [v.id, v.may_decide]),
        [[proposal, decides]],
        who,
      );
    }
    const tab = await call(
      as("Priya"),
      "GET",
      `/api/sites/${north}/agent-proposals`,
    );
    assert.equal(tab.status, 200);
    assert.ok(tab.body.proposals.some((p: Answer) => p.id === proposal));
    // A Supervisor edits assets and locations, so has the tab (#575),
    // without the work order proposals it can't confirm.
    const samTab = await call(
      as("Sam"),
      "GET",
      `/api/sites/${north}/agent-proposals`,
    );
    assert.equal(samTab.status, 200);
    assert.ok(!samTab.body.proposals.some((p: Answer) => p.id === proposal));
    for (const who of ["Dana", "Vic", "Sam"]) {
      if (who !== "Sam") {
        const refused = await call(
          as(who),
          "GET",
          `/api/sites/${north}/agent-proposals`,
        );
        assert.equal(refused.status, 403, who);
      }
      const decide = await call(
        as(who),
        "POST",
        `/api/agent-proposals/${proposal}/confirm`,
        {
          seen: {},
        },
      );
      assert.equal(decide.status, 403, who);
    }
    const agentTab = await call(
      as("Plant Copilot"),
      "GET",
      `/api/sites/${north}/agent-proposals`,
    );
    assert.deepEqual(
      [agentTab.status, agentTab.body.error],
      [403, "person_only"],
    );

    const count = async (who: string) =>
      (await call(as(who), "GET", "/api/notifications/waiting")).body
        .agent_proposals;
    const priya = await count("Priya");
    assert.ok(priya.count >= 1, "the count lists it for a Planner");
    assert.equal(
      priya.count,
      tab.body.proposals.length,
      "the count is the tab",
    );
    for (const who of ["Dana", "Vic"])
      assert.equal(await count(who), null, who);
    assert.equal(
      (await count("Sam")).count,
      samTab.body.proposals.length,
      "a Supervisor's count is its tab",
    );
  });

  it("hides a two-site agent's source on the other site from a one-site reader, and refuses a source the agent can't read", async () => {
    const wo = await newOrder("Match pump spares");
    const sources = [{ kind: "asset", id: southPump }];
    const proposal = await proposeChange("Plant Copilot", wo, {
      estimated_hours: 6,
      sources,
    });
    const priya = await viewOf("Priya", proposal);
    assert.deepEqual(priya.sources, [], "South isn't Priya's to read");
    assert.equal(priya.cited, true);
    const omar = await viewOf("Omar", proposal);
    assert.deepEqual(
      omar.sources.map((s) => [s.kind, s.id, s.title]),
      [["asset", southPump, "Pump P-4"]],
    );

    const refused = await call(
      as("Shift Report Bot"),
      "PATCH",
      `/api/work-orders/${wo}`,
      {
        ...why,
        estimated_hours: 7,
        sources,
      },
    );
    assert.equal(refused.status, 400);
    assert.equal(refused.body.error, "source_refused");
  });

  it("refuses a confirm or reject after the decider's role is removed, and sends a decision back to waiting when the role goes inside Undo", async () => {
    const wo = await newOrder("Replace filler nozzle");
    const was = await stored(wo);
    const proposal = await proposeChange("Plant Copilot", wo, {
      estimated_hours: 3,
    });
    const view = await viewOf("Lena", proposal);
    await setRoles("Lena", north, ["Technician"]);
    try {
      for (const seen of [view.seen, { estimated_hours: 99 }]) {
        const res = await call(
          as("Lena"),
          "POST",
          `/api/agent-proposals/${proposal}/confirm`,
          {
            seen,
          },
        );
        assert.deepEqual(res, { status: 403, body: { error: "role_refused" } });
      }
      const reject = await call(
        as("Lena"),
        "POST",
        `/api/agent-proposals/${proposal}/reject`,
        {
          reason: "Not needed",
        },
      );
      assert.deepEqual(reject, {
        status: 403,
        body: { error: "role_refused" },
      });
      assert.equal(
        (await viewOf("Priya", proposal)).decided,
        null,
        "nothing changed",
      );
    } finally {
      await setRoles("Lena", north, ["Planner"]);
    }

    for (const decide of [
      () => confirm("Lena", proposal),
      () =>
        call(as("Lena"), "POST", `/api/agent-proposals/${proposal}/reject`, {
          reason: "Estimate is fine",
        }),
    ]) {
      assert.equal((await decide()).status, 200);
      await setRoles("Lena", north, ["Technician"]);
      try {
        assert.equal(await pastUndo(), 1);
      } finally {
        await setRoles("Lena", north, ["Planner"]);
      }
      const back = await viewOf("Priya", proposal);
      assert.deepEqual([back.state, back.decided], ["waiting", null]);
      assert.deepEqual(await stored(wo), was);
    }
    const trail = (await activity("Priya", wo)).filter(fromProposal);
    assert.deepEqual(
      trail.map((e) => e.action),
      [
        "Agent proposal back to waiting",
        "Agent proposal back to waiting",
        "Agent proposal made · 1 field",
      ],
    );
  });

  it("puts a decision back with Undo inside its window, and refuses Undo after it", async () => {
    const wo = await newOrder("Grease filler bearings");
    const was = await stored(wo);
    const proposal = await proposeChange("Plant Copilot", wo, {
      estimated_hours: 1.5,
    });
    const confirmed = await confirm("Priya", proposal);
    assert.equal(confirmed.status, 200);
    const pending = parseAgentProposalDecision(confirmed.body).proposal;
    assert.deepEqual([pending.state, pending.final], ["confirmed", false]);
    assert.ok(pending.undo_until, "the decider sees the Undo deadline");
    assert.equal(pending.undo_remaining_ms, 11_000);
    const other = await viewOf("Lena", proposal);
    assert.ok(!("undo_remaining_ms" in other));
    assert.deepEqual(
      [other.state, other.final, other.decided?.by_name, other.undo_until],
      ["confirmed", false, "Priya Nair", null],
      "everyone else sees who decided at once",
    );
    assert.equal(
      (await mine("Plant Copilot")).find((p) => p.id === proposal).state,
      "waiting",
      "the agent reads nothing until it is final",
    );
    assert.equal(
      (await call(as("Lena"), "POST", `/api/agent-proposals/${proposal}/undo`))
        .body.error,
      "undo_unavailable",
      "only the person who decided can undo",
    );
    const listed = async () =>
      (
        await call(as("Priya"), "GET", `/api/sites/${north}/agent-proposals`)
      ).body.proposals.some((p: Answer) => p.id === proposal);
    assert.equal(await listed(), false, "decided, so off the tab and counts");
    const busy = await confirm("Lena", proposal);
    assert.equal(busy.status, 409);
    assert.deepEqual(
      [busy.body.error, busy.body.state, busy.body.decided.by_name],
      ["already_decided", "confirmed", "Priya Nair"],
    );
    clock += REVIEW_UNDO_GRACE_MS - 1_000;
    assert.equal((await viewOf("Priya", proposal)).undo_remaining_ms, 1000);
    const undone = await call(
      as("Priya"),
      "POST",
      `/api/agent-proposals/${proposal}/undo`,
    );
    assert.equal(undone.status, 200, JSON.stringify(undone.body));
    assert.deepEqual(
      [undone.body.proposal.state, undone.body.proposal.decided],
      ["waiting", null],
    );
    assert.equal(await listed(), true, "back on the tab");
    assert.equal(await pastUndo(), 0);
    assert.deepEqual(await stored(wo), was, "nothing was written");

    assert.equal((await confirm("Priya", proposal)).status, 200);
    // The deadline passes between the due scan and rendering the detail.
    let scanned = false;
    const crossing = services(h.appPool, undefined, undefined, () => {
      if (scanned) return clock + REVIEW_UNDO_GRACE_MS;
      scanned = true;
      return clock;
    }).agentProposals;
    const due = await crossing.detail(id("Priya"), proposal);
    assert.ok("proposal" in due);
    assert.equal(due.proposal.final, false);
    assert.equal(due.proposal.undo_remaining_ms, 0);
    clock += REVIEW_UNDO_GRACE_MS;
    const late = await call(
      as("Priya"),
      "POST",
      `/api/agent-proposals/${proposal}/undo`,
    );
    assert.deepEqual(late, { status: 409, body: { error: "undo_too_late" } });
    assert.equal(await proposals.finalizeDue(), 1);
    assert.equal((await stored(wo)).estimated_hours, 1.5);
    assert.ok(!("undo_remaining_ms" in (await viewOf("Priya", proposal))));
    const kept = (await viewOf("Lena", proposal)).rows[0];
    assert.deepEqual(
      [kept?.now, kept?.changed_since],
      [kept?.base, null],
      "a confirmed proposal still shows what it replaced",
    );
    assert.notDeepEqual(kept?.now, kept?.proposed);
    const again = await call(
      as("Priya"),
      "POST",
      `/api/agent-proposals/${proposal}/undo`,
    );
    assert.deepEqual(again, { status: 409, body: { error: "undo_too_late" } });
  });

  it("holds the Undo open while undo-hold is on, and writes the decision once released", async () => {
    const wo = await newOrder("Clean filler sensor");
    const proposal = await proposeChange("Plant Copilot", wo, {
      estimated_hours: 0.5,
    });
    assert.equal((await confirm("Priya", proposal)).status, 200);
    const held = await call(
      as("Priya"),
      "POST",
      `/api/agent-proposals/${proposal}/undo-hold`,
      {
        hold: true,
      },
    );
    assert.equal(held.status, 200);
    assert.equal(held.body.held, true);
    assert.equal(
      (
        await call(
          as("Lena"),
          "POST",
          `/api/agent-proposals/${proposal}/undo-hold`,
          { hold: true },
        )
      ).body.error,
      "undo_unavailable",
    );
    clock += 12_000;
    assert.equal(
      await proposals.finalizeDue(),
      0,
      "still inside the held Undo",
    );
    assert.equal((await stored(wo)).estimated_hours, 2);
    assert.equal((await viewOf("Priya", proposal)).undo_remaining_ms, 11_000);
    const released = await call(
      as("Priya"),
      "POST",
      `/api/agent-proposals/${proposal}/undo-hold`,
      {
        hold: false,
      },
    );
    assert.equal(released.status, 200);
    assert.equal(released.body.held, false);
    clock += 12_000;
    assert.equal(await proposals.finalizeDue(), 1);
    assert.equal((await stored(wo)).estimated_hours, 0.5);
    assert.equal((await viewOf("Priya", proposal)).state, "confirmed");
  });

  it("leaves one decision, one change and one set of events when two people decide at once", async () => {
    const wo = await newOrder("Rebuild capper head");
    const planned = await call(as("Priya"), "PATCH", `/api/work-orders/${wo}`, {
      lead_id: id("Dana"),
      scheduled_day: DAY_1,
      scheduled_shift_id: shift,
    });
    assert.equal(planned.status, 200);
    const proposal = await proposeChange("Plant Copilot", wo, {
      scheduled_day: DAY_2,
    });
    const [priyaView, lenaView] = [
      await viewOf("Priya", proposal),
      await viewOf("Lena", proposal),
    ];
    const answers = await Promise.all([
      call(as("Priya"), "POST", `/api/agent-proposals/${proposal}/confirm`, {
        seen: priyaView.seen,
      }),
      call(as("Lena"), "POST", `/api/agent-proposals/${proposal}/confirm`, {
        seen: lenaView.seen,
      }),
    ]);
    assert.deepEqual(answers.map((a) => a.status).sort(), [200, 409]);
    const [won, lost] = [200, 409].map((s) =>
      answers.findIndex((a) => a.status === s),
    );
    const late = answers[lost as number]?.body;
    assert.equal(late?.error, "already_decided");
    assert.equal(
      late?.decided.by_name,
      won === 0 ? "Priya Nair" : "Lena Okafor",
    );
    const updates = async () =>
      (
        await h.pool.query(
          "SELECT count(*)::int AS n FROM audit_entry WHERE table_name = 'work_order' AND record_id = $1 AND action = 'update'",
          [wo],
        )
      ).rows[0].n;
    const before = await updates();
    const rescheduled = (await kinds(wo)).filter(
      (k) => k === "work_rescheduled",
    ).length;
    clock += REVIEW_UNDO_GRACE_MS + 1;
    const written = await Promise.all([
      proposals.finalizeDue(),
      proposals.finalizeDue(),
    ]);
    assert.equal(written[0] + written[1], 1);
    assert.equal(await updates(), before + 1);
    assert.equal(
      (await kinds(wo)).filter((k) => k === "work_rescheduled").length,
      rescheduled + 1,
    );
    assert.equal(
      (await kinds(proposal)).filter((k) => k === "agent_proposal_decided")
        .length,
      1,
    );
    assert.equal((await stored(wo)).scheduled_day, DAY_2);
  });

  it("asks for a choice on a field changed since the proposal, refuses a confirm on an old view, and sends a confirm back when the field changes inside Undo", async () => {
    const wo = await newOrder("Swap filler valve");
    const planned = await call(as("Priya"), "PATCH", `/api/work-orders/${wo}`, {
      scheduled_day: DAY_1,
      scheduled_shift_id: shift,
    });
    assert.equal(planned.status, 200);
    const proposal = await proposeChange("Plant Copilot", wo, {
      scheduled_day: DAY_2,
    });
    const old = await viewOf("Priya", proposal);
    const moved = await call(as("Lena"), "PATCH", `/api/work-orders/${wo}`, {
      scheduled_day: DAY_3,
    });
    assert.equal(moved.status, 200);
    // A later edit to another field doesn't take over the name.
    const other = await call(as("Priya"), "PATCH", `/api/work-orders/${wo}`, {
      estimated_hours: 3,
    });
    assert.equal(other.status, 200);

    const stale = await call(
      as("Priya"),
      "POST",
      `/api/agent-proposals/${proposal}/confirm`,
      {
        seen: old.seen,
      },
    );
    assert.equal(stale.status, 409);
    assert.equal(stale.body.error, "proposal_changed");
    const fresh = stale.body.proposal as AgentProposalView;
    assert.equal(fresh.rows[0]?.changed_since?.by_name, "Lena Okafor");
    assert.equal(fresh.rows[0]?.now?.value, DAY_3);
    const unchosen = await call(
      as("Priya"),
      "POST",
      `/api/agent-proposals/${proposal}/confirm`,
      {
        seen: fresh.seen,
      },
    );
    assert.deepEqual(unchosen, {
      status: 400,
      body: { error: "invalid", field: "choices", problem: "required" },
    });
    const chosen = await call(
      as("Priya"),
      "POST",
      `/api/agent-proposals/${proposal}/confirm`,
      {
        seen: fresh.seen,
        choices: { scheduled_day: "proposed" },
      },
    );
    assert.equal(chosen.status, 200, JSON.stringify(chosen.body));

    // Inside the Undo, Lena moves it again: the decision was on other values.
    const again = await call(as("Lena"), "PATCH", `/api/work-orders/${wo}`, {
      scheduled_day: DAY_1,
    });
    assert.equal(again.status, 200);
    assert.equal(await pastUndo(), 1);
    assert.equal((await stored(wo)).scheduled_day, DAY_1, "Lena's day stands");
    const back = await viewOf("Priya", proposal);
    assert.deepEqual([back.state, back.decided], ["waiting", null]);

    const kept = await confirm("Priya", proposal, {
      choices: { scheduled_day: "now" },
    });
    assert.equal(kept.status, 200);
    assert.equal(await pastUndo(), 1);
    const done = await viewOf("Priya", proposal);
    assert.equal(done.state, "edited");
    assert.equal(done.rows[0]?.outcome, "kept_now");
    assert.equal((await stored(wo)).scheduled_day, DAY_1);
  });

  it("refuses a confirm after the work order closes and closes the proposal; one decided before closes when its Undo ends", async () => {
    for (const decidedFirst of [false, true]) {
      const wo = await newOrder(
        decidedFirst ? "Fit new hopper lid" : "Fit hopper sensor",
      );
      const proposal = await proposeChange("Plant Copilot", wo, {
        estimated_hours: 8,
      });
      const view = await viewOf("Priya", proposal);
      if (decidedFirst)
        assert.equal((await confirm("Priya", proposal)).status, 200);
      const cancelled = await call(
        as("Lena"),
        "POST",
        `/api/work-orders/${wo}/cancel`,
        {
          from: "approved",
          reason: "Raised twice",
        },
      );
      assert.equal(cancelled.status, 200, JSON.stringify(cancelled.body));
      if (decidedFirst) assert.equal(await pastUndo(), 1);
      else {
        const res = await call(
          as("Priya"),
          "POST",
          `/api/agent-proposals/${proposal}/confirm`,
          {
            seen: view.seen,
          },
        );
        assert.equal(res.status, 409);
        assert.equal(res.body.error, "work_order_locked");
        assert.equal(res.body.proposal.state, "closed");
      }
      const closed = await viewOf("Priya", proposal);
      assert.deepEqual(
        [closed.state, closed.closed_as],
        ["closed", "cancelled"],
      );
      assert.equal((await stored(wo)).estimated_hours, 2);
      const own = (await mine("Plant Copilot")).find((p) => p.id === proposal);
      assert.match(
        own.closed_reason,
        /is Cancelled, so this can’t be confirmed\. Nothing changed\./,
      );
    }
  });

  it("creates nothing for a rejected create, and one record for a confirmed one, with the urgency the person picked and the priority shown saved", async () => {
    const createBody = (title: string, newId: string) => ({
      ...why,
      id: newId,
      sources: [{ kind: "asset", id: filler }],
      asset_id: filler,
      location_id: null,
      title,
      work_type: "corrective",
      urgency: "normal",
    });
    const rejectId = randomUUID();
    const rejectRes = await call(
      as("Plant Copilot"),
      "POST",
      `/api/sites/${north}/work-orders`,
      createBody("Filler infeed jams", rejectId),
    );
    assert.equal(rejectRes.status, 202, JSON.stringify(rejectRes.body));
    const rejected = await call(
      as("Priya"),
      "POST",
      `/api/agent-proposals/${rejectId}/reject`,
      {
        reason: "Raised by hand already",
      },
    );
    assert.equal(rejected.status, 200);
    assert.equal(await pastUndo(), 1);
    const none = await h.pool.query("SELECT 1 FROM work_order WHERE id = $1", [
      rejectId,
    ]);
    assert.equal(none.rowCount, 0, "a rejected create creates nothing");

    const newId = randomUUID();
    const body = createBody("Filler outfeed guard loose", newId);
    const made = await call(
      as("Plant Copilot"),
      "POST",
      `/api/sites/${north}/work-orders`,
      body,
    );
    assert.equal(made.status, 202);
    const retry = await call(
      as("Plant Copilot"),
      "POST",
      `/api/sites/${north}/work-orders`,
      body,
    );
    assert.equal(retry.status, 200, "a retry of the same create");
    assert.equal(retry.body.proposal.id, newId);
    const other = await call(
      as("Plant Copilot"),
      "POST",
      `/api/sites/${north}/work-orders`,
      {
        ...body,
        title: "Something else",
      },
    );
    assert.deepEqual([other.status, other.body.error], [409, "id_taken"]);
    assert.equal(
      (
        await h.pool.query("SELECT 1 FROM agent_proposal WHERE id = $1", [
          newId,
        ])
      ).rowCount,
      1,
    );

    const preview = await viewOf("Priya", newId);
    assert.equal(preview.record, null);
    assert.equal(preview.place?.asset?.name, "Filler F-12");
    assert.equal(preview.urgency?.suggested, "normal");
    const high = preview.urgency?.options.find((o) => o.urgency === "high");
    assert.equal(high?.priority, 2);
    const unpicked = await call(
      as("Priya"),
      "POST",
      `/api/agent-proposals/${newId}/confirm`,
      {
        seen: {},
      },
    );
    assert.deepEqual(unpicked, {
      status: 400,
      body: { error: "invalid", field: "urgency", problem: "required" },
    });
    const confirmed = await call(
      as("Priya"),
      "POST",
      `/api/agent-proposals/${newId}/confirm`,
      {
        seen: {},
        urgency: "high",
        priority: high?.priority,
      },
    );
    assert.equal(confirmed.status, 200, JSON.stringify(confirmed.body));
    const decision = parseAgentProposalDecision(confirmed.body);
    assert.equal(decision.work_order?.id, newId);
    assert.equal(
      decision.proposal.state,
      "confirmed",
      "a create is written at once",
    );
    const rows = await h.pool.query(
      "SELECT urgency, priority, created_by FROM work_order WHERE id = $1",
      [newId],
    );
    assert.deepEqual(rows.rows, [
      { urgency: "high", priority: 2, created_by: id("Priya") },
    ]);
    const twice = await call(
      as("Priya"),
      "POST",
      `/api/agent-proposals/${newId}/confirm`,
      {
        seen: {},
        urgency: "high",
        priority: 2,
      },
    );
    assert.equal(twice.body.error, "already_decided");
    assert.deepEqual(
      await call(as("Priya"), "POST", `/api/agent-proposals/${newId}/undo`),
      { status: 409, body: { error: "undo_too_late" } },
      "a confirmed create has no Undo",
    );
    const own = (await mine("Plant Copilot")).find((p) => p.id === newId);
    assert.deepEqual(own.urgency, { suggested: "normal", picked: "high" });
    assert.equal(own.work_order_code, decision.work_order?.code);
  });

  it("refuses the create preview and the queue to someone who couldn't confirm it", async () => {
    const newId = randomUUID();
    const made = await call(
      as("Plant Copilot"),
      "POST",
      `/api/sites/${north}/work-orders`,
      {
        ...why,
        id: newId,
        asset_id: filler,
        location_id: null,
        title: "Label printer misfeeds",
        work_type: "corrective",
        urgency: "low",
      },
    );
    assert.equal(made.status, 202);
    for (const who of ["Dana", "Vic", "Sam"]) {
      const preview = await call(
        as(who),
        "GET",
        `/api/agent-proposals/${newId}`,
      );
      assert.deepEqual(
        preview,
        { status: 403, body: { error: "role_refused" } },
        who,
      );
      const queue = await call(
        as(who),
        "GET",
        `/api/sites/${north}/agent-proposals`,
      );
      if (who === "Sam")
        // A Supervisor's tab holds asset and location proposals only (#575).
        assert.ok(
          !queue.body.proposals.some((p: Answer) => p.id === newId),
          who,
        );
      else assert.equal(queue.status, 403, who);
    }
    const tess = await call(as("Tess"), "GET", `/api/agent-proposals/${newId}`);
    assert.equal(tess.status, 404, "a Planner at another site");

    assert.equal(
      (
        await call(
          as("Priya"),
          "POST",
          `/api/agent-proposals/${newId}/reject`,
          {
            reason: "Already on the list",
          },
        )
      ).status,
      200,
    );
    await pastUndo();
    const other = await proposeChange(
      "Plant Copilot",
      await newOrder("Align label printer"),
      { estimated_hours: 3 },
    );
    const earlierFor = async (who: string) => {
      const res = await call(as(who), "GET", `/api/agent-proposals/${other}`);
      return parseAgentProposalDetail(res.body).earlier.map((e) => e.id);
    };
    assert.ok((await earlierFor("Priya")).includes(newId));
    assert.ok(
      !(await earlierFor("Vic")).includes(newId),
      "a Viewer isn't shown a rejected create",
    );
  });

  it("refuses a create carrying a priority override", async () => {
    const newId = randomUUID();
    const res = await call(
      as("Plant Copilot"),
      "POST",
      `/api/sites/${north}/work-orders`,
      {
        ...why,
        id: newId,
        asset_id: filler,
        location_id: null,
        title: "Filler down",
        work_type: "breakdown",
        urgency: "high",
        override: { priority: 1, reason: "Line stopped" },
      },
    );
    assert.equal(res.status, 400);
    assert.equal(res.body.error, "override_not_allowed");
    assert.equal(
      (
        await h.pool.query("SELECT 1 FROM agent_proposal WHERE id = $1", [
          newId,
        ])
      ).rowCount,
      0,
    );
  });

  it("shows the refreshed priority when the asset was rescored after a create was proposed, saves only the priority confirmed, and a Priority 1 tells the Supervisor", async () => {
    const conveyor = await withActor(h.pool, h.admin, async (tx) => {
      const bay = (
        await tx.client.query("SELECT location_id FROM asset WHERE id = $1", [
          filler,
        ])
      ).rows[0].location_id;
      return createRecord(tx, "asset", {
        site_id: north,
        name: "Conveyor C-7",
        location_id: bay,
      });
    });
    const newId = randomUUID();
    const made = await call(
      as("Plant Copilot"),
      "POST",
      `/api/sites/${north}/work-orders`,
      {
        ...why,
        id: newId,
        asset_id: conveyor.id,
        location_id: null,
        title: "Conveyor C-7 belt fraying",
        work_type: "corrective",
        urgency: "high",
      },
    );
    assert.equal(made.status, 202);
    const shown = (await viewOf("Priya", newId)).urgency?.options.find(
      (o) => o.urgency === "high",
    );
    assert.equal(shown?.priority, 2);
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "asset", conveyor.id, {
        criticality: JSON.stringify({
          safety: 5,
          production: 5,
          quality: 5,
          repairCost: 5,
        }),
      }),
    );
    const changed = await call(
      as("Priya"),
      "POST",
      `/api/agent-proposals/${newId}/confirm`,
      {
        seen: {},
        urgency: "high",
        priority: shown?.priority,
      },
    );
    assert.equal(changed.status, 409);
    assert.equal(changed.body.error, "priority_changed");
    const refreshed = changed.body.proposal as AgentProposalView;
    assert.equal(
      refreshed.urgency?.options.find((o) => o.urgency === "high")?.priority,
      1,
    );
    assert.ok(refreshed.urgency?.rescored, "says the asset was rescored");
    assert.equal(
      (await h.pool.query("SELECT 1 FROM work_order WHERE id = $1", [newId]))
        .rowCount,
      0,
      "nothing saved at a priority Priya didn't see",
    );
    await dispatchEvents(h.appPool);
    const confirmed = await call(
      as("Priya"),
      "POST",
      `/api/agent-proposals/${newId}/confirm`,
      {
        seen: {},
        urgency: "high",
        priority: 1,
      },
    );
    assert.equal(confirmed.status, 200);
    assert.equal((await stored(newId)).priority, 1);
    await dispatchEvents(h.appPool);
    assert.deepEqual(await told(newId), [
      { person_id: id("Sam"), kind: "priority_one_created" },
    ]);
  });

  it("reads the reject reason back to the agent and to people", async () => {
    const wo = await newOrder("Calibrate fill weights");
    const proposal = await proposeChange("Plant Copilot", wo, {
      estimated_hours: 9,
    });
    const blank = await call(
      as("Priya"),
      "POST",
      `/api/agent-proposals/${proposal}/reject`,
      {
        reason: "  ",
      },
    );
    assert.equal(blank.status, 400);
    assert.equal(blank.body.field, "reason");
    // Only a comment's reject checks this (#1525), so it is refused, not ignored.
    const unchecked = await call(
      as("Priya"),
      "POST",
      `/api/agent-proposals/${proposal}/reject`,
      { reason: "Weights were checked on Monday", seen_decision: 0 },
    );
    assert.deepEqual(unchecked, {
      status: 400,
      body: { error: "bad_request" },
    });
    const rejected = await call(
      as("Priya"),
      "POST",
      `/api/agent-proposals/${proposal}/reject`,
      {
        reason: "Weights were checked on Monday",
      },
    );
    assert.equal(rejected.status, 200);
    assert.equal(
      rejected.body.proposal.reject_reason,
      "Weights were checked on Monday",
    );
    assert.equal(
      (await viewOf("Lena", proposal)).reject_reason,
      null,
      "not until it is final",
    );
    assert.equal(await pastUndo(), 1);
    for (const who of ["Lena", "Dana"]) {
      const view = await viewOf(who, proposal);
      assert.deepEqual(
        [view.state, view.reject_reason],
        ["rejected", "Weights were checked on Monday"],
      );
    }
    const own = (await mine("Plant Copilot")).find((p) => p.id === proposal);
    assert.deepEqual(
      [own.state, own.reject_reason],
      ["rejected", "Weights were checked on Monday"],
    );
    const entry = (await activity("Priya", wo)).find(
      (e) => e.action === "Agent proposal rejected",
    );
    assert.ok(entry);
    assert.deepEqual(
      entry.fields.find((f) => f.name === "Reject reason")?.after,
      "Weights were checked on Monday",
    );
  });

  it("keeps field provenance for unchanged, edited and rejected", async () => {
    const wo = await newOrder("Replace filler gearbox");
    const proposal = await proposeChange("Plant Copilot", wo, {
      estimated_hours: 3,
      scheduled_day: DAY_1,
      scheduled_shift_id: shift,
    });
    const res = await confirm("Priya", proposal, {
      edits: { estimated_hours: 4 },
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(await pastUndo(), 1);
    const view = await viewOf("Dana", proposal);
    assert.equal(view.state, "edited");
    assert.deepEqual(
      view.rows.map((r) => [
        r.field,
        r.proposed.value,
        r.saved?.value,
        r.outcome,
      ]),
      [
        ["estimated_hours", 3, 4, "edited"],
        ["scheduled_day", DAY_1, DAY_1, "unchanged"],
        ["scheduled_shift_id", shift, shift, "unchanged"],
      ],
    );
    const own = (await mine("Plant Copilot")).find((p) => p.id === proposal);
    assert.deepEqual(
      own.fields.map((f: Answer) => [f.field, f.saved, f.outcome]),
      [
        ["estimated_hours", 4, "edited"],
        ["scheduled_day", DAY_1, "unchanged"],
        ["scheduled_shift_id", shift, "unchanged"],
      ],
    );
    assert.deepEqual(
      [(await stored(wo)).estimated_hours, (await stored(wo)).scheduled_day],
      [4, DAY_1],
    );
    const edited = (await activity("Priya", wo)).find((e) =>
      e.action.startsWith("Agent proposal edited"),
    );
    assert.ok(edited);
    assert.deepEqual(
      edited.fields.find((f) => f.name === "Estimate"),
      { name: "Estimate", before: "3 h", after: "4 h" },
    );
    assert.deepEqual(
      edited.fields.find((f) => f.name === "Scheduled")?.before,
      null,
      "an unchanged field shows only what was saved",
    );

    const second = await proposeChange("Plant Copilot", wo, {
      estimated_hours: 6,
    });
    await call(as("Priya"), "POST", `/api/agent-proposals/${second}/reject`, {
      reason: "Four hours is right",
    });
    assert.equal(await pastUndo(), 1);
    const gone = (await mine("Plant Copilot")).find((p) => p.id === second);
    assert.deepEqual(
      [gone.state, gone.fields[0].saved, gone.fields[0].outcome],
      ["rejected", null, null],
    );
  });

  it("keeps a waiting proposal after the agent's key is revoked, for a person to decide", async () => {
    await addAgent("Night Shift Bot", [{ site_id: north, roles: ["Planner"] }]);
    const wo = await newOrder("Inspect filler chain guard");
    const proposal = await proposeChange("Night Shift Bot", wo, {
      estimated_hours: 2.5,
    });
    const { id: agent, keyId } = agents.get("Night Shift Bot") as {
      id: string;
      keyId: string;
    };
    const grant = await call(ada, "PUT", `/api/agents/${agent}/grants`, {
      site_id: north,
      action: "editWorkOrders",
      on: true,
    });
    assert.equal(grant.status, 200, JSON.stringify(grant.body));
    assert.equal((await detailOf("Priya", proposal)).effective_grant_count, 1);
    const recordReader = await detailOf("Vic", proposal);
    assert.equal(recordReader.proposal.may_decide, false);
    assert.equal(Object.hasOwn(recordReader, "effective_grant_count"), false);

    const spare = await call(ada, "POST", `/api/agents/${agent}/keys`);
    assert.equal(spare.status, 201, JSON.stringify(spare.body));
    const revoke = (key: string) =>
      call(ada, "POST", `/api/agents/${agent}/keys/${key}/revoke`);
    assert.equal((await revoke(keyId)).status, 200);
    assert.equal((await detailOf("Priya", proposal)).effective_grant_count, 1);
    assert.equal(
      (await revoke(parseAgentWithKey(spare.body).key.id)).status,
      200,
    );
    assert.equal((await detailOf("Priya", proposal)).effective_grant_count, 0);
    const people = await call(ada, "GET", `/api/people?site=${north}`);
    const listed = people.body.agents.find(
      (row: { id: string }) => row.id === agent,
    );
    assert.equal(listed?.grant_count, 1);
    assert.equal(listed?.effective_grant_count, 0);

    const refused = await call(
      as("Night Shift Bot"),
      "GET",
      "/api/agent-proposals/mine",
    );
    assert.equal(refused.status, 401);
    const view = await viewOf("Priya", proposal);
    assert.equal(view.state, "waiting");
    assert.ok(view.agent.key_revoked_at, "says the key was revoked");
    assert.equal((await confirm("Priya", proposal)).status, 200);
    assert.equal(await pastUndo(), 1);
    assert.equal((await stored(wo)).estimated_hours, 2.5);
  });

  it("lets people decide an agent's waiting proposals while its person has no access, and says its key is off (#1008)", async () => {
    people.set("Kit", await h.person("Kit Sample"));
    await member(north, "Kit", ["Technician"]);
    const added = await call(ada, "POST", "/api/agents", {
      name: "Kit helper",
      acts_for_id: id("Kit"),
      sites: [{ site_id: north, roles: ["Planner"] }],
      company_role: null,
    });
    assert.equal(added.status, 201, JSON.stringify(added.body));
    const { agent, key } = parseAgentWithKey(added.body);
    keys.set("Kit helper", { authorization: `Bearer ${key.key}` });
    const proposed = [];
    for (const title of ["Check guard A", "Check guard B", "Check guard C"])
      proposed.push(
        await proposeChange("Kit helper", await newOrder(title), {
          estimated_hours: 3,
        }),
      );
    const [first, second, third] = proposed as [string, string, string];
    assert.equal((await viewOf("Priya", first)).agent.key_off, null);
    const waiting = async () =>
      (await call(ada, "GET", `/api/agents/${agent.id}`)).body
        .waiting_proposals;
    assert.equal(await waiting(), 3);
    const spare = await call(ada, "POST", `/api/agents/${agent.id}/keys`);
    assert.equal(spare.status, 201, JSON.stringify(spare.body));
    const grant = await call(ada, "PUT", `/api/agents/${agent.id}/grants`, {
      site_id: north,
      action: "editWorkOrders",
      on: true,
    });
    assert.equal(grant.status, 200, JSON.stringify(grant.body));
    assert.equal((await detailOf("Priya", first)).effective_grant_count, 1);

    const ended = await call(
      ada,
      "POST",
      `/api/people/${id("Kit")}/end-access`,
    );
    assert.equal(ended.status, 200, JSON.stringify(ended.body));
    assert.equal((await detailOf("Priya", first)).effective_grant_count, 0);
    const listing = await call(ada, "GET", `/api/people?site=${north}`);
    const listed = listing.body.agents.find(
      (row: { id: string }) => row.id === agent.id,
    );
    assert.equal(listed?.grant_count, 1);
    assert.equal(listed?.effective_grant_count, 0);
    const off = (await viewOf("Priya", first)).agent.key_off;
    assert.equal(off?.person_name, "Kit Sample");
    assert.equal(off?.many_keys, true);
    assert.ok(off?.ended_at);
    const refused = await call(
      as("Kit helper"),
      "GET",
      "/api/agent-proposals/mine",
    );
    assert.equal(refused.status, 401);
    assert.equal(refused.body.error, "person_access_ended");

    assert.equal((await confirm("Priya", first)).status, 200);
    const rejected = await call(
      as("Priya"),
      "POST",
      `/api/agent-proposals/${second}/reject`,
      { reason: "Guard was checked on Monday" },
    );
    assert.equal(rejected.status, 200, JSON.stringify(rejected.body));
    assert.equal(await waiting(), 1);
    assert.equal((await pastUndo()) >= 1, true);
    assert.equal((await viewOf("Priya", third)).state, "waiting");

    const revoked = await call(
      ada,
      "POST",
      `/api/agents/${agent.id}/keys/${key.id}/revoke`,
    );
    assert.equal(revoked.status, 200, JSON.stringify(revoked.body));
    const view = await viewOf("Priya", third);
    assert.ok(view.agent.key_revoked_at);
    assert.equal(view.agent.key_off, null);
  });

  it("sends the assigned and rescheduled notifications on confirm, as the person who confirmed", async () => {
    const wo = await newOrder("Replace filler star wheel");
    const planned = await call(as("Priya"), "PATCH", `/api/work-orders/${wo}`, {
      lead_id: id("Dana"),
      scheduled_day: DAY_1,
      scheduled_shift_id: shift,
    });
    assert.equal(planned.status, 200);
    await dispatchEvents(h.appPool);
    const before = await kinds(wo);
    const proposal = await proposeChange("Plant Copilot", wo, {
      scheduled_day: DAY_2,
      assignee_ids: [id("Marco")],
    });
    await dispatchEvents(h.appPool);
    assert.deepEqual(
      await kinds(wo),
      before,
      "proposing raises no work order event",
    );
    assert.deepEqual(
      (await told(wo)).map((r) => r.person_id),
      [id("Dana")],
      "only Dana's earlier assignment",
    );
    assert.equal((await confirm("Lena", proposal)).status, 200);
    assert.equal(await pastUndo(), 1);
    const raised = await h.pool.query<{
      kind: string;
      actor_person_id: string;
    }>(
      `SELECT kind, actor_person_id FROM hum_event
       WHERE record_id = $1 AND kind IN ('work_assigned', 'work_rescheduled')
       ORDER BY created_at DESC, id DESC LIMIT 2`,
      [wo],
    );
    assert.deepEqual(
      raised.rows.map((r) => [r.kind, r.actor_person_id]).sort(),
      [
        ["work_assigned", id("Lena")],
        ["work_rescheduled", id("Lena")],
      ],
    );
    await dispatchEvents(h.appPool);
    const now = await told(wo);
    assert.equal(
      now.find((r) => r.person_id === id("Marco"))?.kind,
      "work_assigned",
    );
    assert.equal(
      now.find((r) => r.person_id === id("Dana"))?.kind,
      "work_rescheduled",
    );
    assert.equal(
      now.find((r) => r.person_id === id("Lena")),
      undefined,
      "never your own change",
    );
  });

  it("confirms a priority override as the person, with the agent's reason", async () => {
    const wo = await newOrder("Filler bowl leaking");
    const was = await stored(wo);
    const res = await call(
      as("Plant Copilot"),
      "POST",
      `/api/work-orders/${wo}/priority`,
      {
        ...why,
        from: was.priority,
        to: 2,
      },
    );
    assert.equal(res.status, 202, JSON.stringify(res.body));
    const proposal = res.body.proposal.id;
    const view = await viewOf("Priya", proposal);
    assert.equal(view.kind, "priority");
    assert.deepEqual(
      view.rows.map((r) => [r.field, r.base?.value, r.proposed.value]),
      [["priority", was.priority, 2]],
    );
    assert.equal((await confirm("Priya", proposal)).status, 200);
    assert.equal(await pastUndo(), 1);
    const after = await h.pool.query(
      "SELECT priority, priority_overridden, updated_by FROM work_order WHERE id = $1",
      [wo],
    );
    assert.deepEqual(after.rows[0], {
      priority: 2,
      priority_overridden: true,
      updated_by: id("Priya"),
    });
  });

  it("never shows proposed values to someone who can't read the work order", async () => {
    const wo = await newOrder("Seal the filler hopper");
    const proposal = await proposeChange("Plant Copilot", wo, {
      title: "Seal and gasket the filler hopper",
    });
    for (const path of [
      `/api/work-orders/${wo}/agent-proposals`,
      `/api/agent-proposals/${proposal}`,
    ]) {
      const res = await call(as("Tess"), "GET", path);
      assert.equal(res.status, 404, path);
      assert.doesNotMatch(JSON.stringify(res.body), /gasket/);
    }
    const decide = await call(
      as("Tess"),
      "POST",
      `/api/agent-proposals/${proposal}/confirm`,
      {
        seen: {},
      },
    );
    assert.equal(decide.status, 404);
    const trail = await call(
      as("Tess"),
      "GET",
      `/api/sites/${north}/audit?record=${wo}&table=work_order`,
    );
    assert.doesNotMatch(JSON.stringify(trail.body), /gasket/);
  });

  it("gives a contractor guest assigned to the work order no proposal on web, phone or API, while a Viewer sees it", async () => {
    const wo = await newOrder("Replace filler guard");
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
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "work_order", wo, {
        assignee_ids: JSON.stringify([invited.body.guest.id]),
      }),
    );
    const proposal = await proposeChange("Plant Copilot", wo, {
      description: "Guard hinge cracked through",
    });
    assert.equal((await block("Vic", wo)).length, 1, "a Viewer sees it");

    const order = await call(guest, "GET", `/api/work-orders/${wo}`);
    assert.equal(order.status, 200, "the guest reads their work order");
    assert.deepEqual(
      await call(guest, "GET", `/api/work-orders/${wo}/agent-proposals`),
      { status: 200, body: { proposals: [] } },
      "what web and phone ask for the block",
    );
    for (const path of [
      `/api/agent-proposals/${proposal}`,
      `/api/sites/${north}/agent-proposals`,
    ])
      assert.ok([403, 404].includes((await call(guest, "GET", path)).status));
    const pulled = await h
      .httpTransport(joined.body.token)
      .pull({ cursors: {} });
    assert.ok(JSON.stringify(pulled).includes(wo), "the phone pulls the order");
    for (const [what, sent] of [
      ["the record", order.body],
      ["phone sync", pulled],
    ] as const)
      assert.doesNotMatch(
        JSON.stringify(sent),
        new RegExp(`Guard hinge|${proposal}`),
        what,
      );
  });

  it("refuses a change that changes nothing", async () => {
    const wo = await newOrder("Check filler air supply");
    const res = await call(
      as("Plant Copilot"),
      "PATCH",
      `/api/work-orders/${wo}`,
      {
        ...why,
        estimated_hours: 2,
      },
    );
    assert.deepEqual([res.status, res.body.error], [400, "bad_request"]);
  });

  it("leaves a person's own create, edit and priority change as before, with no proposal", async () => {
    const count = async () =>
      (await h.pool.query("SELECT count(*)::int AS n FROM agent_proposal"))
        .rows[0].n;
    const before = await count();
    const wo = await newOrder("Change filler filter");
    const edit = await call(as("Priya"), "PATCH", `/api/work-orders/${wo}`, {
      estimated_hours: 3,
      title: "Change filler air filter",
    });
    assert.equal(edit.status, 200);
    assert.equal(edit.body.work_order.title, "Change filler air filter");
    const was = await stored(wo);
    const priority = await call(
      as("Priya"),
      "POST",
      `/api/work-orders/${wo}/priority`,
      {
        from: was.priority,
        to: 1,
        reason: "Line 3 waits on it",
      },
    );
    assert.equal(priority.status, 200, JSON.stringify(priority.body));
    assert.equal((await stored(wo)).priority, 1);
    assert.equal(await count(), before);
  });

  it("works with site AI off: no AI call was made by any proposal", async () => {
    const setting = await h.pool.query(
      "SELECT 1 FROM site_ai_setting WHERE site_id = $1 AND mode <> 'off'",
      [north],
    );
    assert.equal(setting.rowCount, 0);
    assert.equal(aiCalls, 0);
  });

  it("does not ask for a stale choice when a person saved the proposed estimate", async () => {
    const wo = await newOrder("Inspect the transfer belt");
    const proposal = await proposeChange("Plant Copilot", wo, {
      estimated_hours: 3.5,
    });
    const changed = await call(as("Priya"), "PATCH", `/api/work-orders/${wo}`, {
      estimated_hours: 3.5,
    });
    assert.equal(changed.status, 200);
    const view = await viewOf("Priya", proposal);
    assert.equal(view.rows[0]?.now?.value, 3.5);
    assert.equal(view.rows[0]?.changed_since, null);
    const confirmed = await call(
      as("Priya"),
      "POST",
      `/api/agent-proposals/${proposal}/confirm`,
      { seen: view.seen },
    );
    assert.equal(confirmed.status, 200);
    assert.equal(await pastUndo(), 1);
  });

  it("lists supplied create fields and explicit update clears in the queue", async () => {
    const wo = await newOrder("Check the return roller");
    const cleared = await proposeChange("Plant Copilot", wo, {
      estimated_hours: null,
    });
    const createId = randomUUID();
    const created = await call(
      as("Plant Copilot"),
      "POST",
      `/api/sites/${north}/work-orders`,
      {
        ...why,
        id: createId,
        asset_id: filler,
        title: "Inspect the feed chute",
        work_type: "corrective",
        urgency: "low",
      },
    );
    assert.equal(created.status, 202);
    const queue = await call(
      as("Priya"),
      "GET",
      `/api/sites/${north}/agent-proposals`,
    );
    assert.equal(queue.status, 200);
    const rows = parseAgentProposalQueue(queue.body).proposals;
    assert.deepEqual(rows.find((row) => row.id === cleared)?.fields, [
      "estimated_hours",
    ]);
    assert.deepEqual(rows.find((row) => row.id === createId)?.fields, [
      "title",
      "work_type",
    ]);
  });
});
