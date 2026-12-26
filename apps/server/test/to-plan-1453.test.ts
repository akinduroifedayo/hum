import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  parseAgentWithKey,
  type ReportResult,
  type reportBacklogResult,
  workOrderStatusLabels,
} from "@hum/session";
import { keyAnswer } from "../src/key-status.ts";
import { reportResultsNow } from "../src/report-cost.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

// The work order status Hum stores as `approved` reads To plan (#1453): keys
// read `to_plan`, people's sessions and phones keep the stored value.

type Headers = Record<string, string>;
// biome-ignore lint/suspicious/noExplicitAny: test answers vary by route
type Answer = any;

describe("the work order status To plan (#1453)", () => {
  let h: SyncHarness;
  let site: string;
  let asset: string;
  let bay: string;
  let planner: string;
  let lena: Headers;
  let key: Headers;

  async function call(
    who: Headers,
    method: string,
    path: string,
    body?: unknown,
  ) {
    const res = await h.app.request(
      `http://hum.test${path}`,
      {
        method,
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          ...who,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      },
      { incoming: { socket: { remoteAddress: "192.0.2.10" } } },
    );
    const text = await res.text();
    const data = text.startsWith("{") ? text : text.match(/^data: (.+)$/m)?.[1];
    return { status: res.status, body: JSON.parse(data ?? "null") as Answer };
  }

  async function read(who: Headers, path: string): Promise<Answer> {
    const { status, body } = await call(who, "GET", path);
    assert.equal(status, 200, JSON.stringify(body));
    return body;
  }

  async function tool(name: string, args: unknown): Promise<Answer> {
    const { body } = await call(key, "POST", "/api/mcp", {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: args },
    });
    return {
      isError: body.result.isError === true,
      body: JSON.parse(body.result.content[0].text),
    };
  }

  async function newOrder(title: string, on = asset): Promise<string> {
    const made = await call(lena, "POST", `/api/sites/${site}/work-orders`, {
      asset_id: on,
      location_id: null,
      title,
      work_type: "corrective",
      urgency: "normal",
    });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    return made.body.work_order.id;
  }

  const move = (id: string, kind: string, body: unknown) =>
    call(lena, "POST", `/api/work-orders/${id}/${kind}`, body);

  before(async () => {
    h = await startSyncHarness();
    planner = await h.person("Lena Ward");
    site = (await h.createSite("North Works", [planner], ["Planner"])).id;
    await withActor(h.pool, h.admin, async (tx) => {
      bay = (
        await createRecord(tx, "location", { site_id: site, name: "Bay 2" })
      ).id;
      asset = (
        await createRecord(tx, "asset", {
          site_id: site,
          name: "Filler F-12",
          location_id: bay,
        })
      ).id;
    });
    lena = h.bearer((await h.signIn(planner)).token);
    const ada = h.bearer((await h.signIn(h.admin)).token);
    const added = await call(ada, "POST", "/api/agents", {
      name: "Reader Bot",
      acts_for_id: null,
      sites: [{ site_id: site, roles: ["Planner", "Supervisor"] }],
      company_role: null,
    });
    assert.equal(added.status, 201, JSON.stringify(added.body));
    key = { authorization: `Bearer ${parseAgentWithKey(added.body).key.key}` };
  });
  after(() => h.close());

  it("reads to_plan with a key, history and sync included, where a session reads the stored value", async () => {
    // A title that is the old word is someone's own text and stays.
    const order = await newOrder("approved");
    const moved = await newOrder("Reseat filler valve");
    const planned = await move(moved, "plan", { from: "approved" });
    assert.equal(planned.status, 200, JSON.stringify(planned.body));

    const detail = await read(key, `/api/work-orders/${order}`);
    assert.equal(detail.work_order.status, "to_plan");
    assert.equal(detail.work_order.title, "approved");
    const history = (await read(key, `/api/work-orders/${moved}`)).events;
    assert.deepEqual(
      history.map((e: Answer) => [e.from_status, e.to_status]),
      [
        [null, "to_plan"],
        ["to_plan", "planned"],
      ],
    );
    const own = await read(lena, `/api/work-orders/${order}`);
    assert.equal(own.work_order.status, "approved");

    for (const [path, list] of [
      [`/api/sites/${site}/work-orders`, "work_orders"],
      [`/api/assets/${asset}/work-orders`, "work_orders"],
      [`/api/sites/${site}/backlog`, "orders"],
    ] as const) {
      const at = async (who: Headers) =>
        (await read(who, path))[list].find((o: Answer) => o.id === order);
      assert.equal((await at(key)).status, "to_plan", path);
      assert.equal((await at(lena)).status, "approved", path);
      assert.deepEqual(
        { ...(await at(key)), status: "approved" },
        await at(lena),
      );
    }

    const pulled = await call(key, "POST", "/api/sync/pull", { cursors: {} });
    assert.equal(pulled.status, 200, JSON.stringify(pulled.body));
    const rows: Answer[] = pulled.body.pages.flatMap((p: Answer) => p.rows);
    const statuses = rows.flatMap(({ table, row }) =>
      table === "work_order"
        ? [row.status]
        : table === "work_order_event"
          ? [row.from_status, row.to_status]
          : [],
    );
    assert.ok(statuses.includes("to_plan"));
    assert.ok(!statuses.includes("approved"));
  });

  it("gives an MCP tool the same status", async () => {
    const order = await newOrder("Check guard bolts");
    const got = await tool("get_work_order", { work_order_id: order });
    assert.equal(got.isError, false, JSON.stringify(got.body));
    assert.equal(got.body.work_order.status, "to_plan");
    const listed = await tool("list_work_orders", { site_id: site });
    assert.equal(
      listed.body.work_orders.find((o: Answer) => o.id === order).status,
      "to_plan",
    );
  });

  it("refuses a work order status from a key, by either name", async () => {
    const order = await newOrder("Grease drive chain");
    const why = { reason: "The bearing is loud" };
    for (const status of ["approved", "to_plan"]) {
      const changed = await call(key, "PATCH", `/api/work-orders/${order}`, {
        ...why,
        status,
      });
      assert.deepEqual(
        [changed.status, changed.body.error],
        [400, "bad_request"],
      );
      const made = await call(key, "POST", `/api/sites/${site}/work-orders`, {
        ...why,
        asset_id: asset,
        location_id: null,
        title: "Grease idler",
        work_type: "corrective",
        urgency: "normal",
        status,
      });
      assert.deepEqual([made.status, made.body.error], [400, "bad_request"]);
      const planned = await call(
        key,
        "POST",
        `/api/work-orders/${order}/plan`,
        {
          from: status,
        },
      );
      assert.deepEqual(
        [planned.status, planned.body.error],
        [403, "not_yet_for_agents"],
      );
      const viaTool = await tool("propose_work_order_changes", {
        work_order_id: order,
        ...why,
        status,
      });
      assert.equal(viaTool.isError, true, JSON.stringify(viaTool.body));
    }
    const kept = await read(key, `/api/work-orders/${order}`);
    assert.equal(kept.work_order.status, "to_plan");
  });

  it("keeps a request's Approved, beside its work order's to_plan", async () => {
    const token = randomBytes(16).toString("base64url");
    const request = randomUUID();
    await withActor(h.pool, `request:${request}`, (tx) =>
      createRecord(tx, "request", {
        id: request,
        site_id: site,
        asset_id: asset,
        location_id: bay,
        description: "approved",
        token_hash: createHash("sha256").update(token).digest("hex"),
        device_hash: "b".repeat(64),
        ip_hash: "b".repeat(64),
      }),
    );
    const decided = await call(
      lena,
      "POST",
      `/api/requests/${request}/decision`,
      {
        kind: "approve",
        work_order_id: randomUUID(),
        title: "Replace drive-end bearing",
        work_type: "corrective",
        urgency: "high",
      },
    );
    assert.equal(decided.status, 200, JSON.stringify(decided.body));
    const { requests } = await read(key, `/api/sites/${site}/requests`);
    const listed = requests.find((r: Answer) => r.id === request);
    assert.equal(listed.state, "approved");
    assert.equal(listed.description, "approved");
    const { decision } = await read(key, `/api/public/requests/${token}`);
    assert.equal(decision.state, "approved");
    assert.equal(decision.work_order_status, "to_plan");
  });

  it("syncs a phone that still knows approved, with no conflict and nothing refused", async () => {
    const order = await newOrder("Reseal pump P-12");
    const phone = await h.device(planner, "earlier-version");
    await phone.engine.syncUntilDrained();
    assert.equal(
      phone.store.record("work_order", order)?.data.status,
      "approved",
    );
    phone.store.command("work_order", order, {
      kind: "plan",
      from: "approved",
    });
    await phone.engine.syncUntilDrained();
    assert.equal(
      phone.store.record("work_order", order)?.data.status,
      "planned",
    );
    assert.equal(phone.store.records("sync_conflict").length, 0);
    const back = await read(key, `/api/work-orders/${order}`);
    assert.equal(back.work_order.status, "planned");
  });

  it("reads to_plan on the work order a late phone entry waits for", async () => {
    const old = await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "asset", {
        site_id: site,
        name: "Gauge G-4",
        location_id: bay,
      }),
    );
    const order = await newOrder("Swap gauge", old.id);
    const phone = await h.device(planner, "late-phone");
    await phone.engine.syncUntilDrained();
    phone.store.update("work_order", order, { title: "Swap gauge G-4" });
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "asset", old.id, { state: "retired" }),
    );
    await phone.engine.syncUntilDrained();
    const state = async (who: Headers) =>
      (await read(who, `/api/sites/${site}/conflicts`)).review.find(
        (r: Answer) => r.row.record_id === order,
      )?.record.state;
    assert.equal(await state(lena), "approved");
    assert.equal(await state(key), "to_plan");
  });

  it("reads To plan in the audit trail for an entry that stored approved", async () => {
    const order = await newOrder("Tighten coupling");
    const stored = await h.pool.query(
      "SELECT after_value ->> 'status' AS status FROM audit_entry WHERE table_name = 'work_order' AND record_id = $1",
      [order],
    );
    assert.deepEqual(stored.rows, [{ status: "approved" }]);
    const trail = JSON.stringify(
      await read(
        key,
        `/api/sites/${site}/audit?table=work_order&record=${order}`,
      ),
    );
    assert.match(trail, /To plan/);
    assert.doesNotMatch(trail, /approved/i);
  });

  it("shows a kept Backlog chart's explanation with today's name, and its earlier period's", async () => {
    const chart = {} as Parameters<typeof reportBacklogResult>[0];
    const rest =
      " work orders, and Scheduled work orders missing a day or shift.";
    const kept = {
      source: "backlog",
      chart,
      backlog: {
        orders: [],
        definition: `Backlog counts Approved and Planned${rest}`,
      },
    };
    const seen = await reportResultsNow(h.pool, planner, site, [
      { ...kept, period: { dates: {}, previous: kept } },
    ] as unknown as ReportResult[]);
    assert.ok(seen);
    const [result] = seen.results as Answer[];
    const now = `Backlog counts To plan and Planned${rest}`;
    assert.equal(result.backlog.definition, now);
    assert.equal(result.period.previous.backlog.definition, now);
    const live = await read(lena, `/api/sites/${site}/backlog`);
    assert.ok(live.definition.startsWith(now), live.definition);
  });
});

