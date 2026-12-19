import { t } from "@hum/i18n/session";
import {
  type AllocatedOrderRecord,
  allocatedOrdersPath,
} from "./purchase-requests.ts";
import {
  MAX_PURCHASE_UNITS,
  type PurchaseOrderRecord,
  purchaseOrderPath,
} from "./purchasing.ts";

export interface PurchaseDelivery {
  packs: number;
  looseUnits: number;
  damagedUnits: number;
}

export function receiptQuantities(
  { packs, looseUnits, damagedUnits }: PurchaseDelivery,
  {
    packSize,
    outstanding,
    wholePackOnly = false,
  }: {
    packSize: number;
    outstanding: number;
    wholePackOnly?: boolean;
  },
) {
  if (
    ![packs, looseUnits, damagedUnits, outstanding, packSize].every(
      (quantity) =>
        Number.isSafeInteger(quantity) &&
        quantity >= 0 &&
        quantity <= MAX_PURCHASE_UNITS,
    ) ||
    packSize === 0 ||
    (wholePackOnly && looseUnits > 0)
  )
    return null;

  const delivered = packs * packSize + looseUnits;
  if (
    !Number.isSafeInteger(delivered) ||
    delivered === 0 ||
    damagedUnits > delivered
  )
    return null;

  const usable = delivered - damagedUnits;
  const accepted = Math.min(usable, outstanding);
  return {
    delivered,
    accepted,
    damaged: damagedUnits,
    held: usable - accepted,
    due: outstanding - accepted,
  };
}

export function allocatedReceiptPath(
  site: string,
  order: string,
  line: string,
) {
  return `${allocatedOrdersPath(site)}/${encodeURIComponent(order)}/lines/${encodeURIComponent(line)}/receipts`;
}

export function allocatedReceiptOrder(
  record: AllocatedOrderRecord,
  line: AllocatedOrderRecord["lines"][number],
): PurchaseOrderRecord | undefined {
  if (!line.receiving) return undefined;
  return {
    ...record.order,
    part: line.part_name ?? line.request_id,
    vendor: record.vendor_name,
    currency: line.terms.currency,
    lead_days: line.terms.lead_time_days,
    terms: line.terms,
    receiving: line.receiving,
  };
}

export function receivablePurchaseOrdersPath(site: string, search: string) {
  return `${purchaseOrderPath(site, "receivable")}?search=${encodeURIComponent(search)}`;
}

export function parseReceivablePurchaseOrders(value: unknown): {
  id: string;
  kind: "order" | "allocation";
  vendor: string;
  due: number;
}[] {
  if (
    !value ||
    typeof value !== "object" ||
    !("orders" in value) ||
    !Array.isArray(value.orders)
  )
    throw new Error("invalid_receivable_orders");
  return value.orders.map((row: unknown) => {
    if (
      !row ||
      typeof row !== "object" ||
      !("id" in row) ||
      typeof row.id !== "string" ||
      !("kind" in row) ||
      (row.kind !== "order" && row.kind !== "allocation") ||
      !("vendor" in row) ||
      typeof row.vendor !== "string" ||
      !("due" in row) ||
      typeof row.due !== "number" ||
      !Number.isSafeInteger(row.due) ||
      row.due <= 0
    )
      throw new Error("invalid_receivable_order");
    return { id: row.id, kind: row.kind, vendor: row.vendor, due: row.due };
  });
}

export function purchaseReceiptsPath(site: string, order: string) {
  return `${purchaseOrderPath(site, order)}/receipts`;
}

export function purchaseReceiptInput(
  operation: string,
  dueBefore: number,
  delivery: PurchaseDelivery,
) {
  return {
    operation_id: operation,
    due_before: dueBefore,
    packs: delivery.packs,
    loose_units: delivery.looseUnits,
    damaged_units: delivery.damagedUnits,
  };
}

export interface PurchaseReceiptEntry {
  id: string;
  operation_id: string;
  received_at: string;
  accepted: number;
  damaged: number;
  held: number;
  due: number;
}

export interface PurchaseReceiving {
  enabled: boolean;
  due: number;
  request_id: string;
  jobs: string[];
  history: PurchaseReceiptEntry[];
}

export function parsePurchaseReceiving(value: unknown): PurchaseReceiving {
  const data = value as Partial<PurchaseReceiving> | null;
  const quantity = (n: unknown): boolean =>
    Number.isSafeInteger(n) && Number(n) >= 0;
  if (
    !data ||
    typeof data.enabled !== "boolean" ||
    typeof data.request_id !== "string" ||
    typeof data.due !== "number" ||
    !quantity(data.due) ||
    !Array.isArray(data.jobs) ||
    !data.jobs.every((id) => typeof id === "string") ||
    !Array.isArray(data.history) ||
    !data.history.every(
      (row) =>
        row &&
        typeof row.id === "string" &&
        typeof row.operation_id === "string" &&
        typeof row.received_at === "string" &&
        Number.isFinite(Date.parse(row.received_at)) &&
        [row.accepted, row.damaged, row.held, row.due].every(quantity),
    )
  )
    throw new Error("invalid_purchase_receiving");
  return {
    enabled: data.enabled,
    request_id: data.request_id,
    due: data.due,
    jobs: data.jobs,
    history: data.history,
  };
}

export const receivingCopy = {
  get chooseOrder() {
    return t("session.purchase-receiving.chooseOrder");
  },
  get searchOrder() {
    return t("session.purchase-receiving.searchOrder");
  },
  get noOrders() {
    return t("session.purchase-receiving.noOrders");
  },
  get open() {
    return t("session.purchase-receiving.open");
  },
  get packs() {
    return t("session.purchase-receiving.packs");
  },
  get loose() {
    return t("session.purchase-receiving.loose");
  },
  get damaged() {
    return t("session.purchase-receiving.damaged");
  },
  get accepted() {
    return t("session.purchase-receiving.accepted");
  },
  get held() {
    return t("session.purchase-receiving.held");
  },
  get due() {
    return t("session.purchase-receiving.due");
  },
  get packSize() {
    return t("session.purchase-receiving.packSize");
  },
  nextItem(item: string) {
    return t("session.purchase-receiving.nextItem", { item });
  },
  get receiptTotals() {
    return t("session.purchase-receiving.receiptTotals");
  },
  get previousItem() {
    return t("session.purchase-receiving.previousItem");
  },
  get review() {
    return t("session.purchase-receiving.review");
  },
  get record() {
    return t("session.purchase-receiving.record");
  },
  get back() {
    return t("session.purchase-receiving.back");
  },
  get invalid() {
    return t("session.purchase-receiving.invalid");
  },
  get changed() {
    return t("session.purchase-receiving.changed");
  },
  get unconfirmed() {
    return t("session.purchase-receiving.unconfirmed");
  },
  get refresh() {
    return t("session.purchase-receiving.refresh");
  },
  get history() {
    return t("session.purchase-receiving.history");
  },
  get source() {
    return t("session.purchase-receiving.source");
  },
};
