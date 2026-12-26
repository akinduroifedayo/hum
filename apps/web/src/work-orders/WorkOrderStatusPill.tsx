import { type WorkOrderStatus, workOrderStatusLabels } from "@hum/session";
import { Badge } from "@/badge.tsx";
import { workOrderStatusIcon } from "../work-order-status-icon.ts";
import { statusTone } from "../work-orders-model.ts";

/** `className` places the pill in a grid cell; the default starts it at the grid's start edge. */
export function StatusPill({
  status,
  className = "pill-start",
}: {
  status: WorkOrderStatus;
  className?: string;
}) {
  return (
    <Badge
      color={statusTone(status)}
      icon={workOrderStatusIcon[status]}
      className={className}
    >
      {workOrderStatusLabels[status]}
    </Badge>
  );
}
