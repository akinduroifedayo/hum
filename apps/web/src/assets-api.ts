import {
  type AssetActivity,
  type AssetChanges,
  type AssetCommand,
  type AssetDetail,
  type AssetError,
  type AssetsView,
  type NewAsset,
  type PlaceRef,
  parseAssetActivity,
  parseAssetDetail,
  parseAssetError,
  parseAssetsView,
  SessionViewError,
} from "@hum/session";
import * as api from "./api-call.ts";

export type AssetsFailure = api.Failure<AssetError>;
export type AssetsResult<T> = api.Result<T, AssetError>;

export interface AssetsApi {
  list(siteId: string): Promise<AssetsResult<AssetsView>>;
  detail(id: string): Promise<AssetsResult<AssetDetail>>;
  create(siteId: string, input: NewAsset): Promise<AssetsResult<AssetDetail>>;
  edit(id: string, changes: AssetChanges): Promise<AssetsResult<AssetDetail>>;
  /** A state change, move, retire or restore: `POST /api/assets/:id/<kind>`. */
  command(
    id: string,
    command: AssetCommand,
  ): Promise<AssetsResult<AssetDetail>>;
  activity(place: PlaceRef): Promise<AssetsResult<AssetActivity>>;
}

function parseAnswer(body: unknown): AssetDetail {
  if (typeof body !== "object" || body === null || !("asset" in body))
    throw new SessionViewError("answer has no asset");
  return parseAssetDetail(body.asset);
}

export function createAssetsApi(
  fetchImpl: typeof fetch = (input, init) => fetch(input, init),
): AssetsApi {
  const call = api.createCaller(fetchImpl, parseAssetError);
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
  };
}
