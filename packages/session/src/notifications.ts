import { t } from "@hum/i18n/session";
import type { Action, Role } from "./roles.ts";
import { dayLabel } from "./schedule.ts";
import {
  type WorkOrderStatus,
  workOrderStatusLabels,
} from "./work-order-lifecycle.ts";

/**
 * The one event list (#413, Notifications rules 2–3 and the Implementation
 * Decision "One event list"). Each event Hum raises is defined here once:
 * which record it is about (the read check at send time, rule 7), whether it
 * is a queue event (counted under Waiting for you, never a feed row, rule 4),
 * its default channels (rule 3; email stays off until a site has a mail
 * service and a person chooses it), who is told by default, and the words
 * for what happened.
 *
 * Only events whose source exists in Hum today are listed; each milestone
 * adds the events of its own records (rule 2). The server writes an event
 * inside the transaction that made the change (`emitEvent`), and a
 * dispatcher turns it into notifications.
 */

/** The table of the record an event is about. */
export type NotificationRecord =
  | "pm"
  | "meter_reading"
  | "work_order"
  | "document"
  | "request"
  | "equipment_flag"
  | "sync_conflict"
  | "asset"
  | "agent"
  | "site"
  | "agent_proposal"
  | "agent_grant"
  | "part"
  | "vendor";

export type NotificationEventRecord =
  | NotificationRecord
  | "location"
  | "home_default"
  | "part_stock_alert"
  | "part_transfer_site"
  | "purchase_request"
  | "purchase_order"
  | "report_run"
  | "automation_rule"
  | "automation_rule_run";

/** The Waiting for you row a queue event counts under (rule 4). */
export type NotificationQueue =
  | "requests"
  | "conflicts"
  | "review"
  | "approvals";

/**
 * Who is told by default. The dispatcher resolves the rule against the
 * record as it is when it sends, drops the actor and tells each person once.
 */
export type RecipientRule =
  | { kind: "none" }
  | { kind: "purchaseApprover" }
  /** The people the change newly put on the work: `payload.person_ids` and the members of `payload.crew_id`. */
  | { kind: "assigned" }
  /** The work's lead, its other technicians and its crew's members. */
  | { kind: "workPeople" }
  /** People holding one of these roles at the record's site. */
  | { kind: "siteRoles"; roles: readonly Role[] }
  /** People who may take this action in the record's site or company scope. */
  | { kind: "mayDo"; action: Action }
  /** The person who raised the record (its `created_by`). */
  | { kind: "raiser" }
  /** The person who sent the request. */
  | { kind: "requester" }
  /** The person who made the change (the sync conflict's author). */
  | { kind: "author" }
  /** The people a comment mentions: `payload.person_ids` and the members of `payload.crew_ids` at the site. */
  | { kind: "mentioned" }
  /**
   * Whoever an automation rule, or Hum pausing one, names: `payload.person_ids`, people holding one
   * of `payload.roles` at the site and the members of its crews in
   * `payload.crew_ids`, but never `payload.skip_person_id`.
   */
  | { kind: "ruleNames" }
  /**
   * The work's lead, `payload.lead_id`, while they still lead it and it is
   * not done (complete, closed or cancelled).
   */
  | { kind: "lead" }
  /** Who could decide the approval, `payload.waits`, and still can while it waits. */
  | { kind: "approvalWaits" }
  /** Who could decide any approval of the upgrade's summary, and still can while it waits. */
  | { kind: "approvalsWait" }
  /** Who raised or plans the work, `payload.outcome`, and still does. */
  | { kind: "approvalOutcome" };

export interface NotificationChannels {
  inbox: boolean;
  push: boolean;
  email: false;
}

type CatalogKey = Parameters<typeof t>[0];

export interface NotificationEvent {
  /** The record's table, or the tables it may be (the event then names its own). */
  record: NotificationEventRecord | readonly NotificationEventRecord[];
  queue: NotificationQueue | null;
  channels: NotificationChannels;
  tell: RecipientRule;
  /** What happened, for the inbox row and the push body. */
  what: CatalogKey;
  /** Shown to a requester on their request's status page (rule 1), never in an inbox. */
  statusPage?: true;
  /** Counts under the inbox's Mentions filter. */
  mention?: true;
}

const pushAndInbox: NotificationChannels = {
  inbox: true,
  push: true,
  email: false,
};
const inboxOnly: NotificationChannels = {
  inbox: true,
  push: false,
  email: false,
};
const noInbox: NotificationChannels = {
  inbox: false,
  push: false,
  email: false,
};

