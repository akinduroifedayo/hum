import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  heldPmsOf,
  type WeekPm,
  type WeekPmFormat,
  weekPmCardLines,
  weekPmCounts,
  weekPmGroupLines,
  weekPmGroupReading,
  weekPmHoldText,
  weekPmKind,
  weekPmKindText,
  weekPmLines,
  weekPmMemberDue,
  weekPmOf,
  weekPmSharedText,
  weekPmSheetLines,
  weekPmsAnswerOf,
} from "../src/index.ts";

// How a PM reads in the planner's week (#533; DESIGN.md, *PMs in the
// planner's week*). Expected words are the section's own.

const WEEK = "2026-12-14";
const AT = { weekStart: WEEK };

const FORMAT: WeekPmFormat = {
  reading: (value, unit) =>
    `${value.toLocaleString("en")} ${unit ?? ""}`.trim(),
  readingRange: (from, through, unit) =>
    `${from.toLocaleString("en")}–${through.toLocaleString("en")} ${unit ?? ""}`.trim(),
};

/** A time PM due on `due`, on time `from` to `through`. */
function timed(
  id: string,
  due: string,
  from: string,
  through: string | null,
  over: Partial<WeekPm> = {},
): WeekPm {
  return {
    work_order_id: id,
    asset_id: "a-1",
    due_this_week: true,
    due_on: due,
    due_reading: null,
    forecast: null,
    governing: "time",
    day: due,
    window: { kind: "days", from, through, forecast: false, opened: false },
    no_forecast: null,
    group_key: null,
    ...over,
  };
}

/** A meter PM due at 3,250 hr, forecast for `day`. */
function meter(
  id: string,
  day: string | null,
  over: Partial<WeekPm> = {},
): WeekPm {
  return {
    work_order_id: id,
    asset_id: "a-1",
    due_this_week: true,
    due_on: null,
    due_reading: { value: 3250, from: 3200, through: 3300, unit: "hr" },
    forecast: day ? { kind: "date", on: day, average: 50 } : null,
    governing: "meter",
    day,
    window: day
      ? {
          kind: "days",
          from: "2026-12-18",
          through: "2026-12-20",
          forecast: true,
          opened: false,
        }
      : null,
    no_forecast: day ? null : "few_readings",
    group_key: null,
    ...over,
  };
}

describe("the week's PM answer (#533)", () => {
  const good = timed("wo-1", "2026-12-17", "2026-12-14", "2026-12-20");

  it("reads a whole answer", () => {
    const answer = weekPmsAnswerOf({ pms: [good, meter("wo-2", null)] });
    assert.deepEqual(answer, [good, meter("wo-2", null)]);
  });

  it("rejects bad shapes", () => {
    assert.equal(weekPmsAnswerOf(null), null);
    assert.equal(weekPmsAnswerOf({}), null);
    assert.equal(weekPmsAnswerOf({ pms: {} }), null);
    assert.equal(
      weekPmsAnswerOf({ pms: [good, { ...good, due_on: "17 Dec" }] }),
      null,
    );
    assert.equal(weekPmOf({ ...good, work_order_id: "" }), null);
    assert.equal(weekPmOf({ ...good, governing: "both" }), null);
    assert.equal(
      weekPmOf({ ...good, window: { kind: "days", from: "2026-12-14" } }),
      null,
    );
    assert.equal(weekPmOf({ ...good, window: { kind: "open" } }), null);
    assert.equal(weekPmOf({ ...good, no_forecast: "unknown" }), null);
    assert.equal(weekPmOf({ ...good, due_this_week: "yes" }), null);
    assert.equal(weekPmOf({ ...good, due_reading: { value: 1 } }), null);
    assert.equal(weekPmOf({ ...good, forecast: { kind: "guess" } }), null);
    const { group_key: _, ...missing } = good;
    assert.equal(weekPmOf(missing), null);
  });

  it("reads an ended window and an open one", () => {
    assert.deepEqual(weekPmOf({ ...good, window: { kind: "ended" } })?.window, {
      kind: "ended",
    });
    const open = {
      kind: "days",
      from: "2026-12-14",
      through: null,
      forecast: true,
      opened: true,
    };
    assert.deepEqual(weekPmOf({ ...good, window: open })?.window, open);
  });

  it("reads held PMs and rejects bad ones", () => {
    const held = [
      {
        work_order_id: "wo-1",
        reason: { kind: "no_forecast", reason: "few_readings" },
      },
      { work_order_id: "wo-2", reason: { kind: "no_shared_window" } },
      { work_order_id: "wo-3", reason: { kind: "outside_window" } },
      { work_order_id: "wo-4", reason: { kind: "late" } },
      { work_order_id: "wo-5", reason: { kind: "needs_planning" } },
      { work_order_id: "wo-6", reason: { kind: "no_estimate" } },
      { work_order_id: "wo-7", reason: { kind: "no_open_slot" } },
    ];
    assert.deepEqual(heldPmsOf(held), held);
    assert.deepEqual(heldPmsOf([]), []);
    assert.equal(heldPmsOf(null), null);
    assert.equal(
      heldPmsOf([{ work_order_id: "wo-1", reason: { kind: "no_forecast" } }]),
      null,
    );
    assert.equal(
      heldPmsOf([{ work_order_id: "wo-1", reason: { kind: "unknown" } }]),
      null,
    );
    assert.equal(heldPmsOf([{ reason: { kind: "outside_window" } }]), null);
  });
});

