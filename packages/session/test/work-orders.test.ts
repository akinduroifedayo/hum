import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  pmDay,
  pmIsoDay,
  pmTimeWindow,
  startPm,
  stepPm,
} from "../src/pm-schedule.ts";
import { acceptEffect, wasNowOf } from "../src/review.ts";
import { can, type Role, roles } from "../src/roles.ts";
import { emptyPlan } from "../src/schedule.ts";
import {
  allowedMoves,
  isLocked,
  isOpen,
  moveFrom,
  moveReasonProblem,
  nextStatus,
  parseWorkOrderMove,
  type WorkOrderMoveKind,
  type WorkOrderStatus,
  workOrderMoveAction,
  workOrderStatuses,
} from "../src/work-order-lifecycle.ts";
import { defaultTargets } from "../src/work-order-priority.ts";
import {
  applyWorkOrderCommands,
  assetWork,
  assetWorkScope,
  estimatedCostText,
  estimateProblem,
  estimateValue,
  eventKindOf,
  hoursProblem,
  hoursText,
  pmOnTimeWindow,
  stepperOf,
  titleProblem,
  type WorkOrder,
  type WorkOrderEvent,
  workOrderLists,
  workOrderOf,
} from "../src/work-orders.ts";

const may = (role: Role) => (action: Parameters<typeof can>[1]) =>
  can(role, action);
const kinds = (status: WorkOrderStatus, role: Role) =>
  allowedMoves(status, may(role)).map((m) => `${m.kind}→${m.to}`);

