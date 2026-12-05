import { isObject } from "./parse.ts";
import { isRole, type Role } from "./roles.ts";
import {
  isLocked,
  isWorkOrderStatus,
  nextStatus,
  stepperStatuses,
  type WorkOrderMove,
  type WorkOrderStatus,
} from "./work-order-lifecycle.ts";

/**
 * Work orders (#155): the record, its sub-types and status history as Hum
 * keeps them, the field rules both apps share, and the lists the web and
 * phone draw from them. A work order sits on an asset or on a location with
 * no asset; its code comes from Hum when it uploads.
 */

export const workTypes = [
  "breakdown",
  "corrective",
  "preventive",
  "inspection",
  "safety",
  "improvement",
] as const;
export type WorkType = (typeof workTypes)[number];

export const workTypeLabels: Record<WorkType, string> = {
  breakdown: "Breakdown",
  corrective: "Corrective",
  preventive: "Preventive",
  inspection: "Inspection",
  safety: "Safety",
  improvement: "Improvement",
};

export function isWorkType(value: unknown): value is WorkType {
  return (workTypes as readonly unknown[]).includes(value);
}

/** A company's sub-type, beneath one work type (WO rule 5). */
export interface WorkSubType {
  id: string;
  organisation_id: string;
  work_type: WorkType;
  name: string;
}

export interface WorkOrder {
  id: string;
  site_id: string;
  /** Null until it reaches Hum, which gives the code. */
  code: string | null;
  /** Null for work on a location with no asset. */
  asset_id: string | null;
  location_id: string;
  title: string;
  work_type: WorkType;
  sub_type_id: string | null;
  description: string | null;
  estimated_hours: number | null;
  status: WorkOrderStatus;
  /** ISO 8601, Hum's clock: when it entered its status. */
  status_since: string;
  created_by: string;
  created_at: string;
  version: number;
}

/** The fields a work order is made with. Its status starts at Approved (WO rule 24). */
export interface NewWorkOrder {
  asset_id: string | null;
  location_id: string;
  title: string;
  work_type: WorkType;
  sub_type_id: string | null;
  description: string | null;
  estimated_hours: number | null;
}

/** The fields a Planner edits after it is made. Where it is never changes. */
export const editableWorkOrderFields = [
  "title",
  "work_type",
  "sub_type_id",
  "description",
  "estimated_hours",
] as const;
export type EditableWorkOrderField = (typeof editableWorkOrderFields)[number];
export type WorkOrderChanges = Partial<
  Pick<NewWorkOrder, EditableWorkOrderField>
>;

export type WorkOrderEventKind =
  | "created"
  | "moved"
  | "moved_back"
  | "cancelled"
  | "closed"
  | "reopened";

/** One status a work order entered, kept for good (`work_order_event`). */
export interface WorkOrderEvent {
  id: string;
  site_id: string;
  work_order_id: string;
  kind: WorkOrderEventKind;
  from_status: WorkOrderStatus | null;
  to_status: WorkOrderStatus;
  reason: string | null;
  role: Role | null;
  company_role: boolean | null;
  actor_name: string;
  /** When the device made it; null when made on the web. */
  made_at: string | null;
  made_offline: boolean;
  /** When Hum received it. */
  created_at: string;
}

export const WORK_ORDER_REFUSALS = [
  "work_order_status_changed",
  "work_order_locked",
  "work_order_move_invalid",
  "work_order_reason_required",
  "work_order_start_status",
  "work_order_asset_missing",
  "work_order_asset_retired",
  "work_order_location_missing",
  "work_order_sub_type_invalid",
  "work_order_place_fixed",
  "work_order_kept",
] as const;
export type WorkOrderRefusal = (typeof WORK_ORDER_REFUSALS)[number];

export function isWorkOrderRefusal(value: unknown): value is WorkOrderRefusal {
  return (WORK_ORDER_REFUSALS as readonly unknown[]).includes(value);
}

