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
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";

export type TypeAnswer<T> = Answer<T, AssetTypeError>;

export interface AssetTypesApi {
  /** Types A–Z; archived ones only when `archived` (the explicit archived browse). */
  list(archived: boolean): Promise<TypeAnswer<AssetTypesView>>;
  detail(id: string): Promise<TypeAnswer<AssetTypeDetail>>;
  create(type: CreateAssetType): Promise<TypeAnswer<AssetTypeDetail>>;
  change(
    id: string,
    version: number,
    command: AssetTypeCommand,
  ): Promise<TypeAnswer<AssetTypeDetail>>;
}

/** The asset types API on the sign-in client's caller, always for one site. */
export function assetTypesApi(
  baseUrl: string,
  token: string,
  siteId: string,
  options: ApiOptions = {},
): AssetTypesApi {
  const call = apiCaller(baseUrl, parseAssetTypeError, options);
  const base = `/api/sites/${encodeURIComponent(siteId)}/asset-types`;
  return {
    list: (archived) =>
      call(
        archived ? `${base}?archived=include` : base,
        { method: "GET", secret: true, token },
        parseAssetTypesView,
      ),
    detail: (id) =>
      call(
        `${base}/${encodeURIComponent(id)}`,
        { method: "GET", secret: true, token },
        parseAssetTypeDetail,
      ),
    create: (type) =>
      call(
        base,
        { method: "POST", secret: true, token, body: type },
        parseAssetTypeDetail,
      ),
    change: (id, version, command) =>
      call(
        `${base}/${encodeURIComponent(id)}`,
        { method: "PATCH", secret: true, token, body: { version, command } },
        parseAssetTypeDetail,
      ),
  };
}
