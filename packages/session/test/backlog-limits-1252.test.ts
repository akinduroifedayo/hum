import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type BacklogLimits,
  type BacklogMeasure,
  backlogDefinitionText,
  backlogJudgement,
  backlogLimitEdit,
  backlogLimitProblem,
  backlogLimitProblemText,
  backlogTargetLines,
  backlogTargetText,
  type LabourPlan,
  parseBacklog,
  parseBacklogLimits,
} from "../src/index.ts";

const known = (hours: number): LabourPlan => ({
  estimated_hours: null,
  labour_hours_override: hours,
});
const missing: LabourPlan = { estimated_hours: null };
const site = (
  plans: LabourPlan[],
  count: number | null,
  hours: number | null,
) => backlogJudgement(plans, { count, hours }, "whole_site");
const hoursState = (limit: number, ...plans: LabourPlan[]) =>
  site(plans, null, limit).hours.state;

const answer = (over: Record<string, unknown> = {}) => ({
  state: "available",
  site_id: "site-1",
  as_of: "2026-12-21T15:00:00.000Z",
  definition: "Counts work orders.",
  orders: [],
  limits: { count: null, hours: null },
  ...over,
});

describe("judging Backlog against its site limits", () => {
  it("compares the hours as shown: 150.04 meets 150.0 and 150.05 exceeds it", () => {
    assert.equal(hoursState(150, known(150.04)), "on_target");
    assert.equal(hoursState(150, known(150.05)), "off_target");
  });

  it("sums exact hours before rounding once: 0.10 plus 149.95 is 150.1", () => {
    const plans = [known(0.1), known(149.95)];
    assert.equal(hoursState(150, ...plans), "off_target");
    assert.equal(hoursState(150.1, ...plans), "on_target");
  });

  it("meets a count equal to its limit and fails one above it", () => {
    const three = [known(1), known(1), known(1)];
    assert.equal(site(three, 3, null).count.state, "on_target");
    assert.equal(site(three, 2, null).count.state, "off_target");
  });

  it("judges the count whatever estimates are missing", () => {
    assert.equal(site([missing, missing], 1, 10).count.state, "off_target");
    assert.equal(site([missing, missing], 2, 10).count.state, "on_target");
  });

  it("gives incomplete hours no state unless the known hours are already over", () => {
    assert.equal(hoursState(10, known(4), missing), "no_data");
    assert.equal(hoursState(10, known(10), missing), "no_data");
    assert.equal(hoursState(10, missing), "no_data");
    assert.equal(hoursState(10, known(10.1), missing), "off_target");
  });

  it("puts No target set before No data, for each limit on its own", () => {
    const plans = [known(4), missing];
    assert.deepEqual(site(plans, null, null), {
      count: { state: "no_target_set" },
      hours: { state: "no_target_set" },
      lead: null,
    });
    assert.deepEqual(site(plans, 5, null), {
      count: { state: "on_target", limit: 5 },
      hours: { state: "no_target_set" },
      lead: null,
    });
  });

  it("reads a loaded, empty Backlog as zero orders and zero hours on target", () => {
    const judged = site([], 1, 0.1);
    assert.equal(judged.count.state, "on_target");
    assert.equal(judged.hours.state, "on_target");
  });

  it("gives part of the site no target, state or lead", () => {
    assert.equal(
      backlogJudgement(
        [known(200), known(200)],
        { count: 1, hours: 1 },
        "part_of_site",
      ),
      null,
    );
    assert.equal(
      backlogJudgement([], { count: null, hours: null }, "part_of_site"),
      null,
    );
  });
});

describe("the warning that leads", () => {
  const lead = (hours: number, count: number, limit: number) =>
    site([known(hours), known(0.01)], count, limit).lead;

  it("is the largest overrun as a share of its own limit", () => {
    assert.equal(lead(12, 1, 10), "count");
    assert.equal(lead(30, 1, 10), "hours");
  });

  it("is the count when the shares are equal", () => {
    assert.equal(lead(19.99, 1, 10), "count");
    assert.equal(
      site(
        Array.from({ length: 11 }, () => known(0.1)),
        10,
        1,
      ).lead,
      "count",
    );
  });

  it("compares the hours as shown, not the exact sum", () => {
    assert.equal(lead(20.03, 1, 10), "count");
    assert.equal(lead(20.04, 1, 10), "hours");
  });

  it("is still exact when the shares of two large limits are a hair apart", () => {
    const plans = [
      known(80_400_000_000_020.3),
      ...Array.from({ length: 200 }, () => known(0)),
    ];
    assert.equal(site(plans, 101, 40_400_000_000_010.2).lead, "hours");
  });

  it("is only ever a warning", () => {
    assert.equal(site([known(30)], 1, 10).lead, "hours");
    assert.equal(site([known(30), missing], 1, null).lead, "count");
    assert.equal(site([known(5), missing], 2, 10).lead, null);
  });
});

