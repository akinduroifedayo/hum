import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isWeekStart,
  mayLockWeek,
  plannerWeekLockOf,
  siteWeekBounds,
  unlockReasonOf,
  type WeekBaseline,
  type WeekLockEvent,
  type WeekReportInput,
  type WeekScheduleChange,
  type WorkOrderTime,
  weekBaselineOf,
  weekHistory,
  weekLockEventOf,
  weekReport,
  weekScheduleChangeOf,
  weekTimeline,
} from "../src/index.ts";

// Locked weeks (#175; WO rule 17). Dallas Plant 02 keeps Chicago time, so
// Sunday 13 Dec 23:30 there is Monday 05:30 UTC.

const TZ = "America/Chicago";
const WEEK = "2026-12-07";
const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SITE = id(900);

function baseline(...orders: number[]): WeekBaseline {
  return {
    id: id(800),
    site_id: SITE,
    week_start: WEEK,
    locked_by_name: "Priya Nair",
    created_by: id(700),
    created_at: "2026-12-04T15:00:00.000Z",
    entries: orders.map((n) => ({
      work_order_id: id(n),
      code: `WO-${1000 + n}`,
      title: "Replace drive belt",
      day: "2026-12-08",
      shift_id: id(600),
      crew_id: null,
      lead_id: null,
      hours: 2,
    })),
  };
}

const event = (
  order: number,
  to_status: string,
  created_at: string,
  made_at: string | null = null,
) =>
  ({
    work_order_id: id(order),
    to_status,
    made_at,
    created_at,
  }) as WeekReportInput["events"][number];

const order = (
  n: number,
  status: WeekReportInput["orders"][number]["status"],
  day: string | null = null,
): WeekReportInput["orders"][number] => ({
  id: id(n),
  status,
  scheduled_day: day,
});

const time = (
  workOrder: number,
  n: number,
  fields: Pick<WorkOrderTime, "kind" | "started_at" | "ended_at"> &
    Partial<Pick<WorkOrderTime, "hold_id" | "stop_reason">>,
): WorkOrderTime => ({
  id: id(n),
  site_id: SITE,
  work_order_id: id(workOrder),
  person_id: id(700),
  hold_id: null,
  stop_reason: fields.kind === "stop" ? "stopped_by_me" : null,
  created_at:
    fields.ended_at ?? fields.started_at ?? "2026-12-15T12:00:00.000Z",
  created_by: id(700),
  ...fields,
});

const report = (input: Partial<WeekReportInput>) =>
  weekReport({
    weekStart: WEEK,
    timeZone: TZ,
    baseline: baseline(),
    orders: [],
    events: [],
    times: [],
    ...input,
  });

