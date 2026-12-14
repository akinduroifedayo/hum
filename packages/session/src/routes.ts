import { t } from "@hum/i18n/session";
import {
  type ChecklistResult,
  type ChecklistStep,
  type ChecklistStepFields,
  MAX_TEMPLATE_STEPS,
} from "./checklist.ts";
import { isObject } from "./parse.ts";
import { readPmChecklist } from "./pm-carries.ts";
import {
  type PmCheckpointOutcome,
  type PmCycleOutcome,
  type PmCycleRecord,
  pmDay,
} from "./pm-schedule.ts";
import { moveReasonProblem } from "./work-order-lifecycle.ts";

// Routes (#522; PM rule 1, DESIGN.md "Routes"). A route is a PM on a
// location that walks its assets in order. Its work order has one checkpoint
// per stop; a person marks each one done or skipped with a reason, on the
// phone with no signal. Results are only ever added: the first to reach Hum
// counts. This module is the one reading of them for the server, the web and
// the phone.

/** A meter read at a stop, and whether the stop needs it before Done. */
export interface RouteStopReading {
  meter_id: string;
  required: boolean;
}

/** One stop of a route as the PM holds it: its asset, steps and meters. */
export interface RouteStop {
  asset_id: string;
  checklist: ChecklistStepFields[];
  readings: RouteStopReading[];
}

/** `left_out` while its asset is paused, `dropped` once it is Retired. */
export type CheckpointState = "active" | "left_out" | "dropped";

export interface WorkOrderCheckpoint {
  id: string;
  site_id: string;
  work_order_id: string;
  /** Walking order, from 1. */
  position: number;
  asset_id: string;
  state: CheckpointState;
  readings: RouteStopReading[];
}

export interface CheckpointResult {
  id: string;
  site_id: string;
  work_order_id: string;
  checkpoint_id: string;
  status: "done" | "skipped";
  reason: string | null;
  /** When the person recorded it, by their device's clock. */
  recorded_at: string;
  recorded_by: string;
  recorded_by_name: string;
  /** Their role on the work then, as Hum read it. */
  recorded_by_role: string;
  made_offline: boolean;
  /** Hum's arrival order; null while it is only on this phone. */
  sync_seq: number | null;
}

/** A checkpoint result body or sync change's fields. */
export interface CheckpointResultInput {
  checkpoint_id: string;
  status: "done" | "skipped";
  reason?: string;
  recorded_at?: string;
}

/** How a checkpoint shows on the work order. */
export type CheckpointShown =
  | "done"
  | "skipped"
  | "to_do"
  | "left_out"
  | "dropped";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CHECKPOINT_STATES: readonly string[] = ["active", "left_out", "dropped"];

const numberOf = (v: unknown): number | null => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
};
const timeOf = (v: unknown): string | null =>
  v instanceof Date ? v.toISOString() : typeof v === "string" ? v : null;
const text = (v: unknown): string | null => (typeof v === "string" ? v : null);

function readingsOf(raw: unknown): RouteStopReading[] | null {
  const list = typeof raw === "string" ? safeJson(raw) : raw;
  if (!Array.isArray(list)) return null;
  const out: RouteStopReading[] = [];
  for (const r of list) {
    if (
      !isObject(r) ||
      typeof r.meter_id !== "string" ||
      typeof r.required !== "boolean"
    )
      return null;
    out.push({ meter_id: r.meter_id, required: r.required });
  }
  return out;
}

function safeJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function workOrderCheckpointOf(
  row: unknown,
): WorkOrderCheckpoint | null {
  if (!isObject(row) || row.deleted_at) return null;
  const { id, site_id, work_order_id, asset_id, state } = row;
  const position = numberOf(row.position);
  const readings = readingsOf(row.readings ?? []);
  if (
    typeof id !== "string" ||
    typeof site_id !== "string" ||
    typeof work_order_id !== "string" ||
    typeof asset_id !== "string" ||
    typeof state !== "string" ||
    !CHECKPOINT_STATES.includes(state) ||
    position === null ||
    !readings
  )
    return null;
  return {
    id,
    site_id,
    work_order_id,
    position,
    asset_id,
    state: state as CheckpointState,
    readings,
  };
}

