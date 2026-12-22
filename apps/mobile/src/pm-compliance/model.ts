import type {
  PmComplianceAsset,
  PmComplianceCrew,
  PmComplianceNumber,
  PmComplianceState,
  PmCycleOutcome,
  PmRecoveryStatus,
} from "@hum/session";
import type { IconName } from "../shell/icons";

export type PmComplianceRange =
  | { kind: "days"; days: 7 | 30 | 90 }
  | { kind: "dates"; from: string; to: string };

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

export type PmComplianceGroup =
  | { kind: "site" }
  | { kind: "crew"; crew: PmComplianceCrew | null }
  | { kind: "asset"; asset: PmComplianceAsset };

export interface PmComplianceScope {
  number: PmComplianceNumber;
  group: PmComplianceGroup;
  period?: { from: string; to: string };
}

export function rangeQuery(
  range: PmComplianceRange,
  scope?: PmComplianceScope,
): string {
  const q = new URLSearchParams();
  if (scope?.period) {
    q.set("from", scope.period.from);
    q.set("to", scope.period.to);
  } else if (range.kind === "days") q.set("days", String(range.days));
  else {
    q.set("from", range.from);
    q.set("to", range.to);
  }
  if (scope && scope.number !== "due") q.set("outcome", scope.number);
  if (scope?.group.kind === "crew")
    q.set("crew", scope.group.crew?.id ?? "none");
  if (scope?.group.kind === "asset") q.set("asset", scope.group.asset.id);
  return q.toString();
}

export function rangeKey(range: PmComplianceRange): string {
  return range.kind === "days" ? `d${range.days}` : `${range.from}/${range.to}`;
}

export function scopeKey(scope: PmComplianceScope): string {
  const g = scope.group;
  const who =
    g.kind === "site"
      ? "site"
      : g.kind === "crew"
        ? `crew:${g.crew?.id ?? "none"}`
        : `asset:${g.asset.id}`;
  const key = `${who}/${scope.number}`;
  return scope.period ? `${key}/${scope.period.from}/${scope.period.to}` : key;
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
  | { kind: "list"; group: Exclude<PmComplianceGroup, { kind: "site" }> }
  | { kind: "cycles"; scope: PmComplianceScope }
  | { kind: "recovery" };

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
