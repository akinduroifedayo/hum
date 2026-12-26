import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type AssetDetail,
  type AssetDowntime,
  parseAssetsView,
  type Role,
  roles,
  type WorkOrder,
  type WorkOrderEvent,
} from "@hum/session";
import {
  noCloseOutRequired,
  readyToSchedule,
  startSyncHarness,
} from "./sync-harness.ts";

interface Answer {
  error?: string;
  field?: string;
  problem?: string;
  work_order: WorkOrder;
  asset?: AssetDetail;
  downtime?: AssetDowntime;
  events: WorkOrderEvent[];
  work_orders: WorkOrder[];
  sub_types: Array<{ id: string; name: string; work_type: string }>;
  child_assets: number;
  cancel_reasons: Record<string, string>;
  entries?: Array<{
    action: string;
    kind: string;
    activityKind: string;
    reason: string | null;
    fields: Array<{
      name: string;
      before: string | null;
      after: string | null;
    }>;
  }>;
}

async function setUp() {
  const h = await startSyncHarness();
  const people = new Map<Role, string>();
  for (const role of roles) people.set(role, await h.person(`${role} Person`));
  const site = await h.createSite("Work Plant", [], ["Viewer"]);
  // Not about close-out (#162): its work types require none.
  await noCloseOutRequired(h.pool, site.id);
  const made = await withActor(h.pool, h.admin, async (tx) => {
    for (const [role, person] of people)
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: person,
        roles: [role],
      });
    const line = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Line 3",
    });
    const hall = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Packaging Hall",
    });
    const motor = await createRecord(tx, "asset", {
      site_id: site.id,
      name: "Drive Motor M-304",
      location_id: line.id,
    });
    const fan = await createRecord(tx, "asset", {
      site_id: site.id,
      name: "Cooling fan",
      location_id: line.id,
      parent_id: motor.id,
    });
    const organisation = (
      await tx.client.query<{ organisation_id: string }>(
        "SELECT organisation_id FROM site WHERE id = $1",
        [site.id],
      )
    ).rows[0]?.organisation_id;
    const belts = await createRecord(tx, "work_sub_type", {
      organisation_id: organisation,
      work_type: "corrective",
      name: "Belts and drives",
    });
    const guards = await createRecord(tx, "work_sub_type", {
      organisation_id: organisation,
      work_type: "safety",
      name: "Guards",
    });
    return { line, hall, motor, fan, belts, guards };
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
      asset_id: made.motor.id,
      location_id: null,
      title: "Replace drive belt",
      work_type: "corrective",
      sub_type_id: made.belts.id,
      description: "Belt is glazed and slipping under load.",
      estimated_hours: 2.5,
      urgency: "normal",
      ...over,
    });
  const move = (
    role: Role,
    id: string,
    kind: string,
    from: string,
    reason?: string,
  ) =>
    call(role, "POST", `/api/work-orders/${id}/${kind}`, {
      from,
      ...(reason === undefined ? {} : { reason }),
    });
  return { h, people, site, ...made, call, create, move };
}

test("a Planner makes a work order on an asset or a location; it starts Approved with its code from Hum", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const onAsset = await s.create("Planner");
  assert.equal(onAsset.status, 201);
  const order = onAsset.body.work_order;
  assert.equal(order.code, "WO-0001");
  assert.equal(order.status, "approved");
  assert.equal(order.location_id, s.line.id, "the asset's location");
  assert.equal(order.estimated_hours, 2.5);
  assert.deepEqual(
    onAsset.body.events.map((e) => [e.kind, e.to_status, e.role]),
    [["created", "approved", "Planner"]],
  );

  const onPlace = await s.create("Planner", {
    asset_id: null,
    location_id: s.hall.id,
    title: "Inspect roof drains",
    work_type: "inspection",
    sub_type_id: null,
    description: null,
    estimated_hours: null,
  });
  assert.equal(onPlace.status, 201);
  assert.equal(onPlace.body.work_order.code, "WO-0002");
  assert.equal(onPlace.body.work_order.asset_id, null);

  const wrongSub = await s.create("Planner", { sub_type_id: s.guards.id });
  assert.equal(wrongSub.status, 409);
  assert.equal(wrongSub.body.error, "work_order_sub_type_invalid");
  assert.equal(
    (await s.create("Planner", { title: "  " })).body.field,
    "title",
  );

  const id = randomUUID();
  assert.equal((await s.create("Planner", { id })).status, 201);
  const again = await s.create("Planner", { id });
  assert.equal(again.status, 200);
  assert.equal(again.body.work_order.id, id);
  assert.equal(
    (await s.create("Planner", { id, title: "Something else" })).body.error,
    "id_taken",
  );
});

