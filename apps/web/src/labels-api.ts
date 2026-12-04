import {
  type LabelError,
  type LabelLookup,
  type LabelPrintRequest,
  parseLabelError,
  parseLabelLookup,
} from "@hum/session";
import { createCaller, type Result } from "./api-call.ts";

export interface PrintedLabels {
  pdf: Blob;
  labels: number;
  pages: number;
}

export interface LabelsApi {
  lookup(token: string): Promise<Result<LabelLookup, LabelError>>;
  /** The server checks, makes the PDF and records the print in one step. */
  print(
    siteId: string,
    request: LabelPrintRequest,
  ): Promise<Result<PrintedLabels, LabelError>>;
}

export function createLabelsApi(
  fetchImpl: typeof fetch = (...a) => fetch(...a),
): LabelsApi {
  const call = createCaller<LabelError>(fetchImpl, parseLabelError);
  return {
    lookup: (token) =>
      call(
        `/api/labels/${encodeURIComponent(token)}`,
        { method: "GET" },
        parseLabelLookup,
      ),

    async print(siteId, request) {
      let res: Response;
      try {
        res = await fetchImpl(`/api/sites/${siteId}/labels`, {
          method: "POST",
          credentials: "same-origin",
          cache: "no-store",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(request),
        });
      } catch {
        return { ok: false, error: { error: "no_connection" } };
      }
      if (!res.ok) {
        const body: unknown = await res.json().catch(() => undefined);
        return {
          ok: false,
          error: parseLabelError(body) ?? {
            error: "server_error",
            status: res.status,
          },
        };
      }
      try {
        const pdf = await res.blob();
        return {
          ok: true,
          value: {
            pdf,
            labels: Number(res.headers.get("x-hum-labels") ?? 0),
            pages: Number(res.headers.get("x-hum-pages") ?? 0),
          },
        };
      } catch {
        return { ok: false, error: { error: "no_connection" } };
      }
    },
  };
}
