import {
  parseReportEvidencePage,
  parseReportRun,
  parseSavedReport,
  parseSavedReports,
  parseSavedReportTemplate,
  parseSavedReportTemplates,
  parseSavedReportView,
  parseSavedReportViews,
  type ReportEvidenceAsk,
  type ReportRunSource,
  type SaveReport,
  type SaveReportTemplate,
  type SaveReportView,
} from "@hum/session";
import { createCaller, type Fetch, humFetch } from "./api-call.ts";
import { parseReportError } from "./pm-compliance-api.ts";

export function createReportBuilderApi(fetchImpl: Fetch = humFetch) {
  const call = createCaller(fetchImpl, parseReportError);
  const at = (site: string, ...rest: string[]) =>
    ["/api/sites", ...[site, ...rest].map(encodeURIComponent)].join("/");
  return {
    list: (site: string) =>
      call(at(site, "reports"), { method: "GET" }, parseSavedReports),
    open: (site: string, id: string) =>
      call(at(site, "reports", id), { method: "GET" }, parseSavedReport),
    save: (site: string, id: string, report: SaveReport) =>
      call(
        at(site, "reports", id),
        { method: "PUT", body: report },
        parseSavedReport,
      ),
    views: (site: string, report: string) =>
      call(
        at(site, "reports", report, "views"),
        { method: "GET" },
        parseSavedReportViews,
      ),
    saveView: (
      site: string,
      report: string,
      id: string,
      view: SaveReportView,
    ) =>
      call(
        at(site, "reports", report, "views", id),
        { method: "PUT", body: view },
        parseSavedReportView,
      ),
    templates: (site: string) =>
      call(
        at(site, "report-templates"),
        { method: "GET" },
        parseSavedReportTemplates,
      ),
    saveTemplate: (site: string, id: string, template: SaveReportTemplate) =>
      call(
        at(site, "report-templates", id),
        { method: "PUT", body: template },
        parseSavedReportTemplate,
      ),
    /** Repeat it with the same id after a lost answer: Hum starts one run. */
    start: (site: string, id: string, source: ReportRunSource) =>
      call(
        at(site, "report-runs"),
        { method: "POST", body: { id, source } },
        parseReportRun,
      ),
    run: (site: string, id: string) =>
      call(at(site, "report-runs", id), { method: "GET" }, parseReportRun),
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
        `${at(site, "report-runs", id, "evidence")}?${query}`,
        { method: "GET" },
        parseReportEvidencePage,
      );
    },
    cancel: (site: string, id: string) =>
      call(
        at(site, "report-runs", id, "cancel"),
        { method: "POST" },
        parseReportRun,
      ),
  };
}
