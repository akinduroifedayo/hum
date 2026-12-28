import {
  approvalStopsStart,
  type StartApproval,
} from "./work-order-approval.ts";
import type { WorkOrderStatus } from "./work-order-lifecycle.ts";
import { permitBlocksStart, type Readiness } from "./work-order-readiness.ts";

export interface WorkOrderStartInput {
  /** Null while the work order is being made. */
  from: WorkOrderStatus | null;
  to: WorkOrderStatus;
  /** Whether it has ever been In progress; a hold before any start doesn't count. */
  hasStarted: boolean;
  readiness: Readiness;
  /**
   * The approval that waits or was decided, or null for none (Approval rules 5 to 7). Left
   * out where it isn't known: a phone's own replay, which the server checks.
   */
  approval?: StartApproval | null;
  /** Made with no signal, so the work was already done when Hum heard. */
  offline?: boolean;
}

export type WorkOrderStartCheck =
  /** Null when the move doesn't put it In progress. */
  | { start: "first" | "again" | null }
  | {
      error: "work_order_waiting_approval";
      reasonKey: "session.work-order-approval.waiting";
    }
  | {
      error: "work_order_approval_rejected";
      reasonKey: "session.work-order-approval.rejected";
    }
  | {
      error: "work_order_permit_not_met";
      reasonKey: "session.work-order-readiness.startPermit";
    };

/** Why this approval refuses a first start, or a resume before any; null when it doesn't. */
export function approvalStartRefusal(
  approval: StartApproval | null | undefined,
): Extract<
  WorkOrderStartCheck,
  { error: "work_order_waiting_approval" | "work_order_approval_rejected" }
> | null {
  if (!approvalStopsStart(approval)) return null;
  return approval.state === "rejected"
    ? {
        error: "work_order_approval_rejected",
        reasonKey: "session.work-order-approval.rejected",
      }
    : {
        error: "work_order_waiting_approval",
        reasonKey: "session.work-order-approval.waiting",
      };
}

/** Whether work may start, or carry on. Every write of In progress asks it first. */
export function checkWorkOrderStart({
  from,
  to,
  hasStarted,
  readiness,
  approval,
  offline = false,
}: WorkOrderStartInput): WorkOrderStartCheck {
  if (to !== "in_progress") return { start: null };
  const refused = hasStarted || offline ? null : approvalStartRefusal(approval);
  if (refused) return refused;
  const startsScheduledWork = from === "scheduled";
  if (startsScheduledWork && permitBlocksStart(readiness))
    return {
      error: "work_order_permit_not_met",
      reasonKey: "session.work-order-readiness.startPermit",
    };
  return { start: hasStarted ? "again" : "first" };
}
