import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type BacklogLimits,
  type BacklogOrder,
  type BacklogView,
  backlogChoices,
  backlogListHead,
  backlogMeasureTexts,
  backlogMissingText,
  backlogNoneMissingText,
  backlogOrderCells,
  backlogReport,
  backlogReportCopy,
  backlogSelectionDefinition,
  backlogTargetLines,
  backlogTargetText,
  clearBacklogFilters,
  filterBacklog,
  isBacklogClear,
  judgeBacklogSelection,
  measureBacklogBy,
  openBacklogGroup,
  openingBacklogView,
  type Priority,
  parseBacklog,
  showBacklogAs,
} from "../src/index.ts";

const packaging = { id: "loc-1", code: "LOC-0001", name: "Packaging" };
const line3 = { id: "loc-2", code: "LOC-0002", name: "Line 3" };
const line4 = { id: "loc-3", code: "LOC-0003", name: "Line 4" };
const filler = { id: "as-1", code: "AST-0001", name: "Filler F-1" };
const capper = { id: "as-2", code: "AST-0002", name: "Capper C-1" };
const dana = { id: "p-1", name: "Dana Reyes" };
const marco = { id: "p-2", name: "Marco Velez" };
const ines = { id: "p-3", name: "Ines Duarte" };

const order = (
  id: string,
  priority: Priority,
  over: Partial<BacklogOrder> = {},
): BacklogOrder => ({
  id,
  code: `WO-${id}`,
  title: `Work ${id}`,
  status: "approved",
  priority,
  scheduled_day: null,
  scheduled_shift_id: null,
  estimated_hours: 1.5,
  planned_headcount: 2,
  labour_hours_override: null,
  asset: filler,
  locations: [packaging, line3],
  assigned: [],
  ...over,
});

const orders = [
  order("1", 1, { assigned: [dana] }),
  order("2", 1, { assigned: [marco, dana, ines] }),
  order("3", 2, { asset: capper, locations: [packaging, line4] }),
  order("4", 3, {
    asset: null,
    locations: [packaging, line4],
    assigned: [marco],
  }),
];
const ids = (list: readonly BacklogOrder[]) => list.map((o) => o.id);
const report = (view: BacklogView) => backlogReport(orders, view);
const start = openingBacklogView;
const NONE: BacklogLimits = { count: null, hours: null };
const tied: BacklogLimits = { count: 2, hours: 6 };

describe("Backlog filters", () => {
  it("starts on the whole site", () => {
    const whole = report(start);
    assert.deepEqual(ids(whole.orders), ["1", "2", "3", "4"]);
    assert.equal(whole.scope, "site");
  });

  it("filters by asset, location, priority and assignee", () => {
    for (const [field, id, matches] of [
      ["asset", capper.id, ["3"]],
      ["location", line4.id, ["3", "4"]],
      ["location", packaging.id, ["1", "2", "3", "4"]],
      ["priority", "1", ["1", "2"]],
      ["assignee", marco.id, ["2", "4"]],
    ] as const)
      assert.deepEqual(
        ids(report(filterBacklog(start, field, id)).orders),
        matches,
        `${field} ${id}`,
      );
  });

  it("keeps only the orders every filter matches", () => {
    let view = filterBacklog(start, "asset", filler.id);
    view = filterBacklog(view, "location", line3.id);
    view = filterBacklog(view, "priority", "1");
    view = filterBacklog(view, "assignee", marco.id);
    assert.deepEqual(ids(report(view).orders), ["2"]);
    assert.deepEqual(
      ids(report(filterBacklog(view, "priority", "3")).orders),
      [],
    );
  });

  it("counts an order with several people once", () => {
    const shown = report(filterBacklog(start, "assignee", dana.id));
    assert.deepEqual(ids(shown.orders), ["1", "2"]);
  });

  it("restores every record on clear, with the presentation kept", () => {
    let view = showBacklogAs(start, "bars");
    view = filterBacklog(view, "asset", capper.id);
    view = openBacklogGroup(view, 2);
    const cleared = clearBacklogFilters(view);
    assert.deepEqual(ids(report(cleared).evidence.orders), ids(orders));
    assert.equal(report(cleared).scope, "site");
    assert.equal(cleared.presentation, "bars");
  });

  it("is part of the site under any filter, even one every order matches", () => {
    const shown = report(filterBacklog(start, "location", packaging.id));
    assert.equal(shown.orders.length, orders.length);
    assert.equal(shown.scope, "subset");
  });

  it("stays part of the site when every order leaves Backlog, until cleared", () => {
    for (const [field, id] of [
      ["asset", filler.id],
      ["location", line3.id],
      ["priority", "1"],
      ["assignee", dana.id],
    ] as const) {
      const view = filterBacklog(start, field, id);
      const emptied = backlogReport([], view);
      assert.equal(emptied.scope, "subset", field);
      assert.equal(isBacklogClear(emptied), false, field);
      const next = order("9", 1, { assigned: [dana] });
      const other = order("10", 2, { asset: capper, locations: [line4] });
      assert.deepEqual(
        ids(backlogReport([next, other], view).orders),
        ["9"],
        field,
      );

      const cleared = backlogReport([], clearBacklogFilters(view));
      assert.equal(cleared.scope, "site", field);
      assert.equal(isBacklogClear(cleared), true, field);
    }
  });

  it("is clear only when the whole site has no orders", () => {
    assert.equal(isBacklogClear(backlogReport([], start)), true);
    assert.equal(isBacklogClear(report(start)), false);
    assert.equal(
      isBacklogClear(report(filterBacklog(start, "priority", "4"))),
      false,
    );
  });
});

