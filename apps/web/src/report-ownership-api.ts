import {
  parseReportActivity,
  parseReportsAwaitingOwner,
  parseReportTransfer,
  type ReportActivityFilter,
} from "@hum/session";
import { createCaller, type Fetch, humFetch } from "./api-call.ts";
import { parseReportError } from "./pm-compliance-api.ts";

export function createReportOwnershipApi(fetchImpl: Fetch = humFetch) {
  const call = createCaller(fetchImpl, parseReportError);
  const at = (site: string, ...rest: string[]) =>
    ["/api/sites", ...[site, ...rest].map(encodeURIComponent)].join("/");
  return {
    awaiting: (site: string) =>
      call(
        at(site, "report-transfers"),
        { method: "GET" },
        parseReportsAwaitingOwner,
      ),
    transfer: (site: string, report: string, person: string) =>
      call(
        at(site, "report-transfers", report),
        { method: "PUT", body: { person_id: person } },
        parseReportTransfer,
      ),
    activity: (
      site: string,
      { events, ...filter }: ReportActivityFilter = {},
    ) => {
      const query = new URLSearchParams();
      for (const [name, value] of Object.entries(filter))
        if (value !== undefined) query.set(name, value);
      if (events) query.set("event", events.join(","));
      const all = at(site, "report-activity");
      const asked = query.toString();
      return call(
        // i18n-ignore: an API path
        asked ? `${all}?${asked}` : all,
        { method: "GET" },
        parseReportActivity,
      );
    },
  };
}
