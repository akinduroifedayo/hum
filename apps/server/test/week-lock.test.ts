import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  addDays,
  type NumberedBaseline,
  type Role,
  siteToday,
  siteWeekBounds,
  type WeekBaseline,
  type WeekLockEvent,
  type WeekReport,
  type WeekScheduleChange,
  weekStartOf,
} from "@hum/session";
import type { Change, Json, Receipt } from "@hum/sync";
import { count, noCloseOutRequired, startSyncHarness } from "./sync-harness.ts";

// Locked weeks (#175; WO rules 17 and 18). Sample: Dallas Plant 02, which
// the harness keeps on Berlin time.

type Answer = {
  error?: string;
  week: {
    id: string;
    locked: boolean;
    baseline_id: string;
    unlock_reason: string | null;
    version: number;
  } | null;
  baseline: WeekBaseline | null;
  changes: WeekScheduleChange[];
  report: WeekReport | null;
  baselines: NumberedBaseline[];
  events: WeekLockEvent[];
  break_in_work_order_ids?: string[];
  entries?: Array<{
    action: string;
    kind: string;
    fields: Array<{ name: string; after: string | null }>;
  }>;
};

const ROLES = [
  "Planner",
  "Supervisor",
  "Technician",
  "Viewer",
  "Manager",
] as const;
const NAMES: Record<(typeof ROLES)[number], string> = {
  Planner: "Priya Nair",
  Supervisor: "Sam Kim",
  Technician: "Dana Reyes",
  Viewer: "Vic Viewer",
  Manager: "Mia Manager",
};

async function setUp() {
  const h = await startSyncHarness();
  const people = new Map<Role, string>();
  for (const role of ROLES) people.set(role, await h.person(NAMES[role]));
  const planner = people.get("Planner") as string;
  const dana = people.get("Technician") as string;
  const site = await h.createSite("Dallas Plant 02", []);
  const other = await h.createSite("Memphis Plant 01", []);
  await noCloseOutRequired(h.pool, site.id);
  const week = weekStartOf(siteToday(new Date(), "Europe/Berlin"));
  const { line, shift } = await withActor(h.pool, h.admin, async (tx) => {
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
    const shift = await createRecord(tx, "site_shift", {
      site_id: site.id,
      name: "Every day",
      start_time: "06:00",
      end_time: "14:00",
      rotation_kind: "weekly",
      days_of_week: [1, 2, 3, 4, 5, 6, 7],
      effective_on: "2000-01-01",
    });
    return { line: line.id, shift: shift.id };
  });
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
  /** Moves a work order along as `person`. */
  const move = async (person: string, id: string, ...statuses: string[]) => {
    for (const status of statuses)
      await withActor(h.pool, person, (tx) =>
        updateRecord(tx, "work_order", id, { status }),
      );
  };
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
  const weekPath = (start = week, siteId = site.id) =>
    `/api/sites/${siteId}/weeks/${start}`;
  return {
    h,
    planner,
    dana,
    site,
    other,
    week,
    shift,
    order,
    move,
    call,
    weekPath,
  };
}

test("only the Planner locks or unlocks a week; every reader sees it, and a week starts on a Monday", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());

  for (const role of [
    "Supervisor",
    "Manager",
    "Technician",
    "Viewer",
  ] as const) {
    const lock = await s.call(role, "POST", `${s.weekPath()}/lock`, {});
    assert.deepEqual([lock.status, lock.body.error], [403, "role_refused"]);
    const unlock = await s.call(role, "POST", `${s.weekPath()}/unlock`, {
      reason: "Shutdown moved",
    });
    assert.deepEqual([unlock.status, unlock.body.error], [403, "role_refused"]);
  }
  const unlocked = await s.call("Viewer", "GET", s.weekPath());
  assert.equal(unlocked.status, 200);
  assert.deepEqual(unlocked.body, {
    week: null,
    baseline: null,
    changes: [],
    report: null,
    baselines: [],
    events: [],
  });

  for (const start of [addDays(s.week, 1), "2026-02-30", "next-week"]) {
    const bad = await s.call("Planner", "GET", s.weekPath(start));
    assert.deepEqual([bad.status, bad.body.error], [400, "bad_request"], start);
  }
  const elsewhere = await s.call(
    "Planner",
    "POST",
    `${s.weekPath(s.week, s.other.id)}/lock`,
    {},
  );
  assert.deepEqual(
    [elsewhere.status, elsewhere.body.error],
    [404, "not_found"],
  );
  assert.equal(
    await count(s.h.pool, "SELECT count(*) AS n FROM planner_week"),
    0,
  );
});

