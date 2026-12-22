import {
  parseSavedReportOverviewView,
  parseSavedReportOverviewViews,
  type SaveReportOverviewView,
} from "@hum/session";
import { createCaller, type Fetch, humFetch } from "./api-call.ts";
import { parseReportError } from "./pm-compliance-api.ts";

export function createReportOverviewViewsApi(fetchImpl: Fetch = humFetch) {
  const call = createCaller(fetchImpl, parseReportError);
  const at = (site: string) =>
    `/api/sites/${encodeURIComponent(site)}/report-overview-views`;
  return {
    list: (site: string) =>
      call(at(site), { method: "GET" }, parseSavedReportOverviewViews),
    save: (site: string, id: string, view: SaveReportOverviewView) =>
      call(
        `${at(site)}/${encodeURIComponent(id)}`,
        { method: "PUT", body: view },
        parseSavedReportOverviewView,
      ),
  };
}

export type ReportOverviewViewsApi = ReturnType<
  typeof createReportOverviewViewsApi
>;
