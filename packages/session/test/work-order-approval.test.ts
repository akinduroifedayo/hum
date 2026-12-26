import assert from "node:assert/strict";
import { test } from "node:test";
import type { Role } from "../src/roles.ts";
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
  const nobody: WorkOrderApproval = {
    ...waiting,
    waits_for: { kind: "nobody" },
    backup: null,
  };
  for (const approval of [waiting, role, nobody])
    assert.deepEqual(workOrderApprovalOf(structuredClone(approval)), approval);
  for (const unknown of [
    null,
    "waiting",
    { ...waiting, state: "undecided" },
    { ...waiting, waits_for: { kind: "role", role: "Owner" } },
  ])
    assert.equal(workOrderApprovalOf(unknown), null);
});

const grace = { id: "p1", name: "Grace Mensah" };
const sam = { id: "p2", name: "Sam Kim" };
const priya = { id: "p3", name: "Priya Nair" };
const person = (who: typeof grace) => ({ kind: "person", ...who }) as const;
const supervisors = { kind: "role", role: "Supervisor" } as const;
const NOBODY = { waits_for: { kind: "nobody" }, backup: null };

test("whoever can still decide is asked: the approver, else the backup, else nobody", () => {
  const manager = { ...grace, roles: ["Manager" as const] };
  const backup = { ...sam, roles: ["Team lead" as const] };
  const holder = { ...priya, roles: ["Supervisor" as const] };
  const asked = (
    approver: typeof supervisors | ReturnType<typeof person>,
    ...people: { id: string; roles: Role[] }[]
  ) =>
    approvalDeciders({
      approver,
      backup: sam,
      forbid_own_request: false,
      raised_by: "p9",
      people,
    });
  assert.deepEqual(asked(person(grace), manager, backup), {
    waits_for: person(grace),
    backup: sam,
  });
  assert.deepEqual(asked(person(grace), manager), {
    waits_for: person(grace),
    backup: null,
  });
  assert.deepEqual(asked(person(grace), backup), {
    waits_for: person(sam),
    backup: null,
  });
  assert.deepEqual(asked(person(grace), holder), NOBODY);
  assert.deepEqual(asked(supervisors, holder, backup), {
    waits_for: supervisors,
    backup: sam,
  });
  assert.deepEqual(asked(supervisors, manager, backup), {
    waits_for: person(sam),
    backup: null,
  });
  assert.deepEqual(asked(supervisors, manager), NOBODY);
});

test("a rule that bars your own request leaves you out, on top of who has left", () => {
  const manager = { ...grace, roles: ["Manager" as const] };
  const backup = { ...sam, roles: ["Team lead" as const] };
  const holder = { ...priya, roles: ["Supervisor" as const] };
  const own = (
    raised_by: string,
    approver: typeof supervisors | ReturnType<typeof person>,
    people: { id: string; roles: Role[] }[],
    forbid_own_request = true,
  ) =>
    approvalDeciders({
      approver,
      backup: sam,
      forbid_own_request,
      raised_by,
      people,
    });
  const both = [manager, backup, holder];
  assert.deepEqual(own("p1", person(grace), both), {
    waits_for: person(sam),
    backup: null,
  });
  assert.deepEqual(own("p2", person(grace), both), {
    waits_for: person(grace),
    backup: null,
  });
  assert.deepEqual(own("p1", person(grace), both, false), {
    waits_for: person(grace),
    backup: sam,
  });
  assert.deepEqual(own("p1", person(grace), [manager]), NOBODY);
  assert.deepEqual(
    own("p3", supervisors, both),
    { waits_for: person(sam), backup: null },
    "the only holder raised it",
  );
  const other = { id: "p4", roles: ["Supervisor" as const] };
  assert.deepEqual(own("p3", supervisors, [...both, other]), {
    waits_for: supervisors,
    backup: sam,
  });
  assert.deepEqual(own("p3", supervisors, [holder]), NOBODY);
});
