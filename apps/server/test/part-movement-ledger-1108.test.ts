import assert from "node:assert/strict";
import { test } from "node:test";
import { reconcileCloseOutParts } from "../src/part-close-out.ts";
import { parsePartMovement } from "../src/part-movement-input.ts";
import {
  costPartIssue,
  costPartReceipt,
  costPartReturn,
  type PartCostBook,
} from "../src/part-movement-ledger.ts";

const empty: PartCostBook = { onHand: 0n, value: 0n, average: null };

test("historical receipts set site arrival price and fill the oldest negative layer at original cost", () => {
  const original = costPartReceipt(
    empty,
    5000n,
    { receiptUnitCost: 100_000n, receiptValue: 500_000n },
    [],
  );
  // The first issue is from a different, empty bin. The site still owns three units.
  const elsewhere = costPartIssue(original, 2000n, null);
  assert.equal(elsewhere.hole, 0n);
  const mixed = costPartReceipt(
    { ...elsewhere, average: original.average },
    2000n,
    { receiptUnitCost: 200_000n, receiptValue: 400_000n },
    [],
  );
  assert.equal(mixed.average, 140_000n);
  const deficit = costPartIssue(mixed, 6000n, null);
  assert.equal(deficit.amount, 840_000n);
  assert.equal(deficit.value, -140_000n);
  const later = costPartReceipt(
    { ...deficit, average: mixed.average },
    3000n,
    { receiptUnitCost: 200_000n, receiptValue: 600_000n },
    [{ issue: "first-hole", remaining: 1000n, unitCost: 140_000n }],
  );
  assert.equal(later.average, 200_000n);
  assert.equal(later.value, 400_000n);
  const variance = 600_000n + deficit.value - later.value;
  assert.equal(variance, 60_000n);
  assert.equal(
    500_000n + 400_000n + 600_000n,
    later.value + deficit.amount + elsewhere.amount + variance,
  );
  assert.equal(deficit.amount, 840_000n);
});

test("mixed negative layers fill FIFO and retain value at the remaining issue price", () => {
  const first = costPartIssue(empty, 2000n, 80_000n);
  const second = costPartIssue({ ...first, average: null }, 3000n, 50_000n);
  assert.equal(second.value, -310_000n);
  const receipt = costPartReceipt(
    { ...second, average: null },
    3000n,
    { receiptUnitCost: 100_000n, receiptValue: 300_000n },
    [
      { issue: "first-hole", remaining: 2000n, unitCost: 80_000n },
      { issue: "second-hole", remaining: 3000n, unitCost: 50_000n },
    ],
  );
  assert.equal(receipt.onHand, -2000n);
  assert.equal(receipt.value, -100_000n);
  assert.equal(receipt.average, 100_000n);
  assert.deepEqual(receipt.filled, [
    { issue: "first-hole", remaining: 0n },
    { issue: "second-hole", remaining: 2000n },
  ]);
});

test("a returned no-cost part credits zero at the current average and balances to variance", () => {
  const result = costPartReturn(
    { onHand: 2000n, value: 120_000n, average: 60_000n },
    { noCost: true, unitCost: 0n, issuedMillis: 2000n, returnedMillis: 0n },
    1000n,
    [],
  );
  assert.equal(result.average, 60_000n);
  assert.equal(result.value, 180_000n);
  assert.equal(result.amount, 0n);
  assert.equal(result.variance, -60_000n);

  const priced = costPartReturn(
    { onHand: 0n, value: 0n, average: 60_000n },
    {
      noCost: false,
      unitCost: 72_000n,
      issuedMillis: 2000n,
      returnedMillis: 0n,
    },
    1000n,
    [],
  );
  assert.equal(priced.amount, 72_000n);
  assert.equal(priced.average, 72_000n);
});

test("typed or drafted entries reconcile once against catalogue issues and keep unmatched text", () => {
  const parts = [
    {
      part_id: "seal",
      name: "Seal",
      code: "SEAL-1",
      asset_id: "stop",
      issued: 2,
      returned: 1,
    },
  ];
  const typed = [
    { name: "  seal-1  ", quantity: 1.25, asset_id: "stop" },
    { name: "Seal", quantity: 2, asset_id: "stop" },
    { name: "Seal", quantity: 1, asset_id: "other" },
  ];
  const result = reconcileCloseOutParts(parts, typed);
  assert.equal(result.catalogue_parts[0]?.quantity, 1);
  assert.deepEqual(result.typed_unmatched, [
    { name: "Seal", quantity: 1.25, asset_id: "stop" },
    { name: "Seal", quantity: 1, asset_id: "other" },
  ]);
  assert.equal(typed[0]?.name, "  seal-1  ");
});

test("movement input requires one scoped destination and an exact stock quantity", () => {
  const id = "11111111-0000-0000-0000-000000000001";
  const bin = "11111111-0000-0000-0000-000000000002";
  const fields = {
    part_bin_id: bin,
    quantity: 0.075,
    cost_centre: "Bench",
    reason: "Install",
  };
  assert.equal(parsePartMovement(id, fields)?.quantity, 75);
  assert.equal(parsePartMovement(id, { ...fields, quantity: 0 }), null);
  assert.equal(parsePartMovement(id, { ...fields, quantity: 0.0755 }), null);
  assert.equal(parsePartMovement(id, { ...fields, reason: undefined }), null);
  assert.equal(parsePartMovement(id, { ...fields, asset_id: id }), null);
  assert.equal(parsePartMovement(id, { ...fields, pending: true }), null);
});
