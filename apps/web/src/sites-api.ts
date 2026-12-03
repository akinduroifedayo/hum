import {
  parseSiteDetails,
  parseSiteError,
  parseSitesView,
  type SiteDetails,
  type SiteError,
  type SiteInput,
  type SitesView,
} from "@hum/session";
import * as api from "./api-call.ts";

/** Why a call to the sites API didn't give its value. */
export type SitesFailure = api.Failure<SiteError>;

export type SitesResult<T> = api.Result<T, SiteError>;

export interface SitesApi {
  list(): Promise<SitesResult<SitesView>>;
  create(input: SiteInput): Promise<SitesResult<SiteDetails>>;
  edit(
    id: string,
    input: Partial<SiteInput>,
  ): Promise<SitesResult<SiteDetails>>;
}

/** Same-origin calls to the server's sites API, answered as typed results. */
export function createSitesApi(
  fetchImpl: typeof fetch = (input, init) => fetch(input, init),
): SitesApi {
  const call = api.createCaller(fetchImpl, parseSiteError);
  return {
    list: () => call("/api/sites", { method: "GET" }, parseSitesView),
    create: (input) =>
      call("/api/sites", { method: "POST", body: input }, (body) =>
        parseSiteDetails(body),
      ),
    edit: (id, input) =>
      call(
        `/api/sites/${encodeURIComponent(id)}`,
        { method: "PATCH", body: input },
        (body) => parseSiteDetails(body),
      ),
  };
}