export type WorkOrderField =
  | "title"
  | "description"
  | "estimated_hours"
  | "reason";
export type WorkOrderProblem = "blank" | "too_long" | "not_hours";

export type WorkOrderError =
  | { error: "not_found" }
  | { error: "role_refused" }
  | { error: "bad_request" }
  /** A create's id is another work order, or this person's with other fields. */
  | { error: "id_taken" }
  | { error: "invalid"; field: WorkOrderField; problem: WorkOrderProblem }
  | { error: WorkOrderRefusal };

export const MAX_WORK_ORDER_TITLE_LENGTH = 200;
export const MAX_WORK_ORDER_DESCRIPTION_LENGTH = 4000;
export const MAX_ESTIMATED_HOURS = 9999;

function chars(text: string): number {
  return [...text].length;
}

/** Required, at most 200 characters once trimmed. */
export function titleProblem(title: string): WorkOrderProblem | null {
  const trimmed = title.trim();
  if (trimmed === "") return "blank";
  return chars(trimmed) > MAX_WORK_ORDER_TITLE_LENGTH ? "too_long" : null;
}

/** Optional; blank is none. */
export function descriptionProblem(
  text: string | null,
): WorkOrderProblem | null {
  return chars((text ?? "").trim()) > MAX_WORK_ORDER_DESCRIPTION_LENGTH
    ? "too_long"
    : null;
}

/** Text as stored: trimmed, null when blank. */
export function optionalText(text: string | null): string | null {
  const trimmed = (text ?? "").trim();
  return trimmed === "" ? null : trimmed;
}

const HOURS = /^\d{1,4}(?:[.,]\d{1,2})?$/;

/** What a person typed for the estimate: blank, or hours above 0 with up to 2 decimals. */
export function estimateProblem(typed: string): WorkOrderProblem | null {
  const trimmed = typed.trim();
  if (trimmed === "") return null;
  const hours = Number(trimmed.replace(",", "."));
  return HOURS.test(trimmed) && hours > 0 && hours <= MAX_ESTIMATED_HOURS
    ? null
    : "not_hours";
}

/** The estimate as stored, from what a person typed (checked first). */
export function estimateValue(typed: string): number | null {
  const trimmed = typed.trim();
  return trimmed === "" ? null : Number(trimmed.replace(",", "."));
}

/** An estimate Hum holds, checked again at its boundary. */
export function hoursProblem(hours: number | null): WorkOrderProblem | null {
  if (hours === null) return null;
  return Number.isFinite(hours) &&
    hours > 0 &&
    hours <= MAX_ESTIMATED_HOURS &&
    Math.round(hours * 100) === hours * 100
    ? null
    : "not_hours";
}

/** `2.5 h`, as the plan block shows it. */
export function hoursText(hours: number): string {
  return `${Number(hours.toFixed(2))} h`;
}

