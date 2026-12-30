import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { createRecord, removeRecord, updateRecord, withActor } from "@hum/db";
import type { NotificationKind, Role } from "@hum/session";
import { rolesAt } from "../src/access.ts";
import type { ReadEvent } from "../src/event-readers.ts";
import type { PurchasingService } from "../src/purchasing.ts";
import {
  type WebhookEnvelope,
  webhookPayload,
} from "../src/webhook-payload.ts";
import { purchasePhoneData } from "./purchase-phone-data.ts";

type Data = Awaited<ReturnType<typeof purchasePhoneData>>;
let data: Data;
let purchasing: PurchasingService;
let site: string;
let job: string;
let reader: string;

const BUYS: Role[] = ["Manager"];
const WORKS: Role[] = ["Technician"];

before(async () => {
  data = await purchasePhoneData();
  assert.ok(data.h.purchasing);
  purchasing = data.h.purchasing;
  site = data.site.id;
  job = data.fixture.job.id;
  reader = await data.h.person("Example Purchase Feed");
  await write(async (tx) => {
    await createRecord(tx, "site_member", {
      site_id: site,
      person_id: reader,
      roles: BUYS,
    });
    await updateRecord(tx, "part_vendor", data.fixture.first.id, {
      whole_pack_only: false,
    });
  });
});
after(() => data?.h.close());

const write = <T>(fn: Parameters<typeof withActor<T>>[2]) =>
  withActor(data.h.pool, data.h.admin, fn);

const setRoles = (roles: Role[]) =>
  write(async (tx) => {
    const { rows } = await tx.client.query<{ id: string }>(
      "SELECT id FROM site_member WHERE person_id = $1 AND site_id = $2",
      [reader, site],
    );
    await updateRecord(tx, "site_member", rows[0]?.id as string, { roles });
  });

async function last(record: string, kind: NotificationKind, table: string) {
  const { rows } = await data.h.pool.query<ReadEvent>(
    `SELECT * FROM hum_event WHERE record_id = $1 AND kind = $2
     ORDER BY created_at DESC, id DESC`,
    [record, kind],
  );
  const event = rows.find((e) => e.changes?.some((c) => c.table === table));
  assert.ok(event, `no ${kind} with ${table}`);
  return event;
}

const attempt = async (
  event: ReadEvent,
  who = reader,
  deliveryId: string = randomUUID(),
  siteId = site,
): Promise<WebhookEnvelope | null> =>
  webhookPayload(data.h.appPool, {
    deliveryId,
    event,
    target: {
      siteId,
      accountId: who,
      held: await rolesAt(data.h.appPool, who, siteId),
    },
  });
const fieldsOf = (envelope: WebhookEnvelope | null, table: string) =>
  envelope?.data.event.changes?.find((c) => c.record.type === table)?.fields;

/**
 * Tries one delivery as its account gains and loses the role that reads
 * purchases. About a work order, the event still goes without them.
 */
async function followsRole(event: ReadEvent, table: string) {
  const deliveryId = randomUUID();
  const rows = event.changes?.filter((c) => c.table === table) ?? [];
  assert.ok(rows.length > 0);
  const told = [];
  for (const roles of [BUYS, WORKS, BUYS, WORKS, BUYS]) {
    await setRoles(roles);
    const envelope = await attempt(event, reader, deliveryId);
    if (roles === BUYS) {
      assert.ok(envelope);
      const fields = fieldsOf(envelope, table);
      assert.ok(fields, `${table} to a Manager`);
      told.push(fields);
      continue;
    }
    if (event.record_table === "work_order") {
      assert.equal(envelope?.data.record.id, event.record_id);
      assert.deepEqual(envelope?.data.event.changes, []);
    } else assert.equal(envelope, null);
    for (const { record_id } of rows)
      assert.ok(!JSON.stringify(envelope).includes(record_id), table);
  }
  assert.deepEqual(told[1], told[0]);
  assert.deepEqual(told[2], told[0]);

  await stays(event, table);
  const other = data.other.id;
  const moved = await attempt({
    ...event,
    changes: rows.map((c) => ({ ...c, site_id: other })),
  });
  assert.deepEqual(moved?.data.event.changes, [], "another site's rows");
  assert.equal(
    await attempt(event, data.outsider, randomUUID(), other),
    null,
    "a buyer at another site",
  );
  return told[0] ?? {};
}

