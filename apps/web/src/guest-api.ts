import {
  type GuestError,
  type GuestInvited,
  type GuestWork,
  type InviteGuestRequest,
  parseGuestError,
  parseGuestInvited,
  parseGuestWork,
  parseSiteGuests,
  type SiteGuest,
} from "@hum/session";
import * as api from "./api-call.ts";

/** Contractor guests (#176): a guest's own work, and inviting and listing guests at a site. */
export interface GuestsApi {
  work(): Promise<api.Result<GuestWork, GuestError>>;
  list(siteId: string): Promise<api.Result<SiteGuest[], GuestError>>;
  invite(
    siteId: string,
    request: InviteGuestRequest,
  ): Promise<api.Result<GuestInvited, GuestError>>;
}

export function createGuestsApi(
  fetchImpl: api.Fetch = api.humFetch,
): GuestsApi {
  const call = api.createCaller(fetchImpl, parseGuestError);
  const sitePath = (siteId: string) =>
    `/api/sites/${encodeURIComponent(siteId)}/guests`;
  return {
    work: () =>
      call("/api/guest/work-orders", { method: "GET" }, parseGuestWork),
    list: (siteId) =>
      call(sitePath(siteId), { method: "GET" }, parseSiteGuests),
    invite: (siteId, request) =>
      call(
        sitePath(siteId),
        { method: "POST", body: request },
        parseGuestInvited,
      ),
  };
}
