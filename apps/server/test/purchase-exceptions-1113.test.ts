import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import { parsePurchaseOrder, purchaseOrderPath } from "@hum/session";
import { dispatchEvents } from "../src/notifications.ts";
import { purchasePhoneData } from "./purchase-phone-data.ts";

const termsTotal = (
  terms:
    | {
        stock_units: number;
        packs: number | null;
        total_minor: string;
        total_cost: string;
      }
    | undefined,
) =>
  terms && {
    units: terms.stock_units,
    packs: terms.packs,
    minor: terms.total_minor,
    cost: terms.total_cost,
  };

test("closing a damaged balance preserves the remaining shortage, cost and sibling incoming stock", async (t) => {
  const { h, buyer, reviewer, site, other, lead, fixture } =
    await purchasePhoneData();
  t.after(() => h.close());
  const purchasing = h.purchasing;
  assert.ok(purchasing);

  await withActor(h.pool, h.admin, async (tx) => {
    await updateRecord(tx, "part_bin", fixture.placement.id, { reserved: 0 });
    await createRecord(tx, "work_order_part_reservation", {
      id: randomUUID(),
      site_id: site.id,
      work_order_id: fixture.job.id,
      part_bin_id: fixture.placement.id,
      requested: 22,
      reserved: 10,
    });
  });
  const submitted = await purchasing.submit(buyer, site.id, {
    part_bin_id: fixture.placement.id,
    part_vendor_id: fixture.first.id,
    units: 12,
    jobs: [{ work_order_id: fixture.job.id, units: 12 }],
  });
  assert.ok("request" in submitted, JSON.stringify(submitted));
  const { request } = submitted;
  const decision = await purchasing.decideRequest(
    reviewer,
    site.id,
    request.id,
    request.version,
    { decision: "approve", reason: null },
  );
  assert.ok("request" in decision, JSON.stringify(decision));
  const ordered = await purchasing.createOrder(
    buyer,
    site.id,
    request.id,
    decision.request.version,
  );
  assert.ok(
    "request" in ordered && ordered.request.order,
    JSON.stringify(ordered),
  );
  const order = ordered.request.order;
  const dispatched = await purchasing.dispatchFixture(
    buyer,
    site.id,
    request.id,
    order.version,
    true,
  );
  assert.ok("request" in dispatched, JSON.stringify(dispatched));
  const received = await purchasing.receiveOrder(
    buyer,
    site.id,
    order.id,
    randomUUID(),
    { packs: 1, looseUnits: 0, damagedUnits: 2 },
    12,
  );
  assert.ok("receipt" in received, JSON.stringify(received));
  const operation = randomUUID();
  const [buyerSession, reviewerSession, leadSession] = await Promise.all(
    [buyer, reviewer, lead].map((person) => h.signIn(person)),
  );
  assert.ok(buyerSession && reviewerSession && leadSession);
  const close = (
    session = buyerSession,
    due = 2,
    reason = "Supplier confirms this balance is unavailable",
    siteId = site.id,
  ) =>
    h.app.request(`${purchaseOrderPath(siteId, order.id)}/balance-closure`, {
      method: "POST",
      headers: {
        ...h.bearer(session.token),
        "content-type": "application/json",
      },
      body: JSON.stringify({
        operation_id: operation,
        due_before: due,
        reason,
      }),
    });
  assert.equal((await close(reviewerSession)).status, 403);
  assert.equal(
    (await close(buyerSession, 2, "Unavailable", other.id)).status,
    404,
  );
  assert.equal((await close(buyerSession, 2, " ")).status, 400);
  assert.equal((await close(buyerSession, 1)).status, 409);

  const stock = async () =>
    (
      await h.pool.query(
        `SELECT b.on_hand, b.on_order, c.stock_value, r.shortage
       FROM part_bin b JOIN part_site_cost c ON c.part_id = b.part_id AND c.site_id = b.site_id
       JOIN work_order_part_reservation r ON r.part_bin_id = b.id
       WHERE b.id = $1 AND r.work_order_id = $2`,
        [fixture.placement.id, fixture.job.id],
      )
    ).rows[0];
  const before = await stock();
  assert.deepEqual(before, {
    on_hand: "20.000",
    on_order: "6.000",
    stock_value: "50.0000",
    shortage: "2.000",
  });
  const countNotices = async () => {
    await dispatchEvents(h.appPool);
    const feed = await h.app.request("/api/notifications", {
      headers: h.bearer(leadSession.token),
    });
    assert.equal(feed.status, 200);
    const { notifications } = (await feed.json()) as {
      notifications: {
        kind: string;
        record_id: string;
        update_count: number;
      }[];
    };
    return notifications
      .filter(
        ({ kind, record_id }) =>
          kind === "purchase_plan_changed" && record_id === fixture.job.id,
      )
      .reduce((sum, row) => sum + row.update_count, 0);
  };
  const preflight = await h.app.request(purchaseOrderPath(site.id, order.id), {
    headers: h.bearer(buyerSession.token),
  });
  const beforeClosure = parsePurchaseOrder(
    await preflight.json(),
    site.id,
    order.id,
  );
  assert.equal(
    beforeClosure.receiving?.close_jobs?.[0]?.lead,
    "Example Job Lead",
  );
  assert.match(beforeClosure.receiving?.close_jobs?.[0]?.code ?? "", /^WO-/);
  const previousNotices = await countNotices();
  const responses = await Promise.all([close(), close()]);
  for (const response of responses)
    assert.equal(response.status, 200, await response.clone().text());
  assert.equal((await close(buyerSession, 2, "Different reason")).status, 409);
  assert.deepEqual(await stock(), { ...before, on_order: "4.000" });
  assert.equal(await countNotices(), previousNotices + 1);
  assert.equal(await countNotices(), previousNotices + 1);

  const read = await h.app.request(purchaseOrderPath(site.id, order.id), {
    headers: h.bearer(buyerSession.token),
  });
  assert.equal(read.status, 200);
  const { receiving } = parsePurchaseOrder(
    await read.json(),
    site.id,
    order.id,
  );
  assert.equal(receiving?.due, 0);
  assert.equal(receiving?.can_close, false);
  assert.equal(receiving?.closure?.operation_id, operation);
  assert.equal(receiving?.closure?.units, 2);
  assert.equal(receiving?.history.length, 1);
  assert.equal(receiving?.history[0]?.damaged, 2);
  assert.deepEqual(
    await purchasing.receiveOrder(
      buyer,
      site.id,
      order.id,
      randomUUID(),
      { packs: 1, looseUnits: 0, damagedUnits: 0 },
      2,
    ),
    { error: "version_changed" },
  );
  assert.deepEqual(await purchasing.receivableOrders(buyer, site.id, ""), {
    orders: [],
  });
});

