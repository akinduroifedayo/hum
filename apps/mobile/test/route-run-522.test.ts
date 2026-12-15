import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { DEFAULT_CLOSE_OUT_RULES } from "@hum/session";
import type { Json, SyncedRow } from "@hum/sync";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import { notAppliedReason, noun } from "../src/inbox/copy.ts";
import { notAppliedChoices } from "../src/inbox/model.ts";
import { checklistOf, recordResult } from "../src/work-orders/checklist.ts";
import { routineCloseOutNoteOf } from "../src/work-orders/close-out-model.ts";
import {
  checkpointLeft,
  completeCheckpoint,
  nextCheckpoint,
  type RouteRun,
  recordRouteReading,
  routeRunOf,
  skipCheckpoint,
} from "../src/work-orders/route-run.ts";
import {
  closeOutStateOf,
  logTime,
  moveWithCloseOut,
} from "../src/work-orders/store.ts";

const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const site = uuid(2);
const order = {
  id: uuid(2531),
  site_id: site,
  location_id: uuid(3),
  asset_id: null,
  status: "in_progress",
  code: "WO-2531",
  work_type: "preventive",
};
const me = { id: uuid(5), name: "Dana Reyes" };
const at = "2026-12-14T16:00:00.000Z";
const later = "2026-12-14T16:05:00.000Z";
const cp = (n: number) => uuid(100 + n);
const asset = (n: number) => uuid(200 + n);
const step = (n: number) => uuid(300 + n);
const meter = uuid(400);

const row = (
  table: string,
  data: { id: string } & Record<string, Json>,
): SyncedRow => ({
  table,
  row: {
    site_id: site,
    version: 1,
    field_versions: {},
    deleted_at: null,
    ...data,
  },
});

const pull = (store: DeviceStore, rows: SyncedRow[]) =>
  store.applyPull({
    sites: [site],
    pages: [{ site_id: site, cursor: "next", more: false, rows }],
  });

// Four stops: 1 has a required step, 2 a required reading, 3 is left out, 4 is bare.
function seed(store: DeviceStore, status = "in_progress", steps = [1, 3]) {
  pull(store, [
    row("work_order", {
      ...order,
      status,
      title: "Packaging line weekly checks",
      urgency: "normal",
      priority: 3,
      target_from: at,
      finish_by: at,
      status_since: at,
      created_at: at,
      created_by: me.id,
      lead_id: me.id,
      pm_id: uuid(500),
      pm_cycle_index: 1,
      pm_due_on: "2026-12-14",
      pm_version: 1,
      pm_tolerance_days: 2,
    }),
    ...[1, 2, 3, 4].map((n) =>
      row("asset", {
        id: asset(n),
        name: `Air Compressor AC-${n}`,
        code: `AC-${n}`,
        location_id: order.location_id,
        state: n === 3 ? "out_of_service" : "in_service",
      }),
    ),
    ...[1, 2, 3, 4].map((n) =>
      row("work_order_checkpoint", {
        id: cp(n),
        work_order_id: order.id,
        position: n,
        asset_id: asset(n),
        state: n === 3 ? "left_out" : "active",
        readings: n === 2 ? [{ meter_id: meter, required: true }] : [],
      }),
    ),
    ...steps.map((n) =>
      row("checklist_step", {
        id: step(n),
        work_order_id: order.id,
        checkpoint_id: cp(n),
        position: n,
        section: "",
        title: "Check the belt guard",
        kind: "pass_fail",
        required: true,
      }),
    ),
    row("meter", {
      id: meter,
      asset_id: asset(2),
      name: "Run hours",
      kind: "counter",
      unit: "hr",
      flag_multiple: 3,
      created_at: "2026-01-01T00:00:00.000Z",
    }),
  ]);
}

const open = () => DeviceStore.open(nodeSqliteDriver(":memory:"), () => true);
const list = (store: DeviceStore) => checklistOf(store, order, me);
function run(store: DeviceStore): RouteRun {
  const route = routeRunOf(store, order, list(store), me);
  assert.ok(route);
  return route;
}
const stop = (store: DeviceStore, n: number) => {
  const found = run(store).checkpoints.find((c) => c.id === cp(n));
  assert.ok(found);
  return found;
};
const complete = (store: DeviceStore, n: number, when = at) =>
  completeCheckpoint(store, order, list(store), cp(n), when, me);
const skip = (store: DeviceStore, n: number, reason: string) =>
  skipCheckpoint(store, order, list(store), cp(n), reason, at, me);
const pass = (store: DeviceStore, n: number) => {
  const found = list(store).steps.find((s) => s.id === step(n));
  assert.ok(found);
  assert.ok(recordResult(store, order, found, { outcome: "pass" }, at).ok);
};

