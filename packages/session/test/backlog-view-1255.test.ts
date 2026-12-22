import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type BacklogOrder,
  type BacklogSort,
  BacklogViewProblem,
  type BacklogViewSettings,
  backlogBarSize,
  backlogColumns,
  backlogOrderCells,
  backlogPresentations,
  backlogReport,
  backlogViewSettings,
  filterBacklog,
  measureBacklogBy,
  openBacklogGroup,
  openingBacklogView,
  openSavedBacklogView,
  type Priority,
  parseSaveBacklogView,
  parseSavedBacklogView,
  parseSavedBacklogViews,
  showBacklogAs,
} from "../src/index.ts";

const FILLER = "10000000-0000-4000-8000-000000000001";
const GONE = "10000000-0000-4000-8000-00000000000f";
const VIEW = "20000000-0000-4000-8000-000000000001";

const order = (
  id: string,
  priority: Priority,
  over: Partial<BacklogOrder> = {},
): BacklogOrder => ({
  id,
  code: `WO-000${id}`,
  title: `Work ${id}`,
  status: "approved",
  priority,
  scheduled_day: null,
  scheduled_shift_id: null,
  estimated_hours: null,
  planned_headcount: null,
  labour_hours_override: 1,
  asset: { id: FILLER, code: "AST-0001", name: "Filler F-1" },
  locations: [{ id: "loc-1", code: "LOC-0001", name: "Line 3" }],
  assigned: [],
  ...over,
});
const orders = [
  order("1", 1, { labour_hours_override: 0.04 }),
  order("2", 1, {
    labour_hours_override: 9,
    status: "planned",
    asset: { id: "as-2", code: "AST-0002", name: "Capper C-1" },
  }),
  order("3", 2, { labour_hours_override: 0.04, asset: null }),
  order("4", 3, {
    labour_hours_override: null,
    assigned: [{ id: "p-1", name: "Dana Reyes" }],
  }),
];
const settings: BacklogViewSettings = {
  measure: "hours",
  presentation: "table",
  filters: { asset: FILLER, location: null, priority: "1", assignee: null },
  sort: { field: "labour", direction: "desc" },
  columns: ["labour", "asset"],
};
const saved = { id: VIEW, revision: 3, name: "Filler hours", settings };

describe("a saved Backlog view", () => {
  it("reopens with its measure, presentation, filters, sorting and columns", () => {
    const sent = JSON.parse(JSON.stringify(saved));
    const view = openSavedBacklogView(parseSavedBacklogView(sent));
    assert.deepEqual(backlogViewSettings(view), settings);
    assert.equal(view.listed, null);
  });

  it("holds settings only, never the open bar", () => {
    const view = openBacklogGroup(showBacklogAs(openingBacklogView, "bars"), 1);
    assert.deepEqual(Object.keys(backlogViewSettings(view)).sort(), [
      "columns",
      "filters",
      "measure",
      "presentation",
      "sort",
    ]);
  });

  it("keeps a filter whose asset has gone, and matches nothing", () => {
    const view = openSavedBacklogView({
      ...saved,
      settings: { ...settings, filters: { ...settings.filters, asset: GONE } },
    });
    const shown = backlogReport(orders, view);
    assert.equal(view.filters.asset, GONE);
    assert.equal(shown.orders.length, 0);
    assert.equal(shown.scope, "subset");
  });

  it("reads a list, and refuses one that names a view twice", () => {
    assert.deepEqual(parseSavedBacklogViews({ views: [saved] }), [saved]);
    assert.throws(() => parseSavedBacklogViews({ views: [saved, saved] }));
    assert.throws(() => parseSavedBacklogViews({}));
    assert.throws(() => parseSavedBacklogView({ ...saved, revision: 0 }));
  });
});

