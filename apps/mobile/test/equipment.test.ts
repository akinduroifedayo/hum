import assert from "node:assert/strict";
import { test } from "node:test";
import { equipmentIndex } from "../src/assets/equipment.ts";

const stopped = {
  id: "int1",
  site_id: "plant",
  asset_id: "pump",
  work_order_id: "current",
  version: 1,
  stopped_at: "2026-12-21T06:12:00Z",
  restarted_at: null,
  planned: "unknown",
  start_uncertain: false,
} as const;
const pump = {
  id: "pump",
  name: "Pump",
  code: "AST-2",
  sync: "synced",
  state: "in_service",
  downtime: stopped,
} as const;
const dryer = {
  id: "dryer",
  name: "Dryer",
  code: "AST-10",
  sync: "synced",
  state: "out_of_service",
  downtime: {
    ...stopped,
    asset_id: "dryer",
    restarted_at: "2026-12-21T07:22:00Z",
  },
} as const;
const rows = [
  dryer,
  {
    ...pump,
    id: "motor",
    name: "Motor",
    state: "retired",
    sync: "needs_review",
    code: null,
    downtime: null,
  },
  pump,
] as const;

test("equipment keeps live stops, asset state and review separate in natural code order", () => {
  const { groups, open } = equipmentIndex(rows, undefined);
  assert.deepEqual(
    groups.all.map((row) => row.id),
    ["pump", "dryer", "motor"],
  );
  assert.deepEqual(groups.stopped, [pump]);
  assert.deepEqual(groups.out_of_service, [dryer]);
  assert.deepEqual(groups.review, groups.retired);
  assert.equal(groups.review[0]?.id, "motor");
  assert.deepEqual(groups.work, []);
  assert.equal(open.size, 0);
});

test("work here counts direct open jobs through review without double counting parents", () => {
  const { groups, open } = equipmentIndex(rows, [
    { asset_id: "pump", status: "scheduled" },
    { asset_id: "pump", status: "complete" },
    { asset_id: "dryer", status: "closed" },
    { asset_id: "dryer", status: "cancelled" },
    { asset_id: null, status: "approved" },
  ]);
  assert.deepEqual(groups.work, [pump]);
  assert.deepEqual([...open], [["pump", 2]]);
});
