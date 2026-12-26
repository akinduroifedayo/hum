import assert from "node:assert/strict";
import { test } from "node:test";
import {
  approvalDeciders,
  approvalStopsStart,
  type WorkOrderApproval,
  workOrderApprovalOf,
} from "../src/work-order-approval.ts";

const waiting: WorkOrderApproval = {
  id: "a1",
  state: "waiting",
  started_before: false,
  emergency: false,
  rule: { id: "r1", name: "Big jobs" },
  asked_at: "2026-12-22T08:00:00.000Z",
  waits_for: { kind: "person", id: "p1", name: "Grace Mensah" },
  backup: { id: "p2", name: "Sam Kim" },
};

test("only an approval that waits on work not started, and no emergency, stops a start", () => {
  assert.equal(approvalStopsStart(waiting), true);
  assert.equal(approvalStopsStart({ ...waiting, emergency: true }), false);
  assert.equal(approvalStopsStart({ ...waiting, started_before: true }), false);
  assert.equal(approvalStopsStart(null), false);
});

test("an approval reads back as sent, and one this version doesn't know as none", () => {
  const role: WorkOrderApproval = {
    ...waiting,
    waits_for: { kind: "role", role: "Supervisor" },
    backup: null,
  };
  for (const approval of [waiting, role])
    assert.deepEqual(workOrderApprovalOf(structuredClone(approval)), approval);
  for (const unknown of [
    null,
    "waiting",
    { ...waiting, state: "undecided" },
    { ...waiting, waits_for: { kind: "role", role: "Owner" } },
  ])
    assert.equal(workOrderApprovalOf(unknown), null);
});

test("a rule that bars your own request leaves you out, as approver or backup", () => {
  const asked = {
    approver: waiting.waits_for,
    backup: { id: "p2", name: "Sam Kim" },
    forbid_own_request: true,
  };
  assert.deepEqual(approvalDeciders({ ...asked, raised_by: "p1" }), {
    waits_for: { kind: "person", id: "p2", name: "Sam Kim" },
    backup: null,
  });
  assert.deepEqual(approvalDeciders({ ...asked, raised_by: "p2" }), {
    waits_for: asked.approver,
    backup: null,
  });
  assert.deepEqual(
    approvalDeciders({ ...asked, raised_by: "p1", forbid_own_request: false }),
    { waits_for: asked.approver, backup: asked.backup },
  );
});
