import type { PurchaseOrderRecord } from "@hum/session";

export function purchaseReceivingHeading(
  order: Pick<PurchaseOrderRecord, "part">,
  requestId: string,
) {
  return order.part.trim() || requestId;
}
