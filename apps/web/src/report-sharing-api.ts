import {
  parseReportSharing,
  type ReportAudience,
  type ReportGrantAccess,
  type SaveReportAudience,
} from "@hum/session";
import { createCaller, type Fetch, humFetch } from "./api-call.ts";
import { parseReportError } from "./pm-compliance-api.ts";

/** Who a report is shared with, for its owner; every change answers with all of it as it is now. */
export function createReportSharingApi(fetchImpl: Fetch = humFetch) {
  const call = createCaller(fetchImpl, parseReportError);
  const at = (site: string, report: string, ...rest: string[]) =>
    [
      "/api/sites",
      ...[site, "reports", report, ...rest].map(encodeURIComponent),
    ].join("/");
  const setAudience = (
    site: string,
    report: string,
    body: SaveReportAudience,
  ) =>
    call(
      at(site, report, "audiences"),
      { method: "PUT", body },
      parseReportSharing,
    );
  return {
    read: (site: string, report: string) =>
      call(at(site, report, "sharing"), { method: "GET" }, parseReportSharing),
    share: (
      site: string,
      report: string,
      audience: ReportAudience,
      access: ReportGrantAccess,
    ) => setAudience(site, report, { audience, access }),
    unshare: (site: string, report: string, audience: ReportAudience) =>
      setAudience(site, report, { audience, access: null }),
    block: (site: string, report: string, person: string) =>
      call(
        at(site, report, "blocks", person),
        { method: "PUT" },
        parseReportSharing,
      ),
    unblock: (site: string, report: string, person: string) =>
      call(
        at(site, report, "blocks", person),
        { method: "DELETE" },
        parseReportSharing,
      ),
  };
}
