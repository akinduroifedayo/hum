import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  hasPersonalList,
  type Role,
  type Session,
  type TodayOrder,
  type TodaySection,
  todayLists,
} from "@hum/session";
import { type HomeInput, homeOf } from "../src/home/home.ts";

// What's yours now on the phone's Today (#864), as shipped on main: the
// shared classifier (`todayLists`) sorts the jobs into sections, and
// `homeOf` decides the featured job, the groups, the count and the state.

const ME = "a0000000-0000-4000-8000-000000000001";
const NOW = new Date("2026-12-03T18:00:00.000Z");
const TZ = "America/Chicago";
const TODAY = "2026-12-03";
const YESTERDAY = "2026-12-02";

type Job = TodayOrder & { estimated_hours: number | null };
type Timer = "none" | "running" | "stopped" | "held";

function job(id: string, over: Partial<Job> = {}): Job {
  return {
    id,
    code: null,
    status: "scheduled",
    status_since: "2026-12-03T08:00:00.000Z",
    priority: 3,
    finish_by: "2027-01-10T14:00:00.000Z",
    scheduled_day: TODAY,
    lead_id: ME,
    assignee_ids: [],
    crew_id: null,
    scheduled_shift_id: null,
    scheduled_start_time: null,
    estimated_hours: 1,
    ...over,
  };
}

const running = (id: string, over: Partial<Job> = {}) =>
  job(id, { status: "in_progress", ...over });
const onHold = (id: string, over: Partial<Job> = {}) =>
  job(id, { status: "on_hold", ...over });
const complete = (id: string, over: Partial<Job> = {}) =>
  job(id, { status: "complete", ...over });

/** Today's sections as the phone builds them, from the shared classifier. */
function listOf(
  jobs: Job[],
  {
    timers = {},
    shift = null,
    today = TODAY,
  }: {
    timers?: Record<string, Timer>;
    shift?: HomeInput["today"]["shift"];
    today?: string;
  } = {},
): HomeInput["today"] {
  const lists = todayLists(jobs, {
    personId: ME,
    crews: [],
    shifts: [],
    now: NOW,
    timeZone: TZ,
    worked: new Set(),
    completions: new Map(
      jobs
        .filter((j) => j.status === "complete")
        .map((j) => [j.id, { by: ME, at: "2026-12-03T17:00:00.000Z" }]),
    ),
  });
  const rows = (section: TodaySection) =>
    lists[section].map((order) => ({
      order,
      timer: { state: timers[order.id] ?? "none" },
    }));
  return {
    today,
    shift,
    sections: {
      active: rows("active"),
      up_next: rows("up_next"),
      carried_over: rows("carried_over"),
      done: rows("done"),
    },
  };
}

function home(
  today: HomeInput["today"],
  over: Partial<Omit<HomeInput, "today">> = {},
) {
  return homeOf({
    today,
    refreshCount: 0,
    online: true,
    syncError: false,
    syncedOnce: true,
    frozen: null,
    ...over,
  });
}

describe("the featured job (#864)", () => {
  it("features the in-progress job with my timer running, even when another is listed first", () => {
    const today = listOf(
      [running("first", { priority: 1 }), running("mine", { priority: 2 })],
      { timers: { first: "stopped", mine: "running" } },
    );
    const h = home(today);
    assert.deepEqual(h.featured, { id: "mine", inProgress: true });
    assert.deepEqual(h.groups.inProgress, ["mine", "first"]);
  });

  it("features the first in-progress job when my timer is stopped or has never run on any", () => {
    const stopped = home(
      listOf(
        [running("first", { priority: 1 }), running("second", { priority: 2 })],
        { timers: { first: "stopped", second: "stopped" } },
      ),
    );
    assert.deepEqual(stopped.featured, { id: "first", inProgress: true });
    assert.deepEqual(stopped.groups.inProgress, ["first", "second"]);

    const noHistory = home(listOf([running("helping")]));
    assert.deepEqual(noHistory.featured, { id: "helping", inProgress: true });
    assert.deepEqual(noHistory.groups.inProgress, ["helping"]);
  });

  it("features the first to-do job not on hold only when nothing is in progress", () => {
    const today = listOf([
      onHold("held", { priority: 1 }),
      job("todo", { priority: 2 }),
    ]);
    assert.deepEqual(home(today).featured, { id: "todo", inProgress: false });
  });

  it("features nothing on a day with nothing open", () => {
    assert.equal(home(listOf([complete("done")])).featured, null);
    assert.equal(home(listOf([])).featured, null);
  });
});

