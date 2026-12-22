import assert from "node:assert/strict";
import { it } from "node:test";
import {
  type BacklogOrder,
  type ChartExplanation,
  chartExplanationFacts,
  chartInsightSubject,
  chartObservation,
  chartObservationText,
  explainPmCompliance,
  explainReportChart,
  type FormulaExpression,
  filterReportChart,
  firstReportPage,
  groupReportChart,
  isReportBacklogChart,
  isReportCostChart,
  isReportPartsChart,
  isReportReliabilityChart,
  newReportChart,
  type PmComplianceAnswer,
  type PmComplianceCycle,
  parseChartInsightAnswer,
  parseDismissPmInsight,
  pmDay,
  type ReportBacklogResult,
  type ReportCalculation,
  type ReportCostResult,
  type ReportPartsResult,
  ReportProblem,
  type ReportReliabilityResult,
  type ReportResult,
  reportBacklogResult,
  reportComplianceResult,
  reportCostResult,
  reportCostResultBefore,
  reportPartsResult,
  reportReliabilityResult,
  sameChartObservation,
} from "../src/index.ts";
import { type MaintenanceCost, withoutLabourCost } from "../src/report-cost.ts";
import { reliabilityPeriods } from "../src/report-reliability.ts";

const CHART = "10000000-0000-4000-8000-000000000001";
const LINE_3 = "10000000-0000-4000-8000-000000000003";
const LINE_4 = "10000000-0000-4000-8000-000000000004";
const SITE = "10000000-0000-4000-8000-000000000009";
const AT = "2026-12-20T10:00:00.000Z";

