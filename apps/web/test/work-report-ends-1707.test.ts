import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { addDays, type BacklogFilters, type WorkOrder } from "@hum/session";
import {
  type WorkBucketSize,
  workBucketDays,
} from "@hum/session/work-movement";
import {
  type DatedWorkReport,
  dayCount,
  workBarSize,
} from "@hum/session/work-report";
import { workChart } from "@hum/session/work-report-chart";
import { keptChoices } from "../src/activity-return.ts";
import { chartAtEnds, endFigures } from "../src/reports/work/work-ends.ts";
import { workNowQueue } from "../src/reports/work/work-now.ts";
import { workPlot } from "../src/reports/work/work-plot.ts";
import { chartEndTip } from "../src/ui/chart-end-tip.ts";
import { filtersBeyondTab, tabFilters } from "../src/work-orders/queue-tabs.ts";
import {
  type CarriedRecord,
  carriedIn,
  carriedText,
  clearedQueue,
  initialQueue,
  locationsHolding,
  type QueueFilters,
  queueNarrowed,
  queueOf,
  withStatuses,
} from "../src/work-orders-model.ts";

/** A figure as wide as its digits. */
const wide = (text: string) => text.length * 9;

type CarriedField = CarriedRecord["field"];
const TODAY = "2026-12-29";
const AT = {
  as_of: "2026-12-29T13:02:00.000Z",
  time_zone: "America/Chicago",
};
/** Unfinished at the end of a day: a figure that names its day. */
const after = (day: string) => Number(day.slice(8)) + 10;

function report(from: string, to: string): DatedWorkReport {
  const cut = (a: string, b: string, size: WorkBucketSize) =>
    workBucketDays(a, b, size).map((days) => ({
      ...days,
      version: "v",
      counted_at: AT.as_of,
      running: days.to === TODAY,
      new: 1,
      returned: 0,
      finished: 1,
      cancelled: 0,
      closing: after(days.to),
      may_be_short: [],
      records: "whole" as const,
    }));
  const size = workBarSize(dayCount({ from, to }));
  const opening = after(addDays(from, -1));
  return {
    from,
    to,
    ended: to < TODAY,
    figures: {
      state: "known",
      why: null,
      recorded_from: null,
      opening,
      closing: after(to),
      new: 1,
      returned: 0,
      finished: 1,
      cancelled: 0,
      jobs: { moved: 1, finished: 1, unplaced: 0 },
    },
    series: {
      version: "v",
      opening,
      sizes: [{ size, buckets: cut(from, to, size) }],
      quiet: {
        opening: after(addDays(from, -8)),
        before: cut(addDays(from, -7), addDays(from, -1), "day"),
        after: to < TODAY ? cut(addDays(to, 1), addDays(to, 7), "day") : [],
      },
    },
  };
}
const inDays = report("2026-11-30", TODAY);
const chart = workChart(AT, inDays);
const lit = (at: ReturnType<typeof chartAtEnds>, of = chart) =>
  of.bars.filter(
    ({ from, to }) => from >= at.bars.from - 1e-9 && to <= at.bars.to + 1e-9,
  ).length;

describe("The chart while an end moves (#1707, board D1)", () => {
  it("is the chart Hum sent when no end has moved", () => {
    for (const each of [
      inDays,
      report("2026-11-30", "2026-12-13"),
      report("2026-10-14", TODAY),
      report("2026-01-01", TODAY),
    ]) {
      const rest = workChart(AT, each);
      const at = chartAtEnds(rest, each, each, TODAY);
      assert.deepEqual(at.line, rest.line);
      assert.deepEqual(at.before, rest.before);
      assert.deepEqual(at.after, rest.after);
      assert.equal(lit(at, rest), rest.bars.filter((bar) => !bar.quiet).length);
      assert.equal(at.opening, each.figures.opening);
      assert.equal(at.closing, each.figures.closing);
    }
  });

  it("turns everything before the start quiet, and takes its figure along", () => {
    const at = chartAtEnds(
      chart,
      inDays,
      { from: "2026-12-07", to: TODAY },
      TODAY,
    );
    assert.equal(at.start, chart.axis.startOf("2026-12-07"));
    assert.equal(at.line[0]?.at, at.start);
    assert.equal(at.before.at(-1)?.at, at.start);
    assert.equal(lit(at), 23);
    assert.equal(at.opening, after("2026-12-06"));
  });

  it("does the same for the end, and colours days pulled in", () => {
    const at = chartAtEnds(
      chart,
      inDays,
      { from: "2026-11-23", to: "2026-12-13" },
      TODAY,
    );
    assert.equal(at.before.length, 0);
    assert.equal(at.after[0]?.at, chart.axis.endOf("2026-12-13"));
    assert.equal(lit(at), 21);
    assert.equal(at.closing, after("2026-12-13"));
  });

  it("leaves the figure out on a day Hum sent none for", () => {
    const weeks = report("2026-10-14", TODAY);
    const at = (from: string) =>
      chartAtEnds(workChart(AT, weeks), weeks, { from, to: TODAY }, TODAY);
    // Bars are weeks from Monday, so a Wednesday has no figure of its own.
    assert.equal(at("2026-11-04").opening, null);
    assert.equal(at("2026-11-02").opening, after("2026-11-01"));
    // The line still turns at the end, on its own straight mark.
    assert.ok(at("2026-11-04").line[0]?.value);
  });
});

