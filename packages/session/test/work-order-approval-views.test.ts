import assert from "node:assert/strict";
import { test } from "node:test";
import { SessionViewError } from "../src/parse.ts";
import {
  approvalStopsStart,
  type DecidedApproval,
  workOrderApprovalOf,
} from "../src/work-order-approval.ts";
import {
  type ApprovalDecision,
  parseApprovalChanges,
  readApprovalDecision,
  readApprovalSubmit,
} from "../src/work-order-approval-decision.ts";
import {
  type ApprovalItem,
  type ApprovalQueue,
  parseApprovalItem,
  parseApprovalQueue,
  parseApprovalSubmitOutcome,
} from "../src/work-order-approval-views.ts";
import { readinessOf } from "../src/work-order-readiness.ts";

// What the approval routes send and take (#1488). All names are invented.

const grace = { id: "p1", name: "Grace Mensah" };
const rule = { id: "r1", name: "Big jobs" };
const decided: ApprovalDecision = {
  approval_id: "a1",
  work_order_id: "w1",
  decision: "rejected",
  reason: "Too dear this month",
  by: grace,
  decided_as: "approver",
  at: "2026-12-23T14:20:00.000Z",
  rule,
  estimated_cost: 4850,
  own_request: false,
  started_before: false,
};
const rejected: DecidedApproval = {
  id: "a1",
  state: "rejected",
  started_before: false,
  rule,
  decided,
  submit_again: { allowed: false, locked: "nothing_changed" },
};
const queue: ApprovalQueue = {
  scope: "me",
  available: true,
  may_see_everyone: false,
  count: 1,
  oldest_asked_at: "2026-12-22T14:00:00.000Z",
  items: [
    {
      approval_id: "a1",
      work_order: { id: "w1", code: "WO-1067", title: "Rebuild the gearbox" },
      asset: { id: "m1", code: "C-14", name: "Conveyor" },
      location: null,
      asked_at: "2026-12-22T14:00:00.000Z",
      asked_by: { kind: "person", id: "p3", name: "Priya Nair" },
      estimated_cost: null,
      currency: "USD",
      started: "emergency",
      waits_for: { kind: "role", role: "Supervisor" },
      backup: { id: "p2", name: "Sam Kim" },
      waits_for_me: true,
    },
  ],
};
const item: ApprovalItem = {
  ...(queue.items[0] as ApprovalQueue["items"][number]),
  version: 2,
  facts_version: "abc",
  state: "ended",
  emergency: true,
  waits_for: null,
  asked: {
    approver: { kind: "role", role: "Supervisor", can_decide: false },
    backup: { id: "p2", name: "Sam Kim", can_decide: false },
  },
  facts: {
    description: null,
    work_type: "corrective",
    priority: 2,
    urgency: "high",
    finish_by: "2027-01-08T08:00:00.000Z",
    labour_hours: {
      estimated_hours: 2.5,
      planned_headcount: 4,
      labour_hours_override: null,
    },
    estimated_cost: 4850,
    reserved_parts: {
      lines: [{ part_id: "x1", name: "Shaft seal", quantity: 2, unit: "each" }],
      amount: null,
      unpriced: 1,
    },
  },
  rule,
  matched: {
    work_type: null,
    cost_over: 2500,
    place: { kind: "location", id: "l1", code: null, name: "Packing hall" },
    work: {
      work_type: "corrective",
      estimated_cost: 4850,
      asset: { id: "m1", code: "C-14", name: "Conveyor" },
      location: { id: "l1", name: "Packing hall" },
    },
  },
  readiness: readinessOf({ permit_or_lockout: { met: true } }),
  you: {
    may_decide: false,
    as: "backup",
    own_request: true,
    barred_own_request: true,
  },
  reassign: {
    people: [grace],
    rule: { ...rule, approver: { kind: "role", role: "Manager", holders: 2 } },
  },
  decided,
  ended: { cause: "no_longer_needed", by: null, at: decided.at },
  history: [decided],
};

test("a decided approval reads back as sent, and only a rejection before the start stops it", () => {
  assert.deepEqual(workOrderApprovalOf(structuredClone(rejected)), rejected);
  assert.equal(approvalStopsStart(rejected), true);
  assert.equal(
    approvalStopsStart({ ...rejected, started_before: true }),
    false,
  );
  const approved = {
    ...rejected,
    state: "approved",
    submit_again: null,
    decided: { ...decided, decision: "approved", reason: null },
  };
  const read = workOrderApprovalOf(approved);
  assert.deepEqual(read, approved);
  assert.equal(approvalStopsStart(read), false);
});

test("a decision that can't be read holds the start", () => {
  for (const odd of [
    { ...rejected, state: "approved" },
    { ...rejected, decided: null },
    { ...rejected, started_before: "no" },
    { state: "rejected" },
  ])
    assert.deepEqual(workOrderApprovalOf(odd), { state: "held" });
});

