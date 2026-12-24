import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import {
  createHomeShortcuts,
  createPlannerHome,
  type HomeAccess,
  type HomeState,
  MONITOR_EXPIRES_MS,
  MONITOR_REFRESH_MS,
  MONITOR_STALE_MS,
  type MonitorRead,
  openingBacklogView,
  type PlannerCapacityCell,
  type PlannerWork,
  plannerCapacity,
  type Session,
  type SiteCrew,
  type SiteShift,
  sampleSession,
  type WorkOrder,
  withRole,
} from "../src/index.ts";

const SITE = "00000000-0000-4000-8000-000000000d02";
const AT = "2026-12-22T15:00:00.000Z";
const MON = "2026-12-21";
const TUE = "2026-12-22";
const WED = "2026-12-23";
const SUN = "2026-12-27";

const DAY_SHIFT: SiteShift = {
  id: "shift-day",
  site_id: SITE,
  name: "Day",
  start_time: "06:00",
  end_time: "18:00",
  rotation_kind: "weekly",
  days_of_week: [1, 2, 3, 4, 5],
  cycle_pattern: null,
  effective_on: "2026-11-30",
  archived_at: null,
  version: 1,
};
const NIGHT_SHIFT: SiteShift = {
  ...DAY_SHIFT,
  id: "shift-night",
  name: "Night",
  start_time: "18:00",
  end_time: "06:00",
};
const crew = (id: string, shift_id: string | null): SiteCrew => ({
  id,
  site_id: SITE,
  name: id,
  shift_id,
  member_ids: [],
  archived_at: null,
  version: 1,
});
const CREW_A = crew("crew-a", DAY_SHIFT.id);
const CREW_B = crew("crew-b", DAY_SHIFT.id);

function job(id: string, over: Partial<WorkOrder> = {}): WorkOrder {
  return {
    id,
    site_id: SITE,
    code: id,
    asset_id: null,
    location_id: "place-1",
    follow_up_of: null,
    title: "Inspect belt",
    work_type: "corrective",
    sub_type_id: null,
    description: null,
    estimated_hours: 4,
    urgency: "normal",
    priority: 3,
    priority_overridden: false,
    target_from: AT,
    finish_by: AT,
    status: "scheduled",
    status_since: AT,
    lead_id: null,
    assignee_ids: [],
    crew_id: CREW_A.id,
    scheduled_day: TUE,
    scheduled_shift_id: DAY_SHIFT.id,
    scheduled_start_time: null,
    readiness: [],
    created_at: AT,
    created_by: "person-1",
    version: 1,
    ...over,
  };
}

const UNMET: WorkOrder["readiness"] = [
  {
    check: "permit_or_lockout",
    met: false,
    note: null,
    applied_by_name: "Priya Nair",
    applied_by_role: "Planner",
    applied_at: AT,
    marked_by: null,
    marked_by_name: null,
    marked_by_role: null,
    marked_at: null,
  },
];

const site = (over: Partial<PlannerWork> = {}): PlannerWork => ({
  work_orders: [],
  shifts: [DAY_SHIFT],
  crews: [CREW_A],
  ...over,
});

function cellAt(
  work: PlannerWork,
  row: string,
  day = TUE,
): PlannerCapacityCell | undefined {
  return plannerCapacity(work, TUE)
    .rows.find(({ id }) => id === row)
    ?.cells.find((cell) => cell.day === day);
}

const jobsOn = (work: PlannerWork, day = TUE) =>
  plannerCapacity(work, TUE).days.find((d) => d.day === day);

