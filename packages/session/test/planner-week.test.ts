import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildPlannerWeek,
  capacityRatioText,
  dayAgendaOf,
  defaultAgendaDay,
  excessDeltaText,
  formatOffShiftCrews,
  isoWeekNumber,
  overCapacityText,
  previewPlacement,
  type SiteCrew,
  type SiteShift,
  shiftWeek,
  type WorkOrder,
  weekRangeLabel,
  weekStartOf,
} from "../src/index.ts";

const SHIFT_DAY_A: SiteShift = {
  id: "s-day-a",
  site_id: "site-1",
  name: "Day",
  start_time: "06:00",
  end_time: "18:00",
  rotation_kind: "weekly",
  days_of_week: [1, 2, 3, 4],
  cycle_pattern: null,
  effective_on: "2026-11-30",
  archived_at: null,
  version: 1,
};

const SHIFT_NIGHT_B: SiteShift = {
  id: "s-night-b",
  site_id: "site-1",
  name: "Night",
  start_time: "18:00",
  end_time: "06:00",
  rotation_kind: "weekly",
  days_of_week: [1, 2, 3, 4],
  cycle_pattern: null,
  effective_on: "2026-11-30",
  archived_at: null,
  version: 1,
};

const SHIFT_DAY_C: SiteShift = {
  id: "s-day-c",
  site_id: "site-1",
  name: "Day C",
  start_time: "06:00",
  end_time: "18:00",
  rotation_kind: "weekly",
  days_of_week: [4, 5, 6, 7],
  cycle_pattern: null,
  effective_on: "2026-11-30",
  archived_at: null,
  version: 1,
};

const SHIFT_NIGHT_D: SiteShift = {
  id: "s-night-d",
  site_id: "site-1",
  name: "Night D",
  start_time: "18:00",
  end_time: "06:00",
  rotation_kind: "weekly",
  days_of_week: [4, 5, 6, 7],
  cycle_pattern: null,
  effective_on: "2026-11-30",
  archived_at: null,
  version: 1,
};

const CREWS: SiteCrew[] = [
  {
    id: "c-a",
    site_id: "site-1",
    name: "Crew A",
    shift_id: SHIFT_DAY_A.id,
    member_ids: ["p-1"],
    archived_at: null,
    version: 1,
  },
  {
    id: "c-b",
    site_id: "site-1",
    name: "Crew B",
    shift_id: SHIFT_NIGHT_B.id,
    member_ids: ["p-2"],
    archived_at: null,
    version: 1,
  },
  {
    id: "c-c",
    site_id: "site-1",
    name: "Crew C",
    shift_id: SHIFT_DAY_C.id,
    member_ids: ["p-3"],
    archived_at: null,
    version: 1,
  },
  {
    id: "c-d",
    site_id: "site-1",
    name: "Crew D",
    shift_id: SHIFT_NIGHT_D.id,
    member_ids: ["p-4"],
    archived_at: null,
    version: 1,
  },
];

function makeOrder(overrides: Partial<WorkOrder>): WorkOrder {
  return {
    id: "wo-1",
    site_id: "site-1",
    code: "WO-1001",
    asset_id: "a-1",
    location_id: "loc-1",
    follow_up_of: null,
    title: "Inspect belt",
    work_type: "corrective",
    sub_type_id: null,
    description: null,
    estimated_hours: 4,
    urgency: "normal",
    priority: 3,
    priority_overridden: false,
    target_from: "2026-12-07T00:00:00Z",
    finish_by: "2026-12-14T00:00:00Z",
    status: "planned",
    status_since: "2026-12-07T00:00:00Z",
    lead_id: null,
    assignee_ids: [],
    crew_id: null,
    scheduled_day: null,
    scheduled_shift_id: null,
    scheduled_start_time: null,
    readiness: [],
    created_at: "2026-12-06T00:00:00Z",
    created_by: "p-1",
    version: 1,
    ...overrides,
  };
}

