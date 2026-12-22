import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import {
  applyReportView,
  type Backlog,
  type BacklogOrder,
  duplicateReport,
  firstReportPage,
  groupReportChart,
  isReportBacklogChart,
  newReportChart,
  type PmComplianceCycle,
  parseReportDefinition,
  parseReportEvidencePage,
  parseReportRun,
  parseReportTemplateDefinition,
  parseReportViewDefinition,
  parseSaveReport,
  projectReportChart,
  type ReportChart,
  type ReportEvidencePage,
  ReportProblem,
  reportBacklogResult,
  reportComplianceResult,
  reportEvidence,
  reportEvidencePage,
  reportFromTemplate,
  reportPresentations,
  reportRecordFilters,
  reportTemplateOf,
  resolveReportDefinition,
  showReportChartAs,
  startReportPages,
} from "../src/index.ts";

const id = (n: number) =>
  `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const LINE_3 = id(3);
const FILLER = id(31);
const CAPPER = id(32);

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
  asset: { id: FILLER, code: "AST-1", name: "Filler" },
  locations: [{ id: LINE_3, code: "LOC-3", name: "Line 3" }],
  assigned: [],
  ...over,
});
const backlog = (orders: BacklogOrder[]): Backlog => ({
  state: "available",
  site_id: id(1),
  as_of: "2026-12-22T08:00:00.000Z",
  definition: "How Backlog is counted",
  orders,
  limits: { count: null, hours: null },
});

const cycle = (
  n: number,
  outcome: PmComplianceCycle["outcome"],
  crew: PmComplianceCycle["crew"],
): PmComplianceCycle => ({
  pm: {
    id: id(200 + n),
    number: `PM-${n}`,
    name: `Sample plan ${n}`,
    kind: "asset",
    mode: "fixed",
  },
  asset: { id: FILLER, name: "Filler", code: "AST-1" },
  crew,
  cycle: 1,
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
const compliance = (cycles: PmComplianceCycle[]) => ({
  range: { from: "2026-11-23", to: "2026-12-22", today: "2026-12-22" },
  definition: { metric: "On time over due", target: null, route: "Per stop" },
  cycles,
});

function backlogChart(
  measure: "backlog_count" | "backlog_hours",
  over: object = {},
) {
  const chart = { ...newReportChart(id(9), measure), ...over };
  assert.ok(isReportBacklogChart(chart));
  return chart;
}
function pmChart(over: object = {}) {
  const chart = { ...newReportChart(id(9), "pm_compliance"), ...over };
  assert.ok(chart.measure === "pm_compliance");
  return chart;
}
const refuses = (run: () => unknown, field: string) =>
  assert.throws(
    run,
    (err) => err instanceof ReportProblem && err.field === field,
  );

describe("choosing how a chart shows", () => {
  it("shows the best compatible one first and switches among the rest", () => {
    const blank = newReportChart(id(9), "backlog_count");
    assert.equal(blank.presentation, "headline");
    assert.deepEqual(reportPresentations(blank), ["headline", "table"]);
    refuses(() => showReportChartAs(blank, "bar"), "presentation");

    const grouped = groupReportChart(blank, "priority");
    assert.equal(grouped.presentation, "bar");
    assert.deepEqual(reportPresentations(grouped), [
      "bar",
      "table",
      "headline",
    ]);
    assert.equal(showReportChartAs(grouped, "table").presentation, "table");
    assert.equal(groupReportChart(grouped, null).presentation, "headline");
    refuses(() => groupReportChart(blank, "crew"), "group");
  });
});

describe("reading a definition", () => {
  const whole = (chart: object) => ({ charts: [chart] });

  it("keeps a valid one whole through JSON", () => {
    const charts = [
      groupReportChart(newReportChart(id(1), "backlog_hours"), "asset"),
      newReportChart(id(2), "pm_compliance"),
    ];
    assert.deepEqual(
      parseReportDefinition(JSON.parse(JSON.stringify({ charts }))),
      { charts },
    );
  });

  it("refuses anything outside the measure's registry", () => {
    const chart = newReportChart(id(1), "backlog_count");
    for (const [change, field] of [
      [{ measure: "SELECT 1" }, "measure"],
      [{ measure: "constructor" }, "measure"],
      [{ formula: "1 + 1" }, "charts"],
      [{ group: "crew" }, "group"],
      [{ presentation: "bar" }, "presentation"],
      [{ dates: { kind: "days", days: 30 } }, "dates"],
      [{ filters: { ...chart.filters, asset: "x' OR 1=1" } }, "filters"],
      [{ filters: { asset: null } }, "filters"],
      [{ columns: ["salary"] }, "columns"],
      [{ sort: { field: "crew", direction: "asc" } }, "sort"],
      [{ id: "first" }, "charts"],
    ] as const)
      refuses(
        () => parseReportDefinition(whole({ ...chart, ...change })),
        field,
      );
    refuses(() => parseReportDefinition({ charts: [] }), "charts");
    refuses(() => parseReportDefinition({ charts: [chart, chart] }), "charts");
    const pm = newReportChart(id(1), "pm_compliance");
    for (const dates of [
      null,
      { kind: "days", days: 31 },
      { kind: "fixed", from: "2026-12-10", to: "2026-12-01" },
      { kind: "fixed", from: "2026-02-30", to: "2026-12-01" },
    ])
      refuses(() => parseReportDefinition(whole({ ...pm, dates })), "dates");
  });

  it("trims a name and refuses one it can't keep", () => {
    const definition = { charts: [newReportChart(id(1), "backlog_count")] };
    const save = (name: unknown) =>
      parseSaveReport({ name, revision: 0, definition });
    assert.equal(save("  Shift start ").name, "Shift start");
    for (const name of ["", "  ", "a\u0000b", "x".repeat(81), 7])
      refuses(() => save(name), "name");
  });
});

describe("projecting a chart", () => {
  const orders = [
    order(1, { priority: 1 }),
    order(2, { priority: 1, labour_hours_override: 1.25 }),
    order(3, {
      estimated_hours: null,
      asset: { id: CAPPER, code: "AST-2", name: "Capper" },
    }),
    order(4, { asset: null, priority: 2 }),
  ];

  it("lists exactly the work orders behind each bar", () => {
    const chart = groupReportChart(backlogChart("backlog_count"), "priority");
    assert.ok(isReportBacklogChart(chart));
    const result = reportBacklogResult(chart, backlog(orders));
    const shown = projectReportChart(result);
    assert.equal(shown.unit, "work_orders");
    assert.equal(shown.calculation, "How Backlog is counted");
    assert.equal(shown.total.value, 4);
    assert.deepEqual(
      shown.groups.map(({ key, value }) => [key, value]),
      [
        ["1", 2],
        ["2", 1],
        ["3", 1],
      ],
    );
    for (const group of shown.groups)
      assert.equal(
        reportEvidence(result, { key: group.key }).length,
        group.records,
      );
    assert.equal(reportEvidence(result).length, 4);
  });

  it("sums known hours and discloses missing estimates, never as zero", () => {
    const chart = groupReportChart(backlogChart("backlog_hours"), "asset");
    assert.ok(isReportBacklogChart(chart));
    const shown = projectReportChart(
      reportBacklogResult(chart, backlog(orders)),
    );
    assert.equal(shown.unit, "hours");
    assert.deepEqual(shown.total, { value: 5.3, records: 4, counted: 3 });
    assert.deepEqual(shown.gaps, [{ kind: "missing_estimates", count: 1 }]);
    assert.deepEqual(
      shown.groups.map(({ key, value }) => [key, value]),
      [
        [CAPPER, null],
        [FILLER, 3.3],
        [null, 2],
      ],
    );
  });

  it("filters before it counts, and tells an empty Backlog from a missing one", () => {
    const chart = backlogChart("backlog_count", {
      filters: { asset: FILLER, location: null, priority: "1", assignee: null },
    });
    const some = reportBacklogResult(chart, backlog(orders));
    assert.ok(some.source === "backlog");
    assert.deepEqual(
      some.backlog.orders.map((o) => o.code),
      ["WO-1", "WO-2"],
    );
    assert.equal(projectReportChart(some).scope, "subset");

    const whole = backlogChart("backlog_hours");
    const none = projectReportChart(reportBacklogResult(whole, backlog([])));
    assert.equal(none.total.value, 0);
    assert.equal(none.scope, "site");
    const gone = projectReportChart({
      source: "unavailable",
      chart: whole,
      as_of: "2026-12-22T08:00:00.000Z",
      reason: "incomplete_history",
    });
    assert.equal(gone.total.value, null);
    assert.deepEqual(gone.gaps, [
      { kind: "unavailable", reason: "incomplete_history" },
    ]);
  });

  it("sums PM cycles before the rate, and leaves paused ones out of it", () => {
    const day = { id: id(41), name: "Day crew" };
    const cycles = [
      ...Array.from({ length: 9 }, (_, n) => cycle(n, "on_time", day)),
      cycle(10, "late", day),
      cycle(11, "late", null),
      cycle(12, "paused", null),
    ];
    const chart = groupReportChart(pmChart(), "crew");
    assert.ok(chart.measure === "pm_compliance");
    const at = "2026-12-22T08:00:00.000Z";
    const result = reportComplianceResult(chart, at, compliance(cycles));
    const shown = projectReportChart(result);
    assert.equal(shown.unit, "percent");
    assert.deepEqual(shown.total, { value: 82, records: 12, counted: 11 });
    assert.deepEqual(
      shown.groups.map(({ key, value }) => [key, value]),
      [
        [day.id, 90],
        [null, 0],
      ],
    );
    assert.deepEqual(shown.gaps, [{ kind: "left_out", count: 1 }]);
    assert.equal(reportEvidence(result, { key: null }).length, 2);

    const nothing = projectReportChart(
      reportComplianceResult(pmChart(), at, compliance([])),
    );
    assert.equal(nothing.total.value, null);
    assert.deepEqual(nothing.gaps, [{ kind: "nothing_due" }]);
  });

  it("keeps a PM chart to its location and plan, in the figure and its evidence", () => {
    const placed = (
      n: number,
      outcome: PmComplianceCycle["outcome"],
      location: { id: string; name: string } | null,
    ): PmComplianceCycle => {
      const made = cycle(n, outcome, null);
      return { ...made, asset: { ...made.asset, location } };
    };
    const line = { id: LINE_3, name: "Line 3" };
    const answer = {
      ...compliance([
        placed(1, "on_time", line),
        placed(2, "late", line),
        placed(3, "on_time", null),
      ]),
      target: 90,
    };
    const shown = (filters: object) => {
      const chart = pmChart({
        filters: { asset: null, crew: null, ...filters },
      });
      const result = reportComplianceResult(
        chart,
        "2026-12-22T08:00:00.000Z",
        answer,
      );
      const { scope, total } = projectReportChart(result);
      return [
        reportEvidence(result).map(({ pm }) => pm.number),
        total.value,
        scope,
        result.compliance.target,
      ];
    };
    assert.deepEqual(shown({}), [["PM-1", "PM-2", "PM-3"], 67, "site", 90]);
    assert.deepEqual(shown({ location: LINE_3 }), [
      ["PM-1", "PM-2"],
      50,
      "subset",
      undefined,
    ]);
    assert.deepEqual(shown({ location: "none" }), [
      ["PM-3"],
      100,
      "subset",
      undefined,
    ]);
    assert.deepEqual(shown({ plan: id(202) }), [
      ["PM-2"],
      0,
      "subset",
      undefined,
    ]);
    assert.deepEqual(shown({ location: "none", plan: id(202) }), [
      [],
      null,
      "subset",
      undefined,
    ]);
  });
});

describe("a PM chart's location and plan", () => {
  const plain = pmChart({ id: id(1) });
  const chosen = {
    ...plain,
    filters: { ...plain.filters, location: LINE_3, plan: id(201) },
  };

  it("reads whole, and refuses what isn't a record", () => {
    for (const filters of [
      plain.filters,
      chosen.filters,
      { ...plain.filters, location: "none" },
      { ...plain.filters, plan: null },
    ]) {
      const definition = { charts: [{ ...plain, filters }] };
      assert.deepEqual(parseReportDefinition(definition), definition);
    }
    for (const change of [
      { plan: "none" },
      { plan: "PM-1" },
      { location: "Line 3" },
      { storeroom: null },
    ])
      refuses(
        () =>
          parseReportDefinition({
            charts: [{ ...plain, filters: { ...plain.filters, ...change } }],
          }),
        "filters",
      );
  });

  it("are records the site must have, and a template asks for them again", () => {
    assert.deepEqual(reportRecordFilters(chosen), [
      { field: "location", id: LINE_3 },
      { field: "plan", id: id(201) },
    ]);
    const template = reportTemplateOf({ charts: [chosen] }, randomUUID);
    assert.deepEqual(parseReportTemplateDefinition(template), template);
    assert.deepEqual(
      template.choose.map(({ field }) => field),
      ["location", "plan"],
    );
  });

  it("leave a chart saved without them alone when a report shares a location", () => {
    const charts = [plain, backlogChart("backlog_count")];
    const shared = resolveReportDefinition({
      charts,
      pages: {
        ...startReportPages(charts, randomUUID),
        filters: [{ field: "location", value: LINE_3, except: [] }],
      },
    });
    assert.deepEqual(shared.charts[0], plain);
    assert.partialDeepStrictEqual(shared.charts[1], {
      filters: { location: LINE_3 },
    });
  });
});

describe("reusing a report", () => {
  const source: { charts: ReportChart[] } = {
    charts: [
      backlogChart("backlog_count", {
        id: id(1),
        title: "Line 3 secret project",
        filters: {
          asset: null,
          location: LINE_3,
          priority: "1",
          assignee: null,
        },
      }),
      pmChart({ id: id(2), filters: { asset: FILLER, crew: "none" } }),
    ],
  };

  it("duplicates with its own chart identities", () => {
    const copy = duplicateReport(source, randomUUID);
    assert.equal(
      new Set([...source.charts, ...copy.charts].map((c) => c.id)).size,
      4,
    );
    assert.deepEqual(
      copy.charts.map(({ id: _, ...rest }) => rest),
      source.charts.map(({ id: _, ...rest }) => rest),
    );
  });

  it("carries no record, title or chart identity into a template", () => {
    const template = reportTemplateOf(source, randomUUID);
    assert.deepEqual(parseReportTemplateDefinition(template), template);
    const text = JSON.stringify(template);
    for (const kept of [LINE_3, FILLER, "secret", id(1), id(2)])
      assert.ok(!text.includes(kept), kept);
    assert.match(text, /"priority":"1"/);
    assert.match(text, /"crew":"none"/);
    assert.deepEqual(
      template.choose.map(({ field }) => field),
      ["location", "asset"],
    );
    refuses(
      () => parseReportTemplateDefinition({ ...source, choose: [] }),
      "charts",
    );
  });

  it("asks for each local choice, and never widens to everything by itself", () => {
    const template = reportTemplateOf(source, randomUUID);
    const [place, asset] = template.choose;
    assert.ok(place && asset);
    const local = randomUUID();
    assert.deepEqual(
      reportFromTemplate(template, [{ ...place, id: local }], randomUUID),
      { missing: [asset] },
    );
    const made = reportFromTemplate(
      template,
      [
        { ...place, id: local },
        { ...asset, id: null },
      ],
      randomUUID,
    );
    assert.ok("definition" in made);
    assert.deepEqual(
      made.definition.charts.map((chart) => chart.filters),
      [
        { asset: null, location: local, priority: "1", assignee: null },
        { asset: null, crew: "none" },
      ],
    );
    assert.deepEqual(parseReportDefinition(made.definition), made.definition);
  });
});

describe("a named view", () => {
  const definition: { charts: ReportChart[] } = {
    charts: [pmChart({ id: id(1) }), backlogChart("backlog_count")],
  };
  const { presentation: _p, title: _t, group: _g, ...settings } = pmChart();
  const view = parseReportViewDefinition({
    charts: [
      {
        ...settings,
        id: id(1),
        dates: { kind: "days", days: 90 },
        columns: ["plan"],
        sort: { field: "plan", direction: "desc" },
        filters: { asset: FILLER, crew: null },
      },
    ],
  });

  it("changes only its own copy", () => {
    const before = structuredClone(definition);
    const seen = applyReportView(definition, view);
    assert.deepEqual(definition, before);
    assert.partialDeepStrictEqual(seen?.charts[0], {
      id: id(1),
      dates: { kind: "days", days: 90 },
      filters: { asset: FILLER },
      columns: ["plan"],
    });
    assert.deepEqual(seen?.charts[1], definition.charts[1]);
  });

  it("is out of date once its chart is gone or measures something else", () => {
    assert.equal(applyReportView({ charts: [] }, view), null);
    assert.equal(
      applyReportView(
        { charts: [backlogChart("backlog_count", { id: id(1) })] },
        view,
      ),
      null,
    );
  });
});

describe("paging a large chart", () => {
  const orders = Array.from({ length: 5 }, (_, n) =>
    order(n, { priority: n < 3 ? 1 : 2 }),
  );
  const grouped = groupReportChart(backlogChart("backlog_count"), "priority");
  assert.ok(isReportBacklogChart(grouped));
  const whole = reportBacklogResult(grouped, backlog(orders));

  it("keeps every figure right while it sends only the first rows", () => {
    const first = firstReportPage(whole, 2);
    assert.equal(reportEvidence(first).length, 2);
    assert.deepEqual(projectReportChart(first), projectReportChart(whole));
    assert.equal(projectReportChart(first).total.value, 5);
    assert.ok(first.source === "backlog");
    assert.equal(first.page?.next, 2);
    assert.deepEqual(firstReportPage(whole, 5), whole);
  });

  it("walks the rows of a chart or one group once each, in order", () => {
    const walk = (group?: { key: string | null }) => {
      const codes: (string | null)[] = [];
      let from: number | null = 0;
      while (from !== null) {
        const sent = reportEvidencePage(whole, { group, from, limit: 2 });
        const page: ReportEvidencePage = parseReportEvidencePage(
          JSON.parse(JSON.stringify(sent)),
        );
        assert.ok(page.source === "backlog" && page.rows.length <= 2);
        codes.push(...page.rows.map(({ code }) => code));
        from = page.next;
      }
      return codes;
    };
    const codes = (rows: BacklogOrder[]) => rows.map(({ code }) => code);
    assert.deepEqual(walk(), codes(reportEvidence(whole)));
    assert.deepEqual(
      walk({ key: "1" }),
      codes(reportEvidence(whole, { key: "1" })),
    );
    assert.deepEqual(walk({ key: "4" }), []);
  });

  it("pages PM cycles the same way", () => {
    const chart = groupReportChart(pmChart(), "crew");
    assert.ok(chart.measure === "pm_compliance");
    const cycles = [1, 2, 3].map((n) =>
      cycle(n, n === 1 ? "late" : "on_time", null),
    );
    const all = reportComplianceResult(
      chart,
      "2026-12-22T08:00:00.000Z",
      compliance(cycles),
    );
    const first = firstReportPage(all, 1);
    assert.deepEqual(projectReportChart(first), projectReportChart(all));
    const page = reportEvidencePage(all, {
      group: { key: null },
      from: 2,
      limit: 2,
    });
    assert.equal(page.rows.length, 1);
    assert.equal(page.next, null);
    assert.deepEqual(
      parseReportEvidencePage(JSON.parse(JSON.stringify(page))),
      page,
    );
  });

  it("refuses a record listed twice, whole or by group, but not a shared name", () => {
    const pm = groupReportChart(pmChart(), "crew");
    assert.ok(pm.measure === "pm_compliance");
    const at = "2026-12-22T08:00:00.000Z";
    const one = cycle(1, "on_time", null);
    const work = (own: BacklogOrder[]) =>
      reportBacklogResult(grouped, backlog(own));
    const pms = (own: PmComplianceCycle[]) =>
      reportComplianceResult(pm, at, compliance(own));
    const runOf = (result: object) => ({
      id: id(1),
      report_id: null,
      name: "Sample report",
      state: "ready",
      progress: { done: 1, total: 1 },
      started_at: at,
      finished_at: at,
      results: [result],
    });
    const alike = order(1, { code: "WO-0", title: "Sample work 0" });
    for (const { result, key, twice } of [
      { result: work([order(0), order(0)]), key: "3", twice: true },
      { result: work([order(0), alike]), key: "3", twice: false },
      { result: pms([one, one]), key: null, twice: true },
      { result: pms([one, { ...one, cycle: 2 }]), key: null, twice: false },
    ]) {
      const check = (read: () => unknown) => {
        if (twice) assert.throws(read);
        else read();
      };
      check(() => parseReportRun(runOf(result)));
      for (const group of [undefined, { key }]) {
        const page = reportEvidencePage(result, { group, from: 0, limit: 2 });
        assert.equal(page.rows.length, 2);
        check(() => parseReportEvidencePage(page));
      }
    }
  });

  it("reads a paged run back, and refuses a page it can't trust", () => {
    const run = {
      id: id(1),
      report_id: null,
      name: "Large",
      state: "ready",
      progress: { done: 1, total: 1 },
      started_at: "2026-12-22T08:00:00.000Z",
      finished_at: "2026-12-22T08:00:01.000Z",
      results: [firstReportPage(whole, 2)],
    };
    const sent = JSON.parse(JSON.stringify(run));
    assert.deepEqual(parseReportRun(sent), run);
    sent.results[0].page.figures.total.value = "5";
    assert.throws(() => parseReportRun(sent));
    assert.throws(() =>
      parseReportEvidencePage({ source: "backlog", rows: [{}], next: null }),
    );
    assert.throws(() =>
      parseReportEvidencePage({ source: "backlog", rows: [], next: -1 }),
    );
  });
});

it("reads a run's answer back, and refuses evidence from another source", () => {
  const chart = backlogChart("backlog_count");
  const run = {
    id: id(1),
    report_id: null,
    name: "Preview",
    state: "ready",
    progress: { done: 1, total: 1 },
    started_at: "2026-12-22T08:00:00.000Z",
    finished_at: "2026-12-22T08:00:01.000Z",
    results: [reportBacklogResult(chart, backlog([order(1)]))],
  };
  assert.deepEqual(parseReportRun(JSON.parse(JSON.stringify(run))), run);
  assert.throws(() =>
    parseReportRun({
      ...run,
      results: [{ ...run.results[0], chart: pmChart() }],
    }),
  );
  assert.throws(() => parseReportRun({ ...run, state: "running" }));
});
