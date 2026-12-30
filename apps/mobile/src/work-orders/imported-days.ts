import { t } from "@hum/i18n/mobile";
import {
  dayWithYear,
  isLocked,
  sitePhotoTime,
  type WorkOrder,
} from "@hum/session";

/**
 * The days of work an import brought in (#1489), as the phone words them. Each
 * is the file's own. One it lacked is said to be missing: the moment Hum got
 * the work never stands in for it.
 */

type Marked = Pick<WorkOrder, "imported">;

/**
 * When the old system closed it: the day, or words for work with no closing
 * day, which may still say when it was completed. Null for work Hum dates.
 */
export function oldClosing(
  order: Marked,
): { day: string } | { text: string } | null {
  const old = order.imported;
  if (!old?.closed_there) return null;
  if (old.closed_on) return { day: dayWithYear(old.closed_on) };
  return {
    text: old.completed_on
      ? t("mobile.imported.completedOn", { day: dayWithYear(old.completed_on) })
      : t("mobile.imported.noClosedDay"),
  };
}

/** A step's day in the old system. */
export const oldStepText = (day: string | null): string =>
  day === null ? t("mobile.imported.notInFile") : dayWithYear(day);

/** When a Closed or Cancelled work order was, as its asset's history dates it. */
export function lockedWhen(
  order: Marked & Pick<WorkOrder, "status_since">,
  timeZone: string,
): string {
  const old = oldClosing(order);
  if (!old) return sitePhotoTime(order.status_since, timeZone);
  return "day" in old ? old.day : old.text;
}

/**
 * The day imported work was due, once it is finished: null when its file gave
 * none, and undefined where Hum's own finish time still counts.
 */
export function oldDueDay(
  order: Marked & Pick<WorkOrder, "status">,
): string | null | undefined {
  if (!order.imported || !isLocked(order.status)) return undefined;
  return order.imported.due;
}

/** That day in words. */
export function oldDue(
  order: Marked & Pick<WorkOrder, "status">,
): string | null | undefined {
  const day = oldDueDay(order);
  return day && dayWithYear(day);
}
