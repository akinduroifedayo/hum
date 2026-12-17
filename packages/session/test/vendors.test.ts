import assert from "node:assert/strict";
import { test } from "node:test";
import {
  computePackOrderPreview,
  computeUnitPrice,
  expectedArrivalDate,
  isIsoDate,
} from "../src/vendors.ts";

test("pack prices preserve exact values and mark rounded unit equivalents", () => {
  assert.deepEqual(computeUnitPrice("60", 12), {
    unit_price: "5.00",
    unit_price_exact: true,
  });
  assert.deepEqual(computeUnitPrice("1.00", 8), {
    unit_price: "0.125",
    unit_price_exact: true,
  });
  assert.deepEqual(computeUnitPrice("1.00", 32), {
    unit_price: "0.03125",
    unit_price_exact: true,
  });
  assert.deepEqual(computeUnitPrice("0.03", 96), {
    unit_price: "0.0003125",
    unit_price_exact: true,
  });
  assert.deepEqual(computeUnitPrice("10.00", 3), {
    unit_price: "3.3333",
    unit_price_exact: false,
  });
  assert.throws(() => computeUnitPrice("0.001", 1), RangeError);
  assert.throws(() => computeUnitPrice("60", 0), RangeError);
});

test("pack preview uses order quantity, vendor terms and calendar days", () => {
  const terms = {
    neededStockUnits: 8,
    packSize: 12,
    lastPrice: "60",
    leadTimeDays: 2,
    orderDate: "2028-02-28",
    currentAvailable: 7,
    maximum: 15,
  };
  assert.deepEqual(computePackOrderPreview({ ...terms, wholePackOnly: true }), {
    needed_stock_units: 8,
    packs_to_order: 1,
    order_stock_units: 12,
    excess_stock_units: 4,
    total_cost: "60.00",
    unit_price: "5.00",
    unit_price_exact: true,
    expected_arrival_date: "2028-03-01",
    projected_available: 19,
    excess_over_maximum: 4,
  });
  const split = computePackOrderPreview({
    ...terms,
    wholePackOnly: false,
    packSize: 3,
    lastPrice: "10.00",
  });
  assert.equal(split.packs_to_order, null);
  assert.equal(split.order_stock_units, 8);
  assert.equal(split.total_cost, "26.67");
  assert.equal(expectedArrivalDate("2026-12-31", 1), "2027-01-01");
  assert.equal(expectedArrivalDate("2026-12-31", null), null);
  assert.equal(isIsoDate("2026-02-29"), false);
});
