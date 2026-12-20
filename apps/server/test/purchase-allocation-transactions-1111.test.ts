import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  allocatedPurchaseRows,
  parseAllocatedOrder,
  parsePurchaseRequests,
  parseReceivablePurchaseOrders,
} from "@hum/session";
import { dispatchEvents } from "../src/notifications.ts";
import { purchasePhoneData } from "./purchase-phone-data.ts";

test("split and combined orders keep request and job origins under the purchasing lock", async () => {
  const {
    h,
    configure,
    rules,
    buyer,
    reviewer,
    backup,
    outsider,
    admin,
    site,
    other,
    fixture,
  } = await purchasePhoneData();
  try {
    const service = h.purchasing;
    assert.ok(service);
    await withActor(h.pool, h.admin, async (tx) => {
      for (const offer of [fixture.first, fixture.second])
        await updateRecord(tx, "part_vendor", offer.id, {
          last_price: "300.00",
        });
    });
    assert.equal(
      await configure(h.pool, admin, site.id, {
        ...rules,
        limits: new Map([
          [reviewer, { request: 50_000n, order: 50_000n }],
          [backup, { request: 100_000n, order: 100_000n }],
        ]),
      }),
      true,
    );

    async function request(units: number, decider: string) {
      const created = await service?.submit(buyer, site.id, {
        part_bin_id: fixture.placement.id,
        part_vendor_id: fixture.first.id,
        units,
        jobs: [{ work_order_id: fixture.job.id, units }],
      });
      assert.ok(created && "request" in created);
      const decision = await service?.decideRequest(
        decider,
        site.id,
        created.request.id,
        created.request.version,
        { decision: "approve", reason: null },
      );
      assert.ok(decision && "request" in decision);
      return {
        request_id: decision.request.id,
        version: decision.request.version,
      };
    }
    const line = (
      origin: Awaited<ReturnType<typeof request>>,
      vendor = fixture.first.id,
    ) => ({
      ...origin,
      part_vendor_id: vendor,
      units: 12,
      jobs: [{ work_order_id: fixture.job.id, units: 12 }],
    });
    const a = await request(12, reviewer);
    const b = await request(12, reviewer);
    const combine = [[line(a), line(b)]];
    async function reasons(orders: ReturnType<typeof line>[][]) {
      const result = await service?.createAllocatedOrders(
        buyer,
        site.id,
        orders,
        randomUUID(),
        { preview: true },
      );
      assert.ok(result && "preview" in result && result.preview);
      return result.preview.map((order) => [
        order.status,
        order.approval_reasons,
      ]);
    }
    assert.deepEqual(await reasons([[line(a)]]), [["approved", []]]);
    assert.deepEqual(await reasons(combine), [["pending", ["limit"]]]);
    const batchId = randomUUID();
    const combined = await service.createAllocatedOrders(
      buyer,
      site.id,
      combine,
      batchId,
    );
    assert.deepEqual(
      await service.createAllocatedOrders(buyer, site.id, combine, batchId),
      combined,
    );
    assert.ok("orders" in combined);
    const order = combined.orders[0];
    assert.ok(order);
    assert.equal(order.status, "pending");
    const { token } = await h.signIn(buyer);
    const queue = await h.app.request(
      `http://hum.test/api/sites/${site.id}/purchase-requests`,
      { headers: h.bearer(token) },
    );
    assert.equal(queue.status, 200);
    const { rows } = parsePurchaseRequests(await queue.json(), site.id);
    const queueOrigins = rows.filter((row) =>
      [a.request_id, b.request_id].includes(row.id),
    );
    assert.equal(queueOrigins.length, 2);
    assert.ok(queueOrigins.every((row) => row.order === null));
    assert.deepEqual(allocatedPurchaseRows(queueOrigins), [
      {
        id: order.id,
        code: order.code,
        status: "pending",
        vendor_name: "Example Seal Trade",
        total_cost: "600.00",
        currency: "EUR",
        line_count: 2,
        first_part_name: "Return Seal",
        first_part_unit: "each",
        first_quantity: 12,
      },
    ]);

    const noticeFilter = `kind = 'purchase_request_needs_approval'
      AND payload->>'allocated_order_id' = $1`;
    const { rows: notices } = await h.pool.query(
      `SELECT payload FROM hum_event WHERE ${noticeFilter}`,
      [order.id],
    );
    assert.deepEqual(notices, [
      {
        payload: {
          person_id: backup,
          push: false,
          allocated_order_id: order.id,
          order_version: order.version,
        },
      },
    ]);
    await withActor(h.pool, backup, (tx) =>
      createRecord(tx, "person_notification_setting", {
        organisation_id: site.organisation_id,
        person_id: backup,
        choices: { mentioned: { push: true, email: true } },
      }),
    );
    const options = { purchaseNoticeAccess: service.canReadNotice };
    assert.deepEqual(await dispatchEvents(h.appPool, options), []);
    assert.deepEqual(await dispatchEvents(h.appPool, options), []);
    const { rows: deliveries } = await h.pool.query(
      `SELECT i.person_id FROM notification_item i JOIN hum_event e ON e.id = i.event_id
       WHERE e.${noticeFilter}`,
      [order.id],
    );
    assert.deepEqual(deliveries, [{ person_id: backup }]);
    const approve = {
      decision: "approve",
      reason: "Within escalation limit",
    } as const;
    assert.deepEqual(
      await service.decideAllocatedOrder(
        reviewer,
        site.id,
        order.id,
        order.version,
        approve,
      ),
      { error: "purchase_limit" },
    );
    assert.deepEqual(
      await service.decideAllocatedOrder(
        buyer,
        site.id,
        order.id,
        order.version,
        approve,
      ),
      { error: "role_refused" },
    );
    assert.deepEqual(
      await service.decideAllocatedOrder(
        outsider,
        other.id,
        order.id,
        order.version,
        approve,
      ),
      { error: "not_found" },
    );
    const decision = await service.decideAllocatedOrder(
      backup,
      site.id,
      order.id,
      order.version,
      approve,
    );
    assert.ok("order" in decision);
    assert.equal(decision.order.status, "approved");
    assert.deepEqual(
      await service.createOrder(buyer, site.id, a.request_id, a.version),
      { error: "invalid_state" },
    );

    const c = await request(24, backup);
    assert.deepEqual(await reasons([[line(c)], [line(c, fixture.second.id)]]), [
      ["pending", ["vendor"]],
      ["pending", ["vendor"]],
    ]);
    const e = await request(12, reviewer);
    assert.deepEqual(await reasons([[line(c), line(e)]]), [
      ["pending", ["approvers"]],
    ]);
    const split = await service.createAllocatedOrders(buyer, site.id, [
      [line(c)],
      [line(c, fixture.second.id)],
    ]);
    assert.ok("orders" in split);
    assert.deepEqual(
      split.orders.map(({ status }) => status),
      ["pending", "pending"],
    );
    const splitOrder = split.orders[1];
    assert.ok(splitOrder);
    assert.deepEqual(
      await service.decideAllocatedOrder(
        reviewer,
        site.id,
        splitOrder.id,
        splitOrder.version,
        approve,
      ),
      { error: "purchase_limit" },
    );
    assert.deepEqual(
      await service.createAllocatedOrders(buyer, site.id, [[line(c)]]),
      { error: "stock_capacity" },
    );

    const d = await request(12, reviewer);
    assert.deepEqual(
      await service.createAllocatedOrders(buyer, site.id, [
        [{ ...line(d), jobs: [] }],
      ]),
      { error: "stock_capacity" },
    );
    const attempts = await Promise.all([
      service.createAllocatedOrders(buyer, site.id, [[line(d)]]),
      service.createAllocatedOrders(buyer, site.id, [[line(d)]]),
    ]);
    assert.deepEqual(
      attempts
        .map((result) =>
          "orders" in result ? result.orders[0]?.status : result.error,
        )
        .sort(),
      ["approved", "stock_capacity"],
    );

    const packed = await request(13, backup);
    const packedOrders = await service.createAllocatedOrders(buyer, site.id, [
      [
        {
          ...line(packed),
          units: 6,
          jobs: [{ work_order_id: fixture.job.id, units: 6 }],
        },
      ],
      [
        {
          ...line(packed, fixture.second.id),
          units: 7,
          jobs: [{ work_order_id: fixture.job.id, units: 7 }],
        },
      ],
    ]);
    assert.ok("orders" in packedOrders);
    const packedSource = await service.detail(
      buyer,
      site.id,
      packed.request_id,
    );
    assert.ok("request" in packedSource);
    assert.equal(packedSource.request.allocation_remaining, 0);
    assert.equal(packedSource.request.allocation_orders.length, 2);
    const queueFacts = (view: typeof packedSource.request) =>
      view.allocation_orders.map((row) => ({
        lines: row.line_count,
        part: row.first_part_name,
        unit: row.first_part_unit,
        quantity: row.first_quantity,
      }));
    const onePack = {
      lines: 1,
      part: "Return Seal",
      unit: "each",
      quantity: 12,
    };
    assert.deepEqual(queueFacts(packedSource.request), [onePack, onePack]);
    const combinedSource = await service.detail(buyer, site.id, a.request_id);
    assert.ok("request" in combinedSource);
    assert.equal(
      combinedSource.request.allocation_orders.find(({ id }) => id === order.id)
        ?.line_count,
      2,
    );
    const packLines = await h.pool.query(
      `SELECT a.assigned_units, t.stock_units FROM purchase_order_allocation a
       JOIN purchase_terms t ON t.id = a.terms_id WHERE a.request_id = $1 ORDER BY a.assigned_units`,
      [packed.request_id],
    );
    assert.deepEqual(packLines.rows, [
      { assigned_units: 6, stock_units: "12" },
      { assigned_units: 7, stock_units: "12" },
    ]);
    const { rows: origins } = await h.pool.query(
      `SELECT a.request_id, j.work_order_id, j.units, t.total_minor
       FROM purchase_order_allocation a JOIN purchase_terms t ON t.id = a.terms_id
       JOIN purchase_order_allocation_job j ON j.allocation_id = a.id
       WHERE a.order_id = $1 ORDER BY a.request_id`,
      [order.id],
    );
    assert.deepEqual(
      origins,
      [a.request_id, b.request_id].sort().map((request_id) => ({
        request_id,
        work_order_id: fixture.job.id,
        units: "12",
        total_minor: "30000",
      })),
    );
    const { rows: history } = await h.pool.query(
      `SELECT after_value->>'status' AS status, created_by
       FROM audit_entry WHERE table_name = 'purchase_allocated_order' AND record_id = $1
       ORDER BY sync_seq`,
      [order.id],
    );
    assert.deepEqual(history, [
      { status: "pending", created_by: buyer },
      { status: "approved", created_by: backup },
    ]);
    const before = await service.allocatedOrderDetail(buyer, site.id, order.id);
    assert.ok("lines" in before);
    assert.equal(before.can_edit, true);
    const selected = before.lines[0];
    assert.ok(selected);
    const replacement = before.vendors[0];
    assert.ok(replacement);
    const edit = { vendor_id: replacement.id };
    const version = before.order.version;
    const review = await service.reviseAllocatedLine(
      buyer,
      site.id,
      order.id,
      selected.id,
      version,
      edit,
      { preview: true },
    );
    assert.ok("preview" in review && review.preview);
    assert.equal(review.preview.status, "pending");
    assert.equal(review.preview.lines.length, 2);
    assert.deepEqual(
      review.preview.lines.map(({ terms }) => terms.total_minor),
      ["30000", "30000"],
    );
    assert.deepEqual(
      await service.allocatedOrderDetail(buyer, site.id, order.id),
      before,
    );
    assert.deepEqual(
      await service.reviseAllocatedLine(
        buyer,
        site.id,
        order.id,
        selected.id,
        version,
        edit,
        { token: "0".repeat(64) },
      ),
      { error: "version_changed" },
    );
    const revisions = await Promise.all(
      [1, 2].map(() =>
        service.reviseAllocatedLine(
          buyer,
          site.id,
          order.id,
          selected.id,
          version,
          edit,
          { token: review.token },
        ),
      ),
    );
    assert.equal(
      revisions.filter(
        (result) => "order" in result && result.order?.status === "pending",
      ).length,
      1,
    );
    assert.equal(
      revisions.filter(
        (result) => "error" in result && result.error === "version_changed",
      ).length,
      1,
    );
    const replaced = await service.allocatedOrderDetail(
      buyer,
      site.id,
      order.id,
    );
    assert.ok("lines" in replaced);
    assert.equal(replaced.order.id, order.id);
    assert.equal(replaced.order.decision_reason, null);
    assert.deepEqual(
      replaced.lines.map(({ id, request_id, assigned_units, jobs, terms }) => ({
        id,
        request_id,
        assigned_units,
        jobs,
        total: terms.total_minor,
      })),
      before.lines.map(({ id, request_id, assigned_units, jobs, terms }) => ({
        id,
        request_id,
        assigned_units,
        jobs,
        total: terms.total_minor,
      })),
    );
    assert.ok(
      replaced.lines.every(({ terms }) => terms.vendor_id === replacement.id),
    );
    const notice = await h.pool.query(
      `SELECT 1 FROM hum_event WHERE ${noticeFilter} AND payload->>'order_version' = $2`,
      [order.id, String(replaced.order.version)],
    );
    assert.equal(notice.rowCount, 1);
    assert.equal(
      (
        await h.pool.query("SELECT on_order FROM part_bin WHERE id = $1", [
          fixture.placement.id,
        ])
      ).rows[0]?.on_order,
      "4.000",
    );

    const toDispatch: { id: string; version: number }[] = [
      replaced.order,
      splitOrder,
    ];
    for (const allocated of toDispatch) {
      const approved = await service.decideAllocatedOrder(
        backup,
        site.id,
        allocated.id,
        allocated.version,
        approve,
      );
      assert.ok("order" in approved, JSON.stringify(approved));
      const detail = await h.app.request(
        `/api/sites/${site.id}/purchase-allocated-orders/${allocated.id}`,
        { headers: h.bearer(token) },
      );
      assert.equal(detail.status, 200);
      const live = parseAllocatedOrder(
        await detail.json(),
        site.id,
        allocated.id,
      );
      const line = live.lines[0];
      assert.ok(line);
      const jobName = (
        await h.pool.query<{ code: string }>(
          "SELECT code FROM work_order WHERE id = $1",
          [fixture.job.id],
        )
      ).rows[0];
      assert.ok(jobName?.code);
      const damaged: number = allocated.id === replaced.order.id ? 2 : 0;
      const input: {
        operation_id: string;
        due_before: number;
        packs: number;
        loose_units: number;
        damaged_units: number;
      } = {
        operation_id: randomUUID(),
        due_before: 12,
        packs: 1,
        loose_units: 0,
        damaged_units: damaged,
      };
      const root = `/api/sites/${site.id}/purchase-allocated-orders/${allocated.id}`;
      const post = (path: string, body: object) =>
        h.app.request(path, {
          method: "POST",
          headers: { ...h.bearer(token), "content-type": "application/json" },
          body: JSON.stringify(body),
        });
      const receiptPath = `${root}/lines/${line.id}/receipts`;
      assert.equal((await post(receiptPath, input)).status, 409);
      assert.equal(
        (
          await post(`${root}/dispatch-fixture`, {
            version: live.order.version,
            confirmed: true,
          })
        ).status,
        200,
      );
      assert.equal(
        (
          await post(`${root}/dispatch-fixture`, {
            version: live.order.version,
            confirmed: true,
          })
        ).status,
        409,
      );
      const results = await Promise.all([
        post(receiptPath, input),
        post(receiptPath, input),
      ]);
      const saved = await Promise.all(
        results.map(async (response) => {
          assert.equal(response.status, 200);
          return (await response.json()) as {
            receipt: {
              allocation_id: string;
              request_id: string;
              accepted_units: string;
              remaining_units: string;
            };
          };
        }),
      );
      assert.deepEqual(saved[0], saved[1]);
      assert.equal(saved[0]?.receipt.allocation_id, line.id);
      assert.equal(saved[0]?.receipt.request_id, line.request_id);
      assert.equal(saved[0]?.receipt.accepted_units, String(12 - damaged));
      assert.equal(saved[0]?.receipt.remaining_units, String(damaged));
      const reopened = await h.app.request(root, { headers: h.bearer(token) });
      assert.equal(reopened.status, 200);
      const exact = parseAllocatedOrder(
        await reopened.json(),
        site.id,
        allocated.id,
      );
      const receiving = exact.lines.find(({ id }) => id === line.id)?.receiving;
      assert.equal(receiving?.due, damaged);
      assert.deepEqual(receiving?.jobs, [fixture.job.id]);
      assert.deepEqual(
        receiving?.job_names?.map(({ code, title }) => [code, title]),
        [[jobName?.code, "Check the return seal"]],
      );
      assert.deepEqual(
        receiving?.history.map((entry) => [
          entry.operation_id,
          entry.accepted,
          entry.damaged,
          entry.due,
        ]),
        [[input.operation_id, 12 - damaged, damaged, damaged]],
      );
      const picker = await h.app.request(
        `/api/sites/${site.id}/purchase-orders/receivable?search=${allocated.id}`,
        { headers: h.bearer(token) },
      );
      assert.equal(picker.status, 200);
      const rows = parseReceivablePurchaseOrders(await picker.json());
      assert.deepEqual(
        rows.map(({ id, kind, due }) => [id, kind, due]),
        allocated.id === replaced.order.id
          ? [[allocated.id, "allocation", 14]]
          : [],
      );
    }
    const {
      rows: [after],
    } = await h.pool.query(
      "SELECT on_hand, on_order FROM part_bin WHERE id = $1",
      [fixture.placement.id],
    );
    assert.deepEqual(after, { on_hand: "32.000", on_order: "18.000" });

    const combinedId = replaced.order.id;
    const root = `/api/sites/${site.id}/purchase-allocated-orders/${combinedId}`;
    const beforeBatch = parseAllocatedOrder(
      await (await h.app.request(root, { headers: h.bearer(token) })).json(),
      site.id,
      combinedId,
    );
    const lines = beforeBatch.lines.map((line) => ({
      allocation_id: line.id,
      receipt: {
        operation_id: randomUUID(),
        due_before: line.receiving?.due,
        packs: 1,
        loose_units: 0,
        damaged_units: 2,
      },
    }));
    assert.equal(lines.length, 2);
    const batch = (entries: typeof lines) =>
      h.app.request(`${root}/receipts`, {
        method: "POST",
        headers: { ...h.bearer(token), "content-type": "application/json" },
        body: JSON.stringify({ lines: entries }),
      });
    const [first, second] = lines;
    assert.ok(first && second);
    const stale = [
      first,
      { ...second, receipt: { ...second.receipt, due_before: 99 } },
    ];
    assert.equal((await batch(stale)).status, 409);
    async function currentOrder() {
      return parseAllocatedOrder(
        await (await h.app.request(root, { headers: h.bearer(token) })).json(),
        site.id,
        combinedId,
      );
    }
    assert.deepEqual((await currentOrder()).lines, beforeBatch.lines);
    assert.equal((await batch([first, first])).status, 400);
    const batchAttempts = await Promise.all([batch(lines), batch(lines)]);
    assert.deepEqual(
      batchAttempts.map(({ status }) => status),
      [200, 200],
    );
    const [saved, repeated] = batchAttempts;
    assert.ok(saved && repeated);
    assert.deepEqual(await saved.json(), await repeated.json());
    const completed = await currentOrder();
    assert.deepEqual(
      completed.lines.map((line, index) =>
        line.receiving?.history
          .filter(
            ({ operation_id }) =>
              operation_id === lines[index]?.receipt.operation_id,
          )
          .map(({ accepted, damaged, held, due }) => [
            accepted,
            damaged,
            held,
            due,
          ]),
      ),
      beforeBatch.lines.map((line) => {
        const due = line.receiving?.due ?? 0;
        return [
          [Math.min(10, due), 2, Math.max(10 - due, 0), Math.max(due - 10, 0)],
        ];
      }),
    );
  } finally {
    await h.close();
  }
});

