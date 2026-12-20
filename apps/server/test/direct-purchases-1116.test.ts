import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  createRecord,
  type RecordFields,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type AllocationInputLine,
  type PurchaseServiceDate,
  parseWorkOrderDetail,
  purchaseServiceDatePath,
  workOrderOf,
} from "@hum/session";
import { createLabourService } from "../src/labour.ts";
import { purchasePhoneData } from "./purchase-phone-data.ts";

test("one mixed order keeps direct purchases out of stock and derives readiness from receipts and service booking", async (t) => {
  const { h, buyer, reviewer, lead, outsider, site, other, fixture } =
    await purchasePhoneData();
  t.after(() => h.close());
  const purchasing = h.purchasing;
  assert.ok(purchasing);
  const { asset, workOrder } = await withActor(h.pool, h.admin, async (tx) => {
    await updateRecord(tx, "part_vendor", fixture.first.id, {
      pack_size: 1,
      whole_pack_only: false,
      last_price: "5.00",
    });
    const work = await tx.client.query<{ location_id: string }>(
      "SELECT location_id FROM work_order WHERE id = $1",
      [fixture.job.id],
    );
    const made = await createRecord(tx, "asset", {
      site_id: site.id,
      location_id: work.rows[0]?.location_id,
      name: "Sample direct-purchase asset",
    });
    const workOrder = await createRecord<
      RecordFields & { code: string; title: string }
    >(tx, "work_order", {
      site_id: site.id,
      asset_id: made.id,
      location_id: work.rows[0]?.location_id,
      title: "Replace sample pump seal",
      work_type: "corrective",
      urgency: "normal",
      priority: 3,
      target_from: "2028-02-28T12:00:00Z",
      finish_by: "2028-03-06T12:00:00Z",
    });
    await updateRecord(tx, "work_order", workOrder.id, {
      lead_id: lead,
      parts_kit_marked_ready: true,
    });
    return { asset: made, workOrder };
  });
  const choice = { part_vendor_id: fixture.first.id };
  const job = { work_order_id: workOrder.id };
  const direct = (line_kind: "item" | "service", units: number) => ({
    ...choice,
    part_bin_id: null,
    destination: { ...job, line_kind, part_id: fixture.part.id },
    units,
    jobs: [],
  });
  const stock = {
    ...choice,
    part_bin_id: fixture.placement.id,
    units: 6,
    jobs: [{ ...job, units: 6 }],
  };
  const readReady = async () =>
    (
      await h.pool.query<{
        parts_direct_purchase_required: boolean;
        parts_kitted_stock_met: boolean | null;
        purchase_services_booked: boolean | null;
      }>(
        `SELECT parts_direct_purchase_required, parts_kitted_stock_met, purchase_services_booked
     FROM work_order WHERE id = $1`,
        [workOrder.id],
      )
    ).rows[0];
  const readStock = async () =>
    (
      await h.pool.query<{ on_hand: string; on_order: string }>(
        "SELECT on_hand, on_order FROM part_bin WHERE id = $1",
        [fixture.placement.id],
      )
    ).rows[0];
  const startStock = await readStock();
  assert.ok(startStock);
  assert.deepEqual(
    await purchasing.submit(outsider, site.id, direct("item", 2)),
    { error: "not_found" },
  );
  assert.deepEqual(
    await purchasing.submit(buyer, other.id, direct("item", 2)),
    { error: "not_found" },
  );
  const selected: AllocationInputLine[] = [];
  for (const input of [stock, direct("item", 2), direct("service", 1)]) {
    const sent = await purchasing.submit(buyer, site.id, input);
    assert.ok("request" in sent, JSON.stringify(sent));
    assert.deepEqual(sent.request.jobs, [
      {
        ...job,
        units: input.units,
        code: workOrder.code,
        title: workOrder.title,
      },
    ]);
    const reviewed = await purchasing.decideRequest(
      reviewer,
      site.id,
      sent.request.id,
      sent.request.version,
      {
        decision: "approve",
        reason: null,
      },
    );
    assert.ok("request" in reviewed, JSON.stringify(reviewed));
    assert.equal(reviewed.request.part_bin_id, input.part_bin_id);
    selected.push({
      request_id: reviewed.request.id,
      version: reviewed.request.version,
      ...choice,
      units: input.units,
      jobs: [{ ...job, units: input.units }],
    });
  }
  assert.deepEqual(await readReady(), {
    parts_direct_purchase_required: true,
    parts_kitted_stock_met: false,
    purchase_services_booked: false,
  });
  const combined = await purchasing.createAllocatedOrders(buyer, site.id, [
    selected,
  ]);
  assert.ok(
    "orders" in combined && combined.orders[0],
    JSON.stringify(combined),
  );
  const original = combined.orders[0];
  const detail = await purchasing.allocatedOrderDetail(
    buyer,
    site.id,
    original.id,
  );
  assert.ok("lines" in detail, JSON.stringify(detail));
  const stockLine = detail.lines.find(
    (row) => row.request_id === selected[0]?.request_id,
  );
  const itemLine = detail.lines.find(
    (row) => row.destination?.line_kind === "item",
  );
  const serviceLine = detail.lines.find(
    (row) => row.destination?.line_kind === "service",
  );
  assert.ok(stockLine && itemLine && serviceLine);
  const code = (
    await h.pool.query<{ code: string }>(
      "SELECT code FROM work_order WHERE id = $1",
      [workOrder.id],
    )
  ).rows[0]?.code;
  assert.match(code ?? "", /^WO-/);
  for (const line of [itemLine, serviceLine]) {
    assert.equal(line.destination?.work_order_code, code);
    assert.equal(line.destination?.work_order_title, workOrder.title);
    assert.equal(line.destination?.work_order_id, workOrder.id);
  }
  assert.deepEqual(
    await purchasing.saveServiceDate(
      lead,
      site.id,
      original.id,
      serviceLine.id,
      {
        vendor_date: "2028-03-05",
        version: 0,
      },
    ),
    { error: "not_found" },
  );
  assert.deepEqual(
    await purchasing.saveServiceDate(
      reviewer,
      site.id,
      original.id,
      serviceLine.id,
      {
        vendor_date: "2028-03-05",
        version: 0,
      },
    ),
    { error: "role_refused" },
  );
  const buyerSession = await h.signIn(buyer);
  const leadSession = await h.signIn(lead);
  const book = (vendor_date: string | null, version: number) =>
    h.app.request(
      purchaseServiceDatePath(site.id, original.id, serviceLine.id),
      {
        method: "PUT",
        headers: {
          ...h.bearer(buyerSession.token),
          "content-type": "application/json",
        },
        body: JSON.stringify({ vendor_date, version }),
      },
    );
  const booking = await book("2028-03-05", 0);
  assert.equal(booking.status, 200);
  const booked = (
    (await booking.json()) as { service_date: PurchaseServiceDate }
  ).service_date;
  assert.equal(booked.vendor_date, "2028-03-05");
  const readiness = async (token: string) => {
    const reply = await h.app.request(`/api/work-orders/${workOrder.id}`, {
      headers: h.bearer(token),
    });
    assert.equal(reply.status, 200);
    const detail = parseWorkOrderDetail(await reply.json());
    assert.ok(detail);
    return detail;
  };
  const prepared = await readiness(buyerSession.token);
  assert.deepEqual(prepared.service_bookings, [
    {
      key: 0,
      order_id: original.id,
      order_code: original.code,
      allocated: true,
      dispatched: false,
      dated: true,
    },
  ]);
  assert.deepEqual((await readiness(leadSession.token)).service_bookings, [
    {
      key: 0,
      order_id: null,
      allocated: false,
      dispatched: false,
      dated: true,
    },
  ]);
  assert.equal((await readReady())?.purchase_services_booked, false);
  if (original.status === "pending") {
    const approved = await purchasing.decideAllocatedOrder(
      reviewer,
      site.id,
      original.id,
      original.version,
      {
        decision: "approve",
        reason: null,
      },
    );
    assert.ok("order" in approved);
    original.version = approved.order.version;
  }
  const sent = await purchasing.dispatchAllocatedFixture(
    buyer,
    site.id,
    original.id,
    original.version,
  );
  assert.ok("order" in sent, JSON.stringify(sent));
  assert.equal((await readReady())?.purchase_services_booked, true);
  const phone = await h.device(lead, "direct-purchases-lead");
  const synced = async () => {
    await phone.engine.pull();
    const data = phone.store.record("work_order", workOrder.id);
    const order = workOrderOf(data?.data);
    assert.ok(order);
    return order;
  };
  assert.equal(
    (await synced()).readiness.find(
      (row) => row.check === "tools_or_contractor_booked",
    )?.met,
    true,
  );

  assert.equal(
    Number((await readStock())?.on_order) - Number(startStock.on_order),
    6,
  );
  const removed = await book(null, booked.version);
  assert.equal(removed.status, 200);
  const change = (
    (await removed.json()) as { service_date: PurchaseServiceDate }
  ).service_date;
  assert.equal(change.vendor_date, null);
  assert.deepEqual(
    change.activity.map(
      (event: { vendor_date: string | null }) => event.vendor_date,
    ),
    [null, "2028-03-05"],
  );
  assert.equal((await book(null, booked.version)).status, 200);
  assert.deepEqual((await readiness(buyerSession.token)).service_bookings, [
    {
      key: 0,
      order_id: original.id,
      order_code: original.code,
      allocated: true,
      dispatched: true,
      dated: false,
    },
  ]);
  assert.equal((await readReady())?.purchase_services_booked, false);
  assert.equal(
    (await synced()).readiness.find(
      (row) => row.check === "tools_or_contractor_booked",
    )?.met,
    false,
  );
  assert.equal(
    (await synced()).readiness.find((row) => row.check === "parts_kitted")?.met,
    false,
  );
  const get = () =>
    purchasing.allocatedOrderDetail(buyer, site.id, original.id);
  const delivery = (units: number) => ({
    packs: units,
    looseUnits: 0,
    damagedUnits: 0,
  });
  const mixed = [
    {
      allocation: stockLine.id,
      operation: randomUUID(),
      delivery: delivery(6),
      due: 6,
    },
    {
      allocation: itemLine.id,
      operation: randomUUID(),
      delivery: delivery(1),
      due: 2,
    },
  ];
  const partial = await purchasing.receiveAllocatedOrder(
    buyer,
    site.id,
    original.id,
    mixed,
  );
  assert.ok("receipts" in partial, JSON.stringify(partial));
  const replay = await purchasing.receiveAllocatedOrder(
    buyer,
    site.id,
    original.id,
    mixed,
  );
  assert.deepEqual(replay, partial);
  const after = await get();
  assert.ok("lines" in after, JSON.stringify(after));
  assert.equal(
    after.lines.find((row) => row.id === itemLine.id)?.destination
      ?.work_order_code,
    code,
  );
  assert.equal(
    after.lines.find((row) => row.id === itemLine.id)?.receiving?.due,
    1,
  );
  assert.equal((await readReady())?.parts_kitted_stock_met, false);
  const acceptedStock = await readStock();
  assert.equal(Number(acceptedStock?.on_hand) - Number(startStock.on_hand), 6);
  assert.equal(acceptedStock?.on_order, startStock.on_order);
  const stockCost = async () =>
    (
      await h.pool.query(
        "SELECT on_hand, stock_value, average_cost FROM part_site_cost WHERE site_id = $1 AND part_id = $2",
        [site.id, fixture.part.id],
      )
    ).rows;
  const stockBeforeDirect = await stockCost();
  const finalItem = await purchasing.receiveAllocatedLine(
    buyer,
    site.id,
    original.id,
    itemLine.id,
    randomUUID(),
    delivery(1),
    1,
  );
  assert.ok("receipt" in finalItem, JSON.stringify(finalItem));
  assert.deepEqual(await readStock(), acceptedStock);
  assert.equal((await readReady())?.parts_kitted_stock_met, true);
  assert.equal((await readReady())?.purchase_services_booked, false);
  const labour = createLabourService({ pool: h.appPool });
  const whileUnbooked = await labour.cost(reviewer, workOrder.id);
  assert.ok("services" in whileUnbooked);
  assert.deepEqual(whileUnbooked.services, { amount: "0.00", lines: 0 });
  const serviceOp = randomUUID();
  const serviceReceipt = await purchasing.receiveAllocatedLine(
    buyer,
    site.id,
    original.id,
    serviceLine.id,
    serviceOp,
    delivery(1),
    1,
  );
  assert.ok("receipt" in serviceReceipt, JSON.stringify(serviceReceipt));
  assert.deepEqual(
    await purchasing.receiveAllocatedLine(
      buyer,
      site.id,
      original.id,
      serviceLine.id,
      serviceOp,
      delivery(1),
      1,
    ),
    serviceReceipt,
  );
  assert.deepEqual(await readStock(), acceptedStock);
  assert.deepEqual(await stockCost(), stockBeforeDirect);

  const cost = await labour.cost(reviewer, workOrder.id);
  assert.ok("services" in cost);
  assert.deepEqual(cost.parts, { amount: "10.00", lines: 2 });
  assert.deepEqual(cost.services, { amount: "5.00", lines: 1 });
  assert.equal(cost.total, "15.00");
  assert.equal(cost.purchase_lines?.length, 3);
  assert.ok(
    cost.purchase_lines?.every(
      (line) => line.order_id === original.id && line.allocated,
    ),
  );
  assert.deepEqual(await labour.cost(outsider, workOrder.id), {
    error: "not_found",
  });
  const period = { from: "2020-01-01", to: "2030-12-31" };
  const rollup = await labour.assetCost(reviewer, asset.id, period);
  assert.ok("services" in rollup, JSON.stringify(rollup));
  assert.deepEqual(rollup.services, cost.services);
  assert.equal(rollup.total, "15.00");
  const ledger = await labour.assetCostLines(reviewer, asset.id, period, {
    scope: null,
    kind: "services",
    cursor: null,
  });
  assert.ok("groups" in ledger, JSON.stringify(ledger));
  const serviceGroup = ledger.groups[0];
  assert.equal(serviceGroup?.kind, "services");
  assert.equal(serviceGroup?.amount, "5.00");
});
