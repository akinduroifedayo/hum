import { t } from "@hum/i18n/web";
import {
  type Action,
  checkList,
  type HoldReason,
  type HoldReasonIcon,
  holdReasonIconFor,
  holdRule,
  isHoldable,
  isLocked,
  type LateTime,
  MAX_TIME_ENTRY_MS,
  mayLogTime,
  mayWorkOn,
  openHold,
  type Role,
  type SiteCrew,
  type SitePerson,
  siteClock,
  siteDayTime,
  type TimeEntryInput,
  timeSheet,
  unmetChecks,
  type WorkOrder,
  type WorkOrderDetail,
  type WorkOrderHold,
  type WorkOrderStatus,
} from "@hum/session";
import { holdCopy as words } from "./work-order-hold-copy.ts";
import type { WorkOrdersFailure } from "./work-orders-api.ts";

// Pure view models for #158 (On hold with reasons and each person's time).

/**
 * Plain operational duration (`0 min`, `32 min`, `3 h 32 min`, `19 h 0 min` -> `19 h`).
 * Tabular Geist Mono figures in UI; never animated.
 */
export function formatDuration(ms: number): string {
  const safe = Math.max(0, Math.floor(ms / 60_000));
  if (safe < 60) return t("web.work-order-hold-model.formatDuration", { safe });
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  return mins === 0
    ? `${hours} h`
    : t("web.work-order-hold-model.formatDuration.2", { hours, mins });
}

/** Whether the viewer may put this work order on hold (#158 product call 1). */
export function mayHoldOrder(
  order: WorkOrder,
  viewer: { id: string; roles: readonly Role[] },
  may: (action: Action) => boolean,
  crews: readonly Pick<SiteCrew, "id" | "member_ids">[],
): boolean {
  if (!isHoldable(order.status)) return false;
  const rule = holdRule(order.status);
  if (!rule || !may(rule.action)) return false;
  return !rule.assigned || mayWorkOn(order, viewer.id, crews, viewer.roles);
}

/** Whether the viewer may resume this held work order back to its recorded prior status. */
export function mayResumeOrder(
  order: WorkOrder,
  hold: WorkOrderHold | null,
  viewer: { id: string; roles: readonly Role[] },
  may: (action: Action) => boolean,
  crews: readonly Pick<SiteCrew, "id" | "member_ids">[],
): boolean {
  if (order.status !== "on_hold" || !hold) return false;
  const rule = holdRule(hold.from_status);
  if (!rule || !may(rule.action)) return false;
  return !rule.assigned || mayWorkOn(order, viewer.id, crews, viewer.roles);
}

/** Whether the viewer may log their own time on this work order. */
export function mayLogTimeOnOrder(
  order: WorkOrder,
  viewer: { id: string; roles: readonly Role[] },
  crews: readonly Pick<SiteCrew, "id" | "member_ids">[],
): boolean {
  if (isLocked(order.status)) return false;
  return mayLogTime(order, viewer.id, crews, viewer.roles);
}

export interface HoldPanelView {
  holdId: string;
  reasonKey: string;
  reason: string;
  icon: HoldReasonIcon;
  heldByAt: string;
  duration: string;
  note: string | null;
  fromStatus: WorkOrderStatus;
  canResume: boolean;
  resumeConsequence: string;
  unmetSummary: string | null;
}

export function holdPanelOf(
  detail: WorkOrderDetail,
  /** The site's hold reasons, retired ones included, for the reason's icon. */
  reasons: readonly HoldReason[],
  viewer: { id: string; roles: readonly Role[] },
  may: (action: Action) => boolean,
  crews: readonly Pick<SiteCrew, "id" | "member_ids">[],
  timeZone: string,
  nowIso: string,
): HoldPanelView | null {
  const order = detail.work_order;
  const hold = openHold(detail.holds);
  if (order.status !== "on_hold" || !hold) return null;
  const holdMs = Math.max(0, Date.parse(nowIso) - Date.parse(hold.started_at));
  const sheet = timeSheet(detail.time, detail.holds, nowIso);
  const unmet = unmetChecks(order.readiness);
  const unmetSummary =
    unmet.length > 0
      ? t("web.work-order-hold-model.holdPanelOf.unmetSummary", {
          length: unmet.length,
          length2: order.readiness.length,
          checkList: checkList(unmet),
        })
      : null;
  return {
    holdId: hold.id,
    reasonKey: hold.reason_key,
    reason: hold.reason,
    icon: holdReasonIconFor(reasons, hold.reason_key),
    heldByAt: words.heldByAt(
      hold.held_by_name,
      siteDayTime(hold.started_at, timeZone),
    ),
    duration: formatDuration(holdMs),
    note: hold.note,
    fromStatus: hold.from_status,
    canResume: mayResumeOrder(order, hold, viewer, may, crews),
    resumeConsequence: words.resumeConsequence(
      hold.from_status,
      sheet.people.length,
    ),
    unmetSummary,
  };
}