test("a Planner locks a week; Hum reports compliance and Break-in work against its baseline, records later changes, and an unlock keeps the baseline", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const belt = await s.order("Replace drive belt", s.week, s.dana);
  const guard = await s.order("Refit guard on M-304", addDays(s.week, 2));
  const pump = await s.order("Reseal pump P-12", null);

  const locked = await s.call("Planner", "POST", `${s.weekPath()}/lock`, {});
  assert.equal(locked.status, 200);
  assert.equal(locked.body.week?.locked, true);
  assert.deepEqual(
    locked.body.baseline?.entries.map((e) => [e.work_order_id, e.day]),
    [
      [belt, s.week],
      [guard, addDays(s.week, 2)],
    ],
  );
  assert.deepEqual(locked.body.report, {
    baselineCount: 2,
    completedCount: 0,
    compliance: 0,
    complianceText: "0 of 2 · 0%",
    breakIn: [],
    breakInCount: 0,
    breakInWorkedCount: 0,
    breakInWorkedMs: 0,
  });

  const again = await s.call("Planner", "POST", `${s.weekPath()}/lock`, {});
  assert.equal(again.status, 200);
  assert.deepEqual(again.body.week, locked.body.week);
  assert.equal(
    await count(s.h.pool, "SELECT count(*) AS n FROM planner_week_baseline"),
    1,
  );

  const moved = await s.call("Planner", "PATCH", `/api/work-orders/${pump}`, {
    scheduled_day: addDays(s.week, 3),
    scheduled_shift_id: s.shift,
    reason: "Breakdown on line 3",
  });
  assert.equal(moved.status, 200);
  await s.move(s.planner, belt, "planned", "scheduled");
  await s.move(s.dana, belt, "in_progress", "complete");

  const read = await s.call("Viewer", "GET", s.weekPath());
  assert.equal(read.status, 200);
  assert.deepEqual(
    read.body.changes.map((c) => [
      c.work_order_id,
      c.from_day,
      c.to_day,
      c.reason,
      c.actor_name,
    ]),
    [[pump, null, addDays(s.week, 3), "Breakdown on line 3", "Priya Nair"]],
  );
  assert.equal(read.body.report?.complianceText, "1 of 2 · 50%");
  assert.deepEqual(read.body.report?.breakIn, [
    { work_order_id: pump, why: "added" },
  ]);
  assert.equal(read.body.report?.breakInWorkedCount, 0);
  assert.equal(read.body.report?.breakInWorkedMs, 0);

  const blank = await s.call("Planner", "POST", `${s.weekPath()}/unlock`, {
    reason: "   ",
  });
  assert.deepEqual([blank.status, blank.body.error], [400, "reason_required"]);
  const none = await s.call("Planner", "POST", `${s.weekPath()}/unlock`, {});
  assert.deepEqual([none.status, none.body.error], [400, "reason_required"]);
  const unlocked = await s.call("Planner", "POST", `${s.weekPath()}/unlock`, {
    reason: "Shutdown moved to next week",
  });
  assert.equal(unlocked.status, 200);
  assert.equal(unlocked.body.week?.locked, false);
  assert.equal(
    unlocked.body.week?.unlock_reason,
    "Shutdown moved to next week",
  );
  assert.equal(unlocked.body.week?.baseline_id, locked.body.week?.baseline_id);
  assert.equal(unlocked.body.report?.complianceText, "1 of 2 · 50%");
  const repeat = await s.call("Planner", "POST", `${s.weekPath()}/unlock`, {
    reason: "Again",
  });
  assert.deepEqual(repeat.body.week, unlocked.body.week);

  await s.call("Planner", "PATCH", `/api/work-orders/${guard}`, {
    scheduled_day: addDays(s.week, 4),
    reason: "Not recorded while unlocked",
  });
  assert.equal(
    (await s.call("Viewer", "GET", s.weekPath())).body.changes.length,
    1,
  );

  const trail = await s.call(
    "Manager",
    "GET",
    `/api/sites/${s.site.id}/audit?${new URLSearchParams({ kind: "Work orders" })}`,
  );
  assert.equal(trail.status, 200);
  const weekEntries = (trail.body.entries ?? []).filter((e) =>
    e.action.startsWith("Week "),
  );
  assert.deepEqual(
    weekEntries.map((e) => [
      e.action,
      e.fields.find((f) => f.name === "Why it was unlocked")?.after ?? null,
    ]),
    [
      ["Week unlocked", "Shutdown moved to next week"],
      ["Week locked", null],
    ],
  );
});

