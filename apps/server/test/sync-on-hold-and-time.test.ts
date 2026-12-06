import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createRecord, withActor } from "@hum/db";
import {
  timeSheet,
  type WorkOrderHold,
  type WorkOrderTime,
  workOrderHoldOf,
  workOrderTimeOf,
} from "@hum/session";
import type { Change, Json, Receipt } from "@hum/sync";
import { readyToSchedule, startSyncHarness } from "./sync-harness.ts";

// On hold and each person's time from phones (#158): holds, resumes, undos
// and time entries sync like other work order changes; time is only ever
// added and never goes to the Conflict Inbox or the review queue.

async function setUp() {
  const h = await startSyncHarness();
  const dana = await h.person("Dana Reyes");
  const marco = await h.person("Marco Velez");
  const ahmed = await h.person("Ahmed Siddiqui");
  const planner = await h.person("Priya Nair");
  const site = await h.createSite("Dallas Plant 02", []);
  const wo = await withActor(h.pool, h.admin, async (tx) => {
    for (const [person, role] of [
      [dana, "Technician"],
      [marco, "Team lead"],
      [ahmed, "Technician"],
      [planner, "Planner"],
    ] as const)
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: person,
        roles: [role],
      });
    const roof = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Roof",
    });
    return roof.id;
  });
  const order = await withActor(h.pool, planner, async (tx) => {
    const made = await createRecord(tx, "work_order", {
      site_id: site.id,
      location_id: wo,
      title: "Replace inlet filter on AC-02",
      work_type: "corrective",
      status: "approved",
      urgency: "normal",
      priority: 3,
      target_from: new Date().toISOString(),
      finish_by: new Date(Date.now() + 86_400_000).toISOString(),
      lead_id: dana,
      assignee_ids: JSON.stringify([marco]),
    });
    return made.id;
  });
  await withActor(h.pool, planner, async (tx) => {
    await tx.client.query(
      "UPDATE work_order SET status = 'planned' WHERE id = $1",
      [order],
    );
  });
  await readyToSchedule(h.pool, planner, order);
  for (const status of ["scheduled", "in_progress"])
    await withActor(h.pool, dana, async (tx) => {
      await tx.client.query("UPDATE work_order SET status = $2 WHERE id = $1", [
        order,
        status,
      ]);
    });
  const identity = async (person: string) => {
    const session = await h.signIn(person);
    return {
      person_id: person,
      device_id: session.device_id,
      client: "phone" as const,
    };
  };
  const send = async (
    person: string,
    change: Partial<Change> &
      Pick<Change, "table" | "record_id" | "op" | "fields">,
  ): Promise<Receipt> => {
    const [receipt] = await h.sync.push(await identity(person), [
      {
        change_id: randomUUID(),
        site_id: site.id,
        base: {},
        made_at: new Date().toISOString(),
        ...change,
      } as Change,
    ]);
    assert.ok(receipt);
    return receipt;
  };
  const time = (
    person: string,
    fields: Record<string, Json>,
    more: Partial<Change> = {},
  ) =>
    send(person, {
      table: "work_order_time",
      record_id: randomUUID(),
      op: "create",
      fields: { work_order_id: order, person_id: person, ...fields },
      ...more,
    });
  const read = async () => {
    const holds = await h.pool.query(
      "SELECT * FROM work_order_hold WHERE work_order_id = $1 ORDER BY created_at",
      [order],
    );
    const times = await h.pool.query(
      "SELECT * FROM work_order_time WHERE work_order_id = $1",
      [order],
    );
    const status = await h.pool.query<{ status: string }>(
      "SELECT status FROM work_order WHERE id = $1",
      [order],
    );
    return {
      status: status.rows[0]?.status,
      holds: holds.rows.map(workOrderHoldOf) as WorkOrderHold[],
      time: times.rows.map(workOrderTimeOf) as WorkOrderTime[],
    };
  };
  return { h, site, order, dana, marco, ahmed, send, time, read };
}

const ago = (minutes: number) =>
  new Date(Date.now() - minutes * 60_000).toISOString();

