import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { type TestContext, test } from "node:test";
import {
  createRecord,
  removeRecord,
  restoreRecord,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  monitorPath,
  openingBacklogView,
  parseMonitorAnswer,
  parseShortageReading,
  shortagesPath,
  shortageView,
  siteToday,
} from "@hum/session";
import { sweepStockAlerts } from "../src/stock-replenishment.ts";
import { purchasePhoneData } from "./purchase-phone-data.ts";

const NONE = openingBacklogView.filters;

async function example(t: TestContext) {
  const data = await purchasePhoneData();
  const { h, buyer, reviewer, site, fixture } = data;
  t.after(() => h.close());
  const { purchasing } = h;
  assert.ok(purchasing);

  const target = await withActor(h.pool, h.admin, async (tx) => {
    await updateRecord(tx, "part_bin", fixture.placement.id, { reserved: 10 });
    await createRecord(tx, "work_order_part_reservation", {
      id: randomUUID(),
      site_id: site.id,
      work_order_id: fixture.job.id,
      part_bin_id: fixture.placement.id,
      requested: 22,
      reserved: 10,
    });
    return createRecord(tx, "part_stock_target", {
      site_id: site.id,
      part_id: fixture.part.id,
      storeroom_id: fixture.room.id,
      minimum: 5,
      maximum: 15,
    });
  });

  async function setWork(id: string, column: string, value: unknown) {
    const client = await h.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SET LOCAL session_replication_role = replica");
      await client.query(`UPDATE work_order SET ${column} = $2 WHERE id = $1`, [
        id,
        value,
      ]);
      await client.query("COMMIT");
    } finally {
      client.release();
    }
  }

  async function get(person: string, at = site.id) {
    const { token } = await h.signIn(person);
    const res = await h.app.request(shortagesPath(at), {
      headers: h.bearer(token),
    });
    return {
      status: res.status,
      cache: res.headers.get("cache-control"),
      body: (await res.json()) as unknown,
    };
  }

  async function read(person = buyer, at = site.id) {
    const { status, cache, body } = await get(person, at);
    assert.equal(status, 200, JSON.stringify(body));
    assert.equal(cache, "no-store");
    const { data: board } = parseShortageReading(body, at);
    return { board, view: shortageView(board), text: JSON.stringify(body) };
  }

  const tokens = new Map<string, string>();
  async function getLowStock(person: string, at = site.id) {
    const token = tokens.get(person) ?? (await h.signIn(person)).token;
    tokens.set(person, token);
    return h.app.request(monitorPath(at, "low_stock", NONE), {
      headers: h.bearer(token),
    });
  }

  async function lowStock(person: string, at = site.id) {
    const res = await getLowStock(person, at);
    const body: unknown = await res.json();
    assert.equal(res.status, 200, JSON.stringify(body));
    return parseMonitorAnswer("low_stock", body, { site: at, filters: NONE })
      .data.items;
  }

  async function dispatch() {
    assert.ok(purchasing);
    const submitted = await purchasing.submit(buyer, site.id, {
      part_bin_id: fixture.placement.id,
      part_vendor_id: fixture.first.id,
      units: 12,
      jobs: [{ work_order_id: fixture.job.id, units: 12 }],
    });
    assert.ok("request" in submitted, JSON.stringify(submitted));
    const { request } = submitted;
    const decided = await purchasing.decideRequest(
      reviewer,
      site.id,
      request.id,
      request.version,
      { decision: "approve", reason: null },
    );
    assert.ok("request" in decided, JSON.stringify(decided));
    const ordered = await purchasing.createOrder(
      buyer,
      site.id,
      request.id,
      decided.request.version,
    );
    assert.ok(
      "request" in ordered && ordered.request.order,
      JSON.stringify(ordered),
    );
    const { order } = ordered.request;
    const beforeDispatch = await read();
    assert.deepEqual(beforeDispatch.board.deliveries, []);
    const sent = await purchasing.dispatchFixture(
      buyer,
      site.id,
      request.id,
      order.version,
      true,
    );
    assert.ok("request" in sent, JSON.stringify(sent));
    return order;
  }

  return {
    ...data,
    purchasing,
    target,
    setWork,
    get,
    read,
    getLowStock,
    lowStock,
    dispatch,
  };
}

