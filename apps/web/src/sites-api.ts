import {
  parseSiteDetails,
  parseSiteError,
  parseSitesView,
  type SiteDetails,
  type SiteError,
  type SiteInput,
  type SiteMediaSettings,
  type SiteRequestSettings,
  type SitesView,
} from "@hum/session";
import * as api from "./api-call.ts";

export type SitesFailure = api.Failure<SiteError>;

export type SitesResult<T> = api.Result<T, SiteError>;

export interface SitesApi {
  list(): Promise<SitesResult<SitesView>>;
  create(input: SiteInput): Promise<SitesResult<SiteDetails>>;
  /** Site fields, and an Admin's request (#167), recording and language (#165) settings. */
  edit(
    id: string,
    input: Partial<SiteInput> &
      Partial<SiteRequestSettings> &
      Partial<SiteMediaSettings>,
  ): Promise<SitesResult<SiteDetails>>;
}

export function createSitesApi(fetchImpl: api.Fetch = api.humFetch): SitesApi {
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