test("a location work order creation replays only for the same location", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const input = {
    id: randomUUID(),
    asset_id: null,
    location_id: s.hall.id,
  };
  assert.equal((await s.create("Planner", input)).status, 201);

  const replay = await s.create("Planner", input);
  assert.equal(replay.status, 200);
  assert.equal(replay.body.work_order.location_id, s.hall.id);

  const changed = await s.create("Planner", {
    ...input,
    location_id: s.line.id,
  });
  assert.equal(changed.status, 409);
  assert.equal(changed.body.error, "id_taken");
});

test("web and queued phone follow-ups keep their original work order and start Approved", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const parent = (await s.create("Planner")).body.work_order;
  const input = {
    id: randomUUID(),
    title: "Inspect the fan after the belt change",
    asset_id: s.fan.id,
    follow_up_of: parent.id,
  };
  const web = await s.create("Planner", input);
  assert.equal(web.status, 201);
  assert.equal(web.body.work_order.follow_up_of, parent.id);
  assert.equal(web.body.work_order.asset_id, s.fan.id);
  assert.equal(web.body.work_order.status, "approved");
  assert.equal((await s.create("Planner", input)).status, 200);
  assert.equal(
    (await s.create("Planner", { ...input, follow_up_of: randomUUID() })).body
      .error,
    "id_taken",
  );
  assert.equal(
    (
      await s.create("Planner", {
        id: randomUUID(),
        follow_up_of: randomUUID(),
      })
    ).body.error,
    "work_order_follow_up_missing",
  );

  const phone = await s.h.device(
    s.people.get("Planner") as string,
    "follow-up-phone",
  );
  await phone.engine.syncUntilDrained();
  const { record_id } = phone.store.create("work_order", s.site.id, {
    asset_id: s.motor.id,
    location_id: s.line.id,
    title: "Confirm the belt alignment",
    work_type: "inspection",
    status: "approved",
    urgency: "normal",
    follow_up_of: parent.id,
  });
  assert.equal(
    phone.store.record("work_order", record_id)?.data.follow_up_of,
    parent.id,
  );
  await phone.engine.syncUntilDrained();
  assert.equal(phone.store.notApplied().length, 0);
  const queue = await s.call(
    "Planner",
    "GET",
    `/api/sites/${s.site.id}/work-orders`,
  );
  const linked = queue.body.work_orders.filter(
    (order) => order.follow_up_of === parent.id,
  );
  assert.deepEqual(
    new Set(linked.map((order) => order.id)),
    new Set([web.body.work_order.id, record_id]),
  );
  assert.ok(linked.every((order) => order.status === "approved"));
});