test("allocation HTTP retries, dated revisions and lead delivery keep the same order", async () => {
  const {
    h,
    buyer,
    reviewer,
    outsider,
    site,
    other,
    fixture,
    lead,
    backup,
    admin,
    configure,
    rules,
  } = await purchasePhoneData();
  try {
    type Order = { id: string; version: number; status: string };
    type Detail = {
      order: Order;
      lines: {
        id: string;
        request_id: string;
        jobs: unknown;
        terms: { expected_date: string };
      }[];
    };
    type Feed = {
      notifications: {
        kind: string;
        record_id: string;
        allocated_order_id?: string;
      }[];
    };
    const tokens = new Map<string, string>();
    async function http<T = unknown>(
      person: string,
      path: string,
      status: number,
      method = "GET",
      body?: unknown,
    ) {
      let token = tokens.get(person);
      if (!token) {
        token = (await h.signIn(person)).token;
        tokens.set(person, token);
      }
      const res = await h.app.request(`http://hum.test/api${path}`, {
        method,
        headers: {
          ...h.bearer(token),
          "content-type": "application/json",
          origin: "https://hum.example.test",
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const value = await res.json();
      assert.equal(res.status, status, JSON.stringify(value));
      return value as T;
    }
    const service = h.purchasing;
    assert.ok(service);
    assert.equal(
      await configure(h.pool, admin, site.id, {
        ...rules,
        limits: new Map([
          [reviewer, { request: 12_000n, order: 12_000n }],
          [backup, { request: 12_000n, order: 12_000n }],
        ]),
      }),
      true,
    );
    const input = await service.submit(buyer, site.id, {
      part_bin_id: fixture.placement.id,
      part_vendor_id: fixture.first.id,
      units: 24,
      jobs: [{ work_order_id: fixture.job.id, units: 12 }],
    });
    assert.ok("request" in input);
    const approved = await service.decideRequest(
      reviewer,
      site.id,
      input.request.id,
      input.request.version,
      {
        decision: "approve",
        reason: null,
      },
    );
    assert.ok("request" in approved);
    const path = `/sites/${site.id}/purchase-allocated-orders`;
    const line = {
      request_id: approved.request.id,
      version: approved.request.version,
      part_vendor_id: fixture.first.id,
      units: 12,
      jobs: [{ work_order_id: fixture.job.id, units: 12 }],
    };
    const batch = { batch_id: randomUUID(), orders: [[line]] };
    await http(buyer, path, 400, "POST", {
      ...batch,
      orders: [[{ ...line, total_minor: "1" }]],
    });
    const preview = await http<{
      preview: { status: string; total_minor: string }[];
      token: string;
    }>(buyer, `${path}/preview`, 200, "POST", batch);
    assert.equal(preview.preview[0]?.status, "approved");
    assert.equal(preview.preview[0]?.total_minor, "6000");
    assert.equal(
      (
        await h.pool.query(
          "SELECT 1 FROM purchase_allocated_order WHERE batch_id = $1",
          [batch.batch_id],
        )
      ).rowCount,
      0,
    );
    await http(buyer, path, 409, "POST", {
      ...batch,
      review_token: "0".repeat(64),
    });
    const reviewedBatch = { ...batch, review_token: preview.token };
    const [first, retry] = await Promise.all([
      http<{ orders: Order[] }>(buyer, path, 201, "POST", reviewedBatch),
      http<{ orders: Order[] }>(buyer, path, 201, "POST", reviewedBatch),
    ]);
    assert.deepEqual(retry, first);
    assert.equal(first.orders.length, 1);
    const [order] = first.orders;
    assert.ok(order);
    assert.equal(order.status, "approved");
    await http(buyer, path, 409, "POST", {
      ...batch,
      orders: [[{ ...line, units: 24 }]],
    });
    await http(
      outsider,
      `/sites/${other.id}/purchase-allocated-orders/${order.id}`,
      404,
    );
    const saved = await http<Detail>(buyer, `${path}/${order.id}`, 200);
    const savedLine = saved.lines[0];
    assert.ok(savedLine);
    assert.equal(savedLine.request_id, input.request.id);
    const jobName = (
      await h.pool.query<{ code: string; title: string }>(
        "SELECT code, title FROM work_order WHERE id = $1",
        [fixture.job.id],
      )
    ).rows[0];
    assert.ok(jobName);
    assert.deepEqual(
      savedLine.jobs,
      line.jobs.map((job) => ({ ...job, ...jobName })),
    );
    const editPath = `${path}/${order.id}/lines/${savedLine.id}`;
    const amendment = { version: order.version, expected_date: "2028-03-04" };
    const modified = await http<{ order: Order }>(
      buyer,
      editPath,
      200,
      "PATCH",
      amendment,
    );
    assert.equal(modified.order.status, "approved");
    await http(buyer, editPath, 409, "PATCH", amendment);
    const reread = await http<Detail>(buyer, `${path}/${order.id}`, 200);
    assert.equal(reread.lines[0]?.terms.expected_date, "2028-03-04");
    const { rows: datedQuotes } = await h.pool.query(
      `SELECT t.expected_date::text AS due
       FROM audit_entry a JOIN purchase_terms t ON t.id = (a.after_value->>'terms_id')::uuid
       WHERE a.table_name = 'purchase_order_allocation' AND a.record_id = $1 ORDER BY a.sync_seq`,
      [savedLine.id],
    );
    assert.deepEqual(
      datedQuotes.map(({ due }) => due),
      ["2028-03-01", "2028-03-04"],
    );
    await dispatchEvents(h.appPool);
    await dispatchEvents(h.appPool);
    const leadFeed = await http<Feed>(lead, "/notifications", 200);
    assert.equal(
      leadFeed.notifications.filter(
        ({ kind, record_id }: { kind: string; record_id: string }) =>
          kind === "purchase_plan_changed" && record_id === fixture.job.id,
      ).length,
      1,
    );
    const outsideFeed = await http<Feed>(outsider, "/notifications", 200);
    assert.equal(
      outsideFeed.notifications.some(
        ({ record_id }: { record_id: string }) => record_id === fixture.job.id,
      ),
      false,
    );
    const increased = await http<{ order: Order }>(
      buyer,
      editPath,
      200,
      "PATCH",
      {
        version: modified.order.version,
        units: 24,
      },
    );
    assert.equal(increased.order.status, "pending");
    const dispatch = { purchaseNoticeAccess: service.canReadNotice };
    assert.deepEqual(await dispatchEvents(h.appPool, dispatch), []);
    assert.deepEqual(await dispatchEvents(h.appPool, dispatch), []);
    const allocationAlerts = async (person: string) =>
      (await http<Feed>(person, "/notifications", 200)).notifications.filter(
        ({ allocated_order_id }) => allocated_order_id === order.id,
      );
    assert.equal((await allocationAlerts(reviewer)).length, 1);
    assert.equal((await allocationAlerts(buyer)).length, 0);
    assert.equal((await allocationAlerts(outsider)).length, 0);

    await http(buyer, `${path}/${order.id}/decision`, 403, "POST", {
      version: increased.order.version,
      decision: "approve",
    });
    const decided = await http<{ order: Order }>(
      reviewer,
      `${path}/${order.id}/decision`,
      200,
      "POST",
      { version: increased.order.version, decision: "approve" },
    );
    assert.equal(decided.order.status, "approved");
    assert.deepEqual(await allocationAlerts(reviewer), []);
    const reduced = await http<{ order: Order }>(
      buyer,
      editPath,
      200,
      "PATCH",
      { version: decided.order.version, units: 12 },
    );
    assert.equal(reduced.order.status, "approved");
    const { rows: leadEvents } = await h.pool.query(
      `SELECT record_id FROM hum_event WHERE kind = 'purchase_plan_changed' AND record_id = $1`,
      [fixture.job.id],
    );
    assert.equal(leadEvents.length, 2);
    assert.equal(
      await configure(h.pool, admin, site.id, {
        ...rules,
        limits: new Map([
          [reviewer, { request: 12_000n, order: 11_999n }],
          [backup, { request: 12_000n, order: 12_000n }],
        ]),
      }),
      true,
    );
    const pending = await http<{ order: Order }>(
      buyer,
      editPath,
      200,
      "PATCH",
      {
        version: reduced.order.version,
        units: 24,
      },
    );
    assert.equal(pending.order.status, "pending");
    const { rows: escalated } = await h.pool.query(
      `SELECT id, payload->>'person_id' AS person_id FROM hum_event
       WHERE payload->>'allocated_order_id' = $1 AND (payload->>'order_version')::integer = $2`,
      [order.id, pending.order.version],
    );
    assert.equal(escalated.length, 1);
    assert.equal(escalated[0]?.person_id, backup);
    await withActor(h.pool, h.admin, async (tx) => {
      const membership = (
        await tx.client.query<{ id: string }>(
          "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
          [site.id, backup],
        )
      ).rows[0];
      assert.ok(membership);
      await updateRecord(tx, "site_member", membership.id, {
        roles: ["Technician"],
      });
      await updateRecord(tx, "site_member", fixture.member.id, {
        roles: ["Technician"],
      });
    });
    await dispatchEvents(h.appPool, dispatch);
    const suppressed = await h.pool.query(
      "SELECT 1 FROM notification_item WHERE event_id = $1",
      [escalated[0]?.id],
    );
    assert.equal(suppressed.rowCount, 0);
    assert.deepEqual(await allocationAlerts(reviewer), []);
    assert.deepEqual(await allocationAlerts(backup), []);
    await http(reviewer, `${path}/${order.id}`, 404);
  } finally {
    await h.close();
  }
});

test("an order above the 32-bit integer range keeps its quantity in the queue", async () => {
  const { h, configure, rules, buyer, reviewer, admin, site, fixture } =
    await purchasePhoneData();
  try {
    const service = h.purchasing;
    assert.ok(service);
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "part_vendor", fixture.first.id, {
        last_price: "300.00",
        pack_size: 2_000_000_000,
      }),
    );
    assert.equal(
      await configure(h.pool, admin, site.id, {
        ...rules,
        limits: new Map([[reviewer, { request: 100_000n, order: 100_000n }]]),
      }),
      true,
    );
    const units = 2_100_000_000;
    const jobs = [{ work_order_id: fixture.job.id, units }];
    const created = await service.submit(buyer, site.id, {
      part_bin_id: fixture.placement.id,
      part_vendor_id: fixture.first.id,
      units,
      jobs,
    });
    assert.ok("request" in created, JSON.stringify(created));
    const decision = await service.decideRequest(
      reviewer,
      site.id,
      created.request.id,
      created.request.version,
      { decision: "approve", reason: null },
    );
    assert.ok("request" in decision, JSON.stringify(decision));
    const placed = await service.createAllocatedOrders(buyer, site.id, [
      [
        {
          request_id: decision.request.id,
          version: decision.request.version,
          part_vendor_id: fixture.first.id,
          units,
          jobs,
        },
      ],
    ]);
    assert.ok("orders" in placed, JSON.stringify(placed));
    const source = await service.detail(buyer, site.id, decision.request.id);
    assert.ok("request" in source);
    assert.equal(
      source.request.allocation_orders[0]?.first_quantity,
      4_000_000_000,
    );
  } finally {
    await h.close();
  }
});
