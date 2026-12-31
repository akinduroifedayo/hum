import {
  parseOpenedReportRun,
  parseReportDeletion,
  parseReportDraftReply,
  parseReportEvidencePage,
  parseReportGrants,
  parseReportRun,
  parseReportVersion,
  parseReportVersions,
  parseSavedReport,
  parseSavedReportDraft,
  parseSavedReportDrafts,
  parseSavedReports,
  parseSavedReportTemplate,
  parseSavedReportTemplates,
  parseSavedReportView,
  parseSavedReportViews,
  parseTrashedReport,
  parseTrashedReports,
  type ReportDraftAsk,
  type ReportEvidenceAsk,
  type ReportGrantAccess,
  type ReportRunSource,
  type RestoreReport,
  type SaveReport,
  type SaveReportDraft,
  type SaveReportTemplate,
  type SaveReportView,
  type TrashReport,
} from "@hum/session";
import {
  createCaller,
  type Fetch,
  humFetch,
  readingStops,
} from "./api-call.ts";
import { parseReportError } from "./pm-compliance-api.ts";

export function createReportBuilderApi(fetchImpl: Fetch = humFetch) {
  const call = createCaller(readingStops(fetchImpl), parseReportError);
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
    /** Asks the site's AI for a chart or formula. Nothing is saved. */
    ask: (site: string, ask: ReportDraftAsk, signal?: AbortSignal) =>
      call(
        at(site, "report-drafts", "ask"),
        { method: "POST", body: ask, signal },
        parseReportDraftReply,
      ),
    /** What deleting the report affects, to show before `trash`. */
    dependents: (site: string, id: string) =>
      call(
        at(site, "reports", id, "dependents"),
        { method: "GET" },
        parseReportDeletion,
      ),
    /** Needs a choice for every dependent; `changed` means show them again. */
    trash: (site: string, id: string, confirmed: TrashReport) =>
      call(
        at(site, "reports", id, "trash"),
        { method: "POST", body: confirmed },
        parseTrashedReport,
      ),
    trashed: (site: string) =>
      call(at(site, "report-trash"), { method: "GET" }, parseTrashedReports),
    restoreTrashed: (site: string, id: string) =>
      call(
        at(site, "report-trash", id, "restore"),
        { method: "POST" },
        parseSavedReport,
      ),
    /** Unpublished changes to recover, on any device. */
    drafts: (site: string) =>
      call(
        at(site, "report-drafts"),
        { method: "GET" },
        parseSavedReportDrafts,
      ),
    /** Keep one id for a draft, so a repeat after a lost answer is safe. */
    saveDraft: (site: string, id: string, draft: SaveReportDraft) =>
      call(
        at(site, "report-drafts", id),
        { method: "PUT", body: draft },
        parseSavedReportDraft,
      ),
    /** Discards only this revision; `changed` means a newer one was kept. */
    discardDraft: (site: string, id: string, revision: number) =>
      call(
        // i18n-ignore: an API path
        `${at(site, "report-drafts", id)}?revision=${revision}`,
        { method: "DELETE" },
        () => undefined,
      ),
    publish: (site: string, draft: string, revision: number) =>
      call(
        at(site, "report-drafts", draft, "publish"),
        { method: "POST", body: { revision } },
        parseSavedReport,
      ),
    /** A page of versions, the newest first; `before` is the last page's `next`. */
    versions: (site: string, report: string, before?: number) => {
      const all = at(site, "reports", report, "versions");
      return call(
        // i18n-ignore: an API path
        before === undefined ? all : `${all}?before=${before}`,
        { method: "GET" },
        parseReportVersions,
      );
    },
    version: (site: string, report: string, revision: number) =>
      call(
        at(site, "reports", report, "versions", String(revision)),
        { method: "GET" },
        parseReportVersion,
      ),
    /** Puts a past version in the person's draft; `publish` makes it live. */
    restore: (
      site: string,
      report: string,
      revision: number,
      into: RestoreReport,
    ) =>
      call(
        at(site, "reports", report, "versions", String(revision), "restore"),
        { method: "POST", body: into },
        parseSavedReportDraft,
      ),
    grants: (site: string, report: string) =>
      call(
        at(site, "reports", report, "grants"),
        { method: "GET" },
        parseReportGrants,
      ),
    grant: (
      site: string,
      report: string,
      person: string,
      access: ReportGrantAccess,
    ) =>
      call(
        at(site, "reports", report, "grants", person),
        { method: "PUT", body: { access } },
        parseReportGrants,
      ),
    revoke: (site: string, report: string, person: string) =>
      call(
        at(site, "reports", report, "grants", person),
        { method: "DELETE" },
        parseReportGrants,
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
    /** A run with its settings, to show it without the report it came from. */
    opened: (site: string, id: string) =>
      call(
        at(site, "report-runs", id, "opened"),
        { method: "GET" },
        parseOpenedReportRun,
      ),
    evidence: (
      site: string,
      id: string,
      chart: string,
      { period, group, from, limit }: ReportEvidenceAsk,
    ) => {
      const query = new URLSearchParams({
        chart,
        from: String(from),
        limit: String(limit),
      });
      if (period) query.set("period", period);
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
