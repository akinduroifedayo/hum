import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type CriticalityLevel,
  type PmRecoveryRow,
  type PmRecoveryStatus,
  parsePmRecoverySuggestion,
  pmRecoveryPlan,
  type RecoveryPlanInput,
  recoveryDraftContext,
  recoveryDraftOf,
  recoveryNeedsReason,
  recoveryPlacementProblems,
  type SiteCrew,
  type SiteShift,
  type WeekPm,
  type WorkOrder,
  wallInstant,
} from "../src/index.ts";

const WEEK = "2026-12-07";
const TUE = "2026-12-08";
const WED = "2026-12-09";

const siteTime = (day: string, time: string, timeZone = "UTC") =>
  wallInstant(`${day} ${time}`, timeZone);

const DAY: SiteShift = {
  id: "s-day",
  site_id: "site-1",
  name: "Day",
  start_time: "06:00",
  end_time: "14:00",
  rotation_kind: "weekly",
  days_of_week: [1, 2, 3, 4, 5],
  cycle_pattern: null,
  effective_on: "2026-11-30",
  archived_at: null,
  version: 1,
};

const CREW: SiteCrew = {
  id: "c-a",
  site_id: "site-1",
  name: "Crew A",
  shift_id: "s-day",
  member_ids: ["p-1"],
  archived_at: null,
  version: 1,
};

