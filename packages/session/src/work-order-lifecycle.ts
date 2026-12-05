import { isObject } from "./parse.ts";
import type { Action } from "./roles.ts";

/**
 * A work order's statuses and the moves between them (#155, WO rules 1, 10,
 * 12 and 24). Each move is one command, judged whole by the server: the web
 * sends it to `POST /api/work-orders/:id/<kind>`, a phone queues it as one
 * sync change with op `command`. The server, web and phone all read the one
 * table below; no screen decides a move on its own.
 */

export const workOrderStatuses = [
  "requested",
  "approved",
  "planned",
  "scheduled",
  "in_progress",
  "on_hold",
  "complete",
  "closed",
  "cancelled",
] as const;
export type WorkOrderStatus = (typeof workOrderStatuses)[number];

export const workOrderStatusLabels: Record<WorkOrderStatus, string> = {
  requested: "Requested",
  approved: "Approved",
  planned: "Planned",
  scheduled: "Scheduled",
  in_progress: "In progress",
  on_hold: "On hold",
  complete: "Complete",
  closed: "Closed",
  cancelled: "Cancelled",
};

/** The stepper's line. On hold, Cancelled and a reopen never get a slot. */
export const stepperStatuses: readonly WorkOrderStatus[] = [
  "approved",
  "planned",
  "scheduled",
  "in_progress",
  "complete",
  "closed",
];

export function isWorkOrderStatus(value: unknown): value is WorkOrderStatus {
  return (workOrderStatuses as readonly unknown[]).includes(value);
}

/** Closed and Cancelled are locked: nothing changes but reopening a Closed one. */
export function isLocked(status: WorkOrderStatus): boolean {
  return status === "closed" || status === "cancelled";
}

/** Open work: everything but Closed and Cancelled (WO rule 1). */
export function isOpen(status: WorkOrderStatus): boolean {
  return !isLocked(status);
}

export const workOrderMoveKinds = [
  "plan",
  "schedule",
  "start",
  "complete",
  "close",
  "back",
  "cancel",
  "reopen",
] as const;
export type WorkOrderMoveKind = (typeof workOrderMoveKinds)[number];

interface Transition {
  from: WorkOrderStatus;
  kind: WorkOrderMoveKind;
  to: WorkOrderStatus;
  action: Action;
  reason: boolean;
}

const BEFORE_COMPLETE: readonly WorkOrderStatus[] = [
  "requested",
  "approved",
  "planned",
  "scheduled",
  "in_progress",
  "on_hold",
];

/**
 * Every move a work order may make: forward one step, back one step with a
 * reason, cancel before Complete with a reason, close a Complete one, and
 * reopen a Closed one to In progress with a reason. Requested and On hold
 * have no way in yet (requests and holds are their own tickets); cancelling
 * from them is listed so those tickets add only their way in.
 */
const TRANSITIONS: readonly Transition[] = [
  // from          kind        to             action                        reason
  t("approved", "plan", "planned", "planWorkOrders", false),
  t("planned", "schedule", "scheduled", "planWorkOrders", false),
  t("scheduled", "start", "in_progress", "startAndCompleteWork", false),
  t("in_progress", "complete", "complete", "startAndCompleteWork", false),
  t("complete", "close", "closed", "closeWorkOrders", false),
  t("planned", "back", "approved", "moveBackOrCancelWorkOrders", true),
  t("scheduled", "back", "planned", "moveBackOrCancelWorkOrders", true),
  t("in_progress", "back", "scheduled", "moveBackOrCancelWorkOrders", true),
  t("complete", "back", "in_progress", "moveBackOrCancelWorkOrders", true),
  ...BEFORE_COMPLETE.map((from) =>
    t(from, "cancel", "cancelled", "moveBackOrCancelWorkOrders", true),
  ),
  t("closed", "reopen", "in_progress", "closeWorkOrders", true),
];

