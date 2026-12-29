import { t } from "@hum/i18n/session";
import { parseSuggestedBy, type SuggestedBy } from "./automation-purchase.ts";
import { parseStockAlert, type ReplenishmentSuggestion } from "./parts.ts";
import {
  type PurchaseAction,
  purchaseCopy,
  purchasePackLine,
} from "./purchase-client.ts";
import {
  type PurchaseReceiving,
  parsePurchaseReceiving,
} from "./purchase-receiving.ts";
import {
  type DirectPurchaseDestination,
  type PurchaseApprovalReason,
  type PurchaseDecision,
  type PurchaseJob,
  type PurchaseOrderDispatch,
  type PurchaseOrderStatus,
  type PurchaseRequestStatus,
  type PurchaseServiceDate,
  type PurchaseTerms,
  parsePurchaseOrderDispatch,
  purchaseApprovalReasons,
  purchaseTerms,
} from "./purchasing.ts";
import { formatMinor, type PartVendorSummary } from "./vendors.ts";

type Terms = PurchaseTerms & {
  currency: string;
  lead_time_days: number | null;
};
type RequestVersion<Status> = {
  id: string;
  code?: string;
  version: number;
  status: Status;
  terms: Terms;
};

export type PurchaseRequestRecord = RequestVersion<PurchaseRequestStatus> & {
  site_id: string;
  part_name: string;
  part_unit?: string;
  vendor_name: string;
  part_bin_id: string | null;
  /** The storeroom and bin a stock request goes to. */
  bin_name?: string;
  destination?: DirectPurchaseDestination;
  part_id?: string;
  /** The automation rule whose suggestion a Storekeeper submitted. */
  suggested_by?: SuggestedBy;
  jobs: PurchaseJob[];
  order:
    | (RequestVersion<PurchaseOrderStatus> & {
        dispatch?: PurchaseOrderDispatch;
      })
    | null;
  available_actions: PurchaseAction[];
  allocation_remaining?: number;
  allocation_jobs?: PurchaseJob[];
  allocation_orders?: {
    id: string;
    code?: string;
    status: PurchaseOrderStatus;
    vendor_name: string;
    total_cost: string;
    currency: string;
    line_count?: number;
    first_part_name?: string;
    first_part_unit?: string;
    first_quantity?: number;
  }[];
};

const requestStates = ["pending", "approved", "rejected"] as const;
const orderStates = [...requestStates, "dispatched"] as const;
const actions = ["approve", "reject", "create", "edit", "dispatch"] as const;

function isVersion(
  record: unknown,
  states: readonly string[],
): record is RequestVersion<PurchaseOrderStatus> {
  if (typeof record !== "object" || record === null) return false;
  const version = record as Partial<RequestVersion<PurchaseOrderStatus>>;
  return (
    typeof version.id === "string" &&
    typeof version.version === "number" &&
    Number.isSafeInteger(version.version) &&
    version.version > 0 &&
    typeof version.status === "string" &&
    states.includes(version.status) &&
    !!version.terms &&
    typeof version.terms.total_cost === "string" &&
    typeof version.terms.stock_units === "number" &&
    typeof version.terms.currency === "string"
  );
}

export function purchaseRequestsPath(site: string): string {
  return `/api/sites/${encodeURIComponent(site)}/purchase-requests`;
}

