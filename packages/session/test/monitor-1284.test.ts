import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type Backlog,
  type BacklogChangeAnswer,
  type BacklogInsight,
  type BacklogOrder,
  groupReportChart,
  isReportBacklogChart,
  mayFollowHome,
  monitorCauses,
  monitorContext,
  monitorFollowing,
  monitorPath,
  monitorPinCard,
  monitorView,
  monitorWidgets,
  newReportChart,
  openingBacklogView,
  parseMonitorAnswer,
  parseMonitorFilters,
  parseMonitorPinAnswer,
  reportBacklogResult,
  SavedViewProblem,
  showReportChartAs,
} from "../src/index.ts";

const SITE = "10000000-0000-4000-8000-000000000001";
const ASSET = "20000000-0000-4000-8000-000000000001";
const PERSON = "30000000-0000-4000-8000-000000000001";
const PIN = "40000000-0000-4000-8000-000000000001";
const BEFORE = "2026-12-15T15:00:00.000Z";
const AFTER = "2026-12-22T15:00:00.000Z";
const NONE = openingBacklogView.filters;

const order = (n: number): BacklogOrder => ({
  id: `order-${n}`,
  code: `WO-${n}`,
  title: `Job ${n}`,
  status: "approved",
  priority: 2,
  scheduled_day: null,
  scheduled_shift_id: null,
  estimated_hours: 2,
  planned_headcount: 1,
  labour_hours_override: null,
  asset: { id: ASSET, code: "AST-1", name: "Filler" },
  locations: [{ id: "line-3", code: null, name: "Line 3" }],
  assigned: [],
});
const backlog = (
  as_of: string,
  count: number,
  limits: Backlog["limits"] = { count: null, hours: null },
): Backlog => ({
  state: "available",
  site_id: SITE,
  as_of,
  definition: "Definition words.",
  orders: Array.from({ length: count }, (_, n) => order(n)),
  limits,
});
const answer = (
  insight: Partial<BacklogInsight> = {},
  limits?: Backlog["limits"],
): BacklogChangeAnswer => ({
  before: backlog(BEFORE, 1),
  after: backlog(AFTER, 6, limits),
  insight: { ai: true, hidden: false, offered: true, ...insight },
});

describe("which widgets follow Home filters", () => {
  const home = { ...NONE, asset: ASSET, assignee: PERSON };

  it("leaves every widget independent until it opts in", () => {
    for (const widget of monitorWidgets)
      assert.deepEqual(monitorFollowing(widget, home, false), {
        follows: false,
        filters: NONE,
        applied: [],
        ignored: [],
      });
  });

  it("applies only the fields a widget can, and names the rest", () => {
    assert.deepEqual(monitorFollowing("assigned_work", home, true), {
      follows: true,
      filters: home,
      applied: ["asset", "assignee"],
      ignored: [],
    });
    assert.deepEqual(monitorFollowing("maintenance", home, true), {
      follows: true,
      filters: { ...NONE, asset: ASSET },
      applied: ["asset"],
      ignored: ["assignee"],
    });
  });

  it("never lets stock, whole-site Backlog or pinned reports follow", () => {
    assert.deepEqual(monitorWidgets.filter(mayFollowHome), [
      "assigned_work",
      "maintenance",
      "recent_activity",
    ]);
    assert.equal(monitorFollowing("low_stock", home, true).follows, false);
    assert.deepEqual(monitorFollowing("backlog", home, true).filters, NONE);
  });

  it("sends only applied filters and refuses any other field", () => {
    const { filters } = monitorFollowing("maintenance", home, true);
    assert.equal(
      monitorPath(SITE, "maintenance", filters),
      `/api/sites/${SITE}/monitor/maintenance?asset=${ASSET}`,
    );
    assert.equal(
      monitorPath(SITE, "low_stock", NONE),
      `/api/sites/${SITE}/monitor/low_stock`,
    );
    assert.deepEqual(
      parseMonitorFilters("maintenance", { asset: ASSET }),
      filters,
    );
    for (const [widget, given] of [
      ["low_stock", { asset: ASSET }],
      ["maintenance", { assignee: PERSON }],
      ["maintenance", { asset: "not-an-id" }],
      ["recent_activity", { priority: "9" }],
    ] as const)
      assert.throws(
        () => parseMonitorFilters(widget, given),
        SavedViewProblem,
        widget,
      );
  });
});

