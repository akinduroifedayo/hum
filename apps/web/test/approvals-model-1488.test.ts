import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type ApprovalMatch,
  type DecidedApproval,
  emptyPlan,
  type WaitingApproval,
  type WorkOrder,
} from "@hum/session";
import { inboxBadge } from "../src/agent-proposals-model.ts";
import {
  createApprovalsApi,
  parseApprovalError,
} from "../src/approvals-api.ts";
import {
  approvalsWaiting,
  askedByText,
  changeLine,
  footOf,
  matchedLines,
  nextWaiting,
  queueRows,
  readinessHeading,
  reassignWords,
  rejectIntro,
  rejectProblem,
  reservedText,
  type SeenChange,
  seenChanges,
  startedText,
  withoutAnswered,
} from "../src/approvals-model.ts";
import { waitingRows } from "../src/notifications-model.ts";
import { checkRows } from "../src/readiness-model.ts";
import {
  approvalAction,
  approvalCheckLine,
  approvalHeldReason,
  approvalMark,
  approvalMarkOf,
  orderState,
} from "../src/work-order-approval-model.ts";
import { rowState } from "../src/work-orders/row-state.ts";
import { decision, GRACE, item, PRIYA, queue, SAM } from "./approval-items.ts";

// Deciding a work order's approval on the web (#1488). All names are invented.

const TZ = "America/Chicago";
const NOW = new Date("2026-12-23T20:30:00.000Z");
const foot = (over: Parameters<typeof item>[1], reader = GRACE.id) =>
  footOf(item("a1", over), reader, TZ, NOW);

describe("who the foot says decides", () => {
  it("names the other person who can, from either side", () => {
    assert.deepEqual(foot({}), {
      kind: "decide",
      text: "Nobody can start this until you or Sam Kim approve it.",
      own: false,
    });
    const backup = { you: { ...item("a1").you, as: "backup" as const } };
    assert.equal(
      foot(backup, SAM.id).kind === "decide" &&
        (foot(backup, SAM.id) as { text: string }).text,
      "Nobody can start this until you or Grace Mensah approve it.",
    );
    assert.equal(
      (foot({ backup: null }) as { text: string }).text,
      "Nobody can start this until you approve it.",
    );
  });

  it("claims nobody else for a role, whose other holders it can't see", () => {
    const role = { waits_for: { kind: "role", role: "Supervisor" } } as const;
    assert.equal(
      (foot(role) as { text: string }).text,
      "Nobody can start this until any Supervisor or Sam Kim approves it.",
    );
    assert.match(
      rejectIntro(item("a1", role), GRACE.id),
      /someone changes it and any Supervisor or Sam Kim approves it\.$/,
    );
  });

  it("doesn't say nobody can start work that may be an emergency", () => {
    const { facts } = item("a1");
    for (const over of [{ urgency: "emergency" }, { work_type: "breakdown" }])
      assert.equal(
        (foot({ facts: { ...facts, ...over } as never }) as { text: string })
          .text,
        "Your answer goes on the record.",
      );
  });

  it("says started work carries on, in the foot and in the dialog", () => {
    assert.equal(
      (foot({ started: "emergency" }) as { text: string }).text,
      "Work has started and carries on. Your answer goes on the record.",
    );
    assert.equal(
      rejectIntro(item("a1", { started: "started" }), GRACE.id),
      "The work carries on. Your reason goes on its record, and the planners are told.",
    );
  });

  it("gives no answer to someone it doesn't ask, or who asked for the work", () => {
    const you = {
      may_decide: false,
      as: null,
      own_request: false,
      barred_own_request: false,
    };
    assert.deepEqual(foot({ you }), {
      kind: "waits",
      text: "Grace Mensah or Sam Kim decides this one.",
      nobody: false,
    });
    const role = { waits_for: { kind: "role", role: "Supervisor" } } as const;
    assert.equal(
      (foot({ you, ...role }) as { text: string }).text,
      "Any Supervisor or Sam Kim decides this one.",
    );
    const own = { ...you, own_request: true, barred_own_request: true };
    const barred = (over: object) =>
      (foot({ you: own, ...over }) as { text: string }).text;
    assert.equal(
      barred({ waits_for: { kind: "person", ...SAM }, backup: null }),
      "You asked for this, so Sam Kim decides.",
    );
    assert.equal(
      barred({ waits_for: { kind: "role", role: "Supervisor" } }),
      "You asked for this, so another Supervisor or Sam Kim decides.",
    );
    assert.deepEqual(
      foot({ you, waits_for: { kind: "nobody" }, backup: null }),
      {
        kind: "waits",
        text: "Nobody can decide this one. An Admin has to reassign it.",
        nobody: true,
      },
    );
  });

  it("says who decided first, when, and why they could", () => {
    const decided = decision("a1", {
      by: SAM,
      decided_as: "backup",
      at: "2026-12-23T15:14:00.000Z",
    });
    assert.deepEqual(foot({ state: "approved", decided, waits_for: null }), {
      kind: "over",
      title: "Sam Kim approved this at 09:14",
      lines: ["Sam is the backup approver."],
      reason: null,
    });
    const mine = foot({ state: "approved", decided: decision("a1") });
    assert.match((mine as { title: string }).title, /^You approved this/);
  });

  it("says what ended it, and names nobody when Hum doesn't", () => {
    const ended = (over: object) =>
      (
        foot({
          state: "ended",
          waits_for: null,
          ended: {
            cause: "rule_off",
            by: PRIYA,
            at: "2026-12-23T14:30:00.000Z",
            ...over,
          },
        }) as { lines: string[] }
      ).lines[0];
    assert.equal(
      ended({}),
      "Priya Nair switched off the rule “Big jobs” today, 08:30.",
    );
    assert.equal(
      ended({ cause: "cancelled", at: "2026-12-22T20:40:00.000Z" }),
      "Priya Nair cancelled the work order on Tue 22 Dec, 14:40.",
    );
    assert.equal(
      ended({ cause: "cancelled", by: null }),
      "The work order was cancelled today, 08:30.",
    );
  });
});

