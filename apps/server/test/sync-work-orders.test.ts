import assert from "node:assert/strict";
import { test } from "node:test";
import { createRecord, withActor } from "@hum/db";
import { LATE_ENTRY_REOPEN_REASON, moveFrom, timeSheet } from "@hum/session";
import type { Json } from "@hum/sync";
import { REVIEW_UNDO_GRACE_MS } from "../src/sync.ts";
import { timeOf } from "../src/work-order-time.ts";
import { hasWorkOrderStarted } from "../src/work-orders.ts";
import {
  count,
  noCloseOutRequired,
  readyToSchedule,
  startSyncHarness,
} from "./sync-harness.ts";

async function setUp(pageSize?: number) {
  let skew = 0;
  const h = await startSyncHarness({ now: () => Date.now() + skew, pageSize });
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

test("on-the-spot Breakdown and Safety create and start once; the planner sees the creator, device time and unplanned work", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const phone = await s.h.device(s.tech, "on-the-spot");
  await phone.engine.syncUntilDrained();
  const fields = {
    title: "Motor rattles",
    asset_id: s.motor.id,
    location_id: s.line.id,
    work_type: "breakdown",
    urgency: "high",
  } as const;
  const start = {
    person_id: s.tech,
    machine_stopped: true,
    timer_snapshot: [],
  };
  const first = phone.store.createAndStart(s.site.id, fields, start);
  const [sent] = phone.store.outbox().map((e) => e.change);
  assert.ok(sent);
  await phone.engine.syncUntilDrained();
  assert.equal(
    (await phone.transport.push({ changes: [sent] })).receipts[0]?.replayed,
    true,
  );
  const order = phone.store.record("work_order", first)?.data;
  assert.equal(order?.status, "in_progress");
  assert.equal(order.unplanned, true);
  assert.equal(order.lead_id, s.tech);
  assert.equal(
    Date.parse(String(order.status_since)),
    Date.parse(sent.made_at),
  );
  assert.equal(order.code, "WO-0001");
  await s.web("planner", "PATCH", `/api/work-orders/${first}`, {
    lead_id: s.planner,
  });
  const second = phone.store.createAndStart(
    s.site.id,
    { ...fields, work_type: "safety" },
    {
      ...start,
      timer_snapshot: [
        {
          work_order_id: first,
          since: sent.made_at,
          stop_id: crypto.randomUUID(),
        },
      ],
    },
  );
  await phone.engine.syncUntilDrained();
  const detail = await s.web("planner", "GET", `/api/work-orders/${second}`);
  assert.equal(detail.work_order.status, "in_progress");
  assert.equal((detail.work_order as { unplanned?: boolean }).unplanned, true);
  assert.equal(
    await count(
      s.h.pool,
      "SELECT count(*) AS n FROM asset_downtime WHERE asset_id=$1",
      [s.motor.id],
    ),
    1,
  );
  assert.equal(
    await count(
      s.h.pool,
      "SELECT count(*) AS n FROM work_order_time WHERE work_order_id=$1 AND person_id=$2",
      [first, s.tech],
    ),
    2,
  );
  assert.equal(
    await count(
      s.h.pool,
      "SELECT count(*) AS n FROM work_order_time WHERE work_order_id=$1 AND person_id=$2",
      [second, s.tech],
    ),
    1,
  );
  assert.equal(await hasWorkOrderStarted(s.h.pool, first), true);
  const other = await s.h.device(s.tech, "offline-spare");
  const earlier = {
    ...sent,
    record_id: crypto.randomUUID(),
    change_id: crypto.randomUUID(),
    made_at: new Date(Date.parse(sent.made_at) - 60_000).toISOString(),
    made_offline: true,
    on_the_spot: { ...start, machine_stopped: false },
  };
  assert.equal(
    (await other.transport.push({ changes: [earlier] })).receipts[0]?.outcome,
    "applied",
  );
  assert.equal(
    await count(
      s.h.pool,
      "SELECT count(*) AS n FROM work_order_time WHERE work_order_id=$1 AND stop_reason='switched'",
      [earlier.record_id],
    ),
    1,
  );
  assert.equal(
    await count(
      s.h.pool,
      "SELECT count(*) AS n FROM work_order_time WHERE work_order_id=$1 AND kind='stop'",
      [second],
    ),
    0,
  );
  const kept = await s.h.pool.query<{ ended_at: Date }>(
    "SELECT ended_at FROM work_order_time WHERE work_order_id=$1 AND kind='stop'",
    [earlier.record_id],
  );
  assert.equal(kept.rows[0]?.ended_at.toISOString(), sent.made_at);
  assert.equal(
    await count(
      s.h.pool,
      "SELECT count(*) AS n FROM work_order_event WHERE work_order_id=$1 AND made_offline AND kind='created' AND role='Technician'",
      [earlier.record_id],
    ),
    1,
  );
  // A collision in a derived row must roll back the work order and preceding timer switches.
  const {
    rows: [existingTime],
  } = await s.h.pool.query<{ id: string }>(
    "SELECT id FROM work_order_time WHERE work_order_id=$1 AND kind='stop'",
    [first],
  );
  assert.ok(existingTime);
  const failed = {
    ...sent,
    change_id: crypto.randomUUID(),
    record_id: existingTime.id,
    made_at: new Date().toISOString(),
  };
  assert.equal(
    (await phone.transport.push({ changes: [failed] })).receipts[0]?.outcome,
    "refused",
  );
  assert.equal(
    await count(s.h.pool, "SELECT count(*) AS n FROM work_order WHERE id=$1", [
      failed.record_id,
    ]),
    0,
  );
  assert.equal(
    await count(
      s.h.pool,
      "SELECT count(*) AS n FROM work_order_time WHERE work_order_id=$1 AND kind='stop'",
      [second],
    ),
    0,
  );
  const forged = async (change: typeof sent, token = phone.transport) =>
    (
      await token.push({
        changes: [
          {
            ...change,
            record_id: crypto.randomUUID(),
            change_id: crypto.randomUUID(),
          },
        ],
      })
    ).receipts[0]?.outcome;
  const rejected: Record<string, Json>[] = [
    { lead_id: s.planner },
    { work_type: "corrective" },
    { status: "in_progress" },
    { title: null },
    { asset_id: null },
    { location_id: null },
  ];
  for (const patch of rejected) {
    assert.equal(
      await forged({ ...sent, fields: { ...fields, ...patch } }),
      "refused",
    );
  }
  const planner = await s.h.device(s.planner, "planner");
  assert.equal(
    await forged(
      { ...sent, on_the_spot: { ...start, person_id: s.planner } },
      planner.transport,
    ),
    "refused",
  );
  const ordinary = planner.store.create(
    "work_order",
    s.site.id,
    s.fields(),
  ).record_id;
  await planner.engine.syncUntilDrained();
  assert.equal(
    planner.store.record("work_order", ordinary)?.data.unplanned,
    false,
  );
  assert.equal(
    planner.store.record("work_order", ordinary)?.data.status,
    "approved",
  );
});

