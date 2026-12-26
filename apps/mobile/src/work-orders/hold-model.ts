import { t } from "@hum/i18n/mobile";
import {
  type Action,
  approvalStopsStart,
  checkList,
  type HoldReason,
  holdReasonIconFor,
  holdRule,
  isHoldable,
  isLocked,
  MAX_TIME_ENTRY_MS,
  mayLogTime,
  mayWorkOn,
  openHold,
  type Role,
  type SiteCrew,
  type SitePerson,
  siteClock,
  siteDayTime,
  type TimeSheet,
  unmetChecks,
  type WorkOrder,
  type WorkOrderHold,
  type WorkOrderStatus,
  workOrderStatusLabels,
} from "@hum/session";
import type { IconName } from "../shell/icons.tsx";

// Pure phone view-models for #158 (On hold with reasons and each person's time).

export const PHONE_RESUME_GUARD_MS = 500;
export const PHONE_HOLD_GUARD_MS = 760;
export const PHONE_UNDO_WINDOW_MS = 10_000;

/** A hold reason's icon: the one its Admin picked, else its starter key's, else hold (#356). */
export function phoneHoldReasonIcon(
  reasons: readonly HoldReason[],
  reasonKey: string,
): IconName {
  return holdReasonIconFor(reasons, reasonKey);
}

export function formatPhoneDuration(ms: number): string {
  const safe = Math.max(0, Math.floor(ms / 60_000));
  if (safe < 60)
    return t("mobile.work-orders.hold-model.formatPhoneDuration", { safe });
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  return mins === 0
    ? `${hours} h`
    : t("mobile.work-orders.hold-model.formatPhoneDuration.2", { hours, mins });
}

export function mayPhoneHold(
  order: WorkOrder,
  viewer: { id: string; roles: readonly Role[]; guest?: boolean },
  may: (action: Action) => boolean,
  crews: readonly Pick<SiteCrew, "id" | "member_ids">[],
): boolean {
  // Holding is a staff row; a guest logs time and completes (#176).
  if (viewer.guest || !isHoldable(order.status)) return false;
  const rule = holdRule(order.status);
  if (!rule || !may(rule.action)) return false;
  return !rule.assigned || mayWorkOn(order, viewer.id, crews, viewer.roles);
}

