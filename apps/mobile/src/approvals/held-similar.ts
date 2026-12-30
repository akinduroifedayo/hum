import type { ApprovalItem } from "@hum/session";
import {
  heldFixes,
  type PhoneFix,
  visibleOrders,
} from "../work-orders/similar-fixes.ts";

/**
 * Earlier work this phone holds like an approval's, for when it holds none of
 * the evidence. Null when its work order isn't here to read, or is now about
 * another machine or place than the approval on screen says.
 */
export function heldSimilar(
  data: Parameters<typeof heldFixes>[0] | undefined,
  item: ApprovalItem,
  now: string,
): PhoneFix[] | null {
  const order = data?.orders.find((w) => w.id === item.work_order.id);
  if (!data || !order || !visibleOrders(data, order).has(order.id)) return null;
  const same =
    order.asset_id === (item.asset?.id ?? null) &&
    (order.asset_id !== null || order.location_id === item.location?.id);
  return same ? heldFixes(data, order, now) : null;
}
