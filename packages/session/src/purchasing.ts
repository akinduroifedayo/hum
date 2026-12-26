import { t } from "@hum/i18n/session";
import { roleName } from "./code-words.ts";
import {
  type PurchaseReceiving,
  parsePurchaseReceiving,
} from "./purchase-receiving.ts";
import { isRole } from "./roles.ts";
import {
  computeUnitPrice,
  expectedArrivalDate,
  formatMinor,
  parsePriceToMinor,
} from "./vendors.ts";
import { creditedWords, type TitleBy, type WordsBy } from "./words-by.ts";

export const MAX_PURCHASE_UNITS = 99_999_999_999;

export interface PurchaseOffer {
  vendor_id: string;
  pack_size: number;
  whole_pack_only: boolean;
  last_price: string;
  lead_time_days: number | null;
}

export interface PurchaseTerms {
  vendor_id: string;
  pack_size: number;
  whole_pack_only: boolean;
  pack_price: string;
  unit_price: string | null;
  unit_price_exact: boolean;
  packs: number | null;
  stock_units: number;
  total_minor: string;
  total_cost: string;
  expected_date: string | null;
}

export const purchaseLineKinds = ["stock", "item", "service"] as const;
export type PurchaseLineKind = (typeof purchaseLineKinds)[number];

export type PurchaseServiceDate = {
  vendor_date: string | null;
  version: number;
  updated_at: string;
  activity: { at: string; vendor_date: string | null; version: number }[];
};

export const directPurchaseCopy = {
  label(kind: PurchaseLineKind) {
    if (kind === "item") return t("session.direct-purchases.item");
    if (kind === "service") return t("session.direct-purchases.service");
    return t("session.direct-purchases.stock");
  },
  get lineKind() {
    return t("session.direct-purchases.lineKind");
  },
  get vendorDate() {
    return t("session.direct-purchases.vendorDate");
  },
  get saveDate() {
    return t("session.direct-purchases.saveDate");
  },
  get removeDate() {
    return t("session.direct-purchases.removeDate");
  },
  get addDate() {
    return t("session.direct-purchases.addDate");
  },
  get dateRemoved() {
    return t("session.direct-purchases.dateRemoved");
  },
  get waitingDispatch() {
    return t("session.direct-purchases.waitingDispatch");
  },
  get waitingDate() {
    return t("session.direct-purchases.waitingDate");
  },
  get serviceCompleted() {
    return t("session.direct-purchases.serviceCompleted");
  },
  get completeService() {
    return t("session.direct-purchases.completeService");
  },
  get workDestination() {
    return t("session.direct-purchases.workDestination");
  },
};

export function purchaseServiceDatePath(
  site: string,
  order: string,
  line?: string,
) {
  return line
    ? `/api/sites/${encodeURIComponent(site)}/purchase-allocated-orders/${encodeURIComponent(order)}/lines/${encodeURIComponent(line)}/service-date`
    : `${purchaseOrderPath(site, order)}/service-date`;
}

export interface PurchaseOrderRecord {
  id: string;
  code?: string;
  site_id: string;
  version: number;
  status: PurchaseOrderStatus;
  part: string;
  part_unit?: string;
  vendor: string;
  currency: string;
  lead_days: number | null;
  terms: PurchaseTerms;
  receiving?: PurchaseReceiving;
  destination?: DirectPurchaseDestination;
  service_date?: PurchaseServiceDate | null;
  can_record_service_date?: boolean;
  dispatch?: PurchaseOrderDispatch;
}

/** Who dispatched an order and when, from its audit trail. */
export type PurchaseOrderDispatch = {
  at: string;
  actor_name: string | null;
  actor_role: string | null;
};

export function parsePurchaseOrderDispatch(
  value: unknown,
): PurchaseOrderDispatch | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { at, actor_name, actor_role } = value as Record<string, unknown>;
  if (
    typeof at !== "string" ||
    Number.isNaN(Date.parse(at)) ||
    (actor_name !== null && typeof actor_name !== "string") ||
    (actor_role !== null && typeof actor_role !== "string")
  )
    return undefined;
  return { at, actor_name, actor_role };
}

