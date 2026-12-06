import {
  type Action,
  allowedMoves,
  currentSite,
  draftFields,
  draftProblems,
  isLocked,
  type MediaKind,
  mayHere,
  type Session,
  searchWorkOrders,
  siteClock,
  type WorkOrder,
  type WorkOrderDetail,
  type WorkOrderDraft,
  type WorkOrderMoveKind,
  type WorkOrderStatus,
  type WorkOrdersView,
  workOrderLists,
} from "@hum/session";
import { mediaCopy } from "./media-copy.ts";
import type { CreateWorkOrder, WorkOrdersFailure } from "./work-orders-api.ts";
import { workOrdersCopy as words } from "./work-orders-copy.ts";

export type WorkOrderView = "open" | "closed";

/** The page for a role that can't read work orders (a Requester): a plain note, and no request for the list. */
export function noReadOf(
  session: Session,
): { title: string; body: string } | null {
  if (mayHere(session, "readSiteRecords")) return null;
  return {
    title: words.noReadTitle,
    body: words.noReadBody(currentSite(session).name),
  };
}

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

export function clockTime(
  iso: string,
  timeZone: string,
  seconds = false,
): string {
  if (!seconds) return siteClock(iso, timeZone);
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));
}

export interface MoveOption {
  kind: WorkOrderMoveKind;
  to: WorkOrderStatus;
  asks: boolean;
  label: string;
  effect: string;
  /** Close while a photo or recording is uploading (WO rule 20). */
  disabled: boolean;
}

const ASKS: ReadonlySet<WorkOrderMoveKind> = new Set([
  "close",
  "back",
  "cancel",
  "reopen",
]);

export function moveOptions(
  status: WorkOrderStatus,
  may: (action: Action) => boolean,
  closeWaits = false,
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
        m.kind === "close" && closeWaits
          ? mediaCopy.closeWaits
          : m.kind === "back"
            ? words.requiresReason
            : m.kind === "cancel"
              ? words.cancelEffect
              : (words.forward[m.to] ?? ""),
      disabled: m.kind === "close" && closeWaits,
    }));
}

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

export type WorkOrderDialog =
  | { kind: "new" }
  | { kind: "edit"; id: string }
  | { kind: "deleteRecording"; id: string; media: string }
  | { kind: "markMissing"; id: string; media: string; mediaKind: MediaKind }
  | {
      kind: "back" | "cancel" | "close" | "reopen";
      id: string;
      from: WorkOrderStatus;
      to: WorkOrderStatus;
    };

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

export function shownDetail(
  state: DetailState | undefined,
  row: WorkOrder | undefined,
): WorkOrderDetail | null {
  if (state?.kind === "loaded" || state?.kind === "stale") return state.detail;
  return row ? { work_order: row, events: [], media: [] } : null;
}

export function withOrder(
  view: WorkOrdersView,
  order: WorkOrder,
): WorkOrdersView {
  const others = view.work_orders.filter((w) => w.id !== order.id);
  return { ...view, work_orders: [order, ...others] };
}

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
    case "work_order_media_uploading":
      return words.refused.work_order_media_uploading;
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

export function refusalReloads(failure: WorkOrdersFailure): boolean {
  return (
    failure.error === "work_order_status_changed" ||
    failure.error === "work_order_locked" ||
    failure.error === "work_order_media_uploading" ||
    failure.error === "role_refused" ||
    failure.error === "not_found"
  );
}

export function reasonError(text: string): string | null {
  const trimmed = text.trim();
  if (trimmed === "") return words.reasonBlank;
  return [...trimmed].length > 500 ? words.reasonLong : null;
}

export type WorkOrderForm = WorkOrderDraft;

export type FormProblems = Partial<
  Record<"place" | "title" | "hours" | "description", string>
>;

export function formProblems(
  form: WorkOrderForm,
  editing: boolean,
): FormProblems {
  const found = draftProblems(form, editing);
  const problems: FormProblems = {};
  if (found.place)
    problems.place = form.on === "asset" ? words.pickAsset : words.pickLocation;
  if (found.hours) problems.hours = words.hoursProblem;
  if (found.title)
    problems.title =
      found.title === "blank" ? words.titleBlank : words.titleLong;
  if (found.description) problems.description = words.problemLong;
  return problems;
}

export function createInput(form: WorkOrderForm, id: string): CreateWorkOrder {
  return {
    id,
    asset_id: form.on === "asset" ? form.asset_id : null,
    location_id: form.on === "location" ? form.location_id : null,
    ...draftFields(form),
  };
}

export function codeOf(order: Pick<WorkOrder, "code">): string {
  return order.code ?? words.codeOnUpload;
}

export function mayEdit(
  order: WorkOrder,
  may: (action: Action) => boolean,
): boolean {
  return !isLocked(order.status) && may("editWorkOrders");
}