describe("week report", () => {
  it("has nothing to report before the first lock", () => {
    assert.equal(report({ baseline: null }), null);
  });

  it("counts baseline work completed within the week over the baseline", () => {
    const r = report({
      baseline: baseline(1, 2, 3, 4, 5),
      events: [
        event(1, "complete", "2026-12-08T18:00:00.000Z"),
        event(2, "closed", "2026-12-09T18:00:00.000Z"),
        event(3, "complete", "2026-12-10T18:00:00.000Z"),
        event(4, "complete", "2026-12-11T18:00:00.000Z"),
        event(5, "in_progress", "2026-12-11T18:00:00.000Z"),
        event(6, "complete", "2026-12-11T18:00:00.000Z"),
      ],
    });
    assert.equal(r?.baselineCount, 5);
    assert.equal(r?.completedCount, 4);
    assert.equal(r?.compliance, 80);
    assert.equal(r?.complianceText, "4 of 5 · 80%");
  });

  it("rounds compliance down to a whole percent", () => {
    const orders = Array.from({ length: 17 }, (_, n) => n + 1);
    const r = report({
      baseline: baseline(...orders),
      events: orders
        .slice(0, 12)
        .map((n) => event(n, "complete", "2026-12-08T18:00:00.000Z")),
    });
    assert.equal(r?.compliance, 70);
    assert.equal(r?.complianceText, "12 of 17 · 70%");
  });

  it("keeps an exact percent as it is", () => {
    // 29 / 50 * 100 is 57.99999999999999 in floating point.
    const orders = Array.from({ length: 50 }, (_, n) => n + 1);
    const r = report({
      baseline: baseline(...orders),
      events: orders
        .slice(0, 29)
        .map((n) => event(n, "complete", "2026-12-08T18:00:00.000Z")),
    });
    assert.equal(r?.compliance, 58);
    assert.equal(r?.complianceText, "29 of 50 · 58%");
  });

  it("shows no percentage for an empty baseline", () => {
    const r = report({ baseline: baseline() });
    assert.equal(r?.compliance, null);
    assert.equal(r?.complianceText, "No work in the plan");
  });

  it("reads the week in the site's time zone: Sunday 23:30 counts, Monday 00:30 doesn't", () => {
    const sunday = report({
      baseline: baseline(1),
      events: [event(1, "complete", "2026-12-14T05:30:00.000Z")],
    });
    assert.equal(sunday?.completedCount, 1);
    const monday = report({
      baseline: baseline(1),
      events: [event(1, "complete", "2026-12-14T06:30:00.000Z")],
    });
    assert.equal(monday?.completedCount, 0);
  });

  it("uses the device's time, unless it is later than Hum's receipt", () => {
    const offline = report({
      baseline: baseline(1),
      events: [
        event(
          1,
          "complete",
          "2026-12-15T12:00:00.000Z",
          "2026-12-12T12:00:00.000Z",
        ),
      ],
    });
    assert.equal(offline?.completedCount, 1);
    const ahead = report({
      baseline: baseline(1),
      events: [
        event(
          1,
          "complete",
          "2026-12-12T12:00:00.000Z",
          "2026-12-15T12:00:00.000Z",
        ),
      ],
    });
    assert.equal(ahead?.completedCount, 1);
  });

  it("counts only the first completion: reopened and completed again in the week is not completed in the week", () => {
    const r = report({
      baseline: baseline(1),
      events: [
        event(1, "complete", "2026-12-04T12:00:00.000Z"),
        event(1, "complete", "2026-12-09T12:00:00.000Z"),
      ],
    });
    assert.equal(r?.completedCount, 0);
  });

  it("finds Break-in work added to or performed in the week, once per work order, Cancelled aside", () => {
    const r = report({
      baseline: baseline(1),
      orders: [
        order(1, "scheduled", "2026-12-08"),
        order(2, "scheduled", "2026-12-10"),
        order(3, "in_progress", "2026-12-21"),
        order(4, "in_progress", null),
        order(5, "cancelled", "2026-12-09"),
        order(6, "in_progress", "2026-12-11"),
        order(7, "scheduled", "2026-12-16"),
        order(8, "in_progress", null),
      ],
      events: [
        event(1, "in_progress", "2026-12-08T15:00:00.000Z"),
        event(3, "in_progress", "2026-12-09T15:00:00.000Z"),
        event(5, "in_progress", "2026-12-09T15:00:00.000Z"),
        event(6, "in_progress", "2026-12-11T15:00:00.000Z"),
        event(8, "in_progress", "2026-12-14T15:00:00.000Z"),
      ],
      times: [
        time(4, 401, {
          kind: "start",
          started_at: "2026-12-12T15:00:00.000Z",
          ended_at: null,
        }),
        time(7, 701, {
          kind: "manual",
          started_at: "2026-12-12T15:00:00.000Z",
          ended_at: "2026-12-12T17:00:00.000Z",
        }),
      ],
    });
    assert.deepEqual(r?.breakIn, [
      { work_order_id: id(2), why: "added" },
      { work_order_id: id(3), why: "worked" },
      { work_order_id: id(4), why: "worked" },
      { work_order_id: id(6), why: "added" },
      { work_order_id: id(7), why: "worked" },
    ]);
    assert.equal(r?.breakInCount, 5);
    assert.equal(r?.breakInWorkedCount, 4);
    assert.equal(r?.breakInWorkedMs, 2 * 60 * 60_000);
  });

  it("clips recorded work across both site-local week boundaries", () => {
    const r = report({
      baseline: baseline(1),
      orders: [
        order(1, "scheduled", "2026-12-08"),
        order(2, "scheduled", "2026-12-10"),
        order(3, "in_progress"),
        order(4, "in_progress"),
        order(5, "in_progress"),
        order(6, "cancelled"),
      ],
      times: [
        time(1, 101, {
          kind: "manual",
          started_at: "2026-12-08T10:00:00.000Z",
          ended_at: "2026-12-08T12:00:00.000Z",
        }),
        time(3, 301, {
          kind: "start",
          started_at: "2026-12-07T04:00:00.000Z",
          ended_at: null,
        }),
        time(3, 302, {
          kind: "stop",
          started_at: null,
          ended_at: "2026-12-07T06:30:00.000Z",
        }),
        time(4, 401, {
          kind: "manual",
          started_at: "2026-12-14T05:00:00.000Z",
          ended_at: "2026-12-14T08:00:00.000Z",
        }),
        time(5, 501, {
          kind: "manual",
          started_at: "2026-12-07T05:00:00.000Z",
          ended_at: "2026-12-07T06:00:00.000Z",
        }),
        time(6, 601, {
          kind: "manual",
          started_at: "2026-12-08T10:00:00.000Z",
          ended_at: "2026-12-08T12:00:00.000Z",
        }),
      ],
    });
    assert.deepEqual(r?.breakIn, [
      { work_order_id: id(2), why: "added" },
      { work_order_id: id(3), why: "worked" },
      { work_order_id: id(4), why: "worked" },
    ]);
    assert.equal(r?.breakInWorkedCount, 2);
    assert.equal(r?.breakInWorkedMs, 90 * 60_000);
  });

  it("ends a timer at its hold stop and ignores that stop when the hold was undone", () => {
    const heldAt = "2026-12-08T11:00:00.000Z";
    const resumedAt = "2026-12-08T11:30:00.000Z";
    const hold = {
      id: id(44),
      site_id: SITE,
      work_order_id: id(4),
      reason_key: "waiting_on_parts",
      reason: "Waiting on parts",
      note: null,
      from_status: "in_progress" as const,
      started_at: heldAt,
      held_by_name: "Dana Reyes",
      ended_at: resumedAt,
      end_kind: "resumed" as const,
      ended_by: id(700),
      ended_by_name: "Dana Reyes",
      created_by: id(700),
      created_at: heldAt,
      version: 2,
    };
    const input = {
      orders: [order(4, "in_progress")],
      times: [
        time(4, 401, {
          kind: "start",
          started_at: "2026-12-08T10:00:00.000Z",
          ended_at: null,
        }),
        time(4, 402, {
          kind: "stop",
          started_at: null,
          ended_at: heldAt,
          hold_id: hold.id,
          stop_reason: "hold",
        }),
      ],
    };
    const held = report({ ...input, holds: [hold] });
    assert.equal(held?.breakInWorkedMs, 60 * 60_000);

    const undone = report({
      ...input,
      holds: [{ ...hold, end_kind: "undone" }],
    });
    assert.equal(undone?.breakInWorkedCount, 1);
    assert.equal(undone?.breakInWorkedMs, 0);
  });

  it("uses the site's local midnights across a clock change", () => {
    assert.deepEqual(siteWeekBounds("2026-10-26", TZ), {
      start: "2026-10-26T05:00:00.000Z",
      end: "2026-11-02T06:00:00.000Z",
    });
  });
});

