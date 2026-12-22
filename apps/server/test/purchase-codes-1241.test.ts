import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  createRecord,
  migrate,
  migrationsDir,
  type RecordFields,
  withActor,
} from "@hum/db";
import { freshDatabase } from "@hum/db/testing";
import { createNotificationsService } from "../src/notification-inbox.ts";
import { dispatchEvents } from "../src/notifications.ts";
import { purchasePhoneData } from "./purchase-phone-data.ts";

test("PR- and PO- codes are server-assigned per site, fixed, and share one PO sequence under simultaneous creation across both order tables", async (t) => {
  const {
    h,
    configure,
    rules,
    admin,
    backup,
    buyer,
    reviewer,
    outsider,
    site,
    other,
    fixture,
  } = await purchasePhoneData();
  t.after(() => h.close());
  const purchasing = h.purchasing;
  assert.ok(purchasing);

  // Create and approve 4 requests at site 1: PR-0001..PR-0004.
  const requests: { id: string; version: number; code: string }[] = [];
  for (let i = 0; i < 4; i++) {
    const submitted = await purchasing.submit(buyer, site.id, {
      part_bin_id: fixture.placement.id,
      part_vendor_id: fixture.first.id,
      units: 5,
      jobs: [],
    });
    assert.ok("request" in submitted, JSON.stringify(submitted));
    assert.equal(submitted.request.code, `PR-000${i + 1}`);
    const approved = await purchasing.decideRequest(
      reviewer,
      site.id,
      submitted.request.id,
      submitted.request.version,
      { decision: "approve", reason: null },
    );
    assert.ok("request" in approved, JSON.stringify(approved));
    requests.push({
      id: approved.request.id,
      version: approved.request.version,
      code: approved.request.code,
    });
  }
  const [req0, req1, req2, req3] = requests;
  assert.ok(req0 && req1 && req2 && req3);

  // Simultaneous creation across purchase_order AND purchase_allocated_order at the same site.
  const batchA = randomUUID();
  const batchB = randomUUID();
  const [single1, single2, alloc1, alloc2] = await Promise.all([
    purchasing.createOrder(buyer, site.id, req0.id, req0.version),
    purchasing.createOrder(buyer, site.id, req1.id, req1.version),
    purchasing.createAllocatedOrders(
      buyer,
      site.id,
      [
        [
          {
            request_id: req2.id,
            version: req2.version,
            part_vendor_id: fixture.first.id,
            units: 5,
            jobs: [],
          },
        ],
      ],
      batchA,
    ),
    purchasing.createAllocatedOrders(
      buyer,
      site.id,
      [
        [
          {
            request_id: req3.id,
            version: req3.version,
            part_vendor_id: fixture.first.id,
            units: 5,
            jobs: [],
          },
        ],
      ],
      batchB,
    ),
  ]);

  assert.ok("request" in single1 && single1.request.order?.code);
  assert.ok("request" in single2 && single2.request.order?.code);
  assert.ok("orders" in alloc1 && alloc1.orders[0]?.code);
  assert.ok("orders" in alloc2 && alloc2.orders[0]?.code);

  const codes = [
    single1.request.order.code,
    single2.request.order.code,
    alloc1.orders[0].code,
    alloc2.orders[0].code,
  ].sort();
  assert.deepEqual(codes, ["PO-0001", "PO-0002", "PO-0003", "PO-0004"]);

  // Retry safety: re-sending batchA returns the same PO code without creating a new order.
  const retryAlloc = await purchasing.createAllocatedOrders(
    buyer,
    site.id,
    [
      [
        {
          request_id: req2.id,
          version: req2.version,
          part_vendor_id: fixture.first.id,
          units: 5,
          jobs: [],
        },
      ],
    ],
    batchA,
  );
  assert.ok("orders" in retryAlloc);
  assert.equal(retryAlloc.orders[0]?.id, alloc1.orders[0].id);
  assert.equal(retryAlloc.orders[0]?.code, alloc1.orders[0].code);

  // Retry safety on single-request order: second createOrder is refused and leaves the original code intact.
  const retrySingle = await purchasing.createOrder(
    buyer,
    site.id,
    req0.id,
    req0.version,
  );
  assert.deepEqual(retrySingle, { error: "invalid_state" });

  // Immutability: codes cannot be updated on any of the three tables.
  await assert.rejects(
    h.pool.query("UPDATE purchase_request SET code = 'PR-9999' WHERE id = $1", [
      req0.id,
    ]),
    /purchase_request_code_fixed/,
  );
  await assert.rejects(
    h.pool.query("UPDATE purchase_order SET code = 'PO-9999' WHERE id = $1", [
      single1.request.order.id,
    ]),
    /purchase_order_code_fixed/,
  );
  await assert.rejects(
    h.pool.query(
      "UPDATE purchase_allocated_order SET code = 'PO-9999' WHERE id = $1",
      [alloc1.orders[0].id],
    ),
    /purchase_order_code_fixed/,
  );

  // Direct concurrent DB inserts (bypassing purchasing advisory lock) across purchase_order
  // and purchase_allocated_order still serialize on the shared code advisory lock.
  const extraReq1 = await purchasing.submit(buyer, site.id, {
    part_bin_id: fixture.placement.id,
    part_vendor_id: fixture.first.id,
    units: 5,
    jobs: [],
  });
  assert.ok("request" in extraReq1);
  const extraApp1 = await purchasing.decideRequest(
    reviewer,
    site.id,
    extraReq1.request.id,
    extraReq1.request.version,
    { decision: "approve", reason: null },
  );
  assert.ok("request" in extraApp1);
  const { rows: termsRows } = await h.pool.query<{
    terms_id: string;
    vendor_id: string;
  }>(
    `SELECT q.terms_id, t.vendor_id FROM purchase_request q
     JOIN purchase_terms t ON t.id = q.terms_id WHERE q.id = $1`,
    [extraReq1.request.id],
  );
  const termsRow = termsRows[0];
  assert.ok(termsRow);
  const [rawSingle, rawAlloc] = await Promise.all([
    withActor(h.pool, buyer, (tx) =>
      createRecord<RecordFields & { code: string }>(tx, "purchase_order", {
        site_id: site.id,
        request_id: extraReq1.request.id,
        part_id: fixture.part.id,
        terms_id: termsRow.terms_id,
        code: "PO-9999",
      }),
    ),
    withActor(h.pool, buyer, (tx) =>
      createRecord<RecordFields & { code: string }>(
        tx,
        "purchase_allocated_order",
        {
          site_id: site.id,
          vendor_id: termsRow.vendor_id,
          batch_id: randomUUID(),
          batch_position: 0,
          batch_fingerprint: "0".repeat(64),
          code: "PO-8888",
        },
      ),
    ),
  ]);
  assert.deepEqual([rawSingle.code, rawAlloc.code].sort(), [
    "PO-0005",
    "PO-0006",
  ]);

  // Per-site scoping: second site starts its own PR-0001 and PO-0001.
  const otherBin = await withActor(h.pool, h.admin, async (tx) => {
    await createRecord(tx, "site_member", {
      site_id: other.id,
      person_id: admin,
      roles: ["Admin"],
    });
    await createRecord(tx, "site_member", {
      site_id: other.id,
      person_id: backup,
      roles: ["Manager"],
    });
    await createRecord(tx, "site_member", {
      site_id: other.id,
      person_id: reviewer,
      roles: ["Manager"],
    });
    const storeroom = await createRecord(tx, "storeroom", {
      site_id: other.id,
      name: "Other Stores",
    });
    const bin = await createRecord(tx, "storeroom_bin", {
      site_id: other.id,
      storeroom_id: storeroom.id,
      name: "B1",
    });
    const part = await createRecord(tx, "part", {
      organisation_id: other.organisation_id,
      site_id: other.id,
      name: "Other Site Seal",
      stock_unit: "each",
    });
    const placement = await createRecord(tx, "part_bin", {
      site_id: other.id,
      storeroom_id: storeroom.id,
      bin_id: bin.id,
      part_id: part.id,
      on_hand: 0,
    });
    const vendor = await createRecord(tx, "vendor", {
      organisation_id: other.organisation_id,
      site_id: other.id,
      name: "Other Site Vendor",
    });
    const offer = await createRecord(tx, "part_vendor", {
      site_id: other.id,
      part_id: part.id,
      vendor_id: vendor.id,
      pack_size: 5,
      whole_pack_only: true,
      last_price: "10.00",
      lead_time_days: 3,
    });
    return { placement, offer };
  });
  assert.equal(await configure(h.pool, admin, other.id, rules), true);
  const otherSub = await purchasing.submit(outsider, other.id, {
    part_bin_id: otherBin.placement.id,
    part_vendor_id: otherBin.offer.id,
    units: 5,
    jobs: [],
  });
  assert.ok("request" in otherSub, JSON.stringify(otherSub));
  assert.equal(otherSub.request.code, "PR-0001");

  // Inbox notifications carry PR- / PO- codes instead of raw UUIDs.
  await dispatchEvents(h.pool, {
    purchaseNoticeAccess: purchasing.canReadNotice,
    purchaseOrderRead: purchasing.canReadOrder,
  });
  const inboxService = createNotificationsService({
    pool: h.pool,
    purchaseNoticeAccess: purchasing.canReadNotice,
    purchaseOrderRead: purchasing.canReadOrder,
  });
  const inbox = await inboxService.list(reviewer, "all", null, other.id);
  assert.ok("notifications" in inbox);
  const prNotice = inbox.notifications.find(
    (n) => n.record_id === otherSub.request.id,
  );
  assert.ok(prNotice);
  assert.equal(prNotice.code, "PR-0001");

  const otherApp = await purchasing.decideRequest(
    reviewer,
    other.id,
    otherSub.request.id,
    otherSub.request.version,
    { decision: "approve", reason: null },
  );
  assert.ok("request" in otherApp);
  const otherOrder = await purchasing.createOrder(
    outsider,
    other.id,
    otherApp.request.id,
    otherApp.request.version,
  );
  assert.ok("request" in otherOrder && otherOrder.request.order);
  assert.equal(otherOrder.request.order.code, "PO-0001");
});

