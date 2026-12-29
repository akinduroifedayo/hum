import {
  type AllocationBatch,
  allocatedOrdersPath,
  allocatedReceiptPath,
  type NewPurchaseRequest,
  type PurchaseDecision,
  type PurchaseDelivery,
  type PurchaseOrderRecord,
  type PurchaseRequestRecord,
  parseAllocatedOrder,
  parseAllocatedRevision,
  parseAllocationPreview,
  parseHeldAmendmentPreview,
  parsePurchaseOrder,
  parsePurchasePreview,
  parsePurchaseRequests,
  parsePurchaseResponse,
  parsePurchaseSuggestion,
  parseReceivablePurchaseOrders,
  parseSavedAllocations,
  parseWorkOrderDetail,
  purchaseCommand,
  purchaseOrderPath,
  purchaseReceiptInput,
  purchaseReceiptsPath,
  purchaseRequestsPath,
  purchaseSuggestionPath,
  receivablePurchaseOrdersPath,
} from "@hum/session";
import { type ApiOptions, apiCaller } from "../auth/api.ts";
import { automaticReads, humFetch } from "../auth/server.ts";

export type PhonePurchaseRecord = PurchaseRequestRecord & {
  receivingOrder?: PurchaseOrderRecord;
};

export type PhonePurchaseAction = Parameters<typeof purchaseCommand>[1];

/**
 * Hum's no, with the one word a screen acts on. Only an answer below 500 is a
 * no: after a server error, or no answer, nobody knows whether a change was
 * saved, and that is `unreachable`.
 */
const refusal =
  <Known extends string = never>(known?: Known) =>
  (body: unknown): Known | "unavailable" =>
    known !== undefined &&
    body &&
    typeof body === "object" &&
    "error" in body &&
    body.error === known
      ? known
      : "unavailable";

