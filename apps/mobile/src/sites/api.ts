import {
  parseSiteDetails,
  parseSiteError,
  parseSitesView,
  type RecordingChanges,
  type SiteDetails,
  type SiteError,
  type SiteInput,
  type SitesView,
} from "@hum/session";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";

export type SiteAnswer<T> = Answer<T, SiteError>;

export interface SitesApi {
  list(): Promise<SiteAnswer<SitesView>>;
  create(site: SiteInput): Promise<SiteAnswer<SiteDetails>>;
  /** Site fields, and an Admin's recording and language settings (#165, #407). */
  update(
    id: string,
    changes: Partial<SiteInput> & RecordingChanges,
  ): Promise<SiteAnswer<SiteDetails>>;
}

export function sitesApi(
  baseUrl: string,
  token: string,
  options: ApiOptions = {},
): SitesApi {
  const call = apiCaller(baseUrl, parseSiteError, options);
  return {
    list: () =>
      call(
        "/api/sites",
        { method: "GET", secret: true, token },
        parseSitesView,
      ),
    create: (site) =>
      call(
        "/api/sites",
        { method: "POST", secret: true, token, body: site },
        (body) => parseSiteDetails(body),
      ),
    update: (id, changes) =>
      call(
        `/api/sites/${encodeURIComponent(id)}`,
        { method: "PATCH", secret: true, token, body: changes },
        (body) => parseSiteDetails(body),
      ),
  };
}
