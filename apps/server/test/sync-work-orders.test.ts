import assert from "node:assert/strict";
import { test } from "node:test";
import { createRecord, withActor } from "@hum/db";
import { LATE_ENTRY_REOPEN_REASON, moveFrom } from "@hum/session";
import type { Json } from "@hum/sync";
import { REVIEW_UNDO_GRACE_MS } from "../src/sync.ts";
import {
  count,
  noCloseOutRequired,
  readyToSchedule,
  startSyncHarness,
} from "./sync-harness.ts";

async function setUp() {
  let skew = 0;
  const h = await startSyncHarness({ now: () => Date.now() + skew });
  const planner = await h.person("Priya Nair");
  const supervisor = await h.person("Sam Kim");
  const tech = await h.person("Dana Reyes");
  const site = await h.createSite("Dallas Plant 02", [], ["Viewer"]);
  // Not about close-out (#162): its work types require none.
  await noCloseOutRequired(h.pool, site.id);
  const made = await withActor(h.pool, h.admin, async (tx) => {
    const member = (person: string, roles: string[]) =>
      createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: person,
        roles,
      });
    await member(planner, ["Planner"]);
    await member(supervisor, ["Supervisor"]);
    await member(tech, ["Technician"]);
    const line = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Line 3",
    });
    const motor = await createRecord(tx, "asset", {
      site_id: site.id,
      name: "Drive Motor M-304",
      location_id: line.id,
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
    const shift = await createRecord(tx, "site_shift", {
      site_id: site.id,
      name: "Every day",
      start_time: "06:00",
      end_time: "14:00",
      rotation_kind: "weekly",
      days_of_week: [1, 2, 3, 4, 5, 6, 7],
      effective_on: "2000-01-01",
    });
    return { line, motor, belts, shift };
  });
  const tokens = {
    planner: (await h.signIn(planner)).token,
    supervisor: (await h.signIn(supervisor)).token,
  };
  const web = async (
    who: keyof typeof tokens,
    method: string,
    path: string,
    body?: unknown,
  ) => {
    const res = await h.app.request(`http://hum.test${path}`, {
      method,
      headers: {
        ...h.bearer(tokens[who]),
        "content-type": "application/json",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return (await res.json()) as {
      work_order: { status: string; title: string; version: number };
      error?: string;
    };
  };
  const fields = (over: Record<string, Json> = {}): Record<string, Json> => ({
    asset_id: made.motor.id,
    location_id: made.line.id,
    status: "approved",
    title: "Replace drive belt",
    work_type: "corrective",
    sub_type_id: made.belts.id,
    description: null,
    estimated_hours: 2.5,
    urgency: "normal",
    ...over,
  });
  const pastUndo = () => {
    skew += REVIEW_UNDO_GRACE_MS + 1;
    return h.sync.finalizeDue();
  };
  return {
    h,
    site,
    planner,
    supervisor,
    tech,
    ...made,
    web,
    fields,
    pastUndo,
  };
}

test("a phone makes a work order and moves it with no signal; each uploads once, gets its code and keeps its device time", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const phone = await s.h.device(s.planner, "planner-phone");
  await phone.engine.syncUntilDrained();
  assert.deepEqual(
    phone.store.records("work_sub_type").map((r) => r.data.name),
    ["Belts and drives"],
  );

  const { record_id: id } = phone.store.create(
    "work_order",
    s.site.id,
    s.fields(),
  );
  phone.store.command("work_order", id, moveFrom("approved", "plan"));
  // Scheduled needs a day and shift (WO rule 7), picked on the phone first.
  phone.store.update("work_order", id, {
    scheduled_day: new Date().toISOString().slice(0, 10),
    scheduled_shift_id: s.shift.id,
  });
  phone.store.command("work_order", id, moveFrom("planned", "schedule"));
  assert.equal(
    phone.store.recordSyncState("work_order", id),
    "saved_on_device",
  );
  const sent = phone.store.outbox().map((e) => e.change);
  phone.restart();
  await phone.engine.syncUntilDrained();
  const { receipts: replay } = await phone.transport.push({ changes: sent });
  assert.ok(replay.length > 0 && replay.every((r) => r.replayed));

  const order = phone.store.record("work_order", id);
  assert.equal(order?.data.code, "WO-0001");
  assert.equal(order?.data.status, "scheduled");
  const events = phone.store
    .records("work_order_event")
    .filter((e) => e.data.work_order_id === id)
    .map((e) => [e.data.kind, e.data.to_status, e.data.made_offline]);
  assert.deepEqual(
    events.sort(),
    [
      ["created", "approved", false],
      ["moved", "planned", false],
      ["moved", "scheduled", false],
    ].sort(),
  );
  assert.equal(
    await count(
      s.h.pool,
      "SELECT count(*) AS n FROM work_order_event WHERE work_order_id = $1",
      [id],
    ),
    3,
  );
});

test("only a Planner makes one through sync, its status changes only by a command, and its place is fixed", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const techPhone = await s.h.device(s.tech, "tech-phone");
  await techPhone.engine.syncUntilDrained();
  const made = techPhone.store.create("work_order", s.site.id, s.fields());
  await techPhone.engine.syncUntilDrained();
  assert.deepEqual(
    techPhone.store.notApplied().map((r) => [r.change.change_id, r.reason]),
    [[made.change_id, "not_allowed"]],
  );

  const phone = await s.h.device(s.planner, "planner-phone");
  const { record_id: id } = phone.store.create(
    "work_order",
    s.site.id,
    s.fields(),
  );
  await phone.engine.syncUntilDrained();
  const {
    receipts: [status],
  } = await phone.transport.push({
    changes: [
      {
        change_id: "status-by-update",
        table: "work_order",
        record_id: id,
        site_id: s.site.id,
        op: "update",
        fields: { status: "closed" },
        base: {},
        made_at: new Date().toISOString(),
        made_offline: false,
      },
    ],
  });
  assert.deepEqual(
    status?.outcome === "refused" ? [status.reason, status.detail] : [],
    ["field_not_writable", "status"],
  );
});

