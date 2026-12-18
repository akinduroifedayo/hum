import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isBinCountDue,
  planBinCount,
  reconcileLateCount,
  reconcileWithPostedCount,
} from "../src/part-count-reconciliation.ts";

const count = {
  bin: "A",
  madeAt: new Date("2026-12-18T12:00:00Z"),
  quantity: 8000n,
};

function issue(minutes: number, bin = count.bin) {
  return {
    bin,
    madeAt: new Date(count.madeAt.getTime() + minutes * 60000),
    quantityDelta: -2000n,
  };
}

test("a late pre-count issue is offset, and a post-count issue applies", () => {
  assert.deepEqual(reconcileWithPostedCount(count, issue(-6)), {
    outcome: "offset",
    adjustment: 2000n,
  });
  assert.deepEqual(reconcileWithPostedCount(count, issue(6)), {
    outcome: "apply",
  });
  assert.deepEqual(reconcileWithPostedCount(count, issue(-6, "B")), {
    outcome: "apply",
  });
});

test("a late count replays later same-bin issues and returns", () => {
  const returned = { ...issue(10), quantityDelta: 1000n };
  assert.deepEqual(
    reconcileLateCount(count, 9000n, [
      issue(-15),
      issue(6),
      returned,
      issue(0, "B"),
    ]),
    { outcome: "adjust", adjustment: -2000n },
  );
});

test("a same-bin movement within five minutes sends either arrival order to recount", () => {
  for (const minutes of [-5, 0, 5]) {
    assert.deepEqual(reconcileWithPostedCount(count, issue(minutes)), {
      outcome: "recount",
    });
    assert.deepEqual(reconcileLateCount(count, 8000n, [issue(minutes)]), {
      outcome: "recount",
    });
  }
});

test("priority and standard bins become due at 30 and 90 days", () => {
  for (const [priority, days] of [
    [true, 30],
    [false, 90],
  ] as const) {
    const lastCountAt = new Date("2026-01-01T12:00:00Z");
    const dueAt = lastCountAt.getTime() + days * 86_400_000;
    const bin = { priority, needsCount: false, lastCountAt };
    assert.equal(isBinCountDue(bin, new Date(dueAt - 1)), false);
    assert.equal(isBinCountDue(bin, new Date(dueAt)), true);
    assert.equal(
      isBinCountDue({ ...bin, needsCount: true }, lastCountAt),
      true,
    );
    assert.equal(
      isBinCountDue({ ...bin, lastCountAt: null }, lastCountAt),
      true,
    );
  }
});

test("approval compares absolute weighted-average value with an inclusive threshold", () => {
  for (const onHand of [6000n, 10000n]) {
    const policy = { averageCost: 42000n, approvalThreshold: 84000n };
    assert.deepEqual(planBinCount(count, onHand, [], policy), {
      outcome: "adjust",
      adjustment: count.quantity - onHand,
      adjustmentValue: 84000n,
      requiresApproval: true,
    });
    for (const approvalThreshold of [null, 84001n]) {
      const belowThreshold = planBinCount(count, onHand, [], {
        ...policy,
        approvalThreshold,
      });
      assert.equal(
        "requiresApproval" in belowThreshold && belowThreshold.requiresApproval,
        false,
      );
    }
  }
});

test("approval measures what remains after replay and uncertainty forces recount", () => {
  const policy = { averageCost: 42000n, approvalThreshold: 84000n };
  assert.deepEqual(planBinCount(count, 7000n, [issue(6)], policy), {
    outcome: "adjust",
    adjustment: -1000n,
    adjustmentValue: 42000n,
    requiresApproval: false,
  });
  assert.deepEqual(planBinCount(count, 8000n, [issue(5)], policy), {
    outcome: "recount",
  });
  assert.deepEqual(
    planBinCount(count, 8000n, [], { ...policy, approvalThreshold: 0n }),
    {
      outcome: "adjust",
      adjustment: 0n,
      adjustmentValue: 0n,
      requiresApproval: false,
    },
  );
});