export function mayPhoneResume(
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

export function mayPhoneLogTime(
  order: WorkOrder,
  viewer: { id: string; roles: readonly Role[]; guest?: boolean },
  crews: readonly Pick<SiteCrew, "id" | "member_ids">[],
): boolean {
  if (isLocked(order.status)) return false;
  return mayLogTime(order, viewer.id, crews, viewer.roles, viewer.guest);
}

export interface PhoneHoldPanelView {
  holdId: string;
  reasonKey: string;
  reason: string;
  icon: IconName;
  heldByAt: string;
  duration: string;
  note: string | null;
  fromStatus: WorkOrderStatus;
  canResume: boolean;
  resumeConsequence: string;
  unmetSummary: string | null;
  pending: boolean;
}

export function phoneHoldPanelOf(
  order: WorkOrder,
  holds: readonly WorkOrderHold[],
  /** The site's hold reasons, retired ones included, for the reason's icon. */
  reasons: readonly HoldReason[],
  sheet: TimeSheet,
  viewer: { id: string; roles: readonly Role[] },
  may: (action: Action) => boolean,
  crews: readonly Pick<SiteCrew, "id" | "member_ids">[],
  timeZone: string,
  nowIso: string,
): PhoneHoldPanelView | null {
  const hold = openHold(holds);
  if (order.status !== "on_hold" || !hold) return null;
  const holdMs = Math.max(0, Date.parse(nowIso) - Date.parse(hold.started_at));
  const unmet = unmetChecks(order.readiness);
  const target = workOrderStatusLabels[hold.from_status];
  const consequence =
    sheet.people.length === 2
      ? t("mobile.work-orders.hold-model.phoneHoldPanelOf.consequence", {
          target,
        })
      : sheet.people.length === 1
        ? t("mobile.work-orders.hold-model.phoneHoldPanelOf.consequence.2", {
            target,
          })
        : t("mobile.work-orders.hold-model.phoneHoldPanelOf.consequence.3", {
            target,
          });
  return {
    holdId: hold.id,
    reasonKey: hold.reason_key,
    reason: hold.reason,
    icon: phoneHoldReasonIcon(reasons, hold.reason_key),
    heldByAt: t("mobile.work-orders.hold-model.phoneHoldPanelOf.heldByAt", {
      held_by_name: hold.held_by_name,
      siteDayTime: siteDayTime(hold.started_at, timeZone),
    }),
    duration: formatPhoneDuration(holdMs),
    note: hold.note,
    fromStatus: hold.from_status,
    canResume: mayPhoneResume(order, hold, viewer, may, crews),
    resumeConsequence: consequence,
    unmetSummary:
      unmet.length > 0
        ? t("mobile.work-orders.hold-model.phoneHoldPanelOf.unmetSummary", {
            length: unmet.length,
            length2: order.readiness.length,
            checkList: checkList(unmet),
          })
        : null,
    pending: Boolean(hold.pending),
  };
}

export interface PhonePersonTimeRow {
  personId: string;
  name: string;
  isViewer: boolean;
  duration: string;
  running: boolean;
  whileOnHold: boolean;
  stoppedByHoldLine: string | null;
}

export interface PhoneTimeStripView {
  workedText: string;
  heldText: string | null;
  timersStopped: boolean;
  people: PhonePersonTimeRow[];
  myTimer: {
    canLog: boolean;
    running: boolean;
    canStart: boolean;
    canStop: boolean;
    stoppedByHoldLine: string | null;
  };
}

function resolveName(
  personId: string,
  people: readonly Pick<SitePerson, "id" | "name">[],
  viewer: { id: string; name: string },
): string {
  if (personId === viewer.id) return viewer.name;
  return (
    people.find((p) => p.id === personId)?.name ??
    t("mobile.work-orders.hold-model.resolveName")
  );
}

export function phoneTimeStripOf(
  order: WorkOrder,
  holds: readonly WorkOrderHold[],
  sheet: TimeSheet,
  viewer: { id: string; name: string; roles: readonly Role[]; guest?: boolean },
  people: readonly Pick<SitePerson, "id" | "name">[],
  crews: readonly Pick<SiteCrew, "id" | "member_ids">[],
  timeZone: string,
): PhoneTimeStripView {
  const holdsById = new Map(holds.map((h) => [h.id, h]));
  const rows: PhonePersonTimeRow[] = sheet.people.map((p) => {
    const hold = p.stopped ? holdsById.get(p.stopped.hold_id) : null;
    const stoppedByHoldLine =
      p.stopped && hold
        ? t(
            "mobile.work-orders.hold-model.phoneTimeStripOf.rows.stoppedByHoldLine",
            {
              siteClock: siteClock(p.stopped.at, timeZone),
              held_by_name: hold.held_by_name,
              reason: hold.reason,
            },
          )
        : null;
    return {
      personId: p.person_id,
      name: resolveName(p.person_id, people, viewer),
      isViewer: p.person_id === viewer.id,
      duration: formatPhoneDuration(p.total_ms),
      running: p.running !== null,
      whileOnHold: p.intervals.some((i) => i.while_on_hold),
      stoppedByHoldLine,
    };
  });
  rows.sort((a, b) => Number(b.isViewer) - Number(a.isViewer));

  const mine = sheet.people.find((p) => p.person_id === viewer.id);
  const mineRow = rows.find((r) => r.isViewer);
  const canLog = mayPhoneLogTime(order, viewer, crews);
  const running = mine?.running !== null && mine?.running !== undefined;
  const isHeld = order.status === "on_hold";

  return {
    workedText: formatPhoneDuration(sheet.worked_ms),
    heldText: sheet.hold_count > 0 ? formatPhoneDuration(sheet.hold_ms) : null,
    timersStopped: isHeld && rows.length > 0,
    people: rows,
    myTimer: {
      canLog:
        canLog &&
        !(
          (order.approval?.state === "held" ||
            order.approval?.state === "rejected") &&
          approvalStopsStart(order.approval)
        ),
      running,
      canStart:
        canLog && !isHeld && !running && !approvalStopsStart(order.approval),
      canStop: canLog && running,
      stoppedByHoldLine: mineRow?.stoppedByHoldLine ?? null,
    },
  };
}

export function phoneTimersWarning(
  sheet: TimeSheet,
  viewer: { id: string; name: string },
  people: readonly Pick<SitePerson, "id" | "name">[],
  timeZone: string,
  nowIso: string,
): { text: string | null; count: number; includesViewer: boolean } {
  const running = sheet.people.filter((p) => p.running !== null);
  if (running.length === 0)
    return { text: null, count: 0, includesViewer: false };
  const at = siteClock(nowIso, timeZone);
  const includesViewer = running.some((p) => p.person_id === viewer.id);
  const others = running.filter((p) => p.person_id !== viewer.id);
  if (includesViewer && others.length === 0) {
    return {
      text: t("mobile.work-orders.hold-model.phoneTimersWarning.text", { at }),
      count: 1,
      includesViewer: true,
    };
  }
  const firstOther = others[0];
  if (includesViewer && others.length === 1 && firstOther) {
    const otherName = resolveName(firstOther.person_id, people, viewer);
    return {
      text: t("mobile.work-orders.hold-model.phoneTimersWarning.text.2", {
        otherName,
        at,
      }),
      count: 2,
      includesViewer: true,
    };
  }
  if (includesViewer) {
    return {
      text: t("mobile.work-orders.hold-model.phoneTimersWarning.text.3", {
        length: others.length,
        at,
      }),
      count: running.length,
      includesViewer: true,
    };
  }
  if (others.length === 1 && firstOther) {
    const otherName = resolveName(firstOther.person_id, people, viewer);
    return {
      text: t("mobile.work-orders.hold-model.phoneTimersWarning.text.4", {
        otherName,
        at,
      }),
      count: 1,
      includesViewer: false,
    };
  }
  return {
    text: t("mobile.work-orders.hold-model.phoneTimersWarning.text.5", {
      length: others.length,
      at,
    }),
    count: others.length,
    includesViewer: false,
  };
}

export function phoneHoldToastText(
  reason: string,
  stoppedCount: number,
  at: string,
): string {
  if (stoppedCount === 0)
    return t("mobile.work-orders.hold-model.phoneHoldToastText", { reason });
  if (stoppedCount === 1)
    return t("mobile.work-orders.hold-model.phoneHoldToastText.2", {
      reason,
      at,
    });
  return t("mobile.work-orders.hold-model.phoneHoldToastText.3", {
    reason,
    stoppedCount,
    at,
  });
}

export function parsePhoneManualTime(
  hoursText: string,
  minutesText: string,
  nowIso: string,
): { started_at: string; ended_at: string; duration: string } | null {
  const hTrim = hoursText.trim();
  const mTrim = minutesText.trim();
  if (!/^\d*$/.test(hTrim) || !/^\d*$/.test(mTrim)) return null;
  const h = hTrim === "" ? 0 : Number(hTrim);
  const m = mTrim === "" ? 0 : Number(mTrim);
  const totalMs = (h * 60 + m) * 60_000;
  if (totalMs <= 0 || totalMs > MAX_TIME_ENTRY_MS) return null;
  const endedMs = Date.parse(nowIso);
  return {
    started_at: new Date(endedMs - totalMs).toISOString(),
    ended_at: new Date(endedMs).toISOString(),
    duration: formatPhoneDuration(totalMs),
  };
}

export function livePhoneHoldReasons(
  reasons: readonly HoldReason[],
): HoldReason[] {
  return reasons.filter((r) => r.retired_at === null);
}