test("a held supplier return has its own trace and never posts stock or cost", async (t) => {
  const { h, buyer, reviewer, fixture, site } = await purchasePhoneData();
  t.after(() => h.close());
  const purchasing = h.purchasing;
  assert.ok(purchasing);
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "part_vendor", fixture.first.id, {
      whole_pack_only: false,
    }),
  );
  const submitted = await purchasing.submit(buyer, site.id, {
    part_bin_id: fixture.placement.id,
    part_vendor_id: fixture.first.id,
    units: 12,
    jobs: [{ work_order_id: fixture.job.id, units: 12 }],
  });
  assert.ok("request" in submitted, JSON.stringify(submitted));
  const { request } = submitted;
  const accepted = await purchasing.decideRequest(
    reviewer,
    site.id,
    request.id,
    request.version,
    { decision: "approve", reason: null },
  );
  assert.ok("request" in accepted, JSON.stringify(accepted));
  const ordered = await purchasing.createOrder(
    buyer,
    site.id,
    request.id,
    accepted.request.version,
  );
  assert.ok(
    "request" in ordered && ordered.request.order,
    JSON.stringify(ordered),
  );
  const order = ordered.request.order;
  const dispatched = await purchasing.dispatchFixture(
    buyer,
    site.id,
    request.id,
    order.version,
    true,
  );
  assert.ok("request" in dispatched, JSON.stringify(dispatched));
  const received = await purchasing.receiveOrder(
    buyer,
    site.id,
    order.id,
    randomUUID(),
    { packs: 1, looseUnits: 2, damagedUnits: 0 },
    12,
  );
  assert.ok("receipt" in received, JSON.stringify(received));
  const operation = randomUUID();
  const session = await h.signIn(buyer);
  const endpoint = `${purchaseOrderPath(site.id, order.id)}/receipts/${received.receipt.id}/supplier-return`;
  const submit = (id: string, units: number) =>
    h.app.request(endpoint, {
      method: "POST",
      headers: {
        ...h.bearer(session.token),
        "content-type": "application/json",
      },
      body: JSON.stringify({ operation_id: id, held_before: units }),
    });
  const snapshot = async () =>
    (
      await h.pool.query(
        `SELECT b.on_hand, b.on_order, c.stock_value FROM part_bin b
       JOIN part_site_cost c ON c.site_id = b.site_id AND c.part_id = b.part_id
       WHERE b.id = $1`,
        [fixture.placement.id],
      )
    ).rows[0];
  const before = await snapshot();
  assert.equal((await submit(operation, 1)).status, 409);
  const replies = await Promise.all([
    submit(operation, 2),
    submit(operation, 2),
  ]);
  for (const response of replies)
    assert.equal(response.status, 200, await response.clone().text());
  assert.equal((await submit(randomUUID(), 2)).status, 409);
  assert.deepEqual(await snapshot(), before);
  const response = await h.app.request(purchaseOrderPath(site.id, order.id), {
    headers: h.bearer(session.token),
  });
  const { receiving } = parsePurchaseOrder(
    await response.json(),
    site.id,
    order.id,
  );
  assert.equal(receiving?.due, 0);
  assert.equal(receiving?.can_return, false);
  assert.equal(receiving?.history.length, 1);
  const entry = receiving?.history[0];
  assert.equal(entry?.accepted, 12);
  assert.equal(entry?.held, 2);
  assert.equal(entry?.supplier_return?.operation_id, operation);
  assert.equal(entry?.supplier_return?.units, 2);
});

