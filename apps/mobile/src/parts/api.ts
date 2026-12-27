import {
  type AddAssetPartAnswer,
  type AddAssetTypePartAnswer,
  type AssetPartsView,
  type AssetTypePartsView,
  type AssignedBinCount,
  assetPartPath,
  assetPartsPath,
  assetTypePartPath,
  assetTypePartsPath,
  assignedBinCountOf,
  availableSerialsPath,
  type BinCountAssignmentCommand,
  type BinCountAssignmentOptions,
  type BinCountInput,
  binCountAssignmentPath,
  binCountPath,
  binCountResult,
  dayIn,
  dueCountBins,
  isLocked,
  isWorkOrderStatus,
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
  type PartUsagePage,
  type PartUsageQuery,
  type PartVendorApi,
  parseAddAssetPartAnswer,
  parseAddAssetTypePartAnswer,
  parseAssetPartsView,
  parseAssetTypePartsView,
  parseAvailableSerials,
  parseBinAnswer,
  parseBinCountAssignmentOptions,
  parseOpeningBalanceActivity,
  parsePartDetail,
  parsePartKitError,
  parsePartsError,
  parsePartsList,
  parsePartUsage,
  parsePlacePartAnswer,
  parseReservationError,
  parseSerialRepairOrder,
  parseSerialRepairReceipt,
  parseSerialSpareReceipt,
  parseSerialSpares,
  parseShipment,
  parseStockAlert,
  parseStockTargetAnswer,
  parseStockTargetSuggestion,
  parseStoreroomAnswer,
  parseStoreroomsList,
  parseWorkOrderDetail,
  partKitClient,
  partUsagePath,
  type ReplenishmentSuggestion,
  type ReservationClient,
  reservationClient,
  type SerialRepairCommand,
  type SerialRepairOrder,
  type SerialSpareCommand,
  type SerialSpares,
  type Shipment,
  type StockTargetSuggestion,
  type StockTargets,
  type StoreroomBinSummary,
  type StoreroomSummary,
  serialRepairCommandPath,
  serialRepairOrderPath,
  serialSpareActionPath,
  serialSparesPath,
  stockAlertPath,
  stockTargetSuggestionPath,
  stockTargetsPath,
  type TransferApi,
  transferClient,
  transferFailure,
  type UpdatePartInput,
} from "@hum/session";
import type { DeviceStore } from "@hum/sync/device";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";
import { newDeviceId } from "../auth/device-id.ts";
import { automaticReads, humFetch } from "../auth/server.ts";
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

  cachedStockCounts?: (site: string) => readonly PartSummary[] | null;
  saveStockCounts?: (
    site: string,
    parts: readonly PartSummary[] | null,
  ) => void;
  pendingBinCounts?: (site: string) => ReadonlySet<string>;
  queueBinCount?: (
    site: string,
    bin: string,
    input: BinCountInput,
    assignedOrder?: string,
  ) => boolean;
  binCountAssignmentOptions?(
    order: string,
    signal?: AbortSignal,
  ): Promise<PartsAnswer<BinCountAssignmentOptions>>;
  changeBinCountAssignment?(
    order: string,
    command: BinCountAssignmentCommand,
  ): Promise<PartsAnswer<string>>;
  assignedBinCount?(
    order: string,
    signal?: AbortSignal,
  ): Promise<PartsAnswer<AssignedBinCount | null>>;
  cachedAssignedBinCount?(order: string): AssignedBinCount | null;
  assignedCountPending?(id: string): boolean;
  submitBinCount?: (
    site: string,
    bin: string,
    input: BinCountInput,
  ) => Promise<PartsAnswer<"posted" | "awaiting_approval" | "pending">>;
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
  partUsage?(
    site: string,
    part: string,
    scope: PartUsageQuery,
    cursor: string | undefined,
    signal: AbortSignal,
  ): Promise<PartsAnswer<PartUsagePage>>;
  stockTargetSuggestion?(
    site: string,
    part: string,
    room: string,
    signal: AbortSignal,
  ): Promise<PartsAnswer<StockTargetSuggestion>>;
  createPart(
    siteId: string,
    input: NewPartInput,
  ): Promise<PartsAnswer<{ part: PartSummary }>>;
  updatePart(
    siteId: string,
    partId: string,
    input: UpdatePartInput,
  ): Promise<PartsAnswer<{ part: PartSummary }>>;
  updateStockTargets?(
    site: string,
    part: string,
    room: string,
    input: StockTargets,
  ): Promise<PartsAnswer<StockTargets>>;
  stockAlert?(
    site: string,
    alert: string,
    signal: AbortSignal,
  ): Promise<PartsAnswer<ReplenishmentSuggestion>>;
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
    movementDevice?: Omit<PhoneMovementDevice, "store"> & {
      store: () => DeviceStore | null;
    };
    transferActor?: string;
    guestCountScope?: {
      store: () => DeviceStore | null;
      person: string;
      site: string;
      endsOn: string;
      timeZone: string;
    };
  } = {},
): PartsApi {
  const guestScope = options.guestCountScope;
  const guestOrderScope = (order: string) => {
    const store = guestScope?.store();
    const record = store?.record("work_order", order);
    if (
      !guestScope ||
      !store ||
      !record ||
      record.site_id !== guestScope.site ||
      record.data.deleted_at ||
      !Array.isArray(record.data.assignee_ids) ||
      !record.data.assignee_ids.includes(guestScope.person) ||
      !isWorkOrderStatus(record.data.status) ||
      isLocked(record.data.status) ||
      dayIn(guestScope.timeZone, new Date()) > guestScope.endsOn
    )
      return null;
    return { ...guestScope, store };
  };
  const cachedAssignedBinCount = (order: string) => {
    const scope = guestOrderScope(order);
    return scope
      ? assignedBinCountOf(
          scope.store.assignedBinCountCopy(order, scope.site, scope.person),
        )
      : null;
  };
  const pendingBinCounts = (site: string) => {
    const pending = new Set<string>();
    for (const entry of options.movementDevice?.store()?.outbox() ?? []) {
      const bin = entry.change.fields.part_bin_id;
      if (
        entry.change.site_id === site &&
        entry.change.table === "part_bin_count" &&
        (entry.state !== "sent" || entry.awaitingCopy) &&
        typeof bin === "string"
      )
        pending.add(bin);
    }
    return pending;
  };
  const call = apiCaller(baseUrl, parsePartsError, options);
  // Reads one field, showing nothing of the approval, so Hum takes it for no look at it.
  const callQuietly = apiCaller(baseUrl, parsePartsError, {
    ...options,
    fetch: automaticReads(options.fetch ?? humFetch),
  });
  const count = apiCaller<PartsError>(
    baseUrl,
    (body) =>
      typeof body === "object" &&
      body !== null &&
      "outcome" in body &&
      (body.outcome === "recount" || body.outcome === "rejected")
        ? { error: "bad_request" }
        : parsePartsError(body),
    options,
  );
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
  const queueBinCount: NonNullable<PartsApi["queueBinCount"]> = (
    site,
    bin,
    input,
    assignedOrder,
  ) => {
    const device = options.movementDevice;
    const store = device?.store();
    if (!store || !device) return false;
    if (guestScope || assignedOrder) {
      const assignment = assignedOrder
        ? cachedAssignedBinCount(assignedOrder)
        : null;
      if (
        guestScope?.site !== site ||
        assignment?.state !== "ready" ||
        assignment.id !== input.id ||
        assignment.bin_id !== bin ||
        assignment.balance_version !== input.balance_version
      )
        return false;
    } else if (store.record("part_bin", bin)?.site_id !== site) {
      return false;
    }
    if (
      store.record("part_bin_count", input.id) ||
      pendingBinCounts(site).has(bin)
    )
      return false;
    const fields = {
      part_bin_id: bin,
      balance_version: input.balance_version,
      quantity: input.quantity,
      reason: input.reason,
    };
    if (guestScope) {
      store.create(
        "part_bin_count",
        site,
        fields,
        undefined,
        input.id,
        assignedOrder,
      );
    } else {
      store.queueStaffBinCount(site, input.id, input.counted_at, fields);
    }
    device.onWrite();
    return true;
  };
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
    pendingBinCounts,
    binCountAssignmentOptions: (order, signal) =>
      call(
        binCountAssignmentPath(order),
        { method: "GET", token, secret: true, signal },
        (body) => {
          const options = parseBinCountAssignmentOptions(body);
          if (!options) throw new Error("invalid bin count options");
          return options;
        },
      ),
    changeBinCountAssignment: (order, command) =>
      call(
        binCountAssignmentPath(order),
        { method: "POST", token, secret: true, body: command },
        (body) => {
          if (
            typeof body !== "object" ||
            body === null ||
            !("id" in body) ||
            typeof body.id !== "string"
          )
            throw new Error("invalid bin count assignment confirmation");
          return body.id;
        },
      ),
    assignedBinCount: async (order, signal) => {
      const before = guestOrderScope(order);
      const answer = await callQuietly(
        `/api/work-orders/${encodeURIComponent(order)}`,
        { method: "GET", token, secret: true, signal },
        (value) => {
          const detail = parseWorkOrderDetail(value);
          if (!detail) throw new Error("invalid work order");
          if (
            detail.work_order.id !== order ||
            detail.work_order.site_id !== guestScope?.site
          )
            throw new Error("unexpected work order");
          return detail.assigned_bin_count ?? null;
        },
      );
      if (!signal?.aborted && answer.kind !== "unreachable") {
        const scope = guestOrderScope(order);
        if (scope && scope.store === before?.store) {
          scope.store.saveAssignedBinCountCopy(
            order,
            scope.site,
            scope.person,
            answer.kind === "ok" && answer.value ? { ...answer.value } : null,
          );
        }
      }
      return answer;
    },
    cachedAssignedBinCount,
    assignedCountPending: (id) =>
      options.movementDevice
        ?.store()
        ?.outbox()
        .some(
          ({ change, state }) =>
            change.table === "part_bin_count" &&
            change.record_id === id &&
            state !== "sent",
        ) ?? false,
    cachedStockCounts: (site) => {
      const copy = options.movementDevice?.store()?.stockCountCopy(site);
      return copy ? parsePartsList(copy).parts : null;
    },
    saveStockCounts: (site, parts) => {
      const dueParts = parts && [
        ...new Set(dueCountBins(parts).map(({ part }) => part)),
      ];
      options.movementDevice
        ?.store()
        ?.saveStockCountCopy(
          site,
          dueParts ? JSON.stringify({ parts: dueParts }) : null,
        );
    },
    queueBinCount,
    submitBinCount: async (site, bin, input) => {
      const answer = await count(
        binCountPath(site, bin),
        { method: "POST", body: input, token, secret: true },
        (body) => binCountResult(body, input.id),
      );
      if (
        answer.kind === "unreachable" &&
        !guestScope &&
        queueBinCount(site, bin, input)
      ) {
        return { kind: "ok", value: "pending" };
      }
      return answer;
    },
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
    partUsage: (site, part, scope, cursor, signal) =>
      call(
        partUsagePath(site, part, scope, cursor),
        { method: "GET", secret: true, token, signal },
        parsePartUsage,
      ),
    stockTargetSuggestion: (site, part, room, signal) =>
      call(
        stockTargetSuggestionPath(site, part, room),
        { method: "GET", secret: true, token, signal },
        parseStockTargetSuggestion,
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
    updateStockTargets: (site, part, room, body) =>
      call(
        stockTargetsPath(site, part, room),
        { method: "PUT", secret: true, token, body },
        parseStockTargetAnswer,
      ),
    stockAlert: (site, alert, signal) =>
      call(
        stockAlertPath(site, alert),
        { method: "GET", secret: true, token, signal },
        parseStockAlert,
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
