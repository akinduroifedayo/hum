import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  type ChecklistResult,
  type ChecklistStep,
  checklistState,
  type ReadinessCheck,
  type ReadinessCheckName,
} from "@hum/session";
import {
  type BarInput,
  barSecondaryHeight,
  type LeadInput,
  type LeadState,
  leadStateOf,
  nextStepSentence,
  pageOrder,
  pinnedAt,
  type RecordBar,
  recordBarOf,
} from "../src/work-orders/record-page.ts";

const SITE = "6f1c2a52-0d0e-4b65-9a57-1f0d7c3b9a01";
const ORDER = "4e5f6071-8293-4a41-b5c6-d7e8f9012345";

function check(name: ReadinessCheckName, met = false): ReadinessCheck {
  return {
    check: name,
    met,
    note: null,
    applied_by_name: null,
    applied_by_role: null,
    applied_at: null,
    marked_by: null,
    marked_by_name: null,
    marked_by_role: null,
    marked_at: null,
  };
}

function step(n: number, title: string): ChecklistStep {
  return {
    id: `step-${n}`,
    site_id: SITE,
    work_order_id: ORDER,
    position: n,
    from_template_id: null,
    version: 1,
    section: "",
    kind: "pass_fail",
    title,
    required: true,
    reading_min: null,
    reading_max: null,
    reading_unit: null,
  };
}

function passed(n: number): ChecklistResult {
  return {
    id: `result-${n}`,
    site_id: SITE,
    work_order_id: ORDER,
    step_id: `step-${n}`,
    value: { kind: "pass_fail", outcome: "pass" },
    recorded_at: "2026-12-11T09:00:00Z",
    recorded_by: "person-1",
    recorded_by_name: "Tomás Reyes",
    made_offline: false,
    sync_seq: n,
  };
}

const STEPS = [
  step(1, "Isolate the line"),
  step(2, "Check the belt tension on the drive end"),
  step(3, "Run for five minutes"),
];

function lead(over: Partial<LeadInput>): LeadInput {
  return {
    status: "scheduled",
    readiness: [],
    approval: null,
    moveKinds: [],
    mayClose: false,
    myTimer: { canStart: false, running: false },
    hasStatusMoves: false,
    checklist: null,
    ...over,
  };
}

const sentence = (input: Partial<LeadInput>) =>
  nextStepSentence(leadStateOf(lead(input)));

function bar(state: LeadState, over: Partial<BarInput> = {}): RecordBar {
  return recordBarOf(state, {
    myTimer: { canStart: false, running: false },
    hasStatusMoves: true,
    reopenable: false,
    mayResume: false,
    approvalStops: false,
    showActivity: true,
    ...over,
  });
}

describe("the work order page order (#819)", () => {
  it("leads with what to do before costs and history, whatever the status", () => {
    for (const status of [
      "planned",
      "approved",
      "scheduled",
      "in_progress",
      "on_hold",
    ] as const)
      for (const unmet of [0, 2]) {
        const page = pageOrder({ status, unmet });
        const lead = page.findIndex((part) =>
          ["nextStep", "readiness", "hold"].includes(part),
        );
        assert.deepEqual(page.slice(0, 3), ["title", "exceptions", "machine"]);
        assert.equal(lead, 3, `${status}, ${unmet} unmet`);
        assert.ok(lead < page.indexOf("checklist"));
        assert.ok(page.indexOf("checklist") < page.indexOf("cost"));
        assert.deepEqual(page.slice(-3), ["cost", "history", "rest"]);
      }
  });

  it("the screen draws its parts from that order", () => {
    const screen = readFileSync(
      new URL("../src/work-orders/WorkOrdersScreen.tsx", import.meta.url),
      "utf8",
    );
    assert.match(screen, /const page: Record<PagePart, ReactNode>/);
    assert.match(screen, /pageOrder\(\{[^}]+\}\)\.map\(\(part\) =>/);
  });
});

