import {
  parseSavedBacklogView,
  parseSavedBacklogViews,
  type SaveBacklogView,
} from "@hum/session";
import { createCaller, type Fetch, humFetch } from "./api-call.ts";
import { parseReportError } from "./pm-compliance-api.ts";

export function createBacklogViewsApi(fetchImpl: Fetch = humFetch) {
  const call = createCaller(fetchImpl, parseReportError);
  const at = (site: string) =>
    `/api/sites/${encodeURIComponent(site)}/backlog-views`;
  const one = (site: string, id: string) =>
    `${at(site)}/${encodeURIComponent(id)}`;
  return {
    list: (site: string) =>
      call(at(site), { method: "GET" }, parseSavedBacklogViews),
    save: (site: string, id: string, view: SaveBacklogView) =>
      call(one(site, id), { method: "PUT", body: view }, parseSavedBacklogView),
    remove: (site: string, id: string) =>
      call(one(site, id), { method: "DELETE" }, () => undefined),
  };
}
