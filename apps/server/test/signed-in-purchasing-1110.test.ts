import assert from "node:assert/strict";
import { test } from "node:test";
import { updateRecord, withActor } from "@hum/db";
import {
  parsePurchaseRequests,
  parsePurchaseResponse,
  purchaseCommand,
} from "@hum/session";
import { createApp } from "../src/app.ts";
import { createLocationsService } from "../src/locations.ts";
import { createPeopleService } from "../src/people.ts";
import {
  createPurchasingService,
  signedInPurchasing,
} from "../src/purchasing.ts";
import { createSitesService } from "../src/sites.ts";
import { purchasePhoneData } from "./purchase-phone-data.ts";

test("signed-in purchasing offers only eligible actions and never performs fixture dispatch", async () => {
  const { h, buyer, reviewer, lead, outsider, other, site, fixture } =
    await purchasePhoneData();
  try {
    const purchasing = createPurchasingService({
      pool: h.appPool,
      policy: signedInPurchasing,
    });
    const result = await purchasing.submit(buyer, site.id, {
      part_bin_id: fixture.placement.id,
      part_vendor_id: fixture.first.id,
      units: 8,
      jobs: [{ work_order_id: fixture.job.id, units: 2 }],
    });
    assert.ok("request" in result, JSON.stringify(result));
    const request = result.request;
    assert.deepEqual(request.available_actions, []);
    assert.equal(request.part_name, "Return Seal");
    assert.equal(request.vendor_name, "Example Seal Trade");

    const { rows: notices } = await h.pool.query<{
      payload: { person_id: string; push: boolean };
    }>(
      `SELECT payload FROM hum_event
       WHERE kind = 'purchase_request_needs_approval' AND record_id = $1`,
      [request.id],
    );
    assert.equal(notices.length, 1);
    const notice = notices[0]?.payload;
    assert.ok(notice);
    assert.notEqual(notice.person_id, buyer);
    assert.equal(notice.push, false);
    assert.equal(
      await purchasing.canReadNotice(
        h.pool,
        notice.person_id,
        request.id,
        true,
      ),
      true,
    );

    const queue = await purchasing.list(reviewer, site.id, null);
    assert.ok("requests" in queue, JSON.stringify(queue));
    assert.deepEqual(queue.requests[0]?.available_actions, [
      "approve",
      "reject",
    ]);
    const parsed = parsePurchaseRequests(
      JSON.parse(JSON.stringify(queue)),
      site.id,
    );
    const pending = parsed.rows[0];
    assert.ok(pending);
    assert.deepEqual(purchaseCommand(pending, "approve"), {
      path: `/api/sites/${site.id}/purchase-requests/${request.id}/decision`,
      body: { version: request.version, decision: "approve" },
    });
    assert.throws(() => parsePurchaseRequests(queue, other.id));

    assert.deepEqual(await purchasing.list(lead, site.id, null), {
      error: "role_refused",
    });
    assert.deepEqual(await purchasing.detail(outsider, site.id, request.id), {
      error: "not_found",
    });
    const approved = await purchasing.decideRequest(
      reviewer,
      site.id,
      request.id,
      request.version,
      { decision: "approve", reason: null },
    );
    assert.ok("request" in approved, JSON.stringify(approved));
    assert.equal(
      parsePurchaseResponse(approved, site.id, request.id).status,
      "approved",
    );
    assert.throws(() =>
      parsePurchaseResponse(approved, site.id, fixture.job.id),
    );
    const created = await purchasing.createOrder(
      buyer,
      site.id,
      request.id,
      approved.request.version,
    );
    assert.ok("request" in created, JSON.stringify(created));
    const order = created.request.order;
    assert.ok(order);
    assert.equal(order.status, "approved");
    assert.deepEqual(created.request.available_actions, ["edit"]);

    const app = createApp({
      checkDatabase: async () => ({ version: "test" }),
      services: {
        access: h.appPool,
        auth: h.auth,
        sync: h.sync,
        purchasing,
        sites: createSitesService({ pool: h.appPool }),
        locations: createLocationsService({ pool: h.appPool }),
        people: createPeopleService({ pool: h.appPool, auth: h.auth }),
      },
    });
    const path = `http://hum.test/api/sites/${site.id}/purchase-orders/${order.id}`;
    const signedIn = await h.signIn(reviewer);
    assert.equal((await app.request(path)).status, 401);
    const read = () => app.request(path, { headers: h.bearer(signedIn.token) });
    const response = await read();
    assert.equal(response.status, 200);
    const exact = (await response.json()) as Awaited<
      ReturnType<typeof purchasing.orderDetail>
    >;
    assert.ok("order" in exact, JSON.stringify(exact));
    assert.equal(exact.order.id, order.id);
    assert.equal(exact.order.site_id, site.id);
    assert.equal(exact.request.id, request.id);
    assert.equal(exact.request.order?.id, order.id);
    assert.deepEqual(
      await purchasing.orderDetail(outsider, other.id, order.id),
      {
        error: "not_found",
      },
    );
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site_member", fixture.member.id, {
        roles: ["Technician"],
      }),
    );
    const denied = await read();
    assert.equal(denied.status, 404);
    assert.deepEqual(await denied.json(), { error: "not_found" });
    assert.deepEqual(
      await purchasing.dispatchFixture(
        buyer,
        site.id,
        request.id,
        order.version,
        true,
      ),
      { error: "role_refused" },
    );
    const stock = await h.pool.query<{ on_order: string }>(
      "SELECT on_order FROM part_bin WHERE id = $1",
      [fixture.placement.id],
    );
    assert.equal(stock.rows[0]?.on_order, "4.000");
  } finally {
    await h.close();
  }
});

