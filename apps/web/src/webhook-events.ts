import { t } from "@hum/i18n/web";
import {
  type Action,
  can,
  NOTIFICATION_EVENTS,
  type NotificationEventRecord,
  type NotificationKind,
  notificationEvent,
  notificationEventLabel,
  type Role,
} from "@hum/session";

/** The one event list as a webhook's Admin picks from it: by record, and in words for no one reader. */
export interface WebhookEventGroup {
  id: GroupId;
  name: string;
  events: { kind: NotificationKind; label: string }[];
}

type GroupId = Exclude<
  NotificationEventRecord,
  "agent_grant" | "agent_proposal"
>;

const groupNames: Record<GroupId, () => string> = {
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
};

/**
 * What a role needs to read each record. `canRead` in
 * `apps/server/src/notifications.ts` asks a role the same, but has no case for
 * `pm`, `meter_reading`, `location`, `vendor`, `site`, `purchase_request` or
 * `purchase_order`. Those take what the server asks for to open the record,
 * and `site` what its one event, the PM summary, asks for its work orders.
 * Null: no program reads it, whatever its role.
 */
const needed: Record<GroupId, Action | null> = {
  work_order: "readSiteRecords",
  request: "readSiteRecords",
  asset: "readSiteRecords",
  location: "readSiteRecords",
  pm: "readSiteRecords",
  meter_reading: "readSiteRecords",
  document: "editDocuments",
  equipment_flag: "handleEquipmentFlag",
  part: "readSiteRecords",
  part_stock_alert: "preparePurchases",
  part_transfer_site: "readSiteRecords",
  purchase_request: "readPurchases",
  purchase_order: "readPurchases",
  vendor: "readSiteRecords",
  sync_conflict: "settleAnyConflict",
  report_run: "readSiteRecords",
  site: "readSiteRecords",
  home_default: "readSiteRecords",
  agent: null,
};

export function rolesSee(roles: readonly Role[], group: GroupId): boolean {
  const action = needed[group];
  return action !== null && roles.some((role) => can(role, action));
}

/** Where the list's own words speak to one reader, such as `Assigned to you`. */
const ownWords: Partial<Record<NotificationKind, () => string>> = {
  work_assigned: () => t("web.webhooks.event.assigned"),
  work_on_hold: () => t("web.webhooks.event.onHold"),
  work_moved_back: () => t("web.webhooks.event.movedBack"),
  work_cancelled: () => t("web.webhooks.event.cancelled"),
  work_reopened: () => t("web.webhooks.event.reopened"),
  work_rescheduled: () => t("web.webhooks.event.rescheduled"),
  safety_procedure_waiting: () => t("web.webhooks.event.safetyProcedure"),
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

/** An event about more than one kind of record goes under the first. */
function groupOf(kind: NotificationKind): GroupId {
  const { record } = notificationEvent(kind);
  const first = typeof record === "string" ? record : record[0];
  if (first === undefined) throw new Error("an event with no record");
  return first === "agent_grant" || first === "agent_proposal"
    ? "agent"
    : first;
}

export function webhookEventGroups(): WebhookEventGroup[] {
  const kinds = Object.keys(NOTIFICATION_EVENTS) as NotificationKind[];
  return (Object.keys(groupNames) as GroupId[]).map((id) => ({
    id,
    name: groupNames[id](),
    events: kinds
      .filter((kind) => groupOf(kind) === id)
      .map((kind) => ({
        kind,
        label: (ownWords[kind] ?? (() => notificationEventLabel(kind)))(),
      })),
  }));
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
