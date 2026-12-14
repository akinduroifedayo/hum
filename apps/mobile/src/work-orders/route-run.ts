import {
  type ChecklistResult,
  type ChecklistState,
  type ChecklistStep,
  type CheckpointHeld,
  type CheckpointResult,
  type CheckpointShown,
  checklistState,
  checkpointHeld,
  checkpointReasonProblem,
  checkpointShown,
  countedCheckpointResults,
  isLocked,
  type RouteProgress,
  routeProgress,
  type StepState,
  type WorkOrderCheckpoint,
  type WorkOrderStatus,
} from "@hum/session";
import type { RefusalReason } from "@hum/sync";
import type { DeviceStore, SyncState } from "@hum/sync/device";
import { type MeterView, metersOf } from "../meters/data.ts";
import type { ChecklistOnPhone } from "./checklist.ts";
import {
  CHECKPOINT_RESULT,
  type LateCheckpoint,
  type RefusedCheckpoint,
  routeRowsOf,
} from "./route-rows.ts";

// Running a route's work order on the phone with no signal (#522). The
// checkpoints arrive with the site's pull; each Done, skip and meter reading
// is an add-only create with an id made here, so a resend names the same
// record. What counts, the counts and the next stop come from @hum/session.

const READING = "meter_reading";

export interface RouteOrder {
  id: string;
  site_id: string;
  status: string;
}

interface Person {
  id: string;
  name: string;
}

/** A meter read at a checkpoint, with what this work order holds for it. */
export interface RouteReading {
  /** Numbered on from the checkpoint's steps. */
  number: number;
  meter_id: string;
  required: boolean;
  /** Null when this phone doesn't hold the meter. */
  meter: MeterView | null;
  value: {
    id: string;
    value: number;
    sync: SyncState;
    editable: boolean;
  } | null;
  refused: {
    value: number;
    change_id: string;
    reason: RefusalReason;
    detail: string | null;
  } | null;
  missing: boolean;
}

export interface RouteCheckpoint {
  id: string;
  asset_id: string;
  /** Its place among the checkpoints still on the route, from 1. */
  number: number;
  shown: CheckpointShown;
  counted: CheckpointResult | null;
  /** The counted result's state while Hum hasn't confirmed it. */
  pending: SyncState | null;
  refused: RefusedCheckpoint | null;
  late: LateCheckpoint | null;
  /** Its own steps, numbered from 1. */
  steps: ChecklistState;
  readings: RouteReading[];
  held: CheckpointHeld;
  /** Steps recorded Fail, and readings outside their limits. */
  failed: number;
  outside: number;
}

export interface RouteRun {
  /** In walk order, without the ones a Retired asset dropped. */
  checkpoints: RouteCheckpoint[];
  /** Dropped ones that still hold an entry of someone's. */
  dropped: RouteCheckpoint[];
  progress: RouteProgress;
  /** Results, steps and readings of this work order still to send. */
  queued: number;
}

const textOf = (value: unknown) => (typeof value === "string" ? value : null);

/** This work order's meter readings that count for a checkpoint, as Hum judges them. */
function orderReadings(store: DeviceStore, workOrderId: string) {
  const decided = new Map<string, Set<string>>();
  for (const { data } of store.records("meter_decision")) {
    const reading = textOf(data.reading_id);
    const kind = textOf(data.kind);
    if (!reading || !kind) continue;
    const kinds = decided.get(reading) ?? new Set<string>();
    kinds.add(kind);
    decided.set(reading, kinds);
  }
  const unsent = new Set(
    store
      .outbox()
      .filter((e) => e.change.table === READING && isUnsent(e))
      .map((e) => e.change.record_id),
  );
  const counted = new Map<string, NonNullable<RouteReading["value"]>>();
  const refused = new Map<string, NonNullable<RouteReading["refused"]>>();
  const at = new Map<string, string>();
  for (const { record, sync, refusal } of store.recordsWithSync(READING)) {
    const { data } = record;
    const meterId = textOf(data.meter_id);
    const value = Number(data.value);
    if (data.work_order_id !== workOrderId || !meterId) continue;
    if (data.value === null || !Number.isFinite(value)) continue;
    if (refusal) {
      refused.set(meterId, {
        value,
        change_id: refusal.change.change_id,
        reason: refusal.reason,
        detail: refusal.detail ?? null,
      });
      continue;
    }
    const kinds = decided.get(record.id);
    if (kinds?.has("void")) continue;
    if (data.held === true && !kinds?.has("release")) continue;
    const recorded = textOf(data.recorded_at) ?? "";
    if (counted.has(meterId) && recorded < (at.get(meterId) ?? "")) continue;
    at.set(meterId, recorded);
    counted.set(meterId, {
      id: record.id,
      value,
      sync,
      editable: unsent.has(record.id),
    });
  }
  return { counted, refused };
}

