import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  labourEstimate,
  labourTotal,
  parseBacklog,
  type WorkOrder,
} from "@hum/session";
import type { Json } from "@hum/sync";
import { startSyncHarness } from "./sync-harness.ts";

async function setUp() {
  const h = await startSyncHarness();
  const planner = await h.person("Sample Planner");
  const tech = await h.person("Sample Technician");
  const supervisor = await h.person("Sample Supervisor");
  const site = await h.createSite("Example Bottling", [], ["Viewer"]);
  const { line, step } = await withActor(h.pool, h.admin, async (tx) => {
    for (const [person, role] of [
      [planner, "Planner"],
      [tech, "Technician"],
      [supervisor, "Supervisor"],
    ] as const)
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: person,
        roles: [role],
      });
    const place = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Line 3",
    });
    return { line: place.id, step: randomUUID() };
  });
  const tokens = {
    planner: (await h.signIn(planner)).token,
    tech: (await h.signIn(tech)).token,
    supervisor: (await h.signIn(supervisor)).token,
  };
  const call = async (
    who: keyof typeof tokens,
    method: string,
    path: string,
    body?: unknown,
  ) => {
    const res = await h.app.request(`http://hum.test${path}`, {
      method,
      headers: { ...h.bearer(tokens[who]), "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return {
      status: res.status,
      body: (await res.json()) as {
        work_order: WorkOrder;
        steps?: Array<{ id: string }>;
        error?: string;
        field?: string;
      },
    };
  };
  const create = (over: Record<string, unknown> = {}) =>
    call("planner", "POST", `/api/sites/${site.id}/work-orders`, {
      asset_id: null,
      location_id: line,
      title: "Inspect belt",
      work_type: "corrective",
      sub_type_id: null,
      description: null,
      estimated_hours: 2.5,
      urgency: "normal",
      ...over,
    });
  const backlog = async (at?: string) => {
    const res = await call(
      "tech",
      "GET",
      `/api/sites/${site.id}/backlog${at ? `?at=${encodeURIComponent(at)}` : ""}`,
    );
    assert.equal(res.status, 200);
    return parseBacklog(res.body);
  };
  const synced = (over: Record<string, Json> = {}): Record<string, Json> => ({
    asset_id: null,
    location_id: line,
    status: "approved",
    title: "Inspect belt",
    work_type: "corrective",
    sub_type_id: null,
    description: null,
    estimated_hours: 2.5,
    urgency: "normal",
    ...over,
  });
  return { h, site, planner, tech, step, call, create, backlog, synced };
}

test("a Planner plans labour, overrides it and clears back to the calculation", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const id = randomUUID();
  const input = { id, planned_headcount: 4, labour_hours_override: 7.25 };
  const made = await s.create(input);
  assert.equal(made.status, 201);
  assert.equal(made.body.work_order.planned_headcount, 4);
  assert.deepEqual(labourEstimate(made.body.work_order), {
    kind: "override",
    hundredths: 725,
  });
  assert.deepEqual(made.body.work_order.assignee_ids, []);
  assert.equal((await s.create(input)).status, 200, "a replay");
  assert.equal(
    (await s.create({ ...input, planned_headcount: 5 })).body.error,
    "id_taken",
  );

  const cleared = await s.call("planner", "PATCH", `/api/work-orders/${id}`, {
    labour_hours_override: null,
  });
  assert.equal(cleared.status, 200);
  assert.deepEqual(labourEstimate(cleared.body.work_order), {
    kind: "calculated",
    hundredths: 1000,
  });
  const again = await s.call("planner", "PATCH", `/api/work-orders/${id}`, {
    labour_hours_override: null,
  });
  assert.equal(
    again.body.work_order.version,
    cleared.body.work_order.version,
    "clearing twice writes once",
  );
});