test("shows a shortage with its jobs and dated delivery beside today's kit, and leaves hidden jobs out", async (t) => {
  const e = await example(t);
  const { h, site, fixture } = e;

  const hidden = await withActor(h.pool, h.admin, async (tx) => {
    const place = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Example side line",
    });
    const job = await createRecord(tx, "work_order", {
      site_id: site.id,
      location_id: place.id,
      title: "Withheld example job",
      work_type: "corrective",
      urgency: "normal",
      priority: 3,
      target_from: "2028-02-28T12:00:00Z",
      finish_by: "2028-03-06T12:00:00Z",
    });
    const part = await createRecord(tx, "part", {
      organisation_id: site.organisation_id,
      site_id: site.id,
      name: "Withheld example gasket",
      stock_unit: "each",
    });
    const bin = await createRecord(tx, "storeroom_bin", {
      site_id: site.id,
      storeroom_id: fixture.room.id,
      name: "Withheld example rack",
    });
    const placement = await createRecord(tx, "part_bin", {
      site_id: site.id,
      storeroom_id: fixture.room.id,
      bin_id: bin.id,
      part_id: part.id,
    });
    for (const part_bin_id of [fixture.placement.id, placement.id])
      await createRecord(tx, "work_order_part_reservation", {
        id: randomUUID(),
        site_id: site.id,
        work_order_id: job.id,
        part_bin_id,
        requested: 3,
        reserved: 0,
      });
    return job.id;
  });
  assert.equal((await e.read()).view.affected_jobs, 2);
  await e.setWork(hidden, "deleted_at", new Date());

  const none = await e.read();
  assert.ok(!none.text.includes(hidden));
  assert.ok(!none.text.includes("Withheld example"));
  assert.equal(none.view.affected_jobs, 1);
  assert.equal(none.board.shortages.length, 1);
  assert.deepEqual(none.view.low_stock[0]?.delivery, { state: "none" });
  assert.deepEqual(none.board.kits, []);
  assert.partialDeepStrictEqual(none.board.shortages[0], {
    kind: "low_stock",
    part: { id: fixture.part.id, name: "Return Seal" },
    storeroom: { id: fixture.room.id, name: "Seal Store" },
    bins: ["Seal Rack"],
    on_hand: 10,
    available: 0,
    minimum: 5,
    jobs: [{ id: fixture.job.id, units: 12, scheduled_day: null }],
  });

  const today = siteToday(new Date(), "Europe/Berlin");
  const order = await e.dispatch();
  await e.setWork(fixture.job.id, "scheduled_day", today);
  const { board, view } = await e.read();
  assert.equal(board.today, today);
  assert.equal(view.low_stock[0]?.jobs_today, 1);
  assert.deepEqual(
    board.kits.map((kit) => [kit.work_order_id, kit.lines, kit.short]),
    [[fixture.job.id, 1, 1]],
  );
  assert.ok(order.terms?.expected_date);
  assert.deepEqual(view.low_stock[0]?.delivery, {
    state: "expected",
    on: order.terms.expected_date,
  });
  assert.partialDeepStrictEqual(view.low_stock[0]?.orders?.[0], {
    id: order.id,
    kind: "order",
    due: 12,
  });
});

test("says a delivery date is unknown, then moves the shortage into the kit once received", async (t) => {
  const e = await example(t);
  const { h, buyer, site, fixture } = e;
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "part_vendor", fixture.first.id, { lead_time_days: null }),
  );
  const order = await e.dispatch();
  const waiting = await e.read();
  assert.deepEqual(waiting.view.low_stock[0]?.delivery, { state: "unknown" });
  assert.deepEqual(
    waiting.view.receipts?.undated.map(({ id }) => id),
    [order.id],
  );

  const received = await e.purchasing.receiveOrder(
    buyer,
    site.id,
    order.id,
    randomUUID(),
    { packs: 1, looseUnits: 0, damagedUnits: 0 },
    12,
  );
  assert.ok("receipt" in received, JSON.stringify(received));
  await e.setWork(
    fixture.job.id,
    "scheduled_day",
    siteToday(new Date(), "Europe/Berlin"),
  );
  const { board, view } = await e.read();
  assert.deepEqual(board.deliveries, []);
  assert.equal(view.affected_jobs, 0);
  assert.deepEqual(
    board.kits.map(({ lines, short }) => [lines, short]),
    [[1, 0]],
  );
});

