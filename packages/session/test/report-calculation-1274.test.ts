import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type CalculationComparison,
  type CalculationRecord,
  type CalculationSource,
  calculationChangeText,
  calculationPeriodText,
  calculationStateText,
  compareCalculation,
  type Formula,
  type FormulaExpression,
} from "../src/index.ts";
import {
  DEFAULT_REPORT_COMPARISON,
  type ReportComparison,
  type ReportEffectivePeriod,
  resolveReportDates,
  resolveWidgetDates,
} from "../src/report-period.ts";

const NOW = "2026-12-15T15:00:00.000Z";
const USD = { kind: "money", currency: "USD" } as const;
const clockAt = (now: string) => ({
  time_zone: "America/Chicago",
  now: new Date(now),
});
const monthSoFar = (
  now = NOW,
  comparison: ReportComparison = DEFAULT_REPORT_COMPARISON,
) =>
  resolveReportDates(
    { period: { kind: "to_date", unit: "month" }, comparison },
    clockAt(now),
  );

const sum = (field: string): FormulaExpression => ({
  kind: "sum",
  of: { kind: "field", field },
  where: null,
});
const math = (
  kind: "add" | "divide" | "percentage",
  left: FormulaExpression,
  right: FormulaExpression,
): FormulaExpression => ({ kind, left, right });
const formula = (expression: FormulaExpression): Formula => ({
  expression,
  classes: null,
  formats: [],
});
const totalCost = formula(sum("cost"));
const costPerHour = formula(math("divide", sum("cost"), sum("hours")));

const record = (
  at: string,
  values: CalculationRecord["values"],
): CalculationRecord => ({ id: at, at, values });
const source = (
  records: readonly CalculationRecord[],
  over: Partial<CalculationSource> = {},
): CalculationSource => ({
  counts: "work_orders",
  fields: [
    { id: "cost", label: "Cost", unit: USD, access: "allowed" },
    { id: "labour", label: "Labour", unit: USD, access: "allowed" },
    { id: "hours", label: "Hours", unit: { kind: "hours" }, access: "allowed" },
  ],
  recorded_from: "2026-01-01T06:00:00.000Z",
  records: () => records,
  ...over,
});
const DEC = "2026-12-03T12:00:00.000Z";
const NOV = "2026-11-03T12:00:00.000Z";

function dated(comparison: CalculationComparison) {
  assert.ok(comparison.state === "dated", JSON.stringify(comparison));
  return comparison;
}
const compare = (
  value: unknown,
  from: CalculationSource,
  dates = monthSoFar(),
) => dated(compareCalculation(value, dates, from));
const figureValue = (period: { figure: { state: string } } | null) =>
  period && "value" in period.figure ? period.figure.value : null;
const unread = (): never => assert.fail("read the records");

