import assert from "node:assert/strict";
import { test } from "node:test";
import { purchasePhoneData } from "./purchase-phone-data.ts";

const buyerName = "Example Purchasing Buyer";

test("an order's detail carries who dispatched it and when, only once dispatched", async (t) => {
  const { h, buyer, reviewer, site, fixture } = await purchasePhoneData();
  t.after(() => h.close());
  const purchasing = h.purchasing;
  assert.ok(purchasing);
  const submitted = await purchasing.submit(buyer, site.id, {
    part_bin_id: fixture.placement.id,
    part_vendor_id: fixture.first.id,
    units: 12,
    jobs: [{ work_order_id: fixture.job.id, units: 12 }],
  });
  assert.ok("request" in submitted, JSON.stringify(submitted));
  const decision = await purchasing.decideRequest(
    reviewer,
    site.id,
    submitted.request.id,
    submitted.request.version,
    { decision: "approve", reason: null },
  );
  assert.ok("request" in decision, JSON.stringify(decision));
  const ordered = await purchasing.createOrder(
    buyer,
    site.id,
    submitted.request.id,
    decision.request.version,
  );
  assert.ok(
    "request" in ordered && ordered.request.order,
    JSON.stringify(ordered),
  );
  const order = ordered.request.order;
  const before = await purchasing.orderDetail(buyer, site.id, order.id);
  assert.ok("order" in before, JSON.stringify(before));
  assert.equal("dispatch" in before.order, false);

  const dispatched = await purchasing.dispatchFixture(
    buyer,
    site.id,
    submitted.request.id,
    order.version,
    true,
  );
  assert.ok("request" in dispatched, JSON.stringify(dispatched));
  const after = await purchasing.orderDetail(buyer, site.id, order.id);
  assert.ok("order" in after, JSON.stringify(after));
  const audit = (
    await h.pool.query<{ created_at: Date; actor_role: string | null }>(
      `SELECT created_at, actor_role FROM audit_entry
       WHERE table_name = 'purchase_order' AND record_id = $1
         AND after_value->>'status' = 'dispatched'`,
      [order.id],
    )
  ).rows;
  assert.equal(audit.length, 1);
  const expected = {
    at: audit[0]?.created_at.toISOString(),
    actor_name: buyerName,
    actor_role: audit[0]?.actor_role ?? null,
  };
  assert.deepEqual(after.order.dispatch, expected);
  assert.deepEqual(after.request.order?.dispatch, expected);
  assert.deepEqual(dispatched.request.order?.dispatch, expected);
  const byRequest = await purchasing.detail(
    buyer,
    site.id,
    submitted.request.id,
  );
  assert.ok("request" in byRequest, JSON.stringify(byRequest));
  assert.deepEqual(byRequest.request.order?.dispatch, expected);
  assert.ok(after.order.dispatch?.actor_role);
});

test("a combined order's detail carries who dispatched it and when, only once dispatched", async (t) => {
  const { h, buyer, reviewer, site, fixture } = await purchasePhoneData();
  t.after(() => h.close());
  const service = h.purchasing;
  assert.ok(service);
  const lines = [];
  for (const units of [12, 12]) {
    const input = {
      part_bin_id: fixture.placement.id,
      part_vendor_id: fixture.first.id,
      units,
      jobs: [{ work_order_id: fixture.job.id, units }],
    };
    const submitted = await service.submit(buyer, site.id, input);
    assert.ok("request" in submitted, JSON.stringify(submitted));
    const approved = await service.decideRequest(
      reviewer,
      site.id,
      submitted.request.id,
      submitted.request.version,
      { decision: "approve", reason: null },
    );
    assert.ok("request" in approved, JSON.stringify(approved));
    lines.push({
      ...input,
      request_id: approved.request.id,
      version: approved.request.version,
    });
  }
  const created = await service.createAllocatedOrders(buyer, site.id, [lines]);
  assert.ok("orders" in created, JSON.stringify(created));
  const order = created.orders[0];
  assert.ok(order);
  if (order.status === "pending") {
    const approved = await service.decideAllocatedOrder(
      reviewer,
      site.id,
      order.id,
      order.version,
      { decision: "approve", reason: null },
    );
    assert.ok("order" in approved, JSON.stringify(approved));
    order.version = approved.order.version;
  }
  const before = await service.allocatedOrderDetail(buyer, site.id, order.id);
  assert.ok("lines" in before, JSON.stringify(before));
  assert.equal("dispatch" in before, false);

  const dispatched = await service.dispatchAllocatedFixture(
    buyer,
    site.id,
    order.id,
    order.version,
  );
  assert.ok("order" in dispatched, JSON.stringify(dispatched));
  const after = await service.allocatedOrderDetail(buyer, site.id, order.id);
  assert.ok("lines" in after, JSON.stringify(after));
  const audit = (
    await h.pool.query<{ created_at: Date; actor_role: string | null }>(
      `SELECT created_at, actor_role FROM audit_entry
       WHERE table_name = 'purchase_allocated_order' AND record_id = $1
         AND after_value->>'status' = 'dispatched'`,
      [order.id],
    )
  ).rows;
  assert.equal(audit.length, 1);
  assert.deepEqual(after.dispatch, {
    at: audit[0]?.created_at.toISOString(),
    actor_name: buyerName,
    actor_role: audit[0]?.actor_role ?? null,
  });
  assert.ok(after.dispatch?.actor_role);
});
