import { t } from "@hum/i18n/session";
import type { DocumentView, PhoneAvailability } from "./documents.ts";
import type { CodeProblem, LabelRecord } from "./labels.ts";
import { bool, isObject, SessionViewError, str } from "./parse.ts";

/**
 * Shared Parts catalogue, storerooms, bins and placements contract (#1102).
 *
 * Matches the server responses in `apps/server/src/parts.ts` (#1171).
 */

export interface BinCountInput {
  id: string;
  balance_version: number;
  counted_at: string;
  quantity: string;
  reason: string;
}

export function binCountPath(site: string, bin: string): string {
  return `/api/sites/${encodeURIComponent(site)}/part-bins/${encodeURIComponent(bin)}/counts`;
}

export function binCountResult(value: unknown, id: string) {
  if (
    !isObject(value) ||
    value.id !== id ||
    (value.outcome !== "posted" && value.outcome !== "awaiting_approval")
  )
    throw new SessionViewError("invalid count confirmation");
  return value.outcome;
}

export type PartScope = "local" | "shared";

export interface StockCounts {
  on_hand: number;
  reserved: number;
  available: number;
  on_order: number;
}

export interface PartBinView extends StockCounts {
  id: string;
  bin_id: string;
  bin_name: string;
  storeroom_id: string;
  storeroom_name: string;
  balance_version?: number;
  needs_count?: boolean;
  count_schedule?: { priority: boolean; due_at: string | null; due: boolean };
  /** Opening balance quantity booked into this bin (#1105). */
  opening_quantity?: number;
  /** Opening balance value contributed by this bin in the site's currency (#1105). */
  opening_value?: number;
}

export interface PartSiteValuation {
  currency: string;
  stock_value: number;
  average_cost: number;
  opening_value: number;
  has_cost_basis: boolean;
}

export interface StockTargets {
  minimum: number | null;
  maximum: number | null;
  version: number;
}

export const stockTargetWords = {
  title: () => t("session.parts.stockTargets.title"),
  edit: () => t("session.parts.stockTargets.edit"),
  minimum: () => t("session.parts.stockTargets.minimum"),
  maximum: () => t("session.parts.stockTargets.maximum"),
  invalid: () => t("session.parts.stockTargets.invalid"),
  range: () => t("session.parts.stockTargets.range"),
  stale: () => t("session.parts.stockTargets.stale"),
  failed: () => t("session.parts.stockTargets.failed"),
  save: () => t("session.parts.stockTargets.save"),
  saving: () => t("session.parts.stockTargets.saving"),
  value: (quantity: number | null, unit: string) =>
    quantity === null
      ? t("session.parts.stockTargets.unset")
      : t("session.parts.stockTargets.quantity", { quantity, unit }),
};

export function stockTargetInput(
  min: string,
  max: string,
  version: number,
): { values: StockTargets } | { field: "minimum" | "maximum"; error: string } {
  const parse = (text: string) => {
    if (!text.trim()) return null;
    const value = Number(text);
    return /^\d+(?:\.\d{1,3})?$/.test(text.trim()) && value < 1e11
      ? value
      : undefined;
  };
  const minimum = parse(min);
  const maximum = parse(max);
  if (minimum === undefined)
    return { field: "minimum", error: stockTargetWords.invalid() } as const;
  if (maximum === undefined)
    return { field: "maximum", error: stockTargetWords.invalid() } as const;
  if (minimum !== null && maximum !== null && maximum < minimum)
    return { field: "maximum", error: stockTargetWords.range() } as const;
  return { values: { minimum, maximum, version } };
}

export function stockTargetsPath(site: string, part: string, room: string) {
  return `/api/sites/${encodeURIComponent(site)}/parts/${encodeURIComponent(part)}/storerooms/${encodeURIComponent(room)}/stock-targets`;
}

export interface ReplenishmentSuggestion {
  part_id: string;
  storeroom_id: string;
  part_bin_id: string;
  minimum: number | null;
  maximum: number | null;
  available: number;
  onOrder: number;
  matchingPending: number;
  jobShortages: number;
  moreToRequest: number;
  jobs: { work_order_id: string; units: number; label: string }[];
  matching_request_id?: string;
}