test("a clash on the same field goes to the Conflict Inbox, and a status move refused on a cancelled work order shows Needs review", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const phone = await s.h.device(s.planner, "planner-phone");
  const { record_id: id } = phone.store.create(
    "work_order",
    s.site.id,
    s.fields(),
  );
  await phone.engine.syncUntilDrained();

  phone.store.update("work_order", id, { title: "Replace belt and pulley" });
  await s.web("planner", "PATCH", `/api/work-orders/${id}`, {
    title: "Replace belt, check alignment",
  });
  await phone.engine.syncUntilDrained();
  const clashes = phone.store
    .records("sync_conflict")
    .filter(
      (c) => c.data.record_id === id && c.data.route === "conflict_inbox",
    );
  assert.deepEqual(
    clashes.map((c) => [c.data.field, c.data.status]),
    [["title", "open"]],
  );
  assert.equal(phone.store.recordSyncState("work_order", id), "needs_review");

  phone.store.command("work_order", id, moveFrom("approved", "plan"));
  const cancelled = await s.web(
    "supervisor",
    "POST",
    `/api/work-orders/${id}/cancel`,
    { from: "approved", reason: "Raised twice" },
  );
  assert.equal(cancelled.work_order.status, "cancelled");
  await phone.engine.syncUntilDrained();
  const refused = phone.store
    .notApplied()
    .find((r) => r.change.op === "command");
  assert.deepEqual(
    [refused?.reason, refused?.detail],
    ["invalid", "work_order_locked"],
  );
  assert.equal(phone.store.record("work_order", id)?.data.status, "cancelled");
});

