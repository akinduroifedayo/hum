import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type ApprovalAskedAgain,
  askedAgainOf,
} from "../src/approval-asked-again.ts";
import { workOrderApprovalOf } from "../src/work-order-approval.ts";
import { askedAgainText } from "../src/work-order-approval-views.ts";

const COST: ApprovalAskedAgain = { estimated_cost: { from: 2400, to: 4850 } };
const TYPE: ApprovalAskedAgain = {
  work_type: { from: "corrective", to: "safety" },
};
const PLACE: ApprovalAskedAgain = {
  asset: {
    from: { id: "a1", code: "AST-0001", name: "Example Shelf" },
    to: { id: "a2", code: null, name: "Example Press" },
  },
  location: {
    from: { id: "l1", name: "Example Store" },
    to: { id: "l2", name: "Example Line" },
  },
};
const { asset, location } = PLACE;
assert.ok(asset && location);

const SENTENCES: [ApprovalAskedAgain, string][] = [
  [COST, "the estimated cost went from $2,400 to $4,850"],
  [
    { estimated_cost: { from: null, to: 438.27 } },
    "the estimated cost went from no estimate to $438.27",
  ],
  [TYPE, "the work type changed from Corrective to Safety"],
  [{ asset }, "the asset changed from Example Shelf to Example Press"],
  [
    { asset: { ...asset, from: null } },
    "the asset changed from none to Example Press",
  ],
  [{ location }, "the location changed from Example Store to Example Line"],
  [
    { ...TYPE, ...COST },
    "the estimated cost went from $2,400 to $4,850 and the work type changed from Corrective to Safety",
  ],
  [
    { ...COST, ...PLACE },
    "the estimated cost went from $2,400 to $4,850, the asset changed from Example Shelf to Example Press and the location changed from Example Store to Example Line",
  ],
];
for (const [again, cause] of SENTENCES)
  test(`says ${cause}`, () => {
    assert.equal(askedAgainText(again, "USD"), `Asked again because ${cause}.`);
    const stored: unknown = JSON.parse(JSON.stringify(again));
    assert.deepEqual(askedAgainOf(stored), again, "a stored copy reads back");
  });

const WAITING = {
  id: "a",
  version: 1,
  state: "waiting",
  started_before: false,
  emergency: false,
  rule: { id: "r", name: "Big jobs" },
  asked_at: "2026-12-22T14:00:00.000Z",
  waits_for: { kind: "person", id: "p", name: "Grace Mensah" },
  backup: null,
};

test("an approval reads with why it was asked again, and the same without", () => {
  assert.deepEqual(workOrderApprovalOf({ ...WAITING, asked_again: COST }), {
    ...WAITING,
    asked_again: COST,
  });
  assert.deepEqual(workOrderApprovalOf(WAITING), WAITING);
});

test("one that can't be read is left out, and still waits", () => {
  for (const asked_again of [
    null,
    "soon",
    {},
    { priority: { from: 3, to: 1 } },
    { estimated_cost: { from: "2400", to: 4850 } },
    { estimated_cost: { to: 4850 } },
    { work_type: { from: "corrective", to: "unheard_of" } },
  ]) {
    assert.equal(askedAgainOf(asked_again), null, JSON.stringify(asked_again));
    assert.deepEqual(
      workOrderApprovalOf({ ...WAITING, asked_again }),
      WAITING,
      JSON.stringify(asked_again),
    );
  }
});