test("assigned Technicians record and replay actual asset downtime offline, with a Supervisor correction", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const order = (await s.create("Planner")).body.work_order;
  const tech = s.people.get("Technician") as string;
  const site = s.site.id;
  const now = "2026-11-26T23:55:00.000Z";
  const restart = "2026-11-27T00:15:00.000Z";
  const input = {
    asset_id: s.motor.id,
    work_order_id: order.id,
    stopped_at: now,
    restarted_at: null,
  };
  const route = `/api/sites/${site}/asset-downtime`;
  assert.equal(
    (await s.call("Planner", "POST", route, { id: randomUUID(), ...input }))
      .status,
    403,
  );
  assert.equal(
    (await s.call("Technician", "POST", route, { id: randomUUID(), ...input }))
      .body.error,
    "downtime_not_assigned",
  );
  await withActor(s.h.pool, s.h.admin, (tx) =>
    updateRecord(tx, "work_order", order.id, { lead_id: tech }),
  );

  const phone = await s.h.device(tech, "downtime-phone");
  await phone.engine.syncUntilDrained();
  const { record_id } = phone.store.create("asset_downtime", site, input);
  const getAsset = () => s.call("Viewer", "GET", `/api/assets/${s.motor.id}`);
  assert.equal((await getAsset()).body.asset?.downtime, null);
  await phone.engine.syncUntilDrained();
  assert.equal(phone.store.notApplied().length, 0);
  const stopped = (await getAsset()).body.asset;
  assert.equal(stopped?.state, "in_service");
  assert.equal(stopped?.downtime?.id, record_id);
  assert.equal(stopped?.downtime?.restarted_at, null);
  assert.equal(
    (await s.call("Technician", "POST", route, { id: randomUUID(), ...input }))
      .body.error,
    "downtime_already_stopped",
  );
  const commandPath = `/api/asset-downtime/${record_id}/command`;
  assert.equal(
    (
      await s.call("Technician", "POST", commandPath, {
        kind: "downtime_restart",
        restarted_at: now,
      })
    ).body.error,
    "downtime_restart_before_stop",
  );

  phone.store.command("asset_downtime", record_id, {
    kind: "downtime_restart",
    restarted_at: restart,
  });
  await phone.engine.syncUntilDrained();
  assert.equal(phone.store.notApplied().length, 0);
  const restarted = (await getAsset()).body.asset?.downtime;
  assert.equal(restarted?.restarted_at, restart);
  assert.equal(restarted?.stopped_at, now);
  assert.equal(restarted?.work_order_id, order.id);
  assert.equal(
    (await s.call("Technician", "POST", route, { id: record_id, ...input }))
      .body.downtime?.id,
    record_id,
  );

  const corrected = "2026-11-27T00:19:00.000Z";
  const reason = "Checked the actual restart against the shift log";
  const correction = {
    kind: "downtime_correct",
    stopped_at: now,
    restarted_at: corrected,
    from_version: restarted?.version,
    reason,
  };
  assert.equal(
    (await s.call("Technician", "POST", commandPath, correction)).status,
    403,
  );
  assert.equal(
    (await s.call("Supervisor", "POST", commandPath, correction)).body.downtime
      ?.restarted_at,
    corrected,
  );
  assert.equal(
    (await s.call("Supervisor", "POST", commandPath, correction)).body.error,
    "downtime_changed",
  );
  const audit = await s.h.pool.query<{
    created_by: string;
    before_value: AssetDowntime;
    after_value: AssetDowntime & { correction_reason: string | null };
  }>(
    "SELECT created_by, before_value, after_value FROM audit_entry WHERE table_name = 'asset_downtime' AND record_id = $1 ORDER BY id",
    [record_id],
  );
  assert.equal(audit.rows.length, 3);
  assert.equal(audit.rows[2]?.created_by, s.people.get("Supervisor"));
  assert.equal(audit.rows[2]?.after_value.correction_reason, reason);
  assert.equal(
    new Date(audit.rows[2]?.before_value.restarted_at ?? 0).toISOString(),
    restart,
  );
  assert.equal(
    new Date(audit.rows[2]?.after_value.restarted_at ?? 0).toISOString(),
    corrected,
  );
  for (const subject of [
    `table=asset&record=${s.motor.id}`,
    `table=work_order&record=${order.id}`,
  ]) {
    const trail = await s.call(
      "Manager",
      "GET",
      `/api/sites/${site}/audit?${subject}&activity=Work`,
    );
    const entry = trail.body.entries?.find(
      (entry) => entry.action === "Downtime corrected",
    );
    assert.equal(
      entry?.fields.find((f) => f.name === "Why it was corrected")?.after,
      reason,
    );
  }
  assert.equal(
    (
      await s.call("Manager", "POST", `/api/assets/${s.motor.id}/retire`, {
        reason: "Removed drive from service permanently",
        children: "move_up",
        child_ids: [s.fan.id],
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await s.call("Supervisor", "POST", commandPath, {
        ...correction,
        from_version: (restarted?.version ?? 0) + 1,
      })
    ).body.error,
    "downtime_asset_retired",
  );
});

test("only a Planner creates and edits; everyone who reads the site reads work orders", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  for (const role of roles) {
    const expected =
      role === "Planner" ? 201 : role === "Requester" ? 404 : 403;
    assert.equal((await s.create(role)).status, expected, `${role} creates`);
  }
  const order = (await s.create("Planner")).body.work_order;
  for (const role of roles) {
    const res = await s.call(
      role,
      "GET",
      `/api/sites/${s.site.id}/work-orders`,
    );
    assert.equal(res.status, role === "Requester" ? 404 : 200, `${role} reads`);
    const edit = await s.call(role, "PATCH", `/api/work-orders/${order.id}`, {
      title: `Edited by ${role}`,
    });
    const expected =
      role === "Planner" ? 200 : role === "Requester" ? 404 : 403;
    assert.equal(edit.status, expected, `${role} edits`);
  }
  const list = await s.call(
    "Viewer",
    "GET",
    `/api/sites/${s.site.id}/work-orders`,
  );
  assert.deepEqual(
    list.body.sub_types.map((t) => t.name),
    ["Belts and drives", "Guards"],
  );
});