/** The first problem in a work order's fields, so a form can say which. */
export function workOrderFieldsProblem(
  fields: WorkOrderChanges,
): { field: WorkOrderField; problem: WorkOrderProblem } | null {
  if (fields.title !== undefined) {
    const problem = titleProblem(fields.title);
    if (problem) return { field: "title", problem };
  }
  if (fields.description !== undefined) {
    const problem = descriptionProblem(fields.description);
    if (problem) return { field: "description", problem };
  }
  if (fields.estimated_hours !== undefined) {
    const problem = hoursProblem(fields.estimated_hours);
    if (problem) return { field: "estimated_hours", problem };
  }
  return null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (v: unknown): string | null => (typeof v === "string" ? v : null);
const id = (v: unknown): string | null =>
  typeof v === "string" && UUID.test(v) ? v.toLowerCase() : null;
const time = (v: unknown): string | null => {
  if (v instanceof Date) return v.toISOString();
  return typeof v === "string" && !Number.isNaN(Date.parse(v))
    ? new Date(v).toISOString()
    : null;
};
const hours = (v: unknown): number | null => {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};

/** A work order from a sync row or an API answer, or null when it isn't one. */
export function workOrderOf(row: unknown): WorkOrder | null {
  if (!isObject(row)) return null;
  const orderId = id(row.id);
  const site = id(row.site_id);
  const location = id(row.location_id);
  const title = text(row.title);
  const createdBy = text(row.created_by);
  const createdAt = time(row.created_at);
  const since = time(row.status_since);
  if (
    !orderId ||
    !site ||
    !location ||
    title === null ||
    !isWorkType(row.work_type) ||
    !isWorkOrderStatus(row.status) ||
    !createdBy ||
    !createdAt ||
    !since
  )
    return null;
  const code = text(row.code);
  return {
    id: orderId,
    site_id: site,
    code: code === "" ? null : code,
    asset_id: id(row.asset_id),
    location_id: location,
    title,
    work_type: row.work_type,
    sub_type_id: id(row.sub_type_id),
    description: text(row.description),
    estimated_hours: hours(row.estimated_hours),
    status: row.status,
    status_since: since,
    created_by: createdBy,
    created_at: createdAt,
    version: typeof row.version === "number" ? row.version : 0,
  };
}

const EVENT_KINDS: readonly WorkOrderEventKind[] = [
  "created",
  "moved",
  "moved_back",
  "cancelled",
  "closed",
  "reopened",
];

/** A status event from a sync row or an API answer, or null when it isn't one. */
export function workOrderEventOf(row: unknown): WorkOrderEvent | null {
  if (!isObject(row)) return null;
  const kind = EVENT_KINDS.find((k) => k === row.kind);
  const eventId = id(row.id);
  const site = id(row.site_id);
  const order = id(row.work_order_id);
  const actor = text(row.actor_name);
  const at = time(row.created_at);
  if (
    !kind ||
    !eventId ||
    !site ||
    !order ||
    actor === null ||
    !at ||
    !isWorkOrderStatus(row.to_status)
  )
    return null;
  const role = text(row.role);
  return {
    id: eventId,
    site_id: site,
    work_order_id: order,
    kind,
    from_status: isWorkOrderStatus(row.from_status) ? row.from_status : null,
    to_status: row.to_status,
    reason: text(row.reason),
    role: role !== null && isRole(role) ? role : null,
    company_role:
      typeof row.company_role === "boolean" ? row.company_role : null,
    actor_name: actor,
    made_at: time(row.made_at),
    made_offline: row.made_offline === true,
    created_at: at,
  };
}

/** A sub-type from a sync row or an API answer, or null when it isn't one. */
export function workSubTypeOf(row: unknown): WorkSubType | null {
  if (!isObject(row) || row.deleted_at) return null;
  const subId = id(row.id);
  const org = id(row.organisation_id);
  const name = text(row.name);
  if (!subId || !org || name === null || !isWorkType(row.work_type))
    return null;
  return { id: subId, organisation_id: org, work_type: row.work_type, name };
}

function listOf<T>(
  value: unknown,
  read: (row: unknown) => T | null,
): T[] | null {
  if (!Array.isArray(value)) return null;
  const items = value.map(read);
  return items.every((x) => x !== null) ? (items as T[]) : null;
}

/** `GET /api/sites/:siteId/work-orders`: every work order at the site, and the company's sub-types. */
export interface WorkOrdersView {
  work_orders: WorkOrder[];
  sub_types: WorkSubType[];
}

export function parseWorkOrdersView(body: unknown): WorkOrdersView | null {
  if (!isObject(body)) return null;
  const orders = listOf(body.work_orders, workOrderOf);
  const subTypes = listOf(body.sub_types, workSubTypeOf);
  return orders && subTypes
    ? { work_orders: orders, sub_types: subTypes }
    : null;
}

/** `GET /api/work-orders/:id`: the work order and its status history, oldest first. */
export interface WorkOrderDetail {
  work_order: WorkOrder;
  events: WorkOrderEvent[];
}

export function parseWorkOrderDetail(body: unknown): WorkOrderDetail | null {
  if (!isObject(body)) return null;
  const order = workOrderOf(body.work_order);
  const events = listOf(body.events, workOrderEventOf);
  return order && events ? { work_order: order, events } : null;
}

/**
 * `GET /api/assets/:id/work-orders`: the work on an asset and its child
 * assets (Scope row "Assets"), and how many child assets that includes.
 */
export interface AssetWorkView {
  work_orders: WorkOrder[];
  child_assets: number;
  /** A Cancelled work order's reason, by work order id (DESIGN `144-14`). */
  cancel_reasons: Record<string, string>;
}

export function parseAssetWorkView(body: unknown): AssetWorkView | null {
  if (
    !isObject(body) ||
    typeof body.child_assets !== "number" ||
    !isObject(body.cancel_reasons)
  )
    return null;
  const orders = listOf(body.work_orders, workOrderOf);
  const reasons = Object.entries(body.cancel_reasons);
  if (!orders || reasons.some(([, r]) => typeof r !== "string")) return null;
  return {
    work_orders: orders,
    child_assets: body.child_assets,
    cancel_reasons: Object.fromEntries(reasons) as Record<string, string>,
  };
}

/** Open work first by where it is in its life, then the newest. */
const OPEN_ORDER: readonly WorkOrderStatus[] = [
  "in_progress",
  "scheduled",
  "planned",
  "approved",
  "requested",
  "on_hold",
  "complete",
];

const byCodeNewest = (a: WorkOrder, b: WorkOrder) =>
  (b.code ?? "￿").length - (a.code ?? "￿").length ||
  (b.code ?? "￿").localeCompare(a.code ?? "￿") ||
  b.created_at.localeCompare(a.created_at);

/**
 * The two lists (WO rule 1): open work, and Closed and Cancelled, which
 * never mix into open. Open is ordered by status, then newest; Closed and
 * Cancelled by when they got there, newest first.
 */
export function workOrderLists<W extends WorkOrder>(
  orders: readonly W[],
): { open: W[]; closed: W[] } {
  const rank = (w: W) => OPEN_ORDER.indexOf(w.status);
  return {
    open: orders
      .filter((w) => !isLocked(w.status))
      .sort((a, b) => rank(a) - rank(b) || byCodeNewest(a, b)),
    closed: orders
      .filter((w) => isLocked(w.status))
      .sort(
        (a, b) =>
          b.status_since.localeCompare(a.status_since) || byCodeNewest(a, b),
      ),
  };
}

/** Work orders matching a search by code or title, from 1 character. */
export function searchWorkOrders<W extends WorkOrder>(
  orders: readonly W[],
  query: string,
): W[] {
  const q = query.trim().toLowerCase();
  if (q === "") return [...orders];
  return orders.filter(
    (w) =>
      w.title.toLowerCase().includes(q) ||
      (w.code ?? "").toLowerCase().includes(q),
  );
}

/** The sub-types a work type offers, by name. */
export function subTypesFor(
  subTypes: readonly WorkSubType[],
  workType: WorkType,
): WorkSubType[] {
  return subTypes
    .filter((s) => s.work_type === workType)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** `<Work type> · <Sub-type>`, as the header and rows show it. */
export function workTypeLine(
  order: Pick<WorkOrder, "work_type" | "sub_type_id">,
  subTypes: readonly WorkSubType[],
): string {
  const sub = subTypes.find((s) => s.id === order.sub_type_id);
  return sub
    ? `${workTypeLabels[order.work_type]} · ${sub.name}`
    : workTypeLabels[order.work_type];
}

/**
 * When an event happened (Foundation rule 13): the device's time, unless it
 * is later than when Hum received it.
 */
export function eventTime(
  event: Pick<WorkOrderEvent, "made_at" | "created_at">,
): string {
  return event.made_at !== null && event.made_at < event.created_at
    ? event.made_at
    : event.created_at;
}

const oldestFirst = (a: WorkOrderEvent, b: WorkOrderEvent) =>
  eventTime(a).localeCompare(eventTime(b)) ||
  a.created_at.localeCompare(b.created_at) ||
  a.id.localeCompare(b.id);

function lastWhere<T>(
  items: readonly T[],
  test: (item: T) => boolean,
): T | null {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i] as T;
    if (test(item)) return item;
  }
  return null;
}

