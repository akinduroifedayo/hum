import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  defaultPriorityTable,
  defaultTargets,
  type PrioritySetting,
  type Role,
  siteDayTime,
  type WorkOrder,
  type WorkOrderEvent,
} from "@hum/session";
import type { Change } from "@hum/sync";
import { startSyncHarness } from "./sync-harness.ts";

interface Answer {
  error?: string;
  field?: string;
  work_order: WorkOrder;
  events: WorkOrderEvent[];
  work_orders: WorkOrder[];
  priority_setting: PrioritySetting;
  priority_table: PrioritySetting["priority_table"];
  targets: PrioritySetting["targets"];
  version: number;
  entries?: Array<{
    action: string;
    kind: string;
    reason: string | null;
    fields: Array<{
      name: string;
      before: string | null;
      after: string | null;
    }>;
  }>;
}

const HOUR = 3_600_000;
const ROLES: Role[] = ["Planner", "Supervisor", "Technician", "Admin"];
const hoursBetween = (from: string, to: string) =>
  (Date.parse(to) - Date.parse(from)) / HOUR;

async function setUp() {
  const h = await startSyncHarness();
  const people = new Map<Role, string>();
  for (const role of ROLES) people.set(role, await h.person(`${role} Person`));
  const site = await h.createSite("Dallas Plant 02", [], ["Viewer"]);
  const made = await withActor(h.pool, h.admin, async (tx) => {
    for (const [role, person] of people)
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: person,
        roles: [role],
      });
    const organisation = (
      await tx.client.query<{ organisation_id: string }>(
        "SELECT organisation_id FROM site WHERE id = $1",
        [site.id],
      )
    ).rows[0]?.organisation_id;
    const pressType = await createRecord(tx, "asset_type", {
      organisation_id: organisation,
      name: "Palletizer",
      defaults: JSON.stringify({
        safety: 5,
        production: 4,
        quality: 2,
        repairCost: 3,
      }),
    });
    const line = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Line 2",
    });
    const palletizer = await createRecord(tx, "asset", {
      site_id: site.id,
      name: "Palletizer PZ-1",
      location_id: line.id,
      asset_type_id: pressType.id,
    });
    const motor = await createRecord(tx, "asset", {
      site_id: site.id,
      name: "Drive Motor M-304",
      location_id: line.id,
    });
    return { line, palletizer, motor };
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
  const create = (role: Role, over: Record<string, unknown> = {}) =>
    call(role, "POST", `/api/sites/${site.id}/work-orders`, {
      asset_id: made.palletizer.id,
      location_id: null,
      title: "Realign the stacker arm",
      work_type: "corrective",
      sub_type_id: null,
      description: null,
      estimated_hours: null,
      urgency: "normal",
      ...over,
    });
  const override = (role: Role, id: string, body: Record<string, unknown>) =>
    call(role, "POST", `/api/work-orders/${id}/priority`, body);
  const trail = async (query: string) =>
    (await call("Admin", "GET", `/api/sites/${site.id}/audit?${query}`)).body
      .entries ?? [];
  return { h, people, site, ...made, call, create, override, trail };
}

test("Hum gives a new work order its priority from the asset's criticality and the urgency, and its finish by from when it was made", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());

  const critA = (await s.create("Planner")).body;
  assert.equal(critA.work_order.urgency, "normal");
  assert.equal(critA.work_order.priority, 2, "Crit A with Normal urgency");
  assert.equal(critA.work_order.priority_overridden, false);
  assert.equal(
    hoursBetween(critA.work_order.target_from, critA.work_order.finish_by),
    24,
  );
  assert.ok(
    Math.abs(
      Date.parse(critA.work_order.target_from) -
        Date.parse(critA.work_order.created_at),
    ) < 1000,
  );
  assert.deepEqual(
    critA.events.map((e) => [e.kind, e.to_status, e.to_priority]),
    [["created", "approved", 2]],
  );

  const unscored = (
    await s.create("Planner", { asset_id: s.motor.id, urgency: "high" })
  ).body.work_order;
  assert.equal(unscored.priority, 2, "an unscored asset counts as C");

  const onLocation = (
    await s.create("Planner", {
      asset_id: null,
      location_id: s.line.id,
      urgency: "low",
    })
  ).body.work_order;
  assert.equal(onLocation.priority, 4, "no asset counts as C");
  assert.equal(
    hoursBetween(onLocation.target_from, onLocation.finish_by),
    30 * 24,
  );

  const emergency = (await s.create("Planner", { urgency: "emergency" })).body
    .work_order;
  assert.equal(emergency.priority, 1);
  assert.equal(hoursBetween(emergency.target_from, emergency.finish_by), 4);

  for (const urgency of [undefined, "urgent", null]) {
    const refused = await s.create("Planner", { urgency });
    assert.equal(refused.status, 400, String(urgency));
    assert.equal(refused.body.error, "bad_request");
  }
});

