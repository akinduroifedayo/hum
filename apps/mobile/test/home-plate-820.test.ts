import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hasPersonalList, type Role, roles, type Session } from "@hum/session";
import {
  type Home,
  laterTimeOf,
  laterTodayOf,
  onSpotRowShows,
  plateActionsOf,
  plateFactsOf,
  plateFilledOf,
  plateStateOf,
  quietLineOf,
} from "../src/home/home.ts";
import { addActions, tabLayout } from "../src/shell/tabs.ts";

// The phone Home restyle (#820, DESIGN.md *Now plate and Later today*): the
// derived values the Now plate and Later today draw from #864's model.

const groups = (over: Partial<Home["groups"]> = {}): Home["groups"] => ({
  inProgress: [],
  next: [],
  onHold: [],
  upNext: [],
  done: [],
  ...over,
});

describe("which state shows (#820)", () => {
  it("shows Nothing on your list today with no jobs, and Nothing needs you right now when all done", () => {
    assert.equal(quietLineOf("empty"), "nothingOnList");
    assert.equal(quietLineOf("allDone"), "nothingNeedsYou");
  });

  it("shows no quiet line while loading or with open work, held jobs only included", () => {
    assert.equal(quietLineOf("loading"), null);
    assert.equal(quietLineOf("busy"), null);
  });
});

describe("Later today (#820)", () => {
  it("lists other jobs in progress, then held jobs, then jobs not started, never the plate's job", () => {
    const later = laterTodayOf({
      featured: { id: "mine", inProgress: true },
      groups: groups({
        inProgress: ["mine", "helping"],
        onHold: ["held-a", "held-b"],
        upNext: ["p1", "p2"],
        done: ["finished"],
      }),
    });
    assert.deepEqual(later, ["helping", "held-a", "held-b", "p1", "p2"]);
  });

  it("leaves the next job on the plate when nothing is in progress", () => {
    const later = laterTodayOf({
      featured: { id: "next", inProgress: false },
      groups: groups({
        next: ["next"],
        onHold: ["held"],
        upNext: ["after"],
      }),
    });
    assert.deepEqual(later, ["held", "after"]);
  });

  it("lists every held job when only held jobs are left, with no plate", () => {
    const later = laterTodayOf({
      featured: null,
      groups: groups({ onHold: ["held-a", "held-b"] }),
    });
    assert.deepEqual(later, ["held-a", "held-b"]);
  });

  it("shows the start time in the time column, else the planned duration, else nothing", () => {
    assert.equal(
      laterTimeOf({ startTime: "09:30", estimatedHours: 2 }),
      "09:30",
    );
    assert.equal(
      laterTimeOf({ startTime: null, estimatedHours: 1.5 }),
      "1.5 h",
    );
    assert.equal(laterTimeOf({ startTime: null, estimatedHours: null }), null);
  });
});

describe("the Now plate's buttons (#820)", () => {
  it("next job, not started: Start work, More", () => {
    assert.deepEqual(
      plateActionsOf({ inProgress: false, start: "start_work", mayHold: true }),
      { primary: "start_work", secondary: "more" },
    );
  });

  it("in progress with my timer stopped: Start my timer, Put on hold…", () => {
    assert.deepEqual(
      plateActionsOf({ inProgress: true, start: "start_timer", mayHold: true }),
      { primary: "start_timer", secondary: "hold" },
    );
  });

  it("in progress with my timer running: no primary, Put on hold… alone", () => {
    assert.deepEqual(
      plateActionsOf({ inProgress: true, start: null, mayHold: true }),
      { primary: null, secondary: "hold" },
    );
  });

  it("gives More in place of Put on hold… to someone who can't hold the job", () => {
    assert.equal(
      plateActionsOf({ inProgress: true, start: null, mayHold: false })
        .secondary,
      "more",
    );
  });

  it("has the screen's filled button when it offers one, but not a locked start", () => {
    for (const [start, blocked, filled] of [
      ["start_work", false, true],
      ["start_work", true, false],
      ["start_timer", false, true],
      ["start_timer", true, true],
      [null, false, false],
      [null, true, false],
    ] as const)
      assert.equal(
        plateFilledOf({ start, blocked }),
        filled,
        `${start}, blocked ${blocked}`,
      );
  });

  it("shows In progress on a job in progress, Not ready on an unmet check, else the status alone", () => {
    assert.equal(plateStateOf({ inProgress: true, unmet: true }), "inProgress");
    assert.equal(plateStateOf({ inProgress: false, unmet: true }), "notReady");
    assert.equal(plateStateOf({ inProgress: false, unmet: false }), null);
  });
});

