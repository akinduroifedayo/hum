import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  parsePartIssueList,
  parsePartUsage,
  parsePurchaseOrder,
  partIssuePath,
  partUsagePath,
  purchaseOrderPath,
  showsPartIssueNoCost,
} from "@hum/session";
import { dispatchEvents } from "../src/notifications.ts";
import {
  postPurchaseReceipt,
  postPurchaseReceiptStock,
} from "../src/purchase-receipt-posting.ts";
import { purchasePhoneData } from "./purchase-phone-data.ts";

test("the first accepted receipt clears the live no-cost flag without repricing the issue or job", async (t) => {
  const { h, buyer, lead, site, fixture } = await purchasePhoneData();
  t.after(() => h.close());
  const bin = await withActor(h.pool, h.admin, async (tx) => {
    const part = await createRecord(tx, "part", {
      site_id: site.id,
      organisation_id: site.organisation_id,
      name: "Unpriced receipt seal",
      stock_unit: "each",
    });
    const location = await createRecord(tx, "storeroom_bin", {
      site_id: site.id,
      storeroom_id: fixture.room.id,
      name: "First receipt bin",
    });
    return createRecord(tx, "part_bin", {
      site_id: site.id,
      storeroom_id: fixture.room.id,
      bin_id: location.id,
      part_id: part.id,
      on_order: 2,
    });
  });
  const { token } = await h.signIn(lead);
  const headers = {
    ...h.bearer(token),
    "content-type": "application/json",
    origin: "https://hum.example.test",
  };
  const scope = { work_order_id: fixture.job.id };
  const path = partIssuePath(site.id);
  const issueId = randomUUID();
  const issued = await h.app.request(path, {
    method: "POST",
    headers,
    body: JSON.stringify({
      id: issueId,
      part_bin_id: bin.id,
      quantity: 1,
      ...scope,
    }),
  });
  assert.equal(issued.status, 200, await issued.text());
  const read = async () => {
    const list = await h.app.request(partIssuePath(site.id, scope), {
      headers,
    });
    assert.equal(list.status, 200);
    const parsed = parsePartIssueList(await list.json(), site.id, scope);
    const issue = parsed.issues.find(({ id }) => id === issueId);
    assert.ok(issue);
    const costs = await h.app.request(
      `/api/sites/${site.id}/part-costs?work_order_id=${fixture.job.id}`,
      { headers },
    );
    assert.equal(costs.status, 200);
    return { issue, costs: await costs.json() };
  };
  const before = await read();
  assert.equal(showsPartIssueNoCost(before.issue), true);
  assert.equal(before.issue.no_cost, true);
  assert.equal(before.issue.amount, "0.0000");
  const receipt = (damagedUnits: number) =>
    withActor(h.pool, buyer, (tx) =>
      postPurchaseReceiptStock(tx, site.id, {
        bin: bin.id,
        currency: "EUR",
        terms: { packSize: 1, packPrice: "7.00", outstanding: 2 },
        delivery: { packs: 1, looseUnits: 0, damagedUnits },
      }),
    );
  assert.equal((await receipt(1)).receipt?.accepted, 0);
  assert.deepEqual(await read(), before);
  assert.equal((await receipt(0)).receipt?.accepted, 1);
  const after = await read();
  assert.equal(showsPartIssueNoCost(after.issue), false);
  assert.equal(after.issue.no_cost, before.issue.no_cost);
  assert.equal(after.issue.unit_cost, before.issue.unit_cost);
  assert.equal(after.issue.amount, before.issue.amount);
  assert.deepEqual(after.costs, before.costs);
});