describe("work order moves (WO rules 1, 10, 12 and 24)", () => {
  it("goes forward one step at a time from Approved to Closed", () => {
    const path: Array<[WorkOrderStatus, WorkOrderMoveKind, WorkOrderStatus]> = [
      ["approved", "plan", "planned"],
      ["planned", "schedule", "scheduled"],
      ["scheduled", "start", "in_progress"],
      ["in_progress", "complete", "complete"],
      ["complete", "close", "closed"],
    ];
    for (const [from, kind, to] of path)
      assert.equal(nextStatus(from, kind)?.to, to, `${from} ${kind}`);
    assert.equal(nextStatus("approved", "schedule"), null);
    assert.equal(nextStatus("approved", "start"), null);
    assert.equal(nextStatus("scheduled", "close"), null);
  });

  it("moves back one step only from Planned, Scheduled, In progress and Complete, with a reason", () => {
    assert.deepEqual(
      workOrderStatuses.flatMap((s) => {
        const back = nextStatus(s, "back");
        return back ? [`${s}→${back.to}:${back.reason}`] : [];
      }),
      [
        "planned→approved:true",
        "scheduled→planned:true",
        "in_progress→scheduled:true",
        "complete→in_progress:true",
      ],
    );
  });

  it("cancels only before Complete, with a reason, and never reopens a Cancelled one", () => {
    for (const s of [
      "approved",
      "planned",
      "scheduled",
      "in_progress",
    ] as const)
      assert.deepEqual(nextStatus(s, "cancel"), {
        to: "cancelled",
        action: "moveBackOrCancelWorkOrders",
        reason: true,
      });
    for (const s of ["complete", "closed", "cancelled"] as const)
      assert.equal(nextStatus(s, "cancel"), null, s);
    assert.equal(nextStatus("cancelled", "reopen"), null);
  });

  it("reopens a Closed one to In progress with a reason, and nothing else moves a locked one", () => {
    assert.deepEqual(nextStatus("closed", "reopen"), {
      to: "in_progress",
      action: "closeWorkOrders",
      reason: true,
    });
    for (const role of roles) {
      assert.deepEqual(
        kinds("cancelled", role),
        [],
        `${role} on a Cancelled one`,
      );
      assert.ok(
        kinds("closed", role).every((k) => k === "reopen→in_progress"),
        role,
      );
    }
    assert.ok(isLocked("closed") && isLocked("cancelled"));
    assert.ok(!isOpen("cancelled") && isOpen("complete"));
  });

  it("offers each role only the moves its row allows (product lead, 2026-12-05)", () => {
    const table: Record<Role, Record<string, string[]>> = {
      Requester: {},
      Viewer: {},
      Technician: {
        scheduled: ["start→in_progress"],
        in_progress: ["complete→complete"],
      },
      "Team lead": {
        scheduled: ["start→in_progress"],
        in_progress: ["complete→complete"],
      },
      Planner: {
        approved: ["plan→planned", "cancel→cancelled"],
        planned: ["schedule→scheduled", "back→approved", "cancel→cancelled"],
        scheduled: ["start→in_progress", "back→planned", "cancel→cancelled"],
        in_progress: [
          "complete→complete",
          "back→scheduled",
          "cancel→cancelled",
        ],
        complete: ["back→in_progress"],
      },
      Storekeeper: {},
      Supervisor: {
        approved: ["cancel→cancelled"],
        planned: ["back→approved", "cancel→cancelled"],
        scheduled: ["start→in_progress", "back→planned", "cancel→cancelled"],
        in_progress: [
          "complete→complete",
          "back→scheduled",
          "cancel→cancelled",
        ],
        complete: ["close→closed", "back→in_progress"],
        closed: ["reopen→in_progress"],
      },
      Manager: { complete: ["close→closed"], closed: ["reopen→in_progress"] },
      Admin: { complete: ["close→closed"], closed: ["reopen→in_progress"] },
    };
    for (const role of roles)
      for (const status of [
        "approved",
        "planned",
        "scheduled",
        "in_progress",
        "complete",
        "closed",
        "cancelled",
      ] as const)
        assert.deepEqual(
          kinds(status, role),
          table[role][status] ?? [],
          `${role} from ${status}`,
        );
  });

  it("names one role table row per kind of move", () => {
    assert.deepEqual(workOrderMoveAction, {
      plan: "planWorkOrders",
      schedule: "planWorkOrders",
      start: "startAndCompleteWork",
      complete: "startAndCompleteWork",
      close: "closeWorkOrders",
      back: "moveBackOrCancelWorkOrders",
      cancel: "moveBackOrCancelWorkOrders",
      reopen: "closeWorkOrders",
    });
  });

  it("reads a move from the wire only when it is exactly one, with the reason its kind needs", () => {
    assert.deepEqual(parseWorkOrderMove({ kind: "plan", from: "approved" }), {
      kind: "plan",
      from: "approved",
    });
    assert.deepEqual(
      parseWorkOrderMove({ kind: "cancel", from: "planned", reason: "Dup" }),
      { kind: "cancel", from: "planned", reason: "Dup" },
    );
    assert.equal(parseWorkOrderMove({ kind: "cancel", from: "planned" }), null);
    assert.equal(
      parseWorkOrderMove({ kind: "plan", from: "approved", reason: "x" }),
      null,
    );
    assert.equal(parseWorkOrderMove({ kind: "plan", from: "done" }), null);
    assert.equal(parseWorkOrderMove({ kind: "skip", from: "approved" }), null);
    assert.equal(moveReasonProblem("   "), "blank");
    assert.equal(moveReasonProblem("x".repeat(501)), "too_long");
    assert.equal(moveReasonProblem(" Parts arrived damaged "), null);
  });
});

