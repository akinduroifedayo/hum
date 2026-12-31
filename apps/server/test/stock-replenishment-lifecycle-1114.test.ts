import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { copyFile, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  createRecord,
  migrate,
  migrationsDir,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type AuditPage,
  parsePartSummary,
  parsePurchasePreview,
} from "@hum/session";
import { dispatchEvents } from "../src/notifications.ts";
import {
  readReplenishmentInputs,
  replenishmentQuantity,
  sweepStockAlerts,
} from "../src/stock-replenishment.ts";
import {
  addStopPermission,
  dropStopPermission,
} from "./before-stop-permission.ts";
import { purchasePhoneData } from "./purchase-phone-data.ts";

test("site stock targets retain zero, reject stale edits and appear in part Activity", async () => {
  const { h, site, other, buyer, lead, outsider, reviewer, fixture } =
    await purchasePhoneData();
  try {
    const { part, room } = fixture;
    const path = `/api/sites/${site.id}/parts/${part.id}`;
    const targetPath = `${path}/storerooms/${room.id}/stock-targets`;
    const put = async (person: string, url: string, body: object) =>
      h.app.request(`http://hum.test${url}`, {
        method: "PUT",
        headers: {
          ...h.bearer((await h.signIn(person)).token),
          origin: "https://hum.example.test",
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      });
    const get = async (url: string) =>
      h.app.request(`http://hum.test${url}`, {
        headers: h.bearer((await h.signIn(buyer)).token),
      });
    const detail = async () => {
      const response = await get(path);
      assert.equal(response.status, 200);
      const body = (await response.json()) as { part: unknown };
      return parsePartSummary(body.part).storerooms[0]?.stock_targets;
    };
    assert.deepEqual(await detail(), {
      minimum: null,
      maximum: null,
      version: 0,
    });
    const initial = { minimum: 0, maximum: 15, version: 0 };
    assert.equal((await put(lead, targetPath, initial)).status, 403);
    assert.equal(
      (await put(outsider, targetPath.replace(site.id, other.id), initial))
        .status,
      404,
    );
    const savedTargets = await put(buyer, targetPath, initial);
    assert.equal(savedTargets.status, 200);
    assert.deepEqual(await detail(), { minimum: 0, maximum: 15, version: 1 });
    assert.equal(
      (await put(buyer, targetPath, { ...initial, minimum: 5 })).status,
      409,
    );
    assert.equal(
      (await put(buyer, targetPath, { ...initial, minimum: 16, version: 1 }))
        .status,
      400,
    );
    assert.equal(
      (await put(buyer, targetPath, { ...initial, minimum: 5, version: 1 }))
        .status,
      200,
    );
    assert.deepEqual(await detail(), { minimum: 5, maximum: 15, version: 2 });
    const activity = await get(
      `/api/sites/${site.id}/audit?table=part&record=${part.id}`,
    );
    assert.equal(activity.status, 200);
    const { entries } = (await activity.json()) as AuditPage;
    const targets = entries.filter(
      (entry) => entry.table === "part_stock_target",
    );
    assert.equal(targets.length, 2);
    assert.ok(
      targets.some(
        (entry) =>
          entry.action === "Stock targets updated" &&
          entry.fields.some(
            (field) => field.name === "Minimum" && field.after === "5",
          ),
      ),
    );
    await withActor(h.pool, buyer, (tx) =>
      createRecord(tx, "person_notification_setting", {
        organisation_id: site.organisation_id,
        person_id: buyer,
        choices: { stock_below_minimum: { push: false, email: false } },
      }),
    );
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site_member", fixture.member.id, {
        roles: ["Storekeeper"],
      }),
    );
    await Promise.all([
      sweepStockAlerts(h.appPool),
      sweepStockAlerts(h.appPool),
    ]);
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site_member", fixture.member.id, {
        roles: ["Manager"],
      }),
    );
    assert.deepEqual(await dispatchEvents(h.appPool), []);
    assert.deepEqual(await dispatchEvents(h.appPool), []);
    const deliveries = await h.pool.query<{
      person_id: string;
      record_id: string;
    }>(
      `SELECT n.person_id, n.record_id
       FROM notification n WHERE n.site_id = $1 AND n.kind = 'stock_below_minimum'`,
      [site.id],
    );
    const buyerAlerts = deliveries.rows.filter(
      (row) => row.person_id === buyer,
    );
    assert.equal(buyerAlerts.length, 1);
    assert.ok(
      deliveries.rows.every(
        ({ person_id }) =>
          person_id !== lead &&
          person_id !== outsider &&
          person_id !== reviewer,
      ),
    );
    assert.equal(new Set(deliveries.rows.map((row) => row.record_id)).size, 1);
    const notice = buyerAlerts[0];
    assert.ok(notice);
    const open = `/api/sites/${site.id}/stock-alerts/${notice.record_id}`;
    const current = await get(open);
    assert.equal(current.status, 200);
    assert.deepEqual(await current.json(), {
      suggestion: {
        part_id: part.id,
        storeroom_id: room.id,
        part_bin_id: fixture.placement.id,
        minimum: 5,
        maximum: 15,
        available: 3,
        onOrder: 4,
        matchingPending: 0,
        jobShortages: 0,
        jobs: [],
        moreToRequest: 8,
      },
    });
    const denied = await h.app.request(`http://hum.test${open}`, {
      headers: h.bearer((await h.signIn(lead)).token),
    });
    assert.equal(denied.status, 404);
    const root = `/api/sites/${site.id}/purchase-requests`;
    const buyerAuth = h.bearer((await h.signIn(buyer)).token);
    const post = (url: string, body: object, headers = buyerAuth) =>
      h.app.request(`http://hum.test${url}`, {
        method: "POST",
        headers: {
          ...headers,
          origin: "https://hum.example.test",
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      });
    const purchase = {
      part_bin_id: fixture.placement.id,
      part_vendor_id: fixture.first.id,
    };
    const quoteBody = { ...purchase, alert_id: notice.record_id };
    const quote = async () => {
      const response = await post(`${root}/preview`, quoteBody);
      assert.equal(response.status, 200);
      return parsePurchasePreview(await response.json());
    };
    assert.equal(
      (
        await post(
          `${root}/preview`,
          quoteBody,
          h.bearer((await h.signIn(lead)).token),
        )
      ).status,
      403,
    );
    const reviewed = await quote();
    assert.equal(reviewed.replenishment?.units, 8);
    assert.equal(reviewed.terms?.stock_units, 12);
    assert.equal(reviewed.terms?.total_cost, "60.00");
    assert.deepEqual(reviewed.projection, {
      projected_available: 19,
      excess_over_maximum: 4,
    });
    const submit = (
      preview: ReturnType<typeof parsePurchasePreview>,
      operation: string,
    ) => {
      assert.ok(preview.replenishment?.review_token);
      return post(root, {
        operation_id: operation,
        ...purchase,
        units: preview.replenishment.units,
        replenishment: {
          alert_id: notice.record_id,
          review_token: preview.replenishment.review_token,
        },
      });
    };
    await withActor(h.pool, h.admin, async (tx) => {
      await updateRecord(tx, "part_bin", fixture.placement.id, {
        reserved: 10,
      });
      await createRecord(tx, "work_order_part_reservation", {
        id: randomUUID(),
        site_id: site.id,
        work_order_id: fixture.job.id,
        part_bin_id: fixture.placement.id,
        requested: 5,
        reserved: 3,
      });
    });
    const draft = randomUUID();
    assert.equal((await submit(reviewed, draft)).status, 409);
    const refreshed = await quote();
    assert.equal(refreshed.replenishment?.units, 13);
    assert.equal(refreshed.terms?.stock_units, 24);
    type Saved = { request: { id: string; status: string } };
    const writes = await Promise.all([
      submit(refreshed, draft),
      submit(refreshed, draft),
    ]);
    assert.deepEqual(
      writes.map((response) => response.status),
      [201, 201],
    );
    const [saved, repeated] = (await Promise.all(
      writes.map((response) => response.json()),
    )) as [Saved, Saved];
    assert.equal(saved.request.status, "pending");
    assert.equal(repeated.request.id, saved.request.id);
    // The alert is covered now, so only the draft that covered it is answered.
    assert.equal((await submit(refreshed, randomUUID())).status, 409);
    const again = await submit(refreshed, draft);
    assert.equal(again.status, 201);
    assert.equal(((await again.json()) as Saved).request.id, saved.request.id);
    assert.equal(
      (await h.pool.query("SELECT id FROM purchase_request")).rowCount,
      1,
    );
    const linked = await h.pool.query(
      "SELECT work_order_id, units FROM purchase_request_job WHERE request_id = $1",
      [saved.request.id],
    );
    assert.deepEqual(linked.rows, [
      { work_order_id: fixture.job.id, units: "2" },
    ]);
    const covered = await quote();
    assert.equal(covered.replenishment?.units, 0);
    assert.equal(covered.replenishment?.review_token, null);
    assert.equal(covered.terms, null);
    assert.equal(covered.replenishment?.suggestion.onOrder, 4);
    assert.equal(
      covered.replenishment?.suggestion.matching_request_id,
      saved.request.id,
    );
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "part_bin", fixture.placement.id, { on_hand: 15 }),
    );
    assert.equal((await get(open)).status, 404);
    await sweepStockAlerts(h.appPool);
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "part_bin", fixture.placement.id, { on_hand: 10 }),
    );
    await sweepStockAlerts(h.appPool);
    await dispatchEvents(h.appPool);
    assert.equal((await get(open)).status, 404);
    const visible = await get("/api/notifications");
    assert.equal(visible.status, 200);
    const inbox = (await visible.json()) as {
      notifications: { kind: string; record_id: string }[];
    };
    const visibleAlerts = inbox.notifications.filter(
      ({ kind }) => kind === "stock_below_minimum",
    );
    assert.equal(visibleAlerts.length, 1);
    assert.notEqual(visibleAlerts[0]?.record_id, notice.record_id);
  } finally {
    await h.close();
  }
});

