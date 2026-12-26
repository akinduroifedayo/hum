import type { WorkOrderStatus } from "./work-order-lifecycle.ts";
import { permitBlocksStart, type Readiness } from "./work-order-readiness.ts";

export interface WorkOrderStartInput {
  /** Null while the work order is being made. */
  from: WorkOrderStatus | null;
  to: WorkOrderStatus;
  /** Whether it has ever been In progress; a hold before any start doesn't count. */
  hasStarted: boolean;
  readiness: Readiness;
}

export type WorkOrderStartCheck =
  /** Null when the move doesn't put it In progress. */
  | { start: "first" | "again" | null }
  | {
      error: "work_order_permit_not_met";
      reasonKey: "session.work-order-readiness.startPermit";
    };

/** Whether work may start, or carry on. Every write of In progress asks it first. */
export function checkWorkOrderStart({
  from,
  to,
  hasStarted,
  readiness,
}: WorkOrderStartInput): WorkOrderStartCheck {
  if (to !== "in_progress") return { start: null };
  const startsScheduledWork = from === "scheduled";
  if (startsScheduledWork && permitBlocksStart(readiness))
    return {
      error: "work_order_permit_not_met",
      reasonKey: "session.work-order-readiness.startPermit",
    };
  return { start: hasStarted ? "again" : "first" };
}
