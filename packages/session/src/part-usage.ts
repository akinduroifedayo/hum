import { t } from "@hum/i18n/session";
import { isObject, SessionViewError, str } from "./parse.ts";
import { addDays, isDay } from "./schedule.ts";
import { siteDayBoundary } from "./sites.ts";

export const partMovementKinds = [
  "issue",
  "return",
  "opening",
  "receipt",
  "count",
  "count_reversal",
  "transfer_in",
  "transfer_out",
] as const;

export type PartMovementKind = (typeof partMovementKinds)[number];
export type PartUsageMode = "all" | "usage";

export function partUsagePeriod(from: string, through: string, zone: string) {
  if (!isDay(from) || !isDay(through) || through < from) return null;
  const nextDay = addDays(through, 1);
  if (!isDay(nextDay)) return null;
  const start = siteDayBoundary(from, zone);
  const end = siteDayBoundary(nextDay, zone);
  return start < end ? { from: start, until: end } : null;
}

export interface PartUsageQuery {
  storeroom: string;
  from: string;
  until: string;
  mode: PartUsageMode;
}

export function partUsagePath(
  site: string,
  part: string,
  scope: PartUsageQuery,
  cursor?: string,
) {
  const query = new URLSearchParams({
    storeroom_id: scope.storeroom,
    from: scope.from,
    until: scope.until,
    mode: scope.mode,
  });
  if (cursor) query.set("cursor", cursor);
  return `/api/sites/${encodeURIComponent(site)}/parts/${encodeURIComponent(part)}/usage?${query}`;
}

function decimal(value: unknown) {
  if (typeof value !== "string" || !/^-?\d+(?:\.\d+)?$/.test(value))
    throw new SessionViewError("part usage quantity or cost");
  return value;
}

function instant(value: unknown) {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value)))
    throw new SessionViewError("part usage time");
  return value;
}

function optional(value: unknown, path: string) {
  return value === null ? null : str(value, path);
}

function readOriginalIssue(value: unknown) {
  if (value === null) return null;
  if (!isObject(value)) throw new SessionViewError("original part issue");
  return {
    id: str(value.id, "original_issue.id"),
    madeAt: instant(value.made_at),
    quantity: decimal(value.quantity),
    amount: value.amount === null ? null : decimal(value.amount),
    currency: optional(value.currency, "original_issue.currency"),
  };
}

function readMovement(value: unknown) {
  if (!isObject(value)) throw new SessionViewError("part movement");
  const kind = partMovementKinds.find((entry) => entry === value.kind);
  if (!kind || (value.pending !== null && typeof value.pending !== "boolean"))
    throw new SessionViewError("part movement kind or state");
  return {
    id: str(value.id, "movement.id"),
    kind,
    place: str(value.storeroom_name, "storeroom"),
    binId: str(value.bin_id, "movement.bin_id"),
    bin: str(value.bin_name, "bin"),
    madeAt: instant(value.made_at),
    postedAt: instant(value.created_at),
    quantity: decimal(value.quantity),
    amount: value.amount === null ? null : decimal(value.amount),
    currency: optional(value.currency, "movement.currency"),
    originalIssue: readOriginalIssue(value.original_issue),
    workOrderId: optional(value.work_order_id, "movement.work_order_id"),
    workOrderCode: optional(value.work_order_code, "movement.work_order_code"),
    assetId: optional(value.asset_id, "asset"),
    assetName: optional(value.asset_name, "movement.asset_name"),
    sourceRef: optional(value.source_ref, "movement.source_ref"),
    countedInId: optional(value.counted_in_id, "movement.counted_in_id"),
    pending: value.pending === true,
  };
}

export function parsePartUsage(value: unknown) {
  if (
    !isObject(value) ||
    !isObject(value.usage) ||
    !Array.isArray(value.movements)
  )
    throw new SessionViewError("part usage");
  return {
    movements: value.movements.map(readMovement),
    usage: {
      issued: decimal(value.usage.issued),
      returned: decimal(value.usage.returned),
      netUsed: decimal(value.usage.net_used),
    },
    nextCursor: optional(value.next_cursor, "usage.next_cursor"),
  };
}