describe("Next step: the lead slot, first match wins (#819)", () => {
  it("on hold has no Next step group: the Hold panel leads, even when it could start", () => {
    const state = leadStateOf(
      lead({ status: "on_hold", moveKinds: ["start"], hasStatusMoves: true }),
    );
    assert.deepEqual(state, { kind: "onHold" });
    assert.equal(nextStepSentence(state), null);
  });

  it("not started with Permit or lockout unmet reads the block reason, over other unmet checks", () => {
    assert.equal(
      sentence({
        moveKinds: ["start"],
        readiness: [check("parts_kitted"), check("permit_or_lockout")],
      }),
      "Permit or lockout must be met before work can start",
    );
  });

  it("not started with one other check unmet names it", () => {
    assert.equal(
      sentence({
        moveKinds: ["start"],
        readiness: [check("parts_kitted"), check("machine_available", true)],
      }),
      "Not ready: Parts kitted. You can still start.",
    );
  });

  it("not started with two or more unmet counts them", () => {
    assert.equal(
      sentence({
        moveKinds: ["start"],
        readiness: [check("parts_kitted"), check("machine_available")],
      }),
      "Not ready: 2 checks. You can still start.",
    );
  });

  it("not started and ready, or with no checks at all, reads Ready to start.", () => {
    assert.equal(
      sentence({
        moveKinds: ["start"],
        readiness: [check("parts_kitted", true)],
      }),
      "Ready to start.",
    );
    assert.equal(sentence({ moveKinds: ["start"] }), "Ready to start.");
  });

  it("a person who may not start it gets no group in an earlier status", () => {
    assert.equal(sentence({ moveKinds: ["back", "cancel"] }), null);
  });

  it("in progress names the first step with no result, in full", () => {
    const checklist = checklistState({ steps: STEPS, results: [passed(1)] });
    const state = leadStateOf(
      lead({
        status: "in_progress",
        myTimer: { canStart: true, running: false },
        checklist,
      }),
    );
    assert.deepEqual(state, {
      kind: "inProgress",
      step: {
        number: 2,
        total: 3,
        text: "Check the belt tension on the drive end",
      },
    });
    assert.equal(
      nextStepSentence(state),
      "Step 2 of 3: Check the belt tension on the drive end",
    );
  });

  it("in progress with no step left, or no checklist, says to complete it", () => {
    const done = checklistState({
      steps: STEPS,
      results: [passed(1), passed(2), passed(3)],
    });
    for (const checklist of [done, null])
      assert.equal(
        sentence({
          status: "in_progress",
          hasStatusMoves: true,
          checklist,
        }),
        "Complete the work order when the job is done.",
      );
  });

  it("in progress for a person who may not act has no group", () => {
    assert.equal(sentence({ status: "in_progress" }), null);
  });

  it("complete, for a person who may close it, points at the close-out", () => {
    assert.equal(
      sentence({ status: "complete", mayClose: true, hasStatusMoves: true }),
      "Check the close-out, then close it.",
    );
    assert.equal(
      sentence({ status: "complete", hasStatusMoves: true }),
      null,
      "complete for others",
    );
  });

  it("closed and cancelled have no group", () => {
    assert.equal(sentence({ status: "closed", hasStatusMoves: true }), null);
    assert.equal(sentence({ status: "cancelled" }), null);
  });
});