describe("comparing one calculation across matched periods", () => {
  it("works both periods out the same way and shows the difference", () => {
    const from = source([
      record(DEC, { cost: "300", hours: "4" }),
      record(NOV, { cost: "100", hours: "2" }),
    ]);
    const { current, previous, change } = compare(costPerHour, from);
    assert.deepEqual(
      [figureValue(current), figureValue(previous)],
      ["75", "50"],
    );
    assert.deepEqual(change, {
      value: "25",
      unit: { kind: "rate", over: USD, per: "hours" },
    });
    assert.equal(calculationChangeText(change, "en-US"), "Up $25.00 per hour");
    assert.deepEqual(
      [current, previous].map(
        (each) => each && calculationPeriodText(each, from, "en-US").dates,
      ),
      [
        "Tue 1 Dec 2026 to Tue 15 Dec 2026, so far",
        "Sun 1 Nov 2026 to Sun 15 Nov 2026",
      ],
    );
  });

  it("gives every input the same two periods", () => {
    const asked: ReportEffectivePeriod[] = [];
    const dates = monthSoFar();
    assert.ok(dates.state === "dated");
    compare(
      costPerHour,
      source([], {
        records(period) {
          asked.push(period);
          return [];
        },
      }),
      dates,
    );
    assert.deepEqual(asked, [dates.current, dates.previous]);
  });

  it("includes each period's start and leaves out its end", () => {
    const { current, previous } = compare(
      totalCost,
      source([
        record("2026-11-01T04:59:59.999Z", { cost: "1" }),
        record("2026-11-01T05:00:00.000Z", { cost: "10" }),
        record("2026-11-15T15:00:00.000Z", { cost: "100" }),
        record("2026-12-01T05:59:59.999Z", { cost: "1000" }),
        record("2026-12-01T06:00:00.000Z", { cost: "20" }),
        record(NOW, { cost: "200" }),
      ]),
    );
    assert.deepEqual(
      [figureValue(current), figureValue(previous)],
      ["20", "10"],
    );
  });

  it("compares percentages in points and falls in words", () => {
    const share = formula(math("percentage", sum("labour"), sum("cost")));
    const { change } = compare(
      share,
      source([
        record(DEC, { labour: "20", cost: "100" }),
        record(NOV, { labour: "30.5", cost: "100" }),
      ]),
    );
    assert.equal(
      calculationChangeText(change, "en-US"),
      "Down 10.5 percentage points",
    );
  });

  it("takes the difference between the figures shown", () => {
    const { change } = compare(
      totalCost,
      source([record(DEC, { cost: "1.005" }), record(NOV, { cost: "1.004" })]),
    );
    assert.equal(change?.value, "0.01");
  });

  it("keeps every digit of long periods and the change between them", () => {
    const from = source([
      record(DEC, { cost: "-999999999999999999.25" }),
      record(NOV, { cost: "0.5" }),
    ]);
    const { current, change } = compare(totalCost, from);
    assert.equal(
      calculationPeriodText(current, from, "en-US").figure,
      "-$999,999,999,999,999,999.25",
    );
    assert.equal(change?.value, "-999999999999999999.75");
    assert.equal(
      calculationChangeText(change, "en-US"),
      "Down $999,999,999,999,999,999.75",
    );
    assert.equal(
      calculationChangeText(
        { value: "999999999998000000000001.5", unit: { kind: "percent" } },
        "en-US",
      ),
      "Up 999,999,999,998,000,000,000,001.5 percentage points",
    );
  });

  it("shows one period when no comparison was chosen", () => {
    const { current, previous, change } = compare(
      totalCost,
      source([record(DEC, { cost: "5" })]),
      monthSoFar(NOW, { kind: "none" }),
    );
    assert.equal(figureValue(current), "5");
    assert.equal(previous, null);
    assert.equal(change, null);
  });
});

describe("zero and everything that isn't zero", () => {
  it("keeps a true zero, and no change between two", () => {
    const { current, previous, change } = compare(totalCost, source([]));
    assert.deepEqual([figureValue(current), figureValue(previous)], ["0", "0"]);
    assert.equal(calculationChangeText(change, "en-US"), "No change");
  });

  it("leaves a missing input unknown and says which period it is in", () => {
    const from = source([
      record(DEC, { cost: "40" }),
      record(NOV, { cost: null }),
    ]);
    const { current, previous, change } = compare(totalCost, from);
    assert.equal(figureValue(current), "40");
    assert.ok(previous?.figure.state === "missing");
    assert.equal(change, null);
    assert.equal(calculationChangeText(change, "en-US"), "Can’t compare");
    assert.deepEqual(calculationPeriodText(previous, from, "en-US"), {
      dates: "Sun 1 Nov 2026 to Sun 15 Nov 2026",
      figure: "Unknown",
      why: [
        "Sum of Cost: Unknown. 1 record is missing a value.",
        "This stays unknown until the missing values are recorded.",
      ],
    });
  });

  it("gives no result for a period that divides by zero", () => {
    const { previous, change } = compare(
      costPerHour,
      source([
        record(DEC, { cost: "300", hours: "4" }),
        record(NOV, { cost: "100", hours: "0" }),
      ]),
    );
    assert.equal(previous?.figure.state, "no_result");
    assert.equal(change, null);
  });

  it("never turns a period with no time in it into zero", () => {
    const from = source([], { records: unread });
    const { current, previous, change } = compare(
      totalCost,
      from,
      monthSoFar("2026-12-01T06:00:00.000Z"),
    );
    assert.deepEqual(current.figure, { state: "no_time" });
    assert.deepEqual(previous?.figure, { state: "no_time" });
    assert.equal(change, null);
    assert.deepEqual(calculationPeriodText(current, from).why, [
      "No time has passed in these dates.",
    ]);
  });

  it("withholds a period Hum has no full history for", () => {
    for (const [recorded_from, state, reason] of [
      ["2026-11-01T05:00:00.000Z", "known", null],
      ["2026-11-01T05:00:00.001Z", "unavailable", "incomplete_history"],
      ["2026-11-15T15:00:00.000Z", "unavailable", "before_history"],
    ] as const) {
      const { current, previous, change } = compare(
        totalCost,
        source([], { recorded_from }),
      );
      assert.equal(figureValue(current), "0");
      assert.ok(previous);
      assert.equal(previous.figure.state, state);
      if (reason !== null) {
        assert.deepEqual(previous.figure, { state, reason });
        assert.equal(change, null);
      }
    }
    const { current } = compare(
      totalCost,
      source([], { recorded_from: null, records: unread }),
    );
    assert.deepEqual(current.figure, {
      state: "unavailable",
      reason: "before_history",
    });
  });
});

