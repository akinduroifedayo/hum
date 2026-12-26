import type { WorkOrderStatus } from "@hum/session";
import type { HumColors } from "@hum/tokens";

/** A status word's colour and its icon's (DESIGN.md › Status, WO rule 1). */
export function statusLook(colors: HumColors, status: WorkOrderStatus) {
  const both = (color: string) => ({ color, iconColor: color });
  switch (status) {
    case "on_hold":
      return both(colors.amberText);
    case "in_progress":
      return both(colors.link);
    case "complete":
      return both(colors.clearText);
    case "closed":
    case "cancelled":
      return both(colors.textSecondary);
    default:
      return { color: colors.textPrimary, iconColor: colors.link };
  }
}

/** On a work list row, a status with no work under way is quiet text (Phones › Work list, row). */
export function listStatusLook(colors: HumColors, status: WorkOrderStatus) {
  const look = statusLook(colors, status);
  return look.color === look.iconColor
    ? look
    : { color: colors.textSecondary, iconColor: colors.textSecondary };
}