describe("reading a widget's answer", () => {
  const work = {
    scope: "mine",
    orders: [
      {
        id: "order-1",
        code: "WO-1",
        title: "Replace seal",
        status: "in_progress",
        priority: 1,
        finish_by: AFTER,
        scheduled_day: null,
      },
    ],
  };
  const sent = (data: unknown, over: object = {}) => ({
    site_id: SITE,
    as_of: AFTER,
    filters: NONE,
    data,
    ...over,
  });
  const read = (body: unknown) =>
    parseMonitorAnswer("assigned_work", body, { site: SITE, filters: NONE });

  it("keeps the answer whole", () => {
    assert.deepEqual(read(sent(work)), sent(work));
  });

  it("refuses an answer for another site or other filters", () => {
    assert.throws(() => read(sent(work, { site_id: PERSON })));
    assert.throws(() =>
      read(sent(work, { filters: { ...NONE, asset: ASSET } })),
    );
  });

  it("never turns a malformed or unavailable answer into zero", () => {
    assert.throws(() => read(sent({ scope: "mine" })));
    assert.throws(() => read(sent(work, { as_of: "soon" })));
    const unavailable = {
      ...answer(),
      after: {
        state: "unavailable",
        site_id: SITE,
        as_of: AFTER,
        definition: "Definition words.",
        reason: "incomplete_history",
        recorded_from: null,
      },
    };
    assert.throws(() =>
      parseMonitorAnswer("backlog", sent(unavailable), {
        site: SITE,
        filters: NONE,
      }),
    );
  });

  it("reads low stock with or without a maximum, and refuses one left out", () => {
    const stock = (items: object[]) =>
      parseMonitorAnswer("low_stock", sent({ items }), {
        site: SITE,
        filters: NONE,
      }).data.items;
    const item = {
      target_id: "target-1",
      part: { id: "part-1", code: "P-1", name: "Belt", stock_unit: "each" },
      storeroom: { id: "room-1", name: "Main" },
      available: 1,
      minimum: 2,
    };
    const items = [
      { ...item, maximum: 5 },
      { ...item, target_id: "target-2", maximum: null },
    ];
    assert.deepEqual(stock(items), items);
    assert.deepEqual(stock([]), []);
    assert.throws(() => stock([item]));
    assert.throws(() => stock([{ ...item, maximum: 5, minimum: null }]));
  });

  it("shows a pinned indicator, bars or table, and an unread one as unread", () => {
    for (const presentation of ["headline", "bars", "table"] as const) {
      const pin = {
        id: PIN,
        kind: "backlog",
        view_id: PERSON,
        link: "linked",
        state: "available",
        name: "Shift start",
        settings: {
          measure: "count",
          presentation,
          filters: NONE,
          sort: { field: "priority", direction: "asc" },
          columns: ["priority"],
        },
      };
      const card = (report: Backlog | null) =>
        monitorPinCard(
          parseMonitorPinAnswer(
            sent({ pin, home: {}, backlog: report, compliance: null }),
            { site: SITE, id: PIN },
          ).data,
        );
      const shown = card(backlog(AFTER, 6));
      assert.ok(shown.state === "shown" && "report" in shown);
      assert.equal(shown.view.presentation, presentation);
      assert.equal(shown.report.orders.length, 6);
      assert.equal(card(null).state, "unread");
    }
  });

  const readPin = (data: object, id = PIN) =>
    parseMonitorPinAnswer(JSON.parse(JSON.stringify(sent(data))), {
      site: SITE,
      id,
    }).data;

  it("shows a standalone widget's headline, bars or table, and never figures for other settings", () => {
    const blank = newReportChart(PIN, "backlog_count");
    for (const chart of [
      showReportChartAs(blank, "headline"),
      showReportChartAs(blank, "table"),
      showReportChartAs(groupReportChart(blank, "priority"), "bar"),
    ]) {
      assert.ok(isReportBacklogChart(chart));
      const named = { ...chart, title: "Shift start" };
      const widget = { id: PIN, revision: 1, chart: named, home: ["asset"] };
      const result = reportBacklogResult(named, backlog(AFTER, 6));
      const card = monitorPinCard(readPin({ widget, home: {}, result }));
      assert.ok(card.state === "shown" && "figures" in card);
      assert.equal(card.chart.presentation, chart.presentation);
      assert.equal(card.figures.total.value, 6);
      for (const other of [
        { widget, home: { asset: ASSET }, result },
        { widget, home: {}, result: null },
      ])
        assert.equal(monitorPinCard(readPin(other)).state, "unread");
      assert.throws(() => readPin({ widget, home: {}, result }, PERSON));
    }
  });

  it("refuses figures beside a published pin that is no longer open", () => {
    const report_pin = {
      id: PIN,
      report_id: ASSET,
      chart_id: PERSON,
      state: "unavailable",
    };
    const closed = readPin({ report_pin, home: {}, result: null });
    assert.deepEqual(monitorPinCard(closed), { state: "unavailable", id: PIN });
    const chart = newReportChart(PIN, "backlog_count");
    assert.ok(isReportBacklogChart(chart));
    const result = reportBacklogResult(chart, backlog(AFTER, 6));
    assert.throws(() => readPin({ report_pin, home: {}, result }));
  });

  it("lists widgets and published pins by id, and refuses one listed twice", () => {
    const listed = (pins: object[]) =>
      parseMonitorAnswer("pins", sent({ pins }), { site: SITE, filters: NONE })
        .data;
    const pins = [
      { id: PIN, kind: "widget" },
      { id: ASSET, kind: "report" },
    ];
    assert.deepEqual(listed(pins), pins);
    assert.throws(() => listed([...pins, { id: PIN, kind: "report" }]));
    assert.throws(() => listed([{ id: PIN, kind: "weather" }]));
  });
});

