import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type Backlog,
  type BacklogLimits,
  type BacklogOrder,
  type BacklogView,
  backlogPinCard,
  backlogPresentations,
  backlogTargetLines,
  backlogTargetText,
  backlogViewSettings,
  filterBacklog,
  type HomePin,
  judgeBacklogSelection,
  measureBacklogBy,
  openingBacklogView,
  openSavedBacklogView,
  type Priority,
  parseAddHomePin,
  parseHomePin,
  parseHomePins,
  type RemovedHomePin,
  showBacklogAs,
} from "../src/index.ts";

const PIN = "30000000-0000-4000-8000-000000000001";
const VIEW = "20000000-0000-4000-8000-000000000001";
const FILLER = "10000000-0000-4000-8000-000000000001";

const order = (id: string, priority: Priority): BacklogOrder => ({
  id,
  code: `WO-${id}`,
  title: `Work ${id}`,
  status: "approved",
  priority,
  scheduled_day: null,
  scheduled_shift_id: null,
  estimated_hours: null,
  planned_headcount: null,
  labour_hours_override: 3,
  asset: { id: FILLER, code: "AST-0001", name: "Filler F-1" },
  locations: [{ id: "loc-1", code: "LOC-0001", name: "Line 3" }],
  assigned: [],
});
const orders = [order("1", 1), order("2", 1), order("3", 2), order("4", 3)];
const NONE: BacklogLimits = { count: null, hours: null };
const backlog = (
  limits: BacklogLimits,
  held: BacklogOrder[] = orders,
): Backlog => ({
  state: "available",
  site_id: "site-1",
  as_of: "2026-12-22T15:00:00.000Z",
  definition: "Counts work orders.",
  orders: held,
  limits,
});

const pinOf = (view: BacklogView = openingBacklogView) =>
  ({
    id: PIN,
    kind: "backlog",
    view_id: VIEW,
    link: "linked",
    state: "available",
    name: "Shift start",
    settings: backlogViewSettings(view),
  }) satisfies HomePin;
const removed: RemovedHomePin = {
  id: PIN,
  kind: "backlog",
  view_id: VIEW,
  link: "linked",
  state: "source_removed",
};

function shown(view: BacklogView, read: Backlog) {
  const card = backlogPinCard(pinOf(view), read);
  assert.ok(card.state === "shown");
  return card;
}
const targets = (view: BacklogView, limits: BacklogLimits) =>
  shown(view, backlog(limits)).targets.map((line) => [
    line.measure,
    backlogTargetText(line),
  ]);

