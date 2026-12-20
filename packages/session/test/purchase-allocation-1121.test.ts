import assert from "node:assert/strict";
import { test } from "node:test";
import { allocationBalanceText } from "../src/index.ts";

test("Remaining is the saved balance less the units in the draft", () => {
  const text = (saved: number | undefined, ...units: string[]) =>
    allocationBalanceText(
      saved === undefined ? {} : { allocation_remaining: saved },
      units.map((units) => ({ offer: "", units, jobs: {} })),
    );
  assert.equal(text(8, ""), "Assigned 0 · Remaining 8");
  assert.equal(text(8, "4"), "Assigned 4 · Remaining 4");
  assert.equal(text(8, "4", "4"), "Assigned 8 · Remaining 0");
  // A partly ordered request starts from what is left, not from the request.
  assert.equal(text(6, "4"), "Assigned 4 · Remaining 2");
  assert.equal(text(8, "12"), "Assigned 12 · Remaining 0");
  // Only whole units can be ordered, so nothing else moves the balance.
  for (const units of ["-3", "2.5", "1e1", "four"])
    assert.equal(text(8, units), "Assigned 0 · Remaining 8");
  assert.equal(text(undefined, ""), "Assigned 0 · Remaining 0");
});