describe("refusing before any record is read", () => {
  it("tells a reader without access nothing but that", () => {
    const open = source([], { records: unread });
    const hidden = {
      ...open,
      recorded_from: null,
      fields: open.fields.map((field) =>
        field.id === "labour"
          ? { ...field, access: "restricted" as const }
          : field,
      ),
    };
    const comparison = compareCalculation(
      formula(math("add", sum("cost"), sum("labour"))),
      monthSoFar(),
      hidden,
    );
    assert.ok(comparison.state === "restricted");
    assert.deepEqual(Object.keys(comparison), ["state"]);
    assert.equal(calculationStateText(comparison), "You can’t see this result");
  });

  it("names the units that don't go together", () => {
    const comparison = compareCalculation(
      formula(math("add", sum("cost"), sum("hours"))),
      monthSoFar(),
      source([], { records: unread }),
    );
    assert.ok(comparison.state === "invalid");
    assert.equal(
      calculationStateText(comparison),
      "These use different units: USD and hours. Choose two values with the same unit.",
    );
  });

  it("refuses an input with dates of its own", () => {
    const datedInput = { ...sum("cost"), dates: monthSoFar() };
    const comparison = compareCalculation(
      formula(datedInput),
      monthSoFar(),
      source([], { records: unread }),
    );
    assert.deepEqual(comparison, {
      state: "invalid",
      problem: { kind: "malformed" },
    });
  });

  it("says when there are no dates to compare yet", () => {
    const from = source([], { records: unread });
    const later = { from: "2027-01-01", to: "2027-01-31" };
    const text = (dates: Parameters<typeof compareCalculation>[1]) => {
      const comparison = compareCalculation(totalCost, dates, from);
      assert.ok(comparison.state !== "dated");
      return calculationStateText(comparison);
    };
    const dashboard = {
      period: { kind: "fixed", ...later },
      comparison: DEFAULT_REPORT_COMPARISON,
    } as const;
    assert.equal(
      text(resolveWidgetDates({ kind: "live" }, dashboard, clockAt(NOW))),
      "Choose dates to compare this calculation.",
    );
    assert.equal(
      text(resolveReportDates(dashboard, clockAt(NOW))),
      "These dates start on Fri 1 Jan 2027.",
    );
    assert.equal(
      text(monthSoFar(NOW, { kind: "custom", ...later })),
      "The comparison dates start on Fri 1 Jan 2027.",
    );
  });

  it("refuses a record it can't place in time", () => {
    assert.throws(
      () => compare(totalCost, source([record("soon", { cost: "1" })])),
      /not a time/,
    );
  });
});