/** `<Name>, <Role>`, or whichever of the two the trail recorded. */
export function purchaseDispatchActor(
  dispatch: PurchaseOrderDispatch,
): string | null {
  const name = dispatch.actor_name || null;
  const role =
    dispatch.actor_role && isRole(dispatch.actor_role)
      ? roleName(dispatch.actor_role)
      : null;
  if (name && role) return t("session.purchases.dispatchActor", { name, role });
  return name ?? role;
}

export function purchaseOrderPath(siteId: string, orderId: string): string {
  return `/api/sites/${encodeURIComponent(siteId)}/purchase-orders/${encodeURIComponent(orderId)}`;
}

export function parsePurchaseOrder(
  value: unknown,
  siteId: string,
  orderId: string,
): PurchaseOrderRecord {
  if (typeof value !== "object" || value === null || !("order" in value))
    throw new Error("invalid_purchase_order");
  const order = value.order as Partial<PurchaseOrderRecord> | null;
  if (
    !order ||
    order.site_id !== siteId ||
    order.id !== orderId ||
    typeof order.version !== "number" ||
    !Number.isSafeInteger(order.version) ||
    order.version < 1 ||
    (order.status !== "pending" &&
      order.status !== "approved" &&
      order.status !== "rejected" &&
      order.status !== "dispatched") ||
    typeof order.part !== "string" ||
    typeof order.vendor !== "string" ||
    typeof order.currency !== "string" ||
    (order.lead_days !== null && typeof order.lead_days !== "number") ||
    typeof order.terms !== "object" ||
    order.terms === null ||
    typeof order.terms.vendor_id !== "string" ||
    typeof order.terms.stock_units !== "number" ||
    typeof order.terms.total_cost !== "string" ||
    (order.terms.expected_date !== null &&
      typeof order.terms.expected_date !== "string")
  )
    throw new Error("invalid_purchase_order");
  return {
    id: order.id,
    ...(typeof order.code === "string" && { code: order.code }),
    site_id: order.site_id,
    version: order.version,
    status: order.status,
    part: order.part,
    ...(typeof order.part_unit === "string" && { part_unit: order.part_unit }),
    vendor: order.vendor,
    currency: order.currency,
    lead_days: order.lead_days,
    terms: order.terms,
    ...(order.destination && { destination: order.destination }),
    ...(order.service_date !== undefined && {
      service_date: order.service_date,
    }),
    ...(order.can_record_service_date !== undefined && {
      can_record_service_date: order.can_record_service_date,
    }),
    ...(order.receiving !== undefined
      ? { receiving: parsePurchaseReceiving(order.receiving) }
      : {}),
    ...withDispatch(order.dispatch),
  };
}

const withDispatch = (value: unknown) => {
  const dispatch = parsePurchaseOrderDispatch(value);
  return dispatch ? { dispatch } : {};
};

export function purchaseTerms(
  offer: PurchaseOffer,
  units: number,
  orderDate: string,
  roundUp: boolean,
): PurchaseTerms | null {
  if (!Number.isSafeInteger(units) || units < 1 || units > MAX_PURCHASE_UNITS)
    return null;
  if (!Number.isSafeInteger(offer.pack_size) || offer.pack_size < 1)
    return null;
  const packs = offer.whole_pack_only
    ? Math.ceil(units / offer.pack_size)
    : null;
  const stockUnits = packs === null ? units : packs * offer.pack_size;
  if ((!roundUp && stockUnits !== units) || stockUnits > MAX_PURCHASE_UNITS)
    return null;
  const price = parsePriceToMinor(offer.last_price);
  if (price === null) return null;
  const size = BigInt(offer.pack_size);
  const numerator = price * BigInt(stockUnits);
  // Round the full line once, half up. The displayed unit price is informational.
  const total = (2n * numerator + size) / (2n * size);
  return {
    vendor_id: offer.vendor_id,
    pack_size: offer.pack_size,
    whole_pack_only: offer.whole_pack_only,
    pack_price: formatMinor(price),
    ...computeUnitPrice(offer.last_price, offer.pack_size),
    packs,
    stock_units: stockUnits,
    total_minor: total.toString(),
    total_cost: formatMinor(total),
    expected_date: expectedArrivalDate(orderDate, offer.lead_time_days),
  };
}