describe("the groups and their order (#864)", () => {
  it("lists a mixed day in order, a scheduled job staying in Up next while another is in progress", () => {
    const today = listOf(
      [
        running("stopped-timer", { priority: 1 }),
        running("running-timer", { priority: 3 }),
        job("timed", { priority: 2, scheduled_start_time: "09:00" }),
        job("untimed", { priority: 2 }),
        job("urgent", { priority: 1 }),
        job("from-yesterday", { priority: 4, scheduled_day: YESTERDAY }),
        onHold("held-today", { priority: 2 }),
        onHold("held-yesterday", { priority: 1, scheduled_day: YESTERDAY }),
        complete("done-today"),
      ],
      { timers: { "stopped-timer": "stopped", "running-timer": "running" } },
    );
    assert.deepEqual(home(today).groups, {
      inProgress: ["running-timer", "stopped-timer"],
      next: [],
      onHold: ["held-today", "held-yesterday"],
      upNext: ["from-yesterday", "urgent", "timed", "untimed"],
      done: ["done-today"],
    });
  });

  it("shows the next job as its own group only while nothing is in progress", () => {
    const toDo = [
      job("first", { priority: 1 }),
      job("second", { priority: 2 }),
    ];
    const idle = home(listOf(toDo)).groups;
    assert.deepEqual(idle.next, ["first"]);
    assert.deepEqual(idle.upNext, ["second"]);

    const busy = home(listOf([...toDo, running("working")])).groups;
    assert.deepEqual(busy.next, []);
    assert.deepEqual(busy.upNext, ["first", "second"]);
  });

  it("lists to-do jobs on hold, then held jobs carried from past days", () => {
    const today = listOf([
      onHold("carried", { priority: 1, scheduled_day: YESTERDAY }),
      onHold("held-b", { priority: 3 }),
      onHold("held-a", { priority: 2 }),
    ]);
    assert.deepEqual(home(today).groups.onHold, [
      "held-a",
      "held-b",
      "carried",
    ]);
  });

  it("counts a day with only held jobs, with no featured or next job", () => {
    const h = home(
      listOf([
        onHold("held-today"),
        onHold("held-yesterday", { scheduled_day: YESTERDAY }),
      ]),
    );
    assert.equal(h.count, 2);
    assert.equal(h.featured, null);
    assert.deepEqual(h.groups.next, []);
    assert.deepEqual(h.groups.upNext, []);
    assert.equal(h.state, "busy");
  });

  it("makes an unstarted job from a past day the next job, and sends a held one from a past day to On hold", () => {
    const h = home(
      listOf([
        job("today", { priority: 1 }),
        job("unstarted-yesterday", { priority: 4, scheduled_day: YESTERDAY }),
        onHold("held-yesterday", { priority: 1, scheduled_day: YESTERDAY }),
      ]),
    );
    assert.deepEqual(h.featured, {
      id: "unstarted-yesterday",
      inProgress: false,
    });
    assert.deepEqual(h.groups.next, ["unstarted-yesterday"]);
    assert.deepEqual(h.groups.upNext, ["today"]);
    assert.deepEqual(h.groups.onHold, ["held-yesterday"]);
  });
});

describe("the count and hours (#864)", () => {
  it("counts in-progress, to-do and held jobs but not Done, a missing estimate as 0", () => {
    const h = home(
      listOf([
        running("working", { estimated_hours: 2 }),
        job("todo", { estimated_hours: null }),
        onHold("held", { estimated_hours: 1.5 }),
        complete("done", { estimated_hours: 4 }),
      ]),
    );
    assert.equal(h.count, 3);
    assert.equal(h.hours, 3.5);
  });
});