export function stockAlertPath(site: string, alert: string) {
  return `/api/sites/${encodeURIComponent(site)}/stock-alerts/${encodeURIComponent(alert)}`;
}

export function parseStockAlert(body: unknown): ReplenishmentSuggestion {
  if (!isObject(body) || !isObject(body.suggestion))
    throw new SessionViewError("answer has no replenishment suggestion");
  const row = body.suggestion;
  if (!Array.isArray(row.jobs))
    throw new SessionViewError("suggestion.jobs is not a list");
  return {
    part_id: str(row.part_id, "suggestion.part_id"),
    storeroom_id: str(row.storeroom_id, "suggestion.storeroom_id"),
    part_bin_id: str(row.part_bin_id, "suggestion.part_bin_id"),
    minimum: nullableNum(row.minimum, "suggestion.minimum"),
    maximum: nullableNum(row.maximum, "suggestion.maximum"),
    available: num(row.available, "suggestion.available"),
    onOrder: num(row.onOrder, "suggestion.onOrder"),
    matchingPending: num(row.matchingPending, "suggestion.matchingPending"),
    jobShortages: num(row.jobShortages, "suggestion.jobShortages"),
    moreToRequest: num(row.moreToRequest, "suggestion.moreToRequest"),
    ...(row.matching_request_id !== undefined && {
      matching_request_id: str(
        row.matching_request_id,
        "suggestion.matching_request_id",
      ),
    }),
    jobs: row.jobs.map((job, i) => {
      if (!isObject(job))
        throw new SessionViewError(`suggestion.jobs[${i}] is not an object`);
      return {
        work_order_id: str(
          job.work_order_id,
          `suggestion.jobs[${i}].work_order_id`,
        ),
        units: num(job.units, `suggestion.jobs[${i}].units`),
        label: str(job.label, `suggestion.jobs[${i}].label`),
      };
    }),
  };
}

export const replenishmentWords = {
  covered: () => t("session.parts.replenishment.covered"),
  matchingRequest: () => t("session.parts.replenishment.matchingRequest"),
  refresh: () => t("session.parts.replenishment.refresh"),
  loading: () => t("session.parts.replenishment.loading"),
  offline: () => t("session.parts.replenishment.offline"),
};

export function replenishmentRows(suggestion?: ReplenishmentSuggestion) {
  return [
    [t("session.parts.replenishment.available"), suggestion?.available],
    [t("session.parts.replenishment.onOrder"), suggestion?.onOrder],
    [t("session.parts.replenishment.shortages"), suggestion?.jobShortages],
    [t("session.parts.replenishment.pending"), suggestion?.matchingPending],
    [stockTargetWords.minimum(), suggestion?.minimum],
    [stockTargetWords.maximum(), suggestion?.maximum],
    [t("session.parts.replenishment.more"), suggestion?.moreToRequest],
  ] as const;
}

function parseStockTargets(value: unknown, path: string): StockTargets {
  if (!isObject(value)) throw new SessionViewError(`${path} is not an object`);
  return {
    minimum: nullableNum(value.minimum, `${path}.minimum`),
    maximum: nullableNum(value.maximum, `${path}.maximum`),
    version: num(value.version, `${path}.version`),
  };
}

export function parseStockTargetAnswer(body: unknown): StockTargets {
  if (!isObject(body))
    throw new SessionViewError("answer has no stock targets");
  return parseStockTargets(body.targets, "targets");
}

export interface PartStoreroomView {
  id: string;
  name: string;
  totals: StockCounts;
  bins: readonly PartBinView[];
  stock_targets?: StockTargets;
}

export interface PartSummary {
  id: string;
  scope: PartScope;
  site_id: string | null;
  code: string;
  qr_token: string;
  name: string;
  description: string | null;
  manufacturer: string | null;
  manufacturer_part_number: string | null;
  stock_unit: string;
  tracks_serial_spares?: boolean;
  totals: StockCounts;
  valuation?: PartSiteValuation;
  storerooms: readonly PartStoreroomView[];
}

export interface StoreroomBinSummary {
  id: string;
  storeroom_id: string;
  name: string;
  part_count: number;
}

export interface StoreroomSummary {
  id: string;
  site_id: string;
  name: string;
  description: string | null;
  bins: readonly StoreroomBinSummary[];
}

export interface NewStoreroomInput {
  name: string;
  description?: string | null;
}