function order(id: string, over: Partial<WorkOrder> = {}): WorkOrder {
  return {
    id,
    site_id: "site-1",
    code: id.toUpperCase(),
    asset_id: `asset-${id}`,
    location_id: "loc-1",
    follow_up_of: null,
    title: `Service ${id}`,
    work_type: "preventive",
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

interface Job {
  order: WorkOrder;
  row: PmRecoveryRow;
  pm: WeekPm;
}

function job(
  id: string,
  {
    from = TUE,
    through = WED,
    status = "at_risk",
    order: changes,
    pm,
  }: {
    from?: string;
    through?: string;
    status?: PmRecoveryStatus;
    order?: Partial<WorkOrder>;
    pm?: Partial<WeekPm>;
  } = {},
): Job {
  const made = order(id, changes);
  return {
    order: made,
    row: {
      pm: { id: `pm-${id}`, number: null, name: made.title },
      work_order: { id, number: made.code },
      window: { kind: "time", due_on: from, from, through },
      status,
      missing_reading: false,
    },
    pm: {
      work_order_id: id,
      asset_id: made.asset_id,
      due_this_week: true,
      due_on: from,
      due_reading: null,
      forecast: null,
      governing: "time",
      day: from,
      window: { kind: "days", from, through, forecast: false, opened: false },
      no_forecast: null,
      group_key: null,
      ...pm,
    },
  };
}

function input(
  jobs: readonly Job[],
  over: Partial<RecoveryPlanInput> = {},
  others: readonly WorkOrder[] = [],
): RecoveryPlanInput {
  return {
    weekStart: WEEK,
    now: siteTime(WEEK, "05:00"),
    timeZone: "UTC",
    recovery: jobs.map((j) => j.row),
    orders: [...jobs.map((j) => j.order), ...others],
    pms: jobs.map((j) => j.pm),
    shifts: [DAY],
    crews: [CREW],
    criticality: new Map(),
    ...over,
  };
}

const shown = (at: RecoveryPlanInput) =>
  pmRecoveryPlan(at).map((j) => [
    j.work_order_id,
    j.outcome.kind === "slot" ? j.outcome.day : j.outcome.reason.kind,
  ]);

const place = (id: string, day: string, crew: string | null = "c-a") => ({
  work_order_id: id,
  day,
  shift_id: "s-day",
  crew_id: crew,
});

const taken = (id: string, hours: number | null, day = TUE) =>
  order(id, {
    status: "scheduled",
    scheduled_day: day,
    scheduled_shift_id: "s-day",
    crew_id: "c-a",
    estimated_hours: hours,
  });

const NIGHT: SiteShift = {
  ...DAY,
  id: "s-night",
  name: "Night",
  start_time: "22:00",
  end_time: "06:00",
  days_of_week: [1, 2, 3, 4, 5, 6, 7],
  effective_on: "2026-01-05",
};
const NIGHT_CREW: SiteCrew = { ...CREW, id: "c-n", shift_id: "s-night" };

const nights = (
  jobs: readonly Job[],
  over: Partial<RecoveryPlanInput> = {},
  others: readonly WorkOrder[] = [],
) => input(jobs, { shifts: [NIGHT], crews: [NIGHT_CREW], ...over }, others);

const atNight = (id: string, day: string, start?: string | null) => ({
  work_order_id: id,
  day,
  shift_id: "s-night",
  crew_id: "c-n",
  ...(start === undefined ? {} : { scheduled_start_time: start }),
});

const HELD = { kind: "held", reason: { kind: "no_open_slot" } };
const problemsOf = (
  at: RecoveryPlanInput,
  ...placements: Parameters<typeof recoveryPlacementProblems>[1]
) => recoveryPlacementProblems(at, placements).map((p) => p.problem);

const lasting = (
  hours: number,
  from: string,
  through: string,
  id = "belt",
  pm: Partial<WeekPm> = {},
) => job(id, { from, through, pm, order: { estimated_hours: hours } });

describe("suggested recovery work finishes inside its window (#1265)", () => {
  it("fits a night shift only up to midnight on the last on-time day", () => {
    for (const [hours, fits] of [
      [2, true],
      [2.25, false],
      [5, false],
    ] as const) {
      const at = nights([lasting(hours, WED, WED)]);
      assert.deepEqual(shown(at), [["belt", fits ? WED : "no_open_slot"]]);
      assert.deepEqual(
        problemsOf(at, atNight("belt", WED)),
        fits ? [] : [HELD],
        `${hours} h`,
      );
    }
  });

  it("uses the night before when the work can finish the next morning", () => {
    const at = nights([lasting(5, TUE, WED)]);
    assert.deepEqual(shown(at), [["belt", TUE]]);
    assert.deepEqual(problemsOf(at, atNight("belt", TUE)), []);
    assert.deepEqual(problemsOf(at, atNight("belt", WED)), [HELD]);
  });

  it("does not cut a shift short when the window has no forecast end", () => {
    const open = lasting(8, WED, WED, "belt", {
      window: {
        kind: "days",
        from: WED,
        through: null,
        forecast: true,
        opened: false,
      },
    });
    assert.deepEqual(shown(nights([open])), [["belt", WED]]);
  });

  it("counts the crew's other work before the window ends", () => {
    const busy = (hours: number) =>
      order("busy", {
        status: "scheduled",
        scheduled_day: WED,
        scheduled_shift_id: "s-night",
        crew_id: "c-n",
        estimated_hours: hours,
      });
    const belt = lasting(1, WED, WED);
    const fits = nights([belt], {}, [busy(1)]);
    assert.deepEqual(shown(fits), [["belt", WED]]);
    assert.deepEqual(problemsOf(fits, atNight("belt", WED)), []);
    const over = nights([belt], {}, [busy(1.5)]);
    assert.deepEqual(shown(over), [["belt", "no_open_slot"]]);
    assert.deepEqual(problemsOf(over, atNight("belt", WED)), [HELD]);

    const batch = nights([
      lasting(1.5, WED, WED),
      lasting(1, WED, WED, "pump"),
    ]);
    assert.deepEqual(
      problemsOf(batch, atNight("belt", WED), atNight("pump", WED)),
      [HELD],
    );
  });

  it("holds a group to the window that ends first", () => {
    const pm = { asset_id: "asset-g", group_key: `asset-g:${WEEK}` };
    const pair = (hours: number) =>
      nights([
        lasting(1, WED, WED, "g1", pm),
        lasting(hours, WED, "2026-12-10", "g2", pm),
      ]);
    assert.deepEqual(shown(pair(1)), [
      ["g1", WED],
      ["g2", WED],
    ]);
    assert.deepEqual(problemsOf(pair(3), atNight("g2", WED)), [HELD]);
  });

  it("rechecks a start time the Planner set or kept", () => {
    const last = nights([lasting(1, WED, WED)]);
    assert.deepEqual(problemsOf(last, atNight("belt", WED, "23:00")), []);
    for (const start of ["23:01", "00:00"])
      assert.deepEqual(
        problemsOf(last, atNight("belt", WED, start)),
        [HELD],
        start,
      );

    const before = nights([lasting(2, TUE, WED)]);
    assert.deepEqual(problemsOf(before, atNight("belt", TUE, "04:00")), []);
    for (const start of ["04:01", "14:00", "21:00"])
      assert.deepEqual(
        problemsOf(before, atNight("belt", TUE, start)),
        [HELD],
        start,
      );

    const kept = job("belt", {
      from: WED,
      order: {
        estimated_hours: 1,
        scheduled_day: "2026-12-10",
        scheduled_shift_id: "s-night",
        scheduled_start_time: "23:30",
      },
    });
    assert.deepEqual(shown(nights([kept])), [["belt", "no_open_slot"]]);
    assert.deepEqual(problemsOf(nights([kept]), atNight("belt", WED)), [HELD]);
    assert.deepEqual(
      problemsOf(nights([kept]), atNight("belt", WED, null)),
      [],
    );
  });

  it("counts the hours a night really has when the clocks change", () => {
    const night = (
      week: string,
      hours: number,
      from: string,
      through: string,
      timeZone: string,
    ) =>
      nights([lasting(hours, from, through)], {
        weekStart: week,
        now: siteTime(week, "05:00", timeZone),
        timeZone,
      });
    const spring = (hours: number) =>
      night("2026-03-02", hours, "2026-03-07", "2026-03-08", "America/Chicago");
    const forward = (start?: string) => atNight("belt", "2026-03-07", start);
    assert.deepEqual(shown(spring(7)), [["belt", "2026-03-07"]]);
    assert.deepEqual(problemsOf(spring(7), forward()), []);
    assert.deepEqual(shown(spring(7.5)), [["belt", "no_open_slot"]]);
    assert.deepEqual(problemsOf(spring(7.5), forward()), [HELD]);
    assert.deepEqual(problemsOf(spring(4), forward("01:00")), []);
    assert.deepEqual(problemsOf(spring(5), forward("01:00")), [HELD]);

    const autumn = (hours: number) =>
      night("2026-10-26", hours, "2026-10-31", "2026-11-01", "America/Chicago");
    const back = (start?: string) => atNight("belt", "2026-10-31", start);
    assert.deepEqual(problemsOf(autumn(8), back()), []);
    assert.deepEqual(problemsOf(autumn(6), back("01:00")), []);
    assert.deepEqual(problemsOf(autumn(6.5), back("01:00")), [HELD]);
  });

  it("ends the window at the first moment of the next day when midnight is skipped or repeats", () => {
    for (const [timeZone, week, saturday] of [
      ["Asia/Beirut", "2026-03-23", "2026-03-28"],
      ["America/Havana", "2026-10-26", "2026-10-31"],
    ] as const)
      for (const [hours, problems] of [
        [2, []],
        [2.5, [HELD]],
      ] as const)
        assert.deepEqual(
          problemsOf(
            nights([lasting(hours, saturday, saturday)], {
              weekStart: week,
              now: siteTime(week, "05:00", timeZone),
              timeZone,
            }),
            atNight("belt", saturday),
          ),
          problems,
          `${timeZone} ${hours} h`,
        );
  });

  it("knows a shift has begun when the clock repeats its hour", () => {
    const sunday = "2026-11-01";
    const at = (now: string, start_time: string, end_time: string) =>
      nights([lasting(0.25, sunday, sunday)], {
        weekStart: "2026-10-26",
        now: new Date(now),
        timeZone: "America/Chicago",
        shifts: [{ ...NIGHT, start_time, end_time }],
      });
    const ends = (now: string) => at(now, "01:30", "01:55");
    const before = ends("2026-11-01T06:29:59.999Z");
    assert.deepEqual(shown(before), [["belt", sunday]]);
    assert.deepEqual(problemsOf(before, atNight("belt", sunday)), []);
    for (const now of [
      "2026-11-01T06:30:00.000Z",
      "2026-11-01T06:55:00.000Z",
      "2026-11-01T07:25:00.000Z",
      "2026-11-01T07:29:00.000Z",
    ]) {
      const begun = ends(now);
      assert.deepEqual(shown(begun), [["belt", "no_open_slot"]], now);
      assert.deepEqual(
        problemsOf(begun, atNight("belt", sunday)),
        [{ kind: "taken" }],
        now,
      );
    }
    const later = at("2026-11-01T07:25:00.000Z", "02:30", "03:30");
    assert.deepEqual(shown(later), [["belt", sunday]]);
    assert.deepEqual(problemsOf(later, atNight("belt", sunday)), []);
  });
});

describe("suggested recovery plan (#1265)", () => {
  it("puts late work first with no slot, then criticality, then the time left", () => {
    const jobs = [
      job("low", { through: TUE }),
      job("soon", { through: TUE }),
      job("later"),
      job("late", {
        status: "late",
        from: "2026-12-01",
        through: "2026-12-02",
      }),
    ];
    const criticality = new Map<string, CriticalityLevel>([
      ["asset-low", "D"],
      ["asset-soon", "A"],
      ["asset-later", "A"],
    ]);
    assert.deepEqual(shown(input(jobs, { criticality })), [
      ["late", "late"],
      ["soon", TUE],
      ["later", TUE],
      ["low", "no_open_slot"],
    ]);
  });

  it("counts scheduled work and leaves it where it is", () => {
    const at = input([job("belt")], {}, [taken("busy", 6)]);
    assert.deepEqual(shown(at), [["belt", WED]]);
    const placed = job("placed", {
      order: {
        status: "scheduled",
        scheduled_day: TUE,
        scheduled_shift_id: "s-day",
        crew_id: "c-a",
      },
    });
    assert.deepEqual(shown(input([placed])), []);
  });

  it("does not call a shift open when its scheduled work has no estimate", () => {
    const at = input([job("belt", { through: TUE })], {}, [
      taken("unknown", null),
    ]);
    assert.deepEqual(shown(at), [["belt", "no_open_slot"]]);
  });

  it("offers neither past days nor a shift that has started", () => {
    const jobs = [job("belt", { from: WEEK, through: WED })];
    assert.deepEqual(shown(input(jobs, { now: siteTime(TUE, "05:59") })), [
      ["belt", TUE],
    ]);
    assert.deepEqual(shown(input(jobs, { now: siteTime(TUE, "06:00") })), [
      ["belt", WED],
    ]);
  });

  it("explains each hold", () => {
    const grouped = { asset_id: "asset-g", group_key: `asset-g:${WEEK}` };
    const jobs = [
      job("approved", { order: { status: "approved" } }),
      job("unestimated", { order: { estimated_hours: null } }),
      job("unread", {
        pm: { day: null, window: null, no_forecast: "no_readings" },
      }),
      job("half-read", {
        pm: {
          due_reading: { value: 100, from: 90, through: 110, unit: "hr" },
          forecast: { kind: "no_forecast", reason: "short_span" },
        },
      }),
      job("next-week", { from: "2026-12-14", through: "2026-12-16" }),
      job("g1", { through: TUE, pm: grouped }),
      job("g2", { from: WED, pm: grouped }),
    ];
    assert.deepEqual(Object.fromEntries(shown(input(jobs))), {
      approved: "needs_planning",
      unestimated: "no_estimate",
      unread: "no_forecast",
      "half-read": "no_forecast",
      "next-week": "outside_window",
      g1: "no_shared_window",
      g2: "no_shared_window",
    });
  });

  it("keeps a group together on a shared day, and splits it only when it can't fit together", () => {
    const pm = { asset_id: "asset-g", group_key: `asset-g:${WEEK}` };
    const pair = (hours: number) => [
      job("g1", { from: WEEK, pm, order: { estimated_hours: hours } }),
      job("g2", { pm, order: { estimated_hours: hours } }),
    ];
    assert.deepEqual(shown(input(pair(4))), [
      ["g1", TUE],
      ["g2", TUE],
    ]);
    assert.deepEqual(
      shown(input(pair(5)))
        .map(([, day]) => day)
        .sort(),
      [TUE, WED],
    );
  });

  it("rechecks a confirmed batch strictly", () => {
    const jobs = [
      job("belt", { order: { estimated_hours: 5 } }),
      job("pump", { order: { estimated_hours: 5 } }),
    ];
    const check = (
      at: RecoveryPlanInput,
      ...placements: ReturnType<typeof place>[]
    ) => recoveryPlacementProblems(at, placements).map((p) => p.problem.kind);
    assert.deepEqual(
      check(input(jobs), place("belt", TUE), place("pump", WED)),
      [],
    );
    assert.deepEqual(
      check(input(jobs), place("belt", TUE), place("pump", TUE)),
      ["taken"],
    );
    assert.deepEqual(check(input(jobs), place("belt", "2026-12-10")), ["held"]);
    assert.deepEqual(check(input(jobs), place("belt", TUE, null)), ["taken"]);
    assert.deepEqual(
      check(input(jobs, {}, [taken("busy", 6)]), place("belt", TUE)),
      ["taken"],
    );
    assert.deepEqual(check(input(jobs), place("elsewhere", TUE)), ["not_open"]);
    assert.deepEqual(
      check(
        input([job("belt", { order: { status: "approved" } })]),
        place("belt", TUE),
      ),
      ["held"],
    );
  });

  it("reads the answer once and turns it into the ordinary draft", () => {
    const at = input(
      [job("belt"), job("approved", { order: { status: "approved" } })],
      {},
      [order("repair")],
    );
    const plan = {
      week_start: WEEK,
      today: WEEK,
      can_apply: true,
      locked_weeks: [WEEK],
      jobs: pmRecoveryPlan(at),
    };
    const read = parsePmRecoverySuggestion(JSON.parse(JSON.stringify(plan)));
    assert.deepEqual(read, plan);
    const draft = recoveryDraftOf(read);
    assert.deepEqual(draft, {
      placements: [{ ...place("belt", TUE), reason: null }],
      held: [{ work_order_id: "approved", reason: { kind: "needs_planning" } }],
      locked_weeks: [WEEK],
    });
    assert.deepEqual(
      recoveryDraftContext(at, draft).orders.map((o) => o.id),
      ["belt", "approved"],
      "other backlog work stays out of the recovery review",
    );
    assert.throws(() => parsePmRecoverySuggestion({ ...plan, jobs: [{}] }));
    assert.throws(() =>
      parsePmRecoverySuggestion({ ...plan, locked_weeks: undefined }),
    );
  });

  it("needs a reason only for a change that leaves or enters a locked week", () => {
    const waiting = {
      scheduled_day: null,
      scheduled_shift_id: null,
      crew_id: null,
      lead_id: null,
    };
    const to = { day: "2026-12-16", shift_id: "day", crew_id: "a" };
    const kept = {
      scheduled_day: to.day,
      scheduled_shift_id: to.shift_id,
      crew_id: to.crew_id,
      lead_id: "dana",
    };
    const [week, next] = ["2026-12-14", "2026-12-21"];
    assert.equal(recoveryNeedsReason([], waiting, to), false);
    assert.equal(recoveryNeedsReason([next], waiting, to), false);
    assert.equal(recoveryNeedsReason([week], waiting, to), true);
    const leaving = { ...kept, scheduled_day: "2026-12-22" };
    assert.equal(recoveryNeedsReason([next], leaving, to), true);
    assert.equal(recoveryNeedsReason([week], kept, to), false);
    assert.equal(
      recoveryNeedsReason([week], kept, { ...to, lead_id: null }),
      true,
    );
  });
});
