import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  createRecord,
  type RecordFields,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  parseStockTargetSuggestion,
  stockTargetSuggestionPath,
} from "@hum/session";
import { readStockTargetSuggestion } from "../src/stock-target-suggestion.ts";
import { startSyncHarness } from "./sync-harness.ts";

test("stock targets use complete site-local days, scoped decimal movement evidence and preferred lead", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const manager = await h.person("Example Level Manager");
  const viewer = await h.person("Example Level Viewer");
  const site = await h.createSite(
    "Example Target Site",
    [manager],
    ["Manager"],
    "America/New_York",
  );
  const other = await h.createSite(
    "Example Other Target Site",
    [viewer],
    ["Viewer"],
  );
  const fixture = await withActor(h.pool, h.admin, async (tx) => {
    const part = await createRecord(tx, "part", {
      organisation_id: site.organisation_id,
      name: "Example Target Bearing",
      code: "TARGET",
      stock_unit: "each",
    });
    async function room(siteId: string, name: string) {
      return createRecord(tx, "storeroom", { site_id: siteId, name });
    }
    async function bin(siteId: string, roomId: string, name: string) {
      const slot = await createRecord(tx, "storeroom_bin", {
        site_id: siteId,
        storeroom_id: roomId,
        name,
      });
      return createRecord<RecordFields & { site_id: string }>(tx, "part_bin", {
        site_id: siteId,
        storeroom_id: roomId,
        bin_id: slot.id,
        part_id: part.id,
      });
    }
    const main = await room(site.id, "Main");
    const spare = await room(site.id, "Spare");
    const offsite = await room(other.id, "Offsite");
    const a = await bin(site.id, main.id, "A");
    const b = await bin(site.id, main.id, "B");
    const c = await bin(site.id, spare.id, "C");
    const d = await bin(other.id, offsite.id, "D");
    const vendor = await createRecord(tx, "vendor", {
      site_id: site.id,
      organisation_id: site.organisation_id,
      name: "Example Preferred Vendor",
    });
    const offer = await createRecord(tx, "part_vendor", {
      site_id: site.id,
      part_id: part.id,
      vendor_id: vendor.id,
      is_preferred: true,
      lead_time_days: 13,
      pack_size: 50,
      whole_pack_only: true,
    });
    const targets = await createRecord(tx, "part_stock_target", {
      site_id: site.id,
      part_id: part.id,
      storeroom_id: main.id,
      minimum: 9,
      maximum: 11,
    });
    return { part, main, spare, offsite, a, b, c, d, offer, targets };
  });
  const { part, main, spare, offsite, a, b, c, d, offer, targets } = fixture;
  const at = new Date("2026-11-03T04:59:59Z"); // Nov 2 in New York, Nov 3 in UTC.
  const read = async (room = main.id) => {
    const result = await readStockTargetSuggestion(
      h.pool,
      site.id,
      part.id,
      room,
      at,
    );
    assert.ok(!("error" in result));
    return parseStockTargetSuggestion(JSON.parse(JSON.stringify(result)));
  };
  async function post(
    bin: typeof a,
    madeAt: string,
    quantity: string,
    issueId: string | null = null,
  ) {
    return withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "part_movement", {
        id: randomUUID(),
        site_id: bin.site_id,
        part_id: part.id,
        part_bin_id: bin.id,
        made_at: madeAt,
        issue_id: issueId,
        cost_centre: "Example job",
        reason: "Example repair",
        quantity,
        unit_cost: "4.0000",
        amount: (Number(quantity) * 4).toFixed(4),
        receipt_unit_cost: issueId ? "4.0000" : null,
        currency: "EUR",
        no_cost: false,
      }),
    );
  }
  const first = await post(a, "2026-08-04T04:00:00Z", "3.125");
  await post(b, "2026-08-05T04:00:00Z", "1.000");
  await post(b, "2026-09-03T03:59:59Z", "1.000"); // Still block 1 locally.
  const sparse = await read();
  assert.deepEqual(
    [sparse.issueDays, sparse.activeBlocks, sparse.targets],
    [3, 1, null],
  );

  await post(b, "2026-09-03T04:00:00Z", "6.050"); // First instant of block 2.
  await post(a, "2026-11-02T04:59:59.999999Z", "1.100", first.id);
  await post(a, "2026-11-02T05:00:00Z", "80.000"); // Today, excluded.
  const older = await post(a, "2026-08-04T03:59:59.999999Z", "70.000");
  await post(c, "2026-09-04T12:00:00Z", "90.000");
  await post(d, "2026-09-04T12:00:00Z", "100.000");
  assert.equal((await read()).targets, null); // The fixture's placement is too recent.
  await withActor(h.pool, h.admin, async (tx) => {
    // The production stamp is immutable. Backdate only this disposable fixture.
    await tx.client.query(
      "ALTER TABLE part_bin DISABLE TRIGGER hum_record_stamp",
    );
    await tx.client.query("UPDATE part_bin SET created_at = $1 WHERE id = $2", [
      "2026-08-04T04:00:00Z",
      a.id,
    ]);
    await tx.client.query(
      "ALTER TABLE part_bin ENABLE TRIGGER hum_record_stamp",
    );
  });
  const result = await read();
  assert.deepEqual(result, {
    from: "2026-08-04",
    through: "2026-11-01",
    start: "2026-08-04T04:00:00.000Z",
    end: "2026-11-02T05:00:00.000Z",
    placement: "2026-08-04",
    issueDays: 4,
    activeBlocks: 2,
    netUsed: "10.075",
    leadDays: 13,
    observedAt: at.toISOString(),
    targets: { minimum: 3, maximum: 6 },
  });
  assert.equal((await read(spare.id)).targets, null);
  assert.deepEqual(
    await readStockTargetSuggestion(h.pool, site.id, part.id, offsite.id, at),
    { error: "not_found" },
  );

  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "part_vendor", offer.id, { lead_time_days: null }),
  );
  assert.equal((await read()).targets, null);
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "part_vendor", offer.id, { lead_time_days: 0 }),
  );
  assert.deepEqual((await read()).targets, { minimum: 1, maximum: 5 });

  await post(a, "2026-11-01T12:00:00Z", "12.000", older.id);
  const nonPositive = await read();
  assert.equal(nonPositive.netUsed, "-1.925");
  assert.equal(nonPositive.targets, null);

  const managerToken = (await h.signIn(manager)).token;
  const viewerToken = (await h.signIn(viewer)).token;
  const path = stockTargetSuggestionPath(site.id, part.id, main.id);
  assert.equal(
    (await h.app.request(path, { headers: h.bearer(managerToken) })).status,
    200,
  );
  assert.equal(
    (await h.app.request(path, { headers: h.bearer(viewerToken) })).status,
    404,
  );
  assert.equal(
    (
      await h.app.request(
        stockTargetSuggestionPath(other.id, part.id, offsite.id),
        { headers: h.bearer(viewerToken) },
      )
    ).status,
    403,
  );
  const { rows } = await h.pool.query(
    "SELECT minimum, maximum, version FROM part_stock_target WHERE id = $1",
    [targets.id],
  );
  assert.deepEqual(rows, [
    { minimum: "9.000", maximum: "11.000", version: targets.version },
  ]);
  const purchases = await h.pool.query(
    "SELECT 1 FROM purchase_request WHERE site_id = $1",
    [site.id],
  );
  assert.equal(purchases.rowCount, 0);
});
