import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createRecord, withActor } from "@hum/db";
import { buildAssetTree, retirement } from "@hum/session";
import type { Change, Receipt } from "@hum/sync";
import { FaultInjectingTransport } from "@hum/sync/testing";
import {
  assetEventsOf,
  assetsOf,
  commandAsset,
  editAssets,
} from "../../mobile/src/assets/store.ts";
import { locationsOf } from "../../mobile/src/locations/store.ts";
import { startSyncHarness } from "./sync-harness.ts";

test("offline asset commands queue whole, survive restarts and lost replies, and apply once", async (t) => {
  const h = await startSyncHarness({ pageSize: 3 });
  t.after(() => h.close());
  const manager = await h.person("Dana Reyes");
  const planner = await h.person("Pat Planner");
  const site = await h.createSite("Drive Plant", [manager], ["Manager"]);
  await withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "site_member", {
      site_id: site.id,
      person_id: planner,
      roles: ["Planner"],
    }),
  );
  const other = await h.createSite("Other Plant", [manager], ["Manager"]);
  const made = await withActor(h.pool, h.admin, async (tx) => {
    const line3 = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Line 3",
    });
    const line4 = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Line 4",
    });
    const asset = (name: string, parent: string | null) =>
      createRecord(tx, "asset", {
        site_id: site.id,
        name,
        location_id: line3.id,
        parent_id: parent,
      });
    const conveyor = await asset("Main Conveyor C-3", null);
    const motor = await asset("Drive Motor M-304", conveyor.id);
    const gearbox = await asset("Gearbox G-12", motor.id);
    const pump = await asset("Vacuum Pump VP-3", null);
    const yard = await createRecord(tx, "location", {
      site_id: other.id,
      name: "Other yard",
    });
    const stray = await createRecord(tx, "asset", {
      site_id: other.id,
      name: "Elsewhere pump",
      location_id: yard.id,
    });
    return { line3, line4, conveyor, motor, gearbox, pump, stray };
  });
  const { line3, line4, conveyor, motor, gearbox, pump } = made;

  let faults: FaultInjectingTransport | undefined;
  const phone = await h.device(manager, "manager-phone", (http) => {
    faults = new FaultInjectingTransport(http, {}, 71);
    return faults;
  });
  assert.ok(faults);
  await phone.engine.syncUntilDrained();
  faults.setProfile({ offline: true });

  const shown = (id: string) => {
    const asset = assetsOf(phone.store, site.id).find((a) => a.id === id);
    assert.ok(asset, `${id} on the phone`);
    return asset;
  };
  const ok = { ok: true };
  assert.deepEqual(
    commandAsset(phone.store, site.id, conveyor.id, {
      kind: "state",
      from: "in_service",
      to: "out_of_service",
      reason: "Belt torn",
    }),
    ok,
  );
  assert.deepEqual(
    commandAsset(phone.store, site.id, conveyor.id, {
      kind: "move",
      from: { location_id: line3.id, parent_id: null },
      to: { location_id: line4.id, parent_id: null },
    }),
    ok,
  );
  assert.deepEqual(
    commandAsset(phone.store, site.id, conveyor.id, {
      kind: "move",
      from: { location_id: line4.id, parent_id: null },
      to: { location_id: line4.id, parent_id: gearbox.id },
    }),
    { ok: false, problem: "asset_move_cycle" },
  );
  assert.deepEqual(
    commandAsset(phone.store, site.id, motor.id, {
      kind: "retire",
      reason: " ",
      children: "move_up",
      child_ids: [gearbox.id],
    }),
    { ok: false, problem: "reason_blank" },
  );
  // A child added under the moved parent goes where the person sees it.
  const added = editAssets(phone.store, site.id, {
    kind: "add",
    input: {
      name: "Belt guard",
      location_id: line3.id,
      parent_id: conveyor.id,
      asset_type_id: null,
      make: null,
      model: null,
      serial_number: null,
      installed_on: null,
      field_values: {},
    },
  });
  assert.equal(added.ok, true);
  assert.ok(added.ok);
  assert.deepEqual(
    commandAsset(phone.store, site.id, motor.id, {
      kind: "retire",
      reason: "Replaced by M-305",
      children: "move_up",
      child_ids: [gearbox.id],
    }),
    ok,
  );

  const checkShown = (sync: string) => {
    assert.equal(shown(conveyor.id).state, "out_of_service");
    assert.equal(shown(conveyor.id).sync, sync);
    for (const id of [conveyor.id, motor.id, gearbox.id, added.id])
      assert.equal(shown(id).location_id, line4.id);
    assert.equal(shown(motor.id).state, "retired");
    assert.equal(shown(gearbox.id).parent_id, conveyor.id);
    assert.equal(shown(added.id).parent_id, conveyor.id);
    const tree = buildAssetTree(
      locationsOf(phone.store, site.id),
      assetsOf(phone.store, site.id),
    );
    assert.deepEqual(
      tree
        .children(conveyor.id)
        .map((a) => a.id)
        .sort(),
      [added.id, gearbox.id, motor.id].sort(),
    );
  };
  phone.store.queueSaved();
  checkShown("queued");
  for (const record of phone.store.records("asset"))
    for (const key of ["kind", "from", "to", "reason", "children", "child_ids"])
      assert.equal(key in record.data, false, `${key} leaked into the record`);
  phone.restart();
  checkShown("queued");

  // Every reply lost once, then the outbox goes again: each command applies once.
  faults.setProfile({ offline: false, dropReplyRate: 1 });
  assert.equal(await phone.engine.push(), false);
  phone.restart();
  faults.setProfile({ dropReplyRate: 0.5 });
  for (let round = 0; round < 20 && phone.store.pendingCount() > 0; round++) {
    await phone.engine.push();
    await phone.engine.pull().catch(() => false);
  }
  faults.setProfile({ dropReplyRate: 0 });
  await phone.engine.syncUntilDrained();
  checkShown("synced");
  assert.deepEqual(phone.store.outbox(), []);

  const events = await h.pool.query<{ kind: string; n: number }>(
    `SELECT kind, count(*)::int AS n FROM asset_event WHERE site_id = $1
     GROUP BY kind ORDER BY kind`,
    [site.id],
  );
  assert.deepEqual(events.rows, [
    { kind: "move", n: 1 },
    { kind: "moved_up", n: 1 },
    { kind: "moved_with_parent", n: 2 },
    { kind: "retire", n: 1 },
    { kind: "state", n: 1 },
  ]);
  const rows = await h.pool.query<{ row: Record<string, unknown> }>(
    "SELECT to_jsonb(a) AS row FROM asset a WHERE site_id = $1",
    [site.id],
  );
  for (const { row } of rows.rows)
    assert.equal("kind" in row || "child_ids" in row, false);
  const phoneEvents = assetEventsOf(phone.store, site.id);
  assert.equal(phoneEvents.length, 6);
  assert.equal(retirement(phoneEvents, motor.id)?.reason, "Replaced by M-305");
  assert.equal(retirement(phoneEvents, motor.id)?.actor_name, "Dana Reyes");

  // A stale intent: the Planner's phone moves the gearbox offline while the
  // web retires its parent. The move is refused and shows Needs review; the
  // change queued after it still applies.
  const plannerPhone = await h.device(planner, "planner-phone");
  await plannerPhone.engine.syncUntilDrained();
  assert.deepEqual(
    commandAsset(plannerPhone.store, site.id, gearbox.id, {
      kind: "move",
      from: { location_id: line4.id, parent_id: conveyor.id },
      to: { location_id: line3.id, parent_id: null },
    }),
    ok,
  );
  assert.deepEqual(
    commandAsset(plannerPhone.store, site.id, pump.id, {
      kind: "state",
      from: "in_service",
      to: "in_storage",
      reason: null,
    }),
    ok,
  );
  const answer = await h.app.request(
    `http://hum.test/api/assets/${conveyor.id}/retire`,
    {
      method: "POST",
      headers: { "content-type": "application/json", ...h.bearer(phone.token) },
      body: JSON.stringify({
        reason: "Line closed",
        children: "move_up",
        child_ids: [gearbox.id, added.id],
      }),
    },
  );
  assert.equal(answer.status, 200, await answer.clone().text());
  await plannerPhone.engine.syncUntilDrained().catch(() => {});
  const refusedMove = plannerPhone.store.refusedChanges("asset", gearbox.id);
  assert.equal(refusedMove.length, 1);
  assert.equal(refusedMove[0]?.detail, "asset_moved");
  const gearOnPlanner = assetsOf(plannerPhone.store, site.id).find(
    (a) => a.id === gearbox.id,
  );
  assert.equal(gearOnPlanner?.sync, "needs_review");
  assert.deepEqual(
    [gearOnPlanner?.location_id, gearOnPlanner?.parent_id],
    [line4.id, null],
  );
  assert.equal(
    assetsOf(plannerPhone.store, site.id).find((a) => a.id === pump.id)?.state,
    "in_storage",
  );

  // Hostile changes, sent straight to the server.
  const push = async (change: Partial<Change>): Promise<Receipt> => {
    const { receipts } = await plannerPhone.transport.push({
      changes: [
        {
          change_id: randomUUID(),
          table: "asset",
          record_id: pump.id,
          site_id: site.id,
          op: "command",
          fields: {},
          base: {},
          made_at: new Date().toISOString(),
          ...change,
        },
      ],
    });
    const receipt = receipts[0];
    assert.ok(receipt);
    return receipt;
  };
  const refusal = (receipt: Receipt) =>
    receipt.outcome === "refused"
      ? [receipt.reason, receipt.detail ?? null]
      : [receipt.outcome, null];
  assert.deepEqual(
    refusal(
      await push({
        fields: {
          kind: "retire",
          reason: "Not mine to retire",
          children: "move_up",
          child_ids: [],
        },
      }),
    ),
    ["not_allowed", null],
  );
  assert.deepEqual(
    refusal(
      await push({
        fields: {
          kind: "state",
          from: "in_storage",
          to: "in_service",
          reason: null,
          location_id: line3.id,
        },
      }),
    ),
    ["invalid", "bad_request"],
  );
  assert.deepEqual(
    refusal(
      await push({
        record_id: made.stray.id,
        fields: { kind: "state", from: "in_service", to: "in_storage" },
      }),
    ),
    ["unknown_record", null],
  );
  assert.deepEqual(
    refusal(
      await push({
        site_id: other.id,
        fields: { kind: "state", from: "in_storage", to: "in_service" },
      }),
    ),
    ["not_a_member", null],
  );
  assert.deepEqual(
    refusal(
      await push({
        op: "update",
        fields: { state: "retired" },
      }),
    ),
    ["field_not_writable", "state"],
  );
  assert.deepEqual(
    refusal(
      await push({
        table: "asset_event",
        op: "create",
        fields: { kind: "retire" },
      }),
    ),
    ["op_not_allowed", null],
  );

  // Two phones change one asset's state offline; the first to arrive stands.
  const first = await h.device(manager, "first-phone");
  const second = await h.device(planner, "second-phone");
  for (const device of [first, second]) await device.engine.syncUntilDrained();
  commandAsset(first.store, site.id, pump.id, {
    kind: "state",
    from: "in_storage",
    to: "in_service",
    reason: null,
  });
  commandAsset(second.store, site.id, pump.id, {
    kind: "state",
    from: "in_storage",
    to: "out_of_service",
    reason: "Seal leak",
  });
  await first.engine.syncUntilDrained();
  await second.engine.syncUntilDrained().catch(() => {});
  assert.equal(
    second.store.refusedChanges("asset", pump.id)[0]?.detail,
    "asset_state_changed",
  );
  const pumpRow = await h.pool.query<{ state: string }>(
    "SELECT state FROM asset WHERE id = $1",
    [pump.id],
  );
  assert.equal(pumpRow.rows[0]?.state, "in_service");
});
