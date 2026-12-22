import {
  parseHandoverDraft,
  parseReportHandovers,
  parseSavedReportHandover,
  type SaveReportHandover,
} from "@hum/session";
import { createCaller, type Fetch, humFetch } from "./api-call.ts";
import { parseReportError } from "./pm-compliance-api.ts";

export function createReportHandoverApi(fetchImpl: Fetch = humFetch) {
  const call = createCaller(fetchImpl, parseReportError);
  const at = (site: string, ...rest: string[]) =>
    [
      "/api/sites",
      ...[site, "report-handovers", ...rest].map(encodeURIComponent),
    ].join("/");
  return {
    list: (site: string) =>
      call(at(site), { method: "GET" }, parseReportHandovers),
    /** Checked against a run of the report as it is filtered now. */
    open: (site: string, id: string, run: string | null) =>
      call(
        run === null
          ? at(site, id)
          : `${at(site, id)}?${new URLSearchParams({ run })}`,
        { method: "GET" },
        parseSavedReportHandover,
      ),
    /** Keep one id for a handover, so a repeat after a lost answer is safe. */
    save: (site: string, id: string, handover: SaveReportHandover) =>
      call(
        at(site, id),
        { method: "PUT", body: handover },
        parseSavedReportHandover,
      ),
    discard: (site: string, id: string) =>
      call(at(site, id), { method: "DELETE" }, () => undefined),
    /** Asks Hum to choose the figures; the run's own results show them. */
    draft: (site: string, id: string, run: string) =>
      call(
        at(site, id, "summary"),
        { method: "POST", body: { run } },
        parseHandoverDraft,
      ),
  };
}
