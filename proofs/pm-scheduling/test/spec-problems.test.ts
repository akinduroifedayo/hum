import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { PmScheduler } from "../src/scheduler.ts";

/**
 * Minimal reproductions for the 2 remaining spec edge cases found in the
 * newly added PM Rule 10 text from PR #41 ("Proof fix").
 *
 * SP-1 through SP-5 from the first round were resolved by Ife and merged in PR #41;
 * their decided behaviors are now tested directly in test/rules.test.ts.
 */
describe("Remaining Spec Edge Cases in PR #41 PM Rule 10 (SP-6 & SP-7)", () => {
  it("SP-6 (Rule 10): literal 30-day average formula (last - first) / days goes negative across a meter rollover", () => {
    const s = new PmScheduler(0);
    s.addAsset("g1", "Generator 1", { initialReading: 9700, meterKind: "hours" });
    s.addPm({
      kind: "asset",
      id: "pm1",
      name: "500h Service",
      assetId: "g1",
      meter: { intervalUnits: 500, leadShare: 0.1, startReading: 9700 },
    });

    // Day 10: 9,800h (10h/day)
    s.recordMeterReading("g1", 10, 9800);
    // Day 20: meter replaced (oldFinal = 9,900h, newStart = 0h; true use = 10h/day)
    s.recordMeterRolloverOrReplacement("g1", 20, 9900, 0);
    // Day 25: 50h (true use still 10h/day)
    const r25 = s.recordMeterReading("g1", 25, 50);
    assert.equal(r25.flagged, false);

    // Literal Rule 10 wording ("change in reading divided by the days between the first and last confirmed reading in that window"):
    const asset = s.assets.get("g1")!;
    const windowConfirmed = asset.readings.filter((r) => r.confirmed && r.day >= 25 - 30);
    const first = windowConfirmed[0]!;
    const last = windowConfirmed[windowConfirmed.length - 1]!;
    const literalAvg = (last.value - first.value) / (last.day - first.day);

    // Offset-adjusted average in scheduler (true usage across the swap):
    const adjustedAvg = s.compute30DayAverage(asset, 25).avgPerDay;

    assert.ok(literalAvg < 0, `Literal formula produces negative average: ${literalAvg}`);
    assert.equal(adjustedAvg, 10);
  });

  it("SP-7 (Rule 10): 3x 30-day average check when 30-day average is 0 (idle/standby equipment)", () => {
    const s = new PmScheduler(0);
    s.addAsset("sb1", "Standby Generator", { initialReading: 100, meterKind: "hours" });

    // Day 10: still 100h (idle for 10 days -> 30-day average = 0 h/day)
    s.recordMeterReading("sb1", 10, 100);
    const { avgPerDay } = s.compute30DayAverage(s.assets.get("sb1")!, 15);
    assert.equal(avgPerDay, 0);

    // Day 15: generator runs 2 hours (reading 102h -> 0.4 h/day).
    // Literal Rule 10 ("more than three times the 30-day average per day"): 0.4 > 3 * 0 = 0 -> WOULD FLAG!
    const impliedPerDay = (102 - 100) / (15 - 10);
    const literalFlags = impliedPerDay > 3 * avgPerDay!;
    assert.equal(literalFlags, true);

    // With avgPerDay > 0 guard (only 24h/day check applies when baseline is 0), normal 2h run is not flagged:
    const r = s.recordMeterReading("sb1", 15, 102);
    assert.equal(r.flagged, false);
  });
});
