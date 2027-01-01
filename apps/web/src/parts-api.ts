import {
  type AddAssetPartAnswer,
  type AddAssetTypePartAnswer,
  type AssetPartsView,
  type AssetTypePartsView,
  assetPartPath,
  assetPartsPath,
  assetTypePartPath,
  assetTypePartsPath,
  type LinkPartInput,
  type NewBinInput,
  type NewPartInput,
  type NewStoreroomInput,
  type PartBinView,
  type PartSummary,
  type PartsError,
  parseAddAssetPartAnswer,
  parseAddAssetTypePartAnswer,
  parseAssetPartsView,
  parseAssetTypePartsView,
  parseBinAnswer,
  parsePartDetail,
  parsePartKitError,
  parsePartsError,
  parsePartsList,
  parsePlacePartAnswer,
  parseReservationError,
  parseSerialSpareReceipt,
  parseSerialSpares,
  parseShipment,
  parseStockTargetAnswer,
  parseStoreroomAnswer,
  parseStoreroomsList,
  partKitClient,
  type ReservationClient,
  reservationClient,
  type SerialSpareCommand,
  type SerialSpares,
  type Shipment,
  type StockTargets,
  type StoreroomBinSummary,
  type StoreroomSummary,
  serialSpareActionPath,
  serialSparesPath,
  stockTargetsPath,
  type TransferApi,
  transferClient,
  transferFailure,
  type UpdatePartInput,
} from "@hum/session";
import * as api from "./api-call.ts";

export type PartsFailure = api.Failure<PartsError>;
export type PartsResult<T> = api.Result<T, PartsError>;

export interface PartsApi {
  serialSpares?(
    site: string,
    part: string,
    signal?: AbortSignal,
  ): Promise<PartsResult<SerialSpares>>;
  serialSpareAction?(
    site: string,
    cycle: string,
    command: SerialSpareCommand,
  ): Promise<PartsResult<"confirmed">>;

  transfers?: TransferApi;
  transferByProjection?: (siteId: string, id: string) => Promise<Shipment>;
  reservations?: ReservationClient;
  listParts(
    siteId: string,
    query?: string,
  ): Promise<PartsResult<{ parts: readonly PartSummary[] }>>;
  detail(
    siteId: string,
    partId: string,
  ): Promise<PartsResult<{ part: PartSummary }>>;
  createPart(
    siteId: string,
    input: NewPartInput,
  ): Promise<PartsResult<{ part: PartSummary }>>;
  updatePart(
    siteId: string,
    partId: string,
    input: UpdatePartInput,
  ): Promise<PartsResult<{ part: PartSummary }>>;
  updateStockTargets?(
    site: string,
    part: string,
    room: string,
    input: StockTargets,
  ): Promise<PartsResult<StockTargets>>;
  placePartInBin(
    siteId: string,
    partId: string,
    binId: string,
  ): Promise<PartsResult<{ part: PartSummary; placement: PartBinView }>>;
  listStorerooms(
    siteId: string,
  ): Promise<PartsResult<{ storerooms: readonly StoreroomSummary[] }>>;
  createStoreroom(
    siteId: string,
    input: NewStoreroomInput,
  ): Promise<PartsResult<{ storeroom: StoreroomSummary }>>;
  createBin(
    siteId: string,
    storeroomId: string,
    input: NewBinInput,
  ): Promise<PartsResult<{ bin: StoreroomBinSummary }>>;
  listAssetParts(
    siteId: string,
    assetId: string,
    signal?: AbortSignal,
  ): Promise<PartsResult<AssetPartsView>>;
  addAssetPart(
    siteId: string,
    assetId: string,
    input: LinkPartInput,
  ): Promise<PartsResult<AddAssetPartAnswer>>;
  removeAssetPart(
    siteId: string,
    assetId: string,
    partId: string,
  ): Promise<PartsResult<AssetPartsView>>;
  listAssetTypeParts(
    siteId: string,
    assetTypeId: string,
    signal?: AbortSignal,
  ): Promise<PartsResult<AssetTypePartsView>>;
  addAssetTypePart(
    siteId: string,
    assetTypeId: string,
    input: LinkPartInput,
  ): Promise<PartsResult<AddAssetTypePartAnswer>>;
  removeAssetTypePart(
    siteId: string,
    assetTypeId: string,
    partId: string,
  ): Promise<PartsResult<AssetTypePartsView>>;
}

function kitJournal() {
  try {
    return typeof window === "undefined" ? undefined : window.sessionStorage;
  } catch {
    return undefined;
  }
}