export interface NewBinInput {
  name: string;
}

export interface NewPartInput {
  scope: PartScope;
  name: string;
  stock_unit: string;
  description?: string | null;
  manufacturer?: string | null;
  manufacturer_part_number?: string | null;
}

export interface UpdatePartInput {
  name?: string;
  stock_unit?: string;
  description?: string | null;
  manufacturer?: string | null;
  manufacturer_part_number?: string | null;
  code?: string;
}

export type PartFitSource = "asset" | "asset_type";

export interface PartDocumentNewest {
  id: string;
  number: number;
  file_name: string;
  mime_type: string;
  byte_size: number;
  view: DocumentView;
}

export interface PartDocumentRef {
  id: string;
  title: string;
  newest: PartDocumentNewest;
  keep_on_phones: boolean;
  phone_availability: PhoneAvailability;
  open_notes: number | null;
}

export interface CompatiblePartView extends PartSummary {
  asset_specific: boolean;
  inherited_from_type: boolean;
  fit_sources: readonly PartFitSource[];
  asset_part_id: string | null;
  asset_type_part_id: string | null;
  asset_notes: string | null;
  asset_type_notes: string | null;
  document_count: number;
  documents: readonly PartDocumentRef[];
}

export interface AssetPartsView {
  asset: {
    id: string;
    code: string;
    name: string;
    asset_type: { id: string; name: string } | null;
  };
  parts: readonly CompatiblePartView[];
  can_edit_asset_parts: boolean;
  can_edit_type_parts: boolean;
}

export interface AddAssetPartAnswer extends AssetPartsView {
  asset_part_id: string;
}

export interface AssetTypePartView extends PartSummary {
  asset_type_part_id: string;
  notes: string | null;
  document_count: number;
  documents: readonly PartDocumentRef[];
}

export interface AssetTypePartsView {
  asset_type: { id: string; name: string };
  parts: readonly AssetTypePartView[];
  can_edit_type_parts: boolean;
}

export interface AddAssetTypePartAnswer extends AssetTypePartsView {
  asset_type_part_id: string;
}

export interface LinkPartInput {
  part_id: string;
  notes?: string | null;
}

export type PartsError =
  | { error: "not_found" }
  | { error: "role_refused" }
  | { error: "version_changed" }
  | { error: "bad_request"; field?: string; problem?: string }
  | { error: "code_invalid"; problem: CodeProblem }
  | { error: "code_taken" }
  | { error: "duplicate_name" }
  | { error: "already_placed" }
  | { error: "already_linked" }
  | { error: "part_not_shared" }
  | { error: "asset_retired" }
  | { error: "signed_out" }
  | { error: "session_ended" };

export function assetPartsPath(siteId: string, assetId: string): string {
  return `/api/sites/${encodeURIComponent(siteId)}/assets/${encodeURIComponent(assetId)}/parts`;
}

export function assetPartPath(
  siteId: string,
  assetId: string,
  partId: string,
): string {
  return `${assetPartsPath(siteId, assetId)}/${encodeURIComponent(partId)}`;
}

export function assetTypePartsPath(
  siteId: string,
  assetTypeId: string,
): string {
  return `/api/sites/${encodeURIComponent(siteId)}/asset-types/${encodeURIComponent(assetTypeId)}/parts`;
}

export function assetTypePartPath(
  siteId: string,
  assetTypeId: string,
  partId: string,
): string {
  return `${assetTypePartsPath(siteId, assetTypeId)}/${encodeURIComponent(partId)}`;
}

export const ZERO_STOCK_COUNTS: StockCounts = {
  on_hand: 0,
  reserved: 0,
  available: 0,
  on_order: 0,
};

function num(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value))
    throw new SessionViewError(`${path} is not a number`);
  return value;
}

function nullableStr(value: unknown, path: string): string | null {
  if (value === null || value === undefined) return null;
  return str(value, path);
}

function parseScope(value: unknown, path: string): PartScope {
  if (value === "local" || value === "shared") return value;
  throw new SessionViewError(`${path} is not a part scope`);
}