describe("the frozen order (#864)", () => {
  // Read one: in progress, two to-do and one held, one Done.
  const first = [
    running("working", { priority: 2 }),
    job("a", { priority: 2, estimated_hours: 1 }),
    job("b", { priority: 3, estimated_hours: 1 }),
    onHold("held", { priority: 1, estimated_hours: 1 }),
    complete("done-1"),
  ];
  // Read two: `b` re-ranked above `a`, a new to-do and a new held job, a
  // second job in progress with my timer, and a second Done.
  const second = [
    running("working", { priority: 2 }),
    running("joined", { priority: 1 }),
    job("a", { priority: 2, estimated_hours: 1 }),
    job("b", { priority: 1, estimated_hours: 1 }),
    job("new", { priority: 1, estimated_hours: 1 }),
    onHold("held", { priority: 1, estimated_hours: 1 }),
    onHold("held-new", { priority: 1, estimated_hours: 1 }),
    complete("done-1"),
    complete("done-2"),
  ];
  const timers = { joined: "running" } as const;

  it("keeps the to-do order and hides new jobs under one key; in-progress and Done jobs are never frozen", () => {
    const one = home(listOf(first));
    assert.deepEqual(one.groups.upNext, ["a", "b"]);
    assert.equal(one.count, 4);

    // A clock tick re-reads the list: same day, same shift, same key.
    const two = home(listOf(second, { timers }), { frozen: one.frozen });
    assert.equal(two.frozen, one.frozen);
    assert.deepEqual(two.groups, {
      inProgress: ["joined", "working"],
      next: [],
      onHold: ["held"],
      upNext: ["a", "b"],
      done: ["done-1", "done-2"],
    });
    assert.equal(two.count, 5);
    assert.equal(two.hours, 5);
  });

  it("moves a job started under the same key to In progress", () => {
    const one = home(listOf(first));
    const started = first.map((j) =>
      j.id === "a" ? { ...j, status: "in_progress" as const } : j,
    );
    const two = home(listOf(started, { timers: { a: "running" } }), {
      frozen: one.frozen,
    });
    assert.deepEqual(two.featured, { id: "a", inProgress: true });
    assert.deepEqual(two.groups.inProgress, ["a", "working"]);
    assert.deepEqual(two.groups.upNext, ["b"]);
    assert.equal(two.count, 4);
  });

  // Each new key shows the classifier's order and every job.
  const fresh = {
    inProgress: ["joined", "working"],
    next: [],
    onHold: ["held", "held-new"],
    upNext: ["b", "new", "a"],
    done: ["done-1", "done-2"],
  };

  it("takes a new order on a refresh", () => {
    const one = home(listOf(first));
    const two = home(listOf(second, { timers }), {
      frozen: one.frozen,
      refreshCount: 1,
    });
    assert.notEqual(two.frozen, one.frozen);
    assert.deepEqual(two.groups, fresh);
    assert.equal(two.count, 7);
  });

  it("takes a new order on a new shift", () => {
    const early = { day: TODAY, shift: { id: "early" } };
    const late = { day: TODAY, shift: { id: "late" } };
    const one = home(listOf(first, { shift: early }));
    const same = home(listOf(second, { timers, shift: early }), {
      frozen: one.frozen,
    });
    assert.deepEqual(same.groups.upNext, ["a", "b"]);
    const two = home(listOf(second, { timers, shift: late }), {
      frozen: one.frozen,
    });
    assert.deepEqual(two.groups, fresh);
  });

  it("takes a new order on a new site day when there's no shift", () => {
    const one = home(listOf(first));
    const two = home(listOf(second, { timers, today: "2026-12-04" }), {
      frozen: one.frozen,
    });
    assert.deepEqual(two.groups, fresh);
  });

  it("takes a new order once the phone first syncs", () => {
    const one = home(listOf(first), { syncedOnce: false });
    const two = home(listOf(second, { timers }), {
      frozen: one.frozen,
      syncedOnce: true,
    });
    assert.deepEqual(two.groups, fresh);
  });
});

describe("the screen state (#864)", () => {
  it("is loading with nothing listed, never synced, online and no sync error", () => {
    assert.equal(home(listOf([]), { syncedOnce: false }).state, "loading");
  });

  it("is empty with nothing listed otherwise, offline with nothing saved included", () => {
    const nothing = listOf([]);
    assert.equal(
      home(nothing, { syncedOnce: false, online: false }).state,
      "empty",
    );
    assert.equal(
      home(nothing, { syncedOnce: false, syncError: true }).state,
      "empty",
    );
    assert.equal(home(nothing, { syncedOnce: true }).state, "empty");
  });

  it("is all done with only Done listed, before the first sync too", () => {
    const h = home(listOf([complete("done")]), { syncedOnce: false });
    assert.equal(h.state, "allDone");
    assert.equal(h.count, 0);
    assert.deepEqual(h.groups.done, ["done"]);
  });

  it("is busy with open work, with or without Done", () => {
    assert.equal(home(listOf([job("todo")])).state, "busy");
    const h = home(listOf([job("todo"), complete("done")]));
    assert.equal(h.state, "busy");
    assert.deepEqual(h.groups.done, ["done"]);
  });
});

describe("who gets the personal list (#864)", () => {
  const at = (
    siteRoles: Role[],
    companyRole: Role | null = null,
    guest?: Session["guest"],
  ): Session => ({
    person: { name: "Rowan Pike", initials: "RP" },
    sites: [
      {
        id: "5a1e0000-0000-4000-8000-0000000000f1",
        code: "F01",
        name: "Sample Plant",
        time_zone: TZ,
        currency: "USD",
      },
    ],
    rolesAt: { F01: siteRoles },
    currentSiteCode: "F01",
    companyRole,
    ...(guest && { guest }),
  });
  const staff = (siteRoles: Role[], companyRole: Role | null = null) =>
    hasPersonalList({ guest: false, shown: at(siteRoles, companyRole) });

  it("gives a guest the list with no role at all", () => {
    assert.equal(
      hasPersonalList({
        guest: true,
        shown: at([], null, { ends_on: "2026-12-31" }),
      }),
      true,
    );
  });

  it("gives a site Technician or Team lead the list", () => {
    assert.equal(staff(["Technician"]), true);
    assert.equal(staff(["Team lead"]), true);
    assert.equal(staff(["Technician", "Planner"]), true);
  });

  it("keeps a Planner or Supervisor alone on the work order list", () => {
    assert.equal(staff(["Planner"]), false);
    assert.equal(staff(["Supervisor"]), false);
  });

  it("counts a company Technician only with a site role that starts work", () => {
    assert.equal(staff(["Viewer"], "Technician"), false);
    assert.equal(staff(["Planner"], "Technician"), true);
  });
});
