import { isObject } from "./parse.ts";
import type { Action } from "./roles.ts";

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

export function isLocked(status: WorkOrderStatus): boolean {
  return status === "closed" || status === "cancelled";
}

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

const TRANSITIONS: readonly Transition[] = [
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

export const workOrderMoveAction = Object.fromEntries(
  TRANSITIONS.map((tr) => [tr.kind, tr.action]),
) as Record<WorkOrderMoveKind, Action>;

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

export function moveReasonProblem(reason: string): ReasonProblem | null {
  const trimmed = reason.trim();
  if (trimmed === "") return "blank";
  return [...trimmed].length > MAX_WORK_ORDER_REASON_LENGTH ? "too_long" : null;
}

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
