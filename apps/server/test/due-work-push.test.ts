import assert from "node:assert/strict";
import { test } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import type { Role } from "@hum/session";
import pg from "pg";
import { sweepDueWork } from "../src/due-work.ts";
import { notificationView } from "../src/notification-inbox.ts";
import { dispatchEvents } from "../src/notifications.ts";
import { noCloseOutRequired, startSyncHarness } from "./sync-harness.ts";

// Notifications rule 3, "My work is due today, or overdue" (#413): the lead
// gets inbox rows and one push at the start of their shift. A work order's
// due date is its scheduled day (Compass ruling); overdue is past that day
// and not done. Rules 4–6 apply: push per event, quiet hours and shifts,
// never twice. Sample: Northfield Foods, Dallas Plant 02 and Fort Worth
// Plant 01, whose clocks run on Europe/Berlin time (UTC+1 in December).

type Who = "dana" | "marco" | "lee" | "omar" | "ahmed" | "planner";

const MEMBERS: Array<[Who, string, Role[]]> = [
  ["dana", "Dana Reyes", ["Technician"]],
  ["marco", "Marco Velez", ["Technician"]],
  ["lee", "Lee Okafor", ["Technician"]],
  ["omar", "Omar Haddad", ["Technician"]],
  ["ahmed", "Ahmed Siddiqui", ["Technician"]],
  ["planner", "Priya Nair", ["Planner"]],
];

// Monday 7 December 2026, Berlin time = UTC + 1.
const berlin = (day: string, clock: string) => {
  const [h, m] = clock.split(":").map(Number) as [number, number];
  const at = new Date(`${day}T00:00:00Z`);
  at.setUTCHours(h - 1, m);
  return at;
};
const MONDAY = "2026-12-07";
const TUESDAY = "2026-12-08";

async function setUp() {
  const h = await startSyncHarness();
  const site = await h.createSite("Dallas Plant 02", [], ["Viewer"]);
  const other = await h.createSite("Fort Worth Plant 01", [], ["Viewer"]);
  await noCloseOutRequired(h.pool, site.id);
  const ids = new Map<Who, string>();
  for (const [who, name] of MEMBERS) ids.set(who, await h.person(name));
  const id = (who: Who) => ids.get(who) as string;
  const made = await withActor(h.pool, h.admin, async (tx) => {
    for (const [who, , roles] of MEMBERS)
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: id(who),
        roles,
      });
    // Dana also works at Fort Worth, where she is in no crew.
    await createRecord(tx, "site_member", {
      site_id: other.id,
      person_id: id("dana"),
      roles: ["Technician"],
    });
    const line = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Line 3",
    });
    const dock = await createRecord(tx, "location", {
      site_id: other.id,
      name: "Dock 1",
    });
    const day = await createRecord(tx, "site_shift", {
      site_id: site.id,
      name: "Day shift",
      start_time: "06:00",
      end_time: "14:00",
      rotation_kind: "weekly",
      days_of_week: [1, 2, 3, 4, 5, 6, 7],
      effective_on: "2026-01-01",
    });
    // Overlaps the day shift: Dana's second crew runs 10:00–18:00.
    const mid = await createRecord(tx, "site_shift", {
      site_id: site.id,
      name: "Mid shift",
      start_time: "10:00",
      end_time: "18:00",
      rotation_kind: "weekly",
      days_of_week: [1, 2, 3, 4, 5, 6, 7],
      effective_on: "2026-01-01",
    });
    const fortWorth = await createRecord(tx, "site_shift", {
      site_id: other.id,
      name: "Dock shift",
      start_time: "08:00",
      end_time: "16:00",
      rotation_kind: "weekly",
      days_of_week: [1, 2, 3, 4, 5, 6, 7],
      effective_on: "2026-01-01",
    });
    await createRecord(tx, "site_crew", {
      site_id: site.id,
      name: "Crew A",
      shift_id: day.id,
      member_ids: JSON.stringify([
        id("dana"),
        id("lee"),
        id("omar"),
        id("ahmed"),
      ]),
    });
    await createRecord(tx, "site_crew", {
      site_id: site.id,
      name: "Crew B",
      shift_id: mid.id,
      member_ids: JSON.stringify([id("dana")]),
    });
    return { line, dock, day, mid, fortWorth };
  });

  let codes = 0;
  const order = async (
    lead: Who,
    day: string,
    {
      at = site.id,
      shift = made.day.id,
      assignees = [] as Who[],
      status = "approved" as "approved" | "complete" | "cancelled" | "closed",
    } = {},
  ): Promise<string> =>
    withActor(h.pool, h.admin, async (tx) => {
      const wo = await createRecord(tx, "work_order", {
        site_id: at,
        location_id: at === site.id ? made.line.id : made.dock.id,
        title: `Check seal ${++codes}`,
        work_type: "corrective",
        urgency: "normal",
        priority: 3,
        target_from: new Date(),
        finish_by: new Date(),
      });
      await updateRecord(tx, "work_order", wo.id, {
        lead_id: id(lead),
        assignee_ids: JSON.stringify(assignees.map(id)),
        scheduled_day: day,
        scheduled_shift_id: shift,
      });
      if (status === "cancelled") {
        await tx.client.query("SELECT set_config('hum.reason', $1, true)", [
          "Duplicate request",
        ]);
        await updateRecord(tx, "work_order", wo.id, { status: "cancelled" });
      }
      if (status === "complete" || status === "closed") {
        for (const step of [
          "planned",
          "scheduled",
          "in_progress",
          "complete",
        ] as const)
          await updateRecord(tx, "work_order", wo.id, { status: step });
        if (status === "closed")
          await updateRecord(tx, "work_order", wo.id, { status: "closed" });
      }
      return wo.id as string;
    });

  const sweep = (at: Date, pool = h.appPool) => sweepDueWork(pool, at);
  /** Runs the dispatcher; returns who may be pushed now, by name. */
  const dispatch = async (at: Date) => {
    const candidates = await dispatchEvents(h.appPool, { now: () => at });
    const names = new Map([...ids].map(([who, pid]) => [pid, who]));
    return candidates.map((c) => names.get(c.person_id) ?? c.person_id).sort();
  };
  const rows = async (who: Who) =>
    (
      await h.pool.query<{
        id: string;
        site_id: string;
        kind: string;
        record_id: string;
        push_held_at: Date | null;
      }>(
        `SELECT id, site_id, kind, record_id, push_held_at FROM notification
         WHERE person_id = $1 ORDER BY created_at, id`,
        [id(who)],
      )
    ).rows;
  const dueEvents = async () =>
    Number(
      (
        await h.pool.query<{ n: string }>(
          "SELECT count(*) AS n FROM hum_event WHERE kind = 'work_due'",
        )
      ).rows[0]?.n,
    );
  const choose = (who: Who, body: Record<string, unknown>) =>
    withActor(h.pool, id(who), (tx) =>
      createRecord(tx, "person_notification_setting", {
        organisation_id: site.organisation_id,
        person_id: id(who),
        choices: {},
        any_hour_urgent: false,
        ...body,
      }),
    );
  return {
    h,
    site,
    other,
    made,
    id,
    order,
    sweep,
    dispatch,
    rows,
    dueEvents,
    choose,
  };
}

