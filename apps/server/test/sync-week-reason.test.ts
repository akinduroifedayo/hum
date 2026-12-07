import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import { addDays, siteToday, weekStartOf } from "@hum/session";
import type { Change, Json, Receipt } from "@hum/sync";
import { REVIEW_UNDO_GRACE_MS } from "../src/undo-time.ts";
import { noCloseOutRequired, startSyncHarness } from "./sync-harness.ts";

// A plan move a phone queued carries its reason to the locked week's
// change record, as `PATCH /api/work-orders/:id` does online (#175).
// Sample: Dallas Plant 02, which the harness keeps on Berlin time.

type Sent = Pick<Change, "table" | "record_id" | "op" | "fields"> &
  Partial<Change>;

async function setUp() {
  let skew = 0;
  const h = await startSyncHarness({ now: () => Date.now() + skew });
  const planner = await h.person("Priya Nair");
  const dana = await h.person("Dana Reyes");
  const sam = await h.person("Sam Kim");
  const site = await h.createSite("Dallas Plant 02", []);
  await noCloseOutRequired(h.pool, site.id);
  const week = weekStartOf(siteToday(new Date(), "Europe/Berlin"));
  const { line, shift, weekdays } = await withActor(
    h.pool,
    h.admin,
    async (tx) => {
      for (const [person, role] of [
        [planner, "Planner"],
        [dana, "Technician"],
        [sam, "Supervisor"],
      ] as const)
        await createRecord(tx, "site_member", {
          site_id: site.id,
          person_id: person,
          roles: [role],
        });
      const line = await createRecord(tx, "location", {
        site_id: site.id,
        name: "Line 3",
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
      const weekdays = await createRecord(tx, "site_shift", {
        site_id: site.id,
        name: "Weekdays",
        start_time: "06:00",
        end_time: "14:00",
        rotation_kind: "weekly",
        days_of_week: [1, 2, 3, 4, 5],
        effective_on: "2000-01-01",
      });
      return { line: line.id, shift: shift.id, weekdays: weekdays.id };
    },
  );
  /** A work order as the Planner makes it, on `day` when given. */
  const order = (title: string, day: string | null, lead?: string) =>
    withActor(h.pool, planner, async (tx) => {
      const made = await createRecord(tx, "work_order", {
        site_id: site.id,
        location_id: line,
        title,
        work_type: "corrective",
        status: "approved",
        urgency: "normal",
        priority: 3,
        target_from: new Date().toISOString(),
        finish_by: new Date(Date.now() + 86_400_000).toISOString(),
        ...(lead ? { lead_id: lead } : {}),
      });
      if (day)
        await updateRecord(tx, "work_order", made.id, {
          scheduled_day: day,
          scheduled_shift_id: shift,
        });
      return made.id;
    });
  const move = async (person: string, id: string, ...statuses: string[]) => {
    for (const status of statuses)
      await withActor(h.pool, person, (tx) =>
        updateRecord(tx, "work_order", id, { status }),
      );
  };
  const lock = async () => {
    const { token } = await h.signIn(planner);
    const res = await h.app.request(
      `http://hum.test/api/sites/${site.id}/weeks/${week}/lock`,
      {
        method: "POST",
        headers: { ...h.bearer(token), "content-type": "application/json" },
        body: "{}",
      },
    );
    assert.equal(res.status, 200);
  };
  const row = async (id: string) =>
    (
      await h.pool.query<{
        version: number;
        field_versions: Record<string, number>;
        title: string;
        scheduled_day: string | null;
      }>(
        "SELECT version, field_versions, title, scheduled_day::text FROM work_order WHERE id = $1",
        [id],
      )
    ).rows[0];
  const devices = new Map<string, string>();
  /** Pushes changes made offline an hour ago, as one batch from `person`'s phone. */
  const send = async (person: string, ...changes: Sent[]) => {
    const device = devices.get(person) ?? (await h.signIn(person)).device_id;
    devices.set(person, device);
    return h.sync.push(
      { person_id: person, device_id: device, client: "phone" },
      changes.map((change) => ({
        change_id: randomUUID(),
        site_id: site.id,
        base: {},
        made_at: new Date(Date.now() - 60 * 60_000).toISOString(),
        made_offline: true,
        ...change,
      })),
    );
  };
  /** A placement update over the versions Hum holds now. */
  const placement = async (
    id: string,
    fields: Record<string, Json>,
    reason?: string,
  ): Promise<Sent> => ({
    table: "work_order",
    record_id: id,
    op: "update",
    fields,
    base: (await row(id))?.field_versions ?? {},
    ...(reason === undefined ? {} : { reason }),
  });
  const recorded = async () =>
    (
      await h.pool.query<{
        work_order_id: string;
        to_day: string | null;
        reason: string | null;
        made_offline: boolean;
      }>(
        `SELECT work_order_id, to_day::text, reason, made_offline
         FROM planner_week_change ORDER BY sync_seq`,
      )
    ).rows.map((r) => [r.work_order_id, r.to_day, r.reason, r.made_offline]);
  const pastUndo = () => {
    skew += REVIEW_UNDO_GRACE_MS + 1;
    return h.sync.finalizeDue();
  };
  return {
    h,
    planner,
    dana,
    sam,
    site,
    week,
    shift,
    weekdays,
    order,
    move,
    lock,
    row,
    send,
    placement,
    recorded,
    pastUndo,
  };
}

const outcomes = (receipts: Receipt[]) =>
  receipts.map((r) =>
    r.outcome === "refused"
      ? [r.outcome, r.reason, r.detail]
      : [r.outcome, r.replayed ?? false],
  );

test("an offline plan move into a locked week keeps its reason; the next change in the batch records none", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const pump = await s.order("Reseal pump P-12", null);
  const guard = await s.order("Refit guard on M-304", addDays(s.week, 1));
  await s.lock();

  const moveIn = await s.placement(
    pump,
    { scheduled_day: addDays(s.week, 3), scheduled_shift_id: s.shift },
    "  Breakdown on line 3  ",
  );
  const receipts = await s.send(
    s.planner,
    moveIn,
    await s.placement(guard, { scheduled_day: addDays(s.week, 4) }),
  );
  assert.deepEqual(outcomes(receipts), [
    ["applied", false],
    ["applied", false],
  ]);
  assert.deepEqual(await s.recorded(), [
    [pump, addDays(s.week, 3), "Breakdown on line 3", true],
    [guard, addDays(s.week, 4), null, true],
  ]);

  // The same change sent again gets its receipt and records nothing more.
  const again = await s.send(s.planner, {
    ...moveIn,
    change_id: receipts[0]?.change_id,
  });
  assert.deepEqual(outcomes(again), [["applied", true]]);
  assert.equal((await s.recorded()).length, 2);
});

test("a reason on anything but a work order's placement update is refused invalid and writes nothing", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const belt = await s.order("Replace drive belt", s.week);
  await s.lock();
  const before = await s.row(belt);

  const receipts = await s.send(
    s.planner,
    {
      table: "work_order",
      record_id: belt,
      op: "update",
      fields: { title: "Replace drive belt and pulley" },
      base: before?.field_versions ?? {},
      reason: "Breakdown on line 3",
    },
    {
      table: "work_order",
      record_id: belt,
      op: "command",
      fields: { kind: "plan", from: "approved" },
      reason: "Breakdown on line 3",
    },
    {
      table: "location",
      record_id: randomUUID(),
      op: "create",
      fields: { name: "Line 4" },
      reason: "Breakdown on line 3",
    },
    await s.placement(belt, { scheduled_day: addDays(s.week, 2) }, "   "),
    await s.placement(
      belt,
      { scheduled_day: addDays(s.week, 2) },
      "x".repeat(501),
    ),
  );
  assert.deepEqual(outcomes(receipts), [
    ["refused", "invalid", "reason_not_allowed"],
    ["refused", "invalid", "reason_not_allowed"],
    ["refused", "invalid", "reason_not_allowed"],
    ["refused", "invalid", "reason_blank"],
    ["refused", "invalid", "reason_too_long"],
  ]);
  assert.deepEqual(await s.row(belt), before);
  assert.deepEqual(await s.recorded(), []);
});

