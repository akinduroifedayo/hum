import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/session";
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

export const workOrderStatusLabels: Record<WorkOrderStatus, string> =
  perLanguage(() => ({
    requested: t(
      "session.work-order-lifecycle.workOrderStatusLabels.requested",
    ),
    // Read each time, because phones choose their word after this table is built.
    get approved() {
      return t("session.work-order-lifecycle.workOrderStatusLabels.to_plan");
    },
    planned: t("session.work-order-lifecycle.workOrderStatusLabels.planned"),
    scheduled: t(
      "session.work-order-lifecycle.workOrderStatusLabels.scheduled",
    ),
    in_progress: t(
      "session.work-order-lifecycle.workOrderStatusLabels.in_progress",
    ),
    on_hold: t("session.work-order-lifecycle.workOrderStatusLabels.on_hold"),
    complete: t("session.work-order-lifecycle.workOrderStatusLabels.complete"),
    closed: t("session.work-order-lifecycle.workOrderStatusLabels.closed"),
    cancelled: t(
      "session.work-order-lifecycle.workOrderStatusLabels.cancelled",
    ),
  }));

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

/** Work not yet started, where readiness and lateness still matter. */
export const notStartedStatuses: ReadonlySet<WorkOrderStatus> = new Set([
  "approved",
  "planned",
  "scheduled",
]);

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
  {
    from: "approved",
    kind: "plan",
    to: "planned",
    action: "planWorkOrders",
    reason: false,
  },
  {
    from: "planned",
    kind: "schedule",
    to: "scheduled",
    action: "planWorkOrders",
    reason: false,
  },
  {
    from: "scheduled",
    kind: "start",
    to: "in_progress",
    action: "startAndCompleteWork",
    reason: false,
  },
  {
    from: "in_progress",
    kind: "complete",
    to: "complete",
    action: "startAndCompleteWork",
    reason: false,
  },
  {
    from: "complete",
    kind: "close",
    to: "closed",
    action: "closeWorkOrders",
    reason: false,
  },
  {
    from: "planned",
    kind: "back",
    to: "approved",
    action: "moveBackOrCancelWorkOrders",
    reason: true,
  },
  {
    from: "scheduled",
    kind: "back",
    to: "planned",
    action: "moveBackOrCancelWorkOrders",
    reason: true,
  },
  {
    from: "in_progress",
    kind: "back",
    to: "scheduled",
    action: "moveBackOrCancelWorkOrders",
    reason: true,
  },
  {
    from: "complete",
    kind: "back",
    to: "in_progress",
    action: "moveBackOrCancelWorkOrders",
    reason: true,
  },
  ...BEFORE_COMPLETE.map(
    (from): Transition => ({
      from,
      kind: "cancel",
      to: "cancelled",
      action: "moveBackOrCancelWorkOrders",
      reason: true,
    }),
  ),
  {
    from: "closed",
    kind: "reopen",
    to: "in_progress",
    action: "closeWorkOrders",
    reason: true,
  },
];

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
