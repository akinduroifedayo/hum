import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type DraftPlacement,
  draftPlacementOf,
  draftPmPlacements,
  editDraftPlacement,
  MAX_REJECTED_ROWS,
  NONE_REJECTED,
  type Proposal,
  proposeWeekDraft,
  readWeekDraft,
  rejectedLeftReason,
  rejectedPlacementsOf,
  rejectedRowsView,
  type SiteCrew,
  type SiteShift,
  type WorkOrder,
  weekDraftPayload,
  weekPms,
} from "../src/index.ts";

// Draft week (#175): Hum's AI proposes, the Planner edits; nothing here schedules.

const WEEK = "2026-12-07";

function shift(over: Partial<SiteShift>): SiteShift {
  return {
    id: "s-day",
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
    ...over,
  };
}

const SHIFTS = [
  shift({}),
  shift({
    id: "s-night",
    name: "Night",
    start_time: "18:00",
    end_time: "06:00",
  }),
];

const CREWS: SiteCrew[] = [
  {
    id: "c-a",
    site_id: "site-1",
    name: "Crew A",
    shift_id: "s-day",
    member_ids: ["p-1"],
    archived_at: null,
    version: 1,
  },
  {
    id: "c-b",
    site_id: "site-1",
    name: "Crew B",
    shift_id: "s-night",
    member_ids: ["p-2"],
    archived_at: null,
    version: 1,
  },
];

function order(over: Partial<WorkOrder>): WorkOrder {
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
    ...over,
  };
}

const UNKITTED: WorkOrder["readiness"] = [
  {
    check: "parts_kitted",
    met: false,
    note: null,
    applied_by_name: "Pat Planner",
    applied_by_role: "Planner",
    applied_at: "2026-12-06T09:00:00Z",
    marked_by: null,
    marked_by_name: null,
    marked_by_role: null,
    marked_at: null,
  },
];

const BELT = order({ id: "wo-belt", code: "WO-1001", estimated_hours: 8 });
const PUMP = order({
  id: "wo-pump",
  code: "WO-1002",
  title: "Rebuild pump seal",
  estimated_hours: 6,
});
const FAN = order({
  id: "wo-fan",
  code: "WO-1003",
  title: "Balance fan",
  estimated_hours: 2,
});

const ctx = (orders: WorkOrder[]) => ({
  weekStart: WEEK,
  orders,
  shifts: SHIFTS,
  crews: CREWS,
});

function at(
  o: WorkOrder,
  day: string,
  crew: "c-a" | "c-b" | null = "c-a",
  shiftId = crew === "c-b" ? "s-night" : "s-day",
): DraftPlacement {
  return {
    work_order_id: o.id,
    day,
    shift_id: shiftId,
    crew_id: crew,
    reason: null,
  };
}

