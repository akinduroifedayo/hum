import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import {
  applyReportView,
  completeReportResult,
  connectReportCharts,
  filterReportChart,
  firstReportPage,
  groupReportChart,
  isReportCostChart,
  isReportPartsChart,
  isReportReliabilityChart,
  newReportChart,
  newReportChartOptions,
  openLinkedReport,
  parseReportDefinition,
  parseReportEvidencePage,
  parseReportRun,
  parseReportViewDefinition,
  pmDay,
  projectReportChart,
  projectReportChartOptions,
  REPORT_MEASURES,
  type ReportChart,
  type ReportDefinition,
  type ReportMeasure,
  ReportProblem,
  type ReportResult,
  reportChartDetails,
  reportChartTarget,
  reportChartViews,
  reportCostResult,
  reportDefinitionRecords,
  reportEvidence,
  reportEvidencePage,
  reportFromTemplate,
  reportPartsResult,
  reportReliabilityResult,
  reportTemplateOf,
  resolveReportDefinition,
  type SavedReport,
  selectReportGroup,
  startReportPages,
} from "../src/index.ts";
import { SessionViewError } from "../src/parse.ts";
import {
  type MaintenanceCost,
  type MaintenanceCostPosting,
  withoutLabourCost,
} from "../src/report-cost.ts";
import type {
  PartUsageReportAnswer,
  PartUsageReportMovement,
} from "../src/report-parts.ts";
import {
  type ReliabilityAnswer,
  reliabilityPeriods,
} from "../src/report-reliability.ts";

