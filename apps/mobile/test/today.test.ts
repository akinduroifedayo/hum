import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it, mock } from "node:test";
import { type Role, siteToday } from "@hum/session";
import type { Json, SyncedRow } from "@hum/sync";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import { downtimeByAsset } from "../src/assets/downtime.ts";
import {
  logTime,
  moveWorkOrder,
  putOnHold,
  timeSheetOf,
  workOrdersOf,
} from "../src/work-orders/store.ts";
import {
  createAndStartFromToday,
  startFromToday,
  stopFromToday,
  type TodayInput,
  type TodayRow,
  todayOf,
} from "../src/work-orders/today.ts";

// The technician's list for today on the phone, with no signal (#161,
// stories 10 and 12). Every phone here has no transport: what it shows and
// queues comes from the device store alone. Sample: Dallas Plant 02, Dana
// Reyes leading, on Crew A with Marco Vélez.

const SITE = "5a1e0000-0000-4000-8000-000000000001";
const LINE = "5a1e0000-0000-4000-8000-000000000002";
const CREW_A = "c4e00000-0000-4000-8000-00000000000a";
const DANA = "da0a0000-0000-4000-8000-000000000001";
const MARCO = "aa0c0000-0000-4000-8000-000000000002";
const TZ = "America/Chicago";

const GRIPPER = "0d000000-0000-4000-8000-000000001048";
const SEAL_JAW = "0d000000-0000-4000-8000-000000001052";
const BEARING = "0d000000-0000-4000-8000-000000001042";
const FILTER = "0d000000-0000-4000-8000-000000001039";
const MARCOS = "0d000000-0000-4000-8000-000000001060";
const TOMORROW = "0d000000-0000-4000-8000-000000001061";
const MONDAY = "0d000000-0000-4000-8000-000000001062";
const NIGHT_WO = "0d000000-0000-4000-8000-000000001063";
const CLOSED_TODAY = "0d000000-0000-4000-8000-000000001064";
const CLOSED_YESTERDAY = "0d000000-0000-4000-8000-000000001065";
const NIGHT = "5f000000-0000-4000-8000-0000000000e1";
let events = 0;

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

// A fixed clock at midday on the site (#483). On the real clock, tests that
// look an hour ahead failed between 23:00 and midnight Chicago time, when that
// hour fell on the next site day.
const FIXED_NOW = new Date("2026-12-03T18:00:00.000Z");
mock.timers.enable({ apis: ["Date"], now: FIXED_NOW });
after(() => mock.timers.reset());

const now = new Date();
const TODAY = siteToday(now, TZ);
const ago = (minutes: number) =>
  new Date(now.getTime() - minutes * 60_000).toISOString();

const row = (
  table: string,
  data: { id: string } & Record<string, Json>,
): SyncedRow => ({
  table,
  row: { version: 1, field_versions: {}, deleted_at: null, ...data },
});

function order(
  id: string,
  code: string,
  over: Record<string, Json> = {},
): SyncedRow {
  return row("work_order", {
    id,
    site_id: SITE,
    code,
    asset_id: null,
    location_id: LINE,
    title: `Work ${code}`,
    work_type: "corrective",
    sub_type_id: null,
    description: null,
    estimated_hours: 1,
    status: "scheduled",
    status_since: ago(600),
    urgency: "normal",
    priority: 3,
    priority_overridden: false,
    target_from: ago(600),
    finish_by: "2027-01-10T14:00:00.000Z",
    created_by: MARCO,
    created_at: ago(600),
    lead_id: DANA,
    assignee_ids: [],
    crew_id: null,
    scheduled_day: TODAY,
    scheduled_shift_id: null,
    scheduled_start_time: null,
    ...over,
  });
}

/** A status history row as Hum sends it. */
function event(
  workOrderId: string,
  to: string,
  by: string,
  at: string,
): SyncedRow {
  events += 1;
  return row("work_order_event", {
    id: `e0000000-0000-4000-8000-${String(events).padStart(12, "0")}`,
    site_id: SITE,
    work_order_id: workOrderId,
    kind: to === "closed" ? "closed" : "moved",
    from_status: to === "closed" ? "complete" : "in_progress",
    to_status: to,
    reason: null,
    role: "Technician",
    company_role: false,
    actor_name: "Someone",
    made_at: null,
    made_offline: false,
    created_at: at,
    created_by: by,
  });
}

