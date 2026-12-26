import type { WorkOrderStatus } from "./work-order-lifecycle.ts";
import { permitBlocksStart, type Readiness } from "./work-order-readiness.ts";

interface StartState<Status extends WorkOrderStatus> {
  from: WorkOrderStatus | null;
  to: Status;
  /** Evidence of an earlier entry into In progress, including queued moves. */
  hasStarted: boolean;
  readiness: Readiness;
}

/** Status and role validation belongs to the command that proposes this move. */
export function checkWorkOrderStart<Status extends WorkOrderStatus>({
  from,
  to,
  hasStarted,
  readiness,
}: StartState<Status>):
  | { status: Status; hasStarted: boolean }
  | {
      error: "work_order_permit_not_met";
      reasonKey: "session.work-order-readiness.startPermit";
    } {
  // WO rule 24: readiness holds Start, including Start after moving back.
  // Returning from a hold, Complete or Closed has no readiness gate.
  if (
    to === "in_progress" &&
    from === "scheduled" &&
    permitBlocksStart(readiness)
  )
    return {
      error: "work_order_permit_not_met",
      reasonKey: "session.work-order-readiness.startPermit",
    };
  return { status: to, hasStarted: hasStarted || from === "in_progress" };
}
