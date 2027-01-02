import { t } from "@hum/i18n/session";
import type { MyNotificationSettings } from "./notification-settings.ts";
import type { NotificationKind } from "./notifications.ts";

export const notificationSettingsCopy = {
  title: t("session.notificationSettings.title"),
  settings: t("session.notificationSettings.settings"),
  siteDefaults: t("session.notificationSettings.siteDefaults"),
  defaultsHelp: t("session.notificationSettings.defaultsHelp"),
  choose: t("session.notificationSettings.choose"),
  events: t("session.notificationSettings.events"),
  find: t("session.notificationSettings.find"),
  empty: t("session.notificationSettings.empty"),
  follow: (channel: string, on: boolean) =>
    on
      ? t("session.notificationSettings.followOn", { channel })
      : t("session.notificationSettings.followOff", { channel }),
  leave: t("session.notificationSettings.leave"),
  keep: t("session.notificationSettings.keep"),
  discard: t("session.notificationSettings.discard"),
  unsaved: t("session.notificationSettings.unsaved"),
  inbox: t("session.notificationSettings.inbox"),
  inboxLocked: t("session.notificationSettings.inboxLocked"),
  push: t("session.notificationSettings.push"),
  email: t("session.notificationSettings.email"),
  event: t("session.notificationSettings.event"),
  channelFor: (channel: string, event: string) =>
    t("session.notificationSettings.channelFor", { channel, event }),
  /** Stands beside the push switch of the one event that pushes for a rejection alone. */
  pushNote: (kind: NotificationKind) =>
    kind === "approval_rejected"
      ? t("session.notificationSettings.rejectionsOnly")
      : null,
  noMail: t("session.notificationSettings.noMail"),
  pushOff: t("session.notificationSettings.pushOff"),
  androidForceStop: t("session.notificationSettings.androidForceStop"),
  reset: t("session.notificationSettings.reset"),
  quietHours: t("session.notificationSettings.quietHours"),
  offShift: t("session.notificationSettings.offShift"),
  noCrew: t("session.notificationSettings.noCrew"),
  shift: (crew: string, shift: string, from: string, to: string) =>
    t("session.notificationSettings.shift", { crew, shift, from, to }),
  noShift: (crew: string) =>
    t("session.notificationSettings.noShift", { crew }),
  ownQuiet: t("session.notificationSettings.ownQuiet"),
  from: t("session.notificationSettings.from"),
  to: t("session.notificationSettings.to"),
  timeZone: (zone: string) =>
    t("session.notificationSettings.timeZone", { zone }),
  urgent: t("session.notificationSettings.urgent"),
  back: t("session.notificationSettings.back"),
  loading: t("session.notificationSettings.loading"),
  loadingLabel: t("session.notificationSettings.loadingLabel"),
  loadFailed: t("session.notificationSettings.loadFailed"),
  saveFailed: t("session.notificationSettings.saveFailed"),
  offline: t("session.notificationSettings.offline"),
  changed: t("session.notificationSettings.changed"),
  reload: t("session.notificationSettings.reload"),
  retry: t("session.notificationSettings.retry"),
  save: t("session.notificationSettings.save"),
  saving: t("session.notificationSettings.saving"),
  saved: t("session.notificationSettings.saved"),
  invalidHours: t("session.notificationSettings.invalidHours"),
  badTimeZone: t("session.notificationSettings.badTimeZone"),
  noAccess: t("session.notificationSettings.noAccess"),
};