function phone(
  extra: SyncedRow[] = [],
  bearingReadiness: Json = {},
): DeviceStore {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-today-"));
  dirs.push(dir);
  const store = DeviceStore.open(
    nodeSqliteDriver(path.join(dir, "phone.sqlite")),
  );
  store.applyPull({
    sites: [SITE],
    pages: [
      {
        site_id: SITE,
        cursor: "c1",
        more: false,
        rows: [
          row("site_crew", {
            id: CREW_A,
            site_id: SITE,
            name: "Crew A",
            shift_id: null,
            member_ids: [DANA, MARCO],
            archived_at: null,
          }),
          order(GRIPPER, "WO-1048", {
            status: "in_progress",
            priority: 1,
            lead_id: null,
            crew_id: CREW_A,
          }),
          order(SEAL_JAW, "WO-1052", {
            status: "in_progress",
            priority: 2,
            lead_id: MARCO,
            assignee_ids: [DANA],
          }),
          order(BEARING, "WO-1042", {
            priority: 2,
            readiness: bearingReadiness,
          }),
          order(FILTER, "WO-1039", {
            status: "on_hold",
            scheduled_day: "2026-12-01",
          }),
          order(MARCOS, "WO-1060", { lead_id: MARCO }),
          order(TOMORROW, "WO-1061", { scheduled_day: "2099-01-01" }),
          row("work_order_time", {
            id: "71ae0000-0000-4000-8000-000000000001",
            site_id: SITE,
            work_order_id: SEAL_JAW,
            person_id: DANA,
            kind: "start",
            started_at: ago(30),
            ended_at: null,
            hold_id: null,
            created_by: DANA,
            created_at: ago(30),
          }),
          ...extra,
        ],
      },
    ],
  });
  return store;
}

const ME = { id: DANA, name: "Dana Reyes", role: "Technician" as Role };
const input = (over: Partial<TodayInput> = {}): TodayInput => ({
  siteId: SITE,
  actor: ME,
  roles: ["Technician"],
  assets: [],
  timeZone: TZ,
  now: new Date(),
  ...over,
});

const rowOf = (store: DeviceStore, id: string, over?: Partial<TodayInput>) => {
  const list = todayOf(store, input(over));
  const found = Object.values(list.sections)
    .flat()
    .find((r: TodayRow) => r.order.id === id);
  assert.ok(found, `${id} on the list`);
  return found;
};

describe("today's list on the phone, with no signal (#161, story 10)", () => {
  it("lists my work for the site's today in priority order from what the phone saved", () => {
    const list = todayOf(phone(), input());
    assert.equal(list.today, TODAY);
    const codes = (rows: TodayRow[]) => rows.map((r) => r.order.code);
    assert.deepEqual(codes(list.sections.active), ["WO-1048", "WO-1052"]);
    assert.deepEqual(codes(list.sections.up_next), ["WO-1042"]);
    assert.deepEqual(codes(list.sections.carried_over), ["WO-1039"]);
    assert.deepEqual(codes(list.sections.done), []);
  });
});

describe("each row's sync and timer state, from the device store (#161, story 12)", () => {
  it("shows a pulled row Synced, and my own time queued on it as Saved on device, then Queued", () => {
    const store = phone();
    assert.equal(rowOf(store, BEARING).sync, "synced");
    logTime(store, { id: GRIPPER, site_id: SITE }, DANA, {
      kind: "start",
      at: ago(1),
    });
    assert.equal(rowOf(store, GRIPPER).sync, "saved_on_device");
    store.queueSaved();
    assert.equal(rowOf(store, GRIPPER).sync, "queued");
    assert.equal(rowOf(store, BEARING).sync, "synced");
  });

  it("shows a row Needs review when Hum refused my time on it", () => {
    const store = phone();
    const logged = logTime(store, { id: GRIPPER, site_id: SITE }, DANA, {
      kind: "start",
      at: ago(1),
    });
    assert.ok(logged.ok);
    const change = store
      .outbox()
      .find((e) => e.change.record_id === logged.id)?.change;
    assert.ok(change);
    store.markUploading([change.change_id]);
    store.applyReceipts([
      {
        change_id: change.change_id,
        outcome: "refused",
        reason: "not_allowed",
      },
    ]);
    assert.equal(rowOf(store, GRIPPER).sync, "needs_review");
  });

  it("shows my timer running, stopped, or stopped by a hold, and never anyone else's", () => {
    const store = phone();
    const running = rowOf(store, SEAL_JAW).timer;
    assert.equal(running.state, "running");
    assert.ok(running.state === "running" && running.total_ms >= 30 * 60_000);
    assert.deepEqual(rowOf(store, GRIPPER).timer, { state: "none" });

    logTime(store, { id: GRIPPER, site_id: SITE }, MARCO, {
      kind: "start",
      at: ago(20),
    });
    assert.deepEqual(rowOf(store, GRIPPER).timer, { state: "none" });

    logTime(store, { id: SEAL_JAW, site_id: SITE }, DANA, {
      kind: "stop",
      at: ago(10),
    });
    const stopped = rowOf(store, SEAL_JAW).timer;
    assert.equal(stopped.state, "stopped");
    assert.ok(
      stopped.state === "stopped" &&
        stopped.reason === "stopped_by_me" &&
        Math.abs(stopped.total_ms - 20 * 60_000) < 1000,
    );

    const store2 = phone();
    const shown = workOrdersOf(store2, SITE, ME, []).orders.find(
      (o) => o.id === SEAL_JAW,
    );
    assert.ok(shown);
    const held = putOnHold(store2, shown, "parts", null);
    assert.ok(held.ok);
    const timer = rowOf(store2, SEAL_JAW).timer;
    assert.equal(timer.state, "held");
    assert.ok(timer.state === "held" && timer.hold_id === held.hold_id);
  });
});

