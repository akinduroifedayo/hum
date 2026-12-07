import {
  type AssetActivity,
  type AssetChanges,
  type AssetCommand,
  type AssetDetail,
  type AssetError,
  type AssetPhotos,
  type AssetsView,
  type NameplateAvailability,
  type NameplateError,
  type NameplateReading,
  type NewAssetRequest,
  type PlaceRef,
  parseAssetActivity,
  parseAssetDetail,
  parseAssetError,
  parseAssetPhotos,
  parseAssetsView,
  parseNameplateReading,
  SessionViewError,
} from "@hum/session";
import * as api from "./api-call.ts";

export type AssetsFailure = api.Failure<AssetError>;
export type AssetsResult<T> = api.Result<T, AssetError>;
export type NameplateResult<T> = api.Result<T, NameplateError>;

export interface AssetsApi {
  list(siteId: string): Promise<AssetsResult<AssetsView>>;
  detail(id: string): Promise<AssetsResult<AssetDetail>>;
  create(
    siteId: string,
    input: NewAssetRequest,
  ): Promise<AssetsResult<AssetDetail>>;
  edit(id: string, changes: AssetChanges): Promise<AssetsResult<AssetDetail>>;
  /** A state change, move, retire or restore: `POST /api/assets/:id/<kind>`. */
  command(
    id: string,
    command: AssetCommand,
  ): Promise<AssetsResult<AssetDetail>>;
  activity(place: PlaceRef): Promise<AssetsResult<AssetActivity>>;
  photos(id: string): Promise<AssetsResult<AssetPhotos>>;
  /** Whether Hum reads nameplate photos at the site now (#178). */
  nameplateAvailability(
    siteId: string,
  ): Promise<NameplateResult<NameplateAvailability>>;
  /** Reads an uploaded JPEG or the existing photo of a waiting flag. */
  readNameplate(
    siteId: string,
    source: { photo: string } | { flag_id: string },
    signal?: AbortSignal,
  ): Promise<NameplateResult<NameplateReading>>;
}

const NAMEPLATE_ERRORS: ReadonlySet<string> = new Set<NameplateError["error"]>([
  "bad_request",
  "not_found",
  "role_refused",
  "signed_out",
  "session_ended",
  "ai_off",
  "read_failed",
  "photo_invalid",
  "photo_too_large",
]);

function parseNameplateError(body: unknown): NameplateError | null {
  if (typeof body !== "object" || body === null || !("error" in body))
    return null;
  return typeof body.error === "string" && NAMEPLATE_ERRORS.has(body.error)
    ? ({ error: body.error } as NameplateError)
    : null;
}

function parseAnswer(body: unknown): AssetDetail {
  if (typeof body !== "object" || body === null || !("asset" in body))
    throw new SessionViewError("answer has no asset");
  return parseAssetDetail(body.asset);
}

export function createAssetsApi(
  fetchImpl: api.Fetch = api.humFetch,
): AssetsApi {
  const call = api.createCaller(fetchImpl, parseAssetError);
  const plateCall = api.createCaller(fetchImpl, parseNameplateError);
  const sitePath = (id: string) =>
    `/api/sites/${encodeURIComponent(id)}/assets`;
  const assetPath = (id: string) => `/api/assets/${encodeURIComponent(id)}`;
  return {
    list: (id) => call(sitePath(id), { method: "GET" }, parseAssetsView),
    detail: (id) => call(assetPath(id), { method: "GET" }, parseAnswer),
    create: (id, body) =>
      call(sitePath(id), { method: "POST", body }, parseAnswer),
    edit: (id, body) =>
      call(assetPath(id), { method: "PATCH", body }, parseAnswer),
    command: (id, { kind, ...body }) =>
      call(`${assetPath(id)}/${kind}`, { method: "POST", body }, parseAnswer),
    activity: (place) =>
      call(
        place.kind === "asset"
          ? `${assetPath(place.id)}/activity`
          : `/api/locations/${encodeURIComponent(place.id)}/activity`,
        { method: "GET" },
        parseAssetActivity,
      ),
    photos: (id) =>
      call(`${assetPath(id)}/photos`, { method: "GET" }, parseAssetPhotos),
    nameplateAvailability: (id) =>
      plateCall(
        `/api/sites/${encodeURIComponent(id)}/nameplate-reads/availability`,
        { method: "GET" },
        (body) => {
          if (
            typeof body !== "object" ||
            body === null ||
            !("reading" in body) ||
            typeof body.reading !== "boolean"
          )
            throw new SessionViewError("answer has no reading");
          return { reading: body.reading };
        },
      ),
    readNameplate: (id, source, signal) =>
      plateCall(
        `/api/sites/${encodeURIComponent(id)}/nameplate-reads`,
        { method: "POST", body: source, ...(signal ? { signal } : {}) },
        (body) => {
          if (typeof body !== "object" || body === null || !("reading" in body))
            throw new SessionViewError("answer has no reading");
          return parseNameplateReading(body.reading);
        },
      ),
  };
}