test("each move is made by the roles its row names, one step at a time, each with its own date", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const order = (await s.create("Planner")).body.work_order;
  await readyToSchedule(s.h.pool, s.h.admin, order.id);
  const steps: Array<[string, string, Role, Role[]]> = [
    ["plan", "approved", "Planner", ["Supervisor", "Technician", "Manager"]],
    ["schedule", "planned", "Planner", ["Supervisor", "Team lead", "Admin"]],
    ["start", "scheduled", "Technician", ["Manager", "Storekeeper", "Viewer"]],
    ["complete", "in_progress", "Team lead", ["Admin", "Storekeeper"]],
    ["close", "complete", "Supervisor", ["Planner", "Technician"]],
  ];
  for (const [kind, from, allowed, refused] of steps) {
    for (const role of refused)
      assert.equal(
        (await s.move(role, order.id, kind, from)).status,
        403,
        `${role} ${kind}`,
      );
    const res = await s.move(allowed, order.id, kind, from);
    assert.equal(
      res.status,
      200,
      `${allowed} ${kind}: ${JSON.stringify(res.body)}`,
    );
  }
  const detail = (await s.call("Viewer", "GET", `/api/work-orders/${order.id}`))
    .body;
  assert.equal(detail.work_order.status, "closed");
  assert.deepEqual(
    detail.events.map((e) => [e.kind, e.from_status, e.to_status, e.role]),
    [
      ["created", null, "approved", "Planner"],
      ["moved", "approved", "planned", "Planner"],
      ["moved", "planned", "scheduled", "Planner"],
      ["moved", "scheduled", "in_progress", "Technician"],
      ["moved", "in_progress", "complete", "Team lead"],
      ["closed", "complete", "closed", "Supervisor"],
    ],
  );
  const times = detail.events.map((e) => Date.parse(e.created_at));
  assert.deepEqual(
    times,
    [...times].sort((a, b) => a - b),
  );
  assert.equal(new Set(detail.events.map((e) => e.created_at)).size, 6);

  const fresh = (await s.create("Planner")).body.work_order;
  assert.equal(
    (await s.move("Planner", fresh.id, "schedule", "approved")).body.error,
    "work_order_move_invalid",
  );
  await s.move("Planner", fresh.id, "plan", "approved");
  assert.equal(
    (await s.move("Planner", fresh.id, "plan", "approved")).body.error,
    "work_order_status_changed",
  );
});