export const purchaseApprovalReasons = [
  "vendor",
  "cost",
  "units",
  "price",
  "limit",
  "approvers",
  "approver",
] as const;
export type PurchaseApprovalReason = (typeof purchaseApprovalReasons)[number];

export function purchaseIncreases(
  before: PurchaseTerms,
  after: PurchaseTerms,
): PurchaseApprovalReason[] {
  const increases: PurchaseApprovalReason[] = [];
  if (before.vendor_id !== after.vendor_id) increases.push("vendor");
  if (BigInt(after.total_minor) > BigInt(before.total_minor))
    increases.push("cost");
  if (after.stock_units > before.stock_units) increases.push("units");
  if (
    BigInt(after.pack_price.replace(".", "")) * BigInt(before.pack_size) >
    BigInt(before.pack_price.replace(".", "")) * BigInt(after.pack_size)
  )
    increases.push("price");
  return increases;
}

export function purchaseIncrease(
  before: PurchaseTerms,
  after: PurchaseTerms,
): boolean {
  return purchaseIncreases(before, after).length > 0;
}

/** An absent ceiling covers no amount when limits are on. */
export function purchaseLimitCovers(
  enabled: boolean,
  ceiling: bigint | null,
  ...totals: readonly string[]
): boolean {
  return (
    !enabled ||
    (ceiling !== null && totals.every((total) => BigInt(total) <= ceiling))
  );
}

export function purchaseDemand(input: {
  available: number;
  onOrder: number;
  pending: number;
  shortages: number;
  minimum: number;
  maximum: number;
}) {
  const { available, onOrder, pending, shortages, minimum, maximum } = input;
  const needed = Math.max(0, maximum + shortages - available - onOrder);
  return {
    below_minimum: available < minimum,
    needed,
    pending,
    remaining: Math.max(0, needed - pending),
  };
}

export function purchaseProjection(
  available: number,
  onOrder: number,
  pending: number,
  shortages: number,
  maximum: number,
  purchased: number,
) {
  const projected = available + onOrder + pending + purchased - shortages;
  return {
    projected_available: projected,
    excess_over_maximum: Math.max(0, projected - maximum),
  };
}

export type PurchaseRequestStatus = "pending" | "approved" | "rejected";
export type PurchaseOrderStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "dispatched";
export type PurchaseDecision = "approve" | "reject";

export interface PurchaseJob extends TitleBy {
  work_order_id: string;
  units: number;
  /** Set on jobs the server sends to be read. Writes leave both out. */
  code?: string;
  title?: string;
}

/** The work order's code and title. Never its id, which names nothing. */
export const purchaseJobLabel = ({
  code,
  title,
  title_by,
}: {
  code?: string | undefined;
  title?: string | undefined;
  title_by?: WordsBy | undefined;
}) =>
  code && title
    ? t("session.purchase-exceptions.workWithoutLead", {
        code,
        title: creditedWords(title, title_by),
      })
    : t("session.purchases.job");

export type DirectPurchaseDestination = {
  line_kind: "item" | "service";
  part_id: string;
  work_order_id: string;
  work_order_code?: string;
  work_order_title?: string;
  work_order_title_by?: WordsBy;
};

export const purchaseDestinationLabel = (
  destination: DirectPurchaseDestination,
) =>
  destination.work_order_title
    ? purchaseJobLabel({
        code: destination.work_order_code,
        title: destination.work_order_title,
        title_by: destination.work_order_title_by,
      })
    : (destination.work_order_code ?? t("session.purchases.job"));

export type NewPurchaseRequest = {
  /** One per draft, sent with every submit of it. An older app sends none. */
  operation_id?: string;
  part_bin_id: string | null;
  destination?: DirectPurchaseDestination;
  part_vendor_id: string;
  units: number;
  jobs: readonly PurchaseJob[];
  replenishment?: ({ alert_id: string } | { pm_work_order_id: string }) & {
    review_token: string;
  };
};

export interface PurchaseOrderEdit {
  part_vendor_id?: string;
  units?: number;
  expected_date?: string | null;
}
