import assert from "node:assert/strict";
import { test } from "node:test";
import { planPurchaseReceipt } from "../src/purchase-receipt-stock.ts";

test("damaged and excess stock never change outstanding or inventory value", () => {
  const book = { onHand: 2000n, value: 80_000n, average: 40_000n };
  const plan = planPurchaseReceipt(
    { packs: 2, looseUnits: 0, damagedUnits: 2 },
    { packSize: 6, packPrice: "30.00", outstanding: 12 },
    book,
    [],
  );
  assert.equal(plan?.remaining, 2);
  assert.equal(plan?.accepted, 10);
  assert.equal(plan?.posting?.onHand, "12.000");
  assert.equal(plan?.posting?.value, "58.0000");
  assert.equal(plan?.posting?.average, "4.8333");
  assert.equal(plan?.posting?.variance, "0.0000");

  const extra = planPurchaseReceipt(
    { packs: 2, looseUnits: 2, damagedUnits: 0 },
    { packSize: 6, packPrice: "30.00", outstanding: 12 },
    book,
    [],
  );
  assert.equal(extra?.excess, 2);
  assert.equal(extra?.accepted, 12);
  assert.equal(extra?.posting?.receiptValue, "60.0000");

  const damaged = planPurchaseReceipt(
    { packs: 0, looseUnits: 2, damagedUnits: 2 },
    { packSize: 6, packPrice: "30.00", outstanding: 2 },
    book,
    [],
  );
  assert.equal(damaged?.remaining, 2);
  assert.equal(damaged?.posting, null);
});

test("site-negative receipt settles FIFO at original costs and reconciles the books", () => {
  const charges = 160_000n;
  const pendingCharges = 150_000n;
  const holes = [
    { issue: "older", remaining: 2000n, unitCost: 80_000n },
    { issue: "newer", remaining: 3000n, unitCost: 50_000n },
  ];
  const receipt = planPurchaseReceipt(
    { packs: 0, looseUnits: 3, damagedUnits: 0 },
    { packSize: 3, packPrice: "30.00", outstanding: 3 },
    { onHand: -5000n, value: -310_000n, average: null },
    holes,
  );
  assert.deepEqual(receipt?.posting, {
    onHand: "-2.000",
    value: "-10.0000",
    average: "10.0000",
    receiptValue: "30.0000",
    variance: "9.0000",
    filled: [
      { issue: "older", remaining: 0n },
      { issue: "newer", remaining: 2000n },
    ],
  });
  assert.equal(300_000n, -100_000n + charges + pendingCharges + 90_000n);
  assert.deepEqual(
    holes.map((hole) => hole.remaining),
    [2000n, 3000n],
  );
});

test("whole pack rounding stays out of variance on units that did not fill a hole", () => {
  const plan = planPurchaseReceipt(
    { packs: 1, looseUnits: 0, damagedUnits: 0 },
    { packSize: 3, packPrice: "1.00", outstanding: 3 },
    { onHand: -1000n, value: -3333n, average: 3333n },
    [{ issue: "older", remaining: 1000n, unitCost: 3333n }],
  );
  assert.equal(plan?.posting?.value, "0.6667");
  assert.equal(plan?.posting?.variance, "0.0000");
});