test("Closed is locked; a Supervisor, Manager or Admin reopens it to In progress with a reason kept in its history", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const order = (await s.create("Planner")).body.work_order;
  await s.move("Planner", order.id, "plan", "approved");
  await readyToSchedule(s.h.pool, s.h.admin, order.id);
  await s.move("Planner", order.id, "schedule", "planned");
  await s.move("Technician", order.id, "start", "scheduled");
  await s.move("Technician", order.id, "complete", "in_progress");
  await s.move("Manager", order.id, "close", "complete");

  const edit = await s.call(
    "Planner",
    "PATCH",
    `/api/work-orders/${order.id}`,
    {
      title: "Changed after closing",
    },
  );
  assert.equal(edit.body.error, "work_order_locked");
  assert.equal(
    (await s.move("Planner", order.id, "back", "closed", "Oops")).body.error,
    "work_order_locked",
  );
  const blank = await s.move("Supervisor", order.id, "reopen", "closed", " ");
  assert.equal(blank.status, 400);
  assert.deepEqual([blank.body.field, blank.body.problem], ["reason", "blank"]);
  assert.equal(
    (await s.move("Planner", order.id, "reopen", "closed", "x")).status,
    403,
  );
  const reopened = await s.move(
    "Admin",
    order.id,
    "reopen",
    "closed",
    "  Motor tripped again on restart  ",
  );
  assert.equal(reopened.status, 200);
  assert.equal(reopened.body.work_order.status, "in_progress");
  assert.deepEqual(reopened.body.events.at(-1), {
    ...reopened.body.events.at(-1),
    kind: "reopened",
    from_status: "closed",
    to_status: "in_progress",
    reason: "Motor tripped again on restart",
    role: "Admin",
  });
});

test("a Planner or Supervisor moves back one step or cancels with a reason; Cancelled is locked, kept and never reopened", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const order = (await s.create("Planner")).body.work_order;
  await s.move("Planner", order.id, "plan", "approved");
  await readyToSchedule(s.h.pool, s.h.admin, order.id);
  await s.move("Planner", order.id, "schedule", "planned");
  for (const role of ["Technician", "Manager", "Admin"] as const)
    assert.equal(
      (await s.move(role, order.id, "back", "scheduled", "Wrong day")).status,
      403,
      role,
    );
  assert.equal(
    (await s.move("Supervisor", order.id, "back", "scheduled", "")).body.field,
    "reason",
  );
  const back = await s.move(
    "Supervisor",
    order.id,
    "back",
    "scheduled",
    "Line runs Thursday",
  );
  assert.equal(back.body.work_order.status, "planned");
  assert.equal(back.body.events.at(-1)?.kind, "moved_back");
  assert.equal(back.body.events.at(-1)?.reason, "Line runs Thursday");

  const cancelled = await s.move(
    "Planner",
    order.id,
    "cancel",
    "planned",
    "Raised twice for the same fault",
  );
  assert.equal(cancelled.body.work_order.status, "cancelled");
  for (const [role, kind, reason] of [
    ["Supervisor", "reopen", "Need it after all"],
    ["Planner", "plan", undefined],
    ["Planner", "back", "x"],
  ] as const)
    assert.equal(
      (await s.move(role, order.id, kind, "cancelled", reason)).body.error,
      "work_order_locked",
      kind,
    );
  assert.equal(
    (
      await s.call("Planner", "PATCH", `/api/work-orders/${order.id}`, {
        estimated_hours: 4,
      })
    ).body.error,
    "work_order_locked",
  );
  const done = (await s.create("Planner")).body.work_order;
  await s.move("Planner", done.id, "plan", "approved");
  await readyToSchedule(s.h.pool, s.h.admin, done.id);
  await s.move("Planner", done.id, "schedule", "planned");
  await s.move("Planner", done.id, "start", "scheduled");
  await s.move("Planner", done.id, "complete", "in_progress");
  assert.equal(
    (await s.move("Planner", done.id, "cancel", "complete", "Late")).body.error,
    "work_order_move_invalid",
  );
  const list = (
    await s.call("Viewer", "GET", `/api/sites/${s.site.id}/work-orders`)
  ).body.work_orders;
  assert.ok(list.some((w) => w.id === order.id && w.status === "cancelled"));
});

test("the database refuses a skipped step, an edit on a locked one and a move with no reason, from any writer", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const order = (await s.create("Planner")).body.work_order;
  const planner = s.people.get("Planner") ?? "";
  const refused = (changes: Record<string, unknown>) =>
    withActor(s.h.appPool, planner, (tx) =>
      updateRecord(tx, "work_order", order.id, changes),
    ).then(
      () => "applied",
      (err: Error) => err.message,
    );
  assert.equal(
    await refused({ status: "scheduled" }),
    "work_order_move_invalid",
  );
  assert.equal(
    await refused({ status: "cancelled" }),
    "work_order_reason_required",
  );
  assert.equal(
    await refused({ location_id: s.hall.id }),
    "work_order_place_fixed",
  );
  await s.move("Planner", order.id, "cancel", "approved", "Duplicate");
  assert.equal(await refused({ title: "Sneaky edit" }), "work_order_locked");
});

