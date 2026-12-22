import {
  type ChartObservation,
  chartInsightQuery,
  type PmComplianceFilters,
  parseChartInsightAnswer,
  pmComplianceSummaryQuery,
  type ReportChartChoice,
} from "@hum/session";
import { createCaller, type Fetch, humFetch } from "./api-call.ts";
import { parseReportError } from "./pm-compliance-api.ts";
import type { PmComplianceRange } from "./pm-compliance-model.ts";

export function createChartInsightsApi(fetchImpl: Fetch = humFetch) {
  const call = createCaller(fetchImpl, parseReportError);
  const runAt = (site: string, run: string) =>
    `/api/sites/${encodeURIComponent(site)}/report-runs/${encodeURIComponent(run)}`;
  const pmAt = (site: string) =>
    `/api/sites/${encodeURIComponent(site)}/pm-compliance`;
  return {
    /** Explains one chart of the person's own run, checking access again. */
    explainRun: (
      site: string,
      run: string,
      chart: string,
      choice: ReportChartChoice | null = null,
    ) =>
      call(
        // i18n-ignore: an API path
        `${runAt(site, run)}/explanation?${chartInsightQuery(chart, choice)}`,
        { method: "GET" },
        parseChartInsightAnswer,
      ),
    dismissRun: (
      site: string,
      run: string,
      chart: string,
      choice: ReportChartChoice | null = null,
    ) =>
      call(
        `${runAt(site, run)}/dismissal`,
        { method: "PUT", body: { chart, ...(choice && { choice }) } },
        () => undefined,
      ),
    explainPm: (
      site: string,
      range: PmComplianceRange,
      filters: PmComplianceFilters,
    ) =>
      call(
        // i18n-ignore: an API path
        `${pmAt(site)}/explanation?${pmComplianceSummaryQuery(range, filters)}`,
        { method: "GET" },
        parseChartInsightAnswer,
      ),
    /** `seen` is what the person saw: Hum refuses it once the figure moved. */
    dismissPm: (
      site: string,
      range: PmComplianceRange,
      filters: PmComplianceFilters,
      seen: ChartObservation,
    ) =>
      call(
        // i18n-ignore: an API path
        `${pmAt(site)}/dismissal?${pmComplianceSummaryQuery(range, filters)}`,
        { method: "PUT", body: { observation: seen } },
        () => undefined,
      ),
  };
}

export type ChartInsightsApi = ReturnType<typeof createChartInsightsApi>;