test("an edit that arrives after Close goes to the review queue; accepting reopens the work order with the reason and applies it as its author", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const phone = await s.h.device(s.planner, "planner-phone");
  const { record_id: id } = phone.store.create(
    "work_order",
    s.site.id,
    s.fields(),
  );
  await phone.engine.syncUntilDrained();
  await readyToSchedule(s.h.pool, s.h.admin, id);
  for (const [kind, from] of [
    ["plan", "approved"],
    ["schedule", "planned"],
    ["start", "scheduled"],
    ["complete", "in_progress"],
  ] as const)
    await s.web("planner", "POST", `/api/work-orders/${id}/${kind}`, { from });

  phone.store.update("work_order", id, { estimated_hours: 4 });
  await s.web("supervisor", "POST", `/api/work-orders/${id}/close`, {
    from: "complete",
  });
  await phone.engine.syncUntilDrained();
  const late = phone.store
    .records("sync_conflict")
    .find((c) => c.data.record_id === id && c.data.route === "review_queue");
  assert.ok(late, "a late entry, not a clash and not applied");
  assert.equal(late.data.late_reason, "closed");

  const reviewer = await s.h.device(s.supervisor, "supervisor-phone");
  await reviewer.engine.syncUntilDrained();
  const seen = reviewer.store.record("work_order", id)?.version ?? 0;
  reviewer.store.command("sync_conflict", late.id, {
    kind: "accept",
    seen,
  });
  await reviewer.engine.syncUntilDrained();
  assert.equal(await s.pastUndo(), 1);
  const after = await s.h.pool.query<{
    status: string;
    estimated_hours: string;
  }>("SELECT status, estimated_hours FROM work_order WHERE id = $1", [id]);
  assert.deepEqual(after.rows[0], {
    status: "in_progress",
    estimated_hours: "4.00",
  });
  const reopen = await s.h.pool.query<{
    kind: string;
    reason: string;
    reason_message_key: string;
    role: string;
    legacy_proven: boolean;
  }>(
    `SELECT kind, reason, reason_message_key, role, hum_legacy_late_reopen(e) AS legacy_proven FROM work_order_event e
     WHERE work_order_id = $1 ORDER BY created_at DESC LIMIT 1`,
    [id],
  );
  assert.deepEqual(reopen.rows[0], {
    kind: "reopened",
    reason: LATE_ENTRY_REOPEN_REASON,
    reason_message_key: "session.review.LATE_ENTRY_REOPEN_REASON",
    legacy_proven: true,
    role: "Supervisor",
  });
});

test("an edit that arrives after Cancel is attached as a note when accepted; the status and fields never change", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const phone = await s.h.device(s.planner, "planner-phone");
  const { record_id: id } = phone.store.create(
    "work_order",
    s.site.id,
    s.fields(),
  );
  await phone.engine.syncUntilDrained();
  phone.store.update("work_order", id, { title: "Late title" });
  await s.web("supervisor", "POST", `/api/work-orders/${id}/cancel`, {
    from: "approved",
    reason: "Not needed",
  });
  await phone.engine.syncUntilDrained();
  const late = phone.store
    .records("sync_conflict")
    .find((c) => c.data.route === "review_queue");
  assert.equal(late?.data.late_reason, "cancelled");

  const reviewer = await s.h.device(s.supervisor, "supervisor-phone");
  await reviewer.engine.syncUntilDrained();
  reviewer.store.command("sync_conflict", late?.id ?? "", {
    kind: "accept",
    seen: reviewer.store.record("work_order", id)?.version ?? 0,
  });
  await reviewer.engine.syncUntilDrained();
  await s.pastUndo();
  const row = await s.h.pool.query<{ status: string; title: string }>(
    "SELECT status, title FROM work_order WHERE id = $1",
    [id],
  );
  assert.deepEqual(row.rows[0], {
    status: "cancelled",
    title: "Replace drive belt",
  });
  const resolution = await s.h.pool.query<{ resolution: string }>(
    "SELECT resolution FROM sync_conflict WHERE id = $1",
    [late?.id],
  );
  assert.equal(resolution.rows[0]?.resolution, "noted");
});