test("counts a planned part that has no bin yet as a stockout for its job", async (t) => {
  const e = await example(t);
  const { h, site, fixture } = e;
  const part = await withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "part", {
      organisation_id: site.organisation_id,
      site_id: site.id,
      name: "Unplaced example filter",
      stock_unit: "each",
    }),
  );
  await e.setWork(
    fixture.job.id,
    "pm_unplaced_parts",
    JSON.stringify([{ part_id: part.id, quantity: 2 }]),
  );
  const { view } = await e.read();
  assert.partialDeepStrictEqual(view.stockouts[0], {
    part: { id: part.id },
    storeroom: null,
    bins: [],
    on_hand: 0,
    minimum: null,
    jobs: [{ id: fixture.job.id, units: 2 }],
  });
  assert.equal(view.affected_jobs, 1);
});

test("shows stock below a minimum that has no maximum on both Home reads, without raising a stock alert", async (t) => {
  const e = await example(t);
  const { h, buyer, admin, reviewer, lead, outsider, site, other, fixture } = e;
  const change = (table: string, id: string, values: Record<string, unknown>) =>
    withActor(h.pool, h.admin, (tx) => updateRecord(tx, table, id, values));
  const made = await withActor(h.pool, h.admin, async (tx) => {
    const part = await createRecord(tx, "part", {
      organisation_id: site.organisation_id,
      site_id: site.id,
      name: "Minimum example belt",
      stock_unit: "each",
    });
    const room = await createRecord(tx, "storeroom", {
      site_id: site.id,
      name: "Belt Store",
    });
    const place = async (name: string) => {
      const bin = await createRecord(tx, "storeroom_bin", {
        site_id: site.id,
        storeroom_id: room.id,
        name,
      });
      const placement = await createRecord(tx, "part_bin", {
        site_id: site.id,
        storeroom_id: room.id,
        bin_id: bin.id,
        part_id: part.id,
      });
      return { bin: bin.id, placement: placement.id };
    };
    const target = await createRecord(tx, "part_stock_target", {
      site_id: site.id,
      part_id: part.id,
      storeroom_id: room.id,
      minimum: 3,
    });
    return {
      part: part.id,
      room: room.id,
      target: target.id,
      first: await place("Belt Rack A"),
      second: await place("Belt Rack B"),
    };
  });
  const { first, second } = made;
  const row = async () => {
    const { shortages } = (await e.read()).board;
    assert.deepEqual(
      (await e.lowStock(admin)).map((item) => [
        item.part,
        item.storeroom,
        item.available,
        item.minimum,
      ]),
      shortages
        .filter(({ available, minimum }) => available < (minimum ?? -Infinity))
        .map((item) => [
          item.part,
          item.storeroom,
          item.available,
          item.minimum,
        ]),
    );
    return shortages.find(({ part }) => part.id === made.part);
  };
  const stock = (
    placement: string,
    values: { on_hand: number; reserved?: number },
  ) => change("part_bin", placement, { reserved: 0, ...values });

  assert.partialDeepStrictEqual(await row(), {
    kind: "stockout",
    storeroom: { id: made.room, name: "Belt Store" },
    bins: ["Belt Rack A", "Belt Rack B"],
    on_hand: 0,
    available: 0,
    minimum: 3,
    jobs: [],
  });
  await sweepStockAlerts(h.appPool);
  const { rows: alerts } = await h.pool.query<{ part_id: string }>(
    `SELECT t.part_id FROM part_stock_alert a
     JOIN part_stock_target t ON t.id = a.target_id WHERE a.site_id = $1`,
    [site.id],
  );
  assert.deepEqual(alerts, [{ part_id: fixture.part.id }]);

  const items = await e.lowStock(admin);
  assert.deepEqual(
    items.map(({ target_id, maximum }) => [target_id, maximum]),
    [
      [made.target, null],
      [e.target.id, 15],
    ],
  );
  for (const person of [buyer, reviewer, lead])
    assert.deepEqual(await e.lowStock(person), items);
  assert.equal((await e.get(reviewer)).status, 403);
  assert.ok(!(await e.read(outsider, other.id)).text.includes(made.part));
  assert.deepEqual(await e.lowStock(outsider, other.id), []);
  assert.equal((await e.getLowStock(outsider)).status, 404);

  await change("part_stock_target", made.target, { minimum: null });
  assert.equal(await row(), undefined);
  await change("part_stock_target", made.target, { minimum: 3 });

  await stock(first.placement, { on_hand: 2 });
  await stock(second.placement, { on_hand: 1 });
  assert.equal(await row(), undefined);
  await stock(first.placement, { on_hand: 2, reserved: 1 });
  assert.partialDeepStrictEqual(await row(), {
    kind: "low_stock",
    on_hand: 3,
    available: 2,
  });
  await stock(first.placement, { on_hand: 2 });

  const alone = {
    kind: "low_stock",
    bins: ["Belt Rack A"],
    on_hand: 2,
    available: 2,
  };
  for (const [table, id] of [
    ["storeroom_bin", second.bin],
    ["part_bin", second.placement],
  ] as const) {
    await withActor(h.pool, h.admin, (tx) => removeRecord(tx, table, id));
    assert.partialDeepStrictEqual(await row(), alone, table);
    await withActor(h.pool, h.admin, (tx) => restoreRecord(tx, table, id));
    assert.equal(await row(), undefined, table);
  }

  await change("part_stock_target", made.target, { minimum: 0 });
  await stock(second.placement, { on_hand: 0 });
  await stock(first.placement, { on_hand: 0 });
  assert.equal(await row(), undefined);
  await stock(first.placement, { on_hand: -1 });
  assert.partialDeepStrictEqual(await row(), {
    kind: "stockout",
    on_hand: -1,
    available: -1,
    minimum: 0,
  });

  await withActor(h.pool, h.admin, (tx) =>
    removeRecord(tx, "storeroom", made.room),
  );
  assert.equal(await row(), undefined);

  await change("part_stock_target", e.target.id, { minimum: null });
  assert.deepEqual(await e.lowStock(admin), []);
  assert.deepEqual(
    (await e.read()).board.shortages.map(({ kind }) => kind),
    ["job_short"],
  );
});