test("the week API counts confirmed Break-in time across local boundaries, excluding baseline work", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const week = addDays(s.week, -14);
  const path = s.weekPath(week);
  const { start, end } = siteWeekBounds(week, "Europe/Berlin");
  const at = (boundary: string, minutes: number) =>
    new Date(Date.parse(boundary) + minutes * 60_000).toISOString();
  const planned = await s.order("Inspect drive belt", week, s.dana);
  const repair = await s.order("Replace guard", null, s.dana);
  const timer = await s.order("Reseal pump P-12", null, s.dana);
  const crossing = await s.order("Clean inlet valve", null, s.dana);

  const locked = await s.call("Planner", "POST", `${path}/lock`, {});
  assert.equal(locked.status, 200);
  for (const workOrder of [planned, repair]) {
    const entry = await s.call(
      "Technician",
      "POST",
      `/api/work-orders/${workOrder}/time`,
      {
        kind: "manual",
        started_at: at(start, -20),
        ended_at: at(start, 30),
      },
    );
    assert.equal(entry.status, 201);
  }

  await withActor(s.h.pool, s.dana, async (tx) => {
    for (const [workOrder, boundary, before, after] of [
      [timer, end, -40, 20],
      [crossing, start, -20, 10],
    ] as const) {
      const base = {
        site_id: s.site.id,
        work_order_id: workOrder,
        person_id: s.dana,
      };
      await createRecord(tx, "work_order_time", {
        ...base,
        kind: "start",
        started_at: at(boundary, before),
      });
      await createRecord(tx, "work_order_time", {
        ...base,
        kind: "stop",
        ended_at: at(boundary, after),
        stop_reason: "stopped_by_me",
      });
    }
  });

  const read = await s.call("Viewer", "GET", path);
  assert.equal(read.status, 200);
  assert.deepEqual(
    new Map(
      read.body.report?.breakIn.map((row) => [row.work_order_id, row.why]),
    ),
    new Map([
      [repair, "worked"],
      [timer, "worked"],
      [crossing, "worked"],
    ]),
  );
  assert.equal(read.body.report?.breakInWorkedCount, 3);
  assert.equal(read.body.report?.breakInWorkedMs, 80 * 60_000);
});

test("the Work Orders list optionally projects marks across all currently locked weeks at its site", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const firstWeek = addDays(s.week, -14);
  const firstPath = s.weekPath(firstWeek);
  const secondPath = s.weekPath();
  const workOrders = `/api/sites/${s.site.id}/work-orders`;
  const { start } = siteWeekBounds(firstWeek, "Europe/Berlin");
  await s.order("Baseline work", firstWeek);
  const manualOnly = await s.order("Check pump coupling", null, s.dana);

  for (const path of [firstPath, secondPath]) {
    assert.equal(
      (await s.call("Planner", "POST", `${path}/lock`, {})).status,
      200,
    );
  }

  const addManualTime = async (workOrder: string, begins: string) => {
    const end = new Date(Date.parse(begins) + 60 * 60_000).toISOString();
    const recorded = await s.call(
      "Technician",
      "POST",
      `/api/work-orders/${workOrder}/time`,
      { kind: "manual", started_at: begins, ended_at: end },
    );
    assert.equal(recorded.status, 201);
  };
  await addManualTime(manualOnly, start);
  const betweenLocks = await s.order("Repair oil line", null, s.dana);
  await addManualTime(betweenLocks, `${addDays(firstWeek, 9)}T12:00:00Z`);
  const addition = await s.order("Align conveyor idler", s.week);

  const baselineRead = await s.call("Viewer", "GET", workOrders);
  assert.equal(baselineRead.status, 200);
  assert.equal("break_in_work_order_ids" in baselineRead.body, false);
  const flagged = await s.call("Viewer", "GET", `${workOrders}?break_in=1`);
  assert.equal(flagged.status, 200);
  assert.deepEqual(
    new Set(flagged.body.break_in_work_order_ids),
    new Set([manualOnly, addition]),
  );
  const denied = await s.call(
    "Viewer",
    "GET",
    `/api/sites/${s.other.id}/work-orders?break_in=1`,
  );
  assert.equal(denied.status, 404);

  const unlocked = await s.call("Planner", "POST", `${firstPath}/unlock`, {
    reason: "Shift changed",
  });
  assert.equal(unlocked.status, 200);
  const remaining = await s.call("Viewer", "GET", `${workOrders}?break_in=1`);
  assert.deepEqual(remaining.body.break_in_work_order_ids, [addition]);
});

