import {
  parseSavedBacklogView,
  parseSavedBacklogViews,
  type SaveBacklogView,
  type SavedBacklogView,
} from "@hum/session";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";
import { parseError } from "../pm-compliance/api.ts";
import type { BacklogError } from "./api.ts";

export interface BacklogViewsApi {
  list(): Promise<Answer<SavedBacklogView[], BacklogError>>;
  save(
    id: string,
    view: SaveBacklogView,
  ): Promise<Answer<SavedBacklogView, BacklogError>>;
  remove(id: string): Promise<Answer<undefined, BacklogError>>;
}

export function backlogViewsApi(
  baseUrl: string,
  token: string,
  siteId: string,
  options: ApiOptions = {},
): BacklogViewsApi {
  const call = apiCaller(baseUrl, parseError, options);
  const path = `/api/sites/${encodeURIComponent(siteId)}/backlog-views`;
  const one = (id: string) => `${path}/${encodeURIComponent(id)}`;
  return {
    list: () =>
      call(
        path,
        { method: "GET", secret: true, token },
        parseSavedBacklogViews,
      ),
    save: (id, view) =>
      call(
        one(id),
        { method: "PUT", secret: true, token, body: view },
        parseSavedBacklogView,
      ),
    remove: (id) =>
      call(one(id), { method: "DELETE", secret: true, token }, () => undefined),
  };
}
