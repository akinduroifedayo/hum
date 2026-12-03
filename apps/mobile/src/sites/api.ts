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

/** The sites API (#65), as the signed-in person on this phone's token. */
export interface SitesApi {
  list(): Promise<SiteAnswer<SitesView>>;
  create(site: SiteInput): Promise<SiteAnswer<SiteDetails>>;
  /** Sends only the fields that changed. */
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
