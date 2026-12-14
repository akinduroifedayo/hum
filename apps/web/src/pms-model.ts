import {
  addDays,
  PM_DEFAULT_SHARE,
  type PmCycleOutcome,
  type PmDueView,
  type PmListAsset,
  type PmOutcome,
  type PmRow,
  type PmView,
  pmDueView,
  pmView,
} from "@hum/session";
import type { BadgeColor } from "@/badge.tsx";
import type { PmDetail } from "./pms-api.ts";
import type { IconId } from "./shell-model.ts";

export type PmScreen =
  | { kind: "list" }
  | { kind: "page"; id: string }
  | { kind: "setup"; id: string | null }
  | { kind: "versions"; id: string }
  | {
      kind: "version";
      id: string;
      number: number;
      /** Opened from a work order's PM version: Back returns to it. */
      from?: { workOrderId: string; code: string };
    };

const dayFormat = (withYear: boolean) =>
  new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    ...(withYear && { year: "numeric" }),
    timeZone: "UTC",
  });

const at = (iso: string) => new Date(`${iso}T00:00:00Z`);

/**
 * A site day as `14 Dec`. The year shows when asked for, or when the day
 * falls in another year than `today`.
 */
export function pmDayText(iso: string, today?: string, withYear = false) {
  const year =
    withYear || (today !== undefined && iso.slice(0, 4) !== today.slice(0, 4));
  return dayFormat(year).format(at(iso));
}

/** Two site days as one range: `11–17 Dec`, `28 Nov–4 Dec`. */
export function pmRangeText(from: string, through: string, withYear = false) {
  const sameYear = from.slice(0, 4) === through.slice(0, 4);
  if (sameYear && from.slice(0, 7) === through.slice(0, 7)) {
    const end = dayFormat(withYear).format(at(through));
    return `${Number(from.slice(8, 10))}–${end}`;
  }
  const start = dayFormat(withYear && !sameYear).format(at(from));
  return `${start}–${dayFormat(withYear).format(at(through))}`;
}

/** The scheduler's week band: the week that starts on `start`. */
export function pmWeekRange(start: string) {
  return pmRangeText(start, addDays(start, 6));
}

interface PmChip {
  color: BadgeColor;
  icon: IconId;
}

/** Complete State Matrix treatments, one text label each. */
export const outcomeChips: Record<PmCycleOutcome, PmChip> = {
  on_time: { color: "clear", icon: "check-circle" },
  early: { color: "focus", icon: "timer" },
  late: { color: "amber", icon: "timer" },
  overdue: { color: "redline", icon: "alert" },
  skipped: { color: "neutral", icon: "ban" },
  paused: { color: "neutral", icon: "pause-bars" },
  switched_off: { color: "neutral", icon: "lock" },
};

export type PmStateKind =
  | "next_due"
  | "awaiting_completion"
  | "not_scheduled"
  | "paused"
  | "switched_off"
  | "ended";

export function pmStateKind(
  view: PmView<PmRow>,
  due: PmDueView | null = null,
): PmStateKind {
  if (view.state === "ended") return "ended";
  if (view.state === "paused") return "paused";
  if (view.state === "switched_off") return "switched_off";
  if (due?.next === "points") return "next_due";
  if (due?.next === "after_completion") return "awaiting_completion";
  if (due) return "not_scheduled";
  if (view.next.kind === "date") return "next_due";
  if (view.next.kind === "after_completion") return "awaiting_completion";
  return "not_scheduled";
}

export const stateChips: Record<PmStateKind, PmChip> = {
  next_due: { color: "outline", icon: "calendar" },
  awaiting_completion: { color: "outline", icon: "timer" },
  not_scheduled: { color: "outline", icon: "clock" },
  paused: { color: "neutral", icon: "pause-bars" },
  switched_off: { color: "neutral", icon: "lock" },
  ended: { color: "neutral", icon: "archive" },
};

/** The asset a PM row groups under, from the names the REST row carries. */
export function pmListAsset(pm: PmRow): PmListAsset {
  return {
    id: pm.asset_id,
    name: pm.asset_name ?? "",
    code: pm.asset_code ?? null,
    location: pm.location_name ?? null,
  };
}

function siteShareOf(pm: PmRow) {
  return pm.tolerance_share === null
    ? (pm.effective_tolerance_share ?? PM_DEFAULT_SHARE)
    : PM_DEFAULT_SHARE;
}

/** A list row's view. The list carries no open order, only its due point. */
export function pmRowView(pm: PmRow): PmView<PmRow> {
  return pmView(pm, {
    assetState: pm.asset_state ?? "in_service",
    siteShare: siteShareOf(pm),
    open: null,
    last: pm.last_outcome ?? null,
  });
}

/** `open` keeps a dated order only; the page reads a meter order from `detail.open`. */
export function pmDetailView(detail: PmDetail): PmView<PmRow> {
  const open = detail.open;
  return pmView(detail.pm, {
    assetState: detail.pm.asset_state ?? "in_service",
    siteShare: siteShareOf(detail.pm),
    open: open?.due_on ? { ...open, due_on: open.due_on } : null,
    last: detail.outcomes[0] ?? null,
  });
}

/** What a cycle history row says happened, before it is put in words. */
export type PmHappened =
  | { kind: "completed"; on: string; order: string | null }
  | { kind: "skipped"; reason: string | null; order: string | null }
  | { kind: "overdue" }
  | { kind: "paused"; reason: string | null; order: string | null }
  | { kind: "switched_off" };

export function pmHappened(outcome: PmOutcome): PmHappened {
  const order = outcome.work_order_code;
  switch (outcome.outcome) {
    case "on_time":
    case "early":
    case "late":
      return { kind: "completed", on: outcome.ended_on, order };
    case "skipped":
      return { kind: "skipped", reason: outcome.reason, order };
    case "paused":
      return { kind: "paused", reason: outcome.reason, order };
    case "overdue":
      return { kind: "overdue" };
    case "switched_off":
      return { kind: "switched_off" };
  }
}

export type PmFailure =
  | "signed_out"
  | "access"
  | "changed"
  | "cycle_changed"
  | "asset_retired"
  | "field"
  | "offline"
  | "failed";

export function pmFailure(error: { error: string; field?: string }): PmFailure {
  switch (error.error) {
    case "signed_out":
    case "session_ended":
    case "access_ended":
      return "signed_out";
    case "role_refused":
    case "not_found":
      return "access";
    case "pm_changed":
      return "changed";
    case "pm_cycle_changed":
      return "cycle_changed";
    case "pm_asset_retired":
      return "asset_retired";
    case "bad_request":
      return error.field ? "field" : "failed";
    case "no_connection":
      return "offline";
    default:
      return "failed";
  }
}

/** A meter or combined PM's due points; null keeps a time-only PM as on main. */
export function pmDueOf(pm: PmRow, now: Date, today: string) {
  return pm.meter_id ? pmDueView(pm, now.toISOString(), today) : null;
}

export function pmLateFloating(view: PmView<PmRow>) {
  return view.pm.mode === "floating" && view.last?.outcome === "late";
}
