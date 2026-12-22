import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type AvailableHomeReportPin,
  type Backlog,
  changeHomeReportPinFilters,
  filterReportChart,
  groupReportChart,
  type HomePinFilters,
  type HomeReportPin,
  homeReportPinCard,
  homeReportPinFilters,
  homeReportPinFrom,
  homeWidgetFromReportPin,
  isReportBacklogChart,
  newReportChart,
  parseAddHomeReportPin,
  parseHomePinFilterChanges,
  parseHomeReportPin,
  parseHomeReportPins,
  type ReportChart,
  type ReportDefinition,
  ReportProblem,
  replaceHomeReportPin,
  reportBacklogResult,
  resolveHomeReportPin,
  resolveHomeWidget,
  startReportPages,
} from "../src/index.ts";

const id = (n: number) =>
  `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const LINE_3 = id(3);
const LINE_4 = id(4);
const CHART = id(40);
const placed = { id: id(1), report_id: id(20), chart_id: CHART };

const count = newReportChart(CHART, "backlog_count");
const parts = newReportChart(CHART, "parts_issued");
const own = (value: string | null) => ({ from: "own", value }) as const;

function pinOf(
  chart: ReportChart = count,
  filters: HomePinFilters = {},
  over: Partial<ReportDefinition> = {},
): AvailableHomeReportPin {
  const definition = { charts: [chart], ...over };
  const pin = homeReportPinFrom(
    placed,
    { name: "Shift report", definition },
    filters,
  );
  assert.ok(pin.state === "available");
  return pin;
}
const change = (pin: AvailableHomeReportPin, filters: object) =>
  changeHomeReportPinFilters(pin, parseHomePinFilterChanges({ filters }));

const backlog: Backlog = {
  state: "available",
  site_id: id(2),
  as_of: "2026-12-22T08:00:00.000Z",
  definition: "How Backlog is counted",
  orders: [],
  limits: { count: null, hours: null },
};
function run(chart: ReportChart) {
  assert.ok(isReportBacklogChart(chart));
  return reportBacklogResult(chart, backlog);
}

describe("a pin linked to a published report", () => {
  it("shows the chart as published, with the report's shared filters", () => {
    let next = 60;
    const pages = {
      ...startReportPages([count], () => id(next++)),
      filters: [{ field: "location", value: LINE_3, except: [] }] as const,
    };
    const pin = pinOf(count, {}, { pages });
    assert.equal(pin.report_name, "Shift report");
    assert.deepEqual(
      homeReportPinFilters(pin, { location: LINE_4 }).find(
        ({ field }) => field === "location",
      ),
      { field: "location", from: "source", value: LINE_3 },
    );
  });

  it("follows the period its report shares, unless the chart chose its own", () => {
    const over = (unit: "month" | "week") => ({
      dates: {
        period: { kind: "to_date", unit },
        comparison: { kind: "full_previous" },
      } as const,
    });
    const month = over("month");
    const on = (chart: ReportChart, dates: object) =>
      ({ ...chart, dates }) as ReportChart;
    const inherit = { kind: "inherit" };
    const pm = on(newReportChart(CHART, "pm_compliance"), inherit);
    for (const chart of [count, on(count, inherit), pm]) {
      const pin = pinOf(chart, {}, month);
      assert.deepEqual(pin.chart.dates, { kind: "own", ...month });
      const sent = JSON.parse(JSON.stringify({ pins: [pin] }));
      assert.deepEqual(parseHomeReportPins(sent), [pin]);
    }
    const live = on(count, { kind: "live" });
    assert.deepEqual(pinOf(live, {}, month).chart, live);
    assert.throws(
      () => parseHomeReportPin({ ...pinOf(), chart: pm }),
      ReportProblem,
    );

    const pin = pinOf(count, { location: own(LINE_3) }, month);
    const results = [run(resolveHomeReportPin(pin, {}))];
    assert.equal(homeReportPinCard(pin, {}, results).state, "shown");
    const weekly = pinOf(count, pin.filters, over("week"));
    assert.equal(homeReportPinCard(weekly, {}, results).state, "unread");
  });

  it("keeps the notice of missing history on a dated chart's card", () => {
    const pin = pinOf(
      count,
      {},
      {
        dates: {
          period: { kind: "fixed", from: "2026-11-01", to: "2026-11-30" },
          comparison: { kind: "none" },
        },
      },
    );
    const card = homeReportPinCard(pin, {}, [
      {
        source: "unavailable",
        chart: resolveHomeReportPin(pin, {}),
        as_of: backlog.as_of,
        reason: "before_history",
        recorded_from: null,
      },
    ]);
    assert.ok(card.state === "shown");
    assert.equal(card.figures.total.value, null);
    assert.deepEqual(card.figures.gaps, [
      { kind: "unavailable", reason: "before_history" },
    ]);
  });

  it("carries nothing of a report or chart that isn't open now", () => {
    const gone = { ...placed, state: "unavailable" };
    const other = { charts: [newReportChart(id(41), "backlog_count")] };
    const filters = { location: own(LINE_3) };
    assert.deepEqual(homeReportPinFrom(placed, null, filters), gone);
    assert.deepEqual(
      homeReportPinFrom(placed, { name: "Secret", definition: other }, filters),
      gone,
    );
    const stale = { ...pinOf(), state: "unavailable" };
    const read = parseHomeReportPin(stale);
    assert.deepEqual(read, gone);
    const results = [run(resolveHomeReportPin(pinOf(), {}))];
    assert.deepEqual(homeReportPinCard(read, {}, results), {
      state: "unavailable",
      id: placed.id,
    });
  });

  it("keeps overrides through a new publication", () => {
    const pin = change(pinOf(), {
      location: own(LINE_3),
      priority: { from: "home" },
    });
    assert.ok(pin);
    const next = pinOf(groupReportChart(count, "priority"), pin.filters);
    const chart = resolveHomeReportPin(next, { priority: "1" });
    assert.equal(chart.group, "priority");
    assert.partialDeepStrictEqual(chart.filters, {
      location: LINE_3,
      priority: "1",
    });
  });

  it("holds an override the published chart has no field for until it has one", () => {
    const filters = { location: own(LINE_3) };
    const without = pinOf(parts, filters);
    assert.deepEqual(resolveHomeReportPin(without, {}).filters, parts.filters);
    const changed = change(without, { part: own(id(7)) });
    assert.deepEqual(changed?.filters, { ...filters, part: own(id(7)) });
    assert.ok(changed);
    assert.partialDeepStrictEqual(
      resolveHomeReportPin(pinOf(count, changed.filters), {}).filters,
      { location: LINE_3 },
    );
  });

  it("goes back to the report with null, and refuses what the chart can't take", () => {
    const pin = pinOf(count, { location: own(LINE_3) });
    assert.deepEqual(change(pin, { location: null }), pinOf());
    for (const filters of [
      { part: own(id(7)) },
      { crew: { from: "home" } },
      { location: own("none") },
      { priority: own("9") },
    ])
      assert.equal(change(pin, filters), null, JSON.stringify(filters));
  });

  it("shows only results for the publication and filters it has now", () => {
    const pin = pinOf(count, { location: { from: "home" } });
    const home = { location: LINE_3 };
    const results = [run(resolveHomeReportPin(pin, home))];
    const card = homeReportPinCard(pin, home, results);
    assert.ok(card.state === "shown");
    assert.deepEqual([card.id, card.name], [placed.id, "Shift report"]);
    const published = pinOf(groupReportChart(count, "priority"), pin.filters);
    for (const [each, at] of [
      [pin, { location: LINE_4 }],
      [published, home],
    ] as const)
      assert.equal(homeReportPinCard(each, at, results).state, "unread");
    const titled = pinOf({ ...count, title: "Line 3 backlog" });
    assert.partialDeepStrictEqual(homeReportPinCard(titled, {}, null), {
      state: "unread",
      name: "Line 3 backlog",
    });
  });

  it("becomes a widget that shows the same dates and filters", () => {
    const dates = {
      period: { kind: "to_date", unit: "month" },
      comparison: { kind: "none" },
    } as const;
    const pin = pinOf(
      count,
      {
        location: own(LINE_3),
        priority: { from: "home" },
        part: own(id(7)),
      },
      { dates },
    );
    const widget = homeWidgetFromReportPin(pin, "Mine");
    assert.ok(widget);
    assert.deepEqual(widget.home, ["priority"]);
    assert.deepEqual(widget.chart.dates, { kind: "own", dates });
    assert.ok(!Object.hasOwn(widget.chart.filters, "part"));
    for (const home of [{}, { priority: "1", location: LINE_4 }])
      assert.deepEqual(resolveHomeWidget(widget, home), {
        ...resolveHomeReportPin(pin, home),
        title: "Mine",
      });
    const gone = homeReportPinFrom(placed, null, pin.filters);
    assert.equal(homeWidgetFromReportPin(gone, "Mine"), null);
  });

  it("follows another chart only when no filter is lost or limit lifted", () => {
    const on = (chart: ReportChart, location: string) =>
      filterReportChart(chart, { location });
    const move = (pin: HomeReportPin, chart: ReportChart) =>
      replaceHomeReportPin(
        pin,
        { id: id(21), name: "Next report", definition: { charts: [chart] } },
        id(41),
      );
    const next = newReportChart(id(41), "backlog_count");
    const other = newReportChart(id(41), "parts_issued");
    const line3 = { location: own(LINE_3) };
    const home = { location: { from: "home" } } as const;
    const cleared = { location: own(null) };

    assert.deepEqual(move(pinOf(count, line3), next), {
      id: placed.id,
      report_id: id(21),
      chart_id: id(41),
      state: "available",
      report_name: "Next report",
      chart: next,
      filters: line3,
    });
    assert.equal(move(pinOf(count, line3), other), null);
    assert.equal(move(pinOf(count, home), other), null);
    assert.deepEqual(move(pinOf(count, cleared), other)?.filters, {});
    const unused = pinOf(count, { ...line3, part: own(id(7)) });
    assert.deepEqual(move(unused, next)?.filters, line3);

    for (const filters of [home, cleared]) {
      assert.equal(move(pinOf(count, filters), on(next, LINE_4)), null);
      const limited = pinOf(on(count, LINE_3), filters);
      assert.equal(move(limited, on(next, LINE_4)), null);
      assert.ok(move(limited, on(next, LINE_3)));
    }
    assert.equal(move(pinOf(), count), null);
    const gone = homeReportPinFrom(placed, null, {});
    assert.equal(move(gone, next), null);
  });

  it("reads back what the server sends, and refuses anything else", () => {
    const pin = pinOf(count, { location: own(LINE_3) });
    assert.deepEqual(parseHomeReportPins({ pins: [pin] }), [pin]);
    for (const bad of [
      { pins: [pin, pin] },
      { pins: [{ ...pin, state: "draft" }] },
      { pins: [{ ...pin, chart_id: id(41) }] },
      { pins: [{ ...pin, report_name: "" }] },
      {},
    ])
      assert.throws(() => parseHomeReportPins(bad), ReportProblem);
    const { report_id, chart_id } = placed;
    assert.deepEqual(parseAddHomeReportPin({ report_id, chart_id }), {
      report_id,
      chart_id,
    });
    for (const bad of [null, { report_id }, { report_id, chart_id: "x" }])
      assert.throws(() => parseAddHomeReportPin(bad), ReportProblem);
  });
});
