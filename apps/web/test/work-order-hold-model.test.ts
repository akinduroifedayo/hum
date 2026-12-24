import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  Action,
  Role,
  SiteCrew,
  SitePerson,
  WorkOrder,
  WorkOrderDetail,
  WorkOrderHold,
  WorkOrderTime,
} from "@hum/session";
import { can, DEFAULT_HOLD_REASONS, type HoldReason } from "@hum/session";
import {
  formatDuration,
  holdFailureMessage,
  holdPanelOf,
  mayHoldOrder,
  mayLogTimeOnOrder,
  mayResumeOrder,
  parseManualTimeInput,
  stoppedTimersWarning,
  timeStripOf,
} from "../src/work-order-hold-model.ts";
import { createWorkOrdersApi } from "../src/work-orders-api.ts";

const SITE = "00000000-0000-4000-8000-000000000001";
const WO = "00000000-0000-4000-8000-000000000010";
const DANA = "00000000-0000-4000-8000-000000000101";
const MARCO = "00000000-0000-4000-8000-000000000102";
const OTHER = "00000000-0000-4000-8000-000000000103";
const HOLD = "00000000-0000-4000-8000-000000000201";

const people: Pick<SitePerson, "id" | "name">[] = [
  { id: DANA, name: "Dana Reyes" },
  { id: MARCO, name: "Marco Vélez" },
  { id: OTHER, name: "Ahmed Siddiqui" },
];

const crews: Pick<SiteCrew, "id" | "member_ids">[] = [];

const mayOf = (roles: readonly Role[]) => (action: Action) =>
  roles.some((r) => can(r, action));

function makeOrder(overrides: Partial<WorkOrder> = {}): WorkOrder {
  return {
    id: WO,
    site_id: SITE,
    code: "WO-1039",
    asset_id: null,
    location_id: "00000000-0000-4000-8000-000000000002",
    title: "Replace worn suction valve",
    work_type: "corrective",
    sub_type_id: null,
    description: null,
    estimated_hours: 3,
    status: "in_progress",
    status_since: "2026-12-06T08:00:00.000Z",
    urgency: "normal",
    priority: 2,
    priority_overridden: false,
    target_from: "2026-12-05T08:00:00.000Z",
    finish_by: "2026-12-06T08:00:00.000Z",
    lead_id: DANA,
    assignee_ids: [MARCO],
    crew_id: null,
    scheduled_day: "2026-12-06",
    scheduled_shift_id: null,
    scheduled_start_time: null,
    readiness: [],
    follow_up_of: null,
    created_by: DANA,
    created_at: "2026-12-05T08:00:00.000Z",
    version: 3,
    ...overrides,
  };
}

function makeHold(overrides: Partial<WorkOrderHold> = {}): WorkOrderHold {
  return {
    id: HOLD,
    site_id: SITE,
    work_order_id: WO,
    reason_key: "parts",
    reason: "Waiting for parts",
    note: "Supplier ETA 14:00",
    from_status: "in_progress",
    started_at: "2026-12-06T10:00:00.000Z",
    held_by_name: "Dana Reyes",
    ended_at: null,
    end_kind: null,
    ended_by: null,
    ended_by_name: null,
    created_by: DANA,
    created_at: "2026-12-06T10:00:00.000Z",
    version: 1,
    ...overrides,
  };
}

function makeTime(overrides: Partial<WorkOrderTime> = {}): WorkOrderTime {
  return {
    id: "00000000-0000-4000-8000-000000000301",
    site_id: SITE,
    work_order_id: WO,
    person_id: DANA,
    kind: "start",
    started_at: "2026-12-06T08:00:00.000Z",
    ended_at: null,
    hold_id: null,
    stop_reason: null,
    created_by: DANA,
    created_at: "2026-12-06T08:00:00.000Z",
    ...overrides,
  };
}