export function parsePurchaseRequest(
  value: unknown,
  site: string,
  id?: string,
): PurchaseRequestRecord {
  if (!isVersion(value, requestStates))
    throw new Error("invalid_purchase_request");
  const record = value as PurchaseRequestRecord;
  if (
    record.site_id !== site ||
    (id !== undefined && record.id !== id) ||
    (record.destination
      ? record.part_bin_id !== null ||
        !["item", "service"].includes(record.destination.line_kind) ||
        typeof record.destination.part_id !== "string" ||
        typeof record.destination.work_order_id !== "string"
      : typeof record.part_bin_id !== "string") ||
    (record.part_id !== undefined && typeof record.part_id !== "string") ||
    typeof record.part_name !== "string" ||
    typeof record.vendor_name !== "string" ||
    !Array.isArray(record.jobs) ||
    record.jobs.some(
      (job) =>
        !job ||
        typeof job.work_order_id !== "string" ||
        !Number.isSafeInteger(job.units),
    ) ||
    (record.allocation_orders !== undefined &&
      (!Array.isArray(record.allocation_orders) ||
        record.allocation_orders.some(
          (order) =>
            !order ||
            typeof order.id !== "string" ||
            typeof order.vendor_name !== "string" ||
            typeof order.total_cost !== "string" ||
            typeof order.currency !== "string" ||
            !orderStates.includes(order.status),
        ))) ||
    (record.allocation_remaining !== undefined &&
      (!Number.isSafeInteger(record.allocation_remaining) ||
        record.allocation_remaining < 0)) ||
    !Array.isArray(record.available_actions) ||
    record.available_actions.some((action) => !actions.includes(action)) ||
    (record.order !== null && !isVersion(record.order, orderStates))
  )
    throw new Error("invalid_purchase_request");
  if (record.suggested_by !== undefined) parseSuggestedBy(record.suggested_by);
  if (!record.order) return record;
  const { dispatch: sent, ...orderRest } = record.order;
  const dispatch = parsePurchaseOrderDispatch(sent);
  return {
    ...record,
    order: { ...orderRest, ...(dispatch && { dispatch }) },
  };
}

export function parsePurchaseResponse(
  value: unknown,
  site: string,
  id?: string,
) {
  if (typeof value !== "object" || value === null || !("request" in value))
    throw new Error("invalid_purchase_request");
  return parsePurchaseRequest(value.request, site, id);
}

export function parsePurchaseRequests(value: unknown, site: string) {
  if (typeof value !== "object" || value === null || !("requests" in value))
    throw new Error("invalid_purchase_requests");
  const { requests, next } = value as { requests: unknown; next?: unknown };
  if (!Array.isArray(requests) || (next !== null && typeof next !== "string"))
    throw new Error("invalid_purchase_requests");
  return { rows: requests.map((row) => parsePurchaseRequest(row, site)), next };
}

export function allocatedPurchaseRows(rows: readonly PurchaseRequestRecord[]) {
  const orders = new Map<
    string,
    NonNullable<PurchaseRequestRecord["allocation_orders"]>[number]
  >();
  for (const row of rows)
    for (const order of row.allocation_orders ?? [])
      orders.set(order.id, order);
  return [...orders.values()];
}

export function purchaseQueueDetail({
  partName,
  quantity,
  unit,
  lineCount = 1,
}: {
  partName?: string;
  quantity?: number;
  unit?: string;
  lineCount?: number;
}): string {
  if (!partName) return "";
  if (lineCount > 1)
    return t("session.purchases.moreLines", {
      part: partName,
      more: lineCount - 1,
    });
  if (quantity === undefined) return partName;
  return unit
    ? `${partName} · ${quantity} ${unit}`
    : `${partName} · ${quantity}`;
}

export function purchaseCommand(
  request: PurchaseRequestRecord,
  action: "approve" | "reject" | "create" | "dispatch",
) {
  if (!request.available_actions.includes(action)) return null;
  const path = `${purchaseRequestsPath(request.site_id)}/${encodeURIComponent(request.id)}`;
  const order = request.order;
  if (action === "create")
    return order
      ? null
      : { path: `${path}/order`, body: { version: request.version } };
  if (action === "dispatch")
    return order
      ? {
          path: `${path}/order/dispatch-fixture`,
          body: { version: order.version, confirmed: true },
        }
      : null;
  return {
    path: `${path}${order ? "/order" : ""}/decision`,
    body: { version: (order ?? request).version, decision: action },
  };
}

export interface PurchaseRequestPreview {
  demand: { needed: number; pending: number; remaining: number } | null;
  projection: {
    projected_available: number;
    excess_over_maximum: number;
  } | null;
  terms: (PurchaseTerms & { lead_time_days?: number }) | null;
  currency: string;
  replenishment?: {
    suggestion: ReplenishmentSuggestion;
    units: number;
    review_token: string | null;
  };
}