describe("work order fields", () => {
  it("needs a title and reads an estimate in hours", () => {
    assert.equal(titleProblem("  "), "blank");
    assert.equal(titleProblem("Replace drive belt"), null);
    assert.equal(estimateProblem(""), null);
    assert.equal(estimateProblem("2.5"), null);
    assert.equal(estimateProblem("2,25"), null);
    assert.equal(estimateValue("2,25"), 2.25);
    for (const bad of ["0", "-1", "abc", "2.555", "10000"])
      assert.equal(estimateProblem(bad), "not_hours", bad);
    assert.equal(hoursText(2.5), "2.5 h");
    assert.equal(hoursText(3), "3 h");
  });

  it("accepts numeric estimates within the form's precision and range", () => {
    for (const value of [0.01, 1.1, 2.3, 4.35, 9999]) {
      assert.equal(estimateProblem(String(value)), null, String(value));
      assert.equal(hoursProblem(value), null, String(value));
    }
    assert.equal(hoursProblem(null), null);
    for (const invalid of [0, -1, 2.555, 10000, Infinity, NaN])
      assert.equal(hoursProblem(invalid), "not_hours", String(invalid));
  });

  it("reads a work order from a sync row and an API answer alike", () => {
    const row = order({ code: "", estimated_hours: "2.50" as never });
    const read = workOrderOf(row);
    assert.equal(read?.code, null);
    assert.equal(read?.estimated_hours, 2.5);
    assert.equal(workOrderOf({ ...row, status: "done" }), null);
  });

  it("keeps a PM work order's provenance through an API answer", () => {
    const synced = {
      ...order({ asset_id: "00000000-0000-4000-8000-0000000000a1" }),
      pm_id: "00000000-0000-4000-8000-0000000000b1",
      pm_cycle_index: 3,
      pm_due_on: "2026-12-20",
      pm_version: 2,
      pm_tolerance_days: 2,
      pm_code: "PM-0001",
      pm_title: "Inspect drive motor bearings",
    };
    const read = workOrderOf(synced);
    assert.deepEqual(read?.pm, {
      id: "00000000-0000-4000-8000-0000000000b1",
      cycle_index: 3,
      due_on: "2026-12-20",
      version: 2,
      tolerance_days: 2,
      on_time_from: "2026-12-18",
      on_time_through: "2026-12-22",
      group_key: read?.pm?.group_key,
      code: "PM-0001",
      title: "Inspect drive motor bearings",
    });
    assert.deepEqual(
      workOrderOf(JSON.parse(JSON.stringify(read)))?.pm,
      read?.pm,
    );
  });

  it("keeps a route order's PM link, grouped by the location it names", () => {
    const read = workOrderOf({
      ...order(),
      pm_id: "00000000-0000-4000-8000-0000000000b2",
      pm_cycle_index: 1,
      pm_due_on: "2026-12-20",
      pm_version: 1,
      pm_tolerance_days: 2,
    });
    assert.equal(read?.asset_id, null);
    assert.equal(read?.pm?.due_on, "2026-12-20");
    assert.equal(
      read?.pm?.group_key,
      "00000000-0000-4000-8000-0000000000aa:2026-12-14",
    );
  });

  it("shows the days the engine scores on time, also for a window a hair under a whole day (PM rule 7, #1042)", () => {
    const start_day = pmDay("2024-10-01");
    const time = {
      interval_days: 100,
      lead_days: 5,
      start_day,
      tolerance_share: 0.29,
    };
    const due = start_day + 100;
    assert.deepEqual(pmOnTimeWindow(pmIsoDay(due), pmTimeWindow(time)), {
      from: pmIsoDay(due - 29),
      through: pmIsoDay(due + 29),
    });
    const outcome = (day: number) =>
      stepPm(
        startPm(
          {
            kind: "asset",
            mode: "fixed",
            time,
            meter: null,
            asset_ids: ["pump-1"],
          },
          { day: start_day, assets: { "pump-1": "in_service" } },
        ).state,
        { type: "complete", day, window_days: pmTimeWindow(time) },
      ).records.find((r) => r.work_order)?.outcome;
    assert.equal(outcome(due + 29), "on_time");
    assert.equal(outcome(due + 30), "late");
    assert.deepEqual(pmOnTimeWindow("2026-12-20", 0.1 * 7), {
      from: "2026-12-20",
      through: "2026-12-20",
    });
  });
});

const SITE = "00000000-0000-4000-8000-000000000d02";
let n = 0;
function order(over: Partial<WorkOrder> = {}): WorkOrder {
  n++;
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    site_id: SITE,
    code: `WO-${String(n).padStart(4, "0")}`,
    asset_id: null,
    location_id: "00000000-0000-4000-8000-0000000000aa",
    title: `Work ${n}`,
    work_type: "corrective",
    sub_type_id: null,
    description: null,
    estimated_hours: null,
    status: "approved",
    status_since: "2026-12-01T09:00:00.000Z",
    urgency: "normal",
    priority: 3,
    priority_overridden: false,
    target_from: "2026-12-01T09:00:00.000Z",
    finish_by: "2026-12-08T09:00:00.000Z",
    readiness: [],
    created_by: "planner",
    created_at: `2026-12-01T09:${String(n % 60).padStart(2, "0")}:00.000Z`,
    version: 1,
    ...emptyPlan,
    ...over,
  };
}

