import type { WorkOrderStatus } from "@hum/session";
import type { HumColors } from "@hum/tokens";

/** A status word's colour in the new look, on the list and the record. */
export function statusColor(colors: HumColors, status: WorkOrderStatus) {
  if (status === "on_hold") return colors.amberText;
  if (status === "in_progress") return colors.textPrimary;
  if (status === "complete") return colors.clearText;
  return colors.textSecondary;
}
