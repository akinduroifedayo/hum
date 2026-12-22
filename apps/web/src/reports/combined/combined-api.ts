import {
  parseCombinedReportFields,
  parseReportCombinationAnswer,
  type ReportCombination,
} from "@hum/session";
import { createCaller, type Fetch, humFetch } from "../../api-call.ts";

export interface CombinedError {
  error: string;
  /** Which setting Hum refused, for a `bad_request`. */
  field?: string;
}

export function parseCombinedError(body: unknown): CombinedError | null {
  if (typeof body !== "object" || body === null || !("error" in body))
    return null;
  if (typeof body.error !== "string") return null;
  return {
    error: body.error,
    ...("field" in body &&
      typeof body.field === "string" && { field: body.field }),
  };
}

/** Combined records at one site. Both calls only read. */
export function createCombinedApi(fetchImpl: Fetch = humFetch) {
  const call = createCaller(fetchImpl, parseCombinedError);
  const at = (site: string) =>
    `/api/sites/${encodeURIComponent(site)}/report-combinations`;
  return {
    fields: (site: string, signal?: AbortSignal) =>
      call(
        `${at(site)}/fields`,
        { method: "GET", signal },
        parseCombinedReportFields,
      ),
    answer: (site: string, asked: ReportCombination, signal?: AbortSignal) =>
      call(
        at(site),
        { method: "POST", body: asked, signal },
        parseReportCombinationAnswer,
      ),
  };
}

export type CombinedApi = ReturnType<typeof createCombinedApi>;