const id = (n: number) =>
  `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const AT = "2026-12-22T08:00:00.000Z";
const FILLER = { id: id(31), code: "AST-1", name: "Filler" };
const CAPPER = { id: id(32), code: "AST-2", name: "Capper" };
const SEAL = { id: id(41), code: "PRT-1", name: "Seal", stock_unit: "each" };
const BELT = { id: id(42), code: "PRT-2", name: "Belt", stock_unit: "each" };
const OIL = { id: id(43), code: "PRT-3", name: "Oil", stock_unit: "litre" };
const MAIN = { id: id(51), name: "Main store" };
const LINE = { id: id(52), name: "Line store" };
const WORKER = "Sample Technician";

const stop = (n: number, asset: string, from: string, to: string) => ({
  id: id(100 + n),
  asset_id: asset,
  work_order: { id: id(200 + n), code: `WO-${n}` },
  stopped_at: `2026-12-${from}:00.000Z`,
  restarted_at: `2026-12-${to}:00.000Z`,
});
const stops: ReliabilityAnswer = {
  site_id: id(1),
  as_of: AT,
  recorded_from: "2026-01-01T00:00:00.000Z",
  ...reliabilityPeriods(
    { from: pmDay("2026-12-01"), to: pmDay("2026-12-20") },
    new Date(AT),
    "UTC",
  ),
  targets: { downtime: null, time_to_repair: null, time_between_stops: null },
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
    stop(1, FILLER.id, "10T08:00", "10T10:00"),
    stop(2, FILLER.id, "10T16:00", "10T17:00"),
    stop(3, CAPPER.id, "11T08:00", "11T12:00"),
  ],
};

const posting = (
  n: number,
  amount: string,
  over: Partial<MaintenanceCostPosting> = {},
): MaintenanceCostPosting => ({
  id: id(300 + n),
  source: "stock",
  kind: "parts",
  at: `2026-12-0${n}T09:00:00.000Z`,
  amount,
  no_cost: false,
  name: "Sample seal",
  work_order: { id: id(201), code: "WO-1" },
  assets: [FILLER],
  locations: [],
  cost_centre: null,
  ...over,
});
const costs: MaintenanceCost = {
  site_id: id(1),
  as_of: AT,
  definition: "How cost is counted",
  currency: "EUR",
  time_zone: "UTC",
  range: { from: "2026-12-01", to: "2026-12-20", today: "2026-12-22" },
  excludes_labour: false,
  postings: [
    posting(1, "50.00", { source: "time", kind: "labour", name: WORKER }),
    posting(2, "16.0000"),
    posting(3, "20.0000", { assets: [CAPPER] }),
    posting(4, "5.00", { source: "purchase", kind: "services" }),
  ],
};

const movement = (
  n: number,
  kind: "issue" | "return",
  quantity: string,
  over: Partial<PartUsageReportMovement> = {},
): PartUsageReportMovement => ({
  id: id(400 + n),
  kind,
  made_at: `2026-12-0${n}T08:00:00.000000Z`,
  quantity,
  part: SEAL,
  storeroom: MAIN,
  bin: { id: id(61), name: "A1" },
  original_issue:
    kind === "return"
      ? { id: id(401), made_at: "2026-12-01T08:00:00.000000Z" }
      : null,
  work_order: null,
  asset: null,
  cost_centre: "Sample outage",
  pending: false,
  ...over,
});
const usage: PartUsageReportAnswer = {
  as_of: AT,
  range: { from: "2026-12-01", to: "2026-12-20", today: "2026-12-22" },
  movements: [
    movement(1, "issue", "3.000"),
    movement(2, "return", "1.000"),
    movement(3, "issue", "2.000", { part: BELT, storeroom: LINE }),
  ],
};

const totals = [
  ["downtime", 7],
  ["time_to_repair", 2.3],
  ["time_between_stops", 6],
  ["cost_total", 91],
  ["cost_labour", 50],
  ["cost_parts", 36],
  ["cost_services", 5],
  ["cost_other", 0],
  ["parts_issued", 5],
  ["parts_returned", 1],
  ["parts_net_used", 4],
] as const satisfies readonly (readonly [ReportMeasure, number])[];

const chartOf = (
  measure: ReportMeasure,
  group: ReportChart["group"] = null,
  chartId = id(9),
) => groupReportChart(newReportChart(chartId, measure), group);

function resultOf(
  chart: ReportChart,
  { cost = costs, parts = usage } = {},
): ReportResult {
  if (isReportReliabilityChart(chart))
    return reportReliabilityResult(chart, stops);
  if (isReportCostChart(chart)) return reportCostResult(chart, cost);
  assert.ok(isReportPartsChart(chart));
  return reportPartsResult(chart, parts);
}

const wired = (value: unknown): unknown => JSON.parse(JSON.stringify(value));
function received(result: ReportResult): ReportResult {
  const [sent] =
    parseReportRun(
      wired({
        id: id(2),
        report_id: null,
        name: "Sample",
        state: "ready",
        progress: { done: 1, total: 1 },
        started_at: AT,
        finished_at: AT,
        results: [result],
      }),
    ).results ?? [];
  assert.ok(sent);
  return sent;
}
const refuses = (run: () => unknown, field: string) =>
  assert.throws(
    run,
    (err) => err instanceof ReportProblem && err.field === field,
  );

describe("charts of stops, cost and parts", () => {
  it("keeps each measure's settings through a save", () => {
    for (const [measure] of totals)
      for (const group of [null, ...REPORT_MEASURES[measure].groups]) {
        const definition = { charts: [chartOf(measure, group)] };
        assert.deepEqual(parseReportDefinition(wired(definition)), definition);
      }
  });

  it("refuses a setting that belongs to another measure", () => {
    const byHours = { field: "hours", direction: "asc" };
    for (const [measure, over, field] of [
      ["downtime", { group: "kind" }, "group"],
      ["cost_total", { group: "storeroom" }, "group"],
      ["parts_issued", { group: "asset" }, "group"],
      ["parts_issued", { filters: { asset: null } }, "filters"],
      ["downtime", { filters: { asset: "1 OR 1=1" } }, "filters"],
      ["cost_total", { sort: byHours }, "sort"],
      ["cost_total", { columns: ["hours"] }, "columns"],
      ["downtime", { dates: null }, "dates"],
    ] as const)
      refuses(
        () =>
          parseReportDefinition({ charts: [{ ...chartOf(measure), ...over }] }),
        field,
      );
  });

  it("counts whole totals before it cuts pages, and pages add up again", async () => {
    for (const [measure, value] of totals) {
      const whole = resultOf(chartOf(measure));
      const shown = projectReportChart(whole);
      assert.equal(shown.total.value, value, measure);
      assert.equal(shown.unit, REPORT_MEASURES[measure].unit);

      const sent = received(firstReportPage(whole, 1));
      assert.deepEqual(projectReportChart(sent), shown, measure);
      const full = await completeReportResult<never>(sent, async (ask) =>
        parseReportEvidencePage(
          wired(reportEvidencePage(whole, { ...ask, limit: 1 })),
        ),
      );
      assert.deepEqual(full, whole, measure);
    }
  });

  it("shows every group's own records, and none twice", () => {
    for (const [measure] of totals)
      for (const group of REPORT_MEASURES[measure].groups) {
        const result = received(resultOf(chartOf(measure, group)));
        const { groups, total } = projectReportChart(result);
        for (const { key, records } of groups)
          assert.equal(
            reportEvidence(result, { key }).length,
            records,
            `${measure} by ${group}`,
          );
        const sum = groups.reduce(
          (all, { records }) => all + (records ?? 0),
          0,
        );
        assert.equal(sum, total.records, `${measure} by ${group}`);
      }
    const byAsset = projectReportChart(
      received(resultOf(chartOf("downtime", "asset"))),
    );
    assert.deepEqual(
      byAsset.groups.map(({ key, value }) => [key, value]),
      [
        [CAPPER.id, 4],
        [FILLER.id, 3],
      ],
    );
  });

  it("says when labour is left out, and withholds labour's own measure", () => {
    const cost = withoutLabourCost(costs);
    const total = resultOf(chartOf("cost_total"), { cost });
    assert.equal(projectReportChart(total).total.value, 41);
    assert.deepEqual(projectReportChart(total).gaps, [
      { kind: "excludes_labour" },
    ]);
    const labour = resultOf(chartOf("cost_labour"), { cost });
    assert.equal(projectReportChart(labour).total.value, null);
    assert.deepEqual(reportEvidence(labour), []);
    assert.ok(!JSON.stringify([total, labour]).includes(WORKER));
  });

  it("never adds different stock units together", () => {
    const parts = {
      ...usage,
      movements: [
        ...usage.movements,
        movement(4, "issue", "9.500", { part: OIL }),
      ],
    };
    const shown = projectReportChart(
      resultOf(chartOf("parts_issued", "part"), { parts }),
    );
    assert.deepEqual(shown.total, {
      value: null,
      records: 3,
      counted: 0,
      stock_unit: null,
    });
    assert.deepEqual(shown.gaps, [{ kind: "mixed_units" }]);
    assert.deepEqual(
      shown.groups.map(({ key, value, stock_unit }) => [
        key,
        value,
        stock_unit,
      ]),
      [
        [SEAL.id, 3, "each"],
        [BELT.id, 2, "each"],
        [OIL.id, 9.5, "litre"],
      ],
    );
  });

  const plainOnly = totals.filter(([measure]) => measure !== "downtime");

  it("offers no view that can't draw them yet", () => {
    for (const [measure] of plainOnly)
      for (const view of reportChartViews) {
        const chart = chartOf(measure);
        const options = newReportChartOptions(chart, view);
        assert.deepEqual(
          projectReportChartOptions(resultOf(chart), options, {}),
          {
            state: "incompatible",
            problems: [{ option: "view", reason: "not_offered" }],
          },
        );
        assert.deepEqual(
          reportChartTarget(resultOf(chart), options, {
            backlog_count: 1,
            pm_compliance: 50,
          }),
          { kind: "unknown" },
        );
      }
  });

  it("refuses saved options, pivots and formulas instead of misreading them", () => {
    for (const [measure] of plainOnly) {
      const chart = chartOf(measure);
      const [group] = REPORT_MEASURES[measure].groups;
      const saving = (over: object) => () =>
        parseReportDefinition(wired({ charts: [{ ...chart, ...over }] }));
      for (const view of reportChartViews)
        refuses(
          saving({ options: newReportChartOptions(chart, view) }),
          "options",
        );
      for (const shown of [measure, "backlog_count"])
        refuses(
          saving({
            pivot: {
              rows: [group],
              columns: [],
              measures: [shown],
              sort: null,
              limit: null,
            },
          }),
          "pivot",
        );
      for (const expression of [
        { kind: "count", where: null },
        {
          kind: "sum",
          of: { kind: "field", field: "labour_hours" },
          where: null,
        },
      ])
        refuses(
          saving({
            calculation: {
              name: "Sample formula",
              description: null,
              formula: { expression, classes: null, formats: [] },
              comparison: { kind: "none" },
            },
          }),
          "calculation",
        );
      assert.deepEqual(reportChartDetails(resultOf(chart)), {});
    }
  });
});

describe("a record sent twice", () => {
  const lastRepeats = <T>(rows: readonly T[]): T[] => [
    ...rows.slice(0, -1),
    ...rows.slice(0, 1),
  ];
  function repeating(result: ReportResult): ReportResult {
    switch (result.source) {
      case "asset_stops": {
        const events = lastRepeats(result.reliability.events);
        return { ...result, reliability: { ...result.reliability, events } };
      }
      case "maintenance_cost": {
        const postings = lastRepeats(result.cost.postings);
        return { ...result, cost: { ...result.cost, postings } };
      }
      case "part_usage": {
        const movements = lastRepeats(result.usage.movements);
        return { ...result, usage: { ...result.usage, movements } };
      }
      default:
        return assert.fail(result.source);
    }
  }
  const wholes = (["downtime", "cost_total", "parts_net_used"] as const).map(
    (measure) => resultOf(chartOf(measure)),
  );

  it("is refused in a whole result and in a page of rows", () => {
    for (const whole of wholes) {
      assert.throws(() => received(repeating(whole)), SessionViewError);
      const page = reportEvidencePage(whole, { from: 0, limit: 1 });
      refuses(
        () =>
          parseReportEvidencePage(
            wired({ ...page, rows: [...page.rows, ...page.rows] }),
          ),
        "source",
      );
    }
  });

  it("is refused across pages, even when the count comes out right", async () => {
    for (const whole of wholes) {
      const sent = received(firstReportPage(whole, 1));
      const limit = reportEvidence(whole).length - 1;
      await assert.rejects(
        completeReportResult<never>(sent, async () => ({
          ...reportEvidencePage(whole, { from: 0, limit }),
          next: null,
        })),
        /pages repeat a record/,
      );
    }
  });

  it("is told apart from another source's charge with the same id", () => {
    const [first, second] = costs.postings;
    assert.ok(first && second && first.source !== second.source);
    const cost = {
      ...costs,
      postings: [first, { ...second, id: first.id }],
    };
    const whole = resultOf(chartOf("cost_total"), { cost });
    assert.equal(projectReportChart(received(whole)).total.value, 66);
  });
});

describe("templates, views, filters and links", () => {
  const seals = filterReportChart(chartOf("parts_net_used"), {
    part: SEAL.id,
    storeroom: MAIN.id,
  });

  it("asks a template's reader for their own part and storeroom", () => {
    const template = reportTemplateOf({ charts: [seals] }, randomUUID);
    assert.deepEqual(
      template.choose.map(({ field }) => field),
      ["part", "storeroom"],
    );
    assert.doesNotMatch(
      JSON.stringify(template),
      new RegExp(`${SEAL.id}|${MAIN.id}`),
    );
    const [part, storeroom] = template.choose;
    assert.ok(part && storeroom);
    assert.deepEqual(
      reportFromTemplate(template, [{ ...part, id: BELT.id }], randomUUID),
      { missing: [storeroom] },
    );
  });

  it("sets a shared part only on charts that have one", () => {
    const charts = [chartOf("parts_issued"), chartOf("downtime", null, id(8))];
    const definition: ReportDefinition = {
      charts,
      pages: {
        ...startReportPages(charts, randomUUID),
        filters: [{ field: "part", value: SEAL.id, except: [] }],
      },
    };
    assert.deepEqual(parseReportDefinition(wired(definition)), definition);
    assert.deepEqual(reportDefinitionRecords(definition), [
      { field: "part", id: SEAL.id },
    ]);
    const [parts, downtime] = resolveReportDefinition(definition).charts;
    assert.deepEqual(parts?.filters, { part: SEAL.id, storeroom: null });
    assert.deepEqual(downtime, charts[1]);
  });

  it("applies a view only to a chart of the same source", () => {
    const viewOf = ({
      id: chart,
      measure,
      filters,
      dates,
      sort,
      columns,
    }: ReportChart) =>
      parseReportViewDefinition({
        charts: [{ id: chart, measure, filters, dates, sort, columns }],
      });
    const definition = { charts: [chartOf("cost_total", "kind")] };
    const one = filterReportChart(chartOf("cost_parts"), { asset: FILLER.id });
    const [seen] = applyReportView(definition, viewOf(one))?.charts ?? [];
    assert.deepEqual(seen, {
      ...definition.charts[0],
      filters: { asset: FILLER.id, location: null },
    });
    for (const other of ["downtime", "parts_issued", "backlog_count"] as const)
      assert.equal(applyReportView(definition, viewOf(chartOf(other))), null);
  });

  it("carries a selected asset across sources, with a share only of a sum", () => {
    const [from, cost, repair, parts] = [1, 2, 3, 4].map(id) as [
      string,
      string,
      string,
      string,
    ];
    const results = [
      resultOf(chartOf("downtime", "asset", from)),
      resultOf(chartOf("cost_total", null, cost)),
      resultOf(chartOf("time_to_repair", null, repair)),
      resultOf(chartOf("parts_issued", null, parts)),
    ];
    const [source] = results;
    assert.ok(source);
    const connections = [cost, repair, parts].map((to) => ({
      from,
      to,
      effect: "highlight" as const,
    }));
    const [, money, average, untouched] = connectReportCharts(
      { connections },
      results,
      selectReportGroup(source, FILLER.id),
    );
    assert.ok(money?.effect === "highlight");
    assert.deepEqual(money.share, { part: 71, whole: 91, percent: 78 });
    assert.ok(average?.effect === "highlight");
    assert.equal(average.selected.total.value, 1.5);
    assert.equal(average.share, null);
    assert.equal(untouched?.effect, "none");
  });

  it("passes a chart's dates and asset to another source's report", async () => {
    const dates = {
      kind: "fixed",
      from: "2026-12-01",
      to: "2026-12-07",
    } as const;
    const chart = filterReportChart(chartOf("downtime", "asset"), {
      asset: FILLER.id,
    });
    assert.ok(isReportReliabilityChart(chart));
    const charts = [{ ...chart, dates }];
    const target: SavedReport = {
      id: id(90),
      revision: 1,
      name: "Sample cost",
      definition: { charts: [chartOf("cost_total", "asset")] },
      access: "owner",
    };
    const opened = await openLinkedReport<never>(
      {
        charts,
        pages: {
          ...startReportPages(charts, randomUUID),
          links: [
            {
              from: chart.id,
              report: target.id,
              pass: { dates: true, filters: ["asset"] },
            },
          ],
        },
      },
      { chart: chart.id, field: "asset", key: FILLER.id },
      async () => target,
    );
    assert.ok(!("error" in opened));
    const [shown] = opened.definition.charts;
    assert.deepEqual(shown?.dates, dates);
    assert.deepEqual(shown?.filters, { asset: FILLER.id, location: null });
  });
});
