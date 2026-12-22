import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  connectReportCharts,
  filterReportChart,
  firstReportPage,
  groupReportChart,
  isReportCostChart,
  isReportReliabilityChart,
  newReportChart,
  parseReportRun,
  pmDay,
  projectReportChart,
  type ReportChart,
  type ReportMeasure,
  type ReportResult,
  reportCostResult,
  reportReliabilityResult,
  selectReportGroup,
} from "../src/index.ts";
import {
  type MaintenanceCost,
  type MaintenanceCostPosting,
  parseMaintenanceCost,
  withoutLabourCost,
} from "../src/report-cost.ts";
import {
  type ReliabilityAnswer,
  reliabilityPeriods,
} from "../src/report-reliability.ts";
import {
  costTargetText,
  hoursTargetProblem,
  parseSiteTargets,
  readCostTarget,
} from "../src/site-targets.ts";

const id = (n: number) =>
  `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const AT = "2026-12-22T08:00:00.000Z";
const FILLER = { id: id(31), code: "AST-1", name: "Filler" };
const CAPPER = { id: id(32), code: "AST-2", name: "Capper" };

const stop = (n: number, asset_id: string, from: string, to: string) => ({
  id: id(100 + n),
  asset_id,
  work_order: { id: id(200 + n), code: `WO-${n}` },
  stopped_at: `2026-12-10T${from}:00.000Z`,
  restarted_at: `2026-12-10T${to}:00.000Z`,
});
const stops: ReliabilityAnswer = {
  site_id: id(1),
  as_of: AT,
  recorded_from: "2026-01-01T00:00:00.000Z",
  ...reliabilityPeriods(
    { from: pmDay("2026-12-08"), to: pmDay("2026-12-14") },
    new Date(AT),
    "UTC",
  ),
  targets: { downtime: 2.5, time_to_repair: 1.5, time_between_stops: null },
  definition: {
    downtime: { metric: "Hours stopped", target: null },
    time_to_repair: { metric: "Average stop", target: null },
    time_between_stops: { metric: "Average gap", target: null },
  },
  assets: [FILLER, CAPPER].map((asset) => ({
    ...asset,
    recorded_from: "2026-01-01T00:00:00.000Z",
    retired: [],
  })),
  stops: [
    stop(1, FILLER.id, "08:00", "10:00"),
    stop(2, CAPPER.id, "12:00", "13:00"),
  ],
};

const posting = (
  n: number,
  amount: string,
  kind: "labour" | "parts",
  asset = FILLER,
): MaintenanceCostPosting => ({
  id: id(300 + n),
  source: kind === "labour" ? "time" : "stock",
  kind,
  at: `2026-12-0${n}T09:00:00.000Z`,
  amount,
  no_cost: false,
  name: "Sample charge",
  work_order: null,
  assets: [asset],
  locations: [],
  cost_centre: null,
});
const cost: MaintenanceCost = {
  site_id: id(1),
  as_of: AT,
  definition: "How cost is counted",
  currency: "EUR",
  time_zone: "UTC",
  range: { from: "2026-12-01", to: "2026-12-31", today: "2026-12-22" },
  excludes_labour: false,
  monthly_target: "100.00",
  postings: [
    posting(1, "60.00", "labour"),
    posting(2, "50.00", "parts", CAPPER),
  ],
};

const chartOf = (measure: ReportMeasure, chartId = id(9)) =>
  newReportChart(chartId, measure);
function resultOf(chart: ReportChart, of = cost): ReportResult {
  if (isReportReliabilityChart(chart))
    return reportReliabilityResult(chart, stops);
  assert.ok(isReportCostChart(chart));
  return reportCostResult(chart, of);
}
function received(result: ReportResult): ReportResult {
  const [sent] =
    parseReportRun(
      JSON.parse(
        JSON.stringify({
          id: id(2),
          report_id: null,
          name: "Sample",
          state: "ready",
          progress: { done: 1, total: 1 },
          started_at: AT,
          finished_at: AT,
          results: [result],
        }),
      ),
    ).results ?? [];
  assert.ok(sent);
  return sent;
}

describe("entering a target", () => {
  it("takes hours above zero to one decimal, and says why not otherwise", () => {
    for (const [value, problem] of [
      [null, null],
      [0.1, null],
      [99_999_999.9, null],
      [100_000_000, "too_high"],
      [0, "not_positive"],
      [-1, "not_positive"],
      [1.25, "not_one_decimal"],
      ["2", "not_one_decimal"],
      [Number.NaN, "not_one_decimal"],
    ] as const)
      assert.equal(hoursTargetProblem(value), problem, String(value));
  });

  it("takes money in the currency's own decimals", () => {
    for (const [value, currency, read] of [
      [null, "EUR", { amount: null }],
      ["100", "EUR", { amount: "100.00" }],
      ["0.01", "EUR", { amount: "0.01" }],
      ["100.500", "EUR", { amount: "100.50" }],
      ["100.505", "EUR", { problem: "too_precise" }],
      ["100", "JPY", { amount: "100" }],
      ["100.5", "JPY", { problem: "too_precise" }],
      ["1.234", "KWD", { amount: "1.234" }],
      ["99999999999.99", "EUR", { amount: "99999999999.99" }],
      ["100000000000", "EUR", { problem: "too_high" }],
      ["0", "EUR", { problem: "not_positive" }],
      ["-5", "EUR", { problem: "not_positive" }],
      ["1e3", "EUR", { problem: "not_an_amount" }],
      [100, "EUR", { problem: "not_an_amount" }],
    ] as const)
      assert.deepEqual(
        readCostTarget(value, currency),
        read,
        `${value} ${currency}`,
      );
    assert.equal(costTargetText("1000.50", "EUR"), "€1,000.50");
  });

  it("tells a target that isn't set from one the reader may not know of", () => {
    const hours = { downtime: 2, time_to_repair: null, time_between_stops: 40 };
    const unset = { currency: "EUR", ...hours, cost: null };
    assert.deepEqual(parseSiteTargets(unset), unset);
    const withheld = { currency: "EUR", ...hours };
    assert.ok(!("cost" in parseSiteTargets(withheld)));
    for (const over of [{ cost: "0" }, { cost: 5 }, { downtime: 0 }])
      assert.throws(() => parseSiteTargets({ ...unset, ...over }));
  });
});

describe("targets in report results", () => {
  it("judges the whole site from every row, even when rows are cut", () => {
    for (const [measure, target] of [
      [
        "downtime",
        {
          state: "off_target",
          direction: "at_most",
          entered: 2.5,
          applied: 2.5,
          days: 7,
        },
      ],
      [
        "time_to_repair",
        {
          state: "on_target",
          direction: "at_most",
          entered: 1.5,
          applied: 1.5,
          days: null,
        },
      ],
      ["time_between_stops", { state: "no_target_set" }],
      ["cost_total", { state: "off_target", monthly: 100, scaled: 100 }],
    ] as const) {
      const whole = resultOf(chartOf(measure));
      const cut = received(firstReportPage(whole, 1));
      assert.deepEqual(projectReportChart(whole).target, target, measure);
      assert.deepEqual(projectReportChart(cut).target, target, measure);
    }
    const downtime = received(resultOf(chartOf("downtime")));
    assert.ok(downtime.source === "asset_stops");
    assert.partialDeepStrictEqual(downtime.comparison, {
      from: "2026-12-01",
      to: "2026-12-07",
      previous: { value: 0 },
      change: 3,
      missing_history: false,
    });
  });

  it("keeps the target off a filtered chart and off the parts of cost", () => {
    for (const measure of ["downtime", "cost_total"] as const)
      assert.deepEqual(
        projectReportChart(
          resultOf(filterReportChart(chartOf(measure), { asset: FILLER.id })),
        ).target,
        { state: "whole_site_only" },
      );
    for (const measure of ["cost_parts", "cost_labour"] as const)
      assert.ok(!("target" in projectReportChart(resultOf(chartOf(measure)))));
  });

  it("gives someone who may not see labour no cost target, and no words about one", () => {
    const kept = withoutLabourCost(cost);
    assert.ok(!("monthly_target" in kept));
    for (const chart of [
      chartOf("cost_total"),
      filterReportChart(chartOf("cost_total"), { asset: FILLER.id }),
    ])
      assert.ok(!("target" in projectReportChart(resultOf(chart, kept))));
    assert.throws(() =>
      parseMaintenanceCost({ ...kept, monthly_target: "100.00" }),
    );
  });

  it("reads a run kept before Hum had targets", () => {
    const { monthly_target: _, ...older } = cost;
    const total = received(resultOf(chartOf("cost_total"), older));
    assert.ok(!("target" in projectReportChart(total)));
    const downtime = resultOf(chartOf("downtime"));
    assert.ok(downtime.source === "asset_stops");
    const { target: _target, comparison: _comparison, ...kept } = downtime;
    assert.ok(!("target" in projectReportChart(received(kept))));
  });

  it("never judges the part a selection leaves", () => {
    const [bars, repairs, total] = [
      groupReportChart(chartOf("downtime", id(11)), "asset"),
      chartOf("downtime", id(12)),
      chartOf("cost_total", id(13)),
    ];
    const connections = [
      { from: bars.id, to: repairs.id, effect: "filter" as const },
      { from: bars.id, to: total.id, effect: "highlight" as const },
    ];
    const connect = (of: MaintenanceCost) => {
      const results = [bars, repairs, total].map((each) => resultOf(each, of));
      const source = results[0];
      assert.ok(source);
      return connectReportCharts(
        { connections },
        results,
        selectReportGroup(source, FILLER.id),
      );
    };
    const [, filtered, highlighted] = connect(cost);
    assert.ok(filtered?.effect === "filter");
    assert.equal(filtered.shown.total.value, 2);
    assert.deepEqual(filtered.shown.target, { state: "whole_site_only" });
    assert.ok(
      filtered.result.source === "asset_stops" &&
        !("target" in filtered.result) &&
        !("comparison" in filtered.result),
    );
    assert.ok(highlighted?.effect === "highlight");
    assert.partialDeepStrictEqual(highlighted.shown.target, {
      state: "off_target",
    });
    assert.deepEqual(highlighted.selected.target, { state: "whole_site_only" });

    const [, , withheld] = connect(withoutLabourCost(cost));
    assert.ok(withheld?.effect === "highlight");
    assert.ok(!("target" in withheld.shown));
    assert.ok(!("target" in withheld.selected));
  });
});