test("the asset page lists open work and work history, its child assets included", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const open = (await s.create("Planner")).body.work_order;
  const onChild = (
    await s.create("Planner", {
      asset_id: s.fan.id,
      title: "Fan bearing noise",
    })
  ).body.work_order;
  const cancelled = (await s.create("Planner", { title: "Duplicate" })).body
    .work_order;
  await s.move("Planner", cancelled.id, "cancel", "approved", "Raised twice");
  await s.create("Planner", {
    asset_id: null,
    location_id: s.line.id,
    title: "Not on the motor",
  });
  const work = (
    await s.call("Technician", "GET", `/api/assets/${s.motor.id}/work-orders`)
  ).body;
  assert.equal(work.child_assets, 1);
  const register = `/api/sites/${s.site.id}/assets`;
  const { assets } = parseAssetsView(
    (await s.call("Technician", "GET", register)).body,
  );
  assert.equal(assets.find((a) => a.id === s.motor.id)?.open_work_count, 1);
  assert.equal(assets.find((a) => a.id === s.fan.id)?.open_work_count, 1);
  assert.equal((await s.call("Requester", "GET", register)).status, 404);
  assert.deepEqual(work.cancel_reasons, { [cancelled.id]: "Raised twice" });
  assert.deepEqual(
    work.work_orders.map((w) => w.id).sort(),
    [open.id, onChild.id, cancelled.id].sort(),
  );
  const fanWork = (
    await s.call("Technician", "GET", `/api/assets/${s.fan.id}/work-orders`)
  ).body;
  assert.deepEqual(
    fanWork.work_orders.map((w) => w.id),
    [onChild.id],
  );
  assert.equal(
    (await s.call("Requester", "GET", `/api/assets/${s.motor.id}/work-orders`))
      .status,
    404,
  );
});

test("work orders are a kind in the audit trail and show as Work on their asset's and location's Activity", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const order = (await s.create("Planner")).body.work_order;
  await s.call("Planner", "PATCH", `/api/work-orders/${order.id}`, {
    estimated_hours: 3,
  });
  await s.move("Planner", order.id, "cancel", "approved", "Parts discontinued");
  const trail = async (query: string) =>
    (await s.call("Manager", "GET", `/api/sites/${s.site.id}/audit?${query}`))
      .body.entries ?? [];

  const kind = await trail("kind=Work%20orders");
  assert.deepEqual(
    kind.map((e) => e.action),
    ["Work order cancelled", "Edited", "Work order created"],
  );
  assert.ok(kind.every((e) => e.kind === "Work orders"));
  assert.equal(kind[0]?.reason, "Parts discontinued");
  assert.deepEqual(
    kind[0]?.fields.find((f) => f.name === "Status"),
    { name: "Status", before: "To plan", after: "Cancelled" },
  );
  assert.deepEqual(
    kind[1]?.fields.find((f) => f.name === "Estimated duration"),
    { name: "Estimated duration", before: "2.5 h", after: "3 h" },
  );

  const onAsset = await trail(`table=asset&record=${s.motor.id}&activity=Work`);
  assert.equal(onAsset.length, 3);
  assert.ok(onAsset.every((e) => e.activityKind === "Work"));
  const onLocation = await trail(
    `table=location&record=${s.line.id}&activity=Work`,
  );
  assert.equal(onLocation.length, 3);
  const own = await trail(`table=work_order&record=${order.id}`);
  assert.equal(own.length, 3);
});

