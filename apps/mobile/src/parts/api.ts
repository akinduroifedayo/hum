import {
  type NewBinInput,
  type NewPartInput,
  type NewStoreroomInput,
  type OpeningBalanceBatch,
  openingBalanceActivityPath,
  type PartBinView,
  type PartSummary,
  type PartsError,
  type PartVendorApi,
  parseBinAnswer,
  parseOpeningBalanceActivity,
  parsePartDetail,
  parsePartsError,
  parsePartsList,
  parsePlacePartAnswer,
  parseStoreroomAnswer,
  parseStoreroomsList,
  type StoreroomBinSummary,
  type StoreroomSummary,
  type UpdatePartInput,
} from "@hum/session";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";
import { phonePartVendorApi } from "./vendor-api.ts";

export type PartsAnswer<T> = Answer<T, PartsError>;

export interface PartsApi {
  partVendors(siteId: string, partId: string): PartVendorApi;
  listParts(
    siteId: string,
    query?: string,
  ): Promise<PartsAnswer<{ parts: readonly PartSummary[] }>>;
  detail(
    siteId: string,
    partId: string,
  ): Promise<PartsAnswer<{ part: PartSummary }>>;
  openingBalanceActivity(
    siteId: string,
    partId: string,
    signal: AbortSignal,
  ): Promise<PartsAnswer<readonly OpeningBalanceBatch[]>>;
  createPart(
    siteId: string,
    input: NewPartInput,
  ): Promise<PartsAnswer<{ part: PartSummary }>>;
  updatePart(
    siteId: string,
    partId: string,
    input: UpdatePartInput,
  ): Promise<PartsAnswer<{ part: PartSummary }>>;
  placePartInBin(
    siteId: string,
    partId: string,
    binId: string,
  ): Promise<PartsAnswer<{ part: PartSummary; placement: PartBinView }>>;
  listStorerooms(
    siteId: string,
  ): Promise<PartsAnswer<{ storerooms: readonly StoreroomSummary[] }>>;
  createStoreroom(
    siteId: string,
    input: NewStoreroomInput,
  ): Promise<PartsAnswer<{ storeroom: StoreroomSummary }>>;
  createBin(
    siteId: string,
    storeroomId: string,
    input: NewBinInput,
  ): Promise<PartsAnswer<{ bin: StoreroomBinSummary }>>;
}

export function partsApi(
  baseUrl: string,
  token: string,
  options: ApiOptions = {},
): PartsApi {
  const call = apiCaller(baseUrl, parsePartsError, options);
  const siteBase = (siteId: string) =>
    `/api/sites/${encodeURIComponent(siteId)}`;
  return {
    partVendors: phonePartVendorApi(baseUrl, token, options),
    listParts: (siteId, query) => {
      const trimmed = query?.trim();
      const qs = trimmed ? `?q=${encodeURIComponent(trimmed)}` : "";
      return call(
        `${siteBase(siteId)}/parts${qs}`,
        { method: "GET", secret: true, token },
        parsePartsList,
      );
    },
    detail: (siteId, partId) =>
      call(
        `${siteBase(siteId)}/parts/${encodeURIComponent(partId)}`,
        { method: "GET", secret: true, token },
        parsePartDetail,
      ),
    openingBalanceActivity: (siteId, partId, signal) =>
      call(
        openingBalanceActivityPath(siteId, partId),
        { method: "GET", secret: true, token, signal },
        (body) => parseOpeningBalanceActivity(body, siteId, partId),
      ),
    createPart: (siteId, body) =>
      call(
        `${siteBase(siteId)}/parts`,
        { method: "POST", secret: true, token, body },
        parsePartDetail,
      ),
    updatePart: (siteId, partId, body) =>
      call(
        `${siteBase(siteId)}/parts/${encodeURIComponent(partId)}`,
        { method: "PATCH", secret: true, token, body },
        parsePartDetail,
      ),
    placePartInBin: (siteId, partId, binId) =>
      call(
        `${siteBase(siteId)}/parts/${encodeURIComponent(partId)}/bins`,
        { method: "POST", secret: true, token, body: { bin_id: binId } },
        parsePlacePartAnswer,
      ),
    listStorerooms: (siteId) =>
      call(
        `${siteBase(siteId)}/storerooms`,
        { method: "GET", secret: true, token },
        parseStoreroomsList,
      ),
    createStoreroom: (siteId, body) =>
      call(
        `${siteBase(siteId)}/storerooms`,
        { method: "POST", secret: true, token, body },
        parseStoreroomAnswer,
      ),
    createBin: (siteId, storeroomId, body) =>
      call(
        `${siteBase(siteId)}/storerooms/${encodeURIComponent(storeroomId)}/bins`,
        { method: "POST", secret: true, token, body },
        parseBinAnswer,
      ),
  };
}