describe("Complete stops my timer, with no signal (#383)", () => {
  it("a queued Complete stops every timer running when it was made, mine and others', and Today stops showing mine as running", () => {
    const store = phone();
    logTime(store, { id: SEAL_JAW, site_id: SITE }, MARCO, {
      kind: "start",
      at: ago(20),
    });
    assert.equal(rowOf(store, SEAL_JAW).timer.state, "running");
    const done = moveWorkOrder(store, SEAL_JAW, {
      kind: "complete",
      from: "in_progress",
    });
    assert.ok(done.ok);
    const madeAt = store.outbox().at(-1)?.change.made_at as string;

    // An hour later the timer still reads stopped where Complete was made.
    const later = { now: new Date(now.getTime() + 60 * 60_000) };
    const timer = rowOf(store, SEAL_JAW, later).timer;
    assert.equal(timer.state, "stopped");
    assert.ok(
      timer.state === "stopped" &&
        timer.reason === "completed" &&
        Math.abs(timer.total_ms - 30 * 60_000) < 5_000,
      JSON.stringify(timer),
    );
    const sheet = timeSheetOf(store, SEAL_JAW, [], later.now.toISOString());
    for (const p of sheet.people) {
      assert.equal(p.running, null, p.person_id);
      assert.equal(p.intervals.at(-1)?.ended_at, madeAt);
      assert.equal(p.intervals.at(-1)?.stop_reason, "completed");
    }
    // The phone queues no stops of its own: Hum writes them.
    assert.deepEqual(
      store
        .outbox()
        .filter((e) => e.change.table === "work_order_time")
        .map((e) => e.change.fields.kind),
      ["start"],
    );
  });
});