test("estimated cost uses the existing estimate permission and keeps zero, omission and clearing distinct", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const order = (await s.create("Planner")).body.work_order;
  assert.equal(order.estimated_cost, null);
  const path = `/api/work-orders/${order.id}`;
  const patch = (fields: unknown) => s.call("Planner", "PATCH", path, fields);
  const phone = await s.h.device(
    s.people.get("Planner") as string,
    "older-estimate",
  );
  await phone.engine.syncUntilDrained();
  phone.store.update("work_order", order.id, { estimated_hours: 7 });

  for (const role of roles.filter((role) => role !== "Planner")) {
    const expected = role === "Requester" ? 404 : 403;
    assert.equal(
      (await s.call(role, "PATCH", path, { estimated_cost: 15 })).status,
      expected,
    );
    assert.equal(
      (await s.call(role, "GET", `${path}/estimated-cost-suggestion`)).status,
      expected,
    );
  }
  for (const invalid of [-1, 1.005, 10_000_000_000, "0", true]) {
    const saved = await patch({ estimated_cost: invalid, estimated_hours: 9 });
    assert.equal(saved.status, 400);
  }
  assert.equal(
    (await s.call("Planner", "GET", path)).body.work_order.estimated_hours,
    2.5,
  );

  assert.equal(
    (await patch({ estimated_cost: 0 })).body.work_order.estimated_cost,
    0,
  );
  await phone.engine.syncUntilDrained();
  assert.equal(
    phone.store.record("work_order", order.id)?.data.estimated_cost,
    0,
  );
  const afterPhone = await s.call("Viewer", "GET", path);
  assert.equal(afterPhone.body.work_order.estimated_cost, 0);
  assert.equal(afterPhone.body.work_order.estimated_hours, 7);
  assert.equal(
    (await patch({ estimated_hours: 8 })).body.work_order.estimated_cost,
    0,
  );
  assert.equal(
    (await patch({ estimated_cost: 438.27 })).body.work_order.estimated_cost,
    438.27,
  );
  assert.equal((await patch({ estimated_cost: 438.27 })).status, 200);
  assert.equal(
    (await patch({ estimated_cost: null })).body.work_order.estimated_cost,
    null,
  );
  await phone.engine.syncUntilDrained();
  assert.equal(
    phone.store.record("work_order", order.id)?.data.estimated_cost,
    null,
  );

  const audit = await s.call(
    "Manager",
    "GET",
    `/api/sites/${s.site.id}/audit?table=work_order&record=${order.id}`,
  );
  assert.deepEqual(
    audit.body.entries?.flatMap((entry) =>
      entry.fields.filter((field) => field.name === "Estimated cost"),
    ),
    [
      { name: "Estimated cost", before: "438.27", after: null },
      { name: "Estimated cost", before: "0.00", after: "438.27" },
      { name: "Estimated cost", before: null, after: "0.00" },
    ],
  );
  assert.equal(
    (
      await s.move(
        "Planner",
        order.id,
        "cancel",
        "approved",
        "Work no longer needed",
      )
    ).status,
    200,
  );
  assert.equal((await patch({ estimated_cost: 0 })).status, 409);
});