test("a delayed on-the-spot start inside a completed timer preserves its time and adds zero overlapping time", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const phone = await s.h.device(s.tech, "technician-phone");
  const first = crypto.randomUUID();
  const start = (id: string, made_at: string) => ({
    change_id: crypto.randomUUID(),
    record_id: id,
    site_id: s.site.id,
    table: "work_order",
    op: "create" as const,
    base: {},
    made_at,
    made_offline: true,
    fields: {
      asset_id: s.motor.id,
      location_id: s.line.id,
      title: "Air leak",
      work_type: "breakdown",
      urgency: "high",
    },
    on_the_spot: {
      person_id: s.tech,
      machine_stopped: false,
      timer_snapshot: [],
    },
  });
  const at = (minute: number) =>
    new Date(Date.UTC(2026, 0, 1, 10, minute)).toISOString();
  const firstChange = start(first, at(0));
  assert.equal(
    (await phone.transport.push({ changes: [firstChange] })).receipts[0]
      ?.outcome,
    "applied",
  );
  const completed = { ...moveFrom("in_progress", "complete") };
  assert.equal(
    (
      await phone.transport.push({
        changes: [
          {
            change_id: crypto.randomUUID(),
            record_id: first,
            site_id: s.site.id,
            table: "work_order",
            op: "command",
            fields: completed,
            base: {},
            made_at: at(20),
            made_offline: true,
          },
        ],
      })
    ).receipts[0]?.outcome,
    "applied",
  );
  const firstTimer = await timeOf(s.h.pool, first);
  const later = crypto.randomUUID();
  assert.equal(
    (await phone.transport.push({ changes: [start(later, at(10))] }))
      .receipts[0]?.outcome,
    "applied",
  );
  assert.equal(
    (await s.web("planner", "GET", `/api/work-orders/${later}`)).work_order
      .status,
    "in_progress",
  );
  assert.deepEqual(await timeOf(s.h.pool, first), firstTimer);
  const sheet = (rows: typeof firstTimer) =>
    timeSheet(rows, [], at(30)).people.find((p) => p.person_id === s.tech);
  assert.equal(sheet(firstTimer)?.total_ms, 20 * 60_000);
  const mine = sheet(await timeOf(s.h.pool, later));
  assert.equal(mine?.total_ms, 0);
  assert.equal(mine?.running, null);
  assert.equal(mine?.intervals[0]?.ended_at, at(10));
  const boundary = crypto.randomUUID();
  assert.equal(
    (await phone.transport.push({ changes: [start(boundary, at(20))] }))
      .receipts[0]?.outcome,
    "applied",
  );
  assert.equal(sheet(await timeOf(s.h.pool, boundary))?.running, at(20));
});

