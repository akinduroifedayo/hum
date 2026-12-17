import { isObject } from "./parse.ts";
import {
  computeUnitPrice,
  normalizePrice,
  type PartVendorSummary,
  parsePartVendorSummary,
  parsePartVendorsList,
  parsePriceToMinor,
  parseVendorSummary,
  parseVendorsList,
  type VendorScope,
  type VendorSummary,
  type VendorsError,
} from "./vendors.ts";

export type VendorFailure =
  | VendorsError
  | { error: "signed_out" | "session_ended" | "unreachable" };

export type VendorAnswer<T> =
  | { ok: true; value: T }
  | { ok: false; error: VendorFailure };

type VendorRequest = <T>(
  path: string,
  request: {
    method: "GET" | "POST" | "PATCH";
    body?: unknown;
    signal?: AbortSignal;
  },
  parse: (raw: unknown) => T,
) => Promise<VendorAnswer<T>>;

export interface VendorTermsDraft {
  pack_unit: string;
  pack_size: string;
  whole_pack_only: boolean;
  last_price: string;
  lead_time_days: string;
  vendor_part_number: string;
}

export interface VendorDraft {
  name: string;
  contact_name: string;
  contact_email: string;
  contact_phone: string;
  website: string;
  notes: string;
}

export function vendorTermsDraft(offer?: PartVendorSummary): VendorTermsDraft {
  return {
    pack_unit: offer?.pack_unit ?? "",
    pack_size: String(offer?.pack_size ?? 1),
    whole_pack_only: offer?.whole_pack_only ?? false,
    last_price: offer?.last_price ?? "",
    lead_time_days: String(offer?.lead_time_days ?? ""),
    vendor_part_number: offer?.vendor_part_number ?? "",
  };
}

export function vendorDraft(vendor?: VendorSummary): VendorDraft {
  return {
    name: vendor?.name ?? "",
    contact_name: vendor?.contact_name ?? "",
    contact_email: vendor?.contact_email ?? "",
    contact_phone: vendor?.contact_phone ?? "",
    website: vendor?.website ?? "",
    notes: vendor?.notes ?? "",
  };
}

function wholeNumber(value: string, minimum: number, maximum: number) {
  const number = Number(value);
  return /^\d+$/.test(value.trim()) && number >= minimum && number <= maximum
    ? number
    : null;
}

export function vendorTerms(draft: VendorTermsDraft) {
  const packSize = wholeNumber(draft.pack_size, 1, 2147483647);
  const price = draft.last_price.trim()
    ? normalizePrice(draft.last_price)
    : null;
  const lead = wholeNumber(draft.lead_time_days, 0, 3650);

  if (packSize === null) return { field: "pack_size" } as const;
  if (draft.last_price.trim() && price === null)
    return { field: "last_price" } as const;
  if (draft.lead_time_days.trim() && lead === null)
    return { field: "lead_time_days" } as const;

  return {
    value: {
      pack_unit: draft.pack_unit.trim() || null,
      pack_size: packSize,
      whole_pack_only: draft.whole_pack_only,
      last_price: price,
      lead_time_days: lead,
      vendor_part_number: draft.vendor_part_number.trim() || null,
    },
  };
}

export function vendorTermsPreview(draft: VendorTermsDraft) {
  const packSize = wholeNumber(draft.pack_size, 1, 2147483647);
  const price = normalizePrice(draft.last_price);
  return packSize === null ? null : computeUnitPrice(price, packSize);
}

function compareUnitPrice(a: PartVendorSummary, b: PartVendorSummary) {
  if (a.last_price === null) return b.last_price === null ? 0 : 1;
  if (b.last_price === null) return -1;
  const left = (parsePriceToMinor(a.last_price) ?? 0n) * BigInt(b.pack_size);
  const right = (parsePriceToMinor(b.last_price) ?? 0n) * BigInt(a.pack_size);
  return left < right ? -1 : left > right ? 1 : 0;
}

export function sortVendorOffers(offers: readonly PartVendorSummary[]) {
  return [...offers].sort(
    (a, b) =>
      compareUnitPrice(a, b) ||
      a.vendor_name.localeCompare(b.vendor_name) ||
      a.id.localeCompare(b.id),
  );
}

export function applySavedVendorOffer(
  offers: readonly PartVendorSummary[],
  saved: PartVendorSummary,
) {
  if (!offers.some((offer) => offer.id === saved.id)) {
    return sortVendorOffers([...offers, saved]);
  }

  return offers.map((offer) => {
    if (offer.id === saved.id) return saved;
    return saved.is_preferred && offer.is_preferred
      ? { ...offer, is_preferred: false }
      : offer;
  });
}

export function parseVendorFailure(raw: unknown): VendorFailure | null {
  if (!isObject(raw)) return null;
  switch (raw.error) {
    case "not_found":
    case "role_refused":
    case "bad_request":
    case "duplicate_name":
    case "already_linked":
      return {
        error: raw.error,
        ...(typeof raw.field === "string" ? { field: raw.field } : {}),
      };
    case "signed_out":
    case "session_ended":
      return { error: raw.error };
    default:
      return null;
  }
}

function parseVendorAnswer(raw: unknown) {
  return parseVendorSummary(isObject(raw) ? raw.vendor : null);
}

function parseOfferAnswer(raw: unknown) {
  return parsePartVendorSummary(isObject(raw) ? raw.part_vendor : null);
}

type Terms = Extract<
  ReturnType<typeof vendorTerms>,
  { value: unknown }
>["value"];

export function partVendorApi(
  request: VendorRequest,
  siteId: string,
  partId: string,
) {
  const site = `/api/sites/${encodeURIComponent(siteId)}`;
  const vendors = `${site}/vendors`;
  const offers = `${site}/parts/${encodeURIComponent(partId)}/vendors`;
  const offerPath = (id: string) => `${offers}/${encodeURIComponent(id)}`;
  const vendorPath = (id: string) => `${vendors}/${encodeURIComponent(id)}`;

  return {
    offers: (signal?: AbortSignal) =>
      request(
        offers,
        signal ? { method: "GET", signal } : { method: "GET" },
        parsePartVendorsList,
      ),
    vendors: () => request(vendors, { method: "GET" }, parseVendorsList),
    vendor: (id: string) =>
      request(vendorPath(id), { method: "GET" }, parseVendorAnswer),
    addVendor: (scope: VendorScope, body: VendorDraft) =>
      request(
        vendors,
        { method: "POST", body: { ...body, scope } },
        parseVendorAnswer,
      ),
    editVendor: (id: string, body: VendorDraft) =>
      request(vendorPath(id), { method: "PATCH", body }, parseVendorAnswer),
    link: (id: string, body: Terms) =>
      request(
        offers,
        { method: "POST", body: { ...body, vendor_id: id } },
        parseOfferAnswer,
      ),
    editTerms: (id: string, body: Terms) =>
      request(offerPath(id), { method: "PATCH", body }, parseOfferAnswer),
    prefer: (id: string) =>
      request(
        offerPath(id),
        { method: "PATCH", body: { is_preferred: true } },
        parseOfferAnswer,
      ),
  };
}

export type PartVendorApi = ReturnType<typeof partVendorApi>;
