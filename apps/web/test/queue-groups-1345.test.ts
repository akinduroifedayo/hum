import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WorkOrder } from "@hum/session";
import {
  finishMark,
  groupsByFinish,
  type QueueChoices,
  queueGroups,
  queueList,
} from "../src/work-orders/queue-groups.ts";

const NEW_YORK = "America/New_York";
const SYDNEY = "Australia/Sydney";

const order = (
  id: string,
  finish_by: string,
  more: Partial<WorkOrder> = {},
): WorkOrder =>
  ({ id, finish_by, status: "planned", readiness: [], ...more }) as WorkOrder;

const keysOf = (rows: WorkOrder[], now: string, zone: string) =>
  Object.fromEntries(
    queueGroups(rows, new Date(now), zone).flatMap((group) =>
      group.rows.map((row) => [row.id, group.key]),
    ),
  );

describe("the list groups by finish time at the site (#1345)", () => {
  // Tuesday 22 December 2026, 10:00 in New York.
  const now = "2026-12-22T15:00:00Z";

  it("puts each order in one group, leaves out empty ones and counts what is there", () => {
    const rows = [
      order("friday", "2026-12-25T20:00:00Z"),
      order("late", "2026-12-22T14:59:59Z"),
      order("today", "2026-12-22T15:00:00Z"),
      order("spring", "2027-03-01T15:00:00Z"),
      order("alsoLate", "2026-12-01T15:00:00Z"),
    ];
    const groups = queueGroups(rows, new Date(now), NEW_YORK);
    assert.deepEqual(
      groups.map((group) => [group.key, group.rows.map((row) => row.id)]),
      [
        ["late", ["late", "alsoLate"]],
        ["today", ["today"]],
        ["thisWeek", ["friday"]],
        ["later", ["spring"]],
      ],
    );
    assert.equal(
      groups.reduce((sum, group) => sum + group.rows.length, 0),
      rows.length,
    );
  });

  it("changes day at the site's midnight, not UTC's", () => {
    assert.deepEqual(
      keysOf(
        [
          order("lastMinute", "2026-12-23T04:59:59Z"),
          order("midnight", "2026-12-23T05:00:00Z"),
        ],
        now,
        NEW_YORK,
      ),
      { lastMinute: "today", midnight: "thisWeek" },
    );
  });

  it("starts a week on Monday", () => {
    assert.deepEqual(
      keysOf(
        [
          order("sunday", "2026-12-28T04:59:00Z"),
          order("monday", "2026-12-28T05:00:00Z"),
          order("nextSunday", "2027-01-04T04:59:00Z"),
          order("mondayAfter", "2027-01-04T05:00:00Z"),
        ],
        now,
        NEW_YORK,
      ),
      {
        sunday: "thisWeek",
        monday: "nextWeek",
        nextSunday: "nextWeek",
        mondayAfter: "later",
      },
    );
    assert.deepEqual(
      keysOf(
        [order("tomorrow", "2026-12-28T15:00:00Z")],
        "2026-12-27T15:00:00Z",
        NEW_YORK,
      ),
      { tomorrow: "nextWeek" },
    );
  });

  it("keeps the day right across both clock changes", () => {
    // Clocks go forward on 8 March 2026: that Sunday is 23 hours long.
    assert.deepEqual(
      keysOf(
        [
          order("sundayNight", "2026-03-09T03:59:00Z"),
          order("monday", "2026-03-09T04:00:00Z"),
        ],
        "2026-03-08T06:30:00Z",
        NEW_YORK,
      ),
      { sundayNight: "today", monday: "nextWeek" },
    );
    // Clocks go back on 1 November 2026: that Sunday is 25 hours long.
    assert.deepEqual(
      keysOf(
        [
          order("sundayNight", "2026-11-02T04:59:00Z"),
          order("monday", "2026-11-02T05:00:00Z"),
        ],
        "2026-11-01T04:30:00Z",
        NEW_YORK,
      ),
      { sundayNight: "today", monday: "nextWeek" },
    );
  });

  it("reads the site's zone, whatever zone the browser is in", () => {
    const finish = [order("a", "2026-12-23T01:00:00Z")];
    const was = process.env.TZ;
    try {
      for (const browser of ["UTC", "Pacific/Honolulu", "Asia/Tokyo"]) {
        process.env.TZ = browser;
        assert.deepEqual(keysOf(finish, now, NEW_YORK), { a: "today" });
        // In Sydney it is already Wednesday, and so is the finish.
        assert.deepEqual(keysOf(finish, now, SYDNEY), { a: "today" });
        assert.deepEqual(keysOf(finish, "2026-12-22T12:00:00Z", SYDNEY), {
          a: "thisWeek",
        });
      }
    } finally {
      if (was === undefined) delete process.env.TZ;
      else process.env.TZ = was;
    }
  });

  it("never reads the planned day", () => {
    assert.deepEqual(
      keysOf(
        [order("a", "2027-02-01T15:00:00Z", { scheduled_day: "2026-12-22" })],
        now,
        NEW_YORK,
      ),
      { a: "later" },
    );
  });

  it("doesn't call finished work late", () => {
    assert.deepEqual(
      keysOf(
        [
          order("done", "2026-12-01T15:00:00Z", { status: "complete" }),
          order("held", "2026-12-01T15:00:00Z", { status: "on_hold" }),
        ],
        now,
        NEW_YORK,
      ),
      { done: "today", held: "late" },
    );
  });
});