describe("week draft payload (#175)", () => {
  it("sends one line per backlog work order and per working cell, with only the listed fields", () => {
    const orders = [
      order({
        id: "wo-a",
        code: "WO-1010",
        title: "Replace guard",
        work_type: "safety",
        priority: 1,
        estimated_hours: 2.5,
        status: "approved",
        description: "Call Jo Bloggs before starting",
        lead_id: "p-9",
        readiness: UNKITTED,
      }),
      order({
        id: "wo-b",
        code: null,
        title: "Grease bearings",
        work_type: "preventive",
        priority: 2,
        estimated_hours: null,
      }),
      order({
        id: "wo-c",
        code: "WO-1012",
        status: "scheduled",
        estimated_hours: 3,
        crew_id: "c-a",
        scheduled_day: "2026-12-08",
        scheduled_shift_id: "s-day",
      }),
      order({ id: "wo-d", code: "WO-1013", status: "closed" }),
    ];
    const payload = weekDraftPayload(ctx(orders), []);
    assert.deepEqual(Object.keys(payload).sort(), [
      "crew_hours",
      "due_pms",
      "open_work",
    ]);
    assert.deepEqual(payload.due_pms, []);
    assert.deepEqual(payload.open_work, [
      "wo-a | WO-1010 | Replace guard | Safety | P1 | 2.5 h | Not ready: Parts kitted",
      "wo-b | - | Grease bearings | Preventive | P2 | - | Ready",
    ]);
    assert.equal(payload.crew_hours.length, 8);
    assert.deepEqual(payload.crew_hours.slice(0, 4), [
      "2026-12-07 | s-day | Day | c-a | Crew A | 12 h | 0 h",
      "2026-12-07 | s-night | Night | c-b | Crew B | 12 h | 0 h",
      "2026-12-08 | s-day | Day | c-a | Crew A | 12 h | 3 h",
      "2026-12-08 | s-night | Night | c-b | Crew B | 12 h | 0 h",
    ]);
    const sent = JSON.stringify(payload);
    for (const hidden of [
      "Jo Bloggs",
      "Pat Planner",
      "p-9",
      "p-1",
      "wo-c",
      "wo-d",
    ])
      assert.ok(!sent.includes(hidden), hidden);
  });
});

