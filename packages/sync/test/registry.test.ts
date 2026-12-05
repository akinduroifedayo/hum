import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SYNC_REGISTRY } from "../src/registry.ts";

describe("sync registry", () => {
  it("every table a device may write names the role permission it needs", () => {
    const writable = SYNC_REGISTRY.flatMap((t) =>
      "needs" in t ? [[t.table, t.needs]] : [],
    );
    assert.deepEqual(writable, [
      ["sync_conflict", "settleOwnConflict"],
      ["location", "editAssetsAndLocations"],
      ["asset", "editAssetsAndLocations"],
      ["label_print", "printQrLabels"],
      ["equipment_flag_photo", "flagEquipment"],
      ["equipment_flag", "flagEquipment"],
    ]);
  });

  it("a flag is raised as a create, and changes after only as whole commands (#98)", () => {
    const flag = SYNC_REGISTRY.find((t) => t.table === "equipment_flag");
    assert.ok(flag && "needs" in flag);
    assert.deepEqual(flag.ops, ["create", "command"]);
    for (const owned of [
      "status",
      "asset_id",
      "reason",
      "withdrawn",
      "site_id",
    ])
      assert.ok(!flag.writable.includes(owned), owned);
    assert.deepEqual(flag.commands, {
      edit: "flagEquipment",
      withdraw: "flagEquipment",
      add: "handleEquipmentFlag",
      attach: "handleEquipmentFlag",
      dismiss: "handleEquipmentFlag",
    });
    const photo = SYNC_REGISTRY.find((t) => t.table === "equipment_flag_photo");
    assert.ok(photo && "needs" in photo);
    assert.deepEqual(photo.ops, ["create"]);
  });

  it("a device only adds a label print, never changes one (#73)", () => {
    const print = SYNC_REGISTRY.find((t) => t.table === "label_print");
    assert.ok(print && "needs" in print);
    assert.deepEqual(print.ops, ["create"]);
    assert.ok(!print.writable.includes("site_id"));
  });

  it("a choice on a conflict, or a decision on a late entry, comes only as a whole command (#76, #77)", () => {
    const conflict = SYNC_REGISTRY.find((t) => t.table === "sync_conflict");
    assert.ok(conflict && "needs" in conflict);
    assert.deepEqual(conflict.ops, ["command"]);
    assert.deepEqual(conflict.writable, []);
    assert.deepEqual(conflict.commands, {
      settle: "settleOwnConflict",
      undo: "settleOwnConflict",
      accept: "settleAnyConflict",
      reject: "settleAnyConflict",
    });
  });

  it("a device sets an asset's place and first state only when it makes the asset", () => {
    const asset = SYNC_REGISTRY.find((t) => t.table === "asset");
    assert.ok(asset && "needs" in asset);
    assert.deepEqual(asset.createOnly, ["location_id", "parent_id", "state"]);
    assert.ok(!asset.writable.some((f) => asset.createOnly?.includes(f)));
    assert.deepEqual(asset.updateOnly, ["code"]);
    assert.ok(!asset.writable.includes("code"));
  });

  it("state, moves, retiring, restoring and scoring come only as whole commands, each with its role row", () => {
    const asset = SYNC_REGISTRY.find((t) => t.table === "asset");
    assert.ok(asset && "needs" in asset);
    assert.ok(asset.ops.includes("command"));
    assert.deepEqual(asset.commands, {
      state: "moveAsset",
      move: "moveAsset",
      retire: "retireAsset",
      restore: "retireAsset",
      score: "scoreCriticality",
    });
    assert.ok(
      ![...asset.writable, ...(asset.createOnly ?? [])].some((f) =>
        f.startsWith("criticality"),
      ),
    );
    const events = SYNC_REGISTRY.find((t) => t.table === "asset_event");
    assert.deepEqual(events?.ops, []);
  });
});
