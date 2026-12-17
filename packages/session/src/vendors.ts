import { isObject } from "./parse.ts";

/**
 * Vendors and pack economics (#1103, Parts 6, 13, Sites 10).
 *
 * All money math uses exact integer (BigInt) scaling to eliminate floating-point drift.
 * A box of 12 priced at 60.00 yields an exact unit equivalent of 5.00 per stock unit.
 */

export type VendorScope = "local" | "shared";

export interface VendorSummary {
  id: string;
  scope: VendorScope;
  site_id: string | null;
  name: string;
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  website: string | null;
  notes: string | null;
}

export interface PackOrderPreview {
  needed_stock_units: number;
  packs_to_order: number | null;
  order_stock_units: number;
  excess_stock_units: number;
  total_cost: string | null;
  unit_price: string | null;
  unit_price_exact: boolean;
  expected_arrival_date: string | null;
  projected_available?: number;
  excess_over_maximum?: number;
}

export interface PartVendorSummary {
  id: string;
  site_id: string;
  part_id: string;
  vendor_id: string;
  vendor_name: string;
  vendor_scope: VendorScope;
  vendor_site_id: string | null;
  vendor_part_number: string | null;
  is_preferred: boolean;
  pack_size: number;
  pack_unit: string | null;
  whole_pack_only: boolean;
  currency: string;
  last_price: string | null;
  unit_price: string | null;
  unit_price_exact: boolean;
  lead_time_days: number | null;
  expected_arrival_date: string | null;
  order_preview?: PackOrderPreview;
}

export interface VendorsError {
  error:
    | "not_found"
    | "role_refused"
    | "bad_request"
    | "duplicate_name"
    | "already_linked";
  field?: string;
  problem?: string;
}

const PRICE_RE = /^([0-9]{1,10})(?:\.([0-9]{1,2}))?$/;
const ISO_DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Parse a non-negative decimal price string with up to 2 decimal places into minor units (cents). */
export function parsePriceToMinor(value: string): bigint | null {
  const trimmed = value.trim();
  const match = PRICE_RE.exec(trimmed);
  if (!match) return null;
  const whole = match[1] ?? "0";
  const frac = (match[2] ?? "").padEnd(2, "0");
  return BigInt(whole) * 100n + BigInt(frac);
}

/** Format integer minor units (1/100) into a fixed 2-decimal string (e.g. 6000n -> "60.00"). */
export function formatMinor(minor: bigint): string {
  const neg = minor < 0n;
  const abs = neg ? -minor : minor;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, "0");
  return `${neg ? "-" : ""}${whole}.${frac}`;
}

/** Normalize a valid price string to 2 decimal places, or return null if invalid. */
export function normalizePrice(value: string): string | null {
  const minor = parsePriceToMinor(value);
  return minor === null ? null : formatMinor(minor);
}

function formatUnitPrice(units: bigint, decimals: number): string {
  const scale = 10n ** BigInt(decimals);
  const whole = units / scale;
  const fraction = (units % scale).toString().padStart(decimals, "0");
  return `${whole}.${fraction.replace(/0+$/, "").padEnd(2, "0")}`;
}

/** Preserve terminating decimals and round repeating decimals half up to four places. */
export function computeUnitPrice(
  lastPrice: string | null,
  packSize: number,
): { unit_price: string | null; unit_price_exact: boolean } {
  if (lastPrice === null) return { unit_price: null, unit_price_exact: true };
  if (!Number.isInteger(packSize) || packSize < 1) {
    throw new RangeError("packSize must be a positive integer");
  }
  const minor = parsePriceToMinor(lastPrice);
  if (minor === null) {
    throw new RangeError("lastPrice must be a non-negative 2-decimal string");
  }
  const size = BigInt(packSize);
  // A decimal terminates if the factors left after removing 2 and 5
  // from its denominator are all cancelled by the numerator.
  let remaining = size;
  for (const factor of [2n, 5n]) {
    while (remaining % factor === 0n) remaining /= factor;
  }
  if (minor % remaining === 0n) {
    let scaled = minor;
    let decimals = 2;
    while (scaled % size !== 0n) {
      scaled *= 10n;
      decimals += 1;
    }
    return {
      unit_price: formatUnitPrice(scaled / size, decimals),
      unit_price_exact: true,
    };
  }

  const scaled = minor * 100n;
  const rounded = (scaled * 2n + size) / (size * 2n);
  return {
    unit_price: formatUnitPrice(rounded, 4),
    unit_price_exact: false,
  };
}