describe("reading the provider's draft (#175)", () => {
  const read = (placements: unknown, orders: WorkOrder[] = [BELT, PUMP, FAN]) =>
    readWeekDraft({ ...ctx(orders), body: { placements }, pms: [] });

  it("reads one placement, trimming its reason", () => {
    const row = at(BELT, "2026-12-09");
    assert.deepEqual(
      draftPlacementOf({ ...row, reason: "  Crew A has room. " }),
      { ...row, reason: "Crew A has room." },
    );
    const { crew_id: _, reason: __, ...bare } = row;
    assert.deepEqual(draftPlacementOf(bare), { ...row, crew_id: null });
  });

  it("refuses anything not shaped as placements", () => {
    for (const body of [
      null,
      "place everything Monday",
      { placements: "all" },
      [{ work_order_id: "wo-belt" }],
    ])
      assert.equal(readWeekDraft({ ...ctx([BELT]), body, pms: [] }), null);
  });

  it("tells an empty answer from one with no usable row (#1799)", () => {
    assert.deepEqual(read([]), { placements: [], rejected: NONE_REJECTED });
    assert.deepEqual(read([{ bad: true }]), {
      placements: [],
      rejected: {
        total: 1,
        rows: [{ row: 1, work_order_id: null, reason: "unreadable" }],
      },
    });
  });

  it("reports each malformed row, naming the work order only on an exact ID (#1799)", () => {
    const good = at(BELT, "2026-12-09");
    const result = read([
      null,
      [good],
      "wo-belt on Wednesday",
      { ...good, day: "Wednesday" },
      { ...good, work_order_id: "" },
      { ...good, shift_id: 4 },
      { ...good, work_order_id: "wo-pump", crew_id: 7 },
      { ...good, work_order_id: { id: "wo-pump" } },
      { ...good, work_order_id: "wo-fan", reason: { why: "x" } },
      good,
    ]);
    assert.deepEqual(result?.placements, [good]);
    assert.deepEqual(
      result?.rejected.rows.map((r) => [r.row, r.work_order_id, r.reason]),
      [
        [1, null, "unreadable"],
        [2, null, "unreadable"],
        [3, null, "unreadable"],
        [4, "wo-belt", "unreadable"],
        [5, null, "unreadable"],
        [6, "wo-belt", "unreadable"],
        [7, "wo-pump", "unreadable"],
        [8, null, "unreadable"],
        [9, "wo-fan", "unreadable"],
      ],
    );
  });

  it("rejects well-formed rows it can't place, and never guesses at an ID (#1799)", () => {
    const done = order({ id: "wo-done", status: "complete" });
    const result = read(
      [
        { ...at(BELT, "2026-12-09"), work_order_id: "WO-1001" },
        { ...at(BELT, "2026-12-09"), work_order_id: " wo-belt" },
        at(done, "2026-12-09"),
        at(BELT, "2026-12-15"),
        at(PUMP, "2026-12-09", null, "s-other-site"),
        { ...at(FAN, "2026-12-09"), crew_id: "c-other-site" },
      ],
      [BELT, PUMP, FAN, done],
    );
    assert.deepEqual(result?.placements, []);
    assert.deepEqual(
      result?.rejected.rows.map((r) => [r.work_order_id, r.reason]),
      [
        [null, "unknown_work"],
        [null, "unknown_work"],
        ["wo-done", "not_waiting"],
        ["wo-belt", "outside_week"],
        ["wo-pump", "unknown_shift"],
        ["wo-fan", "unknown_shift"],
      ],
    );
  });

  it("keeps a row at this site that can't be scheduled as it stands, with its reason, for the Planner to edit (#1799)", () => {
    const approved = order({ id: "wo-new", status: "approved" });
    const retired = { archived_at: "2026-12-01T00:00:00Z" };
    const site = {
      ...ctx([BELT, PUMP, FAN, approved]),
      shifts: [...SHIFTS, shift({ id: "s-old", name: "Old", ...retired })],
      crews: [
        ...CREWS,
        {
          ...(CREWS[0] as SiteCrew),
          id: "c-old",
          name: "Old crew",
          ...retired,
        },
      ],
    };
    for (const [row, why] of [
      // Friday is off for the Day shift.
      [at(BELT, "2026-12-11"), /^Day is off on Fri 11 Dec\./],
      [at(PUMP, "2026-12-09", "c-b", "s-day"), /^Crew B isn’t on /],
      [
        at(BELT, "2026-12-09", null, "s-old"),
        /^Pick a shift that works on this day\.$/,
      ],
      [
        { ...at(FAN, "2026-12-09"), crew_id: "c-old" },
        /^Pick a crew on this shift$/,
      ],
      [at(approved, "2026-12-09"), /^Plan it first$/],
    ] as const) {
      const result = readWeekDraft({
        ...site,
        body: { placements: [row] },
        pms: [],
      });
      assert.deepEqual(result?.placements, [row]);
      assert.deepEqual(result?.rejected, NONE_REJECTED);
      const [kept] = proposeWeekDraft({
        ...site,
        placements: result?.placements ?? [],
      }).rows;
      assert.equal(kept?.valid, false);
      assert.match(kept?.invalidReason ?? "", why);
    }
  });

  it("keeps the good row of a repeat, whichever comes first (#1799)", () => {
    const good = at(BELT, "2026-12-09");
    // Friday is off for the Day shift.
    const off = at(BELT, "2026-12-11");
    for (const [rows, bad] of [
      [[good, off], 2],
      [[off, good], 1],
      [[at(BELT, "2026-12-15"), good], 1],
      [[{ ...good, day: 9 }, good], 1],
    ] as const) {
      const result = read(rows);
      assert.deepEqual(result?.placements, [good]);
      assert.deepEqual(
        result?.rejected.rows.map((r) => r.row),
        [bad],
      );
    }
    assert.deepEqual(read([good, at(BELT, "2026-12-08")])?.placements, [good]);
  });

  it("bounds what a very long answer returns and shows, and still explains the backlog (#1799)", () => {
    const junk = Array.from({ length: 50_000 }, () => "x".repeat(50));
    const long = { ...at(PUMP, "2026-12-09"), day: "9".repeat(1_000_000) };
    const result = read([...junk, long, long, at(BELT, "2026-12-09")]);
    assert.ok(result);
    const { rejected } = result;
    assert.equal(rejected.total, 50_002);
    assert.equal(rejected.rows.length, MAX_REJECTED_ROWS + 1);
    assert.ok(JSON.stringify(rejected).length < 2_000);
    assert.equal(
      rejectedLeftReason(rejected, PUMP.id),
      "Placement not used · Missing or unreadable details",
    );
    const view = rejectedRowsView(rejected, [BELT, PUMP]);
    assert.equal(view?.title, "Placements not used · 50002");
    assert.equal(view?.rows.length, MAX_REJECTED_ROWS);
    assert.equal(view?.more, "49992 more couldn’t be used.");
  });

  it("lists rejected rows by work order where the reader has it, else by position (#1799)", () => {
    const rejected = {
      total: 2,
      rows: [
        { row: 2, work_order_id: PUMP.id, reason: "outside_week" as const },
        { row: 3, work_order_id: "wo-gone", reason: "repeated" as const },
      ],
    };
    assert.deepEqual(rejectedRowsView(rejected, [BELT, PUMP]), {
      title: "Placements not used · 2",
      rows: [
        {
          row: 2,
          order: PUMP,
          title: "Rebuild pump seal",
          reason: "Day outside this week",
        },
        {
          row: 3,
          order: null,
          title: "Row 3 of Hum’s draft",
          reason: "Repeats another placement",
        },
      ],
      more: null,
    });
    assert.equal(rejectedRowsView(NONE_REJECTED, [BELT]), null);
    assert.equal(rejectedLeftReason(rejected, BELT.id), null);
  });

  it("reads the rejected rows back, and none from an older server (#1799)", () => {
    const sent = read([{ bad: true }])?.rejected;
    assert.deepEqual(rejectedPlacementsOf(structuredClone(sent)), sent);
    assert.deepEqual(rejectedPlacementsOf(undefined), NONE_REJECTED);
    for (const bad of [
      null,
      [],
      { total: 1 },
      { total: "1", rows: [] },
      { total: 1, rows: [{ row: 1, work_order_id: null, reason: "<b>" }] },
    ])
      assert.equal(rejectedPlacementsOf(bad), null);
  });
});