test("the queue and the item read back as sent, and refuse what they can't read", () => {
  assert.deepEqual(parseApprovalQueue(structuredClone(queue)), queue);
  assert.deepEqual(parseApprovalItem(structuredClone(item)), item);
  for (const asked_by of [
    { kind: "pm", id: "m1", name: "Monthly gearbox check" },
    { kind: "agent", id: "g1", name: "Example Agent" },
    { kind: "hum" },
  ])
    assert.deepEqual(
      parseApprovalItem({ ...item, asked_by }).asked_by,
      asked_by,
    );
  assert.equal(parseApprovalItem({ ...item, matched: null }).matched, null);
  const asked_again = { estimated_cost: { from: 2400, to: 4850 } };
  const matched = { ...item.matched, asked_again };
  assert.deepEqual(parseApprovalItem({ ...item, matched }).matched, matched);
  for (const odd of [
    { matched: { ...item.matched, work: null } },
    { matched: { ...item.matched, work_type: "unknown" } },
    // No list isn't the same as nothing left to do.
    { readiness: undefined },
  ])
    assert.throws(
      () => parseApprovalItem({ ...item, ...odd }),
      SessionViewError,
    );
  assert.throws(
    () => parseApprovalQueue({ ...queue, scope: "all" }),
    SessionViewError,
  );
  assert.throws(
    () => parseApprovalItem({ ...item, state: "undecided" }),
    SessionViewError,
  );
});

test("how the work started and whom you decide as are null or a known word", () => {
  for (const started of [null, "emergency", "started"] as const)
    assert.equal(parseApprovalItem({ ...item, started }).started, started);
  for (const as of [null, "approver", "backup"] as const)
    assert.equal(
      parseApprovalItem({ ...item, you: { ...item.you, as } }).you.as,
      as,
    );
  for (const [odd, path] of [
    [{ started: "planned" }, "started"],
    [{ started: undefined }, "started"],
    [{ you: { ...item.you, as: "planner" } }, "you.as"],
    [{ you: { ...item.you, as: undefined } }, "you.as"],
    [
      {
        matched: {
          ...item.matched,
          place: { ...grace, code: null, kind: "site" },
        },
      },
      "matched.place.kind",
    ],
  ] as const)
    assert.throws(
      () => parseApprovalItem({ ...item, ...odd }),
      new SessionViewError(`${path} is not readable`),
    );
});

test("who is asked and the rule as it is now read back as sent, and nothing missing is guessed", () => {
  const approver = { ...grace, kind: "person", can_decide: true };
  const { backup } = item.asked;
  const asked = { approver, backup };
  const now = { ...rule, approver };
  assert.deepEqual(parseApprovalItem({ ...item, asked }).asked, asked);
  for (const rule of [now, null])
    assert.deepEqual(
      parseApprovalItem({ ...item, reassign: { people: [], rule } }).reassign,
      { people: [], rule },
    );
  assert.equal(parseApprovalItem({ ...item, reassign: null }).reassign, null);
  assert.equal(
    parseApprovalQueue({ ...queue, oldest_asked_at: null }).oldest_asked_at,
    null,
  );
  assert.deepEqual(
    parseApprovalItem({ ...item, later: 1, asked: { ...asked, later: 1 } }),
    { ...item, asked },
    "a key it doesn't know is left out",
  );
  for (const odd of [
    { emergency: undefined },
    { asked: undefined },
    { asked: { ...asked, approver: { ...approver, kind: "crew" } } },
    { asked: { ...asked, approver: { ...approver, can_decide: undefined } } },
    { asked: { approver } },
    { reassign: { people: [] } },
    { reassign: { people: [], rule: { ...now, approver: undefined } } },
  ])
    assert.throws(
      () => parseApprovalItem({ ...item, ...odd }),
      SessionViewError,
      JSON.stringify(odd),
    );
  assert.throws(
    () => parseApprovalQueue({ ...queue, oldest_asked_at: undefined }),
    SessionViewError,
  );
});

test("a decision and a submit read only what they need, and a rejection its reason", () => {
  const sent = { facts_version: "abc", decision: "approved" };
  assert.deepEqual(readApprovalDecision(sent), sent);
  for (const facts_version of [undefined, 3, "", "x".repeat(1001)])
    assert.deepEqual(readApprovalDecision({ ...sent, facts_version }), {
      error: "bad_request",
    });
  assert.deepEqual(readApprovalDecision({ ...sent, decision: "rejected" }), {
    error: "invalid",
    field: "reason",
    problem: "blank",
  });
  const approval_id = "5B0F1C1E-7F52-4A0E-9D3A-3F6F0D6F0A01";
  assert.deepEqual(readApprovalSubmit({ approval_id }), {
    approval_id: approval_id.toLowerCase(),
  });
  assert.deepEqual(readApprovalSubmit({ approval_id: "a1" }), {
    error: "bad_request",
  });
  assert.equal(parseApprovalSubmitOutcome({ outcome: "asked" }), "asked");
  assert.throws(() => parseApprovalSubmitOutcome({}), SessionViewError);
});

test("what changed names the fact, and who where one person did", () => {
  const changes = [
    { field: "estimated_cost", by: grace, at: decided.at },
    { field: "reserved_parts", by: null, at: decided.at },
  ];
  assert.deepEqual(parseApprovalChanges(changes), changes);
  assert.throws(
    () => parseApprovalChanges([{ ...changes[0], field: "lead" }]),
    SessionViewError,
  );
});