/** Validate a YYYY-MM-DD calendar date. */
export function isIsoDate(value: string): boolean {
  const match = ISO_DAY_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

/**
 * Compute expected arrival calendar date (YYYY-MM-DD) by adding lead_time_days
 * to an order date in UTC calendar arithmetic (immune to DST shifts).
 */
export function expectedArrivalDate(
  orderDate: string,
  leadTimeDays: number | null,
): string | null {
  if (leadTimeDays === null) return null;
  if (!isIsoDate(orderDate)) {
    throw new RangeError("orderDate must be a valid YYYY-MM-DD calendar date");
  }
  if (!Number.isInteger(leadTimeDays) || leadTimeDays < 0) {
    throw new RangeError("leadTimeDays must be a non-negative integer");
  }
  const match = ISO_DAY_RE.exec(orderDate);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const d = new Date(Date.UTC(year, month - 1, day + leadTimeDays));
  const y = String(d.getUTCFullYear()).padStart(4, "0");
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${dd}`;
}

/**
 * Pack order economics preview (Parts rule 6 & #1103):
 * - When wholePackOnly is true, suggests the fewest whole packs covering neededStockUnits.
 * - Shows packs to order, stock units received, excess over needed, full price,
 *   unit-equivalent price, expected arrival date, and optional projected availability / excess over maximum.
 */
export function computePackOrderPreview(input: {
  neededStockUnits: number;
  packSize: number;
  wholePackOnly: boolean;
  lastPrice: string | null;
  leadTimeDays: number | null;
  orderDate: string;
  currentAvailable?: number;
  maximum?: number;
}): PackOrderPreview {
  const {
    neededStockUnits,
    packSize,
    wholePackOnly,
    lastPrice,
    leadTimeDays,
    orderDate,
    currentAvailable,
    maximum,
  } = input;

  if (!Number.isInteger(neededStockUnits) || neededStockUnits < 0) {
    throw new RangeError("neededStockUnits must be a non-negative integer");
  }
  if (!Number.isInteger(packSize) || packSize < 1) {
    throw new RangeError("packSize must be a positive integer");
  }

  const { unit_price, unit_price_exact } = computeUnitPrice(
    lastPrice,
    packSize,
  );
  const arrival = expectedArrivalDate(orderDate, leadTimeDays);
  const minor = lastPrice === null ? null : parsePriceToMinor(lastPrice);

  let packsToOrder: number | null;
  let orderStockUnits: number;
  let totalCost: string | null;

  if (neededStockUnits === 0) {
    packsToOrder = wholePackOnly ? 0 : null;
    orderStockUnits = 0;
    totalCost = minor === null ? null : formatMinor(0n);
  } else if (wholePackOnly) {
    packsToOrder = Math.ceil(neededStockUnits / packSize);
    orderStockUnits = packsToOrder * packSize;
    totalCost =
      minor === null ? null : formatMinor(minor * BigInt(packsToOrder));
  } else {
    packsToOrder = null;
    orderStockUnits = neededStockUnits;
    if (minor === null) {
      totalCost = null;
    } else {
      const size = BigInt(packSize);
      const numerator = minor * BigInt(neededStockUnits);
      const roundedMinor = (numerator * 2n + size) / (size * 2n);
      totalCost = formatMinor(roundedMinor);
    }
  }

  const excessStockUnits = orderStockUnits - neededStockUnits;
  const preview: PackOrderPreview = {
    needed_stock_units: neededStockUnits,
    packs_to_order: packsToOrder,
    order_stock_units: orderStockUnits,
    excess_stock_units: excessStockUnits,
    total_cost: totalCost,
    unit_price,
    unit_price_exact,
    expected_arrival_date: arrival,
  };

  if (currentAvailable !== undefined) {
    const projected = currentAvailable + orderStockUnits;
    preview.projected_available = projected;
    if (maximum !== undefined) {
      preview.excess_over_maximum = Math.max(0, projected - maximum);
    }
  }

  return preview;
}

function asString(v: unknown, label: string): string {
  if (typeof v !== "string") throw new Error(`${label} must be a string`);
  return v;
}

function asNullableString(v: unknown, label: string): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v !== "string") throw new Error(`${label} must be string|null`);
  return v;
}

function asBoolean(v: unknown, label: string): boolean {
  if (typeof v !== "boolean") throw new Error(`${label} must be a boolean`);
  return v;
}

function asNumber(v: unknown, label: string): number {
  if (typeof v !== "number" || !Number.isFinite(v))
    throw new Error(`${label} must be a finite number`);
  return v;
}

function asNullableNumber(v: unknown, label: string): number | null {
  if (v === null || v === undefined) return null;
  return asNumber(v, label);
}

export function parseVendorSummary(raw: unknown): VendorSummary {
  if (!isObject(raw)) throw new Error("vendor must be an object");
  const scope = raw.scope;
  if (scope !== "local" && scope !== "shared")
    throw new Error("vendor.scope invalid");
  return {
    id: asString(raw.id, "vendor.id"),
    scope,
    site_id: asNullableString(raw.site_id, "vendor.site_id"),
    name: asString(raw.name, "vendor.name"),
    contact_name: asNullableString(raw.contact_name, "vendor.contact_name"),
    contact_email: asNullableString(raw.contact_email, "vendor.contact_email"),
    contact_phone: asNullableString(raw.contact_phone, "vendor.contact_phone"),
    website: asNullableString(raw.website, "vendor.website"),
    notes: asNullableString(raw.notes, "vendor.notes"),
  };
}

export function parseVendorsList(raw: unknown): { vendors: VendorSummary[] } {
  if (!isObject(raw) || !Array.isArray(raw.vendors))
    throw new Error("vendors list invalid");
  return { vendors: raw.vendors.map(parseVendorSummary) };
}

function parsePackOrderPreview(raw: unknown): PackOrderPreview {
  if (!isObject(raw)) throw new Error("order_preview must be an object");
  const preview: PackOrderPreview = {
    needed_stock_units: asNumber(
      raw.needed_stock_units,
      "order_preview.needed_stock_units",
    ),
    packs_to_order: asNullableNumber(
      raw.packs_to_order,
      "order_preview.packs_to_order",
    ),
    order_stock_units: asNumber(
      raw.order_stock_units,
      "order_preview.order_stock_units",
    ),
    excess_stock_units: asNumber(
      raw.excess_stock_units,
      "order_preview.excess_stock_units",
    ),
    total_cost: asNullableString(raw.total_cost, "order_preview.total_cost"),
    unit_price: asNullableString(raw.unit_price, "order_preview.unit_price"),
    unit_price_exact: asBoolean(
      raw.unit_price_exact,
      "order_preview.unit_price_exact",
    ),
    expected_arrival_date: asNullableString(
      raw.expected_arrival_date,
      "order_preview.expected_arrival_date",
    ),
  };
  if (raw.projected_available !== undefined) {
    preview.projected_available = asNumber(
      raw.projected_available,
      "order_preview.projected_available",
    );
  }
  if (raw.excess_over_maximum !== undefined) {
    preview.excess_over_maximum = asNumber(
      raw.excess_over_maximum,
      "order_preview.excess_over_maximum",
    );
  }
  return preview;
}

export function parsePartVendorSummary(raw: unknown): PartVendorSummary {
  if (!isObject(raw)) throw new Error("part_vendor must be an object");
  const scope = raw.vendor_scope;
  if (scope !== "local" && scope !== "shared")
    throw new Error("part_vendor.vendor_scope invalid");
  const summary: PartVendorSummary = {
    id: asString(raw.id, "part_vendor.id"),
    site_id: asString(raw.site_id, "part_vendor.site_id"),
    part_id: asString(raw.part_id, "part_vendor.part_id"),
    vendor_id: asString(raw.vendor_id, "part_vendor.vendor_id"),
    vendor_name: asString(raw.vendor_name, "part_vendor.vendor_name"),
    vendor_scope: scope,
    vendor_site_id: asNullableString(
      raw.vendor_site_id,
      "part_vendor.vendor_site_id",
    ),
    vendor_part_number: asNullableString(
      raw.vendor_part_number,
      "part_vendor.vendor_part_number",
    ),
    is_preferred: asBoolean(raw.is_preferred, "part_vendor.is_preferred"),
    pack_size: asNumber(raw.pack_size, "part_vendor.pack_size"),
    pack_unit: asNullableString(raw.pack_unit, "part_vendor.pack_unit"),
    whole_pack_only: asBoolean(
      raw.whole_pack_only,
      "part_vendor.whole_pack_only",
    ),
    currency: asString(raw.currency, "part_vendor.currency"),
    last_price: asNullableString(raw.last_price, "part_vendor.last_price"),
    unit_price: asNullableString(raw.unit_price, "part_vendor.unit_price"),
    unit_price_exact: asBoolean(
      raw.unit_price_exact,
      "part_vendor.unit_price_exact",
    ),
    lead_time_days: asNullableNumber(
      raw.lead_time_days,
      "part_vendor.lead_time_days",
    ),
    expected_arrival_date: asNullableString(
      raw.expected_arrival_date,
      "part_vendor.expected_arrival_date",
    ),
  };
  if (raw.order_preview !== undefined) {
    summary.order_preview = parsePackOrderPreview(raw.order_preview);
  }
  return summary;
}

export function parsePartVendorsList(raw: unknown): {
  order_date: string;
  vendors: PartVendorSummary[];
} {
  if (
    !isObject(raw) ||
    typeof raw.order_date !== "string" ||
    !Array.isArray(raw.vendors)
  ) {
    throw new Error("part vendors list invalid");
  }
  return {
    order_date: raw.order_date,
    vendors: raw.vendors.map(parsePartVendorSummary),
  };
}