describe("the queue", () => {
  const items = ["a1", "a2", "a3"].map((id, n) =>
    item(id, { asked_at: `2026-12-2${n}T09:00:00.000Z` }),
  );

  it("drops an answered one from the list and the count, whatever an old read says", () => {
    const read = queue(items);
    assert.equal(withoutAnswered(read, new Set()).count, 3);
    const left = withoutAnswered(read, new Set(["a2", "gone"]));
    assert.equal(left.count, 2);
    assert.deepEqual(
      left.items.map((i) => i.approval_id),
      ["a1", "a3"],
    );
  });

  it("leaves someone else's out of an Admin's number, unless nobody can decide", () => {
    const theirs = item("a1", { waits_for_me: false });
    const nobodys = item("a2", {
      waits_for_me: false,
      waits_for: { kind: "nobody" },
    });
    const admin = { ...queue([theirs, nobodys]), count: 1 };
    assert.equal(withoutAnswered(admin, new Set(["a1"])).count, 1);
    assert.equal(withoutAnswered(admin, new Set(["a2"])).count, 0);
    assert.equal(approvalsWaiting(admin)?.oldest_at, nobodys.asked_at);
  });

  it("keeps an answered row in its place and goes on to the next that waits", () => {
    const [first, second, third] = items;
    assert.ok(first && second && third);
    const rows = queueRows(
      [third, first],
      [
        {
          row: { ...second, waits_for: { kind: "nobody" } },
          decision: "approved",
        },
      ],
    );
    assert.deepEqual(
      rows.map(({ row, decision: made }) => [row.approval_id, made]),
      [
        ["a1", null],
        ["a2", "approved"],
        ["a3", null],
      ],
    );
    assert.equal(nextWaiting(rows, "a1"), "a3", "over the answered one");
    assert.equal(nextWaiting(rows, "a3"), "a1", "round to the first");
    assert.equal(nextWaiting(rows.slice(0, 2), "a1"), null);
  });

  it("names where work nobody typed in came from", () => {
    assert.equal(
      askedByText({
        asked_by: { kind: "pm", id: "p", name: "Monthly gearbox check" },
      }),
      "Raised by the PM Monthly gearbox check",
    );
    assert.equal(startedText("emergency"), "Emergency, already started");
    assert.equal(startedText(null), null);
  });

  it("is hidden from who can't be asked, and never counts in red", () => {
    assert.equal(approvalsWaiting({ ...queue([]), available: false }), null);
    assert.deepEqual(inboxBadge(0, 4), { count: 4, alert: false });
    assert.deepEqual(inboxBadge(2, 4), { count: 2, alert: true });
    const rows = waitingRows(
      { requests: { count: 1, oldest_age_seconds: 60 } } as never,
      "Conflict Inbox",
      NOW,
      { count: 4, oldest_at: "2026-12-21T20:30:00.000Z" },
    );
    assert.deepEqual(
      rows.map(({ key, tone }) => [key, tone]),
      [
        ["approvals", "neutral"],
        ["requests", "neutral"],
      ],
    );
    assert.equal(rows[0]?.sub, "4 waiting · oldest 2 d");
    assert.deepEqual(waitingRows(null, "Conflict Inbox", NOW), []);
  });
});