test("a phone's refused plan move, corrected and sent again, keeps its reason", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const pump = await s.order("Reseal pump P-12", null);
  await s.lock();
  const phone = await s.h.device(s.planner, "priya-phone");
  await phone.engine.syncUntilDrained();

  // Saturday is off for the weekday shift, so Hum refuses the move.
  const first = phone.store.update(
    "work_order",
    pump,
    { scheduled_day: addDays(s.week, 5), scheduled_shift_id: s.weekdays },
    "Breakdown on line 3",
  );
  await phone.engine.syncUntilDrained();
  assert.equal(
    phone.store.refusedChanges("work_order", pump)[0]?.detail,
    "work_order_shift_off",
  );
  assert.deepEqual(await s.recorded(), []);

  phone.store.resend(first, { scheduled_day: addDays(s.week, 2) });
  await phone.engine.syncUntilDrained();
  assert.equal(phone.store.recordSyncState("work_order", pump), "synced");
  assert.deepEqual(await s.recorded(), [
    [pump, addDays(s.week, 2), "Breakdown on line 3", false],
  ]);
});

test("plan moves that arrive after Close keep their own reason, or none, through the review queue, apart from the reopen's", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const belt = await s.order("Replace drive belt", s.week, s.dana);
  const guard = await s.order("Refit guard on M-304", s.week, s.dana);
  await s.lock();
  for (const id of [belt, guard]) {
    await s.move(s.planner, id, "planned", "scheduled");
    await s.move(s.dana, id, "in_progress", "complete");
    await s.move(s.sam, id, "closed");
  }

  const late = await s.send(
    s.planner,
    await s.placement(
      belt,
      { scheduled_day: addDays(s.week, 2) },
      "Line 3 down Tuesday",
    ),
    await s.placement(guard, { scheduled_day: addDays(s.week, 3) }),
  );
  for (const [receipt, id] of [
    [late[0], belt],
    [late[1], guard],
  ] as const) {
    assert.ok(receipt?.outcome === "late", JSON.stringify(receipt));
    const [decided] = await s.send(s.sam, {
      table: "sync_conflict",
      record_id: receipt.review_id,
      op: "command",
      fields: { kind: "accept", seen: (await s.row(id))?.version ?? -1 },
    });
    assert.equal(decided?.outcome, "applied", JSON.stringify(decided));
  }
  assert.equal(await s.pastUndo(), 2);

  assert.deepEqual(await s.recorded(), [
    [belt, addDays(s.week, 2), "Line 3 down Tuesday", true],
    [guard, addDays(s.week, 3), null, true],
  ]);
  const reopened = await s.h.pool.query<{ reason: string }>(
    "SELECT reason FROM work_order_event WHERE kind = 'reopened'",
  );
  assert.deepEqual(
    reopened.rows.map((r) => r.reason),
    ["Late offline entry", "Late offline entry"],
  );
});