describe("The figures at the ends (#1707)", () => {
  const plot = workPlot(chart, 848);
  const placed = (from: string, to: string) =>
    endFigures(
      plot,
      chartAtEnds(chart, inDays, { from, to }, TODAY),
      String,
      wide,
    );

  it("shows both when they have room", () => {
    const { start, end } = placed("2026-11-30", TODAY);
    assert.equal(start?.text, "39");
    assert.equal(end?.text, "39");
  });

  it("hides a figure that would sit under a grip or cross the other line", () => {
    const { start, end } = placed(TODAY, TODAY);
    assert.equal(end, null);
    assert.equal(start, null);
  });

  it("hides a figure squeezed between two lines", () => {
    // Today chosen alone early in the morning: the ends are 25px apart.
    const today = report(TODAY, TODAY);
    const alone = workChart(AT, today);
    const narrow = workPlot(alone, 848);
    const at = chartAtEnds(alone, today, today, TODAY);
    assert.ok(narrow.x(at.end) - narrow.x(at.start) < 30);
    assert.deepEqual(endFigures(narrow, at, String, wide), {
      start: null,
      end: null,
    });
  });

  it("moves the older figure below when the two would touch", () => {
    // Two weeks across a year are too close for both on one side.
    const year = report("2026-01-01", TODAY);
    const months = workChart(AT, year);
    const at = chartAtEnds(
      months,
      year,
      { from: "2026-12-01", to: TODAY },
      TODAY,
    );
    assert.ok(at.opening !== null && at.closing !== null);
    const plot = workPlot(months, 600);
    const { start, end } = endFigures(plot, at, String, wide);
    assert.ok(start && end);
    assert.equal(end.top, plot.y(at.closing) - 27);
    assert.equal(start.top, plot.y(at.opening) + 5);
  });
});

describe("The words beside a dragged end (#1707, board D1)", () => {
  const place = (side: "start" | "end", start: number, end: number) => {
    const { left, top } = chartEndTip({
      side,
      start,
      end,
      width: 848,
      words: 151,
    });
    return { left, right: left + 151, top };
  };

  it("sits over the chosen days, near its line", () => {
    assert.equal(place("start", 376, 804).left, 386);
    assert.equal(place("end", 246, 791).right, 781);
  });

  it("goes left of the start's grip at today, with both grips showing", () => {
    // D1: the line at 786, the words from 598 to about 749.
    const { right, top } = place("start", 786, 791);
    assert.equal(right, 750);
    assert.equal(top, 1);
  });

  it("never covers either grip, wherever the ends are", () => {
    for (let start = 116; start <= 804; start += 4)
      for (let end = start; end <= 804; end += 4)
        for (const side of ["start", "end"] as const) {
          const { left, right, top } = place(side, start, end);
          assert.ok(left >= 0 && right <= 848);
          if (top >= 28) continue;
          assert.ok(right <= start - 20 || left >= start, `${side} ${start}`);
          assert.ok(right <= end || left >= end + 20, `${side} ${end}`);
        }
  });

  it("drops under the grips when there is no room beside them", () => {
    const { left, top } = chartEndTip({
      side: "start",
      start: 100,
      end: 140,
      width: 240,
      words: 151,
    });
    assert.ok(left >= 0 && left + 151 <= 240);
    assert.ok(top >= 28);
  });
});