test("receiving transfers only accepted units to stock and rolls back with its parent transaction", async (t) => {
  const { h, buyer, site, fixture } = await purchasePhoneData();
  t.after(() => h.close());
  await withActor(h.pool, h.admin, async (tx) => {
    const part = (
      await tx.client.query<{ part_id: string }>(
        "SELECT part_id FROM part_bin WHERE id = $1",
        [fixture.placement.id],
      )
    ).rows[0];
    assert.ok(part);
    await createRecord(tx, "part_site_cost", {
      site_id: site.id,
      part_id: part.part_id,
      currency: "EUR",
      on_hand: "10.000",
      opening_value: "40.0000",
      stock_value: "40.0000",
      average_cost: "4.0000",
      has_cost_basis: true,
    });
    for (const [requested, reserved] of [
      [12, 10],
      [2, 0],
    ]) {
      await createRecord(tx, "work_order_part_reservation", {
        id: randomUUID(),
        site_id: site.id,
        work_order_id: fixture.job.id,
        part_bin_id: fixture.placement.id,
        requested,
        reserved,
      });
    }
  });
  const input = {
    bin: fixture.placement.id,
    currency: "EUR",
    terms: { packSize: 3, packPrice: "15.00", outstanding: 4 },
    delivery: { packs: 1, looseUnits: 0, damagedUnits: 1 },
  };
  const stock = async () =>
    (
      await h.pool.query(
        `SELECT b.on_hand, b.on_order, c.stock_value, c.average_cost, c.has_cost_basis
         FROM part_bin b LEFT JOIN part_site_cost c
           ON c.site_id = b.site_id AND c.part_id = b.part_id AND c.deleted_at IS NULL
         WHERE b.id = $1`,
        [input.bin],
      )
    ).rows[0];

  const shortages = async () =>
    (
      await h.pool.query<{ shortage: string }>(
        "SELECT shortage FROM work_order_part_reservation WHERE part_bin_id = $1 ORDER BY queue_position",
        [input.bin],
      )
    ).rows.map((row) => row.shortage);

  const original = await stock();
  await assert.rejects(
    withActor(h.pool, buyer, async (tx) => {
      const result = await postPurchaseReceiptStock(tx, site.id, input);
      assert.ok(result.receipt);
      assert.equal(result.receipt.accepted, 2);
      throw new Error("rollback receipt fixture");
    }),
    /rollback receipt fixture/,
  );
  assert.deepEqual(await stock(), original);
  assert.deepEqual(await shortages(), ["2.000", "2.000"]);

  const saved = await withActor(h.pool, buyer, (tx) =>
    postPurchaseReceiptStock(tx, site.id, input),
  );
  assert.ok(saved.receipt);
  assert.equal(saved.receipt.remaining, 2);
  assert.deepEqual(await stock(), {
    on_hand: "12.000",
    on_order: "2.000",
    stock_value: "50.0000",
    average_cost: "4.1667",
    has_cost_basis: true,
  });
  assert.deepEqual(await shortages(), ["0.000", "2.000"]);

  const second = await withActor(h.pool, buyer, (tx) =>
    postPurchaseReceiptStock(tx, site.id, {
      ...input,
      terms: { ...input.terms, outstanding: saved.receipt.remaining },
    }),
  );
  assert.ok(second.receipt);
  assert.equal(second.receipt.remaining, 0);
  assert.deepEqual(await shortages(), ["0.000", "0.000"]);
  const job = (
    await h.pool.query<{ parts_kitted_stock_met: boolean }>(
      "SELECT parts_kitted_stock_met FROM work_order WHERE id = $1",
      [fixture.job.id],
    )
  ).rows[0];
  // A staffed site still requires a pick before the kit is ready.
  assert.equal(job?.parts_kitted_stock_met, false);
});