export function parsePurchasePreview(value: unknown): PurchaseRequestPreview {
  const result = value as PurchaseRequestPreview;
  if (
    !result ||
    (result.terms === null
      ? !result.replenishment || result.replenishment.review_token !== null
      : typeof result.terms?.total_cost !== "string" ||
        typeof result.terms.stock_units !== "number") ||
    typeof result.currency !== "string" ||
    (result.demand !== null &&
      ![
        result.demand?.needed,
        result.demand?.pending,
        result.demand?.remaining,
      ].every(Number.isFinite)) ||
    (result.projection !== null &&
      ![
        result.projection?.projected_available,
        result.projection?.excess_over_maximum,
      ].every(Number.isFinite))
  )
    throw new Error("invalid_purchase_preview");
  if (!result.replenishment) return result;
  const { units, review_token } = result.replenishment;
  if (
    !Number.isSafeInteger(units) ||
    units < 0 ||
    (units === 0
      ? review_token !== null
      : typeof review_token !== "string" ||
        !/^[a-f0-9]{64}$/.test(review_token))
  )
    throw new Error("invalid_replenishment_review");
  return {
    ...result,
    replenishment: {
      units,
      review_token,
      suggestion: parseStockAlert(result.replenishment),
    },
  };
}

export const allocatedOrdersPath = (site: string) =>
  `/api/sites/${encodeURIComponent(site)}/purchase-allocated-orders`;

export type AllocationLineDraft = {
  offer: string;
  units: string;
  jobs: Record<string, string>;
};

export type AllocationInputLine = {
  request_id: string;
  version: number;
  part_vendor_id: string;
  units: number;
  jobs: PurchaseJob[];
};

/** A line by its request code and part, as one part can have several requests. */
export function allocatedLineName(
  lines: readonly {
    id: string;
    part_name?: string;
    request_id: string;
    request_code?: string;
  }[],
  id: string,
) {
  const line = lines.find((line) => line.id === id);
  return (
    [line?.request_code, line?.part_name].filter(Boolean).join(" · ") ||
    line?.request_id ||
    ""
  );
}

/**
 * The request, vendor row and field (or work order id) to correct: reading the
 * form in order, the first value that no later value can make right. Every later
 * vendor row needs a unit. A row beyond the last unit has only its vendor
 * flagged, beside Discard.
 */
export type AllocationFault = {
  invalid: string;
  row: number;
  field: "offer" | "units" | (string & {});
};

const wholeUnits = (input: string) => (/^\d+$/.test(input) ? Number(input) : 0);

/** What the draft assigns, and what it leaves of the request's saved balance. */
export function allocationBalanceText(
  source: Pick<PurchaseRequestRecord, "allocation_remaining">,
  rows: readonly AllocationLineDraft[],
) {
  const assigned = rows.reduce((sum, row) => sum + wholeUnits(row.units), 0);
  const left = Math.max(0, (source.allocation_remaining ?? 0) - assigned);
  return `${purchaseCopy.assigned} ${assigned} · ${purchaseCopy.remaining} ${left}`;
}

export function allocationRowText(
  row: AllocationLineDraft,
  allRows: readonly AllocationLineDraft[],
  offers: readonly PartVendorSummary[],
  direct: boolean,
): string[] {
  const priced = ({ offer: id, units }: AllocationLineDraft) => {
    const offer = offers.find((offer) => offer.id === id);
    const { last_price } = offer ?? {};
    const terms =
      offer && last_price
        ? purchaseTerms(
            { ...offer, last_price, lead_time_days: null },
            wholeUnits(units),
            "",
            true,
          )
        : null;
    return { offer, terms };
  };
  const { offer, terms } = priced(row);
  if (!offer) return [];
  const expected = `${purchaseCopy.expected} ${offer.expected_arrival_date ?? "–"}`;
  if (!terms) return [expected];
  const order = allRows.flatMap((other) => {
    const { offer: shared, terms } = priced(other);
    return terms && shared?.vendor_id === offer.vendor_id
      ? [BigInt(terms.total_minor)]
      : [];
  });
  const cost = [
    expected,
    `${purchaseCopy.total} ${terms.total_cost} ${offer.currency}`,
  ];
  if (order.length > 1)
    cost.push(
      `${purchaseCopy.orderTotal} ${formatMinor(order.reduce((sum, total) => sum + total, 0n))} ${offer.currency}`,
    );
  return [
    `${purchasePackLine(terms)} · ${direct ? purchaseCopy.units : purchaseCopy.stockUnits} ${terms.stock_units}`,
    cost.join(" · "),
  ];
}