function event(
  kind: WorkOrderEvent["kind"],
  from: WorkOrderStatus | null,
  to: WorkOrderStatus,
  at: string,
  over: Partial<WorkOrderEvent> = {},
): WorkOrderEvent {
  n++;
  return {
    id: `e${n}`,
    site_id: SITE,
    work_order_id: "w",
    kind,
    from_status: from,
    to_status: to,
    from_priority: null,
    to_priority: null,
    reason: null,
    role: "Planner",
    company_role: false,
    actor_name: "Priya Nair",
    made_at: null,
    made_offline: false,
    created_at: at,
    ...over,
  };
}

describe("status history", () => {
  it("dates each step it reached, and a move back clears the steps after", () => {
    const events = [
      event("created", null, "approved", "2026-12-01T09:12:00Z"),
      event("moved", "approved", "planned", "2026-12-01T10:00:00Z"),
      event("moved", "planned", "scheduled", "2026-12-02T08:00:00Z"),
      event("moved_back", "scheduled", "planned", "2026-12-02T09:00:00Z", {
        reason: "Shift changed",
      }),
    ];
    assert.deepEqual(
      stepperOf("planned", events).map((s) => [s.status, s.state, s.at]),
      [
        ["approved", "done", "2026-12-01T09:12:00Z"],
        ["planned", "current", "2026-12-02T09:00:00Z"],
        ["scheduled", "future", null],
        ["in_progress", "future", null],
        ["complete", "future", null],
        ["closed", "future", null],
      ],
    );
  });

  it("dates an offline step by when the device made it, unless the device clock was ahead", () => {
    const events = [
      event("created", null, "approved", "2026-12-01T09:00:00Z"),
      event("moved", "approved", "planned", "2026-12-01T12:00:00Z", {
        made_at: "2026-12-01T10:30:00Z",
        made_offline: true,
      }),
      event("moved", "planned", "scheduled", "2026-12-01T13:00:00Z", {
        made_at: "2026-12-01T15:00:00Z",
      }),
    ];
    const steps = stepperOf("scheduled", events);
    assert.equal(steps[1]?.at, "2026-12-01T10:30:00Z");
    assert.equal(steps[2]?.at, "2026-12-01T13:00:00Z");
  });

  it("shows a Cancelled one where it was, with no current step", () => {
    const events = [
      event("created", null, "approved", "2026-12-01T09:00:00Z"),
      event("moved", "approved", "planned", "2026-12-01T10:00:00Z"),
      event("cancelled", "planned", "cancelled", "2026-12-01T11:00:00Z", {
        reason: "Duplicate",
      }),
    ];
    assert.deepEqual(
      stepperOf("cancelled", events).map((s) => s.state),
      ["done", "done", "future", "future", "future", "future"],
    );
  });

  it("names each change's kind the way the database does", () => {
    assert.equal(eventKindOf("approved", "planned"), "moved");
    assert.equal(eventKindOf("scheduled", "planned"), "moved_back");
    assert.equal(eventKindOf("complete", "in_progress"), "moved_back");
    assert.equal(eventKindOf("closed", "in_progress"), "reopened");
    assert.equal(eventKindOf("planned", "cancelled"), "cancelled");
    assert.equal(eventKindOf("complete", "closed"), "closed");
  });
});