describe("the pinned bar per state (#819)", () => {
  const notStarted = (readiness: ReadinessCheck[]) =>
    leadStateOf(lead({ moveKinds: ["start"], readiness }));

  it("on hold: Resume work alone for a person who may resume", () => {
    assert.deepEqual(bar({ kind: "onHold" }, { mayResume: true }), {
      primary: "resume",
      secondary: null,
      activity: true,
    });
  });

  it("on hold, may not resume: Change status where they have a move, else only Activity", () => {
    assert.deepEqual(bar({ kind: "onHold" }), {
      primary: null,
      secondary: "changeStatus",
      activity: true,
    });
    assert.deepEqual(bar({ kind: "onHold" }, { hasStatusMoves: false }), {
      primary: null,
      secondary: null,
      activity: true,
    });
  });

  it("not started: a held Start work with Change status when Permit or lockout is unmet", () => {
    const held = bar(notStarted([check("permit_or_lockout")]));
    assert.equal(held.primary, "startBlocked");
    assert.equal(held.secondary, "changeStatus");
  });

  it("not started, warn or ready: Start work and Change status", () => {
    for (const readiness of [[check("parts_kitted")], []]) {
      const shown = bar(notStarted(readiness));
      assert.equal(shown.primary, "start");
      assert.equal(shown.secondary, "changeStatus");
    }
  });

  it("in progress: Start timer while your timer is stopped, Change status alone while it runs", () => {
    const working: LeadState = { kind: "inProgress", step: null };
    assert.deepEqual(
      bar(working, { myTimer: { canStart: true, running: false } }),
      { primary: "startTimer", secondary: "changeStatus", activity: true },
    );
    assert.deepEqual(
      bar(working, { myTimer: { canStart: false, running: true } }),
      { primary: null, secondary: "changeStatus", activity: true },
    );
  });

  it("complete for a closer: Change status only", () => {
    assert.deepEqual(bar({ kind: "closeOut" }), {
      primary: null,
      secondary: "changeStatus",
      activity: true,
    });
  });

  it("nothing next: Reopen where it may, else Change status, else only Activity", () => {
    assert.equal(
      bar({ kind: "none" }, { reopenable: true }).secondary,
      "reopen",
    );
    assert.equal(bar({ kind: "none" }).secondary, "changeStatus");
    assert.deepEqual(
      bar({ kind: "none" }, { hasStatusMoves: false, showActivity: false }),
      { primary: null, secondary: null, activity: false },
    );
  });

  it("a person who may only read gets no primary and no Change status", () => {
    const state = leadStateOf(lead({ status: "in_progress" }));
    assert.deepEqual(bar(state, { hasStatusMoves: false }), {
      primary: null,
      secondary: null,
      activity: true,
    });
  });
});

describe("the bar at large text (#819)", () => {
  const row = (
    primary: RecordBar["primary"],
    secondary: RecordBar["secondary"],
  ) => ({
    primary,
    secondary,
    activity: true,
  });

  it("pins the primary when there is one", () => {
    assert.deepEqual(pinnedAt(row("start", "changeStatus"), true), {
      kind: "one",
      action: "start",
    });
  });

  it("pins Change status when there is no primary", () => {
    assert.deepEqual(pinnedAt(row(null, "changeStatus"), true), {
      kind: "one",
      action: "changeStatus",
    });
  });

  it("pins Reopen when it is the only move", () => {
    assert.deepEqual(pinnedAt(row(null, "reopen"), true), {
      kind: "one",
      action: "reopen",
    });
  });

  it("draws no bar for a read-only record", () => {
    assert.deepEqual(pinnedAt(row(null, null), true), { kind: "none" });
  });

  it("keeps the whole row below large text, and Activity alone still has a bar", () => {
    const both = row("startTimer", "changeStatus");
    assert.deepEqual(pinnedAt(both, false), { kind: "row", bar: both });
    assert.equal(pinnedAt(row(null, null), false).kind, "row");
    assert.deepEqual(
      pinnedAt({ primary: null, secondary: null, activity: false }, false),
      { kind: "none" },
    );
  });
});

describe("the bar's secondary height (#819)", () => {
  it("is 48dp on Android and the bar's own 50pt on iOS", () => {
    assert.equal(barSecondaryHeight("android"), 48);
    assert.equal(barSecondaryHeight("ios"), 50);
  });
});

describe("a route in progress (#522)", () => {
  const started: LeadState = { kind: "inProgress", step: null };
  const myTimer = { canStart: true, running: false };
  it("fills the route action in place of Start timer", () => {
    assert.equal(bar(started, { myTimer }).primary, "startTimer");
    for (const route of ["continueRoute", "completeRoute"] as const)
      assert.deepEqual(bar(started, { myTimer, route }), {
        primary: route,
        secondary: "changeStatus",
        activity: true,
      });
  });
  it("keeps the start and resume actions before and after", () => {
    const route = "continueRoute" as const;
    assert.equal(
      bar(
        { kind: "notStarted", readiness: { kind: "ready" }, approval: null },
        { route },
      ).primary,
      "start",
    );
    assert.equal(
      bar({ kind: "onHold" }, { route, mayResume: true }).primary,
      "resume",
    );
    assert.equal(bar({ kind: "none" }, { route }).primary, null);
  });
});