test("leaves damaged units out of stock measured against a minimum alone", async (t) => {
  const e = await example(t);
  const { h, buyer, site, fixture } = e;
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "part_stock_target", e.target.id, { maximum: null }),
  );
  const order = await e.dispatch();
  const received = await e.purchasing.receiveOrder(
    buyer,
    site.id,
    order.id,
    randomUUID(),
    { packs: 1, looseUnits: 0, damagedUnits: 2 },
    12,
  );
  assert.ok("receipt" in received, JSON.stringify(received));
  const { view } = await e.read();
  assert.partialDeepStrictEqual(view.low_stock[0], {
    part: { id: fixture.part.id },
    on_hand: 20,
    available: 0,
    minimum: 5,
    jobs: [{ id: fixture.job.id, units: 2 }],
    orders: [{ id: order.id, due: 2 }],
  });
});

test("checks the role and site on every read,and withholds purchases it may not show", async (t) => {
  const e = await example(t);
  const { h, buyer, reviewer, lead, outsider, site, other } = e;
  for (const person of [reviewer, lead])
    assert.deepEqual(
      [(await e.get(person)).status, (await e.get(person)).body],
      [403, { error: "role_refused" }],
    );
  assert.equal((await e.get(outsider)).status, 404);

  const elsewhere = await e.read(outsider, other.id);
  assert.deepEqual(
    { ...elsewhere.board, today: "" },
    { today: "", shortages: [], kits: [], deliveries: null },
  );
  assert.equal(elsewhere.view.empty, false);

  await e.read();
  const { rows } = await h.pool.query<{ id: string }>(
    "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
    [site.id, buyer],
  );
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "site_member", rows[0]?.id ?? "", { roles: ["Viewer"] }),
  );
  assert.equal((await e.get(buyer)).status, 403);
});