export const NOTIFICATION_EVENTS = {
  /** Rule 3: work assigned to me or to my crew. */
  work_assigned: {
    record: "work_order",
    queue: null,
    channels: pushAndInbox,
    tell: { kind: "assigned" },
    what: "session.notifications.what.assignedToYou",
  },
  /** Rule 3: work I'm on is put on hold. */
  work_on_hold: {
    record: "work_order",
    queue: null,
    channels: pushAndInbox,
    tell: { kind: "workPeople" },
    what: "session.notifications.what.onHold",
  },
  /** Rule 3: work I'm on is moved back (`payload.to` is the status). */
  work_moved_back: {
    record: "work_order",
    queue: null,
    channels: pushAndInbox,
    tell: { kind: "workPeople" },
    what: "session.notifications.what.movedBack",
  },
  /** Rule 3: work I'm on is cancelled. */
  work_cancelled: {
    record: "work_order",
    queue: null,
    channels: pushAndInbox,
    tell: { kind: "workPeople" },
    what: "session.notifications.what.cancelled",
  },
  /** Rule 3: work I'm on is reopened. */
  recheck_reopened: {
    record: "work_order",
    queue: null,
    channels: pushAndInbox,
    tell: { kind: "assigned" },
    what: "session.notifications.what.recheckReopened",
  },
  work_reopened: {
    record: "work_order",
    queue: null,
    channels: pushAndInbox,
    tell: { kind: "workPeople" },
    what: "session.notifications.what.reopened",
  },
  /** Rule 3: the day or shift of work I'm on changes (`payload.day`, `payload.shift_id`). */
  work_rescheduled: {
    record: "work_order",
    queue: null,
    channels: pushAndInbox,
    tell: { kind: "workPeople" },
    what: "session.notifications.what.rescheduled",
  },
  /** Rule 3: an on-the-spot Breakdown (`payload.work_type`) work order is raised. */
  breakdown_on_the_spot: {
    record: "work_order",
    queue: null,
    channels: pushAndInbox,
    tell: { kind: "siteRoles", roles: ["Planner", "Supervisor"] },
    what: "session.notifications.what.breakdownOnTheSpot",
  },
  /** Rule 3: an on-the-spot Safety work order is raised. */
  safety_on_the_spot: {
    record: "work_order",
    queue: null,
    channels: pushAndInbox,
    tell: { kind: "siteRoles", roles: ["Planner", "Supervisor"] },
    what: "session.notifications.what.safetyOnTheSpot",
  },
  /** Rule 3: a Priority 1 work order is created. */
  priority_one_created: {
    record: "work_order",
    queue: null,
    channels: pushAndInbox,
    tell: { kind: "siteRoles", roles: ["Supervisor"] },
    what: "session.notifications.what.priorityOne",
  },
  /** Rule 3: a safety procedure on a work order waits for approval (`payload.document_id`). */
  safety_procedure_waiting: {
    record: "work_order",
    queue: null,
    channels: inboxOnly,
    tell: { kind: "mayDo", action: "approveSafetyProcedure" },
    what: "session.notifications.what.safetyProcedureWaiting",
  },
  /**
   * Approval rule 13: a work order waits for the reader's approval. It is a
   * count, never a feed row (rule 4), and the one queue event that pushes. The
   * payload of each approval event names the approval (`approval_id`) and who
   * was to be told when it happened (`waits`, `outcome`).
   */
  approval_waiting: {
    record: "work_order",
    queue: "approvals",
    channels: pushAndInbox,
    tell: { kind: "approvalWaits" },
    what: "session.notifications.what.approvalWaiting",
  },
  approval_approved: {
    record: "work_order",
    queue: null,
    channels: inboxOnly,
    tell: { kind: "approvalOutcome" },
    what: "session.notifications.what.approvalApproved",
  },
  approval_rejected: {
    record: "work_order",
    queue: null,
    channels: pushAndInbox,
    tell: { kind: "approvalOutcome" },
    what: "session.notifications.what.approvalRejected",
  },
  /** `payload.to_person_id` is the new approver, who is told that it waits. */
  approval_reassigned: {
    record: "work_order",
    queue: null,
    channels: inboxOnly,
    tell: { kind: "approvalOutcome" },
    what: "session.notifications.what.approvalReassigned",
  },
  /**
   * Work from before approvals that the upgrade made wait (Ife, 2026-12-26):
   * one row, push and email for all of it at a site, in place of one each
   * (`./approval-summary.ts` on the server). `payload.approvals` has who could
   * decide each one. A reader's count is of those that still wait for them.
   */
  approval_upgrade_summary: {
    record: "site",
    queue: null,
    channels: pushAndInbox,
    tell: { kind: "approvalsWait" },
    what: "session.notifications.what.approvalUpgradeSummary",
  },
  /** Rule 3: a document was marked Needs update. */
  document_needs_update: {
    record: "document",
    queue: null,
    channels: inboxOnly,
    tell: { kind: "mayDo", action: "editDocuments" },
    what: "session.notifications.what.documentNeedsUpdate",
  },
  /** Rule 3: equipment is flagged. */
  equipment_flagged: {
    record: "equipment_flag",
    queue: null,
    channels: inboxOnly,
    tell: { kind: "mayDo", action: "handleEquipmentFlag" },
    what: "session.notifications.what.equipmentFlagged",
  },
  /** Rule 3: my flag is handled (added, attached or dismissed). */
  flag_handled: {
    record: "equipment_flag",
    queue: null,
    channels: inboxOnly,
    tell: { kind: "raiser" },
    what: "session.notifications.what.flagHandled",
  },
  /** Rule 3: a new request is waiting for triage (the Requests count). */
  request_waiting: {
    record: "request",
    queue: "requests",
    channels: inboxOnly,
    tell: { kind: "mayDo", action: "triageRequests" },
    what: "session.notifications.what.requestWaiting",
  },
  /** Rule 3: my request is decided. The requester follows it on the status page. */
  request_decided: {
    record: "request",
    queue: null,
    channels: noInbox,
    tell: { kind: "requester" },
    what: "session.notifications.what.requestDecided",
    statusPage: true,
  },
  requester_message: {
    record: "request",
    queue: null,
    channels: noInbox,
    tell: { kind: "requester" },
    what: "session.notifications.what.requesterMessage",
    statusPage: true,
  },
  /** Rule 3: a change of mine needs review, or my conflict is waiting. */
  conflict_waiting: {
    record: "sync_conflict",
    queue: "conflicts",
    channels: inboxOnly,
    tell: { kind: "author" },
    what: "session.notifications.what.conflictWaiting",
  },
  /** Rule 3: a new entry in the review queue (the Conflicts and review count). */
  review_entry_waiting: {
    record: "sync_conflict",
    queue: "review",
    channels: inboxOnly,
    tell: { kind: "mayDo", action: "settleAnyConflict" },
    what: "session.notifications.what.reviewEntryWaiting",
  },
  pm_cycle_outcome_recorded: {
    record: "pm",
    queue: null,
    channels: noInbox,
    tell: { kind: "none" },
    what: "session.pm.outcome_recorded",
  },
  /** Rule 3, Comments rule 3: a comment mentions me or my crew (`payload.comment_id`, `person_ids`, `crew_ids`). */
  mentioned: {
    record: ["work_order", "request", "asset", "purchase_order"],
    queue: null,
    channels: pushAndInbox,
    tell: { kind: "mentioned" },
    what: "session.notifications.what.mentioned",
    mention: true,
  },
  /** Rule 3: someone comments on work I'm on (`payload.skip_person_ids` are told by `mentioned`). */
  work_commented: {
    record: "work_order",
    queue: null,
    channels: pushAndInbox,
    tell: { kind: "workPeople" },
    what: "session.notifications.what.commented",
  },
  /**
   * Rule 3: my work is due today, or overdue. The lead is told at the start
   * of their shift (`./due-work.ts` on the server). A work order's due date
   * is its scheduled day; overdue is past it and not done. `payload.due` is
   * `today` or `overdue`, `payload.shift_start` the site-local start of the
   * shift (`YYYY-MM-DD HH:MM`), `payload.push` false on every row of that
   * start but the one that may push (rule 6), and `payload.more` how many
   * other rows came with that one.
   */
  work_due: {
    record: "work_order",
    queue: null,
    channels: pushAndInbox,
    tell: { kind: "lead" },
    what: "session.notifications.what.dueToday",
  },
  /** A PM work order Hum created (`persist` in the server's `pms.ts`); the daily PM summary (#524) counts it. */
  pm_work_order_created: {
    record: "work_order",
    queue: null,
    channels: noInbox,
    tell: { kind: "none" },
    what: "session.notifications.what.pmWorkOrderCreated",
  },
  /**
   * #524: once a day at 06:00 site time, the PM work orders Hum created
   * that no earlier summary covered (`./pm-summary.ts` on the server).
   * `payload.day` is the site day, `payload.work_order_ids` the orders; each
   * reader's count is the ones they can read when it is sent or shown.
   */
  pm_work_orders_summary: {
    record: "site",
    queue: null,
    channels: inboxOnly,
    tell: { kind: "siteRoles", roles: ["Planner"] },
    what: "session.notifications.what.pmWorkOrdersCreated",
  },
  /**
   * #1282: a Home default was published, changed or withdrawn. The read check
   * on the record leaves only the people it is for.
   */
  home_default_changed: {
    record: "home_default",
    queue: null,
    channels: inboxOnly,
    tell: { kind: "mayDo", action: "readSiteRecords" },
    what: "session.notifications.what.homeDefaultChanged",
  },
  meter_reading_recorded: {
    record: "meter_reading",
    queue: null,
    channels: noInbox,
    tell: { kind: "none" },
    what: "session.meter.recorded",
  },
  meter_reading_flagged: {
    record: "meter_reading",
    queue: null,
    channels: noInbox,
    tell: { kind: "none" },
    what: "session.meter.flagged",
  },
  meter_reading_confirmed: {
    record: "meter_reading",
    queue: null,
    channels: noInbox,
    tell: { kind: "none" },
    what: "session.meter.confirmed",
  },
  meter_reading_voided: {
    record: "meter_reading",
    queue: null,
    channels: noInbox,
    tell: { kind: "none" },
    what: "session.meter.voided",
  },
  /**
   * #571: an agent and its keys. They tell nobody, carry ids only (never a
   * key or its hash) and are seen by the Admins who may act on the agent.
   * `agent_key_issued` and `agent_key_revoked` carry `payload.key_id`.
   */
  agent_added: {
    record: "agent",
    queue: null,
    channels: noInbox,
    tell: { kind: "none" },
    what: "session.notifications.what.agentAdded",
  },
  agent_key_issued: {
    record: "agent",
    queue: null,
    channels: noInbox,
    tell: { kind: "none" },
    what: "session.notifications.what.agentKeyIssued",
  },
  agent_key_revoked: {
    record: "agent",
    queue: null,
    channels: noInbox,
    tell: { kind: "none" },
    what: "session.notifications.what.agentKeyRevoked",
  },
  /**
   * #572: an agent's proposal, made and decided. They tell nobody and carry
   * ids only; a confirm's own changes send the ordinary work order events.
   */
  agent_proposal_made: {
    record: "agent_proposal",
    queue: null,
    channels: noInbox,
    tell: { kind: "none" },
    what: "session.notifications.what.agentProposalMade",
  },
  agent_proposal_decided: {
    record: "agent_proposal",
    queue: null,
    channels: noInbox,
    tell: { kind: "none" },
    what: "session.notifications.what.agentProposalDecided",
  },
  /**
   * #573: a grant given or removed, seen only by the Admins of its site, and
   * read-only switched, seen as `agent_added`. They tell nobody and carry ids
   * only; a granted write's own changes send the ordinary work order events.
   */
  agent_grant_given: {
    record: "agent_grant",
    queue: null,
    channels: noInbox,
    tell: { kind: "none" },
    what: "session.notifications.what.agentGrantGiven",
  },
  agent_grant_removed: {
    record: "agent_grant",
    queue: null,
    channels: noInbox,
    tell: { kind: "none" },
    what: "session.notifications.what.agentGrantRemoved",
  },
  agent_read_only_on: {
    record: "agent",
    queue: null,
    channels: noInbox,
    tell: { kind: "none" },
    what: "session.notifications.what.agentReadOnlyOn",
  },
  agent_read_only_off: {
    record: "agent",
    queue: null,
    channels: noInbox,
    tell: { kind: "none" },
    what: "session.notifications.what.agentReadOnlyOff",
  },
  part_created: {
    record: "part",
    queue: null,
    channels: noInbox,
    tell: { kind: "none" },
    what: "session.notifications.what.partCreated",
  },
  part_placed: {
    record: "part",
    queue: null,
    channels: noInbox,
    tell: { kind: "none" },
    what: "session.notifications.what.partPlaced",
  },
  /** #1115: a planned part on a PM was linked to a catalogue item. */
  pm_part_linked: {
    record: "pm",
    queue: null,
    channels: noInbox,
    tell: { kind: "none" },
    what: "session.notifications.what.pmPartLinked",
  },
  part_fit_linked: {
    record: ["asset", "part"],
    queue: null,
    channels: noInbox,
    tell: { kind: "none" },
    what: "session.notifications.what.partFitLinked",
  },
  part_fit_removed: {
    record: ["asset", "part"],
    queue: null,
    channels: noInbox,
    tell: { kind: "none" },
    what: "session.notifications.what.partFitRemoved",
  },
  stock_below_minimum: {
    record: "part_stock_alert",
    queue: null,
    channels: inboxOnly,
    tell: { kind: "siteRoles", roles: ["Storekeeper"] },
    what: "session.notifications.what.stockBelowMinimum",
  },
  purchase_request_needs_approval: {
    record: "purchase_request",
    queue: null,
    channels: inboxOnly,
    tell: { kind: "purchaseApprover" },
    what: "session.notifications.what.purchaseRequestNeedsApproval",
  },
  purchase_request_decided: {
    record: "purchase_request",
    queue: null,
    channels: noInbox,
    tell: { kind: "none" },
    what: "session.notifications.what.purchaseRequestDecided",
  },
  purchase_order_changed: {
    record: "purchase_order",
    queue: null,
    channels: noInbox,
    tell: { kind: "none" },
    what: "session.notifications.what.purchaseOrderChanged",
  },
  purchase_plan_changed: {
    record: "work_order",
    queue: null,
    channels: inboxOnly,
    tell: { kind: "lead" },
    what: "session.notifications.what.purchasePlanChanged",
  },
  vendor_created: {
    record: "vendor",
    queue: null,
    channels: noInbox,
    tell: { kind: "none" },
    what: "session.notifications.what.vendorCreated",
  },
  part_vendor_updated: {
    record: "part",
    queue: null,
    channels: noInbox,
    tell: { kind: "none" },
    what: "session.notifications.what.partVendorUpdated",
  },
  part_opening_balance_posted: {
    record: "part",
    queue: null,
    channels: noInbox,
    tell: { kind: "none" },
    what: "session.notifications.what.partOpeningBalancePosted",
  },
  work_parts_reserved: {
    record: "work_order",
    queue: null,
    channels: noInbox,
    tell: { kind: "none" },
    what: "session.notifications.what.workPartsReserved",
  },
  work_parts_moved: {
    record: "work_order",
    queue: null,
    channels: noInbox,
    tell: { kind: "none" },
    what: "session.notifications.what.workPartsMoved",
  },
  serial_spare_inspection_failed: {
    record: "work_order",
    queue: null,
    channels: inboxOnly,
    tell: { kind: "lead" },
    what: "session.notifications.what.serialSpareInspectionFailed",
  },
  work_parts_short: {
    record: "work_order",
    queue: null,
    channels: inboxOnly,
    tell: { kind: "workPeople" },
    what: "session.notifications.what.workPartsShort",
  },
  work_parts_issued: {
    record: "work_order",
    queue: null,
    channels: noInbox,
    tell: { kind: "none" },
    what: "session.notifications.what.workPartsIssued",
  },
  work_parts_returned: {
    record: "work_order",
    queue: null,
    channels: noInbox,
    tell: { kind: "none" },
    what: "session.notifications.what.workPartsReturned",
  },
  part_issued: {
    record: "part",
    queue: null,
    channels: noInbox,
    tell: { kind: "none" },
    what: "session.notifications.what.partIssued",
  },
  part_returned: {
    record: "part",
    queue: null,
    channels: noInbox,
    tell: { kind: "none" },
    what: "session.notifications.what.partReturned",
  },
  work_parts_picked: {
    record: "work_order",
    queue: null,
    channels: noInbox,
    tell: { kind: "none" },
    what: "session.notifications.what.workPartsPicked",
  },
  part_transfer_dispatched: {
    record: "part_transfer_site",
    queue: null,
    channels: inboxOnly,
    tell: {
      kind: "siteRoles",
      roles: ["Technician", "Storekeeper", "Manager", "Admin"],
    },
    what: "session.notifications.what.part_transfer_dispatched",
  },
  part_transfer_received: {
    record: "part_transfer_site",
    queue: null,
    channels: inboxOnly,
    tell: { kind: "siteRoles", roles: ["Technician", "Storekeeper"] },
    what: "session.notifications.what.part_transfer_received",
  },
  part_transfer_rate_recorded: {
    record: "part_transfer_site",
    queue: null,
    channels: noInbox,
    tell: { kind: "none" },
    what: "session.notifications.what.part_transfer_rate_recorded",
  },
  work_parts_kit_ready: {
    record: "work_order",
    queue: null,
    channels: noInbox,
    tell: { kind: "none" },
    what: "session.notifications.what.workPartsKitReady",
  },
  /** #1266: a large report its owner asked for is ready, or couldn't be prepared. */
  report_ready: {
    record: "report_run",
    queue: null,
    channels: inboxOnly,
    tell: { kind: "raiser" },
    what: "session.notifications.what.reportReady",
  },
  report_failed: {
    record: "report_run",
    queue: null,
    channels: inboxOnly,
    tell: { kind: "raiser" },
    what: "session.notifications.what.reportFailed",
  },
  /** #1297: a large file its owner asked for from that run is ready, or couldn't be made. */
  report_export_ready: {
    record: "report_run",
    queue: null,
    channels: inboxOnly,
    tell: { kind: "raiser" },
    what: "session.notifications.what.reportExportReady",
  },
  report_export_failed: {
    record: "report_run",
    queue: null,
    channels: inboxOnly,
    tell: { kind: "raiser" },
    what: "session.notifications.what.reportExportFailed",
  },
  /**
   * #1463, Event rules 2: a record made, moved or changed by any writer. The
   * database raises these from the audit trail (migration 0164). A moved
   * status is in the event's `changes`, before and after.
   */
  work_order_created: {
    record: "work_order",
    queue: null,
    channels: noInbox,
    tell: { kind: "none" },
    what: "session.notifications.what.workOrderCreated",
  },
  work_order_status_moved: {
    record: "work_order",
    queue: null,
    channels: noInbox,
    tell: { kind: "none" },
    what: "session.notifications.what.workOrderStatusMoved",
  },
  asset_created: {
    record: "asset",
    queue: null,
    channels: noInbox,
    tell: { kind: "none" },
    what: "session.notifications.what.assetCreated",
  },
  asset_changed: {
    record: "asset",
    queue: null,
    channels: noInbox,
    tell: { kind: "none" },
    what: "session.notifications.what.assetChanged",
  },
  location_created: {
    record: "location",
    queue: null,
    channels: noInbox,
    tell: { kind: "none" },
    what: "session.notifications.what.locationCreated",
  },
  location_changed: {
    record: "location",
    queue: null,
    channels: noInbox,
    tell: { kind: "none" },
    what: "session.notifications.what.locationChanged",
  },
  pm_created: {
    record: "pm",
    queue: null,
    channels: noInbox,
    tell: { kind: "none" },
    what: "session.notifications.what.pmCreated",
  },
  pm_changed: {
    record: "pm",
    queue: null,
    channels: noInbox,
    tell: { kind: "none" },
    what: "session.notifications.what.pmChanged",
  },
  /**
   * Rule 3: an automation rule's notify action (`payload.rule_id`, with its
   * name then as `payload.rule_name`), about the record of the event that
   * started the rule (`payload.started_by`).
   */
  automation_rule_notice: {
    record: ["work_order", "asset", "location", "pm"],
    queue: null,
    channels: pushAndInbox,
    tell: { kind: "ruleNames" },
    what: "session.notifications.what.automationRule",
  },
  /**
   * Hum paused a rule by itself (`payload.reason`, its name then as
   * `payload.rule_name`; Automation rules 5 and 9).
   * `payload.person_ids` has its author when it ran too often, `payload.roles` the Admins.
   */
  automation_rule_paused: {
    record: "automation_rule",
    queue: null,
    channels: inboxOnly,
    tell: { kind: "ruleNames" },
    what: "session.notifications.what.automationRulePaused",
  },
  /**
   * A rule suggested a purchase request (`payload` names the rule as
   * `automation_rule_notice` does). Its record is the rule's run, which a
   * Storekeeper opens in the request form. Nothing is requested before then.
   */
  purchase_suggested: {
    record: "automation_rule_run",
    queue: null,
    channels: inboxOnly,
    tell: { kind: "siteRoles", roles: ["Storekeeper"] },
    what: "session.notifications.what.purchaseSuggested",
  },
} as const satisfies Record<string, NotificationEvent>;