test("approved held units post once and keep the original physical delivery count", async (t) => {
  const { h, buyer, reviewer, fixture, site } = await purchasePhoneData();
  t.after(() => h.close());
  const purchasing = h.purchasing;
  assert.ok(purchasing);
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "part_vendor", fixture.first.id, {
      whole_pack_only: false,
    }),
  );
  const submitted = await purchasing.submit(buyer, site.id, {
    part_bin_id: fixture.placement.id,
    part_vendor_id: fixture.first.id,
    units: 12,
    jobs: [{ work_order_id: fixture.job.id, units: 12 }],
  });
  assert.ok("request" in submitted, JSON.stringify(submitted));
  const { request } = submitted;
  const accepted = await purchasing.decideRequest(
    reviewer,
    site.id,
    request.id,
    request.version,
    { decision: "approve", reason: null },
  );
  assert.ok("request" in accepted, JSON.stringify(accepted));
  const ordered = await purchasing.createOrder(
    buyer,
    site.id,
    request.id,
    accepted.request.version,
  );
  assert.ok(
    "request" in ordered && ordered.request.order,
    JSON.stringify(ordered),
  );
  const order = ordered.request.order;
  const dispatched = await purchasing.dispatchFixture(
    buyer,
    site.id,
    request.id,
    order.version,
    true,
  );
  assert.ok("request" in dispatched, JSON.stringify(dispatched));
  const received = await purchasing.receiveOrder(
    buyer,
    site.id,
    order.id,
    randomUUID(),
    { packs: 1, looseUnits: 2, damagedUnits: 0 },
    12,
  );
  assert.ok("receipt" in received, JSON.stringify(received));
  const preview = await purchasing.heldAmendment(
    buyer,
    site.id,
    order.id,
    null,
    received.receipt.id,
    { action: "preview" },
  );
  assert.ok("preview" in preview && preview.preview, JSON.stringify(preview));
  assert.deepEqual(preview.preview, {
    units: 2,
    currency: "EUR",
    current_order_total_minor: "6000",
    order_total_minor: "7000",
    request_total_minor: "7000",
  });
  const proposed = await purchasing.heldAmendment(
    buyer,
    site.id,
    order.id,
    null,
    received.receipt.id,
    {
      action: "propose",
      operation: randomUUID(),
      orderTotal: "7000",
      requestTotal: "7000",
    },
  );
  assert.ok(
    "amendment" in proposed && proposed.amendment,
    JSON.stringify(proposed),
  );
  const attempt = (version: number, operation = randomUUID()) =>
    purchasing.heldAmendment(
      buyer,
      site.id,
      order.id,
      null,
      received.receipt.id,
      { action: "accept", version, operation },
    );
  assert.deepEqual(await attempt(proposed.amendment.version), {
    error: "invalid_state",
  });
  const decision = {
    action: "decide",
    version: proposed.amendment.version,
    decision: { decision: "approve", reason: null },
  } as const;
  assert.deepEqual(
    await purchasing.heldAmendment(
      buyer,
      site.id,
      order.id,
      null,
      received.receipt.id,
      decision,
    ),
    { error: "role_refused" },
  );
  const approved = await purchasing.heldAmendment(
    reviewer,
    site.id,
    order.id,
    null,
    received.receipt.id,
    decision,
  );
  assert.ok(
    "amendment" in approved && approved.amendment,
    JSON.stringify(approved),
  );
  const readOrder = async () => {
    const detail = await purchasing.orderDetail(buyer, site.id, order.id);
    assert.ok("order" in detail, JSON.stringify(detail));
    const queue = await purchasing.list(buyer, site.id, null);
    assert.ok("requests" in queue, JSON.stringify(queue));
    return {
      order: termsTotal(detail.order.terms),
      view: termsTotal(detail.request.order?.terms),
      queue: termsTotal(
        queue.requests.find(({ id }) => id === request.id)?.order?.terms,
      ),
      due: detail.order.receiving?.due,
      request: detail.request.terms?.stock_units,
      history: detail.request.history.map((entry) => entry.terms?.stock_units),
    };
  };
  const approvedOnly = await readOrder();
  const ordered12 = { units: 12, packs: null, minor: "6000", cost: "60.00" };
  assert.deepEqual(approvedOnly, {
    order: ordered12,
    view: ordered12,
    queue: ordered12,
    due: 0,
    request: 12,
    history: approvedOnly.history.map(() => 12),
  });
  const operation = randomUUID();
  for (const accepted of await Promise.all([
    attempt(approved.amendment.version, operation),
    attempt(approved.amendment.version, operation),
  ])) {
    assert.ok(
      "amendment" in accepted && accepted.amendment,
      JSON.stringify(accepted),
    );
    assert.equal(accepted.amendment.status, "accepted");
  }
  const { rows } = await h.pool.query(
    `SELECT sum(delivered_units)::text AS delivered, sum(accepted_units)::text AS accepted,
            sum(receipt_value)::text AS cost, count(*)::text AS entries
     FROM purchase_receipt WHERE site_id = $1 AND order_id = $2`,
    [site.id, order.id],
  );
  assert.deepEqual(rows, [
    { delivered: "14", accepted: "14", cost: "70.0000", entries: "2" },
  ]);
  assert.deepEqual(await purchasing.receivableOrders(buyer, site.id, ""), {
    orders: [],
  });
  const amended = { units: 14, packs: null, minor: "7000", cost: "70.00" };
  assert.deepEqual(await readOrder(), {
    ...approvedOnly,
    order: amended,
    view: amended,
    queue: amended,
  });
});