export function checkpointResultOf(row: unknown): CheckpointResult | null {
  if (!isObject(row)) return null;
  const { id, site_id, work_order_id, checkpoint_id, status } = row;
  const recorded = timeOf(row.recorded_at);
  const reason = text(row.reason);
  if (
    typeof id !== "string" ||
    typeof site_id !== "string" ||
    typeof work_order_id !== "string" ||
    typeof checkpoint_id !== "string" ||
    (status !== "done" && status !== "skipped") ||
    (status === "skipped") !== (reason !== null) ||
    recorded === null
  )
    return null;
  return {
    id,
    site_id,
    work_order_id,
    checkpoint_id,
    status,
    reason,
    recorded_at: recorded,
    recorded_by: text(row.created_by) ?? "",
    recorded_by_name: text(row.recorded_by_name) ?? "",
    recorded_by_role: text(row.recorded_by_role) ?? "",
    made_offline: row.made_offline === true,
    sync_seq: numberOf(row.sync_seq),
  };
}

const isTime = (v: unknown): v is string =>
  typeof v === "string" &&
  !Number.isNaN(new Date(v).getTime()) &&
  new Date(v).getUTCFullYear() >= 2000;

/** Why a skip's reason is refused, or null. */
export function checkpointReasonProblem(reason: string) {
  return moveReasonProblem(reason);
}

export function parseCheckpointResultInput(
  value: unknown,
): CheckpointResultInput | null {
  if (!isObject(value)) return null;
  const allowed = ["checkpoint_id", "status", "reason", "recorded_at"];
  if (Object.keys(value).some((k) => !allowed.includes(k))) return null;
  const { checkpoint_id, status, reason, recorded_at } = value;
  if (typeof checkpoint_id !== "string" || !UUID.test(checkpoint_id))
    return null;
  if (status !== "done" && status !== "skipped") return null;
  if (status === "done" && reason != null) return null;
  if (
    status === "skipped" &&
    (typeof reason !== "string" || checkpointReasonProblem(reason))
  )
    return null;
  if (recorded_at !== undefined && !isTime(recorded_at)) return null;
  return {
    checkpoint_id: checkpoint_id.toLowerCase(),
    status,
    ...(status === "skipped" ? { reason: (reason as string).trim() } : {}),
    ...(recorded_at !== undefined ? { recorded_at } : {}),
  };
}

/** The most stops a route holds. */
export const MAX_ROUTE_STOPS = 200;

export type RouteStopsRefusal = {
  field: "checkpoints";
  problem: string;
  /** The stop, from 0. */
  index?: number;
  /** The step or reading within it, from 0. */
  item?: number;
};

/**
 * A route's stops as a Planner sends them, stored trimmed, or why not: each
 * asset once, each meter once at its stop, the steps as an asset PM's, and
 * no more steps in all than one checklist holds.
 */
