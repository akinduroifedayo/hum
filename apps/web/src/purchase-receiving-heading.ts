import type { PurchaseOrderRecord } from "@hum/session";

export function purchaseReceivingHeading(
  order: Pick<PurchaseOrderRecord, "part">,
  requestId: string,
) {
  return order.part.trim() || requestId;
}

export function purchaseReceivingPanelLabel(
  label: string,
  order: Pick<PurchaseOrderRecord, "part">,
  requestId: string,
  allocationLine?: string,
) {
  return allocationLine
    ? `${label} · ${purchaseReceivingHeading(order, requestId)}`
    : label;
}
