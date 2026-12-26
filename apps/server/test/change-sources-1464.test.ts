import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import {
  createRecord,
  type NamedSource,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  AUDIT_SOURCES_HEADER,
  type AuditSource,
  agentRowLabel,
  auditSources,
  parseAgentDetail,
  parseAgentProposalAnswer,
  parseAgentProposalDetail,
  parseAgentProposalQueue,
  parseAgentWithKey,
  parsePeopleAndAgentsView,
  parseWorkOrderDetail,
} from "@hum/session";
import { parseAuditPage } from "../../mobile/src/audit/types.ts";
import { createApp } from "../src/app.ts";
import { REVIEW_UNDO_GRACE_MS } from "../src/undo-time.ts";
import {
  noCloseOutRequired,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

type Headers = Record<string, string>;

describe("what made each change (#1464)", () => {
  let h: SyncHarness;
  let app: ReturnType<typeof createApp>;
  let proposals: ReturnType<typeof services>["agentProposals"];
  let clock = Date.parse("2027-01-11T08:00:00Z");
  let ada: Headers;
  let priya: Headers;
  let vera: Headers;
  let priyaId: string;
  let site: string;
  let otherSite: string;
  let filler: string;
  let watch: { id: string; key: Headers };
  let copilot: { id: string; key: Headers };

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
        headers: {
          "content-type": "application/json",
          [AUDIT_SOURCES_HEADER]: auditSources.join(","),
          ...who,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      },
      { incoming: { socket: { remoteAddress: "192.0.2.10" } } },
    );
    const text = await res.text();
    const json = res.headers.get("content-type")?.includes("json");
    const answer: unknown = json ? JSON.parse(text) : text;
    return { status: res.status, body: answer };
  }

  async function ok(...args: Parameters<typeof call>): Promise<unknown> {
    const res = await call(...args);
    assert.ok(res.status < 300, `${res.status} ${JSON.stringify(res.body)}`);
    return res.body;
  }

  const request = (name: string, kind?: unknown) => ({
    ...(kind === undefined ? {} : { kind }),
    name,
    acts_for_id: null,
    sites: [{ site_id: site, roles: ["Planner"] }],
    company_role: null,
  });

  async function add(name: string, kind?: string) {
    const made = parseAgentWithKey(
      await ok(ada, "POST", "/api/agents", request(name, kind)),
    );
    return {
      id: made.agent.id,
      key: { authorization: `Bearer ${made.key.key}` },
      kind: made.agent.kind,
    };
  }

  async function newOrder(title: string) {
    const made = parseWorkOrderDetail(
      await ok(priya, "POST", `/api/sites/${site}/work-orders`, {
        asset_id: filler,
        location_id: null,
        title,
        work_type: "corrective",
        sub_type_id: null,
        description: null,
        estimated_hours: 2,
        urgency: "normal",
      }),
    );
    assert.ok(made);
    return made.work_order.id;
  }

  const estimate = (who: Headers, wo: string, hours: number) =>
    call(who, "PATCH", `/api/work-orders/${wo}`, {
      reason: "Bearing temperature rose all morning",
      estimated_hours: hours,
    });

  const trail = async (query: string, who = priya, at = site) =>
    parseAuditPage(await ok(who, "GET", `/api/sites/${at}/audit?${query}`))
      .entries;
  const activity = (wo: string) => trail(`record=${wo}&table=work_order`);
  const from = (source: AuditSource, at = site) =>
    trail(`source=${encodeURIComponent(source)}`, ada, at);

  async function changeBy(actor: string, source: NamedSource, name: string) {
    await withActor(h.pool, actor, async (tx) => {
      await setAuditContext(tx, { source });
      await updateRecord(tx, "asset", filler, { name });
    });
  }
  const rule = (name: string): NamedSource => ({
    kind: "automation_rule",
    id: randomUUID(),
    name,
    by: { personId: priyaId, role: { role: "Planner", company: false } },
  });

  before(async () => {
    const now = () => clock;
    h = await startSyncHarness({ now });
    const { relay: _, ...rest } = services(
      h.appPool,
      undefined,
      undefined,
      now,
    );
    proposals = rest.agentProposals;
    app = createApp({
      checkDatabase: async () => ({ version: "test" }),
      services: rest,
    });
    ada = h.bearer((await h.signIn(h.admin)).token);
    site = (await h.createSite("North Works", [])).id;
    otherSite = (await h.createSite("South Works", [])).id;
    await noCloseOutRequired(h.pool, site);
    priyaId = await h.person("Priya Nair");
    const veraId = await h.person("Vera Lund");
    await withActor(h.pool, h.admin, async (tx) => {
      const bay = await createRecord(tx, "location", {
        site_id: site,
        name: "Bay 2",
      });
      filler = (
        await createRecord(tx, "asset", {
          site_id: site,
          name: "Filler F-12",
          location_id: bay.id,
        })
      ).id;
      for (const [person, at, role] of [
        [priyaId, site, "Planner"],
        [veraId, otherSite, "Planner"],
      ])
        await createRecord(tx, "site_member", {
          site_id: at,
          person_id: person,
          roles: [role],
        });
    });
    priya = h.bearer((await h.signIn(priyaId)).token);
    vera = h.bearer((await h.signIn(veraId)).token);
    copilot = await add("Plant Copilot");
    watch = await add("Line Watch", "integration");
  });
  after(() => h.close());

  it("adds what the Admin picked, and an agent for a client that names no kind", async () => {
    assert.equal((await add("Old Client Bot")).kind, "agent");
    assert.equal(
      (await add("Meter Gateway", "integration")).kind,
      "integration",
    );
    for (const kind of ["robot", null, ""])
      assert.deepEqual(
        await call(ada, "POST", "/api/agents", request("Odd Bot", kind)),
        { status: 400, body: { error: "bad_request" } },
      );
    const { agents } = parsePeopleAndAgentsView(
      await ok(ada, "GET", `/api/people?site=${site}`),
    );
    const kinds = new Map(agents.map((a) => [a.name, a.kind]));
    assert.equal(kinds.get("Line Watch"), "integration");
    assert.equal(kinds.get("Plant Copilot"), "agent");
    assert.equal(kinds.has("Odd Bot"), false);

    const said = (await trail(`actor=${h.admin}`, ada)).map((e) => e.action);
    assert.ok(said.includes("Connected as an integration"), said.join());
    assert.ok(said.includes("Connected as an outside agent"), said.join());
  });

  it("holds an integration to an agent's rules: its key, role, proposals and grants", async () => {
    const wo = await newOrder("Re-torque filler valves");
    const proposed = await estimate(watch.key, wo, 4);
    assert.equal(proposed.status, 202, "without a grant it proposes");
    const outside = await call(
      watch.key,
      "GET",
      `/api/sites/${otherSite}/work-orders`,
    );
    assert.ok(outside.status >= 400, "its role reaches only its site");
    const beyond = await call(ada, "PUT", `/api/agents/${watch.id}/grants`, {
      site_id: site,
      action: "manageSites",
      on: true,
    });
    assert.ok(beyond.status >= 400, "and no grant goes past it");
  });

  it("names an integration's own write, its grant and its event", async () => {
    await ok(ada, "PUT", `/api/agents/${watch.id}/grants`, {
      site_id: site,
      action: "editWorkOrders",
      on: true,
    });
    assert.equal(
      parseAgentDetail(await ok(ada, "GET", `/api/agents/${watch.id}`)).kind,
      "integration",
    );
    const wo = await newOrder("Grease filler bearings");
    assert.equal((await estimate(watch.key, wo, 4)).status, 200);
    const entry = (await activity(wo))[0];
    assert.equal(entry?.source, "Integration");
    assert.equal(entry?.actorName, "Line Watch");
    assert.deepEqual(entry?.underGrant, [agentRowLabel("editWorkOrders")]);

    const { emitEvent } = await import("../src/events.ts");
    for (const [actor, source] of [
      [watch.id, "integration"],
      [copilot.id, "agent"],
      [priyaId, "person"],
    ] as const) {
      const recordId = randomUUID();
      await withActor(h.pool, actor, (tx) =>
        emitEvent(tx, { kind: "work_assigned", siteId: site, recordId }),
      );
      const { rows } = await h.pool.query(
        "SELECT source FROM hum_event WHERE record_id = $1",
        [recordId],
      );
      assert.deepEqual(rows, [{ source }]);
    }
  });

  it("names the integration a confirmed change came from, and an agent as before", async () => {
    for (const [program, name, kind, word] of [
      [
        await add("Belt Watch", "integration"),
        "Belt Watch",
        "integration",
        "Integration",
      ],
      [copilot, "Plant Copilot", undefined, "Agent"],
    ] as const) {
      const wo = await newOrder(`Align drive for ${name}`);
      const sent = await estimate(program.key, wo, 5);
      assert.equal(sent.status, 202, JSON.stringify(sent.body));
      const { id } = parseAgentProposalAnswer(sent.body).proposal;
      const queue = parseAgentProposalQueue(
        await ok(priya, "GET", `/api/sites/${site}/agent-proposals`),
      );
      const row = queue.proposals.find((p) => p.id === id);
      assert.equal(row?.agent.kind, kind ?? "agent");
      const { proposal } = parseAgentProposalDetail(
        await ok(priya, "GET", `/api/agent-proposals/${id}`),
      );
      assert.equal(proposal.agent.kind, kind ?? "agent");
      await ok(priya, "POST", `/api/agent-proposals/${id}/confirm`, {
        seen: proposal.seen,
      });
      clock += REVIEW_UNDO_GRACE_MS + 1;
      await proposals.finalizeDue();

      const entries = await activity(wo);
      const actions = entries.map((e) => e.action);
      assert.ok(
        actions.includes(`${word} proposal made · 1 field`),
        actions.join(),
      );
      assert.ok(actions.includes(`${word} proposal confirmed · Estimate`));
      const made = entries.find((e) => e.action.includes("proposal made"));
      assert.equal(made?.source, word);
      assert.equal(made?.fields.at(-1)?.name, `${word}’s reason`);
      const decided = entries.find((e) => e.action.includes("confirmed"));
      assert.equal(
        decided?.fields.find((f) => f.name === "Proposed by")?.after,
        kind ? `Integration ${name}` : name,
      );
      const change = entries.find(
        (e) => e.table === "work_order" && e.proposedBy,
      );
      assert.equal(change?.source, "Person");
      assert.equal(change?.actorName, "Priya Nair");
      assert.equal(change?.proposedBy, name);
      assert.equal(change?.proposedByKind, kind);
    }
  });

  it("names the integration on a proposal a person edited or rejected", async () => {
    const program = await add("Seal Watch", "integration");
    for (const [decide, action] of [
      ["edit", "Integration proposal edited · Estimate"],
      ["reject", "Integration proposal rejected"],
    ] as const) {
      const wo = await newOrder(`Replace seal, ${decide}`);
      const sent = await estimate(program.key, wo, 5);
      const { id } = parseAgentProposalAnswer(sent.body).proposal;
      const { proposal } = parseAgentProposalDetail(
        await ok(priya, "GET", `/api/agent-proposals/${id}`),
      );
      if (decide === "edit")
        await ok(priya, "POST", `/api/agent-proposals/${id}/confirm`, {
          seen: proposal.seen,
          edits: { estimated_hours: 6 },
        });
      else
        await ok(priya, "POST", `/api/agent-proposals/${id}/reject`, {
          reason: "The seal was changed last week",
        });
      clock += REVIEW_UNDO_GRACE_MS + 1;
      await proposals.finalizeDue();

      const entries = await activity(wo);
      const decided = entries.find((e) => e.action === action);
      assert.equal(
        decided?.fields.find((f) => f.name === "Proposed by")?.after,
        "Integration Seal Watch",
        entries.map((e) => e.action).join(),
      );
      if (decide === "edit") {
        const change = entries.find(
          (e) => e.table === "work_order" && e.proposedBy,
        );
        assert.equal(change?.proposedBy, "Seal Watch");
        assert.equal(change?.proposedByKind, "integration");
      }
    }
  });

  it("names an integration as one on a request it decided, and an agent as before", async () => {
    for (const [program, said] of [
      [watch, "Integration Line Watch rejected the request"],
      [copilot, "Plant Copilot rejected the request"],
    ] as const) {
      await ok(ada, "PUT", `/api/agents/${program.id}/grants`, {
        site_id: site,
        action: "triageRequests",
        on: true,
      });
      const request = randomUUID();
      await withActor(h.pool, `request:${request}`, (tx) =>
        createRecord(tx, "request", {
          id: request,
          site_id: site,
          asset_id: filler,
          description: "Guard on the filler is loose",
          token_hash: createHash("sha256").update(request).digest("hex"),
          device_hash: "b".repeat(64),
          ip_hash: "b".repeat(64),
        }),
      );
      await ok(program.key, "POST", `/api/requests/${request}/decision`, {
        reason: "The guard was refitted this morning",
        kind: "reject",
        requester_reason: "Refitted this morning.",
      });
      const [own] = await trail(`record=${request}&table=request`);
      assert.equal(own?.action, said);
    }
  });

  it("names an automation rule and its author, and an import and who ran it", async () => {
    await changeBy(
      "system:sample-rules",
      rule("Hot bearing on Line 3"),
      "Filler F-12A",
    );
    await changeBy(
      h.admin,
      {
        kind: "import",
        id: randomUUID(),
        name: "line-3-assets.csv",
        by: { personId: h.admin, role: { role: "Admin", company: true } },
      },
      "Filler F-12B",
    );
    const [imported, ruled] = await trail(`record=${filler}&table=asset`);
    assert.equal(ruled?.source, "Automation rule");
    assert.equal(ruled?.actorName, "Hot bearing on Line 3");
    assert.equal(ruled?.actorRole, null);
    assert.deepEqual(ruled?.sourceBy, {
      name: "Priya Nair",
      role: "Planner",
      company: false,
    });
    assert.equal(imported?.source, "Import");
    assert.equal(imported?.actorName, "line-3-assets.csv");
    assert.equal(imported?.sourceBy?.role, "Admin");
    assert.equal(imported?.sourceBy?.company, true);
  });

  it("filters and exports each source with its name and who stands behind it", async () => {
    for (const source of [
      "Integration",
      "Automation rule",
      "Import",
    ] as const) {
      const found = await from(source);
      assert.ok(found.length > 0, source);
      assert.ok(found.every((e) => e.source === source));
    }
    assert.ok((await from("Agent")).every((e) => e.actorName !== "Line Watch"));

    const csv = (source: AuditSource) =>
      ok(ada, "POST", `/api/sites/${site}/audit/exports`, { source });
    const lines = async (source: AuditSource) => {
      const [head = [], ...rows] = String(await csv(source))
        .replace(/^\uFEFF/, "")
        .trim()
        .split(/\r?\n/)
        .map((line) => line.slice(1, -1).split('","'));
      const cell = (row: string[], name: string) => row[head.indexOf(name)];
      return rows.map((row) => ({
        Source: cell(row, "Source"),
        Run: cell(row, "Run"),
        Who: cell(row, "Who"),
        Role: cell(row, "Role"),
      }));
    };
    assert.deepEqual((await lines("Automation rule"))[0], {
      Source: "Automation rule",
      Run: "Hot bearing on Line 3",
      Who: "Rule by Priya Nair",
      Role: "Planner",
    });
    const [ran] = await lines("Import");
    assert.equal(ran?.Run, "line-3-assets.csv");
    assert.match(ran?.Who ?? "", /^Started by /);
    assert.equal((await lines("Integration"))[0]?.Source, "Integration");
    assert.ok(
      (await lines("Integration")).some((row) => row.Who === "Line Watch"),
    );
  });

  it("shows a named source to nobody who couldn't read the entry before", async () => {
    const other = await call(vera, "GET", `/api/sites/${site}/audit`);
    assert.ok(other.status >= 400);
    for (const source of ["Integration", "Automation rule", "Import"] as const)
      assert.deepEqual(await from(source, otherSite), []);
  });
});
