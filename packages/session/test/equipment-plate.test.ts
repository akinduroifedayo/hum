import assert from "node:assert/strict";
import { test } from "node:test";
import { equipmentPlate } from "../src/asset-picture.ts";

test("equipment plates are distinct at detail sizes and preserve standard small and custom icons", () => {
  const codes = ["01", "02", "03", "04", "05", "06", "07", "14", "18", "23"];
  assert.equal(
    new Set(codes.map((id) => equipmentPlate(id, 72))).size,
    codes.length,
  );
  for (const code of codes) {
    assert.match(equipmentPlate(code, 56) ?? "", /^M/);
    assert.equal(equipmentPlate(code, 48), undefined);
  }
  for (const code of [null, "custom", "17"])
    assert.equal(equipmentPlate(code, 88), undefined);
});