export function createPartsApi(
  fetchImpl: api.Fetch = api.humFetch,
  actor?: string,
): PartsApi {
  const call = api.createCaller(fetchImpl, parsePartsError);
  const move = api.createCaller(fetchImpl, transferFailure);
  const kitCall = api.createCaller(fetchImpl, parsePartKitError);
  const reservationCall = api.createCaller(fetchImpl, parseReservationError);
  const siteBase = (siteId: string) =>
    `/api/sites/${encodeURIComponent(siteId)}`;
  return {
    serialSpares: (site, part, signal) =>
      call(
        serialSparesPath(site, part),
        { method: "GET", signal },
        parseSerialSpares,
      ),
    serialSpareAction: (site, cycle, body) =>
      call(
        serialSpareActionPath(site, cycle),
        { method: "POST", body },
        parseSerialSpareReceipt,
      ),
    async transferByProjection(siteId, id) {
      const path = `${siteBase(siteId)}/part-transfers/${encodeURIComponent(id)}`;
      const result = await move(path, { method: "GET" }, (value) => value);
      if (!result.ok) throw new Error(result.error.error);
      const value = result.value;
      if (
        typeof value !== "object" ||
        value === null ||
        !("sync_id" in value) ||
        value.sync_id !== id ||
        !("part_id" in value) ||
        typeof value.part_id !== "string"
      )
        throw new Error("invalid_shipment");
      return parseShipment(value, siteId, value.part_id);
    },
    transfers: transferClient(
      async (path, body) => {
        const result = await move(
          path,
          body ? { method: "POST", body } : { method: "GET" },
          (x) => x,
        );
        if (!result.ok) throw new Error(result.error.error);
        return result.value;
      },
      () => crypto.randomUUID(),
      kitJournal(),
      actor,
    ),
    reservations: reservationClient(
      async (path, signal, body) => {
        const answer = await reservationCall(
          path,
          body ? { method: "POST", signal, body } : { method: "GET", signal },
          (value) => value,
        );
        if (!answer.ok) {
          // A missing site catalog means the reader lost the site. A missing
          // optional endpoint (notably /resolve) says nothing about access.
          if (
            !body &&
            path.endsWith("/parts") &&
            answer.error.error === "not_found"
          )
            return answer.error;
          if (
            answer.error.error === "no_connection" ||
            (answer.error.error === "server_error" &&
              (answer.error.status >= 500 || answer.error.status < 400))
          )
            throw Error("reservation_request");
          return null;
        }
        return answer.value;
      },
      () => crypto.randomUUID(),
      partKitClient(async (path, signal, body) => {
        const answer = await kitCall(
          path,
          {
            ...(body === undefined
              ? { method: "GET" }
              : { method: "POST", body }),
            ...(signal === undefined ? {} : { signal }),
          },
          (value) => value,
        );
        if (answer.ok) return { value: answer.value };
        if (answer.error.error === "no_connection")
          return { error: "unreachable" };
        if (answer.error.error !== "server_error") return answer.error;
        switch (answer.error.status) {
          case 400:
            return { error: "bad_request" };
          case 401:
          case 404:
            return { error: "not_found" };
          case 403:
            return { error: "role_refused" };
          default:
            return { error: "unreachable" };
        }
      }, kitJournal()),
    ),
    listParts: (siteId, query) => {
      const trimmed = query?.trim();
      const qs = trimmed ? `?q=${encodeURIComponent(trimmed)}` : "";
      return call(
        `${siteBase(siteId)}/parts${qs}`,
        { method: "GET" },
        parsePartsList,
      );
    },
    detail: (siteId, partId) =>
      call(
        `${siteBase(siteId)}/parts/${encodeURIComponent(partId)}`,
        { method: "GET" },
        parsePartDetail,
      ),
    createPart: (siteId, body) =>
      call(
        `${siteBase(siteId)}/parts`,
        { method: "POST", body },
        parsePartDetail,
      ),
    updatePart: (siteId, partId, body) =>
      call(
        `${siteBase(siteId)}/parts/${encodeURIComponent(partId)}`,
        { method: "PATCH", body },
        parsePartDetail,
      ),
    updateStockTargets: (site, part, room, body) =>
      call(
        stockTargetsPath(site, part, room),
        { method: "PUT", body },
        parseStockTargetAnswer,
      ),
    placePartInBin: (siteId, partId, binId) =>
      call(
        `${siteBase(siteId)}/parts/${encodeURIComponent(partId)}/bins`,
        { method: "POST", body: { bin_id: binId } },
        parsePlacePartAnswer,
      ),
    listStorerooms: (siteId) =>
      call(
        `${siteBase(siteId)}/storerooms`,
        { method: "GET" },
        parseStoreroomsList,
      ),
    createStoreroom: (siteId, body) =>
      call(
        `${siteBase(siteId)}/storerooms`,
        { method: "POST", body },
        parseStoreroomAnswer,
      ),
    createBin: (siteId, storeroomId, body) =>
      call(
        `${siteBase(siteId)}/storerooms/${encodeURIComponent(storeroomId)}/bins`,
        { method: "POST", body },
        parseBinAnswer,
      ),
    listAssetParts: (siteId, assetId, signal) =>
      call(
        assetPartsPath(siteId, assetId),
        { method: "GET", ...(signal === undefined ? {} : { signal }) },
        parseAssetPartsView,
      ),
    addAssetPart: (siteId, assetId, body) =>
      call(
        assetPartsPath(siteId, assetId),
        { method: "POST", body },
        parseAddAssetPartAnswer,
      ),
    removeAssetPart: (siteId, assetId, partId) =>
      call(
        assetPartPath(siteId, assetId, partId),
        { method: "DELETE" },
        parseAssetPartsView,
      ),
    listAssetTypeParts: (siteId, assetTypeId, signal) =>
      call(
        assetTypePartsPath(siteId, assetTypeId),
        { method: "GET", ...(signal === undefined ? {} : { signal }) },
        parseAssetTypePartsView,
      ),
    addAssetTypePart: (siteId, assetTypeId, body) =>
      call(
        assetTypePartsPath(siteId, assetTypeId),
        { method: "POST", body },
        parseAddAssetTypePartAnswer,
      ),
    removeAssetTypePart: (siteId, assetTypeId, partId) =>
      call(
        assetTypePartPath(siteId, assetTypeId, partId),
        { method: "DELETE" },
        parseAssetTypePartsView,
      ),
  };
}
