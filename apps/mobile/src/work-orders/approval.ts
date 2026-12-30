import { t } from "@hum/i18n/mobile";
import { t as sessionText } from "@hum/i18n/session";
import {
  type ApprovalWaitsFor,
  approvalStopsStart,
  askedAgainText,
  dayLabel,
  editableWorkOrderFields,
  labourPlanFields,
  permitBlocksStart,
  roleName,
  siteClock,
  siteDayTime,
  siteToday,
  unmetChecks,
} from "@hum/session";
import type { RowState } from "./list.ts";
import type { WorkOrderNode } from "./store.ts";

/** What a planner's edit changes, and rejected work is corrected by. */
const correctionFields: ReadonlySet<string> = new Set([
  ...editableWorkOrderFields,
  ...labourPlanFields,
  "asset_id",
  "location_id",
  "estimated_cost",
]);

/** Whether a change corrects the work itself, not its plan or priority. */
export const correctsWork = (fields: readonly string[]): boolean =>
  fields.some((field) => correctionFields.has(field));

// A work order's approval in words (DESIGN.md, *Work order approvals
// (#1460)*). `workOrdersOf` has already set `started_before` for a start this
// phone knows of.

type Approved = Pick<WorkOrderNode, "status" | "approval">;

/** Where and when the words are read. Offline they say what the phone last knew. */
export interface ApprovalMoment {
  timeZone: string;
  now: Date;
  offline: boolean;
}

/** Beside the status: amber while nobody can start the work, else quiet. */
export function approvalStateOf(order: Approved): RowState | null {
  const { approval } = order;
  if (!approval) return null;
  if (approval.state === "approved")
    return {
      icon: "status-approved",
      label: t("mobile.approvals.approvedResult"),
      tone: "quiet",
    };
  if (approval.state === "rejected")
    return {
      icon: "approval-rejected",
      label: t("mobile.approvals.rejectedResult"),
      tone: approval.started_before ? "quiet" : "amber",
    };
  if (approval.state === "held")
    return {
      icon: "approval",
      label: t("mobile.work-orders.approval.held"),
      tone: "amber",
    };
  return {
    icon: "approval",
    label: approval.started_before
      ? t("mobile.work-orders.approval.startedBefore")
      : sessionText("session.work-order-approval.waiting"),
    tone: approvalStopsStart(approval) ? "amber" : "quiet",
  };
}

/** A row's third line, where its state is the status and the approval is quiet. */
export function quietApprovalOf(
  order: Approved & Pick<WorkOrderNode, "readiness">,
): RowState | null {
  const state = approvalStateOf(order);
  if (state?.tone !== "quiet") return null;
  const a = order.approval;
  if (a?.state === "approved")
    return !a.started_before &&
      ["approved", "planned", "scheduled"].includes(order.status) &&
      !unmetChecks(order.readiness).length
      ? state
      : null;
  if (a?.state !== "waiting") return null;
  const shows = a.started_before ? order.status === "in_progress" : true;
  return shows ? state : null;
}

/** The approval as a screen reader says it, after the status. */
export function approvalSpoken(order: Approved): string | null {
  const { approval } = order;
  if (!approval) return null;
  if (approval.state !== "waiting")
    return approvalStateOf(order)?.label ?? null;
  if (approval.started_before)
    return t("mobile.work-orders.approval.startedBefore");
  const waits = approval.waits_for;
  if (waits.kind === "nobody") return t("mobile.approvals.nobody");
  return waits.kind === "role"
    ? t("mobile.work-orders.approval.spoken.role", {
        role: roleName(waits.role),
      })
    : t("mobile.work-orders.approval.spoken.person", { name: waits.name });
}

/** `07:50`, with its day once that isn't today at the site. Null with signal. */
function lastKnown(
  order: Pick<WorkOrderNode, "approval_read_at">,
  { timeZone, now, offline }: ApprovalMoment,
): string | null {
  const read = order.approval_read_at;
  if (!offline || !read) return null;
  return siteToday(new Date(read), timeZone) === siteToday(now, timeZone)
    ? siteClock(read, timeZone)
    : siteDayTime(read, timeZone);
}

/** Beside `Waiting for approval` in the header with no signal. */
export function approvalNote(
  order: Pick<WorkOrderNode, "approval_read_at">,
  moment: ApprovalMoment,
): string | undefined {
  const time = lastKnown(order, moment);
  return time ? t("mobile.work-orders.approval.asOf", { time }) : undefined;
}