const eventLabels: Record<NotificationKind, string> = {
  work_assigned: t("session.notificationSettings.events.assigned"),
  work_on_hold: t("session.notificationSettings.events.onHold"),
  work_moved_back: t("session.notificationSettings.events.movedBack"),
  work_cancelled: t("session.notificationSettings.events.cancelled"),
  recheck_reopened: t("session.notifications.what.recheckReopened"),
  work_reopened: t("session.notificationSettings.events.reopened"),
  work_rescheduled: t("session.notificationSettings.events.rescheduled"),
  breakdown_on_the_spot: t("session.notificationSettings.events.breakdown"),
  safety_on_the_spot: t("session.notificationSettings.events.safety"),
  priority_one_created: t("session.notificationSettings.events.priorityOne"),
  safety_procedure_waiting: t(
    "session.notifications.what.safetyProcedureWaiting",
  ),
  approval_waiting: t("session.notificationSettings.events.approvalsWaiting"),
  approval_upgrade_summary: t(
    "session.notificationSettings.events.approvalsWaiting",
  ),
  approval_approved: t("session.notificationSettings.events.approvalOutcome"),
  approval_rejected: t("session.notificationSettings.events.approvalOutcome"),
  approval_reassigned: t("session.notificationSettings.events.approvalOutcome"),
  document_needs_update: t("session.notificationSettings.events.document"),
  equipment_flagged: t("session.notifications.what.equipmentFlagged"),
  flag_handled: t("session.notifications.what.flagHandled"),
  request_waiting: t("session.notifications.what.requestWaiting"),
  request_decided: t("session.notifications.what.requestDecided"),
  requester_message: t("session.notifications.what.requesterMessage"),
  conflict_waiting: t("session.notifications.what.conflictWaiting"),
  review_entry_waiting: t("session.notifications.what.reviewEntryWaiting"),
  pm_cycle_outcome_recorded: t("session.pm.outcome_recorded"),
  mentioned: t("session.notificationSettings.events.mentioned"),
  work_commented: t("session.notificationSettings.events.commented"),
  work_due: t("session.notificationSettings.events.due"),
  pm_work_order_created: t("session.notifications.what.pmWorkOrderCreated"),
  pm_work_orders_summary: t("session.notificationSettings.events.pmSummary"),
  home_default_changed: t("session.notifications.what.homeDefaultChanged"),
  meter_reading_recorded: t("session.meter.recorded"),
  meter_reading_flagged: t("session.meter.flagged"),
  meter_reading_confirmed: t("session.meter.confirmed"),
  meter_reading_voided: t("session.meter.voided"),
  agent_added: t("session.notifications.what.agentAdded"),
  agent_key_issued: t("session.notifications.what.agentKeyIssued"),
  agent_key_revoked: t("session.notifications.what.agentKeyRevoked"),
  agent_proposal_made: t("session.notifications.what.agentProposalMade"),
  agent_proposal_decided: t("session.notifications.what.agentProposalDecided"),
  agent_grant_given: t("session.notifications.what.agentGrantGiven"),
  agent_grant_removed: t("session.notifications.what.agentGrantRemoved"),
  agent_read_only_on: t("session.notifications.what.agentReadOnlyOn"),
  agent_read_only_off: t("session.notifications.what.agentReadOnlyOff"),
  part_created: t("session.notifications.what.partCreated"),
  part_placed: t("session.notifications.what.partPlaced"),
  pm_part_linked: t("session.notifications.what.pmPartLinked"),
  part_fit_linked: t("session.notifications.what.partFitLinked"),
  part_fit_removed: t("session.notifications.what.partFitRemoved"),
  stock_below_minimum: t("session.notifications.what.stockBelowMinimum"),
  purchase_request_needs_approval: t(
    "session.notifications.what.purchaseRequestNeedsApproval",
  ),
  purchase_request_decided: t(
    "session.notifications.what.purchaseRequestDecided",
  ),
  purchase_order_changed: t("session.notifications.what.purchaseOrderChanged"),
  purchase_plan_changed: t("session.notifications.what.purchasePlanChanged"),
  vendor_created: t("session.notifications.what.vendorCreated"),
  part_vendor_updated: t("session.notifications.what.partVendorUpdated"),
  part_opening_balance_posted: t(
    "session.notifications.what.partOpeningBalancePosted",
  ),
  work_parts_reserved: t("session.notifications.what.workPartsReserved"),
  work_parts_moved: t("session.notifications.what.workPartsMoved"),
  serial_spare_inspection_failed: t(
    "session.notifications.what.serialSpareInspectionFailed",
  ),
  work_parts_short: t("session.notifications.what.workPartsShort"),
  work_parts_issued: t("session.notifications.what.workPartsIssued"),
  work_parts_returned: t("session.notifications.what.workPartsReturned"),
  part_issued: t("session.notifications.what.partIssued"),
  part_returned: t("session.notifications.what.partReturned"),
  work_parts_picked: t("session.notifications.what.workPartsPicked"),
  part_transfer_dispatched: t(
    "session.notifications.what.part_transfer_dispatched",
  ),
  part_transfer_received: t(
    "session.notifications.what.part_transfer_received",
  ),
  part_transfer_rate_recorded: t(
    "session.notifications.what.part_transfer_rate_recorded",
  ),
  work_parts_kit_ready: t("session.notifications.what.workPartsKitReady"),
  report_ready: t("session.notifications.what.reportReady"),
  report_failed: t("session.notifications.what.reportFailed"),
  report_export_ready: t("session.notifications.what.reportExportReady"),
  report_export_failed: t("session.notifications.what.reportExportFailed"),
  work_order_created: t("session.notifications.what.workOrderCreated"),
  work_order_status_moved: t("session.notifications.what.workOrderStatusMoved"),
  asset_created: t("session.notifications.what.assetCreated"),
  asset_changed: t("session.notifications.what.assetChanged"),
  location_created: t("session.notifications.what.locationCreated"),
  location_changed: t("session.notifications.what.locationChanged"),
  pm_created: t("session.notifications.what.pmCreated"),
  pm_changed: t("session.notifications.what.pmChanged"),
  automation_rule_notice: t("session.notifications.what.automationRule"),
  automation_rule_paused: t("session.notifications.what.automationRulePaused"),
  purchase_suggested: t("session.notifications.what.purchaseSuggested"),
};

export function notificationEventLabel(kind: NotificationKind): string {
  return eventLabels[kind];
}

/** Render the server's current reason and unread held count, even while editing. */
export function notificationQuietLine(
  view: MyNotificationSettings,
  siteZone: string,
): string {
  if (view.push_mode === "off")
    return t("session.notificationSettings.quietWhenOff");
  const { quiet, until, held } = view.now;
  const zone =
    quiet === "own_hours" ? (view.quiet?.time_zone ?? siteZone) : siteZone;
  const time = until
    ? new Intl.DateTimeFormat(undefined, {
        timeZone: zone,
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;
  const end = until && time ? time.format(new Date(until)) : null;
  const status =
    quiet === null
      ? t("session.notificationSettings.nowActive")
      : quiet === "off_shift"
        ? end
          ? t("session.notificationSettings.nowOffShiftUntil", { time: end })
          : t("session.notificationSettings.nowOffShift")
        : end
          ? t("session.notificationSettings.nowQuietUntil", { time: end })
          : t("session.notificationSettings.nowQuiet");
  return `${status} ${t("session.notificationSettings.held", { count: held })}`;
}
