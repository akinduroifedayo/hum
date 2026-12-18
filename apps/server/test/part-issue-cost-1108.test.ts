import assert from "node:assert/strict";
import { it } from "node:test";
import { issuePrice, returnCost } from "../src/part-issue-cost.ts";

it("uses the arrival average even at zero, then preferred price only without history", () => {
  assert.deepEqual(issuePrice(0n, 120000n), { unitCost: 0n, noCost: false });
  assert.deepEqual(issuePrice(null, 120000n), {
    unitCost: 120000n,
    noCost: false,
  });
});

it("credits the original issue once across fractional returns despite changed averages", () => {
  const issue = {
    ...issuePrice(10001n, null),
    issuedMillis: 1000n,
    returnedMillis: 0n,
  };
  const first = returnCost(issue, 500n, 20000n);
  const rest = { ...issue, returnedMillis: 500n };
  const second = returnCost(rest, 500n, 30000n);
  assert.equal(first.credit + second.credit, 10001n);
  assert.equal(second.receiptUnitCost, 10001n);
  assert.throws(() => returnCost(rest, 501n, 30000n), RangeError);
});

it("restores unpriced stock at the new average with variance and no job credit", () => {
  const issue = {
    ...issuePrice(null, null),
    issuedMillis: 2000n,
    returnedMillis: 0n,
  };
  assert.deepEqual(returnCost(issue, 2000n, 45000n), {
    receiptUnitCost: 45000n,
    receiptValue: 90000n,
    credit: 0n,
    variance: -90000n,
  });
});