export type NotificationKind = keyof typeof NOTIFICATION_EVENTS;
/** A webhook failure goes directly to Admins, without raising another webhook. */
export type InboxKind = NotificationKind | "webhook_switched_off";

export function isNotificationKind(value: unknown): value is NotificationKind {
  return typeof value === "string" && Object.hasOwn(NOTIFICATION_EVENTS, value);
}

export function isInboxKind(value: unknown): value is InboxKind {
  return value === "webhook_switched_off" || isNotificationKind(value);
}

export function notificationEvent(kind: NotificationKind): NotificationEvent {
  return NOTIFICATION_EVENTS[kind];
}

/** Kinds that make notification rows: not queue events, and shown in an inbox. */
export function makesNotification(kind: NotificationKind): boolean {
  const event: NotificationEvent = NOTIFICATION_EVENTS[kind];
  return event.queue === null && event.channels.inbox;
}

/** Kinds that tell people: every one with a feed row, and a queue event that pushes. */
export function tellsPeople(kind: NotificationKind): boolean {
  const event: NotificationEvent = NOTIFICATION_EVENTS[kind];
  return makesNotification(kind) || event.channels.push;
}

/** Kinds the Mentions filter shows: a comment that mentions the reader (Comments rule 3). */
export const MENTION_KINDS: readonly InboxKind[] = (
  Object.keys(NOTIFICATION_EVENTS) as NotificationKind[]
).filter((kind) => {
  const event: NotificationEvent = NOTIFICATION_EVENTS[kind];
  return event.mention === true;
});