describe("facts that move while someone reads", () => {
  const before = item("a1");
  const after = item("a1", { estimated_cost: 5200, facts_version: "2" });

  it("says who changed what once Hum does, and only what it saw before that", () => {
    const seen = seenChanges(before, after, []);
    assert.deepEqual(seen, [{ field: "estimated_cost", by: null, at: null }]);
    const line = (change: SeenChange | undefined = seen[0]) =>
      change && changeLine(change, after, TZ, NOW);
    assert.equal(
      line(),
      "Since you opened this, the estimated cost changed to $5,200.",
    );
    const told = seenChanges(
      after,
      after,
      [{ field: "estimated_cost", by: PRIYA, at: "2026-12-23T15:20:00.000Z" }],
      seen,
    );
    assert.equal(
      line(told[0]),
      "Priya Nair changed the estimated cost to $5,200 at 09:20.",
    );
  });

  it("says nothing on a first read", () => {
    assert.deepEqual(seenChanges(null, after, []), []);
  });

  it("counts parts without a price instead of leaving them out", () => {
    const line = { part_id: "p", name: "Seal", quantity: 1, unit: "each" };
    const says = (lines: number, amount: number | null, unpriced: number) =>
      reservedText({ lines: Array(lines).fill(line), amount, unpriced }, "USD");
    assert.equal(says(0, null, 0), "None");
    assert.equal(says(3, 340, 1), "$340, and 1 part with no price");
    assert.equal(says(2, null, 2), "2 parts, no price");
  });
});

describe("why a rule asked", () => {
  const work = {
    work_type: "improvement",
    estimated_cost: 4200,
    asset: { id: "m", code: "AST-0001", name: "Filler 3" },
    location: { id: "l", name: "Line 1" },
  } as const;
  const none = { work_type: null, cost_over: null, place: null };
  const says = (over: Partial<ApprovalMatch> | null) =>
    matchedLines(
      // Today's facts moved on since: none of these may show.
      item("a1", {
        estimated_cost: 9900,
        asset: { id: "x", code: null, name: "Another machine" },
        matched: over && { ...none, work, ...over },
      }),
    );

  it("says nothing when Hum didn't keep it", () => {
    assert.deepEqual(says(null), []);
  });

  it("says a rule without conditions covers all work", () => {
    assert.deepEqual(says({}), ["Every work order at this site"]);
  });

  it("gives what the work was when it asked, not what it is now", () => {
    assert.deepEqual(says({ cost_over: 2500 }), [
      "Estimated cost was $4,200, over $2,500",
    ]);
    const line = { kind: "location", id: "s", code: null, name: "Site 2" };
    assert.deepEqual(
      says({ work_type: "improvement", cost_over: 2500, place: line as never }),
      [
        "Improvement work",
        "Estimated cost was $4,200, over $2,500",
        "Filler 3, under Site 2",
      ],
    );
  });

  it("names a place once when the work was on it", () => {
    const place = { kind: "asset", ...work.asset } as const;
    assert.deepEqual(says({ place }), ["Filler 3"]);
    const area = { kind: "location", code: null, ...work.location } as const;
    assert.deepEqual(says({ place: area }), ["Filler 3, under Line 1"]);
    assert.deepEqual(says({ place: area, work: { ...work, asset: null } }), [
      "Line 1",
    ]);
  });
});