test("an Admin changes a site's table and targets; new work uses them and existing work keeps what Hum gave", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const before = (await s.create("Planner", { asset_id: s.motor.id })).body
    .work_order;
  assert.equal(before.priority, 3);

  const setting = await s.call(
    "Admin",
    "GET",
    `/api/sites/${s.site.id}/priority-setting`,
  );
  assert.equal(setting.status, 200);
  assert.deepEqual(setting.body, {
    priority_table: defaultPriorityTable,
    targets: defaultTargets,
    version: 0,
  });
  for (const role of ["Planner", "Supervisor", "Technician"] as const)
    assert.equal(
      (await s.call(role, "GET", `/api/sites/${s.site.id}/priority-setting`))
        .status,
      403,
      role,
    );

  const mine = {
    priority_table: {
      ...defaultPriorityTable,
      normal: { A: 1, B: 2, C: 1, D: 4 },
    },
    targets: { ...defaultTargets, 1: 6 * 60 },
    version: 0,
  };
  assert.equal(
    (
      await s.call(
        "Planner",
        "PUT",
        `/api/sites/${s.site.id}/priority-setting`,
        mine,
      )
    ).status,
    403,
  );
  for (const bad of [
    { ...mine, targets: { ...mine.targets, 2: 90 } },
    { ...mine, priority_table: { ...mine.priority_table, low: { A: 1 } } },
    { ...mine, extra: true },
  ])
    assert.equal(
      (
        await s.call(
          "Admin",
          "PUT",
          `/api/sites/${s.site.id}/priority-setting`,
          bad,
        )
      ).status,
      400,
    );
  const saved = await s.call(
    "Admin",
    "PUT",
    `/api/sites/${s.site.id}/priority-setting`,
    mine,
  );
  assert.equal(saved.status, 200);
  assert.equal(saved.body.version, 1);
  const stale = await s.call(
    "Admin",
    "PUT",
    `/api/sites/${s.site.id}/priority-setting`,
    { ...mine, targets: defaultTargets },
  );
  assert.equal(stale.status, 409);
  assert.equal(stale.body.error, "priority_setting_changed");

  const list = await s.call(
    "Technician",
    "GET",
    `/api/sites/${s.site.id}/work-orders`,
  );
  assert.deepEqual(list.body.priority_setting, { ...mine, version: 1 });

  const after = (await s.create("Planner", { asset_id: s.motor.id })).body
    .work_order;
  assert.equal(after.priority, 1, "the site's own Normal · Crit C");
  assert.equal(hoursBetween(after.target_from, after.finish_by), 6);

  await withActor(s.h.pool, s.h.admin, (tx) =>
    updateRecord(tx, "asset", s.motor.id, {
      criticality: JSON.stringify({
        safety: 5,
        production: 5,
        quality: 5,
        repairCost: 5,
      }),
    }),
  );
  const kept = (await s.call("Planner", "GET", `/api/work-orders/${before.id}`))
    .body.work_order;
  assert.equal(kept.priority, 3);
  assert.equal(kept.finish_by, before.finish_by);

  const entries = await s.trail("kind=Settings");
  const changed = entries.find((e) => e.action === "Work priority changed");
  assert.ok(changed);
  assert.deepEqual(changed.fields, [
    { name: "Normal · Crit A", before: "Priority 2", after: "Priority 1" },
    { name: "Normal · Crit B", before: "Priority 3", after: "Priority 2" },
    { name: "Normal · Crit C", before: "Priority 3", after: "Priority 1" },
    {
      name: "Priority 1 finish within",
      before: "4 hours",
      after: "6 hours",
    },
  ]);
});