export interface PersonTimeRow {
  personId: string;
  name: string;
  isViewer: boolean;
  duration: string;
  running: boolean;
  whileOnHold: boolean;
  stoppedByHoldLine: string | null;
}

export interface LateTimeRow {
  reviewId: string;
  name: string;
  detail: string;
  statusText: string;
}

export interface TimeStripView {
  workedText: string;
  heldText: string | null;
  holdCount: number;
  timersStopped: boolean;
  people: PersonTimeRow[];
  myTimer: {
    canLog: boolean;
    running: boolean;
    canStart: boolean;
    canStop: boolean;
    /** The time since the viewer started their running timer. */
    runningFor: string | null;
    stoppedByHoldLine: string | null;
  };
  lateEntries: LateTimeRow[];
}

function personName(
  personId: string,
  people: readonly Pick<SitePerson, "id" | "name">[],
  viewer: { id: string; name: string },
): string {
  if (personId === viewer.id) return viewer.name;
  return (
    people.find((p) => p.id === personId)?.name ??
    t("web.work-order-hold-model.personName")
  );
}

function lateDetail(entry: LateTime, timeZone: string): string {
  if (entry.kind === "manual" && entry.started_at && entry.ended_at) {
    return t("web.work-order-hold-model.lateDetail", {
      formatDuration: formatDuration(
        Date.parse(entry.ended_at) - Date.parse(entry.started_at),
      ),
    });
  }
  if (entry.kind === "start" && entry.started_at) {
    return t("web.work-order-hold-model.lateDetail.2", {
      siteDayTime: siteDayTime(entry.started_at, timeZone),
    });
  }
  if (entry.kind === "stop" && entry.ended_at) {
    return t("web.work-order-hold-model.lateDetail.3", {
      siteDayTime: siteDayTime(entry.ended_at, timeZone),
    });
  }
  return t("web.work-order-hold-model.lateDetail.4");
}

export function timeStripOf(
  detail: WorkOrderDetail,
  viewer: { id: string; name: string; roles: readonly Role[] },
  people: readonly Pick<SitePerson, "id" | "name">[],
  crews: readonly Pick<SiteCrew, "id" | "member_ids">[],
  timeZone: string,
  nowIso: string,
): TimeStripView {
  const order = detail.work_order;
  const sheet = timeSheet(detail.time, detail.holds, nowIso);
  const holdsById = new Map(detail.holds.map((h) => [h.id, h]));
  const rows: PersonTimeRow[] = sheet.people.map((p) => {
    const stoppedHold = p.stopped ? holdsById.get(p.stopped.hold_id) : null;
    const stoppedByHoldLine =
      p.stopped && stoppedHold
        ? words.stoppedByHold(
            siteClock(p.stopped.at, timeZone),
            stoppedHold.held_by_name,
            stoppedHold.reason,
          )
        : null;
    return {
      personId: p.person_id,
      name: personName(p.person_id, people, viewer),
      isViewer: p.person_id === viewer.id,
      duration: formatDuration(p.total_ms),
      running: p.running !== null,
      whileOnHold: p.intervals.some((i) => i.while_on_hold),
      stoppedByHoldLine,
    };
  });
  // Viewer row first when present, then others in order.
  rows.sort((a, b) => Number(b.isViewer) - Number(a.isViewer));

  const mine = sheet.people.find((p) => p.person_id === viewer.id);
  const mineRow = rows.find((r) => r.isViewer);
  const canLog = mayLogTimeOnOrder(order, viewer, crews);
  const startedAt = mine?.running ?? null;
  const running = startedAt !== null;
  const isHeld = order.status === "on_hold";

  return {
    workedText: formatDuration(sheet.worked_ms),
    heldText: sheet.hold_count > 0 ? formatDuration(sheet.hold_ms) : null,
    holdCount: sheet.hold_count,
    timersStopped: isHeld && rows.length > 0,
    people: rows,
    myTimer: {
      canLog,
      running,
      canStart: canLog && !isHeld && !running,
      canStop: canLog && running,
      runningFor: startedAt
        ? formatDuration(Date.parse(nowIso) - Date.parse(startedAt))
        : null,
      stoppedByHoldLine: mineRow?.stoppedByHoldLine ?? null,
    },
    lateEntries: detail.late_time.map((l) => ({
      reviewId: l.review_id,
      name: personName(l.person_id, people, viewer),
      detail: lateDetail(l, timeZone),
      statusText: words.lateTimeStatus(l.status, l.resolution),
    })),
  };
}