describe("What Right now opens (#1707)", () => {
  const NOW = new Date(AT.as_of);
  const order = (id: string, over: Partial<WorkOrder> = {}) =>
    ({
      id,
      code: id,
      title: id,
      status: "scheduled",
      priority: 3,
      asset_id: "pump",
      location_id: "bay",
      finish_by: "2026-12-28T12:00:00.000Z",
      lead_id: null,
      assignee_ids: [],
      crew_id: null,
      readiness: [],
      ...over,
    }) as unknown as WorkOrder;
  const none = { asset: null, location: null, priority: null, assignee: null };
  const places = new Map([
    ["plant", { parent_id: null }],
    ["hall", { parent_id: "plant" }],
    ["bay", { parent_id: "hall" }],
    ["yard", { parent_id: "plant" }],
  ]);
  const CHOICES = {
    asset: [
      { id: "pump", code: "WD-1", name: "Pump" },
      { id: "press", code: "WD-2", name: "Pump" },
    ],
    // Two halls read the same, so each says where it is.
    location: [
      { id: "hall", name: "Hall", detail: "Plant › Hall" },
      { id: "annex", name: "Hall", detail: "Annex › Hall" },
      { id: "plant", name: "Plant" },
    ],
    assignee: [{ id: "lee", name: "Lee" }],
  };
  const opened = (
    orders: WorkOrder[],
    what: Parameters<typeof workNowQueue>[0],
    filters: Partial<BacklogFilters>,
  ) => {
    const { priorities, ...queue } = workNowQueue(
      what,
      { ...none, ...filters },
      CHOICES,
    );
    return queueOf(
      orders,
      "open",
      carriedText(queue.carried),
      priorities as (1 | 2 | 3 | 4)[],
      { ...initialQueue, ...queue, statuses: [...queue.statuses] },
      undefined,
      { personId: "me", crews: [{ id: "crew", member_ids: ["lee"] }] },
      {
        now: NOW,
        locationsOf: (w) => locationsHolding(w.location_id, places),
      },
    )
      .rows.map(({ id }) => id)
      .toSorted();
  };

  it("lists exactly the one late job of the filtered asset", () => {
    const orders = [
      order("late"),
      order("other-asset", { asset_id: "press" }),
      order("tomorrow", { finish_by: "2026-12-30T12:00:00.000Z" }),
    ];
    assert.deepEqual(opened(orders, "overdue", { asset: "pump" }), ["late"]);
    assert.deepEqual(opened(orders, "unfinished", { asset: "pump" }), [
      "late",
      "tomorrow",
    ]);
  });

  it("counts late as Hum does: not a request, not work that is complete", () => {
    const orders = [
      order("held", { status: "on_hold" }),
      order("asked", { status: "requested" }),
      order("done", { status: "complete" }),
      order("shut", { status: "closed" }),
    ];
    assert.deepEqual(opened(orders, "overdue", {}), ["held"]);
    assert.deepEqual(opened(orders, "awaiting_sign_off", {}), ["done"]);
  });

  it("carries location, priority and person", () => {
    const orders = [
      order("bay"),
      order("yard", { location_id: "yard" }),
      order("crew", { crew_id: "crew", location_id: "yard", priority: 1 }),
      order("lead", { lead_id: "lee", location_id: "yard" }),
    ];
    assert.deepEqual(opened(orders, "unfinished", { location: "hall" }), [
      "bay",
    ]);
    assert.equal(opened(orders, "unfinished", { location: "plant" }).length, 4);
    assert.deepEqual(opened(orders, "unfinished", { priority: "1" }), ["crew"]);
    assert.deepEqual(opened(orders, "unfinished", { assignee: "lee" }), [
      "crew",
      "lead",
    ]);
  });

  it("names each carried record in the search box, and drops one alone", () => {
    const { carried, late, statuses } = workNowQueue(
      "overdue",
      { asset: "pump", location: "hall", assignee: "lee", priority: "2" },
      CHOICES,
    );
    assert.equal(
      carriedText(carried),
      "Asset: WD-1 Pump · Location: Plant › Hall · Assigned to: Lee",
    );
    const kept = (query: string) => {
      const { records, words } = carriedIn(query, carried);
      return [records.map(({ field }) => field), words];
    };
    assert.deepEqual(
      kept("Asset: WD-1 Pump · Location: Plant › Hall · Assigned to: Lee"),
      [["asset", "location", "assignee"], ""],
    );
    assert.deepEqual(kept("Location: Plant › Hall · Assigned to: Lee"), [
      ["location", "assignee"],
      "",
    ]);
    assert.deepEqual(kept("Asset: WD-1 Pump · Assigned to: Lee · seal"), [
      ["asset", "assignee"],
      "seal",
    ]);
    assert.deepEqual(kept("Asset: WD-1 Pump · "), [["asset"], ""]);
    // Part of a name is only words to search for, and an empty box is nothing.
    assert.deepEqual(kept("Asset: WD-1 Pum"), [[], "Asset: WD-1 Pum"]);
    assert.deepEqual(kept(""), [[], ""]);
    const filters = {
      ...initialQueue,
      late,
      statuses: [...statuses],
      carried,
    };
    assert.deepEqual(withStatuses(filters, []), {
      ...initialQueue,
      late: false,
      statuses: [],
      carried,
    });
  });

  it("clears Late alone, then the asset alone", () => {
    const orders = [
      order("late"),
      order("other-asset", { asset_id: "press" }),
      // The same name and code in its title: words would find it too.
      order("twin", { asset_id: "press", title: "WD-1 Pump" }),
      order("tomorrow", { finish_by: "2026-12-30T12:00:00.000Z" }),
    ];
    const queue = workNowQueue("overdue", { ...none, asset: "pump" }, CHOICES);
    const list = (query: string, filters: QueueFilters) => {
      const { rows, byStatus } = queueOf(
        orders,
        "open",
        query,
        [],
        filters,
        undefined,
        undefined,
        { now: NOW, locationsOf: () => [] },
      );
      return {
        ids: rows.map(({ id }) => id).toSorted(),
        scheduled: byStatus.get("scheduled"),
      };
    };
    const filters: QueueFilters = {
      ...initialQueue,
      ...queue,
      statuses: [...queue.statuses],
    };
    const box = carriedText(queue.carried);
    // The Status menu counts what picking a status would show.
    assert.deepEqual(list(box, filters), { ids: ["late"], scheduled: 2 });
    assert.deepEqual(list(box, withStatuses(filters, [])).ids, [
      "late",
      "tomorrow",
    ]);
    assert.equal(list("", withStatuses(filters, [])).ids.length, 4);
    assert.deepEqual(list("", filters).ids, ["late", "other-asset", "twin"]);
  });

  it("shows a record Hum can't name as something to take out", () => {
    const { carried } = workNowQueue(
      "unfinished",
      { ...none, assignee: "gone" },
      { ...CHOICES, assignee: [] },
    );
    assert.notEqual(carriedText(carried), "");
    assert.equal(carriedIn(carriedText(carried), carried).records.length, 1);
  });

  /** A report with these names, and one job on each record and none on the rest. */
  const carriedCase = (names: Partial<Record<CarriedField, string>>) => {
    const fields = Object.keys(names) as CarriedField[];
    const choice = (field: CarriedField) =>
      names[field] === undefined ? [] : [{ id: field, name: names[field] }];
    const { carried } = workNowQueue(
      "unfinished",
      { ...none, ...Object.fromEntries(fields.map((f) => [f, f])) },
      {
        asset: choice("asset"),
        location: choice("location"),
        assignee: choice("assignee"),
      },
    );
    const on = {
      asset: { asset_id: "asset" },
      location: { location_id: "location" },
      assignee: { lead_id: "assignee" },
    };
    const off = { asset_id: "x", location_id: "x", lead_id: "x" };
    const orders = [
      ...fields.map((field) =>
        order(`only-${field}`, { ...off, ...on[field] }),
      ),
      ...fields.map((field) =>
        order(`all-but-${field}`, {
          ...off,
          ...Object.assign({}, ...fields.map((f) => f !== field && on[f])),
        }),
      ),
      order("all", {
        ...off,
        ...Object.assign({}, ...fields.map((f) => on[f])),
      }),
      order("none", off),
    ];
    const list = (query: string, records: readonly CarriedRecord[]) =>
      queueOf(
        orders,
        "open",
        query,
        [],
        { ...initialQueue, carried: records },
        undefined,
        { personId: "me", crews: [] },
        { now: NOW, locationsOf: (w) => [w.location_id] },
      )
        .rows.map(({ id }) => id)
        .toSorted();
    return { carried, orders, on, list };
  };
  /** Takes each record out of the box in turn, whichever order they came in. */
  const takesOutEach = (names: Partial<Record<CarriedField, string>>) => {
    const { carried, orders, on, list } = carriedCase(names);
    for (const records of [carried, carried.toReversed()]) {
      const box = carriedText(records);
      assert.deepEqual(
        carriedIn(box, records).records.map(({ field }) => field),
        records.map(({ field }) => field),
        box,
      );
      for (const out of records) {
        const left = records.filter((record) => record !== out);
        const query = left.map((record) => carriedText([record])).join(" · ");
        const kept = left.map(({ field }) => field);
        assert.deepEqual(
          carriedIn(query, records),
          { records: left, words: "" },
          `${box} without ${out.field}`,
        );
        assert.deepEqual(
          list(query, records),
          orders
            .filter((w) =>
              kept.every((field) =>
                Object.entries(on[field]).every(
                  ([key, id]) => w[key as keyof WorkOrder] === id,
                ),
              ),
            )
            .map(({ id }) => id)
            .toSorted(),
          `${box} without ${out.field}`,
        );
      }
    }
  };

  it("keeps the right one of an asset and a location with one name", () => {
    takesOutEach({ asset: "Line 3", location: "Line 3" });
  });

  it("keeps the right ones when a person has that name too", () => {
    takesOutEach({ asset: "Line 3", assignee: "Line 3" });
    takesOutEach({ asset: "Line 3", location: "Line 3", assignee: "Line 3" });
  });

  it("keeps the right one when a name holds a dot or another record's part", () => {
    takesOutEach({ asset: "Pump · North", location: "Hall · 2" });
    takesOutEach({ asset: "Pump · Hall", location: "Hall" });
    takesOutEach({ asset: "Hall", location: "Pump · Hall · East" });
    takesOutEach({ asset: "Pump · Location: Hall", location: "Hall" });
    takesOutEach({ asset: "Pump", location: "Asset: Pump · Asset: Pump" });
    takesOutEach({
      asset: "Lee",
      location: "Bay · Asset: Lee · Assigned to: Lee",
      assignee: "Lee",
    });
  });

  it("keeps the asset and the person around a location that spans both", () => {
    const { carried } = carriedCase({
      asset: "Pump · Location: Hall",
      location: "Hall · Assigned to: Dana",
      assignee: "Dana",
    });
    const kept = carried.filter(({ field }) => field !== "location");
    assert.deepEqual(carriedIn(carriedText(kept), carried), {
      records: kept,
      words: "",
    });
  });

  it("finds exactly the parts left, for every subset in every order", () => {
    const fields = ["asset", "location", "assignee"] as const;
    const orders = <T>(items: readonly T[]): T[][] =>
      items.length < 2
        ? [[...items]]
        : items.flatMap((item, at) =>
            orders(items.filter((_, n) => n !== at)).map((rest) => [
              item,
              ...rest,
            ]),
          );
    const label = {
      asset: "Asset",
      location: "Location",
      assignee: "Assigned to",
    };
    // The middle one's label spans the boundary between the other two.
    const spanning = orders(fields).map(([a, b, c]) => {
      assert.ok(a && b && c);
      return {
        [a]: `Pump · ${label[b]}: Hall`,
        [b]: `Hall · ${label[c]}: Dana`,
        [c]: "Dana",
      };
    });
    const cases: Partial<Record<CarriedField, string>>[] = [
      ...spanning,
      { asset: "Location: Hall", location: "Hall", assignee: "Asset: Pump" },
      {
        asset: "Bay · Location: Hall · Assigned to: Dana",
        location: "Hall",
        assignee: "Dana",
      },
      { asset: "· Pump", location: "Hall ·", assignee: "·Dana·" },
      { asset: "Pump·", location: "·Hall", assignee: "Da ·na" },
      { asset: "·", location: "·", assignee: "·" },
      { asset: "· ·", location: "·· ·", assignee: "· · ·" },
      {
        asset: "Big   Pump",
        location: "Hall\u00a0·\u00a0East",
        assignee: " D ",
      },
      { asset: "Hall\u00a0", location: "\u00a0Hall  · East", assignee: "Hall" },
      { asset: "Pump", location: "Hall", assignee: "Dana" },
      { asset: "Line 3", location: "Line 3", assignee: "Line 3" },
    ];
    let checked = 0;
    for (const names of cases) {
      const { carried } = carriedCase(names);
      assert.equal(carried.length, 3);
      for (const known of orders(carried))
        for (const shown of orders(carried))
          for (let size = 0; size <= 3; size += 1) {
            const kept = shown.slice(0, size);
            const box = carriedText(kept);
            const { records, words } = carriedIn(box, known);
            assert.deepEqual(
              [records.map(({ id }) => id).toSorted(), words],
              [kept.map(({ id }) => id).toSorted(), ""],
              box,
            );
            checked += 1;
          }
    }
    assert.equal(checked, cases.length * 6 * 6 * 4);
  });

  it("shows a name as it was, whatever dots it holds", () => {
    const { carried } = carriedCase({ asset: "Pump 4", location: "Hall-2, B" });
    assert.equal(carriedText(carried), "Asset: Pump 4 · Location: Hall-2, B");
    const dotted = carriedText(carriedCase({ asset: "Pump · North" }).carried);
    assert.notEqual(dotted, "Asset: Pump · North");
    assert.equal(dotted.replaceAll("\u00a0", " "), "Asset: Pump · North");
  });

  it("still knows a part beside a dot a person left behind", () => {
    const { carried } = carriedCase({ asset: "Pump", assignee: "Dana" });
    for (const box of [
      "Asset: Pump · · Assigned to: Dana",
      "Asset: Pump ·  · Assigned to: Dana ·",
      " · Asset: Pump · Assigned to: Dana · ",
    ])
      assert.deepEqual(carriedIn(box, carried), {
        records: carried,
        words: "",
      });
  });

  it("searches for what is left of a half-deleted part", () => {
    const { carried } = carriedCase({
      asset: "Pump · North",
      assignee: "Dana",
    });
    const box = carriedText(carried).replace("Asset: ", "");
    const left = carriedIn(box, carried);
    assert.deepEqual(left, {
      records: carried.filter(({ field }) => field === "assignee"),
      words: "Pump · North",
    });
    const alone = carriedText(carried.slice(0, 1)).replace("Asset: ", "");
    const jobs = [order("titled", { title: "Oil Pump · North" }), order("no")];
    assert.deepEqual(
      queueOf(jobs, "open", alone, [], { ...initialQueue, carried }).rows.map(
        ({ id }) => id,
      ),
      ["titled"],
    );
  });

  describe("a person's own no-break spaces", () => {
    const PLAIN = "Replace seal \u00b7 North line";
    const NO_BREAK = "Replace seal\u00a0\u00b7\u00a0North line";
    const titled = [
      order("plain", { title: PLAIN }),
      order("no-break", { title: NO_BREAK }),
    ];
    const { carried } = carriedCase({ asset: "Pump \u00b7 North" });
    const found = (query: string, filters: QueueFilters) =>
      queueOf(titled, "open", query, [], filters).rows.map(({ id }) => id);

    it("find their own title, with nothing carried or after Clear filters", () => {
      const cleared = clearedQueue({ ...initialQueue, carried }).filters;
      for (const filters of [initialQueue, cleared]) {
        assert.deepEqual(found(NO_BREAK, filters), ["no-break"]);
        assert.deepEqual(found(PLAIN, filters), ["plain"]);
      }
    });

    it("come back character for character with nothing carried", () => {
      for (const query of [
        NO_BREAK,
        PLAIN,
        "",
        "  ",
        "\u00a0",
        " \u00b7 ",
        "\u00a0\u00b7\u00a0",
        "  Pump  \u00b7  seal  ",
        "\u00a0Pump \u00b7\u00a0seal \u00b7",
        "\u00b7 Pump\u00a0\u00b7 \u00b7 seal\u00a0",
        carriedText(carried),
      ])
        assert.deepEqual(carriedIn(query, []), { records: [], words: query });
    });

    it("stay beside a carried record, and once its part is deleted", () => {
      // Every job is on the record, so only the words tell the two apart.
      const [record] = carried;
      assert.ok(record);
      const jobs = titled.map((job) => ({ ...job, asset_id: record.id }));
      const part = carriedText(carried);
      for (const [text, id] of [
        [NO_BREAK, "no-break"],
        [PLAIN, "plain"],
        ["seal\u00a0\u00b7\u00a0North", "no-break"],
      ] as const)
        for (const [query, records] of [
          [`${part} \u00b7 ${text}`, carried],
          [`${text} \u00b7 ${part}`, carried],
          [`${text} \u00b7 `, []],
          [text, []],
        ] as const) {
          const read = carriedIn(query, carried);
          assert.deepEqual(read.records, records, query);
          if (records.length > 0) assert.equal(read.words, text);
          const { rows } = queueOf(
            jobs,
            "open",
            records.length > 0 ? query : text,
            [],
            { ...initialQueue, carried },
          );
          assert.deepEqual(
            rows.map((row) => row.id),
            [id],
            query,
          );
        }
      // Its spacing too, and a piece of a part that is still whole in the box.
      for (const text of ["a  \u00b7  b", "Pump\u00a0\u00b7\u00a0North"])
        assert.equal(carriedIn(`${part} \u00b7 ${text}`, carried).words, text);
    });
  });

  it("brings no carried record back after Clear filters", () => {
    const { carried, orders, list } = carriedCase({
      asset: "Pump · Location: Hall",
      location: "Hall · Assigned to: Dana",
      assignee: "Dana",
    });
    const { filters, query, chosen } = clearedQueue({
      ...initialQueue,
      carried,
    });
    assert.deepEqual([filters.carried ?? [], query, chosen], [[], "", []]);
    // What the page saves, and a Back or Forward's fresh mount starts from.
    const choices = { filters, query, chosen };
    const restored = keptChoices(
      { siteId: "d02", replays: 1, choices },
      "d02",
      2,
    );
    assert.ok(restored);
    assert.deepEqual(restored.filters.carried ?? [], []);
    for (const record of carried) {
      const typed = carriedText([record]);
      const { records, words } = carriedIn(typed, filters.carried ?? []);
      assert.deepEqual(records, []);
      assert.equal(words, typed);
      assert.equal(queueNarrowed(filters, [], typed), false);
      assert.deepEqual(list(typed, filters.carried ?? []), []);
    }
    assert.equal(list("", filters.carried ?? []).length, orders.length);
  });

  it("keeps the right ones when no name clashes", () => {
    takesOutEach({ asset: "Pump", location: "Hall", assignee: "Lee" });
    takesOutEach({ asset: "  Wide   pump ", location: "Hall" });
  });

  it("only searches for a bare name typed by hand", () => {
    for (const field of ["asset", "location", "assignee"] as const) {
      const { carried, list } = carriedCase({ [field]: "Line 3" });
      assert.deepEqual(carriedIn("Line 3", carried), {
        records: [],
        words: "Line 3",
      });
      assert.deepEqual(list("Line 3", carried), []);
    }
  });

  it("offers Clear filters while a carried record narrows the list", () => {
    for (const field of ["asset", "location", "assignee"] as const) {
      const { carried, list } = carriedCase({ [field]: "Line 3" });
      const filters = withStatuses({ ...initialQueue, carried }, []);
      const box = carriedText(carried);
      assert.equal(list(box, carried).length, 2);
      assert.equal(queueNarrowed(filters, [], box), true, field);
      // Taken out of the box it narrows nothing, and a plain search never did.
      assert.equal(queueNarrowed(filters, [], ""), false);
      assert.equal(queueNarrowed(filters, [], "seal"), false);
      const cleared = clearedQueue(filters);
      assert.equal(queueNarrowed(cleared.filters, [], cleared.query), false);
      assert.equal(
        list(cleared.query, cleared.filters.carried ?? []).length,
        4,
      );
    }
  });

  it("says the list is narrowed, and another tab ends Late", () => {
    const late = { ...initialQueue, late: true };
    assert.equal(filtersBeyondTab("open", late, []), true);
    assert.equal(filtersBeyondTab("open", tabFilters("open", late), []), false);
  });
});