test("the cost suggestion prices reserved stock and rounds the total once to cents", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const order = (await s.create("Planner", { planned_headcount: 5 })).body
    .work_order;
  const path = `/api/work-orders/${order.id}/estimated-cost-suggestion`;
  assert.deepEqual((await s.call("Planner", "GET", path)).body, {
    amount: null,
    reserved_parts: 0,
    unpriced_parts: 0,
  });
  await withActor(s.h.pool, s.h.admin, async (tx) => {
    const site_id = s.site.id;
    const room = await createRecord(tx, "storeroom", {
      site_id,
      name: "Tool Room",
    });
    const slot = await createRecord(tx, "storeroom_bin", {
      site_id,
      storeroom_id: room.id,
      name: "A-1",
    });
    const vendor = await createRecord(tx, "vendor", {
      site_id,
      organisation_id: s.site.organisation_id,
      name: "Example Gaskets",
    });
    async function reserve(name: string, reserved: number) {
      const part = await createRecord(tx, "part", {
        organisation_id: s.site.organisation_id,
        name,
        stock_unit: "metre",
      });
      const bin = await createRecord(tx, "part_bin", {
        site_id,
        storeroom_id: room.id,
        bin_id: slot.id,
        part_id: part.id,
      });
      await createRecord(tx, "work_order_part_reservation", {
        id: randomUUID(),
        site_id,
        work_order_id: order.id,
        part_bin_id: bin.id,
        requested: 4,
        reserved,
      });
      return part.id;
    }
    await reserve("Unpriced strip", 1);
    await reserve("Unreserved strip", 0);
    const partWithAverage = await reserve("Backing strip", 0.25);
    const preferredOnly = await reserve("Facing strip", 0.25);
    for (const [part_id, last_price] of [
      [partWithAverage, "90.00"],
      [preferredOnly, "0.03"],
    ]) {
      await createRecord(tx, "part_vendor", {
        site_id,
        part_id,
        vendor_id: vendor.id,
        pack_size: 3,
        last_price,
        is_preferred: true,
      });
    }
    await createRecord(tx, "part_site_cost", {
      site_id,
      part_id: partWithAverage,
      currency: s.site.currency,
      on_hand: "1.000",
      stock_value: "0.0100",
      average_cost: "0.0100",
      has_cost_basis: true,
    });
  });
  assert.deepEqual((await s.call("Planner", "GET", path)).body, {
    amount: 0.01,
    reserved_parts: 3,
    unpriced_parts: 1,
  });
  const detail = await s.call("Planner", "GET", `/api/work-orders/${order.id}`);
  assert.equal(detail.body.work_order.estimated_cost, null);
});

test("offline estimated cost is audited once and a later clash keeps the amount seen (#1515)", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const { id } = (await s.create("Planner")).body.work_order;
  const person = s.people.get("Planner") as string;
  const phone = await s.h.device(
    person,
    "estimate",
    undefined,
    undefined,
    () => true,
  );
  await phone.engine.syncUntilDrained();
  const queue = (estimated_cost: number | null) =>
    phone.store.update("work_order", id, { estimated_cost });
  queue(438.27);
  phone.restart();
  const [entry] = phone.store.outbox();
  assert.ok(entry?.change.made_offline);
  const first = await phone.transport.push({ changes: [entry.change] });
  assert.equal(first.receipts[0]?.outcome, "applied");
  await phone.engine.syncUntilDrained();
  assert.equal(
    phone.store.record("work_order", id)?.data.estimated_cost,
    438.27,
  );
  const audit = await s.h.pool.query(
    "SELECT created_by FROM audit_entry WHERE table_name = 'work_order' AND record_id = $1 AND after_value->>'estimated_cost' = '438.27'",
    [id],
  );
  assert.deepEqual(audit.rows, [{ created_by: person }]);
  queue(0);
  assert.equal(
    (
      await s.call("Planner", "PATCH", `/api/work-orders/${id}`, {
        estimated_cost: 12.34,
      })
    ).status,
    200,
  );
  await phone.engine.syncUntilDrained();
  const clashes = await s.h.pool.query(
    "SELECT field, base_value, server_value, client_value FROM sync_conflict WHERE route = 'conflict_inbox' AND record_id = $1",
    [id],
  );
  assert.deepEqual(clashes.rows, [
    {
      field: "estimated_cost",
      base_value: 438.27,
      server_value: 12.34,
      client_value: 0,
    },
  ]);

  for (const estimated_cost of ["12", -1, 1.001]) {
    const invalid = await phone.transport.push({
      changes: [
        {
          ...entry.change,
          change_id: randomUUID(),
          fields: { estimated_cost },
        },
      ],
    });
    const receipt = invalid.receipts[0];
    assert.ok(receipt?.outcome === "refused");
    assert.equal(receipt.reason, "invalid");
  }
  const clear = queue(null);
  await withActor(s.h.pool, s.h.admin, (tx) =>
    tx.client.query(
      "UPDATE site_member SET roles = ARRAY['Viewer'] WHERE person_id = $1 AND site_id = $2",
      [person, s.site.id],
    ),
  );
  await phone.engine.syncUntilDrained();
  assert.equal(
    phone.store.notApplied().find((r) => r.change.change_id === clear)?.reason,
    "not_allowed",
  );
  assert.equal(
    (await s.call("Viewer", "GET", `/api/work-orders/${id}`)).body.work_order
      .estimated_cost,
    12.34,
  );
});
