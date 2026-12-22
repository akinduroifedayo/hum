import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import {
  applyReportView,
  type BacklogOrder,
  connectReportCharts,
  duplicateReport,
  firstReportPage,
  isReportBacklogChart,
  newReportChart,
  newReportChartOptions,
  openLinkedReport,
  parseReportDefinition,
  parseReportRun,
  parseReportTemplateDefinition,
  previousReportResult,
  projectReportChart,
  type ReportBacklogChart,
  type ReportBacklogResult,
  type ReportChart,
  type ReportComplianceChart,
  type ReportDefinition,
  ReportProblem,
  reportBacklogResult,
  reportCalculationDates,
  reportChartProblems,
  reportComparedDates,
  reportEvidence,
  reportTemplateOf,
  resolveReportDefinition,
  type SavedReport,
  startReportPages,
} from "../src/index.ts";
import {
  type ReportDates,
  type ReportWidgetDates,
  resolveReportDates,
} from "../src/report-period.ts";

const id = (n: number) =>
  `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const FILLER = id(31);
const CLOCK = {
  time_zone: "America/Chicago",
  now: new Date("2026-12-15T15:00:00.000Z"),
};
const DECEMBER: ReportDates = {
  period: { kind: "to_date", unit: "month" },
  comparison: { kind: "full_previous" },
};
const NOVEMBER: ReportDates = {
  period: { kind: "fixed", from: "2026-11-01", to: "2026-11-30" },
  comparison: { kind: "none" },
};

function backlogChart(
  n: number,
  dates: ReportWidgetDates | null = null,
): ReportBacklogChart {
  const chart = newReportChart(id(n), "backlog_count");
  assert.ok(isReportBacklogChart(chart));
  return { ...chart, dates };
}
function inheritingPm(n: number) {
  const chart = newReportChart(id(n), "pm_compliance");
  assert.ok(chart.measure === "pm_compliance");
  return { ...chart, dates: { kind: "inherit" } as const };
}
const wired = (value: unknown) => JSON.parse(JSON.stringify(value));
const refusesDates = (definition: object) =>
  assert.throws(
    () => parseReportDefinition(definition),
    (err) => err instanceof ReportProblem && err.field === "dates",
  );

const order = (n: number): BacklogOrder => ({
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
  asset: { id: FILLER, code: "AST-1", name: "Filler" },
  locations: [],
  assigned: [],
});
const reading = (chart: ReportBacklogChart, as_of: string, count: number) =>
  reportBacklogResult(chart, {
    state: "available",
    site_id: id(99),
    as_of,
    definition: "How Backlog is counted",
    orders: Array.from({ length: count }, (_, n) => order(n)),
    limits: { count: null, hours: null },
  });

function comparedResult(chart = backlogChart(1)): ReportBacklogResult {
  return {
    ...reading(chart, CLOCK.now.toISOString(), 5),
    period: {
      dates: resolveReportDates(DECEMBER, CLOCK),
      previous: reading(chart, "2026-12-01T05:59:59.999Z", 3),
    },
  };
}

describe("a report's shared period", () => {
  const definition: ReportDefinition = {
    charts: [
      backlogChart(1),
      backlogChart(2, { kind: "inherit" }),
      backlogChart(3, { kind: "live" }),
      backlogChart(4, { kind: "own", dates: NOVEMBER }),
      inheritingPm(5),
    ],
    dates: DECEMBER,
  };

  it("is kept with each chart's choice through a save and every reuse", () => {
    assert.deepEqual(parseReportDefinition(wired(definition)), definition);

    const pages = {
      ...startReportPages(definition.charts, randomUUID),
      filters: [{ field: "asset" as const, value: FILLER, except: [] }],
    };
    const resolved = resolveReportDefinition({ ...definition, pages });
    const choices = definition.charts.map(({ dates }) => dates);
    for (const reused of [
      resolved,
      duplicateReport(definition, randomUUID),
      parseReportTemplateDefinition(reportTemplateOf(definition, randomUUID)),
    ]) {
      assert.deepEqual(reused.dates, DECEMBER);
      assert.deepEqual(
        reused.charts.map(({ dates }) => dates),
        choices,
      );
    }
  });

  it("is refused when broken, and when a chart follows one that isn't there", () => {
    const { charts } = definition;
    refusesDates({ charts });
    refusesDates({ charts: [inheritingPm(5)] });
    refusesDates({ charts, dates: null });
    refusesDates({ charts, dates: { ...DECEMBER, time_zone: "UTC" } });
    refusesDates({
      charts: [{ ...backlogChart(1), dates: { kind: "own" } }],
      dates: DECEMBER,
    });
  });

  it("puts a view out of date once the period it follows is gone", () => {
    const {
      title: _t,
      presentation: _p,
      group: _g,
      ...settings
    } = backlogChart(1, { kind: "inherit" });
    const view = { charts: [settings] };
    const charts = [backlogChart(1)];
    assert.deepEqual(
      applyReportView({ charts, dates: DECEMBER }, view)?.charts[0]?.dates,
      { kind: "inherit" },
    );
    assert.equal(applyReportView({ charts }, view), null);
  });

  it("gives an inheriting chart's calculation the calendar period, not its days", () => {
    const chart: ReportChart = {
      ...inheritingPm(5),
      calculation: {
        name: "Cycles",
        description: null,
        formula: {
          expression: {
            kind: "sum",
            of: { kind: "field", field: "due" },
            where: null,
          },
          classes: null,
          formats: [],
        },
        comparison: { kind: "matched_elapsed" },
      },
    };
    const week: ReportDates = {
      period: { kind: "to_date", unit: "week" },
      comparison: { kind: "none" },
    };
    const dates = reportCalculationDates(chart, CLOCK, week);
    assert.ok(dates?.state === "dated");
    assert.deepEqual(
      [dates.previous?.from, dates.previous?.to],
      ["2026-12-07", "2026-12-08"],
    );
  });

  it("doesn't offer a dated Backlog chart intervals it can't draw", () => {
    const chart = backlogChart(1, { kind: "own", dates: NOVEMBER });
    const options = newReportChartOptions(chart, "stacked_bar");
    assert.ok(options.view === "stacked_bar");
    assert.equal(options.interval, null);
    assert.deepEqual(reportChartProblems(chart, options), [
      { option: "view", reason: "needs_group" },
    ]);
  });
});

describe("a Backlog result with its earlier close", () => {
  const runOf = (result: object) => ({
    id: id(1),
    report_id: null,
    name: "Sample report",
    state: "ready",
    progress: { done: 1, total: 1 },
    started_at: CLOCK.now.toISOString(),
    finished_at: CLOCK.now.toISOString(),
    results: [result],
  });

  it("cuts both to their first rows, keeps both figures and reads back", () => {
    const first = firstReportPage(comparedResult(), 2);
    const [sent] = parseReportRun(wired(runOf(first))).results ?? [];
    assert.ok(sent);
    assert.deepEqual(sent, first);
    const previous = previousReportResult(sent);
    assert.ok(previous);
    for (const [result, total] of [
      [sent, 5],
      [previous, 3],
    ] as const) {
      assert.equal(reportEvidence(result).length, 2);
      assert.equal(projectReportChart(result).total.value, total);
    }
  });

  it("refuses an earlier close from another chart, or on another measure", () => {
    const whole = comparedResult();
    const other = comparedResult(backlogChart(2)).period?.previous;
    assert.ok(whole.period && other);
    for (const previous of [other, comparedResult()])
      assert.throws(() =>
        parseReportRun(
          wired(runOf({ ...whole, period: { ...whole.period, previous } })),
        ),
      );
    const unavailable = {
      source: "unavailable",
      chart: inheritingPm(1),
      as_of: CLOCK.now.toISOString(),
      reason: "dates_not_reached",
    };
    parseReportRun(wired(runOf(unavailable)));
    assert.throws(() =>
      parseReportRun(wired(runOf({ ...unavailable, period: whole.period }))),
    );
  });

  it("doesn't set a selection beside the whole chart's earlier close", () => {
    const [seen] = connectReportCharts(
      { connections: [] },
      [comparedResult()],
      { field: "asset", key: FILLER },
    );
    assert.ok(seen?.effect === "filter" && seen.result.source === "backlog");
    assert.equal(seen.result.period?.dates.state, "dated");
    assert.equal(previousReportResult(seen.result), null);
  });
});

describe("the periods a PM chart compares", () => {
  const spans = (chart: ReportComplianceChart, shared: ReportDates | null) => {
    const dates = reportComparedDates(chart, CLOCK, shared);
    return dates?.state === "dated" && dates.previous
      ? [dates.previous.from, dates.previous.to]
      : dates;
  };

  it("are its calculation's, or else those of the dates it follows", () => {
    const chart = inheritingPm(5);
    assert.deepEqual(spans(chart, DECEMBER), ["2026-11-01", "2026-11-30"]);
    const calculated: ReportComplianceChart = {
      ...chart,
      calculation: {
        name: "Cycles",
        description: null,
        formula: {
          expression: {
            kind: "sum",
            of: { kind: "field", field: "due" },
            where: null,
          },
          classes: null,
          formats: [],
        },
        comparison: { kind: "matched_elapsed" },
      },
    };
    assert.deepEqual(spans(calculated, DECEMBER), ["2026-11-01", "2026-11-15"]);
  });

  it("are none when neither asks for any", () => {
    const chart = inheritingPm(5);
    assert.equal(spans(chart, NOVEMBER), null);
    const days = { kind: "days", days: 30 } as const;
    assert.equal(spans({ ...chart, dates: days }, DECEMBER), null);
  });
});

describe("a link that passes dates", () => {
  const target = (definition: ReportDefinition): SavedReport => ({
    id: id(90),
    revision: 1,
    name: "Asset detail",
    definition,
    access: "viewer",
  });
  const follow = (from: ReportChart, to: ReportDefinition) => {
    const chart = { ...from, group: "asset", presentation: "bar" } as const;
    const pages = {
      ...startReportPages([chart], randomUUID),
      links: [
        {
          from: chart.id,
          report: id(90),
          pass: { dates: true, filters: [] },
        },
      ],
    };
    const source = parseReportDefinition(
      wired({ charts: [chart], pages, dates: DECEMBER }),
    );
    return openLinkedReport(
      source,
      { chart: chart.id, field: "asset", key: FILLER },
      async () => target(to),
    );
  };

  it("hands on the shared period, and leaves live Backlog live", async () => {
    const pm = newReportChart(id(6), "pm_compliance");
    const opened = await follow(inheritingPm(5), {
      charts: [pm, backlogChart(7)],
    });
    assert.ok(!("error" in opened));
    assert.deepEqual(opened.definition.dates, DECEMBER);
    assert.deepEqual(
      opened.definition.charts.map(({ dates }) => dates),
      [{ kind: "inherit" }, { kind: "live" }],
    );
    parseReportDefinition(wired(opened.definition));
  });

  it("hands a Backlog chart's own period to Backlog that follows one", async () => {
    const own = backlogChart(1, { kind: "own", dates: NOVEMBER });
    const opened = await follow(own, {
      charts: [backlogChart(7)],
      dates: DECEMBER,
    });
    assert.ok(!("error" in opened));
    assert.deepEqual(opened.definition.dates, NOVEMBER);
    assert.equal(opened.definition.charts[0]?.dates, null);
    assert.deepEqual(await follow(own, { charts: [backlogChart(7)] }), {
      error: "link_outdated",
    });
  });
});
