import { t } from "@hum/i18n/web";
import {
  formatMinor,
  type PurchaseOrderRecord,
  type PurchaseQuote,
  type PurchaseTerms,
  purchaseBasis,
  purchaseCopy as w,
} from "@hum/session";

export type PurchaseQuantities = {
  ordered: number;
  accepted: number;
  due: number;
  held: number;
  damaged: number;
};

export function purchaseQuantities(order: {
  terms: Pick<PurchaseOrderRecord["terms"], "stock_units">;
  receiving?: PurchaseOrderRecord["receiving"];
}): PurchaseQuantities | null {
  if (!order.receiving) return null;
  const { due, history } = order.receiving;
  const sum = (units: (entry: (typeof history)[number]) => number) =>
    history.reduce((total, entry) => total + units(entry), 0);
  return {
    ordered: order.terms.stock_units,
    accepted: sum((entry) => entry.accepted),
    due,
    held: sum((entry) =>
      entry.supplier_return || entry.amendment?.status === "accepted"
        ? 0
        : entry.held,
    ),
    damaged: sum((entry) => entry.damaged),
  };
}

const FILLED = [
  "approve",
  "create",
  "dispatch",
  "split",
  "receive",
  "edit",
] as const;

export type PurchaseAction = (typeof FILLED)[number] | "reject";

export const filledPurchaseAction = (has: readonly PurchaseAction[]) =>
  FILLED.find((action) => has.includes(action));

export function purchaseDecisionNote({
  status,
  actions,
  siteCurrency,
  currencies,
}: {
  status: PurchaseOrderRecord["status"];
  actions: readonly PurchaseAction[];
  siteCurrency: string;
  /** What Hum decides on: the first request's currency and the order's. One
   * the page can't tell is undefined, and then the limit may not be why. */
  currencies: readonly (string | undefined)[];
}): string | null {
  if (status !== "pending" || actions.includes("approve")) return null;
  if (!actions.includes("reject")) return w.required;
  return currencies.every((currency) => currency === siteCurrency)
    ? w.over
    : null;
}

// The isolated purchasing fixture calculates offers from this site calendar day.
export const fixtureDay = "2026-12-16";

export const purchaseDay = (date: string | null) =>
  date
    ? new Date(`${date}T00:00:00Z`).toLocaleDateString(undefined, {
        dateStyle: "medium",
        timeZone: "UTC",
      })
    : w.unknown;

export const purchaseLead = (count: number | null) =>
  count === null || count < 0
    ? w.unknown
    : t("web.purchases.leadDays", { count });

export const purchasePrice = (value: string | null, currency?: string) =>
  value === null ? w.unknown : currency ? `${value} ${currency}` : `$${value}`;

export function purchaseOrderTotal(
  lines: readonly {
    terms: Pick<PurchaseTerms, "total_minor"> & { currency: string };
  }[],
) {
  const currency = lines[0]?.terms.currency;
  if (!currency || lines.some(({ terms }) => terms.currency !== currency))
    return null;
  const minor = lines.reduce(
    (sum, { terms }) => sum + BigInt(terms.total_minor),
    0n,
  );
  return { total: formatMinor(minor), currency };
}

const unitPriceText = (terms: PurchaseTerms, currency?: string) =>
  (terms.unit_price && !terms.unit_price_exact ? "≈ " : "") +
  purchasePrice(terms.unit_price, currency);

export type PurchaseLine = {
  id: string;
  part: string;
  basis: string;
  notes?: string[];
  units: string;
  unit?: string | null | undefined;
  each: string;
  amount: string;
};

export function purchaseLine({
  id,
  part,
  unit,
  currency,
  terms,
}: {
  id: string;
  part: string;
  unit?: string | null | undefined;
  currency?: string | undefined;
  terms: PurchaseTerms;
}): PurchaseLine {
  return {
    id,
    part,
    unit,
    basis: `${terms.packs == null ? "" : `${w.packs} `}${purchaseBasis(terms)} · ${w.packPrice} ${purchasePrice(terms.pack_price, currency)}`,
    units: String(terms.stock_units),
    each: unitPriceText(terms, currency),
    amount: purchasePrice(terms.total_cost, currency),
  };
}

export function purchaseTermText(quote: PurchaseQuote | PurchaseOrderRecord) {
  const { terms } = quote;
  const currency = "currency" in quote ? quote.currency : undefined;
  return {
    vendor: quote.vendor,
    packs: purchaseBasis(terms),
    units: String(terms.stock_units),
    packPrice: purchasePrice(terms.pack_price, currency),
    unitPrice: unitPriceText(terms, currency),
    expected: purchaseDay(terms.expected_date),
    lead: purchaseLead(
      "lead_days" in quote
        ? quote.lead_days
        : terms.expected_date
          ? (Date.parse(terms.expected_date) - Date.parse(fixtureDay)) /
            86_400_000
          : null,
    ),
    total: purchasePrice(terms.total_cost, currency),
  };
}