export type PartUsagePage = ReturnType<typeof parsePartUsage>;
export type PartUsageMovement = PartUsagePage["movements"][number];

export function partMovementCostLabel(row: PartUsageMovement) {
  if (row.kind === "count" || row.kind === "count_reversal")
    return t("session.partUsage.costVariance");
  if (row.kind === "return" && row.workOrderCode)
    return t("session.partUsage.credit");
  return t("session.partUsage.postedCost");
}

export function stockTargetSuggestionPath(
  site: string,
  part: string,
  room: string,
) {
  return `/api/sites/${encodeURIComponent(site)}/parts/${encodeURIComponent(part)}/stock-target-suggestion?${new URLSearchParams({ storeroom_id: room })}`;
}

export function parseStockTargetSuggestion(value: unknown) {
  if (!isObject(value)) throw new SessionViewError("stock target suggestion");
  const integer = (field: unknown) => {
    if (typeof field !== "number" || !Number.isInteger(field) || field < 0)
      throw new SessionViewError("stock target evidence quantity");
    return field;
  };
  const nullableInteger = (field: unknown) =>
    field === null ? null : integer(field);
  const from = str(value.from_day, "suggestion.from_day");
  const through = str(value.through_day, "suggestion.through_day");
  if (!isDay(from) || !isDay(through))
    throw new SessionViewError("stock target evidence dates");
  const start = instant(value.from);
  const end = instant(value.until);
  const placement = optional(value.placement_day, "suggestion.placement_day");
  const issueDays = integer(value.issue_days);
  const activeBlocks = integer(value.active_blocks);
  const netUsed = decimal(value.net_used);
  const leadDays = nullableInteger(value.lead_days);
  const minimum = nullableInteger(value.minimum);
  const maximum = nullableInteger(value.maximum);
  return {
    from,
    through,
    start,
    end,
    placement,
    issueDays,
    activeBlocks,
    netUsed,
    leadDays,
    observedAt: instant(value.observed_at),
    targets: minimum === null || maximum === null ? null : { minimum, maximum },
  };
}

export type StockTargetSuggestion = ReturnType<
  typeof parseStockTargetSuggestion
>;
export type StockTargetDraft = NonNullable<StockTargetSuggestion["targets"]>;
export type SuggestedUsageScope = Pick<
  StockTargetSuggestion,
  "from" | "through" | "start" | "end"
> & { room: string };

export const stockSuggestionWords = {
  title: () => t("session.partUsage.suggested"),
  loading: () => t("session.partUsage.suggestionLoading"),
  unavailable: () => t("session.partUsage.suggestionUnavailable"),
  evidence: (s: StockTargetSuggestion, unit: string) =>
    t("session.partUsage.suggestionEvidence", {
      from: s.from,
      through: s.through,
      net: s.netUsed,
      unit,
      days: s.issueDays,
      blocks: s.activeBlocks,
    }),
  leadTime: (days: number) => t("session.partUsage.leadTime", { days }),
  reasons: (s: StockTargetSuggestion) => [
    ...(!s.placement || s.placement > s.from
      ? [t("session.partUsage.placementInsufficient")]
      : []),
    ...(s.issueDays < 3 || s.activeBlocks < 2
      ? [t("session.partUsage.issuesInsufficient")]
      : []),
    ...(Number(s.netUsed) <= 0
      ? [t("session.partUsage.usageInsufficient")]
      : []),
    ...(s.leadDays === null ? [t("session.partUsage.leadMissing")] : []),
  ],
  viewUsage: () => t("session.partUsage.viewUsage"),
  review: () => t("session.partUsage.reviewTargets"),
  minimum: () => t("session.partUsage.suggestedMinimum"),
  maximum: () => t("session.partUsage.suggestedMaximum"),
};

export function sameStockTargetProposal(
  a: StockTargetSuggestion,
  b: StockTargetSuggestion,
) {
  const { observedAt: _a, ...previous } = a;
  const { observedAt: _b, ...current } = b;
  return JSON.stringify(previous) === JSON.stringify(current);
}