/**
 * Consequence line in Put on hold dialog naming every running timer that will
 * stop (Compass #158 product call).
 */
export function stoppedTimersWarning(
  detail: WorkOrderDetail,
  viewer: { id: string; name: string },
  people: readonly Pick<SitePerson, "id" | "name">[],
  timeZone: string,
  nowIso: string,
): { text: string | null; count: number; includesViewer: boolean } {
  const sheet = timeSheet(detail.time, detail.holds, nowIso);
  const running = sheet.people.filter((p) => p.running !== null);
  if (running.length === 0)
    return { text: null, count: 0, includesViewer: false };
  const at = siteClock(nowIso, timeZone);
  const includesViewer = running.some((p) => p.person_id === viewer.id);
  const others = running.filter((p) => p.person_id !== viewer.id);
  if (includesViewer && others.length === 0) {
    return {
      text: words.stopsYourTimer(at),
      count: 1,
      includesViewer: true,
    };
  }
  const firstOther = others[0];
  if (includesViewer && others.length === 1 && firstOther) {
    const otherName = personName(firstOther.person_id, people, viewer);
    return {
      text: words.stopsYourAndOther(otherName, at),
      count: 2,
      includesViewer: true,
    };
  }
  if (includesViewer && others.length > 1) {
    return {
      text: words.stopsYourAndMany(others.length, at),
      count: running.length,
      includesViewer: true,
    };
  }
  if (others.length === 1 && firstOther) {
    const otherName = personName(firstOther.person_id, people, viewer);
    return {
      text: words.stopsOtherTimer(otherName, at),
      count: 1,
      includesViewer: false,
    };
  }
  return {
    text: words.stopsManyTimers(others.length, at),
    count: others.length,
    includesViewer: false,
  };
}

/** Parses hours + minutes form inputs into a valid manual time range ending at `nowIso`. */
export function parseManualTimeInput(
  hoursText: string,
  minutesText: string,
  nowIso: string,
  category: string,
): {
  entry: Extract<TimeEntryInput, { kind: "manual" }>;
  duration: string;
} | null {
  const hTrim = hoursText.trim();
  const mTrim = minutesText.trim();
  if (!/^\d*$/.test(hTrim) || !/^\d*$/.test(mTrim)) return null;
  const h = hTrim === "" ? 0 : Number(hTrim);
  const m = mTrim === "" ? 0 : Number(mTrim);
  const totalMs = (h * 60 + m) * 60_000;
  if (totalMs <= 0 || totalMs > MAX_TIME_ENTRY_MS) return null;
  const endedMs = Date.parse(nowIso);
  return {
    entry: {
      kind: "manual",
      started_at: new Date(endedMs - totalMs).toISOString(),
      ended_at: new Date(endedMs).toISOString(),
      category,
    },
    duration: formatDuration(totalMs),
  };
}

export function holdFailureMessage(failure: WorkOrdersFailure): string {
  switch (failure.error) {
    case "no_connection":
      return words.offlineHoldNote;
    case "work_order_status_changed":
      return words.statusChangedError;
    case "work_order_locked":
      return words.lockedError;
    case "role_refused":
      return words.roleRefusedError;
    case "work_order_hold_reason_invalid":
      return words.reasonNotOfferedError;
    case "work_order_timer_running":
      return words.timerAlreadyRunning;
    case "work_order_time_category_invalid":
      return words.timeCategoryUnavailable;
    case "work_order_timer_not_running":
      return words.timerNotRunning;
    case "invalid":
      if (failure.field === "note") return words.noteTooLong;
      return words.genericError;
    default:
      return words.genericError;
  }
}

/** Active reasons offered for new holds (preserving site order). */
export function offeredHoldReasons(
  reasons: readonly HoldReason[],
): HoldReason[] {
  return reasons.filter((r) => r.retired_at === null);
}

/** Emil review double-tap guard durations (ms). */
export const RESUME_GUARD_MS = 500;
export const HOLD_GUARD_MS = 760;