describe("proposing a draft week (#175)", () => {
  it("counts each row's hours into the rows after it, and an overload only warns", () => {
    const proposal = proposeWeekDraft({
      ...ctx([BELT, PUMP, FAN]),
      placements: [at(BELT, "2026-12-09"), at(PUMP, "2026-12-09")],
    });
    const [belt, pump] = proposal.rows;
    assert.ok(belt?.preview.ok && pump?.preview.ok);
    assert.equal(belt.preview.beforePlanned, 0);
    assert.equal(belt.preview.afterPlanned, 8);
    assert.deepEqual(belt.warnings, []);
    assert.equal(pump.preview.beforePlanned, 8);
    assert.equal(pump.preview.afterPlanned, 14);
    assert.deepEqual(pump.warnings, ["2 h over"]);
    assert.equal(pump.valid, true);
    assert.deepEqual(
      proposal.totals.find((t) => t.day === "2026-12-09" && t.crewId === "c-a"),
      {
        day: "2026-12-09",
        shiftId: "s-day",
        crewId: "c-a",
        plannedHours: 14,
        availableHours: 12,
        overloaded: true,
      },
    );
    assert.deepEqual(
      proposal.leftInBacklog.map((o) => o.id),
      ["wo-fan"],
    );
  });

  it("marks an off-shift placement invalid with the preview's words and counts no hours for it", () => {
    const proposal = proposeWeekDraft({
      ...ctx([BELT]),
      placements: [at(BELT, "2026-12-12")],
    });
    const [row] = proposal.rows;
    assert.equal(row?.valid, false);
    assert.match(row?.invalidReason ?? "", /^Day is off on Sat 12 Dec\./);
    assert.ok(proposal.totals.every((t) => t.plannedHours === 0));
    assert.deepEqual(proposal.leftInBacklog, []);
  });

  it("marks an unknown shift, a crew on another shift and Approved work invalid", () => {
    const approved = order({
      id: "wo-new",
      status: "approved",
      readiness: UNKITTED,
    });
    const proposal = proposeWeekDraft({
      ...ctx([BELT, PUMP, approved]),
      placements: [
        at(BELT, "2026-12-08", null, "s-gone"),
        at(PUMP, "2026-12-08", "c-b", "s-day"),
        at(approved, "2026-12-08"),
      ],
    });
    assert.deepEqual(
      proposal.rows.map((r) => [r.order.id, r.valid, r.invalidReason]),
      [
        ["wo-belt", false, "Pick a shift that works on this day."],
        ["wo-pump", false, "Crew B isn’t on Day"],
        ["wo-new", false, "Plan it first"],
      ],
    );
    assert.deepEqual(proposal.rows[2]?.warnings, ["Not ready: Parts kitted"]);
  });

  it("drops work outside the backlog, days outside the week and repeats", () => {
    const scheduled = order({
      id: "wo-done",
      status: "scheduled",
      scheduled_day: "2026-12-08",
      scheduled_shift_id: "s-day",
    });
    const proposal = proposeWeekDraft({
      ...ctx([BELT, PUMP, scheduled]),
      placements: [
        at(BELT, "2026-12-08"),
        at(BELT, "2026-12-09"),
        at(scheduled, "2026-12-09"),
        { ...at(BELT, "2026-12-09"), work_order_id: "wo-unknown" },
        at(PUMP, "2026-12-14"),
      ],
    });
    assert.deepEqual(
      proposal.rows.map((r) => [r.order.id, r.day]),
      [["wo-belt", "2026-12-08"]],
    );
    assert.deepEqual(
      proposal.leftInBacklog.map((o) => o.id),
      ["wo-pump"],
    );
  });
});

