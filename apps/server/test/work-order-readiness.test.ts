import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createRecord, withActor } from "@hum/db";
import { t as sessionText } from "@hum/i18n/session";
import {
  applyWorkOrderCommands,
  checkWorkOrderStart,
  defaultPrioritySetting,
  type Role,
  type WorkOrder,
  type WorkOrderEvent,
  workOrderOf,
} from "@hum/session";
import type { Change } from "@hum/sync";
import { noCloseOutRequired, startSyncHarness } from "./sync-harness.ts";

interface Answer {
  error?: string;
  field?: string;
  work_order: WorkOrder;
  events: WorkOrderEvent[];
  entries?: Array<{
    action: string;
    kind: string;
    actorName: string;
    madeAt: string;
    fields: Array<{
      name: string;
      before: string | null;
      after: string | null;
    }>;
  }>;
}

const ROLES: Role[] = [
  "Planner",
  "Supervisor",
  "Technician",
  "Team lead",
  "Storekeeper",
  "Manager",
  "Admin",
  "Viewer",
];

async function setUp() {
  const h = await startSyncHarness();
  const people = new Map<Role, string>();
  for (const role of ROLES) people.set(role, await h.person(`${role} Person`));
  const site = await h.createSite("Dallas Plant 02", [], ["Viewer"]);
  await noCloseOutRequired(h.pool, site.id);
  const line = await withActor(h.pool, h.admin, async (tx) => {
    for (const [role, person] of people)
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: person,
        roles: [role],
      });
    return createRecord(tx, "location", { site_id: site.id, name: "Line 2" });
  });
  const tokens = new Map<Role, string>();
  for (const [role, person] of people)
    tokens.set(role, (await h.signIn(person)).token);
  const call = async (
    role: Role,
    method: string,
    path: string,
    body?: unknown,
  ) => {
    const res = await h.app.request(`http://hum.test${path}`, {
      method,
      headers: {
        ...h.bearer(tokens.get(role) ?? ""),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: res.status, body: (await res.json()) as Answer };
  };
  const create = async () =>
    (
      await call("Planner", "POST", `/api/sites/${site.id}/work-orders`, {
        asset_id: null,
        location_id: line.id,
        title: "Replace conveyor belt",
        work_type: "corrective",
        sub_type_id: null,
        description: null,
        estimated_hours: null,
        urgency: "normal",
      })
    ).body.work_order;
  const applies = (role: Role, id: string, check: string, on: boolean) =>
    call(role, "PUT", `/api/work-orders/${id}/readiness/${check}`, {
      applies: on,
    });
  const mark = (
    role: Role,
    id: string,
    check: string,
    met: boolean,
    note?: string | null,
  ) =>
    call(role, "POST", `/api/work-orders/${id}/readiness/${check}/mark`, {
      met,
      ...(note === undefined ? {} : { note }),
    });
  const move = (role: Role, id: string, kind: string, from: string) =>
    call(role, "POST", `/api/work-orders/${id}/${kind}`, { from });
  // WO rule 7 (#157): Scheduled work has a day and a shift.
  let shiftId: string | null = null;
  const toScheduled = async (id: string) => {
    shiftId ??= (
      (
        await call("Admin", "POST", `/api/sites/${site.id}/shifts`, {
          name: "Day shift",
          start_time: "06:00",
          end_time: "14:00",
          rotation_kind: "weekly",
          days_of_week: [1, 2, 3, 4, 5],
          effective_on: "2026-11-30",
        })
      ).body as unknown as { id: string }
    ).id;
    await move("Planner", id, "plan", "approved");
    await call("Planner", "PATCH", `/api/work-orders/${id}`, {
      scheduled_day: "2026-12-07",
      scheduled_shift_id: shiftId,
    });
    await move("Planner", id, "schedule", "planned");
  };
  const trail = async (id: string) =>
    (
      await call(
        "Admin",
        "GET",
        `/api/sites/${site.id}/audit?table=work_order&record=${id}`,
      )
    ).body.entries ?? [];
  return {
    h,
    people,
    site,
    line,
    call,
    create,
    applies,
    mark,
    move,
    toScheduled,
    trail,
  };
}

test("a Planner or Supervisor picks which checks apply; nothing applies by default", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const order = await s.create();
  assert.deepEqual(order.readiness, []);

  const picked = await s.applies(
    "Planner",
    order.id,
    "permit_or_lockout",
    true,
  );
  assert.equal(picked.status, 200);
  assert.deepEqual(
    picked.body.work_order.readiness.map((c) => [c.check, c.met]),
    [["permit_or_lockout", false]],
  );
  assert.equal(
    picked.body.work_order.readiness[0]?.applied_by_name,
    "Planner Person",
  );
  const both = await s.applies(
    "Supervisor",
    order.id,
    "machine_available",
    true,
  );
  assert.deepEqual(
    both.body.work_order.readiness.map((c) => c.check),
    ["machine_available", "permit_or_lockout"],
  );
  // Sending it again changes nothing.
  const again = await s.applies(
    "Supervisor",
    order.id,
    "machine_available",
    true,
  );
  assert.equal(again.body.work_order.version, both.body.work_order.version);

  for (const role of [
    "Technician",
    "Team lead",
    "Storekeeper",
    "Manager",
    "Admin",
    "Viewer",
  ] as const) {
    const refused = await s.applies(role, order.id, "parts_kitted", true);
    assert.equal(refused.status, 403, role);
    assert.equal(refused.body.error, "role_refused", role);
  }
  const bad = await s.applies("Planner", order.id, "permit", true);
  assert.equal(bad.status, 400);
  const off = await s.applies("Planner", order.id, "machine_available", false);
  assert.deepEqual(
    off.body.work_order.readiness.map((c) => c.check),
    ["permit_or_lockout"],
  );
});

