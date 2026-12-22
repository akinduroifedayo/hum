import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type Backlog,
  type BacklogOrder,
  groupReportChart,
  isReportBacklogChart,
  newReportChart,
  newReportChartOptions,
  type PmComplianceCycle,
  parseReportChartOptions,
  projectReportChartOptions,
  type ReportChart,
  type ReportChartOptions,
  ReportChartOptionsProblem,
  type ReportGroup,
  reportBacklogResult,
  reportChartControls,
  reportChartProblems,
  reportChartProblemText,
  reportChartViewChoices,
  reportChartViews,
  reportComplianceResult,
  reportReferenceText,
  reportTemplateChartOptions,
  showReportChartOptionsAs,
} from "../src/index.ts";

const id = (n: number) =>
  `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const FILLER = { id: id(31), code: "AST-1", name: "Filler" };
const CAPPER = { id: id(32), code: "AST-2", name: "Capper" };
const DAY_CREW = { id: id(41), name: "Day crew" };
const AT = "2026-12-22T08:00:00.000Z";

const order = (n: number, over: Partial<BacklogOrder> = {}): BacklogOrder => ({
  id: id(100 + n),
  code: `WO-${n}`,
  title: `Sample work ${n}`,
  status: "approved",
  priority: 3,
  scheduled_day: null,
  scheduled_shift_id: null,
  estimated_hours: 2,
  planned_headcount: 1,
  labour_hours_override: null,
  asset: FILLER,
  locations: [{ id: id(3), code: "LOC-3", name: "Line 3" }],
  assigned: [],
  ...over,
});
const backlog = (orders: BacklogOrder[]): Backlog => ({
  state: "available",
  site_id: id(1),
  as_of: AT,
  definition: "How Backlog is counted",
  orders,
  limits: { count: null, hours: null },
});

const cycle = (
  on: string,
  outcome: PmComplianceCycle["outcome"],
  crew: PmComplianceCycle["crew"] = DAY_CREW,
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
  cycle: 1,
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
const many = (
  n: number,
  on: string,
  outcome: PmComplianceCycle["outcome"],
): PmComplianceCycle[] => Array.from({ length: n }, () => cycle(on, outcome));

const chartOf = (
  measure: ReportChart["measure"],
  group: ReportGroup | null = null,
) => groupReportChart(newReportChart(id(9), measure), group);

function backlogResult(chart: ReportChart, orders: BacklogOrder[]) {
  assert.ok(isReportBacklogChart(chart));
  return reportBacklogResult(chart, backlog(orders));
}
function pmResult(
  chart: ReportChart,
  cycles: PmComplianceCycle[],
  range = { from: "2026-11-30", to: "2026-12-22" },
) {
  assert.ok(chart.measure === "pm_compliance");
  return reportComplianceResult(chart, AT, {
    range: { ...range, today: "2026-12-22" },
    definition: { metric: "On time over due", target: null, route: "Per stop" },
    cycles,
  });
}
function drawn(...args: Parameters<typeof projectReportChartOptions>) {
  const chart = projectReportChartOptions(...args);
  assert.ok(chart.state === "drawn", JSON.stringify(chart));
  return chart;
}
const reasons = (chart: ReportChart, options: ReportChartOptions) =>
  reportChartProblems(chart, options).map((p) => [p.option, p.reason]);

/** Weeks of 1 of 2, nothing due, 3 of 4 and 7 of 8 on time. */
const weeks = [
  cycle("2026-11-30", "on_time"),
  cycle("2026-12-06", "late"),
  cycle("2026-12-08", "paused"),
  ...many(3, "2026-12-14", "on_time"),
  cycle("2026-12-20", "skipped"),
  ...many(7, "2026-12-21", "on_time"),
  cycle("2026-12-22", "overdue"),
];

describe("saving chart options", () => {
  const pm = chartOf("pm_compliance");

  it("keeps every setting of every view through JSON", () => {
    for (const view of reportChartViews) {
      const options = newReportChartOptions(pm, view);
      assert.deepEqual(
        parseReportChartOptions(JSON.parse(JSON.stringify(options))),
        options,
      );
    }
    const line = {
      ...newReportChartOptions(pm, "line"),
      interval: "month",
      axes: { x: "Month due", y: { title: "On time", min: 50, max: 100 } },
      trendline: true,
      references: [{ label: "Last year", value: 88 }],
      colors: ["rose", "iris", "teal"],
      legend: "bottom",
      labels: "values",
      precision: 1,
    };
    assert.deepEqual(parseReportChartOptions(line), line);
  });

  it("refuses what it can't keep whole and names the setting", () => {
    const line = newReportChartOptions(pm, "line");
    for (const [change, field] of [
      [{ view: "radar" }, "view"],
      [{ target: 95 }, "options"],
      [{ stack: "outcome" }, "options"],
      [{ interval: "shift" }, "interval"],
      [{ colors: ["iris", "iris", "teal"] }, "colors"],
      [{ colors: ["iris"] }, "colors"],
      [{ colors: ["red", "iris", "teal"] }, "colors"],
      [{ precision: 0.5 }, "precision"],
      [{ legend: "everywhere" }, "legend"],
      [{ trendline: "yes" }, "trendline"],
      [{ axes: { x: null, y: { title: null, min: -1, max: null } } }, "axes"],
      [{ axes: { x: "", y: { title: null, min: 0, max: null } } }, "axes"],
      [{ references: [{ label: " ", value: 1 }] }, "references"],
      [{ references: [{ label: "A", value: Number.NaN }] }, "references"],
      [
        { references: [{ label: "A", value: 1, kind: "official" }] },
        "references",
      ],
      [{ references: Array(6).fill({ label: "A", value: 1 }) }, "references"],
    ] as const)
      assert.throws(
        () => parseReportChartOptions({ ...line, ...change }),
        (err) =>
          err instanceof ReportChartOptionsProblem && err.field === field,
        JSON.stringify(change),
      );
    assert.throws(() => parseReportChartOptions(null));
  });

  it("offers advanced controls apart from the basic ones", () => {
    const { basic, advanced } = reportChartControls.line;
    assert.ok(basic.includes("interval"));
    for (const control of ["axes", "references", "trendline"] as const) {
      assert.ok(advanced.includes(control));
      assert.ok(!basic.includes(control));
    }
  });

  it("leaves the author's own words and values out of a template", () => {
    const options = parseReportChartOptions({
      ...newReportChartOptions(pm, "combo"),
      axes: {
        x: "Secret",
        y: { title: "Secret", min: 10, max: 90 },
        bars: { title: "Secret", min: null, max: null },
      },
      references: [{ label: "Secret", value: 88 }],
    });
    const template = reportTemplateChartOptions(options);
    assert.doesNotMatch(JSON.stringify(template), /Secret|88/);
    assert.deepEqual(parseReportChartOptions(template), template);
  });
});

describe("choosing a view", () => {
  const blocked = (chart: ReportChart) =>
    Object.fromEntries(
      reportChartViewChoices(chart).flatMap(({ view, problem }) =>
        problem ? [[view, problem.reason]] : [],
      ),
    );

  it("says which views a chart can't use, and why", () => {
    const downtimeOnly = { heatmap: "not_offered", pareto: "not_offered" };
    assert.deepEqual(blocked(chartOf("pm_compliance")), downtimeOnly);
    assert.deepEqual(blocked(chartOf("backlog_count")), {
      ...downtimeOnly,
      line: "needs_dates",
      area: "needs_dates",
      combo: "needs_dates",
      stacked_bar: "needs_group",
      pie: "needs_group",
      donut: "needs_group",
    });
    assert.deepEqual(blocked(chartOf("backlog_hours", "asset")), {
      ...downtimeOnly,
      line: "needs_dates",
      area: "needs_dates",
      combo: "needs_dates",
    });
    assert.deepEqual(blocked(chartOf("downtime")), {
      combo: "not_offered",
      pie: "needs_group",
      donut: "needs_group",
    });
    assert.deepEqual(blocked(chartOf("downtime", "asset")), {
      area: "one_series",
      combo: "not_offered",
      stacked_bar: "one_series",
      heatmap: "one_series",
      pareto: "one_series",
    });
    assert.deepEqual(blocked(chartOf("pm_compliance", "crew")), {
      ...downtimeOnly,
      area: "one_series",
      combo: "one_series",
      pie: "one_series",
      donut: "one_series",
    });
    for (const { problem } of reportChartViewChoices(chartOf("backlog_count")))
      if (problem) assert.match(reportChartProblemText(problem), /\w+\.$/);
  });

  it("explains settings that don't fit the chart", () => {
    const pm = chartOf("pm_compliance");
    const area = newReportChartOptions(pm, "area");
    assert.ok(area.view === "area");
    const y = { title: null, min: 40, max: 120 };
    assert.deepEqual(
      reasons(pm, {
        ...area,
        axes: { x: null, y },
        precision: 2,
        references: [{ label: "Stretch", value: 101 }],
      }),
      [
        ["precision", "too_precise"],
        ["references", "over_100"],
        ["axes", "starts_at_zero"],
        ["axes", "over_100"],
      ],
    );
    assert.deepEqual(
      reasons(pm, {
        ...area,
        view: "line",
        axes: { x: null, y: { title: null, min: 90, max: 80 } },
      }),
      [["axes", "scale_order"]],
    );

    const grouped = chartOf("backlog_count", "priority");
    const stacked = newReportChartOptions(grouped, "stacked_bar");
    assert.ok(stacked.view === "stacked_bar");
    assert.deepEqual(reasons(grouped, { ...stacked, stack: "priority" }), [
      ["stack", "same_as_group"],
    ]);
    assert.deepEqual(reasons(grouped, { ...stacked, stack: "outcome" }), [
      ["stack", "stack_not_offered"],
    ]);
    assert.deepEqual(reasons(grouped, { ...stacked, interval: "week" }), [
      ["interval", "needs_dates"],
    ]);
    const gauge = newReportChartOptions(grouped, "gauge");
    assert.deepEqual(reasons(grouped, gauge), [["max", "needs_max"]]);
  });

  it("keeps the settings the next view can use", () => {
    const pm = chartOf("pm_compliance");
    const line = parseReportChartOptions({
      ...newReportChartOptions(pm, "line"),
      interval: "day",
      precision: 1,
      colors: ["teal", "iris", "rose"],
      references: [{ label: "Last year", value: 88 }],
      axes: { x: "Day due", y: { title: "On time", min: 80, max: null } },
    });
    const area = showReportChartOptionsAs(pm, line, "area");
    assert.partialDeepStrictEqual(area, {
      view: "area",
      interval: "day",
      precision: 1,
      references: [{ label: "Last year", value: 88 }],
      axes: { x: "Day due", y: { title: "On time", min: null } },
    });
    assert.deepEqual(reasons(pm, area), []);

    const stacked = showReportChartOptionsAs(pm, line, "stacked_bar");
    assert.partialDeepStrictEqual(stacked, {
      interval: "day",
      precision: null,
      references: [],
      colors: ["teal", "iris", "rose"],
    });
    for (const view of reportChartViews)
      assert.deepEqual(
        reasons(pm, showReportChartOptionsAs(pm, line, view)),
        view === "heatmap" || view === "pareto"
          ? [["view", "not_offered"]]
          : [],
        view,
      );
  });
});

describe("drawing a trend", () => {
  const pm = chartOf("pm_compliance");
  const result = pmResult(pm, weeks);
  const opening = newReportChartOptions(pm, "line");
  assert.ok(opening.view === "line");
  const line = { ...opening, interval: "week" as const };

  it("sums each period before its rate and leaves a gap with nothing due", () => {
    const chart = drawn(result, line, {});
    assert.deepEqual(
      chart.places.map(({ period }) => period),
      [
        { from: "2026-11-30", to: "2026-12-06" },
        { from: "2026-12-07", to: "2026-12-13" },
        { from: "2026-12-14", to: "2026-12-20" },
        { from: "2026-12-21", to: "2026-12-22" },
      ],
    );
    const [series] = chart.series;
    assert.deepEqual(
      series?.marks.map(({ value, shown }) => [value, shown]),
      [
        [50, 50],
        [null, null],
        [75, 75],
        [87.5, 88],
      ],
    );
    assert.deepEqual(
      series?.marks.map(({ rows }) => rows.length),
      [2, 1, 4, 8],
    );
    assert.equal(chart.unit, "percent");
    assert.equal(chart.calculation, "On time over due");
    assert.deepEqual(chart.gaps, [{ kind: "left_out", count: 1 }]);
  });

  it("clips months to the report's dates", () => {
    const chart = drawn(result, { ...line, interval: "month" }, {});
    assert.deepEqual(
      chart.places.map(({ period }) => period),
      [
        { from: "2026-11-30", to: "2026-11-30" },
        { from: "2026-12-01", to: "2026-12-22" },
      ],
    );
  });

  it("fits a trendline through known periods only", () => {
    const trend = drawn(result, { ...line, trendline: true }, {}).series[0]
      ?.trend;
    assert.ok(trend && trend !== "too_few_points");
    assert.deepEqual([trend.from.place, trend.to.place], [0, 3]);
    assert.ok(Math.abs(trend.from.value - 50) < 1e-9);
    assert.ok(Math.abs(trend.to.value - 87.5) < 1e-9);

    const short = drawn(
      result,
      { ...line, interval: "month", trendline: true },
      {},
    );
    assert.equal(short.series[0]?.trend, "too_few_points");
    assert.equal(drawn(result, line, {}).series[0]?.trend, null);
  });

  it("draws due cycles as bars beside the rate's line", () => {
    const combo = {
      ...newReportChartOptions(pm, "combo"),
      interval: "week" as const,
      precision: 1 as const,
    };
    const [bars, rate] = drawn(result, combo, {}).series;
    assert.deepEqual([bars?.mark, bars?.unit], ["bar", "cycles"]);
    assert.deepEqual(
      bars?.marks.map(({ shown }) => shown),
      [2, 0, 4, 8],
    );
    assert.deepEqual([rate?.mark, rate?.unit], ["line", "percent"]);
    assert.equal(rate?.marks[3]?.shown, 87.5);
    assert.notEqual(bars?.color, rate?.color);
  });

  it("draws a line per group, and explains more than three", () => {
    const grouped = chartOf("pm_compliance", "crew");
    const crews = [1, 2, 3, 4].map((n) =>
      cycle("2026-12-14", "on_time", { id: id(50 + n), name: `Crew ${n}` }),
    );
    const three = drawn(pmResult(grouped, crews.slice(1)), line, {});
    assert.deepEqual(
      three.series.map(({ of }) => of.kind === "group" && of.label),
      ["Crew 2", "Crew 3", "Crew 4"],
    );
    assert.equal(new Set(three.series.map(({ color }) => color)).size, 3);
    const four = projectReportChartOptions(pmResult(grouped, crews), line, {});
    assert.deepEqual(four, {
      state: "incompatible",
      problems: [{ option: "view", reason: "too_many_series" }],
    });
  });

  it("explains an interval too short for the dates", () => {
    const years = pmResult(pm, [], { from: "2025-01-01", to: "2026-12-22" });
    assert.deepEqual(
      projectReportChartOptions(years, { ...line, interval: "day" }, {}),
      {
        state: "incompatible",
        problems: [{ option: "interval", reason: "too_many_points" }],
      },
    );
    assert.equal(drawn(years, line, {}).places.length, 104);
  });
});

describe("drawing proportions", () => {
  const orders = [
    order(1, { priority: 1 }),
    order(2, { priority: 1, labour_hours_override: 1.25 }),
    order(3, { priority: 2, asset: CAPPER, estimated_hours: null }),
    order(4, { priority: 3, asset: CAPPER, labour_hours_override: 0.75 }),
    order(5, { priority: 4, asset: null }),
  ];

  it("stacks the same work orders the bars count", () => {
    const chart = chartOf("backlog_count", "asset");
    const options = {
      ...newReportChartOptions(chart, "stacked_bar"),
      stack: "priority" as const,
    };
    const stacked = drawn(backlogResult(chart, orders), options, {});
    assert.deepEqual(
      stacked.places.map(({ label }) => label),
      ["AST-2 Capper", "AST-1 Filler", null],
    );
    assert.deepEqual(
      stacked.series.map(({ marks }) => marks.map(({ value }) => value)),
      [
        [0, 2, 0],
        [1, 0, 0],
        [1, 0, 0],
        [0, 0, 1],
      ],
    );
  });

  it("shares known hours and discloses missing estimates", () => {
    const chart = chartOf("backlog_hours", "priority");
    const pie = {
      ...newReportChartOptions(chart, "pie"),
      amounts: "share" as const,
    };
    const { series, gaps, unit } = drawn(backlogResult(chart, orders), pie, {});
    assert.equal(unit, "share");
    assert.deepEqual(
      series.map(({ marks }) => marks[0]?.shown),
      [54.2, null, 12.5, 33.3],
    );
    assert.deepEqual(gaps, [{ kind: "missing_estimates", count: 1 }]);
    const colors = series.map(({ color }) => color);
    for (const [i, color] of colors.entries())
      assert.notEqual(color, colors[(i + 1) % colors.length]);
  });

  it("splits due PM cycles by outcome and never adds up rates", () => {
    const pm = chartOf("pm_compliance");
    const donut = newReportChartOptions(pm, "donut");
    const { series, unit } = drawn(pmResult(pm, weeks), donut, {});
    assert.equal(unit, "cycles");
    assert.deepEqual(
      series.map(({ of, marks }) => [
        of.kind === "outcome" && of.outcome,
        marks[0]?.value,
      ]),
      [
        ["on_time", 11],
        ["late", 1],
        ["overdue", 1],
        ["skipped", 1],
      ],
    );
  });

  it("has no share of nothing, and explains too many parts", () => {
    const chart = chartOf("backlog_count", "asset");
    const pie = newReportChartOptions(chart, "pie");
    assert.deepEqual(drawn(backlogResult(chart, []), pie, {}).series, []);
    const assets = Array.from({ length: 7 }, (_, n) =>
      order(n, { asset: { id: id(60 + n), code: null, name: `Pump ${n}` } }),
    );
    const problem = { option: "view", reason: "too_many_parts" } as const;
    assert.deepEqual(
      projectReportChartOptions(backlogResult(chart, assets), pie, {}),
      { state: "incompatible", problems: [problem] },
    );
    assert.match(reportChartProblemText(problem), /6/);
  });
});

describe("official targets and personal references", () => {
  const pm = chartOf("pm_compliance");
  const gauge = newReportChartOptions(pm, "gauge");

  it("judges the official number whatever precision the chart shows", () => {
    const shown = drawn(
      pmResult(pm, weeks),
      { ...gauge, precision: 1 },
      { pm_compliance: 79 },
    );
    assert.equal(shown.series[0]?.marks[0]?.shown, 78.6);
    assert.deepEqual(shown.target, {
      kind: "official",
      direction: "at_least",
      value: 79,
      actual: 79,
      state: "on_target",
    });
    const missed = drawn(pmResult(pm, weeks), gauge, { pm_compliance: 80 });
    assert.partialDeepStrictEqual(missed.target, { state: "off_target" });
  });

  it("checks No target set before No data, and never guesses a target", () => {
    const empty = pmResult(pm, []);
    const target = (value?: number | null) =>
      drawn(empty, gauge, value === undefined ? {} : { pm_compliance: value })
        .target;
    assert.deepEqual(target(), { kind: "unknown" });
    assert.deepEqual(target(null), { kind: "none_set" });
    assert.partialDeepStrictEqual(target(95), { state: "no_data" });
    const gone = projectReportChartOptions(
      {
        source: "unavailable",
        chart: pm,
        as_of: AT,
        reason: "dates_not_reached",
      },
      gauge,
      { pm_compliance: 95 },
    );
    assert.partialDeepStrictEqual(gone, {
      state: "unavailable",
      reason: "dates_not_reached",
      target: { kind: "official", state: "no_data" },
    });
  });

  it("shows no target for a filter, a group or a part", () => {
    const targets = { pm_compliance: 95, backlog_count: 10 };
    const subset = { kind: "subset" };
    assert.ok(pm.measure === "pm_compliance");
    const filtered = {
      ...pm,
      filters: { asset: FILLER.id, crew: null },
    };
    const line = newReportChartOptions(pm, "line");
    assert.partialDeepStrictEqual(
      drawn(pmResult(pm, weeks), line, targets).target,
      { kind: "official", value: 95 },
    );
    assert.deepEqual(
      drawn(pmResult(filtered, weeks), line, targets).target,
      subset,
    );
    const crews = pmResult(chartOf("pm_compliance", "crew"), weeks);
    assert.deepEqual(drawn(crews, line, targets).target, subset);
    const grouped = chartOf("backlog_count", "priority");
    assert.deepEqual(
      drawn(
        backlogResult(grouped, [order(1)]),
        newReportChartOptions(grouped, "pie"),
        targets,
      ).target,
      subset,
    );
  });

  it("knows hours over the limit are off target before every estimate is in", () => {
    const chart = chartOf("backlog_hours");
    const options = parseReportChartOptions({
      ...newReportChartOptions(chart, "gauge"),
      max: 20,
    });
    const some = backlogResult(chart, [
      order(1, { labour_hours_override: 10.05 }),
      order(2, { estimated_hours: null }),
    ]);
    const state = (limit: number) => {
      const { target } = drawn(some, options, { backlog_hours: limit });
      return target.kind === "official" ? [target.actual, target.state] : null;
    };
    assert.deepEqual(state(10), [10.1, "off_target"]);
    assert.deepEqual(state(10.1), [10.1, "no_data"]);
  });

  it("keeps a personal reference apart from the target", () => {
    const reference = { label: "Target 95%", value: 95 };
    const shown = drawn(
      pmResult(pm, weeks),
      parseReportChartOptions({ ...gauge, references: [reference] }),
      { pm_compliance: null },
    );
    assert.deepEqual(shown.target, { kind: "none_set" });
    assert.deepEqual(shown.references, [{ kind: "personal", ...reference }]);
    assert.equal(
      reportReferenceText(reference),
      "Personal reference: Target 95%",
    );
  });
});
