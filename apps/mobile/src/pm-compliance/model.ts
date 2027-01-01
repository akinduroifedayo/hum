import {
  openingPmComplianceView,
  type PmComplianceFilters,
  type PmComplianceRange,
  type PmComplianceScope,
  type PmComplianceState,
  type PmComplianceSubset,
  type PmCycleOutcome,
  type PmRecoveryStatus,
  pmComplianceFiltersQuery,
} from "@hum/session";
import type { IconName } from "../shell/icons";
import type { PmMore } from "./page-model.ts";

export {
  type PmComplianceGroup,
  type PmComplianceRange,
  type PmComplianceScope,
  pmComplianceQuery as rangeQuery,
  pmComplianceScopeKey as scopeKey,
} from "@hum/session";

export const PM_COMPLIANCE_START: PmComplianceRange = {
  kind: "days",
  days: 30,
};
export const PM_COMPLIANCE_MENU = [7, 30, 90] as const;

export const outcomeIcons: Record<PmCycleOutcome, IconName> = {
  on_time: "check",
  early: "timer",
  late: "clock",
  overdue: "warning",
  skipped: "ban",
  paused: "pause",
  switched_off: "power",
};

export const recoveryIcons: Record<PmRecoveryStatus | "unknown", IconName> = {
  late: "clock",
  at_risk: "timer",
  upcoming: "calendar",
  unknown: "info",
};

export function rangeKey(range: PmComplianceRange): string {
  if (range.kind === "days") return `d${range.days}`;
  const { from, to, compare } = range;
  return compare
    ? `${from}/${to}/${compare.from}/${compare.to}`
    : `${from}/${to}`;
}

/** The whole site keeps its range's own key, so a pin and Reports share a copy. */
export function summaryKey(
  range: PmComplianceRange,
  filters?: PmComplianceFilters,
): string {
  const part = filters ? pmComplianceFiltersQuery(filters) : "";
  return part ? `${rangeKey(range)}?${part}` : rangeKey(range);
}

export const wholeSiteFilters = openingPmComplianceView.filters;

export const partOfSite = (filters: PmComplianceFilters): boolean =>
  pmComplianceFiltersQuery(filters) !== "";

/** The filters a number was counted with. A row's own group names its field once. */
export function cyclesFilters(
  { group }: PmComplianceScope,
  filters: PmComplianceFilters = wholeSiteFilters,
): PmComplianceFilters {
  return group.kind === "site" ? filters : { ...filters, [group.kind]: null };
}

export function opens(count: number): boolean {
  return count > 0;
}

export const PHONE_ASSETS_SHOWN = 4;

export function assetRows<T>(rows: readonly T[], all: boolean): T[] {
  return all ? [...rows] : rows.slice(0, PHONE_ASSETS_SHOWN);
}

export type DatesProblem = "missing" | "after_today" | "after_to";

export function datesProblem(
  from: string,
  to: string,
  today: string,
): DatesProblem | null {
  if (from === "" || to === "") return "missing";
  if (from > today || to > today) return "after_today";
  return from > to ? "after_to" : null;
}

export function calendarDay(date: Date): string {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, "0"))
    .join("-");
}

export type LoadStatus = "idle" | "loading" | "ok" | "failed" | "gone";

export function look(state: PmComplianceState, fresh: boolean) {
  const below = state === "below_target";
  return {
    lifted: below && fresh,
    showMore: below && fresh,
    tone: below
      ? ("amber" as const)
      : state === "on_target"
        ? ("clear" as const)
        : null,
  };
}

export interface RangePick {
  shown: PmComplianceRange;
  asked: PmComplianceRange | null;
  failed: PmComplianceRange | null;
}

export const startPick: RangePick = {
  shown: PM_COMPLIANCE_START,
  asked: null,
  failed: null,
};

export const pickFrom = (range?: PmComplianceRange): RangePick =>
  range ? { ...startPick, shown: range } : startPick;

export function pickRange(
  pick: RangePick,
  range: PmComplianceRange,
): RangePick {
  if (rangeKey(range) === rangeKey(pick.shown))
    return { ...pick, asked: null, failed: null };
  return { ...pick, asked: range, failed: null };
}

export function rangeAnswered(
  pick: RangePick,
  range: PmComplianceRange,
  ok: boolean,
): RangePick {
  if (!pick.asked || rangeKey(pick.asked) !== rangeKey(range)) return pick;
  return ok
    ? { shown: range, asked: null, failed: null }
    : { shown: pick.shown, asked: null, failed: range };
}

export type CompliancePage =
  | { kind: "recovery" }
  | { kind: "more"; more: PmMore }
  /** One machine's cycles in words, from its row in the due work. */
  | {
      kind: "marks";
      machine: string;
      code: string | null;
      cycles: readonly string[];
    }
  | { kind: "list"; group: PmComplianceSubset }
  | { kind: "cycles"; scope: PmComplianceScope };

export function openPage(
  trail: readonly CompliancePage[],
  page: CompliancePage,
): CompliancePage[] {
  return [...trail, page];
}

export function closePage(
  trail: readonly CompliancePage[],
  at: number,
): CompliancePage[] {
  return trail.slice(0, at);
}

export function pageBelow(
  trail: readonly CompliancePage[],
  at: number,
): CompliancePage | null {
  return at > 0 ? (trail[at - 1] ?? null) : null;
}
