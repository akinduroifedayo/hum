import {
  containsRecordText,
  PM_COUNTED_OUTCOMES,
  type PmComplianceAnswer,
  type PmComplianceAsset,
  type PmComplianceCrew,
  type PmComplianceNumber,
  type PmComplianceState,
  type PmComplianceTotals,
  type PmCycleOutcome,
  type PmRecoveryStatus,
} from "@hum/session";
import type { IconId, Layout } from "./shell-model.ts";

/** The report's one range (DESIGN.md › PM compliance › Range). */
export type PmComplianceRange =
  | { kind: "days"; days: 7 | 30 | 90 }
  | { kind: "dates"; from: string; to: string };

export const PM_COMPLIANCE_START: PmComplianceRange = {
  kind: "days",
  days: 30,
};
export const PM_COMPLIANCE_MENU = [7, 30, 90] as const;

/** Every outcome's mark, all in neutral ink (DESIGN.md › PM compliance). */
export const pmComplianceOutcomeIcons: Record<PmCycleOutcome, IconId> = {
  on_time: "check-circle",
  early: "timer",
  late: "clock",
  overdue: "warning",
  skipped: "ban",
  paused: "pause",
  switched_off: "power",
};

export const pmRecoveryIcons: Record<PmRecoveryStatus | "unknown", IconId> = {
  late: "clock",
  at_risk: "timer",
  upcoming: "calendar",
  unknown: "info",
};

/** Whose numbers: the whole site, one crew (null is `No crew`) or one asset. */
export type PmComplianceGroup =
  | { kind: "site" }
  | { kind: "crew"; crew: PmComplianceCrew | null }
  | { kind: "asset"; asset: PmComplianceAsset };

/** The number a person opened, and whose it is. */
export interface PmComplianceScope {
  number: PmComplianceNumber;
  group: PmComplianceGroup;
  period?: { from: string; to: string };
}