describe("work-order-hold-model", () => {
  it("formats durations", () => {
    assert.equal(formatDuration(0), "0 min");
    assert.equal(formatDuration(32 * 60_000), "32 min");
    assert.equal(formatDuration(2 * 3_600_000), "2 h");
    assert.equal(formatDuration((3 * 60 + 15) * 60_000), "3 h 15 min");
  });

  it("enforces Compass #158 hold, resume, and time-logging permissions", () => {
    const inProgress = makeOrder({ status: "in_progress" });
    const approved = makeOrder({ status: "approved" });
    const held = makeOrder({ status: "on_hold" });
    const closed = makeOrder({ status: "closed" });
    const open = makeHold({ from_status: "in_progress" });

    // Assigned technician can hold/resume In progress and log time.
    const dana = { id: DANA, roles: ["Technician"] as Role[] };
    assert.equal(
      mayHoldOrder(inProgress, dana, mayOf(dana.roles), crews),
      true,
    );
    assert.equal(mayHoldOrder(approved, dana, mayOf(dana.roles), crews), false);
    assert.equal(
      mayResumeOrder(held, open, dana, mayOf(dana.roles), crews),
      true,
    );
    assert.equal(mayLogTimeOnOrder(inProgress, dana, crews), true);
    assert.equal(mayLogTimeOnOrder(closed, dana, crews), false);

    // Unassigned technician cannot hold, resume, or log time on assigned work.
    const other = { id: OTHER, roles: ["Technician"] as Role[] };
    assert.equal(
      mayHoldOrder(inProgress, other, mayOf(other.roles), crews),
      false,
    );
    assert.equal(
      mayResumeOrder(held, open, other, mayOf(other.roles), crews),
      false,
    );
    assert.equal(mayLogTimeOnOrder(inProgress, other, crews), false);

    // Planner can hold Approved/Planned.
    const planner = { id: OTHER, roles: ["Planner"] as Role[] };
    assert.equal(
      mayHoldOrder(approved, planner, mayOf(planner.roles), crews),
      true,
    );
  });

  it("derives HoldPanelView and separate TimeStripView for held work", () => {
    const detail: WorkOrderDetail = {
      work_order: makeOrder({ status: "on_hold" }),
      events: [],
      media: [],
      holds: [makeHold()],
      time: [
        makeTime({
          id: "00000000-0000-4000-8000-000000000301",
          person_id: DANA,
          kind: "start",
          started_at: "2026-12-06T08:00:00.000Z",
        }),
        makeTime({
          id: "00000000-0000-4000-8000-000000000302",
          person_id: DANA,
          kind: "stop",
          started_at: null,
          ended_at: "2026-12-06T10:00:00.000Z",
          hold_id: HOLD,
          stop_reason: "hold",
        }),
        makeTime({
          id: "00000000-0000-4000-8000-000000000303",
          person_id: MARCO,
          kind: "manual",
          started_at: "2026-12-06T08:30:00.000Z",
          ended_at: "2026-12-06T09:30:00.000Z",
        }),
      ],
      late_time: [],
      closeout: null,
      late_closeout: [],
    };
    const now = "2026-12-06T12:30:00.000Z";
    const viewer = {
      id: DANA,
      name: "Dana Reyes",
      roles: ["Technician"] as Role[],
    };

    const panel = holdPanelOf(
      detail,
      DEFAULT_HOLD_REASONS,
      viewer,
      mayOf(viewer.roles),
      crews,
      "UTC",
      now,
    );
    assert.ok(panel);
    assert.equal(panel.reason, "Waiting for parts");
    assert.equal(panel.icon, "part");
    assert.equal(panel.duration, "2 h 30 min");
    assert.equal(panel.note, "Supplier ETA 14:00");
    assert.equal(panel.canResume, true);
    assert.equal(
      panel.resumeConsequence,
      "Back to In progress · both timers stay stopped",
    );

    const strip = timeStripOf(detail, viewer, people, crews, "UTC", now);
    assert.equal(strip.workedText, "3 h");
    assert.equal(strip.heldText, "2 h 30 min");
    assert.equal(strip.timersStopped, true);
    assert.equal(strip.people.length, 2);
    assert.equal(strip.people[0]?.isViewer, true);
    assert.equal(strip.people[0]?.duration, "2 h");
    assert.equal(strip.people[1]?.name, "Marco Vélez");
    assert.equal(strip.people[1]?.duration, "1 h");
    assert.equal(strip.myTimer.canStart, false);
    assert.ok(
      strip.myTimer.stoppedByHoldLine?.includes("put on hold by Dana Reyes"),
    );
  });

  it("shows the icon the held reason's Admin picked, else its key's or hold (#356)", () => {
    const viewer = { id: DANA, roles: ["Technician"] as Role[] };
    const now = "2026-12-06T12:30:00.000Z";
    const crane: HoldReason = {
      key: "r-crane",
      name: "Waiting for crane",
      retired_at: "2026-12-06T11:00:00.000Z",
      retired_by: DANA,
      icon_key: "vendor",
    };
    const panelFor = (reasonKey: string, reasons: readonly HoldReason[]) => {
      const detail: WorkOrderDetail = {
        work_order: makeOrder({ status: "on_hold" }),
        events: [],
        media: [],
        holds: [makeHold({ reason_key: reasonKey, reason: "Held" })],
        time: [],
        late_time: [],
        closeout: null,
        late_closeout: [],
      };
      return holdPanelOf(
        detail,
        reasons,
        viewer,
        mayOf(viewer.roles),
        crews,
        "UTC",
        now,
      );
    };
    // A retired reason keeps its picked icon on the hold that gave it.
    assert.equal(panelFor("r-crane", [crane])?.icon, "vendor");
    // No picked icon: the starter key's, else hold, listed or not.
    assert.equal(
      panelFor("r-crane", [{ ...crane, icon_key: null }])?.icon,
      "hold",
    );
    assert.equal(panelFor("machine_access", [])?.icon, "machine-access");
    assert.equal(panelFor("r-gone", [crane])?.icon, "hold");
  });

  it("counts the viewer's running timer from when they started it", () => {
    const viewer = {
      id: DANA,
      name: "Dana Reyes",
      roles: ["Technician"] as Role[],
    };
    const at = (now: string, person_id = DANA) =>
      timeStripOf(
        {
          work_order: makeOrder({ status: "in_progress" }),
          events: [],
          media: [],
          holds: [],
          time: [
            makeTime({
              person_id,
              kind: "start",
              started_at: "2026-12-06T08:00:00.000Z",
            }),
          ],
          late_time: [],
          closeout: null,
          late_closeout: [],
        },
        viewer,
        people,
        crews,
        "UTC",
        now,
      ).myTimer.runningFor;
    assert.equal(at("2026-12-06T08:42:30.000Z"), "42 min");
    assert.equal(at("2026-12-06T09:20:00.000Z"), "1 h 20 min");
    assert.equal(at("2026-12-06T09:20:00.000Z", MARCO), null);
  });

  it("names running timers that will stop when putting on hold", () => {
    const detail: WorkOrderDetail = {
      work_order: makeOrder({ status: "in_progress" }),
      events: [],
      media: [],
      holds: [],
      time: [
        makeTime({ person_id: DANA, kind: "start" }),
        makeTime({
          id: "00000000-0000-4000-8000-000000000304",
          person_id: MARCO,
          kind: "start",
        }),
      ],
      late_time: [],
      closeout: null,
      late_closeout: [],
    };
    const warn = stoppedTimersWarning(
      detail,
      { id: DANA, name: "Dana Reyes" },
      people,
      "UTC",
      "2026-12-06T13:12:00.000Z",
    );
    assert.equal(warn.count, 2);
    assert.equal(warn.includesViewer, true);
    assert.equal(warn.text, "Your timer and Marco Vélez’s stop at 13:12.");
  });

  it("validates manual time input and maps failures", () => {
    const now = "2026-12-06T12:00:00.000Z";
    const ok = parseManualTimeInput("1", "30", now, "overtime");
    assert.ok(ok);
    assert.equal(ok.duration, "1 h 30 min");
    assert.deepEqual(ok.entry, {
      kind: "manual",
      started_at: "2026-12-06T10:30:00.000Z",
      ended_at: now,
      category: "overtime",
    });

    assert.equal(parseManualTimeInput("0", "0", now, "overtime"), null);
    assert.equal(parseManualTimeInput("24", "1", now, "overtime"), null);

    assert.equal(parseManualTimeInput("1", "2.5", now, "overtime"), null);

    assert.ok(
      holdFailureMessage({ error: "no_connection" }).includes("No connection"),
    );
    assert.ok(
      holdFailureMessage({ error: "work_order_hold_reason_invalid" }).includes(
        "no longer offered",
      ),
    );
  });
});

