import {
  type HomeLayout,
  type HomeLayoutDraft,
  type HomeLayoutName,
  type HomeLayoutNames,
  homeLayoutQuery,
  parseHomeLayout,
  parseHomeLayoutDraft,
  parseHomeLayoutName,
  parseHomeLayoutNames,
  type SaveHomeLayout,
  type SaveHomeLayoutName,
  type StartingHomeLayout,
} from "@hum/session";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";
import {
  type ComplianceError as HomeLayoutError,
  parseError,
} from "../pm-compliance/api.ts";

/** A call that names no layout is about the original Home. */
export interface HomeLayoutApi {
  names(): Promise<Answer<HomeLayoutNames, HomeLayoutError>>;
  saveName(
    id: string,
    name: SaveHomeLayoutName,
  ): Promise<Answer<HomeLayoutName, HomeLayoutError>>;
  removeName(id: string): Promise<Answer<undefined, HomeLayoutError>>;
  start(
    layout: string | null,
  ): Promise<Answer<HomeLayoutNames, HomeLayoutError>>;
  /** Null goes back to the start every device shares. */
  startPhone(
    own: StartingHomeLayout | null,
  ): Promise<Answer<HomeLayoutNames, HomeLayoutError>>;
  read(layout?: string | null): Promise<Answer<HomeLayout, HomeLayoutError>>;
  save(
    content: SaveHomeLayout,
    layout?: string | null,
  ): Promise<Answer<HomeLayout, HomeLayoutError>>;
  draft(
    layout?: string | null,
  ): Promise<Answer<HomeLayoutDraft, HomeLayoutError>>;
  saveDraft(
    content: SaveHomeLayout,
    layout?: string | null,
  ): Promise<Answer<HomeLayoutDraft, HomeLayoutError>>;
  discardDraft(
    revision: number,
    layout?: string | null,
  ): Promise<Answer<HomeLayout, HomeLayoutError>>;
}

export function homeLayoutApi(
  baseUrl: string,
  token: string,
  siteId: string,
  options: ApiOptions = {},
): HomeLayoutApi {
  const call = apiCaller(baseUrl, parseError, options);
  const site = `/api/sites/${encodeURIComponent(siteId)}`;
  const names = `${site}/home-layout-names`;
  const nameAt = (id: string) => `${names}/${encodeURIComponent(id)}`;
  const path = `${site}/home-layouts/phone`;
  const draft = `${path}/draft`;
  return {
    names: () =>
      call(names, { method: "GET", secret: true, token }, parseHomeLayoutNames),
    saveName: (id, name) =>
      call(
        nameAt(id),
        { method: "PUT", secret: true, token, body: name },
        parseHomeLayoutName,
      ),
    removeName: (id) =>
      call(
        nameAt(id),
        { method: "DELETE", secret: true, token },
        () => undefined,
      ),
    start: (layout) =>
      call(
        `${site}/home-starting-layout`,
        { method: "PUT", secret: true, token, body: { layout_id: layout } },
        parseHomeLayoutNames,
      ),
    startPhone: (own) =>
      call(
        `${site}/home-starting-layout/phone`,
        { method: "PUT", secret: true, token, body: { phone_starting: own } },
        parseHomeLayoutNames,
      ),
    read: (layout = null) =>
      call(
        `${path}${homeLayoutQuery(layout)}`,
        { method: "GET", secret: true, token },
        parseHomeLayout,
      ),
    save: (content, layout = null) =>
      call(
        `${path}${homeLayoutQuery(layout)}`,
        { method: "PUT", secret: true, token, body: content },
        parseHomeLayout,
      ),
    draft: (layout = null) =>
      call(
        `${draft}${homeLayoutQuery(layout)}`,
        { method: "GET", secret: true, token },
        parseHomeLayoutDraft,
      ),
    saveDraft: (content, layout = null) =>
      call(
        `${draft}${homeLayoutQuery(layout)}`,
        { method: "PUT", secret: true, token, body: content },
        parseHomeLayoutDraft,
      ),
    discardDraft: (revision, layout = null) =>
      call(
        `${draft}${homeLayoutQuery(layout, revision)}`,
        { method: "DELETE", secret: true, token },
        parseHomeLayout,
      ),
  };
}
