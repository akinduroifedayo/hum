import { isObject } from "./parse.ts";
import { isClock, isDay } from "./schedule.ts";
import {
  isWorkOrderStatus,
  moveReasonProblem,
  type WorkOrderStatus,
} from "./work-order-lifecycle.ts";

export interface PmRecoveryPlace {
  day: string;
  shift_id: string;
  /** `HH:MM` at the site; null leaves the start time unset. */
  start_time: string | null;
}

/** What the Planner asks of every selected work order. An absent field stays as it is. */
export type PmRecoveryChange =
  | { kind: "plan" }
  | {
      kind: "edit";
      lead_id?: string | null;
      crew_id?: string | null;
      place?: PmRecoveryPlace;
    };

export interface PmRecoveryPlan {
  status: WorkOrderStatus;
  lead_id: string | null;
  crew_id: string | null;
  scheduled_day: string | null;
  scheduled_shift_id: string | null;
  scheduled_start_time: string | null;
}

export interface PmRecoveryReviewRow {
  /** No number or title for work its reader can't see at this site. */
  work_order: {
    id: string;
    number: string | null;
    title: string | null;
    version: number;
  };
  before: PmRecoveryPlan | null;
  after: PmRecoveryPlan | null;
  /** Why the change can't be made to this work order, in words. */
  problem: string | null;
  /** The new day is past the on-time window: a warning, never a refusal. */
  after_window: boolean;
  /** The new day is in a locked week that didn't plan this work. */
  outside_baseline: boolean;
  /** The change touches a locked week, so it needs a reason. */
  needs_reason: boolean;
  /** Readiness checks still not met, in words. */
  unmet: string[];
}

/** One crew's planned hours on a day and shift, before and after the change. */
export interface PmRecoveryLoad {
  day: string;
  shift_id: string;
  crew_id: string | null;
  before: number;
  after: number;
  available: number;
}

export interface PmRecoveryReview {
  rows: PmRecoveryReviewRow[];
  loads: PmRecoveryLoad[];
}

export interface PmRecoveryReviewRequest {
  work_order_ids: string[];
  change: PmRecoveryChange;
}

export interface PmRecoveryConfirm {
  /** Each work order with the version its review showed. */
  orders: { work_order_id: string; version: number }[];
  change: PmRecoveryChange;
  reason: string | null;
}

export interface PmRecoverySaved {
  saved: number;
}

/** A refused confirm. Nothing was saved; `review` is how things stand now. */
export interface PmRecoveryRefusal {
  error: string;
  /** The work orders that changed since the review. */
  stale: string[];
  review: PmRecoveryReview | null;
}

const PLAN_FIELDS = [
  "status",
  "lead_id",
  "crew_id",
  "scheduled_day",
  "scheduled_shift_id",
  "scheduled_start_time",
] as const;

