import {
  parseHomeLayout,
  parseHomeLayoutDraft,
  type SaveHomeLayout,
} from "@hum/session";
import { createCaller, type Fetch, humFetch } from "./api-call.ts";
import { parseReportError } from "./pm-compliance-api.ts";

export function createHomeLayoutApi(fetchImpl: Fetch = humFetch) {
  const call = createCaller(fetchImpl, parseReportError);
  const at = (site: string) =>
    `/api/sites/${encodeURIComponent(site)}/home-layouts/web`;
  return {
    read: (site: string) => call(at(site), { method: "GET" }, parseHomeLayout),
    save: (site: string, layout: SaveHomeLayout) =>
      call(at(site), { method: "PUT", body: layout }, parseHomeLayout),
    draft: (site: string) =>
      call(`${at(site)}/draft`, { method: "GET" }, parseHomeLayoutDraft),
    saveDraft: (site: string, layout: SaveHomeLayout) =>
      call(
        `${at(site)}/draft`,
        { method: "PUT", body: layout },
        parseHomeLayoutDraft,
      ),
    discardDraft: (site: string, revision: number) =>
      call(
        `${at(site)}/draft?revision=${revision}`,
        { method: "DELETE" },
        parseHomeLayout,
      ),
  };
}
