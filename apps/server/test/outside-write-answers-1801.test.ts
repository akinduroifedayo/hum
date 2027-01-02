import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import {
  GRANT_ACTIONS,
  type MachineFeedView,
  parseAgentWithKey,
  type Role,
} from "@hum/session";
import { createAgentsService } from "../src/agents.ts";
import { createAiService, loadAiConfig } from "../src/ai.ts";
import { createApp } from "../src/app.ts";
import type { OutsideWritePreview } from "../src/outside-write-preview.ts";
import {
  callHeaders,
  noCloseOutRequired,
  readyToSchedule,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

// The preview (#1801) against what Hum does: each route it lists is called
// with one program that has every grant and one with none, and the answers
// are the ones it gives as today's. Site AI is off. Invented data only.

type Headers = Record<string, string>;
// biome-ignore lint/suspicious/noExplicitAny: test answers vary by route
type Answer = any;
type Sent = { status: number; body: Answer };

describe("today's answers in the preview are the ones Hum gives", () => {
  let h: SyncHarness;
  let app: ReturnType<typeof createApp>;
  let ada: Headers;
  let planner: Headers;
  let site: string;
  let bay: string;
  let pump: string;
  let meter: string;
  let preview: OutsideWritePreview;
  const programs = new Map<string, { id: string; headers: Headers }>();
  const answered = new Map<string, { granted: string; without: string }>();
  const why = { reason: "Shift handover" };

  async function call(
    who: Headers,
    method: string,
    path: string,
    body?: unknown,
  ): Promise<Sent> {
    const res = await app.request(
      `http://hum.test${path}`,
      {
        method,
        headers: callHeaders(who),
        body: body === undefined ? undefined : JSON.stringify(body),
      },
      { incoming: { socket: { remoteAddress: "192.0.2.10" } } },
    );
    const type = res.headers.get("content-type") ?? "";
    const text = await res.text();
    return {
      status: res.status,
      body: type.includes("application/json")
        ? JSON.parse(text)
        : { file: type },
    };
  }
  async function ok(who: Headers, method: string, path: string, body?: object) {
    const res = await call(who, method, path, body);
    assert.ok(res.status < 300, `${path}: ${JSON.stringify(res)}`);
    return res.body;
  }
  const as = (name: string) => programs.get(name)?.headers as Headers;
  const Granted = "Ledger Clerk";
  const Without = "Paper Clerk";

  async function add(name: string, kind: string, held: Role[]) {
    const added = parseAgentWithKey(
      await ok(ada, "POST", "/api/agents", {
        name,
        kind,
        acts_for_id: null,
        sites: [{ site_id: site, roles: held }],
        company_role: null,
      }),
    );
    programs.set(name, {
      id: added.agent.id,
      headers: { authorization: `Bearer ${added.key.key}` },
    });
  }

  const order = async () =>
    (
      await ok(planner, "POST", `/api/sites/${site}/work-orders`, {
        asset_id: null,
        location_id: bay,
        title: "Check the guard",
        work_type: "corrective",
        urgency: "normal",
      })
    ).work_order.id as string;
  async function request() {
    const id = randomUUID();
    await withActor(h.pool, `request:${id}`, (tx) =>
      createRecord(tx, "request", {
        id,
        site_id: site,
        asset_id: pump,
        location_id: bay,
        description: "Guard is loose",
        token_hash: createHash("sha256").update(id).digest("hex"),
        device_hash: "b".repeat(64),
        ip_hash: "b".repeat(64),
      }),
    );
    return id;
  }

  /** What an answer came to, in the preview's own words. */
  function came({ status, body }: Sent): string {
    const result =
      "written" in body
        ? "written"
        : "proposal" in body
          ? "waits_for_review"
          : JSON.stringify(body);
    return `${status} ${result}`;
  }

  /** Sends the same call from both programs, then checks both against the preview's row. */
  async function both(
    route: string,
    send: (who: Headers) => Promise<Sent>,
    always?: boolean,
  ) {
    const row = preview.routes.find((r) => `${r.method} ${r.path}` === route);
    assert.ok(row, route);
    const without = came(await send(as(Without)));
    const granted = came(await send(as(Granted)));
    const says = (when: string) => {
      const answer = row.today.find((a) => a.when === when);
      return answer && `${answer.status} ${answer.result}`;
    };
    assert.deepEqual(
      { granted, without },
      always
        ? { granted: says("always"), without: says("always") }
        : { granted: says("under_grant"), without: says("otherwise") },
      route,
    );
    answered.set(route, { granted, without });
  }

  before(async () => {
    h = await startSyncHarness();
    const { relay: _, ...rest } = services(h.appPool);
    app = createApp({
      checkDatabase: async () => ({ version: "test" }),
      services: {
        ...rest,
        agents: createAgentsService({ pool: h.appPool, callsPerMinute: 1000 }),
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
    site = (await h.createSite("North Works", [])).id;
    await noCloseOutRequired(h.pool, site);
    const priya = await h.person("Priya Sample");
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site,
        person_id: priya,
        roles: ["Planner"],
      }),
    );
    planner = h.bearer((await h.signIn(priya)).token);
    await withActor(h.pool, h.admin, async (tx) => {
      bay = (
        await createRecord(tx, "location", { site_id: site, name: "Bay 2" })
      ).id;
      pump = (
        await createRecord(tx, "asset", {
          site_id: site,
          name: "Pump 7",
          location_id: bay,
        })
      ).id;
    });
    meter = (
      await ok(ada, "POST", `/api/sites/${site}/assets/${pump}/meters`, {
        name: "Run hours",
        kind: "hours",
        unit: "hr",
        flag_multiple: 2,
      })
    ).meter.id;
    for (const name of [Granted, Without])
      await add(name, "integration", [
        "Planner",
        "Technician",
        "Supervisor",
        "Manager",
      ]);
    for (const action of GRANT_ACTIONS)
      await ok(ada, "PUT", `/api/agents/${programs.get(Granted)?.id}/grants`, {
        site_id: site,
        action,
        on: true,
      });
    preview = await ok(ada, "GET", `/api/sites/${site}/outside-write-preview`);
  });
  after(() => h?.close());

  it("writes under a grant and waits without one: work order fields and status", async () => {
    const at = (id: string) => `/api/work-orders/${id}`;
    await both("PATCH /api/work-orders/:id", async (who) =>
      call(who, "PATCH", at(await order()), { ...why, estimated_hours: 2 }),
    );
    await both("POST /api/work-orders/:id/priority", async (who) => {
      const id = await order();
      const { rows } = await h.pool.query(
        "SELECT priority FROM work_order WHERE id = $1",
        [id],
      );
      const from = rows[0].priority;
      return call(who, "POST", `${at(id)}/priority`, {
        ...why,
        from,
        to: from === 1 ? 2 : 1,
      });
    });
    const id = await order();
    const move = (kind: string, more: object) =>
      both(`POST /api/work-orders/:id/${kind}`, (who) =>
        call(who, "POST", `${at(id)}/${kind}`, { ...why, ...more }),
      );
    await move("plan", { from: "to_plan" });
    await readyToSchedule(h.pool, h.admin, id);
    await move("schedule", { from: "planned" });
    await move("start", { from: "scheduled" });
    await move("hold", { from: "in_progress", reason_key: "parts" });
    const held = await h.pool.query(
      "SELECT id FROM work_order_hold WHERE work_order_id = $1",
      [id],
    );
    await move("resume", { hold_id: held.rows[0].id });
    await move("complete", { from: "in_progress" });
    await move("close", { from: "complete" });
    await move("reopen", { from: "closed" });
    await move("back", { from: "in_progress" });
    await move("cancel", { from: "scheduled" });
  });

  it("writes under a grant and waits without one: assets, locations, readings, requests and triage", async () => {
    const own = async (table: "asset" | "location") =>
      withActor(h.pool, h.admin, async (tx) => {
        const row = await createRecord(tx, table, {
          site_id: site,
          name: `Spare ${randomUUID().slice(0, 4)}`,
          ...(table === "asset" ? { location_id: bay } : { parent_id: bay }),
        });
        return row.id as string;
      });
    await both("POST /api/sites/:siteId/assets", (who) =>
      call(who, "POST", `/api/sites/${site}/assets`, {
        ...why,
        id: randomUUID(),
        name: "Labeller",
        location_id: bay,
      }),
    );
    await both("PATCH /api/assets/:id", async (who) =>
      call(who, "PATCH", `/api/assets/${await own("asset")}`, {
        ...why,
        make: "Sample",
      }),
    );
    await both("POST /api/sites/:siteId/locations", (who) =>
      call(who, "POST", `/api/sites/${site}/locations`, {
        ...why,
        id: randomUUID(),
        name: `Bay ${randomUUID().slice(0, 4)}`,
        parent_id: bay,
      }),
    );
    await both("PATCH /api/locations/:id", async (who) =>
      call(who, "PATCH", `/api/locations/${await own("location")}`, {
        ...why,
        name: `Bay ${randomUUID().slice(0, 4)}`,
      }),
    );
    await both("POST /api/sites/:siteId/meters/:id/readings", (who) =>
      call(who, "POST", `/api/sites/${site}/meters/${meter}/readings`, {
        ...why,
        value: 12,
        recorded_at: new Date().toISOString(),
      }),
    );
    await both("POST /api/sites/:siteId/requests", (who) =>
      call(who, "POST", `/api/sites/${site}/requests`, {
        ...why,
        asset_id: pump,
        description: "The guard rattles",
      }),
    );
    await both("POST /api/requests/:id/decision", async (who) =>
      call(who, "POST", `/api/requests/${await request()}/decision`, {
        ...why,
        kind: "reject",
        requester_reason: "It was refitted today.",
      }),
    );
  });

  it("counts a change under two grants once in the total, and under each grant", async () => {
    const look = async () => {
      const { grants, impact }: OutsideWritePreview = await ok(
        ada,
        "GET",
        `/api/sites/${site}/outside-write-preview`,
      );
      const under = (action: string) =>
        grants.in_effect.find((g) => g.grant === action)?.recorded_writes ?? 0;
      return {
        plan: under("planWorkOrders"),
        edit: under("editWorkOrders"),
        total: impact.data.recorded_writes_under_grants,
      };
    };
    const id = await order();
    const { rows: shifts } = await h.pool.query(
      "SELECT id FROM site_shift WHERE site_id = $1",
      [site],
    );
    const was = await look();
    const sent = await call(as(Granted), "PATCH", `/api/work-orders/${id}`, {
      ...why,
      estimated_hours: 3,
      scheduled_day: new Date().toISOString().slice(0, 10),
      scheduled_shift_id: shifts[0].id,
    });
    assert.equal(came(sent), "200 written");
    assert.deepEqual([...sent.body.written.under_grants].sort(), [
      "editWorkOrders",
      "planWorkOrders",
    ]);
    assert.deepEqual(await look(), {
      plan: was.plan + 1,
      edit: was.edit + 1,
      total: was.total + 1,
    });
  });

  it("keeps the fields and the decision it says always wait waiting, whatever the grant", async () => {
    const waits = (path: string) =>
      preview.routes.find((r) => r.path === path && r.always_waits.length > 0)
        ?.always_waits;
    assert.deepEqual(waits("/api/requests/:id/decision"), ["approve"]);
    const approved = await call(
      as(Granted),
      "POST",
      `/api/requests/${await request()}/decision`,
      { ...why, kind: "approve", title: "Refit", work_type: "corrective" },
    );
    assert.equal(came(approved), "202 waits_for_review");
    const fields = waits("/api/work-orders/:id");
    assert.ok(fields?.length);
    for (const field of fields) {
      const sent = await call(
        as(Granted),
        "PATCH",
        `/api/work-orders/${await order()}`,
        { ...why, [field]: "Refit the guard" },
      );
      assert.equal(came(sent), "202 waits_for_review", field);
    }
    await both(
      "POST /api/sites/:siteId/work-orders",
      (who) =>
        call(who, "POST", `/api/sites/${site}/work-orders`, {
          ...why,
          asset_id: null,
          location_id: bay,
          title: "Oil the chain",
          work_type: "corrective",
          urgency: "normal",
        }),
      true,
    );
  });

  it("writes a comment under a grant, and withdraws one at once with no grant at all", async () => {
    const id = await order();
    const comments = `/api/work-orders/${id}/comments`;
    const post = (who: Headers) =>
      call(who, "POST", comments, { ...why, body: "Inspected", mentions: [] });
    await both("POST /api/work-orders/:id/comments", post);
    // A program with no grant has a comment of its own once a grant it had has ended.
    const setGrant = (on: boolean) =>
      ok(ada, "PUT", `/api/agents/${programs.get(Without)?.id}/grants`, {
        site_id: site,
        action: "commentOnWorkOrders",
        on,
      });
    await setGrant(true);
    const own = new Map<Headers, string>();
    for (const name of [Granted, Without]) {
      const made = await post(as(name));
      assert.equal(made.status, 200, JSON.stringify(made.body));
      const { rows } = await h.pool.query(
        "SELECT id FROM comment WHERE created_by = $1 ORDER BY created_at DESC LIMIT 1",
        [programs.get(name)?.id],
      );
      own.set(as(name), rows[0].id);
    }
    await setGrant(false);
    await both("PATCH /api/work-orders/:id/comments/:commentId", (who) =>
      call(who, "PATCH", `${comments}/${own.get(who)}`, {
        ...why,
        body: "Inspected twice",
        mentions: [],
      }),
    );
    await both(
      "POST /api/work-orders/:id/comments/:commentId/withdraw",
      (who) => call(who, "POST", `${comments}/${own.get(who)}/withdraw`, why),
      true,
    );
    const { rows } = await h.pool.query(
      "SELECT comment_id FROM comment_version WHERE kind = 'withdraw'",
    );
    assert.deepEqual(
      rows.map((r) => r.comment_id).sort(),
      [...own.values()].sort(),
    );
  });

  it("answers the routes outside the grants as the preview says", async () => {
    const row = (route: string) => {
      const found = preview.routes.find(
        (r) => `${r.method} ${r.path}` === route,
      );
      assert.ok(found, route);
      return found.today.map((a) => a.status);
    };
    const check = async (route: string, sent: Sent) => {
      assert.ok(
        row(route).includes(sent.status),
        `${route}: ${JSON.stringify(sent)}`,
      );
      const without = `${sent.status}`;
      answered.set(route, { granted: without, without });
      return sent.body;
    };
    const csv = await check(
      "POST /api/sites/:siteId/audit/exports",
      await call(as(Without), "POST", `/api/sites/${site}/audit/exports`, {}),
    );
    assert.match(csv.file, /csv/);
    const labels = {
      entries: [{ kind: "asset", id: pump, copies: 1 }],
      options: { size: "sheet", stock: "avery_5163", cut_guides: false },
      handoff: "print",
    };
    const print = (who: Headers) =>
      call(who, "POST", `/api/sites/${site}/labels`, labels);
    const pdf = await check(
      "POST /api/sites/:siteId/labels",
      await print(as(Without)),
    );
    assert.match(pdf.file, /pdf/);
    await check(
      "POST /api/sync/pull",
      await call(as(Without), "POST", "/api/sync/pull", { cursors: {} }),
    );

    const feeds = `/api/sites/${site}/machine-feeds`;
    await ok(ada, "POST", feeds, {
      id: randomUUID(),
      name: "Line gateway",
      sender_id: programs.get(Without)?.id,
    });
    const { rows } = await h.pool.query("SELECT id FROM machine_feed");
    const feed: MachineFeedView = await ok(
      ada,
      "POST",
      `${feeds}/${rows[0].id}/signals`,
      {
        id: randomUUID(),
        name: "m7.temp",
        asset_id: pump,
        meaning: "condition",
        measures: "Bearing temperature",
        unit: "°C",
        words: [],
      },
    );
    const event = {
      event_id: "reading-1",
      signal: "m7.temp",
      observed_at: new Date().toISOString(),
      value: 71.5,
      unit: "°C",
      quality: "good",
    };
    const to = `/api/sites/${site}/machine-events/${feed.id}`;
    const unsettled = async () =>
      (
        (await ok(
          ada,
          "GET",
          `/api/sites/${site}/outside-write-preview`,
        )) as OutsideWritePreview
      ).keys.live
        .find((k) => k.agent === programs.get(Without)?.id)
        ?.unsettled.filter((route) => route.includes("machine-events"));
    await check(
      "POST /api/sites/:siteId/machine-events/:feedId/test",
      await call(as(Without), "POST", `${to}/test`, { events: [event] }),
    );
    assert.deepEqual(await unsettled(), [
      "POST /api/sites/:siteId/machine-events/:feedId/test",
    ]);
    await ok(ada, "POST", `${feeds}/${feed.id}/turn-on`, {
      version: feed.version,
      signals: feed.signals.map(({ id, mapping }) => ({ id, mapping })),
    });
    await check(
      "POST /api/sites/:siteId/machine-events/:feedId",
      await call(as(Without), "POST", to, { events: [event] }),
    );
    await check(
      "POST /api/sites/:siteId/machine-events/:feedId/heartbeat",
      await call(as(Without), "POST", `${to}/heartbeat`, {
        sent_at: new Date().toISOString(),
      }),
    );
    assert.equal((await unsettled())?.length, 3);

    const mcp = await app.request("http://hum.test/api/mcp", {
      method: "POST",
      headers: {
        ...as(Without),
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2025-11-25",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "propose_location",
          arguments: {
            site_id: site,
            id: randomUUID(),
            ...why,
            call_id: randomUUID(),
            name: "Bay by tool",
            parent_id: bay,
          },
        },
      }),
    });
    const text = await mcp.text();
    await check("POST /api/mcp", { status: mcp.status, body: {} });
    assert.doesNotMatch(text, /"isError":true/);
    assert.match(text, /proposal/, "the tool is judged as its own call");

    // Read-only stops its writes; it still prints, which the preview leaves open.
    await ok(ada, "PUT", `/api/agents/${programs.get(Without)?.id}/read-only`, {
      on: true,
    });
    assert.equal((await print(as(Without))).status, 200);
    assert.deepEqual(
      (
        (await ok(
          ada,
          "GET",
          `/api/sites/${site}/outside-write-preview`,
        )) as OutsideWritePreview
      ).keys.live.find((k) => k.agent === programs.get(Without)?.id),
      {
        key: (
          await h.pool.query("SELECT id FROM agent_key WHERE agent_id = $1", [
            programs.get(Without)?.id,
          ])
        ).rows[0].id,
        agent: programs.get(Without)?.id,
        kind: "integration",
        origin: "uncertain",
        affected: false,
        changes: [],
        unsettled: [
          "POST /api/sites/:siteId/audit/exports",
          "POST /api/sites/:siteId/labels",
        ],
        last_used_at: (
          await h.pool.query(
            "SELECT last_used_at FROM agent_key WHERE agent_id = $1",
            [programs.get(Without)?.id],
          )
        ).rows[0].last_used_at.toISOString(),
      },
    );
  });

  it("has now called every route the preview lists", () => {
    assert.deepEqual(
      [...answered.keys()].sort(),
      preview.routes.map((r) => `${r.method} ${r.path}`).sort(),
    );
  });
});
