import {
  type AddHomePin,
  type HomePinFilterChanges,
  parseHomePin,
  parseHomePins,
} from "@hum/session";
import { createCaller, type Fetch, humFetch } from "./api-call.ts";
import { parseReportError } from "./pm-compliance-api.ts";

export function createHomePinsApi(fetchImpl: Fetch = humFetch) {
  const call = createCaller(fetchImpl, parseReportError);
  const at = (site: string) =>
    `/api/sites/${encodeURIComponent(site)}/home-pins`;
  const one = (site: string, id: string) =>
    `${at(site)}/${encodeURIComponent(id)}`;
  return {
    list: (site: string) => call(at(site), { method: "GET" }, parseHomePins),
    add: (site: string, id: string, pin: AddHomePin) =>
      call(one(site, id), { method: "PUT", body: pin }, parseHomePin),
    setFilters: (site: string, id: string, filters: HomePinFilterChanges) =>
      call(
        `${one(site, id)}/filters`,
        { method: "PATCH", body: { filters } },
        parseHomePin,
      ),
    /** Takes a pin or a standalone widget off Home. */
    remove: (site: string, id: string) =>
      call(one(site, id), { method: "DELETE" }, () => undefined),
  };
}