test("a relock keeps every baseline, numbered with its own report, and every lock and unlock with its reason, and a phone pulls them", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const belt = await s.order("Replace drive belt", s.week, s.dana);
  const first = await s.call("Planner", "POST", `${s.weekPath()}/lock`, {});
  assert.equal(first.status, 200);
  await s.move(s.planner, belt, "planned", "scheduled");
  await s.move(s.dana, belt, "in_progress", "complete");
  const unlocked = await s.call("Planner", "POST", `${s.weekPath()}/unlock`, {
    reason: "Shutdown moved to next week",
  });
  assert.equal(unlocked.status, 200);
  const guard = await s.order("Refit guard on M-304", addDays(s.week, 2));
  const second = await s.call("Planner", "POST", `${s.weekPath()}/lock`, {});
  assert.equal(second.status, 200);
  const firstId = first.body.week?.baseline_id;
  const secondId = second.body.week?.baseline_id;
  assert.notEqual(firstId, secondId);

  const read = await s.call("Viewer", "GET", s.weekPath());
  assert.equal(read.status, 200);
  assert.deepEqual(
    read.body.baselines.map((b) => [
      b.number,
      b.baseline.id,
      b.baseline.entries.map((e) => e.work_order_id),
      b.report.complianceText,
    ]),
    [
      [2, secondId, [belt, guard], "1 of 2 · 50%"],
      [1, firstId, [belt], "1 of 1 · 100%"],
    ],
  );
  assert.deepEqual(read.body.baseline, read.body.baselines[0]?.baseline);
  assert.deepEqual(read.body.report, read.body.baselines[0]?.report);
  assert.deepEqual(
    read.body.events.map((e) => [
      e.kind,
      e.baseline_id,
      e.reason,
      e.actor_name,
    ]),
    [
      ["locked", secondId, null, "Priya Nair"],
      ["unlocked", firstId, "Shutdown moved to next week", "Priya Nair"],
      ["locked", firstId, null, "Priya Nair"],
    ],
  );

  const phone = await s.h.device(s.dana, "dana-phone");
  await phone.engine.syncUntilDrained();
  assert.deepEqual(
    phone.store
      .records("planner_week_event")
      .map((r) => r.data)
      .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
      .map((e) => [e.kind, e.baseline_id, e.reason]),
    [
      ["locked", firstId, null],
      ["unlocked", firstId, "Shutdown moved to next week"],
      ["locked", secondId, null],
    ],
  );
});

test("a locked week never makes an offline entry late: time and close-out made before the lock arrive normally (WO rule 18)", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const belt = await s.order("Replace drive belt", s.week, s.dana);
  await s.move(s.planner, belt, "planned", "scheduled");
  await s.move(s.dana, belt, "in_progress");
  const madeAt = new Date(Date.now() - 60 * 60_000).toISOString();

  assert.equal(
    (await s.call("Planner", "POST", `${s.weekPath()}/lock`, {})).status,
    200,
  );

  const session = await s.h.signIn(s.dana);
  const send = async (
    change: Pick<Change, "table" | "record_id" | "op" | "fields">,
  ): Promise<Receipt> => {
    const [receipt] = await s.h.sync.push(
      { person_id: s.dana, device_id: session.device_id, client: "phone" },
      [
        {
          change_id: randomUUID(),
          site_id: s.site.id,
          base: {},
          made_at: madeAt,
          made_offline: true,
          ...change,
        } as Change,
      ],
    );
    assert.ok(receipt);
    return receipt;
  };
  const time = await send({
    table: "work_order_time",
    record_id: randomUUID(),
    op: "create",
    fields: {
      work_order_id: belt,
      person_id: s.dana,
      kind: "start",
      started_at: madeAt,
    } as Record<string, Json>,
  });
  assert.equal(time.outcome, "applied");
  const closeOut = await send({
    table: "work_order_closeout",
    record_id: belt,
    op: "create",
    fields: { note: "Belt replaced, tension checked" },
  });
  assert.equal(closeOut.outcome, "applied");
  assert.equal(
    await count(
      s.h.pool,
      "SELECT count(*) AS n FROM sync_conflict WHERE route = 'review_queue'",
    ),
    0,
  );
});
