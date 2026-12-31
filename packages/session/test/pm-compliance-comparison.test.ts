import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type PmComplianceEnded,
  type PmComplianceFacts,
  type PmCompliancePmFacts,
  type PmCycleOutcome,
  pmComplianceChange,
  pmComplianceComparison,
  pmCompliancePreviousRange,
  pmComplianceRange,
  pmComplianceReport,
  pmComplianceTrend,
  pmComplianceTrendDraws,
  pmDay,
  pmIsoDay,
} from "../src/index.ts";

const day = pmDay;

const ended = (
  on: string,
  outcome: PmCycleOutcome,
  cycle: number,
  checkpoints: PmComplianceEnded["checkpoints"] = [],
): PmComplianceEnded => ({
  cycle,
  due_day: day(on),
  due_reading: null,
  governing: "time",
  outcome,
  ended_day: day(on),
  work_order: null,
  checkpoints,
  stops: [],
  reason: null,
  by: null,
  at: null,
  switched_off_at: null,
});

function pm(
  id: string,
  cycles: [string, PmCycleOutcome][],
  since = "2025-01-01",
): PmCompliancePmFacts {
  return {
    id,
    number: id.toUpperCase(),
    name: `${id} service`,
    kind: "asset",
    mode: "fixed",
    asset_id: "pump-1",
    state: null,
    open: null,
    versions: [{ day: day(since), default_crew_id: null }],
    ended: cycles.map(([on, outcome], i) => ended(on, outcome, i + 1)),
    switches: [],
    switched_off: null,
  };
}

const facts = (
  pms: PmCompliancePmFacts[],
  from = "2026-11-08",
  to = "2026-11-14",
): PmComplianceFacts => ({
  range: { from: day(from), to: day(to) },
  today: day("2026-12-12"),
  target: 95,
  pms,
  assets: [{ id: "pump-1", name: "Feed pump 1", code: "FP-01" }],
  crews: [],
});

function compare(f: PmComplianceFacts) {
  const before = pmCompliancePreviousRange(f.range);
  assert.ok(before);
  const report = pmComplianceReport(f);
  const comparison = pmComplianceComparison(f, before, report);
  return {
    report,
    comparison,
    change: pmComplianceChange(report.site, comparison),
  };
}

const times = (
  count: number,
  on: string,
  outcome: PmCycleOutcome,
): [string, PmCycleOutcome][] =>
  Array.from({ length: count }, () => [on, outcome]);

describe("the day PM records start (#1731)", () => {
  const entered = (cycles: [string, PmCycleOutcome][], first?: string) =>
    facts(
      [
        {
          ...pm("a", cycles, "2026-12-30"),
          first_cycle_day: first ? day(first) : null,
        },
      ],
      "2026-12-01",
      "2026-12-30",
    );
  it("is no later than a cycle Hum counts, whenever its PM was entered", () => {
    const counted = compare(entered([["2026-12-02", "on_time"]]));
    assert.equal(counted.comparison.recorded_from, "2026-12-02");
    // Outside both periods, so only its day was read.
    const before = compare(entered([["2026-12-02", "on_time"]], "2026-10-29"));
    assert.equal(before.comparison.recorded_from, "2026-10-29");
    assert.deepEqual(before.change, { kind: "nothing_due_before" });
    assert.equal(compare(entered([])).comparison.recorded_from, "2026-12-30");
  });
});

describe("the period before a PM compliance range", () => {
  it("has the same number of days and ends the day before", () => {
    for (const [from, to, before, until] of [
      ["2026-11-13", "2026-12-12", "2026-10-14", "2026-11-12"],
      ["2026-12-12", "2026-12-12", "2026-12-11", "2026-12-11"],
      ["2024-03-01", "2024-03-31", "2024-01-30", "2024-02-29"],
    ] as const)
      assert.deepEqual(
        pmCompliancePreviousRange({ from: day(from), to: day(to) }),
        { from: day(before), to: day(until) },
      );
  });

  it("is absent when the calendar has no such days to ask for", () => {
    const range = pmComplianceRange(
      { from: "1000-01-01", to: "2026-12-12" },
      day("2026-12-12"),
    );
    assert.ok(!("problem" in range));
    assert.equal(pmCompliancePreviousRange(range), null);
  });
});