describe("kinds (#533)", () => {
  it("names a time, meter and route PM, and a group", () => {
    assert.equal(
      weekPmKindText(weekPmKind(timed("a", WEEK, WEEK, WEEK))),
      "PM",
    );
    assert.equal(
      weekPmKindText(weekPmKind(meter("b", "2026-12-19"))),
      "Meter PM",
    );
    const route = timed("c", WEEK, WEEK, WEEK, {
      asset_id: null,
      group_key: null,
    });
    assert.equal(weekPmKindText(weekPmKind(route)), "Route PM");
    assert.equal(weekPmKindText("group", 2), "2 PMs");
    assert.equal(weekPmKindText("group", 1), "1 PM");
    assert.equal(weekPmKindText("group", 2, true), "2 PMs on one asset");
    assert.equal(weekPmKindText("group", 1, true), "1 PM on one asset");
  });

  it("calls a combined PM a PM", () => {
    const combined = meter("d", "2026-12-19", { due_on: "2026-12-21" });
    assert.equal(weekPmKind(combined), "pm");
  });
});

describe("a tile's reading (#533)", () => {
  it("reads on time inside the window", () => {
    const pm = timed("a", "2026-12-18", "2026-12-09", "2026-12-27");
    assert.deepEqual(weekPmLines(pm, "2026-12-16", AT), {
      reading: "on_time",
      status: "On time",
      reason: "Due Fri 18 · window Wed 9 – Sun 27",
      noForecast: false,
    });
  });

  it("reads a one-day window", () => {
    const pm = timed("a", WEEK, WEEK, WEEK);
    assert.equal(
      weekPmLines(pm, WEEK, AT).reason,
      "Due Mon 14 · on time Mon 14 only",
    );
  });

  it("reads early before the window", () => {
    const pm = timed("a", "2026-12-23", "2026-12-20", "2026-12-26");
    assert.deepEqual(weekPmLines(pm, "2026-12-17", AT), {
      reading: "early",
      status: "Early here",
      reason: "Due Wed 23 · on time from Sun 20",
      noForecast: false,
    });
  });

  it("reads late after the window", () => {
    const pm = timed("a", "2026-12-15", "2026-12-12", "2026-12-18");
    assert.deepEqual(weekPmLines(pm, "2026-12-19", AT), {
      reading: "late",
      status: "Late here",
      reason: "Due Tue 15 · window ended Fri 18",
      noForecast: false,
    });
  });

  it("leads a meter PM with its forecast", () => {
    const pm = meter("a", "2026-12-19");
    assert.equal(
      weekPmLines(pm, "2026-12-19", AT).reason,
      "Forecast Sat 19 · window Fri 18 – Sun 20",
    );
  });

  it("names both months where the window leaves the visible ones", () => {
    const pm = timed("a", "2026-12-16", "2026-11-28", "2027-01-03");
    assert.equal(
      weekPmLines(pm, "2026-12-16", AT).reason,
      "Due Wed 16 · window Sat 28 Nov – Sun 3 Jan",
    );
  });

  it("gives no reading with no forecast, wherever it is placed", () => {
    const pm = meter("a", null);
    assert.deepEqual(weekPmLines(pm, "2026-12-16", AT), {
      reading: null,
      status: null,
      reason: "No forecast · needs two confirmed readings in the last 30 days",
      noForecast: true,
    });
    assert.equal(
      weekPmLines(meter("b", null, { no_forecast: "zero_use" }), WEEK, AT)
        .reason,
      "No forecast date",
    );
  });

  it("words the odd windows without a date Hum has not given", () => {
    const ended = meter("a", "2026-12-14", { window: { kind: "ended" } });
    assert.deepEqual(weekPmLines(ended, "2026-12-16", AT), {
      reading: "late",
      status: "Late here",
      reason: "Forecast Mon 14 · window ended",
      noForecast: false,
    });
    const noEnd = meter("b", "2026-12-17", {
      window: {
        kind: "days",
        from: "2026-12-16",
        through: null,
        forecast: true,
        opened: false,
      },
    });
    assert.equal(
      weekPmLines(noEnd, "2026-12-18", AT).reason,
      "Forecast Thu 17 · on time from Wed 16",
    );
    const opened = meter("c", "2026-12-14", {
      window: {
        kind: "days",
        from: "2026-12-14",
        through: "2026-12-16",
        forecast: true,
        opened: true,
      },
    });
    assert.equal(
      weekPmLines(opened, "2026-12-15", AT).reason,
      "Forecast Mon 14 · on time through Wed 16",
    );
    assert.equal(
      weekPmLines(opened, "2026-12-18", AT).reason,
      "Forecast Mon 14 · window ended Wed 16",
    );
    const openedNoEnd = meter("d", "2026-12-14", {
      window: {
        kind: "days",
        from: "2026-12-14",
        through: null,
        forecast: true,
        opened: true,
      },
    });
    assert.equal(
      weekPmLines(openedNoEnd, "2026-12-20", AT).reason,
      "Forecast Mon 14 · window open",
    );
  });
});

