import assert from "node:assert/strict";
import { test } from "node:test";
import { Hono } from "hono";
import type { Pool } from "pg";
import { createPurchasingService, denyPurchasing } from "../src/purchasing.ts";
import { mountPurchasingRoutes } from "../src/purchasing-routes.ts";
import { createRouteGate } from "../src/route-gate.ts";
import { startSyncHarness } from "./sync-harness.ts";

test("purchasing routes reject client authority and require human confirmation and versions", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const buyer = await h.person("Sam Stores");
  const site = await h.createSite(
    "Example Parts Plant",
    [buyer],
    ["Storekeeper", "Manager"],
  );
  const app = new Hono();
  const id = "11111111-1111-4111-8111-111111111111";
  // Invalid requests must never reach the service or its database: only the
  // route gate reads the caller's roles.
  const pool = {
    connect: () => assert.fail("unexpected database connection"),
  } as unknown as Pool;
  const service = createPurchasingService({ pool });
  const gate = createRouteGate(app, {
    pool: h.appPool,
    identify: async () => ({
      identity: { person_id: buyer, device_id: id, client: "phone" },
      agent: false,
    }),
    endedGuest: async (c) => c.json({ error: "signed_out" }, 401),
  });
  mountPurchasingRoutes(gate.routes, service);
  const root = `/api/sites/${site.id}/purchase-requests`;
  async function send(path: string, body: object, method = "POST") {
    const result = await app.request(`http://hum.test${path}`, {
      method,
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
    });
    assert.equal(result.status, 400);
    assert.deepEqual(await result.json(), { error: "bad_request" });
  }
  await send(root, {
    part_bin_id: id,
    part_vendor_id: id,
    units: 12,
    unit_price: "0",
  });
  await send(root, {
    part_bin_id: id,
    part_vendor_id: id,
    units: 12,
    jobs: [
      { work_order_id: id, units: 2 },
      { work_order_id: id.toUpperCase(), units: 1 },
    ],
  });
  await send(root, {
    operation_id: "the same draft",
    part_bin_id: id,
    part_vendor_id: id,
    units: 12,
  });
  await send(`${root}/${id}/decision`, {
    version: 1,
    decision: "approve",
    ceiling_minor: 90000,
  });
  await send(`${root}/${id}/order`, { version: 0 });
  await send(
    `${root}/${id}/order`,
    { version: 1, expected_date: "2028-02-30" },
    "PATCH",
  );
  await send(`${root}/${id}/order/dispatch-fixture`, {
    version: 2,
    confirmed: false,
  });
  await send(`${root}/${id}/order/dispatch-fixture`, {
    version: 2,
    confirmed: true,
    actor: id,
  });
  assert.equal(
    denyPurchasing.authorize(
      { personId: id, siteId: id, held: { company: "Admin", site: [] } },
      "dispatch_fixture",
      null,
    ),
    null,
  );
});
