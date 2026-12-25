import assert from "node:assert/strict";
import { test } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import type { AuditPage } from "@hum/session";
import { purchasePhoneData } from "./purchase-phone-data.ts";

test("a stock, cost or fit change is named by its part", async (t) => {
  const { h, buyer, site, fixture } = await purchasePhoneData();
  t.after(() => h.close());
  const { part, placement } = fixture;
  await withActor(h.pool, h.admin, async (tx) => {
    await updateRecord(tx, "part_bin", placement.id, { on_order: 9 });
    await updateRecord(tx, "site", site.id, { currency: "USD" });
    await createRecord(tx, "part_site_cost", {
      site_id: site.id,
      part_id: part.id,
      currency: "USD",
      on_hand: "10",
      stock_value: "40",
      average_cost: "4",
      has_cost_basis: true,
    });
    const line = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Example Line",
    });
    const asset = await createRecord(tx, "asset", {
      site_id: site.id,
      name: "Example Valve",
      code: "EX-VALVE",
      location_id: line.id,
    });
    await createRecord(tx, "asset_part", {
      site_id: site.id,
      asset_id: asset.id,
      part_id: part.id,
    });
  });
  const { token } = await h.signIn(buyer);
  const read = async (query: string) => {
    const res = await h.app.request(`/api/sites/${site.id}/audit?${query}`, {
      headers: h.bearer(token),
    });
    assert.equal(res.status, 200);
    return ((await res.json()) as AuditPage).entries;
  };
  const activity = await read(`table=part&record=${part.id}`);
  // The part, its placement made and changed, its cost, its fit, two offers.
  assert.equal(activity.length, 7, JSON.stringify(activity));
  for (const entry of activity)
    assert.deepEqual(
      { recordId: entry.recordId, name: entry.name },
      { recordId: part.id, name: "Return Seal" },
    );
  // The site's own trail names them the same way.
  const unnamed = (await read("kind=Parts")).filter(
    (entry) => entry.name === "Unknown record",
  );
  assert.deepEqual(unnamed, []);
});