describe("lists", () => {
  it("keeps Closed and Cancelled out of open work, sorted by priority, then newest", () => {
    const a = order({ status: "approved", priority: 1 });
    const b = order({ status: "in_progress", priority: 3 });
    const e = order({ status: "approved", priority: 3 });
    const c = order({
      status: "closed",
      status_since: "2026-12-03T00:00:00Z",
    });
    const d = order({
      status: "cancelled",
      status_since: "2026-12-04T00:00:00Z",
    });
    const lists = workOrderLists([b, c, e, a, d]);
    assert.deepEqual(
      lists.open.map((w) => w.id),
      [a.id, e.id, b.id],
    );
    assert.deepEqual(
      lists.closed.map((w) => w.id),
      [d.id, c.id],
    );
  });

  it("puts open work of the same priority in scheduled day order, unscheduled last (#157)", () => {
    const later = order({ priority: 2, scheduled_day: "2026-12-04" });
    const none = order({ priority: 2 });
    const sooner = order({ priority: 2, scheduled_day: "2026-12-03" });
    const urgent = order({ priority: 1 });
    assert.deepEqual(
      workOrderLists([none, later, sooner, urgent]).open.map((w) => w.id),
      [urgent.id, sooner.id, later.id, none.id],
    );
  });

  it("narrows open work and history to this machine without losing child work", () => {
    const motor = "00000000-0000-4000-8000-0000000000b1";
    const fan = "00000000-0000-4000-8000-0000000000b2";
    const bearing = order({ asset_id: motor });
    const belt = order({ asset_id: motor, status: "closed" });
    const check = order({ asset_id: fan });
    const repair = order({ asset_id: fan, status: "cancelled" });
    const lists = { open: [check, bearing], history: [belt, repair] };
    assert.deepEqual(assetWorkScope(lists, motor), {
      open: [bearing],
      history: [belt],
    });
    assert.deepEqual(assetWorkScope(lists, null), {
      open: [check, bearing],
      history: [belt, repair],
    });
    assert.deepEqual(
      assetWorkScope({ open: [check], history: [repair] }, motor),
      { open: [], history: [] },
    );
  });

  it("lists an asset's open work and history, its child assets included", () => {
    const motor = "00000000-0000-4000-8000-0000000000b1";
    const child = "00000000-0000-4000-8000-0000000000b2";
    const open = order({ asset_id: motor });
    const childWork = order({ asset_id: child, status: "scheduled" });
    const done = order({ asset_id: motor, status: "closed" });
    const elsewhere = order({ asset_id: null });
    const work = assetWork(
      [open, childWork, done, elsewhere],
      new Set([motor, child]),
    );
    assert.deepEqual(
      work.open.map((w) => w.id).sort(),
      [open.id, childWork.id].sort(),
    );
    assert.deepEqual(
      work.history.map((w) => w.id),
      [done.id],
    );
  });
});

