import { t } from "@hum/i18n/session";
import { amount, isObject, isUuid, object, str, strOrNull } from "./parse.ts";
import { MAX_PURCHASE_UNITS } from "./purchasing.ts";

/**
 * A rule's `Suggest a purchase request` (Automation rule 3). It names what to
 * ask for and nothing else: a Storekeeper picks the vendor and the bin in the
 * request form, submits it, and a Manager decides it as any other request.
 */
export interface SuggestPurchaseAction {
  kind: "suggest_purchase";
  part: string;
  /** Whole stock units. */
  quantity: number;
}

const isUnits = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isSafeInteger(value) &&
  value > 0 &&
  value <= MAX_PURCHASE_UNITS;

export function readSuggestPurchase(
  raw: Record<string, unknown>,
): SuggestPurchaseAction | null {
  const { part, quantity } = raw;
  return isUuid(part) && isUnits(quantity)
    ? { kind: "suggest_purchase", part: part.toLowerCase(), quantity }
    : null;
}

/** What a rule's run suggested, as its `did` keeps it. */
export interface SuggestedPurchase {
  part_id: string;
  units: number;
}

/** The suggestion in a run's `did`, or null when the run made none. */
export function suggestedPurchase(did: unknown): SuggestedPurchase | null {
  for (const one of Array.isArray(did) ? did : []) {
    if (!isObject(one) || one.kind !== "suggest_purchase") continue;
    const { part_id, units } = one;
    if (isUuid(part_id) && isUnits(units)) return { part_id, units };
  }
  return null;
}

/** The rule behind a suggestion and who wrote it, as they were named then. */
export interface SuggestedBy {
  rule: string;
  author: string;
}

/** One suggestion, for a Storekeeper to open in the request form. */
export interface PurchaseSuggestion extends SuggestedPurchase {
  /** The rule's run. The request sent from it carries this as its `operation_id`. */
  id: string;
  site_id: string;
  suggested_by: SuggestedBy;
  /** The request already submitted from it. */
  request_id: string | null;
}

export const purchaseSuggestionPath = (site: string, id: string) =>
  `/api/sites/${encodeURIComponent(site)}/purchase-suggestions/${encodeURIComponent(id)}`;

export function parseSuggestedBy(value: unknown): SuggestedBy {
  const by = object(value, "suggested_by");
  return {
    rule: str(by.rule, "suggested_by.rule"),
    author: str(by.author, "suggested_by.author"),
  };
}

export function parsePurchaseSuggestion(body: unknown): PurchaseSuggestion {
  const raw = object(
    object(body, "purchase_suggestion").suggestion,
    "suggestion",
  );
  return {
    id: str(raw.id, "suggestion.id"),
    site_id: str(raw.site_id, "suggestion.site_id"),
    part_id: str(raw.part_id, "suggestion.part_id"),
    units: amount(raw.units, "suggestion.units"),
    suggested_by: parseSuggestedBy(raw.suggested_by),
    request_id: strOrNull(raw.request_id, "suggestion.request_id"),
  };
}

/** `Suggested by rule “Seal kits”, by Priya Nair`. */
export const suggestedByWords = ({ rule, author }: SuggestedBy): string =>
  t("session.purchase-suggestions.suggestedBy", { rule, author });