/** The values the server fills in for the reader, beside the event's kind. */
export interface NotificationWhatParams {
  step_id?: string;
  /** work_assigned: the crew that put the reader on the work, when it wasn't by name. */
  crew?: string | null;
  /** work_moved_back: the status it went back to. */
  status?: WorkOrderStatus | null;
  /** work_rescheduled: the new day (`YYYY-MM-DD`), null when taken off its day. */
  day?: string | null;
  /** work_rescheduled: the new shift's name. */
  shift?: string | null;
  /** mentioned, work_commented: who wrote it, for a push body that has no who line. */
  who?: string | null;
  /** work_due: due today, or overdue. */
  due?: "today" | "overdue" | null;
  /** work_due: how many more due or overdue rows came at the same shift start, for the push and its email only. */
  more?: number | null;
  /** pm_work_orders_summary: how many of its work orders the reader can read; approval_upgrade_summary: how many wait for them. */
  count?: number | null;
  /** approval_approved, approval_rejected, approval_reassigned: who did it. */
  by?: string | null;
  /** approval_reassigned: the new approver. */
  to?: string | null;
  /** approval_waiting: who raised the work order, never who sent the request it came from. */
  asked_by?: string | null;
  /** approval_waiting: the PM that raised the work, when nobody did. */
  pm?: string | null;
  /** approval_waiting: it is emergency work that has started. */
  started_first?: boolean;
  /** approval_approved: the work hasn't started, and nothing else holds its approval back. */
  can_start?: boolean;
  /**
   * approval_rejected: the start of the reason, in the inbox only;
   * automation_rule_paused: why Hum paused it, `too_many_runs` or `author_gone`.
   */
  reason?: string | null;
  /** automation_rule_notice, automation_rule_paused, purchase_suggested: the rule's name. */
  rule?: string | null;
  /** automation_rule_notice: the kind of the event that started the rule. */
  started_by?: NotificationKind | null;
  /** automation_rule_paused: who had written the rule. */
  author?: string | null;
}