describe("saving a Backlog view", () => {
  const body = { name: "  Filler hours ", revision: 0, settings };

  it("trims the name and keeps ids in one case", () => {
    const asset = "ABCDEF00-0000-4000-8000-000000000001";
    const read = parseSaveBacklogView({
      ...body,
      settings: { ...settings, filters: { ...settings.filters, asset } },
    });
    assert.equal(read.name, "Filler hours");
    assert.equal(read.settings.filters.asset, asset.toLowerCase());
  });

  it("names the field it refuses, and never drops a bad filter", () => {
    const withSettings = (over: Record<string, unknown>) => ({
      ...body,
      settings: { ...settings, ...over },
    });
    const { assignee: _, ...threeFilters } = settings.filters;
    for (const [bad, field] of [
      [{ ...body, name: " " }, "name"],
      [{ ...body, name: "x".repeat(81) }, "name"],
      [{ ...body, name: "a\u0000b" }, "name"],
      [{ ...body, revision: -1 }, "revision"],
      [{ ...body, revision: 1.5 }, "revision"],
      [{ ...body, settings: null }, "settings"],
      [withSettings({ orders: [] }), "settings"],
      [withSettings({ measure: "cost" }), "measure"],
      [withSettings({ presentation: "pie" }), "presentation"],
      [withSettings({ filters: threeFilters }), "filters"],
      [
        withSettings({ filters: { ...settings.filters, crew: null } }),
        "filters",
      ],
      [
        withSettings({ filters: { ...settings.filters, asset: "x" } }),
        "filters",
      ],
      [
        withSettings({ filters: { ...settings.filters, priority: "5" } }),
        "filters",
      ],
      [withSettings({ sort: { field: "cost", direction: "asc" } }), "sort"],
      [withSettings({ sort: { field: "labour", direction: "up" } }), "sort"],
      [withSettings({ sort: null }), "sort"],
      [withSettings({ columns: ["labour", "labour"] }), "columns"],
      [withSettings({ columns: ["cost"] }), "columns"],
      [withSettings({ columns: "labour" }), "columns"],
    ] as const)
      assert.throws(
        () => parseSaveBacklogView(bad),
        (err) => err instanceof BacklogViewProblem && err.field === field,
        JSON.stringify(bad),
      );
  });
});

describe("sorting Backlog", () => {
  const sorted = (field: BacklogSort["field"], direction: "asc" | "desc") =>
    backlogReport([...orders].reverse(), {
      ...openingBacklogView,
      sort: { field, direction },
    }).orders.map((o) => o.id);

  it("starts in Planner's order: priority, then code", () => {
    const { orders: shown } = backlogReport(orders, openingBacklogView);
    assert.deepEqual(
      shown.map((o) => o.id),
      ["1", "2", "3", "4"],
    );
  });

  it("sorts both ways, equal rows staying in Planner's order", () => {
    assert.deepEqual(sorted("priority", "desc"), ["4", "3", "1", "2"]);
    assert.deepEqual(sorted("workOrder", "desc"), ["4", "3", "2", "1"]);
    assert.deepEqual(sorted("status", "desc"), ["2", "1", "3", "4"]);
  });

  it("puts a missing value last either way, never as zero", () => {
    assert.deepEqual(sorted("labour", "asc"), ["1", "3", "2", "4"]);
    assert.deepEqual(sorted("labour", "desc"), ["2", "1", "3", "4"]);
    assert.deepEqual(sorted("asset", "asc"), ["1", "4", "2", "3"]);
    assert.deepEqual(sorted("asset", "desc"), ["2", "1", "4", "3"]);
    assert.deepEqual(sorted("assignee", "desc"), ["4", "1", "2", "3"]);
    const nowhere = [order("5", 1, { locations: [] }), order("6", 2)];
    for (const direction of ["asc", "desc"] as const) {
      const sort = { field: "location", direction } as const;
      const shown = backlogReport(nowhere, { ...openingBacklogView, sort });
      assert.deepEqual(
        shown.orders.map((o) => o.id),
        ["6", "5"],
      );
    }
  });
});

describe("a view's columns", () => {
  it("shows the chosen columns in the chosen order, or all of them", () => {
    const [first] = orders;
    assert.ok(first);
    assert.deepEqual(
      backlogOrderCells(first, settings.columns).map((c) => [c.column, c.text]),
      [
        ["labour", "0.04 h set by a planner"],
        ["asset", "AST-0001 Filler F-1"],
      ],
    );
    assert.deepEqual(
      backlogOrderCells(first).map((c) => c.column),
      [...backlogColumns],
    );
  });
});

describe("both measures behind the bars and the table", () => {
  it("add up to the whole exactly, filtered or not, in every presentation", () => {
    const whole = openingBacklogView;
    for (const [view, count, hundredths] of [
      [whole, 4, 908],
      [filterBacklog(whole, "asset", FILLER), 2, 4],
      [filterBacklog(whole, "priority", "1"), 2, 904],
    ] as const)
      for (const as of backlogPresentations)
        for (const measure of ["count", "hours"] as const) {
          const shown = backlogReport(
            orders,
            measureBacklogBy(showBacklogAs(view, as), measure),
          );
          const expected = measure === "count" ? count : hundredths;
          const bars = shown.groups.reduce(
            (sum, group) => sum + backlogBarSize(group, measure),
            0,
          );
          assert.equal(backlogBarSize(shown, measure), expected);
          assert.equal(bars, expected);
          assert.equal(backlogBarSize(shown.evidence, measure), expected);
        }
  });
});
