import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type Backlog,
  type BacklogOrder,
  backlogPinCard,
  backlogViewSettings,
  changeHomePinFilters,
  copyHomeWidgetToReport,
  duplicateHomeWidget,
  filterBacklog,
  filterReportChart,
  groupReportChart,
  type HomePin,
  type HomeWidget,
  homePinFilters,
  homeWidgetCard,
  homeWidgetFilters,
  homeWidgetFromReport,
  isReportBacklogChart,
  MAX_REPORT_CHARTS,
  newReportChart,
  newReportChartOptions,
  openingBacklogView,
  openingPmComplianceView,
  parseHomeFilterChanges,
  parseHomeFilters,
  parseHomePin,
  parseHomePinFilterChanges,
  parseHomeWidget,
  parseHomeWidgets,
  parseReportDefinition,
  parseSaveHomeWidget,
  parseStartReportRun,
  projectReportChart,
  type ReportChart,
  type ReportDefinition,
  ReportProblem,
  reportBacklogResult,
  resolveHomeWidget,
  resolveReportDefinition,
  showReportChartAs,
  startReportPages,
} from "../src/index.ts";

const id = (n: number) =>
  `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const LINE_3 = id(3);
const LINE_4 = id(4);
const FILLER = id(31);

const order = (
  n: number,
  line: string,
  priority: BacklogOrder["priority"] = 3,
): BacklogOrder => ({
  id: id(100 + n),
  code: `WO-${n}`,
  title: `Sample work ${n}`,
  status: "approved",
  priority,
  scheduled_day: null,
  scheduled_shift_id: null,
  estimated_hours: 2,
  planned_headcount: 1,
  labour_hours_override: null,
  asset: { id: FILLER, code: "AST-1", name: "Filler" },
  locations: [{ id: line, code: null, name: line === LINE_3 ? "3" : "4" }],
  assigned: [],
});
const backlog: Backlog = {
  state: "available",
  site_id: id(1),
  as_of: "2026-12-22T08:00:00.000Z",
  definition: "How Backlog is counted",
  orders: [order(1, LINE_3, 1), order(2, LINE_3), order(3, LINE_4)],
  limits: { count: 2, hours: null },
};

const problem = (field: string) => (err: unknown) =>
  err instanceof ReportProblem && err.field === field;

const pinOf = (n: number, over: Partial<HomePin> = {}) => {
  const pin = parseHomePin({
    id: id(n),
    kind: "backlog",
    view_id: id(20),
    link: "linked",
    state: "available",
    name: `Pin ${n}`,
    settings: backlogViewSettings(openingBacklogView),
    ...over,
  });
  assert.ok(pin.kind === "backlog" && pin.state === "available");
  return pin;
};
function changed(
  pin: ReturnType<typeof pinOf>,
  filters: object,
): ReturnType<typeof pinOf> {
  const changes = parseHomePinFilterChanges({ filters });
  const next = changeHomePinFilters(pin, changes);
  assert.ok(next?.kind === "backlog" && next.state === "available");
  return next;
}
function shown(pin: ReturnType<typeof pinOf>, home = {}) {
  const card = backlogPinCard(pin, backlog, home);
  assert.ok(card.state === "shown");
  return card;
}

const chartOf = (over: Partial<Record<"location" | "asset", string>> = {}) =>
  filterReportChart(newReportChart(id(40), "backlog_count"), over);
const widgetOf = (
  chart: ReportChart,
  home: readonly string[] = [],
  n = 40,
): HomeWidget =>
  parseHomeWidget({
    id: id(n),
    revision: 1,
    chart: { ...chart, id: id(n), title: `Widget ${n}` },
    home,
  });
const run = (chart: ReportChart) => {
  assert.ok(isReportBacklogChart(chart));
  return reportBacklogResult(chart, backlog);
};
const total = (chart: ReportChart) =>
  projectReportChart(run(chart)).total.value;

describe("Home's own filters", () => {
  it("reads a value per field, and null to clear one", () => {
    const filters = {
      location: LINE_3,
      priority: "2",
      crew: "none",
      plan: null,
    };
    assert.deepEqual(parseHomeFilterChanges({ filters }), filters);
    assert.deepEqual(parseHomeFilters({ filters: { location: LINE_3 } }), {
      location: LINE_3,
    });
  });

  it("refuses a field or value no pin could use", () => {
    for (const filters of [
      null,
      { line: LINE_3 },
      { location: "Line 3" },
      { location: "none" },
      { priority: "9" },
      { plan: "none" },
    ])
      assert.throws(
        () => parseHomeFilterChanges({ filters }),
        problem("filters"),
        JSON.stringify(filters),
      );
    assert.throws(() => parseHomeFilters({ filters: { location: null } }));
  });
});

describe("a pin's filters", () => {
  it("stay as they are until a field is told to follow Home", () => {
    const line3 = pinOf(1, {
      settings: backlogViewSettings(
        filterBacklog(openingBacklogView, "location", LINE_3),
      ),
    });
    const home = { location: LINE_4, priority: "1" };
    assert.equal(shown(line3, home).report.orders.length, 2);
    const follows = changed(line3, { priority: { from: "home" } });
    assert.equal(shown(follows, home).report.orders.length, 1);
    assert.equal(shown(follows).report.orders.length, 2);
    assert.deepEqual(
      homePinFilters(follows, home).map(({ field, from, value }) => [
        field,
        from,
        value,
      ]),
      [
        ["asset", "source", null],
        ["location", "source", LINE_3],
        ["priority", "home", "1"],
        ["assignee", "source", null],
      ],
    );
  });

  it("keep Line 3 and Line 4 apart on two pins of one view", () => {
    const own = (value: string) => ({ location: { from: "own", value } });
    const line3 = changed(pinOf(1), own(LINE_3));
    const line4 = changed(pinOf(2), own(LINE_4));
    const counts = (pins: ReturnType<typeof pinOf>[]) =>
      pins.map((pin) => shown(pin).report.orders.length);
    assert.deepEqual(counts([line3, line4]), [2, 1]);
    const moved = changed(line3, own(LINE_4));
    assert.deepEqual(counts([moved, line4]), [1, 1]);
    assert.deepEqual(counts([line3, line4]), [2, 1]);
  });

  it("go back to the source with null, leaving nothing behind", () => {
    const pin = changed(pinOf(1), { location: { from: "home" } });
    assert.deepEqual(changed(pin, { location: null }), pinOf(1));
  });

  it("leave the whole site's warnings alone, and judge no part of it", () => {
    const whole = pinOf(1);
    const home = { location: LINE_3 };
    assert.deepEqual(shown(whole, home).targets, shown(whole).targets);
    assert.equal(shown(whole, home).targets[0]?.state, "Over target");
    const part = shown(changed(whole, { location: { from: "home" } }), home);
    assert.deepEqual(part.targets, []);
    assert.equal(part.targetNote, "Targets apply to the whole site");
  });

  it("refuse a field or value the pin's report doesn't have", () => {
    for (const filters of [
      { crew: { from: "home" } },
      { crew: { from: "own", value: null } },
      { location: { from: "own", value: "none" } },
    ])
      assert.equal(
        changeHomePinFilters(pinOf(1), parseHomePinFilterChanges({ filters })),
        null,
        JSON.stringify(filters),
      );
    for (const rule of [
      { from: "source" },
      { from: "home", value: LINE_3 },
      { from: "own" },
    ])
      assert.throws(
        () => parseHomePinFilterChanges({ filters: { location: rule } }),
        problem("filters"),
        JSON.stringify(rule),
      );
  });

  it("take what PM compliance takes, on a copy too", () => {
    const pin = parseHomePin({
      id: id(1),
      kind: "pm_compliance",
      view_id: id(20),
      link: "copy",
      state: "available",
      name: "PMs",
      settings: openingPmComplianceView,
      filters: { location: { from: "own", value: "none" } },
    });
    assert.ok(pin.kind === "pm_compliance" && pin.state === "available");
    const found = homePinFilters(pin, {});
    assert.deepEqual(
      found.find(({ field }) => field === "location"),
      { field: "location", from: "own", value: "none" },
    );
    assert.ok(found.every(({ from }) => from === "own"));
  });
});

describe("a standalone Home widget", () => {
  it("takes the builder's headline, bar and table, with the same options", () => {
    const plain = chartOf();
    const bar = groupReportChart(plain, "priority");
    const pm = newReportChart(id(40), "pm_compliance");
    for (const chart of [
      plain,
      showReportChartAs(plain, "table"),
      bar,
      { ...pm, options: newReportChartOptions(pm, "line") },
    ]) {
      const title = "My chart";
      const body = { revision: 0, chart: { ...chart, title }, home: [] };
      const saved = parseSaveHomeWidget(id(40), body);
      const { charts } = parseReportDefinition({ charts: [body.chart] });
      assert.deepEqual(saved.chart, charts[0]);
    }
  });

  it("refuses one it can't keep whole, and names the field", () => {
    const chart = { ...chartOf(), title: "Mine" };
    const body = { revision: 0, chart, home: ["location"] };
    for (const [over, field] of [
      [{ chart: { ...chart, title: null } }, "name"],
      [{ chart: { ...chart, id: id(41) } }, "id"],
      [{ chart: { ...chart, measure: "secret" } }, "measure"],
      [{ home: ["crew"] }, "filters"],
      [{ home: ["location", "location"] }, "filters"],
      [{ revision: -1 }, "revision"],
      [{ hidden: true }, "definition"],
    ] as const)
      assert.throws(
        () => parseSaveHomeWidget(id(40), { ...body, ...over }),
        problem(field),
        JSON.stringify(over),
      );
    const widget = widgetOf(chartOf());
    assert.throws(() => parseHomeWidgets({ widgets: [widget, widget] }));
    assert.throws(() => parseHomeWidget({ ...widget, revision: 0 }));
  });

  it("follows Home only on the fields asked for, and keeps its own value under it", () => {
    const widget = widgetOf(chartOf({ location: LINE_3 }), ["location"]);
    assert.equal(total(resolveHomeWidget(widget, { location: LINE_4 })), 1);
    assert.equal(total(resolveHomeWidget(widget, {})), 3);
    const kept = { ...widget, home: [] };
    assert.equal(total(resolveHomeWidget(kept, { location: LINE_4 })), 2);
    assert.deepEqual(
      homeWidgetFilters(widget, { location: LINE_4 }).filter(
        ({ value }) => value !== null,
      ),
      [{ field: "location", from: "home", value: LINE_4 }],
    );
  });

  it("shows only a result for its chart and filters as they are now", () => {
    const widget = widgetOf(chartOf(), ["location"]);
    const home = { location: LINE_3 };
    const results = [run(resolveHomeWidget(widget, home))];
    const card = homeWidgetCard(widget, home, results);
    assert.ok(card.state === "shown");
    assert.equal(card.figures.total.value, 2);
    for (const [at, held] of [
      [{ location: LINE_4 }, results],
      [home, []],
      [home, null],
    ] as const)
      assert.deepEqual(homeWidgetCard(widget, at, held).state, "unread");
  });

  it("is made from a report's chart with the filters it shows, and no link back", () => {
    const chart = chartOf();
    let next = 60;
    const pages = startReportPages([chart], () => id(next++));
    const report: ReportDefinition = {
      charts: [chart],
      pages: {
        ...pages,
        filters: [{ field: "location", value: LINE_3, except: [] }],
      },
    };
    const made = homeWidgetFromReport(report, chart.id, id(50), "Line 3");
    assert.ok(made);
    const saved = parseSaveHomeWidget(id(50), { revision: 0, ...made });
    assert.equal(saved.chart.title, "Line 3");
    assert.equal(total(saved.chart), 2);
    assert.equal(homeWidgetFromReport(report, id(99), id(50), "Gone"), null);
  });

  it("duplicates under a new id with its own and Home's filters, the same way each time", () => {
    const widget = widgetOf(chartOf({ location: LINE_3 }), ["location"]);
    const source = structuredClone(widget);
    const revised: HomeWidget = { ...widget, revision: 7 };
    const made = duplicateHomeWidget(revised, id(41));
    const copy = parseSaveHomeWidget(id(41), made);
    assert.deepEqual(copy, {
      revision: 0,
      chart: { ...widget.chart, id: id(41) },
      home: ["location"],
    });
    assert.deepEqual(duplicateHomeWidget(widget, id(41)), made);
    assert.deepEqual(widget, source);
    for (const [home, count] of [
      [{ location: LINE_4 }, 1],
      [{}, 3],
    ] as const)
      assert.equal(total(resolveHomeWidget(copy, home)), count);
    assert.equal(total(copy.chart), 2);
  });

  it("copies to a new report with the same result, and changes apart from it", () => {
    const widget = widgetOf(chartOf(), ["location"]);
    const home = { location: LINE_3 };
    const report = copyHomeWidgetToReport(widget, home, null, () => id(70));
    const [copy] = parseReportDefinition(report).charts;
    assert.ok(copy);
    assert.equal(copy.id, id(70));
    assert.equal(total(copy), total(resolveHomeWidget(widget, home)));
    const edited = {
      ...widget,
      chart: { ...widget.chart, title: "Changed" },
    } as HomeWidget;
    assert.equal(copy.title, "Widget 40");
    assert.equal(total(resolveHomeWidget(edited, { location: LINE_4 })), 1);
    assert.equal(total(copy), 2);
  });

  it("joins a report's last page, out of reach of its shared filters", () => {
    const first = { ...chartOf(), id: id(80) };
    let next = 81;
    const newId = () => id(next++);
    const pages = startReportPages([first], newId);
    const report: ReportDefinition = {
      charts: [first],
      pages: {
        ...pages,
        filters: [{ field: "location", value: LINE_4, except: [] }],
      },
    };
    const widget = widgetOf(chartOf({ location: LINE_3 }));
    const joined = parseReportDefinition(
      copyHomeWidgetToReport(widget, {}, report, newId),
    );
    assert.deepEqual(resolveReportDefinition(joined).charts.map(total), [1, 2]);
    assert.equal(report.charts.length, 1);
  });
});

describe("a widget and a report's shared dates", () => {
  const dates = {
    period: { kind: "to_date", unit: "month" },
    comparison: { kind: "full_previous" },
  } as const;
  const pm = {
    ...newReportChart(id(40), "pm_compliance"),
    dates: { kind: "inherit" },
  } as ReportChart;

  it("keeps the period as its own when made from a report, and never follows one", () => {
    const report: ReportDefinition = { charts: [pm], dates };
    const made = homeWidgetFromReport(report, pm.id, id(50), "PMs");
    assert.ok(made);
    const saved = parseSaveHomeWidget(id(50), { revision: 0, ...made });
    assert.deepEqual(saved.chart.dates, { kind: "own", dates });
    const body = { revision: 0, chart: { ...pm, title: "PMs" }, home: [] };
    assert.throws(() => parseSaveHomeWidget(pm.id, body), problem("dates"));
  });

  it("copies to a dated report without changing either one's dates", () => {
    const report: ReportDefinition = { charts: [{ ...pm, id: id(80) }], dates };
    const joined = (widget: HomeWidget) => {
      const copied = copyHomeWidgetToReport(widget, {}, report, () => id(81));
      const read = parseReportDefinition(copied);
      assert.deepEqual(read.dates, dates);
      assert.deepEqual(read.charts[0], report.charts[0]);
      return read.charts[1]?.dates;
    };
    assert.deepEqual(joined(widgetOf(chartOf())), { kind: "live" });
    const own = { kind: "own", dates } as const;
    const moving = widgetOf({ ...pm, dates: own } as ReportChart);
    assert.deepEqual(joined(moving), own);
  });
});

describe("a run of Home widgets", () => {
  const start = (widgets: unknown) =>
    parseStartReportRun({ id: id(1), source: { kind: "home", widgets } });

  it("names the widgets to prepare, each once", () => {
    assert.deepEqual(start([id(2), id(3)]).source, {
      kind: "home",
      widgets: [id(2), id(3)],
    });
    const many = Array.from({ length: MAX_REPORT_CHARTS + 1 }, (_, n) => id(n));
    for (const bad of [[], [id(2), id(2)], ["x"], many, null])
      assert.throws(() => start(bad), problem("source"));
  });
});