describe("a Backlog card (#533)", () => {
  it("gives a time PM's due point and window with no reading", () => {
    const pm = timed("a", "2026-12-17", "2026-12-14", "2026-12-20");
    assert.deepEqual(weekPmCardLines(pm, AT, FORMAT), {
      dueAt: null,
      reading: null,
      status: null,
      reason: "Due Thu 17 · window Mon 14 – Sun 20",
      noForecast: false,
    });
  });

  it("gives a meter PM's reading and forecast", () => {
    assert.deepEqual(weekPmCardLines(meter("a", "2026-12-19"), AT, FORMAT), {
      dueAt: "due at 3,250 hr",
      reason: "Forecast Sat 19 Dec · on time Fri 18 – Sun 20",
      noForecast: false,
    });
    const none = weekPmCardLines(meter("b", null), AT, FORMAT);
    assert.equal(none.dueAt, "due at 3,250 hr");
    assert.equal(
      none.reason,
      "No forecast · needs two confirmed readings in the last 30 days",
    );
    assert.equal(none.noForecast, true);
  });

  it("gives a member line's due point", () => {
    assert.equal(
      weekPmMemberDue(timed("a", "2026-12-17", WEEK, WEEK), AT, FORMAT),
      "due Thu 17",
    );
    assert.equal(
      weekPmMemberDue(meter("b", "2026-12-19"), AT, FORMAT),
      "due at 3,250 hr",
    );
  });
});