test("a phone's hold, made with no signal, stops every timer on Hum where it began; resume and Undo sync as commands", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  assert.equal(
    (await s.time(s.dana, { kind: "start", started_at: ago(60) })).outcome,
    "applied",
  );
  assert.equal(
    (await s.time(s.marco, { kind: "start", started_at: ago(50) })).outcome,
    "applied",
  );
  // Someone else's time is refused; so is time from someone not assigned.
  const forMarco = await s.send(s.dana, {
    table: "work_order_time",
    record_id: randomUUID(),
    op: "create",
    fields: {
      work_order_id: s.order,
      person_id: s.marco,
      kind: "stop",
      ended_at: ago(1),
    },
  });
  assert.equal(forMarco.outcome, "refused");
  const ahmed = await s.time(s.ahmed, { kind: "start", started_at: ago(5) });
  assert.equal(ahmed.outcome, "refused");
  assert.equal(ahmed.detail, "work_order_not_assigned");

  const holdId = randomUUID();
  const sentAt = Date.now();
  const held = await s.send(s.dana, {
    table: "work_order",
    record_id: s.order,
    op: "command",
    fields: {
      kind: "hold",
      from: "in_progress",
      hold_id: holdId,
      reason_key: "parts",
      note: null,
    },
    made_at: ago(20),
    made_offline: true,
  });
  assert.equal(held.outcome, "applied");
  let now = await s.read();
  assert.equal(now.status, "on_hold");
  const hold = now.holds[0];
  // Never before the status it left began, never after it reached Hum.
  assert.ok(Date.parse(hold?.started_at ?? "") < sentAt);

  const stops = now.time.filter((e) => e.kind === "stop");
  assert.equal(stops.length, 2);
  assert.ok(
    stops.every((e) => e.hold_id === holdId && e.created_by === s.dana),
  );

  // Undo from a phone after its Undo time is refused; Resume brings it back.
  const resumed = await s.send(s.marco, {
    table: "work_order",
    record_id: s.order,
    op: "command",
    fields: { kind: "resume", hold_id: holdId },
  });
  assert.equal(resumed.outcome, "applied");
  now = await s.read();
  assert.equal(now.status, "in_progress");
  const sheet = timeSheet(now.time, now.holds, new Date().toISOString());
  for (const p of sheet.people)
    assert.equal(p.running, null, "resume starts no timer");

  // Marco starts his own again, then a hold and its Undo: still running.
  assert.equal(
    (await s.time(s.marco, { kind: "start", started_at: ago(0) })).outcome,
    "applied",
  );

  // A phone's Undo straight after its hold uploaded.
  const second = randomUUID();
  await s.send(s.marco, {
    table: "work_order",
    record_id: s.order,
    op: "command",
    fields: {
      kind: "hold",
      from: "in_progress",
      hold_id: second,
      reason_key: "vendor",
      note: null,
    },
  });
  const undone = await s.send(s.marco, {
    table: "work_order",
    record_id: s.order,
    op: "command",
    fields: { kind: "undo_hold", hold_id: second },
  });
  assert.equal(undone.outcome, "applied");
  now = await s.read();
  assert.equal(now.status, "in_progress");
  assert.equal(now.holds.at(-1)?.end_kind, "undone");
  const after = timeSheet(now.time, now.holds, new Date().toISOString());
  assert.notEqual(
    after.people.find((p) => p.person_id === s.marco)?.running,
    null,
  );
  const conflicts = await s.h.pool.query("SELECT 1 FROM sync_conflict");
  assert.equal(conflicts.rowCount, 0, "no Conflict Inbox, no review queue");
});

test("offline time that overlaps a hold is kept exactly as entered and reads as logged while on hold", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  await s.time(s.dana, { kind: "start", started_at: ago(90) });
  const holdId = randomUUID();
  await s.send(s.marco, {
    table: "work_order",
    record_id: s.order,
    op: "command",
    fields: {
      kind: "hold",
      from: "in_progress",
      hold_id: holdId,
      reason_key: "approval",
      note: null,
    },
  });

  // Dana's phone never saw the hold: she stopped her timer later.
  const stop = await s.time(
    s.dana,
    { kind: "stop", ended_at: new Date(Date.now() + 1000).toISOString() },
    { made_offline: true },
  );
  assert.equal(stop.outcome, "applied");
  // Marco started his timer on a phone that hadn't seen the hold, before it.
  const early = await s.time(
    s.marco,
    { kind: "start", started_at: ago(30) },
    { made_offline: true },
  );
  assert.equal(early.outcome, "applied");
  // Online, no timer starts while on hold.
  const online = await s.time(s.marco, { kind: "start", started_at: ago(0) });
  assert.equal(online.outcome, "refused");
  assert.equal(online.detail, "work_order_on_hold");
  // Time added by hand during the hold is kept.
  const manual = await s.time(
    s.marco,
    { kind: "manual", started_at: ago(-0.05), ended_at: ago(-1) },
    { made_offline: true },
  );
  assert.equal(manual.outcome, "applied");

  const now = await s.read();
  const sheet = timeSheet(
    now.time,
    now.holds,
    new Date(Date.now() + 5000).toISOString(),
  );
  const dana = sheet.people.find((p) => p.person_id === s.dana);
  assert.equal(dana?.running, null);
  assert.equal(dana?.intervals.length, 1, "kept as entered, never trimmed");
  assert.equal(dana?.intervals[0]?.while_on_hold, true);
  const marco = sheet.people.find((p) => p.person_id === s.marco);
  assert.equal(marco?.running, null, "the hold stopped his earlier start");
  assert.equal(marco?.stopped?.hold_id, holdId);
  assert.ok(marco?.intervals.some((i) => i.manual && i.while_on_hold));
  const conflicts = await s.h.pool.query("SELECT 1 FROM sync_conflict");
  assert.equal(conflicts.rowCount, 0);
});
