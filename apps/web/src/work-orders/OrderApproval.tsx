import { type WorkOrder, workOrderStatusLabels } from "@hum/session";
import { Icon } from "../shell/Icon.tsx";
import {
  type ApprovalMark,
  approvalMark,
  orderState,
} from "../work-order-approval-model.ts";
import { StatusPill } from "./WorkOrderStatusPill.tsx";

type Approved = Pick<WorkOrder, "status" | "approval">;

/** The stamp and words of an approval: never a pill, and never red. */
export function ApprovalWords({
  mark,
  className = "",
}: {
  mark: ApprovalMark;
  className?: string;
}) {
  return (
    <span className={`wo-approval is-${mark.tone} ${className}`.trimEnd()}>
      <Icon
        id={mark.decision ? `status-${mark.decision}` : "approval"}
        size={14}
      />
      <span aria-hidden="true">{mark.text}</span>
      <span className="sr-only">{mark.spoken}</span>
    </span>
  );
}

/** The approval after a status the page shows itself. */
export function OrderApproval({ order }: { order: Approved }) {
  const mark = approvalMark(order);
  return mark ? <ApprovalWords mark={mark} /> : null;
}

/** A work order's state in a list: its status, or the approval that takes its place. */
export function OrderStatePill({
  order,
  className = "pill-start",
}: {
  order: Approved & Partial<Pick<WorkOrder, "readiness">>;
  className?: string;
}) {
  const { showStatus, approval } = orderState(order);
  if (!approval)
    return <StatusPill status={order.status} className={className} />;
  return (
    <span className={`wo-state ${className}`}>
      {showStatus ? (
        <StatusPill status={order.status} />
      ) : (
        <span className="sr-only">{workOrderStatusLabels[order.status]}. </span>
      )}
      <ApprovalWords mark={approval} />
    </span>
  );
}