const isUnsent = (entry: {
  state: string;
  attempts: number;
  receipt: unknown;
}) =>
  (entry.state === "saved_on_device" || entry.state === "queued") &&
  entry.attempts === 0 &&
  !entry.receipt;

const stepsOf = (state: ChecklistState): StepState[] =>
  state.sections.flatMap((section) => section.steps);

/** A route's work order as this phone shows it, or null for any other work order. */
export function routeRunOf(
  store: DeviceStore,
  order: RouteOrder,
  checklist: ChecklistOnPhone,
  me: Person,
): RouteRun | null {
  const rows = routeRowsOf(store, order.id, me);
  if (rows.checkpoints.length === 0) return null;
  const counted = countedCheckpointResults(rows.results);
  const readings = orderReadings(store, order.id);
  const meters = new Map(
    metersOf(
      store,
      order.site_id,
      new Set(rows.checkpoints.map((c) => c.asset_id)),
      me,
    ).map((view) => [view.meter.id, view]),
  );
  let number = 0;
  const all = rows.checkpoints.map((checkpoint) => {
    if (checkpoint.state !== "dropped") number += 1;
    return checkpointView({
      checkpoint,
      number,
      shown: checkpointShown(checkpoint, counted),
      counted: counted.get(checkpoint.id) ?? null,
      rows,
      checklist,
      readings,
      meters,
    });
  });
  const queuedSteps = checklist.results.filter((r) =>
    checklist.pending.has(r.id),
  ).length;
  const queuedReadings = [...readings.counted.values()].filter(
    (r) => r.sync !== "synced",
  ).length;
  return {
    checkpoints: all.filter((c) => c.shown !== "dropped"),
    dropped: all.filter((c) => c.shown === "dropped" && c.late !== null),
    progress: routeProgress(rows.checkpoints, rows.results),
    queued: rows.pending.size + queuedSteps + queuedReadings,
  };
}

function checkpointView({
  checkpoint,
  number,
  shown,
  counted,
  rows,
  checklist,
  readings,
  meters,
}: {
  checkpoint: WorkOrderCheckpoint;
  number: number;
  shown: CheckpointShown;
  counted: CheckpointResult | null;
  rows: ReturnType<typeof routeRowsOf>;
  checklist: ChecklistOnPhone;
  readings: ReturnType<typeof orderReadings>;
  meters: ReadonlyMap<string, MeterView>;
}): RouteCheckpoint {
  const mine: ChecklistStep[] = checklist.steps.filter(
    (step) => step.checkpoint_id === checkpoint.id,
  );
  const results: readonly ChecklistResult[] = checklist.results;
  const steps = checklistState({
    steps: mine,
    results,
    signoff: checklist.state.signoff,
    late: checklist.late,
  });
  const held = checkpointHeld(checkpoint, mine, results, [
    ...readings.counted.keys(),
  ]);
  const judged = stepsOf(steps);
  return {
    id: checkpoint.id,
    asset_id: checkpoint.asset_id,
    number,
    shown,
    counted,
    pending: counted ? (rows.pending.get(counted.id) ?? null) : null,
    refused: counted ? null : (rows.refused.get(checkpoint.id) ?? null),
    late: lateShown(rows.late.get(checkpoint.id) ?? null, counted),
    steps,
    readings: checkpoint.readings.map(({ meter_id, required }, index) => ({
      number: mine.length + index + 1,
      meter_id,
      required,
      meter: meters.get(meter_id) ?? null,
      value: readings.counted.get(meter_id) ?? null,
      refused: readings.counted.has(meter_id)
        ? null
        : (readings.refused.get(meter_id) ?? null),
      missing: held.meters.includes(meter_id),
    })),
    held,
    failed: judged.filter((s) => s.status === "fail").length,
    outside: judged.filter((s) => s.status === "outside_limits").length,
  };
}

/** An accepted entry is the checkpoint's own result once it is pulled. */
const lateShown = (late: LateCheckpoint | null, counted: unknown) =>
  late?.decision === "accepted" && counted ? null : late;

