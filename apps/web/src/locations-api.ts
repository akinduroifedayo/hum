import {
  type LocationChanges,
  type LocationError,
  type LocationRow,
  type LocationsView,
  type NewLocation,
  parseLocationError,
  parseLocationRow,
  parseLocationsView,
  SessionViewError,
} from "@hum/session";
import * as api from "./api-call.ts";

export type LocationsFailure = api.Failure<LocationError>;

export type LocationsResult<T> = api.Result<T, LocationError>;

export interface LocationsApi {
  list(siteId: string): Promise<LocationsResult<LocationsView>>;
  /** 201 for a new location, 200 for a retry with the same id: both succeed. */
  create(
    siteId: string,
    input: NewLocation,
  ): Promise<LocationsResult<LocationRow>>;
  edit(
    id: string,
    changes: LocationChanges,
  ): Promise<LocationsResult<LocationRow>>;
}

function parseAnswer(body: unknown): LocationRow {
  if (typeof body !== "object" || body === null || !("location" in body))
    throw new SessionViewError("answer has no location");
  return parseLocationRow(body.location);
}

export function createLocationsApi(
  fetchImpl: typeof fetch = (input, init) => fetch(input, init),
): LocationsApi {
  const call = api.createCaller(fetchImpl, parseLocationError);
  const sitePath = (siteId: string) =>
    `/api/sites/${encodeURIComponent(siteId)}/locations`;
  return {
    list: (siteId) =>
      call(sitePath(siteId), { method: "GET" }, parseLocationsView),
    create: (siteId, input) =>
      call(sitePath(siteId), { method: "POST", body: input }, parseAnswer),
    edit: (id, changes) =>
      call(
        `/api/locations/${encodeURIComponent(id)}`,
        { method: "PATCH", body: changes },
        parseAnswer,
      ),
  };
}