it("walks in order and waits for required steps and readings", () => {
  const store = open();
  seed(store);
  assert.equal(nextCheckpoint(run(store))?.number, 1);
  assert.deepEqual(complete(store, 1), { ok: false, problem: "incomplete" });
  assert.deepEqual(checkpointLeft(stop(store, 1)), {
    steps: 1,
    readings: 0,
    first: { id: step(1), number: 1 },
  });
  pass(store, 1);
  assert.ok(complete(store, 1).ok);
  assert.equal(stop(store, 1).shown, "done");
  assert.equal(stop(store, 1).pending, "saved_on_device");
  assert.deepEqual(complete(store, 1), { ok: false, problem: "handled" });

  assert.equal(nextCheckpoint(run(store), cp(1))?.id, cp(2));
  assert.deepEqual(complete(store, 2), { ok: false, problem: "incomplete" });
  assert.ok(recordRouteReading(store, order, meter, 14352, at).ok);
  assert.equal(stop(store, 2).readings[0]?.value?.value, 14352);
  assert.ok(complete(store, 2).ok);
  assert.equal(nextCheckpoint(run(store), cp(2))?.id, cp(4), "3 is left out");
  assert.deepEqual(run(store).progress, {
    done: 2,
    skipped: 0,
    left_out: 1,
    to_do: 1,
    total: 4,
    next: run(store).progress.next,
  });
  assert.equal(run(store).queued, 4);
  store.close();
});

it("takes any order and comes back to the one jumped over", () => {
  const store = open();
  seed(store);
  assert.ok(complete(store, 4).ok);
  assert.equal(nextCheckpoint(run(store), cp(4))?.id, cp(1));
  assert.deepEqual(complete(store, 3), { ok: false, problem: "handled" });
  store.close();
});

it("skips with a reason, and its required step stops holding Complete", () => {
  const store = open();
  seed(store);
  const required = () => closeOutStateOf(store, order, [], at).checklistGap;
  assert.deepEqual(skip(store, 1, "  "), { ok: false, problem: "reason" });
  assert.equal(required(), "blank_required");
  assert.ok(skip(store, 1, " Guard locked, no key on shift ").ok);
  assert.equal(stop(store, 1).shown, "skipped");
  assert.equal(stop(store, 1).counted?.reason, "Guard locked, no key on shift");
  assert.equal(required(), null);
  assert.equal(list(store).state.required_left, 0);
  assert.equal(stop(store, 1).steps.required_left, 1, "its own page keeps it");
  store.close();
});

it("completes a route with only readings under Hum's default close-out, offline too (WO rule 11)", () => {
  const store = open();
  seed(store, "in_progress", []);
  assert.deepEqual(list(store).steps, []);
  const gate = () => closeOutStateOf(store, order, [], later);
  assert.equal(
    routineCloseOutNoteOf({
      workType: order.work_type,
      rule: DEFAULT_CLOSE_OUT_RULES.preventive,
      state: gate(),
    }),
    "Log time on this work order before completing it.",
  );
  const move = () =>
    moveWithCloseOut(
      store,
      order,
      { kind: "complete", from: "in_progress" },
      [],
      later,
    );
  assert.ok(recordRouteReading(store, order, meter, 14352, at).ok);
  for (const n of [1, 2]) assert.ok(complete(store, n).ok);
  assert.ok(skip(store, 4, "Guard locked, no key on shift").ok);

  // Time worked still holds it; an order made from a PM needs no checklist.
  assert.deepEqual(gate().missing, ["time"]);
  assert.equal(gate().checklistGap, null);
  assert.equal(move().ok, false);
  logTime(store, order, me.id, {
    kind: "manual",
    started_at: "2026-12-14T14:00:00.000Z",
    ended_at: "2026-12-14T15:00:00.000Z",
  });
  assert.equal(gate().ready, true);
  assert.deepEqual(move(), { ok: true, id: order.id });
  assert.equal(list(store).state.total, 0, "no step is made up for it");
  store.close();
});