test("each check is marked only by its roles, set back with a note, and every change is in the audit trail", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const order = await s.create();
  for (const check of [
    "parts_kitted",
    "machine_available",
    "permit_or_lockout",
    "tools_or_contractor_booked",
  ])
    await s.applies("Planner", order.id, check, true);

  const allowed: Record<string, Role[]> = {
    parts_kitted: ["Planner", "Storekeeper", "Supervisor"],
    machine_available: ["Planner", "Supervisor"],
    permit_or_lockout: ["Technician", "Team lead", "Planner", "Supervisor"],
    tools_or_contractor_booked: ["Planner", "Supervisor"],
  };
  for (const [check, may] of Object.entries(allowed))
    for (const role of ROLES) {
      const res = await s.mark(role, order.id, check, true);
      if (may.includes(role)) {
        assert.equal(res.status, 200, `${role} ${check}`);
        await s.mark(role, order.id, check, false);
      } else {
        assert.equal(res.status, 403, `${role} ${check}`);
        assert.equal(res.body.error, "role_refused");
      }
    }

  const met = await s.mark("Technician", order.id, "permit_or_lockout", true);
  const permit = met.body.work_order.readiness.find(
    (c) => c.check === "permit_or_lockout",
  );
  assert.equal(permit?.met, true);
  assert.equal(permit?.marked_by_name, "Technician Person");
  assert.equal(permit?.marked_by_role, "Technician");
  assert.ok(permit?.marked_at);

  const back = await s.mark(
    "Supervisor",
    order.id,
    "permit_or_lockout",
    false,
    "  Lock removed for the test run  ",
  );
  const set = back.body.work_order.readiness.find(
    (c) => c.check === "permit_or_lockout",
  );
  assert.equal(set?.met, false);
  assert.equal(set?.note, "Lock removed for the test run");
  assert.equal(set?.marked_by_role, "Supervisor");

  const long = await s.mark(
    "Supervisor",
    order.id,
    "permit_or_lockout",
    true,
    "x".repeat(501),
  );
  assert.equal(long.status, 400);
  assert.deepEqual([long.body.error, long.body.field], ["invalid", "note"]);

  const entries = await s.trail(order.id);
  const latest = entries[0];
  assert.equal(latest?.action, "Readiness check set back to not met");
  assert.equal(latest?.kind, "Work orders");
  assert.equal(latest?.actorName, "Supervisor Person");
  assert.deepEqual(latest?.fields, [
    { name: "Permit or lockout", before: "Met", after: "Not met" },
    { name: "Note", before: null, after: "Lock removed for the test run" },
  ]);
  assert.equal(entries[1]?.action, "Readiness check marked met");
  assert.deepEqual(entries[1]?.fields, [
    { name: "Permit or lockout", before: "Not met", after: "Met" },
  ]);
  const chosen = entries.filter((e) => e.action === "Readiness checks changed");
  assert.equal(chosen.length, 4);
  assert.deepEqual(chosen.at(-1)?.fields, [
    { name: "Parts kitted", before: "Doesn’t apply", after: "Not met" },
  ]);
});