test("a dispatched order posts a concurrent receipt once and retains its request and job", async (t) => {
  const { h, buyer, reviewer, admin, lead, outsider, site, other, fixture } =
    await purchasePhoneData();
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
  const request = submitted.request;
  const approved = await purchasing.decideRequest(
    reviewer,
    site.id,
    request.id,
    request.version,
    { decision: "approve", reason: null },
  );
  assert.ok("request" in approved, JSON.stringify(approved));
  const ordered = await purchasing.createOrder(
    buyer,
    site.id,
    request.id,
    approved.request.version,
  );
  assert.ok(
    "request" in ordered && ordered.request.order,
    JSON.stringify(ordered),
  );
  const order = ordered.request.order;
  await withActor(h.pool, h.admin, async (tx) => {
    const {
      rows: [bin],
    } = await tx.client.query<{ part_id: string }>(
      "SELECT part_id FROM part_bin WHERE id = $1",
      [fixture.placement.id],
    );
    assert.ok(bin);
    await createRecord(tx, "part_site_cost", {
      site_id: site.id,
      part_id: bin.part_id,
      currency: "EUR",
      on_hand: "10.000",
      opening_value: "40.0000",
      stock_value: "40.0000",
      average_cost: "4.0000",
      has_cost_basis: true,
    });
  });

  const operation = randomUUID();
  const delivery = { packs: 0, looseUnits: 5, damagedUnits: 1 };
  const post = (id = operation, input = delivery, siteId = site.id) =>
    withActor(h.pool, buyer, (tx) =>
      postPurchaseReceipt(tx, siteId, order.id, id, input),
    );
  assert.deepEqual(await post(), { error: "not_found" });

  const dispatched = await purchasing.dispatchFixture(
    buyer,
    site.id,
    request.id,
    order.version,
    true,
  );
  assert.ok("request" in dispatched, JSON.stringify(dispatched));
  const sessions = await Promise.all(
    [buyer, reviewer, admin, lead, outsider].map((person) => h.signIn(person)),
  );
  const pick = (index: number, siteId = site.id, search = "") => {
    const session = sessions[index];
    assert.ok(session);
    return h.app.request(
      `/api/sites/${siteId}/purchase-orders/receivable?search=${encodeURIComponent(search)}`,
      { headers: h.bearer(session.token) },
    );
  };
  const picker = await pick(0, site.id, order.id.slice(0, 8));
  assert.equal(picker.status, 200);
  const eligible = (await picker.json()) as {
    orders: { id: string; due: number; vendor: string }[];
  };
  assert.deepEqual(
    eligible.orders.map(({ id, due }) => [id, due]),
    [[order.id, 12]],
  );
  assert.deepEqual(
    await (await pick(0, site.id, eligible.orders[0]?.vendor)).json(),
    eligible,
  );
  assert.deepEqual(await (await pick(0, site.id, "%")).json(), { orders: [] });
  for (const index of [1, 2, 3]) assert.equal((await pick(index)).status, 403);
  assert.equal((await pick(0, other.id)).status, 404);

  const endpoint = (siteId: string) =>
    `/api/sites/${siteId}/purchase-orders/${order.id}/receipts`;
  const receive = (
    index: number,
    siteId = site.id,
    body: Record<string, unknown> = {
      operation_id: operation,
      due_before: 12,
      packs: 0,
      loose_units: 5,
      damaged_units: 1,
    },
  ) => {
    const session = sessions[index];
    assert.ok(session);
    return h.app.request(endpoint(siteId), {
      method: "POST",
      headers: {
        ...h.bearer(session.token),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
  };
  for (const index of [1, 2, 3]) {
    const denied = await receive(index);
    assert.equal(denied.status, 403);
    assert.deepEqual(await denied.json(), { error: "role_refused" });
  }
  for (const response of [await receive(4), await receive(0, other.id)]) {
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { error: "not_found" });
  }
  assert.equal(
    (await receive(0, site.id, { operation_id: operation, packs: -1 })).status,
    400,
  );
  assert.deepEqual(await post(operation, delivery, other.id), {
    error: "not_found",
  });
  await assert.rejects(
    withActor(h.pool, buyer, async (tx) => {
      const result = await postPurchaseReceipt(
        tx,
        site.id,
        order.id,
        operation,
        delivery,
      );
      assert.ok(result.receipt);
      throw new Error("abort after stock and receipt");
    }),
    /abort after stock and receipt/,
  );

  const stale = await receive(0, site.id, {
    operation_id: randomUUID(),
    due_before: 11,
    packs: 0,
    loose_units: 5,
    damaged_units: 1,
  });
  assert.equal(stale.status, 409);
  assert.deepEqual(await stale.json(), { error: "version_changed" });
  const responses = await Promise.all([receive(0), receive(0)]);
  for (const response of responses) assert.equal(response.status, 200);
  const [saved, replay] = await Promise.all(
    responses.map(
      async (response) =>
        (await response.json()) as Awaited<ReturnType<typeof post>>,
    ),
  );
  assert.ok(saved && replay);
  assert.ok("receipt" in saved && saved.receipt);
  assert.deepEqual(replay, saved);
  assert.equal(saved.receipt.request_id, request.id);
  assert.equal(saved.receipt.accepted_units, "4");
  assert.equal(saved.receipt.remaining_units, "8");
  const readOrder = async (index: number) => {
    const session = sessions[index];
    assert.ok(session);
    const answer = await h.app.request(purchaseOrderPath(site.id, order.id), {
      headers: h.bearer(session.token),
    });
    assert.equal(answer.status, 200);
    return parsePurchaseOrder(await answer.json(), site.id, order.id);
  };
  const landed = await readOrder(0);
  assert.equal(landed.receiving?.enabled, true);
  assert.equal(landed.receiving?.due, 8);
  assert.equal(landed.receiving?.request_id, request.id);
  assert.deepEqual(landed.receiving?.jobs, [fixture.job.id]);
  assert.deepEqual(
    landed.receiving?.job_names?.map(({ work_order_id, title }) => [
      work_order_id,
      title,
    ]),
    [[fixture.job.id, "Check the return seal"]],
  );
  assert.equal(landed.receiving?.history.length, 1);
  const [entry] = landed.receiving?.history ?? [];
  assert.ok(entry);
  assert.ok(entry.received_at.endsWith("Z"));
  assert.deepEqual(
    [entry.operation_id, entry.accepted, entry.damaged, entry.held, entry.due],
    [operation, 4, 1, 0, 8],
  );
  const damagedOperation = randomUUID();
  const damagedDelivery = {
    operation_id: damagedOperation,
    due_before: 8,
    packs: 0,
    loose_units: 2,
    damaged_units: 2,
  };
  // The response body is lost after the write commits.
  assert.equal((await receive(0, site.id, damagedDelivery)).status, 200);
  const afterLoss = await readOrder(0);
  assert.equal(afterLoss.receiving?.due, 8);
  assert.deepEqual(
    afterLoss.receiving?.history
      .filter((row) => row.operation_id === damagedOperation)
      .map(({ accepted, damaged, held, due }) => [
        accepted,
        damaged,
        held,
        due,
      ]),
    [[0, 2, 0, 8]],
  );
  assert.equal((await receive(0, site.id, damagedDelivery)).status, 200);
  assert.equal((await readOrder(0)).receiving?.history.length, 2);

  const readStockActivity = async (index: number) => {
    const session = sessions[index];
    assert.ok(session);
    const response = await h.app.request(
      partUsagePath(site.id, fixture.part.id, {
        storeroom: fixture.room.id,
        from: new Date(Date.now() - 86_400_000).toISOString(),
        until: new Date(Date.now() + 86_400_000).toISOString(),
        mode: "all",
      }),
      { headers: h.bearer(session.token) },
    );
    assert.equal(response.status, 200);
    const page = parsePartUsage(await response.json());
    assert.deepEqual(page.usage, {
      issued: "0.000",
      returned: "0.000",
      netUsed: "0.000",
    });
    return page.movements.filter((row) => row.kind === "receipt");
  };
  const storekeeperMoves = await readStockActivity(0);
  const technicianMoves = await readStockActivity(3);
  assert.deepEqual(
    storekeeperMoves.map((row) => [row.quantity, row.sourceRef]),
    [["4", request.id]],
  );
  assert.ok(storekeeperMoves[0]?.amount);
  assert.deepEqual(
    technicianMoves.map((row) => [
      row.quantity,
      row.sourceRef,
      row.amount,
      row.currency,
    ]),
    [["4", null, null, null]],
  );

  await dispatchEvents(h.appPool);
  await dispatchEvents(h.appPool);
  const noticeCount = async (index: number) => {
    const session = sessions[index];
    assert.ok(session);
    const response = await h.app.request("/api/notifications", {
      headers: h.bearer(session.token),
    });
    assert.equal(response.status, 200);
    const feed = (await response.json()) as {
      notifications: { kind: string; record_id: string }[];
    };
    return feed.notifications.filter(
      ({ kind, record_id }) =>
        kind === "purchase_plan_changed" && record_id === fixture.job.id,
    ).length;
  };
  assert.equal(await noticeCount(3), 1);
  assert.equal(await noticeCount(4), 0);
  assert.equal(await noticeCount(0), 0);

  assert.equal((await readOrder(1)).receiving?.enabled, false);

  const audit = await h.pool.query(
    `SELECT created_by AS actor, actor_role, actor_company_role FROM audit_entry
     WHERE table_name = 'purchase_receipt' AND record_id = $1`,
    [saved.receipt.id],
  );
  assert.deepEqual(audit.rows, [
    { actor: buyer, actor_role: "Storekeeper", actor_company_role: false },
  ]);
  await withActor(h.pool, h.admin, async (tx) => {
    const {
      rows: [member],
    } = await tx.client.query<{ id: string }>(
      "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
      [site.id, buyer],
    );
    assert.ok(member);
    await updateRecord(tx, "site_member", member.id, { roles: ["Manager"] });
  });
  assert.equal((await receive(0)).status, 403);
  assert.deepEqual(await post(operation, { ...delivery, damagedUnits: 0 }), {
    error: "receipt_conflict",
  });

  const over = await post(randomUUID(), {
    packs: 1,
    looseUnits: 0,
    damagedUnits: 0,
  });
  assert.ok(over.receipt);
  assert.equal(over.receipt.accepted_units, "8");
  assert.equal(over.receipt.remaining_units, "0");

  const {
    rows: [stock],
  } = await h.pool.query(
    "SELECT on_hand, on_order FROM part_bin WHERE id = $1",
    [fixture.placement.id],
  );
  assert.deepEqual(stock, { on_hand: "22.000", on_order: "4.000" });
  const { rows: traced } = await h.pool.query(
    `SELECT r.accepted_units, j.work_order_id FROM purchase_receipt r
     JOIN purchase_request_job j ON j.site_id = r.site_id AND j.request_id = r.request_id
     WHERE r.site_id = $1 AND r.order_id = $2 ORDER BY r.accepted_units`,
    [site.id, order.id],
  );
  assert.deepEqual(traced, [
    { accepted_units: "0", work_order_id: fixture.job.id },
    { accepted_units: "4", work_order_id: fixture.job.id },
    { accepted_units: "8", work_order_id: fixture.job.id },
  ]);
  const {
    rows: [book],
  } = await h.pool.query(
    "SELECT on_hand, stock_value, average_cost FROM part_site_cost WHERE site_id = $1",
    [site.id],
  );
  assert.deepEqual(book, {
    on_hand: "22.000",
    stock_value: "100.0000",
    average_cost: "4.5455",
  });
  await assert.rejects(
    withActor(h.pool, h.admin, (tx) =>
      tx.client.query("UPDATE purchase_receipt SET packs = 0 WHERE id = $1", [
        saved.receipt.id,
      ]),
    ),
    /purchase_receipt_is_immutable/,
  );
});