/** Whether the reviewed change would alter this work order at all. */
export function pmRecoveryChanged(
  row: Pick<PmRecoveryReviewRow, "before" | "after">,
): boolean {
  const { before, after } = row;
  return (
    before !== null &&
    after !== null &&
    PLAN_FIELDS.some((field) => before[field] !== after[field])
  );
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const idOf = (value: unknown): string | null =>
  typeof value === "string" && UUID.test(value) ? value.toLowerCase() : null;
const isVersion = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0;
const onlyKeys = (value: object, keys: readonly string[]) =>
  Object.keys(value).every((key) => keys.includes(key));

function readPlace(value: unknown): PmRecoveryPlace | null {
  if (!isObject(value) || !onlyKeys(value, ["day", "shift_id", "start_time"]))
    return null;
  const { day, start_time } = value;
  const shift_id = idOf(value.shift_id);
  if (!isDay(day) || !shift_id) return null;
  if (start_time !== null && !isClock(start_time)) return null;
  return { day, shift_id, start_time };
}

function readChange(value: unknown): PmRecoveryChange | null {
  if (!isObject(value)) return null;
  if (value.kind === "plan")
    return onlyKeys(value, ["kind"]) ? { kind: "plan" } : null;
  if (
    value.kind !== "edit" ||
    !onlyKeys(value, ["kind", "lead_id", "crew_id", "place"])
  )
    return null;
  const change: PmRecoveryChange = { kind: "edit" };
  for (const field of ["lead_id", "crew_id"] as const) {
    const given = value[field];
    if (given === undefined) continue;
    const id = idOf(given);
    if (given !== null && !id) return null;
    change[field] = id;
  }
  if (value.place !== undefined) {
    const place = readPlace(value.place);
    if (!place) return null;
    change.place = place;
  }
  return Object.keys(change).length > 1 ? change : null;
}

const distinct = (ids: readonly string[]) =>
  ids.length > 0 && new Set(ids).size === ids.length;

/** The review body, or null unless every id is well formed and named once. */
export function readPmRecoveryReviewRequest(
  body: unknown,
): PmRecoveryReviewRequest | null {
  if (!isObject(body) || !Array.isArray(body.work_order_ids)) return null;
  const ids = body.work_order_ids.flatMap((id) => idOf(id) ?? []);
  const change = readChange(body.change);
  return change && ids.length === body.work_order_ids.length && distinct(ids)
    ? { work_order_ids: ids, change }
    : null;
}

/** The confirm body, with a blank reason read as none. */
export function readPmRecoveryConfirm(body: unknown): PmRecoveryConfirm | null {
  if (!isObject(body) || !Array.isArray(body.orders)) return null;
  const orders = body.orders.flatMap((order) => {
    if (!isObject(order)) return [];
    const work_order_id = idOf(order.work_order_id);
    return work_order_id && isVersion(order.version)
      ? [{ work_order_id, version: order.version }]
      : [];
  });
  const change = readChange(body.change);
  const { reason } = body;
  if (reason !== null && typeof reason !== "string") return null;
  if (reason !== null && moveReasonProblem(reason) === "too_long") return null;
  return change &&
    orders.length === body.orders.length &&
    distinct(orders.map((order) => order.work_order_id))
    ? { orders, change, reason: reason?.trim() || null }
    : null;
}

function bad(what: string): never {
  throw new Error(`pm recovery plan: ${what}`);
}

const obj = (value: unknown, what: string) =>
  isObject(value) ? value : bad(what);
const list = (value: unknown, what: string): unknown[] =>
  Array.isArray(value) ? value : bad(what);
const str = (value: unknown, what: string): string =>
  typeof value === "string" ? value : bad(what);
const optStr = (value: unknown, what: string) =>
  value === null ? null : str(value, what);
const num = (value: unknown, what: string): number =>
  typeof value === "number" && Number.isFinite(value) ? value : bad(what);
const bool = (value: unknown, what: string): boolean =>
  typeof value === "boolean" ? value : bad(what);

function parsePlan(value: unknown): PmRecoveryPlan | null {
  if (value === null) return null;
  const plan = obj(value, "plan");
  return {
    status: isWorkOrderStatus(plan.status) ? plan.status : bad("status"),
    lead_id: optStr(plan.lead_id, "lead_id"),
    crew_id: optStr(plan.crew_id, "crew_id"),
    scheduled_day: optStr(plan.scheduled_day, "scheduled_day"),
    scheduled_shift_id: optStr(plan.scheduled_shift_id, "scheduled_shift_id"),
    scheduled_start_time: optStr(
      plan.scheduled_start_time,
      "scheduled_start_time",
    ),
  };
}

function parseRow(value: unknown): PmRecoveryReviewRow {
  const row = obj(value, "row");
  const order = obj(row.work_order, "work_order");
  return {
    work_order: {
      id: str(order.id, "work_order.id"),
      number: optStr(order.number, "work_order.number"),
      title: optStr(order.title, "work_order.title"),
      version: num(order.version, "work_order.version"),
    },
    before: parsePlan(row.before),
    after: parsePlan(row.after),
    problem: optStr(row.problem, "problem"),
    after_window: bool(row.after_window, "after_window"),
    outside_baseline: bool(row.outside_baseline, "outside_baseline"),
    needs_reason: bool(row.needs_reason, "needs_reason"),
    unmet: list(row.unmet, "unmet").map((label) => str(label, "unmet")),
  };
}

function parseLoad(value: unknown): PmRecoveryLoad {
  const load = obj(value, "load");
  return {
    day: str(load.day, "load.day"),
    shift_id: str(load.shift_id, "load.shift_id"),
    crew_id: optStr(load.crew_id, "load.crew_id"),
    before: num(load.before, "load.before"),
    after: num(load.after, "load.after"),
    available: num(load.available, "load.available"),
  };
}

/** A review, checked once where it arrives. Throws on any other shape. */
export function parsePmRecoveryReview(body: unknown): PmRecoveryReview {
  const review = obj(body, "review");
  return {
    rows: list(review.rows, "rows").map(parseRow),
    loads: list(review.loads, "loads").map(parseLoad),
  };
}

export function parsePmRecoverySaved(body: unknown): PmRecoverySaved {
  return { saved: num(obj(body, "answer").saved, "saved") };
}

/** A refusal by name, or null when the body isn't one of Hum's. */
export function parsePmRecoveryRefusal(
  body: unknown,
): PmRecoveryRefusal | null {
  if (!isObject(body) || typeof body.error !== "string") return null;
  try {
    return {
      error: body.error,
      stale: Array.isArray(body.stale)
        ? body.stale.map((id) => str(id, "stale"))
        : [],
      review: isObject(body.review) ? parsePmRecoveryReview(body.review) : null,
    };
  } catch {
    return null;
  }
}