test("at the start of the lead's shift, work due today and overdue each get an inbox row and the lead gets one push; done work, later work and other people's work don't count", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());

  const today = await s.order("dana", MONDAY, { assignees: ["marco"] });
  const overdue = await s.order("dana", "2026-12-04");
  await s.order("dana", TUESDAY); // not due yet
  await s.order("dana", "2026-12-03", { status: "complete" });
  await s.order("dana", "2026-12-02", { status: "closed" });
  await s.order("dana", MONDAY, { status: "cancelled" });

  // Before the shift starts, nothing: Dana is off shift (rule 5).
  await s.sweep(berlin(MONDAY, "05:30"));
  assert.deepEqual(await s.dispatch(berlin(MONDAY, "05:30")), []);
  assert.equal((await s.rows("dana")).length, 0);

  // 06:00 starts the day shift.
  const start = berlin(MONDAY, "06:01");
  await s.sweep(start);
  assert.deepEqual(await s.dispatch(start), ["dana"], "one push for the lead");
  const dana = await s.rows("dana");
  assert.deepEqual(
    dana.map((r) => r.record_id).sort(),
    [today, overdue].sort(),
    "due today and overdue; done, cancelled and tomorrow's work left out",
  );
  assert.ok(dana.every((r) => r.kind === "work_due"));
  assert.equal(
    (await s.rows("marco")).length,
    0,
    "only the lead is told, not the other technicians",
  );

  // The rows say which: due today, or overdue. The pushed one, the most
  // overdue, also says how many more wait.
  const views = new Map<string, unknown>();
  for (const row of dana) {
    const view = await notificationView(s.h.pool, s.id("dana"), row.id);
    assert.ok(view && !("error" in view));
    views.set(row.record_id, view.what.params);
  }
  assert.deepEqual(views.get(overdue), { due: "overdue", more: 1 });
  assert.deepEqual(views.get(today), { due: "today" });

  // Never twice (rule 6): later sweeps in the same shift tell nobody again.
  await s.sweep(berlin(MONDAY, "06:02"));
  await s.sweep(berlin(MONDAY, "09:00"));
  assert.deepEqual(await s.dispatch(berlin(MONDAY, "09:00")), []);
  assert.equal((await s.rows("dana")).length, 2);

  // Work that falls due during the shift joins the inbox without a push.
  const late = await s.order("dana", MONDAY);
  await s.sweep(berlin(MONDAY, "09:30"));
  assert.deepEqual(await s.dispatch(berlin(MONDAY, "09:30")), []);
  assert.deepEqual(
    (await s.rows("dana")).map((r) => r.record_id).sort(),
    [today, overdue, late].sort(),
  );
});

