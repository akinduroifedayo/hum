import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { agentChips, trayRows } from "../../web/src/agent-proposals-model.ts";
import {
  editControl,
  emptyQueue,
  proposalsWaiting,
} from "../../mobile/src/agent-proposals/model.ts";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type AddAgentRequest,
  type AgentProposalView,
  parseAgentProposalDetail,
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

describe("independent #572 proposal probes", () => {
  let h: SyncHarness;
  let app: ReturnType<typeof createApp>;
  let proposals: ReturnType<typeof services>["agentProposals"];
  let clock = Date.now();
  let ada: Headers;
  let north: string;
  let south: string;
  let filler: string;
  const people = new Map<string, string>();
  const tokens = new Map<string, Headers>();
  const keys = new Map<string, Headers>();

  const id = (who: string) => people.get(who) as string;
  const as = (who: string) => (tokens.get(who) ?? keys.get(who)) as Headers;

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
    keys.set(name, { authorization: `Bearer ${added.key.key}` });
  }

  async function member(site: string, who: string, roles: Role[]) {
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site,
        person_id: id(who),
        roles,
      }),
    );
  }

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

  const changePath = (wo: string) => `/api/work-orders/${wo}`;
  const proposalPath = (proposal: string) => `/api/agent-proposals/${proposal}`;
  const queuePath = () => `/api/sites/${north}/agent-proposals`;

  const createProposal = async () => {
    const result = await call(
      as("Plant Copilot"),
      "POST",
      `/api/sites/${north}/work-orders`,
      {
        ...why,
        asset_id: filler,
        title: "Inspect the raised belt guard",
        work_type: "corrective",
        urgency: "high",
      },
    );
    assert.equal(result.status, 202, JSON.stringify(result.body));
    return result.body.proposal.id as string;
  };

  it("priority table edited inside create confirmation", async () => {
    const proposal = await createProposal();
    const view = await viewOf("Priya", proposal);
    const shown = view.urgency?.options.find(
      (option) => option.urgency === "high",
    )?.priority;
    assert.equal(shown, 2);
    const path = `/api/sites/${north}/priority-setting`;
    const setting = await call(ada, "GET", path);
    assert.equal(setting.status, 200);
    const table = setting.body.priority_table;
    table.high.C = 1;

    // Suspend the real confirmation transaction after its first table read.
    // Complete the Admin's real save on a separate connection before resuming.
    const connect = h.appPool.connect.bind(h.appPool);
    let settingsStatus: number | undefined;
    h.appPool.connect = ((...connectArgs: unknown[]) => {
      if (connectArgs.length > 0)
        return Reflect.apply(connect, h.appPool, connectArgs);
      return connect().then((client) => {
        h.appPool.connect = connect;
        const query = client.query;
        client.query = async function (sql: string, ...args: unknown[]) {
          const result = await Reflect.apply(query, client, [sql, ...args]);
          if (
            sql.includes(
              "SELECT priority_table, targets, version FROM site_priority_setting",
            )
          ) {
            client.query = query;
            settingsStatus = (await call(ada, "PUT", path, setting.body))
              .status;
          }
          return result;
        } as typeof client.query;
        return client;
      });
    }) as typeof h.appPool.connect;
    let answer: Awaited<ReturnType<typeof call>>;
    try {
      answer = await call(
        as("Priya"),
        "POST",
        `${proposalPath(proposal)}/confirm`,
        {
          seen: view.seen,
          urgency: "high",
          priority: shown,
        },
      );
    } finally {
      h.appPool.connect = connect;
    }
    assert.equal(settingsStatus, 200);
    await dispatchEvents(h.appPool);
    const saved = await stored(proposal);
    const output = {
      preview: shown,
      confirm: answer.status,
      error: answer.body?.error ?? null,
      refreshed:
        answer.body?.proposal?.urgency?.options?.find(
          (option: Answer) => option.urgency === "high",
        )?.priority ?? null,
      saved: saved?.priority ?? null,
      priorityOneNotices: (await told(proposal)).filter(
        (n) => n.kind === "priority_one_created",
      ).length,
    };
    // A refusal leaves the proposal waiting. Clean it up either way for other probes.
    if (!saved) {
      const fresh = await viewOf("Priya", proposal);
      const priority = fresh.urgency?.options.find(
        (option) => option.urgency === "high",
      )?.priority;
      assert.equal(
        (await confirm("Priya", proposal, { urgency: "high", priority }))
          .status,
        200,
      );
    }
    console.log("priority", JSON.stringify(output));
    assert.deepEqual(output, {
      preview: 2,
      confirm: 409,
      error: "priority_changed",
      refreshed: 1,
      saved: null,
      priorityOneNotices: 0,
    });
  });

  it("a fresh queue during Undo agrees with the count", async () => {
    const wo = await newOrder("Measure gaskets");
    const proposal = await proposeChange("Plant Copilot", wo, {
      estimated_hours: 5,
    });
    assert.equal((await confirm("Priya", proposal)).status, 200);
    const count = (
      await call(as("Priya"), "GET", `/api/notifications/waiting?site=${north}`)
    ).body.agent_proposals.count;
    const queue = await call(as("Priya"), "GET", queuePath());
    assert.equal(queue.status, 200);
    const rows = queue.body.proposals;
    const output = {
      waitingCount: count,
      webAllAgents: agentChips(trayRows(rows, null, new Set()))[0]?.count,
      phoneWaiting: proposalsWaiting({ ...emptyQueue, rows })?.count,
      decidedStillListed: rows.some((row: Answer) => row.id === proposal),
    };
    await pastUndo();
    console.log("queue", JSON.stringify(output));
    assert.deepEqual(output, {
      waitingCount: 0,
      webAllAgents: 0,
      phoneWaiting: 0,
      decidedStillListed: false,
    });
  });

  it("an assigned contractor sees the proposal on the work order", async () => {
    const wo = await newOrder("Inspect the contractor's pump");
    const invite = await call(
      as("Priya"),
      "POST",
      `/api/sites/${north}/guests`,
      {
        name: "Cora Fixture",
        email: "contractor@example.test",
        ends_on: "2099-12-31",
      },
    );
    assert.equal(invite.status, 201);
    const use = await call({}, "POST", `/api/links/${invite.body.link.token}`, {
      password: "A glass of milk for this test",
      client: "phone",
      device_id: randomUUID(),
    });
    assert.equal(use.status, 200);
    const guest = h.bearer(use.body.token);
    const assigned = await call(as("Priya"), "PATCH", changePath(wo), {
      lead_id: id("Dana"),
      assignee_ids: [invite.body.guest.id],
    });
    assert.equal(assigned.status, 200);
    const proposal = await proposeChange("Plant Copilot", wo, {
      title: "Inspect the pump seal",
    });

    const staff = await call(
      as("Vic"),
      "GET",
      `${changePath(wo)}/agent-proposals`,
    );
    assert.equal(staff.status, 200);
    assert.doesNotMatch(JSON.stringify(staff.body), /contractor@example\.test/);
    assert.equal((await block("Priya", wo))[0]?.id, proposal);
    const record = await call(guest, "GET", changePath(wo));
    const list = await call(guest, "GET", `${changePath(wo)}/agent-proposals`);
    const output = {
      workOrder: record.status,
      proposalBlock: list.status,
      matchingBlocks: (list.body?.proposals ?? []).filter(
        (row: Answer) => row.id === proposal,
      ).length,
      mayDecide: list.body?.proposals?.[0]?.may_decide ?? null,
    };
    assert.equal((await confirm("Priya", proposal)).status, 200);
    await pastUndo();
    console.log("contractor", JSON.stringify(output));
    assert.deepEqual(output, {
      workOrder: 200,
      proposalBlock: 200,
      matchingBlocks: 1,
      mayDecide: false,
    });
  });

  it("earlier rail is limited to records the viewer can read", async () => {
    const current = await newOrder("Inspect bracket");
    const earlier = await createProposal();
    assert.equal(
      (
        await call(as("Priya"), "POST", `${proposalPath(earlier)}/reject`, {
          reason: "This bracket was inspected already",
        })
      ).status,
      200,
    );
    await pastUndo();
    const proposal = await proposeChange("Plant Copilot", current, {
      estimated_hours: 5,
    });
    const detail = await call(as("Vic"), "GET", proposalPath(proposal));
    assert.equal(detail.status, 200);
    assert.equal(
      (await call(as("Vic"), "GET", proposalPath(earlier))).status,
      403,
    );
    const output = {
      uncreatedWorkOrders: (
        await h.pool.query("SELECT 1 FROM work_order WHERE id = $1", [earlier])
      ).rowCount,
      railListsRejectedCreate: detail.body.earlier.some(
        (row: Answer) => row.id === earlier,
      ),
    };
    assert.equal((await confirm("Priya", proposal)).status, 200);
    await pastUndo();
    console.log("earlier rail", JSON.stringify(output));
    assert.deepEqual(output, {
      uncreatedWorkOrders: 0,
      railListsRejectedCreate: false,
    });
  });

  it("phone Edit offers a control for proposed assignees", async () => {
    const wo = await newOrder("Assign a pump inspection");
    const proposal = await proposeChange("Plant Copilot", wo, {
      lead_id: id("Dana"),
      assignee_ids: [id("Marco")],
    });
    const view = await viewOf("Priya", proposal);
    const row = view.rows.find((item) => item.field === "assignee_ids");
    assert.ok(row);
    const output = {
      mayDecide: view.may_decide,
      proposedAssigneeCount: Array.isArray(row.proposed.value)
        ? row.proposed.value.length
        : 0,
      phoneHasAssigneeEditControl: editControl(row.field) !== null,
    };
    assert.equal((await confirm("Priya", proposal)).status, 200);
    await pastUndo();
    console.log("phone edit", JSON.stringify(output));
    assert.deepEqual(output, {
      mayDecide: true,
      proposedAssigneeCount: 1,
      phoneHasAssigneeEditControl: true,
    });
  });

  it("own-proposal lists, person metadata and protected structured fields", async () => {
    const wo = await newOrder("Inspect bearing");
    const a = await proposeChange("Plant Copilot", wo, { estimated_hours: 5 });
    const b = await proposeChange("Shift Report Bot", wo, {
      estimated_hours: 6,
    });
    const aList = await mine("Plant Copilot");
    const bList = await mine("Shift Report Bot");
    assert.ok(aList.some((p) => p.id === a));
    assert.ok(bList.some((p) => p.id === b));
    assert.ok(!aList.some((p) => p.id === b));
    assert.ok(!bList.some((p) => p.id === a));
    const count = async () =>
      (await h.pool.query("SELECT count(*)::int AS n FROM agent_proposal"))
        .rows[0].n;
    const n = await count();
    const reason = await call(as("Priya"), "PATCH", changePath(wo), {
      reason: "Ordinary person's work-order note",
      estimated_hours: 3,
    });
    const sources = await call(as("Priya"), "PATCH", changePath(wo), {
      reason: "Ordinary person's work-order note",
      sources: [{ kind: "asset", id: filler }],
      estimated_hours: 4,
    });
    assert.deepEqual(
      [
        reason.status,
        sources.status,
        (await count()) - n,
        (await stored(wo)).estimated_hours,
      ],
      [200, 400, 0, 3],
    );
    const privateFields = await call(
      as("Plant Copilot"),
      "PATCH",
      changePath(wo),
      {
        ...why,
        estimated_hours: 4,
        requester_email: "private-fixture@example.test",
        labour_cost: 1122.33,
      },
    );
    assert.equal(privateFields.status, 400);
    const viewer = await call(
      as("Vic"),
      "GET",
      `${changePath(wo)}/agent-proposals`,
    );
    assert.equal(viewer.status, 200);
    assert.doesNotMatch(
      JSON.stringify(viewer.body),
      /private-fixture@example\.test|1122\.33|requester_email|labour_cost/,
    );
    console.log(
      "boundary",
      JSON.stringify({
        ownListsIsolated: true,
        personReason: reason.status,
        personSources: sources.status,
        personAddedProposals: 0,
        structuredPrivateFields: privateFields.status,
        viewerPrivateFieldsPresent: false,
      }),
    );
  });

  it("a fresh process can finish the saved decision after Undo", async () => {
    const wo = await newOrder("Restart while guard review waits");
    const proposal = await proposeChange("Plant Copilot", wo, {
      estimated_hours: 7,
    });
    assert.equal((await confirm("Priya", proposal)).status, 200);
    const before = (await stored(wo)).estimated_hours;
    assert.equal(before, 2);
    const script = `
      import pg from "pg";
      import { createAgentProposalsService } from "./src/agent-proposals.ts";
      const pool = new pg.Pool({ connectionString: process.env.PROPOSAL_TEST_ONLY_DB });
      try {
        const svc = createAgentProposalsService({ pool, now: () => Number(process.env.PROPOSAL_TEST_CLOCK) });
        console.log(await svc.finalizeDue());
      } finally {
        await pool.end();
      }
    `;
    const run = (time: number) =>
      promisify(execFile)(
        process.execPath,
        ["--input-type=module", "-e", script],
        {
          cwd: fileURLToPath(new URL("../", import.meta.url)),
          env: {
            ...process.env,
            PROPOSAL_TEST_ONLY_DB: h.appPool.options.connectionString,
            PROPOSAL_TEST_CLOCK: String(time),
          },
          timeout: 5_000,
        },
      );
    const early = await run(clock);
    const afterRestartDuringUndo = (await stored(wo)).estimated_hours;
    clock += REVIEW_UNDO_GRACE_MS + 1;
    const due = await run(clock);
    const again = await run(clock);
    const output = {
      before,
      afterRestartDuringUndo,
      finalizedEarly: Number(early.stdout.trim()),
      finalizedAfterUndo: Number(due.stdout.trim()),
      finalizedAgain: Number(again.stdout.trim()),
      saved: (await stored(wo)).estimated_hours,
    };
    console.log("restart", JSON.stringify(output));
    assert.deepEqual(output, {
      before: 2,
      afterRestartDuringUndo: 2,
      finalizedEarly: 0,
      finalizedAfterUndo: 1,
      finalizedAgain: 0,
      saved: 7,
    });
  });
});
