import { type AddHomePin, parseHomePin, parseHomePins } from "@hum/session";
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
    remove: (site: string, id: string) =>
      call(one(site, id), { method: "DELETE" }, () => undefined),
  };
}
