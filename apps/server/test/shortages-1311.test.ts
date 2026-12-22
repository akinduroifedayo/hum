import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { type TestContext, test } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  parseShortageReading,
  shortagesPath,
  shortageView,
  siteToday,
} from "@hum/session";
import { purchasePhoneData } from "./purchase-phone-data.ts";

async function example(t: TestContext) {
  const data = await purchasePhoneData();
  const { h, buyer, reviewer, site, fixture } = data;
  t.after(() => h.close());
  const { purchasing } = h;
  assert.ok(purchasing);

  await withActor(h.pool, h.admin, async (tx) => {
    await updateRecord(tx, "part_bin", fixture.placement.id, { reserved: 10 });
    await createRecord(tx, "work_order_part_reservation", {
      id: randomUUID(),
      site_id: site.id,
      work_order_id: fixture.job.id,
      part_bin_id: fixture.placement.id,
      requested: 22,
      reserved: 10,
    });
    await createRecord(tx, "part_stock_target", {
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

  return { ...data, purchasing, setWork, get, read, dispatch };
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

test("checks the role and site on every read, and withholds purchases it may not show", async (t) => {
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