test("a Planner overrides priority with a reason, kept in history, never on Closed or Cancelled work or from a priority they didn't see", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const order = (await s.create("Planner")).body.work_order;
  assert.equal(order.priority, 2);

  for (const role of ["Supervisor", "Technician", "Admin"] as const)
    assert.equal(
      (
        await s.override(role, order.id, {
          from: 2,
          to: 1,
          reason: "Line is down",
        })
      ).status,
      403,
      role,
    );
  const blank = await s.override("Planner", order.id, {
    from: 2,
    to: 1,
    reason: "  ",
  });
  assert.equal(blank.status, 400);
  assert.equal(blank.body.field, "reason");
  assert.equal(
    (await s.override("Planner", order.id, { from: 2, to: 1 })).status,
    400,
  );
  const stale = await s.override("Planner", order.id, {
    from: 3,
    to: 1,
    reason: "Line is down",
  });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.error, "work_order_priority_changed");

  const done = await s.override("Planner", order.id, {
    from: 2,
    to: 1,
    reason: " Line is down ",
  });
  assert.equal(done.status, 200);
  assert.equal(done.body.work_order.priority, 1);
  assert.equal(done.body.work_order.priority_overridden, true);
  assert.equal(done.body.work_order.target_from, order.target_from);
  assert.equal(
    hoursBetween(order.target_from, done.body.work_order.finish_by),
    4,
  );
  assert.deepEqual(
    done.body.events.map((e) => [
      e.kind,
      e.from_priority,
      e.to_priority,
      e.reason,
      e.role,
    ]),
    [
      ["created", null, 2, null, "Planner"],
      ["priority_changed", 2, 1, "Line is down", "Planner"],
    ],
  );
  const [latest] = await s.trail(`table=work_order&record=${order.id}`);
  assert.equal(latest?.action, "Priority changed");
  assert.equal(latest?.reason, "Line is down");
  assert.deepEqual(
    latest?.fields.find((f) => f.name === "Priority"),
    { name: "Priority", before: "Priority 2", after: "Priority 1" },
  );
  assert.deepEqual(
    latest?.fields.find((f) => f.name === "Finish by"),
    {
      name: "Finish by",
      before: siteDayTime(order.finish_by, "Europe/Berlin"),
      after: siteDayTime(done.body.work_order.finish_by, "Europe/Berlin"),
    },
  );

  await s.call("Planner", "POST", `/api/work-orders/${order.id}/cancel`, {
    from: "approved",
    reason: "Duplicate",
  });
  const locked = await s.override("Planner", order.id, {
    from: 1,
    to: 3,
    reason: "Not urgent now",
  });
  assert.equal(locked.status, 409);
  assert.equal(locked.body.error, "work_order_locked");
});

test("an override on a new work order needs a reason and lands after the priority Hum gave", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const noReason = await s.create("Planner", {
    override: { priority: 3, reason: "" },
  });
  assert.equal(noReason.status, 400);
  assert.equal(noReason.body.field, "reason");

  const made = await s.create("Planner", {
    override: { priority: 3, reason: "Spare arm on the shelf" },
  });
  assert.equal(made.status, 201);
  assert.equal(made.body.work_order.priority, 3);
  assert.equal(made.body.work_order.priority_overridden, true);
  assert.equal(
    hoursBetween(
      made.body.work_order.target_from,
      made.body.work_order.finish_by,
    ),
    7 * 24,
  );
  assert.deepEqual(
    made.body.events.map((e) => [
      e.kind,
      e.from_priority,
      e.to_priority,
      e.reason,
    ]),
    [
      ["created", null, 2, null],
      ["priority_changed", 2, 3, "Spare arm on the shelf"],
    ],
  );
  const trail = await s.trail(
    `table=work_order&record=${made.body.work_order.id}`,
  );
  assert.deepEqual(
    trail.map((e) => e.action),
    ["Priority changed", "Work order created"],
  );
  const given = new Date(
    Date.parse(made.body.work_order.target_from) + 24 * HOUR,
  ).toISOString();
  assert.deepEqual(
    trail[1]?.fields.filter(
      (f) => f.name === "Priority given" || f.name === "Finish by",
    ),
    [
      {
        name: "Finish by",
        before: null,
        after: siteDayTime(given, "Europe/Berlin"),
      },
      { name: "Priority given", before: null, after: "Priority 2" },
    ],
  );

  const same = await s.create("Planner", {
    override: { priority: 2, reason: "Same as Hum's" },
  });
  assert.equal(same.body.work_order.priority_overridden, false);
  assert.deepEqual(
    same.body.events.map((e) => e.kind),
    ["created"],
  );
});