describe("a phone's queued commands", () => {
  it("shows a queued hold, resume and undo the way Hum will: back only to the status it left (#158)", () => {
    const w = order({ status: "in_progress" });
    const h1 = "00000000-0000-4000-8000-0000000000e1";
    const h2 = "00000000-0000-4000-8000-0000000000e2";
    const reasons = [
      {
        key: "parts",
        name: "Waiting for parts",
        retired_at: null,
        retired_by: null,
        icon_key: null,
      },
    ];
    const hold = (hold_id: string) => ({
      kind: "hold" as const,
      from: "in_progress" as const,
      hold_id,
      reason_key: "parts",
      note: " Filter on back order ",
    });
    const actor = { name: "Dana Reyes", role: "Technician" as const };
    const at = (m: number) =>
      `2026-12-09T09:${String(m).padStart(2, "0")}:00.000Z`;
    const held = applyWorkOrderCommands(
      [w],
      [
        { work_order_id: w.id, change_id: "c1", command: hold(h1), at: at(12) },
        {
          work_order_id: w.id,
          change_id: "c2",
          command: { kind: "resume", hold_id: h1 },
          at: at(20),
        },
        { work_order_id: w.id, change_id: "c3", command: hold(h2), at: at(30) },
        {
          work_order_id: w.id,
          change_id: "c4",
          command: { kind: "undo_hold", hold_id: h2 },
          at: at(31),
        },
        {
          work_order_id: w.id,
          change_id: "c5",
          command: { kind: "resume", hold_id: h2 },
          at: at(32),
        },
      ],
      actor,
      defaultTargets,
      { reasons, holds: [], personId: "00000000-0000-4000-8000-00000000da0a" },
    );
    assert.equal(held.orders[0]?.status, "in_progress");
    assert.deepEqual(
      held.events.map((e) => [e.id, e.kind, e.to_status, e.reason]),
      [
        ["c1", "held", "on_hold", "Waiting for parts"],
        ["c2", "resumed", "in_progress", null],
        ["c3", "held", "on_hold", "Waiting for parts"],
        ["c4", "hold_undone", "in_progress", null],
      ],
    );
    assert.deepEqual(
      held.holds.map((h) => [h.id, h.end_kind, h.note, h.pending]),
      [
        [h1, "resumed", "Filter on back order", true],
        [h2, "undone", "Filter on back order", true],
      ],
    );
    assert.equal(eventKindOf("in_progress", "on_hold"), "held");
  });

  it("shows each move the way Hum will, dated on the device, and skips one that no longer fits", () => {
    const w = order({ status: "approved" });
    const shown = applyWorkOrderCommands(
      [w],
      [
        {
          work_order_id: w.id,
          change_id: "c1",
          command: moveFrom("approved", "plan"),
          at: "2026-12-01T10:00:00.000Z",
        },
        {
          work_order_id: w.id,
          change_id: "c2",
          command: moveFrom("approved", "plan"),
          at: "2026-12-01T10:01:00.000Z",
        },
        {
          work_order_id: w.id,
          change_id: "c3",
          command: moveFrom("planned", "cancel", " Not needed "),
          at: "2026-12-01T10:02:00.000Z",
        },
      ],
      { name: "Priya Nair", role: "Planner" },
      defaultTargets,
    );
    assert.equal(shown.orders[0]?.status, "cancelled");
    assert.deepEqual(
      shown.events.map((e) => [e.id, e.kind, e.reason, e.made_offline]),
      [
        ["c1", "moved", null, true],
        ["c3", "cancelled", "Not needed", true],
      ],
    );
  });

  it("takes a queued Back to Planned off its day and shift, as Hum will (#144)", () => {
    const w = order({
      status: "scheduled",
      scheduled_day: "2026-12-03",
      scheduled_shift_id: "00000000-0000-4000-8000-0000000000d1",
      scheduled_start_time: "07:30",
      lead_id: "00000000-0000-4000-8000-00000000da0a",
    });
    const shown = applyWorkOrderCommands(
      [w],
      [
        {
          work_order_id: w.id,
          change_id: "c1",
          command: moveFrom("scheduled", "back", "Parts late"),
          at: "2026-12-02T10:00:00.000Z",
        },
      ],
      { name: "Priya Nair", role: "Planner" },
      defaultTargets,
    );
    const back = shown.orders[0];
    assert.equal(back?.status, "planned");
    assert.equal(back?.scheduled_day, null);
    assert.equal(back?.scheduled_shift_id, null);
    assert.equal(back?.scheduled_start_time, null);
    assert.equal(back?.lead_id, w.lead_id);
  });

  it("shows a priority change with its new finish by, from the same start, and skips a stale or locked one", () => {
    const w = order({ priority: 2, target_from: "2026-12-01T09:00:00.000Z" });
    const closed = order({ priority: 2, status: "closed" });
    const shown = applyWorkOrderCommands(
      [w, closed],
      [
        {
          work_order_id: w.id,
          change_id: "p1",
          command: { kind: "priority", from: 2, to: 1, reason: " Line down " },
          at: "2026-12-01T11:00:00.000Z",
        },
        {
          work_order_id: w.id,
          change_id: "p2",
          command: { kind: "priority", from: 2, to: 4, reason: "Stale" },
          at: "2026-12-01T11:01:00.000Z",
        },
        {
          work_order_id: closed.id,
          change_id: "p3",
          command: { kind: "priority", from: 2, to: 1, reason: "Locked" },
          at: "2026-12-01T11:02:00.000Z",
        },
      ],
      { name: "Priya Nair", role: "Planner" },
      { ...defaultTargets, 1: 6 * 60 },
    );
    const [changed, untouched] = shown.orders;
    assert.equal(changed?.priority, 1);
    assert.equal(changed?.priority_overridden, true);
    assert.equal(changed?.finish_by, "2026-12-01T15:00:00.000Z");
    assert.equal(untouched?.priority, 2);
    assert.deepEqual(
      shown.events.map((e) => [
        e.id,
        e.kind,
        e.from_priority,
        e.to_priority,
        e.to_status,
        e.reason,
      ]),
      [["p1", "priority_changed", 2, 1, null, "Line down"]],
    );
  });
});

