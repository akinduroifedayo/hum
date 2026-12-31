import {
  parseSavedReportOverviewView,
  parseSavedReportOverviewViews,
  type SaveReportOverviewView,
  splitReportOverviewSettings,
} from "@hum/session";
import { createCaller, type Fetch, humFetch } from "./api-call.ts";
import { parseReportError } from "./pm-compliance-api.ts";

export function createReportOverviewViewsApi(fetchImpl: Fetch = humFetch) {
  const call = createCaller(fetchImpl, parseReportError);
  const at = (site: string) =>
    `/api/sites/${encodeURIComponent(site)}/report-overview-views`;
  return {
    list: (site: string) =>
      call(
        `${at(site)}?with=period`,
        { method: "GET" },
        parseSavedReportOverviewViews,
      ),
    save: (site: string, id: string, view: SaveReportOverviewView) => {
      const { layout, period } = splitReportOverviewSettings(view.settings);
      const asked = new URLSearchParams({ period: JSON.stringify(period) });
      return call(
        `${at(site)}/${encodeURIComponent(id)}?${asked}`,
        { method: "PUT", body: { ...view, settings: layout } },
        parseSavedReportOverviewView,
      );
    },
  };
}

export type ReportOverviewViewsApi = ReturnType<
  typeof createReportOverviewViewsApi
>;