test("one push per shift start across two crews, a restart and two servers at once; the next shift pushes again", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  await s.order("dana", MONDAY);

  await s.sweep(berlin(MONDAY, "06:00"));
  assert.deepEqual(await s.dispatch(berlin(MONDAY, "06:00")), ["dana"]);

  // Crew B's 10:00 start falls inside the stretch the day shift began, and
  // so does the rest of Crew B's shift after the day shift ends at 14:00.
  for (const clock of ["10:00", "10:01", "14:30", "17:59"]) {
    await s.sweep(berlin(MONDAY, clock));
    assert.deepEqual(await s.dispatch(berlin(MONDAY, clock)), [], clock);
  }

  // A restarted server (a new pool) and two servers sweeping at once.
  const fresh = () =>
    new pg.Pool({
      connectionString: (
        s.h.appPool as unknown as { options: { connectionString: string } }
      ).options.connectionString,
    });
  const restarted = fresh();
  const second = fresh();
  await s.sweep(berlin(MONDAY, "11:00"), restarted);
  assert.deepEqual(await s.dispatch(berlin(MONDAY, "11:00")), []);
  assert.equal(await s.dueEvents(), 1);

  // Tuesday's shift is a new start: Monday's work is now overdue.
  const tuesday = berlin(TUESDAY, "06:05");
  await Promise.all([
    s.sweep(tuesday, restarted),
    s.sweep(tuesday, second),
    s.sweep(tuesday),
  ]);
  assert.deepEqual(await s.dispatch(tuesday), ["dana"], "still one push");
  assert.equal(await s.dueEvents(), 2);
  assert.equal((await s.rows("dana")).length, 2);
  await Promise.all([restarted.end(), second.end()]);
});

test("push turned off for this event: inbox only; own quiet hours at the shift start: held in the inbox, never sent later", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  await s.choose("lee", { choices: { work_due: { push: false } } });
  await s.choose("omar", {
    quiet_from: "05:00",
    quiet_to: "07:00",
    quiet_time_zone: "Europe/Berlin",
  });
  await s.order("lee", MONDAY);
  await s.order("omar", "2026-12-01");
  await s.order("ahmed", MONDAY);

  const start = berlin(MONDAY, "06:01");
  await s.sweep(start);
  assert.deepEqual(await s.dispatch(start), ["ahmed"]);
  const lee = await s.rows("lee");
  assert.equal(lee.length, 1, "the inbox keeps it (rule 4)");
  assert.equal(lee[0]?.push_held_at, null, "not pushed at all, so not held");
  const omar = await s.rows("omar");
  assert.equal(omar.length, 1);
  assert.notEqual(omar[0]?.push_held_at, null, "held (rule 5)");

  // Omar's quiet hours end at 07:00; the held push is not sent then.
  await s.sweep(berlin(MONDAY, "07:30"));
  assert.deepEqual(await s.dispatch(berlin(MONDAY, "07:30")), []);
});

test("sites are separate; a lead in no crew there is told at the start of the shift their due work is on", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const dallas = await s.order("dana", MONDAY);
  const fortWorth = await s.order("dana", "2026-12-05", {
    at: s.other.id,
    shift: s.made.fortWorth.id,
  });

  // 06:01: Dallas's day shift (Dana's crew) has started; Fort Worth's
  // dock shift, the one her work there is on, hasn't.
  await s.sweep(berlin(MONDAY, "06:01"));
  assert.deepEqual(await s.dispatch(berlin(MONDAY, "06:01")), ["dana"]);
  let rows = await s.rows("dana");
  assert.deepEqual(
    rows.map((r) => [r.site_id, r.record_id]),
    [[s.site.id, dallas]],
  );

  await s.sweep(berlin(MONDAY, "08:01"));
  assert.deepEqual(
    await s.dispatch(berlin(MONDAY, "08:01")),
    ["dana"],
    "Fort Worth's own push",
  );
  rows = await s.rows("dana");
  assert.deepEqual(
    rows.map((r) => [r.site_id, r.record_id]),
    [
      [s.site.id, dallas],
      [s.other.id, fortWorth],
    ],
  );
  await s.sweep(berlin(MONDAY, "09:00"));
  assert.deepEqual(await s.dispatch(berlin(MONDAY, "09:00")), []);
});