/** Hum never removes a purchase's rows, so no change outlives its row. */
const stays = (event: ReadEvent, table: string) => {
  const row = event.changes?.find((c) => c.table === table);
  assert.ok(row);
  return assert.rejects(
    write((tx) => removeRecord(tx, table, row.record_id)),
    /deleted_at_check|is_immutable|purchase_record_kept/,
  );
};

const left = (fields: object, ...columns: string[]) => {
  for (const column of columns)
    assert.ok(!Object.hasOwn(fields, column), column);
};

async function approvedRequest(
  units: number,
  input: Partial<Parameters<PurchasingService["submit"]>[2]> = {},
) {
  const { buyer, reviewer, fixture } = data;
  const asked = {
    part_bin_id: fixture.placement.id,
    part_vendor_id: fixture.first.id,
    units,
    jobs: [{ work_order_id: job, units }],
    ...input,
  };
  const submitted = await purchasing.submit(buyer, site, asked);
  assert.ok("request" in submitted, JSON.stringify(submitted));
  const { id, version } = submitted.request;
  const approved = await purchasing.decideRequest(reviewer, site, id, version, {
    decision: "approve",
    reason: null,
  });
  assert.ok("request" in approved, JSON.stringify(approved));
  return { ...asked, request_id: id, version: approved.request.version };
}

async function dispatchedOrder(
  units: number,
  input?: Parameters<typeof approvedRequest>[1],
) {
  const { buyer } = data;
  const { request_id: request, version } = await approvedRequest(units, input);
  const ordered = await purchasing.createOrder(buyer, site, request, version);
  assert.ok("request" in ordered, JSON.stringify(ordered));
  const order = ordered.request.order;
  assert.ok(order);
  const dispatched = await purchasing.dispatchFixture(
    buyer,
    site,
    request,
    order.version,
    true,
  );
  assert.ok("request" in dispatched, JSON.stringify(dispatched));
  return { request, order: order.id };
}

test("a delivery, its closed balance and its held units tell a job's readers nothing of the purchase", async () => {
  const { buyer } = data;
  const short = await dispatchedOrder(12);
  const received = await purchasing.receiveOrder(
    buyer,
    site,
    short.order,
    randomUUID(),
    { packs: 0, looseUnits: 5, damagedUnits: 0 },
    12,
  );
  assert.ok("receipt" in received, JSON.stringify(received));
  const arrived = await last(job, "purchase_plan_changed", "purchase_receipt");
  const receipt = await followsRole(arrived, "purchase_receipt");
  assert.deepEqual(receipt.accepted_units, { before: null, after: 5 });
  left(receipt, "operation_id", "variance", "site_id");

  const closed = await purchasing.closeUnavailableBalance(
    buyer,
    site,
    short.order,
    null,
    { operation: randomUUID(), due: 7, reason: "Vendor has no more" },
  );
  assert.ok("closure" in closed, JSON.stringify(closed));
  const ended = await last(
    job,
    "purchase_plan_changed",
    "purchase_balance_closure",
  );
  const closure = await followsRole(ended, "purchase_balance_closure");
  assert.equal(closure.reason?.after, "Vendor has no more");
  left(closure, "operation_id");
  await setRoles(WORKS);
  assert.ok(
    !JSON.stringify(await attempt(ended)).includes("Vendor has no more"),
  );

  const over = await dispatchedOrder(12);
  const held = await purchasing.receiveOrder(
    buyer,
    site,
    over.order,
    randomUUID(),
    { packs: 1, looseUnits: 2, damagedUnits: 0 },
    12,
  );
  assert.ok("receipt" in held, JSON.stringify(held));
  const proposed = await purchasing.heldAmendment(
    buyer,
    site,
    over.order,
    null,
    held.receipt.id,
    {
      action: "propose",
      operation: randomUUID(),
      orderTotal: "7000",
      requestTotal: "7000",
    },
  );
  assert.ok("amendment" in proposed, JSON.stringify(proposed));
  const asked = await last(
    over.request,
    "purchase_request_needs_approval",
    "purchase_held_amendment",
  );
  const amendment = await followsRole(asked, "purchase_held_amendment");
  assert.equal(amendment.units?.after, 2);
  assert.equal(amendment.status?.after, "pending");
  left(amendment, "operation_id", "acceptance_operation_id");
});