test("combined held amendments queue independently and notify the current approver once", async (t) => {
  const { h, buyer, reviewer, site, fixture } = await purchasePhoneData();
  t.after(() => h.close());
  const service = h.purchasing;
  assert.ok(service);
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "part_vendor", fixture.first.id, {
      whole_pack_only: false,
    }),
  );
  const lines = [];
  for (const units of [12, 12]) {
    const input = {
      part_bin_id: fixture.placement.id,
      part_vendor_id: fixture.first.id,
      units,
      jobs: [{ work_order_id: fixture.job.id, units }],
    };
    const submitted = await service.submit(buyer, site.id, input);
    assert.ok("request" in submitted);
    const approved = await service.decideRequest(
      reviewer,
      site.id,
      submitted.request.id,
      submitted.request.version,
      { decision: "approve", reason: null },
    );
    assert.ok("request" in approved);
    lines.push({
      ...input,
      request_id: approved.request.id,
      version: approved.request.version,
    });
  }
  const created = await service.createAllocatedOrders(buyer, site.id, [lines]);
  assert.ok("orders" in created);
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
  const dispatched = await service.dispatchAllocatedFixture(
    buyer,
    site.id,
    order.id,
    order.version,
  );
  assert.ok("order" in dispatched, JSON.stringify(dispatched));
  const detail = await service.allocatedOrderDetail(buyer, site.id, order.id);
  assert.ok("lines" in detail);
  const receipts = [];
  for (const line of detail.lines) {
    const result = await service.receiveAllocatedLine(
      buyer,
      site.id,
      order.id,
      line.id,
      randomUUID(),
      { packs: 1, looseUnits: 2, damagedUnits: 0 },
      12,
    );
    assert.ok("receipt" in result && result.receipt, JSON.stringify(result));
    receipts.push({ line: line.id, receipt: result.receipt.id });
  }
  const [first, second] = receipts;
  assert.ok(first && second);
  const run = (
    target: typeof first,
    input: Parameters<typeof service.heldAmendment>[5],
    person = buyer,
  ) =>
    service.heldAmendment(
      person,
      site.id,
      order.id,
      target.line,
      target.receipt,
      input,
    );
  const proposal = {
    action: "propose",
    operation: randomUUID(),
    orderTotal: "13000",
    requestTotal: "7000",
  } as const;
  const proposed = await run(first, proposal);
  assert.ok(
    "amendment" in proposed && proposed.amendment,
    JSON.stringify(proposed),
  );
  assert.deepEqual(await run(first, proposal), proposed);
  assert.deepEqual(await run(second, { action: "preview" }), {
    error: "amendment_pending",
  });

  const options = { purchaseNoticeAccess: service.canReadNotice };
  await dispatchEvents(h.appPool, options);
  await dispatchEvents(h.appPool, options);
  const { token } = await h.signIn(reviewer);
  const inbox = await h.app.request("/api/notifications", {
    headers: h.bearer(token),
  });
  assert.equal(inbox.status, 200);
  const { notifications } = (await inbox.json()) as {
    notifications: {
      kind: string;
      allocated_order_id?: string;
      update_count: number;
    }[];
  };
  const notices = notifications.filter(
    ({ kind, allocated_order_id }) =>
      kind === "purchase_request_needs_approval" &&
      allocated_order_id === order.id,
  );
  assert.deepEqual(
    notices.map(({ update_count }) => update_count),
    [1],
  );

  const approved = await run(
    first,
    {
      action: "decide",
      version: proposed.amendment.version,
      decision: { decision: "approve", reason: null },
    },
    reviewer,
  );
  assert.ok("amendment" in approved && approved.amendment);
  assert.deepEqual(await run(second, { action: "preview" }), {
    error: "amendment_pending",
  });
  const readOrder = async () => {
    const detail = await service.allocatedOrderDetail(buyer, site.id, order.id);
    assert.ok("lines" in detail, JSON.stringify(detail));
    const queue = await service.list(buyer, site.id, null);
    assert.ok("requests" in queue, JSON.stringify(queue));
    const totals = [];
    for (const { request_id } of detail.lines) {
      const view = await service.detail(buyer, site.id, request_id);
      assert.ok("request" in view, JSON.stringify(view));
      totals.push(view.request.allocation_orders[0]?.total_cost);
    }
    return {
      lines: [first, second].map((target) => {
        const line = detail.lines.find(({ id }) => id === target.line);
        return { ...termsTotal(line?.terms), due: line?.receiving?.due };
      }),
      totals,
      queue: queue.requests.flatMap((row) =>
        row.allocation_orders.map(({ total_cost }) => total_cost),
      ),
    };
  };
  const ordered12 = {
    units: 12,
    packs: null,
    minor: "6000",
    cost: "60.00",
    due: 0,
  };
  assert.deepEqual(await readOrder(), {
    lines: [ordered12, ordered12],
    totals: ["120.00", "120.00"],
    queue: ["120.00"],
  });
  const settled = await run(first, {
    action: "accept",
    operation: randomUUID(),
    version: approved.amendment.version,
  });
  assert.ok(
    "amendment" in settled && settled.amendment,
    JSON.stringify(settled),
  );
  assert.deepEqual(await readOrder(), {
    lines: [
      { units: 14, packs: null, minor: "7000", cost: "70.00", due: 0 },
      ordered12,
    ],
    totals: ["130.00", "130.00"],
    queue: ["130.00"],
  });

  const current = await run(second, { action: "preview" });
  assert.ok("preview" in current && current.preview);
  assert.equal(current.preview.current_order_total_minor, "13000");
  assert.equal(current.preview.order_total_minor, "14000");
  const next = await run(second, {
    action: "propose",
    operation: randomUUID(),
    orderTotal: "14000",
    requestTotal: "7000",
  });
  assert.ok("amendment" in next && next.amendment, JSON.stringify(next));
  const returned = await service.recordSupplierReturn(
    buyer,
    site.id,
    order.id,
    second.line,
    {
      receipt: second.receipt,
      units: 2,
      operation: randomUUID(),
    },
  );
  assert.ok("supplier_return" in returned, JSON.stringify(returned));
  assert.deepEqual(
    await run(
      second,
      {
        action: "decide",
        version: next.amendment.version,
        decision: { decision: "approve", reason: null },
      },
      reviewer,
    ),
    { error: "invalid_state" },
  );
});