describe("planner-week model (#174)", () => {
  it("computes ISO week start, number, and range label", () => {
    assert.equal(weekStartOf("2026-12-09"), "2026-12-07");
    assert.equal(isoWeekNumber("2026-12-07"), 50);
    assert.equal(weekRangeLabel("2026-12-07"), "Wk 50 · Dec 7–13");
    assert.equal(shiftWeek("2026-12-07", 1), "2026-12-14");
    assert.equal(shiftWeek("2026-12-07", -1), "2026-11-30");
  });

  it("calculates Wednesday overload, crew deltas, off-shift line, and grouped PMs", () => {
    const orders: WorkOrder[] = [
      // Wednesday Crew A: two PMs on same asset P-218 totaling 14h over 12h shift (+2h)
      makeOrder({
        id: "wo-pm1",
        code: "WO-1061",
        asset_id: "p-218",
        title: "Transfer pump lubrication",
        work_type: "preventive",
        estimated_hours: 6,
        status: "scheduled",
        crew_id: "c-a",
        scheduled_day: "2026-12-09",
        scheduled_shift_id: SHIFT_DAY_A.id,
      }),
      makeOrder({
        id: "wo-pm2",
        code: "WO-1062",
        asset_id: "p-218",
        title: "Transfer pump seal check",
        work_type: "preventive",
        estimated_hours: 8,
        status: "scheduled",
        crew_id: "c-a",
        scheduled_day: "2026-12-09",
        scheduled_shift_id: SHIFT_DAY_A.id,
      }),
      // Wednesday Crew B: 13h over 12h shift (+1h), Not ready · Parts kitted
      makeOrder({
        id: "wo-1081",
        code: "WO-1081",
        title: "Shaft seal",
        estimated_hours: 13,
        status: "scheduled",
        crew_id: "c-b",
        scheduled_day: "2026-12-09",
        scheduled_shift_id: SHIFT_NIGHT_B.id,
        readiness: [
          {
            check: "parts_kitted",
            met: false,
            note: null,
            applied_by_name: "Priya",
            applied_by_role: "Planner",
            applied_at: "2026-12-06T00:00:00Z",
            marked_by: null,
            marked_by_name: null,
            marked_by_role: null,
            marked_at: null,
          },
        ],
      }),
      // Backlog: one Approved (not ready), one Planned (ready)
      makeOrder({
        id: "wo-1052",
        code: "WO-1052",
        title: "Replace conveyor tensioner",
        estimated_hours: 5,
        status: "approved",
        readiness: [
          {
            check: "permit_or_lockout",
            met: false,
            note: null,
            applied_by_name: "Priya",
            applied_by_role: "Planner",
            applied_at: "2026-12-06T00:00:00Z",
            marked_by: null,
            marked_by_name: null,
            marked_by_role: null,
            marked_at: null,
          },
        ],
      }),
      makeOrder({
        id: "wo-1055",
        code: "WO-1055",
        title: "Inspect infeed guard",
        estimated_hours: 4,
        status: "planned",
      }),
    ];

    const week = buildPlannerWeek({
      weekStart: "2026-12-07",
      orders,
      shifts: [SHIFT_DAY_A, SHIFT_NIGHT_B, SHIFT_DAY_C, SHIFT_NIGHT_D],
      crews: CREWS,
      assets: [{ id: "p-218", code: "P-218", name: "Transfer pump" }],
    });

    assert.equal(week.availableHours, 192);
    assert.equal(week.plannedHours, 27);
    assert.equal(week.backlogAll.length, 2);
    assert.equal(week.backlogHours, 9);

    const wed = week.days[2];
    assert.equal(wed?.day, "2026-12-09");
    assert.equal(
      capacityRatioText(wed?.plannedHours ?? 0, wed?.availableHours ?? 0),
      "27 / 24 h",
    );
    assert.equal(overCapacityText(wed?.excessHours ?? 0), "3 h over");
    assert.equal(wed?.overloaded, true);

    assert.equal(defaultAgendaDay(week, "2026-12-07"), "2026-12-09");

    const agenda = dayAgendaOf(week, "2026-12-09");
    assert.equal(agenda.workingCrews.length, 2);
    assert.equal(agenda.workingCrews[0]?.name, "Crew A");
    assert.equal(
      excessDeltaText(agenda.workingCrews[0]?.excessHours ?? 0),
      "+2 h",
    );
    assert.equal(agenda.workingCrews[0]?.tiles.length, 1);
    assert.equal(agenda.workingCrews[0]?.tiles[0]?.kind, "pm_group");
    if (agenda.workingCrews[0]?.tiles[0]?.kind === "pm_group") {
      assert.equal(agenda.workingCrews[0].tiles[0].orders.length, 2);
      assert.equal(agenda.workingCrews[0].tiles[0].hours, 14);
    }

    assert.equal(agenda.workingCrews[1]?.name, "Crew B");
    assert.equal(
      excessDeltaText(agenda.workingCrews[1]?.excessHours ?? 0),
      "+1 h",
    );
    assert.equal(agenda.workingCrews[1]?.tiles[0]?.ready, false);
    assert.deepEqual(agenda.workingCrews[1]?.tiles[0]?.unmetLabels, [
      "Parts kitted",
    ]);

    assert.equal(agenda.offShiftCrews.length, 2);
    assert.equal(agenda.offShiftLine, "Crew C and Crew D");
    assert.equal(
      formatOffShiftCrews(["Crew C", "Crew D", "Crew E"]),
      "Crew C, Crew D and Crew E",
    );
  });

  it("previews valid placements and blocks off-shift drops with available shifts", () => {
    const existing = makeOrder({
      id: "wo-existing",
      code: "WO-1062",
      estimated_hours: 8,
      status: "scheduled",
      crew_id: "c-b",
      scheduled_day: "2026-12-08",
      scheduled_shift_id: SHIFT_NIGHT_B.id,
    });
    const candidate = makeOrder({
      id: "wo-1055",
      code: "WO-1055",
      estimated_hours: 4,
      status: "planned",
    });

    // Valid drop on Tue 8 Dec Crew B: 8 / 12 h -> 12 / 12 h
    const ok = previewPlacement({
      order: candidate,
      day: "2026-12-08",
      shiftId: SHIFT_NIGHT_B.id,
      crewId: "c-b",
      shifts: [SHIFT_DAY_A, SHIFT_NIGHT_B, SHIFT_DAY_C, SHIFT_NIGHT_D],
      crews: CREWS,
      orders: [existing, candidate],
    });
    assert.equal(ok.ok, true);
    if (ok.ok) {
      assert.equal(ok.beforePlanned, 8);
      assert.equal(ok.afterPlanned, 12);
      assert.equal(ok.availableHours, 12);
      assert.equal(ok.overloadedAfter, false);
      assert.equal(ok.needsPlanFirst, false);
    }

    // Off-shift drop on Fri 11 Dec Crew A (works Mon-Thu)
    const off = previewPlacement({
      order: candidate,
      day: "2026-12-11",
      shiftId: SHIFT_DAY_A.id,
      crewId: "c-a",
      shifts: [SHIFT_DAY_A, SHIFT_NIGHT_B, SHIFT_DAY_C, SHIFT_NIGHT_D],
      crews: CREWS,
      orders: [existing, candidate],
    });
    assert.equal(off.ok, false);
    if (!off.ok) {
      assert.equal(off.reason, "off_shift");
      assert.match(off.message, /Day is off on Fri 11 Dec/);
      assert.equal(off.availableShifts.length, 2);
    }
  });

  it("filters backlog by readiness and search query", () => {
    const orders = [
      makeOrder({
        id: "1",
        code: "WO-1001",
        title: "Guard check",
        status: "planned",
      }),
      makeOrder({
        id: "2",
        code: "WO-1002",
        title: "Pump seal",
        status: "approved",
        readiness: [
          {
            check: "machine_available",
            met: false,
            note: null,
            applied_by_name: "Priya",
            applied_by_role: "Planner",
            applied_at: "2026-12-06T00:00:00Z",
            marked_by: null,
            marked_by_name: null,
            marked_by_role: null,
            marked_at: null,
          },
        ],
      }),
    ];
    const notReadyOnly = buildPlannerWeek({
      weekStart: "2026-12-07",
      orders,
      shifts: [SHIFT_DAY_A],
      crews: CREWS.slice(0, 1),
      filters: { readiness: "not_ready" },
    });
    assert.equal(notReadyOnly.backlog.length, 1);
    assert.equal(notReadyOnly.backlog[0]?.order.code, "WO-1002");

    const searched = buildPlannerWeek({
      weekStart: "2026-12-07",
      orders,
      shifts: [SHIFT_DAY_A],
      crews: CREWS.slice(0, 1),
      filters: { query: "guard" },
    });
    assert.equal(searched.backlog.length, 1);
    assert.equal(searched.backlog[0]?.order.code, "WO-1001");
  });
});