test("the stock target upgrade preserves purchases and each lifecycle stage contributes once", async (t) => {
  const migration = "0118_stock_targets.sql";
  const previous = await mkdtemp(join(tmpdir(), "hum-before-stock-targets-"));
  t.after(() => rm(previous, { recursive: true, force: true }));
  await Promise.all(
    (await readdir(migrationsDir))
      .filter((name) => name.endsWith(".sql") && name < migration)
      .map((name) => copyFile(join(migrationsDir, name), join(previous, name))),
  );
  await addStopPermission(previous);
  const { h, site, other, buyer, reviewer, fixture } = await purchasePhoneData(
    undefined,
    previous,
  );
  try {
    const purchasing = h.purchasing;
    assert.ok(purchasing);
    const { part, room, placement, first, second, job } = fixture;
    const inputs = (siteId: string) =>
      readReplenishmentInputs(h.pool, siteId, part.id, room.id);
    const read = async () => {
      const stock = await inputs(site.id);
      assert.ok(stock);
      return {
        ...stock,
        ...replenishmentQuantity({ ...stock, maximum: 15, unitsPerPack: 12 }),
      };
    };
    const submit = async (units: number, offer: string) => {
      const result = await purchasing.submit(buyer, site.id, {
        units,
        part_bin_id: placement.id,
        part_vendor_id: offer,
        jobs: [],
      });
      assert.ok("request" in result);
      return result.request;
    };
    assert.equal(await inputs(other.id), null);
    const baseline = await read();
    assert.equal(baseline.available, 3);
    assert.equal(baseline.onOrder, 4);
    assert.equal(baseline.moreToRequest, 8);
    assert.equal(baseline.projectedAvailable, 19);
    assert.equal(baseline.excess, 4);

    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "part_vendor", second.id, { whole_pack_only: false }),
    );
    // Seed the purchase in the historical schema before running today's app.
    const six = await withActor(h.pool, buyer, async (tx) => {
      const {
        rows: [offer],
      } = await tx.client.query<{ vendor_id: string }>(
        "SELECT vendor_id FROM part_vendor WHERE id = $1",
        [second.id],
      );
      assert.ok(offer);
      const terms = await createRecord(tx, "purchase_terms", {
        site_id: site.id,
        part_id: part.id,
        part_vendor_id: second.id,
        vendor_id: offer.vendor_id,
        currency: "EUR",
        pack_size: 12,
        whole_pack_only: false,
        pack_price: "60.00",
        lead_time_days: 2,
        stock_units: 6,
        total_minor: 3000,
        expected_date: "2028-03-01",
      });
      return createRecord(tx, "purchase_request", {
        site_id: site.id,
        part_bin_id: placement.id,
        part_id: part.id,
        terms_id: terms.id,
        requested_units: 6,
      });
    });
    await copyFile(join(migrationsDir, migration), join(previous, migration));
    assert.deepEqual(await migrate(h.pool, previous), [migration]);
    assert.deepEqual(await migrate(h.pool, previous), []);
    assert.deepEqual(
      (
        await h.pool.query("SELECT * FROM purchase_request WHERE id = $1", [
          six.id,
        ])
      ).rows[0],
      six,
    );
    await dropStopPermission(h.pool);
    await migrate(h.pool);
    const existing = await purchasing.detail(buyer, site.id, six.id);
    assert.ok("request" in existing);
    assert.equal(existing.request.id, six.id);
    assert.equal(existing.request.version, six.version);
    assert.equal(existing.request.terms?.stock_units, 6);
    assert.equal(existing.request.destination, undefined);
    const pending = await read();
    assert.equal(pending.available, baseline.available);
    assert.equal(pending.onOrder, baseline.onOrder);
    assert.equal(pending.matchingPending, 6);
    assert.equal(pending.moreToRequest, 2);
    const rejected = await purchasing.decideRequest(
      reviewer,
      site.id,
      six.id,
      six.version,
      {
        decision: "reject",
        reason: "Fixture demand withdrawn",
      },
    );
    assert.ok("request" in rejected);
    assert.equal((await read()).moreToRequest, 8);

    const reservation = await withActor(h.pool, h.admin, async (tx) => {
      await updateRecord(tx, "part_bin", placement.id, { reserved: 10 });
      return createRecord(tx, "work_order_part_reservation", {
        id: randomUUID(),
        site_id: site.id,
        work_order_id: job.id,
        part_bin_id: placement.id,
        requested: 5,
        reserved: 3,
      });
    });
    const uncovered = await read();
    assert.deepEqual(uncovered.jobs, [{ work_order_id: job.id, units: 2 }]);
    assert.equal(uncovered.moreToRequest, 13);

    const request = await submit(12, first.id);
    const approved = await purchasing.decideRequest(
      reviewer,
      site.id,
      request.id,
      request.version,
      {
        decision: "approve",
        reason: null,
      },
    );
    assert.ok("request" in approved);
    assert.equal((await read()).matchingPending, 12);
    const order = await purchasing.createOrder(
      buyer,
      site.id,
      request.id,
      approved.request.version,
    );
    assert.ok("request" in order && order.request.order);
    assert.equal((await read()).matchingPending, 12);
    const sent = await purchasing.dispatchFixture(
      buyer,
      site.id,
      request.id,
      order.request.order.version,
      true,
    );
    assert.ok("request" in sent);
    const dispatched = await read();
    assert.equal(dispatched.matchingPending, 0);
    assert.equal(dispatched.onOrder, 16);
    assert.equal(dispatched.moreToRequest, 1);
    assert.equal(dispatched.jobShortages, 2);

    // Receipt fixture: replace the 12 in transit with 12 usable units.
    await withActor(h.pool, h.admin, async (tx) => {
      await updateRecord(tx, "part_bin", placement.id, {
        on_hand: 22,
        on_order: 4,
        reserved: 12,
      });
      await updateRecord(tx, "work_order_part_reservation", reservation.id, {
        reserved: 5,
      });
    });
    const received = await read();
    assert.equal(received.matchingPending, 0);
    assert.equal(received.onOrder, 4);
    assert.equal(received.available, 10);
    assert.equal(received.jobShortages, 0);
    assert.equal(received.moreToRequest, 1);

    const origin = await submit(24, first.id);
    const split = await purchasing.decideRequest(
      reviewer,
      site.id,
      origin.id,
      origin.version,
      { decision: "approve", reason: null },
    );
    assert.ok("request" in split);
    const line = {
      request_id: origin.id,
      version: split.request.version,
      part_vendor_id: first.id,
      units: 12,
      jobs: [],
    };
    const allocated = await purchasing.createAllocatedOrders(
      buyer,
      site.id,
      [[line], [line]],
      randomUUID(),
    );
    assert.ok("orders" in allocated);
    assert.equal(allocated.orders.length, 2);
    assert.equal((await read()).matchingPending, 24);
    assert.equal((await read()).onOrder, 4);
  } finally {
    await h.close();
  }
});