/**
 * What happened, for someone it isn't about: a rule's event in the editor, the
 * history and the notice the rule sends.
 */
export function ruleEventLabel(kind: NotificationKind): string {
  switch (kind) {
    case "approval_waiting":
      return t("session.work-order-approval.waiting");
    case "work_assigned":
      return t("session.notifications.event.assigned");
    case "work_rescheduled":
      return t("session.notifications.event.rescheduled");
    case "work_due":
      return t("session.notifications.event.due");
    default:
      return notificationWhat(kind);
  }
}

/** What happened, in the reader's words: `Assigned to you`, `Moved back to Approved`. */
export function notificationWhat(
  kind: InboxKind,
  params: NotificationWhatParams = {},
): string {
  switch (kind) {
    case "webhook_switched_off":
      return t("session.notifications.what.webhookSwitchedOff");
    case "work_assigned":
      return params.crew
        ? t("session.notifications.what.assignedToCrew", { crew: params.crew })
        : t("session.notifications.what.assignedToYou");
    case "work_moved_back":
      return params.status
        ? t("session.notifications.what.movedBack", {
            status: workOrderStatusLabels[params.status],
          })
        : t("session.notifications.what.movedBackNoStatus");
    case "work_rescheduled":
      if (!params.day) return t("session.notifications.what.unscheduled");
      return params.shift
        ? t("session.notifications.what.rescheduled", {
            day: dayLabel(params.day),
            shift: params.shift,
          })
        : t("session.notifications.what.rescheduledDay", {
            day: dayLabel(params.day),
          });
    case "mentioned":
      return params.who
        ? t("session.notifications.what.mentionedBy", { who: params.who })
        : t("session.notifications.what.mentioned");
    case "work_commented":
      return params.who
        ? t("session.notifications.what.commentedBy", { who: params.who })
        : t("session.notifications.what.commented");
    // The row says only which; its push counts the rest (`notificationPushBody`).
    case "work_due":
      return params.due === "overdue"
        ? t("session.notifications.what.overdue")
        : t("session.notifications.what.dueToday");
    case "pm_work_orders_summary":
      return t("session.notifications.what.pmWorkOrdersCreated", {
        count: params.count ?? 0,
      });
    case "approval_upgrade_summary":
      return t("session.notifications.what.approvalUpgradeSummary", {
        count: params.count ?? 0,
      });
    case "approval_waiting":
      if (params.started_first)
        return t("session.notifications.what.approvalStartedFirst");
      if (params.asked_by)
        return t("session.notifications.what.approvalWaitingAskedBy", {
          who: params.asked_by,
        });
      return params.pm
        ? t("session.notifications.what.approvalWaitingPm", { pm: params.pm })
        : t("session.notifications.what.approvalWaiting");
    case "approval_approved":
      if (!params.by) return t("session.notifications.what.approvalApproved");
      return params.can_start
        ? t("session.notifications.what.approvalApprovedCanStart", {
            who: params.by,
          })
        : t("session.notifications.what.approvalApprovedBy", {
            who: params.by,
          });
    case "approval_rejected":
      if (!params.by) return t("session.notifications.what.approvalRejected");
      return params.reason
        ? t("session.notifications.what.approvalRejectedReason", {
            who: params.by,
            reason: params.reason,
          })
        : t("session.notifications.what.approvalRejectedBy", {
            who: params.by,
          });
    case "approval_reassigned":
      return params.by && params.to
        ? t("session.notifications.what.approvalReassignedBy", {
            to: params.to,
            who: params.by,
          })
        : t("session.notifications.what.approvalReassigned");
    case "automation_rule_notice":
      return params.rule && params.started_by && params.started_by !== kind
        ? t("session.notifications.what.byAutomationRule", {
            what: ruleEventLabel(params.started_by),
            rule: params.rule,
          })
        : t("session.notifications.what.automationRule");
    case "purchase_suggested": {
      const what = t("session.notifications.what.purchaseSuggested");
      return params.rule
        ? t("session.notifications.what.byAutomationRule", {
            what,
            rule: params.rule,
          })
        : what;
    }
    case "automation_rule_paused": {
      const { rule, reason, author } = params;
      if (rule && reason === "too_many_runs")
        return t("session.notifications.what.rulePausedTooManyRuns", { rule });
      if (rule && author && reason === "author_gone")
        return t("session.notifications.what.rulePausedAuthorGone", {
          rule,
          author,
        });
      return t("session.notifications.what.automationRulePaused");
    }
    default:
      return t(NOTIFICATION_EVENTS[kind].what);
  }
}

