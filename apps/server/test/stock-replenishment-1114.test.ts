import assert from "node:assert/strict";
import test from "node:test";
import { replenishmentQuantity } from "../src/stock-replenishment.ts";

const baseline = {
  maximum: 15,
  available: 3,
  onOrder: 4,
  jobShortages: 0,
  matchingPending: 0,
  unitsPerPack: 12,
};

test("counts reservations and incoming stock before rounding to a whole pack", () => {
  assert.deepEqual(replenishmentQuantity(baseline), {
    needed: 8,
    moreToRequest: 8,
    packs: 1,
    proposedUnits: 12,
    projectedAvailable: 19,
    excess: 4,
  });
});

test("pending supply reduces the remaining need without adding to projected stock", () => {
  const pending = replenishmentQuantity({ ...baseline, matchingPending: 6 });
  assert.equal(pending.needed, 8);
  assert.equal(pending.moreToRequest, 2);
  assert.equal(pending.projectedAvailable, 19);

  const covered = replenishmentQuantity({ ...baseline, matchingPending: 8 });
  assert.equal(covered.packs, 0);
  assert.equal(covered.projectedAvailable, 7);
});

test("an uncovered job shortage increases the replenishment need", () => {
  const result = replenishmentQuantity({
    ...baseline,
    available: 0,
    jobShortages: 2,
  });
  assert.equal(result.moreToRequest, 13);
  assert.equal(result.packs, 2);
  assert.equal(result.projectedAvailable, 26);
});

test("moving the same supply through approval, order and receipt leaves no new request", () => {
  const matchingPending = replenishmentQuantity({
    ...baseline,
    matchingPending: 12,
  });
  const onOrder = replenishmentQuantity({ ...baseline, onOrder: 12 });
  const received = replenishmentQuantity({
    ...baseline,
    available: 15,
    onOrder: 0,
  });
  for (const result of [matchingPending, onOrder, received]) {
    assert.equal(result.moreToRequest, 0);
    assert.equal(result.proposedUnits, 0);
  }
  assert.equal(replenishmentQuantity(baseline).moreToRequest, 8);
});
