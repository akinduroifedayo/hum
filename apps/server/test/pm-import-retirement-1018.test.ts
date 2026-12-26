import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import { createRecord, withActor } from "@hum/db";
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
  return {
    h,
    site,
    location,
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

it("ends an imported route when its last stop retires before the first tick", async (t) => {
  const {
    h,
    site,
    location,
    asset,
    imported,
    inspect,
    stored,
    retire,
    restore,
    assetCommand,
    switchOn,
    sweep,
  } = await fixture(t);
  const { second, third, endedRoute, liveRoute } = await withActor(
    h.appPool,
    h.admin,
    async (tx) => {
      const stop = (name: string) =>
        createRecord(tx, "asset", {
          site_id: site,
          location_id: location.id,
          name,
        });
      const second = await stop("Sample Fan");
      const third = await stop("Sample Conveyor");
      await tx.client.query("SELECT set_config('hum.source', 'import', true)");
      const route = (title: string, stops: string[]) =>
        createRecord(tx, "pm", {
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
      return {
        second,
        endedRoute: await route("Check pump and fan", [second.id, third.id]),
        liveRoute: await route("Check fan and pump seals", [
          second.id,
          asset.id,
        ]),
        third,
      };
    },
  );
  await retire(second.id);
  assert.equal((await stored(endedRoute.id)).schedule, null);
  assert.equal((await stored(liveRoute.id)).schedule, null);
  await retire(third.id);
  const retired = await stored(endedRoute.id);
  await restore(second.id);
  assert.equal((await inspect(endedRoute.id)).pm.state, "ended");
  assert.deepEqual(await switchOn(endedRoute.id), {
    status: 409,
    data: { error: "pm_asset_retired" },
  });

  await retire(second.id);
  await assetCommand(asset.id, "state", {
    from: "in_service",
    to: "out_of_service",
  });
  assert.equal((await stored(liveRoute.id)).schedule, null);
  assert.equal((await stored(imported.id)).schedule, null);
  assert.equal(await sweep(), 2);
  assert.equal((await stored(liveRoute.id)).schedule?.ended, false);
  assert.equal((await stored(imported.id)).schedule?.ended, false);
  assert.equal((await switchOn(imported.id)).status, 200);
  assert.equal((await inspect(imported.id)).pm.state, "paused");
  await assetCommand(asset.id, "state", {
    from: "out_of_service",
    to: "in_service",
  });
  assert.equal((await inspect(imported.id)).pm.state, "on");
  assert.equal(retired.schedule?.ended, true);
  assert.equal(retired.next_check_on, null);
  assert.deepEqual(await stored(endedRoute.id), retired);
  assert.equal(await sweep(), 0);
});
