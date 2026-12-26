import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type AddAgentRequest,
  type AgentDetail,
  type AuditEntryView,
  agentRowLabel,
  can,
  parseAgentDetail,
  parseAgentProposalDetail,
  parseAgentWithKey,
  parseAgentWrittenAnswer,
  type Role,
} from "@hum/session";
import { createAgentsService } from "../src/agents.ts";
import { createAiService, loadAiConfig } from "../src/ai.ts";
import { createApp } from "../src/app.ts";
import { canRead, dispatchEvents } from "../src/notifications.ts";
import { createTimeSheetExports } from "../src/time-sheet-exports.ts";
import { REVIEW_UNDO_GRACE_MS } from "../src/undo-time.ts";
import {
  callHeaders,
  noCloseOutRequired,
  readyToSchedule,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

// Direct-write grants and read-only for outside agents (#573; AI rules 4, 6
// and 7, Foundation rule 10): an Admin of a site switches Role table rows on
// for an agent there, and an agent's call its role and grants cover is
// written as a person's same change would be, recorded as the agent's. The
// clock is injected; agent keys stay in memory and are never printed.

type Headers = Record<string, string>;
// biome-ignore lint/suspicious/noExplicitAny: test answers vary by route
type Answer = any;

const DAY_1 = "2027-01-12";
const DAY_2 = "2027-01-13";
const LATER_WEEK = "2027-02-01";

describe("outside agents' grants and read-only (#573)", () => {
  let h: SyncHarness;
  let app: ReturnType<typeof createApp>;
  let proposals: ReturnType<typeof services>["agentProposals"];
  let clock = Date.parse("2027-01-11T08:00:00Z");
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
  const agents = new Map<string, string>();
  const keys = new Map<string, Headers>();

  const id = (who: string) => people.get(who) as string;
  const as = (who: string) =>
    (who === "Ada" ? ada : (tokens.get(who) ?? keys.get(who))) as Headers;
  const agentId = (name: string) => agents.get(name) as string;
  const iso = () => new Date(clock).toISOString();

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
    const res = await call(ada, "POST", "/api/agents", {
      name,
      acts_for_id: null,
      sites,
      company_role: null,
    });
    assert.equal(res.status, 201, `adding ${name}`);
    const added = parseAgentWithKey(res.body);
    agents.set(name, added.agent.id);
    keys.set(name, { authorization: `Bearer ${added.key.key}` });
    return added.agent.id;
  }

  const planner = (site: string): AddAgentRequest["sites"][number] => ({
    site_id: site,
    roles: ["Planner"],
  });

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

  /** Changes an agent's roles at a site, as a role change by an Admin would. */
  async function agentRoles(agent: string, site: string, roles: Role[]) {
    const found = await h.pool.query<{ id: string }>(
      "SELECT id FROM site_member WHERE person_id = $1 AND site_id = $2 AND deleted_at IS NULL",
      [agentId(agent), site],
    );
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site_member", found.rows[0]?.id as string, { roles }),
    );
  }

  const grant = (
    who: string,
    agent: string,
    site: string,
    action: string,
    on = true,
  ) =>
    call(as(who), "PUT", `/api/agents/${agentId(agent)}/grants`, {
      site_id: site,
      action,
      on,
    });

  async function grants(agent: string, site: string, ...actions: string[]) {
    for (const action of actions) {
      const res = await grant("Ada", agent, site, action);
      assert.equal(res.status, 200, JSON.stringify(res.body));
    }
  }

  const readOnly = (who: string, agent: string, on: boolean) =>
    call(as(who), "PUT", `/api/agents/${agentId(agent)}/read-only`, { on });

  async function detail(who: string, agent: string): Promise<AgentDetail> {
    const res = await call(as(who), "GET", `/api/agents/${agentId(agent)}`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return parseAgentDetail(res.body);
  }

  async function newOrder(title: string, site = north) {
    const made = await call(
      as(site === north ? "Priya" : "Tess"),
      "POST",
      `/api/sites/${site}/work-orders`,
      {
        asset_id: site === north ? filler : southPump,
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

  const stored = async (wo: string) =>
    (
      await h.pool.query(
        `SELECT title, description, estimated_hours::float8 AS estimated_hours,
                scheduled_day::text AS scheduled_day, scheduled_shift_id, lead_id,
                assignee_ids, priority, priority_overridden, status, version, updated_at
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

  const grantRows = async (record: string) =>
    (
      await h.pool.query<{ grant_actions: string[] | null }>(
        "SELECT grant_actions FROM audit_entry WHERE record_id = $1 ORDER BY id",
        [record],
      )
    ).rows.map((r) => r.grant_actions);

  const why = { reason: "Bearing noise rose on the last three rounds" };

  /** An agent's edit or plan change: 200 written under grant, or 202 proposed. */
  const agentEdit = (agent: string, wo: string, body: object) =>
    call(as(agent), "PATCH", `/api/work-orders/${wo}`, { ...why, ...body });

  async function trail(who: string, query: string, site = north) {
    const res = await call(as(who), "GET", `/api/sites/${site}/audit?${query}`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body.entries as AuditEntryView[];
  }

  const activity = (who: string, wo: string) =>
    trail(who, `record=${wo}&table=work_order`);

  async function confirm(who: string, proposal: string) {
    const view = await call(as(who), "GET", `/api/agent-proposals/${proposal}`);
    assert.equal(view.status, 200, JSON.stringify(view.body));
    return call(as(who), "POST", `/api/agent-proposals/${proposal}/confirm`, {
      seen: parseAgentProposalDetail(view.body).proposal.seen,
    });
  }

  const pastUndo = async () => {
    clock += REVIEW_UNDO_GRACE_MS + 1;
    return proposals.finalizeDue();
  };

  /** Waits, without sleeping, until `count` queries wait on a lock. */
  async function blockedOnLocks(count: number) {
    for (;;) {
      const res = await h.pool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM pg_stat_activity
         WHERE datname = current_database() AND wait_event_type = 'Lock'`,
      );
      if ((res.rows[0]?.n ?? 0) >= count) return;
      await new Promise((resolve) => setImmediate(resolve));
    }
  }

  /** Holds a work order's row the way a long write would, until released. */
  async function holdOrder(wo: string) {
    const client = await h.pool.connect();
    await client.query("BEGIN");
    await client.query("SELECT 1 FROM work_order WHERE id = $1 FOR UPDATE", [
      wo,
    ]);
    return async () => {
      await client.query("COMMIT");
      client.release();
    };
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
          now: () => new Date(clock),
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
    await noCloseOutRequired(h.pool, north);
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
      ["Dana", "Dana Reyes"],
      ["Marco", "Marco Velez"],
      ["Sam", "Sam Kim"],
      ["Tess", "Tess Lund"],
      ["Nia", "Nia Brandt"],
      ["Omar", "Omar Haddad"],
      ["Mia", "Mia Sato"],
    ];
    for (const [who, name] of staff) {
      people.set(who, await h.person(name));
      tokens.set(who, h.bearer((await h.signIn(id(who))).token));
    }
    await member(north, "Priya", ["Planner"]);
    await member(north, "Lena", ["Planner"]);
    await member(north, "Dana", ["Technician"]);
    await member(north, "Marco", ["Technician"]);
    await member(north, "Sam", ["Supervisor"]);
    await member(south, "Tess", ["Planner"]);
    await member(north, "Nia", ["Admin"]);
    await member(south, "Omar", ["Admin"]);
    await member(north, "Mia", ["Manager"]);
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
    await addAgent("Plant Copilot", [planner(north), planner(south)]);
    await addAgent("Round Bot", [{ site_id: north, roles: ["Technician"] }]);
    await dispatchEvents(h.appPool);
  });
  after(() => h.close());

  describe("giving a grant", () => {
    it("refuses a grant beyond the agent's role, and keeps nothing", async () => {
      const res = await grant("Nia", "Round Bot", north, "planWorkOrders");
      assert.deepEqual(
        [res.status, res.body.error],
        [403, "role_refused"],
        JSON.stringify(res.body),
      );
      assert.equal(typeof res.body.reason, "string");
      const kept = await h.pool.query(
        "SELECT 1 FROM agent_grant WHERE agent_id = $1",
        [agentId("Round Bot")],
      );
      assert.equal(kept.rowCount, 0);
    });

    it("refuses never-grantable and readiness rows even with a matching role, and a read row", async () => {
      for (const action of [
        "commentOnRecords",
        "chooseReadinessChecks",
        "markPartsKittedCheck",
        "decideWorkOrderApproval",
      ])
        assert.ok(can("Planner", action as never), `a Planner holds ${action}`);
      for (const action of [
        "commentOnRecords",
        "chooseReadinessChecks",
        "markPartsKittedCheck",
        "decideWorkOrderApproval",
        "markPermitOrLockoutCheck",
        "approveSafetyProcedure",
        "messageRequester",
        "approveDocument",
      ]) {
        const res = await grant("Nia", "Plant Copilot", north, action);
        assert.deepEqual(
          [res.status, res.body.error],
          [403, "never_for_agents"],
          action,
        );
      }
      const read = await grant(
        "Nia",
        "Plant Copilot",
        north,
        "readSiteRecords",
      );
      assert.deepEqual(
        [read.status, read.body.error],
        [400, "no_grant_needed"],
      );
    });

    it("refuses a not-yet row (Lock the week) even with a matching role", async () => {
      assert.ok(can("Planner", "lockWeek"));
      const res = await grant("Nia", "Plant Copilot", north, "lockWeek");
      assert.deepEqual(
        [res.status, res.body.error],
        [403, "not_yet_for_agents"],
      );
      assert.equal(
        (
          await h.pool.query("SELECT 1 FROM agent_grant WHERE agent_id = $1", [
            agentId("Plant Copilot"),
          ])
        ).rowCount,
        0,
      );
    });

    it("refuses an Admin of another site", async () => {
      const res = await grant("Omar", "Plant Copilot", north, "editWorkOrders");
      assert.deepEqual([res.status, res.body.error], [403, "not_allowed"]);
      const planner = await grant(
        "Priya",
        "Plant Copilot",
        north,
        "editWorkOrders",
      );
      // Someone who manages no one doesn't see the agent at all (#554).
      assert.deepEqual(
        [planner.status, planner.body.error],
        [404, "not_found"],
      );
    });

    it("refuses in order: who may give it, then never, then not yet, then the role", async () => {
      const never = await grant(
        "Omar",
        "Plant Copilot",
        north,
        "commentOnRecords",
      );
      assert.equal(never.body.error, "not_allowed", "authority first");
      // Round Bot is a Technician: neither row is its role's, yet each says why first.
      const none = await grant("Nia", "Round Bot", north, "messageRequester");
      assert.equal(none.body.error, "never_for_agents");
      const notYet = await grant("Nia", "Round Bot", north, "lockWeek");
      assert.equal(notYet.body.error, "not_yet_for_agents");
    });

    it("refuses a grant to an agent caller", async () => {
      await addAgent("Grant Bot", [planner(north)]);
      const res = await call(
        as("Grant Bot"),
        "PUT",
        `/api/agents/${agentId("Round Bot")}/grants`,
        { site_id: north, action: "editWorkOrders", on: true },
      );
      assert.deepEqual([res.status, res.body.error], [403, "person_only"]);
      const own = await call(
        as("Grant Bot"),
        "PUT",
        `/api/agents/${agentId("Grant Bot")}/read-only`,
        { on: false },
      );
      assert.deepEqual([own.status, own.body.error], [403, "person_only"]);
      // Past the key check, the service refuses an agent too.
      const service = createAgentsService({ pool: h.appPool });
      assert.deepEqual(
        await service.setGrant(agentId("Grant Bot"), agentId("Grant Bot"), {
          site_id: north,
          action: "editWorkOrders",
          on: true,
        }),
        { error: "not_allowed" },
      );
      assert.deepEqual(
        await service.setReadOnly(agentId("Grant Bot"), agentId("Round Bot"), {
          on: true,
        }),
        { error: "not_allowed" },
      );
    });

    it("finds no agent of another organisation", async () => {
      const outsider = await withActor(h.pool, "system:test", async (tx) => {
        const org = await createRecord(tx, "organisation", {
          name: "Harbour Mills",
        });
        const them = await createRecord(tx, "person", {
          organisation_id: org.id,
          name: "Harbour Copilot",
        });
        await createRecord(tx, "agent", {
          id: them.id,
          organisation_id: org.id,
        });
        return them.id;
      });
      for (const [path, body] of [
        ["grants", { site_id: north, action: "editWorkOrders", on: true }],
        ["read-only", { on: true }],
      ] as const) {
        const res = await call(
          ada,
          "PUT",
          `/api/agents/${outsider}/${path}`,
          body,
        );
        assert.deepEqual(res, { status: 404, body: { error: "not_found" } });
      }
    });

    it("gives a grant once and answers the fresh detail; the same state again writes no entry or event", async () => {
      await addAgent("Work Planner Bot", [planner(north)]);
      const given = await grant(
        "Nia",
        "Work Planner Bot",
        north,
        "planWorkOrders",
      );
      assert.equal(given.status, 200, JSON.stringify(given.body));
      const fresh = parseAgentDetail(given.body.agent);
      assert.deepEqual(
        fresh.grants?.map((s) => [
          s.site_id,
          s.grants.map((g) => [g.action, g.given_by_name, g.given_by_you]),
        ]),
        [[north, [["planWorkOrders", "Nia Brandt", true]]]],
      );
      const [made] = (
        await h.pool.query<{ id: string }>(
          "SELECT id FROM agent_grant WHERE agent_id = $1",
          [agentId("Work Planner Bot")],
        )
      ).rows;
      const grantId = made?.id as string;
      const entries = async () =>
        (
          await h.pool.query<{ action: string }>(
            "SELECT action FROM audit_entry WHERE record_id = $1 ORDER BY id",
            [grantId],
          )
        ).rows.map((r) => r.action);
      assert.deepEqual(await entries(), ["create"]);
      assert.deepEqual(await kinds(grantId), ["agent_grant_given"]);

      const again = await grant(
        "Nia",
        "Work Planner Bot",
        north,
        "planWorkOrders",
      );
      assert.equal(again.status, 200);
      assert.deepEqual(again.body, given.body, "the same detail");
      assert.deepEqual(await entries(), ["create"], "no second entry");
      assert.deepEqual(await kinds(grantId), ["agent_grant_given"]);

      for (let i = 0; i < 2; i++) {
        const off = await grant(
          "Nia",
          "Work Planner Bot",
          north,
          "planWorkOrders",
          false,
        );
        assert.equal(off.status, 200);
        assert.deepEqual(
          parseAgentDetail(off.body.agent).grants?.[0]?.grants,
          [],
        );
      }
      assert.deepEqual(await entries(), ["create", "remove"]);
      assert.deepEqual(await kinds(grantId), [
        "agent_grant_given",
        "agent_grant_removed",
      ]);
      await grant("Nia", "Work Planner Bot", north, "planWorkOrders");
      assert.deepEqual(await entries(), ["create", "remove", "restore"]);
    });

    it("shows grant rows and counts only to that site's Admins", async () => {
      await addAgent("Counted Bot", [planner(north), planner(south)]);
      await grants("Counted Bot", north, "planWorkOrders", "editWorkOrders");
      await grants("Counted Bot", south, "overridePriority");
      const sites = (d: AgentDetail) =>
        d.grants?.map((s) => [s.site_id, s.grants.map((g) => g.action)]);
      assert.deepEqual(sites(await detail("Nia", "Counted Bot")), [
        [north, ["planWorkOrders", "editWorkOrders"]],
      ]);
      assert.deepEqual(sites(await detail("Omar", "Counted Bot")), [
        [south, ["overridePriority"]],
      ]);
      const hidden = await call(
        as("Priya"),
        "GET",
        `/api/agents/${agentId("Counted Bot")}`,
      );
      assert.equal(hidden.status, 404);
      const count = async (who: string, site: string) => {
        const res = await call(as(who), "GET", `/api/people?site=${site}`);
        assert.equal(res.status, 200, JSON.stringify(res.body));
        return res.body.agents.find(
          (a: Answer) => a.id === agentId("Counted Bot"),
        )?.grant_count;
      };
      assert.equal(await count("Nia", north), 2);
      assert.equal(await count("Omar", south), 1);
      assert.equal(await count("Ada", south), 1);
    });

    it("hides a grant event and entry from the other site's Admin and from people who don't manage people", async () => {
      await addAgent("Event Bot", [planner(north), planner(south)]);
      const res = await grant("Nia", "Event Bot", north, "editWorkOrders");
      assert.equal(res.status, 200);
      const [made] = (
        await h.pool.query<{ id: string }>(
          "SELECT id FROM agent_grant WHERE agent_id = $1",
          [agentId("Event Bot")],
        )
      ).rows;
      const grantId = made?.id as string;
      assert.equal(
        await canRead(h.pool, id("Nia"), "agent_grant", grantId),
        true,
      );
      assert.equal(
        await canRead(h.pool, h.admin, "agent_grant", grantId),
        true,
      );
      for (const who of ["Omar", "Mia", "Priya", "Tess"])
        assert.equal(
          await canRead(h.pool, id(who), "agent_grant", grantId),
          false,
          who,
        );
      assert.equal(
        await canRead(h.pool, agentId("Event Bot"), "agent_grant", grantId),
        false,
        "never an agent",
      );
      await dispatchEvents(h.appPool);
      assert.deepEqual(await told(grantId), [], "it tells nobody");

      const seen = (await trail("Nia", "")).filter(
        (e) =>
          e.action.startsWith("Direct-write grant") &&
          e.recordId === agentId("Event Bot"),
      );
      assert.equal(seen.length, 1);
      assert.equal(
        seen[0]?.action,
        `Direct-write grant given · ${agentRowLabel("editWorkOrders")}`,
      );
      assert.equal(seen[0]?.kind, "People and roles");
      assert.deepEqual(seen[0]?.fields, []);
      assert.doesNotMatch(
        JSON.stringify([seen[0]?.action, seen[0]?.fields, seen[0]?.name]),
        new RegExp(`${grantId}|editWorkOrders|\\{`),
        "no raw ids, codes or JSON",
      );
      for (const [who, site] of [
        ["Mia", north],
        ["Omar", south],
      ] as const)
        assert.equal(
          (await trail(who, "", site)).filter(
            (e) =>
              e.action.startsWith("Direct-write grant") &&
              e.recordId === agentId("Event Bot"),
          ).length,
          0,
          who,
        );
    });

    it("leaves a grant for a lost role without effect; it counts again when the role returns, and turns off without it", async () => {
      await addAgent("Role Bot", [planner(north)]);
      await grants("Role Bot", north, "planWorkOrders");
      const wo = await newOrder("Grease filler cams");
      await agentRoles("Role Bot", north, ["Technician"]);
      assert.deepEqual(
        (await detail("Nia", "Role Bot")).grants?.[0]?.grants,
        [],
      );
      const was = await stored(wo);
      const refused = await agentEdit("Role Bot", wo, {
        scheduled_day: DAY_1,
        scheduled_shift_id: shift,
      });
      assert.deepEqual(
        [refused.status, refused.body.error],
        [403, "role_refused"],
      );
      assert.deepEqual(await stored(wo), was);

      await agentRoles("Role Bot", north, ["Planner"]);
      assert.deepEqual(
        (await detail("Nia", "Role Bot")).grants?.[0]?.grants.map(
          (g) => g.action,
        ),
        ["planWorkOrders"],
      );
      const written = await agentEdit("Role Bot", wo, {
        scheduled_day: DAY_1,
        scheduled_shift_id: shift,
      });
      assert.equal(written.status, 200, JSON.stringify(written.body));

      await agentRoles("Role Bot", north, ["Technician"]);
      const off = await grant(
        "Nia",
        "Role Bot",
        north,
        "planWorkOrders",
        false,
      );
      assert.equal(off.status, 200, JSON.stringify(off.body));
      await agentRoles("Role Bot", north, ["Planner"]);
      assert.deepEqual(
        (await detail("Nia", "Role Bot")).grants?.[0]?.grants,
        [],
      );
    });
  });

  describe("read-only", () => {
    it("refuses a single-site Admin for a two-site agent, and lets them switch a one-site agent", async () => {
      const res = await readOnly("Nia", "Plant Copilot", true);
      assert.deepEqual([res.status, res.body.error], [403, "not_allowed"]);
      assert.equal(
        (
          await h.pool.query("SELECT read_only_at FROM agent WHERE id = $1", [
            agentId("Plant Copilot"),
          ])
        ).rows[0]?.read_only_at,
        null,
      );
      await addAgent("North Bot", [planner(north)]);
      const own = await readOnly("Nia", "North Bot", true);
      assert.equal(own.status, 200, JSON.stringify(own.body));
      assert.deepEqual(parseAgentDetail(own.body.agent).read_only, {
        at: iso(),
        by_name: "Nia Brandt",
      });
      assert.equal(
        (await readOnly("Priya", "North Bot", false)).body.error,
        "not_found",
      );
    });

    it("pauses then restores grants, and keeps waiting proposals decidable", async () => {
      await addAgent("Pause Bot", [planner(north)]);
      await grants("Pause Bot", north, "planWorkOrders", "editWorkOrders");
      const wo = await newOrder("Replace filler nozzle");
      const waiting = await agentEdit("Pause Bot", wo, {
        title: "Replace filler nozzle set",
      });
      assert.equal(waiting.status, 202, JSON.stringify(waiting.body));
      const proposal = waiting.body.proposal.id as string;

      const on = await readOnly("Ada", "Pause Bot", true);
      assert.equal(on.status, 200, JSON.stringify(on.body));
      const paused = parseAgentDetail(on.body.agent);
      assert.deepEqual(paused.read_only, { at: iso(), by_name: "Ada Admin" });
      assert.deepEqual(
        paused.grants?.[0]?.grants.map((g) => g.action),
        ["planWorkOrders", "editWorkOrders"],
        "its grants stay as they are",
      );
      const events = await kinds(agentId("Pause Bot"));
      assert.equal(events.at(-1), "agent_read_only_on");
      const again = await readOnly("Ada", "Pause Bot", true);
      assert.equal(again.status, 200);
      assert.deepEqual(
        await kinds(agentId("Pause Bot")),
        events,
        "no second event",
      );

      const was = await stored(wo);
      const write = await agentEdit("Pause Bot", wo, { estimated_hours: 5 });
      assert.deepEqual(
        [write.status, write.body.error],
        [403, "agent_read_only"],
      );
      const create = await call(
        as("Pause Bot"),
        "POST",
        `/api/sites/${north}/work-orders`,
        {
          ...why,
          asset_id: filler,
          location_id: null,
          title: "Check filler level probe",
          work_type: "corrective",
          sub_type_id: null,
          description: null,
          estimated_hours: 1,
          urgency: "normal",
        },
      );
      assert.deepEqual(
        [create.status, create.body.error],
        [403, "agent_read_only"],
      );
      assert.deepEqual(await stored(wo), was, "nothing written");
      const read = await call(as("Pause Bot"), "GET", `/api/work-orders/${wo}`);
      assert.equal(read.status, 200, "reads stay open");
      const trailRead = await call(
        as("Pause Bot"),
        "GET",
        `/api/sites/${north}/audit?record=${wo}&table=work_order`,
      );
      assert.equal(trailRead.status, 200, "the audit trail stays open");

      const view = await call(
        as("Priya"),
        "GET",
        `/api/agent-proposals/${proposal}`,
      );
      assert.deepEqual(
        parseAgentProposalDetail(view.body).proposal.agent.read_only,
        { at: iso(), by_name: "Ada Admin" },
      );
      assert.equal((await confirm("Priya", proposal)).status, 200);
      assert.equal(await pastUndo(), 1);
      assert.equal((await stored(wo)).title, "Replace filler nozzle set");

      const off = await readOnly("Ada", "Pause Bot", false);
      assert.equal(off.status, 200);
      assert.equal(parseAgentDetail(off.body.agent).read_only, null);
      const back = await agentEdit("Pause Bot", wo, { estimated_hours: 5 });
      assert.equal(back.status, 200, JSON.stringify(back.body));
      assert.equal((await stored(wo)).estimated_hours, 5, "grants came back");
    });

    it("never writes after the read-only switch answered, for a granted write in flight", async () => {
      await addAgent("Race Bot", [planner(north)]);
      await grants("Race Bot", north, "editWorkOrders");
      const wo = await newOrder("Check filler drive chain");
      const release = await holdOrder(wo);
      const order: string[] = [];
      const write = agentEdit("Race Bot", wo, { estimated_hours: 6 }).then(
        (r) => {
          order.push("write");
          return r;
        },
      );
      await blockedOnLocks(1);
      const switched = readOnly("Ada", "Race Bot", true).then((r) => {
        order.push("switch");
        return r;
      });
      await blockedOnLocks(2);
      await release();
      const [written, paused] = await Promise.all([write, switched]);
      assert.equal(written.status, 200, JSON.stringify(written.body));
      assert.equal(paused.status, 200, JSON.stringify(paused.body));
      assert.deepEqual(order, ["write", "switch"], "the write came first");
      const ids = await h.pool.query<{ table_name: string }>(
        `SELECT table_name FROM audit_entry
         WHERE (table_name = 'work_order' AND record_id = $1 AND grant_actions IS NOT NULL)
            OR (table_name = 'agent' AND record_id = $2 AND action = 'update')
         ORDER BY id`,
        [wo, agentId("Race Bot")],
      );
      assert.deepEqual(
        ids.rows.map((r) => r.table_name),
        ["work_order", "agent"],
      );
      const later = await agentEdit("Race Bot", wo, { estimated_hours: 7 });
      assert.equal(later.body.error, "agent_read_only");
      assert.equal((await stored(wo)).estimated_hours, 6);
    });

    it("makes a granted write in flight a proposal when its grant is removed meanwhile", async () => {
      await addAgent("Removed Bot", [planner(north)]);
      await grants("Removed Bot", north, "editWorkOrders");
      const wo = await newOrder("Check filler vacuum pump");
      const release = await holdOrder(wo);
      const write = agentEdit("Removed Bot", wo, { estimated_hours: 6 });
      await blockedOnLocks(1);
      const off = await grant(
        "Nia",
        "Removed Bot",
        north,
        "editWorkOrders",
        false,
      );
      assert.equal(off.status, 200, "the switch doesn't wait for the write");
      await release();
      const proposed = await write;
      assert.equal(proposed.status, 202, JSON.stringify(proposed.body));
      assert.equal((await stored(wo)).estimated_hours, 2);
      assert.deepEqual(
        (await grantRows(wo)).filter((g) => g !== null),
        [],
        "no granted entry",
      );
    });
  });

  describe("a granted write", () => {
    it("records a granted write as Agent and marks it on the record, with site AI off", async () => {
      await addAgent("Marked Bot", [planner(north)]);
      await grants("Marked Bot", north, "editWorkOrders");
      const wo = await newOrder("Re-torque filler valves");
      const res = await agentEdit("Marked Bot", wo, { estimated_hours: 4 });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.deepEqual(parseAgentWrittenAnswer(res.body).written, {
        target: "work_order",
        record_id: wo,
        work_order_id: wo,
        code: res.body.written.code,
        fields: ["estimated_hours"],
        under_grants: ["editWorkOrders"],
      });
      const row = await stored(wo);
      assert.equal(row.estimated_hours, 4);
      const entry = (await activity("Priya", wo)).find((e) => e.underGrant);
      assert.ok(entry, "an entry under grant");
      assert.equal(entry.source, "Agent");
      assert.equal(entry.actorId, agentId("Marked Bot"));
      assert.equal(entry.actorName, "Marked Bot");
      assert.deepEqual(entry.underGrant, [agentRowLabel("editWorkOrders")]);
      assert.equal(entry.proposedBy, undefined);

      const read = await call(as("Priya"), "GET", `/api/work-orders/${wo}`);
      assert.equal(read.status, 200);
      const marks = read.body.agent_grant_fields as Answer[];
      assert.deepEqual(
        marks.map((m) => [m.field, m.agent_id, m.agent_name]),
        [["estimated_hours", agentId("Marked Bot"), "Marked Bot"]],
      );
      assert.ok(!Number.isNaN(Date.parse(marks[0]?.at)));

      const setting = await h.pool.query(
        "SELECT 1 FROM site_ai_setting WHERE site_id = $1 AND mode <> 'off'",
        [north],
      );
      assert.equal(setting.rowCount, 0, "site AI is off");
      assert.equal(aiCalls, 0, "no AI call");
    });

    it("makes estimate+schedule with one grant one proposal; with both grants it applies, with both rows in the audit detail", async () => {
      await addAgent("Two Row Bot", [planner(north)]);
      await grants("Two Row Bot", north, "editWorkOrders");
      const wo = await newOrder("Swap filler motor bearings");
      const body = {
        estimated_hours: 6,
        scheduled_day: DAY_1,
        scheduled_shift_id: shift,
      };
      const was = await stored(wo);
      const one = await agentEdit("Two Row Bot", wo, body);
      assert.equal(one.status, 202, JSON.stringify(one.body));
      assert.deepEqual(
        one.body.proposal.fields.map((f: Answer) => f.field),
        ["estimated_hours", "scheduled_day", "scheduled_shift_id"],
        "one whole proposal",
      );
      assert.deepEqual(await stored(wo), was, "nothing written");

      await grants("Two Row Bot", north, "planWorkOrders");
      const both = await call(
        as("Two Row Bot"),
        "PATCH",
        `/api/work-orders/${wo}`,
        {
          reason: "The overhaul kit arrives on Monday",
          ...body,
        },
      );
      assert.equal(both.status, 200, JSON.stringify(both.body));
      assert.deepEqual(both.body.written.under_grants, [
        "planWorkOrders",
        "editWorkOrders",
      ]);
      const row = await stored(wo);
      assert.deepEqual(
        [row.estimated_hours, row.scheduled_day, row.scheduled_shift_id],
        [6, DAY_1, shift],
      );
      const entry = (await activity("Priya", wo)).find((e) => e.underGrant);
      assert.deepEqual(entry?.underGrant, [
        agentRowLabel("planWorkOrders"),
        agentRowLabel("editWorkOrders"),
      ]);
    });

    it("makes title+estimate under the edit grant one whole proposal with nothing written, while estimate-only applies", async () => {
      await addAgent("Text Bot", [planner(north)]);
      await grants("Text Bot", north, "editWorkOrders");
      const wo = await newOrder("Inspect filler guards");
      const was = await stored(wo);
      const text = await agentEdit("Text Bot", wo, {
        title: "Inspect all filler guards",
        estimated_hours: 3,
      });
      assert.equal(text.status, 202, JSON.stringify(text.body));
      assert.deepEqual(
        text.body.proposal.fields.map((f: Answer) => f.field),
        ["title", "estimated_hours"],
      );
      assert.deepEqual(await stored(wo), was);
      assert.deepEqual(
        (await grantRows(wo)).filter((g) => g !== null),
        [],
      );
      const estimate = await agentEdit("Text Bot", wo, { estimated_hours: 3 });
      assert.equal(estimate.status, 200, JSON.stringify(estimate.body));
      assert.equal((await stored(wo)).estimated_hours, 3);
    });

    it("keeps today's answer for a call that changes nothing", async () => {
      await addAgent("Same Bot", [planner(north)]);
      await grants("Same Bot", north, "editWorkOrders");
      const wo = await newOrder("Check filler air supply");
      const res = await agentEdit("Same Bot", wo, { estimated_hours: 2 });
      assert.deepEqual([res.status, res.body.error], [400, "bad_request"]);
    });

    it("keeps a create a proposal under a grant, and a retry answers with the same proposal", async () => {
      await addAgent("Create Bot", [planner(north)]);
      await grants(
        "Create Bot",
        north,
        "planWorkOrders",
        "editWorkOrders",
        "overridePriority",
      );
      const body = {
        ...why,
        id: randomUUID(),
        asset_id: filler,
        location_id: null,
        title: "Replace filler conveyor belt",
        work_type: "corrective",
        sub_type_id: null,
        description: null,
        estimated_hours: 3,
        urgency: "normal",
      };
      const path = `/api/sites/${north}/work-orders`;
      const made = await call(as("Create Bot"), "POST", path, body);
      assert.equal(made.status, 202, JSON.stringify(made.body));
      assert.equal(made.body.proposal.kind, "create");
      const none = await h.pool.query(
        "SELECT 1 FROM work_order WHERE id = $1",
        [body.id],
      );
      assert.equal(none.rowCount, 0, "no work order yet");
      const retry = await call(as("Create Bot"), "POST", path, body);
      assert.equal(retry.status, 200, JSON.stringify(retry.body));
      assert.equal(retry.body.proposal.id, made.body.proposal.id);
    });

    it("refuses a granted write to a Closed work order, as a person's", async () => {
      await addAgent("Closed Bot", [planner(north)]);
      await grants("Closed Bot", north, "editWorkOrders");
      const wo = await newOrder("Replace filler gearbox seal");
      await readyToSchedule(h.pool, h.admin, wo);
      for (const [kind, from, who] of [
        ["plan", "approved", "Priya"],
        ["schedule", "planned", "Priya"],
        ["start", "scheduled", "Priya"],
        ["complete", "in_progress", "Priya"],
        ["close", "complete", "Sam"],
      ] as const) {
        const moved = await call(
          as(who),
          "POST",
          `/api/work-orders/${wo}/${kind}`,
          { from },
        );
        assert.equal(
          moved.status,
          200,
          `${kind}: ${JSON.stringify(moved.body)}`,
        );
      }
      assert.equal((await stored(wo)).status, "closed");
      const was = await stored(wo);
      const res = await agentEdit("Closed Bot", wo, { estimated_hours: 9 });
      const byHand = await call(
        as("Priya"),
        "PATCH",
        `/api/work-orders/${wo}`,
        {
          estimated_hours: 9,
        },
      );
      assert.equal(res.status, byHand.status);
      assert.equal(res.body.error, byHand.body.error);
      assert.equal(res.body.error, "work_order_locked");
      assert.deepEqual(await stored(wo), was);
      assert.deepEqual(
        (await grantRows(wo)).filter((g) => g !== null),
        [],
      );
    });

    it("sends the assigned and rescheduled notifications on granted writes", async () => {
      await addAgent("Notify Bot", [planner(north)]);
      await grants("Notify Bot", north, "planWorkOrders");
      const wo = await newOrder("Replace filler star wheel");
      const planned = await call(
        as("Priya"),
        "PATCH",
        `/api/work-orders/${wo}`,
        {
          lead_id: id("Dana"),
          scheduled_day: DAY_1,
          scheduled_shift_id: shift,
        },
      );
      assert.equal(planned.status, 200);
      await dispatchEvents(h.appPool);
      const res = await agentEdit("Notify Bot", wo, {
        scheduled_day: DAY_2,
        assignee_ids: [id("Marco")],
      });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      const raised = await h.pool.query<{
        kind: string;
        actor_person_id: string;
        source: string;
      }>(
        `SELECT kind, actor_person_id, source FROM hum_event
         WHERE record_id = $1 AND kind IN ('work_assigned', 'work_rescheduled')
         ORDER BY created_at DESC, id DESC LIMIT 2`,
        [wo],
      );
      assert.deepEqual(
        raised.rows.map((r) => [r.kind, r.actor_person_id, r.source]).sort(),
        [
          ["work_assigned", agentId("Notify Bot"), "agent"],
          ["work_rescheduled", agentId("Notify Bot"), "agent"],
        ],
      );
      await dispatchEvents(h.appPool);
      const now = await told(wo);
      assert.equal(
        now.find((r) => r.person_id === id("Marco"))?.kind,
        "work_assigned",
      );
      assert.equal(
        now.find(
          (r) => r.person_id === id("Dana") && r.kind === "work_rescheduled",
        )?.kind,
        "work_rescheduled",
      );
    });

    it("keeps the agent's reason on a locked week's change, as a person's", async () => {
      await addAgent("Week Bot", [planner(north)]);
      await grants("Week Bot", north, "planWorkOrders");
      const wo = await newOrder("Grease the infeed chain");
      const path = `/api/sites/${north}/weeks/${LATER_WEEK}`;
      const locked = await call(as("Priya"), "POST", `${path}/lock`, {});
      assert.equal(locked.status, 200, JSON.stringify(locked.body));
      const res = await agentEdit("Week Bot", wo, {
        scheduled_day: LATER_WEEK,
        scheduled_shift_id: shift,
      });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      const kept = await h.pool.query<{ reason: string | null }>(
        "SELECT reason FROM planner_week_change WHERE work_order_id = $1",
        [wo],
      );
      assert.deepEqual(kept.rows, [{ reason: why.reason }]);
    });

    it("sends no Priority 1 created event for a granted override to Priority 1, and keeps the agent's reason", async () => {
      await addAgent("Priority Bot", [planner(north)]);
      await grants("Priority Bot", north, "overridePriority");
      const wo = await newOrder("Filler bowl leaking");
      const was = await stored(wo);
      const path = `/api/work-orders/${wo}/priority`;
      const bare = await call(as("Priority Bot"), "POST", path, {
        from: was.priority,
        to: 1,
      });
      assert.notEqual(bare.status, 200, "the agent's reason stays required");
      assert.equal((await stored(wo)).priority, was.priority);
      const res = await call(as("Priority Bot"), "POST", path, {
        ...why,
        from: was.priority,
        to: 1,
      });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.deepEqual(res.body.written.under_grants, ["overridePriority"]);
      const row = await stored(wo);
      assert.deepEqual([row.priority, row.priority_overridden], [1, true]);
      assert.ok(!(await kinds(wo)).includes("priority_one_created"));
      await dispatchEvents(h.appPool);
      assert.ok(
        !(await told(wo)).some((r) => r.kind === "priority_one_created"),
      );
      const entry = (await activity("Priya", wo)).find((e) => e.underGrant);
      assert.equal(entry?.reason, why.reason, "the override keeps its reason");
      assert.deepEqual(entry?.underGrant, [agentRowLabel("overridePriority")]);
    });

    it("records no grant rows for a person's own edit and priority change", async () => {
      const wo = await newOrder("Change filler filter");
      const edit = await call(as("Priya"), "PATCH", `/api/work-orders/${wo}`, {
        estimated_hours: 3,
      });
      assert.equal(edit.status, 200);
      const priority = await call(
        as("Priya"),
        "POST",
        `/api/work-orders/${wo}/priority`,
        {
          from: (await stored(wo)).priority,
          to: 1,
          reason: "Line 3 waits on it",
        },
      );
      assert.equal(priority.status, 200, JSON.stringify(priority.body));
      const rows = await grantRows(wo);
      assert.ok(rows.length >= 3);
      assert.deepEqual(
        rows.filter((g) => g !== null),
        [],
      );
    });

    it("leaves the same values and events for the same body from a person and from a granted agent", async () => {
      await addAgent("Twin Bot", [planner(north)]);
      await grants("Twin Bot", north, "planWorkOrders", "editWorkOrders");
      const byPerson = await newOrder("Align filler infeed");
      const byAgent = await newOrder("Align filler infeed");
      const body = {
        estimated_hours: 5,
        scheduled_day: DAY_2,
        scheduled_shift_id: shift,
        lead_id: id("Dana"),
        assignee_ids: [id("Marco")],
      };
      const person = await call(
        as("Priya"),
        "PATCH",
        `/api/work-orders/${byPerson}`,
        body,
      );
      assert.equal(person.status, 200);
      const agent = await agentEdit("Twin Bot", byAgent, body);
      assert.equal(agent.status, 200, JSON.stringify(agent.body));
      const values = async (wo: string) => {
        const { updated_at: _, ...rest } = await stored(wo);
        return rest;
      };
      assert.deepEqual(await values(byAgent), await values(byPerson));
      const raised = async (wo: string) =>
        (
          await h.pool.query<{ kind: string; payload: unknown }>(
            `SELECT kind, payload FROM hum_event
             WHERE record_id = $1 AND kind <> 'work_order_created'
             ORDER BY kind`,
            [wo],
          )
        ).rows;
      assert.deepEqual(await raised(byAgent), await raised(byPerson));
      assert.ok((await raised(byAgent)).length > 0);
    });

    it("drops a field's mark when a person changes that field, and keeps it when they change another", async () => {
      await addAgent("Mark Bot", [planner(north)]);
      await grants("Mark Bot", north, "planWorkOrders", "editWorkOrders");
      const wo = await newOrder("Lubricate filler chain");
      const res = await agentEdit("Mark Bot", wo, {
        estimated_hours: 4,
        scheduled_day: DAY_1,
        scheduled_shift_id: shift,
      });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      const marked = async () => {
        const read = await call(as("Priya"), "GET", `/api/work-orders/${wo}`);
        return (read.body.agent_grant_fields as Answer[]).map((m) => m.field);
      };
      assert.deepEqual(await marked(), [
        "estimated_hours",
        "scheduled_day",
        "scheduled_shift_id",
      ]);
      const title = await call(as("Priya"), "PATCH", `/api/work-orders/${wo}`, {
        title: "Lubricate filler drive chain",
      });
      assert.equal(title.status, 200);
      assert.deepEqual(
        await marked(),
        ["estimated_hours", "scheduled_day", "scheduled_shift_id"],
        "another field leaves the marks",
      );
      const hours = await call(as("Priya"), "PATCH", `/api/work-orders/${wo}`, {
        estimated_hours: 5,
      });
      assert.equal(hours.status, 200);
      assert.deepEqual(
        await marked(),
        ["scheduled_day", "scheduled_shift_id"],
        "a person's later value is never marked",
      );
      const proposed = await call(as("Priya"), "GET", `/api/work-orders/${wo}`);
      assert.ok(
        Array.isArray(proposed.body.agent_fields),
        "the confirmed-proposal marks stay readable",
      );
    });
  });

  describe("the audit trail and Last activity", () => {
    it("shows changes a person confirmed from an agent's proposals when filtered to that agent", async () => {
      await addAgent("Filter Bot", [planner(north)]);
      const wo = await newOrder("Reseal filler hopper");
      const proposed = await agentEdit("Filter Bot", wo, {
        estimated_hours: 7,
      });
      assert.equal(proposed.status, 202);
      assert.equal(
        (await confirm("Priya", proposed.body.proposal.id)).status,
        200,
      );
      assert.equal(await pastUndo(), 1);
      const own = await trail("Ada", `actor=${agentId("Filter Bot")}`);
      const confirmed = own.find(
        (e) => e.table === "work_order" && e.recordId === wo,
      );
      assert.ok(confirmed, "the confirmed change is in the agent's trail");
      assert.equal(confirmed.actorId, id("Priya"));
      assert.equal(confirmed.proposedBy, "Filter Bot");
      const priya = await trail("Ada", `actor=${id("Priya")}`);
      assert.ok(
        priya.some((e) => e.recordId === wo && e.table === "work_order"),
      );
    });

    it("reads read-only entries as plain words", async () => {
      await addAgent("Words Bot", [planner(north)]);
      assert.equal((await readOnly("Ada", "Words Bot", true)).status, 200);
      assert.equal((await readOnly("Ada", "Words Bot", false)).status, 200);
      const entries = (await trail("Ada", "")).filter(
        (e) => e.table === "person" && e.recordId === agentId("Words Bot"),
      );
      assert.deepEqual(
        entries.slice(0, 2).map((e) => [e.action, e.kind, e.fields.length]),
        [
          ["Read-only switched off", "People and roles", 0],
          ["Switched to read-only", "People and roles", 0],
        ],
      );
    });

    it("leaves out of Last activity for a one-site Admin the newest entries at the other site, before taking the newest", async () => {
      await addAgent("Busy Bot", [planner(north), planner(south)]);
      await grants("Busy Bot", north, "editWorkOrders");
      const wo = await newOrder("Tension filler belts");
      const wrote = await agentEdit("Busy Bot", wo, { estimated_hours: 4 });
      assert.equal(wrote.status, 200);
      const southOrder = await newOrder("Check pump seals", south);
      const southProposal = await agentEdit("Busy Bot", southOrder, {
        estimated_hours: 6,
      });
      assert.equal(southProposal.status, 202);
      for (let i = 0; i < 10; i++) {
        const made = await call(
          as("Busy Bot"),
          "POST",
          `/api/sites/${south}/work-orders`,
          {
            ...why,
            asset_id: southPump,
            location_id: null,
            title: `Check pump coupling ${i + 1}`,
            work_type: "corrective",
            sub_type_id: null,
            description: null,
            estimated_hours: 1,
            urgency: "normal",
          },
        );
        assert.equal(made.status, 202, JSON.stringify(made.body));
      }

      const nia = (await detail("Nia", "Busy Bot")).activity;
      assert.equal(nia?.last_change?.kind, "wrote");
      assert.equal(nia?.last_change?.work_order_id, wo);
      assert.deepEqual(
        nia?.recent.map((r) => [r.kind, r.work_order_id, r.fields]),
        [["wrote", wo, ["estimated_hours"]]],
        "only what Nia can read, each once",
      );

      // A create no one has confirmed shows only to those who could confirm it.
      const all = (await detail("Ada", "Busy Bot")).activity;
      assert.deepEqual(
        all?.recent.map((r) => [r.kind, r.work_order_id]),
        [
          ["proposed", southOrder],
          ["wrote", wo],
        ],
      );
      const omarAt = members.get(`Omar@${south}`) as string;
      await withActor(h.pool, h.admin, (tx) =>
        updateRecord(tx, "site_member", omarAt, {
          roles: ["Admin", "Planner"],
        }),
      );
      const omar = (await detail("Omar", "Busy Bot")).activity;
      await withActor(h.pool, h.admin, (tx) =>
        updateRecord(tx, "site_member", omarAt, { roles: ["Admin"] }),
      );
      assert.equal(omar?.recent.length, 10, "the newest 10");
      assert.ok(omar?.recent.every((r) => r.kind === "proposed"));
      assert.ok(omar?.recent.every((r) => r.work_order_id === null));
      assert.equal(omar?.last_change?.id, omar?.recent[0]?.id);

      const keysUsed = (await detail("Nia", "Busy Bot")).keys;
      assert.ok(keysUsed[0]?.last_used_at, "each key's last-used time");
    });

    it("never keeps grant rows on any entry but an agent's granted work order change", async () => {
      const stray = await h.pool.query(
        `SELECT e.table_name FROM audit_entry e
         WHERE e.grant_actions IS NOT NULL
           AND (e.table_name <> 'work_order' OR e.source <> 'agent'
                OR NOT EXISTS (SELECT 1 FROM agent a WHERE a.id::text = e.created_by))`,
      );
      assert.deepEqual(stray.rows, []);
      const some = await h.pool.query(
        "SELECT 1 FROM audit_entry WHERE grant_actions IS NOT NULL",
      );
      assert.ok((some.rowCount ?? 0) > 0);
    });
  });
});