export interface StepperStep {
  status: WorkOrderStatus;
  state: "done" | "current" | "future";
  /** When it last entered this step; null for a future step. */
  at: string | null;
}

/**
 * The stepper `Approved → … → Closed` (DESIGN #144): steps up to the
 * current one carry the date they were last entered; later steps are
 * future, so a move back or a reopen clears them. A Cancelled work order
 * shows where it was when it was cancelled, with no current step.
 */
export function stepperOf(
  status: WorkOrderStatus,
  events: readonly WorkOrderEvent[],
): StepperStep[] {
  const ordered = [...events].sort(oldestFirst);
  const cancelled = status === "cancelled";
  const reached = cancelled
    ? (lastWhere(ordered, (e) => e.kind === "cancelled")?.from_status ?? null)
    : status;
  const index = reached === null ? -1 : stepperStatuses.indexOf(reached);
  return stepperStatuses.map((step, i) => {
    const entered = lastWhere(ordered, (e) => e.to_status === step);
    if (i < index || (cancelled && i === index))
      return {
        status: step,
        state: "done",
        at: entered ? eventTime(entered) : null,
      };
    if (i === index)
      return {
        status: step,
        state: "current",
        at: entered ? eventTime(entered) : null,
      };
    return { status: step, state: "future", at: null };
  });
}