describe("what a key's answer renames (#1453)", () => {
  const seen = async (route: string, body: unknown) =>
    (await keyAnswer(route, Response.json(body))).json();

  it("renames a plan's open work order, a kit's job and the backlog's two sides", async () => {
    const job = { status: "approved", title: "approved" };
    const renamed = { status: "to_plan", title: "approved" };
    assert.deepEqual(
      await seen("/api/sites/:siteId/pms", {
        pms: [{ open_work_order: job }, { open_work_order: null }],
      }),
      { pms: [{ open_work_order: renamed }, { open_work_order: null }] },
    );
    assert.deepEqual(
      await seen("/api/sites/:siteId/pms/:id", { open_work_order: job }),
      { open_work_order: renamed },
    );
    assert.deepEqual(
      await seen("/api/sites/:siteId/pick-list", { items: [job] }),
      { items: [renamed] },
    );
    assert.deepEqual(
      await seen("/api/sites/:siteId/backlog/change", {
        before: { orders: [job] },
        after: { orders: [job] },
      }),
      { before: { orders: [renamed] }, after: { orders: [renamed] } },
    );
  });

  it("renames a proposal's work order, never a proposal's request", async () => {
    const about = (target: string, status: string) => ({
      record: { target, status },
    });
    assert.deepEqual(
      await seen("/api/requests/:id/agent-proposals", {
        proposals: [
          about("request", "approved"),
          about("work_order", "approved"),
          { record: null },
        ],
      }),
      {
        proposals: [
          about("request", "approved"),
          about("work_order", "to_plan"),
          { record: null },
        ],
      },
    );
  });

  it("renames a status conflict's values, never another field's or another table's", async () => {
    const row = (table_name: string, field: string, value: string) => ({
      table_name,
      field,
      base_value: value,
      server_value: "planned",
      client_value: value,
      server_steps: [{ value }],
    });
    const open = (table: string, field: string, value: string) => ({
      row: row(table, field, value),
      record: { value },
    });
    const review = (table: string, order: string | null, state: string) => ({
      row: { table_name: table, entry_fields: { note: "approved" } },
      record: { state, work_order_id: order, current_fields: {} },
    });
    assert.deepEqual(
      await seen("/api/sites/:siteId/conflicts", {
        open: [
          open("work_order", "status", "approved"),
          open("work_order", "title", "approved"),
          open("request", "status", "approved"),
        ],
        review: [
          review("work_order_time", "order-1", "approved"),
          review("request", null, "approved"),
        ],
        settled_first: [{ row: row("work_order", "status", "approved") }],
      }),
      {
        open: [
          open("work_order", "status", "to_plan"),
          open("work_order", "title", "approved"),
          open("request", "status", "approved"),
        ],
        review: [
          review("work_order_time", "order-1", "to_plan"),
          review("request", null, "approved"),
        ],
        settled_first: [{ row: row("work_order", "status", "to_plan") }],
      },
    );
  });

  it("renames where a late move started, never its typed reason", async () => {
    const late = (status: string) => ({
      review: [
        {
          row: {
            table_name: "work_order",
            entry_fields: { kind: "plan", from: status, reason: "approved" },
            late_was: { status, priority: 2 },
          },
          record: null,
        },
      ],
    });
    assert.deepEqual(
      await seen("/api/sites/:siteId/conflicts", late("approved")),
      late("to_plan"),
    );
  });

  it("leaves a refusal and a route with no work order status as they are", async () => {
    const refusal = Response.json({ status: "approved" }, { status: 404 });
    assert.equal(await keyAnswer("/api/work-orders/:id", refusal), refusal);
    const purchase = Response.json({ status: "approved" });
    assert.equal(
      await keyAnswer(
        "/api/sites/:siteId/purchase-requests/:requestId",
        purchase,
      ),
      purchase,
    );
    assert.equal(workOrderStatusLabels.approved, "To plan");
  });
});