it("gives every crew on each shift its hours for seven days, even with nothing booked", () => {
  const { rows, days, week_start } = plannerCapacity(
    site({
      work_orders: [job("WO-1")],
      shifts: [DAY_SHIFT, NIGHT_SHIFT],
      crews: [CREW_A, CREW_B, crew("crew-n", NIGHT_SHIFT.id)],
    }),
    TUE,
  );
  assert.equal(week_start, MON);
  assert.deepEqual(
    days.map(({ day }) => day),
    [MON, TUE, WED, "2026-12-24", "2026-12-25", "2026-12-26", SUN],
  );
  assert.deepEqual(
    rows.map(({ name, shift, cells }) => [name, shift, cells[1]]),
    [
      [
        "crew-a",
        "Day",
        {
          day: TUE,
          booked: 4,
          unestimated: 0,
          kind: "working",
          available: 12,
          free: 8,
          over: 0,
        },
      ],
      [
        "crew-b",
        "Day",
        {
          day: TUE,
          booked: 0,
          unestimated: 0,
          kind: "working",
          available: 12,
          free: 12,
          over: 0,
        },
      ],
      [
        "crew-n",
        "Night",
        {
          day: TUE,
          booked: 0,
          unestimated: 0,
          kind: "working",
          available: 12,
          free: 12,
          over: 0,
        },
      ],
    ],
  );
});

it("claims no free time while a job has no estimate, unless the shift is already full", () => {
  const unestimated = job("WO-2", { estimated_hours: null });
  assert.partialDeepStrictEqual(
    cellAt(site({ work_orders: [job("WO-1"), unestimated] }), "crew:crew-a"),
    { booked: 4, unestimated: 1, free: null, over: 0 },
  );
  assert.partialDeepStrictEqual(
    cellAt(
      site({
        work_orders: [job("WO-1", { estimated_hours: 14 }), unestimated],
      }),
      "crew:crew-a",
    ),
    { booked: 14, unestimated: 1, free: 0, over: 2 },
  );
});

it("tells a day off from missing shift and crew details", () => {
  assert.equal(cellAt(site(), "crew:crew-a", SUN)?.kind, "off_shift");
  for (const work of [
    site({ crews: [crew("crew-x", null)] }),
    site({ crews: [crew("crew-x", "shift-unknown")] }),
    site({
      crews: [crew("crew-x", DAY_SHIFT.id)],
      shifts: [{ ...DAY_SHIFT, archived_at: AT }],
    }),
  ])
    assert.partialDeepStrictEqual(cellAt(work, "crew:crew-x"), {
      kind: "unknown",
      missing: "shift",
    });
  const crewless = job("WO-1", { crew_id: null });
  assert.partialDeepStrictEqual(
    cellAt(site({ work_orders: [crewless] }), "shift:shift-day"),
    { kind: "unknown", missing: "crew", booked: 4 },
  );
});

const hoursOn = (work: PlannerWork, day = TUE) => jobsOn(work, day)?.hours;

it("adds a day up over its crews, and says when one is over", () => {
  const crews = [CREW_A, CREW_B];
  assert.deepEqual(
    hoursOn(
      site({
        crews,
        work_orders: [
          job("WO-1", { estimated_hours: 14 }),
          job("WO-2", { crew_id: CREW_B.id, estimated_hours: 3.5 }),
        ],
      }),
    ),
    { planned: 17.5, available: 24, left: 6.5, over: 0, unestimated: 0 },
  );
  assert.deepEqual(
    hoursOn(
      site({ work_orders: [job("WO-1", { estimated_hours: 18 })], crews }),
    ),
    { planned: 18, available: 24, left: 6, over: 0, unestimated: 0 },
  );
  assert.deepEqual(
    hoursOn(site({ work_orders: [job("WO-1", { estimated_hours: 18 })] })),
    { planned: 18, available: 12, left: 0, over: 6, unestimated: 0 },
  );
});

it("doesn't know what a day has left while a job has no estimate, unless it is over", () => {
  const unestimated = job("WO-2", {
    crew_id: CREW_B.id,
    estimated_hours: null,
  });
  const crews = [CREW_A, CREW_B];
  assert.deepEqual(
    hoursOn(site({ crews, work_orders: [job("WO-1"), unestimated] })),
    { planned: 4, available: 24, left: null, over: 0, unestimated: 1 },
  );
  assert.deepEqual(
    hoursOn(
      site({
        crews,
        work_orders: [job("WO-1", { estimated_hours: 30 }), unestimated],
      }),
    ),
    { planned: 30, available: 24, left: 0, over: 6, unestimated: 1 },
  );
  // Exactly full: the job without an estimate may already put it over.
  assert.deepEqual(
    hoursOn(
      site({
        crews,
        work_orders: [job("WO-1", { estimated_hours: 24 }), unestimated],
      }),
    ),
    { planned: 24, available: 24, left: null, over: 0, unestimated: 1 },
  );
});

