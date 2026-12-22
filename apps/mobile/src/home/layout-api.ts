import {
  type HomeLayout,
  type HomeLayoutDraft,
  parseHomeLayout,
  parseHomeLayoutDraft,
  type SaveHomeLayout,
} from "@hum/session";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";
import {
  type ComplianceError as HomeLayoutError,
  parseError,
} from "../pm-compliance/api.ts";

export interface HomeLayoutApi {
  read(): Promise<Answer<HomeLayout, HomeLayoutError>>;
  save(layout: SaveHomeLayout): Promise<Answer<HomeLayout, HomeLayoutError>>;
  draft(): Promise<Answer<HomeLayoutDraft, HomeLayoutError>>;
  saveDraft(
    layout: SaveHomeLayout,
  ): Promise<Answer<HomeLayoutDraft, HomeLayoutError>>;
  discardDraft(revision: number): Promise<Answer<HomeLayout, HomeLayoutError>>;
}

export function homeLayoutApi(
  baseUrl: string,
  token: string,
  siteId: string,
  options: ApiOptions = {},
): HomeLayoutApi {
  const call = apiCaller(baseUrl, parseError, options);
  const path = `/api/sites/${encodeURIComponent(siteId)}/home-layouts/phone`;
  const draft = `${path}/draft`;
  return {
    read: () =>
      call(path, { method: "GET", secret: true, token }, parseHomeLayout),
    save: (layout) =>
      call(
        path,
        { method: "PUT", secret: true, token, body: layout },
        parseHomeLayout,
      ),
    draft: () =>
      call(draft, { method: "GET", secret: true, token }, parseHomeLayoutDraft),
    saveDraft: (layout) =>
      call(
        draft,
        { method: "PUT", secret: true, token, body: layout },
        parseHomeLayoutDraft,
      ),
    discardDraft: (revision) =>
      call(
        `${draft}?revision=${revision}`,
        { method: "DELETE", secret: true, token },
        parseHomeLayout,
      ),
  };
}