function t(
  from: WorkOrderStatus,
  kind: WorkOrderMoveKind,
  to: WorkOrderStatus,
  action: Action,
  reason: boolean,
): Transition {
  return { from, kind, to, action, reason };
}

/** The role table row behind each kind of move, read from the table. */
export const workOrderMoveAction = Object.fromEntries(
  TRANSITIONS.map((tr) => [tr.kind, tr.action]),
) as Record<WorkOrderMoveKind, Action>;

/**
 * Each move names the status the person saw (`from`), so one that arrives
 * after the work order moved under it is refused, never applied to a status
 * nobody chose it from.
 */
export type WorkOrderMove =
  | {
      kind: "plan" | "schedule" | "start" | "complete" | "close";
      from: WorkOrderStatus;
    }
  | {
      kind: "back" | "cancel" | "reopen";
      from: WorkOrderStatus;
      reason: string;
    };

/** Where a move from `from` goes, or null when it can't be made from there. */
export function nextStatus(
  from: WorkOrderStatus,
  kind: WorkOrderMoveKind,
): { to: WorkOrderStatus; action: Action; reason: boolean } | null {
  const found = TRANSITIONS.find((tr) => tr.from === from && tr.kind === kind);
  return found
    ? { to: found.to, action: found.action, reason: found.reason }
    : null;
}

export interface AllowedMove {
  kind: WorkOrderMoveKind;
  to: WorkOrderStatus;
  reason: boolean;
}

/**
 * The moves a person may make from `status`, in the table's order: the
 * forward step, then back, cancel or reopen. `may` is whether the person's
 * roles here allow an action (the server's held roles, an app's session).
 */
export function allowedMoves(
  status: WorkOrderStatus,
  may: (action: Action) => boolean,
): AllowedMove[] {
  return TRANSITIONS.filter((tr) => tr.from === status && may(tr.action)).map(
    ({ kind, to, reason }) => ({ kind, to, reason }),
  );
}

export const MAX_WORK_ORDER_REASON_LENGTH = 500;

export type ReasonProblem = "blank" | "too_long";

/** A move that needs a reason needs a nonblank one. */
export function moveReasonProblem(reason: string): ReasonProblem | null {
  const trimmed = reason.trim();
  if (trimmed === "") return "blank";
  return [...trimmed].length > MAX_WORK_ORDER_REASON_LENGTH ? "too_long" : null;
}

/** The move a person makes, built from the status they saw. */
export function moveFrom(
  from: WorkOrderStatus,
  kind: WorkOrderMoveKind,
  reason = "",
): WorkOrderMove {
  return kind === "back" || kind === "cancel" || kind === "reopen"
    ? { kind, from, reason }
    : { kind, from };
}

const MAX_TEXT = 4 * MAX_WORK_ORDER_REASON_LENGTH;

/**
 * Reads a move from the wire (an API body with its route's kind, or a sync
 * change's fields), or null when it isn't exactly one. The reason's rule is
 * checked separately, so a person is told which problem it has.
 */
export function parseWorkOrderMove(value: unknown): WorkOrderMove | null {
  if (!isObject(value)) return null;
  const { kind, from } = value;
  if (!(workOrderMoveKinds as readonly unknown[]).includes(kind)) return null;
  if (!isWorkOrderStatus(from)) return null;
  const needsReason = kind === "back" || kind === "cancel" || kind === "reopen";
  const keys = needsReason ? ["kind", "from", "reason"] : ["kind", "from"];
  if (Object.keys(value).some((k) => !keys.includes(k))) return null;
  if (!needsReason) return moveFrom(from, kind as WorkOrderMoveKind);
  const { reason } = value;
  if (
    typeof reason !== "string" ||
    reason.length > MAX_TEXT ||
    reason.includes("\0")
  )
    return null;
  return moveFrom(from, kind as WorkOrderMoveKind, reason);
}

/** The status a move would leave a work order in, if it may be made from `from`. */
export function moveTarget(move: WorkOrderMove): WorkOrderStatus | null {
  return nextStatus(move.from, move.kind)?.to ?? null;
}