it("keeps a corrected reading and everything else through a restart", () => {
  const dir = mkdtempSync(join(tmpdir(), "hum-route-"));
  const path = join(dir, "store.db");
  try {
    const store = DeviceStore.open(nodeSqliteDriver(path), () => true);
    seed(store);
    pass(store, 1);
    assert.ok(complete(store, 1).ok);
    assert.ok(recordRouteReading(store, order, meter, 1435, at).ok);
    assert.ok(recordRouteReading(store, order, meter, 14352, later).ok);
    assert.equal(
      store.outbox().filter((e) => e.change.table === "meter_reading").length,
      1,
    );
    store.close();
    const again = DeviceStore.open(nodeSqliteDriver(path), () => true);
    assert.equal(stop(again, 1).shown, "done");
    assert.equal(stop(again, 2).readings[0]?.value?.value, 14352);
    assert.equal(stop(again, 2).shown, "to_do");
    again.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("shows a refused checkpoint as to do, with what was refused", () => {
  const store = open();
  seed(store);
  assert.ok(complete(store, 4).ok);
  const [entry] = store.outbox();
  assert.ok(entry);
  store.applyReceipts([
    {
      change_id: entry.change.change_id,
      outcome: "refused",
      reason: "invalid",
      detail: "checkpoint_left_out",
    },
  ]);
  assert.equal(stop(store, 4).shown, "to_do");
  assert.equal(stop(store, 4).refused?.detail, "checkpoint_left_out");
  assert.equal(run(store).progress.done, 0);
  store.close();
});

const review = (more: Record<string, Json>): SyncedRow =>
  row("sync_conflict", {
    id: uuid(900),
    route: "review_queue",
    table_name: "checkpoint_result",
    record_id: uuid(901),
    status: "open",
    detail: true,
    late_reason: "closed",
    late_at: later,
    late_was: null,
    entry_op: "create",
    entry_fields: {
      work_order_id: order.id,
      checkpoint_id: cp(4),
      status: "done",
      recorded_at: at,
    },
    change_id: uuid(902),
    client_person_id: me.id,
    client_name: me.name,
    client_made_at: at,
    client_made_offline: true,
    client_received_at: later,
    ...more,
  });

it("doesn't count a late checkpoint while a Supervisor reviews it, or once rejected", () => {
  const store = open();
  seed(store);
  assert.ok(complete(store, 4).ok);
  const [entry] = store.outbox();
  assert.ok(entry);
  store.applyReceipts([
    {
      change_id: entry.change.change_id,
      outcome: "late",
      review_id: uuid(900),
      record_version: 0,
      field_versions: {},
      conflicts: [],
    },
  ]);
  const waiting = stop(store, 4);
  assert.equal(waiting.shown, "to_do");
  assert.equal(waiting.late?.decision, "waiting");
  assert.equal(waiting.late?.sent_at, null);
  assert.equal(run(store).progress.done, 0);

  pull(store, [review({ change_id: entry.change.change_id })]);
  assert.equal(stop(store, 4).late?.sent_at, later);
  assert.equal(stop(store, 4).shown, "to_do");

  pull(store, [
    review({
      change_id: entry.change.change_id,
      version: 2,
      status: "resolved",
      resolution: "rejected",
      resolved_by: uuid(6),
      resolved_name: "Sam Kim",
      resolved_at: later,
      reject_reason: "Checked again on Tuesday",
    }),
  ]);
  const rejected = stop(store, 4);
  assert.equal(rejected.late?.decision, "rejected");
  assert.equal(rejected.late?.reject_reason, "Checked again on Tuesday");
  assert.equal(rejected.late?.decided_by, "Sam Kim");
  assert.equal(rejected.shown, "to_do");
  store.close();
});

it("shows an accepted late checkpoint as done, without the late card", () => {
  const store = open();
  seed(store);
  pull(store, [
    review({
      status: "resolved",
      resolution: "accepted",
      resolved_by: uuid(6),
      resolved_name: "Sam Kim",
      resolved_at: later,
    }),
    row("checkpoint_result", {
      id: uuid(901),
      work_order_id: order.id,
      checkpoint_id: cp(4),
      status: "done",
      reason: null,
      recorded_at: at,
      created_by: me.id,
      recorded_by_name: me.name,
      recorded_by_role: "Technician",
      made_offline: true,
      sync_seq: 12,
    }),
  ]);
  assert.equal(stop(store, 4).shown, "done");
  assert.equal(stop(store, 4).late, null);
  store.close();
});

it("records nothing once the work order is Closed, and nothing for other work orders", () => {
  const store = open();
  seed(store);
  const closed = { ...order, status: "closed" };
  assert.deepEqual(
    completeCheckpoint(store, closed, list(store), cp(4), at, me),
    { ok: false, problem: "locked" },
  );
  assert.deepEqual(recordRouteReading(store, closed, meter, 1, at), {
    ok: false,
    problem: "locked",
  });
  const other = { ...order, id: uuid(7) };
  assert.equal(
    routeRunOf(store, other, checklistOf(store, other, me), me),
    null,
  );
  store.close();
});

it("says why Hum refused a checkpoint, and offers nothing to correct", () => {
  for (const [detail, text] of [
    ["checkpoint_left_out", /left out/],
    ["checkpoint_incomplete", /still missing/],
    ["work_order_locked", /closed or cancelled/],
  ] as const) {
    const store = open();
    seed(store);
    assert.ok(complete(store, 4).ok);
    const [entry] = store.outbox();
    assert.ok(entry);
    store.applyReceipts([
      {
        change_id: entry.change.change_id,
        outcome: "refused",
        reason: "invalid",
        detail,
      },
    ]);
    assert.ok(stop(store, 4).refused);
    const change = {
      change: entry.change,
      reason: "invalid" as const,
      detail,
    } as Parameters<typeof notAppliedReason>[0];
    assert.match(notAppliedReason(change), text);
    assert.deepEqual(notAppliedChoices(change), { correct: false });
    store.close();
  }
  assert.equal(noun("checkpoint_result"), "checkpoint");
});
