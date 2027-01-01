import { parseWorkMoves, parseWorkReport } from "@hum/session/work-report";
import { createCaller, type Fetch, humFetch } from "./api-call.ts";
import { parseReportError } from "./pm-compliance-api.ts";

export function createWorkReportApi(fetchImpl: Fetch = humFetch) {
  const call = createCaller(fetchImpl, parseReportError);
  const base = (site: string) =>
    `/api/sites/${encodeURIComponent(site)}/work-movement`;
  return {
    /** `query` comes from `workReportQuery`. */
    report: (site: string, query: string) =>
      call(`${base(site)}?${query}`, { method: "GET" }, parseWorkReport),
    /** `query` comes from `workMovesQuery`. */
    moves: (site: string, query: string) =>
      // i18n-ignore: an address
      call(`${base(site)}/moves?${query}`, { method: "GET" }, parseWorkMoves),
  };
}

export type WorkReportApi = ReturnType<typeof createWorkReportApi>;