describe("Backlog filter choices", () => {
  const choices = (view = start) => backlogChoices(orders, view.filters);

  it("lists each asset, place, priority and person once", () => {
    const { asset, location, priority, assignee } = choices();
    assert.deepEqual(
      asset.map((c) => c.name),
      ["Capper C-1", "Filler F-1"],
    );
    assert.deepEqual(
      location.map((c) => [c.name, c.detail]),
      [
        ["Packaging", undefined],
        ["Line 3", "Packaging › Line 3"],
        ["Line 4", "Packaging › Line 4"],
      ],
    );
    assert.deepEqual(
      priority.map((c) => c.name),
      ["P1", "P2", "P3"],
    );
    assert.deepEqual(
      assignee.map((c) => c.name),
      ["Dana Reyes", "Ines Duarte", "Marco Velez"],
    );
  });

  it("still names a chosen filter whose orders have left Backlog", () => {
    const { asset } = choices(filterBacklog(start, "asset", "as-gone"));
    assert.deepEqual(asset.at(-1), {
      id: "as-gone",
      name: "Not in Backlog now",
    });
  });
});

describe("Backlog presentations", () => {
  it("shows one count as a headline, bars or a table", () => {
    const filtered = filterBacklog(start, "location", line4.id);
    for (const view of [start, filtered])
      for (const as of ["headline", "bars", "table"] as const) {
        const shown = report(showBacklogAs(view, as));
        assert.deepEqual(ids(shown.orders), ids(report(view).orders));
        assert.deepEqual(
          shown.groups.flatMap((group) => ids(group.orders)),
          ids(shown.orders),
        );
      }
  });

  it("keeps an empty priority, so the bars hold their places", () => {
    assert.deepEqual(
      report(start).groups.map((g) => [g.priority, g.orders.length]),
      [
        [1, 2],
        [2, 1],
        [3, 1],
        [4, 0],
      ],
    );
  });

  it("opens a bar's own records and leaves the count alone", () => {
    const view = openBacklogGroup(showBacklogAs(start, "bars"), 1);
    const shown = report(view);
    assert.deepEqual(ids(shown.evidence.orders), ["1", "2"]);
    assert.equal(shown.orders.length, orders.length);
    const closed = report(openBacklogGroup(view, null));
    assert.deepEqual(ids(closed.evidence.orders), ids(orders));
  });

  it("closes a bar that a refresh emptied, or another presentation replaced", () => {
    const view = openBacklogGroup(showBacklogAs(start, "bars"), 2);
    const left = orders.filter((o) => o.priority !== 2);
    assert.equal(backlogReport(left, view).open, null);
    assert.deepEqual(ids(backlogReport(left, view).evidence.orders), ids(left));
    assert.equal(report(showBacklogAs(view, "table")).open, null);
  });

  it("never judges a priority group against a site target", () => {
    const shown = report(openBacklogGroup(showBacklogAs(start, "bars"), 1));
    assert.equal(shown.scope, "site");
    assert.ok(shown.groups.every((group) => group.scope === "subset"));
    assert.equal(shown.evidence.scope, "subset");
    for (const limits of [NONE, tied])
      for (const part of [...shown.groups, shown.evidence])
        assert.equal(judgeBacklogSelection(part, limits), null);
    const whole = judgeBacklogSelection(shown, NONE);
    assert.ok(whole);
    assert.deepEqual(backlogTargetLines(whole).map(backlogTargetText), [
      "No target set",
      "No target set",
    ]);
    assert.equal(
      backlogReportCopy.targetSubset,
      "Targets apply to the whole site",
    );
  });

  it("judges the whole site alike in every presentation, the count first on a tie", () => {
    for (const as of ["headline", "bars", "table"] as const)
      for (const measure of ["count", "hours"] as const) {
        const view = measureBacklogBy(showBacklogAs(start, as), measure);
        assert.deepEqual(judgeBacklogSelection(report(view), tied), {
          count: { state: "off_target", limit: 2 },
          hours: { state: "off_target", limit: 6 },
          lead: "count",
        });
      }
  });

  it("gives filtered orders no judgement and no target in the definition", () => {
    const backlog = {
      state: "available",
      site_id: "site-1",
      as_of: "2026-12-21T15:00:00.000Z",
      definition: "Counts work orders.",
      orders,
      limits: tied,
    } as const;
    const every = filterBacklog(start, "location", packaging.id);
    assert.equal(judgeBacklogSelection(report(every), tied), null);
    assert.equal(
      backlogSelectionDefinition(backlog, report(every).scope),
      "Counts work orders.",
    );
    assert.equal(
      backlogSelectionDefinition(backlog, report(start).scope),
      "Counts work orders. Target: at most 2 work orders. Target: at most 6.0 labour hours.",
    );
  });

  it("labels each table value, with the full location path", () => {
    assert.deepEqual(
      backlogOrderCells(orders[1] as BacklogOrder).map((c) => [
        c.column,
        c.text,
      ]),
      [
        ["priority", "P1"],
        ["status", "Approved"],
        ["labour", "3 h"],
        ["asset", "AST-0001 Filler F-1"],
        ["location", "Packaging › Line 3"],
        ["assignee", "Marco Velez, Dana Reyes, Ines Duarte"],
      ],
    );
    assert.deepEqual(
      backlogOrderCells(order("5", 2, { asset: null }))
        .filter((c) => c.column === "asset" || c.column === "assignee")
        .map((c) => c.text),
      ["No asset", "No one assigned"],
    );
  });
});