test("Hum refuses labour it can't use, and anyone but a Planner", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  for (const [field, value] of [
    ["planned_headcount", 0],
    ["planned_headcount", 1.5],
    ["labour_hours_override", 0],
    ["labour_hours_override", 1.255],
  ] as const) {
    const refused = await s.create({ [field]: value });
    assert.equal(refused.body.error, "invalid", `${field} ${value}`);
    assert.equal(refused.body.field, field);
  }
  assert.equal(
    (await s.create({ planned_headcount: "2" })).body.error,
    "bad_request",
  );
  const { id } = (await s.create()).body.work_order;
  for (const who of ["tech", "supervisor"] as const)
    assert.equal(
      (
        await s.call(who, "PATCH", `/api/work-orders/${id}`, {
          planned_headcount: 2,
        })
      ).body.error,
      "role_refused",
      who,
    );
  assert.equal(
    (
      await s.call("tech", "POST", `/api/sites/${s.site.id}/work-orders`, {
        asset_id: null,
        location_id: (await s.create()).body.work_order.location_id,
        title: "Follow up",
        work_type: "corrective",
        urgency: "normal",
        follow_up_of: id,
        follow_up_step_id: s.step,
        planned_headcount: 2,
      })
    ).body.error,
    "role_refused",
  );
});

test("a phone plans labour offline; a clash waits in the Conflict Inbox and a bad value is refused", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const phone = await s.h.device(s.planner, "planner-phone");
  await phone.engine.syncUntilDrained();
  const { record_id: id } = phone.store.create(
    "work_order",
    s.site.id,
    s.synced({ planned_headcount: 2 }),
  );
  phone.store.update("work_order", id, { labour_hours_override: 6.5 });
  await phone.engine.syncUntilDrained();
  assert.equal(phone.store.notApplied().length, 0);
  const pulled = phone.store.record("work_order", id)?.data;
  assert.equal(pulled?.planned_headcount, 2);
  assert.equal(Number(pulled?.labour_hours_override), 6.5);

  phone.store.update("work_order", id, { planned_headcount: 3 });
  await s.call("planner", "PATCH", `/api/work-orders/${id}`, {
    planned_headcount: 5,
  });
  await phone.engine.syncUntilDrained();
  assert.deepEqual(
    phone.store
      .records("sync_conflict")
      .filter((c) => c.data.record_id === id)
      .map((c) => c.data.field),
    ["planned_headcount"],
  );

  const bad = phone.store.create(
    "work_order",
    s.site.id,
    s.synced({ labour_hours_override: 1.255 }),
  );
  const fraction = phone.store.create(
    "work_order",
    s.site.id,
    s.synced({ planned_headcount: 1.5 }),
  );
  await phone.engine.syncUntilDrained();
  assert.deepEqual(
    phone.store
      .notApplied()
      .map((r) => r.change.change_id)
      .sort(),
    [bad.change_id, fraction.change_id].sort(),
  );

  const techPhone = await s.h.device(s.tech, "tech-phone");
  await techPhone.engine.syncUntilDrained();
  techPhone.store.update("work_order", id, { planned_headcount: 9 });
  await techPhone.engine.syncUntilDrained();
  assert.equal(techPhone.store.notApplied()[0]?.reason, "not_allowed");
});

