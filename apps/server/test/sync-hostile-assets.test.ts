import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import { buildAssetTree, parseAssetTypesView } from "@hum/session";
import type { Json } from "@hum/sync";
import { FaultInjectingTransport } from "@hum/sync/testing";
import {
  type CacheScope,
  typesCache,
} from "../../mobile/src/asset-types/cache.ts";
import { assetsOf, editAssets } from "../../mobile/src/assets/store.ts";
import { addLocation, locationsOf } from "../../mobile/src/locations/store.ts";
import { createApp } from "../src/app.ts";
import { createAssetTypesService } from "../src/asset-types.ts";
import { services, startSyncHarness } from "./sync-harness.ts";

function openCatalog(file: string, scope: CacheScope) {
  const sql = new DatabaseSync(file);
  sql.exec(
    "CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
  );
  return {
    catalog: typesCache(
      {
        get: (key) => {
          const row = sql
            .prepare("SELECT value FROM kv WHERE key = ?")
            .get(key);
          return typeof row?.value === "string" ? row.value : null;
        },
        set: (key, value) =>
          sql.prepare("REPLACE INTO kv VALUES (?, ?)").run(key, value),
      },
      scope,
    ),
    close: () => sql.close(),
  };
}

test("offline asset depth, restart and lost reply preserve a six-level chain and exact audit", async (t) => {
  const h = await startSyncHarness({ pageSize: 2 });
  t.after(() => h.close());
  const planner = await h.person("Asset Planner");
  const viewer = await h.person("Asset Viewer", "Viewer");
  const site = await h.createSite("Drive Plant", [planner], ["Planner"]);

  let faults: FaultInjectingTransport | undefined;
  const phone = await h.device(planner, "asset-planner", (http) => {
    faults = new FaultInjectingTransport(http, {}, 70);
    return faults;
  });
  assert.ok(faults);
  assert.equal(await phone.engine.pull(), true);

  const typeApp = createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: {
      ...services(h.appPool),
      assetTypes: createAssetTypesService({ pool: h.appPool }),
    },
  });
  const base = "https://hum.test";
  const response = await typeApp.request(
    `${base}/api/sites/${site.id}/asset-types?archived=include`,
    { headers: h.bearer(phone.token) },
  );
  assert.equal(response.status, 200);
  const catalog = parseAssetTypesView(await response.json());
  const file = `${phone.dbPath}.types`;
  const scope = { server: base, personId: planner, siteId: site.id };
  const firstCache = openCatalog(file, scope);
  firstCache.catalog.saveList(catalog, Date.now());
  firstCache.close();

  faults.setProfile({ offline: true });
  const offlineCache = openCatalog(file, scope);
  const motor = offlineCache.catalog
    .list()
    ?.value.types.find((type) => type.name === "Motor");
  const voltage = motor?.fields.find((field) => field.name === "Voltage");
  assert.ok(motor && voltage);
  offlineCache.close();

  const hall = addLocation(phone.store, site.id, "Mechanical Hall", null);
  assert.equal(hall.ok, true);
  const line = addLocation(phone.store, site.id, "Line 3", hall.id);
  assert.equal(line.ok, true);
  const ids: string[] = [];
  for (let level = 1; level <= 6; level++) {
    const added = editAssets(phone.store, site.id, {
      kind: "add",
      input: {
        name: `Drive level ${level}`,
        location_id: level === 1 ? line.id : hall.id,
        parent_id: ids.at(-1) ?? null,
        state: level === 6 ? "in_storage" : "in_service",
        make: "Example Drives",
        model: null,
        serial_number: null,
        installed_on: null,
        asset_type_id: motor.id,
        field_values: { [voltage.id]: 240 },
      },
    });
    assert.equal(added.ok, true);
    ids.push(added.id);
    assert.deepEqual(
      editAssets(phone.store, site.id, {
        kind: "edit",
        id: added.id,
        changes: {
          name: `Drive stage ${level}`,
          model: `Model ${level}`,
          serial_number: `SN-${level}`,
          installed_on: "2026-01-12",
          field_values: { [voltage.id]: 480 },
        },
      }),
      { ok: true, id: added.id },
    );
  }
  const leaf = ids.at(-1);
  assert.ok(leaf);
  phone.store.queueSaved();
  assert.equal(await phone.engine.push(), false);
  assert.equal(phone.store.pendingCount(), 14);
  phone.restart();

  const localTree = () =>
    buildAssetTree(
      locationsOf(phone.store, site.id),
      assetsOf(phone.store, site.id),
    );
  const checkTree = (code: (level: number) => string | null, sync: string) => {
    const tree = localTree();
    let next = tree.roots(line.id);
    for (let i = 0; i < ids.length; i++) {
      assert.equal(next.length, 1);
      const asset = next[0];
      assert.ok(asset);
      assert.equal(asset.id, ids[i]);
      assert.equal(asset.code, code(i + 1));
      assert.equal(asset.sync, sync);
      assert.equal(
        asset.location_id,
        line.id,
        "each child inherits the parent's location",
      );
      assert.equal(asset.name, `Drive stage ${i + 1}`);
      assert.equal(asset.model, `Model ${i + 1}`);
      assert.equal(asset.field_values[voltage.id], 480);
      next = tree.children(asset.id);
    }
    assert.deepEqual(next, []);
    assert.equal(tree.countIn(hall.id), 6);
    assert.equal(tree.depth(leaf), 5);
    assert.deepEqual(
      tree.locationPath(leaf).map((location) => location.id),
      [hall.id, line.id],
    );
    assert.deepEqual(
      tree.parents(leaf).map((parent) => parent.id),
      ids.slice(0, -1),
    );
    assert.deepEqual(
      tree.search("drive stage 6", 5).map((hit) => hit.asset.id),
      [leaf],
    );
    assert.equal(tree.get(leaf)?.state, "in_storage");
  };
  checkTree(() => null, "queued");
  assert.equal(phone.store.pendingCount(), 14);

  faults.setProfile({ offline: false, dropReplyRate: 1 });
  assert.equal(await phone.engine.push(), false);
  assert.equal(faults.stats.droppedReplies, 1);
  phone.restart();
  faults.setProfile({ dropReplyRate: 0 });
  await phone.engine.syncUntilDrained();
  checkTree((n) => `AST-${String(n).padStart(4, "0")}`, "synced");
  assert.deepEqual(
    localTree()
      .search("AST-0006", 5)
      .map((hit) => hit.asset.id),
    [leaf],
  );
  assert.equal(phone.store.pendingCount(), 0);
  assert.deepEqual(phone.store.outbox(), []);

  const audit = await h.pool.query<{
    record_id: string;
    action: string;
    created_by: string;
    before_value: Record<string, Json> | null;
    after_value: Record<string, Json>;
  }>(
    "SELECT record_id, action, created_by, before_value, after_value FROM audit_entry WHERE table_name = 'asset' AND site_id = $1 ORDER BY id",
    [site.id],
  );
  assert.equal(audit.rows.length, 12);
  for (const [i, id] of ids.entries()) {
    const entries = audit.rows.filter((row) => row.record_id === id);
    const [create, update] = entries;
    assert.deepEqual(
      entries.map((row) => [row.action, row.created_by]),
      [
        ["create", planner],
        ["update", planner],
      ],
    );
    assert.equal(create?.before_value, null);
    assert.equal(create?.after_value.name, `Drive level ${i + 1}`);
    assert.equal(create?.after_value.parent_id, ids[i - 1] ?? null);
    assert.equal(create?.after_value.location_id, line.id);
    assert.deepEqual(create?.after_value.field_values, { [voltage.id]: 240 });
    assert.deepEqual(update?.before_value, create?.after_value);
    assert.equal(update?.after_value.name, `Drive stage ${i + 1}`);
    assert.equal(update?.after_value.model, `Model ${i + 1}`);
    assert.equal(update?.after_value.serial_number, `SN-${i + 1}`);
    assert.equal(update?.after_value.installed_on, "2026-01-12");
    assert.deepEqual(update?.after_value.field_values, { [voltage.id]: 480 });
  }

  const reader = await h.device(viewer, "asset-viewer");
  assert.equal(await reader.engine.pull(), true);
  assert.equal(assetsOf(reader.store, site.id).length, 6);
  reader.store.update("asset", leaf, { name: "Viewer’s offline rename" });
  await reader.engine.syncUntilDrained();
  assert.equal(reader.store.recordSyncState("asset", leaf), "needs_review");
  const viewerReceipt = reader.store.outbox()[0]?.receipt;
  assert.equal(viewerReceipt?.outcome, "refused");
  if (viewerReceipt?.outcome === "refused")
    assert.equal(viewerReceipt.reason, "not_allowed");

  const retired = await withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "asset", {
      site_id: site.id,
      name: "Late change test",
      location_id: line.id,
    }),
  );
  assert.equal(await phone.engine.pull(), true);
  assert.deepEqual(
    editAssets(phone.store, site.id, {
      kind: "edit",
      id: retired.id,
      changes: { make: "Offline make" },
    }),
    { ok: true, id: retired.id },
  );
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "asset", retired.id, { state: "retired" }),
  );
  const [lateEdit] = phone.store.outbox();
  await phone.engine.syncUntilDrained();
  const entry = await h.pool.query<{ id: string; late_reason: string }>(
    "SELECT id, late_reason FROM sync_conflict WHERE route = 'review_queue' AND change_id = $1",
    [lateEdit?.change.change_id],
  );
  assert.equal(entry.rows[0]?.late_reason, "retired");
  assert.equal(phone.store.notApplied().length, 0);
  assert.equal(
    phone.store.record("sync_conflict", entry.rows[0]?.id ?? "")?.data.status,
    "open",
  );
  const retiredLocal = localTree().get(retired.id);
  assert.equal(retiredLocal?.state, "retired");
  assert.equal(retiredLocal?.make, null);
  assert.equal(retiredLocal?.sync, "synced");
  assert.deepEqual(
    editAssets(phone.store, site.id, {
      kind: "edit",
      id: retired.id,
      changes: { make: "A new edit" },
    }),
    { ok: false, problem: "asset_retired" },
  );
  const current = await h.pool.query(
    "SELECT name, make FROM asset WHERE id IN ($1, $2) ORDER BY name",
    [leaf, retired.id],
  );
  assert.deepEqual(current.rows, [
    { name: "Drive stage 6", make: "Example Drives" },
    { name: "Late change test", make: null },
  ]);
});
