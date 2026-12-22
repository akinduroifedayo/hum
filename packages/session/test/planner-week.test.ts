import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildPlannerWeek,
  capacityRatioText,
  cellWorkload,
  dayAgendaOf,
  defaultAgendaDay,
  estimateText,
  excessDeltaText,
  formatOffShiftCrews,
  isoWeekNumber,
  overCapacityText,
  previewPlacement,
  type SiteCrew,
  type SiteShift,
  shiftWeek,
  unestimatedWork,
  type WeekPm,
  type WorkOrder,
  weekRangeLabel,
  weekStartOf,
} from "../src/index.ts";

it("distinguishes a missing estimate from a zero load and preserves short jobs", () => {
  assert.equal(estimateText(0), "No estimate");
  assert.equal(estimateText(0, true), "No estimate");
  assert.equal(estimateText(0.04), "0.04 h");
  assert.equal(estimateText(2.5), "2.5 h");
  assert.equal(estimateText(1, true), "1 hour");
  assert.equal(capacityRatioText(0, 12), "0 / 12 h");
});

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

  it("keeps labour overrides and crew sizes out of Planner capacity", () => {
    const week = buildPlannerWeek({
      weekStart: "2026-12-07",
      orders: [2.5, null].map((estimated_hours, i) =>
        makeOrder({
          id: String(i),
          status: "approved",
          estimated_hours,
          planned_headcount: 4,
          labour_hours_override: 9,
        }),
      ),
      shifts: [SHIFT_DAY_A],
      crews: CREWS,
      assets: [],
    });
    assert.equal(week.backlogHours, 2.5);
  });

  it("calculates Wednesday overload, crew deltas and the off-shift line", () => {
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
    // #533: groups come from the week's PM answer only; with none, each
    // PM work order is an ordinary tile.
    assert.deepEqual(
      agenda.workingCrews[0]?.tiles.map((tile) => tile.kind),
      ["single", "single"],
    );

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

  it("counts only missing estimates in the capacity shown, even for grouped work", () => {
    const pm = makeOrder({
      status: "scheduled",
      work_type: "preventive",
      crew_id: "c-a",
      scheduled_day: "2026-12-09",
      scheduled_shift_id: SHIFT_DAY_A.id,
      estimated_hours: null,
    });
    const build = (crewId?: string) =>
      buildPlannerWeek({
        weekStart: "2026-12-07",
        orders: [
          pm,
          { ...pm, id: "wo-2", code: "WO-1002" },
          { ...pm, id: "wo-3", code: "WO-1003", scheduled_day: "2026-12-10" },
          { ...pm, id: "wo-4", code: "WO-1004", estimated_hours: 2 },
          makeOrder({ id: "wo-5", code: "WO-1005", estimated_hours: null }),
        ],
        shifts: [SHIFT_DAY_A, SHIFT_NIGHT_B],
        crews: CREWS,
        filters: crewId ? { crewId } : {},
      });
    const week = build();
    assert.equal(week.plannedHours, 2);
    const wed = week.rows
      .flatMap((row) => row.cells)
      .find((c) => c.day === "2026-12-09" && c.crewId === "c-a");
    assert.ok(wed);
    assert.equal(wed.orders.length, 3);
    assert.deepEqual(cellWorkload(wed), { notReady: 0, unestimated: 2 });
    assert.equal(unestimatedWork(week), "3 jobs without estimates");
    assert.equal(
      unestimatedWork(week, "2026-12-09"),
      "2 jobs without estimates",
    );
    assert.equal(
      unestimatedWork(week, "2026-12-10"),
      "1 job without an estimate",
    );
    assert.equal(unestimatedWork(week, "2026-12-11"), null);
    assert.equal(unestimatedWork(build("c-b")), null);
  });

  it("finds the same order and equipment shorthand as the work queue", () => {
    const search = (query: string) =>
      buildPlannerWeek({
        weekStart: "2026-12-07",
        orders: [
          makeOrder({ title: "Inspect conveyor C-14" }),
          makeOrder({ id: "wo-2", code: "WO-1002" }),
        ],
        shifts: [SHIFT_DAY_A],
        crews: CREWS,
        filters: { query },
      }).backlog.map(({ order }) => order.id);
    assert.deepEqual(search("WO1001"), ["wo-1"]);
    assert.deepEqual(search("c14"), ["wo-1"]);
    assert.deepEqual(search("1003"), []);
  });

  it("knows work is placed when a filter hides its row", () => {
    const week = (orders: WorkOrder[], filters = {}) =>
      buildPlannerWeek({
        weekStart: "2026-12-07",
        orders,
        shifts: [SHIFT_DAY_A, SHIFT_NIGHT_B],
        crews: CREWS,
        filters,
      });
    const placed = makeOrder({
      id: "wo-1",
      status: "scheduled",
      crew_id: CREWS[0]!.id,
      scheduled_day: "2026-12-09",
      scheduled_shift_id: SHIFT_DAY_A.id,
    });
    const hidden = week([placed], { crewId: CREWS[1]!.id });
    assert.ok(hidden.rows.every((r) => r.cells.every((c) => !c.tiles.length)));
    assert.equal(hidden.hasPlacedWork, true);
    assert.equal(week([]).hasPlacedWork, false);
  });
});

