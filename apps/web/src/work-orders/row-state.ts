import {
  hasUnmetChecks,
  needsDayAndShift,
  type ReadinessCheckName,
  unmetChecks,
  type WorkOrder,
  type WorkOrderStatus,
} from "@hum/session";

/** The one state at a row's right edge. A status takes its own colour and icon. */
export type RowState =
  | { tone: "waiting"; kind: "status"; status: WorkOrderStatus }
  | { tone: "waiting"; kind: "needsDay" }
  | { tone: "waiting"; kind: "checks"; count: number }
  | { tone: "waiting"; kind: "check"; check: ReadinessCheckName }
  | { tone: "quiet"; kind: "breakIn" }
  | { tone: "quiet"; kind: "status"; status: WorkOrderStatus };

const WAITING_TO_START: readonly WorkOrderStatus[] = [
  "requested",
  "approved",
  "planned",
  "scheduled",
];

/**
 * What stops the job comes first, so a row never carries two coloured words.
 * Work already started has passed its checks, so its status is the news.
 */
export function rowState(order: WorkOrder, breakIn: boolean): RowState | null {
  if (order.status === "on_hold")
    return { tone: "waiting", kind: "status", status: "on_hold" };
  if (needsDayAndShift(order)) return { tone: "waiting", kind: "needsDay" };
  if (hasUnmetChecks(order)) {
    const unmet = unmetChecks(order.readiness);
    const only = unmet[0];
    if (unmet.length > 1)
      return { tone: "waiting", kind: "checks", count: unmet.length };
    if (only) return { tone: "waiting", kind: "check", check: only };
  }
  if (breakIn) return { tone: "quiet", kind: "breakIn" };
  return WAITING_TO_START.includes(order.status)
    ? null
    : { tone: "quiet", kind: "status", status: order.status };
}
