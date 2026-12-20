import { type PurchaseApprovalReason, purchaseLimitCovers } from "@hum/session";

interface ApprovedRequest {
  id: string;
  siteId: string;
  vendorId: string;
  // Capacity is the current demand. It can differ from the approved quote.
  units: number;
  approvedUnits?: number;
  totalMinor: bigint;
}

interface Allocation {
  requestId: string;
  vendorId: string;
  units: number;
  totalMinor: bigint;
}

/**
 * Evaluate a proposed set of orders against the retained allocations and original
 * request decisions. The caller must load all of them under the purchasing
 * write lock and supply prices derived from server-side terms.
 */
export function checkPurchaseAllocations(
  siteId: string,
  requests: readonly ApprovedRequest[],
  retained: readonly Allocation[],
  orders: readonly { allocations: readonly Allocation[] }[],
  limits: { enabled: boolean; request: bigint | null; order: bigint | null },
) {
  const byId = new Map(requests.map((request) => [request.id, request]));
  if (
    byId.size !== requests.length ||
    requests.some((request) => request.siteId !== siteId) ||
    orders.length === 0 ||
    orders.some((order) => order.allocations.length === 0)
  ) {
    return null;
  }

  const proposed = orders.flatMap((order) => order.allocations);
  const affected = new Set(proposed.map((line) => line.requestId));
  const totals = new Map<
    string,
    { units: number; cost: bigint; vendorChanged: boolean }
  >();
  for (const line of [...retained, ...proposed]) {
    const request = byId.get(line.requestId);
    if (
      !request ||
      !Number.isSafeInteger(line.units) ||
      line.units <= 0 ||
      line.totalMinor < 0n
    ) {
      return null;
    }
    const total = totals.get(line.requestId) ?? {
      units: 0,
      cost: 0n,
      vendorChanged: false,
    };
    total.units += line.units;
    if (total.units > request.units) return null;
    total.cost += line.totalMinor;
    total.vendorChanged ||= line.vendorId !== request.vendorId;
    totals.set(line.requestId, total);
  }

  const requestLimitExceeded: string[] = [];
  const changedApproval = new Map<string, PurchaseApprovalReason[]>();
  for (const request of requests) {
    const total = totals.get(request.id);
    if (!total || !affected.has(request.id)) continue;
    if (
      !purchaseLimitCovers(
        limits.enabled,
        limits.request,
        request.totalMinor.toString(),
        total.cost.toString(),
      )
    ) {
      requestLimitExceeded.push(request.id);
    }
    const reasons: PurchaseApprovalReason[] = [];
    if (total.vendorChanged) reasons.push("vendor");
    if (total.cost > request.totalMinor) reasons.push("cost");
    if (total.units > (request.approvedUnits ?? request.units))
      reasons.push("units");
    if (reasons.length) changedApproval.set(request.id, reasons);
  }

  const orderLimitExceeded = orders.flatMap(({ allocations }, index) => {
    const cost = allocations.reduce((sum, line) => sum + line.totalMinor, 0n);
    return purchaseLimitCovers(limits.enabled, limits.order, cost.toString())
      ? []
      : [index];
  });

  return { requestLimitExceeded, orderLimitExceeded, changedApproval };
}