const order = (
  n: number,
  line: string,
  hours: number | null = 1,
): BacklogOrder => ({
  id: `20000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  code: `WO-${n}`,
  title: "Sample job",
  status: "approved",
  priority: 3,
  scheduled_day: null,
  scheduled_shift_id: null,
  estimated_hours: hours,
  planned_headcount: 1,
  labour_hours_override: null,
  asset: null,
  locations: [
    { id: line, code: null, name: line === LINE_3 ? "Line 3" : "Line 4" },
  ],
  assigned: [],
});
const orders = (line3: number, line4: number) => [
  ...Array.from({ length: line3 }, (_, n) => order(n, LINE_3)),
  ...Array.from({ length: line4 }, (_, n) => order(100 + n, LINE_4)),
];

function backlog(
  held: BacklogOrder[],
  {
    measure = "backlog_count",
    location = null,
    calculation,
  }: {
    measure?: "backlog_count" | "backlog_hours";
    location?: string | null;
    calculation?: ReportCalculation;
  } = {},
): ReportBacklogResult {
  const chart = filterReportChart(
    groupReportChart(newReportChart(CHART, measure), "location"),
    { location },
  );
  assert.ok(isReportBacklogChart(chart));
  const saved = calculation ? { ...chart, calculation } : chart;
  return reportBacklogResult(saved, {
    state: "available",
    site_id: SITE,
    as_of: AT,
    definition: "Open work orders.",
    limits: { count: null, hours: null },
    orders: held,
  });
}

const period = (from: string, to: string) => ({
  from,
  to,
  start: `${from}T00:00:00.000Z`,
  end: `${to}T23:59:59.000Z`,
  ended: true,
});
const EARLIER = { from: "2026-12-01", to: "2026-12-07" };
const COMPARED = {
  state: "dated" as const,
  time_zone: "UTC",
  as_of: AT,
  current: period("2026-12-08", "2026-12-14"),
  previous: period(EARLIER.from, EARLIER.to),
};
const comparedWith = (
  now: ReportBacklogResult,
  before: ReportBacklogResult,
): ReportBacklogResult => ({
  ...now,
  period: { dates: COMPARED, previous: before },
});

const observed = (result: ReportResult) =>
  chartObservation(explainReportChart(result), result);
const factsOf = (explanation: ChartExplanation) =>
  chartExplanationFacts(explanation, "UTC", "en-GB");

const calculationOf = (
  name: string,
  expression: FormulaExpression,
): ReportCalculation => ({
  name,
  description: null,
  formula: { expression, classes: null, formats: [] },
  comparison: { kind: "none" },
});
const countOrders: FormulaExpression = { kind: "count", where: null };
const totalOf = (field: string): FormulaExpression => ({
  kind: "sum",
  of: { kind: "field", field },
  where: null,
});
const times = (value: string) =>
  calculationOf("Sample multiple", {
    kind: "multiply",
    left: countOrders,
    right: { kind: "number", value, unit: { kind: "number" } },
  });
const doubled = (line3: number, line4: number) =>
  backlog(orders(line3, line4), { calculation: times("2") });

function pms(over: Partial<PmComplianceAnswer> = {}): PmComplianceAnswer {
  const counts = {
    on_time: 9,
    early: 0,
    late: 1,
    overdue: 0,
    skipped: 0,
    paused: 2,
    switched_off: 0,
  };
  return {
    range: { from: "2026-12-08", to: "2026-12-14", today: "2026-12-20" },
    site: {
      due: 10,
      left_out: 2,
      rate: 90,
      counts,
      shares: {} as PmComplianceAnswer["site"]["shares"],
      target: null,
      state: "no_target_set",
      more_on_time_needed: null,
    },
    crews: [],
    assets: [],
    switched_off: { pms: 0, cycles: 0, list: [] },
    assets_with_cycles: 0,
    definition: { metric: "On time over due.", target: null, route: "Routes." },
    comparison: {
      previous: {
        from: "2026-12-01",
        to: "2026-12-07",
        due: 10,
        on_time: 7,
        left_out: 0,
      },
      recorded_from: "2026-01-01",
      trend: { current: [], previous: [] },
    },
    ...over,
  };
}

const explainPms = (answer: PmComplianceAnswer) =>
  explainPmCompliance(answer, { as_of: AT, filters: { crew: "none" } });

function cost(measure: "cost_total" | "cost_labour" | "cost_parts") {
  const chart = newReportChart(CHART, measure);
  assert.ok(isReportCostChart(chart));
  const posting = {
    source: "time" as const,
    kind: "labour" as const,
    at: AT,
    amount: "90.00",
    no_cost: false,
    name: "Sample Technician",
    work_order: null,
    assets: [],
    locations: [],
    cost_centre: null,
  };
  const answer: MaintenanceCost = {
    site_id: SITE,
    as_of: AT,
    definition: "Recorded charges.",
    currency: "EUR",
    time_zone: "UTC",
    range: { from: "2026-12-01", to: "2026-12-20", today: "2026-12-20" },
    excludes_labour: false,
    postings: [
      { ...posting, id: "1" },
      {
        ...posting,
        id: "2",
        source: "stock",
        kind: "parts",
        amount: "10.00",
        name: "Sample seal",
      },
    ],
  };
  return { chart, answer };
}

function comparedCost(
  measure: "cost_total" | "cost_labour",
  {
    now: seenNow = (answer) => answer,
    before: seenBefore = (answer) => answer,
  }: {
    now?: (answer: MaintenanceCost) => MaintenanceCost;
    before?: (answer: MaintenanceCost) => MaintenanceCost;
  } = {},
): ReportCostResult {
  const { chart, answer } = cost(measure);
  const earlier: MaintenanceCost = {
    ...answer,
    range: { ...EARLIER, today: "2026-12-20" },
    postings: answer.postings.map((posting) => ({
      ...posting,
      at: "2026-12-02T10:00:00.000Z",
      amount: posting.kind === "labour" ? "50.00" : posting.amount,
    })),
  };
  return {
    ...reportCostResult(chart, seenNow(answer)),
    period: {
      dates: COMPARED,
      previous: reportCostResultBefore(
        chart,
        seenBefore(earlier),
        COMPARED.previous.end,
      ),
    },
  };
}

function issued(quantities: string[], stock_unit = "each"): ReportPartsResult {
  const chart = newReportChart(CHART, "parts_issued");
  assert.ok(isReportPartsChart(chart));
  return reportPartsResult(chart, {
    as_of: AT,
    range: { from: "2026-12-08", to: "2026-12-14", today: "2026-12-20" },
    movements: quantities.map((quantity, n) => ({
      id: `m${n}`,
      kind: "issue",
      made_at: "2026-12-10T10:00:00.000000Z",
      quantity,
      part: { id: "p1", code: "PRT-1", name: "Sample seal", stock_unit },
      storeroom: { id: "s1", name: "Main store" },
      bin: { id: "b1", name: "A1" },
      original_issue: null,
      work_order: null,
      asset: null,
      cost_centre: "Sample outage",
      pending: false,
    })),
  });
}
const comparedParts = (
  now: ReportPartsResult,
  before: ReportPartsResult,
): ReportPartsResult => ({
  ...now,
  period: { dates: COMPARED, previous: before },
});

function stopsOver(
  measure: "downtime" | "time_to_repair",
  { from, to }: { from: string; to: string },
  stops: [day: string, hours: number][],
): ReportReliabilityResult {
  const chart = newReportChart(CHART, measure);
  assert.ok(isReportReliabilityChart(chart));
  const recorded_from = "2026-01-01T00:00:00.000Z";
  const definition = { metric: "How stops are counted.", target: null };
  return reportReliabilityResult(chart, {
    site_id: SITE,
    as_of: AT,
    recorded_from,
    ...reliabilityPeriods(
      { from: pmDay(from), to: pmDay(to) },
      new Date(AT),
      "UTC",
    ),
    targets: { downtime: null, time_to_repair: null, time_between_stops: null },
    definition: {
      downtime: definition,
      time_to_repair: definition,
      time_between_stops: definition,
    },
    assets: [
      { id: "a1", code: "AST-1", name: "Filler", recorded_from, retired: [] },
    ],
    stops: stops.map(([day, hours], n) => ({
      id: `stop${n}`,
      asset_id: "a1",
      work_order: { id: `w${n}`, code: `WO-${n}` },
      stopped_at: `${day}T08:00:00.000Z`,
      restarted_at: `${day}T${String(8 + hours).padStart(2, "0")}:00:00.000Z`,
    })),
  });
}

it("compares cost with the run's earlier period", () => {
  const result = comparedCost("cost_total");
  const explanation = explainReportChart(result);
  const euros = { kind: "money", currency: "EUR" };
  assert.deepEqual(explanation.change, {
    state: "known",
    previous: EARLIER,
    now: { value: "100", unit: euros },
    before: { value: "60", unit: euros },
    change: { value: "40", unit: euros },
  });
  const observation = observed(result);
  assert.ok(observation);
  assert.equal(
    chartObservationText(explanation, observation, "en-GB"),
    "Went from €60.00 to €100.00.",
  );
  assert.deepEqual(explainReportChart(firstReportPage(result, 1)), explanation);
  const answer = {
    explanation,
    insight: { ai: true, hidden: false, observation },
  };
  assert.deepEqual(
    parseChartInsightAnswer(JSON.parse(JSON.stringify(answer))),
    answer,
  );
});

it("compares only cost the reader may see, and nothing of what is hidden", () => {
  const hidden = { now: withoutLabourCost, before: withoutLabourCost };
  const total = comparedCost("cost_total", hidden);
  const seen = explainReportChart(total);
  assert.partialDeepStrictEqual(seen.change, {
    state: "known",
    now: { value: "10" },
    before: { value: "10" },
    change: { value: "0" },
  });
  assert.deepEqual(seen.restricted, [{ kind: "excludes_labour" }]);
  assert.equal(observed(total), null);
  assert.doesNotMatch(
    JSON.stringify([seen, factsOf(seen)]),
    /Technician|90|50|100|60/,
  );

  for (const result of [
    comparedCost("cost_labour", hidden),
    comparedCost("cost_total", { now: withoutLabourCost }),
    comparedCost("cost_total", { before: withoutLabourCost }),
  ]) {
    const { change } = explainReportChart(result);
    assert.deepEqual(change, { state: "restricted" });
    assert.equal(observed(result), null);
  }
});

it("compares no cost with a missing price or another currency", () => {
  for (const before of [
    (answer: MaintenanceCost) => ({ ...answer, currency: "USD" }),
    (answer: MaintenanceCost) => ({
      ...answer,
      postings: answer.postings.map((each) => ({ ...each, no_cost: true })),
    }),
  ]) {
    const result = comparedCost("cost_total", { before });
    assert.deepEqual(explainReportChart(result).change, {
      state: "missing",
      reason: "incomplete_figure",
    });
  }
});

it("compares parts in one stock unit, to the thousandth", () => {
  const result = comparedParts(issued(["1.125", "1.000"]), issued(["1.000"]));
  const explanation = explainReportChart(result);
  assert.partialDeepStrictEqual(explanation.change, {
    state: "known",
    previous: EARLIER,
    now: { value: "2.125" },
    before: { value: "1" },
    change: { value: "1.125" },
  });
  const observation = observed(result);
  assert.ok(observation);
  assert.equal(
    chartObservationText(explanation, observation, "en-GB"),
    "Went from 1 each to 2.125 each.",
  );
  assert.deepEqual(explainReportChart(firstReportPage(result, 1)), explanation);

  const none = comparedParts(issued(["2.000"]), issued([]));
  assert.partialDeepStrictEqual(explainReportChart(none).change, {
    state: "known",
    before: { value: "0" },
  });
  const units = comparedParts(issued(["2.000"]), issued(["1.000"], "metre"));
  assert.deepEqual(explainReportChart(units).change, {
    state: "missing",
    reason: "incomplete_figure",
  });
  assert.equal(observed(units), null);
});

it("compares stops with the run's chosen period, never the days just before", () => {
  const current = { from: "2026-12-08", to: "2026-12-14" };
  const chosen = { from: "2026-11-01", to: "2026-11-07" };
  const comparedStops = (
    measure: "downtime" | "time_to_repair",
    before: [day: string, hours: number][],
  ): ReportReliabilityResult => ({
    ...stopsOver(measure, current, [
      ["2026-12-02", 1],
      ["2026-12-09", 5],
    ]),
    period: {
      dates: { ...COMPARED, previous: period(chosen.from, chosen.to) },
      previous: stopsOver(measure, chosen, before),
    },
  });
  const result = comparedStops("downtime", [["2026-11-02", 3]]);
  assert.partialDeepStrictEqual(result.comparison, {
    ...EARLIER,
    previous: { value: 1 },
  });
  assert.deepEqual(explainReportChart(result).change, {
    state: "known",
    previous: chosen,
    now: { value: "5", unit: { kind: "hours" } },
    before: { value: "3", unit: { kind: "hours" } },
    change: { value: "2", unit: { kind: "hours" } },
  });
  assert.partialDeepStrictEqual(observed(result), {
    kind: "change",
    before: { value: "3" },
  });

  const { period: _, ...alone } = result;
  assert.deepEqual(explainReportChart(alone).change, { state: "not_compared" });
  assert.partialDeepStrictEqual(
    explainReportChart(comparedStops("downtime", [])).change,
    { state: "known", before: { value: "0" } },
  );
  assert.deepEqual(
    explainReportChart(comparedStops("time_to_repair", [])).change,
    { state: "missing", reason: "incomplete_figure" },
  );
});

it("says why there is no earlier figure, even before its dates start", () => {
  const dates = { ...COMPARED, previous: null };
  for (const result of [
    backlog(orders(3, 1)),
    comparedCost("cost_total"),
    issued(["1.000"]),
    stopsOver("downtime", EARLIER, [["2026-12-02", 1]]),
  ]) {
    const { chart } = result;
    const unread = (reason: "before_history" | "dates_not_reached") => ({
      source: "unavailable" as const,
      chart,
      as_of: AT,
      reason,
    });
    const changeWith = (period: NonNullable<ReportBacklogResult["period"]>) =>
      explainReportChart({ ...result, period } as ReportResult).change;
    assert.deepEqual(
      changeWith({ dates, previous: unread("dates_not_reached") }),
      { state: "missing", reason: "dates_not_reached" },
    );
    assert.deepEqual(
      changeWith({ dates: COMPARED, previous: unread("before_history") }),
      { state: "missing", reason: "before_history" },
    );
    assert.deepEqual(changeWith({ dates: COMPARED, previous: null }), {
      state: "not_compared",
    });
  }
});

it("explains the filtered figure, and the same from a cut page", () => {
  const whole = backlog(orders(5, 4), { location: LINE_3 });
  const explanation = explainReportChart(whole);
  assert.partialDeepStrictEqual(explanation, {
    measure: "backlog_count",
    as_of: AT,
    dates: null,
    filters: { location: LINE_3 },
    definition: "Open work orders.",
    total: { value: 5 },
    change: { state: "not_compared" },
  });
  assert.deepEqual(explainReportChart(firstReportPage(whole, 1)), explanation);
  const facts = factsOf(explanation);
  assert.equal(facts[0], "Work orders in the backlog: 5 work orders.");
  assert.ok(facts.includes("Filtered by: location."));
});

it("points out a material change, then a group with half or more, then nothing", () => {
  const grown = comparedWith(backlog(orders(8, 4)), backlog(orders(5, 4)));
  assert.partialDeepStrictEqual(observed(grown), {
    kind: "change",
    now: { value: "12" },
    before: { value: "9" },
  });
  const steady = comparedWith(backlog(orders(6, 4)), backlog(orders(5, 4)));
  assert.deepEqual(observed(steady), {
    kind: "share",
    key: LINE_3,
    label: "Line 3",
    value: 6,
    total: 10,
  });
  assert.equal(observed(backlog(orders(3, 0))), null);
  assert.equal(observed(backlog(orders(1, 1))), null);
});

it("offers no observation over missing estimates and says what is missing", () => {
  const result = backlog([...orders(5, 1), order(50, LINE_3, null)], {
    measure: "backlog_hours",
  });
  const explanation = explainReportChart(result);
  assert.deepEqual(explanation.missing, [
    { kind: "missing_estimates", count: 1 },
  ]);
  assert.deepEqual(explanation.restricted, []);
  assert.equal(observed(result), null);

  const compared = comparedWith(
    backlog(orders(5, 1), { measure: "backlog_hours" }),
    result,
  );
  assert.deepEqual(explainReportChart(compared).change, {
    state: "missing",
    reason: "incomplete_figure",
  });
});

it("tells restricted labour from missing, zero and other kinds", () => {
  const labour = cost("cost_labour");
  const hidden = explainReportChart(
    reportCostResult(labour.chart, withoutLabourCost(labour.answer)),
  );
  assert.deepEqual(hidden.restricted, [{ kind: "excludes_labour" }]);
  assert.deepEqual(hidden.missing, []);
  assert.deepEqual(hidden.total, { value: null, records: null, counted: null });
  assert.doesNotMatch(JSON.stringify([hidden, factsOf(hidden)]), /90/);

  const total = cost("cost_total");
  const seen = explainReportChart(
    reportCostResult(total.chart, withoutLabourCost(total.answer)),
  );
  assert.equal(seen.total.value, 10);
  assert.equal(seen.calculation, null);
  assert.deepEqual(seen.restricted, [{ kind: "excludes_labour" }]);

  const parts = cost("cost_parts");
  assert.deepEqual(
    explainReportChart(
      reportCostResult(parts.chart, withoutLabourCost(parts.answer)),
    ).restricted,
    [],
  );
  const none = explainReportChart(
    reportCostResult(total.chart, { ...total.answer, postings: [] }),
  );
  assert.equal(none.total.value, 0);
  assert.deepEqual([none.missing, none.restricted], [[], []]);
});

it("explains the calculated result a chart shows, then the records behind it", () => {
  const whole = doubled(2, 1);
  const explanation = explainReportChart(whole);
  assert.equal(explanation.calculation?.name, "Sample multiple");
  assert.partialDeepStrictEqual(explanation.calculation?.outcome, {
    state: "known",
    value: "6",
    unit: { kind: "work_orders" },
  });
  assert.deepEqual(explanation.total, { value: 3, records: 3, counted: 3 });
  assert.deepEqual(factsOf(explanation).slice(0, 4), [
    "Sample multiple: 6 work orders.",
    "Number of records: 3 work orders. From 3 records.",
    "Number of records × 2: 6 work orders",
    "Work orders in the backlog: 3 work orders.",
  ]);
  assert.deepEqual(explainReportChart(firstReportPage(whole, 1)), explanation);
});

it("follows edited records, filters and formulas to the new result", () => {
  const resultOf = (result: ReportResult) => {
    const outcome = explainReportChart(result).calculation?.outcome;
    return outcome?.state === "known" ? outcome.value : outcome?.state;
  };
  assert.equal(resultOf(doubled(3, 1)), "8");
  assert.equal(
    resultOf(
      backlog(orders(3, 1), { location: LINE_3, calculation: times("2") }),
    ),
    "6",
  );
  const edited = backlog(orders(3, 1), { calculation: times("3") });
  assert.equal(resultOf(edited), "12");
  assert.notEqual(
    chartInsightSubject(edited.chart),
    chartInsightSubject(doubled(3, 1).chart),
  );
});

it("observes the calculated figures, not the ones behind them", () => {
  const result = doubled(4, 1);
  const observation = observed(result);
  assert.ok(observation);
  assert.deepEqual(observation, {
    kind: "share",
    key: LINE_3,
    label: "Line 3",
    value: 8,
    total: 10,
    unit: { kind: "work_orders" },
  });
  const explanation = explainReportChart(result);
  assert.equal(
    chartObservationText(explanation, observation, "en-GB"),
    "Line 3: 8 work orders of 10 work orders.",
  );
  const answer = {
    explanation,
    insight: { ai: true, hidden: false, observation },
  };
  assert.deepEqual(
    parseChartInsightAnswer(JSON.parse(JSON.stringify(answer))),
    answer,
  );

  assert.partialDeepStrictEqual(
    observed(comparedWith(doubled(4, 2), doubled(3, 1))),
    { kind: "change", now: { value: "12" }, before: { value: "8" } },
  );
  const less = calculationOf("One fewer", {
    kind: "subtract",
    left: countOrders,
    right: { kind: "number", value: "1", unit: { kind: "work_orders" } },
  });
  assert.equal(observed(backlog(orders(5, 1), { calculation: less })), null);
});

it("tells a missing, empty, unread or restricted result from the base figure", () => {
  const hours = calculationOf("Sample hours", totalOf("labour_hours"));
  const unknown = backlog([...orders(4, 1), order(50, LINE_3, null)], {
    calculation: hours,
  });
  const known = backlog(orders(4, 1), { calculation: hours });
  assert.equal(explainReportChart(unknown).total.value, 6);
  assert.deepEqual(explainReportChart(comparedWith(known, unknown)).change, {
    state: "missing",
    reason: "incomplete_figure",
  });

  const empty = backlog([], {
    calculation: calculationOf("Sample average", {
      kind: "average",
      of: { kind: "field", field: "labour_hours" },
      where: null,
    }),
  });
  const whole = doubled(4, 1);
  const unread: ReportResult = {
    source: "unavailable",
    chart: whole.chart,
    as_of: AT,
    reason: "before_history",
  };
  const cut = firstReportPage(whole, 1);
  assert.ok(cut.source === "backlog" && cut.page);
  const restricted: ReportResult = {
    ...cut,
    page: {
      ...cut.page,
      details: { calculation: { total: { state: "restricted" }, groups: [] } },
    },
  };
  for (const [result, headline] of [
    [unknown, "Sample hours: Unknown."],
    [empty, "Sample average: No result."],
    [unread, "Sample multiple: Unknown."],
    [restricted, "Sample multiple: You can’t see this result."],
  ] as const) {
    assert.equal(factsOf(explainReportChart(result))[0], headline);
    assert.equal(observed(result), null, headline);
  }
  assert.deepEqual(explainReportChart(restricted).calculation, {
    name: "Sample multiple",
    outcome: { state: "restricted" },
  });
});

it("explains a PM chart's calculated rate and compares its crews by it", () => {
  const cycle = (
    n: number,
    outcome: PmComplianceCycle["outcome"],
    crew: PmComplianceCycle["crew"],
  ): PmComplianceCycle => ({
    pm: {
      id: "10000000-0000-4000-8000-000000000200",
      number: "PM-1",
      name: "Sample plan",
      kind: "asset",
      mode: "fixed",
    },
    asset: {
      id: "10000000-0000-4000-8000-000000000031",
      name: "Filler",
      code: "AST-1",
    },
    crew,
    cycle: n,
    due_on: "2026-12-10",
    due_reading: null,
    on: "2026-12-10",
    outcome,
    still_open: false,
    work_order: null,
    done_on: null,
    window_closed_on: null,
    days_after_window: null,
    reason: null,
    by: null,
    at: null,
  });
  const day = { id: LINE_3, name: "Day crew" };
  const night = { id: LINE_4, name: "Night crew" };
  const chart = newReportChart(CHART, "pm_compliance");
  assert.ok(chart.measure === "pm_compliance");
  const result = reportComplianceResult(
    {
      ...chart,
      group: "crew",
      presentation: "bar",
      calculation: calculationOf("Late rate", {
        kind: "percentage",
        left: totalOf("late"),
        right: totalOf("due"),
      }),
    },
    AT,
    {
      range: { from: "2026-12-01", to: "2026-12-20", today: "2026-12-20" },
      definition: { metric: "On time over due.", target: null, route: "Each." },
      cycles: [
        ...Array.from({ length: 10 }, (_, n) =>
          cycle(n, n < 1 ? "late" : "on_time", day),
        ),
        ...Array.from({ length: 5 }, (_, n) =>
          cycle(100 + n, n < 4 ? "late" : "on_time", night),
        ),
      ],
    },
  );
  assert.equal(factsOf(explainReportChart(result))[0], "Late rate: 33.3%.");
  assert.deepEqual(observed(result), {
    kind: "apart",
    key: LINE_4,
    label: "Night crew",
    value: 80,
    total: 33.3,
    unit: { kind: "percent" },
  });

  const hidden: ReportResult = {
    ...result,
    comparison: { state: "restricted" },
  };
  assert.deepEqual(explainReportChart(hidden).change, { state: "restricted" });
  assert.equal(observed(hidden), null);
});

it("explains the PM compliance page over its own filters and dates", () => {
  const explanation = explainPms(pms());
  assert.partialDeepStrictEqual(explanation, {
    dates: { from: "2026-12-08", to: "2026-12-14" },
    filters: { crew: "none" },
    total: { value: 90, records: 12, counted: 10 },
    change: { state: "known", change: { value: "20" } },
    notes: [{ kind: "left_out", count: 2 }],
  });
  const observation = chartObservation(explanation);
  assert.ok(observation);
  assert.equal(
    chartObservationText(explanation, observation, "en-GB"),
    "Went from 70% to 90%.",
  );
});

it("says when PM history is missing instead of comparing it", () => {
  const { comparison } = pms();
  assert.ok(comparison);
  const explanation = explainPms(
    pms({ comparison: { ...comparison, recorded_from: "2026-12-05" } }),
  );
  assert.deepEqual(explanation.change, {
    state: "missing",
    reason: "incomplete_history",
  });
  assert.equal(chartObservation(explanation), null);
});

it("keeps an observation the same until it moves materially", () => {
  const share = (value: number, key = LINE_3) =>
    ({ kind: "share", key, label: "Line 3", value, total: 20 }) as const;
  const same = (value: number, key?: string) =>
    sameChartObservation("backlog_count", share(10), share(value, key));
  assert.equal(same(12), true);
  assert.equal(same(13), false);
  assert.equal(same(10, LINE_4), false);
});

it("keeps a chart's subject over a new title, not over new filters", () => {
  const chart = newReportChart(CHART, "backlog_count");
  const subject = chartInsightSubject(chart);
  assert.equal(
    chartInsightSubject({ ...chart, title: "Renamed", presentation: "table" }),
    subject,
  );
  assert.notEqual(
    chartInsightSubject(filterReportChart(chart, { location: LINE_3 })),
    subject,
  );
});

it("reads an answer back whole and refuses a broken dismissal", () => {
  const result = comparedWith(backlog(orders(8, 4)), backlog(orders(5, 4)));
  const answer = {
    explanation: explainReportChart(result),
    insight: { ai: true, hidden: false, observation: observed(result) },
  };
  assert.deepEqual(
    parseChartInsightAnswer(JSON.parse(JSON.stringify(answer))),
    answer,
  );
  for (const body of [null, {}, { observation: { kind: "cause" } }])
    assert.throws(() => parseDismissPmInsight(body), ReportProblem);
});
