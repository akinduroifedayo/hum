import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import { dayIn, type Role } from "@hum/session";
import {
  noCloseOutRequired,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// An asset's cost lines (#568; rule 6, rule 7). Sample: Lakeside Plant, in
// Berlin. Case Packer CP-04 has two children, Infeed conveyor and Packer
// guard; the conveyor has a child, Drive roller. Priya Nair plans and Dana
// Reyes logs time.

// biome-ignore lint/suspicious/noExplicitAny: answers of many routes
type Answer = Record<string, any>;

let h: SyncHarness;
const tokens = new Map<string, string>();
const ids = new Map<string, string>();
const asset = new Map<string, string>();
let site: string;

const staff: Record<string, [string, Role]> = {
  Admin: ["Ana Admin", "Admin"],
  Manager: ["Mo Manager", "Manager"],
  Planner: ["Priya Nair", "Planner"],
  Viewer: ["Vic Viewer", "Viewer"],
  Dana: ["Dana Reyes", "Technician"],
};

async function call(who: string, method: string, path: string, body?: unknown) {
  const res = await h.app.request(`http://hum.test${path}`, {
    method,
    headers: {
      ...h.bearer(tokens.get(who) ?? ""),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: (await res.json()) as Answer };
}

const id = (who: string) => ids.get(who) as string;
const of = (key: string) => asset.get(key) as string;

async function workOrder(title: string, on: string) {
  const made = await call("Planner", "POST", `/api/sites/${site}/work-orders`, {
    asset_id: of(on),
    location_id: null,
    title,
    work_type: "corrective",
    urgency: "normal",
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  return made.body.work_order.id as string;
}

async function spent(wo: string, recorded_at: string, amount = "1.00") {
  const added = await call(
    "Planner",
    "POST",
    `/api/work-orders/${wo}/other-costs`,
    {
      id: randomUUID(),
      description: "Drive belt",
      amount,
      category_key: "consumables",
      receipt_media_id: null,
      recorded_at,
    },
  );
  assert.equal(added.status, 201, JSON.stringify(added.body));
}

async function worked(wo: string, started: string, minutes = 30) {
  const time = await call("Dana", "POST", `/api/work-orders/${wo}/time`, {
    kind: "manual",
    started_at: started,
    ended_at: new Date(Date.parse(started) + minutes * 60_000).toISOString(),
  });
  assert.equal(time.status, 201, JSON.stringify(time.body));
}

function lines(who: string, query: Record<string, string>) {
  return call(
    who,
    "GET",
    `/api/assets/${of("packer")}/cost/lines?${new URLSearchParams(query)}`,
  );
}

before(async () => {
  h = await startSyncHarness();
  for (const [who, [name]] of Object.entries(staff)) {
    ids.set(who, await h.person(name));
    tokens.set(who, (await h.signIn(id(who))).token);
  }
  site = (await h.createSite("Lakeside Plant", [])).id;
  await noCloseOutRequired(h.pool, site);
  await withActor(h.pool, h.admin, async (tx) => {
    for (const [who, [, role]] of Object.entries(staff))
      await createRecord(tx, "site_member", {
        site_id: site,
        person_id: id(who),
        roles: [role],
      });
    const line3 = await createRecord(tx, "location", {
      site_id: site,
      name: "Line 3",
    });
    const make = async (key: string, name: string, parent?: string) => {
      const row = await createRecord(tx, "asset", {
        site_id: site,
        name,
        location_id: line3.id,
        ...(parent ? { parent_id: of(parent) } : {}),
      });
      asset.set(key, row.id);
    };
    await make("packer", "Case Packer CP-04");
    await make("guard", "Packer guard", "packer");
    await make("conveyor", "Infeed conveyor", "packer");
    await make("roller", "Drive roller", "conveyor");
  });
});

after(() => h.close());

describe("asset cost lines (#568)", () => {
  it("counts the period's boundary days in site time, under the child whose branch holds the work", async () => {
    // Berlin: 2 March starts at 23:00Z on 1 March; 30 March is summer time,
    // so it ends at 22:00Z.
    const wo = await workOrder("Replace roller bearing", "roller");
    const edges = [
      "2026-03-01T22:59:59.999Z",
      "2026-03-01T23:00:00.000Z",
      "2026-03-30T21:59:59.999Z",
      "2026-03-30T22:00:00.000Z",
    ];
    for (const at of edges) {
      await spent(wo, at);
      await worked(wo, at);
    }
    const read = await lines("Manager", {
      from: "2026-03-02",
      to: "2026-03-30",
    });
    assert.equal(read.status, 200, JSON.stringify(read.body));
    const { groups } = read.body;
    assert.deepEqual(
      groups.map((g: Answer) => [g.key, g.kind, g.at, g.scope, g.asset_id]),
      [
        [`${wo}:labour`, "labour", edges[2], of("conveyor"), of("roller")],
        [`${wo}:other`, "other", edges[2], of("conveyor"), of("roller")],
      ],
    );
    assert.deepEqual(
      groups[0].lines.map((l: Answer) => l.started_at),
      [edges[2], edges[1]],
    );
    assert.deepEqual(
      groups[1].lines.map((l: Answer) => l.recorded_at),
      [edges[2], edges[1]],
    );
    assert.equal(groups[0].hours_ms, 3_600_000);
    assert.equal(groups[1].hours_ms, null);
    assert.equal(groups[1].amount, "2.00");
    assert.equal(groups[0].work_order.id, wo);
    assert.match(groups[0].work_order.code, /^WO-\d+$/);
    assert.equal(read.body.lines, 4);
    assert.equal(read.body.more, 0);
    assert.equal(read.body.next_cursor, null);

    const conveyor = await lines("Manager", {
      from: "2026-03-02",
      to: "2026-03-30",
      scope: of("conveyor"),
    });
    assert.equal(conveyor.body.groups.length, 2);
    const guard = await lines("Manager", {
      from: "2026-03-02",
      to: "2026-03-30",
      scope: of("guard"),
    });
    assert.deepEqual(guard.body.groups, []);
  });

  describe("paging", () => {
    const MAY = { from: "2026-05-01", to: "2026-05-31" };
    const SCOPES = () => [
      { asset_id: of("packer"), total: "3.00" },
      { asset_id: of("conveyor"), total: "7.00" },
      { asset_id: of("guard"), total: "3.00" },
    ];

    before(async () => {
      // 12 work orders with labour and other cost each, and one more on the
      // roller with other cost only: 25 groups, 13 under the conveyor.
      const on = ["packer", "conveyor", "roller", "guard"];
      for (let n = 0; n < 12; n += 1) {
        const wo = await workOrder(`Weekly check ${n}`, on[n % 4] as string);
        const day = String(n + 1).padStart(2, "0");
        await worked(wo, `2026-05-${day}T08:00:00.000Z`);
        await spent(wo, `2026-05-${day}T09:00:00.000Z`);
      }
      const extra = await workOrder("Roller guard bolts", "roller");
      await spent(extra, "2026-05-20T09:00:00.000Z");
    });

    async function pages(who: string, query: Record<string, string>) {
      const seen: Answer[] = [];
      let cursor: string | null = null;
      do {
        const page = await lines(who, {
          ...MAY,
          ...query,
          ...(cursor ? { cursor } : {}),
        });
        assert.equal(page.status, 200, JSON.stringify(page.body));
        seen.push(page.body);
        cursor = page.body.next_cursor;
      } while (cursor !== null && seen.length < 10);
      return seen;
    }

    it("pages 10, 10 and 5 groups newest first, counting down what is left", async () => {
      const seen = await pages("Manager", {});
      assert.deepEqual(
        seen.map((p) => [p.groups.length, p.more, p.lines]),
        [
          [10, 15, 25],
          [10, 5, 25],
          [5, 0, 25],
        ],
      );
      assert.equal(seen.at(-1)?.next_cursor, null);
      const groups = seen.flatMap((p) => p.groups);
      assert.equal(new Set(groups.map((g: Answer) => g.key)).size, 25);
      const instants = groups.map((g: Answer) => Date.parse(g.at));
      assert.deepEqual(
        instants,
        [...instants].sort((a, b) => b - a),
      );
      for (const page of seen) assert.deepEqual(page.scopes, SCOPES());
    });

    it("pages within the scope and kind filters, totals unmoved", async () => {
      const shape = (seen: Answer[]) =>
        seen.map((p) => [p.groups.length, p.more]);
      const labour = await pages("Manager", { kind: "labour" });
      assert.deepEqual(shape(labour), [
        [10, 2],
        [2, 0],
      ]);
      assert.ok(
        labour.every((p) => p.groups.every((g: Answer) => g.kind === "labour")),
      );
      const conveyor = await pages("Manager", { scope: of("conveyor") });
      assert.deepEqual(shape(conveyor), [
        [10, 3],
        [3, 0],
      ]);
      assert.ok(
        conveyor.every((p) =>
          p.groups.every((g: Answer) => g.scope === of("conveyor")),
        ),
      );
      const both = await pages("Manager", {
        scope: of("conveyor"),
        kind: "other",
      });
      assert.deepEqual(shape(both), [[7, 0]]);
      assert.equal(both[0]?.lines, 7);
      for (const seen of [labour, conveyor, both])
        for (const page of seen) assert.deepEqual(page.scopes, SCOPES());
    });
  });

  it("leaves labour lines and money out for readers without labour access (rule 7)", async () => {
    const today = (offset: number) =>
      dayIn("Europe/Berlin", new Date(Date.now() + offset * 86_400_000));
    const rate = await call(
      "Admin",
      "POST",
      `/api/sites/${site}/labour-rates`,
      {
        target: { kind: "site_default" },
        rate: "60",
        from: today(0),
      },
    );
    assert.equal(rate.status, 200, JSON.stringify(rate.body));
    const wo = await workOrder("Retension infeed belt", "conveyor");
    await worked(wo, new Date(Date.now() - 180_000).toISOString(), 2);
    await spent(wo, new Date().toISOString(), "10.00");
    const period = { from: today(-1), to: today(1) };
    const conveyorTotal = (body: Answer) =>
      body.scopes.find((s: Answer) => s.asset_id === of("conveyor"))?.total;

    const manager = await lines("Manager", period);
    assert.deepEqual(
      manager.body.groups.map((g: Answer) => [g.kind, g.amount]),
      [
        ["other", "10.00"],
        ["labour", "2.00"],
      ],
    );
    assert.equal(manager.body.groups[1].lines[0].cost, "2.00");
    assert.equal(conveyorTotal(manager.body), "12.00");

    const viewer = await lines("Viewer", period);
    assert.equal(viewer.status, 200);
    assert.deepEqual(
      viewer.body.groups.map((g: Answer) => g.kind),
      ["other"],
    );
    assert.equal(viewer.body.lines, 1);
    assert.equal(conveyorTotal(viewer.body), "10.00");
    const hidden = await lines("Viewer", { ...period, kind: "labour" });
    assert.deepEqual(hidden.body.groups, []);
    assert.equal(hidden.body.lines, 0);
  });

  it("answers a stranger like nothing's there, and refuses a query it can't read", async () => {
    const period = { from: "2026-05-01", to: "2026-05-31" };
    const outsider = await h.person("Olu Outsider");
    tokens.set("Outsider", (await h.signIn(outsider)).token);
    assert.equal((await lines("Outsider", period)).status, 404);
    const missing = await call(
      "Manager",
      "GET",
      `/api/assets/${randomUUID()}/cost/lines?${new URLSearchParams(period)}`,
    );
    assert.equal(missing.status, 404);
    for (const query of [
      { ...period, kind: "fuel" },
      { ...period, scope: "packer" },
      { ...period, cursor: "page-2" },
      { from: "2026-06-01", to: "2026-05-01" },
    ])
      assert.equal(
        (await lines("Manager", query)).status,
        400,
        JSON.stringify(query),
      );
  });
});
