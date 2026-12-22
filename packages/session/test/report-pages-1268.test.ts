import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import {
  applyReportView,
  type BacklogOrder,
  clearReportSelection,
  completeReportResult,
  connectReportCharts,
  duplicateReport,
  firstReportPage,
  fitReportPages,
  groupReportChart,
  isReportBacklogChart,
  moveReportBlock,
  newReportChart,
  openLinkedReport,
  type PmComplianceCycle,
  parseReportDefinition,
  parseReportTemplateDefinition,
  parseReportViewDefinition,
  placeReportBlock,
  type ReportBacklogChart,
  type ReportChart,
  type ReportComplianceChart,
  type ReportDefinition,
  type ReportPages,
  ReportProblem,
  type ReportResult,
  reportBacklogResult,
  reportComplianceResult,
  reportDefinitionRecords,
  reportEvidence,
  reportEvidencePage,
  reportFromTemplate,
  reportLinksFit,
  reportTemplateOf,
  resizeReportBlock,
  resolveReportDefinition,
  returnToReport,
  type SavedReport,
  selectReportGroup,
  startReportPages,
} from "../src/index.ts";

const id = (n: number) =>
  `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [BY_ASSET, REPAIRS, TOTALS, UNRELATED, PM] = [1, 2, 3, 4, 5].map(id) as [
  string,
  string,
  string,
  string,
  string,
];
const CONVEYOR = id(40);
const FILLER = id(41);
const TARGET = id(90);
const AT = "2026-12-22T08:00:00.000Z";

const conveyor = { id: CONVEYOR, code: "AST-4", name: "Conveyor 04" };
const filler = { id: FILLER, code: "AST-1", name: "Filler" };

const order = (n: number, over: Partial<BacklogOrder> = {}): BacklogOrder => ({
  id: id(100 + n),
  code: `WO-${n}`,
  title: `Sample repair ${n}`,
  status: "approved",
  priority: 3,
  scheduled_day: null,
  scheduled_shift_id: null,
  estimated_hours: 2,
  planned_headcount: 1,
  labour_hours_override: null,
  asset: filler,
  locations: [],
  assigned: [],
  ...over,
});
const orders = [
  order(1, { asset: conveyor, priority: 1 }),
  order(2, { asset: conveyor }),
  order(3, { priority: 1 }),
  order(4),
  order(5, { asset: null }),
];

const cycle = (
  n: number,
  asset: PmComplianceCycle["asset"],
  outcome: PmComplianceCycle["outcome"],
): PmComplianceCycle => ({
  pm: {
    id: id(200 + n),
    number: `PM-${n}`,
    name: `Sample plan ${n}`,
    kind: "asset",
    mode: "fixed",
  },
  asset,
  crew: null,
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

function backlogChart(
  chartId: string,
  over: Partial<ReportBacklogChart> = {},
): ReportBacklogChart {
  const chart = newReportChart(chartId, "backlog_count");
  assert.ok(isReportBacklogChart(chart));
  return { ...chart, ...over };
}
function pmChart(
  chartId: string,
  over: Partial<ReportComplianceChart> = {},
): ReportComplianceChart {
  const chart = newReportChart(chartId, "pm_compliance");
  assert.ok(chart.measure === "pm_compliance");
  return { ...chart, ...over };
}
const byAsset = backlogChart(BY_ASSET, { group: "asset", presentation: "bar" });
const byPriority = { group: "priority", presentation: "bar" } as const;
const charts: ReportChart[] = [
  byAsset,
  backlogChart(REPAIRS),
  backlogChart(TOTALS, byPriority),
  backlogChart(UNRELATED),
];
function result(chart: ReportChart, own = orders): ReportResult {
  if (isReportBacklogChart(chart))
    return reportBacklogResult(chart, {
      state: "available",
      site_id: id(99),
      as_of: AT,
      definition: "How Backlog is counted",
      orders: own,
      limits: { count: null, hours: null },
    });
  assert.ok(chart.measure === "pm_compliance");
  return reportComplianceResult(chart, AT, {
    range: { from: "2026-12-01", to: "2026-12-15", today: "2026-12-22" },
    definition: { metric: "On time over due", target: null, route: "Stop" },
    cycles: [
      cycle(1, conveyor, "on_time"),
      cycle(2, conveyor, "late"),
      cycle(3, filler, "on_time"),
      cycle(4, filler, "on_time"),
      cycle(5, conveyor, "paused"),
    ],
  });
}

const pagesOf = (
  own: readonly ReportChart[] = charts,
  over: Partial<ReportPages> = {},
): ReportPages => ({ ...startReportPages(own, randomUUID), ...over });
const connected = pagesOf(charts, {
  connections: [
    { from: BY_ASSET, to: REPAIRS, effect: "filter" },
    { from: BY_ASSET, to: TOTALS, effect: "highlight" },
  ],
});
const refuses = (run: () => unknown, field = "pages") =>
  assert.throws(
    run,
    (err) => err instanceof ReportProblem && err.field === field,
  );
const firstGroup = (pages: ReportPages) => {
  const group = pages.tabs[0]?.groups[0];
  assert.ok(group);
  return group;
};

describe("arranging pages", () => {
  it("keeps sizes, groups, tabs, headings and text through a save", () => {
    const second = {
      id: randomUUID(),
      title: "Totals",
      groups: [{ id: randomUUID(), title: "This week", blocks: [] }],
    };
    const [week] = second.groups;
    assert.ok(week);
    const opened = pagesOf();
    let pages: ReportPages = { ...opened, tabs: [...opened.tabs, second] };
    pages = moveReportBlock(pages, TOTALS, week.id, 0);
    pages = resizeReportBlock(pages, TOTALS, { columns: 12, rows: 6 });
    pages = placeReportBlock(
      pages,
      week.id,
      {
        kind: "heading",
        id: randomUUID(),
        text: "Repairs",
        size: { columns: 12, rows: 1 },
      },
      0,
    );
    pages = placeReportBlock(
      pages,
      week.id,
      {
        kind: "text",
        id: randomUUID(),
        text: "Checked at shift start.\nAsk the planner.",
        size: { columns: 12, rows: 2 },
      },
      1,
    );
    const definition = { charts, pages };
    const kept = parseReportDefinition(JSON.parse(JSON.stringify(definition)));
    assert.deepEqual(kept, definition);
    assert.deepEqual(
      kept.pages?.tabs[1]?.groups[0]?.blocks.map(({ kind, size }) => [
        kind,
        size.columns,
        size.rows,
      ]),
      [
        ["heading", 12, 1],
        ["text", 12, 2],
        ["chart", 12, 6],
      ],
    );
    assert.equal(firstGroup(pages).blocks.length, 3);
  });

  it("still reads a report saved before it had pages", () => {
    assert.deepEqual(parseReportDefinition({ charts }), { charts });
  });

  it("refuses a layout that hides, repeats or invents a chart", () => {
    const pages = pagesOf();
    const [tab] = pages.tabs;
    assert.ok(tab);
    const group = firstGroup(pages);
    const withBlocks = (blocks: unknown[]) => ({
      ...pages,
      tabs: [{ ...tab, groups: [{ ...group, blocks }] }],
    });
    const [block, ...rest] = group.blocks;
    assert.ok(block);
    for (const broken of [
      withBlocks(rest),
      withBlocks([...group.blocks, block]),
      withBlocks([{ ...block, chart: id(77) }, ...rest]),
      withBlocks([{ ...block, size: { columns: 13, rows: 1 } }, ...rest]),
      withBlocks([{ ...block, size: { columns: 1.5, rows: 1 } }, ...rest]),
      { ...pages, tabs: [] },
      { ...pages, script: "x" },
      {
        ...pages,
        connections: [{ from: BY_ASSET, to: BY_ASSET, effect: "filter" }],
      },
      {
        ...pages,
        connections: [{ from: BY_ASSET, to: id(77), effect: "filter" }],
      },
      {
        ...pages,
        links: [
          {
            from: BY_ASSET,
            report: TARGET,
            pass: { dates: true, filters: [] },
          },
        ],
      },
    ])
      refuses(() => parseReportDefinition({ charts, pages: broken }));
  });

  it("follows the charts as they are added and removed", () => {
    const pages: ReportPages = {
      ...connected,
      filters: [{ field: "asset", value: FILLER, except: [REPAIRS] }],
    };
    const next = [...charts.filter((c) => c.id !== REPAIRS), pmChart(PM)];
    const fitted = fitReportPages(pages, next);
    assert.deepEqual(fitted.connections, [
      { from: BY_ASSET, to: TOTALS, effect: "highlight" },
    ]);
    assert.deepEqual(fitted.filters[0]?.except, []);
    const definition = { charts: next, pages: fitted };
    assert.deepEqual(parseReportDefinition(definition), definition);
  });
});

const assetOf = ({ filters }: ReportChart) =>
  "asset" in filters ? filters.asset : "no such filter";

describe("shared filters", () => {
  const definition: ReportDefinition = {
    charts: [...charts, pmChart(PM)],
    pages: pagesOf([...charts, pmChart(PM)], {
      filters: [
        { field: "asset", value: CONVEYOR, except: [UNRELATED] },
        { field: "priority", value: "1", except: [] },
      ],
    }),
  };

  it("reach every chart that has the field, except the ones left out", () => {
    const resolved = resolveReportDefinition(definition);
    assert.deepEqual(
      resolved.charts.map((chart) => [
        assetOf(chart),
        "priority" in chart.filters ? chart.filters.priority : "no such filter",
      ]),
      [
        [CONVEYOR, "1"],
        [CONVEYOR, "1"],
        [CONVEYOR, "1"],
        [null, "1"],
        [CONVEYOR, "no such filter"],
      ],
    );
    assert.deepEqual(parseReportDefinition(resolved), resolved);
    assert.deepEqual(resolveReportDefinition(resolved), resolved);
    assert.deepEqual(definition.charts.slice(0, 1).map(assetOf), [null]);
  });

  it("give way to a named view's own filters", () => {
    const {
      id: chart,
      title: _t,
      presentation: _p,
      group: _g,
      ...settings
    } = byAsset;
    const view = parseReportViewDefinition({
      charts: [
        {
          ...settings,
          id: chart,
          filters: { ...settings.filters, asset: FILLER },
        },
      ],
    });
    const seen = applyReportView(resolveReportDefinition(definition), view);
    assert.ok(seen?.pages);
    assert.deepEqual(seen.charts.slice(0, 2).map(assetOf), [FILLER, CONVEYOR]);
  });

  it("name their records, so a save can check them", () => {
    assert.deepEqual(reportDefinitionRecords(definition), [
      { field: "asset", id: CONVEYOR },
    ]);
  });

  it("refuse a value or field Hum doesn't have", () => {
    for (const filter of [
      { field: "salary", value: "1", except: [] },
      { field: "asset", value: "x' OR 1=1", except: [] },
      { field: "priority", value: "9", except: [] },
      { field: "asset", value: CONVEYOR, except: [id(77)] },
    ])
      refuses(() =>
        parseReportDefinition({
          charts,
          pages: { ...pagesOf(), filters: [filter] },
        }),
      );
  });
});

describe("selecting Conveyor 04", () => {
  const results = charts.map((chart) => result(chart));
  const source = results[0];
  assert.ok(source);
  const selection = selectReportGroup(source, CONVEYOR);
  assert.ok(selection);

  it("filters repairs, highlights its share and leaves the rest alone", () => {
    const saved = connectReportCharts(connected, results, null);
    const [bars, repairs, totals, unrelated] = connectReportCharts(
      connected,
      results,
      selection,
    );
    assert.deepEqual(bars, saved[0]);
    assert.ok(repairs?.effect === "filter");
    assert.equal(repairs.shown.total.value, 2);
    assert.equal(repairs.shown.scope, "subset");
    assert.deepEqual(
      reportEvidence(repairs.result).map((row) => "code" in row && row.code),
      ["WO-1", "WO-2"],
    );

    assert.ok(totals?.effect === "highlight");
    assert.deepEqual(totals.shown, saved[2]?.shown);
    assert.equal(totals.shown.total.value, 5);
    assert.deepEqual(totals.share, { part: 2, whole: 5, percent: 40 });
    assert.deepEqual(
      totals.selected.groups.map(({ key, value }) => [key, value]),
      [
        ["1", 1],
        ["3", 1],
      ],
    );
    assert.equal(totals.selected.scope, "subset");
    assert.deepEqual(unrelated, saved[3]);
  });

  it("restores the saved view once cleared", () => {
    const before = structuredClone(results);
    const saved = connectReportCharts(connected, results, null);
    connectReportCharts(connected, results, selection);
    assert.deepEqual(results, before);
    const place = { report: id(80), tab: id(81), selection };
    const cleared = clearReportSelection(place);
    assert.deepEqual(cleared, { ...place, selection: null });
    assert.deepEqual(
      connectReportCharts(connected, results, cleared.selection),
      saved,
    );
  });

  it("never widens a chart that is filtered to something else", () => {
    const narrow = backlogChart(REPAIRS, {
      filters: { ...byAsset.filters, asset: FILLER },
    });
    const [, repairs] = connectReportCharts(
      connected,
      [source, result(narrow)],
      selection,
    );
    assert.equal(repairs?.shown.total.value, 0);
  });

  it("judges no part of the site, even work with no asset", () => {
    const none = selectReportGroup(source, null);
    const [, repairs] = connectReportCharts(connected, results, none);
    assert.equal(repairs?.shown.total.value, 1);
    assert.equal(repairs?.shown.scope, "subset");
  });

  it("drops a selection the reader can no longer see", () => {
    const left = orders.filter((o) => o.asset?.id !== CONVEYOR);
    const now = charts.map((chart) => result(chart, left));
    assert.deepEqual(
      connectReportCharts(connected, now, selection),
      connectReportCharts(connected, now, null),
    );
    assert.equal(selectReportGroup(source, id(77)), null);
  });

  it("shares PM cycles by those due, and withholds a share of unknown hours", () => {
    const pages: ReportPages = {
      ...connected,
      connections: [
        { from: BY_ASSET, to: PM, effect: "highlight" },
        { from: BY_ASSET, to: TOTALS, effect: "highlight" },
      ],
    };
    const hours = result(backlogChart(TOTALS, { measure: "backlog_hours" }), [
      ...orders,
      order(6, { estimated_hours: null }),
    ]);
    const [, pm, unknown] = connectReportCharts(
      pages,
      [source, result(pmChart(PM)), hours],
      selection,
    );
    assert.ok(pm?.effect === "highlight");
    assert.equal(pm.shown.total.value, 75);
    assert.equal(pm.selected.total.value, 50);
    assert.deepEqual(pm.share, { part: 2, whole: 4, percent: 50 });
    assert.ok(unknown?.effect === "highlight");
    assert.equal(unknown.share, null);
  });
});

describe("selecting while charts hold only their first rows", () => {
  const whole = [...charts, pmChart(PM)].map((chart) => result(chart));
  const sent = whole.map((each) => firstReportPage(each, 1));
  const pages: ReportPages = {
    ...connected,
    connections: [
      ...connected.connections,
      { from: BY_ASSET, to: PM, effect: "highlight" },
    ],
  };
  const [source] = sent;
  assert.ok(source);
  const selection = selectReportGroup(source, CONVEYOR);
  assert.ok(selection);
  const complete = (each: ReportResult) => {
    const all = whole.find(({ chart }) => chart.id === each.chart.id);
    assert.ok(all);
    return completeReportResult<never>(each, async ({ from }) =>
      reportEvidencePage(all, { from, limit: 1 }),
    );
  };

  it("never passes the whole chart's figures off as the selection's", () => {
    const saved = connectReportCharts(pages, sent, null);
    const seen = connectReportCharts(pages, sent, selection);
    assert.deepEqual(
      seen.map(({ effect }) => effect),
      ["none", "incomplete", "incomplete", "none", "incomplete"],
    );
    assert.deepEqual(
      seen.map(({ shown }) => shown),
      saved.map(({ shown }) => shown),
    );
  });

  it("filters and highlights exactly once every page is read", async () => {
    const completed: ReportResult[] = [];
    for (const each of sent) {
      const full = await complete(each);
      assert.ok(!("error" in full));
      completed.push(full);
    }
    assert.deepEqual(completed, whole);
    const [, repairs, totals, , pm] = connectReportCharts(
      pages,
      completed,
      selection,
    );
    assert.equal(repairs?.shown.total.value, 2);
    assert.ok(totals?.effect === "highlight");
    assert.deepEqual(totals.share, { part: 2, whole: 5, percent: 40 });
    assert.ok(pm?.effect === "highlight");
    assert.deepEqual(pm.share, { part: 2, whole: 4, percent: 50 });
  });

  it("gives back only the refusal once access ends between pages", async () => {
    const [all] = whole;
    assert.ok(all);
    let reads = 0;
    const answer = await completeReportResult(source, async ({ from }) => {
      reads += 1;
      return reads === 1
        ? reportEvidencePage(all, { from, limit: 1 })
        : { error: "not_found" as const };
    });
    assert.equal(reads, 2);
    assert.deepEqual(answer, { error: "not_found" });
  });

  it("refuses pages that repeat, stop short or come from elsewhere", async () => {
    for (const page of [
      { source: "backlog", rows: [], next: 1 },
      { source: "backlog", rows: [], next: null },
      { source: "pm_compliance", rows: [], next: null },
    ] as const)
      await assert.rejects(
        completeReportResult<never>(source, async () => ({
          ...page,
          rows: [],
        })),
      );
  });
});

describe("reading pages that repeat a record", () => {
  const line = Array.from({ length: 230 }, (_, n) =>
    order(n, { asset: n % 2 === 0 ? conveyor : filler }),
  );
  const alike = cycle(1, conveyor, "on_time");
  const route: PmComplianceCycle = {
    ...alike,
    pm: { ...alike.pm, kind: "route" },
  };
  const cycles: PmComplianceCycle[] = [
    route,
    { ...route, asset: { ...conveyor, id: FILLER } },
    { ...route, cycle: 2 },
    { ...route, pm: { ...route.pm, id: id(299) } },
  ];
  const backlogOf = (group: "asset" | null, own = line) =>
    result(backlogChart(REPAIRS, { group }), own);
  const complianceOf = (group: "asset" | null, own = cycles) =>
    reportComplianceResult(pmChart(PM, { group }), AT, {
      range: { from: "2026-12-01", to: "2026-12-15", today: "2026-12-22" },
      definition: { metric: "On time over due", target: null, route: "Stop" },
      cycles: own,
    });
  const read = (first: ReportResult, rest: ReportResult, limit: number) =>
    completeReportResult<never>(firstReportPage(first, limit), async (ask) =>
      reportEvidencePage(rest, { ...ask, limit }),
    );
  const repeated = (err: unknown) =>
    err instanceof Error && err.message === "pages repeat a record";
  const swap = <T>(rows: readonly T[], at: number, from: number): T[] =>
    rows.map((row, n) => (n === at ? (rows[from] ?? row) : row));

  for (const group of [null, "asset"] as const) {
    const name = group ? "grouped" : "ungrouped";

    it(`refuses a repeat in a ${name} chart though the count matches`, async () => {
      const whole = backlogOf(group);
      assert.ok(whole.source === "backlog");
      const rows = reportEvidence(whole);
      for (const [at, from] of [
        [150, 0],
        [150, 120],
        [220, 150],
      ] as const) {
        const faulty: ReportResult = {
          ...whole,
          backlog: { ...whole.backlog, orders: swap(rows, at, from) },
        };
        await assert.rejects(read(whole, faulty, 100), repeated);
      }
      const compliance = complianceOf(group);
      const own = reportEvidence(compliance);
      const faulty = {
        ...compliance,
        compliance: { ...compliance.compliance, cycles: swap(own, 3, 0) },
      };
      await assert.rejects(read(compliance, faulty, 1), repeated);
    });

    it(`keeps different records that read alike in a ${name} chart`, async () => {
      const same = line.map((each) => ({
        ...each,
        code: "WO-1",
        title: "Sample repair",
        asset: each.asset && { ...each.asset, code: null, name: "Conveyor" },
      }));
      for (const [whole, limit] of [
        [backlogOf(group, same), 100],
        [complianceOf(group), 1],
      ] as const) {
        const full = await read(whole, whole, limit);
        assert.ok(!("error" in full));
        assert.deepEqual(full, whole);
        for (const key of group ? [CONVEYOR, FILLER] : [])
          assert.deepEqual(
            reportEvidence(full, { key }),
            reportEvidence(whole, { key }),
          );
      }
    });
  }
});

describe("opening a linked report", () => {
  const dates = {
    kind: "fixed",
    from: "2026-12-01",
    to: "2026-12-15",
  } as const;
  const from = pmChart(PM, {
    group: "asset",
    presentation: "bar",
    dates,
    filters: { asset: null, crew: "none" },
  });
  const selection = selectReportGroup(result(from), CONVEYOR);
  assert.ok(selection);
  const linkedFrom = (
    pass: ReportPages["links"][number]["pass"],
  ): ReportDefinition => ({
    charts: [from],
    pages: pagesOf([from], { links: [{ from: PM, report: TARGET, pass }] }),
  });
  const targetCharts = [pmChart(id(6)), backlogChart(id(7))];
  const target: SavedReport = {
    id: TARGET,
    revision: 3,
    name: "Asset detail",
    definition: { charts: targetCharts, pages: pagesOf(targetCharts) },
    access: "viewer",
  };
  const open = async (report: string) => {
    assert.equal(report, TARGET);
    return target;
  };

  it("passes the selection only, and clears back to the saved report", async () => {
    const opened = await openLinkedReport(
      linkedFrom({ dates: false, filters: [] }),
      selection,
      open,
    );
    assert.ok(!("error" in opened));
    assert.deepEqual(opened.definition, target.definition);
    assert.deepEqual(opened.arrived, { field: "asset", key: CONVEYOR });
    const results = targetCharts.map((chart) => result(chart));
    const pages = opened.definition.pages;
    assert.ok(pages);
    const shown = connectReportCharts(pages, results, opened.arrived);
    assert.deepEqual(
      shown.map((view) => [view.effect, view.shown.total.records]),
      [
        ["filter", 3],
        ["filter", 2],
      ],
    );
    assert.deepEqual(
      connectReportCharts(pages, results, null).map((v) => v.effect),
      ["none", "none"],
    );
  });

  it("passes a fixed date filter and other filters only when mapped", async () => {
    const opened = await openLinkedReport(
      linkedFrom({ dates: true, filters: ["crew"] }),
      selection,
      open,
    );
    assert.ok(!("error" in opened));
    const [pm, backlog] = opened.definition.charts;
    assert.deepEqual(pm?.dates, dates);
    assert.deepEqual(pm?.filters, { asset: null, crew: "none" });
    assert.deepEqual(backlog, targetCharts[1]);
    assert.deepEqual(target.definition.charts, targetCharts);
    assert.deepEqual(
      parseReportDefinition(opened.definition),
      opened.definition,
    );
  });

  it("fits a replacement by the shared period the link passes (#1269, #1293)", () => {
    const shared = {
      period: { kind: "rolling", days: 7 },
      comparison: { kind: "none" },
    } as const;
    const following = pmChart(PM, {
      group: "asset",
      presentation: "bar",
      dates: { kind: "inherit" },
    });
    const source: ReportDefinition = {
      charts: [following],
      dates: shared,
      pages: pagesOf([following], {
        links: [
          { from: PM, report: TARGET, pass: { dates: true, filters: [] } },
        ],
      }),
    };
    const only = (over: Partial<ReportBacklogChart>): ReportDefinition => ({
      charts: [backlogChart(id(7), over)],
    });
    assert.equal(reportLinksFit(source, TARGET, target.definition), true);
    assert.equal(
      reportLinksFit(source, TARGET, only({ dates: { kind: "live" } })),
      false,
    );
    assert.equal(
      reportLinksFit(source, TARGET, {
        ...only({ dates: { kind: "inherit" } }),
        dates: shared,
      }),
      true,
    );
  });

  it("asks for access every time, and says nothing about a refused report", async () => {
    let allowed = true;
    const current = async () =>
      allowed ? target : ({ error: "not_found" } as const);
    const source = linkedFrom({ dates: false, filters: [] });
    const first = await openLinkedReport(source, selection, current);
    assert.ok("arrived" in first);
    allowed = false;
    assert.deepEqual(await openLinkedReport(source, selection, current), {
      error: "not_found",
    });
  });

  it("refuses rather than dropping what it was asked to pass", async () => {
    const onlyBacklog = async () => ({
      ...target,
      definition: { charts: [backlogChart(id(7))] },
    });
    assert.deepEqual(
      await openLinkedReport(
        linkedFrom({ dates: true, filters: [] }),
        selection,
        onlyBacklog,
      ),
      { error: "link_outdated" },
    );
    assert.deepEqual(
      await openLinkedReport(
        linkedFrom({ dates: false, filters: [] }),
        { chart: PM, field: "crew", key: null },
        onlyBacklog,
      ),
      { error: "link_outdated" },
    );
    assert.deepEqual(
      await openLinkedReport({ charts: [from] }, selection, open),
      { error: "link_outdated" },
    );
  });

  it("returns to the same tab and selection, if they are still there", () => {
    const report = { ...target, definition: { charts, pages: connected } };
    const tab = connected.tabs[0]?.id ?? "";
    const picked = { chart: BY_ASSET, field: "asset", key: CONVEYOR } as const;
    const place = { report: TARGET, tab, selection: picked };
    assert.deepEqual(returnToReport(place, report), place);
    const regrouped = {
      ...report,
      definition: {
        charts: [groupReportChart(byAsset, "status"), ...charts.slice(1)],
        pages: connected,
      },
    };
    assert.deepEqual(returnToReport({ ...place, tab: id(77) }, regrouped), {
      report: TARGET,
      tab,
      selection: null,
    });
  });
});

describe("reusing arranged pages", () => {
  const pages = placeReportBlock(
    {
      ...connected,
      tabs: connected.tabs.map((tab) => ({ ...tab, title: "Line secret" })),
      filters: [{ field: "asset", value: CONVEYOR, except: [UNRELATED] }],
      links: [
        {
          from: BY_ASSET,
          report: TARGET,
          pass: { dates: false, filters: [] },
        },
      ],
    },
    firstGroup(connected).id,
    {
      kind: "text",
      id: randomUUID(),
      text: "secret note",
      size: { columns: 6, rows: 1 },
    },
    0,
  );
  const definition: ReportDefinition = { charts, pages };

  it("duplicates the layout onto the copy's own charts", () => {
    const copy = duplicateReport(definition, randomUUID);
    assert.deepEqual(parseReportDefinition(copy), copy);
    const text = JSON.stringify(copy);
    for (const chart of charts) assert.ok(!text.includes(chart.id));
    assert.deepEqual(
      copy.pages?.connections.map(({ effect }) => effect),
      ["filter", "highlight"],
    );
    assert.equal(copy.pages?.links[0]?.report, TARGET);
  });

  it("carries the arrangement into a template, but no words or records", () => {
    const template = reportTemplateOf(definition, randomUUID);
    assert.deepEqual(parseReportTemplateDefinition(template), template);
    const text = JSON.stringify(template);
    for (const kept of [CONVEYOR, TARGET, "secret", BY_ASSET])
      assert.ok(!text.includes(kept), kept);
    assert.equal(template.choose.length, 3);
    refuses(() => parseReportTemplateDefinition({ charts, pages, choose: [] }));
    const made = reportFromTemplate(
      template,
      template.choose.map((choice) => ({ ...choice, id: FILLER })),
      randomUUID,
    );
    assert.ok("definition" in made);
    assert.deepEqual(parseReportDefinition(made.definition), made.definition);
    assert.equal(made.definition.pages?.connections.length, 2);
  });

  it("keeps each connection on the same charts through every reuse", () => {
    const template = reportTemplateOf(definition, randomUUID);
    const before = structuredClone(template);
    const reuse = () => {
      const made = reportFromTemplate(
        template,
        template.choose.map((choice) => ({ ...choice, id: FILLER })),
        randomUUID,
      );
      assert.ok("definition" in made);
      return made.definition;
    };
    const copies = [
      template,
      reuse(),
      reuse(),
      duplicateReport(definition, randomUUID),
    ];
    for (const copy of copies) {
      const place = (chart: string) =>
        copy.charts.findIndex((each) => each.id === chart);
      assert.deepEqual(
        copy.pages?.connections.map(({ from, to, effect }) => [
          place(from),
          place(to),
          effect,
        ]),
        [
          [0, 1, "filter"],
          [0, 2, "highlight"],
        ],
      );
    }
    const ids = [definition, ...copies].flatMap((each) =>
      each.charts.map((chart) => chart.id),
    );
    assert.equal(new Set(ids).size, ids.length);
    assert.deepEqual(template, before);
  });
});