export function parseStockCounts(value: unknown, path = "totals"): StockCounts {
  if (!isObject(value)) throw new SessionViewError(`${path} is not an object`);
  const on_hand = num(value.on_hand, `${path}.on_hand`);
  const reserved = num(value.reserved, `${path}.reserved`);
  const available = num(value.available, `${path}.available`);
  const on_order = num(value.on_order, `${path}.on_order`);
  return { on_hand, reserved, available, on_order };
}

export function parsePartSiteValuation(
  value: unknown,
  path = "valuation",
): PartSiteValuation {
  if (!isObject(value)) throw new SessionViewError(`${path} is not an object`);
  if (typeof value.has_cost_basis !== "boolean")
    throw new SessionViewError(`${path}.has_cost_basis is not a boolean`);
  return {
    currency: str(value.currency, `${path}.currency`),
    stock_value: num(value.stock_value, `${path}.stock_value`),
    average_cost: num(value.average_cost, `${path}.average_cost`),
    opening_value: num(value.opening_value, `${path}.opening_value`),
    has_cost_basis: value.has_cost_basis,
  };
}

export function parsePartBinView(value: unknown, path = "bin"): PartBinView {
  if (!isObject(value)) throw new SessionViewError(`${path} is not an object`);
  const counts = parseStockCounts(value, path);
  const opening_quantity =
    value.opening_quantity === undefined
      ? undefined
      : num(value.opening_quantity, `${path}.opening_quantity`);
  const opening_value =
    value.opening_value === undefined
      ? undefined
      : num(value.opening_value, `${path}.opening_value`);
  const version = value.balance_version;
  if (
    version !== undefined &&
    (typeof version !== "number" ||
      !Number.isSafeInteger(version) ||
      version < 0)
  ) {
    throw new SessionViewError(`${path}.balance_version is invalid`);
  }
  const schedule = value.count_schedule;
  if (schedule !== undefined && !isObject(schedule)) {
    throw new SessionViewError(`${path}.count_schedule is not an object`);
  }
  return {
    id: str(value.id, `${path}.id`),
    bin_id: str(value.bin_id, `${path}.bin_id`),
    bin_name: str(value.bin_name, `${path}.bin_name`),
    storeroom_id: str(value.storeroom_id, `${path}.storeroom_id`),
    storeroom_name: str(value.storeroom_name, `${path}.storeroom_name`),
    ...counts,
    ...(version === undefined ? {} : { balance_version: version }),
    ...(value.needs_count === undefined
      ? {}
      : { needs_count: bool(value.needs_count, `${path}.needs_count`) }),
    ...(schedule === undefined
      ? {}
      : {
          count_schedule: {
            priority: bool(
              schedule.priority,
              `${path}.count_schedule.priority`,
            ),
            due_at:
              schedule.due_at === null
                ? null
                : str(schedule.due_at, `${path}.count_schedule.due_at`),
            due: bool(schedule.due, `${path}.count_schedule.due`),
          },
        }),
    ...(opening_quantity !== undefined ? { opening_quantity } : {}),
    ...(opening_value !== undefined ? { opening_value } : {}),
  };
}

export function parsePartStoreroomView(
  value: unknown,
  path = "storeroom",
): PartStoreroomView {
  if (!isObject(value)) throw new SessionViewError(`${path} is not an object`);
  if (!Array.isArray(value.bins))
    throw new SessionViewError(`${path}.bins is not a list`);
  const targets = value.stock_targets;
  return {
    id: str(value.id, `${path}.id`),
    name: str(value.name, `${path}.name`),
    totals: parseStockCounts(value.totals, `${path}.totals`),
    bins: value.bins.map((b, i) => parsePartBinView(b, `${path}.bins[${i}]`)),
    ...(targets === undefined
      ? {}
      : {
          stock_targets: parseStockTargets(targets, `${path}.stock_targets`),
        }),
  };
}

