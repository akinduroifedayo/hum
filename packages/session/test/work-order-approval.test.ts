import assert from "node:assert/strict";
import { test } from "node:test";
import type { Role } from "../src/roles.ts";
import {
  approvalDeciders,
  approvalStopsStart,
  type WaitingApproval,
  withKnownApproval,
  workOrderApprovalOf,
} from "../src/work-order-approval.ts";
import { type WorkOrder, workOrderOf } from "../src/work-orders.ts";

const waiting: WaitingApproval = {
  id: "a1",
  version: 1,
  state: "waiting",
  started_before: false,
  emergency: false,
  rule: { id: "r1", name: "Big jobs" },
  asked_at: "2026-12-22T08:00:00.000Z",
  waits_for: { kind: "person", id: "p1", name: "Grace Mensah" },
  backup: { id: "p2", name: "Sam Kim" },
};

const held = { state: "held" } as const;

test("only an approval that holds work not started, and no emergency, stops a start", () => {
  assert.equal(approvalStopsStart(waiting), true);
  assert.equal(approvalStopsStart(held), true);
  assert.equal(approvalStopsStart({ ...waiting, emergency: true }), false);
  assert.equal(approvalStopsStart({ ...waiting, started_before: true }), false);
  assert.equal(approvalStopsStart(null), false);
  assert.equal(approvalStopsStart(undefined), false, "not said, not known");
});

test("an approval reads back as sent, and null is none", () => {
  const waits: WaitingApproval["waits_for"][] = [
    { kind: "person", id: "p1", name: "Grace Mensah" },
    { kind: "role", role: "Supervisor" },
    { kind: "nobody" },
  ];
  for (const waits_for of waits) {
    const approval = { ...waiting, waits_for, backup: null };
    assert.deepEqual(workOrderApprovalOf(structuredClone(approval)), approval);
  }
  assert.deepEqual(workOrderApprovalOf(waiting), waiting);
  assert.deepEqual(workOrderApprovalOf(held), held);
  assert.equal(workOrderApprovalOf(null), null);
});

test("anything else that is sent holds the start, and never throws", () => {
  const { waits_for: _, ...asksNobody } = waiting;
  const { emergency: __, ...saysNoEmergency } = waiting;
  for (const odd of [
    "waiting",
    7,
    true,
    [],
    {},
    { state: "undecided" },
    { ...waiting, state: "approved" },
    { ...held, rule: "Big jobs" },
    asksNobody,
    saysNoEmergency,
    { ...waiting, version: null },
    { ...waiting, waits_for: null },
    { ...waiting, waits_for: { id: "p1", name: "Grace Mensah" } },
    { ...waiting, waits_for: { kind: "crew", id: "c1", name: "Crew 1" } },
    { ...waiting, waits_for: { kind: "role", role: "Owner" } },
    { ...waiting, emergency: "no" },
    { ...waiting, started_before: 1 },
    { ...waiting, asked_at: null },
    { ...waiting, rule: null },
    { ...waiting, backup: "p2" },
  ])
    assert.deepEqual(workOrderApprovalOf(odd), held, JSON.stringify(odd));
});

const row = {
  id: "5b0f1c1e-7f52-4a0e-9d3a-3f6f0d6f0a01",
  site_id: "5b0f1c1e-7f52-4a0e-9d3a-3f6f0d6f0a02",
  code: "WO-1067",
  asset_id: null,
  location_id: "5b0f1c1e-7f52-4a0e-9d3a-3f6f0d6f0a03",
  title: "Replace gearbox bearings",
  work_type: "corrective",
  status: "scheduled",
  status_since: "2026-12-22T08:00:00.000Z",
  urgency: "normal",
  priority: 3,
  target_from: "2026-12-22T08:00:00.000Z",
  finish_by: "2027-01-08T08:00:00.000Z",
  readiness: [],
  created_by: "system:test",
  created_at: "2026-12-22T08:00:00.000Z",
  version: 1,
};
const orderOf = (sent: object): WorkOrder => {
  const order = workOrderOf({ ...row, ...sent });
  assert.ok(order);
  return order;
};

test("a work order keeps apart an approval not said, none, and one that holds it", () => {
  assert.ok(!("approval" in orderOf({})));
  assert.ok(!("approval" in orderOf({ approval: undefined })));
  assert.equal(orderOf({ approval: null }).approval, null);
  assert.deepEqual(orderOf({ approval: waiting }).approval, waiting);
  assert.deepEqual(orderOf({ approval: held }).approval, held);
  assert.deepEqual(orderOf({ approval: { state: "?" } }).approval, held);
});

test("an answer that doesn't say leaves what was known, and any other replaces it", () => {
  const known = orderOf({ approval: waiting });
  const silent = { ...orderOf({ title: "Renamed" }) };
  const kept = withKnownApproval(known, silent);
  assert.equal(kept.title, "Renamed");
  assert.deepEqual(kept.approval, waiting);
  assert.equal(approvalStopsStart(kept.approval), true);

  const released = withKnownApproval(kept, orderOf({ approval: null }));
  assert.equal(released.approval, null);
  assert.equal(approvalStopsStart(released.approval), false);

  assert.equal(withKnownApproval(released, silent).approval, null);
  assert.deepEqual(
    withKnownApproval(released, orderOf({ approval: held })).approval,
    held,
  );
  assert.ok(!("approval" in withKnownApproval(silent, silent)));
  assert.ok(!("approval" in withKnownApproval(undefined, silent)));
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
      askers: ["p9"],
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
      askers: ["p8", raised_by],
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
