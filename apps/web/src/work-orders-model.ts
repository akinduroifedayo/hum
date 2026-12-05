import {
  type Action,
  allowedMoves,
  descriptionProblem,
  estimateProblem,
  estimateValue,
  isLocked,
  optionalText,
  searchWorkOrders,
  titleProblem,
  type WorkOrder,
  type WorkOrderChanges,
  type WorkOrderDetail,
  type WorkOrderMoveKind,
  type WorkOrderStatus,
  type WorkOrdersView,
  type WorkType,
  workOrderLists,
} from "@hum/session";
import type { CreateWorkOrder, WorkOrdersFailure } from "./work-orders-api.ts";
import { workOrdersCopy as words } from "./work-orders-copy.ts";

/**
 * The web's work order screens (#155, DESIGN #144) as plain logic: the
 * queue and list, the status pill and the moves a person sees, the saved
 * copy kept while Hum doesn't answer, and the New work order form.
 */

export type WorkOrderView = "open" | "closed";

/** The rows a list or queue shows, with the counts its views and header carry. */
export function queueOf<W extends WorkOrder>(
  orders: readonly W[],
  view: WorkOrderView,
  query: string,
): { rows: W[]; total: number; open: number; closed: number } {
  const lists = workOrderLists(orders);
  const all = view === "open" ? lists.open : lists.closed;
  return {
    rows: searchWorkOrders(all, query),
    total: all.length,
    open: lists.open.length,
    closed: lists.closed.length,
  };
}

/** The status pill's look (DESIGN #144): neutral outline, cobalt, amber, a check, or a lock. */
export type StatusTone = "outline" | "cobalt" | "amber" | "check" | "lock";

export function statusTone(status: WorkOrderStatus): StatusTone {
  switch (status) {
    case "in_progress":
      return "cobalt";
    case "on_hold":
      return "amber";
    case "complete":
      return "check";
    case "cancelled":
      return "lock";
    default:
      return "outline";
  }
}

const parts = (
  iso: string,
  timeZone: string,
  options: Intl.DateTimeFormatOptions,
): Record<string, string> =>
  Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone, hourCycle: "h23", ...options })
      .formatToParts(new Date(iso))
      .map((p) => [p.type, p.value]),
  );