export function groupAllocationDraft(
  sources: readonly PurchaseRequestRecord[],
  draft: Record<string, AllocationLineDraft[]>,
  vendorByOffer: ReadonlyMap<string, string>,
): AllocationFault | { orders: AllocationInputLine[][] } {
  const orders = new Map<string, AllocationInputLine[]>();
  for (const source of sources) {
    const assigned = new Map<string, number>();
    let total = 0;
    const rows = draft[source.id] ?? [];
    const remaining = source.allocation_remaining ?? 0;
    const limits = new Map(
      source.allocation_jobs?.map((job) => [job.work_order_id, job.units]),
    );
    const shown = [...limits.keys()];
    const fault = (row: number, field: AllocationFault["field"]) => ({
      invalid: source.id,
      row,
      field,
    });
    if (!rows.length) return fault(0, "offer");
    for (const [index, row] of rows.entries()) {
      const units = wholeUnits(row.units);
      const vendor = vendorByOffer.get(row.offer);
      const group = (vendor && orders.get(vendor)) || [];
      if (
        !vendor ||
        index >= remaining ||
        group.some((line) => line.request_id === source.id)
      )
        return fault(index, "offer");
      total += units;
      const rowsToFill = Math.min(rows.length, remaining) - index - 1;
      if (units <= 0 || total + rowsToFill > remaining)
        return fault(index, "units");
      const jobs = Object.entries(row.jobs)
        .flatMap(([work_order_id, input]) =>
          input === "" || input === "0"
            ? []
            : [
                {
                  work_order_id,
                  units: /^\d+$/.test(input) ? Number(input) : NaN,
                },
              ],
        )
        .sort(
          (a, b) =>
            shown.indexOf(a.work_order_id) - shown.indexOf(b.work_order_id),
        );
      let left = units;
      for (const job of jobs) {
        left -= job.units;
        const limit = limits.get(job.work_order_id);
        const given = (assigned.get(job.work_order_id) ?? 0) + job.units;
        if (
          !Number.isSafeInteger(job.units) ||
          job.units <= 0 ||
          left < 0 ||
          given > (limit ?? given)
        )
          return fault(
            index,
            limit === undefined ? "units" : job.work_order_id,
          );
        assigned.set(job.work_order_id, given);
      }
      group.push({
        request_id: source.id,
        version: source.version,
        part_vendor_id: row.offer,
        units,
        jobs,
      });
      orders.set(vendor, group);
    }
  }
  return { orders: [...orders.values()] };
}

export type AllocationBatch = {
  batch_id: string;
  orders: readonly AllocationInputLine[][];
  review_token?: string;
};
export type AllocationPreview = {
  token: string;
  preview: {
    vendor_id: string;
    total_minor: string;
    currency: string;
    status: "pending" | "approved";
    approval_reasons?: PurchaseApprovalReason[];
    lines: (AllocationInputLine & { terms: PurchaseTerms })[];
  }[];
};

export function parseAllocationPreview(value: unknown): AllocationPreview {
  const result = value as AllocationPreview;
  if (
    !result ||
    typeof result.token !== "string" ||
    !Array.isArray(result.preview) ||
    result.preview.some(
      (order) =>
        !order ||
        typeof order.vendor_id !== "string" ||
        typeof order.currency !== "string" ||
        !/^\d+$/.test(order.total_minor) ||
        !["pending", "approved"].includes(order.status) ||
        (order.approval_reasons !== undefined &&
          !Array.isArray(order.approval_reasons)) ||
        !Array.isArray(order.lines) ||
        order.lines.some(
          (line: AllocationPreview["preview"][number]["lines"][number]) =>
            !line?.terms ||
            typeof line.request_id !== "string" ||
            !Number.isSafeInteger(line.terms.stock_units),
        ),
    )
  )
    throw new Error("invalid_allocation_preview");
  return result;
}

export function allocationApprovalText(
  order: Pick<
    AllocationPreview["preview"][number],
    "status" | "approval_reasons"
  >,
) {
  const reasons = purchaseApprovalReasons.filter((reason) =>
    order.approval_reasons?.includes(reason),
  );
  return [
    purchaseCopy[order.status],
    ...(reasons.length ? [purchaseCopy.reapproval] : []),
    ...reasons.map((reason) => purchaseCopy.approvalReason(reason)),
  ].join(" · ");
}

