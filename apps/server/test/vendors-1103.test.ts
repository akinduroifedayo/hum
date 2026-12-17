import assert from "node:assert/strict";
import { test } from "node:test";
import { createRecord, withActor } from "@hum/db";
import { parsePartVendorsList, parseVendorsList } from "@hum/session";
import { createAuditService } from "../src/audit.ts";
import { dispatchEvents } from "../src/notifications.ts";
import { startSyncHarness } from "./sync-harness.ts";

test("vendor terms, preference, scope, denials, and history follow the site and part", async () => {
  const h = await startSyncHarness();
  try {
    const manager = await h.person("Example Company Manager", "Manager");
    const storekeeper = await h.person("Example Storekeeper");
    const technician = await h.person("Example Technician");
    const other = await h.person("Example Other Storekeeper");
    const first = await h.createSite(
      "North Mill",
      [storekeeper],
      ["Storekeeper"],
    );
    const second = await h.createSite("South Mill", [other], ["Storekeeper"]);
    await withActor(h.pool, h.admin, async (tx) => {
      await createRecord(tx, "site_member", {
        site_id: first.id,
        person_id: technician,
        roles: ["Technician"],
      });
    });
    const tokens = new Map<string, string>();

    async function request<T>(
      person: string,
      path: string,
      status: number,
      method = "GET",
      body?: unknown,
    ): Promise<T> {
      let token = tokens.get(person);
      if (!token) {
        token = (await h.signIn(person)).token;
        tokens.set(person, token);
      }
      const response = await h.app.request(
        `http://hum.test/api/sites/${path}`,
        {
          method,
          headers: {
            ...h.bearer(token),
            "content-type": "application/json",
            origin: "https://hum.example.test",
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        },
      );
      const result = await response.json();
      assert.equal(
        response.status,
        status,
        `${method} ${path}: ${JSON.stringify(result)}`,
      );
      return result as T;
    }

    const firstVendors = `${first.id}/vendors`;
    await request(technician, firstVendors, 403, "POST", { name: "Example" });
    await request(storekeeper, firstVendors, 403, "POST", {
      name: "Example Shared",
      scope: "shared",
    });
    await request(other, firstVendors, 404);
    const { vendor: local } = await request<{ vendor: { id: string } }>(
      storekeeper,
      firstVendors,
      201,
      "POST",
      { name: "Example Local" },
    );
    const { vendor: shared } = await request<{ vendor: { id: string } }>(
      manager,
      firstVendors,
      201,
      "POST",
      { scope: "shared", name: "Example Shared" },
    );
    await request(storekeeper, `${firstVendors}/${shared.id}`, 403, "PATCH", {
      name: "Example Denied Rename",
    });
    const atSecond = parseVendorsList(
      await request(other, `${second.id}/vendors`, 200),
    );
    assert.deepEqual(
      atSecond.vendors.map((vendor) => [vendor.id, vendor.scope]),
      [[shared.id, "shared"]],
    );
    await request(other, `${second.id}/vendors/${local.id}`, 404);

    const { part } = await request<{ part: { id: string } }>(
      manager,
      `${first.id}/parts`,
      201,
      "POST",
      { scope: "shared", name: "Return filter", stock_unit: "each" },
    );
    const terms = (site: string) => `${site}/parts/${part.id}/vendors`;
    await request(other, terms(second.id), 404, "POST", {
      vendor_id: local.id,
    });
    await request(technician, terms(first.id), 403, "POST", {
      vendor_id: local.id,
    });
    const { part_vendor: localTerms } = await request<{
      part_vendor: { id: string };
    }>(storekeeper, terms(first.id), 201, "POST", {
      vendor_id: local.id,
      is_preferred: true,
      pack_size: 12,
      last_price: "60.00",
      lead_time_days: 2,
    });
    const { part_vendor: sharedTerms } = await request<{
      part_vendor: { id: string };
    }>(storekeeper, terms(first.id), 201, "POST", {
      vendor_id: shared.id,
      pack_size: 4,
      last_price: "30.00",
      lead_time_days: 6,
    });
    await request(storekeeper, terms(first.id), 409, "POST", {
      vendor_id: shared.id,
      is_preferred: true,
    });
    const comparison = `${terms(first.id)}?order_date=2028-02-28&needed=8&available=7&maximum=15`;
    const list = parsePartVendorsList(
      await request(technician, comparison, 200),
    );
    assert.deepEqual(
      list.vendors.map((vendor) => [
        vendor.vendor_id,
        vendor.is_preferred,
        vendor.unit_price,
        vendor.expected_arrival_date,
      ]),
      [
        [local.id, true, "5.00", "2028-03-01"],
        [shared.id, false, "7.50", "2028-03-05"],
      ],
    );
    assert.equal(list.vendors[0]?.order_preview?.excess_over_maximum, 4);
    assert.equal(list.vendors[0]?.order_preview?.total_cost, "60.00");
    assert.deepEqual(
      parsePartVendorsList(await request(other, terms(second.id), 200)).vendors,
      [],
    );
    await request(other, terms(second.id), 201, "POST", {
      vendor_id: shared.id,
      is_preferred: true,
      pack_size: 1,
      last_price: "9.00",
    });

    await Promise.all([
      request(
        storekeeper,
        `${terms(first.id)}/${localTerms.id}`,
        200,
        "PATCH",
        { is_preferred: true },
      ),
      request(
        storekeeper,
        `${terms(first.id)}/${sharedTerms.id}`,
        200,
        "PATCH",
        { is_preferred: true },
      ),
    ]);
    await request(
      storekeeper,
      `${terms(first.id)}/${sharedTerms.id}`,
      200,
      "PATCH",
      {
        is_preferred: true,
        last_price: "1.00",
        pack_size: 32,
      },
    );
    const updated = parsePartVendorsList(
      await request(storekeeper, comparison, 200),
    );
    assert.deepEqual(
      updated.vendors.map((vendor) => [
        vendor.vendor_id,
        vendor.is_preferred,
        vendor.unit_price,
      ]),
      [
        [shared.id, true, "0.03125"],
        [local.id, false, "5.00"],
      ],
    );

    const audit = createAuditService({ pool: h.pool });
    const atFirst = await audit.page(manager, first.id, {
      table: "part",
      record: part.id,
    });
    assert.ok("entries" in atFirst);
    assert.ok(
      atFirst.entries.some(
        (entry) =>
          entry.kind === "Parts" &&
          entry.table === "part_vendor" &&
          entry.activityKind === "Field edits",
      ),
    );
    const localHistoryAtSecond = await audit.page(other, second.id, {
      table: "vendor",
      record: local.id,
    });
    assert.deepEqual(localHistoryAtSecond, { error: "not_found" });
    const sharedHistoryAtSecond = await audit.page(other, second.id, {
      table: "vendor",
      record: shared.id,
    });
    assert.ok("entries" in sharedHistoryAtSecond);
    assert.ok(
      sharedHistoryAtSecond.entries.some((entry) => entry.table === "vendor"),
    );

    await request(
      storekeeper,
      `${terms(first.id)}/${localTerms.id}`,
      200,
      "DELETE",
    );
    const events = await h.pool.query(
      `SELECT kind, site_id, payload ->> 'action' AS action
       FROM hum_event WHERE record_id = ANY($1::uuid[])
         AND kind IN ('vendor_created', 'part_vendor_updated')`,
      [[local.id, shared.id, part.id]],
    );
    assert.ok(
      events.rows.some(
        (event) => event.kind === "vendor_created" && event.site_id === null,
      ),
    );
    assert.ok(
      events.rows.some(
        (event) =>
          event.kind === "vendor_created" && event.site_id === first.id,
      ),
    );
    assert.ok(
      events.rows.some(
        (event) => event.action === "removed" && event.site_id === first.id,
      ),
    );
    assert.deepEqual(await dispatchEvents(h.pool), []);
    assert.deepEqual(await dispatchEvents(h.pool), []);
    const deliveries = await h.pool.query(
      `SELECT id FROM hum_event WHERE kind IN ('vendor_created', 'part_vendor_updated') AND dispatched_at IS NULL`,
    );
    assert.deepEqual(deliveries.rows, []);
  } finally {
    await h.close();
  }
});
