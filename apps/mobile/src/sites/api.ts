import {
  parseSiteDetails,
  parseSiteError,
  parseSitesView,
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
  update(
    id: string,
    changes: Partial<SiteInput>,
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