it("keeps hours with no crew or no shift out of a day's totals", () => {
  const work = site({
    crews: [CREW_A, crew("crew-x", null)],
    work_orders: [
      job("WO-1"),
      job("WO-2", { crew_id: null }),
      job("WO-3", { crew_id: null, estimated_hours: null }),
      job("WO-4", { crew_id: "crew-x", scheduled_shift_id: null }),
    ],
  });
  assert.deepEqual(hoursOn(work), {
    planned: 4,
    available: 12,
    left: 8,
    over: 0,
    unestimated: 0,
  });
  assert.deepEqual(
    plannerCapacity(work, TUE).rows.map(({ id, counted }) => [id, counted]),
    [
      ["crew:crew-a", true],
      ["crew:crew-x", false],
      ["shift:shift-day", false],
    ],
  );
});

it("counts work planned on a crew's day off as over", () => {
  assert.deepEqual(
    hoursOn(site({ work_orders: [job("WO-1", { scheduled_day: SUN })] }), SUN),
    { planned: 4, available: 0, left: 0, over: 4, unestimated: 0 },
  );
  assert.deepEqual(hoursOn(site(), SUN), {
    planned: 0,
    available: 0,
    left: 0,
    over: 0,
    unestimated: 0,
  });
});

it("lists a day's jobs with unready ones first, then by start, priority and code", () => {
  const day = jobsOn(
    site({
      work_orders: [
        job("WO-1", { scheduled_start_time: "07:00" }),
        job("WO-2", { priority: 1 }),
        job("WO-3", { readiness: UNMET, scheduled_start_time: "15:00" }),
        job("WO-4", { readiness: UNMET, scheduled_start_time: "09:00" }),
        job("WO-5", { readiness: UNMET, status: "in_progress", priority: 4 }),
        job("WO-6", { status: "cancelled" }),
        job("WO-7", { scheduled_day: WED }),
      ],
    }),
  );
  assert.deepEqual(
    day?.jobs.map(({ order, unmet }) => [order.id, unmet]),
    [
      ["WO-4", ["permit_or_lockout"]],
      ["WO-3", ["permit_or_lockout"]],
      ["WO-1", []],
      ["WO-2", []],
      ["WO-5", []],
    ],
  );
  assert.equal(day?.unready, 2);
});

it("still lists a job the week has no row for, and says its hours aren't shown", () => {
  const day = jobsOn(
    site({
      work_orders: [
        job("WO-1", { crew_id: null, scheduled_shift_id: "shift-old" }),
      ],
      shifts: [DAY_SHIFT, { ...NIGHT_SHIFT, id: "shift-old", archived_at: AT }],
    }),
  );
  assert.equal(day?.jobs.length, 1);
  assert.equal(day?.unplaced, 1);
});

it("puts late and unready jobs beside the week, earliest first", () => {
  const { attention } = plannerCapacity(
    site({
      work_orders: [
        job("WO-1", { readiness: UNMET, scheduled_day: WED }),
        job("WO-2", { scheduled_day: "2026-12-10" }),
        job("WO-3", { scheduled_day: "2026-12-10", status: "complete" }),
        job("WO-4"),
        job("WO-5", { readiness: UNMET, scheduled_day: "2026-12-30" }),
      ],
    }),
    TUE,
  );
  assert.deepEqual(
    attention.map(({ order, late }) => [order.id, late]),
    [
      ["WO-2", true],
      ["WO-1", false],
    ],
  );
});

it("tells a site with no crews or shifts from a week with no jobs", () => {
  assert.deepEqual(
    plannerCapacity(site({ crews: [], shifts: [] }), TUE).rows,
    [],
  );
  const quiet = plannerCapacity(site(), TUE);
  assert.equal(quiet.rows.length, 1);
  assert.ok(quiet.days.every(({ jobs }) => jobs.length === 0));
});

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