export function parsePartSummary(value: unknown, path = "part"): PartSummary {
  if (!isObject(value)) throw new SessionViewError(`${path} is not an object`);
  if (!Array.isArray(value.storerooms))
    throw new SessionViewError(`${path}.storerooms is not a list`);
  return {
    id: str(value.id, `${path}.id`),
    scope: parseScope(value.scope, `${path}.scope`),
    site_id: nullableStr(value.site_id, `${path}.site_id`),
    code: str(value.code, `${path}.code`),
    qr_token: str(value.qr_token, `${path}.qr_token`),
    name: str(value.name, `${path}.name`),
    description: nullableStr(value.description, `${path}.description`),
    manufacturer: nullableStr(value.manufacturer, `${path}.manufacturer`),
    manufacturer_part_number: nullableStr(
      value.manufacturer_part_number,
      `${path}.manufacturer_part_number`,
    ),
    stock_unit: str(value.stock_unit, `${path}.stock_unit`),
    ...(value.tracks_serial_spares === true && { tracks_serial_spares: true }),
    totals: parseStockCounts(value.totals, `${path}.totals`),
    ...(value.valuation !== undefined
      ? {
          valuation: parsePartSiteValuation(
            value.valuation,
            `${path}.valuation`,
          ),
        }
      : {}),
    storerooms: value.storerooms.map((s, i) =>
      parsePartStoreroomView(s, `${path}.storerooms[${i}]`),
    ),
  };
}

export function parsePartsList(body: unknown): {
  parts: readonly PartSummary[];
} {
  if (!isObject(body) || !Array.isArray(body.parts))
    throw new SessionViewError("answer has no parts");
  return {
    parts: body.parts.map((p, i) => parsePartSummary(p, `parts[${i}]`)),
  };
}

export function parsePartDetail(body: unknown): { part: PartSummary } {
  if (!isObject(body) || !("part" in body))
    throw new SessionViewError("answer has no part");
  return { part: parsePartSummary(body.part, "part") };
}

export function parseStoreroomBinSummary(
  value: unknown,
  path = "bin",
): StoreroomBinSummary {
  if (!isObject(value)) throw new SessionViewError(`${path} is not an object`);
  return {
    id: str(value.id, `${path}.id`),
    storeroom_id: str(value.storeroom_id, `${path}.storeroom_id`),
    name: str(value.name, `${path}.name`),
    part_count: num(value.part_count, `${path}.part_count`),
  };
}

export function parseStoreroomSummary(
  value: unknown,
  path = "storeroom",
): StoreroomSummary {
  if (!isObject(value)) throw new SessionViewError(`${path} is not an object`);
  if (!Array.isArray(value.bins))
    throw new SessionViewError(`${path}.bins is not a list`);
  return {
    id: str(value.id, `${path}.id`),
    site_id: str(value.site_id, `${path}.site_id`),
    name: str(value.name, `${path}.name`),
    description: nullableStr(value.description, `${path}.description`),
    bins: value.bins.map((b, i) =>
      parseStoreroomBinSummary(b, `${path}.bins[${i}]`),
    ),
  };
}

export function parseStoreroomsList(body: unknown): {
  storerooms: readonly StoreroomSummary[];
} {
  if (!isObject(body) || !Array.isArray(body.storerooms))
    throw new SessionViewError("answer has no storerooms");
  return {
    storerooms: body.storerooms.map((s, i) =>
      parseStoreroomSummary(s, `storerooms[${i}]`),
    ),
  };
}

export function parseStoreroomAnswer(body: unknown): {
  storeroom: StoreroomSummary;
} {
  if (!isObject(body) || !("storeroom" in body))
    throw new SessionViewError("answer has no storeroom");
  return { storeroom: parseStoreroomSummary(body.storeroom, "storeroom") };
}

export function parseBinAnswer(body: unknown): { bin: StoreroomBinSummary } {
  if (!isObject(body) || !("bin" in body))
    throw new SessionViewError("answer has no bin");
  return { bin: parseStoreroomBinSummary(body.bin, "bin") };
}

export function parsePlacePartAnswer(body: unknown): {
  part: PartSummary;
  placement: PartBinView;
} {
  if (!isObject(body) || !("part" in body) || !("placement" in body))
    throw new SessionViewError("answer has no part placement");
  return {
    part: parsePartSummary(body.part, "part"),
    placement: parsePartBinView(body.placement, "placement"),
  };
}

function parseFitSource(value: unknown, path: string): PartFitSource {
  if (value === "asset" || value === "asset_type") return value;
  throw new SessionViewError(`${path} is not a part fit source`);
}

function parseDocumentView(value: unknown, path: string): DocumentView {
  if (value === "pdf" || value === "image" || value === "download")
    return value;
  throw new SessionViewError(`${path} is not a document view`);
}