describe("comparing PM compliance with the period before", () => {
  it("compares each period's totals, never an average of its rates", () => {
    const { report, comparison, change } = compare(
      facts([
        pm("pm-1", [
          ...times(1, "2026-11-01", "on_time"),
          ...times(9, "2026-11-02", "late"),
          ...times(9, "2026-11-08", "on_time"),
          ...times(1, "2026-11-09", "late"),
        ]),
      ]),
    );
    assert.deepEqual(comparison.previous, {
      from: "2026-11-01",
      to: "2026-11-07",
      due: 10,
      on_time: 1,
      left_out: 0,
    });
    assert.equal(report.site.rate, 90);
    assert.deepEqual(change, { kind: "points", points: 80 });
  });

  it("gives the change between the two rates a person reads", () => {
    const { change } = compare(
      facts([
        pm("pm-1", [
          ...times(2, "2026-11-01", "on_time"),
          ...times(1, "2026-11-01", "early"),
          ...times(1, "2026-11-08", "on_time"),
          ...times(2, "2026-11-08", "overdue"),
        ]),
      ]),
    );
    assert.deepEqual(change, { kind: "points", points: 33 - 67 });
  });

  it("scores the earlier period the same way: skips miss, exclusions leave, stops count alone", () => {
    const route: PmCompliancePmFacts = {
      ...pm("pm-2", []),
      kind: "route",
      asset_id: null,
      ended: [
        ended("2026-11-03", "on_time", 1, [
          { asset_id: "pump-1", outcome: "on_time" },
          { asset_id: "pump-2", outcome: "skipped" },
          { asset_id: "pump-3", outcome: "paused" },
        ]),
      ],
    };
    const { comparison } = compare(
      facts([
        pm("pm-1", [
          ["2026-11-01", "on_time"],
          ["2026-11-02", "skipped"],
          ["2026-11-04", "switched_off"],
          ["2026-11-08", "on_time"],
        ]),
        route,
      ]),
    );
    assert.partialDeepStrictEqual(comparison.previous, {
      due: 4,
      on_time: 2,
      left_out: 2,
    });
  });

  it("leaves the report itself as it was, however much earlier work is loaded", () => {
    const current: [string, PmCycleOutcome][] = [
      ["2026-11-08", "on_time"],
      ["2026-11-10", "late"],
    ];
    assert.deepEqual(
      pmComplianceReport(
        facts([pm("pm-1", [...current, ["2026-11-02", "overdue"]])]),
      ),
      pmComplianceReport(facts([pm("pm-1", current)])),
    );
  });

  it("gives no change when either period had nothing due, and never calls it 0%", () => {
    const paused = compare(
      facts([
        pm("pm-1", [
          ["2026-11-02", "paused"],
          ["2026-11-08", "on_time"],
        ]),
      ]),
    );
    assert.deepEqual(paused.change, { kind: "nothing_due_before" });
    assert.equal(paused.comparison.previous.left_out, 1);

    const quiet = compare(facts([pm("pm-1", [["2026-11-02", "on_time"]])]));
    assert.deepEqual(quiet.change, { kind: "nothing_due_now" });
    assert.equal(quiet.comparison.previous.due, 1);
  });

  it("tells missing and partial history from a period that had nothing due", () => {
    const at = (since: string) =>
      compare(facts([pm("pm-1", [["2026-11-08", "on_time"]], since)]));
    assert.deepEqual(at("2026-11-08").change, {
      kind: "no_history",
      recorded_from: "2026-11-08",
    });
    assert.deepEqual(at("2026-11-07").change, {
      kind: "partial_history",
      recorded_from: "2026-11-07",
    });
    assert.deepEqual(at("2026-11-01").change, { kind: "nothing_due_before" });
    assert.deepEqual(compare(facts([])).change, {
      kind: "no_history",
      recorded_from: null,
    });
  });

  it("keeps a partial period's counts though it gives no change", () => {
    const { change, comparison } = compare(
      facts([
        pm(
          "pm-1",
          [
            ["2026-11-06", "on_time"],
            ["2026-11-08", "on_time"],
          ],
          "2026-11-05",
        ),
      ]),
    );
    assert.equal(change.kind, "partial_history");
    assert.equal(comparison.previous.due, 1);
  });
});

describe("the PM compliance trend", () => {
  it("lines up equal steps from each period's first day, at most ten", () => {
    for (const [days, steps] of [
      [1, 1],
      [7, 7],
      [30, 10],
      [90, 10],
      [95, 10],
    ] as const) {
      const to = day("2026-12-12");
      const f = { ...facts([]), range: { from: to - days + 1, to } };
      const { trend, previous } = compare(f).comparison;
      assert.equal(trend.current.length, steps);
      assert.equal(trend.previous.length, steps);
      assert.equal(trend.current[0]?.from, pmIsoDay(f.range.from));
      assert.equal(trend.current.at(-1)?.to, "2026-12-12");
      assert.equal(trend.previous[0]?.from, previous.from);
      assert.equal(trend.previous.at(-1)?.to, previous.to);
    }
  });

  it("adds up to each period's totals and leaves a gap where nothing was due", () => {
    const { report, comparison } = compare(
      facts(
        [
          pm(
            "pm-1",
            [
              ["2026-11-03", "late"],
              ["2026-11-08", "on_time"],
              ["2026-11-08", "skipped"],
              ["2026-11-09", "paused"],
              ["2026-11-10", "on_time"],
            ],
            "2026-11-02",
          ),
        ],
        "2026-11-08",
        "2026-11-14",
      ),
    );
    const { trend, previous } = comparison;
    const sum = (rows: typeof trend.current) =>
      rows.reduce((n, row) => n + row.due, 0);
    assert.equal(sum(trend.current), report.site.due);
    assert.equal(sum(trend.previous), previous.due);

    const rows = pmComplianceTrend(comparison);
    assert.deepEqual(
      rows.map((row) => row.current.rate),
      [50, null, 100, null, null, null, null],
    );
    assert.deepEqual(
      rows.map((row) => row.previous.rate),
      [null, null, 0, null, null, null, null],
    );
    assert.deepEqual(
      rows.map((row) => row.previous.recorded),
      [false, true, true, true, true, true, true],
    );
  });

  it("draws a line only when a period has two points to join", () => {
    const draws = (cycles: [string, PmCycleOutcome][]) =>
      pmComplianceTrendDraws(
        pmComplianceTrend(compare(facts([pm("pm-1", cycles)])).comparison),
      );
    assert.equal(draws([["2026-11-08", "on_time"]]), false);
    assert.equal(
      draws([
        ["2026-11-01", "on_time"],
        ["2026-11-08", "on_time"],
      ]),
      false,
    );
    assert.equal(
      draws([
        ["2026-11-08", "on_time"],
        ["2026-11-12", "late"],
      ]),
      true,
    );
  });
});
