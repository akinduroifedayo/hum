import {
  addDays,
  PM_DEFAULT_SHARE,
  type PmAnyOpenOrder,
  type PmCycleOutcome,
  type PmListAsset,
  type PmOutcome,
  type PmRow,
  type PmScheduleRow,
  type PmShownState,
  type PmView,
  pmDay,
  pmDueView,
  pmHasTime,
  pmView,
  type RouteDetail,
  type RouteRow,
  routeView,
} from "@hum/session";
import type { BadgeColor } from "@/badge.tsx";
import { isRouteDetail, type PmAnswer, type PmDetail } from "./pms-api.ts";
import type { IconId } from "./shell-model.ts";

export type PmContentRow = "checklist" | "instructions" | "parts";

export type PmScreen =
  | { kind: "list" }
  | { kind: "stale" }
  | {
      kind: "page";
      id: string;
      /** Opened from the PM compliance report: Back returns to it. */
      from?: "pm-compliance";
    }
  | { kind: "setup"; id: string | null; asset?: string; section?: PmContentRow }
  /** A route's own page is `page`: its PM id alone opens it (#522). */
  | { kind: "new_route" }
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

export const stateChips: Record<PmShownState, PmChip> = {
  on: { color: "clear", icon: "check-circle" },
  paused: { color: "neutral", icon: "pause-bars" },
  switched_off: { color: "neutral", icon: "lock" },
  ended: { color: "neutral", icon: "archive" },
};

/** The view of whatever an opened PM answered: an asset's, or a route's (#522). */
export function pmAnswerView(answer: PmAnswer): PmView<PmScheduleRow> {
  return isRouteDetail(answer) ? routeDetailView(answer) : pmDetailView(answer);
}

export function routeRowView(route: RouteRow): PmView<RouteRow> {
  return routeView(route, siteShareOf(route));
}

export function routeDetailView(detail: RouteDetail): PmView<RouteRow> {
  return routeView(detail.pm, siteShareOf(detail.pm), detail.open);
}

/** The asset a PM row groups under, from the names the REST row carries. */
export function pmListAsset(pm: PmRow): PmListAsset {
  return {
    id: pm.asset_id,
    name: pm.asset_name ?? "",
    code: pm.asset_code ?? null,
    location: pm.location_name ?? null,
  };
}

export function siteShareOf(pm: PmScheduleRow) {
  return pm.tolerance_share === null
    ? (pm.effective_tolerance_share ?? PM_DEFAULT_SHARE)
    : PM_DEFAULT_SHARE;
}

/** A list row's view. */
export function pmRowView(pm: PmRow): PmView<PmRow> {
  return pmView(pm, {
    assetState: pm.asset_state ?? "in_service",
    siteShare: siteShareOf(pm),
    open: pm.open_work_order ?? null,
    last: pm.last_outcome ?? null,
  });
}

export function pmDetailView(detail: PmDetail): PmView<PmRow> {
  return pmView(detail.pm, {
    assetState: detail.pm.asset_state ?? "in_service",
    siteShare: siteShareOf(detail.pm),
    open: detail.open,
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

/**
 * A cycle whose order is still open when its window closes is late from then
 * on, fixed or floating (PM compliance). The window is the one its order was
 * raised with, by day and by the last confirmed reading. A combined PM counts
 * only the trigger further through its interval, and a tie goes to time (PM
 * rules 3 and 7).
 */
export function pmOrderLate(
  open: PmAnyOpenOrder,
  every: Pick<PmRow, "interval_days" | "meter_interval">,
  { today, reading }: { today: string; reading?: number | null | undefined },
): boolean {
  const day = open.on_time_through !== null && today > open.on_time_through;
  if (!("reading_through" in open)) return day;
  const { due_on: dueOn, due_reading: due, reading_through: through } = open;
  if (due === null || through === null || reading == null) return day;
  const meter = reading > through;
  const { interval_days: days, meter_interval: readings } = every;
  if (dueOn === null || !days || !readings) return day || meter;
  const used = (at: number, dueAt: number, interval: number) =>
    (at - (dueAt - interval)) / interval;
  return used(reading, due, readings) > used(pmDay(today), pmDay(dueOn), days)
    ? meter
    : day;
}

export function pmLateFloating(view: PmView<PmScheduleRow>) {
  return (
    view.pm.mode === "floating" &&
    view.last?.outcome === "late" &&
    pmHasTime(view.pm)
  );
}
