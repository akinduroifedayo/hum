import assert from "node:assert/strict";
import { test } from "node:test";
import { buildAssetTree } from "@hum/session";
import {
  canOpenMoveLevel,
  initialMoveLevel,
  moveDestinationPath,
  moveLevelTargets,
} from "../src/assets/move-picker.ts";
import {
  locationChoices,
  parentChoices,
  selectLocation,
} from "../src/assets/placement.ts";
import type { AssetNode } from "../src/assets/store.ts";
import type { LocationNode } from "../src/locations/store.ts";

const location = (
  id: string,
  name: string,
  parent_id: string | null,
  code: string | null,
): LocationNode => ({
  id,
  name,
  parent_id,
  code,
  sync: "synced",
  refusal: null,
});

const asset = (
  id: string,
  location_id: string,
  rest: Partial<AssetNode> = {},
): AssetNode => ({
  id,
  name: id,
  location_id,
  parent_id: null,
  code: null,
  state: "in_service",
  asset_type_id: null,
  make: null,
  model: null,
  serial_number: null,
  installed_on: null,
  field_values: {},
  criticality: null,
  criticality_source: null,
  criticality_by: {},
  main_photo: null,
  version: 0,
  sync: "queued",
  refusal: null,
  ...rest,
});

const tree = buildAssetTree(
  [
    location("hall", "Mechanical Hall", null, "LOC-0001"),
    location("outside", "Outside", null, "LOC-0002"),
    location("line", "Line 3", "hall", null),
  ],
  [
    asset("Pump skid", "line", { code: "AST-0001" }),
    asset("Feed pump", "line", { parent_id: "Pump skid" }),
    asset("Retired pump", "line", { state: "retired" }),
    asset("Yard light", "outside"),
  ],
);

test("location picker keeps queued locations and shows their place in the tree", () => {
  assert.deepEqual(locationChoices(tree.locations), [
    { id: "hall", label: "Mechanical Hall", detail: "LOC-0001" },
    { id: "line", label: "Line 3", detail: "Mechanical Hall › No code yet" },
    { id: "outside", label: "Outside", detail: "LOC-0002" },
  ]);
});

test("parent picker offers no parent or any non-retired asset at that location", () => {
  assert.deepEqual(parentChoices(tree, "line"), [
    { id: "", label: "None" },
    { id: "Pump skid", label: "Pump skid", detail: "AST-0001" },
    { id: "Feed pump", label: "Feed pump", detail: "No code yet › Pump skid" },
  ]);
  assert.deepEqual(parentChoices(tree, "hall"), [{ id: "", label: "None" }]);
  assert.deepEqual(
    parentChoices(tree, "outside").map((row) => row.id),
    ["", "Yard light"],
  );
});

test("picking a different location clears the parent; picking the same location keeps it", () => {
  const draft = { locationId: "line", parentId: "Feed pump" };
  assert.deepEqual(selectLocation(draft, "line"), draft);
  assert.deepEqual(selectLocation(draft, "outside"), {
    locationId: "outside",
    parentId: null,
  });
});

test("Android Move starts among the current place's siblings and opens one level at a time", () => {
  const moving = asset("Pump skid", "line");
  const level = initialMoveLevel(tree, moving);
  assert.equal(level?.name, "Mechanical Hall");
  const [here] = moveLevelTargets(tree, moving, level);
  assert.equal(here?.name, "Line 3");
  assert.equal(here?.here, true);
  assert.ok(here);
  assert.equal(canOpenMoveLevel(tree, moving, here), false);
  assert.deepEqual(moveLevelTargets(tree, moving, here), []);
  assert.deepEqual(
    moveLevelTargets(tree, moving, null).map((row) => row.name),
    ["Mechanical Hall", "Outside"],
  );
});

test("Android Move offers the parent's level and writes the full path to another asset", () => {
  const moving = asset("Feed pump", "line", { parent_id: "Pump skid" });
  const [here] = moveLevelTargets(tree, moving, initialMoveLevel(tree, moving));
  assert.equal(here?.name, "Pump skid");
  assert.equal(here?.here, true);
  const [destination] = moveLevelTargets(tree, moving, {
    kind: "location",
    id: "outside",
    name: "Outside",
  });
  assert.ok(destination);
  assert.deepEqual(destination.place, {
    location_id: "outside",
    parent_id: "Yard light",
  });
  assert.equal(
    moveDestinationPath(tree, "Plant", destination),
    "Plant › Outside › Yard light",
  );
});