describe("a Backlog pin on Home", () => {
  it("shows the numbers, targets and records Reports shows for the same view", () => {
    const limits = { count: 2, hours: 5 };
    for (const as of backlogPresentations)
      for (const measure of ["count", "hours"] as const) {
        const view = measureBacklogBy(
          showBacklogAs(openingBacklogView, as),
          measure,
        );
        const card = shown(view, backlog(limits));
        const whole = judgeBacklogSelection(card.report, limits);
        assert.ok(whole);
        assert.deepEqual(card.targets, backlogTargetLines(whole));
        assert.equal(card.targetNote, null);
        assert.equal(card.report.evidence.orders.length, 4);
        assert.deepEqual(
          card.measures,
          measure === "count"
            ? ["4 work orders", "Labour hours: 12.0 h"]
            : ["Labour hours: 12.0 h", "4 work orders"],
        );
        assert.deepEqual(card.view, view);
      }
  });

  it("leads with the largest proportional overrun, the count on a tie", () => {
    assert.deepEqual(targets(openingBacklogView, { count: 2, hours: 5 }), [
      ["hours", "target at most 5.0 h · Over target"],
      ["count", "target at most 2 · Over target"],
    ]);
    const byHours = measureBacklogBy(openingBacklogView, "hours");
    assert.deepEqual(targets(byHours, { count: 2, hours: 6 }), [
      ["count", "target at most 2 · Over target"],
      ["hours", "target at most 6.0 h · Over target"],
    ]);
  });

  it("says No target set for the whole site without limits", () => {
    assert.deepEqual(targets(openingBacklogView, NONE), [
      ["count", "No target set"],
      ["hours", "No target set"],
    ]);
  });

  it("never judges a filtered pin, whatever the limits and even with Backlog empty", () => {
    for (const [field, id] of [
      ["priority", "1"],
      ["asset", FILLER],
    ] as const)
      for (const limits of [NONE, { count: 1, hours: 1 }])
        for (const held of [orders, []]) {
          const view = filterBacklog(openingBacklogView, field, id);
          const card = shown(view, backlog(limits, held));
          assert.deepEqual(card.targets, []);
          assert.equal(card.targetNote, "Targets apply to the whole site");
        }
  });

  it("never judges a priority group on a whole-site pin", () => {
    const limits = { count: 1, hours: 1 };
    const bars = showBacklogAs(openingBacklogView, "bars");
    const card = shown(bars, backlog(limits));
    assert.equal(card.report.groups.length, 4);
    for (const group of card.report.groups)
      assert.equal(judgeBacklogSelection(group, limits), null);
  });

  it("shows today's records under the same settings after a refresh", () => {
    const view = filterBacklog(openingBacklogView, "priority", "1");
    assert.equal(shown(view, backlog(NONE)).measures[0], "2 work orders");
    const later = backlog(NONE, [...orders, order("5", 1)]);
    assert.equal(shown(view, later).measures[0], "3 work orders");
  });

  it("has no number until Backlog is read, so a failed read isn't zero", () => {
    assert.deepEqual(backlogPinCard(pinOf(), null), {
      state: "unread",
      id: PIN,
      name: "Shift start",
    });
    assert.equal(
      shown(openingBacklogView, backlog(NONE, [])).measures[0],
      "0 work orders",
    );
  });

  it("shows nothing of a removed source, with or without a Backlog", () => {
    for (const read of [null, backlog(NONE)])
      assert.deepEqual(backlogPinCard(removed, read), {
        state: "source_removed",
        id: PIN,
      });
  });

  it("opens the report with the pin's own settings", () => {
    const view = filterBacklog(
      showBacklogAs(openingBacklogView, "table"),
      "priority",
      "1",
    );
    assert.deepEqual(openSavedBacklogView(pinOf(view)), view);
  });
});

describe("reading Home pins", () => {
  it("keeps the order, and both states", () => {
    const pins = [{ ...pinOf(), id: "b" }, removed];
    assert.deepEqual(parseHomePins({ pins }), pins);
  });

  it("refuses a pin it can't read whole, or one listed twice", () => {
    const { settings: _, ...unset } = pinOf();
    for (const bad of [
      null,
      unset,
      { ...pinOf(), kind: "cost" },
      { ...pinOf(), link: undefined },
      { ...pinOf(), state: "hidden" },
      { ...pinOf(), settings: { ...pinOf().settings, measure: "cost" } },
    ])
      assert.throws(() => parseHomePin(bad), JSON.stringify(bad));
    assert.throws(() => parseHomePins({ pins: [removed, removed] }));
    assert.throws(() => parseHomePins({}));
  });

  it("only ever loses the source of a linked pin, never of a copy", () => {
    const links: Record<RemovedHomePin["link"], true> = { linked: true };
    assert.ok(parseHomePin(removed).link in links);
    assert.throws(() => parseHomePin({ ...removed, link: "copy" }));
  });

  it("follows the source unless a copy is asked for", () => {
    const asked = { kind: "backlog", view_id: VIEW };
    assert.deepEqual(parseAddHomePin(asked), { ...asked, link: "linked" });
    assert.deepEqual(parseAddHomePin({ ...asked, link: "copy" }), {
      ...asked,
      link: "copy",
    });
    for (const [bad, field] of [
      [null, "kind"],
      [{ ...asked, kind: "cost" }, "kind"],
      [{ ...asked, view_id: "x" }, "view_id"],
      [{ ...asked, link: "shared" }, "link"],
      [{ ...asked, link: null }, "link"],
    ] as const)
      assert.deepEqual(parseAddHomePin(bad), { error: "bad_request", field });
  });
});