describe("the readiness checks beside an approval", () => {
  const check = (over: object) => ({
    ...{ met: false, note: null, applied_by_name: null, applied_at: null },
    ...{ applied_by_role: null, marked_by: null, marked_by_name: null },
    ...{ marked_by_role: null, marked_at: null },
    ...over,
  });
  const readiness = [
    check({ check: "permit_or_lockout" }),
    check({
      check: "machine_available",
      met: true,
      marked_by_name: "Sam Kim",
      marked_by_role: "Supervisor",
      marked_at: "2026-12-23T15:14:00.000Z",
    }),
  ] as never;

  it("heads them by whether they still come before the start", () => {
    const heading = (over: object) =>
      readinessHeading(item("a1", { readiness, ...over }));
    assert.equal(heading({}), "Before it can start");
    assert.equal(heading({ started: "emergency" }), "1 check not met");
    assert.equal(heading({ started: "started", readiness: [] }), null);
    assert.equal(heading({ readiness: [] }), null);
    const ended = { cause: "cancelled", by: PRIYA, at: "2026-12-23T15:14:00Z" };
    assert.equal(heading({ state: "ended", ended }), null);
  });

  it("uses the work order page's words and offers no mark", () => {
    const rows = checkRows(readiness, TZ);
    assert.deepEqual(
      rows.map(({ label, state }) => [label, state]),
      [
        ["Permit or lockout", "Not in place yet"],
        ["Machine available", rows[1]?.by],
      ],
    );
    assert.match(String(rows[1]?.by), /Sam Kim/);
  });

  it("changes nothing about the answer", () => {
    const later = item("a1", { readiness });
    assert.deepEqual(seenChanges(item("a1"), later, []), []);
    assert.equal(later.facts_version, item("a1").facts_version);
  });
});

describe("the words of an answer", () => {
  it("needs a reason that fits, counted without the space around it", () => {
    assert.equal(rejectProblem(" \n "), "Write a reason to reject.");
    assert.equal(
      rejectProblem("x".repeat(501)),
      "Use 500 characters or fewer.",
    );
    assert.equal(rejectProblem(` ${"x".repeat(500)} `), null);
  });

  it("reassigns from a person, a role or nobody, without guessing the rule's approver", () => {
    const words = reassignWords(item("a1"), "Dallas Plant 02");
    assert.match(words.intro, /^Grace Mensah is no longer asked\./);
    assert.equal(words.keep, "Keep Grace Mensah");
    assert.equal(
      words.stays,
      "Sam Kim stays the backup. The rule “Big jobs” doesn’t change.",
    );
    const role = reassignWords(
      item("a1", { waits_for: { kind: "role", role: "Supervisor" } }),
      "Dallas Plant 02",
    );
    assert.match(role.intro, /^Supervisors at Dallas Plant 02 are no longer/);
    assert.equal(role.keep, "Keep Supervisors");
    const none = reassignWords(
      item("a1", { waits_for: { kind: "nobody" }, backup: null }),
      "Dallas Plant 02",
    );
    assert.deepEqual(
      [none.keep, none.stays, none.alreadyDecides],
      [null, "The rule “Big jobs” doesn’t change.", null],
    );
  });
});

describe("what the approvals routes send and answer", () => {
  it("sends the facts it was shown, and marks a timer's read as nobody's", async () => {
    const sent: [string, RequestInit][] = [];
    const api = createApprovalsApi((async (path: string, init: RequestInit) => {
      sent.push([path, init]);
      return new Response(JSON.stringify({ decided: decision("a1") }));
    }) as typeof fetch);
    await api.decide("a1", { facts_version: "7", decision: "approved" });
    await api.item("a1", true);
    assert.equal(sent[0]?.[0], "/api/work-order-approvals/a1/decision");
    assert.deepEqual(JSON.parse(String(sent[0]?.[1].body)), {
      facts_version: "7",
      decision: "approved",
    });
    assert.ok([...new Headers(sent[1]?.[1].headers).values()].includes("1"));
  });

  it("reads each refusal, and trusts none it doesn't know", () => {
    const decided = decision("a1");
    for (const body of [
      { error: "approval_not_asked" },
      { error: "invalid", field: "reason", problem: "too_long" },
      { error: "invalid", field: "approver", problem: "already_decides" },
      { error: "approval_decided", decided },
      { error: "approval_work_changed", changes: [] },
    ])
      assert.deepEqual(parseApprovalError(body), body);
    for (const body of [
      null,
      { error: "new_word" },
      { error: "invalid", field: "reason", problem: "own_request" },
      { error: "approval_decided", decided: {} },
    ])
      assert.equal(parseApprovalError(body), null);
  });
});

