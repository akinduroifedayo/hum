import {
  type AssetTypeCommand,
  type AssetTypeDetail,
  type AssetTypeError,
  type AssetTypesView,
  type CreateAssetType,
  parseAssetTypeDetail,
  parseAssetTypeError,
  parseAssetTypesView,
} from "@hum/session";
import * as api from "./api-call.ts";

export type AssetTypesFailure = api.Failure<AssetTypeError>;

export type AssetTypesResult<T> = api.Result<T, AssetTypeError>;

export interface AssetTypesApi {
  /** Every type the site's people read, archived ones included for the archived list. */
  list(siteId: string): Promise<AssetTypesResult<AssetTypesView>>;
  detail(
    siteId: string,
    id: string,
  ): Promise<AssetTypesResult<AssetTypeDetail>>;
  create(
    siteId: string,
    input: CreateAssetType,
  ): Promise<AssetTypesResult<AssetTypeDetail>>;
  change(
    siteId: string,
    id: string,
    version: number,
    command: AssetTypeCommand,
  ): Promise<AssetTypesResult<AssetTypeDetail>>;
}

export function createAssetTypesApi(
  fetchImpl: typeof fetch = (input, init) => fetch(input, init),
): AssetTypesApi {
  const call = api.createCaller(fetchImpl, parseAssetTypeError);
  const sitePath = (siteId: string) =>
    `/api/sites/${encodeURIComponent(siteId)}/asset-types`;
  const typePath = (siteId: string, id: string) =>
    `${sitePath(siteId)}/${encodeURIComponent(id)}`;
  return {
    list: (siteId) =>
      call(
        `${sitePath(siteId)}?archived=include`,
        { method: "GET" },
        parseAssetTypesView,
      ),
    detail: (siteId, id) =>
      call(typePath(siteId, id), { method: "GET" }, parseAssetTypeDetail),
    create: (siteId, input) =>
      call(
        sitePath(siteId),
        { method: "POST", body: input },
        parseAssetTypeDetail,
      ),
    change: (siteId, id, version, command) =>
      call(
        typePath(siteId, id),
        { method: "PATCH", body: { version, command } },
        parseAssetTypeDetail,
      ),
  };
}