it("reads live site categories and sends the selected key when stopping", async () => {
  const normal = {
    key: "normal",
    name: "Standard",
    multiplier: "1",
    retired_at: null,
    retired_by: null,
  };
  const travel = { ...normal, key: "travel", name: "Travel" };
  const standby = {
    ...normal,
    key: "standby",
    name: "Standby",
    multiplier: "1.25",
  };
  const retired = { ...travel, retired_at: "2026-12-06T00:00:00.000Z" };
  const api = createWorkOrdersApi(async (url, init) => {
    if (init?.method === "GET") {
      assert.equal(url, `/api/sites/${SITE}/time-categories`);
      return Response.json({ categories: [normal, retired, standby] });
    }
    assert.equal(url, `/api/work-orders/${WO}/time`);
    assert.equal(init?.method, "POST");
    assert.deepEqual(JSON.parse(String(init?.body)), {
      kind: "stop",
      reason: "stopped_by_me",
      category: "standby",
    });
    return Response.json({
      detail: {
        work_order: makeOrder(),
        events: [],
        media: [],
        time: [],
        holds: [],
        late_time: [],
      },
    });
  });

  const categories = await api.timeCategories(SITE);
  assert.deepEqual(categories, { ok: true, value: [normal, standby] });
  const saved = await api.logTime(WO, {
    kind: "stop",
    reason: "stopped_by_me",
    category: standby.key,
  });
  assert.ok(saved.ok);

  const bad = createWorkOrdersApi(async () =>
    Response.json({ categories: [retired] }),
  );
  assert.deepEqual(await bad.timeCategories(SITE), {
    ok: false,
    error: { error: "server_error", status: 200 },
  });
});