test("site approval settings persist and route to a currently eligible escalation Manager", async () => {
  const {
    h,
    buyer,
    editor,
    reviewer,
    backup,
    admin,
    outsider,
    site,
    other,
    fixture,
  } = await purchasePhoneData();
  try {
    const service = () =>
      createPurchasingService({ pool: h.appPool, policy: signedInPurchasing });
    const purchasing = service();
    const app = createApp({
      checkDatabase: async () => ({ version: "test" }),
      services: {
        access: h.appPool,
        auth: h.auth,
        sync: h.sync,
        purchasing,
        sites: createSitesService({ pool: h.appPool }),
        locations: createLocationsService({ pool: h.appPool }),
        people: createPeopleService({ pool: h.appPool, auth: h.auth }),
      },
    });
    const path = `http://hum.test/api/sites/${site.id}/purchase-approval-settings`;
    const send = async (person: string, body?: object, url = path) => {
      const { token } = await h.signIn(person);
      return app.request(url, {
        method: body ? "PUT" : "GET",
        headers: { ...h.bearer(token), "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
      });
    };
    const initial = (await (await send(admin)).json()) as {
      version: number;
      limits: null;
      currency: string;
      managers: { id: string; name: string }[];
    };
    assert.equal(initial.version, 0);
    assert.equal(initial.limits, null);
    assert.deepEqual(
      initial.managers.map(({ id }) => id).sort(),
      [buyer, editor, reviewer, backup].sort(),
    );
    assert.ok(initial.managers.every(({ name }) => name.length > 0));
    assert.equal((await send(reviewer)).status, 403);
    assert.equal(
      (await send(admin, undefined, path.replace(site.id, other.id))).status,
      404,
    );
    const settings = {
      version: 0,
      currency: initial.currency,
      escalation_person_id: backup,
      limits: {
        [reviewer]: { request: "1", order: "1" },
        [backup]: { request: "100000", order: "100000" },
      },
    };
    assert.equal((await send(reviewer, settings)).status, 403);
    const otherPath = path.replace(site.id, other.id);
    assert.equal((await send(admin, settings, otherPath)).status, 404);
    assert.equal(
      (await send(admin, { ...settings, escalation_person_id: outsider }))
        .status,
      400,
    );
    assert.equal((await send(admin, settings)).status, 200);
    assert.equal((await send(admin, settings)).status, 409);
    const saved = await service().approvalSettings(admin, site.id);
    assert.deepEqual(saved, {
      ...settings,
      version: 1,
      managers: initial.managers,
    });

    const result = await service().submit(buyer, site.id, {
      part_bin_id: fixture.placement.id,
      part_vendor_id: fixture.first.id,
      units: 8,
      jobs: [],
    });
    assert.ok("request" in result, JSON.stringify(result));
    const { id, version } = result.request;
    const decision = { decision: "approve", reason: null } as const;
    assert.deepEqual(
      await service().decideRequest(reviewer, site.id, id, version, decision),
      { error: "purchase_limit" },
    );
    const { rows } = await h.pool.query<{ person_id: string }>(
      `SELECT payload->>'person_id' AS person_id FROM hum_event
       WHERE kind = 'purchase_request_needs_approval' AND record_id = $1`,
      [id],
    );
    assert.deepEqual(rows, [{ person_id: backup }]);

    const approved = await service().decideRequest(
      backup,
      site.id,
      id,
      version,
      decision,
    );
    assert.ok("request" in approved, JSON.stringify(approved));
    assert.equal(approved.request.status, "approved");
  } finally {
    await h.close();
  }
});
