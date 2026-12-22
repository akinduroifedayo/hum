import assert from "node:assert/strict";
import { it } from "node:test";
import {
  pmComparisonChangeText,
  pmComparisonPointText,
} from "../src/pm-comparison-copy.ts";

const period = { from: "2026-11-01", to: "2026-11-07", due: 10, on_time: 9 };

it("says the change in percentage points, in words and not a sign alone", () => {
  for (const [points, words] of [
    [3, "Up 3 percentage points"],
    [1, "Up 1 percentage point"],
    [0, "No change"],
    [-1, "Down 1 percentage point"],
    [-12, "Down 12 percentage points"],
  ] as const)
    assert.equal(pmComparisonChangeText({ kind: "points", points }), words);
});

it("says why there is no change, with the day records start", () => {
  assert.equal(
    pmComparisonChangeText({
      kind: "no_history",
      recorded_from: "2026-11-20",
    }),
    "Hum has no PM records before 20 Nov 2026, so there is no change to show.",
  );
  assert.equal(
    pmComparisonChangeText({ kind: "no_history", recorded_from: null }),
    "Hum has no PM records yet, so there is no change to show.",
  );
  assert.equal(
    pmComparisonChangeText({
      kind: "partial_history",
      recorded_from: "2026-11-05",
    }),
    "PM records start on 5 Nov 2026, partway through the previous period, so there is no change to show.",
  );
  assert.match(
    pmComparisonChangeText({ kind: "nothing_due_now" }),
    /^No PM cycles fell due in this period,/,
  );
  assert.match(
    pmComparisonChangeText({ kind: "nothing_due_before" }),
    /^No PM cycles fell due in the previous period,/,
  );
});

it("puts the counts beside every rate, and never a rate with nothing due", () => {
  assert.equal(
    pmComparisonPointText({ period, rate: 90, recorded: true }),
    "90% · 9 of 10 on time",
  );
  const none = { period: { ...period, due: 0, on_time: 0 }, rate: null };
  assert.equal(
    pmComparisonPointText({ ...none, recorded: true }),
    "No cycles due",
  );
  assert.equal(
    pmComparisonPointText({ ...none, recorded: false }),
    "No PM records",
  );
});
