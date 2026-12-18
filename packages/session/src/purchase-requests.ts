import type { PurchaseAction } from "./purchase-client.ts";
import type {
  PurchaseJob,
  PurchaseOrderStatus,
  PurchaseRequestStatus,
  PurchaseTerms,
} from "./purchasing.ts";

type Terms = PurchaseTerms & {
  currency: string;
  lead_time_days: number | null;
};
type RequestVersion<Status> = {
  id: string;
  version: number;
  status: Status;
  terms: Terms;
};

export type PurchaseRequestRecord = RequestVersion<PurchaseRequestStatus> & {
  site_id: string;
  part_name: string;
  vendor_name: string;
  part_bin_id: string;
  part_id?: string;
  jobs: PurchaseJob[];
  order: RequestVersion<PurchaseOrderStatus> | null;
  available_actions: PurchaseAction[];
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
    typeof record.part_bin_id !== "string" ||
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
    !Array.isArray(record.available_actions) ||
    record.available_actions.some((action) => !actions.includes(action)) ||
    (record.order !== null && !isVersion(record.order, orderStates))
  )
    throw new Error("invalid_purchase_request");
  return record;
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
  terms: PurchaseTerms & { lead_time_days?: number };
  currency: string;
}

export function parsePurchasePreview(value: unknown): PurchaseRequestPreview {
  const result = value as PurchaseRequestPreview;
  if (
    !result?.terms ||
    typeof result.terms.total_cost !== "string" ||
    typeof result.terms.stock_units !== "number" ||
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
  return result;
}