function open(t: TestContext, session: Session, day?: string) {
  t.mock.timers.enable({
    apis: ["setInterval", "setTimeout", "Date"],
    now: Date.parse(AT),
  });
  const now = {
    person_id: "person-1",
    session,
    reads: 0,
    answer: null as MonitorRead<never> | null,
    held: null as Promise<void> | null,
    write: () => {},
  };
  const home = createPlannerHome({
    who: () => now,
    day,
    dataChanged(listener) {
      now.write = listener;
      return () => {
        now.write = () => {};
      };
    },
    read: async () => {
      now.reads++;
      if (now.held) await now.held;
      return (
        now.answer ?? {
          kind: "ok",
          value: {
            site_id: SITE,
            as_of: new Date().toISOString(),
            filters: openingBacklogView.filters,
            data: site({ work_orders: [job("WO-1")] }),
          },
        }
      );
    },
  });
  t.after(() => home.close());
  return { now, home };
}

const planner = withRole(sampleSession, "Planner");

it("opens on today and keeps the week while another day is selected", async (t) => {
  const { home } = open(t, planner);
  assert.equal(home.current().kind, "loading");
  await settle();
  const before = home.current();
  assert.ok(before.kind === "ready");
  assert.equal(before.selected, TUE);
  assert.equal(home.select(WED), true);
  const after = home.current();
  assert.ok(after.kind === "ready");
  assert.equal(after.selected, WED);
  assert.deepEqual(after.capacity, before.capacity);
  assert.equal(home.select("2027-01-04"), false);
  assert.partialDeepStrictEqual(home.current(), { selected: WED });
});

it("comes back to the day it left, or today once that week has passed", async (t) => {
  const { home } = open(t, planner, WED);
  await settle();
  assert.partialDeepStrictEqual(home.current(), { selected: WED });
  t.mock.timers.setTime(Date.parse("2026-12-29T15:00:00.000Z"));
  await home.refresh();
  assert.partialDeepStrictEqual(home.current(), { selected: "2026-12-29" });
});

it("never reads or shows the week without planning rights", async (t) => {
  for (const session of [
    withRole(sampleSession, "Viewer"),
    withRole(sampleSession, "Supervisor"),
    { ...planner, guest: { ends_on: "2026-12-31" } },
  ]) {
    const { now, home } = open(t, session);
    await settle();
    assert.deepEqual(home.current(), { kind: "hidden" });
    assert.equal(now.reads, 0);
    home.close();
    t.mock.timers.reset();
  }
});

const changes: [what: string, change: Partial<HomeAccess>][] = [
  ["the Planner role goes", { session: withRole(planner, "Viewer") }],
  ["the site changes", { session: { ...planner, currentSiteCode: "T01" } }],
  ["another person signs in", { person_id: "person-2" }],
];
for (const [what, change] of changes)
  it(`drops the loaded week when ${what}`, async (t) => {
    const { now, home } = open(t, planner);
    await settle();
    const { person_id, session } = now;
    Object.assign(now, change);
    assert.deepEqual(home.current(), { kind: "hidden" });
    assert.equal(home.select(WED), false);
    Object.assign(now, { person_id, session });
    assert.equal(home.current().kind, "loading");
    await home.refresh();
    assert.equal(home.current().kind, "ready");
  });

function hold(now: ReturnType<typeof open>["now"]) {
  let release = () => {};
  now.held = new Promise<void>((resolve) => {
    release = resolve;
  });
  return () => {
    now.held = null;
    release();
  };
}

it("drops an answer that lands after the account switched, and reads no more for it", async (t) => {
  const { now, home } = open(t, planner);
  await settle();
  const release = hold(now);
  const reading = home.refresh();
  await home.refresh();
  assert.equal(now.reads, 2);
  now.person_id = "person-2";
  release();
  await reading;
  assert.equal(now.reads, 2);
  now.person_id = "person-1";
  assert.equal(home.current().kind, "loading");
  await home.refresh();
  assert.equal(home.current().kind, "ready");
});