/** The status history, oldest first, as the dated history line reads it. */
export function historyOf(events: readonly WorkOrderEvent[]): WorkOrderEvent[] {
  return [...events].sort(oldestFirst);
}

/** The event that put a work order in its status now, if Hum has it. */
export function latestEvent(
  events: readonly WorkOrderEvent[],
): WorkOrderEvent | null {
  return historyOf(events).at(-1) ?? null;
}

/**
 * The work an asset page lists (Scope row "Assets", DESIGN `144-14`): open
 * work and work history (Closed and Cancelled), on the asset and on the
 * child assets `below` names.
 */
export function assetWork<W extends WorkOrder>(
  orders: readonly W[],
  assetIds: ReadonlySet<string>,
): { open: W[]; history: W[] } {
  const lists = workOrderLists(
    orders.filter((w) => w.asset_id !== null && assetIds.has(w.asset_id)),
  );
  return { open: lists.open, history: lists.closed };
}

/** Who a phone shows as making its own queued moves. */
export interface WorkOrderActor {
  name: string;
  role: Role | null;
}

/**
 * What a phone shows before Hum answers: each queued move applied in order
 * to its copy, the way the server will, with a status event made on the
 * device. A move that no longer fits what the phone holds is skipped; Hum
 * will refuse it, and the work order shows Needs review.
 */
export function applyWorkOrderMoves<W extends WorkOrder>(
  orders: readonly W[],
  moves: readonly {
    work_order_id: string;
    change_id: string;
    move: WorkOrderMove;
    at: string;
  }[],
  actor: WorkOrderActor,
): { orders: W[]; events: WorkOrderEvent[] } {
  const byId = new Map(orders.map((w) => [w.id, { ...w }]));
  const events: WorkOrderEvent[] = [];
  for (const { work_order_id, change_id, move, at } of moves) {
    const order = byId.get(work_order_id);
    if (!order || order.status !== move.from) continue;
    const to = nextStatus(order.status, move.kind)?.to;
    if (!to) continue;
    events.push({
      id: change_id,
      site_id: order.site_id,
      work_order_id,
      kind: eventKindOf(order.status, to),
      from_status: order.status,
      to_status: to,
      reason: "reason" in move ? move.reason.trim() : null,
      role: actor.role,
      company_role: actor.role === null ? null : false,
      actor_name: actor.name,
      made_at: at,
      made_offline: true,
      created_at: at,
    });
    order.status = to;
    order.status_since = at;
  }
  return {
    orders: orders.map((w) => byId.get(w.id) as W),
    events,
  };
}