describe("start work from today's list, with no signal (#161, story 12)", () => {
  it("offers Start work on my Scheduled work, and Start my timer on my In progress work when it isn't running", () => {
    const store = phone();
    assert.equal(rowOf(store, BEARING).start, "start_work");
    assert.equal(rowOf(store, GRIPPER).start, "start_timer");
    assert.equal(rowOf(store, SEAL_JAW).start, null);
    assert.equal(rowOf(store, FILTER).start, null);
    assert.equal(rowOf(store, BEARING, { roles: ["Viewer"] }).start, null);
  });

  it("moves Scheduled work to In progress and starts my timer, pausing my timer elsewhere, all saved on the phone", () => {
    const store = phone();
    const before = store.outbox().length;
    const result = startFromToday(store, input(), BEARING);
    assert.deepEqual(result, { ok: true, moved: true, paused: [SEAL_JAW] });

    const started = rowOf(store, BEARING);
    assert.equal(started.section, "active");
    assert.equal(started.order.status, "in_progress");
    assert.equal(started.timer.state, "running");
    assert.equal(started.sync, "saved_on_device");
    assert.equal(started.start, null);

    const paused = rowOf(store, SEAL_JAW);
    assert.equal(
      paused.timer.state === "stopped" && paused.timer.reason,
      "switched",
      "paused by switching, not stopped by me",
    );
    assert.equal(paused.sync, "saved_on_device");

    const queued = store.outbox().slice(before);
    assert.deepEqual(
      queued.map((e) => [e.change.table, e.change.op, e.state]),
      [
        ["work_order", "command", "saved_on_device"],
        ["work_order_time", "create", "saved_on_device"],
        ["work_order_time", "create", "saved_on_device"],
      ],
    );
    assert.deepEqual(queued[0]?.change.fields, {
      kind: "start",
      from: "scheduled",
    });
    assert.deepEqual(
      queued.map((e) => e.change.fields.stop_reason ?? null),
      [null, "switched", null],
    );
  });

  it("starts only my timer on work already In progress", () => {
    const store = phone();
    const before = store.outbox().length;
    assert.deepEqual(startFromToday(store, input(), GRIPPER), {
      ok: true,
      moved: false,
      paused: [SEAL_JAW],
    });
    assert.ok(
      store
        .outbox()
        .slice(before)
        .every((e) => e.change.table === "work_order_time"),
    );
    assert.equal(rowOf(store, GRIPPER).timer.state, "running");
  });

  it("blocks Start for an unmet permit without queuing a move or changing either timer", () => {
    const store = phone([], { permit_or_lockout: { met: false } });
    const readiness = { kind: "blocked", unmet: ["permit_or_lockout"] };
    assert.deepEqual(rowOf(store, BEARING).readiness, readiness);
    assert.deepEqual(
      startFromToday(store, input(), BEARING, ["permit_or_lockout"]),
      { ok: false, problem: "readiness", readiness },
    );
    assert.equal(rowOf(store, BEARING).order.status, "scheduled");
    assert.equal(rowOf(store, SEAL_JAW).timer.state, "running");
    assert.deepEqual(store.outbox(), []);
  });

  it("asks for confirmation of the currently unmet advisory checks before Start", () => {
    const store = phone([], {
      parts_kitted: { met: false },
      machine_available: { met: false },
    });
    const readiness = {
      kind: "warn",
      unmet: ["parts_kitted", "machine_available"],
    };
    assert.deepEqual(rowOf(store, BEARING).readiness, readiness);
    assert.deepEqual(
      startFromToday(store, input(), BEARING, ["parts_kitted"]),
      { ok: false, problem: "readiness", readiness },
    );
    assert.deepEqual(store.outbox(), []);
    assert.deepEqual(
      startFromToday(store, input(), BEARING, [
        "parts_kitted",
        "machine_available",
      ]),
      { ok: true, moved: true, paused: [SEAL_JAW] },
    );
    assert.equal(rowOf(store, BEARING).timer.state, "running");
  });

  it("queues nothing when the row can't be started", () => {
    const store = phone();
    const before = store.outbox().length;
    for (const id of [SEAL_JAW, FILTER, MARCOS, TOMORROW])
      assert.deepEqual(startFromToday(store, input(), id), {
        ok: false,
        problem: "not_startable",
      });
    assert.deepEqual(
      startFromToday(store, input({ roles: ["Viewer"] }), BEARING),
      { ok: false, problem: "not_startable" },
    );
    assert.equal(store.outbox().length, before);
  });
});

describe("stop my timer from Home, with no signal (#1286)", () => {
  const since = ago(30);
  const press = { since, category: "normal" };

  it("offers a stop only on the job my timer runs on, while I may log time there", () => {
    const store = phone();
    assert.equal(rowOf(store, SEAL_JAW).stop, since);
    assert.equal(rowOf(store, GRIPPER).stop, null);
    assert.equal(rowOf(store, SEAL_JAW, { roles: ["Viewer"] }).stop, null);
  });

  it("queues the stop the work order's record queues, and the record reads it", () => {
    const store = phone();
    assert.deepEqual(stopFromToday(store, input(), SEAL_JAW, press), {
      ok: true,
    });
    assert.deepEqual(
      store.outbox().map(({ change, state }) => [change.table, state]),
      [["work_order_time", "saved_on_device"]],
    );
    assert.deepEqual(store.outbox()[0]?.change.fields, {
      work_order_id: SEAL_JAW,
      person_id: DANA,
      kind: "stop",
      category: "normal",
      ended_at: now.toISOString(),
      stop_reason: "stopped_by_me",
    });
    const sheet = timeSheetOf(store, SEAL_JAW, [], now.toISOString());
    const mine = sheet.people.find((p) => p.person_id === DANA);
    assert.equal(mine?.running, null);
    const stopped = rowOf(store, SEAL_JAW);
    assert.equal(stopped.timer.state, "stopped");
    assert.equal(stopped.start, "start_timer");
  });

  it("queues nothing for a timer that already stopped, restarted, or that I may no longer log", () => {
    const refused = { ok: false, problem: "not_running" };
    const store = phone();
    assert.deepEqual(
      stopFromToday(store, input(), SEAL_JAW, { ...press, since: ago(5) }),
      refused,
    );
    assert.deepEqual(
      stopFromToday(store, input({ roles: ["Viewer"] }), SEAL_JAW, press),
      refused,
    );
    assert.deepEqual(stopFromToday(store, input(), GRIPPER, press), refused);
    assert.deepEqual(store.outbox(), []);
    stopFromToday(store, input(), SEAL_JAW, press);
    assert.deepEqual(stopFromToday(store, input(), SEAL_JAW, press), refused);
    assert.equal(store.outbox().length, 1);
  });
});

