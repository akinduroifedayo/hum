import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { type Role, siteToday } from "@hum/session";
import type { Json, SyncedRow } from "@hum/sync";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import { logTime, putOnHold, workOrdersOf } from "../src/work-orders/store.ts";
import {
  startFromToday,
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

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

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

function phone(): DeviceStore {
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
          order(BEARING, "WO-1042", { priority: 2 }),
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
    assert.equal(paused.timer.state, "stopped");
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
