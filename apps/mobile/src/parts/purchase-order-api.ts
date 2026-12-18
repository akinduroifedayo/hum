import {
  type PurchaseJob,
  type PurchaseRequestRecord,
  parsePurchaseOrder,
  parsePurchasePreview,
  parsePurchaseRequests,
  parsePurchaseResponse,
  purchaseCommand,
  purchaseOrderPath,
  purchaseRequestsPath,
} from "@hum/session";
import { type ApiOptions, apiCaller } from "../auth/api.ts";

export type PhonePurchaseAction = Parameters<typeof purchaseCommand>[1];

export function phonePurchases(
  baseUrl: string,
  token: string,
  options?: ApiOptions,
) {
  const call = apiCaller(baseUrl, () => null, options);
  const get = (signal: AbortSignal) => ({
    method: "GET" as const,
    secret: true,
    token,
    signal,
    fallbackHttpError: "unavailable" as const,
  });
  const write = (
    signal: AbortSignal,
    method: "POST" | "PATCH",
    body: object,
  ) => ({
    ...get(signal),
    method,
    body,
  });
  return {
    preview(
      site: string,
      input: { part_bin_id: string; part_vendor_id: string; units: number },
      signal: AbortSignal,
    ) {
      return call(
        `${purchaseRequestsPath(site)}/preview`,
        write(signal, "POST", input),
        parsePurchasePreview,
      );
    },
    submit(
      site: string,
      body: {
        part_bin_id: string;
        part_vendor_id: string;
        units: number;
        jobs: PurchaseJob[];
      },
      signal: AbortSignal,
    ) {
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
    record(
      site: string,
      target: { id: string; kind: "request" | "order" },
      signal: AbortSignal,
    ) {
      const path =
        target.kind === "order"
          ? purchaseOrderPath(site, target.id)
          : `${purchaseRequestsPath(site)}/${encodeURIComponent(target.id)}`;
      return call(path, get(signal), (body) => {
        if (target.kind === "order") {
          const order = parsePurchaseOrder(body, site, target.id);
          const request = parsePurchaseResponse(body, site);
          if (
            request.order?.id !== order.id ||
            request.order.version !== order.version
          )
            throw new Error("invalid_purchase_order");
          return request;
        }
        return parsePurchaseResponse(body, site, target.id);
      });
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
      return call(
        command.path,
        { ...get(signal), method: "POST", body: command.body },
        (body) => parsePurchaseResponse(body, record.site_id, record.id),
      );
    },
  };
}

export type PhonePurchases = ReturnType<typeof phonePurchases>;
