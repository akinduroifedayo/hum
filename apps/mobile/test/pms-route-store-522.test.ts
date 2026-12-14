import assert from "node:assert/strict";
import { it } from "node:test";
import { pmSkipTarget, routeView } from "@hum/session";
import { pmNodesOf, skipPmCycle } from "../src/pms/store.ts";
import { checklistOf } from "../src/work-orders/checklist.ts";
import { completeCheckpoint } from "../src/work-orders/route-run.ts";
import {
  assetId,
  checkpointRows,
  me,
  names,
  ORDER,
  openStore,
  orderRow,
  outcomeRow,
  pmRow,
  pull,
  ROUTE,
  routesOf,
  SITE,
  uuid,
} from "./route-phone-522-samples.ts";

it("reads a route with its place, stops and paused asset, apart from asset PMs", () => {
  const store = openStore([pmRow()]);
  assert.deepEqual(pmNodesOf(store, SITE), [], "a route is no asset PM");
  const [route] = routesOf(store);
  assert.deepEqual(route?.pm.location?.path, ["Packaging", "Line 3"]);
  assert.deepEqual(
    route?.pm.stops.map((s) => [s.position, s.asset_code, s.place?.name]),
    [
      [1, "CV-1", "Line 3"],
      [2, "AC-2", "Line 3"],
      [3, "LB-3", "Line 3"],
      [4, "GB-4", "Line 3"],
    ],
  );
  assert.equal(route?.pm.stops[2]?.asset_state, "out_of_service");
  assert.equal(route?.pm.open_work_order, null);
  assert.equal(route?.sync, "synced");
  store.close();
});

it("opens without its location or an asset's row", () => {
  const store = openStore([pmRow()]);
  const [route] = routesOf(store, { path: () => null, assets: [] });
  assert.equal(route?.pm.location, null);
  assert.equal(route?.pm.stops.length, 4);
  assert.equal(route?.pm.stops[0]?.asset_name, null);
  store.close();
});

it("says when a Retired asset left the route", () => {
  const store = openStore([pmRow()]);
  const base = names(store);
  const [route] = routesOf(store, {
    assets: base.assets.map((a) =>
      a.id === assetId(3) ? { ...a, state: "retired" as const } : a,
    ),
    retiredAt: new Map([[assetId(3), "2026-12-02T15:00:00.000Z"]]),
  });
  assert.equal(route?.pm.stops[2]?.retired_at, "2026-12-02T15:00:00.000Z");
  store.close();
});

it("counts a stop finished offline in its open order's progress", () => {
  const store = openStore([pmRow(), orderRow(), ...checkpointRows()]);
  const open = () => routesOf(store)[0]?.pm.open_work_order;
  assert.equal(open()?.code, "WO-2531");
  assert.equal(open()?.assigned_to, "Dana Reyes");
  assert.deepEqual(
    [
      open()?.progress?.done,
      open()?.progress?.left_out,
      open()?.progress?.total,
    ],
    [0, 1, 4],
  );
  const order = { id: ORDER, site_id: SITE, status: "in_progress" as const };
  assert.ok(
    completeCheckpoint(
      store,
      order,
      checklistOf(store, order, me),
      uuid(101),
      "2026-12-14T16:00:00.000Z",
      me,
    ).ok,
  );
  assert.equal(open()?.progress?.done, 1);
  store.close();
});

it("keeps its cycles newest first, with the stops' counts and who skipped", () => {
  const store = openStore([
    pmRow({ cycle_index: 3 }),
    outcomeRow(700),
    outcomeRow(701, {
      cycle_index: 2,
      due_on: "2026-12-14",
      outcome: "skipped",
      reason: "Line 3 down for the changeover",
      checkpoints: [],
      created_by: me.id,
    }),
  ]);
  const [route] = routesOf(store);
  assert.deepEqual(
    route?.history.map((o) => [o.cycle_index, o.outcome]),
    [
      [2, "skipped"],
      [1, "on_time"],
    ],
  );
  assert.equal(route?.pm.last_outcome?.skipped_by_name, "Dana Reyes");
  assert.equal(route?.history[1]?.counts.on_time, 2);
  assert.equal(route?.history[1]?.counts.late, 1);
  store.close();
});

it("shows an offline skip of the cycle, then drops it when Hum's copy arrives", () => {
  const store = openStore([pmRow()]);
  const [route] = routesOf(store);
  assert.ok(route);
  const target = pmSkipTarget(routeView(route.pm, 0.1));
  assert.ok(target);
  assert.ok(skipPmCycle(store, ROUTE, target, "Changeover", false).ok);
  assert.equal(routesOf(store)[0]?.sync, "saved_on_device");
  assert.equal(routesOf(store)[0]?.skip?.reason, "Changeover");
  pull(store, [pmRow({ deleted_at: "2026-12-14T00:00:00.000Z", version: 2 })]);
  assert.deepEqual(routesOf(store), [], "a removed route is gone");
  store.close();
});
