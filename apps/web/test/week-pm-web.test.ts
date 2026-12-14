import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { BacklogCard, WeekPm } from "@hum/session";
import {
  backBodyText,
  backlogPmText,
  codesText,
  countedOnceText,
  groupActionsShown,
  groupActionText,
  groupNoteText,
  inTurnText,
  moveInTurn,
  pmTileName,
  weekEmptyText,
  weekPmFormat,
  weekPmMetaText,
} from "../src/week-pm-web.ts";

// PMs in the planner's week, the web's words and group moves (#533).

const W51 = "2026-12-14";

const pm = (id: string, change: Partial<WeekPm> = {}): WeekPm => ({
  work_order_id: id,
  asset_id: "a-1",
  due_this_week: true,
  due_on: "2026-12-16",
  due_reading: null,
  forecast: null,
  governing: "time",
  day: "2026-12-16",
  window: {
    kind: "days",
    from: "2026-12-15",
    through: "2026-12-19",
    forecast: false,
    opened: false,
  },
  no_forecast: null,
  group_key: null,
  ...change,
});

const noForecast = (id: string) =>
  pm(id, {
    due_on: null,
    due_reading: { value: 3250, from: 3200, through: 3300, unit: "hr" },
    governing: "meter",
    day: null,
    window: null,
    no_forecast: "few_readings",
  });

describe("the meta line (#533)", () => {
  it("shows nothing before the week's answer", () => {
    assert.equal(weekPmMetaText(null), null);
  });

  it("counts PMs due this week, with a singular form", () => {
    assert.equal(weekPmMetaText([]), "0 PM work orders due this week");
    assert.equal(weekPmMetaText([pm("1")]), "1 PM work order due this week");
  });

  it("adds the no-forecast count, and drops it at zero", () => {
    assert.equal(
      weekPmMetaText([pm("1"), noForecast("2"), pm("3")]),
      "3 PM work orders due this week · 1 with no forecast",
    );
  });

  it("leaves out a PM pulled in from another week", () => {
    assert.equal(
      weekPmMetaText([pm("1"), pm("2", { due_this_week: false })]),
      "1 PM work order due this week",
    );
  });
});

describe("the empty week (#533)", () => {
  it("says no PMs are due when none are", () => {
    assert.deepEqual(weekEmptyText(52, []), {
      title: "Nothing planned for week 52",
      body: "No PMs are due this week. Place work from the backlog, one shift at a time.",
    });
  });

  it("counts the PMs still to place, singular and plural", () => {
    assert.equal(
      weekEmptyText(52, [pm("1")]).body,
      "1 PM is due this week. Place it from the backlog, one shift at a time.",
    );
    assert.equal(
      weekEmptyText(52, [pm("1"), pm("2")]).body,
      "2 PMs are due this week. Place them from the backlog, one shift at a time.",
    );
  });

  it("stays general before the week's answer", () => {
    assert.equal(
      weekEmptyText(52, null).body,
      "Place work from the backlog, one shift at a time.",
    );
  });
});

describe("the Backlog row (#533)", () => {
  const card = (p: WeekPm | null) => ({ pm: p }) as BacklogCard;

  it("counts PMs to place and those with no forecast", () => {
    assert.equal(
      backlogPmText([card(pm("1")), card(noForecast("2")), card(null)]),
      "2 PMs to place · 1 with no forecast",
    );
    assert.equal(backlogPmText([card(pm("1"))]), "1 PM to place");
  });

  it("says nothing with no PM in the backlog", () => {
    assert.equal(backlogPmText([card(null)]), null);
  });
});