describe("a group's reading (#533; PM rule 6)", () => {
  const a = timed("a", "2026-12-16", "2026-12-15", "2026-12-19");
  const b = timed("b", "2026-12-17", "2026-12-13", "2026-12-20");
  const shared = {
    kind: "days",
    from: "2026-12-15",
    through: "2026-12-19",
    forecast: false,
    opened: false,
  } as const;

  it("reads both on time with the shared window", () => {
    assert.deepEqual(weekPmGroupLines([a, b], shared, "2026-12-16", AT), {
      reading: "on_time",
      status: "Both on time",
      reason: "Shared window Tue 15 – Sat 19",
    });
  });

  it("counts all from three", () => {
    const c = timed("c", "2026-12-16", "2026-12-14", "2026-12-18");
    assert.equal(
      weekPmGroupLines([a, b, c], shared, "2026-12-16", AT)?.status,
      "All 3 on time",
    );
  });

  it("counts mixed readings and takes the worst", () => {
    const late = timed("d", "2026-12-14", "2026-12-12", "2026-12-15");
    const c = timed("c", "2026-12-16", "2026-12-14", "2026-12-18");
    const e = timed("e", "2026-12-16", "2026-12-14", "2026-12-18");
    assert.deepEqual(
      weekPmGroupLines([a, b, c, late], null, "2026-12-16", AT),
      {
        reading: "late",
        status: "3 on time, 1 late here",
        reason: "No shared window this week",
      },
    );
    const early = timed("f", "2026-12-20", "2026-12-18", "2026-12-22");
    const reading = weekPmGroupReading([c, e, early, late], "2026-12-16");
    assert.equal(reading?.reading, "late");
    assert.deepEqual(reading?.counts, { on_time: 2, early: 1, late: 1 });
    assert.equal(
      weekPmGroupLines([c, early, late], null, "2026-12-16", AT)?.status,
      "1 on time, 1 early here, 1 late here",
    );
    assert.equal(
      weekPmGroupLines([early, early], null, "2026-12-16", AT)?.status,
      "2 early here",
    );
  });

  it("has no reading when a member has none", () => {
    assert.equal(
      weekPmGroupLines([a, meter("m", null)], null, "2026-12-16", AT),
      null,
    );
  });

  it("reads a Backlog group's shared window with nothing placed", () => {
    assert.equal(weekPmSharedText(shared, AT), "Shared window Tue 15 – Sat 19");
    assert.equal(weekPmSharedText(null, AT), "No shared window this week");
  });
});

describe("the opened group's lines (#533)", () => {
  it("gives a time PM's due and on-time lines with the month", () => {
    const pm = timed("a", "2026-12-16", "2026-12-13", "2026-12-19");
    assert.deepEqual(weekPmSheetLines(pm, FORMAT, WEEK), {
      due: "Due Wed 16 Dec",
      onTime: "On time Sun 13 – Sat 19 Dec",
      noForecast: false,
    });
    assert.equal(
      weekPmSheetLines(timed("b", WEEK, WEEK, WEEK), FORMAT, WEEK).onTime,
      "On time Mon 14 Dec only",
    );
  });

  it("gives a meter PM's reading, forecast and window", () => {
    const pm = meter("a", "2026-12-17", {
      due_reading: { value: 14500, from: 14450, through: 14550, unit: "hr" },
      window: {
        kind: "days",
        from: "2026-12-15",
        through: "2026-12-20",
        forecast: true,
        opened: false,
      },
    });
    assert.deepEqual(weekPmSheetLines(pm, FORMAT, WEEK), {
      due: "Due at 14,500 hr · forecast Thu 17 Dec",
      onTime: "On time 14,450–14,550 hr · forecast Tue 15 – Sun 20 Dec",
      noForecast: false,
    });
  });

  it("says no forecast plainly", () => {
    assert.deepEqual(weekPmSheetLines(meter("a", null), FORMAT, WEEK), {
      due: "Due at 3,250 hr",
      onTime: "No forecast · needs two confirmed readings in the last 30 days",
      noForecast: true,
    });
  });
});

describe("counts and hold reasons (#533)", () => {
  it("counts due PMs and those with no forecast", () => {
    assert.deepEqual(weekPmCounts([]), { due: 0, noForecast: 0 });
    const pulled = timed("p", "2026-12-23", "2026-12-20", "2026-12-26", {
      due_this_week: false,
    });
    assert.deepEqual(
      weekPmCounts([timed("a", WEEK, WEEK, WEEK), meter("b", null), pulled]),
      {
        due: 2,
        noForecast: 1,
      },
    );
  });

  it("says why a draft held a PM", () => {
    assert.equal(
      weekPmHoldText({ kind: "no_forecast", reason: "few_readings" }),
      "No forecast · needs two confirmed readings in the last 30 days. Choose a shift yourself.",
    );
    assert.equal(
      weekPmHoldText({ kind: "no_shared_window" }),
      "No shared window this week. Choose a shift yourself.",
    );
    assert.equal(
      weekPmHoldText({ kind: "outside_window" }),
      "The draft has no on-time shift for this PM. Choose a shift yourself.",
    );
  });
});
