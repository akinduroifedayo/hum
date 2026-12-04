import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createRecord, readAuditTrail, withActor } from "@hum/db";
import {
  buildAssetTree,
  type NewAsset,
  parseAssetDetail,
  parseAssetsView,
  parseLocationsView,
} from "@hum/session";
import { startSyncHarness } from "./sync-harness.ts";

test("asset API builds both paths and audits edits to type values", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const site = await h.createSite("Example Parts Plant", []);
  const { hall, line } = await withActor(h.pool, h.admin, async (tx) => {
    const hall = await createRecord(tx, "location", {
      name: "Packaging Hall",
      site_id: site.id,
    });
    const line = await createRecord(tx, "location", {
      name: "Line 3",
      site_id: site.id,
      parent_id: hall.id,
    });
    return { hall, line };
  });
  const result = await h.pool.query<{ id: string; field_id: string }>(
    `SELECT id, fields -> 0 ->> 'id' AS field_id FROM asset_type
     WHERE organisation_id = $1 AND name = 'Pump'`,
    [site.organisation_id],
  );
  const pump = result.rows[0];
  assert.ok(pump);
  const { token } = await h.signIn(h.admin);
  const request = async (
    path: string,
    status: number,
    method = "GET",
    body?: unknown,
  ): Promise<unknown> => {
    const answer = await h.app.request(`http://hum.test${path}`, {
      method,
      headers: { "content-type": "application/json", ...h.bearer(token) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    assert.equal(answer.status, status, await answer.clone().text());
    return answer.json();
  };
  const parseDetail = (body: unknown) => {
    assert.ok(body !== null && typeof body === "object" && "asset" in body);
    return parseAssetDetail(body.asset);
  };
  const path = `/api/sites/${site.id}/assets`;
  let parent: string | null = null;
  const chain: string[] = [];
  let leaf: NewAsset | undefined;
  for (let level = 1; level <= 6; level++) {
    const input: NewAsset = {
      id: randomUUID(),
      name: `Example pump level ${level}`,
      location_id: line.id,
      parent_id: parent,
      asset_type_id: pump.id,
      make: "Sample Pump Works",
      model: "P-410",
      serial_number: "SAMPLE-410",
      installed_on: "2024-10-16",
      field_values: { [pump.field_id]: 35.25 },
    };
    const response = parseDetail(await request(path, 201, "POST", input));
    assert.equal(response.id, input.id);
    assert.equal(response.location_id, line.id);
    assert.equal(response.parent_id, parent);
    assert.match(response.code, /^AST-\d+$/);
    assert.equal(response.state, "in_service");
    parent = response.id;
    chain.push(response.id);
    leaf = input;
  }
  assert.ok(leaf?.id);
  const id = leaf.id;
  assert.equal(parseDetail(await request(path, 200, "POST", leaf)).id, id);

  const assets = parseAssetsView(await request(path, 200));
  const places = parseLocationsView(
    await request(`/api/sites/${site.id}/locations`, 200),
  );
  const tree = buildAssetTree(places.locations, assets.assets);
  assert.deepEqual(
    tree.parents(id).map((a) => a.id),
    chain.slice(0, -1),
  );
  assert.deepEqual(
    tree.locationPath(id).map((l) => l.id),
    [hall.id, line.id],
  );

  const detailPath = `/api/assets/${id}`;
  const detail = parseDetail(await request(detailPath, 200));
  assert.equal(detail.make, "Sample Pump Works");
  assert.equal(detail.serial_number, "SAMPLE-410");
  assert.equal(detail.installed_on, "2024-10-16");
  assert.equal(detail.field_values[pump.field_id], 35.25);
  const edit = { model: "P-411", field_values: { [pump.field_id]: 48.5 } };
  const edited = parseDetail(await request(detailPath, 200, "PATCH", edit));
  assert.equal(edited.model, edit.model);
  assert.deepEqual(edited.field_values, edit.field_values);
  assert.equal(edited.code, detail.code);
  assert.equal(edited.parent_id, detail.parent_id);
  await request(detailPath, 200, "PATCH", edit);

  const trail = await readAuditTrail(h.pool, "asset", id);
  const snapshot = (value: Record<string, unknown> | null) =>
    value && { model: value.model, field_values: value.field_values };
  assert.deepEqual(
    trail.map((entry) => ({
      action: entry.action,
      actor: entry.created_by,
      before: snapshot(entry.before_value),
      after: snapshot(entry.after_value),
    })),
    [
      {
        action: "create",
        actor: h.admin,
        before: null,
        after: { model: leaf.model, field_values: leaf.field_values },
      },
      {
        action: "update",
        actor: h.admin,
        before: { model: leaf.model, field_values: leaf.field_values },
        after: edit,
      },
    ],
  );
});