test("0122_purchase_codes backfills existing requests and interleaved orders in creation order with zero false Activity entries", async (t) => {
  // Apply all migrations strictly before 0122_purchase_codes.sql.
  const priorDir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-pre-1241-"));
  t.after(() => fs.rmSync(priorDir, { recursive: true, force: true }));
  for (const file of fs.readdirSync(migrationsDir).sort()) {
    if (file.endsWith(".sql") && file < "0122_purchase_codes.sql") {
      fs.copyFileSync(
        path.join(migrationsDir, file),
        path.join(priorDir, file),
      );
    }
  }
  const { pool, close } = await freshDatabase(priorDir);
  t.after(() => close());

  // Seed minimal pre-migration site, part, vendor, bin, 2 requests, and 3 interleaved orders (single, allocated, single).
  const ids = await withActor(pool, "system:test", async (tx) => {
    const org = await createRecord(tx, "organisation", {
      name: "Backfill Org",
    });
    const site = await createRecord(tx, "site", {
      organisation_id: org.id,
      code: "B01",
      name: "Plant Backfill",
      time_zone: "UTC",
      currency: "USD",
    });
    const part = await createRecord(tx, "part", {
      organisation_id: org.id,
      site_id: site.id,
      name: "Backfill Seal",
      stock_unit: "each",
    });
    const vendor = await createRecord(tx, "vendor", {
      organisation_id: org.id,
      site_id: site.id,
      name: "Backfill Vendor",
    });
    const storeroom = await createRecord(tx, "storeroom", {
      site_id: site.id,
      name: "Main",
    });
    const bin = await createRecord(tx, "storeroom_bin", {
      site_id: site.id,
      storeroom_id: storeroom.id,
      name: "A1",
    });
    const placement = await createRecord(tx, "part_bin", {
      site_id: site.id,
      storeroom_id: storeroom.id,
      bin_id: bin.id,
      part_id: part.id,
      on_hand: 0,
    });
    const offer = await createRecord(tx, "part_vendor", {
      site_id: site.id,
      part_id: part.id,
      vendor_id: vendor.id,
      pack_size: 1,
      whole_pack_only: false,
      last_price: "10.00",
      lead_time_days: 1,
    });
    const terms = await createRecord(tx, "purchase_terms", {
      site_id: site.id,
      part_id: part.id,
      part_vendor_id: offer.id,
      vendor_id: vendor.id,
      currency: "USD",
      pack_size: 1,
      whole_pack_only: false,
      pack_price: "10.00",
      lead_time_days: 1,
      stock_units: 2,
      total_minor: "2000",
    });
    const req1 = await createRecord(tx, "purchase_request", {
      site_id: site.id,
      part_bin_id: placement.id,
      part_id: part.id,
      terms_id: terms.id,
      requested_units: 2,
    });
    const req2 = await createRecord(tx, "purchase_request", {
      site_id: site.id,
      part_bin_id: placement.id,
      part_id: part.id,
      terms_id: terms.id,
      requested_units: 2,
    });
    await tx.client.query(
      "UPDATE purchase_request SET status = 'approved' WHERE id = ANY($1::uuid[])",
      [[req1.id, req2.id]],
    );
    const ord1 = await createRecord(tx, "purchase_order", {
      site_id: site.id,
      request_id: req1.id,
      part_id: part.id,
      terms_id: terms.id,
    });
    const alloc1 = await createRecord(tx, "purchase_allocated_order", {
      site_id: site.id,
      vendor_id: vendor.id,
      batch_id: randomUUID(),
      batch_position: 0,
      batch_fingerprint: "1".repeat(64),
    });
    const ord2 = await createRecord(tx, "purchase_order", {
      site_id: site.id,
      request_id: req2.id,
      part_id: part.id,
      terms_id: terms.id,
    });
    return {
      req1: req1.id,
      req2: req2.id,
      ord1: ord1.id,
      alloc1: alloc1.id,
      ord2: ord2.id,
    };
  });

  type MetaRow = {
    id: string;
    version: number;
    updated_at: Date;
    updated_by: string;
    status: string;
  };
  type CodedRow = MetaRow & { code: string };

  const beforeAudit = (
    await pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM audit_entry
       WHERE table_name IN ('purchase_request', 'purchase_order', 'purchase_allocated_order')`,
    )
  ).rows[0]?.count;
  const beforeReq = (
    await pool.query<MetaRow>(
      "SELECT id, version, updated_at, updated_by, status FROM purchase_request ORDER BY created_at, id",
    )
  ).rows;
  const beforeOrd = (
    await pool.query<MetaRow>(
      "SELECT id, version, updated_at, updated_by, status FROM purchase_order ORDER BY created_at, id",
    )
  ).rows;
  const beforeAlloc = (
    await pool.query<MetaRow>(
      "SELECT id, version, updated_at, updated_by, status FROM purchase_allocated_order ORDER BY created_at, id",
    )
  ).rows;

  const migration = "0122_purchase_codes.sql";
  fs.copyFileSync(
    path.join(migrationsDir, migration),
    path.join(priorDir, migration),
  );
  const applied = await migrate(pool, priorDir);
  assert.deepEqual(applied, ["0122_purchase_codes.sql"]);

  const afterAudit = (
    await pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM audit_entry
       WHERE table_name IN ('purchase_request', 'purchase_order', 'purchase_allocated_order')`,
    )
  ).rows[0]?.count;
  assert.equal(
    afterAudit,
    beforeAudit,
    "backfill must not add false audit_entry rows",
  );

  const afterReq = (
    await pool.query<CodedRow>(
      "SELECT id, code, version, updated_at, updated_by, status FROM purchase_request ORDER BY created_at, id",
    )
  ).rows;
  assert.deepEqual(
    afterReq.map((r) => ({ id: r.id, code: r.code })),
    [
      { id: ids.req1, code: "PR-0001" },
      { id: ids.req2, code: "PR-0002" },
    ],
  );
  assert.deepEqual(
    afterReq.map(({ code: _code, ...rest }) => rest),
    beforeReq,
    "nothing else on purchase_request may change during backfill",
  );

  const afterOrd = (
    await pool.query<CodedRow>(
      "SELECT id, code, version, updated_at, updated_by, status FROM purchase_order ORDER BY created_at, id",
    )
  ).rows;
  const afterAlloc = (
    await pool.query<CodedRow>(
      "SELECT id, code, version, updated_at, updated_by, status FROM purchase_allocated_order ORDER BY created_at, id",
    )
  ).rows;
  assert.equal(afterOrd[0]?.id, ids.ord1);
  assert.equal(afterOrd[0]?.code, "PO-0001");
  assert.equal(afterAlloc[0]?.id, ids.alloc1);
  assert.equal(afterAlloc[0]?.code, "PO-0002");
  assert.equal(afterOrd[1]?.id, ids.ord2);
  assert.equal(afterOrd[1]?.code, "PO-0003");
  assert.deepEqual(
    afterOrd.map(({ code: _code, ...rest }) => rest),
    beforeOrd,
  );
  assert.deepEqual(
    afterAlloc.map(({ code: _code, ...rest }) => rest),
    beforeAlloc,
  );
});
