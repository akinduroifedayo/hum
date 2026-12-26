import { t } from "@hum/i18n/web";
import {
  type EvidenceCost,
  estimatedCostText,
  type SimilarFix,
  type WorkOrder,
} from "@hum/session";
import { formatDuration } from "./work-order-hold-model.ts";

/** One earlier work order. Only an approver's list says what it cost (#1492). */
export type SimilarRecord = Omit<SimilarFix, "worked_ms"> & {
  worked_ms: number | null;
  cost?: EvidenceCost;
};

/** What the open work order is on: a typed asset by its type's name, else the asset or place alone. */
export type SimilarScope =
  | { kind: "type"; name: string }
  | { kind: "asset" }
  | { kind: "location" };

export function similarScopeOf(
  order: Pick<WorkOrder, "asset_id">,
  typeName: string | undefined,
): SimilarScope {
  if (order.asset_id === null) return { kind: "location" };
  return typeName
    ? { kind: "type", name: inSentence(typeName) }
    : { kind: "asset" };
}

/** `Conveyor` as `conveyor`; an abbreviation such as `AHU` stays as it is. */
function inSentence(name: string): string {
  return /^\p{Lu}(?!\p{Lu})/u.test(name)
    ? name.charAt(0).toLocaleLowerCase() + name.slice(1)
    : name;
}

function whereOf(fix: SimilarRecord, scope: SimilarScope): string {
  if (fix.other_asset)
    return t("web.similarFixes.sameType", {
      asset: fix.other_asset.code ?? fix.other_asset.name,
    });
  if (scope.kind === "type")
    return t("web.similarFixes.thisType", { type: scope.name });
  return scope.kind === "asset"
    ? t("web.similarFixes.thisAsset")
    : t("web.similarFixes.thisLocation");
}

/**
 * What it cost, as far as the words are true: `in all` only with nothing left
 * out, and `in parts` only when nothing but parts is in it. Null when nothing
 * has a price, which isn't the same as costing 0.
 */
export function similarCostText(cost: EvidenceCost): string | null {
  if (cost.total === null) return null;
  const amount = estimatedCostText(cost.currency, Number(cost.total));
  const onlyParts =
    cost.parts !== null && cost.services === null && cost.other === null;
  if (cost.excludes_labour) {
    const said = onlyParts
      ? t("web.similarFixes.costParts", { amount })
      : t("web.similarFixes.costNoLabour", { amount });
    return cost.unpriced.length > 0
      ? t("web.similarFixes.costMissing", { cost: said })
      : said;
  }
  return cost.unpriced.length > 0
    ? t("web.similarFixes.costMissing", { cost: amount })
    : t("web.similarFixes.costAll", { amount });
}

/** The labels of one fix, leaving out what nobody recorded. */
export function similarFixRows(
  fix: SimilarRecord,
  scope: SimilarScope,
): { label: string; value: string }[] {
  const parts = fix.parts
    .map((part) => t("web.similarFixes.part", { ...part }))
    .join(", ");
  const time = fix.worked_ms ? formatDuration(fix.worked_ms) : null;
  const cost = fix.cost ? similarCostText(fix.cost) : null;
  return [
    { label: t("web.similarFixes.cause"), value: fix.cause },
    { label: t("web.similarFixes.remedy"), value: fix.remedy },
    { label: t("web.similarFixes.parts"), value: parts },
    {
      label: t("web.similarFixes.time"),
      value:
        time && cost ? t("web.similarFixes.timeCost", { time, cost }) : time,
    },
    { label: t("web.cost.title"), value: time ? null : cost },
    { label: t("web.similarFixes.where"), value: whereOf(fix, scope) },
  ].filter((row): row is { label: string; value: string } => !!row.value);
}

export const closedWithoutNotes = (fix: SimilarRecord): boolean =>
  !fix.cause && !fix.remedy && fix.parts.length === 0;

export function noSimilarFixes(scope: SimilarScope): string {
  return scope.kind === "type"
    ? t("web.similarFixes.noneOfType", { type: scope.name })
    : t("web.similarFixes.noneHere");
}

/** `12 Aug 2026`, at the site. */
export const completedDay = (fix: SimilarRecord, timeZone: string): string =>
  new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone,
  }).format(new Date(fix.completed_at));
