import {
  type AddAssetPartAnswer,
  type AddAssetTypePartAnswer,
  type AssetPartsView,
  type AssetTypePartsView,
  assetPartPath,
  assetPartsPath,
  assetTypePartPath,
  assetTypePartsPath,
  availableSerialsPath,
  type KitJournal,
  type LinkPartInput,
  type NewBinInput,
  type NewPartInput,
  type NewStoreroomInput,
  type OpeningBalanceBatch,
  openingBalanceActivityPath,
  type PartBinView,
  type PartSummary,
  type PartsError,
  type PartVendorApi,
  parseAddAssetPartAnswer,
  parseAddAssetTypePartAnswer,
  parseAssetPartsView,
  parseAssetTypePartsView,
  parseAvailableSerials,
  parseBinAnswer,
  parseOpeningBalanceActivity,
  parsePartDetail,
  parsePartKitError,
  parsePartsError,
  parsePartsList,
  parsePlacePartAnswer,
  parseReservationError,
  parseSerialRepairOrder,
  parseSerialRepairReceipt,
  parseSerialSpareReceipt,
  parseSerialSpares,
  parseShipment,
  parseStoreroomAnswer,
  parseStoreroomsList,
  partKitClient,
  type ReservationClient,
  reservationClient,
  type SerialRepairCommand,
  type SerialRepairOrder,
  type SerialSpareCommand,
  type SerialSpares,
  type Shipment,
  type StoreroomBinSummary,
  type StoreroomSummary,
  serialRepairCommandPath,
  serialRepairOrderPath,
  serialSpareActionPath,
  serialSparesPath,
  type TransferApi,
  transferClient,
  transferFailure,
  type UpdatePartInput,
} from "@hum/session";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";
import { newDeviceId } from "../auth/device-id.ts";
import { type PhonePartIssuesApi, phonePartIssues } from "./part-issue-api.ts";
import type { PhoneMovementDevice } from "./part-issue-queue.ts";
import { serialSparesDevice } from "./serial-spares-device.ts";
import { phonePartVendorApi } from "./vendor-api.ts";

export type PartsAnswer<T> = Answer<T, PartsError>;

export interface PartsApi {
  availableSerials?(
    site: string,
    bin: string,
    signal: AbortSignal,
  ): Promise<PartsAnswer<string[]>>;
  serialRepairOrder?(
    site: string,
    order: string,
    signal: AbortSignal,
  ): Promise<PartsAnswer<SerialRepairOrder>>;
  serialRepair?(
    site: string,
    id: string,
    body: SerialRepairCommand,
  ): Promise<PartsAnswer<string>>;
  serialSpares?(
    site: string,
    part: string,
    signal?: AbortSignal,
  ): Promise<PartsAnswer<SerialSpares>>;
  serialSpareAction?(
    site: string,
    cycle: string,
    command: SerialSpareCommand,
  ): Promise<PartsAnswer<"confirmed">>;
  serialSparesDevice?: ReturnType<typeof serialSparesDevice>;

  movements?: PhonePartIssuesApi;
  transfers?: TransferApi;
  transferNotice?: {
    lookup(siteId: string, projectionId: string): Promise<Shipment>;
    transfers: TransferApi;
  };
  transferQueue?: import("@hum/session").MovementQueue | undefined;
  transferRevision?: number | undefined;
  partVendors(siteId: string, partId: string): PartVendorApi;
  reservations?: ReservationClient;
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
  listAssetParts(
    siteId: string,
    assetId: string,
    signal?: AbortSignal,
  ): Promise<PartsAnswer<AssetPartsView>>;
  addAssetPart(
    siteId: string,
    assetId: string,
    input: LinkPartInput,
  ): Promise<PartsAnswer<AddAssetPartAnswer>>;
  removeAssetPart(
    siteId: string,
    assetId: string,
    partId: string,
  ): Promise<PartsAnswer<AssetPartsView>>;
  listAssetTypeParts(
    siteId: string,
    assetTypeId: string,
    signal?: AbortSignal,
  ): Promise<PartsAnswer<AssetTypePartsView>>;
  addAssetTypePart(
    siteId: string,
    assetTypeId: string,
    input: LinkPartInput,
  ): Promise<PartsAnswer<AddAssetTypePartAnswer>>;
  removeAssetTypePart(
    siteId: string,
    assetTypeId: string,
    partId: string,
  ): Promise<PartsAnswer<AssetTypePartsView>>;
}