export function parseSavedAllocations(value: unknown) {
  const result = value as { orders: { id: string }[] };
  if (
    !Array.isArray(result?.orders) ||
    !result.orders.length ||
    result.orders.some((order) => typeof order?.id !== "string")
  )
    throw new Error("invalid_allocation_orders");
  return result;
}

export type AllocatedOrderRecord = {
  order: {
    id: string;
    code?: string;
    site_id: string;
    status: PurchaseOrderStatus;
    version: number;
    decision_reason: string | null;
  };
  vendor_name: string;
  can_edit: boolean;
  vendors: { id: string; name: string }[];
  available_actions: PurchaseDecision[];
  lines: {
    id: string;
    request_id: string;
    request_code?: string;
    part_name?: string;
    part_unit?: string;
    destination?: DirectPurchaseDestination;
    service_date?: PurchaseServiceDate | null;
    can_record_service_date?: boolean;
    assigned_units: number;
    terms: Terms;
    jobs: PurchaseJob[];
    receiving?: PurchaseReceiving;
  }[];
  dispatch?: PurchaseOrderDispatch;
};

export function parseAllocatedOrder(
  value: unknown,
  site: string,
  id: string,
): AllocatedOrderRecord {
  const record = value as AllocatedOrderRecord;
  if (
    record?.order?.id !== id ||
    record.order.site_id !== site ||
    !orderStates.includes(record.order.status) ||
    !Number.isSafeInteger(record.order.version) ||
    typeof record.vendor_name !== "string" ||
    typeof record.can_edit !== "boolean" ||
    !Array.isArray(record.vendors) ||
    record.vendors.some(
      (vendor) =>
        typeof vendor?.id !== "string" || typeof vendor.name !== "string",
    ) ||
    !Array.isArray(record.available_actions) ||
    record.available_actions.some(
      (action) => action !== "approve" && action !== "reject",
    ) ||
    !Array.isArray(record.lines) ||
    !record.lines.length ||
    record.lines.some(
      (line) =>
        !line?.terms ||
        typeof line.request_id !== "string" ||
        !Number.isSafeInteger(line.assigned_units) ||
        !Array.isArray(line.jobs),
    )
  )
    throw new Error("invalid_allocated_order");
  const { dispatch: sent, ...rest } = record;
  const dispatch = parsePurchaseOrderDispatch(sent);
  return {
    ...rest,
    ...(dispatch && { dispatch }),
    lines: record.lines.map((line) =>
      line.receiving === undefined
        ? line
        : { ...line, receiving: parsePurchaseReceiving(line.receiving) },
    ),
  };
}

export type AllocatedOrderDraft = {
  line: string;
  units: string;
  date: string;
  vendor: string;
};

export function allocatedRevisionInput(
  draft: AllocatedOrderDraft,
  version: number,
) {
  const units = /^\d+$/.test(draft.units) ? Number(draft.units) : NaN;
  if (
    !Number.isSafeInteger(units) ||
    units < 1 ||
    (draft.date && !/^\d{4}-\d{2}-\d{2}$/.test(draft.date))
  )
    return null;
  return draft.vendor
    ? {
        version,
        units,
        vendor_id: draft.vendor,
        ...(draft.date && { expected_date: draft.date }),
      }
    : { version, units, expected_date: draft.date || null };
}

export type AllocatedRevision = {
  token: string;
  preview: {
    status: AllocatedOrderRecord["order"]["status"];
    currency: string;
    lines: { id: string; assigned_units: number; terms: PurchaseTerms }[];
  };
};

export function parseAllocatedRevision(value: unknown): AllocatedRevision {
  const revision = value as AllocatedRevision;
  if (
    typeof revision?.token !== "string" ||
    !orderStates.includes(revision.preview?.status) ||
    !Array.isArray(revision.preview.lines) ||
    !revision.preview.lines.length ||
    revision.preview.lines.some(
      (line) => !line?.terms || typeof line.id !== "string",
    )
  )
    throw new Error("invalid_allocation_revision");
  return revision;
}
