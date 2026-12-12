import { type WorkOrderStatus, workOrderStatusLabels } from "@hum/session";
import { workOrderStatusIcon } from "@hum/tokens";
import { Badge, type BadgeColor } from "@/badge.tsx";
import { type StatusTone, statusTone } from "../work-orders-model.ts";

/** Hum's status colour roles on the copied Badge: only On hold takes a signal. */
const TONE_COLOR: Record<StatusTone, BadgeColor> = {
  outline: "outline",
  active: "outline",
  amber: "amber",
  lock: "neutral",
};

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
      color={TONE_COLOR[statusTone(status)]}
      icon={workOrderStatusIcon[status]}
      className={className}
    >
      {workOrderStatusLabels[status]}
    </Badge>
  );
}
