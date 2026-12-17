import { t } from "@hum/i18n/session";
import type { VendorFailure } from "./part-vendor-ui.ts";
import type { PartVendorSummary } from "./vendors.ts";

export const vendorCopy = {
  heading: t("session.part-vendor.heading"),
  name: t("session.part-vendor.name"),
  local: t("session.part-vendor.local"),
  shared: t("session.part-vendor.shared"),
  preferred: t("session.part-vendor.preferred"),
  lastPrice: t("session.part-vendor.lastPrice"),
  lead: t("session.part-vendor.lead"),
  expected: t("session.part-vendor.expected"),
  noPrice: t("session.part-vendor.noPrice"),
  unknown: t("session.part-vendor.unknown"),
  pack: t("session.part-vendor.pack"),
  wholePack: t("session.part-vendor.wholePack"),
  individualUnits: t("session.part-vendor.individualUnits"),
  loading: t("session.part-vendor.loading"),
  retry: t("session.part-vendor.retry"),
  readFailed: t("session.part-vendor.readFailed"),
  accessLost: t("session.part-vendor.accessLost"),
  empty: t("session.part-vendor.empty"),
  cached: t("session.part-vendor.cached"),
  offlineUnavailable: t("session.part-vendor.offlineUnavailable"),
  onlineOnly: t("session.part-vendor.onlineOnly"),
  choose: t("session.part-vendor.choose"),
  noneEligible: t("session.part-vendor.noneEligible"),
  search: t("session.part-vendor.search"),
  clear: t("session.part-vendor.clear"),
  noMatches: t("session.part-vendor.noMatches"),
  addLocal: t("session.part-vendor.addLocal"),
  addShared: t("session.part-vendor.addShared"),
  editVendor: t("session.part-vendor.editVendor"),
  editTerms: t("session.part-vendor.editTerms"),
  prefer: t("session.part-vendor.prefer"),
  vendorName: t("session.part-vendor.vendorName"),
  contactName: t("session.part-vendor.contactName"),
  contactEmail: t("session.part-vendor.contactEmail"),
  contactPhone: t("session.part-vendor.contactPhone"),
  website: t("session.part-vendor.website"),
  notes: t("session.part-vendor.notes"),
  link: t("session.part-vendor.link"),
  save: t("session.part-vendor.save"),
  cancel: t("session.part-vendor.cancel"),
  saving: t("session.part-vendor.saving"),
  packLabel: t("session.part-vendor.packLabel"),
  packSize: t("session.part-vendor.packSize"),
  vendorNumber: t("session.part-vendor.vendorNumber"),
  leadDays: t("session.part-vendor.leadDays"),
  invalidName: t("session.part-vendor.invalidName"),
  invalidSize: t("session.part-vendor.invalidSize"),
  invalidPrice: t("session.part-vendor.invalidPrice"),
  invalidLead: t("session.part-vendor.invalidLead"),
  refused: t("session.part-vendor.refused"),
  duplicate: t("session.part-vendor.duplicate"),
  linked: t("session.part-vendor.linked"),
  saveFailed: t("session.part-vendor.saveFailed"),
  openFailed: t("session.part-vendor.openFailed"),
  perUnit: (unit: string) => t("session.part-vendor.perUnit", { unit }),
  approximate: (price: string) =>
    t("session.part-vendor.approximate", { price }),
  packContents: (label: string, count: number, unit: string) =>
    t("session.part-vendor.packContents", { label, count, unit }),
  packPrice: (price: string, contents: string) =>
    t("session.part-vendor.packPrice", { price, contents }),
  unitPrice: (price: string, unit: string) =>
    t("session.part-vendor.unitPrice", { price, unit }),
  days: (count: number) => t("session.part-vendor.days", { count }),
  priceCurrency: (currency: string) =>
    t("session.part-vendor.priceCurrency", { currency }),
};

export function vendorMoney(amount: string, currency: string) {
  const [whole, fraction = "00"] = amount.split(".");
  return new Intl.NumberFormat("en", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
    .formatToParts(BigInt(whole ?? "0"))
    .map((part) => (part.type === "fraction" ? fraction : part.value))
    .join("");
}

export function vendorUnitPrice(
  amount: string | null,
  exact: boolean,
  currency: string,
  unit: string,
) {
  if (amount === null) return vendorCopy.noPrice;
  const price = vendorMoney(amount, currency);
  return vendorCopy.unitPrice(
    exact ? price : vendorCopy.approximate(price),
    unit,
  );
}

export function vendorOfferCopy(offer: PartVendorSummary, unit: string) {
  const contents = vendorCopy.packContents(
    offer.pack_unit ?? vendorCopy.pack,
    offer.pack_size,
    unit,
  );
  return {
    scope:
      offer.vendor_scope === "local" ? vendorCopy.local : vendorCopy.shared,
    contents,
    pack:
      offer.last_price === null
        ? vendorCopy.noPrice
        : vendorCopy.packPrice(
            vendorMoney(offer.last_price, offer.currency),
            contents,
          ),
    unit: vendorUnitPrice(
      offer.unit_price,
      offer.unit_price_exact,
      offer.currency,
      unit,
    ),
    lead:
      offer.lead_time_days === null
        ? vendorCopy.unknown
        : vendorCopy.days(offer.lead_time_days),
    date:
      offer.expected_arrival_date === null
        ? vendorCopy.unknown
        : new Intl.DateTimeFormat("en-GB", {
            day: "numeric",
            month: "short",
            year: "numeric",
            timeZone: "UTC",
          }).format(new Date(`${offer.expected_arrival_date}T00:00:00Z`)),
  };
}

export function vendorErrorCopy(
  error: VendorFailure,
  fallback = vendorCopy.saveFailed,
) {
  switch (error.error) {
    case "role_refused":
      return vendorCopy.refused;
    case "duplicate_name":
      return vendorCopy.duplicate;
    case "already_linked":
      return vendorCopy.linked;
    case "unreachable":
      return vendorCopy.onlineOnly;
    default:
      return fallback;
  }
}
