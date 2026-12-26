import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import { createRecord, withActor } from "@hum/db";
import { pmDay } from "@hum/session";
import { applyAssetCommand } from "../src/assets.ts";
import { runPmSweep } from "../src/pms.ts";
import { startSyncHarness } from "./sync-harness.ts";

interface PmDetail {
  pm: {
    id: string;
    state: string;
    asset_state: string;
    switched_off_by_import: boolean;
  };
  open_work_order: { id: string } | null;
  outcomes: { outcome: string }[];
}

async function fixture(t: TestContext) {
  let now = new Date("2026-10-07T12:00:00Z");
  const h = await startSyncHarness({ now: () => now.getTime() });
  t.after(() => h.close());
  const { id: site } = await h.createSite("Sample Works", []);
  const planner = await h.person("Sample Planner");
  const { asset, location, imported } = await withActor(
    h.appPool,
    h.admin,
    async (tx) => {
      await createRecord(tx, "site_member", {
        site_id: site,
        person_id: planner,
        roles: ["Planner"],
      });
      const location = await createRecord(tx, "location", {
        site_id: site,
        name: "Sample Line",
      });
      const asset = await createRecord(tx, "asset", {
        site_id: site,
        location_id: location.id,
        name: "Sample Pump",
      });
      await tx.client.query("SELECT set_config('hum.source', 'import', true)");
      const imported = await createRecord(tx, "pm", {
        site_id: site,
        asset_id: asset.id,
        title: "Check imported pump seals",
        interval_days: 10,
        start_on: "2026-10-01",
        lead_days: 4,
      });
      return { asset, location, imported };
    },
  );
  const adminToken = (await h.signIn(h.admin)).token;
  const plannerToken = (await h.signIn(planner)).token;
  const pmsPath = `/api/sites/${site}/pms`;
  const request = async (
    token: string,
    path: string,
    method = "GET",
    body?: unknown,
  ) => {
    const response = await h.app.request(path, {
      method,
      headers: { ...h.bearer(token), "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return { status: response.status, data: await response.json() };
  };
  const inspect = async (id: string) => {
    const result = await request(plannerToken, `${pmsPath}/${id}`);
    assert.equal(result.status, 200);
    return result.data as PmDetail;
  };
  const stored = async (id: string) =>
    (
      await h.pool.query(
        "SELECT schedule, version, next_check_on FROM pm WHERE id=$1",
        [id],
      )
    ).rows[0];

  const assetCommand = async (id: string, command: string, body: unknown) => {
    const result = await request(
      adminToken,
      `/api/assets/${id}/${command}`,
      "POST",
      body,
    );
    assert.equal(result.status, 200, JSON.stringify(result.data));
  };
  const retire = (id: string) =>
    assetCommand(id, "retire", {
      reason: "Removed from the line",
      children: "retire",
      child_ids: [],
    });
  const restore = (id: string) =>
    assetCommand(id, "restore", { reason: "Keep for spares" });
  const switchOn = (id: string) =>
    request(plannerToken, `${pmsPath}/${id}/switch-on`, "POST");
  const stop = (name: string) =>
    withActor(h.appPool, h.admin, (tx) =>
      createRecord(tx, "asset", {
        site_id: site,
        location_id: location.id,
        name,
      }),
    );
  const importRoute = (title: string, stops: string[]) =>
    withActor(h.appPool, h.admin, async (tx) => {
      await tx.client.query("SELECT set_config('hum.source', 'import', true)");
      return createRecord(tx, "pm", {
        site_id: site,
        kind: "route",
        location_id: location.id,
        title,
        interval_days: 10,
        start_on: "2026-10-01",
        lead_days: 4,
        checkpoints: JSON.stringify(
          stops.map((asset_id) => ({
            asset_id,
            checklist: [],
            readings: [],
          })),
        ),
      });
    });
  const returnToService = async (id: string) => {
    await restore(id);
    await assetCommand(id, "state", { from: "in_storage", to: "in_service" });
  };
  return {
    h,
    site,
    stop,
    importRoute,
    returnToService,
    asset,
    imported,
    pmsPath,
    request,
    plannerToken,
    inspect,
    stored,
    retire,
    restore,
    assetCommand,
    switchOn,
    sweep: () => runPmSweep(h.appPool, now),
    setClock: (date: Date) => {
      now = date;
    },
  };
}

it("ends an imported PM retired before its first scheduler tick", async (t) => {
  const {
    h,
    asset,
    imported,
    pmsPath,
    request,
    plannerToken,
    inspect,
    stored,
    retire,
    restore,
    switchOn,
    sweep,
    setClock,
  } = await fixture(t);
  const ordinary = await request(plannerToken, pmsPath, "POST", {
    asset_id: asset.id,
    title: "Check pump guards",
    interval_days: 10,
    start_on: "2026-10-01",
    lead_days: 4,
  });
  assert.equal(ordinary.status, 201, JSON.stringify(ordinary.data));
  const ordinaryId = (ordinary.data as PmDetail).pm.id;
  assert.ok((await inspect(ordinaryId)).open_work_order);
  assert.equal((await inspect(imported.id)).pm.state, "switched_off");
  assert.equal((await stored(imported.id)).schedule, null);

  await retire(asset.id);
  const retired = await stored(imported.id);
  const ordinaryRetired = await inspect(ordinaryId);
  assert.equal(ordinaryRetired.pm.state, "ended");
  assert.equal(ordinaryRetired.open_work_order, null);
  assert.deepEqual(
    ordinaryRetired.outcomes.map((outcome) => outcome.outcome),
    ["paused"],
  );
  assert.equal((await inspect(imported.id)).pm.state, "ended");

  await restore(asset.id);
  assert.equal((await inspect(imported.id)).pm.state, "ended");
  assert.deepEqual(await switchOn(imported.id), {
    status: 409,
    data: { error: "pm_asset_retired" },
  });

  setClock(new Date("2026-11-01T12:00:00Z"));
  assert.equal(await sweep(), 0);
  assert.equal(await sweep(), 0);
  assert.equal(retired.schedule?.ended, true);
  assert.equal(retired.next_check_on, null);
  assert.deepEqual(await stored(imported.id), retired);
  const after = await inspect(imported.id);
  assert.equal(after.pm.state, "ended");
  assert.equal(after.pm.switched_off_by_import, true);
  assert.equal(after.open_work_order, null);
  assert.deepEqual(after.outcomes, []);
  assert.deepEqual(
    (
      await h.pool.query("SELECT status FROM work_order WHERE pm_id=$1", [
        imported.id,
      ])
    ).rows,
    [],
  );
  assert.deepEqual(await inspect(ordinaryId), {
    ...ordinaryRetired,
    pm: { ...ordinaryRetired.pm, asset_state: "in_storage" },
  });
});

it("ends an imported route when its last original stop retires after another stop was restored", async (t) => {
  const {
    h,
    asset,
    imported,
    stop,
    importRoute,
    inspect,
    stored,
    retire,
    returnToService,
    switchOn,
    sweep,
    setClock,
  } = await fixture(t);
  const first = await stop("Sample Fan");
  const last = await stop("Sample Conveyor");
  const route = await importRoute("Check fan and conveyor", [
    first.id,
    last.id,
  ]);
  const unrelated = await importRoute("Check conveyor and pump", [
    last.id,
    asset.id,
  ]);

  await retire(first.id);
  assert.equal((await inspect(route.id)).pm.state, "switched_off");
  assert.equal((await stored(imported.id)).schedule, null);
  assert.equal((await stored(unrelated.id)).schedule, null);
  await returnToService(first.id);
  await retire(last.id);
  assert.equal((await inspect(route.id)).pm.state, "ended");
  assert.deepEqual(await switchOn(route.id), {
    status: 409,
    data: { error: "pm_asset_retired" },
  });

  await sweep();
  setClock(new Date("2026-11-01T12:00:00Z"));
  await sweep();
  assert.equal((await inspect(route.id)).pm.state, "ended");
  assert.deepEqual((await inspect(route.id)).outcomes, []);
  assert.equal(
    (await h.pool.query("SELECT id FROM work_order WHERE pm_id=$1", [route.id]))
      .rowCount,
    0,
  );
});

it("keeps a restored stop off an imported route's first work order", async (t) => {
  const {
    h,
    asset,
    imported,
    stop,
    importRoute,
    inspect,
    stored,
    retire,
    returnToService,
    assetCommand,
    switchOn,
    sweep,
    setClock,
  } = await fixture(t);
  const retired = await stop("Sample Fan");
  const live = await stop("Sample Conveyor");
  const route = await importRoute("Check fan and conveyor", [
    retired.id,
    live.id,
  ]);

  await retire(retired.id);
  await returnToService(retired.id);
  await assetCommand(asset.id, "state", {
    from: "in_service",
    to: "out_of_service",
  });
  assert.equal((await stored(imported.id)).schedule, null);
  await sweep();
  assert.equal((await switchOn(imported.id)).status, 200);
  assert.equal((await inspect(imported.id)).pm.state, "paused");
  await assetCommand(asset.id, "state", {
    from: "out_of_service",
    to: "in_service",
  });
  assert.equal((await inspect(imported.id)).pm.state, "on");

  assert.equal((await switchOn(route.id)).status, 200);
  setClock(new Date("2026-10-10T12:00:00Z"));
  await sweep();
  const order = (await inspect(route.id)).open_work_order;
  assert.ok(order);
  const checkpoints = await h.pool.query(
    "SELECT asset_id, state FROM work_order_checkpoint WHERE work_order_id=$1 AND deleted_at IS NULL ORDER BY position",
    [order.id],
  );
  assert.deepEqual(checkpoints.rows, [
    { asset_id: retired.id, state: "dropped" },
    { asset_id: live.id, state: "active" },
  ]);
});

it("starts an imported route on the day Hum receives a late retirement", async (t) => {
  const { h, site, stop, importRoute, inspect, stored, sweep } =
    await fixture(t);
  const retired = await stop("Sample Fan");
  const live = await stop("Sample Conveyor");
  const stops = [retired.id, live.id];
  const route = await importRoute("Inspect fan and conveyor", stops);

  const received = new Date("2026-10-07T12:00:00Z");
  const madeAt = new Date("2026-09-01T12:00:00Z");
  const result = await withActor(h.appPool, h.admin, (tx) =>
    applyAssetCommand(
      tx,
      h.admin,
      retired.id,
      {
        kind: "retire",
        reason: "Fan removed offline",
        children: "retire",
        child_ids: [],
      },
      site,
      madeAt,
      received,
    ),
  );
  assert.ok("row" in result, JSON.stringify(result));
  assert.ok(
    (await stored(route.id)).schedule,
    "the retirement starts the route",
  );
  assert.deepEqual((await inspect(route.id)).outcomes, []);

  const control = await importRoute("Compare scheduler start", stops);
  assert.equal((await stored(control.id)).schedule, null);
  await sweep();
  assert.deepEqual((await inspect(route.id)).outcomes, []);
  assert.deepEqual(
    (await stored(route.id)).schedule,
    (await stored(control.id)).schedule,
  );
});