describe("week lock", () => {
  it("is the Planner's alone", () => {
    assert.equal(mayLockWeek(["Planner"]), true);
    for (const role of [
      "Supervisor",
      "Manager",
      "Admin",
      "Technician",
      "Viewer",
    ] as const)
      assert.equal(mayLockWeek([role]), false, role);
  });

  it("starts a week only on a Monday", () => {
    assert.equal(isWeekStart("2026-12-07"), true);
    assert.equal(isWeekStart("2026-12-08"), false);
    assert.equal(isWeekStart("2026-02-30"), false);
    assert.equal(isWeekStart("7 Dec"), false);
  });

  it("takes an unlock reason of 1 to 500 characters, trimmed", () => {
    assert.equal(unlockReasonOf("  Shutdown moved "), "Shutdown moved");
    assert.equal(unlockReasonOf("   "), null);
    assert.equal(unlockReasonOf("x".repeat(500))?.length, 500);
    assert.equal(unlockReasonOf("x".repeat(501)), null);
    assert.equal(unlockReasonOf(undefined), null);
  });

  it("reads a locked or unlocked week, a baseline and a change, and nothing malformed", () => {
    const locked = {
      id: id(1),
      site_id: SITE,
      week_start: WEEK,
      locked: true,
      baseline_id: id(800),
      locked_at: "2026-12-04T15:00:00Z",
      locked_by: id(700),
      locked_by_name: "Priya Nair",
      unlocked_at: null,
      unlocked_by: null,
      unlocked_by_name: null,
      unlock_reason: null,
      version: 1,
    };
    assert.equal(
      plannerWeekLockOf(locked)?.locked_at,
      "2026-12-04T15:00:00.000Z",
    );
    assert.equal(plannerWeekLockOf({ ...locked, locked: false }), null);
    assert.equal(
      plannerWeekLockOf({
        ...locked,
        locked: false,
        unlocked_at: "2026-12-05T15:00:00Z",
        unlocked_by: id(700),
        unlocked_by_name: "Priya Nair",
        unlock_reason: "Shutdown moved",
      })?.unlock_reason,
      "Shutdown moved",
    );
    assert.equal(plannerWeekLockOf({ ...locked, week_start: "7 Dec" }), null);

    const stored = {
      ...baseline(1),
      entries: [{ ...baseline(1).entries[0], hours: "2.50" }],
    };
    assert.equal(weekBaselineOf(stored)?.entries[0]?.hours, 2.5);
    assert.equal(
      weekBaselineOf({ ...stored, entries: [{ work_order_id: id(1) }] }),
      null,
    );

    const change = {
      id: id(2),
      site_id: SITE,
      week_start: WEEK,
      work_order_id: id(1),
      from_day: "2026-12-08",
      from_shift_id: id(600),
      from_crew_id: null,
      from_lead_id: null,
      to_day: "2026-12-15",
      to_shift_id: id(600),
      to_crew_id: null,
      to_lead_id: null,
      reason: "Parts late",
      actor_name: "Priya Nair",
      made_at: null,
      made_offline: false,
      created_by: id(700),
      created_at: "2026-12-08T15:00:00Z",
    };
    assert.equal(weekScheduleChangeOf(change)?.to_day, "2026-12-15");
    assert.equal(weekScheduleChangeOf({ ...change, from_day: "soon" }), null);
  });
});

