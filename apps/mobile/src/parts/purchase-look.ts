import { t } from "@hum/i18n/mobile";
import {
  type AllocatedOrderRecord,
  dayWithYear,
  formatMinor,
  type PurchaseOrderRecord,
  type PurchaseQuote,
  type PurchaseRequestRecord,
  purchaseBasis,
  vendorCopy,
  vendorMoney,
  purchaseCopy as w,
} from "@hum/session";
import type { Tone } from "../shell/sync.ts";

/** A purchase's date as people read it, or that there is none. */
export function purchaseDay(day: string | null): string {
  return day ? dayWithYear(day) : w.unknown;
}

/** The one filled button is the first of these a person has, as on web. */
const filledOrder = [
  "approve",
  "create",
  "dispatch",
  "split",
  "receive",
  "edit",
] as const;

export type PurchaseAction = (typeof filledOrder)[number] | "reject";

export function filledPurchaseAction(
  has: readonly PurchaseAction[],
): PurchaseAction | null {
  return filledOrder.find((action) => has.includes(action)) ?? null;
}

/** What moves a purchase on, in the order its buttons stand. */
export const purchaseDecisions = [
  "approve",
  "reject",
  "create",
  "dispatch",
] as const;

/** Whether this person can decide the record now. The server says so. */
export function waitsForYou(record: {
  available_actions?: readonly string[] | undefined;
}): boolean {
  return (record.available_actions ?? []).some(
    (action) => action === "approve" || action === "reject",
  );
}

/**
 * Why a pending purchase can't be approved here. Only a manager may decide,
 * and one who may reject but not approve is over their limit. A limit is in
 * the site's currency, so another currency gets no reason: none is known.
 */
export function purchaseDecisionNote({
  status,
  actions,
  sameCurrency,
}: {
  status: string;
  actions: readonly string[];
  sameCurrency: boolean;
}): string | null {
  if (status !== "pending" || actions.includes("approve")) return null;
  if (!actions.includes("reject")) return w.required;
  return sameCurrency ? w.over : null;
}

/** The total of an order's lines, only when they share one currency. */
export function purchaseOrderTotal(
  lines: readonly {
    terms: Pick<
      AllocatedOrderRecord["lines"][number]["terms"],
      "currency" | "total_minor"
    >;
  }[],
): { total: string; currency: string } | null {
  const currency = lines[0]?.terms.currency;
  if (!currency || lines.some(({ terms }) => terms.currency !== currency))
    return null;
  const minor = lines.reduce(
    (sum, { terms }) => sum + BigInt(terms.total_minor),
    0n,
  );
  return { total: formatMinor(minor), currency };
}

/** A purchase's state: it waits, it was turned down, or it is settled. */
export function purchaseTone(status: string): Tone {
  if (status === "pending") return "amber";
  return status === "rejected" ? "redline" : "clear";
}

/** A line of a delivery before anything is written in it. */
export const nothingEntered = { packs: "", looseUnits: "", damagedUnits: "" };

/** Every unit was received, or its balance closed, before this delivery was. */
export function nothingDue(
  receiving: { enabled: boolean; due: number } | undefined,
): boolean {
  return receiving !== undefined && !receiving.enabled && receiving.due === 0;
}

/** What a change that went wrong says: refused, or not known to be saved. */
export function changeProblem(kind: "refused" | "unreachable"): string {
  return kind === "refused"
    ? t("mobile.purchases.changeRefused")
    : t("mobile.purchases.changeUnknown");
}

/**
 * What went wrong with a draft: a read, a refusal, or a save nobody knows the
 * end of. A new request can be sent again as it is (`unanswered`), since its id
 * finds what was saved. A change to an order can't (`unknown`), so the order is
 * read first.
 */
export type DraftProblem =
  | "load"
  | "refused"
  | "notSaved"
  | "unanswered"
  | "unknown";

export function draftProblem(problem: DraftProblem): string {
  switch (problem) {
    case "load":
      return t("mobile.purchases.optionsFailed");
    case "refused":
      return t("mobile.purchases.draftRefused");
    case "notSaved":
      return t("mobile.purchases.notSaved");
    case "unanswered":
      return t("mobile.purchases.requestUnknown");
    case "unknown":
      return changeProblem("unreachable");
  }
}

export type PurchaseTermsShown =
  | PurchaseQuote
  | Pick<PurchaseOrderRecord, "terms" | "currency" | "vendor" | "lead_days">;

type PurchaseFactRow = {
  id:
    | "vendor"
    | "basis"
    | "units"
    | "packPrice"
    | "unitPrice"
    | "lead"
    | "expected"
    | "total"
    | "projected"
    | "excess";
  label: string;
  value: string;
  warning?: boolean;
};

/** The terms of a purchase as facts, each with its label. */
export function purchaseFacts(quote: PurchaseTermsShown): PurchaseFactRow[] {
  const q = quote.terms;
  const amount = (price: string) =>
    "currency" in quote ? vendorMoney(price, quote.currency) : `$${price}`;
  return [
    { id: "vendor", label: w.vendor, value: quote.vendor },
    {
      id: "basis",
      label: q.packs == null ? w.basis : w.packs,
      value: purchaseBasis(q),
    },
    { id: "units", label: w.stockUnits, value: String(q.stock_units) },
    { id: "packPrice", label: w.packPrice, value: amount(q.pack_price) },
    {
      id: "unitPrice",
      label: w.unitPrice,
      value:
        q.unit_price === null
          ? w.unknown
          : `${q.unit_price_exact ? "" : "≈ "}${amount(q.unit_price)}`,
    },
    {
      id: "lead",
      label: vendorCopy.lead,
      value:
        "lead_days" in quote && quote.lead_days !== null
          ? vendorCopy.days(quote.lead_days)
          : vendorCopy.unknown,
    },
    {
      id: "expected",
      label: w.expected,
      value: purchaseDay(q.expected_date),
    },
    ...("projected" in quote
      ? ([
          {
            id: "projected",
            label: w.projected,
            value: `${quote.projected} · ${w.projectionBreakdown(quote.projected - q.stock_units, q.stock_units)}`,
          },
          {
            id: "excess",
            label: w.excess,
            value: String(quote.excess),
            warning: quote.excess > 0,
          },
        ] as const)
      : []),
    { id: "total", label: w.total, value: amount(q.total_cost) },
  ];
}

/** The parts of a request or an order that its page heads with. */
export function purchaseHead(record: PurchaseRequestRecord) {
  const version = record.order ?? record;
  return {
    title: record.order ? record.vendor_name : record.part_name,
    code: version.code,
    status: version.status,
    version: version.version,
  };
}