function stopText(waits: ApprovalWaitsFor, time: string | null) {
  if (waits.kind === "nobody") return t("mobile.approvals.nobody");
  if (waits.kind === "role") {
    const role = roleName(waits.role);
    return time
      ? t("mobile.work-orders.approval.stopAsOf.role", { role, time })
      : t("mobile.work-orders.approval.stop.role", { role });
  }
  const { name } = waits;
  return time
    ? t("mobile.work-orders.approval.stopAsOf.person", { name, time })
    : t("mobile.work-orders.approval.stop.person", { name });
}

type Held = Pick<
  WorkOrderNode,
  "status" | "approval" | "approval_read_at" | "readiness"
>;

/** Why a start is stopped and who it waits for, or null when nothing waits. */
export function approvalStopOf(
  order: Held,
  moment: ApprovalMoment,
): string | null {
  const { approval } = order;
  if (!approvalStopsStart(approval)) return null;
  if (approval.state === "held") return t("mobile.work-orders.approval.held");
  if (approval.state === "rejected")
    return t("mobile.work-orders.approval.rejectedStop", {
      name: approval.decided.by.name,
    });
  if (approval.state !== "waiting") return null;
  const why = stopText(approval.waits_for, lastKnown(order, moment));
  return permitBlocksStart(order.readiness)
    ? `${why} ${t("mobile.work-orders.approval.alsoCheck")}`
    : why;
}

export interface ApprovalCheck {
  label: string;
  reason: string;
  spoken: string;
}

/** The first row in `Before this can start`, while the approval stops it. */
export function approvalCheckOf(
  order: Held,
  moment: ApprovalMoment,
): ApprovalCheck | null {
  const { approval } = order;
  if (!approvalStopsStart(approval)) return null;
  const check = (reason: string) => {
    const label = t("mobile.work-orders.approval.check.label");
    return { label, reason, spoken: `${label}. ${reason}` };
  };
  if (approval.state === "held")
    return check(t("mobile.work-orders.approval.held"));
  if (approval.state === "rejected")
    return check(t("mobile.work-orders.approval.rejectedCheck"));
  if (approval.state !== "waiting") return null;
  const { waits_for: waits, backup } = approval;
  if (waits.kind === "nobody") return check(t("mobile.approvals.nobody"));
  const day = dayLabel(siteToday(new Date(approval.asked_at), moment.timeZone));
  const time = lastKnown(order, moment);
  const since = time
    ? t("mobile.work-orders.approval.check.since", { day, time })
    : day;
  const reason = [
    waits.kind === "role"
      ? t("mobile.work-orders.approval.check.role", {
          role: roleName(waits.role),
          since,
        })
      : t("mobile.work-orders.approval.check.person", {
          name: waits.name,
          since,
        }),
    backup &&
      t("mobile.work-orders.approval.check.backup", { name: backup.name }),
  ]
    .filter(Boolean)
    .join(" ");
  return check(reason);
}

/** The check as the work order shows it, which also says why an edit asked again (Approval rule 9). */
export function recordApprovalCheckOf(
  order: Held,
  moment: ApprovalMoment,
  currency: string,
): (ApprovalCheck & { note: string | null }) | null {
  const check = approvalCheckOf(order, moment);
  if (!check) return null;
  const { approval } = order;
  const again = approval?.state === "waiting" ? approval.asked_again : null;
  if (!again) return { ...check, note: null };
  const note = askedAgainText(again, currency);
  return { ...check, note, spoken: `${check.spoken} ${note}` };
}

/** The quiet line after the lead: why emergency work goes on, or what still works. */
export function approvalLeadNoteOf(
  order: Approved,
  offline: boolean,
): string | null {
  const { approval } = order;
  if (!approval || order.status === "complete" || order.status === "closed")
    return null;
  const stops: boolean = approvalStopsStart(approval);
  if (stops)
    return offline ? t("mobile.work-orders.approval.stillWorks") : null;
  if (approval.state !== "waiting" || !approval.emergency) return null;
  const waits = approval.waits_for;
  if (waits.kind === "nobody") return t("mobile.approvals.nobody");
  if (waits.kind === "role") {
    const role = roleName(waits.role);
    return approval.started_before
      ? t("mobile.work-orders.approval.emergencyStarted.role", { role })
      : t("mobile.work-orders.approval.emergency.role", { role });
  }
  const { name } = waits;
  return approval.started_before
    ? t("mobile.work-orders.approval.emergencyStarted.person", { name })
    : t("mobile.work-orders.approval.emergency.person", { name });
}
