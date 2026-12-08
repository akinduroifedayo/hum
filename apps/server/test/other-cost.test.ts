import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import { pseudo } from "@hum/i18n";
import { forReader } from "@hum/i18n/server";
import { dayIn, type Role } from "@hum/session";
import {
  noCloseOutRequired,
  noonZone,
  readyToSchedule,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// Other cost and cost roll-ups (#416; Labour and other cost rules 5 to 7).
// Sample: Lakeside Plant. Plant floor holds Line 3 and the Boiler room;
// Case Packer CP-04 on Line 3 has a child, Infeed conveyor. Sam Kim
// supervises, Priya Nair plans, Dana Reyes and Marco Velez are technicians.

// biome-ignore lint/suspicious/noExplicitAny: answers of many routes
type Answer = Record<string, any>;

let h: SyncHarness;
// A zone at midday, so "today" holds for the whole run (#608).
const zone = noonZone();
const tokens = new Map<string, string>();
const ids = new Map<string, string>();

const staff: Record<string, [string, Role]> = {
  Admin: ["Ana Admin", "Admin"],
  Manager: ["Mo Manager", "Manager"],
  Supervisor: ["Sam Kim", "Supervisor"],
  Planner: ["Priya Nair", "Planner"],
  Viewer: ["Vic Viewer", "Viewer"],
  Dana: ["Dana Reyes", "Technician"],
  Marco: ["Marco Velez", "Technician"],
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

let site: string;
const place = new Map<string, string>();

async function workOrder(
  title: string,
  on: { asset_id: string | null; location_id: string | null },
) {
  const made = await call("Planner", "POST", `/api/sites/${site}/work-orders`, {
    ...on,
    title,
    work_type: "corrective",
    urgency: "normal",
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  return made.body.work_order.id as string;
}

const line = (over: Record<string, unknown> = {}) => ({
  id: randomUUID(),
  description: "Scissor lift, one day",
  amount: "185.50",
  category_key: "equipment_hire",
  receipt_media_id: null,
  ...over,
});

const add = (who: string, wo: string, body: Record<string, unknown>) =>
  call(who, "POST", `/api/work-orders/${wo}/other-costs`, body);

before(async () => {
  h = await startSyncHarness();
  for (const [who, [name]] of Object.entries(staff)) {
    ids.set(who, await h.person(name));
    tokens.set(who, (await h.signIn(id(who))).token);
  }
  site = (await h.createSite("Lakeside Plant", [], undefined, zone)).id;
  await noCloseOutRequired(h.pool, site);
  await withActor(h.pool, h.admin, async (tx) => {
    for (const [who, [, role]] of Object.entries(staff))
      await createRecord(tx, "site_member", {
        site_id: site,
        person_id: id(who),
        roles: [role],
      });
    const floor = await createRecord(tx, "location", {
      site_id: site,
      name: "Plant floor",
    });
    const line3 = await createRecord(tx, "location", {
      site_id: site,
      name: "Line 3",
      parent_id: floor.id,
    });
    const boiler = await createRecord(tx, "location", {
      site_id: site,
      name: "Boiler room",
      parent_id: floor.id,
    });
    const packer = await createRecord(tx, "asset", {
      site_id: site,
      name: "Case Packer CP-04",
      location_id: line3.id,
    });
    const conveyor = await createRecord(tx, "asset", {
      site_id: site,
      name: "Infeed conveyor",
      location_id: line3.id,
      parent_id: packer.id,
    });
    for (const [key, row] of Object.entries({
      floor,
      line3,
      boiler,
      packer,
      conveyor,
    }))
      place.set(key, row.id);
  });
});

after(() => h.close());

describe("other cost (#416, rule 5)", () => {
  let wo: string;

  before(async () => {
    wo = await workOrder("Replace packer guard", {
      asset_id: place.get("packer") as string,
      location_id: null,
    });
    const planned = await call("Planner", "PATCH", `/api/work-orders/${wo}`, {
      lead_id: id("Dana"),
    });
    assert.equal(planned.status, 200, JSON.stringify(planned.body));
  });

  it("starts the site's categories with Equipment hire, Travel, Consumables and Other", async () => {
    const seen = await call(
      "Viewer",
      "GET",
      `/api/sites/${site}/other-cost-categories`,
    );
    assert.equal(seen.status, 200);
    assert.deepEqual(
      seen.body.categories.map((c: Answer) => c.name),
      ["Equipment hire", "Travel", "Consumables", "Other"],
    );
    assert.equal(seen.body.version, 0);
  });

  it("requires an adding role and, on assigned work, a place on the plan", async () => {
    const dana = line();
    const added = await add("Dana", wo, dana);
    assert.equal(added.status, 201, JSON.stringify(added.body));
    assert.equal(added.body.currency, "EUR");
    assert.deepEqual(
      added.body.lines.map((l: Answer) => [
        l.id,
        l.amount,
        l.category.name,
        l.added_by_name,
      ]),
      [[dana.id, "185.50", "Equipment hire", "Dana Reyes"]],
    );
    // A repeat answers the same line once.
    assert.equal((await add("Dana", wo, dana)).body.lines.length, 1);
    assert.deepEqual((await add("Planner", wo, dana)).body, {
      error: "id_taken",
    });

    const refused = await add("Marco", wo, line());
    assert.equal(refused.status, 403);
    assert.equal(refused.body.error, "work_order_not_assigned");
    for (const who of ["Viewer", "Manager", "Admin"]) {
      const answer = await add(who, wo, line());
      assert.equal(answer.status, 403, who);
    }
    for (const who of ["Planner", "Supervisor"]) {
      assert.equal(
        (await add(who, wo, line())).body.error,
        "work_order_not_assigned",
      );
    }
    const mileage = await add(
      "Dana",
      wo,
      line({
        description: "Mileage to supplier",
        amount: "42",
        category_key: "travel",
      }),
    );
    assert.equal(mileage.status, 201, JSON.stringify(mileage.body));

    assert.equal(
      (await add("Dana", wo, line({ category_key: "catering" }))).body.error,
      "other_cost_category_invalid",
    );
    assert.equal(
      (await add("Dana", wo, line({ receipt_media_id: randomUUID() }))).body
        .error,
      "other_cost_receipt_invalid",
    );
    assert.equal((await add("Dana", wo, line({ amount: "-3" }))).status, 400);
  });

  it("is read by everyone who reads the site, with what each may do", async () => {
    for (const who of ["Viewer", "Marco", "Manager"]) {
      const seen = await call(who, "GET", `/api/work-orders/${wo}/other-costs`);
      assert.equal(seen.status, 200, who);
      assert.equal(seen.body.lines.length, 2, who);
      assert.deepEqual(seen.body.may, { add: false, correct: false }, who);
    }
    const sam = await call(
      "Supervisor",
      "GET",
      `/api/work-orders/${wo}/other-costs`,
    );
    assert.deepEqual(sam.body.may, { add: false, correct: true });
    const cost = await call("Viewer", "GET", `/api/work-orders/${wo}/cost`);
    assert.deepEqual(cost.body.other, { amount: "227.50", lines: 2 });
    assert.equal(cost.body.total, "227.50");
  });

  it("is corrected only by a Supervisor, with a reason, against the row they saw", async () => {
    const lines = (
      await call("Supervisor", "GET", `/api/work-orders/${wo}/other-costs`)
    ).body.lines as Answer[];
    const lift = lines.find((l) => l.category.key === "equipment_hire");
    assert.ok(lift);
    const fix = {
      replaces: lift.cost_id,
      description: lift.description,
      amount: "158.50",
      category_key: "equipment_hire",
      receipt_media_id: null,
      reason: "Receipt said 158.50",
    };
    const correct = (who: string, body: Record<string, unknown>) =>
      call(who, "POST", `/api/other-costs/${lift.id}/correct`, body);

    for (const who of ["Planner", "Dana", "Manager", "Admin"])
      assert.equal((await correct(who, fix)).status, 403, who);
    assert.deepEqual(
      (await correct("Supervisor", { ...fix, reason: " " })).body,
      {
        error: "invalid",
        field: "reason",
        problem: "blank",
      },
    );
    assert.equal(
      (await correct("Supervisor", { ...fix, amount: "185.50" })).body.error,
      "other_cost_unchanged",
    );

    const fixed = await correct("Supervisor", fix);
    assert.equal(fixed.status, 200, JSON.stringify(fixed.body));
    const now = (fixed.body.lines as Answer[]).find((l) => l.id === lift.id);
    assert.equal(now?.amount, "158.50");
    assert.deepEqual(
      now?.corrections.map((c: Answer) => [c.by_name, c.reason, c.was.amount]),
      [["Sam Kim", "Receipt said 158.50", "185.50"]],
    );
    // A correction from a stale view is refused, never stacked.
    assert.equal(
      (await correct("Supervisor", { ...fix, amount: "150.00" })).body.error,
      "other_cost_changed",
    );

    // Each add and the correction show on the work order's Activity.
    const trail = await call(
      "Viewer",
      "GET",
      `/api/sites/${site}/audit?${new URLSearchParams({ table: "work_order", record: wo })}`,
    );
    assert.equal(trail.status, 200, JSON.stringify(trail.body));
    const entries = trail.body.entries as Answer[];
    assert.equal(
      entries.filter((e) => e.action === "Other cost added").length,
      2,
    );
    const corrected = entries.find((e) => e.action === "Other cost corrected");
    assert.equal(corrected?.actorName, "Sam Kim");
    assert.deepEqual(
      corrected?.fields.map((f: Answer) => [f.name, f.before, f.after]),
      [
        ["Amount", "185.50", "158.50"],
        ["Reason", null, "Receipt said 158.50"],
      ],
    );
  });

  it("takes neither adds nor corrections once the work order is Closed", async () => {
    const lines = (
      await call("Supervisor", "GET", `/api/work-orders/${wo}/other-costs`)
    ).body.lines as Answer[];
    await call("Planner", "POST", `/api/work-orders/${wo}/plan`, {
      from: "approved",
    });
    await readyToSchedule(h.pool, id("Planner"), wo);
    await call("Planner", "POST", `/api/work-orders/${wo}/schedule`, {
      from: "planned",
    });
    for (const [kind, from] of [
      ["start", "scheduled"],
      ["complete", "in_progress"],
    ]) {
      const moved = await call(
        "Dana",
        "POST",
        `/api/work-orders/${wo}/${kind}`,
        {
          from,
        },
      );
      assert.equal(moved.status, 200, JSON.stringify(moved.body));
    }
    // Complete still takes a Supervisor's correction.
    const mileage = lines.find((l) => l.category.key === "travel");
    assert.ok(mileage);
    const before = await call(
      "Supervisor",
      "POST",
      `/api/other-costs/${mileage.id}/correct`,
      {
        replaces: mileage.cost_id,
        description: mileage.description,
        amount: "40.00",
        category_key: "travel",
        receipt_media_id: null,
        reason: "Rounded wrong",
      },
    );
    assert.equal(before.status, 200, JSON.stringify(before.body));
    const closed = await call(
      "Supervisor",
      "POST",
      `/api/work-orders/${wo}/close`,
      { from: "complete" },
    );
    assert.equal(closed.status, 200, JSON.stringify(closed.body));

    const late = await add("Dana", wo, line());
    assert.equal(late.status, 409);
    assert.equal(late.body.error, "work_order_locked");
    const current = (before.body.lines as Answer[]).find(
      (l) => l.id === mileage.id,
    );
    const refused = await call(
      "Supervisor",
      "POST",
      `/api/other-costs/${mileage.id}/correct`,
      {
        replaces: current?.cost_id,
        description: mileage.description,
        amount: "41.00",
        category_key: "travel",
        receipt_media_id: null,
        reason: "Again",
      },
    );
    assert.equal(refused.status, 409);
    assert.equal(refused.body.error, "work_order_locked");
    const view = await call(
      "Supervisor",
      "GET",
      `/api/work-orders/${wo}/other-costs`,
    );
    assert.deepEqual(view.body.may, { add: false, correct: false });
  });
});

describe("cost roll-ups (#416, rule 6)", () => {
  let packerWo: string;
  let conveyorWo: string;
  let lineWo: string;
  let boilerWo: string;
  const siteDay = (offset: number) =>
    dayIn(zone, new Date(Date.now() + offset * 86_400_000));
  const period = () =>
    new URLSearchParams({ from: siteDay(-1), to: siteDay(1) }).toString();

  before(async () => {
    const asset = (key: string) => ({
      asset_id: place.get(key) as string,
      location_id: null,
    });
    const at = (key: string) => ({
      asset_id: null,
      location_id: place.get(key) as string,
    });
    packerWo = await workOrder("Lubricate packer", asset("packer"));
    conveyorWo = await workOrder("Retension infeed belt", asset("conveyor"));
    // A route-style work order on the place itself: its labour and other
    // cost stay on the location, never on an asset there.
    lineWo = await workOrder("Line 3 weekly round", at("line3"));
    boilerWo = await workOrder("Boiler room round", at("boiler"));
    for (const [wo, amount] of [
      [packerWo, "10.00"],
      [conveyorWo, "20.00"],
      [lineWo, "40.00"],
      [boilerWo, "80.00"],
    ] as const) {
      const added = await add(
        "Planner",
        wo,
        line({ amount, category_key: "consumables" }),
      );
      assert.equal(added.status, 201, JSON.stringify(added.body));
    }
    const rate = await call(
      "Admin",
      "POST",
      `/api/sites/${site}/labour-rates`,
      {
        target: { kind: "site_default" },
        rate: "60",
        from: siteDay(0),
      },
    );
    assert.equal(rate.status, 200, JSON.stringify(rate.body));
    // Two minutes each on the child asset and the route at 60 an hour.
    for (const wo of [conveyorWo, lineWo]) {
      const time = await call("Dana", "POST", `/api/work-orders/${wo}/time`, {
        kind: "manual",
        started_at: new Date(Date.now() - 180_000).toISOString(),
        ended_at: new Date(Date.now() - 60_000).toISOString(),
      });
      assert.equal(time.status, 201, JSON.stringify(time.body));
    }
  });

  const rollUp = (who: string, kind: "assets" | "locations", key: string) =>
    call(who, "GET", `/api/${kind}/${place.get(key)}/cost?${period()}`);

  it("adds an asset's own work and its children's, never a location's", async () => {
    // The packer's earlier work order (closed above: 158.50 and 40.00)
    // counts too.
    const packer = await rollUp("Manager", "assets", "packer");
    assert.equal(packer.status, 200, JSON.stringify(packer.body));
    assert.deepEqual(packer.body.other, { amount: "228.50", lines: 4 });
    assert.equal(packer.body.labour.amount, "2.00");
    assert.equal(packer.body.labour.lines, 1);
    assert.equal(packer.body.total, "230.50");
    assert.equal(packer.body.excludes_labour, false);
    assert.equal(packer.body.work_orders, 3);
    for (const kind of ["parts", "services", "direct"])
      assert.deepEqual(packer.body[kind], { amount: "0.00", lines: 0 }, kind);

    const conveyor = await rollUp("Manager", "assets", "conveyor");
    assert.deepEqual(conveyor.body.other, { amount: "20.00", lines: 1 });
    assert.equal(conveyor.body.total, "22.00");
  });

  it("adds a location's tree: its assets' work and work on its places", async () => {
    const line3 = await rollUp("Manager", "locations", "line3");
    assert.equal(line3.status, 200, JSON.stringify(line3.body));
    assert.deepEqual(line3.body.other, { amount: "268.50", lines: 5 });
    assert.equal(line3.body.total, "272.50");
    const floor = await rollUp("Manager", "locations", "floor");
    assert.deepEqual(floor.body.other, { amount: "348.50", lines: 6 });
    assert.equal(floor.body.total, "352.50");
    const boiler = await rollUp("Manager", "locations", "boiler");
    assert.deepEqual(boiler.body.other, { amount: "80.00", lines: 1 });
    assert.equal(boiler.body.labour.ms, 0);
  });

  it("leaves labour's money out for readers without labour access, and flags it", async () => {
    for (const who of ["Viewer", "Dana", "Supervisor", "Planner"]) {
      const seen = await rollUp(who, "assets", "packer");
      assert.equal(seen.status, 200, who);
      assert.equal("amount" in seen.body.labour, false, who);
      assert.equal(seen.body.labour.lines, 1, who);
      assert.equal(seen.body.total, "228.50", who);
      assert.equal(seen.body.excludes_labour, true, who);
    }
  });

  it("includes labour for a Viewer when the Admin opens it at the site", async () => {
    const path = `/api/sites/${site}/labour`;
    const { setting } = (await call("Admin", "GET", path)).body;
    const saved = await call("Admin", "PUT", path, {
      version: setting.version,
      labour_cost_open: true,
      categories: setting.categories.map((c: Answer) => ({
        key: c.key,
        name: c.name,
        multiplier: c.multiplier,
        retired: c.retired_at !== null,
      })),
    });
    assert.equal(saved.status, 200);
    const seen = await rollUp("Viewer", "locations", "line3");
    assert.equal(seen.body.labour.amount, "4.00");
    assert.equal(seen.body.total, "272.50");
    assert.equal(seen.body.excludes_labour, false);
  });

  it("follows a moved asset's current location and leaves the route on its original location", async () => {
    const move = await call(
      "Planner",
      "POST",
      `/api/assets/${place.get("packer")}/move`,
      {
        from: { location_id: place.get("line3"), parent_id: null },
        to: { location_id: place.get("boiler"), parent_id: null },
      },
    );
    assert.equal(move.status, 200, JSON.stringify(move.body));
    assert.equal(
      (await rollUp("Manager", "locations", "line3")).body.total,
      "42.00",
    );
    assert.equal(
      (await rollUp("Manager", "locations", "boiler")).body.total,
      "310.50",
    );
    assert.equal(
      (await rollUp("Manager", "locations", "floor")).body.total,
      "352.50",
    );
  });

  it("reports zero outside the period, and answers a stranger like nothing's there", async () => {
    const empty = await call(
      "Manager",
      "GET",
      `/api/assets/${place.get("packer")}/cost?from=2026-01-01&to=2026-01-31`,
    );
    assert.equal(empty.body.total, "0.00");
    assert.equal(empty.body.work_orders, 0);
    const outsider = await h.person("Olu Outsider");
    tokens.set("Outsider", (await h.signIn(outsider)).token);
    assert.equal((await rollUp("Outsider", "assets", "packer")).status, 404);
    assert.equal(
      (
        await call(
          "Manager",
          "GET",
          `/api/assets/${randomUUID()}/cost?${period()}`,
        )
      ).status,
      404,
    );
    assert.equal(
      (
        await call(
          "Manager",
          "GET",
          `/api/assets/${place.get("packer")}/cost?from=2026-02-01&to=2026-01-01`,
        )
      ).status,
      400,
    );
  });
});

it("keeps a starter category's translated name on past costs after the site's Admin renames it", async () => {
  const wo = await workOrder("Service return pump", {
    asset_id: null,
    location_id: place.get("boiler") as string,
  });
  const first = await add("Planner", wo, line());
  assert.equal(first.status, 201);
  const url = `/api/sites/${site}/other-cost-categories`;
  const list = await forReader("pseudo", () => call("Admin", "GET", url));
  const change = {
    version: list.body.version,
    categories: list.body.categories.map((c: Answer) => ({
      key: c.key,
      name: c.key === "equipment_hire" ? "Rental" : c.name,
      retired: false,
    })),
  };
  assert.equal((await call("Planner", "PUT", url, change)).status, 403);
  const saved = await forReader("pseudo", () =>
    call("Admin", "PUT", url, change),
  );
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal((await call("Admin", "PUT", url, change)).status, 409);
  assert.equal(
    (await call("Viewer", "GET", url)).body.categories[1].name,
    "Travel",
  );
  const second = await add("Planner", wo, line());
  assert.equal(second.status, 201);
  const seen = await forReader("pseudo", () =>
    call("Viewer", "GET", `/api/work-orders/${wo}/other-costs`),
  );
  assert.deepEqual(
    seen.body.lines.map((l: Answer) => l.category.name),
    [pseudo("Equipment hire"), "Rental"],
  );
});

it("stores a client line id on only one order when two adds arrive together", async () => {
  const target = { asset_id: null, location_id: place.get("line3") as string };
  const left = await workOrder("Inspect guard", target);
  const right = await workOrder("Align guide", target);
  const cost = line();
  const results = await Promise.all([
    add("Planner", left, cost),
    add("Planner", right, cost),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  assert.equal(results.find((r) => r.status === 409)?.body.error, "id_taken");
});
