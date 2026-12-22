import {
  homeLayoutQuery,
  parseHomeLayout,
  parseHomeLayoutDraft,
  parseHomeLayoutName,
  parseHomeLayoutNames,
  type SaveHomeLayout,
  type SaveHomeLayoutName,
} from "@hum/session";
import { createCaller, type Fetch, humFetch } from "./api-call.ts";
import { parseReportError } from "./pm-compliance-api.ts";

/** A call that names no layout is about the original Home. */
export function createHomeLayoutApi(fetchImpl: Fetch = humFetch) {
  const call = createCaller(fetchImpl, parseReportError);
  const within = (site: string) => `/api/sites/${encodeURIComponent(site)}`;
  const at = (site: string) => `${within(site)}/home-layouts/web`;
  const nameAt = (site: string, id: string) =>
    `${within(site)}/home-layout-names/${encodeURIComponent(id)}`;
  return {
    names: (site: string) =>
      call(
        `${within(site)}/home-layout-names`,
        { method: "GET" },
        parseHomeLayoutNames,
      ),
    saveName: (site: string, id: string, name: SaveHomeLayoutName) =>
      call(
        nameAt(site, id),
        { method: "PUT", body: name },
        parseHomeLayoutName,
      ),
    removeName: (site: string, id: string) =>
      call(nameAt(site, id), { method: "DELETE" }, () => undefined),
    start: (site: string, layout: string | null) =>
      call(
        `${within(site)}/home-starting-layout`,
        { method: "PUT", body: { layout_id: layout } },
        parseHomeLayoutNames,
      ),
    read: (site: string, layout: string | null = null) =>
      call(
        `${at(site)}${homeLayoutQuery(layout)}`,
        { method: "GET" },
        parseHomeLayout,
      ),
    save: (
      site: string,
      content: SaveHomeLayout,
      layout: string | null = null,
    ) =>
      call(
        `${at(site)}${homeLayoutQuery(layout)}`,
        { method: "PUT", body: content },
        parseHomeLayout,
      ),
    draft: (site: string, layout: string | null = null) =>
      call(
        `${at(site)}/draft${homeLayoutQuery(layout)}`,
        { method: "GET" },
        parseHomeLayoutDraft,
      ),
    saveDraft: (
      site: string,
      content: SaveHomeLayout,
      layout: string | null = null,
    ) =>
      call(
        `${at(site)}/draft${homeLayoutQuery(layout)}`,
        { method: "PUT", body: content },
        parseHomeLayoutDraft,
      ),
    discardDraft: (
      site: string,
      revision: number,
      layout: string | null = null,
    ) =>
      call(
        `${at(site)}/draft${homeLayoutQuery(layout, revision)}`,
        { method: "DELETE" },
        parseHomeLayout,
      ),
  };
}