export function partsApi(
  baseUrl: string,
  token: string,
  options: ApiOptions & {
    kitJournal?: KitJournal;
    movementDevice?: PhoneMovementDevice;
    transferActor?: string;
  } = {},
): PartsApi {
  const call = apiCaller(baseUrl, parsePartsError, options);
  const move = apiCaller(baseUrl, transferFailure, options);
  const serialCall = apiCaller(
    baseUrl,
    (body) =>
      parsePartsError(body) ??
      (body &&
      typeof body === "object" &&
      "error" in body &&
      typeof body.error === "string"
        ? { error: "bad_request" as const }
        : null),
    options,
  );
  const kitCall = apiCaller(baseUrl, parsePartKitError, options);
  const reservationCall = apiCaller(baseUrl, parseReservationError, options);
  const siteBase = (siteId: string) =>
    `/api/sites/${encodeURIComponent(siteId)}`;
  async function transferRequest(path: string, body?: Record<string, unknown>) {
    const result = await move(
      path,
      {
        ...(body ? { method: "POST", body } : { method: "GET" }),
        secret: true,
        token,
      },
      (x) => x,
    );
    if (result.kind !== "ok")
      throw new Error(
        result.kind === "refused" ? result.error.error : "unreachable",
      );
    return result.value;
  }
  return {
    availableSerials: (site, bin, signal) =>
      serialCall(
        availableSerialsPath(site, bin),
        { method: "GET", signal, token, secret: true },
        parseAvailableSerials,
      ),
    serialRepairOrder: (site, order, signal) =>
      serialCall(
        serialRepairOrderPath(site, order),
        { method: "GET", signal, token, secret: true },
        parseSerialRepairOrder,
      ),
    serialRepair: (site, id, body) =>
      serialCall(
        serialRepairCommandPath(site, id, body),
        { method: "POST", body, token, secret: true },
        (value) => parseSerialRepairReceipt(value, id),
      ),
    serialSpares: (site, part, signal) =>
      call(
        serialSparesPath(site, part),
        { method: "GET", signal, token, secret: true },
        parseSerialSpares,
      ),
    serialSpareAction: (site, cycle, body) =>
      serialCall(
        serialSpareActionPath(site, cycle),
        { method: "POST", body, token, secret: true },
        parseSerialSpareReceipt,
      ),
    serialSparesDevice: serialSparesDevice(options.movementDevice),
    movements: phonePartIssues(baseUrl, token, options),
    transfers: transferClient(
      transferRequest,
      newDeviceId,
      options.kitJournal,
      options.transferActor,
    ),
    transferNotice: {
      async lookup(siteId, projectionId) {
        const value = await transferRequest(
          `${siteBase(siteId)}/part-transfers/${encodeURIComponent(projectionId)}`,
        );
        if (
          typeof value !== "object" ||
          value === null ||
          !("sync_id" in value) ||
          value.sync_id !== projectionId ||
          !("part_id" in value) ||
          typeof value.part_id !== "string"
        )
          throw new Error("invalid_shipment");
        return parseShipment(value, siteId, value.part_id);
      },
      transfers: transferClient(transferRequest, newDeviceId),
    },
    partVendors: phonePartVendorApi(baseUrl, token, options),
    reservations: reservationClient(
      async (path, signal, body) => {
        const answer = await reservationCall(
          path,
          body
            ? { method: "POST", secret: true, token, signal, body }
            : { method: "GET", secret: true, token, signal },
          (value) => value,
        );
        if (answer.kind === "unreachable") throw Error("reservation_request");
        if (answer.kind === "refused") return null;
        return answer.value;
      },
      newDeviceId,
      partKitClient(async (path, signal, body) => {
        const answer = await kitCall(
          path,
          {
            ...(body === undefined
              ? { method: "GET" }
              : { method: "POST", body }),
            secret: true,
            token,
            ...(signal === undefined ? {} : { signal }),
          },
          (value) => value,
        );
        if (answer.kind === "ok") return { value: answer.value };
        if (answer.kind === "refused") return answer.error;
        return { error: "unreachable" };
      }, options.kitJournal),
    ),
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
    listAssetParts: (siteId, assetId, signal) =>
      call(
        assetPartsPath(siteId, assetId),
        {
          method: "GET",
          secret: true,
          token,
          ...(signal === undefined ? {} : { signal }),
        },
        parseAssetPartsView,
      ),
    addAssetPart: (siteId, assetId, body) =>
      call(
        assetPartsPath(siteId, assetId),
        { method: "POST", secret: true, token, body },
        parseAddAssetPartAnswer,
      ),
    removeAssetPart: (siteId, assetId, partId) =>
      call(
        assetPartPath(siteId, assetId, partId),
        { method: "DELETE", secret: true, token },
        parseAssetPartsView,
      ),
    listAssetTypeParts: (siteId, assetTypeId, signal) =>
      call(
        assetTypePartsPath(siteId, assetTypeId),
        {
          method: "GET",
          secret: true,
          token,
          ...(signal === undefined ? {} : { signal }),
        },
        parseAssetTypePartsView,
      ),
    addAssetTypePart: (siteId, assetTypeId, body) =>
      call(
        assetTypePartsPath(siteId, assetTypeId),
        { method: "POST", secret: true, token, body },
        parseAddAssetTypePartAnswer,
      ),
    removeAssetTypePart: (siteId, assetTypeId, partId) =>
      call(
        assetTypePartPath(siteId, assetTypeId, partId),
        { method: "DELETE", secret: true, token },
        parseAssetTypePartsView,
      ),
  };
}