describe("a choice wins over the grouping", () => {
  const none = {
    view: "open",
    sorted: false,
    narrowed: false,
    searching: false,
    grouped: false,
  } as const;

  it("groups only the plain open list", () => {
    assert.equal(groupsByFinish(none), true);
    assert.equal(groupsByFinish({ ...none, view: "closed" }), false);
    for (const key of ["sorted", "narrowed", "searching", "grouped"] as const)
      assert.equal(groupsByFinish({ ...none, [key]: true }), false, key);
  });

  it("puts the soonest finish first inside a group", () => {
    const now = new Date("2026-12-22T15:00:00Z");
    const rows = [
      order("sunday", "2026-12-27T15:00:00Z", { priority: 1 }),
      order("wednesday", "2026-12-23T15:00:00Z", { priority: 3 }),
      order("hours late", "2026-12-22T12:00:00Z", { priority: 1 }),
      order("days late", "2026-12-20T15:00:00Z", { priority: 3 }),
      order("also wednesday", "2026-12-23T15:00:00Z", { priority: 4 }),
    ];
    assert.deepEqual(
      queueList(rows, none, now, NEW_YORK).orders.map((row) => row.id),
      ["days late", "hours late", "wednesday", "also wednesday", "sunday"],
    );
  });

  it("gives the pager and arrows the order on screen", () => {
    const now = new Date("2026-12-22T15:00:00Z");
    const rows = [
      order("later", "2027-03-01T15:00:00Z"),
      order("late", "2026-12-20T15:00:00Z"),
    ];
    assert.deepEqual(
      queueList(rows, none, now, NEW_YORK).orders.map((row) => row.id),
      ["late", "later"],
    );
  });

  it("keeps the soonest finish first under a search or filter, without groups", () => {
    const now = new Date("2026-12-22T15:00:00Z");
    const rows = [
      order("later", "2027-03-01T15:00:00Z"),
      order("late", "2026-12-20T15:00:00Z"),
    ];
    const listed = (chosen: Partial<QueueChoices>) => {
      const { groups, orders } = queueList(
        rows,
        { ...none, ...chosen },
        now,
        NEW_YORK,
      );
      assert.equal(groups, null);
      return orders.map((row) => row.id);
    };
    for (const chosen of [{ narrowed: true }, { searching: true }])
      assert.deepEqual(listed(chosen), ["late", "later"]);
    for (const chosen of [
      { sorted: true },
      { grouped: true },
      { view: "closed" },
      { sorted: true, narrowed: true },
    ] as const)
      assert.deepEqual(listed(chosen), ["later", "late"]);
  });
});

describe("a row's finish time", () => {
  const now = new Date("2026-12-22T15:00:00Z");
  const mark = (finish: string, more: Partial<WorkOrder> = {}) =>
    finishMark(order("a", finish, more), now, NEW_YORK);

  it("counts hours late for a day, then names the day", () => {
    assert.deepEqual(mark("2026-12-22T14:30:00Z"), { kind: "late", hours: 0 });
    assert.deepEqual(mark("2026-12-22T01:00:00Z"), { kind: "late", hours: 14 });
    assert.deepEqual(mark("2026-12-21T15:00:00Z"), {
      kind: "day",
      day: "2026-12-21",
      late: true,
      far: false,
    });
  });

  it("shows today's clock at the site and later days by name", () => {
    assert.deepEqual(mark("2026-12-22T19:30:00Z"), {
      kind: "clock",
      clock: "14:30",
    });
    assert.deepEqual(mark("2026-12-29T15:00:00Z"), {
      kind: "day",
      day: "2026-12-29",
      late: false,
      far: false,
    });
  });

  it("asks for the month once a weekday and number could be misread", () => {
    const far = (finish: string) => {
      const found = mark(finish);
      return found.kind === "day" && found.far;
    };
    assert.equal(far("2026-12-16T15:00:00Z"), false);
    assert.equal(far("2026-12-15T15:00:00Z"), true);
    assert.equal(far("2027-01-04T15:00:00Z"), false);
    assert.equal(far("2027-01-05T15:00:00Z"), true);
  });

  it("never marks finished work late", () => {
    assert.deepEqual(mark("2026-12-21T15:00:00Z", { status: "complete" }), {
      kind: "day",
      day: "2026-12-21",
      late: false,
      far: false,
    });
  });
});