describe("a decision on the work order", () => {
  const waiting: WaitingApproval = {
    id: "a1",
    version: 1,
    state: "waiting",
    started_before: false,
    emergency: false,
    rule: { id: "r1", name: "Big jobs" },
    asked_at: "2026-12-22T14:00:00.000Z",
    waits_for: { kind: "person", ...GRACE },
    backup: SAM,
  };
  const made = (state: "approved" | "rejected", late = false) =>
    ({
      id: "a1",
      state,
      started_before: late,
      rule: waiting.rule,
      decided: decision("a1", { decision: state, started_before: late }),
      submit_again: null,
    }) satisfies DecidedApproval;
  const order = (over: Partial<WorkOrder>) =>
    ({
      id: "w",
      status: "planned",
      readiness: [],
      ...emptyPlan,
      ...over,
    }) as WorkOrder;

  it("is amber when a rejection stops the start, and quiet once it can't", () => {
    const held = order({ approval: made("rejected") });
    const mark = approvalMark(held);
    assert.deepEqual([mark?.text, mark?.tone], ["Rejected", "waiting"]);
    assert.equal(rowState(held, false)?.kind, "approval");
    assert.equal(
      approvalCheckLine(held, TZ),
      "Rejected. Submit it again to ask for a new decision.",
    );
    assert.equal(
      approvalHeldReason(held),
      "Can’t start yet. Grace Mensah rejected this, and it has to be approved first.",
    );
    const late = order({
      status: "in_progress",
      approval: made("rejected", true),
    });
    assert.equal(approvalMark(late)?.tone, "quiet");
    assert.deepEqual(orderState(late), { showStatus: true, approval: null });
    assert.equal(
      approvalMark(order({ status: "cancelled", approval: made("rejected") })),
      null,
    );
  });

  it("shows Approved in a list only until the start, with every check met", () => {
    const approval = made("approved");
    const unmet = { check: "parts_kitted", met: false } as never;
    assert.equal(orderState(order({ approval })).approval?.text, "Approved");
    assert.equal(
      orderState(order({ approval, readiness: [unmet] })).approval,
      null,
    );
    assert.equal(
      orderState(order({ approval, status: "in_progress" })).approval,
      null,
    );
    assert.equal(
      orderState(order({ approval, status: "on_hold" })).approval,
      null,
    );
    assert.equal(orderState({ status: "planned", approval }).approval, null);
    assert.equal(
      approvalMarkOf([order({ approval }), order({ approval: null })]),
      null,
      "one approved work order doesn't speak for the others",
    );
  });

  it("offers Review to who is asked, Reassign to an Admin, and nothing to others", () => {
    const work = order({ approval: waiting });
    const may = (id: string, ...roles: string[]) =>
      approvalAction(work, { id, roles: roles as never });
    assert.equal(may(GRACE.id, "Manager"), "review");
    assert.equal(may(SAM.id, "Supervisor", "Admin"), "review");
    assert.equal(may("x", "Admin"), "reassign");
    assert.equal(may("x", "Planner"), null);
    const role = order({
      approval: { ...waiting, waits_for: { kind: "role", role: "Supervisor" } },
    });
    assert.equal(
      approvalAction(role, { id: "x", roles: ["Supervisor"] }),
      "review",
    );
    assert.equal(
      approvalAction(order({ approval: made("rejected") }), {
        id: GRACE.id,
        roles: ["Admin"],
      }),
      null,
    );
  });
});