describe("late entries on work orders (WO rule 18)", () => {
  it("reopens a Closed one and attaches to a Cancelled one with its status unchanged", () => {
    const closed = { late_reason: "closed", table_name: "work_order" } as const;
    const cancelled = {
      late_reason: "cancelled",
      table_name: "work_order",
    } as const;
    assert.equal(acceptEffect(closed, "closed"), "reopen_then_apply");
    assert.equal(acceptEffect(closed, "in_progress"), "apply");
    assert.equal(acceptEffect(cancelled, "cancelled"), "attach_as_note");
    assert.equal(acceptEffect(closed, "cancelled"), "attach_as_note");
  });

  it("attaches to a work order on a Retired asset, even a Closed one, and never reopens it (#177, #153)", () => {
    const on = (table_name: string) =>
      ({ late_reason: "retired", table_name }) as const;
    assert.equal(acceptEffect(on("work_order_time"), "closed"), "attach");
    assert.equal(acceptEffect(on("media"), "closed"), "attach");
    // The rest is a note, labelled "Keep as note (fields unchanged)".
    assert.equal(acceptEffect(on("work_order"), "closed"), "keep_as_note");
    assert.equal(
      acceptEffect(on("work_order_closeout"), "in_progress"),
      "keep_as_note",
    );
    assert.equal(
      acceptEffect(on("checklist_result"), "closed"),
      "keep_as_note",
    );
    // An asset's own fields stay a note, as before (#57).
    assert.equal(acceptEffect(on("asset"), "retired"), "keep_as_note");
  });

  it("applies an entry made before Complete was seen, after a reopen once Closed (#177)", () => {
    const completed = {
      late_reason: "completed",
      table_name: "work_order_closeout",
    } as const;
    assert.equal(acceptEffect(completed, "complete"), "apply");
    assert.equal(acceptEffect(completed, "closed"), "reopen_then_apply");
    assert.equal(acceptEffect(completed, "cancelled"), "attach_as_note");
  });

  it("attaches time and files to a Cancelled work order with the status unchanged (#177)", () => {
    const time = {
      late_reason: "cancelled",
      table_name: "work_order_time",
    } as const;
    assert.equal(acceptEffect(time, "cancelled"), "attach");
    assert.equal(acceptEffect(time, "closed"), "reopen_then_apply");
    const file = { late_reason: "cancelled", table_name: "media" } as const;
    assert.equal(acceptEffect(file, "cancelled"), "attach");
    assert.equal(
      acceptEffect(
        { late_reason: "access_ended", table_name: "media" },
        "in_progress",
      ),
      "apply",
    );
  });

  it("shows a late file as what it is, never its digest or parts (#177)", () => {
    const entry = {
      table_name: "media",
      op: "create",
      fields: { kind: "recording", digest: "ab12", part_count: 3 },
      late_was: null,
    } as unknown as Parameters<typeof wasNowOf>[0];
    assert.deepEqual(wasNowOf(entry), [
      { field: "File", was: null, now: "Recording attached" },
    ]);
  });

  it("shows a late status move as Was and Now", () => {
    const entry = {
      table_name: "work_order",
      op: "command",
      fields: { kind: "start", from: "scheduled" },
      late_was: { status: "closed" },
    } as unknown as Parameters<typeof wasNowOf>[0];
    assert.deepEqual(wasNowOf(entry), [
      { field: "Status", was: "Closed", now: "In progress" },
    ]);
  });

  it("shows a late priority change as Was and Now", () => {
    const entry = {
      table_name: "work_order",
      op: "command",
      fields: { kind: "priority", from: 3, to: 1, reason: "Line down" },
      late_was: { status: "scheduled", priority: 3 },
    } as unknown as Parameters<typeof wasNowOf>[0];
    assert.deepEqual(wasNowOf(entry), [
      { field: "Priority", was: "Priority 3", now: "Priority 1" },
    ]);
  });
});

describe("an estimated cost as money (#1469)", () => {
  it("shows every saved cent in any site currency, and no cents on a whole amount", () => {
    const shown = (currency: string, amounts: number[]) =>
      amounts.map((amount) =>
        estimatedCostText(currency, amount).replace(/[^\d.,]/g, ""),
      );
    assert.deepEqual(shown("USD", [438.27, 438.5, 4850, 0, 9_999_999_999.99]), [
      "438.27",
      "438.50",
      "4,850",
      "0",
      "9,999,999,999.99",
    ]);
    assert.deepEqual(shown("JPY", [438.27, 438.5, 4850, 0]), [
      "438.27",
      "438.5",
      "4,850",
      "0",
    ]);
    assert.deepEqual(shown("KWD", [438.27, 4850]), ["438.270", "4,850"]);
  });
});
