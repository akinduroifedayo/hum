import assert from "node:assert/strict";
import { it } from "node:test";
import {
  askGroupFilter,
  type BacklogOrder,
  chartExplanationFacts,
  chartInsightQuery,
  chartInsightSubject,
  chartObservation,
  chosenReportChart,
  connectReportCharts,
  explainReportChart,
  groupReportChart,
  isReportBacklogChart,
  newReportChart,
  parseChartChoiceQuery,
  parseChartInsightAnswer,
  parseDismissReportInsight,
  type ReportChart,
  type ReportChartChoice,
  type ReportPages,
  ReportProblem,
  type ReportResult,
  type ReportRunContent,
  reportBacklogResult,
  reportChartChoice,
  reportComplianceResult,
  startReportPages,
} from "../src/index.ts";

const id = (n: number) =>
  `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const BY_ASSET = id(1);
const REPAIRS = id(2);
const TOTALS = id(3);
const UNRELATED = id(4);
const PMS = id(5);
const CONVEYOR = id(40);
const FILLER = id(41);
const REPORT = id(90);
const ORIGIN = id(91);
const RUN = id(95);
const AT = "2026-12-22T08:00:00.000Z";

const order = (
  n: number,
  asset: NonNullable<BacklogOrder["asset"]>,
  priority: 1 | 3,
): BacklogOrder => ({
  id: id(100 + n),
  code: `WO-${n}`,
  title: `Sample repair ${n}`,
  status: "approved",
  priority,
  scheduled_day: null,
  scheduled_shift_id: null,
  estimated_hours: 2,
  planned_headcount: 1,
  labour_hours_override: null,
  asset,
  locations: [],
  assigned: [],
});
const conveyor = { id: CONVEYOR, code: "AST-4", name: "Conveyor 04" };
const filler = { id: FILLER, code: "AST-1", name: "Filler" };
const orders = [
  ...[1, 2, 3].map((n) => order(n, conveyor, 1)),
  order(4, conveyor, 3),
  ...[5, 6, 7, 8, 9, 10].map((n) => order(n, filler, 3)),
];

const grouped = (chart: string, group: "asset" | "priority") =>
  groupReportChart(newReportChart(chart, "backlog_count"), group);
const charts = [
  grouped(BY_ASSET, "asset"),
  grouped(REPAIRS, "priority"),
  grouped(TOTALS, "priority"),
  grouped(UNRELATED, "priority"),
];
function resultOf(chart: ReportChart, held = orders): ReportResult {
  if (isReportBacklogChart(chart))
    return reportBacklogResult(chart, {
      state: "available",
      site_id: id(99),
      as_of: AT,
      definition: "Open work orders.",
      orders: held,
      limits: { count: null, hours: null },
    });
  assert.ok(chart.measure === "pm_compliance");
  return reportComplianceResult(chart, AT, {
    range: { from: "2026-12-01", to: "2026-12-15", today: "2026-12-22" },
    definition: { metric: "On time over due.", target: null, route: "Each." },
    cycles: [],
  });
}
const contentOf = (
  report_id: string,
  own: readonly ReportChart[],
  pages: Partial<ReportPages> = {},
  held = orders,
): ReportRunContent => {
  let next = 500;
  return {
    report_id,
    definition: {
      charts: own,
      pages: { ...startReportPages(own, () => id(next++)), ...pages },
    },
    results: own.map((chart) => resultOf(chart, held)),
  };
};
const connections = [
  { from: BY_ASSET, to: REPAIRS, effect: "filter" },
  { from: BY_ASSET, to: TOTALS, effect: "highlight" },
] as const;
const here = contentOf(REPORT, charts, { connections });
const picked: ReportChartChoice = {
  chart: BY_ASSET,
  run: null,
  field: "asset",
  key: CONVEYOR,
};

it("explains and observes only the part a connected choice leaves", () => {
  const part = chosenReportChart(here, REPAIRS, picked);
  assert.ok(part);
  const shown = connectReportCharts({ connections }, here.results, picked).find(
    ({ result }) => result.chart.id === REPAIRS,
  );
  assert.deepEqual(part.result, shown?.result);

  const explanation = explainReportChart(part.result, part.choice);
  assert.equal(explanation.total.value, 4);
  const observation = chartObservation(explanation, part.result);
  assert.partialDeepStrictEqual(observation, {
    kind: "share",
    key: "1",
    value: 3,
    total: 4,
  });
  const facts = chartExplanationFacts(explanation, "UTC", "en-GB").join("\n");
  assert.match(facts, /Covers only your choice: .*Conveyor 04/);
  assert.doesNotMatch(facts, /whole site/);

  const answer = {
    explanation,
    insight: { ai: true, hidden: false, observation },
  };
  assert.deepEqual(
    parseChartInsightAnswer(JSON.parse(JSON.stringify(answer))).explanation,
    explanation,
  );
});

it("refuses a choice the run doesn't support, never giving the whole chart", () => {
  for (const [chart, choice] of [
    [TOTALS, picked],
    [UNRELATED, picked],
    [BY_ASSET, picked],
    [REPAIRS, { ...picked, key: id(77) }],
    [REPAIRS, { ...picked, key: null }],
    [REPAIRS, { ...picked, field: "priority", key: "1" }],
    [REPAIRS, { ...picked, chart: UNRELATED }],
    [REPAIRS, { ...picked, run: RUN }],
  ] as const)
    assert.equal(
      chosenReportChart(here, chart, choice),
      null,
      JSON.stringify([chart, choice]),
    );
});

it("follows a linked choice only through a link its own run has", () => {
  const link = (report: string) => ({
    links: [{ from: BY_ASSET, report, pass: { dates: false, filters: [] } }],
  });
  const source = [grouped(BY_ASSET, "asset")];
  const origin = contentOf(ORIGIN, source, link(REPORT));
  const pms = newReportChart(PMS, "pm_compliance");
  const opened = contentOf(REPORT, [grouped(REPAIRS, "priority"), pms]);
  const linked = { ...picked, run: RUN };
  const part = chosenReportChart(opened, REPAIRS, linked, origin);
  assert.ok(part);
  assert.equal(explainReportChart(part.result).total.value, 4);
  assert.match(part.choice.label ?? "", /Conveyor 04/);

  for (const from of [
    null,
    contentOf(ORIGIN, source),
    contentOf(ORIGIN, source, link(id(92))),
    contentOf(ORIGIN, source, link(REPORT), orders.slice(4)),
  ])
    assert.equal(chosenReportChart(opened, REPAIRS, linked, from), null);

  const byPriority = contentOf(
    ORIGIN,
    [grouped(BY_ASSET, "priority")],
    link(REPORT),
  );
  assert.equal(
    chosenReportChart(
      opened,
      PMS,
      { ...linked, field: "priority", key: "1" },
      byPriority,
    ),
    null,
  );
});

it("names a choice only for a chart it narrows", () => {
  const selection = { chart: BY_ASSET, field: "asset", key: CONVEYOR } as const;
  const arrived = { field: "asset", key: CONVEYOR } as const;
  const origin = { chart: BY_ASSET, run: RUN };
  const own = { selection, arrived: null, origin: null };
  assert.deepEqual(reportChartChoice("filter", own), picked);
  assert.equal(reportChartChoice("highlight", own), null);
  assert.equal(reportChartChoice("none", own), null);
  assert.equal(reportChartChoice("incomplete", own), undefined);
  assert.deepEqual(
    reportChartChoice("filter", { selection: null, arrived, origin }),
    { ...picked, run: RUN },
  );
  assert.equal(
    reportChartChoice("filter", { selection: null, arrived, origin: null }),
    undefined,
  );
});

it("sends a choice whole, and refuses a broken one", () => {
  for (const choice of [
    picked,
    { ...picked, run: RUN },
    { ...picked, key: null },
  ]) {
    const query = new URLSearchParams(chartInsightQuery(REPAIRS, choice));
    assert.equal(query.get("chart"), REPAIRS);
    assert.deepEqual(parseChartChoiceQuery(Object.fromEntries(query)), choice);
    assert.deepEqual(parseDismissReportInsight({ chart: REPAIRS, choice }), {
      chart: REPAIRS,
      choice,
    });
  }
  assert.equal(parseChartChoiceQuery({ chart: REPAIRS }), null);
  assert.deepEqual(parseDismissReportInsight({ chart: REPAIRS }), {
    chart: REPAIRS,
    choice: null,
  });
  for (const query of [
    { field: "asset", key: CONVEYOR },
    { from: BY_ASSET, key: CONVEYOR },
    { from: BY_ASSET, field: "cause", key: "x" },
    { from: BY_ASSET, from_run: "x", field: "asset" },
  ])
    assert.throws(() => parseChartChoiceQuery(query), ReportProblem);
  assert.throws(
    () =>
      parseDismissReportInsight({
        chart: REPAIRS,
        choice: { ...picked, key: 1 },
      }),
    ReportProblem,
  );
});

it("keeps a dismissal to the choice it was made under", () => {
  const chart = grouped(REPAIRS, "priority");
  const subjects = [
    chartInsightSubject(chart),
    chartInsightSubject(chart, picked),
    chartInsightSubject(chart, { ...picked, key: FILLER }),
    chartInsightSubject(chart, { ...picked, key: null }),
  ];
  assert.equal(new Set(subjects).size, subjects.length);
});

it("never swaps a chart's own filter for a different choice in Ask Hum", () => {
  const choice = { field: "asset", key: CONVEYOR } as const;
  assert.deepEqual(askGroupFilter(choice, {}), { asset: CONVEYOR });
  assert.deepEqual(askGroupFilter(choice, { asset: CONVEYOR }), {
    asset: CONVEYOR,
  });
  assert.equal(askGroupFilter(choice, { asset: FILLER }), null);
});