test("a combined order's lines, terms and service dates follow who may read all of it", async () => {
  const { buyer, fixture } = data;
  const service = {
    part_bin_id: null,
    destination: {
      work_order_id: job,
      line_kind: "service",
      part_id: fixture.part.id,
    },
    jobs: [],
  } as const;
  const lines = [];
  for (const units of [1, 2]) {
    const { destination, ...line } = {
      destination: null,
      ...(await approvedRequest(units, service)),
    };
    lines.push({ ...line, jobs: [{ work_order_id: job, units }] });
  }
  const created = await purchasing.createAllocatedOrders(buyer, site, [lines]);
  assert.ok("orders" in created, JSON.stringify(created));
  const order = created.orders[0];
  assert.ok(order);
  const detail = await purchasing.allocatedOrderDetail(buyer, site, order.id);
  assert.ok("lines" in detail, JSON.stringify(detail));
  const [line] = detail.lines;
  assert.ok(line);

  const revise = async (expected_date: string) => {
    const now = await purchasing.allocatedOrderDetail(buyer, site, order.id);
    assert.ok("order" in now, JSON.stringify(now));
    const ask = [
      buyer,
      site,
      order.id,
      line.id,
      now.order.version,
      { expected_date },
    ] as const;
    const review = await purchasing.reviseAllocatedLine(...ask, {
      preview: true,
    });
    assert.ok("token" in review, JSON.stringify(review));
    const revised = await purchasing.reviseAllocatedLine(...ask, {
      token: review.token,
    });
    assert.ok("order" in revised, JSON.stringify(revised));
    return last(job, "purchase_plan_changed", "purchase_order_allocation");
  };
  const first = await revise("2028-03-10");
  const terms = await followsRole(first, "purchase_terms");
  assert.equal(terms.expected_date?.after, "2028-03-10");
  const moved = await followsRole(first, "purchase_order_allocation");
  assert.deepEqual(Object.keys(moved), ["terms_id"]);

  // The line has other terms by the next try, and the first event still names its own.
  const second = await revise("2028-03-12");
  assert.notEqual(second.id, first.id);
  assert.deepEqual(await followsRole(first, "purchase_terms"), terms);
  const alone = {
    ...first,
    changes: first.changes?.filter((c) => c.table === "purchase_terms") ?? null,
  };
  await setRoles(BUYS);
  assert.deepEqual((await attempt(alone))?.data.event.changes, []);

  const booked = await dispatchedOrder(1, service);
  const saved = await purchasing.saveServiceDate(
    buyer,
    site,
    booked.order,
    null,
    { vendor_date: "2028-03-05", version: 0 },
  );
  assert.ok("service_date" in saved, JSON.stringify(saved));
  const dated = await last(
    job,
    "purchase_plan_changed",
    "purchase_service_date",
  );
  const date = await followsRole(dated, "purchase_service_date");
  assert.equal(date.vendor_date?.after, "2028-03-05");
});

test("a photo on an order's comment goes only to those who read the order", async () => {
  const { buyer } = data;
  const bought = await dispatchedOrder(1);
  const photo = randomUUID();
  const comment = randomUUID();
  await withActor(data.h.pool, buyer, async (tx) => {
    await createRecord(tx, "comment", {
      id: comment,
      site_id: site,
      purchase_order_id: bought.order,
      made_at: new Date(),
    });
    await createRecord(tx, "comment_version", {
      id: comment,
      site_id: site,
      comment_id: comment,
      kind: "post",
      body: "Docket attached",
      made_at: new Date(),
    });
    await createRecord(tx, "media", {
      id: photo,
      site_id: site,
      comment_id: comment,
      kind: "photo",
      mime_type: "image/jpeg",
      byte_size: 512,
      part_size: 64 * 1024,
      part_count: 1,
      digest: "b".repeat(64),
    });
  });
  // No event about a work order holds one today, so it stands in on one.
  const event = await last(job, "purchase_plan_changed", "purchase_receipt");
  const changes = [
    {
      table: "media",
      record_id: photo,
      audit_entry_id: 1,
      site_id: site,
      fields: { comment_id: { before: null, after: comment } },
    },
  ];
  await setRoles(BUYS);
  assert.ok(fieldsOf(await attempt({ ...event, changes }), "media"));
  await setRoles(WORKS);
  assert.deepEqual(
    (await attempt({ ...event, changes }))?.data.event.changes,
    [],
  );
});
