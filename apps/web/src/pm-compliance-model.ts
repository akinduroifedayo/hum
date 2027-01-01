import {
  containsRecordText,
  PM_COUNTED_OUTCOMES,
  type PmComplianceGroup,
  type PmCompliancePeriod,
  type PmComplianceRange,
  type PmComplianceScope,
  type PmComplianceState,
  type PmComplianceTotals,
  type PmCycleOutcome,
  type PmRecoveryStatus,
  pmComplianceScopeKey,
  pmCoverageExceptionRole,
  type Session,
} from "@hum/session";
import type { IconId, Layout } from "./shell-model.ts";

export {
  type PmComplianceGroup,
  type PmComplianceRange,
  type PmComplianceScope,
  pmComplianceGroupTotals,
  pmComplianceQuery,
  pmComplianceScopeKey,
} from "@hum/session";

/** Whether a person may document an exception, over the roles the server counts. */
export const mayExceptPm = (
  { rolesAt, companyRole }: Pick<Session, "rolesAt" | "companyRole">,
  siteCode: string,
): boolean =>
  pmCoverageExceptionRole([
    ...(rolesAt[siteCode] ?? []),
    ...(companyRole ? [companyRole] : []),
  ]) !== null;

export const PM_COMPLIANCE_MENU = [7, 30, 90] as const;

/** Every outcome's mark, all in neutral ink (DESIGN.md › PM compliance). */
export const pmComplianceOutcomeIcons: Record<PmCycleOutcome, IconId> = {
  on_time: "check-circle",
  early: "timer",
  late: "clock",
  overdue: "warning",
  skipped: "close",
  paused: "pause",
  switched_off: "power",
};

export const pmRecoveryIcons: Record<PmRecoveryStatus | "unknown", IconId> = {
  late: "clock",
  at_risk: "timer",
  upcoming: "calendar",
  unknown: "info",
};

export function pmComplianceRangeKey(range: PmComplianceRange): string {
  return range.kind === "days" ? `d${range.days}` : `${range.from}/${range.to}`;
}

/**
 * How the whole-site number looks: amber below target, green on target. How
 * many more were needed shows only with fresh numbers.
 */
export function pmComplianceLook(state: PmComplianceState, fresh: boolean) {
  return {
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

/**
 * The sheet behind a number. Under 768px a group row opens its counted list
 * first (`list`), and a row there opens its cycles one step further.
 */
export interface PmComplianceSheetState {
  list: PmComplianceGroup | null;
  cycles: { scope: PmComplianceScope; count: number } | null;
  /** Just one cycle, by its key on the page. */
  one?: string;
}

export type PmComplianceSheetAction =
  | { kind: "cycles"; scope: PmComplianceScope; count: number }
  | { kind: "list"; group: PmComplianceGroup }
  | { kind: "one"; one: string; number: PmCycleOutcome }
  | { kind: "back" }
  | { kind: "again"; sheet: PmComplianceSheetState }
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
    case "one":
      return {
        list: null,
        one: action.one,
        cycles: {
          scope: { number: action.number, group: { kind: "site" } },
          count: 1,
        },
      };
    case "back":
      return state?.list ? { list: state.list, cycles: null } : null;
    case "again":
      return action.sheet;
    case "close":
      return null;
  }
}

/** What a group's row opens under 768px: its counted list. */
export const pmComplianceListKey = (group: PmComplianceGroup): string =>
  `list/${pmComplianceScopeKey({ number: "due", group })}`;

/** What a period's figures open: every cycle due in it. */
export const pmCompliancePeriodKey = (period: PmCompliancePeriod): string =>
  pmComplianceScopeKey({ number: "due", group: { kind: "site" }, period });

/** The key of the control that opened this sheet, its `data-opens`. */
export const pmComplianceSheetKey = ({
  list,
  cycles,
  one,
}: PmComplianceSheetState): string =>
  one !== undefined
    ? one
    : list
      ? pmComplianceListKey(list)
      : cycles
        ? pmComplianceScopeKey(cycles.scope)
        : "";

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
  record: { name: string; code: string | null },
  query: string,
) {
  return (
    containsRecordText(record.name, query) ||
    containsRecordText(record.code ?? "", query)
  );
}

export function pmComplianceBreakdownRows<T>(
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