describe("editing a draft week (#175)", () => {
  const base = () =>
    proposeWeekDraft({
      ...ctx([BELT, PUMP, FAN]),
      placements: [
        { ...at(BELT, "2026-12-09"), reason: "Room on Wednesday" },
        { ...at(PUMP, "2026-12-09"), reason: "Same line as the belt" },
      ],
    });

  it("starts each row with the work order's lead and start time, and keeps the Planner's pick through every edit", () => {
    const led = { ...PUMP, lead_id: "p-dana", scheduled_start_time: "07:30" };
    const week = ctx([BELT, led, FAN]);
    const leads = (p: Proposal) =>
      p.rows.map((r) => [r.order.id, r.lead_id, r.start_time]);
    const proposal = proposeWeekDraft({
      ...week,
      placements: [at(BELT, "2026-12-09"), at(led, "2026-12-09")],
    });
    assert.deepEqual(leads(proposal), [
      ["wo-belt", null, null],
      ["wo-pump", "p-dana", "07:30"],
    ]);
    const picked = editDraftPlacement(
      proposal,
      "wo-belt",
      {
        day: "2026-12-09",
        shiftId: "s-day",
        crewId: "c-a",
        leadId: "p-sam",
        startTime: "06:15",
      },
      week,
    );
    const moved = editDraftPlacement(
      picked,
      "wo-belt",
      { day: "2026-12-10", shiftId: "s-day", crewId: "c-a" },
      week,
    );
    assert.deepEqual(leads(moved), [
      ["wo-belt", "p-sam", "06:15"],
      ["wo-pump", "p-dana", "07:30"],
    ]);
    const cleared = editDraftPlacement(
      moved,
      "wo-pump",
      {
        day: "2026-12-09",
        shiftId: "s-day",
        crewId: "c-a",
        leadId: null,
        startTime: null,
      },
      week,
    );
    assert.deepEqual(leads(cleared), [
      ["wo-belt", "p-sam", "06:15"],
      ["wo-pump", null, null],
    ]);
  });

  it("moves a row and works every preview out again", () => {
    const edited = editDraftPlacement(
      base(),
      "wo-pump",
      { day: "2026-12-10", shiftId: "s-day", crewId: "c-a" },
      ctx([BELT, PUMP, FAN]),
    );
    const [belt, pump] = edited.rows;
    assert.ok(belt?.preview.ok && pump?.preview.ok);
    assert.equal(belt.preview.afterPlanned, 8);
    assert.equal(belt.reason, "Room on Wednesday");
    assert.equal(pump.day, "2026-12-10");
    assert.equal(pump.preview.beforePlanned, 0);
    assert.equal(pump.preview.afterPlanned, 6);
    assert.deepEqual(pump.warnings, []);
    assert.equal(pump.reason, null);
    const wed = edited.totals.find(
      (t) => t.day === "2026-12-09" && t.crewId === "c-a",
    );
    assert.equal(wed?.plannedHours, 8);
    assert.equal(wed?.overloaded, false);
  });

  it("puts a removed row's work back in the backlog, and adds backlog work to the draft", () => {
    const removed = editDraftPlacement(
      base(),
      "wo-belt",
      null,
      ctx([BELT, PUMP, FAN]),
    );
    assert.deepEqual(
      removed.rows.map((r) => r.order.id),
      ["wo-pump"],
    );
    assert.equal(
      removed.rows[0]?.preview.ok && removed.rows[0].preview.afterPlanned,
      6,
    );
    assert.deepEqual(
      removed.leftInBacklog.map((o) => o.id),
      ["wo-belt", "wo-fan"],
    );
    const added = editDraftPlacement(
      removed,
      "wo-fan",
      { day: "2026-12-07", shiftId: "s-night", crewId: "c-b" },
      ctx([BELT, PUMP, FAN]),
    );
    assert.deepEqual(
      added.rows.map((r) => [r.order.id, r.valid]),
      [
        ["wo-pump", true],
        ["wo-fan", true],
      ],
    );
    assert.deepEqual(
      added.leftInBacklog.map((o) => o.id),
      ["wo-belt"],
    );
  });
});