/** The checkpoint `Continue route` and a finished checkpoint open: the next to do after `from`, else the first. */
export function nextCheckpoint(
  run: RouteRun,
  from: string | null = null,
): RouteCheckpoint | null {
  const open = run.checkpoints.filter((c) => c.shown === "to_do");
  const here = run.checkpoints.find((c) => c.id === from)?.number ?? 0;
  return open.find((c) => c.number > here) ?? open[0] ?? null;
}

/** What still holds Done: how many, and the first of them in the list's order. */
export function checkpointLeft(checkpoint: RouteCheckpoint): {
  steps: number;
  readings: number;
  first: { id: string; number: number } | null;
} {
  const step = stepsOf(checkpoint.steps).find((s) => s.missing);
  const reading = checkpoint.readings.find((r) => r.missing);
  return {
    steps: checkpoint.held.steps.length,
    readings: checkpoint.held.meters.length,
    first: step
      ? { id: step.step.id, number: step.number }
      : reading
        ? { id: reading.meter_id, number: reading.number }
        : null,
  };
}

export type RouteResult =
  | { ok: true; id: string }
  | {
      ok: false;
      problem: "locked" | "handled" | "incomplete" | "reason" | "recorded";
    };

function toDo(
  store: DeviceStore,
  order: RouteOrder,
  checklist: ChecklistOnPhone,
  me: Person,
  checkpointId: string,
): RouteCheckpoint | "locked" | "handled" {
  if (isLocked(order.status as WorkOrderStatus)) return "locked";
  const checkpoint = routeRunOf(store, order, checklist, me)?.checkpoints.find(
    (c) => c.id === checkpointId,
  );
  return checkpoint?.shown === "to_do" ? checkpoint : "handled";
}

/** Marks a checkpoint done once its required steps and readings are in, with or without signal. */
export function completeCheckpoint(
  store: DeviceStore,
  order: RouteOrder,
  checklist: ChecklistOnPhone,
  checkpointId: string,
  now: string,
  me: Person,
): RouteResult {
  const checkpoint = toDo(store, order, checklist, me, checkpointId);
  if (typeof checkpoint === "string") return { ok: false, problem: checkpoint };
  if (checkpointLeft(checkpoint).first)
    return { ok: false, problem: "incomplete" };
  const { record_id } = store.create(CHECKPOINT_RESULT, order.site_id, {
    work_order_id: order.id,
    checkpoint_id: checkpointId,
    status: "done",
    recorded_at: now,
  });
  return { ok: true, id: record_id };
}

/** Skips a checkpoint with a reason: the work order can complete without it. */
export function skipCheckpoint(
  store: DeviceStore,
  order: RouteOrder,
  checklist: ChecklistOnPhone,
  checkpointId: string,
  reason: string,
  now: string,
  me: Person,
): RouteResult {
  if (checkpointReasonProblem(reason)) return { ok: false, problem: "reason" };
  const checkpoint = toDo(store, order, checklist, me, checkpointId);
  if (typeof checkpoint === "string") return { ok: false, problem: checkpoint };
  const { record_id } = store.create(CHECKPOINT_RESULT, order.site_id, {
    work_order_id: order.id,
    checkpoint_id: checkpointId,
    status: "skipped",
    reason: reason.trim(),
    recorded_at: now,
  });
  return { ok: true, id: record_id };
}

/**
 * Records a meter at a checkpoint. While this phone's earlier reading for it
 * hasn't started uploading, the new one takes its place.
 */
export function recordRouteReading(
  store: DeviceStore,
  order: RouteOrder,
  meterId: string,
  value: number,
  now: string,
): RouteResult {
  if (isLocked(order.status as WorkOrderStatus))
    return { ok: false, problem: "locked" };
  const earlier = orderReadings(store, order.id).counted.get(meterId);
  if (earlier) {
    const waiting = store
      .outbox()
      .find(
        (e) =>
          e.change.table === READING &&
          e.change.record_id === earlier.id &&
          isUnsent(e),
      );
    if (!waiting || !store.withdraw(waiting.change.change_id))
      return { ok: false, problem: "recorded" };
  }
  const { record_id } = store.create(READING, order.site_id, {
    meter_id: meterId,
    value,
    source: "route_checkpoint",
    work_order_id: order.id,
    recorded_at: now,
  });
  return { ok: true, id: record_id };
}