function parsePhoneAvailability(
  value: unknown,
  path: string,
): PhoneAvailability {
  if (value === "kept_on_phones" || value === "online_only") return value;
  throw new SessionViewError(`${path} is not a phone availability`);
}

function nullableNum(value: unknown, path: string): number | null {
  if (value === null) return null;
  return num(value, path);
}

export function parsePartDocumentRef(
  value: unknown,
  path = "document",
): PartDocumentRef {
  if (!isObject(value)) throw new SessionViewError(`${path} is not an object`);
  if (!isObject(value.newest))
    throw new SessionViewError(`${path}.newest is not an object`);
  return {
    id: str(value.id, `${path}.id`),
    title: str(value.title, `${path}.title`),
    newest: {
      id: str(value.newest.id, `${path}.newest.id`),
      number: num(value.newest.number, `${path}.newest.number`),
      file_name: str(value.newest.file_name, `${path}.newest.file_name`),
      mime_type: str(value.newest.mime_type, `${path}.newest.mime_type`),
      byte_size: num(value.newest.byte_size, `${path}.newest.byte_size`),
      view: parseDocumentView(value.newest.view, `${path}.newest.view`),
    },
    keep_on_phones: bool(value.keep_on_phones, `${path}.keep_on_phones`),
    phone_availability: parsePhoneAvailability(
      value.phone_availability,
      `${path}.phone_availability`,
    ),
    open_notes: nullableNum(value.open_notes, `${path}.open_notes`),
  };
}

export function parseCompatiblePartView(
  value: unknown,
  path = "part",
): CompatiblePartView {
  if (!isObject(value)) throw new SessionViewError(`${path} is not an object`);
  if (!Array.isArray(value.fit_sources))
    throw new SessionViewError(`${path}.fit_sources is not a list`);
  if (!Array.isArray(value.documents))
    throw new SessionViewError(`${path}.documents is not a list`);
  return {
    ...parsePartSummary(value, path),
    asset_specific: bool(value.asset_specific, `${path}.asset_specific`),
    inherited_from_type: bool(
      value.inherited_from_type,
      `${path}.inherited_from_type`,
    ),
    fit_sources: value.fit_sources.map((s, i) =>
      parseFitSource(s, `${path}.fit_sources[${i}]`),
    ),
    asset_part_id: nullableStr(value.asset_part_id, `${path}.asset_part_id`),
    asset_type_part_id: nullableStr(
      value.asset_type_part_id,
      `${path}.asset_type_part_id`,
    ),
    asset_notes: nullableStr(value.asset_notes, `${path}.asset_notes`),
    asset_type_notes: nullableStr(
      value.asset_type_notes,
      `${path}.asset_type_notes`,
    ),
    document_count: num(value.document_count, `${path}.document_count`),
    documents: value.documents.map((d, i) =>
      parsePartDocumentRef(d, `${path}.documents[${i}]`),
    ),
  };
}

function parseAssetTypeRef(
  value: unknown,
  path: string,
): { id: string; name: string } {
  if (!isObject(value)) throw new SessionViewError(`${path} is not an object`);
  return {
    id: str(value.id, `${path}.id`),
    name: str(value.name, `${path}.name`),
  };
}

export function parseAssetPartsView(body: unknown): AssetPartsView {
  if (!isObject(body) || !isObject(body.asset) || !Array.isArray(body.parts))
    throw new SessionViewError("answer has no asset parts");
  const assetType =
    body.asset.asset_type === null
      ? null
      : parseAssetTypeRef(body.asset.asset_type, "asset.asset_type");
  return {
    asset: {
      id: str(body.asset.id, "asset.id"),
      code: str(body.asset.code, "asset.code"),
      name: str(body.asset.name, "asset.name"),
      asset_type: assetType,
    },
    parts: body.parts.map((p, i) => parseCompatiblePartView(p, `parts[${i}]`)),
    can_edit_asset_parts: bool(
      body.can_edit_asset_parts,
      "can_edit_asset_parts",
    ),
    can_edit_type_parts: bool(body.can_edit_type_parts, "can_edit_type_parts"),
  };
}

export function parseAddAssetPartAnswer(body: unknown): AddAssetPartAnswer {
  if (!isObject(body))
    throw new SessionViewError("answer has no asset part link");
  return {
    ...parseAssetPartsView(body),
    asset_part_id: str(body.asset_part_id, "asset_part_id"),
  };
}