test("a technician's offline follow-up is refused with planned labour and created without it", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const { id: source } = (await s.create()).body.work_order;
  const assigned = await s.call(
    "planner",
    "PATCH",
    `/api/work-orders/${source}`,
    { lead_id: s.tech },
  );
  assert.equal(assigned.status, 200, JSON.stringify(assigned.body));
  const built = await s.call(
    "planner",
    "POST",
    `/api/work-orders/${source}/checklist/steps`,
    { kind: "pass_fail", required: true, title: "Guard in place" },
  );
  assert.equal(built.status, 201, JSON.stringify(built.body));
  const step = built.body.steps?.[0]?.id;
  assert.ok(step);

  let offline = false;
  const phone = await s.h.device(
    s.tech,
    "tech-follow-up-phone",
    undefined,
    undefined,
    () => offline,
  );
  await phone.engine.syncUntilDrained();
  offline = true;
  const followUp = (labour: Record<string, Json>) =>
    phone.store.create(
      "work_order",
      s.site.id,
      s.synced({
        title: "Failed: Guard in place",
        follow_up_of: source,
        follow_up_step_id: step,
        ...labour,
      }),
    );
  const refused = [
    followUp({ planned_headcount: 2 }),
    followUp({ labour_hours_override: 6.5 }),
    followUp({ planned_headcount: 2, labour_hours_override: 6.5 }),
  ];
  const created = [
    followUp({}),
    followUp({ planned_headcount: null, labour_hours_override: null }),
  ];
  offline = false;
  await phone.engine.syncUntilDrained();

  assert.deepEqual(
    phone.store.notApplied().map(({ change, reason }) => ({
      change_id: change.change_id,
      made_offline: change.made_offline,
      reason,
    })),
    refused.map(({ change_id }) => ({
      change_id,
      made_offline: true,
      reason: "not_allowed",
    })),
  );

  const createdIds = created.map((c) => c.record_id).sort();
  const stored = await s.h.pool.query(
    `SELECT id, created_by, follow_up_step_id, planned_headcount,
            labour_hours_override
     FROM work_order WHERE follow_up_of = $1 ORDER BY id`,
    [source],
  );
  assert.deepEqual(
    stored.rows,
    createdIds.map((id) => ({
      id,
      created_by: s.tech,
      follow_up_step_id: step,
      planned_headcount: null,
      labour_hours_override: null,
    })),
  );

  const plannerPhone = await s.h.device(s.planner, "planner-read-back-phone");
  await plannerPhone.engine.syncUntilDrained();
  const expected = createdIds.map((id) => ({
    id,
    step,
    headcount: null,
    labour: null,
  }));
  for (const { store } of [phone, plannerPhone])
    assert.deepEqual(
      store
        .confirmedRecords("work_order")
        .filter((r) => r.data.follow_up_of === source)
        .map((r) => ({
          id: r.id,
          step: r.data.follow_up_step_id,
          headcount: r.data.planned_headcount,
          labour: r.data.labour_hours_override,
        }))
        .sort((a, b) => a.id.localeCompare(b.id)),
      expected,
    );
});

test("a cancelled work order keeps its labour", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const { id } = (await s.create({ planned_headcount: 2 })).body.work_order;
  await s.call("planner", "POST", `/api/work-orders/${id}/cancel`, {
    from: "approved",
    reason: "Raised twice",
  });
  assert.equal(
    (
      await s.call("planner", "PATCH", `/api/work-orders/${id}`, {
        planned_headcount: 3,
      })
    ).body.error,
    "work_order_locked",
  );
  for (const change of [{ planned_headcount: 3 }, { labour_hours_override: 4 }])
    await assert.rejects(
      withActor(s.h.pool, s.planner, (tx) =>
        updateRecord(tx, "work_order", id, change),
      ),
      /work_order_locked/,
    );
});

test("Backlog's hours reconcile with its records, now and as dated", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  assert.deepEqual(labourTotal((await s.backlog()).orders), {
    hours: 0,
    missing: 0,
  });
  const { id } = (await s.create({ planned_headcount: 4 })).body.work_order;
  await s.create();
  const first = await s.backlog();
  assert.deepEqual(labourTotal(first.orders), { hours: 10, missing: 1 });
  await wait(5);
  const then = new Date().toISOString();
  await wait(5);
  await s.call("planner", "PATCH", `/api/work-orders/${id}`, {
    labour_hours_override: 0.05,
  });
  assert.deepEqual(labourTotal((await s.backlog()).orders), {
    hours: 0.1,
    missing: 1,
  });
  assert.deepEqual(labourTotal((await s.backlog(then)).orders), {
    hours: 10,
    missing: 1,
  });
});
