import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { runTwoYearSimulation } from "../src/simulate.ts";
import { RECOMMENDED_SPEC_POLICY } from "../src/types.ts";

describe("2-year simulation of 500 invented PMs (Issue #16 pass checks)", () => {
  it("passes all invariants with zero duplicates, zero behind due points, and exactly one outcome per due cycle", () => {
    const res = runTwoYearSimulation(RECOMMENDED_SPEC_POLICY, 20261202);

    assert.equal(res.pmCount, 500);
    assert.equal(res.days, 730);
    assert.equal(res.invariants.ok, true, `Violations: ${res.invariants.violations.join("; ")}`);

    // Pass check 1: every due cycle has exactly one outcome
    assert.equal(res.invariants.duplicateCycleIds.length, 0);
    assert.equal(res.invariants.cyclesWithExactlyOneOutcome, res.invariants.totalCyclesRecorded);
    assert.ok(res.dueCyclesTotal > 1000, `Expected >1000 due cycles, got ${res.dueCyclesTotal}`);

    // All 6 outcome categories must be exercised by the simulation
    assert.ok(res.outcomes.on_time > 0, "Expected on_time outcomes > 0");
    assert.ok(res.outcomes.early > 0, "Expected early outcomes > 0");
    assert.ok(res.outcomes.late > 0, "Expected late outcomes > 0");
    assert.ok(res.outcomes.overdue > 0, "Expected overdue outcomes > 0");
    assert.ok(res.outcomes.skipped > 0, "Expected skipped outcomes > 0");
    assert.ok(res.outcomes.paused > 0, "Expected paused outcomes > 0");

    // Pass check 2: no due point ever created behind current date or last confirmed reading
    assert.equal(res.invariants.duePointsBehindDate, 0);
    assert.equal(res.invariants.duePointsBehindReading, 0);

    // Pass check 3: zero duplicate work orders
    assert.equal(res.invariants.duplicateWorkOrders, 0);
    assert.ok(res.invariants.maxConcurrentOpenWorkOrdersPerPm <= 1);
  });
});
