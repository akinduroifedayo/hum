import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  parseOpeningQuantity,
  parseOpeningUnitCost,
} from "../src/opening-balances.ts";

describe("opening balances unit math (#1105)", () => {
  it("withholds missing costs and never invents a cost, while accepting explicit zero", () => {
    assert.deepEqual(parseOpeningUnitCost(undefined), {
      ok: false,
      reason: "missing_cost",
    });
    assert.deepEqual(parseOpeningUnitCost(null), {
      ok: false,
      reason: "missing_cost",
    });
    assert.deepEqual(parseOpeningUnitCost(""), {
      ok: false,
      reason: "missing_cost",
    });
    assert.deepEqual(parseOpeningUnitCost("   "), {
      ok: false,
      reason: "missing_cost",
    });

    assert.deepEqual(parseOpeningUnitCost(-0.01), {
      ok: false,
      reason: "invalid_cost",
    });
    assert.deepEqual(parseOpeningUnitCost("abc"), {
      ok: false,
      reason: "invalid_cost",
    });

    assert.deepEqual(parseOpeningUnitCost(0), { ok: true, value: 0 });
    assert.deepEqual(parseOpeningUnitCost("0"), { ok: true, value: 0 });
    assert.deepEqual(parseOpeningUnitCost("0.00"), { ok: true, value: 0 });
    assert.deepEqual(parseOpeningUnitCost(12.3456), {
      ok: true,
      value: 12.3456,
    });
  });

  it("validates positive opening quantities", () => {
    assert.deepEqual(parseOpeningQuantity(0), {
      ok: false,
      reason: "invalid_quantity",
    });
    assert.deepEqual(parseOpeningQuantity(-5), {
      ok: false,
      reason: "invalid_quantity",
    });
    assert.deepEqual(parseOpeningQuantity(""), {
      ok: false,
      reason: "invalid_quantity",
    });
    assert.deepEqual(parseOpeningQuantity(2.5), { ok: true, value: 2.5 });
    assert.deepEqual(parseOpeningQuantity("3"), { ok: true, value: 3 });
  });
});