describe("the Now plate's facts in words (#1351)", () => {
  const none = {
    inProgress: false,
    myTimeMs: 0,
    steps: null,
    priority: null,
    estimatedHours: null,
  };

  it("says steps, priority and estimate, and has my time only on a job in progress", () => {
    const known = {
      myTimeMs: 95 * 60_000,
      steps: { done: 2, total: 6 },
      priority: 2,
      estimatedHours: 1.5,
    };
    const words = ["2 of 6 steps", "Priority 2", "Estimate 1.5 h"];
    assert.deepEqual(plateFactsOf({ ...known, inProgress: true }), {
      myTime: "1 h 35 min",
      words,
    });
    assert.deepEqual(plateFactsOf({ ...known, inProgress: false }), {
      myTime: null,
      words,
    });
  });

  it("says no steps done as 0, and one step in the singular", () => {
    const steps = (done: number, total: number) =>
      plateFactsOf({ ...none, steps: { done, total } }).words;
    assert.deepEqual(steps(0, 6), ["0 of 6 steps"]);
    assert.deepEqual(steps(1, 1), ["1 of 1 step"]);
  });

  it("leaves out a fact with no data: no checklist, an empty one, or no estimate", () => {
    const words = (steps: { done: number; total: number } | null) =>
      plateFactsOf({ ...none, steps, priority: 3 }).words;
    assert.deepEqual(words(null), ["Priority 3"]);
    assert.deepEqual(words({ done: 0, total: 0 }), ["Priority 3"]);
  });

  it("has no words when nothing is known, so the line goes", () => {
    assert.deepEqual(plateFactsOf(none), { myTime: null, words: [] });
  });
});

describe("Start a Breakdown now as a plain row (#820)", () => {
  it("stays only for someone who also plans, whose + › Work order opens a planned work order", () => {
    for (const state of ["empty", "allDone", "busy"] as const)
      assert.equal(
        onSpotRowShows({ onTheSpot: true, plans: true, state }),
        true,
      );
    assert.equal(
      onSpotRowShows({ onTheSpot: true, plans: true, state: "loading" }),
      false,
    );
  });

  it("goes for a Technician, whose + › Work order starts on-the-spot work", () => {
    assert.equal(
      onSpotRowShows({ onTheSpot: true, plans: false, state: "empty" }),
      false,
    );
    assert.equal(
      onSpotRowShows({ onTheSpot: false, plans: true, state: "empty" }),
      false,
    );
  });
});

describe("the rows Home drops, and where their work went (#820, #857)", () => {
  const siteOf = (held: Role[], guest = false): Session => ({
    person: { name: "Rowan Pike", initials: "RP" },
    sites: [
      {
        id: "5a1e0000-0000-4000-8000-0000000000f1",
        code: "F01",
        name: "Sample Plant",
        time_zone: "America/Chicago",
        currency: "USD",
      },
    ],
    rolesAt: { F01: held },
    currentSiteCode: "F01",
    companyRole: null,
    ...(guest && { guest: { ends_on: "2026-12-31" } }),
  });
  const people: { held: Role[]; guest: boolean }[] = [
    ...roles.map((role) => ({ held: [role], guest: false })),
    { held: ["Technician", "Planner"], guest: false },
    { held: ["Team lead", "Requester"], guest: false },
    { held: [], guest: true },
  ];

  it("puts Work on the bar for everyone with Home's personal list, so All work orders goes", () => {
    const listed = people.filter(({ held, guest }) =>
      hasPersonalList({ guest, shown: siteOf(held, guest) }),
    );
    assert.ok(listed.length >= 4);
    for (const { held, guest } of listed)
      assert.ok(
        tabLayout({ held, guest }).bar.includes("work"),
        `${held.join(" + ") || "guest"}: Work on the bar`,
      );
  });

  it("offers a Technician + › Work order, which starts on-the-spot work", () => {
    assert.ok(
      addActions({ held: ["Technician"], guest: false }).includes("work-order"),
    );
  });
});