// #533: the week's PM answer alone forms groups (PM rule 6).
describe("PMs in the planner's week (#533)", () => {
  const WEEK = "2026-12-14";
  const SHIFTS = [SHIFT_DAY_A, SHIFT_NIGHT_B, SHIFT_DAY_C, SHIFT_NIGHT_D];

  function pmOf(
    id: string,
    group: string | null,
    over: Partial<WeekPm> = {},
  ): WeekPm {
    return {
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
        from: "2026-12-14",
        through: "2026-12-19",
        forecast: false,
        opened: false,
      },
      no_forecast: null,
      group_key: group,
      ...over,
    };
  }

  function placed(id: string, day: string, hours: number): WorkOrder {
    return makeOrder({
      id,
      code: id.toUpperCase(),
      work_type: "preventive",
      status: "scheduled",
      estimated_hours: hours,
      crew_id: "c-a",
      scheduled_day: day,
      scheduled_shift_id: SHIFT_DAY_A.id,
    });
  }

  function tilesOn(model: ReturnType<typeof buildPlannerWeek>, day: string) {
    return (
      model.rows
        .find((row) => row.crew?.id === "c-a")
        ?.cells.find((cell) => cell.day === day)?.tiles ?? []
    );
  }

  it("shows every PM as its own tile with no answer", () => {
    const orders = [
      placed("wo-a", "2026-12-16", 2),
      placed("wo-b", "2026-12-16", 1.5),
    ];
    for (const pms of [null, undefined]) {
      const model = buildPlannerWeek({
        weekStart: WEEK,
        orders,
        shifts: SHIFTS,
        crews: CREWS,
        pms,
      });
      const tiles = tilesOn(model, "2026-12-16");
      assert.deepEqual(
        tiles.map((tile) => tile.kind),
        ["single", "single"],
      );
      assert.deepEqual(
        tiles.map((tile) => tile.kind === "single" && tile.pm),
        [null, null],
      );
    }
  });

  it("groups members in one cell, sums their hours and carries their PMs", () => {
    const orders = [
      placed("wo-a", "2026-12-16", 2),
      placed("wo-b", "2026-12-16", 1.5),
      placed("wo-c", "2026-12-16", 1),
      placed("wo-x", "2026-12-16", 3),
    ];
    const pms = [
      pmOf("wo-a", "k1"),
      pmOf("wo-b", "k1"),
      pmOf("wo-c", "k1"),
      pmOf("wo-x", "k2"),
    ];
    const model = buildPlannerWeek({
      weekStart: WEEK,
      orders,
      shifts: SHIFTS,
      crews: CREWS,
      pms,
    });
    const tiles = tilesOn(model, "2026-12-16");
    assert.deepEqual(
      tiles.map((tile) => tile.kind),
      ["pm_group", "single"],
    );
    const group = tiles[0];
    assert.ok(group?.kind === "pm_group");
    assert.equal(group.hours, 4.5);
    assert.deepEqual(
      group.orders.map((o) => o.id),
      ["wo-a", "wo-b", "wo-c"],
    );
    assert.deepEqual(
      group.pms.map((pm) => pm.work_order_id),
      ["wo-a", "wo-b", "wo-c"],
    );
    assert.equal(group.key, "k1");
    const single = tiles[1];
    assert.ok(single?.kind === "single");
    assert.equal(single.pm?.work_order_id, "wo-x");
  });

  it("shows members split over two cells as single tiles", () => {
    const orders = [
      placed("wo-a", "2026-12-15", 2),
      placed("wo-b", "2026-12-16", 1.5),
    ];
    const pms = [pmOf("wo-a", "k1"), pmOf("wo-b", "k1")];
    const model = buildPlannerWeek({
      weekStart: WEEK,
      orders,
      shifts: SHIFTS,
      crews: CREWS,
      pms,
    });
    assert.deepEqual(
      tilesOn(model, "2026-12-15").map((tile) => tile.kind),
      ["single"],
    );
    assert.deepEqual(
      tilesOn(model, "2026-12-16").map((tile) => tile.kind),
      ["single"],
    );
  });

  it("never groups a route PM", () => {
    const orders = [
      placed("wo-a", "2026-12-16", 2),
      placed("wo-b", "2026-12-16", 1.5),
    ];
    const pms = [
      pmOf("wo-a", null, { asset_id: null }),
      pmOf("wo-b", null, { asset_id: null }),
    ];
    const model = buildPlannerWeek({
      weekStart: WEEK,
      orders,
      shifts: SHIFTS,
      crews: CREWS,
      pms,
    });
    assert.deepEqual(
      tilesOn(model, "2026-12-16").map((tile) => tile.kind),
      ["single", "single"],
    );
  });

  it("groups Backlog PMs by due week, and search acts on members", () => {
    const backlog = (id: string, title: string, hours: number) =>
      makeOrder({
        id,
        code: id.toUpperCase(),
        title,
        work_type: "preventive",
        estimated_hours: hours,
      });
    const orders = [
      backlog("wo-a", "Monthly vibration check", 1),
      backlog("wo-b", "Belt tension", 1.5),
      backlog("wo-c", "Oil sample", 1),
    ];
    const pms = [
      pmOf("wo-a", "k1"),
      pmOf("wo-b", "k1"),
      pmOf("wo-c", "k-next"),
    ];
    const model = buildPlannerWeek({
      weekStart: WEEK,
      orders,
      shifts: SHIFTS,
      crews: CREWS,
      pms,
    });
    assert.deepEqual(
      model.backlogEntries.map((entry) => entry.kind),
      ["pm_group", "single"],
    );
    const group = model.backlogEntries[0];
    assert.ok(group?.kind === "pm_group");
    assert.equal(group.hours, 2.5);
    assert.deepEqual(
      group.cards.map((card) => card.order.id),
      ["wo-a", "wo-b"],
    );
    assert.equal(group.cards[0]?.pm?.work_order_id, "wo-a");

    const searched = buildPlannerWeek({
      weekStart: WEEK,
      orders,
      shifts: SHIFTS,
      crews: CREWS,
      pms,
      filters: { query: "belt" },
    });
    assert.deepEqual(
      searched.backlogEntries.map((entry) => entry.kind),
      ["single"],
    );
    const only = searched.backlogEntries[0];
    assert.equal(only?.kind === "single" && only.card.order.id, "wo-b");
  });

  it("previews a group's placement with its hours summed", () => {
    const existing = placed("wo-existing", "2026-12-16", 3);
    const a = makeOrder({
      id: "wo-a",
      estimated_hours: 2,
      work_type: "preventive",
    });
    const b = makeOrder({
      id: "wo-b",
      estimated_hours: 1.5,
      work_type: "preventive",
    });
    const preview = previewPlacement({
      order: [a, b],
      day: "2026-12-16",
      shiftId: SHIFT_DAY_A.id,
      crewId: "c-a",
      shifts: SHIFTS,
      crews: CREWS,
      orders: [existing, a, b],
    });
    assert.equal(preview.ok, true);
    if (preview.ok) {
      assert.equal(preview.beforePlanned, 3);
      assert.equal(preview.afterPlanned, 6.5);
      assert.deepEqual(
        preview.members.map((o) => o.id),
        ["wo-a", "wo-b"],
      );
    }

    // Moving a placed group within its own cell counts each estimate once.
    const pa = placed("wo-a", "2026-12-16", 2);
    const pb = placed("wo-b", "2026-12-16", 1.5);
    const moved = previewPlacement({
      order: [pa, pb],
      day: "2026-12-16",
      shiftId: SHIFT_DAY_A.id,
      crewId: "c-a",
      shifts: SHIFTS,
      crews: CREWS,
      orders: [existing, pa, pb],
    });
    assert.ok(moved.ok);
    if (moved.ok) {
      assert.equal(moved.beforePlanned, 6.5);
      assert.equal(moved.afterPlanned, 6.5);
    }
  });
});
