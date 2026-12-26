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
  mayBeRecorded,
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
  afterSubmitAgain,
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

  it("frees only an emergency, as Hum says it, and only while it waits", () => {
    const says = (over: object) => (foot(over) as { text: string }).text;
    const { facts } = item("a1");
    assert.equal(
      says({ emergency: true }),
      "Emergency work doesn’t wait. Your answer goes on the record.",
    );
    // A Breakdown that isn't one, and an urgency an agent chose, wait.
    for (const over of [
      { work_type: "breakdown" },
      { work_type: "safety" },
      { urgency: "emergency" },
    ])
      assert.equal(
        says({ facts: { ...facts, ...over } }),
        "Nobody can start this until you or Sam Kim approve it.",
      );
    assert.equal(
      says({ emergency: true, started: "emergency" }),
      "Work has started and carries on. Your answer goes on the record.",
    );
    // Rejected before its start it is held like any other.
    assert.match(
      rejectIntro(item("a1", { emergency: true }), GRACE.id),
      /It can’t start until someone changes it and you or Sam Kim approve it\.$/,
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
      barred({
        waits_for: { kind: "role", role: "Supervisor" },
        you: { ...own, as: "approver" },
      }),
      "You asked for this, so another Supervisor or Sam Kim decides.",
    );
    // The backup asked for it and may hold no such role, so it isn't "another".
    assert.equal(
      barred({
        waits_for: { kind: "role", role: "Supervisor" },
        backup: null,
        you: { ...own, as: "backup" },
      }),
      "You asked for this, so any Supervisor decides.",
    );
    assert.equal(
      barred({ backup: null, you: { ...own, as: "backup" } }),
      "You asked for this, so Grace Mensah decides.",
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
    const admin = {
      ...queue([theirs, nobodys]),
      count: 1,
      oldest_asked_at: nobodys.asked_at,
    };
    assert.equal(withoutAnswered(admin, new Set(["a1"])).count, 1);
    assert.equal(withoutAnswered(admin, new Set(["a2"])).count, 0);
    assert.equal(approvalsWaiting(admin)?.oldest_at, nobodys.asked_at);
  });

  it("keeps count and age in step after an answer, until it is read again", () => {
    const after = (...ids: string[]) => {
      const { count, oldest_at } =
        approvalsWaiting(withoutAnswered(queue(items), new Set(ids))) ?? {};
      return [count, oldest_at];
    };
    assert.deepEqual(after(), [3, items[0]?.asked_at]);
    assert.deepEqual(after("a2"), [2, items[0]?.asked_at]);
    assert.deepEqual(after("a1"), [2, items[1]?.asked_at], "not a1's age");
    assert.deepEqual(after("a1", "a2", "a3"), [0, null]);
  });

  it("never gives an Admin the age of someone else's", () => {
    const [first, second, third] = items;
    assert.ok(first && second && third);
    const everyone = {
      ...queue([first, { ...second, waits_for_me: false }, third]),
      count: 2,
    };
    const left = withoutAnswered(everyone, new Set(["a1"]));
    assert.deepEqual([left.count, left.oldest_asked_at], [1, third.asked_at]);
    const none = withoutAnswered(everyone, new Set(["a1", "a3"]));
    assert.deepEqual([none.count, none.oldest_asked_at], [0, null]);
  });

  it("takes the oldest from Hum, not from the rows", () => {
    const oldest_asked_at = "2026-12-01T09:00:00.000Z";
    const read = { ...queue(items), oldest_asked_at };
    assert.equal(approvalsWaiting(read)?.oldest_at, oldest_asked_at);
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
    // The checks hold an emergency too: only its approval doesn't.
    assert.equal(heading({ emergency: true }), "Before it can start");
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

  const reassign = (over: object, rule: object | null = null) =>
    reassignWords(
      item("a1", { ...over, reassign: { people: [], rule } as never }),
      "Dallas Plant 02",
    );
  const asked = item("a1").asked;
  const supervisors = { kind: "role", role: "Supervisor" } as const;

  it("reassigns from a person or a role, and names where the rule still goes", () => {
    const big = { id: "r1", name: "Big jobs" };
    const words = reassign(
      {},
      { ...big, approver: { kind: "person", ...GRACE } },
    );
    assert.match(words.intro, /^Grace Mensah is no longer asked\./);
    assert.equal(words.keep, "Keep Grace Mensah");
    assert.equal(
      words.stays,
      "Sam Kim stays the backup. The rule “Big jobs” doesn’t change, so the next one still goes to Grace Mensah.",
    );
    const role = reassign(
      { asked: { ...asked, approver: { ...supervisors, can_decide: true } } },
      { ...big, approver: { ...supervisors, holders: 2 } },
    );
    assert.match(role.intro, /^Supervisors at Dallas Plant 02 are no longer/);
    assert.equal(role.keep, "Keep Supervisors");
    assert.match(
      role.stays ?? "",
      /so the next one still goes to any Supervisor\.$/,
    );
  });

  it("takes the rule as it is now, not from who this one asks", () => {
    // Reassigned to Priya before, and the rule was renamed and given to Sam since.
    const words = reassign(
      {
        asked: {
          ...asked,
          approver: { kind: "person", ...PRIYA, can_decide: true },
        },
      },
      { id: "r1", name: "Large jobs", approver: { kind: "person", ...SAM } },
    );
    assert.match(words.intro, /^Priya Nair is no longer asked/);
    assert.match(
      words.stays ?? "",
      /The rule “Large jobs” doesn’t change, so the next one still goes to Sam Kim\.$/,
    );
  });

  it("leaves out a rule that is gone and a backup who can't approve", () => {
    assert.equal(reassign({}).stays, "Sam Kim stays the backup.");
    const noBackup = { ...asked, backup: { ...SAM, can_decide: false } };
    const words = reassign({ asked: noBackup, backup: null });
    assert.deepEqual([words.stays, words.alreadyDecides], [null, null]);
  });

  it("replaces the approver, not the backup who stands in", () => {
    const approver = { kind: "person", ...GRACE, can_decide: false } as const;
    const words = reassign({
      waits_for: { kind: "person", ...SAM },
      backup: null,
      asked: { ...asked, approver },
    });
    assert.match(words.intro, /^Grace Mensah is no longer asked/);
    assert.equal(words.stays, "Sam Kim stays the backup.");
    assert.equal(
      words.alreadyDecides,
      "Sam Kim can already decide, as the backup.",
    );
    assert.equal(words.keep, null, "Go back: Grace can't be kept deciding");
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
      { error: "person_only" },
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

describe("whether an answer may have been recorded", () => {
  const may = (error: string, status?: number) =>
    mayBeRecorded({ error, status } as never);

  it("is only open when Hum gave no answer that can be read", () => {
    assert.ok(may("no_connection"));
    assert.ok(may("server_error", 500));
    assert.ok(may("server_error", 200));
    for (const refusal of ["person_only", "bad_request", "approval_ended"])
      assert.equal(may(refusal), false, refusal);
    assert.equal(may("server_error", 403), false, "a refusal in new words");
  });
});

describe("a submission that didn't go through", () => {
  const rejected = { id: "a1", state: "rejected" } as never;
  const waiting = { id: "a2", state: "waiting" } as never;
  const says = (error: string, now: never | null | undefined, status = 500) =>
    afterSubmitAgain({ error, status } as never, now, "a1");

  it("says who may, or what moved, and never that it can't tell", () => {
    for (const refusal of ["role_refused", "person_only", "bad_request"])
      assert.deepEqual(says(refusal, rejected), {
        text: "You can’t submit this work order again.",
        stays: true,
        unsure: false,
      });
    for (const moved of ["approval_ended", "approval_not_rejected"]) {
      const { text, stays } = says(moved, null);
      assert.match(text, /^This approval changed before you submitted it/);
      assert.equal(stays, false, "the panel is gone, so a toast says it");
    }
    assert.match(
      says("work_order_started", null).text,
      /^This approval changed/,
    );
    assert.match(
      says("approval_nothing_changed", rejected).text,
      /^Nothing has/,
    );
  });

  it("offers no second try on facts it couldn't read again", () => {
    const lost = says("no_connection", undefined);
    assert.deepEqual([lost.stays, lost.unsure], [true, true]);
    assert.equal(lost.text, "Not sent. Hum doesn’t know if this was recorded.");
    assert.equal(says("role_refused", undefined).unsure, true);
  });

  it("says what came of a lost one once Hum does", () => {
    assert.match(says("no_connection", waiting).text, /^Submitted again\./);
    const still = says("no_connection", rejected);
    assert.deepEqual([still.stays, still.unsure], [true, false]);
    assert.match(still.text, /^Not sent\./);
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