export function phonePurchases(
  baseUrl: string,
  token: string,
  options?: ApiOptions,
) {
  const call = apiCaller(baseUrl, refusal(), options);
  // Reads one field, showing nothing of the approval, so Hum takes it for no look at it.
  const callQuietly = apiCaller(baseUrl, refusal(), {
    ...options,
    fetch: automaticReads(options?.fetch ?? humFetch),
  });
  const receiptCall = apiCaller(baseUrl, refusal("version_changed"), options);
  const exceptionCall = apiCaller(
    baseUrl,
    refusal("amendment_pending"),
    options,
  );
  const get = (signal: AbortSignal) => ({
    method: "GET" as const,
    secret: true,
    token,
    signal,
  });
  const write = (
    signal: AbortSignal,
    method: "POST" | "PATCH" | "PUT",
    body: object,
  ) => ({
    ...get(signal),
    method,
    body,
  });
  return {
    previewHeldAmendment(path: string, signal: AbortSignal) {
      return exceptionCall(path, get(signal), parseHeldAmendmentPreview);
    },
    resolveDelivery(path: string, body: object, signal: AbortSignal) {
      return exceptionCall(path, write(signal, "POST", body), () => null);
    },
    serviceBookings(id: string, signal: AbortSignal) {
      return callQuietly(
        `/api/work-orders/${encodeURIComponent(id)}`,
        get(signal),
        (body) => parseWorkOrderDetail(body)?.service_bookings ?? [],
      );
    },
    saveServiceDate(
      path: string,
      body: { vendor_date: string | null; version: number },
      signal: AbortSignal,
    ) {
      return call(path, write(signal, "PUT", body), () => null);
    },
    allocatedOrder(site: string, id: string, signal: AbortSignal) {
      return call(
        `${allocatedOrdersPath(site)}/${encodeURIComponent(id)}`,
        get(signal),
        (body) => parseAllocatedOrder(body, site, id),
      );
    },
    previewAllocatedRevision(
      site: string,
      id: string,
      line: string,
      body: object,
      signal: AbortSignal,
    ) {
      return call(
        `${allocatedOrdersPath(site)}/${encodeURIComponent(id)}/lines/${encodeURIComponent(line)}/preview`,
        write(signal, "POST", body),
        parseAllocatedRevision,
      );
    },
    saveAllocatedRevision(
      site: string,
      id: string,
      line: string,
      body: object,
      signal: AbortSignal,
    ) {
      return call(
        `${allocatedOrdersPath(site)}/${encodeURIComponent(id)}/lines/${encodeURIComponent(line)}`,
        write(signal, "PATCH", body),
        (value) => value,
      );
    },
    decideAllocation(
      site: string,
      id: string,
      body: {
        version: number;
        decision: PurchaseDecision;
        reason: string | null;
      },
      signal: AbortSignal,
    ) {
      return call(
        `${allocatedOrdersPath(site)}/${encodeURIComponent(id)}/decision`,
        write(signal, "POST", body),
        (value) => value,
      );
    },
    previewAllocation(
      site: string,
      body: AllocationBatch,
      signal: AbortSignal,
    ) {
      return call(
        `${allocatedOrdersPath(site)}/preview`,
        write(signal, "POST", body),
        parseAllocationPreview,
      );
    },
    saveAllocation(site: string, body: AllocationBatch, signal: AbortSignal) {
      return call(
        allocatedOrdersPath(site),
        write(signal, "POST", body),
        parseSavedAllocations,
      );
    },
    /** What an automation rule suggested (#1502). Reading it requests nothing. */
    suggestion(site: string, id: string, signal: AbortSignal) {
      return call(purchaseSuggestionPath(site, id), get(signal), (body) => {
        const suggestion = parsePurchaseSuggestion(body);
        if (suggestion.id !== id || suggestion.site_id !== site)
          throw new Error("invalid_purchase_suggestion");
        return suggestion;
      });
    },
    preview(
      site: string,
      input: {
        part_bin_id: string;
        part_vendor_id: string;
        units?: number;
        alert_id?: string;
        pm_work_order_id?: string;
      },
      signal: AbortSignal,
    ) {
      return call(
        `${purchaseRequestsPath(site)}/preview`,
        write(signal, "POST", input),
        parsePurchasePreview,
      );
    },
    previewDirect(site: string, body: NewPurchaseRequest, signal: AbortSignal) {
      return call(
        `${purchaseRequestsPath(site)}/direct-preview`,
        write(signal, "POST", body),
        parsePurchasePreview,
      );
    },
    submit(site: string, body: NewPurchaseRequest, signal: AbortSignal) {
      return call(
        purchaseRequestsPath(site),
        write(signal, "POST", body),
        (value) => parsePurchaseResponse(value, site),
      );
    },
    amend(
      record: PurchaseRequestRecord,
      body: {
        version: number;
        units: number;
        part_vendor_id?: string;
        expected_date?: string | null;
      },
      signal: AbortSignal,
    ) {
      return call(
        `${purchaseRequestsPath(record.site_id)}/${encodeURIComponent(record.id)}/order`,
        write(signal, "PATCH", body),
        (value) => parsePurchaseResponse(value, record.site_id, record.id),
      );
    },
    list(site: string, signal: AbortSignal, before?: string) {
      const cursor = before ? `?before=${encodeURIComponent(before)}` : "";
      return call(purchaseRequestsPath(site) + cursor, get(signal), (body) =>
        parsePurchaseRequests(body, site),
      );
    },
    receivable(site: string, search: string, signal: AbortSignal) {
      return call(
        receivablePurchaseOrdersPath(site, search),
        get(signal),
        parseReceivablePurchaseOrders,
      );
    },
    record(
      site: string,
      target: { id: string; kind: "request" | "order" },
      signal: AbortSignal,
    ) {
      const path =
        target.kind === "order"
          ? purchaseOrderPath(site, target.id)
          : `${purchaseRequestsPath(site)}/${encodeURIComponent(target.id)}`;
      return call(path, get(signal), (body): PhonePurchaseRecord => {
        if (target.kind === "order") {
          const order = parsePurchaseOrder(body, site, target.id);
          const request = parsePurchaseResponse(body, site);
          if (
            request.order?.id !== order.id ||
            request.order.version !== order.version
          )
            throw new Error("invalid_purchase_order");
          return { ...request, receivingOrder: order };
        }
        return parsePurchaseResponse(body, site, target.id);
      });
    },
    receiveAllocated(
      site: string,
      id: string,
      lines: {
        allocation_id: string;
        receipt: ReturnType<typeof purchaseReceiptInput>;
      }[],
      signal: AbortSignal,
    ) {
      return receiptCall(
        `${allocatedOrdersPath(site)}/${encodeURIComponent(id)}/receipts`,
        write(signal, "POST", { lines }),
        () => null,
      );
    },
    receive(
      order: PurchaseOrderRecord,
      operation: string,
      due: number,
      delivery: PurchaseDelivery,
      signal: AbortSignal,
      allocationLine?: string,
    ) {
      return receiptCall(
        allocationLine
          ? allocatedReceiptPath(order.site_id, order.id, allocationLine)
          : purchaseReceiptsPath(order.site_id, order.id),
        write(signal, "POST", purchaseReceiptInput(operation, due, delivery)),
        () => null,
      );
    },
    act(
      record: PurchaseRequestRecord,
      action: PhonePurchaseAction,
      signal: AbortSignal,
    ) {
      const command = purchaseCommand(record, action);
      if (!command)
        return Promise.resolve({
          kind: "refused",
          error: "unavailable",
        } as const);
      return call(command.path, write(signal, "POST", command.body), (body) =>
        parsePurchaseResponse(body, record.site_id, record.id),
      );
    },
  };
}

export type PhonePurchases = ReturnType<typeof phonePurchases>;