test("starting warns but goes ahead when Not ready, and an unmet permit or lockout blocks it until a person meets it", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());

  const machine = await s.create();
  await s.applies("Planner", machine.id, "machine_available", true);
  await s.toScheduled(machine.id);
  const started = await s.move("Technician", machine.id, "start", "scheduled");
  assert.equal(started.status, 200);
  assert.equal(started.body.work_order.status, "in_progress");

  const permit = await s.create();
  await s.applies("Planner", permit.id, "permit_or_lockout", true);
  await s.toScheduled(permit.id);
  const blocked = await s.move("Technician", permit.id, "start", "scheduled");
  assert.equal(blocked.status, 409);
  assert.equal(blocked.body.error, "work_order_permit_not_met");

  // Marking a check that doesn't apply is refused; choices close at start.
  const notApplied = await s.mark("Planner", permit.id, "parts_kitted", true);
  assert.equal(notApplied.status, 409);
  assert.equal(notApplied.body.error, "work_order_readiness_not_applicable");

  await s.mark("Technician", permit.id, "permit_or_lockout", true);
  const now = await s.move("Technician", permit.id, "start", "scheduled");
  assert.equal(now.body.work_order.status, "in_progress");
  const late = await s.applies("Planner", permit.id, "parts_kitted", true);
  assert.equal(late.status, 409);
  assert.equal(late.body.error, "work_order_readiness_choice_status");

  // Readiness never holds back any other move.
  await s.mark("Planner", permit.id, "permit_or_lockout", false, "Lock off");
  const done = await s.move("Technician", permit.id, "complete", "in_progress");
  assert.equal(done.body.work_order.status, "complete");
  const closed = await s.move("Supervisor", permit.id, "close", "complete");
  assert.equal(closed.body.work_order.status, "closed");
  const locked = await s.mark(
    "Technician",
    permit.id,
    "permit_or_lockout",
    true,
  );
  assert.equal(locked.status, 409);
  assert.equal(locked.body.error, "work_order_locked");
});