describe("a draft keeps each PM inside its window (#533; AI rule 1)", () => {
  /** A Planned PM work order with the window it recorded. */
  function pmOrder(
    id: string,
    asset: string,
    dueOn: string,
    window: [string, string],
  ): WorkOrder {
    return order({
      id,
      code: id.toUpperCase(),
      asset_id: asset,
      title: `Grease ${id}`,
      work_type: "preventive",
      estimated_hours: 1,
      pm: {
        id: `pm-${id}`,
        cycle_index: 1,
        due_on: dueOn,
        version: 1,
        tolerance_days: 1,
        on_time_from: window[0],
        on_time_through: window[1],
        group_key: `${asset}:recorded`,
      },
    });
  }

  // On time Tue 8 – Thu 10, Mon 7 – Tue 8, and a meter PM with no readings.
  const ONTIME = pmOrder("wo-ontime", "a-1", "2026-12-09", [
    "2026-12-08",
    "2026-12-10",
  ]);
  const EARLY = pmOrder("wo-early", "a-2", "2026-12-09", [
    "2026-12-08",
    "2026-12-10",
  ]);
  const LATE = pmOrder("wo-late", "a-3", "2026-12-07", [
    "2026-12-07",
    "2026-12-08",
  ]);
  const UNREAD = order({
    id: "wo-unread",
    code: "WO-UNREAD",
    asset_id: "a-4",
    title: "Change filter",
    work_type: "preventive",
    pm_meter: {
      pm_id: "pm-unread",
      cycle_index: 1,
      due_reading: 500,
      tolerance_reading: 50,
      reading_from: 450,
      reading_through: 550,
      unit: "hr",
    },
  });

  const pmsOf = (orders: WorkOrder[]) =>
    weekPms({ weekStart: WEEK, today: WEEK, orders, meters: new Map() });

  function draft(orders: WorkOrder[], placements: DraftPlacement[]) {
    return draftPmPlacements({
      weekStart: WEEK,
      orders,
      pms: pmsOf(orders),
      placements,
    });
  }

  it("keeps a placement inside the window, holds an early or late one, and passes other work through", () => {
    const orders = [BELT, ONTIME, EARLY, LATE];
    const result = draft(orders, [
      at(ONTIME, "2026-12-10"),
      at(EARLY, "2026-12-07"),
      at(LATE, "2026-12-09"),
      at(BELT, "2026-12-07"),
    ]);
    assert.deepEqual(result.placements, [
      at(ONTIME, "2026-12-10"),
      at(BELT, "2026-12-07"),
    ]);
    assert.deepEqual(result.held, [
      { work_order_id: "wo-late", reason: { kind: "outside_window" } },
      { work_order_id: "wo-early", reason: { kind: "outside_window" } },
    ]);
  });

  it("keeps a PM's on-time row over an early repeat, and leaves a day outside the week to the PM's own reason (#1799)", () => {
    const orders = [BELT, ONTIME, EARLY];
    const read = (placements: DraftPlacement[]) =>
      readWeekDraft({
        ...ctx(orders),
        body: { placements },
        pms: pmsOf(orders),
      });
    const good = at(ONTIME, "2026-12-10");
    const result = read([
      at(ONTIME, "2026-12-07"),
      good,
      at(EARLY, "2026-12-16"),
      at(BELT, "2026-12-16"),
    ]);
    assert.deepEqual(result?.rejected.rows, [
      { row: 1, work_order_id: ONTIME.id, reason: "repeated" },
      { row: 4, work_order_id: BELT.id, reason: "outside_week" },
    ]);
    const drafted = draft(orders, result?.placements ?? []);
    assert.deepEqual(drafted.placements, [good]);
    assert.deepEqual(drafted.held, [
      { work_order_id: EARLY.id, reason: { kind: "outside_window" } },
    ]);
  });

  it("holds a PM with no forecast with its reason, wherever the provider put it", () => {
    const result = draft([UNREAD, BELT], [at(UNREAD, "2026-12-08")]);
    assert.deepEqual(result.placements, []);
    assert.deepEqual(result.held, [
      {
        work_order_id: "wo-unread",
        reason: { kind: "no_forecast", reason: "no_readings" },
      },
    ]);
  });

  it("brings a split group together on the first member's placement inside the shared window, shift and crew included", () => {
    // Shared window Tue 8 – Thu 10: Monday is outside it for the first member.
    const first = pmOrder("wo-g1", "a-1", "2026-12-08", [
      "2026-12-07",
      "2026-12-10",
    ]);
    const second = pmOrder("wo-g2", "a-1", "2026-12-09", [
      "2026-12-08",
      "2026-12-11",
    ]);
    const orders = [first, second, BELT];
    const result = draft(orders, [
      at(first, "2026-12-07"),
      at(BELT, "2026-12-08"),
      { ...at(second, "2026-12-09", "c-b"), reason: "Night crew has room" },
    ]);
    const together = {
      ...at(second, "2026-12-09", "c-b"),
      reason: "Night crew has room",
    };
    assert.deepEqual(result.placements, [
      { ...together, work_order_id: "wo-g1" },
      together,
      at(BELT, "2026-12-08"),
    ]);
    assert.deepEqual(result.held, []);
    const proposal = proposeWeekDraft({
      ...ctx(orders),
      placements: result.placements,
    });
    assert.deepEqual(
      proposal.rows.map((r) => [
        r.order.id,
        r.day,
        r.shift_id,
        r.crew_id,
        r.valid,
      ]),
      [
        ["wo-g1", "2026-12-09", "s-night", "c-b", true],
        ["wo-g2", "2026-12-09", "s-night", "c-b", true],
        ["wo-belt", "2026-12-08", "s-day", "c-a", true],
      ],
    );
  });

  it("holds a whole group when no member is proposed inside the shared window", () => {
    const first = pmOrder("wo-g1", "a-1", "2026-12-08", [
      "2026-12-07",
      "2026-12-10",
    ]);
    const second = pmOrder("wo-g2", "a-1", "2026-12-09", [
      "2026-12-08",
      "2026-12-11",
    ]);
    const result = draft([first, second], [at(first, "2026-12-07")]);
    assert.deepEqual(result.placements, []);
    assert.deepEqual(
      result.held.map((h) => [h.work_order_id, h.reason.kind]),
      [
        ["wo-g1", "outside_window"],
        ["wo-g2", "outside_window"],
      ],
    );
  });

  it("holds every member of a group whose windows don't meet", () => {
    const first = pmOrder("wo-g1", "a-1", "2026-12-07", [
      "2026-12-07",
      "2026-12-08",
    ]);
    const second = pmOrder("wo-g2", "a-1", "2026-12-10", [
      "2026-12-10",
      "2026-12-11",
    ]);
    const result = draft(
      [first, second],
      [at(first, "2026-12-07"), at(second, "2026-12-10")],
    );
    assert.deepEqual(result.placements, []);
    assert.deepEqual(result.held, [
      { work_order_id: "wo-g1", reason: { kind: "no_shared_window" } },
      { work_order_id: "wo-g2", reason: { kind: "no_shared_window" } },
    ]);
  });

  it("still lets the Planner move a drafted PM outside its window by hand", () => {
    const orders = [ONTIME];
    const { placements } = draft(orders, [at(ONTIME, "2026-12-09")]);
    const moved = editDraftPlacement(
      proposeWeekDraft({ ...ctx(orders), placements }),
      "wo-ontime",
      { day: "2026-12-07", shiftId: "s-day", crewId: "c-a" },
      ctx(orders),
    );
    assert.deepEqual(
      moved.rows.map((r) => [r.order.id, r.day, r.valid]),
      [["wo-ontime", "2026-12-07", true]],
    );
  });

  it("sends the due PMs with their points, windows and groups, and leaves held PMs out of the open work", () => {
    const first = pmOrder("wo-g1", "a-1", "2026-12-08", [
      "2026-12-07",
      "2026-12-10",
    ]);
    const second = pmOrder("wo-g2", "a-1", "2026-12-09", [
      "2026-12-08",
      "2026-12-11",
    ]);
    const later = pmOrder("wo-later", "a-5", "2026-12-16", [
      "2026-12-15",
      "2026-12-17",
    ]);
    const orders = [first, second, LATE, UNREAD, later, BELT];
    const payload = weekDraftPayload(ctx(orders), pmsOf(orders));
    assert.deepEqual(payload.due_pms, [
      "wo-late | WO-LATE | Grease wo-late | 2026-12-07 | - | 2026-12-07 to 2026-12-08 | - | -",
      "wo-g1 | WO-G1 | Grease wo-g1 | 2026-12-08 | - | 2026-12-07 to 2026-12-10 | a-1:2026-12-07 | -",
      "wo-g2 | WO-G2 | Grease wo-g2 | 2026-12-09 | - | 2026-12-08 to 2026-12-11 | a-1:2026-12-07 | -",
      "wo-unread | WO-UNREAD | Change filter | 500 hr | - | - | - | -",
    ]);
    // Held: wo-unread has no forecast, wo-later no on-time day this week.
    assert.deepEqual(payload.open_work, [
      "wo-belt | WO-1001 | Inspect belt | Corrective | P3 | 8 h | Ready",
      "wo-g1 | WO-G1 | Grease wo-g1 | Preventive | P3 | 1 h | Ready | on time 2026-12-08 to 2026-12-10",
      "wo-g2 | WO-G2 | Grease wo-g2 | Preventive | P3 | 1 h | Ready | on time 2026-12-08 to 2026-12-10",
      "wo-late | WO-LATE | Grease wo-late | Preventive | P3 | 1 h | Ready | on time 2026-12-07 to 2026-12-08",
    ]);
  });
});