export function parseAssetTypePartView(
  value: unknown,
  path = "part",
): AssetTypePartView {
  if (!isObject(value)) throw new SessionViewError(`${path} is not an object`);
  if (!Array.isArray(value.documents))
    throw new SessionViewError(`${path}.documents is not a list`);
  return {
    ...parsePartSummary(value, path),
    asset_type_part_id: str(
      value.asset_type_part_id,
      `${path}.asset_type_part_id`,
    ),
    notes: nullableStr(value.notes, `${path}.notes`),
    document_count: num(value.document_count, `${path}.document_count`),
    documents: value.documents.map((d, i) =>
      parsePartDocumentRef(d, `${path}.documents[${i}]`),
    ),
  };
}

export function parseAssetTypePartsView(body: unknown): AssetTypePartsView {
  if (
    !isObject(body) ||
    !isObject(body.asset_type) ||
    !Array.isArray(body.parts)
  )
    throw new SessionViewError("answer has no asset type parts");
  return {
    asset_type: parseAssetTypeRef(body.asset_type, "asset_type"),
    parts: body.parts.map((p, i) => parseAssetTypePartView(p, `parts[${i}]`)),
    can_edit_type_parts: bool(body.can_edit_type_parts, "can_edit_type_parts"),
  };
}

export function parseAddAssetTypePartAnswer(
  body: unknown,
): AddAssetTypePartAnswer {
  if (!isObject(body))
    throw new SessionViewError("answer has no asset type part link");
  return {
    ...parseAssetTypePartsView(body),
    asset_type_part_id: str(body.asset_type_part_id, "asset_type_part_id"),
  };
}

const CODE_PROBLEMS = new Set<CodeProblem>([
  "blank",
  "too_long",
  "characters",
  "reserved",
]);

export function parsePartsError(body: unknown): PartsError | null {
  if (!isObject(body) || typeof body.error !== "string") return null;
  switch (body.error) {
    case "not_found":
    case "role_refused":
    case "version_changed":
    case "code_taken":
    case "duplicate_name":
    case "already_placed":
    case "already_linked":
    case "part_not_shared":
    case "asset_retired":
    case "signed_out":
    case "session_ended":
      return { error: body.error };
    case "bad_request":
      return {
        error: "bad_request",
        ...(typeof body.field === "string" ? { field: body.field } : {}),
        ...(typeof body.problem === "string" ? { problem: body.problem } : {}),
      };
    case "code_invalid":
      return typeof body.problem === "string" &&
        CODE_PROBLEMS.has(body.problem as CodeProblem)
        ? { error: "code_invalid", problem: body.problem as CodeProblem }
        : { error: "bad_request" };
    default:
      return null;
  }
}

/**
 * Sum active placements for a part at one site, counting each `bin_id` once
 * so no bin is ever double-counted. `available = on_hand - reserved`; `on_order`
 * stays separate.
 */
export function sumPartPlacements(
  bins: readonly Pick<
    PartBinView,
    "bin_id" | "on_hand" | "reserved" | "on_order"
  >[],
): StockCounts {
  const seen = new Set<string>();
  let on_hand = 0;
  let reserved = 0;
  let on_order = 0;
  for (const bin of bins) {
    if (seen.has(bin.bin_id)) continue;
    seen.add(bin.bin_id);
    on_hand += bin.on_hand;
    reserved += bin.reserved;
    on_order += bin.on_order;
  }
  return {
    on_hand,
    reserved,
    available: on_hand - reserved,
    on_order,
  };
}

/** Only placements at this site count. A picked kit is already off the shelf. */
export function stockTotals(part: PartSummary): StockCounts {
  const bins = flattenPartBins(part);
  return bins.length === 0 ? part.totals : sumPartPlacements(bins);
}

export type StockView = "all" | "unavailable" | "ordered";

export function matchesStockView(
  totals: StockCounts,
  view: StockView,
): boolean {
  if (view === "unavailable") return totals.available <= 0;
  if (view === "ordered") return totals.on_order > 0;
  return true;
}

