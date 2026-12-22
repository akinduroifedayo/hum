import {
  type AddHomePin,
  type AddHomeReportPin,
  type HomePinFilterChanges,
  parseHomePin,
  parseHomePins,
  parseHomeReportPin,
  parseHomeReportPins,
} from "@hum/session";
import { createCaller, type Fetch, humFetch } from "./api-call.ts";
import { parseReportError } from "./pm-compliance-api.ts";

export function createHomePinsApi(fetchImpl: Fetch = humFetch) {
  const call = createCaller(fetchImpl, parseReportError);
  const at = (site: string, list: "home-pins" | "home-report-pins") =>
    `/api/sites/${encodeURIComponent(site)}/${list}`;
  const one = (site: string, id: string) =>
    `${at(site, "home-pins")}/${encodeURIComponent(id)}`;
  const report = (site: string, id: string) =>
    `${at(site, "home-report-pins")}/${encodeURIComponent(id)}`;
  return {
    list: (site: string) =>
      call(at(site, "home-pins"), { method: "GET" }, parseHomePins),
    add: (site: string, id: string, pin: AddHomePin) =>
      call(one(site, id), { method: "PUT", body: pin }, parseHomePin),
    setFilters: (site: string, id: string, filters: HomePinFilterChanges) =>
      call(
        `${one(site, id)}/filters`,
        { method: "PATCH", body: { filters } },
        parseHomePin,
      ),
    /** Pins linked to published reports. Prepare them as widgets are. */
    reportPins: (site: string) =>
      call(
        at(site, "home-report-pins"),
        { method: "GET" },
        parseHomeReportPins,
      ),
    addReportPin: (site: string, id: string, pin: AddHomeReportPin) =>
      call(report(site, id), { method: "PUT", body: pin }, parseHomeReportPin),
    /** Changes this person's overrides, never the report. */
    setReportPinFilters: (
      site: string,
      id: string,
      filters: HomePinFilterChanges,
    ) =>
      call(
        `${report(site, id)}/filters`,
        { method: "PATCH", body: { filters } },
        parseHomeReportPin,
      ),
    /** Takes a pin of any kind or a standalone widget off Home. */
    remove: (site: string, id: string) =>
      call(one(site, id), { method: "DELETE" }, () => undefined),
  };
}