test("replaying a create compares its original priority override", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const id = randomUUID();
  const original = { priority: 3, reason: "Spare arm on the shelf" };
  const made = await s.create("Planner", { id, override: original });
  assert.equal(made.status, 201);

  const later = await s.override("Planner", id, {
    from: 3,
    to: 1,
    reason: "Line is down now",
  });
  assert.equal(later.status, 200);

  const replay = await s.create("Planner", {
    id,
    override: { ...original, reason: "  Spare arm on the shelf  " },
  });
  assert.equal(replay.status, 200);
  assert.equal(replay.body.work_order.priority, 1);
  assert.equal(replay.body.events.length, 3);

  for (const override of [
    undefined,
    { priority: 2, reason: original.reason },
    { priority: 3, reason: "A different reason" },
    { priority: 4, reason: original.reason },
  ]) {
    const changed = await s.create("Planner", { id, override });
    assert.equal(changed.body.error, "id_taken");
  }
});

test("a phone with no signal makes a work order and overrides it; Hum counts from when it was made and applies each once", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  await s.call("Admin", "PUT", `/api/sites/${s.site.id}/priority-setting`, {
    priority_table: defaultPriorityTable,
    targets: { ...defaultTargets, 2: 12 * 60 },
    version: 0,
  });
  const phone = await s.h.device(
    s.people.get("Planner") ?? "",
    "planner-phone",
  );
  await phone.engine.syncUntilDrained();
  const pulled = phone.store.records("site_priority_setting");
  assert.equal(pulled.length, 1);
  assert.equal(
    (pulled[0]?.data.targets as Record<string, number> | undefined)?.["2"],
    12 * 60,
  );

  const id = randomUUID();
  const madeAt = new Date(Date.now() - 2 * HOUR).toISOString();
  const changes: Change[] = [
    {
      change_id: randomUUID(),
      table: "work_order",
      record_id: id,
      site_id: s.site.id,
      op: "create",
      fields: {
        asset_id: s.palletizer.id,
        location_id: s.line.id,
        status: "approved",
        urgency: "normal",
        title: "Stacker arm drifts",
        work_type: "corrective",
        sub_type_id: null,
        description: null,
        estimated_hours: null,
      },
      base: {},
      made_at: madeAt,
      made_offline: true,
    },
    {
      change_id: randomUUID(),
      table: "work_order",
      record_id: id,
      site_id: s.site.id,
      op: "command",
      fields: { kind: "priority", from: 2, to: 1, reason: "Pallets jamming" },
      base: {},
      made_at: madeAt,
      made_offline: true,
    },
  ];
  const first = await phone.transport.push({ changes });
  assert.deepEqual(
    first.receipts.map((r) => r.outcome),
    ["applied", "applied"],
  );
  const again = await phone.transport.push({ changes });
  assert.ok(again.receipts.every((r) => r.replayed));

  const order = (await s.call("Planner", "GET", `/api/work-orders/${id}`)).body;
  assert.equal(order.work_order.target_from, madeAt);
  assert.equal(order.work_order.priority, 1);
  assert.equal(hoursBetween(madeAt, order.work_order.finish_by), 4);
  assert.deepEqual(
    order.events.map((e) => [e.kind, e.to_priority, e.made_offline]),
    [
      ["created", 2, true],
      ["priority_changed", 1, true],
    ],
  );

  const stale = await phone.transport.push({
    changes: [
      {
        ...changes[1],
        change_id: randomUUID(),
        fields: { kind: "priority", from: 2, to: 4, reason: "Can wait" },
      } as Change,
    ],
  });
  assert.deepEqual(
    stale.receipts.map((r) =>
      r.outcome === "refused" ? [r.outcome, r.reason, r.detail] : [r.outcome],
    ),
    [["refused", "invalid", "work_order_priority_changed"]],
  );

  const tech = await s.h.device(s.people.get("Technician") ?? "", "tech-phone");
  await tech.engine.syncUntilDrained();
  const refused = await tech.transport.push({
    changes: [
      {
        ...changes[1],
        change_id: randomUUID(),
        fields: { kind: "priority", from: 1, to: 2, reason: "Mine" },
      } as Change,
    ],
  });
  assert.deepEqual(
    refused.receipts.map((r) =>
      r.outcome === "refused" ? [r.outcome, r.reason] : [r.outcome],
    ),
    [["refused", "not_allowed"]],
  );
  const direct = await tech.transport.push({
    changes: [
      {
        ...changes[0],
        change_id: randomUUID(),
        record_id: randomUUID(),
        fields: { ...changes[0]?.fields, priority: 1 },
      } as Change,
    ],
  });
  assert.equal(direct.receipts[0]?.outcome, "refused");
});
