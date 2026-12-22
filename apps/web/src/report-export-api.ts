import type { ReportExportRequest } from "@hum/session";
import { type Fetch, humFetch, type Result } from "./api-call.ts";
import { parseReportError } from "./pm-compliance-api.ts";
import type { PmError } from "./pms-api.ts";

/**
 * Makes one file from a ready run. The server checks access and logs it each
 * time, so ask again rather than keeping the file. `signal` stops waiting.
 */
export function createReportExportApi(fetchImpl: Fetch = humFetch) {
  return async (
    site: string,
    run: string,
    request: ReportExportRequest,
    signal?: AbortSignal,
  ): Promise<Result<Blob, PmError>> => {
    try {
      const res = await fetchImpl(
        `/api/sites/${encodeURIComponent(site)}/report-runs/${encodeURIComponent(run)}/exports`,
        {
          method: "POST",
          credentials: "same-origin",
          cache: "no-store",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(request),
          ...(signal && { signal }),
        },
      );
      if (res.ok) return { ok: true, value: await res.blob() };
      const body: unknown = await res.json().catch(() => undefined);
      return {
        ok: false,
        error: parseReportError(body) ?? {
          error: "server_error",
          status: res.status,
        },
      };
    } catch {
      return {
        ok: false,
        error: { error: signal?.aborted ? "cancelled" : "no_connection" },
      };
    }
  };
}
