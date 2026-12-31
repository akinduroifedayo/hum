import {
  parseReportEvidencePage,
  parseReportSnapshot,
  parseReportSnapshotReaders,
  parseReportSnapshots,
  type ReportEvidenceAsk,
  type SaveReportSnapshot,
} from "@hum/session";
import {
  createCaller,
  type Fetch,
  humFetch,
  readingStops,
} from "./api-call.ts";
import { parseReportError } from "./pm-compliance-api.ts";

export function createReportSnapshotsApi(fetchImpl: Fetch = humFetch) {
  const call = createCaller(readingStops(fetchImpl), parseReportError);
  const at = (site: string, ...rest: string[]) =>
    ["/api/sites", ...[site, ...rest].map(encodeURIComponent)].join("/");
  return {
    list: (site: string, report: string) =>
      call(
        at(site, "reports", report, "snapshots"),
        { method: "GET" },
        parseReportSnapshots,
      ),
    /** Repeat it with the same id after a lost answer: Hum keeps one. */
    capture: (site: string, id: string, snapshot: SaveReportSnapshot) =>
      call(
        at(site, "report-snapshots", id),
        { method: "PUT", body: snapshot },
        parseReportSnapshot,
      ),
    open: (site: string, id: string) =>
      call(
        at(site, "report-snapshots", id),
        { method: "GET" },
        parseReportSnapshot,
      ),
    evidence: (
      site: string,
      id: string,
      chart: string,
      { group, from, limit }: ReportEvidenceAsk,
    ) => {
      const query = new URLSearchParams({
        chart,
        from: String(from),
        limit: String(limit),
      });
      if (group) query.set("group", group.key ?? "");
      return call(
        `${at(site, "report-snapshots", id, "evidence")}?${query}`,
        { method: "GET" },
        parseReportEvidencePage,
      );
    },
    readers: (site: string, id: string) =>
      call(
        at(site, "report-snapshots", id, "readers"),
        { method: "GET" },
        parseReportSnapshotReaders,
      ),
    addReader: (site: string, id: string, person: string) =>
      call(
        at(site, "report-snapshots", id, "readers", person),
        { method: "PUT" },
        parseReportSnapshotReaders,
      ),
    removeReader: (site: string, id: string, person: string) =>
      call(
        at(site, "report-snapshots", id, "readers", person),
        { method: "DELETE" },
        parseReportSnapshotReaders,
      ),
  };
}