/** The kind of event a status change makes, as `work_order_event` names it. */
export function eventKindOf(
  from: WorkOrderStatus,
  to: WorkOrderStatus,
): WorkOrderEventKind {
  if (to === "cancelled") return "cancelled";
  if (to === "closed") return "closed";
  if (from === "closed") return "reopened";
  const back = stepperStatuses.indexOf(to) < stepperStatuses.indexOf(from);
  return back ? "moved_back" : "moved";
}

/** The New and Edit work order form as a person types it, on web and phone alike. */
export interface WorkOrderDraft {
  on: "asset" | "location";
  asset_id: string | null;
  location_id: string | null;
  work_type: WorkType;
  sub_type_id: string | null;
  /** The estimate as typed, in hours. */
  hours: string;
  title: string;
  description: string;
}

export function emptyDraft(
  start: Partial<WorkOrderDraft> = {},
): WorkOrderDraft {
  return {
    on: "asset",
    asset_id: null,
    location_id: null,
    work_type: "corrective",
    sub_type_id: null,
    hours: "",
    title: "",
    description: "",
    ...start,
  };
}

export function draftOf(order: WorkOrder): WorkOrderDraft {
  return {
    on: order.asset_id ? "asset" : "location",
    asset_id: order.asset_id,
    location_id: order.location_id,
    work_type: order.work_type,
    sub_type_id: order.sub_type_id,
    hours: order.estimated_hours === null ? "" : String(order.estimated_hours),
    title: order.title,
    description: order.description ?? "",
  };
}

export type DraftProblems = Partial<{
  place: "missing";
  title: WorkOrderProblem;
  hours: WorkOrderProblem;
  description: WorkOrderProblem;
}>;

/** What a draft would be refused for, in the order a person reads the form. */
export function draftProblems(
  draft: WorkOrderDraft,
  editing: boolean,
): DraftProblems {
  const problems: DraftProblems = {};
  if (!editing && (draft.on === "asset" ? !draft.asset_id : !draft.location_id))
    problems.place = "missing";
  const title = titleProblem(draft.title);
  if (title) problems.title = title;
  const hours = estimateProblem(draft.hours);
  if (hours) problems.hours = hours;
  const description = descriptionProblem(draft.description);
  if (description) problems.description = description;
  return problems;
}

/** A draft with another work type; its sub-type stays only while it sits under that type. */
export function withWorkType(
  draft: WorkOrderDraft,
  workType: WorkType,
  subTypes: readonly { id: string; work_type: WorkType }[],
): WorkOrderDraft {
  const keeps = subTypes.some(
    (s) => s.id === draft.sub_type_id && s.work_type === workType,
  );
  return {
    ...draft,
    work_type: workType,
    sub_type_id: keeps ? draft.sub_type_id : null,
  };
}

/** The fields a draft sets, as Hum stores them. */
export function draftFields(
  draft: WorkOrderDraft,
): Pick<NewWorkOrder, EditableWorkOrderField> {
  return {
    title: draft.title.trim(),
    work_type: draft.work_type,
    sub_type_id: draft.sub_type_id,
    description: optionalText(draft.description),
    estimated_hours: estimateValue(draft.hours),
  };
}

/** Only the fields the person changed, so an edit never writes what it didn't touch. */
export function draftChanges(
  draft: WorkOrderDraft,
  order: WorkOrder,
): WorkOrderChanges {
  return Object.fromEntries(
    Object.entries(draftFields(draft)).filter(
      ([field, value]) => order[field as keyof WorkOrder] !== value,
    ),
  ) as WorkOrderChanges;
}
