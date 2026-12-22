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
} from "../src/index.ts";

const WEEK = "2026-12-07";
const TUE = "2026-12-08";
const WED = "2026-12-09";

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
    now: { today: WEEK, time: "05:00" },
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
    assert.deepEqual(
      shown(input(jobs, { now: { today: TUE, time: "05:59" } })),
      [["belt", TUE]],
    );
    assert.deepEqual(
      shown(input(jobs, { now: { today: TUE, time: "06:00" } })),
      [["belt", WED]],
    );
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
