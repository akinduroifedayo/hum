import {
  parseReportCombinationAnswer,
  type ReportCombination,
  type ReportCombinationAnswer,
} from "@hum/session";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";

export interface CombinedError {
  error: string;
  /** Which setting Hum refused, for a `bad_request`. */
  field?: string;
}

export type CombinedReply = Answer<ReportCombinationAnswer, CombinedError>;

/** Combined records at one site, read live with this person's own access. */
export interface CombinedReportSource {
  answer(asked: ReportCombination, signal: AbortSignal): Promise<CombinedReply>;
  onLost(error: "signed_out" | "session_ended"): void;
}

function parseCombinedError(body: unknown): CombinedError | null {
  if (typeof body !== "object" || body === null || !("error" in body))
    return null;
  if (typeof body.error !== "string") return null;
  return {
    error: body.error,
    ...("field" in body &&
      typeof body.field === "string" && { field: body.field }),
  };
}

export function combinedReportSource(
  baseUrl: string,
  token: string,
  siteId: string,
  onLost: CombinedReportSource["onLost"],
  options: ApiOptions = {},
): CombinedReportSource {
  const call = apiCaller(baseUrl, parseCombinedError, options);
  const path = `/api/sites/${encodeURIComponent(siteId)}/report-combinations`;
  return {
    answer: (asked, signal) =>
      call(
        path,
        { method: "POST", secret: true, token, body: asked, signal },
        parseReportCombinationAnswer,
      ),
    onLost,
  };
}