export function readRouteStops(
  value: unknown,
): RouteStop[] | RouteStopsRefusal {
  const refused = (problem: string, index?: number, item?: number) => ({
    field: "checkpoints" as const,
    problem,
    ...(index !== undefined && { index }),
    ...(item !== undefined && { item }),
  });
  if (!Array.isArray(value) || value.length === 0) return refused("invalid");
  if (value.length > MAX_ROUTE_STOPS) return refused("too_many_stops");
  const stops: RouteStop[] = [];
  const assets = new Set<string>();
  for (const [index, stop] of value.entries()) {
    if (
      !isObject(stop) ||
      Object.keys(stop).some(
        (k) => !["asset_id", "checklist", "readings"].includes(k),
      ) ||
      typeof stop.asset_id !== "string" ||
      !UUID.test(stop.asset_id)
    )
      return refused("invalid", index);
    const asset_id = stop.asset_id.toLowerCase();
    if (assets.has(asset_id)) return refused("asset_twice", index);
    assets.add(asset_id);
    const given = stop.checklist ?? [];
    const checklist =
      Array.isArray(given) && given.length === 0 ? [] : readPmChecklist(given);
    if (!Array.isArray(checklist))
      return refused(checklist.problem, index, checklist.index);
    const raw = stop.readings ?? [];
    if (!Array.isArray(raw)) return refused("invalid", index);
    const readings: RouteStopReading[] = [];
    for (const [item, reading] of raw.entries()) {
      if (
        !isObject(reading) ||
        Object.keys(reading).some(
          (k) => !["meter_id", "required"].includes(k),
        ) ||
        typeof reading.meter_id !== "string" ||
        !UUID.test(reading.meter_id) ||
        typeof reading.required !== "boolean"
      )
        return refused("invalid", index, item);
      const meter_id = reading.meter_id.toLowerCase();
      if (readings.some((r) => r.meter_id === meter_id))
        return refused("meter_twice", index, item);
      readings.push({ meter_id, required: reading.required });
    }
    stops.push({ asset_id, checklist, readings });
  }
  const steps = stops.reduce((n, stop) => n + stop.checklist.length, 0);
  if (steps > MAX_TEMPLATE_STEPS) return refused("too_many_steps");
  return stops;
}

/** Each checkpoint's counted result: the first to reach Hum. */
export function countedCheckpointResults(
  results: readonly CheckpointResult[],
): Map<string, CheckpointResult> {
  const ordered = [...results].sort(
    (a, b) =>
      (a.sync_seq ?? Number.MAX_SAFE_INTEGER) -
      (b.sync_seq ?? Number.MAX_SAFE_INTEGER),
  );
  const counted = new Map<string, CheckpointResult>();
  for (const r of ordered)
    if (!counted.has(r.checkpoint_id)) counted.set(r.checkpoint_id, r);
  return counted;
}

export function checkpointShown(
  checkpoint: Pick<WorkOrderCheckpoint, "id" | "state">,
  counted: ReadonlyMap<string, CheckpointResult>,
): CheckpointShown {
  if (checkpoint.state !== "active") return checkpoint.state;
  return counted.get(checkpoint.id)?.status ?? "to_do";
}

export interface RouteProgress {
  done: number;
  skipped: number;
  left_out: number;
  to_do: number;
  /** Every checkpoint still on the route: all but the dropped ones. */
  total: number;
  /** The first checkpoint in walking order still to do. */
  next: string | null;
}

export function routeProgress(
  checkpoints: readonly WorkOrderCheckpoint[],
  results: readonly CheckpointResult[],
): RouteProgress {
  const counted = countedCheckpointResults(results);
  const p: RouteProgress = {
    done: 0,
    skipped: 0,
    left_out: 0,
    to_do: 0,
    total: 0,
    next: null,
  };
  for (const c of [...checkpoints].sort((a, b) => a.position - b.position)) {
    const shown = checkpointShown(c, counted);
    if (shown === "dropped") continue;
    p.total += 1;
    p[shown] += 1;
    if (shown === "to_do" && p.next === null) p.next = c.id;
  }
  return p;
}

/**
 * Whether a work order has the checklist that close-out asks for (WO rule
 * 11): a step, or on a route its checkpoints (PM rule 1). The same rule as
 * the database's `hum_checklist_attached`. Give every step, with those of a
 * skipped or left-out stop.
 */
export function checklistAttached(
  steps: readonly ChecklistStep[],
  checkpoints: readonly WorkOrderCheckpoint[],
): boolean {
  return steps.length > 0 || checkpoints.length > 0;
}

/**
 * The steps that hold Complete and the sign-off: every step not at a
 * checkpoint, and those at an active checkpoint not skipped.
 */
export function stepsHoldingComplete<
  T extends Pick<ChecklistStep, "checkpoint_id">,
