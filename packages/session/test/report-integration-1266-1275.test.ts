import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type BacklogOrder,
  backlogViewSettings,
  completeReportResult,
  firstReportPage,
  groupReportChart,
  isReportBacklogChart,
  newReportChart,
  newReportChartOptions,
  openingBacklogView,
  type PmComplianceCycle,
  parseReportDefinition,
  parseReportRun,
  parseSaveBacklogView,
  parseSaveReportDraft,
  projectReportChartOptions,
  type ReportBacklogResult,
  type ReportCalculation,
  type ReportComplianceResult,
  ReportProblem,
  type ReportResult,
  reportBacklogResult,
  reportChartDetails,
  reportChartViews,
  reportComplianceResult,
  reportEvidencePage,
  SavedViewProblem,
} from "../src/index.ts";
import { pivotBacklog, pivotCompliance } from "../src/report-pivot.ts";

const id = (n: number) =>
  `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const AT = "2026-12-22T08:00:00.000Z";
const FILLER = { id: id(31), name: "Filler", code: "AST-1" };
const CAPPER = { id: id(32), name: "Capper", code: "AST-2" };

const cycle = (
  n: number,
  outcome: PmComplianceCycle["outcome"],
): PmComplianceCycle => ({
  pm: {
    id: id(200),
    number: "PM-1",
    name: "Sample plan",
    kind: "asset",
    mode: "fixed",
  },
  asset: FILLER,
  crew: null,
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

const order = (n: number, asset: BacklogOrder["asset"]): BacklogOrder => ({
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
  asset,
  locations: [],
  assigned: [],
});

function compliance() {
  const chart = newReportChart(id(9), "pm_compliance");
  assert.ok(chart.measure === "pm_compliance");
  return reportComplianceResult(chart, AT, {
    range: { from: "2026-11-23", to: "2026-12-22", today: "2026-12-22" },
    definition: { metric: "On time over due", target: null, route: "Per stop" },
    cycles: [cycle(1, "on_time"), cycle(2, "late"), cycle(3, "on_time")],
  });
}

function backlog() {
  const chart = groupReportChart(
    newReportChart(id(8), "backlog_count"),
    "priority",
  );
  assert.ok(isReportBacklogChart(chart));
  return reportBacklogResult(chart, {
    state: "available",
    site_id: id(1),
    as_of: AT,
    definition: "How Backlog is counted",
    orders: [order(1, FILLER), order(2, CAPPER), order(3, FILLER)],
    limits: { count: 2, hours: 7.5 },
  });
}

async function completed(sent: ReportResult, whole: ReportResult) {
  const full = await completeReportResult<never>(sent, async (ask) =>
    reportEvidencePage(whole, ask),
  );
  assert.ok(!("error" in full));
  return full;
}

describe("a run's first rows in charts and pivots", () => {
  it("draws nothing until every row is here, then the same chart", async () => {
    const whole = compliance();
    const sent = firstReportPage(whole, 1);
    const full = await completed(sent, whole);
    const targets = { pm_compliance: 95 };
    for (const view of reportChartViews) {
      if (view === "heatmap" || view === "pareto") continue;
      const options = newReportChartOptions(whole.chart, view);
      const drawn = projectReportChartOptions(whole, options, targets);
      assert.ok(drawn.state === "drawn", view);
      assert.deepEqual(
        projectReportChartOptions(sent, options, targets),
        { state: "incomplete", target: drawn.target },
        view,
      );
      assert.deepEqual(
        projectReportChartOptions(full, options, targets),
        drawn,
        view,
      );
    }
  });

  it("pivots PM cycles only from every row", async () => {
    const whole = compliance();
    const settings = {
      rows: ["asset"],
      columns: [],
      measures: ["pm_compliance"],
      sort: null,
      limit: null,
    } as const;
    const sent = firstReportPage(whole, 1);
    assert.ok(sent.source === "pm_compliance");
    assert.throws(
      () => pivotCompliance(sent, settings),
      (err) => err instanceof ReportProblem && err.field === "source",
    );
    const full = await completed(sent, whole);
    assert.ok(full.source === "pm_compliance");
    const table = pivotCompliance(full, settings);
    assert.deepEqual(table, pivotCompliance(whole, settings));
    assert.equal(table.rows[0]?.cells[0]?.[0]?.value, 66.7);
  });

  it("pivots Backlog only from every row", async () => {
    const whole = backlog();
    const settings = {
      rows: ["asset"],
      columns: [],
      measures: ["backlog_count"],
      sort: null,
      limit: null,
    } as const;
    const sent = firstReportPage(whole, 1);
    assert.ok(sent.source === "backlog");
    assert.throws(
      () => pivotBacklog(sent, settings),
      (err) => err instanceof ReportProblem && err.field === "source",
    );
    const full = await completed(sent, whole);
    assert.ok(full.source === "backlog");
    assert.deepEqual(
      pivotBacklog(full, settings).rows.map(({ path, cells }) => [
        path,
        cells[0]?.[0]?.value,
      ]),
      [
        [[], 3],
        [[CAPPER.id], 1],
        [[FILLER.id], 2],
      ],
    );
  });
});

describe("reports beside saved Backlog views and PM compliance", () => {
  it("refuses the same bad setting in a report and in a saved view", () => {
    const chart = newReportChart(id(9), "backlog_count");
    const settings = backlogViewSettings(openingBacklogView);
    for (const [field, bad] of [
      ["filters", { ...settings.filters, asset: "not an id" }],
      ["sort", { field: "colour", direction: "asc" }],
      ["columns", ["status", "status"]],
    ] as const) {
      assert.throws(
        () => parseReportDefinition({ charts: [{ ...chart, [field]: bad }] }),
        (err) => err instanceof ReportProblem && err.field === field,
        `report ${field}`,
      );
      assert.throws(
        () =>
          parseSaveBacklogView({
            name: "Sample view",
            revision: 0,
            settings: { ...settings, [field]: bad },
          }),
        (err) => err instanceof SavedViewProblem && err.field === field,
        `view ${field}`,
      );
    }
  });

  it("reads back a run with Backlog limits and each cycle's location", () => {
    const pm = compliance();
    const line = { id: id(3), name: "Line 3", code: "LOC-3" };
    const results = [
      backlog(),
      {
        ...pm,
        compliance: {
          ...pm.compliance,
          cycles: pm.compliance.cycles.map((each) => ({
            ...each,
            asset: { ...each.asset, location: line },
          })),
        },
      },
    ];
    const run = {
      id: id(70),
      report_id: null,
      name: "Sample report",
      state: "ready",
      progress: { done: 2, total: 2 },
      started_at: AT,
      finished_at: AT,
      results,
    };
    const read = parseReportRun(JSON.parse(JSON.stringify(run)));
    assert.deepEqual(read.results, results);
  });

  it("keeps limits and locations on a first page with a pivot and calculation", () => {
    const line = { id: id(3), name: "Line 3", code: "LOC-3" };
    const totalOf = (field: string): ReportCalculation => ({
      name: "Sample total",
      description: null,
      formula: {
        expression: {
          kind: "sum",
          of: { kind: "field", field },
          where: null,
        },
        classes: null,
        formats: [],
      },
      comparison: { kind: "none" },
    });
    const byAsset = {
      rows: ["asset"],
      columns: [],
      sort: null,
      limit: null,
    } as const;
    const orders = backlog();
    const wholeBacklog: ReportBacklogResult = {
      ...orders,
      chart: {
        ...orders.chart,
        pivot: { ...byAsset, measures: ["backlog_count"] },
        calculation: totalOf("labour_hours"),
      },
    };
    const pm = compliance();
    const wholeCompliance: ReportComplianceResult = {
      ...pm,
      chart: {
        ...pm.chart,
        pivot: { ...byAsset, measures: ["pm_compliance"] },
        calculation: totalOf("on_time"),
      },
      compliance: {
        ...pm.compliance,
        cycles: pm.compliance.cycles.map((each) => ({
          ...each,
          asset: { ...each.asset, location: line },
        })),
      },
    };
    const wholes: ReportResult[] = [wholeBacklog, wholeCompliance];
    const run = {
      id: id(71),
      report_id: null,
      name: "Sample report",
      state: "ready",
      progress: { done: 2, total: 2 },
      started_at: AT,
      finished_at: AT,
      results: wholes.map((whole) => firstReportPage(whole, 1)),
    };
    const sent = parseReportRun(JSON.parse(JSON.stringify(run))).results ?? [];
    assert.deepEqual(
      sent.map(reportChartDetails),
      wholes.map(reportChartDetails),
    );
    const [work, cycles] = sent;
    assert.ok(work?.source === "backlog");
    assert.equal(work.backlog.orders.length, 1);
    assert.deepEqual(work.backlog.limits, { count: 2, hours: 7.5 });
    assert.ok(cycles?.source === "pm_compliance");
    assert.deepEqual(
      cycles.compliance.cycles.map(({ asset }) => asset.location),
      [line],
    );
    assert.deepEqual(
      sent.map((result) => {
        const total = reportChartDetails(result).calculation?.total;
        return total?.state === "known" && total.value;
      }),
      ["6", "2"],
    );
  });
});

describe("private formulas and saved reports", () => {
  it("refuses a report or draft that points at a saved formula", () => {
    const chart = newReportChart(id(9), "backlog_count");
    const definition = { charts: [{ ...chart, formula_id: id(500) }] };
    const refused = (err: unknown) =>
      err instanceof ReportProblem && err.field === "charts";
    assert.throws(() => parseReportDefinition(definition), refused);
    assert.throws(
      () =>
        parseSaveReportDraft({
          name: "Sample report",
          revision: 0,
          report_id: id(2),
          base: 0,
          definition,
        }),
      refused,
    );
  });
});
