import {
  type ChartInsightAnswer,
  chartInsightQuery,
  parseAssetsView,
  parseChartInsightAnswer,
  parseLocationsView,
  parsePartsList,
  parseReportEvidencePage,
  parseReportRun,
  parseSavedReport,
  parseSavedReportViews,
  parseScheduleSetup,
  parseStoreroomsList,
  type ReportChartChoice,
  type ReportEvidenceAsk,
  type ReportEvidencePage,
  type ReportFilterField,
  type ReportRun,
  type SavedReport,
  type SavedReportView,
  type StartReportRun,
} from "@hum/session";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";
import { humFetch, readingStops } from "../auth/server.ts";
import { type ComplianceError, parseError } from "../pm-compliance/api.ts";

export type Reply<T> = Promise<Answer<T, ComplianceError>>;
export type RecordField = Exclude<ReportFilterField, "priority">;

export interface RecordOption {
  id: string;
  code: string | null;
  name: string;
}

/** A published report as its readers use it. Nothing here changes one. */
export interface CustomReportApi {
  open(report: string): Reply<SavedReport>;
  /** This person's own saved views of the report. */
  views(report: string): Reply<SavedReportView[]>;
  /** Repeat it with the same id after a lost answer: Hum starts one run. */
  start(run: StartReportRun): Reply<ReportRun>;
  run(id: string): Reply<ReportRun>;
  cancel(id: string): Reply<ReportRun>;
  evidence(
    run: string,
    chart: string,
    ask: ReportEvidenceAsk,
  ): Reply<ReportEvidencePage>;
  /** One chart of a run explained, as this person may see it now. */
  explanation(
    run: string,
    chart: string,
    choice: ReportChartChoice | null,
  ): Reply<ChartInsightAnswer>;
  dismissInsight(
    run: string,
    chart: string,
    choice: ReportChartChoice | null,
  ): Reply<null>;
  /** The records a filter can choose. */
  options(field: RecordField): Reply<RecordOption[]>;
}

const optionOf = ({
  id,
  code,
  name,
}: {
  id: string;
  code?: string | null;
  name: string;
}): RecordOption => ({ id, code: code ?? null, name });

function setupOf(body: unknown) {
  const setup = parseScheduleSetup(body);
  if (!setup) throw new Error("schedule");
  return setup;
}

const lists: Record<
  RecordField,
  { path: string; parse: (body: unknown) => RecordOption[] }
> = {
  asset: {
    path: "assets",
    parse: (body) => parseAssetsView(body).assets.map(optionOf),
  },
  location: {
    path: "locations",
    parse: (body) => parseLocationsView(body).locations.map(optionOf),
  },
  assignee: {
    path: "schedule-setup",
    parse: (body) => setupOf(body).people.map(optionOf),
  },
  crew: {
    path: "schedule-setup",
    parse: (body) => setupOf(body).crews.map(optionOf),
  },
  part: {
    path: "parts",
    parse: (body) => parsePartsList(body).parts.map(optionOf),
  },
  storeroom: {
    path: "storerooms",
    parse: (body) => parseStoreroomsList(body).storerooms.map(optionOf),
  },
};

export function customReportApi(
  baseUrl: string,
  token: string,
  siteId: string,
  options: ApiOptions = {},
): CustomReportApi {
  const call = apiCaller(baseUrl, parseError, {
    ...options,
    fetch: readingStops(options.fetch ?? humFetch),
  });
  const at = (...rest: string[]) =>
    ["/api/sites", ...[siteId, ...rest].map(encodeURIComponent)].join("/");
  const signed = { secret: true, token } as const;
  return {
    open: (report) =>
      call(at("reports", report), { method: "GET", ...signed }, (body) =>
        parseSavedReport(body),
      ),
    views: (report) =>
      call(
        at("reports", report, "views"),
        { method: "GET", ...signed },
        parseSavedReportViews,
      ),
    start: (asked) =>
      call(
        at("report-runs"),
        { method: "POST", ...signed, body: asked },
        parseReportRun,
      ),
    run: (id) =>
      call(at("report-runs", id), { method: "GET", ...signed }, parseReportRun),
    cancel: (id) =>
      call(
        at("report-runs", id, "cancel"),
        { method: "POST", ...signed },
        parseReportRun,
      ),
    evidence: (run, chart, { period, group, from, limit }) => {
      const query = new URLSearchParams({
        chart,
        from: String(from),
        limit: String(limit),
      });
      if (period) query.set("period", period);
      if (group) query.set("group", group.key ?? "");
      return call(
        `${at("report-runs", run, "evidence")}?${query}`,
        { method: "GET", ...signed },
        parseReportEvidencePage,
      );
    },
    explanation: (run, chart, choice) =>
      call(
        `${at("report-runs", run, "explanation")}?${chartInsightQuery(chart, choice)}`,
        { method: "GET", ...signed },
        parseChartInsightAnswer,
      ),
    dismissInsight: (run, chart, choice) =>
      call(
        at("report-runs", run, "dismissal"),
        {
          method: "PUT",
          ...signed,
          body: { chart, ...(choice && { choice }) },
        },
        () => null,
      ),
    options: (field) =>
      call(
        at(lists[field].path),
        { method: "GET", ...signed },
        lists[field].parse,
      ),
  };
}