>(
  steps: readonly T[],
  checkpoints: readonly WorkOrderCheckpoint[],
  results: readonly CheckpointResult[],
): T[] {
  if (checkpoints.length === 0) return [...steps];
  const counted = countedCheckpointResults(results);
  const byId = new Map(checkpoints.map((c) => [c.id, c]));
  return steps.filter((s) => {
    if (s.checkpoint_id === undefined) return true;
    const c = byId.get(s.checkpoint_id);
    return (
      c !== undefined &&
      c.state === "active" &&
      counted.get(c.id)?.status !== "skipped"
    );
  });
}

/** What still keeps a checkpoint from Done: its blank required steps and readings. */
export interface CheckpointHeld {
  steps: string[];
  meters: string[];
}

export function checkpointHeld(
  checkpoint: Pick<WorkOrderCheckpoint, "id" | "readings">,
  steps: readonly Pick<ChecklistStep, "id" | "required" | "checkpoint_id">[],
  stepResults: readonly Pick<ChecklistResult, "step_id">[],
  readMeterIds: readonly string[],
): CheckpointHeld {
  const recorded = new Set(stepResults.map((r) => r.step_id));
  return {
    steps: steps
      .filter(
        (s) =>
          s.checkpoint_id === checkpoint.id &&
          s.required &&
          !recorded.has(s.id),
      )
      .map((s) => s.id),
    meters: checkpoint.readings
      .filter((r) => r.required && !readMeterIds.includes(r.meter_id))
      .map((r) => r.meter_id),
  };
}

export interface RouteOutcomeCount {
  on_time: number;
  early: number;
  late: number;
  skipped: number;
  overdue: number;
  /** Paused checkpoints, left out of compliance. */
  left_out: number;
  switched_off: number;
  /** Checkpoints that count: all but left out and switched off. */
  total: number;
}

/** A route cycle's checkpoints, counted for "5 of 7 on time · 1 early · 1 late". */
export function routeOutcomeCount(
  checkpoints: readonly PmCheckpointOutcome[],
): RouteOutcomeCount {
  const c: RouteOutcomeCount = {
    on_time: 0,
    early: 0,
    late: 0,
    skipped: 0,
    overdue: 0,
    left_out: 0,
    switched_off: 0,
    total: 0,
  };
  for (const cp of checkpoints) {
    if (cp.outcome === "paused") c.left_out += 1;
    else c[cp.outcome] += 1;
  }
  c.total = c.on_time + c.early + c.late + c.skipped + c.overdue;
  return c;
}

/** A route cycle outcome as the API gives it. */
export interface RouteOutcomeRow {
  cycle_index: number;
  due_on: string;
  ended_on: string;
  outcome: PmCycleOutcome;
  reason: string | null;
  work_order_id: string | null;
  checkpoints: PmCheckpointOutcome[];
}

/** An outcome the API gives, read for `pmCompliance(records, assetId)`. */
export function routeCycleRecordOf(row: RouteOutcomeRow): PmCycleRecord {
  return {
    cycle: row.cycle_index,
    due_day: pmDay(row.due_on),
    due_reading: null,
    governing: "time",
    time_share: null,
    meter_share: null,
    time_interval_days: null,
    meter_interval: null,
    outcome: row.outcome,
    cause: "work_order",
    reason: row.reason,
    day: pmDay(row.ended_on),
    reading: null,
    work_order: row.work_order_id !== null,
    checkpoints: row.checkpoints,
  };
}

/** A follow-up from a failed step at a checkpoint is for that checkpoint's asset. */
export function routeFollowUpAsset(
  step: Pick<ChecklistStep, "checkpoint_id">,
  checkpoints: readonly Pick<WorkOrderCheckpoint, "id" | "asset_id">[],
): string | null {
  if (step.checkpoint_id === undefined) return null;
  return checkpoints.find((c) => c.id === step.checkpoint_id)?.asset_id ?? null;
}

/** How a late checkpoint result is named in the review queue. */
export function checkpointReviewName(
  position: number,
  asset: { name: string; code: string },
): string {
  return t("session.routes.reviewName", {
    number: position,
    name: asset.name,
    code: asset.code,
  });
}