describe("the words beside a Backlog number", () => {
  const lines = (
    plans: LabourPlan[],
    count: number | null,
    hours: number | null,
  ) =>
    backlogTargetLines(site(plans, count, hours)).map((line) => [
      line.label,
      backlogTargetText(line),
      line.tone,
    ]);

  it("show both targets and states, count first when nothing leads", () => {
    assert.deepEqual(lines([known(4)], 1, null), [
      ["Work orders", "target at most 1 · On target", "clear"],
      ["Labour hours", "No target set", null],
    ]);
  });

  it("put the leading warning first", () => {
    assert.deepEqual(lines([known(299), known(1)], 1, 150), [
      ["Work orders", "target at most 1 · Over target", "amber"],
      ["Labour hours", "target at most 150.0 h · Over target", "amber"],
    ]);
    assert.deepEqual(lines([known(301), known(1)], 1, 100), [
      ["Labour hours", "target at most 100.0 h · Over target", "amber"],
      ["Work orders", "target at most 1 · Over target", "amber"],
    ]);
  });

  it("keep the target, without a judgement, when estimates are missing", () => {
    assert.deepEqual(lines([known(4), missing], null, 10)[1], [
      "Labour hours",
      "target at most 10.0 h · No data",
      null,
    ]);
  });

  it("state each limit as entered in the definition, and none when unset", () => {
    const text = (limits: BacklogLimits) =>
      backlogDefinitionText(parseBacklog(answer({ limits })));
    assert.equal(text({ count: null, hours: null }), "Counts work orders.");
    assert.equal(
      text({ count: 20, hours: 150 }),
      "Counts work orders. Target: at most 20 work orders. Target: at most 150.0 labour hours.",
    );
  });
});

describe("a Backlog limit's value", () => {
  const problems = (measure: BacklogMeasure, values: unknown[]) =>
    values.map((value) => backlogLimitProblem(measure, value));

  it("is above zero, or null to clear it", () => {
    for (const measure of ["count", "hours"] as const)
      assert.deepEqual(problems(measure, [null, 1, 1_000_000, 0, -1]), [
        null,
        null,
        null,
        "not_above_zero",
        "not_above_zero",
      ]);
  });

  it("goes as high as Hum holds it exactly, and says how high that is", () => {
    for (const [measure, most, over, words] of [
      [
        "count",
        2_147_483_647,
        2_147_483_648,
        "The limit can be 2147483647 at most.",
      ],
      [
        "hours",
        99_999_999_999_999.9,
        100_000_000_000_000,
        "The limit can be 99999999999999.9 h at most.",
      ],
    ] as const) {
      assert.deepEqual(
        problems(measure, [most, over, Number.POSITIVE_INFINITY]),
        [null, "too_high", "too_high"],
      );
      assert.equal(backlogLimitProblemText(measure, "too_high"), words);
      assert.deepEqual(backlogLimitEdit(measure, String(most), null), {
        value: most,
        changed: true,
      });
      for (const typed of [String(over), "9".repeat(400)])
        assert.deepEqual(backlogLimitEdit(measure, typed, null), {
          problem: "too_high",
          changed: true,
        });
    }
  });

  it("refuses a typed decimal that a number would round away", () => {
    assert.equal(Number("99999999999999.91"), 99_999_999_999_999.9);
    assert.deepEqual(backlogLimitEdit("hours", "99999999999999.91", null), {
      problem: "not_one_decimal",
      changed: true,
    });
    assert.deepEqual(backlogLimitEdit("hours", "150.10", null), {
      value: 150.1,
      changed: true,
    });
    assert.deepEqual(backlogLimitEdit("count", "20.0", null), {
      value: 20,
      changed: true,
    });
  });

  it("is a whole count, and hours to one decimal place", () => {
    assert.deepEqual(problems("count", [1.5, "20", undefined, Number.NaN]), [
      "not_whole",
      "not_whole",
      "not_whole",
      "not_whole",
    ]);
    assert.deepEqual(problems("hours", [0.1, 150.1, 150.04, "150"]), [
      null,
      null,
      "not_one_decimal",
      "not_one_decimal",
    ]);
  });

  it("reads what an Admin types, and never a thousands comma as a decimal", () => {
    const edit = (measure: BacklogMeasure, typed: string) =>
      backlogLimitEdit(measure, typed, 20);
    assert.deepEqual(edit("count", " 20 "), { value: 20, changed: false });
    assert.deepEqual(edit("count", ""), { value: null, changed: true });
    assert.deepEqual(edit("hours", "150,5"), { value: 150.5, changed: true });
    for (const [measure, typed, problem] of [
      ["count", "0", "not_above_zero"],
      ["count", "-3", "not_above_zero"],
      ["count", "1,000", "not_whole"],
      ["count", "ten", "not_whole"],
      ["hours", "1,000", "not_one_decimal"],
      ["hours", "150.04", "not_one_decimal"],
    ] as const)
      assert.deepEqual(edit(measure, typed), { problem, changed: true }, typed);
  });

  it("is never guessed when an answer leaves it out or breaks it", () => {
    const limits = { count: 20, hours: 150.5 };
    assert.deepEqual(parseBacklogLimits(limits), limits);
    for (const bad of [
      undefined,
      {},
      { count: 20 },
      { count: 0, hours: null },
      { count: null, hours: "150" },
    ]) {
      assert.throws(() => parseBacklogLimits(bad));
      assert.throws(() => parseBacklog(answer({ limits: bad })));
    }
  });
});