describe("group actions (#533)", () => {
  it("say both only for two", () => {
    assert.equal(groupActionText("chooseShift", 2), "Choose shift for both");
    assert.equal(groupActionText("chooseShift", 3), "Choose shift for all 3");
    assert.equal(groupActionText("move", 2), "Move both");
    assert.equal(groupActionText("move", 4), "Move all 4");
    assert.equal(groupActionText("back", 2), "Move both back to Planned");
    assert.equal(groupActionText("back", 3), "Move all 3 back to Planned");
    assert.equal(groupActionText("open", 2), "Open both work orders");
    assert.equal(groupActionText("open", 3), "Open all 3 work orders");
  });

  it("show only to a Planner online, while every member is Scheduled", () => {
    const scheduled = [
      { status: "scheduled" },
      { status: "scheduled" },
    ] as const;
    assert.equal(groupActionsShown(scheduled, true), true);
    assert.equal(groupActionsShown(scheduled, false), false);
    assert.equal(
      groupActionsShown(
        [{ status: "scheduled" }, { status: "in_progress" }],
        true,
      ),
      false,
    );
  });

  it("join codes in a sentence", () => {
    assert.equal(codesText(["WO-1"]), "WO-1");
    assert.equal(codesText(["WO-1", "WO-2"]), "WO-1 and WO-2");
    assert.equal(codesText(["WO-1", "WO-2", "WO-3"]), "WO-1, WO-2 and WO-3");
  });

  it("name what Move back takes off the week", () => {
    assert.equal(
      backBodyText(["WO-2556", "WO-2557"], "2026-12-16", "Day shift"),
      "This takes WO-2556 and WO-2557 off Wed 16 Dec · Day shift. The reason stays in each work order’s Activity.",
    );
  });
});

describe("the opened group (#533)", () => {
  const shared = {
    kind: "days",
    from: "2026-12-15",
    through: "2026-12-19",
    forecast: false,
    opened: false,
  } as const;

  it("says both are on time inside the shared window", () => {
    assert.equal(
      groupNoteText([pm("1"), pm("2")], shared, "2026-12-16", W51),
      "Shared window Tue 15 – Sat 19 Dec. Placed on Wed 16 Dec, both are on time.",
    );
    assert.equal(
      groupNoteText([pm("1"), pm("2"), pm("3")], shared, "2026-12-16", W51),
      "Shared window Tue 15 – Sat 19 Dec. Placed on Wed 16 Dec, all 3 are on time.",
    );
  });

  it("leaves a mixed reading to the status line", () => {
    assert.equal(
      groupNoteText([pm("1"), pm("2")], null, "2026-12-20", W51),
      "No shared window this week. Placed on Sun 20 Dec.",
    );
  });

  it("counts each estimate once", () => {
    assert.equal(
      countedOnceText([2, 1.5]),
      "Each estimate is counted once: 2 h + 1.5 h.",
    );
  });
});

describe("words for readings (#533)", () => {
  it("writes readings with and without a unit", () => {
    assert.equal(weekPmFormat.reading(3250, "hr"), "3,250 hr");
    assert.equal(weekPmFormat.reading(3250, null), "3,250");
    assert.equal(
      weekPmFormat.readingRange(14450, 14550, "hr"),
      "14,450–14,550 hr",
    );
    assert.equal(weekPmFormat.readingRange(10, 20, null), "10–20");
  });

  it("names a tile as DESIGN gives it", () => {
    assert.equal(
      pmTileName({
        kind: "PM",
        title: "Monthly grease, Case Sealer CS-3",
        code: "WO-2562",
        hours: 1,
        status: "Early here",
        reason: "Due Wed 23 · on time from Sun 20",
      }),
      "PM, Monthly grease, Case Sealer CS-3, WO-2562, 1 hour, early here, due Wed 23, on time from Sun 20",
    );
  });
});

describe("moving a group in turn (#533)", () => {
  it("moves each, in order", async () => {
    const asked: string[] = [];
    const outcome = await moveInTurn(["a", "b"], async (id) => {
      asked.push(id);
      return { ok: true };
    });
    assert.deepEqual(asked, ["a", "b"]);
    assert.deepEqual(outcome, { moved: ["a", "b"], failed: null, untried: [] });
  });

  it("stops at the first refusal and says which moved", async () => {
    const outcome = await moveInTurn(["a", "b", "c"], async (id) =>
      id === "b" ? { ok: false, error: "stale" } : { ok: true },
    );
    assert.deepEqual(outcome, {
      moved: ["a"],
      failed: { id: "b", error: "stale" },
      untried: ["c"],
    });
    const code = (id: string) => `WO-${id}`;
    assert.equal(
      inTurnText(outcome, code, "Someone changed it."),
      "WO-a moved. WO-b and WO-c did not move. Someone changed it.",
    );
  });

  it("says only why when nothing moved", async () => {
    const outcome = await moveInTurn(["a"], async () => ({
      ok: false,
      error: "x",
    }));
    assert.equal(
      inTurnText(outcome, (id) => id, "Why."),
      "Why.",
    );
  });
});
