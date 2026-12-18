import assert from "node:assert/strict";
import { test } from "node:test";
import { movementMoney, partRecharge, pendingStockReview } from "@hum/session";
import { reviewedMovementFields } from "../src/parts/part-issue-review.ts";

test("rebases a refused return only within the reviewed balance", () => {
  const review = { kind: "return" as const, returned: 0.5, remaining: 0.75 };
  assert.equal(reviewedMovementFields(review, "1"), null);
  assert.deepEqual(reviewedMovementFields(review, "0.75"), {
    quantity: 0.75,
    seen_returned: 0.5,
  });
  assert.deepEqual(reviewedMovementFields({ kind: "issue", onHand: -1 }, "2"), {
    quantity: 2,
    seen_on_hand: -1,
  });
});

test("a reviewer supplies exactly one recharge target", () => {
  assert.equal(partRecharge("asset", ""), null);
  assert.equal(partRecharge("centre", " "), null);
  assert.deepEqual(partRecharge("asset", "asset-id"), { asset_id: "asset-id" });
  assert.deepEqual(partRecharge("centre", "  Utilities  "), {
    cost_centre: "Utilities",
  });
});

test("#1109 names the existing charge or credit separately from the movement", () => {
  const fields = {
    issue_id: null,
    quantity: "1.000",
    pending: true,
    currency: "EUR",
    amount: "8.0000",
  };
  const issue = pendingStockReview(fields);
  assert.equal(issue?.movement, "Issued");
  assert.equal(issue?.targetLabel, "Re-charge to");
  assert.equal(issue?.charge, movementMoney("EUR", "8.0000"));
  const returned = pendingStockReview({
    ...fields,
    issue_id: "original-issue",
  });
  assert.equal(returned?.movement, "Returned");
  assert.equal(returned?.targetLabel, "Credit to");
  assert.equal(returned?.chargeLabel, "Pending credit");
  assert.equal(returned?.charge, issue?.charge);
  assert.equal(pendingStockReview({ ...fields, pending: false })?.charge, null);
});
