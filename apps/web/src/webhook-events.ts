import { t } from "@hum/i18n/web";
import {
  NOTIFICATION_EVENTS,
  type NotificationKind,
  notificationEventLabel,
  notOffered,
  type WebhookEventGroupId,
  webhookEventGroup,
} from "@hum/session";

/** The one event list as a webhook's Admin picks from it: by record, and in words for no one reader. */
export interface WebhookEventGroup {
  id: WebhookEventGroupId;
  name: string;
  events: { kind: NotificationKind; label: string }[];
}

const groupNames: Record<WebhookEventGroupId, () => string> = {
  work_order: () => t("web.webhooks.group.workOrders"),
  request: () => t("web.webhooks.group.requests"),
  asset: () => t("web.webhooks.group.assets"),
  location: () => t("web.webhooks.group.locations"),
  pm: () => t("web.webhooks.group.pms"),
  meter_reading: () => t("web.webhooks.group.meterReadings"),
  document: () => t("web.webhooks.group.documents"),
  equipment_flag: () => t("web.webhooks.group.flags"),
  part: () => t("web.webhooks.group.parts"),
  part_stock_alert: () => t("web.webhooks.group.stockAlerts"),
  part_transfer_site: () => t("web.webhooks.group.transfers"),
  purchase_request: () => t("web.webhooks.group.purchaseRequests"),
  purchase_order: () => t("web.webhooks.group.purchaseOrders"),
  vendor: () => t("web.webhooks.group.vendors"),
  sync_conflict: () => t("web.webhooks.group.conflicts"),
  report_run: () => t("web.webhooks.group.reports"),
  site: () => t("web.webhooks.group.site"),
  home_default: () => t("web.webhooks.group.home"),
  agent: () => t("web.webhooks.group.agents"),
  agent_proposal: () => t("web.webhooks.group.agentProposals"),
  automation_rule: () => t("web.automationRules.title"),
};

/** Where the list's own words speak to one reader, such as `Assigned to you`. */
const ownWords: Partial<Record<NotificationKind, () => string>> = {
  work_assigned: () => t("web.webhooks.event.assigned"),
  work_on_hold: () => t("web.webhooks.event.onHold"),
  work_moved_back: () => t("web.webhooks.event.movedBack"),
  work_cancelled: () => t("web.webhooks.event.cancelled"),
  recheck_reopened: () => t("web.webhooks.event.recheckReopened"),
  work_reopened: () => t("web.webhooks.event.reopened"),
  work_rescheduled: () => t("web.webhooks.event.rescheduled"),
  safety_procedure_waiting: () => t("web.webhooks.event.safetyProcedure"),
  approval_waiting: () => t("web.webhooks.event.approvalWaiting"),
  approval_approved: () => t("web.webhooks.event.approvalApproved"),
  approval_rejected: () => t("web.webhooks.event.approvalRejected"),
  approval_reassigned: () => t("web.webhooks.event.approvalReassigned"),
  flag_handled: () => t("web.webhooks.event.flagHandled"),
  request_decided: () => t("web.webhooks.event.requestDecided"),
  requester_message: () => t("web.webhooks.event.requesterMessage"),
  conflict_waiting: () => t("web.webhooks.event.conflict"),
  mentioned: () => t("web.webhooks.event.mentioned"),
  work_commented: () => t("web.webhooks.event.commented"),
  work_due: () => t("web.webhooks.event.due"),
  purchase_plan_changed: () => t("web.webhooks.event.purchasePlan"),
  report_ready: () => t("web.webhooks.event.reportReady"),
  report_failed: () => t("web.webhooks.event.reportFailed"),
  report_export_ready: () => t("web.webhooks.event.reportFileReady"),
  report_export_failed: () => t("web.webhooks.event.reportFileFailed"),
};

/** An event in the words the picker and the delivery log share. */
export function webhookEventLabel(kind: NotificationKind): string {
  return ownWords[kind]?.() ?? notificationEventLabel(kind);
}

export function webhookEventGroups(): WebhookEventGroup[] {
  const kinds = Object.keys(NOTIFICATION_EVENTS) as NotificationKind[];
  const groups = (Object.keys(groupNames) as WebhookEventGroupId[]).map(
    (id) => ({
      id,
      name: groupNames[id](),
      events: kinds
        .filter(
          (kind) => webhookEventGroup(kind) === id && !notOffered.has(kind),
        )
        .map((kind) => ({
          kind,
          label: webhookEventLabel(kind),
        })),
    }),
  );
  return groups.filter(({ events }) => events.length > 0);
}

/** The groups to show for what was typed: a whole one by its name, else its matching events. */
export function findWebhookEvents(
  groups: readonly WebhookEventGroup[],
  typed: string,
): WebhookEventGroup[] {
  const sought = typed.trim().toLocaleLowerCase();
  if (sought === "") return [...groups];
  const has = (text: string) => text.toLocaleLowerCase().includes(sought);
  return groups.flatMap((group) => {
    if (has(group.name)) return [group];
    const events = group.events.filter(({ label }) => has(label));
    return events.length > 0 ? [{ ...group, events }] : [];
  });
}

export function pickEvents(
  chosen: readonly string[],
  kinds: readonly string[],
  on: boolean,
): string[] {
  const rest = chosen.filter((kind) => !kinds.includes(kind));
  return on ? [...rest, ...kinds] : rest;
}

/** Which box a key moves to from box `at` of `count`, or null when it moves none. */
export function nextBox(key: string, at: number, count: number): number | null {
  if (at < 0) return null;
  switch (key) {
    case "ArrowDown":
    case "ArrowRight":
      return Math.min(at + 1, count - 1);
    case "ArrowUp":
    case "ArrowLeft":
      return Math.max(at - 1, 0);
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}
