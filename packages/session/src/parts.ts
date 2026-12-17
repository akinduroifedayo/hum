import type { CodeProblem, LabelRecord } from "./labels.ts";
import { isObject, SessionViewError, str } from "./parse.ts";

/**
 * Shared Parts catalogue, storerooms, bins and placements contract (#1102).
 *
 * Matches the server responses in `apps/server/src/parts.ts` (#1171).
 */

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

export interface PartStoreroomView {
  id: string;
  name: string;
  totals: StockCounts;
  bins: readonly PartBinView[];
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

export type PartsError =
  | { error: "not_found" }
  | { error: "role_refused" }
  | { error: "bad_request"; field?: string; problem?: string }
  | { error: "code_invalid"; problem: CodeProblem }
  | { error: "code_taken" }
  | { error: "duplicate_name" }
  | { error: "already_placed" }
  | { error: "signed_out" }
  | { error: "session_ended" };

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
  return {
    id: str(value.id, `${path}.id`),
    bin_id: str(value.bin_id, `${path}.bin_id`),
    bin_name: str(value.bin_name, `${path}.bin_name`),
    storeroom_id: str(value.storeroom_id, `${path}.storeroom_id`),
    storeroom_name: str(value.storeroom_name, `${path}.storeroom_name`),
    ...counts,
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
  return {
    id: str(value.id, `${path}.id`),
    name: str(value.name, `${path}.name`),
    totals: parseStockCounts(value.totals, `${path}.totals`),
    bins: value.bins.map((b, i) => parsePartBinView(b, `${path}.bins[${i}]`)),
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
    case "code_taken":
    case "duplicate_name":
    case "already_placed":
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
