import {
  parseSavedPmComplianceView,
  parseSavedPmComplianceViews,
  type SavePmComplianceView,
} from "@hum/session";
import { createCaller, type Fetch, humFetch } from "./api-call.ts";
import { parseReportError } from "./pm-compliance-api.ts";

export function createPmComplianceViewsApi(fetchImpl: Fetch = humFetch) {
  const call = createCaller(fetchImpl, parseReportError);
  const at = (site: string) =>
    `/api/sites/${encodeURIComponent(site)}/pm-compliance-views`;
  const one = (site: string, id: string) =>
    `${at(site)}/${encodeURIComponent(id)}`;
  return {
    list: (site: string) =>
      call(at(site), { method: "GET" }, parseSavedPmComplianceViews),
    save: (site: string, id: string, view: SavePmComplianceView) =>
      call(
        one(site, id),
        { method: "PUT", body: view },
        parseSavedPmComplianceView,
      ),
    remove: (site: string, id: string) =>
      call(one(site, id), { method: "DELETE" }, () => undefined),
  };
}