test("an offline restart follows its shared stop after a phone restart and a paged pull", async (t) => {
  const s = await setUp(1);
  t.after(() => s.h.close());
  const otherTech = await s.h.person("Morgan Vale");
  await withActor(s.h.pool, s.h.admin, (tx) =>
    createRecord(tx, "site_member", {
      site_id: s.site.id,
      person_id: otherTech,
      roles: ["Technician"],
    }),
  );
  const first = await s.h.device(otherTech, "first-reporter");
  const phone = await s.h.device(s.tech, "offline-reporter");
  const fields = {
    title: "Belt jam",
    asset_id: s.motor.id,
    location_id: s.line.id,
    work_type: "breakdown",
    urgency: "high",
  } as const;
  const start = {
    person_id: s.tech,
    machine_stopped: true,
    timer_snapshot: [],
  };
  const canonical = first.store.createAndStart(s.site.id, fields, {
    ...start,
    person_id: otherTech,
  });
  const alias = phone.store.createAndStart(s.site.id, fields, start);
  const at = new Date(Date.now() + 1000).toISOString();
  const restart = { kind: "downtime_restart", restarted_at: at };
  phone.store.command("asset_downtime", alias, restart, s.site.id);
  phone.restart();
  await first.engine.syncUntilDrained();
  await phone.engine.syncUntilDrained();
  assert.deepEqual(phone.store.notApplied(), []);
  assert.deepEqual(phone.store.outbox(), []);
  const row = phone.store.record("asset_downtime", canonical)?.data;
  assert.equal(row?.work_order_id, canonical);
  assert.equal(Date.parse(String(row?.restarted_at)), Date.parse(at));
  assert.equal(phone.store.record("asset_downtime", alias), undefined);
  const third = first.store.createAndStart(s.site.id, fields, {
    ...start,
    person_id: otherTech,
  });
  await first.engine.syncUntilDrained();
  phone.store.command(
    "asset_downtime",
    alias,
    { ...restart, restarted_at: new Date(Date.parse(at) + 1000).toISOString() },
    s.site.id,
  );
  await phone.engine.syncUntilDrained();
  assert.equal(
    phone.store.notApplied()[0]?.detail,
    "downtime_already_restarted",
  );
  assert.equal(
    phone.store.record("asset_downtime", third)?.data.restarted_at,
    null,
  );
});
