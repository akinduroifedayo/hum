import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import {
  type BacklogOrder,
  compareReportCalculation,
  completeReportResult,
  connectReportCharts,
  type Formula,
  type FormulaExpression,
  firstReportPage,
  groupReportChart,
  isReportBacklogChart,
  newReportChart,
  newReportChartOptions,
  type PmComplianceCycle,
  parseReportDefinition,
  parseReportRun,
  parseReportTemplateDefinition,
  projectReportChart,
  type ReportBacklogChart,
  type ReportCalculation,
  type ReportComplianceChart,
  ReportProblem,
  type ReportResult,
  reportBacklogResult,
  reportCalculationDates,
  reportChartDetails,
  reportChartTarget,
  reportComplianceResult,
  reportEvidencePage,
  reportTemplateOf,
} from "../src/index.ts";

const id = (n: number) =>
  `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const AT = "2026-12-22T08:00:00.000Z";
const FILLER = { id: id(31), name: "Filler", code: "AST-1" };
const CAPPER = { id: id(32), name: "Capper", code: "AST-2" };
const DAY = { id: id(41), name: "Day crew" };
const NIGHT = { id: id(42), name: "Night crew" };

const sum = (field: string): FormulaExpression => ({
  kind: "sum",
  of: { kind: "field", field },
  where: null,
});
const plain = (expression: FormulaExpression): Formula => ({
  expression,
  classes: null,
  formats: [],
});
const onTimeRate = plain({
  kind: "percentage",
  left: sum("on_time"),
  right: sum("due"),
});
const calculationOf = (
  formula: Formula,
  comparison: ReportCalculation["comparison"] = { kind: "none" },
): ReportCalculation => ({
  name: "Sample formula",
  description: "A private note",
  formula,
  comparison,
});

const order = (n: number, over: Partial<BacklogOrder> = {}): BacklogOrder => ({
  id: id(1000 + n),
  code: `WO-${n}`,
  title: `Sample work ${n}`,
  status: "approved",
  priority: 3,
  scheduled_day: null,
  scheduled_shift_id: null,
  estimated_hours: null,
  planned_headcount: null,
  labour_hours_override: 15,
  asset: FILLER,
  locations: [],
  assigned: [],
  ...over,
});
const cycle = (
  n: number,
  outcome: PmComplianceCycle["outcome"],
  crew: PmComplianceCycle["crew"],
  on = "2026-12-10",
): PmComplianceCycle => ({
  pm: {
    id: id(200),
    number: "PM-1",
    name: "Sample plan",
    kind: "asset",
    mode: "fixed",
  },
  asset: FILLER,
  crew,
  cycle: n,
  due_on: on,
  due_reading: null,
  on,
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

function backlogChart(over: Partial<ReportBacklogChart> = {}) {
  const chart = newReportChart(id(8), "backlog_count");
  assert.ok(isReportBacklogChart(chart));
  return { ...chart, ...over };
}
function pmChart(over: Partial<ReportComplianceChart> = {}) {
  const chart = newReportChart(id(9), "pm_compliance");
  assert.ok(chart.measure === "pm_compliance");
  return { ...chart, ...over };
}
const backlogResult = (chart: ReportBacklogChart, orders: BacklogOrder[]) =>
  reportBacklogResult(chart, {
    state: "available",
    site_id: id(1),
    as_of: AT,
    definition: "How Backlog is counted",
    orders,
    limits: { count: null, hours: null },
  });
const pmResult = (chart: ReportComplianceChart, cycles: PmComplianceCycle[]) =>
  reportComplianceResult(chart, AT, {
    range: { from: "2026-11-23", to: "2026-12-22", today: "2026-12-22" },
    definition: { metric: "On time over due", target: null, route: "Per stop" },
    cycles,
  });

/** What a reader's device holds after a run sends this result. */
function received(result: ReportResult): ReportResult {
  const run = {
    id: id(1),
    report_id: null,
    name: "Sample",
    state: "ready",
    progress: { done: 1, total: 1 },
    started_at: AT,
    finished_at: AT,
    results: [result],
  };
  const [read] = parseReportRun(JSON.parse(JSON.stringify(run))).results ?? [];
  assert.ok(read);
  return read;
}

const byCrew: ReportComplianceChart = pmChart({
  group: "crew",
  presentation: "bar",
});
const full: ReportComplianceChart = {
  ...byCrew,
  options: {
    ...newReportChartOptions(byCrew, "line"),
    colors: ["rose", "iris", "teal"],
    legend: "bottom",
    precision: 1,
  },
  pivot: {
    rows: ["crew"],
    columns: ["asset"],
    measures: ["pm_compliance"],
    sort: { measure: "pm_compliance", direction: "desc" },
    limit: null,
  },
  calculation: calculationOf(onTimeRate, { kind: "matched_elapsed" }),
};
/** Nine of ten on time, then 50 of 100. */
const cycles = [
  ...Array.from({ length: 10 }, (_, n) =>
    cycle(n, n < 9 ? "on_time" : "late", DAY),
  ),
  ...Array.from({ length: 100 }, (_, n) =>
    cycle(100 + n, n < 50 ? "on_time" : "overdue", NIGHT),
  ),
];

describe("saving a chart's options, pivot and calculation", () => {
  const refuses = (chart: object, field: string) =>
    assert.throws(
      () => parseReportDefinition({ charts: [chart] }),
      (err) => err instanceof ReportProblem && err.field === field,
      field,
    );

  it("keeps them whole through JSON, and still reads a chart without them", () => {
    for (const chart of [full, byCrew, backlogChart()]) {
      const definition = { charts: [chart] };
      assert.deepEqual(
        parseReportDefinition(JSON.parse(JSON.stringify(definition))),
        definition,
      );
    }
  });

  it("refuses chart options that are broken or don't fit the chart", () => {
    refuses(
      { ...full, options: { ...full.options, legend: "all" } },
      "options",
    );
    refuses({ ...full, options: null }, "options");
    refuses(
      { ...full, options: newReportChartOptions(byCrew, "area") },
      "options",
    );
    refuses(
      {
        ...backlogChart(),
        options: newReportChartOptions(backlogChart(), "line"),
      },
      "options",
    );
  });

  it("refuses a pivot over anything but the chart's own source", () => {
    for (const change of [
      { rows: ["priority"] },
      { rows: ["asset"] },
      { measures: ["backlog_count"] },
      { measures: [] },
      { limit: { keep: "top", count: 0, measure: "pm_compliance" } },
      { query: "SELECT 1" },
    ])
      refuses({ ...full, pivot: { ...full.pivot, ...change } }, "pivot");
  });

  it("refuses a formula it can't work out over the chart's values", () => {
    for (const calculation of [
      calculationOf(plain(sum("salary"))),
      calculationOf(plain(sum("labour_hours"))),
      { ...full.calculation, formula: "on_time / due" },
      { ...full.calculation, formula_id: id(500) },
      { ...full.calculation, name: "" },
      { ...full.calculation, comparison: { kind: "custom" } },
    ])
      refuses({ ...full, calculation }, "calculation");
    const mixed = plain({
      kind: "add",
      left: sum("labour_hours"),
      right: { kind: "count", where: null },
    });
    refuses(
      { ...backlogChart(), calculation: calculationOf(mixed) },
      "calculation",
    );
    refuses(
      {
        ...backlogChart(),
        calculation: calculationOf(plain(sum("labour_hours")), {
          kind: "matched_elapsed",
        }),
      },
      "calculation",
    );
  });

  it("leaves out options that a new grouping makes impossible", () => {
    const area = pmChart({ options: newReportChartOptions(pmChart(), "area") });
    const grouped = groupReportChart(area, "crew");
    assert.ok(!("options" in grouped));
    assert.deepEqual(parseReportDefinition({ charts: [grouped] }), {
      charts: [grouped],
    });
    assert.deepEqual(groupReportChart(full, "asset").options, full.options);
  });

  it("carries none of the author's notes or references into a template", () => {
    const { options } = full;
    assert.ok(options?.view === "line");
    const noted = {
      ...full,
      options: { ...options, references: [{ label: "Secret", value: 80 }] },
    };
    const template = reportTemplateOf({ charts: [noted] }, randomUUID);
    assert.doesNotMatch(JSON.stringify(template), /Secret|private note/);
    assert.deepEqual(template.charts[0]?.pivot, full.pivot);
    assert.deepEqual(
      template.charts[0]?.calculation?.formula,
      full.calculation?.formula,
    );
    assert.deepEqual(parseReportTemplateDefinition(template), template);
    assert.throws(() =>
      parseReportTemplateDefinition({ charts: [noted], choose: [] }),
    );
  });
});

describe("working them out from every row", () => {
  it("sends the same drawing, pivot and figures with only the first row", () => {
    const whole = pmResult(full, cycles);
    const sent = received(firstReportPage(whole, 1));
    assert.ok(sent.source === "pm_compliance");
    assert.equal(sent.compliance.cycles.length, 1);
    const details = reportChartDetails(sent);
    assert.deepEqual(details, reportChartDetails(whole));
    assert.deepEqual(details, reportChartDetails(received(whole)));

    assert.ok(details.drawing?.state === "drawn");
    assert.deepEqual(
      details.drawing.series.map(({ of, color, marks }) => [
        of.kind === "group" && of.label,
        color,
        marks.find(({ value }) => value !== null)?.shown,
      ]),
      [
        ["Day crew", "rose", 90],
        ["Night crew", "iris", 50],
      ],
    );
    assert.ok(details.pivot?.state === "ready");
    assert.deepEqual(details.pivot.rows[0]?.cells[0], [
      {
        value: 53.6,
        numerator: 59,
        denominator: 110,
        records: 110,
        counted: 110,
      },
    ]);
    const { total, groups } = details.calculation ?? {};
    assert.ok(total?.state === "known");
    assert.equal(total.value, "53.6");
    assert.deepEqual(
      groups?.map(({ label, outcome }) => [
        label,
        outcome.state === "known" && outcome.value,
      ]),
      [
        ["Day crew", "90"],
        ["Night crew", "50"],
      ],
    );
  });

  it("classifies each group from its own total and keeps missing hours unknown", () => {
    const formula: Formula = {
      ...plain(sum("labour_hours")),
      classes: {
        bands: [
          { name: "Low", to: { value: "10", inclusive: false } },
          { name: "Moderate", to: { value: "20", inclusive: true } },
        ],
        above: "High",
      },
    };
    const chart = backlogChart({
      group: "asset",
      presentation: "bar",
      calculation: calculationOf(formula),
    });
    const { calculation } = reportChartDetails(
      backlogResult(chart, [
        order(1),
        order(2),
        order(3, { asset: CAPPER }),
        order(4, { asset: null, labour_hours_override: null }),
      ]),
    );
    assert.deepEqual(
      calculation?.groups.map(({ key, outcome }) => [
        key,
        outcome.state === "known" ? outcome.class?.name : outcome.state,
      ]),
      [
        [CAPPER.id, "Moderate"],
        [FILLER.id, "High"],
        [null, "missing"],
      ],
    );
    assert.equal(calculation?.total.state, "missing");
  });

  it("judges the official target on whole figures only", () => {
    const chart = pmChart();
    const gauge = newReportChartOptions(chart, "gauge");
    const sent = firstReportPage(pmResult(chart, cycles), 1);
    assert.partialDeepStrictEqual(
      reportChartTarget(sent, gauge, { pm_compliance: 50 }),
      { kind: "official", actual: 54, state: "on_target" },
    );
  });

  it("says a pivot is too large instead of sending it", () => {
    const chart = backlogChart({
      pivot: {
        rows: ["asset"],
        columns: ["location"],
        measures: ["backlog_count"],
        sort: null,
        limit: null,
      },
    });
    const orders = Array.from({ length: 101 }, (_, n) =>
      order(n, {
        asset: { id: id(3000 + n), code: null, name: `Asset ${n}` },
        locations: [{ id: id(4000 + n), code: null, name: `Line ${n}` }],
      }),
    );
    const sent = received(firstReportPage(backlogResult(chart, orders), 1));
    assert.deepEqual(reportChartDetails(sent), {
      pivot: { state: "too_large" },
    });
    assert.equal(projectReportChart(sent).total.value, 101);
  });
});

describe("comparing a chart's calculation with earlier dates", () => {
  function comparedResult() {
    const dates = reportCalculationDates(full, {
      time_zone: "America/Chicago",
      now: new Date(AT),
    });
    assert.ok(full.calculation && dates?.state === "dated");
    const { current } = dates;
    const result = pmResult(full, cycles);
    assert.deepEqual(
      [current.from, current.to],
      [result.compliance.range.from, result.compliance.range.to],
    );
    const earlier = [
      cycle(1, "on_time", DAY, "2026-11-22"),
      cycle(2, "late", DAY, "2026-10-24"),
      cycle(3, "on_time", DAY, "2026-10-23"),
    ];
    const comparison = compareReportCalculation(full.calculation, dates, {
      recorded_from: "2026-01-01T00:00:00.000Z",
      cycles: (period) => (period === current ? cycles : earlier),
    });
    return { ...result, comparison };
  }

  it("compares matched periods and survives paging and reading back", async () => {
    const whole = comparedResult();
    assert.ok(whole.comparison.state === "dated");
    assert.deepEqual(whole.comparison.change, {
      value: "3.6",
      unit: { kind: "percent" },
    });
    const sent = received(firstReportPage(whole, 1));
    assert.ok(sent.source === "pm_compliance");
    assert.deepEqual(sent.comparison, whole.comparison);
    const complete = await completeReportResult<never>(sent, async (ask) =>
      reportEvidencePage(whole, ask),
    );
    assert.deepEqual(complete, whole);
    assert.ok(!("error" in complete));
    assert.deepEqual(reportChartDetails(complete), reportChartDetails(sent));
  });

  it("refuses a repeated cycle before a pivot or formula can count it twice", async () => {
    const whole = comparedResult();
    const [first] = whole.compliance.cycles;
    assert.ok(first);
    const withCycles = (own: PmComplianceCycle[]): ReportResult => ({
      ...whole,
      compliance: { ...whole.compliance, cycles: own },
    });
    assert.throws(
      () => received(withCycles([first, first])),
      (err) => err instanceof ReportProblem && err.field === "source",
    );

    const last = whole.compliance.cycles.length - 1;
    const faulty = withCycles(
      whole.compliance.cycles.map((each, n) => (n === last ? first : each)),
    );
    const sent = received(firstReportPage(whole, 1));
    await assert.rejects(
      completeReportResult<never>(sent, async (ask) =>
        reportEvidencePage(faulty, ask),
      ),
      /pages repeat a record/,
    );
  });

  it("doesn't pass the whole chart's comparison off as a selection's", () => {
    const [connected] = connectReportCharts(
      { connections: [] },
      [comparedResult()],
      { field: "crew", key: DAY.id },
    );
    assert.ok(connected?.effect === "filter");
    assert.ok(!("comparison" in connected.result));
    const { calculation } = reportChartDetails(connected.result);
    assert.ok(calculation?.total.state === "known");
    assert.equal(calculation.total.value, "90");
  });

  it("asks for no periods when nothing is compared", () => {
    const clock = { time_zone: "America/Chicago", now: new Date(AT) };
    assert.equal(reportCalculationDates(byCrew, clock), null);
    assert.equal(
      reportCalculationDates(
        { ...full, calculation: calculationOf(onTimeRate) },
        clock,
      ),
      null,
    );
  });
});