export function pmComplianceQuery(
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

export function pmComplianceRangeKey(range: PmComplianceRange): string {
  return range.kind === "days" ? `d${range.days}` : `${range.from}/${range.to}`;
}

export function pmComplianceScopeKey(scope: PmComplianceScope): string {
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

/**
 * How the whole-site number looks. Amber and the lift only below target and
 * only with fresh numbers; green only on target.
 */
export function pmComplianceLook(state: PmComplianceState, fresh: boolean) {
  return {
    lifted: state === "below_target" && fresh,
    showMore: state === "below_target" && fresh,
    tone:
      state === "below_target"
        ? ("amber" as const)
        : state === "on_target"
          ? ("clear" as const)
          : null,
  };
}

/** Where the switched-off PMs are listed, so `Switched off` can point there. */
export function pmComplianceOffPlace(
  layout: Layout,
  listed: boolean,
): "right" | "below" | null {
  if (!listed) return null;
  return layout === "wide" ? "right" : "below";
}

/** A number opens its cycles only above zero. */
export function pmComplianceOpens(count: number): boolean {
  return count > 0;
}

/** A group's PM compliance opens its due cycles whenever any fell due, 0% included. */
export function pmComplianceRateOpens(totals: { due: number }): boolean {
  return totals.due > 0;
}

/** Under 768px a crew or asset row opens its counted list when it has any cycle. */
export function pmComplianceGroupOpens(totals: {
  due: number;
  left_out: number;
}): boolean {
  return totals.due + totals.left_out > 0;
}

export const PM_COMPLIANCE_LEFT_OUT = ["paused", "switched_off"] as const;

export interface PmComplianceListRow {
  outcome: PmCycleOutcome;
  count: number;
  /** Counted rows only; left-out rows have no share. */
  share: number | null;
  opens: boolean;
}

/** The counted list's two bands, for the whole site or one group. */
export function pmComplianceListRows(totals: PmComplianceTotals): {
  counted: PmComplianceListRow[];
  leftOut: PmComplianceListRow[];
} {
  const row = (
    outcome: PmCycleOutcome,
    share: number | null,
  ): PmComplianceListRow => ({
    outcome,
    count: totals.counts[outcome],
    share,
    opens: pmComplianceOpens(totals.counts[outcome]),
  });
  return {
    counted: PM_COUNTED_OUTCOMES.map((o) => row(o, totals.shares[o])),
    leftOut: PM_COMPLIANCE_LEFT_OUT.map((o) => row(o, null)),
  };
}

/** The numbers of the site, a crew (null is `No crew`) or an asset. */
export function pmComplianceGroupTotals(
  value: Pick<PmComplianceAnswer, "site" | "crews" | "assets">,
  group: PmComplianceGroup,
): PmComplianceTotals | null {
  if (group.kind === "site") return value.site;
  if (group.kind === "crew") {
    const id = group.crew?.id ?? null;
    return value.crews.find((r) => (r.crew?.id ?? null) === id) ?? null;
  }
  return value.assets.find((r) => r.asset.id === group.asset.id) ?? null;
}

/**
 * The sheet behind a number. Under 768px a group row opens its counted list
 * first (`list`), and a row there opens its cycles one step further.
 */
export interface PmComplianceSheetState {
  list: PmComplianceGroup | null;
  cycles: { scope: PmComplianceScope; count: number } | null;
}

export type PmComplianceSheetAction =
  | { kind: "cycles"; scope: PmComplianceScope; count: number }
  | { kind: "list"; group: PmComplianceGroup }
  | { kind: "back" }
  | { kind: "close" };

export function pmComplianceSheetNext(
  state: PmComplianceSheetState | null,
  action: PmComplianceSheetAction,
): PmComplianceSheetState | null {
  switch (action.kind) {
    case "cycles":
      return {
        list: state?.list ?? null,
        cycles: { scope: action.scope, count: action.count },
      };
    case "list":
      return { list: action.group, cycles: null };
    case "back":
      return state?.list ? { list: state.list, cycles: null } : null;
    case "close":
      return null;
  }
}

/**
 * Whether the shown numbers are fresh, and which failure sits above them.
 * Offline numbers are not fresh and show the offline line instead; a failed
 * refresh of the same range keeps its numbers, not fresh, under Load failed.
 */
export function pmComplianceShown({
  online,
  rangeFailed,
  refreshFailed,
}: {
  online: boolean;
  rangeFailed: boolean;
  refreshFailed: boolean;
}): { fresh: boolean; failure: "range" | "refresh" | null } {
  if (!online) return { fresh: false, failure: null };
  if (rangeFailed) return { fresh: true, failure: "range" };
  if (refreshFailed) return { fresh: false, failure: "refresh" };
  return { fresh: true, failure: null };
}

/** Hum refused the report itself: this person can't read PMs here any more. */
export function pmComplianceRefused(error: string | null): boolean {
  return error === "role_refused" || error === "not_found";
}

export const PM_COMPLIANCE_ASSETS_SHOWN = 8;

export function pmComplianceAssetMatches(
  asset: PmComplianceAsset,
  query: string,
) {
  return (
    containsRecordText(asset.name, query) ||
    containsRecordText(asset.code ?? "", query)
  );
}

/** The first rows of `By asset`, or all of them; the API's order stays. */
export function pmComplianceAssetRows<T>(
  rows: readonly T[],
  all: boolean,
): T[] {
  return all ? [...rows] : rows.slice(0, PM_COMPLIANCE_ASSETS_SHOWN);
}

export type PmComplianceDatesProblem = "missing" | "after_today" | "after_to";

/** `Choose dates`: a first and a last day, in order, neither after today. */
export function pmComplianceDatesProblem(
  from: string,
  to: string,
  today: string,
): PmComplianceDatesProblem | null {
  if (from === "" || to === "") return "missing";
  if (from > today || to > today) return "after_today";
  return from > to ? "after_to" : null;
}
