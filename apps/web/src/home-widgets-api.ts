import {
  type HomeFilterChanges,
  parseHomeFilters,
  parseHomeWidget,
  parseHomeWidgets,
  type SaveHomeWidget,
} from "@hum/session";
import { createCaller, type Fetch, humFetch } from "./api-call.ts";
import { parseReportError } from "./pm-compliance-api.ts";

/** Prepare widgets with `createReportBuilderApi().start` and a `home` source. */
export function createHomeWidgetsApi(fetchImpl: Fetch = humFetch) {
  const call = createCaller(fetchImpl, parseReportError);
  const at = (site: string, list: "home-widgets" | "home-filters") =>
    `/api/sites/${encodeURIComponent(site)}/${list}`;
  return {
    list: (site: string) =>
      call(at(site, "home-widgets"), { method: "GET" }, parseHomeWidgets),
    save: (site: string, id: string, widget: SaveHomeWidget) =>
      call(
        `${at(site, "home-widgets")}/${encodeURIComponent(id)}`,
        { method: "PUT", body: widget },
        parseHomeWidget,
      ),
    filters: (site: string) =>
      call(at(site, "home-filters"), { method: "GET" }, parseHomeFilters),
    setFilters: (site: string, filters: HomeFilterChanges) =>
      call(
        at(site, "home-filters"),
        { method: "PATCH", body: { filters } },
        parseHomeFilters,
      ),
  };
}
