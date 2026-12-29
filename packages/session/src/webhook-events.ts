import {
  type NotificationEventRecord,
  type NotificationKind,
  notificationEvent,
} from "./notifications.ts";
import { type Action, can, type Role } from "./roles.ts";

/** The kinds of record a webhook's events are picked by. A grant is part of its agent, and a run of its rule. */
export type WebhookEventGroupId = Exclude<
  NotificationEventRecord,
  "agent_grant" | "automation_rule_run"
>;

/** An event about more than one kind of record goes under the first. */
export function webhookEventGroup(kind: NotificationKind): WebhookEventGroupId {
  const { record } = notificationEvent(kind);
  const first = typeof record === "string" ? record : record[0];
  if (first === undefined) throw new Error("an event with no record");
  if (first === "automation_rule_run") return "automation_rule";
  return first === "agent_grant" ? "agent" : first;
}

/**
 * What a role needs before `webhookPayload` on the server sends it a record.
 * Null: only the person who asked for it, or whom it names, reads it, so no
 * webhook does.
 * `apps/server/test/webhook-roles.test.ts` compares each with what is sent.
 */
const needed: Record<WebhookEventGroupId, Action | null> = {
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
  // A marker without the values, for those who can't settle it.
  sync_conflict: "readSiteRecords",
  report_run: null,
  // The day's PM work orders.
  site: "readSiteRecords",
  home_default: "readSiteRecords",
  agent: "managePeople",
  // One about a record goes to who reads that record. One to make a record
  // needs more, so a role that sees some may not see all.
  agent_proposal: "readSiteRecords",
  // Hum tells people itself that it paused a rule, or what a rule suggests.
  automation_rule: null,
};

/** What a role needs to read the ones it made itself, where it can't read the rest. */
const ownNeeded: Partial<Record<WebhookEventGroupId, Action>> = {
  request: "sendAppRequest",
  equipment_flag: "flagEquipment",
};

/**
 * How Hum tells people about an automation rule. No webhook may ask for them
 * (Event rules 1): a rule calls a webhook with the event that started it
 * instead, and what a rule changes is an ordinary event.
 */
export const peopleOnly: ReadonlySet<NotificationKind> = new Set([
  "automation_rule_notice",
  "automation_rule_paused",
  "purchase_suggested",
]);

/**
 * None is sent these, so the picker doesn't offer them. The first is made once,
 * at the upgrade that also brought webhooks.
 */
export const notOffered: ReadonlySet<NotificationKind> = new Set([
  "approval_upgrade_summary",
  ...peopleOnly,
]);

/** No role is sent these. */
export const neverSent = (group: WebhookEventGroupId): boolean =>
  needed[group] === null;

/**
 * Whether a webhook with these roles is sent any of a group. `makesRecords`:
 * its account also works in Hum by a key of its own, and so has records it
 * made.
 */
export function rolesSee(
  roles: readonly Role[],
  group: WebhookEventGroupId,
  makesRecords = false,
): boolean {
  const actions = [needed[group], makesRecords ? ownNeeded[group] : null];
  return actions.some(
    (action) => !!action && roles.some((role) => can(role, action)),
  );
}
