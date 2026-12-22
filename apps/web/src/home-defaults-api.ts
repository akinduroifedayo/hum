import {
  type HomeChoice,
  parseHomeDefault,
  parseHomeDefaults,
  parseHomeStart,
  type SaveHomeDefault,
} from "@hum/session";
import { createCaller, type Fetch, humFetch } from "./api-call.ts";
import { parseReportError } from "./pm-compliance-api.ts";

export function createHomeDefaultsApi(fetchImpl: Fetch = humFetch) {
  const call = createCaller(fetchImpl, parseReportError);
  const at = (site: string) => `/api/sites/${encodeURIComponent(site)}`;
  const all = (site: string) => `${at(site)}/home-defaults`;
  const one = (site: string, id: string) =>
    `${all(site)}/${encodeURIComponent(id)}`;
  const start = (site: string) => `${at(site)}/home-start`;
  return {
    start: (site: string) =>
      call(start(site), { method: "GET" }, parseHomeStart),
    choose: (site: string, choice: HomeChoice) =>
      call(start(site), { method: "PUT", body: choice }, parseHomeStart),
    preview: (site: string, id: string) =>
      call(one(site, id), { method: "GET" }, parseHomeDefault),
    list: (site: string) =>
      call(all(site), { method: "GET" }, parseHomeDefaults),
    publish: (site: string, id: string, layout: SaveHomeDefault) =>
      call(one(site, id), { method: "PUT", body: layout }, parseHomeDefault),
    withdraw: (site: string, id: string, revision: number) =>
      call(
        `${one(site, id)}?revision=${revision}`,
        { method: "DELETE" },
        () => undefined,
      ),
  };
}