/** `Thu 3 Dec, 09:12`, in the site's time zone. */
export function dayTime(iso: string, timeZone: string): string {
  const p = parts(iso, timeZone, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${p.weekday} ${p.day} ${p.month}, ${p.hour}:${p.minute}`;
}

/** `1 Dec 09:12`, the stepper's and history line's mono date. */
export function stepTime(iso: string, timeZone: string): string {
  const p = parts(iso, timeZone, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${p.day} ${p.month} ${p.hour}:${p.minute}`;
}

/** `08:12`, or `08:12:06` with seconds. */
export function clockTime(
  iso: string,
  timeZone: string,
  seconds = false,
): string {
  const p = parts(iso, timeZone, {
    hour: "2-digit",
    minute: "2-digit",
    ...(seconds ? { second: "2-digit" } : {}),
  });
  return seconds
    ? `${p.hour}:${p.minute}:${p.second}`
    : `${p.hour}:${p.minute}`;
}

export interface MoveOption {
  kind: WorkOrderMoveKind;
  to: WorkOrderStatus;
  /** A move that asks a reason or a confirmation opens a dialog. */
  asks: boolean;
  label: string;
  effect: string;
}

const ASKS: ReadonlySet<WorkOrderMoveKind> = new Set([
  "close",
  "back",
  "cancel",
  "reopen",
]);

/**
 * The Change status rows a person sees (`144-05`): only the moves their
 * roles allow here, forward first, then back and cancel. A role that may
 * not move it sees none (hide, never grey out).
 */
export function moveOptions(
  status: WorkOrderStatus,
  may: (action: Action) => boolean,
): MoveOption[] {
  return allowedMoves(status, may)
    .filter((m) => m.kind !== "reopen")
    .map((m) => ({
      kind: m.kind,
      to: m.to,
      asks: ASKS.has(m.kind),
      label:
        m.kind === "back"
          ? words.backTo(m.to)
          : m.kind === "cancel"
            ? words.cancelWorkOrderAction
            : (statusLabel(m.to) ?? m.to),
      effect:
        m.kind === "back"
          ? words.requiresReason
          : m.kind === "cancel"
            ? words.cancelEffect
            : (words.forward[m.to] ?? ""),
    }));
}

/** Whether a Closed work order shows `Reopen…` to this person instead of Change status. */
export function mayReopen(
  status: WorkOrderStatus,
  may: (action: Action) => boolean,
): boolean {
  return allowedMoves(status, may).some((m) => m.kind === "reopen");
}

function statusLabel(status: WorkOrderStatus): string | undefined {
  return {
    requested: "Requested",
    approved: "Approved",
    planned: "Planned",
    scheduled: "Scheduled",
    in_progress: "In progress",
    on_hold: "On hold",
    complete: "Complete",
    closed: "Closed",
    cancelled: "Cancelled",
  }[status];
}

/** A dialog the page holds open. */
export type WorkOrderDialog =
  | { kind: "new" }
  | { kind: "edit"; id: string }
  | {
      kind: "back" | "cancel" | "close" | "reopen";
      id: string;
      from: WorkOrderStatus;
      to: WorkOrderStatus;
    };

/**
 * One work order's page as Hum last answered it. A failed refresh keeps the
 * copy it had and says how old it is (`144-39`); with nothing yet, the page
 * says it couldn't open it (`144-40`).
 */
export type DetailState =
  | { kind: "loading" }
  | { kind: "loaded"; detail: WorkOrderDetail; at: string }
  | {
      kind: "stale";
      detail: WorkOrderDetail;
      at: string;
      failure: WorkOrdersFailure;
    }
  | { kind: "failed"; failure: WorkOrdersFailure; tried: string };

export function detailAfter(
  was: DetailState | undefined,
  result:
    | { ok: true; value: WorkOrderDetail }
    | { ok: false; error: WorkOrdersFailure },
  now: string,
): DetailState {
  if (result.ok) return { kind: "loaded", detail: result.value, at: now };
  if (result.error.error === "not_found")
    return { kind: "failed", failure: result.error, tried: now };
  if (was?.kind === "loaded" || was?.kind === "stale")
    return {
      kind: "stale",
      detail: was.detail,
      at: was.at,
      failure: result.error,
    };
  return { kind: "failed", failure: result.error, tried: now };
}

/** The detail a page shows: Hum's last answer, or the queue's row until one comes. */
export function shownDetail(
  state: DetailState | undefined,
  row: WorkOrder | undefined,
): WorkOrderDetail | null {
  if (state?.kind === "loaded" || state?.kind === "stale") return state.detail;
  return row ? { work_order: row, events: [] } : null;
}

/** The list with one work order as Hum answered it now. */
export function withOrder(
  view: WorkOrdersView,
  order: WorkOrder,
): WorkOrdersView {
  const others = view.work_orders.filter((w) => w.id !== order.id);
  return { ...view, work_orders: [order, ...others] };
}

/** The words for a move or edit Hum refused, said where the person acted. */
export function refusalText(
  failure: WorkOrdersFailure,
  code: string,
  statusNow: WorkOrderStatus | null,
): string {
  switch (failure.error) {
    case "no_connection":
      return words.noConnectionNote;
    case "server_error":
      return words.serverErrorNote;
    case "work_order_status_changed":
      return statusNow
        ? words.refused.work_order_status_changed(code, statusNow)
        : words.refused.other;
    case "work_order_locked":
      return words.refused.work_order_locked(code);
    case "role_refused":
      return words.refused.role_refused;
    case "work_order_sub_type_invalid":
      return words.refused.sub_type;
    case "work_order_asset_missing":
    case "work_order_asset_retired":
      return words.refused.asset;
    case "work_order_location_missing":
      return words.refused.location;
    case "invalid":
      return failure.field === "reason"
        ? failure.problem === "too_long"
          ? words.reasonLong
          : words.reasonBlank
        : failure.field === "title"
          ? failure.problem === "too_long"
            ? words.titleLong
            : words.titleBlank
          : failure.field === "estimated_hours"
            ? words.hoursProblem
            : words.problemLong;
    default:
      return words.refused.other;
  }
}

/** Whether a refusal means the page should ask Hum again (someone acted first, or a role changed). */
export function refusalReloads(failure: WorkOrdersFailure): boolean {
  return (
    failure.error === "work_order_status_changed" ||
    failure.error === "work_order_locked" ||
    failure.error === "role_refused" ||
    failure.error === "not_found"
  );
}

/** The reason a move asks for, as the dialog judges it before sending. */
export function reasonError(text: string): string | null {
  const trimmed = text.trim();
  if (trimmed === "") return words.reasonBlank;
  return [...trimmed].length > 500 ? words.reasonLong : null;
}

/** The New and Edit work order form, as typed. */
export interface WorkOrderForm {
  on: "asset" | "location";
  asset_id: string | null;
  location_id: string | null;
  work_type: WorkType;
  sub_type_id: string | null;
  hours: string;
  title: string;
  description: string;
}

export function emptyForm(start: Partial<WorkOrderForm> = {}): WorkOrderForm {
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

export function formOf(order: WorkOrder): WorkOrderForm {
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

export type FormProblems = Partial<
  Record<"place" | "title" | "hours" | "description", string>
>;

/** What the form would refuse, in the order a person reads it. */
export function formProblems(
  form: WorkOrderForm,
  editing: boolean,
): FormProblems {
  const problems: FormProblems = {};
  if (!editing) {
    if (form.on === "asset" && !form.asset_id) problems.place = words.pickAsset;
    if (form.on === "location" && !form.location_id)
      problems.place = words.pickLocation;
  }
  const hours = estimateProblem(form.hours);
  if (hours) problems.hours = words.hoursProblem;
  const title = titleProblem(form.title);
  if (title)
    problems.title = title === "blank" ? words.titleBlank : words.titleLong;
  if (descriptionProblem(form.description))
    problems.description = words.problemLong;
  return problems;
}

/** A sub-type kept only while it sits under the chosen work type. */
export function withWorkType(
  form: WorkOrderForm,
  workType: WorkType,
  subTypes: readonly { id: string; work_type: WorkType }[],
): WorkOrderForm {
  const keeps = subTypes.some(
    (s) => s.id === form.sub_type_id && s.work_type === workType,
  );
  return {
    ...form,
    work_type: workType,
    sub_type_id: keeps ? form.sub_type_id : null,
  };
}

export function createInput(form: WorkOrderForm, id: string): CreateWorkOrder {
  return {
    id,
    asset_id: form.on === "asset" ? form.asset_id : null,
    location_id: form.on === "location" ? form.location_id : null,
    title: form.title.trim(),
    work_type: form.work_type,
    sub_type_id: form.sub_type_id,
    description: optionalText(form.description),
    estimated_hours: estimateValue(form.hours),
  };
}

/** Only the fields the person changed, so an edit never writes what it didn't touch. */
export function changesOf(
  form: WorkOrderForm,
  order: WorkOrder,
): WorkOrderChanges {
  const next: WorkOrderChanges = {
    title: form.title.trim(),
    work_type: form.work_type,
    sub_type_id: form.sub_type_id,
    description: optionalText(form.description),
    estimated_hours: estimateValue(form.hours),
  };
  return Object.fromEntries(
    Object.entries(next).filter(
      ([field, value]) => order[field as keyof WorkOrder] !== value,
    ),
  ) as WorkOrderChanges;
}

/** The ID a work order shows: its code, or that Hum gives it on upload. */
export function codeOf(order: Pick<WorkOrder, "code">): string {
  return order.code ?? words.codeOnUpload;
}

/** Whether a page offers editing: a Planner, on a work order that isn't locked. */
export function mayEdit(
  order: WorkOrder,
  may: (action: Action) => boolean,
): boolean {
  return !isLocked(order.status) && may("editWorkOrders");
}