describe("the product lead's calls on today's list (#161)", () => {
  it("carries unstarted work from a past day to the top of Up next, with its own day", () => {
    const store = phone([
      order(MONDAY, "WO-1062", { scheduled_day: "2026-11-30", priority: 4 }),
    ]);
    const list = todayOf(store, input());
    assert.deepEqual(
      list.sections.up_next.map((r) => [r.order.code, r.carried_from]),
      [
        ["WO-1062", "2026-11-30"],
        ["WO-1042", null],
      ],
    );
    assert.equal(rowOf(store, MONDAY).start, "start_work");
  });

  it("keeps night shift work from yesterday in Up next until the shift ends", () => {
    const store = phone([
      row("site_shift", {
        id: NIGHT,
        site_id: SITE,
        name: "Night shift",
        start_time: "18:00",
        end_time: "06:00",
        rotation_kind: "weekly",
        days_of_week: [1, 2, 3, 4, 5, 6, 7],
        cycle_pattern: null,
        effective_on: "2026-01-01",
        archived_at: null,
      }),
      order(NIGHT_WO, "WO-1063", {
        scheduled_day: "2026-12-02",
        scheduled_shift_id: NIGHT,
      }),
    ]);
    // 02:00 and 07:00 on Thu 3 Dec in Dallas.
    const at2 = rowOf(store, NIGHT_WO, {
      now: new Date("2026-12-03T08:00:00.000Z"),
    });
    assert.equal(at2.section, "up_next");
    assert.equal(at2.carried_from, null);
    const at7 = rowOf(store, NIGHT_WO, {
      now: new Date("2026-12-03T13:00:00.000Z"),
    });
    assert.equal(at7.carried_from, "2026-12-02");
  });

  it("labels the saved night shift and keeps its Done rows between shifts", () => {
    const completedAt = "2026-12-03T06:15:00.000Z";
    const store = phone([
      row("site_shift", {
        id: NIGHT,
        site_id: SITE,
        name: "Night shift",
        start_time: "18:00",
        end_time: "06:00",
        rotation_kind: "weekly",
        days_of_week: [1, 2, 3, 4, 5, 6, 7],
        cycle_pattern: null,
        effective_on: "2026-01-01",
        archived_at: null,
      }),
      row("site_crew", {
        id: CREW_A,
        site_id: SITE,
        name: "Crew A",
        shift_id: NIGHT,
        member_ids: [DANA, MARCO],
        archived_at: null,
        version: 2,
      }),
      order(CLOSED_TODAY, "WO-1064", { status: "closed" }),
      order(CLOSED_YESTERDAY, "WO-1065", { status: "closed" }),
      event(CLOSED_TODAY, "complete", DANA, completedAt),
      event(CLOSED_TODAY, "closed", MARCO, "2026-12-03T13:00:00.000Z"),
      event(CLOSED_YESTERDAY, "complete", DANA, "2026-12-02T22:00:00.000Z"),
      event(CLOSED_YESTERDAY, "closed", MARCO, "2026-12-03T13:01:00.000Z"),
    ]);
    for (const at of ["2026-12-03T08:00:00.000Z", "2026-12-03T19:00:00.000Z"]) {
      const list = todayOf(store, input({ now: new Date(at) }));
      assert.equal(list.shift?.shift.name, "Night shift");
      assert.equal(list.shift?.crew.name, "Crew A");
      assert.equal(list.shift?.day, "2026-12-02");
      assert.equal(list.shift?.active, at === "2026-12-03T08:00:00.000Z");
      assert.deepEqual(
        list.sections.done.map((row) => [row.order.code, row.completed_at]),
        [["WO-1064", completedAt]],
      );
    }
    const nextShift = todayOf(
      store,
      input({ now: new Date("2026-12-04T01:00:00.000Z") }),
    );
    assert.equal(nextShift.shift?.day, "2026-12-03");
    assert.deepEqual(nextShift.sections.done, []);
  });

  it("shows as done what I marked Complete today, even once Closed, from the status history", (t) => {
    // Two minutes into the site's day. Closing after midnight does not move
    // yesterday's completion into today's list.
    mock.timers.setTime(new Date("2026-12-07T06:02:00Z").getTime());
    t.after(() => mock.timers.setTime(FIXED_NOW.getTime()));
    const store = phone([
      order(CLOSED_TODAY, "WO-1064", { status: "closed", lead_id: MARCO }),
      order(CLOSED_YESTERDAY, "WO-1065", { status: "closed" }),
      event(CLOSED_TODAY, "complete", DANA, "2026-12-07T06:01:00Z"),
      event(CLOSED_TODAY, "closed", MARCO, "2026-12-07T06:01:30Z"),
      event(CLOSED_YESTERDAY, "complete", DANA, "2026-12-07T05:58:00Z"),
      event(CLOSED_YESTERDAY, "closed", MARCO, "2026-12-07T06:01:00Z"),
    ]);
    const moved = moveWorkOrder(store, GRIPPER, {
      kind: "complete",
      from: "in_progress",
    });
    assert.ok(moved.ok);
    const list = todayOf(store, input());
    assert.deepEqual(
      list.sections.done.map((r) => r.order.code),
      ["WO-1048", "WO-1064"],
    );
  });
});