describe("warnings, insights and evidence", () => {
  const limits = { count: 5, hours: 3 };

  it("keeps warnings first whatever AI, hiding or dismissal says", () => {
    for (const insight of [
      { ai: true },
      { hidden: true, offered: false },
      { offered: false },
      { ai: false, offered: false },
    ]) {
      const view = monitorView(answer(insight, limits));
      assert.deepEqual(view.warnings, [
        { measure: "hours", limit: 3 },
        { measure: "count", limit: 5 },
      ]);
      assert.equal(view.sections[0], "warnings");
    }
  });

  it("says warnings are unknown while Backlog is unread, not that there are none", () => {
    const unread = monitorView(null);
    assert.equal(unread.warnings, null);
    assert.equal(unread.sections[0], "warnings");
    assert.deepEqual(monitorView(answer()).warnings, []);
    assert.equal(monitorView(answer()).sections[0], "assigned_work");
  });

  it("puts a useful observation right after assigned work, and only then", () => {
    assert.deepEqual(monitorView(answer()).sections, [
      "assigned_work",
      "insight",
      "maintenance",
      "low_stock",
      "recent_activity",
      "backlog",
      "pins",
    ]);
    for (const insight of [
      { ai: false },
      { hidden: true },
      { offered: false },
    ]) {
      const view = monitorView(answer(insight));
      assert.equal(view.insight, null);
      assert.ok(!view.sections.includes("insight"));
      assert.equal(view.evidence?.joined.length, 5);
    }
  });

  it("drops a possible cause whose jobs the reader no longer sees", () => {
    const { evidence } = monitorView(answer());
    assert.ok(evidence);
    const kept = {
      kind: "urgent_work" as const,
      order_ids: ["order-1", "order-2"],
    };
    const revoked = {
      kind: "shared_asset" as const,
      order_ids: ["order-1", "order-99"],
    };
    assert.deepEqual(monitorCauses(evidence, [kept, revoked]), [kept]);
  });

  it("carries site, dates, grouping, filters and position to the next screen", () => {
    const { evidence } = monitorView(answer());
    assert.ok(evidence);
    const return_to = { section: "insight", offset: 240 } as const;
    assert.deepEqual(monitorContext(evidence, "priority", return_to), {
      site_id: SITE,
      from: BEFORE,
      to: AFTER,
      filters: NONE,
      view: "priority",
      return_to,
    });
  });
});