describe("Backlog labour under filters", () => {
  const labour = [
    order("1", 1),
    order("2", 1, { planned_headcount: null }),
    order("3", 2, { asset: capper, labour_hours_override: 5 }),
    order("4", 2, { asset: capper, estimated_hours: null }),
  ];
  const read = (view: BacklogView) => backlogReport(labour, view);
  const act = (view: BacklogView) => {
    const { action } = backlogListHead(view, read(view));
    assert.ok(action);
    return action;
  };
  const atFiller = filterBacklog(start, "asset", filler.id);

  it("measures count, hours and missing estimates over the same matches", () => {
    for (const [view, count, hours] of [
      [start, "4 work orders", "Labour hours: 8.0 h"],
      [atFiller, "2 work orders", "Labour hours: 3.0 h"],
    ] as const) {
      const shown = read(view);
      assert.deepEqual(backlogMeasureTexts(shown, "count"), [count, hours]);
      assert.deepEqual(backlogMeasureTexts(shown, "hours"), [hours, count]);
    }
    assert.equal(
      backlogMissingText(read(atFiller).orders),
      "1 missing estimate",
    );
  });

  it("lists only the matches that miss an estimate, without moving the totals", () => {
    const { label, view } = act(atFiller);
    assert.equal(label, "Show missing estimates");
    const shown = read(view);
    assert.deepEqual(ids(shown.evidence.orders), ["2"]);
    assert.equal(shown.evidence.scope, "subset");
    assert.deepEqual(ids(shown.orders), ["1", "2"]);

    const other = filterBacklog(view, "asset", capper.id);
    assert.deepEqual(ids(read(other).evidence.orders), ["4"]);
    for (const as of ["headline", "bars", "table"] as const)
      assert.deepEqual(
        ids(read(showBacklogAs(view, as)).evidence.orders),
        ["2"],
        as,
      );
  });

  it("goes back to every match, and to the whole site on clear", () => {
    const missing = act(measureBacklogBy(atFiller, "hours")).view;
    const back = act(missing);
    assert.equal(back.label, "Show all work orders");
    assert.deepEqual(ids(read(back.view).evidence.orders), ["1", "2"]);

    const cleared = clearBacklogFilters(missing);
    assert.deepEqual(ids(read(cleared).evidence.orders), ids(labour));
    assert.equal(cleared.measure, "hours");
  });

  it("keeps the filter and the measure when every order leaves Backlog", () => {
    const missing = act(measureBacklogBy(atFiller, "hours")).view;
    for (const as of ["headline", "bars", "table"] as const) {
      const view = showBacklogAs(missing, as);
      const emptied = backlogReport([], view);
      assert.equal(isBacklogClear(emptied), false, as);
      for (const limits of [NONE, tied])
        assert.equal(judgeBacklogSelection(emptied, limits), null, as);
      assert.deepEqual(
        backlogMeasureTexts(emptied, view.measure),
        ["Labour hours: 0.0 h", "0 work orders"],
        as,
      );
      assert.equal(backlogMissingText(emptied.orders), "0 missing estimates");
      assert.deepEqual(ids(read(view).evidence.orders), ["2"], as);

      const cleared = clearBacklogFilters(view);
      const clear = backlogReport([], cleared);
      assert.equal(isBacklogClear(clear), true, as);
      const unset = judgeBacklogSelection(clear, NONE);
      assert.ok(unset);
      assert.deepEqual(
        backlogTargetLines(unset).map(backlogTargetText),
        ["No target set", "No target set"],
        as,
      );
      assert.deepEqual(
        judgeBacklogSelection(clear, tied),
        {
          count: { state: "on_target", limit: 2 },
          hours: { state: "on_target", limit: 6 },
          lead: null,
        },
        as,
      );
      assert.equal(cleared.measure, "hours", as);
      assert.equal(cleared.presentation, as);
      assert.deepEqual(ids(read(cleared).evidence.orders), ids(labour), as);
    }
  });

  it("opens one drill at a time", () => {
    const missing = act(showBacklogAs(start, "bars")).view;
    const bar = openBacklogGroup(missing, 1);
    assert.deepEqual(ids(read(bar).evidence.orders), ["1", "2"]);
    assert.equal(act(bar).label, "Show all priorities");
    assert.deepEqual(ids(read(act(bar).view).evidence.orders), ids(labour));
  });

  it("claims only the matches have estimates while filtered", () => {
    assert.equal(
      backlogNoneMissingText("site"),
      "Every work order has an estimate",
    );
    assert.equal(
      backlogNoneMissingText("subset"),
      "Every matching work order has an estimate",
    );
  });
});

describe("reading who is assigned", () => {
  const answer = (assigned: unknown) => ({
    state: "available",
    site_id: "site-1",
    as_of: "2026-12-21T15:00:00.000Z",
    definition: "Counts work orders.",
    orders: [{ ...order("1", 1), assigned }],
    limits: { count: null, hours: null },
  });

  it("keeps each person", () => {
    assert.deepEqual(parseBacklog(answer([dana, marco])).orders[0]?.assigned, [
      dana,
      marco,
    ]);
  });

  it("refuses missing people or the same person twice", () => {
    for (const assigned of [undefined, null, [{ id: "p-1" }], [dana, dana]])
      assert.throws(() => parseBacklog(answer(assigned)));
  });
});