it("ages the week by the clock while timers are suspended, and shows it again once read", async (t) => {
  const { now, home } = open(t, planner, WED);
  await settle();
  const at = (age: number) => {
    t.mock.timers.setTime(Date.parse(AT) + age);
    const state = home.current();
    assert.equal(home.current(), state);
    return state;
  };
  const fresh = home.current();
  assert.equal(at(MONITOR_STALE_MS - 1), fresh);
  assert.partialDeepStrictEqual(at(MONITOR_STALE_MS), {
    kind: "ready",
    as_of: AT,
    stale: true,
  });
  assert.equal(at(MONITOR_EXPIRES_MS - 1).kind, "ready");
  assert.deepEqual(at(MONITOR_EXPIRES_MS), {
    kind: "expired",
    failure: null,
    refreshing: false,
  });
  assert.equal(home.select(TUE), false);
  assert.equal(now.reads, 1);

  now.answer = { kind: "failed", reason: "no_connection" };
  await home.refresh();
  assert.deepEqual(home.current(), {
    kind: "expired",
    failure: "no_connection",
    refreshing: false,
  });
  now.answer = null;
  await home.refresh();
  assert.partialDeepStrictEqual(home.current(), {
    kind: "ready",
    stale: false,
    failure: null,
    selected: WED,
  });
});

it("keeps nothing once closed, even from an answer that lands later", async (t) => {
  const { now, home } = open(t, planner);
  await settle();
  now.write();
  await settle();
  assert.equal(now.reads, 2);
  let heard = 0;
  const release = hold(now);
  const reading = home.refresh();
  home.subscribe(() => heard++);
  home.close();
  assert.deepEqual(home.current(), { kind: "loading" });
  release();
  await reading;
  const { reads } = now;
  now.write();
  t.mock.timers.tick(MONITOR_REFRESH_MS * 2);
  await home.refresh();
  assert.deepEqual(home.current(), { kind: "loading" });
  assert.deepEqual([now.reads, heard], [reads, 0]);
});

it("keeps a dated week when a later read fails, and clears it when access is lost", async (t) => {
  const { now, home } = open(t, planner);
  await settle();
  now.answer = { kind: "failed", reason: "failed" };
  t.mock.timers.tick(MONITOR_REFRESH_MS);
  await settle();
  assert.partialDeepStrictEqual(home.current(), {
    kind: "ready",
    as_of: AT,
    stale: true,
    failure: "failed",
  });
  now.answer = { kind: "lost", loss: "access" };
  await home.refresh();
  assert.deepEqual(home.current(), { kind: "lost", loss: "access" });
  const { reads } = now;
  await home.refresh();
  assert.equal(now.reads, reads);
});

it("shows a failed first read as a failure, not an empty week", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  const home = createPlannerHome({
    who: () => ({ person_id: "person-1", session: planner }),
    read: async () => ({ kind: "failed", reason: "no_connection" }),
  });
  t.after(() => home.close());
  await settle();
  assert.deepEqual(home.current(), {
    kind: "failed",
    failure: "no_connection",
    refreshing: false,
  });
});

const HOME: HomeState = {
  filters: openingBacklogView.filters,
  follows: ["maintenance"],
  position: { section: "maintenance", offset: 40 },
};

function shortcuts(session: Session, openDay?: (day: string) => void) {
  const now = { person_id: "person-1", session };
  return {
    now,
    home: createHomeShortcuts({
      read: () => ({
        ...now,
        destinations: { assign_work: { open: () => {}, openDay } },
      }),
    }),
  };
}

it("opens the selected day in Planner's Week and returns to it on Home", () => {
  const opened: string[] = [];
  const { home } = shortcuts(planner, (day) => opened.push(day));
  assert.equal(home.openDay(WED, HOME), true);
  assert.deepEqual(opened, [WED]);
  assert.deepEqual(home.back(), { ...HOME, planner_day: WED });
  assert.equal(home.back(), null);
});

it("opens no day after planning rights go, for a bad date or where days can't open", () => {
  const opened: string[] = [];
  const { now, home } = shortcuts(planner, (day) => opened.push(day));
  assert.equal(home.openDay("2026-02-30", HOME), false);
  now.session = withRole(planner, "Viewer");
  assert.equal(home.openDay(WED, HOME), false);
  assert.equal(shortcuts(planner).home.openDay(WED, HOME), false);
  assert.deepEqual(opened, []);
  assert.equal(home.back(), null);
});