describe("week history", () => {
  // Priya locks Friday, unlocks Saturday morning with a reason, and locks
  // again; one change is recorded under each baseline.
  const first: WeekBaseline = {
    ...baseline(1, 2, 3),
    id: id(801),
    created_at: "2026-12-04T14:20:00.000Z",
  };
  const second: WeekBaseline = {
    ...baseline(1, 4),
    id: id(802),
    created_at: "2026-12-05T10:02:00.000Z",
  };
  const lockEvent = (
    n: number,
    of: WeekBaseline,
    created_at: string,
    reason: string | null = null,
  ): WeekLockEvent => ({
    id: id(n),
    site_id: SITE,
    week_start: WEEK,
    kind: reason === null ? "locked" : "unlocked",
    baseline_id: of.id,
    reason,
    actor_name: "Priya Nair",
    created_by: id(700),
    created_at,
  });
  const change = (n: number, created_at: string): WeekScheduleChange => ({
    id: id(n),
    site_id: SITE,
    week_start: WEEK,
    work_order_id: id(2),
    from_day: "2026-12-08",
    from_shift_id: id(600),
    from_crew_id: null,
    from_lead_id: null,
    to_day: "2026-12-10",
    to_shift_id: id(600),
    to_crew_id: null,
    to_lead_id: null,
    reason: "Crew short",
    actor_name: "Priya Nair",
    made_at: null,
    made_offline: false,
    created_by: id(700),
    created_at,
  });
  const input = {
    // In no particular order: numbering follows when each was made.
    baselines: [second, first],
    events: [
      lockEvent(901, first, first.created_at),
      lockEvent(902, first, "2026-12-05T09:10:00.000Z", "Shutdown moved"),
      lockEvent(903, second, "2026-12-05T10:02:00.004Z"),
    ],
    changes: [
      change(951, "2026-12-05T11:40:00.000Z"),
      change(952, "2026-12-04T16:00:00.000Z"),
    ],
  };
  const history = weekHistory({
    ...input,
    report: {
      weekStart: WEEK,
      timeZone: TZ,
      orders: [{ id: id(4), status: "complete", scheduled_day: "2026-12-09" }],
      events: [
        event(1, "complete", "2026-12-08T18:00:00.000Z"),
        event(4, "complete", "2026-12-09T18:00:00.000Z"),
      ],
      times: [],
    },
  });

  it("numbers baselines in lock order, newest first, each reported against its own work", () => {
    assert.deepEqual(
      history.baselines.map((b) => [
        b.number,
        b.baseline.id,
        b.report.complianceText,
        b.report.breakIn,
      ]),
      [
        [2, second.id, "2 of 2 · 100%", []],
        [1, first.id, "1 of 3 · 33%", [{ work_order_id: id(4), why: "added" }]],
      ],
    );
  });

  it("puts changes and lock events in one list, newest first, each under the baseline in force then", () => {
    assert.deepEqual(
      history.items.map((item) => [
        item.baseline,
        item.kind === "change" ? item.change.id : item.event.kind,
      ]),
      [
        [2, id(951)],
        [2, "locked"],
        [1, "unlocked"],
        [1, id(952)],
        [1, "locked"],
      ],
    );
    assert.deepEqual(weekTimeline(input), history.items);
  });

  it("has no baselines and nothing in the timeline before the first lock", () => {
    const none = { baselines: [], events: [], changes: [] };
    assert.deepEqual(
      weekHistory({
        ...none,
        report: {
          weekStart: WEEK,
          timeZone: TZ,
          orders: [],
          events: [],
          times: [],
        },
      }),
      { baselines: [], items: [] },
    );
    assert.deepEqual(weekTimeline(none), []);
  });

  it("reads a lock and an unlock with its reason, and nothing malformed", () => {
    const row = {
      ...lockEvent(904, first, "2026-12-05T09:10:00Z", "Shutdown moved"),
    };
    assert.deepEqual(weekLockEventOf(row), {
      ...row,
      created_at: "2026-12-05T09:10:00.000Z",
    });
    assert.equal(
      weekLockEventOf({ ...row, kind: "locked", reason: null })?.kind,
      "locked",
    );
    assert.equal(weekLockEventOf({ ...row, kind: "locked" }), null);
    assert.equal(weekLockEventOf({ ...row, reason: null }), null);
    assert.equal(weekLockEventOf({ ...row, kind: "paused" }), null);
    assert.equal(weekLockEventOf({ ...row, baseline_id: "b-1" }), null);
  });
});
