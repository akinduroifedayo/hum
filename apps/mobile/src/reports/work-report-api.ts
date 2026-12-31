import {
  parseWorkMoves,
  parseWorkReport,
  type WorkMovesRead,
  type WorkReportRead,
} from "@hum/session/work-report";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";
import { type ComplianceError, parseError } from "../pm-compliance/api.ts";

/** The report read, and as Hum sent it, which is what the phone keeps. */
export interface WorkReportSent {
  read: WorkReportRead;
  sent: unknown;
}

export interface WorkReportApi {
  report(
    query: string,
    signal: AbortSignal,
  ): Promise<Answer<WorkReportSent, ComplianceError>>;
  moves(
    query: string,
    signal: AbortSignal,
  ): Promise<Answer<WorkMovesRead, ComplianceError>>;
}

/** A year of a busy site takes Hum longer than one record does. */
const TIMEOUT_MS = 30_000;

export function workReportApi(
  baseUrl: string,
  token: string,
  siteId: string,
  options: ApiOptions = {},
): WorkReportApi {
  const call = apiCaller(baseUrl, parseError, {
    ...options,
    timeoutMs: options.timeoutMs ?? TIMEOUT_MS,
  });
  const path = `/api/sites/${encodeURIComponent(siteId)}/work-movement`;
  return {
    report: (query, signal) =>
      call(
        `${path}?${query}`,
        { method: "GET", secret: true, token, signal },
        (body) => ({ read: parseWorkReport(body), sent: body }),
      ),
    moves: (query, signal) =>
      call(
        // i18n-ignore: an address on the server
        `${path}/moves?${query}`,
        { method: "GET", secret: true, token, signal },
        parseWorkMoves,
      ),
  };
}