it("creates Breakdown and Safety offline, starts my timer and keeps my other work in progress under one change", () => {
  for (const work_type of ["breakdown", "safety"] as const) {
    const store = phone();
    const device = input({ assets: [{ id: GRIPPER, criticality: null }] });
    const work = {
      work_type,
      asset_id: GRIPPER,
      location_id: LINE,
      title: "Air leak",
      urgency: "high" as const,
      machine_stopped: work_type === "breakdown",
    };
    assert.deepEqual(
      createAndStartFromToday(store, { ...device, roles: ["Team lead"] }, work),
      { ok: false },
    );
    const made = createAndStartFromToday(store, device, work);
    assert.ok(made.ok);
    assert.equal(store.outbox().length, 1);
    const directory = dirs.at(-1);
    assert.ok(directory);
    const file = path.join(directory, "phone.sqlite");
    store.close();
    const restored = DeviceStore.open(nodeSqliteDriver(file));
    const active = todayOf(restored, { ...device, now: new Date() }).sections
      .active;
    const row = active.find((r) => r.order.id === made.id);
    assert.equal(row?.order.code, null);
    assert.equal(row.order.status, "in_progress");
    assert.equal(row.order.unplanned, true);
    assert.equal(row.order.lead_id, DANA);
    assert.equal(row.timer.state, "running");
    // The first pull page can hold the order before its timer and downtime.
    const [entry] = restored.outbox();
    assert.ok(entry);
    restored.applyReceipts([
      {
        change_id: entry.change.change_id,
        outcome: "applied",
        record_version: 1,
        field_versions: {},
        conflicts: [],
      },
    ]);
    restored.applyPull({
      sites: [SITE],
      pages: [
        {
          site_id: SITE,
          cursor: "partial",
          more: true,
          rows: [
            order(made.id, "WO-1070", {
              asset_id: GRIPPER,
              unplanned: true,
              status: "in_progress",
              work_type,
              lead_id: DANA,
              scheduled_day: null,
            }),
          ],
        },
      ],
    });
    assert.equal(
      todayOf(restored, device).sections.active.find(
        (r) => r.order.id === made.id,
      )?.timer.state,
      "running",
    );
    assert.equal(
      downtimeByAsset(restored, SITE).has(GRIPPER),
      work.machine_stopped,
    );
    const other = active.find((r) => r.order.id === SEAL_JAW);
    assert.equal(other?.timer.state, "stopped");
    if (other?.timer.state === "stopped")
      assert.equal(other.timer.reason, "switched");
    assert.equal(
      downtimeByAsset(restored, SITE).has(GRIPPER),
      work.machine_stopped,
    );
    restored.close();
  }
});