export function stockList(parts: readonly PartSummary[], view: StockView) {
  let unavailable = 0;
  let ordered = 0;
  const rows = [];
  for (const part of parts) {
    const totals = stockTotals(part);
    if (matchesStockView(totals, "unavailable")) unavailable++;
    if (matchesStockView(totals, "ordered")) ordered++;
    if (!matchesStockView(totals, view)) continue;
    const [room] = part.storerooms;
    const bin =
      part.storerooms.length === 1 && room?.bins.length === 1
        ? room.bins[0]?.bin_name
        : undefined;
    rows.push({ part, totals, bin });
  }
  return {
    rows,
    choices: [
      {
        value: "all",
        label: t("session.parts.availability.all", { count: parts.length }),
      },
      {
        value: "unavailable",
        label: t("session.parts.availability.unavailable", {
          count: unavailable,
        }),
      },
      {
        value: "ordered",
        label: t("session.parts.availability.ordered", { count: ordered }),
      },
    ] as const,
  };
}

export const stockViewWords = {
  label: t("session.parts.availability.label"),
  empty: t("session.parts.availability.empty"),
  clear: t("session.parts.availability.clear"),
};

export function dueCountBins(parts: readonly PartSummary[]) {
  return parts.flatMap((part) =>
    flattenPartBins(part)
      .filter(
        (bin) => bin.needs_count === true || bin.count_schedule?.due === true,
      )
      .map((bin) => ({ part, bin })),
  );
}

export const countRegisterWords = {
  search: t("session.parts.count.find"),
  rooms: t("session.parts.count.rooms"),
  all: t("session.parts.count.all"),
  priority: t("session.parts.count.priority"),
  part: t("session.parts.count.part"),
  empty: t("session.parts.count.empty"),
  quantityHint: t("session.parts.count.quantityHint"),
  quantityError: t("session.parts.count.quantityError"),
  addReason: t("session.parts.count.addReason"),
  queue: t("session.parts.count.queue"),
};

export interface CountFilter {
  query: string;
  room: string | null;
}

const shelfOrder = new Intl.Collator("en", {
  numeric: true,
  sensitivity: "base",
});
const shelfKey = (text: string) => text.toLowerCase().replace(/[‑–]/g, "-");

/** Start from Hum's due placements. A part stocked twice needs two separate counts. */
export function countRegister(
  due: ReturnType<typeof dueCountBins>,
  filter: CountFilter,
) {
  const rooms = new Map<string, { id: string; name: string; count: number }>();
  const tokens = shelfKey(filter.query).trim().split(/\s+/).filter(Boolean);
  const rows = due.filter(({ part, bin }) => {
    const { storeroom_id: id, storeroom_name: name } = bin;
    if (!rooms.has(id)) rooms.set(id, { id, name, count: 0 });
    if (tokens.length) {
      const haystack = shelfKey(
        [
          part.code,
          part.name,
          part.manufacturer_part_number,
          name,
          bin.bin_name,
        ].join(" "),
      );
      if (!tokens.every((token) => haystack.includes(token))) return false;
    }
    const room = rooms.get(id);
    if (room) room.count++;
    return filter.room === null || filter.room === id;
  });
  rows.sort(
    ({ bin: a, part: p }, { bin: b, part: q }) =>
      shelfOrder.compare(a.storeroom_name, b.storeroom_name) ||
      shelfOrder.compare(a.bin_name, b.bin_name) ||
      shelfOrder.compare(p.name, q.name) ||
      shelfOrder.compare(p.code, q.code),
  );
  const ordered = [...rooms.values()].sort((a, b) =>
    shelfOrder.compare(a.name, b.name),
  );
  return {
    rows,
    rooms: ordered,
    total: ordered.reduce((sum, room) => sum + room.count, 0),
  };
}

export function countQuantityValid(value: string) {
  return /^(?:0|[1-9][0-9]{0,10})(?:\.[0-9]{1,3})?$/.test(value);
}

/** Flatten all bin placements across storerooms for one part. */
export function flattenPartBins(part: PartSummary): readonly PartBinView[] {
  return part.storerooms.flatMap((s) => s.bins);
}

/** Label record for `#55` QR label print treatment. */
export function partLabelRecord(
  part: Pick<PartSummary, "id" | "name" | "code">,
): LabelRecord {
  return {
    kind: "part",
    id: part.id,
    name: part.name,
    code: part.code,
  };
}