/**
 * A push's body: what happened, as the row says it, without the reason of a
 * rejection (rule 8), and except that the one
 * due-work push at a shift start also counts the other orders due or
 * overdue with it (`Overdue · 3 more due or overdue`; just `Overdue` when
 * there are none). Its staff email says the same.
 */
export function notificationPushBody(
  kind: InboxKind,
  params: NotificationWhatParams = {},
): string {
  if (kind === "work_due" && params.more && params.more > 0)
    return params.due === "overdue"
      ? t("session.notifications.push.overdueMore", { count: params.more })
      : t("session.notifications.push.dueTodayMore", { count: params.more });
  return notificationWhat(
    kind,
    kind === "approval_rejected" ? { ...params, reason: null } : params,
  );
}

/** Inbox filters (`GET /api/notifications?filter=`). */
export const notificationFilters = ["all", "unread", "mentions"] as const;
export type NotificationFilter = (typeof notificationFilters)[number];

/**
 * Further events on one record for one person within this time of the event
 * that pushed join its notification (rule 6). The window is fixed from that
 * push, not the latest event; the first event after it pushes again.
 */
export const NOTIFICATION_GROUP_MS = 2 * 60 * 1000;

/** Notifications and their events are kept this long (rule 11), then removed. */
export const NOTIFICATION_KEEP_DAYS = 90;