test("a phone with no signal meets the permit or lockout check and starts the work; the database decides", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const order = await s.create();
  await s.applies("Planner", order.id, "permit_or_lockout", true);
  await s.toScheduled(order.id);

  const tech = await s.h.device(s.people.get("Technician") ?? "", "tech-phone");
  await tech.engine.syncUntilDrained();
  const pulled = tech.store.record("work_order", order.id);
  const stored = pulled?.data.readiness as
    | Record<string, { met: boolean }>
    | undefined;
  assert.equal(stored?.permit_or_lockout?.met, false);
  const madeAt = new Date(Date.now() - 60_000).toISOString();
  const command = (fields: Change["fields"]): Change => ({
    change_id: randomUUID(),
    table: "work_order",
    record_id: order.id,
    site_id: s.site.id,
    op: "command",
    fields,
    base: {},
    made_at: madeAt,
    made_offline: true,
  });

  const local = workOrderOf(pulled?.data);
  assert.ok(local);
  const move = { kind: "start", from: "scheduled" } as const;
  const queued = command(move);
  const projected = applyWorkOrderCommands(
    [local],
    [
      {
        work_order_id: order.id,
        change_id: queued.change_id,
        command: move,
        at: madeAt,
      },
    ],
    { name: "Phone technician", role: "Technician" },
    defaultPrioritySetting.targets,
  );
  assert.equal(projected.orders[0]?.status, "scheduled");
  assert.deepEqual(projected.events, []);
  const refusal = checkWorkOrderStart({
    from: local.status,
    to: "in_progress",
    readiness: local.readiness,
    hasStarted: false,
  });
  assert.deepEqual(refusal, {
    error: "work_order_permit_not_met",
    reasonKey: "session.work-order-readiness.startPermit",
  });
  const startOnly = await tech.transport.push({
    changes: [queued],
  });
  assert.deepEqual(
    startOnly.receipts.map((r) =>
      r.outcome === "refused" ? [r.outcome, r.reason, r.detail] : [r.outcome],
    ),
    [["refused", "invalid", "work_order_permit_not_met"]],
  );
  assert.ok("error" in refusal);
  assert.equal(sessionText(refusal.reasonKey), "Permit or lockout not met");
  const receipt = startOnly.receipts[0];
  assert.ok(receipt?.outcome === "refused");
  assert.equal(receipt.detail, refusal.error);

  const choose = await tech.transport.push({
    changes: [
      command({
        kind: "readiness_applies",
        check: "machine_available",
        applies: true,
      }),
    ],
  });
  assert.deepEqual(
    choose.receipts.map((r) =>
      r.outcome === "refused" ? [r.outcome, r.reason] : [r.outcome],
    ),
    [["refused", "not_allowed"]],
  );

  const changes = [
    command({
      kind: "readiness_mark",
      check: "permit_or_lockout",
      met: true,
      note: "Isolator 3 locked",
    }),
    command({ kind: "start", from: "scheduled" }),
  ];
  const sent = await tech.transport.push({ changes });
  assert.deepEqual(
    sent.receipts.map((r) => r.outcome),
    ["applied", "applied"],
  );
  const again = await tech.transport.push({ changes });
  assert.ok(again.receipts.every((r) => r.replayed));

  const detail = (
    await s.call("Planner", "GET", `/api/work-orders/${order.id}`)
  ).body;
  assert.equal(detail.work_order.status, "in_progress");
  const permit = detail.work_order.readiness[0];
  assert.equal(permit?.met, true);
  assert.equal(permit?.note, "Isolator 3 locked");
  assert.equal(permit?.marked_by_role, "Technician");
  // Made offline: the trail shows them at the phone's time, newest first,
  // with the two refused changes kept too.
  const offline = (await s.trail(order.id)).filter((e) => e.madeAt === madeAt);
  assert.deepEqual(
    offline.map((e) => e.action),
    [
      "Status changed",
      "Readiness check marked met",
      "Change not applied",
      "Change not applied",
    ],
  );
});

test("on assigned work a Technician marks Permit or lockout only when it's theirs (WO rule 8)", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const order = await s.create();
  await s.applies("Planner", order.id, "permit_or_lockout", true);
  const assigned = await s.call(
    "Planner",
    "PATCH",
    `/api/work-orders/${order.id}`,
    {
      lead_id: s.people.get("Team lead"),
    },
  );
  assert.equal(assigned.status, 200);

  const refused = await s.mark(
    "Technician",
    order.id,
    "permit_or_lockout",
    true,
  );
  assert.equal(refused.status, 403);
  assert.equal(refused.body.error, "work_order_readiness_not_assigned");
  const met = await s.mark("Team lead", order.id, "permit_or_lockout", true);
  assert.equal(met.status, 200);

  await s.call("Planner", "PATCH", `/api/work-orders/${order.id}`, {
    assignee_ids: [s.people.get("Technician")],
  });
  const back = await s.mark("Technician", order.id, "permit_or_lockout", false);
  assert.equal(back.status, 200);
  assert.equal(back.body.work_order.readiness[0]?.marked_by_role, "Technician");
});
