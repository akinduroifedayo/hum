import type { Catalog } from "../../index.ts";

// English words for the server surface, keyed "server.<area>.<what>". Keys never
// change meaning: give changed words a new key so translations can't go stale.
export const server = {
  "server.audit-columns.workOrder.unplanned": "Started on the spot",
  "server.request-suggestions.duplicateReason.asset":
    "Same asset. Both mention {shared}.",
  "server.request-suggestions.duplicateReason.location":
    "Same location. Both mention {shared}.",
  "server.audit.draftValue.followUp": "New work order: {title}",
  "server.audit.draftValue.notUsed": "Not used",
  "server.audit.draftAction.dismissed": "AI draft dismissed",
  "server.audit.draftAction.forWhom": " for {name}",
  "server.audit.draftAction.fieldConfirmed":
    "AI draft confirmed · {field}{forWhom}",
  "server.audit.draftAction.fieldEdited": "AI draft edited · {field}{forWhom}",
  "server.audit.draftAction.fieldDismissed":
    "AI draft dismissed · {field}{forWhom}",
  "server.audit.draftAction.decided": "AI draft decided",
  "server.week-draft.LEAD_WORDS.notWorker":
    "Pick a lead who can work at this site",
  "server.week-draft.LEAD_WORDS.twice": "The lead is already one of the others",
  "server.week-draft.REFUSAL_WORDS.work_order_status_changed":
    "No longer Planned",
  "server.week-draft.REFUSAL_WORDS.work_order_locked": "No longer Planned",
  "server.week-draft.REFUSAL_WORDS.work_order_shift_off":
    "The shift is off that day",
  "server.week-draft.REFUSAL_WORDS.work_order_shift_invalid":
    "Pick a shift that works on this day.",
  "server.week-draft.REFUSAL_WORDS.work_order_crew_invalid":
    "Pick a crew on this shift",
  "server.week-draft.REFUSAL_WORDS.work_order_needs_schedule":
    "Needs a day and shift",
  "server.week-draft.REFUSAL_WORDS.work_order_schedule_incomplete":
    "Needs a day and shift",
  "server.week-draft.createWeekDrafts.confirm.rows.reason":
    "Not found at this site",
  "server.week-draft.createWeekDrafts.confirm.rows.reason.2":
    "Changed since the draft",
  "server.week-draft.createWeekDrafts.confirm.rows.reason.3":
    "Not in this week",
  "server.week-draft.createWeekDrafts.confirm.refuse.reason":
    "Hum refused this placement",
  "server.audit.CLASHED": "Two values clashed",
  "server.audit.clashField.name": "Field",
  "server.audit.notedFields.after": "Cleared",
  "server.audit.nameplateFields.typeValue": "Yes",
  "server.audit.nameplateFields.typeValue.2": "No",
  "server.audit.nameplateFields.named": "Field",
  "server.audit.nameplateFields.name": "Field",
  "server.audit.fieldsOf.name": "Access",
  "server.audit.fieldsOf.before": "Active",
  "server.audit.fieldsOf.before.2": "Access ended",
  "server.audit.fieldsOf.after": "Access ended",
  "server.audit.fieldsOf.after.2": "Active",
  "server.audit.fieldsOf.name.2": "Archived",
  "server.audit.fieldsOf.name.3": "Removed",
  "server.audit.fieldsOf.before.3": "No",
  "server.audit.fieldsOf.before.4": "Yes",
  "server.audit.fieldsOf.after.3": "Yes",
  "server.audit.fieldsOf.after.4": "No",
  "server.audit.readinessFields.name": "Note",
  "server.audit.readinessAction": "Readiness checks changed",
  "server.audit.readinessAction.2": "Readiness check marked met",
  "server.audit.readinessAction.3": "Readiness check set back to not met",
  "server.audit.flagFields.after": "Removed",
  "server.audit.flagFields.after.2": "Replaced",
  "server.audit.flagFields.after.3": "Added",
  "server.audit.flagFields.after.4": "Withdrawn by {value}",
  "server.audit.priorityFields.name": "{urgencyLabels} · Crit {level}",
  "server.audit.priorityFields.before": "Priority {before}",
  "server.audit.priorityFields.after": "Priority {after}",
  "server.audit.priorityFields.name.2": "Priority {p} finish within",
  "server.audit.closeOutSettingFields.ruleText": "Nothing required",
  "server.audit.closeOutSettingFields.ruleText.2": "Close automatically",
  "server.audit.closeOutSettingFields.ruleName": "{type} close-out",
  "server.audit.closeOutSettingFields.pickName": "{type} {field}",
  "server.audit.closeOutSettingFields.state": "{name} (retired)",
  "server.audit.holdReasonFields.state": "{name} (retired)",
  "server.audit.holdReasonFields.name": "Hold reason",
  "server.audit.onOff": "Off",
  "server.audit.onOff.2": "On",
  "server.audit.aiFields.name": "API key",
  "server.audit.aiFields.name.2": "Access token",
  "server.audit.aiFields.after": "Replaced",
  "server.audit.EVENT_ACTIONS.created": "Work order created",
  "server.audit.EVENT_ACTIONS.moved": "Status changed",
  "server.audit.EVENT_ACTIONS.moved_back": "Moved back one status",
  "server.audit.EVENT_ACTIONS.cancelled": "Work order cancelled",
  "server.audit.EVENT_ACTIONS.closed": "Work order closed",
  "server.audit.EVENT_ACTIONS.reopened": "Work order reopened",
  "server.audit.EVENT_ACTIONS.priority_changed": "Priority changed",
  "server.audit.EVENT_ACTIONS.held": "Put on hold",
  "server.audit.EVENT_ACTIONS.resumed": "Resumed",
  "server.audit.EVENT_ACTIONS.hold_undone": "Hold undone",
  "server.audit.EVENT_ACTIONS.state": "State changed",
  "server.audit.EVENT_ACTIONS.move": "Moved",
  "server.audit.EVENT_ACTIONS.retire": "Retired",
  "server.audit.EVENT_ACTIONS.restore": "Restored",
  "server.audit.EVENT_ACTIONS.moved_with_parent": "Moved with its parent",
  "server.audit.EVENT_ACTIONS.moved_up": "Moved up",
  "server.audit.EVENT_ACTIONS.retired_with_parent": "Retired with its parent",
  "server.audit.actionOf": "Work order closed automatically",
  "server.audit.actionOf.3": "Day and shift set",
  "server.audit.actionOf.4": "Lead and others set",
  "server.audit.actionOf.5": "Assigned and scheduled",
  "server.audit.actionOf.6": "Flag raised",
  "server.audit.actionOf.7": "Asset added from flag",
  "server.audit.actionOf.8": "Flag attached",
  "server.audit.actionOf.9": "Flag withdrawn",
  "server.audit.actionOf.10": "Flag dismissed",
  "server.audit.actionOf.11": "Flag edited",
  "server.audit.actionOf.12": "Request approved into this work order",
  "server.audit.actionOf.13": "Request merged into this work order",
  "server.audit.actionOf.14": "Request rejected",
  "server.audit.actionOf.what": "Recording",
  "server.audit.actionOf.what.2": "Photo",
  "server.audit.actionOf.15": "{what} added",
  "server.audit.actionOf.16": "{what} deleted",
  "server.audit.actionOf.17": "{what} cleared after the time the site keeps it",
  "server.audit.actionOf.18": "Marked missing",
  "server.audit.actionOf.19": "Arrived, mark cleared",
  "server.audit.actionOf.20": "{what} uploaded and verified",
  "server.audit.actionOf.21": "Work instruction added",
  "server.audit.actionOf.22": "Document added",
  "server.audit.actionOf.23": "Document archived",
  "server.audit.actionOf.24": "Work order moved to version {issued_number}",
  "server.audit.actionOf.25": "Issued with version {issued_number}",
  "server.audit.actionOf.26": "Kept on phones",
  "server.audit.actionOf.27": "No longer kept on phones",
  "server.audit.actionOf.28": "Document edited",
  "server.audit.actionOf.29": "New version upload started",
  "server.audit.actionOf.30": "Version uploaded and verified",
  "server.audit.actionOf.31": "Safety procedure approved",
  "server.audit.actionOf.32": "Version edited",
  "server.audit.actionOf.33": "Marked Needs update",
  "server.audit.actionOf.34": "Needs update settled by a new version",
  "server.audit.actionOf.35": "Note edited",
  "server.audit.actionOf.36": "Downloaded QR label PDF",
  "server.audit.actionOf.37": "Opened QR labels to share",
  "server.audit.actionOf.38": "Opened QR labels for print",
  "server.audit.actionOf.39": "Archived",
  "server.audit.actionOf.40": "Brought back",
  "server.audit.actionOf.41": "Added to the site",
  "server.audit.actionOf.guestInvited":
    "Invited as a contractor guest at {siteName}",
  "server.audit.actionOf.guestEnded": "Guest access ended by Hum",
  "server.audit.actionOf.guestEndDateChanged": "Guest end date changed",
  "server.audit.actionOf.42": "Removed from the site",
  "server.audit.actionOf.43": "Roles changed at {siteName}",
  "server.audit.actionOf.44": "Added to {organisationName}",
  "server.audit.actionOf.45": "Access ended",
  "server.audit.actionOf.46": "Access restored",
  "server.audit.actionOf.47": "Company role changed",
  "server.audit.loginAction.unlocked": "Sign-in unlocked",
  "server.audit.loginAction.invited": "Invite link copied",
  "server.audit.loginAction.resetLink": "Reset link copied",
  "server.audit.loginAction.passwordReset": "Password set from a reset link",
  "server.audit.loginAction.emailChanged": "Email changed",
  "server.audit.actionOf.53": "Sign-in locked after 10 wrong tries",
  "server.audit.actionOf.54": "AI settings changed",
  "server.audit.actionOf.55": "Work priority changed",
  "server.audit.actionOf.56": "Hold reasons changed",
  "server.audit.actionOf.57": "Downtime recorded",
  "server.audit.actionOf.58": "Downtime corrected",
  "server.audit.actionOf.59": "Asset restarted",
  "server.audit.actionOf.60": "Close-out settings changed",
  "server.audit.actionOf.61": "Week locked",
  "server.audit.actionOf.62": "Week unlocked",
  "server.audit.actionOf.63": "Close-out confirmed for {confirmed_for_name}",
  "server.audit.actionOf.64": "Close-out confirmed",
  "server.audit.actionOf.65": "Close-out edited",
  "server.audit.actionOf.66": "Checklist step added from a template",
  "server.audit.actionOf.67": "Checklist step added",
  "server.audit.actionOf.68": "Checklist step removed",
  "server.audit.actionOf.69": "Checklist steps reordered",
  "server.audit.actionOf.70": "Checklist step edited",
  "server.audit.actionOf.71": "Checklist result recorded",
  "server.audit.actionOf.72": "Checklist signed off",
  "server.audit.actionOf.73": "Checklist template saved",
  "server.audit.actionOf.74": "Checklist template retired",
  "server.audit.actionOf.75": "Checklist template brought back",
  "server.audit.actionOf.76": "Checklist template edited",
  "server.audit.actionOf.onHold": " · logged while on hold",
  "server.audit.actionOf.77": "Timer started{onHold}",
  "server.audit.actionOf.78": "Time added{onHold}",
  "server.audit.actionOf.79": "Timer stopped by On hold",
  "server.audit.actionOf.80": "Timer paused for another work order{onHold}",
  "server.audit.actionOf.81": "Timer stopped by Complete",
  "server.audit.actionOf.82": "Timer stopped{onHold}",
  "server.audit.actionOf.thing": "Shift",
  "server.audit.actionOf.thing.2": "Crew",
  "server.audit.actionOf.83": "{thing} added",
  "server.audit.actionOf.84": "{thing} archived",
  "server.audit.actionOf.85": "{thing} restored",
  "server.audit.actionOf.86": "{thing} changed",
  "server.audit.actionOf.87": "Late entry received",
  "server.audit.actionOf.88": "Late entry rejected",
  "server.audit.actionOf.89": "Late entry kept as note",
  "server.audit.actionOf.90": "Late entry accepted",
  "server.audit.actionOf.91": "Late entry opened again",
  "server.audit.actionOf.92": "Decision undone",
  "server.audit.actionOf.93": "Conflict opened",
  "server.audit.actionOf.94": "Conflict settled",
  "server.audit.actionOf.95": "Choice undone",
  "server.audit.actionOf.96": "Not applied change discarded",
  "server.audit.actionOf.97": "Corrected change resent",
  "server.audit.actionOf.98": "Choice not applied, settled first",
  "server.audit.actionOf.99": "Change not applied",
  "server.audit.actionOf.100": "Retired",
  "server.audit.actionOf.101": "Moved",
  "server.audit.actionOf.102": "State changed",
  "server.audit.actionOf.create": "Added",
  "server.audit.actionOf.remove": "Removed",
  "server.audit.actionOf.restore": "Restored",
  "server.audit.comments.messagePosted": "Message to the requester posted",
  "server.audit.comments.posted": "Comment posted",
  "server.audit.comments.edited": "Comment edited",
  "server.audit.comments.withdrawn": "Comment withdrawn",
  "server.audit.actorName": "Hum",
  "server.audit.actorName.2": "Unknown person",
  "server.audit.toView.action": "Added from a nameplate photo",
  "server.audit.toView.action.2": "Added in {location}",
  "server.audit.toView.name": "Unknown record",
  "server.audit.csvNameplateDecision.confirmed": "Confirmed",
  "server.audit.csvNameplateDecision.edited": "Edited",
  "server.audit.csvNameplateDecision.cleared": "Cleared",
  "server.audit.auditCsv.header": "When made ({timeZone})",
  "server.audit.auditCsv.header.2": "When made (UTC)",
  "server.audit.auditCsv.header.3": "Received by Hum ({timeZone})",
  "server.audit.auditCsv.header.4": "Received by Hum (UTC)",
  "server.audit.auditCsv.header.5": "Made offline",
  "server.audit.auditCsv.header.6": "Device clock ahead",
  "server.audit.auditCsv.header.7": "Source",
  "server.audit.auditCsv.header.8": "Run",
  "server.audit.auditCsv.header.9": "Who",
  "server.audit.auditCsv.header.10": "Role",
  "server.audit.auditCsv.header.11": "Email",
  "server.audit.auditCsv.header.12": "Record code",
  "server.audit.auditCsv.header.13": "Record name",
  "server.audit.auditCsv.header.14": "Change",
  "server.audit.auditCsv.header.15": "Field",
  "server.audit.auditCsv.header.16": "Was",
  "server.audit.auditCsv.header.17": "Now",
  "server.audit.auditCsv.header.18": "AI decision",
  "server.audit.auditCsv.header.19": "Reason",
  "server.audit.auditCsv.role": " (company)",
  "server.audit.auditCsv": "Yes",
  "server.audit.auditCsv.2": "No",
  "server.audit-columns.NOT_AVAILABLE": "Not available",
  "server.audit-columns.person.show": "Hum",
  "server.audit-columns.person.show.2": "Unknown person",
  "server.audit-columns.people.show": "None",
  "server.audit-columns.yesNo.show": "Yes",
  "server.audit-columns.yesNo.show.2": "No",
  "server.audit-columns.pick.show": "Other: {text}",
  "server.audit-columns.partsUsed.name": "Parts used",
  "server.audit-columns.partsUsed.show": "No parts used",
  "server.audit-columns.typeValues.name": "Type values",
  "server.audit-columns.typeValues.show.text": "Yes",
  "server.audit-columns.typeValues.show.text.2": "No",
  "server.audit-columns.typeValues.show": "Field",
  "server.audit-columns.extraFields.name": "Extra fields",
  "server.audit-columns.extraFields.show": "Kind: {fieldKindLabels}",
  "server.audit-columns.extraFields.show.2": "Name: {name}",
  "server.audit-columns.extraFields.show.3": "Unit: {unit}",
  "server.audit-columns.extraFields.show.4": "Options: {join}",
  "server.audit-columns.extraFields.show.5": "Yes",
  "server.audit-columns.extraFields.show.6": "No",
  "server.audit-columns.extraFields.show.7": "Required: {value}",
  "server.audit-columns.mainPhoto.name": "Main photo",
  "server.audit-columns.mainPhoto.show": "Image from Documents",
  "server.audit-columns.mainPhoto.show.2": "Work photo",
  "server.audit-columns.mainPhoto.show.3": "Work photo on {on}",
  "server.audit-columns.drawing.name": "Icon",
  "server.audit-columns.hours.name": "Estimated duration",
  "server.audit-columns.siteRoles.name": "Roles",
  "server.audit-columns.entered.name": "Entered",
  "server.audit-columns.REFUSALS.not_a_member": "Not a member of this site",
  "server.audit-columns.REFUSALS.unknown_table": "Not a record Hum syncs",
  "server.audit-columns.REFUSALS.op_not_allowed":
    "Not a change a device may make",
  "server.audit-columns.REFUSALS.not_allowed":
    "The role at this site didn’t allow this change",
  "server.audit-columns.REFUSALS.field_not_writable":
    "The role at this site didn’t allow this change",
  "server.audit-columns.REFUSALS.unknown_record":
    "The record is no longer available at this site",
  "server.audit-columns.REFUSALS.wrong_site":
    "The record is no longer available at this site",
  "server.audit-columns.REFUSALS.invalid":
    "Hum couldn’t accept what was entered",
  "server.audit-columns.REFUSALS.change_id_taken":
    "Already sent from another device",
  "server.audit-columns.REFUSALS.settled_first":
    "Settled first by someone else",
  "server.audit-columns.AUDIT_COLUMNS.asset.asset_type_id": "Asset type",
  "server.audit-columns.AUDIT_COLUMNS.asset.name": "Name",
  "server.audit-columns.AUDIT_COLUMNS.asset.code": "Code",
  "server.audit-columns.AUDIT_COLUMNS.asset.state": "State",
  "server.audit-columns.AUDIT_COLUMNS.asset.state.in_service": "In service",
  "server.audit-columns.AUDIT_COLUMNS.asset.state.out_of_service":
    "Out of service",
  "server.audit-columns.AUDIT_COLUMNS.asset.state.in_storage": "In storage",
  "server.audit-columns.AUDIT_COLUMNS.asset.state.retired": "Retired",
  "server.audit-columns.AUDIT_COLUMNS.asset.location_id": "Location",
  "server.audit-columns.AUDIT_COLUMNS.asset.parent_id": "Parent asset",
  "server.audit-columns.AUDIT_COLUMNS.asset.make": "Make",
  "server.audit-columns.AUDIT_COLUMNS.asset.model": "Model",
  "server.audit-columns.AUDIT_COLUMNS.asset.serial_number": "Serial number",
  "server.audit-columns.AUDIT_COLUMNS.asset.criticality": "Criticality",
  "server.audit-columns.AUDIT_COLUMNS.asset.requests_paused": "Requests paused",
  "server.audit-columns.AUDIT_COLUMNS.asset_type.name": "Name",
  "server.audit-columns.AUDIT_COLUMNS.asset_type.defaults": "Defaults",
  "server.audit-columns.AUDIT_COLUMNS.equipment_flag.name": "Name",
  "server.audit-columns.AUDIT_COLUMNS.equipment_flag.location_id": "Location",
  "server.audit-columns.AUDIT_COLUMNS.equipment_flag.near_asset_id":
    "Found on or near",
  "server.audit-columns.AUDIT_COLUMNS.equipment_flag.note": "Note",
  "server.audit-columns.AUDIT_COLUMNS.equipment_flag.photo_id": "Photo",
  "server.audit-columns.AUDIT_COLUMNS.equipment_flag.status": "Status",
  "server.audit-columns.AUDIT_COLUMNS.equipment_flag.status.waiting": "Waiting",
  "server.audit-columns.AUDIT_COLUMNS.equipment_flag.status.added": "Added",
  "server.audit-columns.AUDIT_COLUMNS.equipment_flag.status.dismissed":
    "Dismissed",
  "server.audit-columns.AUDIT_COLUMNS.equipment_flag.asset_id": "Asset",
  "server.audit-columns.AUDIT_COLUMNS.equipment_flag.photo_on_asset":
    "Photo kept on the asset",
  "server.audit-columns.AUDIT_COLUMNS.equipment_flag.reason": "Reason",
  "server.audit-columns.AUDIT_COLUMNS.equipment_flag.withdrawn": "Reason",
  "server.audit-columns.AUDIT_COLUMNS.label_print.size": "Size",
  "server.audit-columns.AUDIT_COLUMNS.label_print.size.small": "Small sticker",
  "server.audit-columns.AUDIT_COLUMNS.label_print.size.standard":
    "Standard label",
  "server.audit-columns.AUDIT_COLUMNS.label_print.size.sheet":
    "Office printer sheet",
  "server.audit-columns.AUDIT_COLUMNS.label_print.stock": "Paper stock",
  "server.audit-columns.AUDIT_COLUMNS.label_print.stock.avery_5163":
    "Avery 5163 · Letter",
  "server.audit-columns.AUDIT_COLUMNS.label_print.stock.avery_l7173":
    "Avery L7173 · A4",
  "server.audit-columns.AUDIT_COLUMNS.label_print.label_count": "Labels",
  "server.audit-columns.AUDIT_COLUMNS.location.parent_id": "Parent location",
  "server.audit-columns.AUDIT_COLUMNS.location.name": "Name",
  "server.audit-columns.AUDIT_COLUMNS.location.code": "Code",
  "server.audit-columns.AUDIT_COLUMNS.location.requests_paused":
    "Requests paused",
  "server.audit-columns.AUDIT_COLUMNS.login.email": "Email",
  "server.audit-columns.AUDIT_COLUMNS.login.kind": "Login",
  "server.audit-columns.AUDIT_COLUMNS.login.kind.staff": "Staff",
  "server.audit-columns.AUDIT_COLUMNS.login.kind.guest": "Guest",
  "server.audit-columns.AUDIT_COLUMNS.site_guest.ends_on": "Guest access ends",
  "server.audit-columns.AUDIT_COLUMNS.site_guest.ended_reason":
    "Why guest access ended",
  "server.audit-columns.AUDIT_COLUMNS.site_guest.ended_reason.end_date":
    "End date passed",
  "server.audit-columns.AUDIT_COLUMNS.site_guest.ended_reason.last_work_closed":
    "Their last assigned work order was closed",
  "server.audit-columns.AUDIT_COLUMNS.organisation.name": "Name",
  "server.audit-columns.AUDIT_COLUMNS.organisation.units": "Units",
  "server.audit-columns.AUDIT_COLUMNS.organisation.units.us": "US",
  "server.audit-columns.AUDIT_COLUMNS.organisation.units.metric": "Metric",
  "server.audit-columns.AUDIT_COLUMNS.organisation.push_from_server":
    "Push from this server",
  "server.audit-columns.AUDIT_COLUMNS.organisation.push_from_server.fetch":
    "Fetch text from this server",
  "server.audit-columns.AUDIT_COLUMNS.organisation.push_from_server.sealed":
    "Sealed text",
  "server.audit-columns.AUDIT_COLUMNS.organisation.push_from_server.off": "Off",
  "server.audit-columns.AUDIT_COLUMNS.person.name": "Name",
  "server.audit-columns.AUDIT_COLUMNS.person.company_role": "Company role",
  "server.audit-columns.AUDIT_COLUMNS.site.name": "Name",
  "server.audit-columns.AUDIT_COLUMNS.site.time_zone": "Time zone",
  "server.audit-columns.AUDIT_COLUMNS.site.currency": "Currency",
  "server.audit-columns.AUDIT_COLUMNS.site.code": "Code",
  "server.audit-columns.AUDIT_COLUMNS.site.max_file_bytes": "Largest file",
  "server.audit-columns.AUDIT_COLUMNS.site.recording_keep": "Keep recordings",
  "server.audit-columns.AUDIT_COLUMNS.site.recording_keep.days":
    "For a number of days",
  "server.audit-columns.AUDIT_COLUMNS.site.recording_keep.forever": "For good",
  "server.audit-columns.AUDIT_COLUMNS.site.recording_keep.until_confirmed":
    "Until the draft is confirmed",
  "server.audit-columns.AUDIT_COLUMNS.site.recording_keep_days":
    "Days to keep recordings",
  "server.audit-columns.AUDIT_COLUMNS.site.request_sign_in_required":
    "Require sign-in for requests",
  "server.audit-columns.AUDIT_COLUMNS.site.request_limit_per_code":
    "Requests per QR code an hour",
  "server.audit-columns.AUDIT_COLUMNS.site.request_limit_per_device":
    "Requests per device an hour",
  "server.audit-columns.AUDIT_COLUMNS.site.request_photo_limit":
    "Photos per request",
  "server.audit-columns.AUDIT_COLUMNS.site_ai_setting.mode": "AI mode",
  "server.audit-columns.AUDIT_COLUMNS.site_ai_setting.profile_label":
    "AI provider",
  "server.audit-columns.AUDIT_COLUMNS.site_ai_setting.secret_replaced_at":
    "API key",
  "server.audit-columns.AUDIT_COLUMNS.site_ai_setting.features": "AI features",
  "server.audit-columns.AUDIT_COLUMNS.site_priority_setting.priority_table":
    "Priority matrix",
  "server.audit-columns.AUDIT_COLUMNS.site_priority_setting.targets":
    "Target finish times",
  "server.audit-columns.AUDIT_COLUMNS.site_hold_reasons.reasons":
    "Hold reasons",
  "server.audit-columns.AUDIT_COLUMNS.site_closeout_setting.rules":
    "Close-out fields",
  "server.audit-columns.AUDIT_COLUMNS.site_closeout_setting.lists":
    "Problem, cause and remedy lists",
  "server.audit-columns.AUDIT_COLUMNS.site_shift.name": "Name",
  "server.audit-columns.AUDIT_COLUMNS.site_shift.start_time": "Starts",
  "server.audit-columns.AUDIT_COLUMNS.site_shift.end_time": "Ends",
  "server.audit-columns.AUDIT_COLUMNS.site_shift.rotation_kind": "Rotation",
  "server.audit-columns.AUDIT_COLUMNS.site_shift.rotation_kind.weekly":
    "Same days each week",
  "server.audit-columns.AUDIT_COLUMNS.site_shift.rotation_kind.cycle":
    "Repeating cycle",
  "server.audit-columns.AUDIT_COLUMNS.site_shift.days_of_week.name": "Days",
  "server.audit-columns.AUDIT_COLUMNS.site_shift.cycle_pattern.name": "Cycle",
  "server.audit-columns.AUDIT_COLUMNS.site_shift.effective_on": "Takes effect",
  "server.audit-columns.AUDIT_COLUMNS.site_shift.archived_at": "Archived",
  "server.audit-columns.AUDIT_COLUMNS.planner_week.week_start.name": "Week",
  "server.audit-columns.AUDIT_COLUMNS.planner_week.locked": "Locked",
  "server.audit-columns.AUDIT_COLUMNS.planner_week.locked_at": "Locked at",
  "server.audit-columns.AUDIT_COLUMNS.planner_week.locked_by": "Locked by",
  "server.audit-columns.AUDIT_COLUMNS.planner_week.unlocked_at": "Unlocked at",
  "server.audit-columns.AUDIT_COLUMNS.planner_week.unlocked_by": "Unlocked by",
  "server.audit-columns.AUDIT_COLUMNS.planner_week.unlock_reason":
    "Why it was unlocked",
  "server.audit-columns.AUDIT_COLUMNS.site_crew.name": "Name",
  "server.audit-columns.AUDIT_COLUMNS.site_crew.shift_id": "Default shift",
  "server.audit-columns.AUDIT_COLUMNS.site_crew.member_ids": "Members",
  "server.audit-columns.AUDIT_COLUMNS.site_crew.archived_at": "Archived",
  "server.audit-columns.AUDIT_COLUMNS.sync_change.original_reason":
    "Original reason",
  "server.audit-columns.AUDIT_COLUMNS.sync_change.reason": "Reason",
  "server.audit-columns.AUDIT_COLUMNS.sync_conflict.base_value": "Was",
  "server.audit-columns.AUDIT_COLUMNS.sync_conflict.server_value":
    "Value in Hum",
  "server.audit-columns.AUDIT_COLUMNS.sync_conflict.client_value":
    "Device value",
  "server.audit-columns.AUDIT_COLUMNS.sync_conflict.status": "Status",
  "server.audit-columns.AUDIT_COLUMNS.sync_conflict.status.open": "Open",
  "server.audit-columns.AUDIT_COLUMNS.sync_conflict.status.resolved": "Settled",
  "server.audit-columns.AUDIT_COLUMNS.sync_conflict.resolution": "Resolution",
  "server.audit-columns.AUDIT_COLUMNS.sync_conflict.resolution.server":
    "Kept the value in Hum",
  "server.audit-columns.AUDIT_COLUMNS.sync_conflict.resolution.device":
    "Kept the value from the device",
  "server.audit-columns.AUDIT_COLUMNS.sync_conflict.resolution.corrected":
    "Kept a corrected value",
  "server.audit-columns.AUDIT_COLUMNS.sync_conflict.resolution.accepted":
    "Accepted",
  "server.audit-columns.AUDIT_COLUMNS.sync_conflict.resolution.noted":
    "Kept as note",
  "server.audit-columns.AUDIT_COLUMNS.sync_conflict.resolution.rejected":
    "Rejected",
  "server.audit-columns.AUDIT_COLUMNS.sync_conflict.resolved_value": "Kept",
  "server.audit-columns.AUDIT_COLUMNS.sync_conflict.resolved_by": "Settled by",
  "server.audit-columns.AUDIT_COLUMNS.sync_conflict.resolved_at": "Settled",
  "server.audit-columns.AUDIT_COLUMNS.sync_conflict.late_reason": "Why late",
  "server.audit-columns.AUDIT_COLUMNS.sync_conflict.late_reason.retired":
    "After it was Retired",
  "server.audit-columns.AUDIT_COLUMNS.sync_conflict.late_reason.access_ended":
    "After access ended",
  "server.audit-columns.AUDIT_COLUMNS.sync_conflict.late_reason.closed":
    "After it was Closed",
  "server.audit-columns.AUDIT_COLUMNS.sync_conflict.late_reason.cancelled":
    "After it was Cancelled",
  "server.audit-columns.AUDIT_COLUMNS.sync_conflict.late_reason.completed":
    "Before the author saw it marked Complete",
  "server.audit-columns.AUDIT_COLUMNS.sync_conflict.late_reason.signed_off":
    "After the checklist was signed off",
  "server.audit-columns.AUDIT_COLUMNS.sync_conflict.reject_reason": "Reason",
  "server.audit-columns.AUDIT_COLUMNS.sync_conflict.late_was.name": "Was",
  "server.audit-columns.AUDIT_COLUMNS.media.kind": "Kind",
  "server.audit-columns.AUDIT_COLUMNS.media.kind.photo": "Photo",
  "server.audit-columns.AUDIT_COLUMNS.media.kind.recording": "Recording",
  "server.audit-columns.AUDIT_COLUMNS.media.byte_size": "Size",
  "server.audit-columns.AUDIT_COLUMNS.media.duration_ms.name": "Length",
  "server.audit-columns.AUDIT_COLUMNS.media.purge_reason": "Cleared",
  "server.audit-columns.AUDIT_COLUMNS.media.purge_reason.retention":
    "After the site's keep time",
  "server.audit-columns.AUDIT_COLUMNS.media.purge_reason.deleted": "Deleted",
  "server.audit-columns.AUDIT_COLUMNS.media.missing_reason": "Missing reason",
  "server.audit-columns.AUDIT_COLUMNS.comment.to_requester":
    "Message to the requester",
  "server.audit-columns.AUDIT_COLUMNS.comment_version.kind": "Version",
  "server.audit-columns.AUDIT_COLUMNS.comment_version.kind.post": "Posted",
  "server.audit-columns.AUDIT_COLUMNS.comment_version.kind.edit": "Edited",
  "server.audit-columns.AUDIT_COLUMNS.comment_version.kind.withdraw":
    "Withdrawn",
  "server.audit-columns.AUDIT_COLUMNS.comment_version.body": "Comment",
  "server.audit-columns.AUDIT_COLUMNS.document.kind": "Kind",
  "server.audit-columns.AUDIT_COLUMNS.document.kind.technical":
    "Technical document",
  "server.audit-columns.AUDIT_COLUMNS.document.kind.instruction":
    "Work instruction",
  "server.audit-columns.AUDIT_COLUMNS.document.title": "Title",
  "server.audit-columns.AUDIT_COLUMNS.document.safety": "Safety procedure",
  "server.audit-columns.AUDIT_COLUMNS.document.issued_version_id":
    "Issued version",
  "server.audit-columns.AUDIT_COLUMNS.document.keep_on_phones":
    "Keep on phones",
  "server.audit-columns.AUDIT_COLUMNS.document_version.approved_at": "Approved",
  "server.audit-columns.AUDIT_COLUMNS.document_version.number.name": "Version",
  "server.audit-columns.AUDIT_COLUMNS.document_version.file_name": "File",
  "server.audit-columns.AUDIT_COLUMNS.document_version.byte_size": "Size",
  "server.audit-columns.AUDIT_COLUMNS.document_note.note": "Note",
  "server.audit-columns.AUDIT_COLUMNS.asset_downtime.stopped_at": "Stopped",
  "server.audit-columns.AUDIT_COLUMNS.asset_downtime.restarted_at": "Restarted",
  "server.audit-columns.AUDIT_COLUMNS.asset_downtime.correction_reason":
    "Why it was corrected",
  "server.audit-columns.AUDIT_COLUMNS.work_order_closeout.problem": "Problem",
  "server.audit-columns.AUDIT_COLUMNS.work_order_closeout.cause": "Cause",
  "server.audit-columns.AUDIT_COLUMNS.work_order_closeout.remedy": "Remedy",
  "server.audit-columns.AUDIT_COLUMNS.work_order_closeout.note": "Note",
  "server.audit-columns.AUDIT_COLUMNS.work_order_closeout.confirmed_at":
    "Confirmed",
  "server.audit-columns.AUDIT_COLUMNS.work_order_closeout.confirmed_by":
    "Confirmed by",
  "server.audit-columns.AUDIT_COLUMNS.work_order_closeout.confirmed_for":
    "Confirmed for",
  "server.audit-columns.AUDIT_COLUMNS.work_order_closeout.confirm_reason":
    "Why they couldn't",
  "server.audit-columns.AUDIT_COLUMNS.work_order_closeout.confirm_note":
    "Reason",
  "server.audit-columns.AUDIT_COLUMNS.checklist_step.section": "Section",
  "server.audit-columns.AUDIT_COLUMNS.checklist_step.kind": "Step type",
  "server.audit-columns.AUDIT_COLUMNS.checklist_step.title": "Step",
  "server.audit-columns.AUDIT_COLUMNS.checklist_step.required": "Required",
  "server.audit-columns.AUDIT_COLUMNS.checklist_step.reading_min": "Lowest",
  "server.audit-columns.AUDIT_COLUMNS.checklist_step.reading_max": "Highest",
  "server.audit-columns.AUDIT_COLUMNS.checklist_step.reading_unit": "Unit",
  "server.audit-columns.AUDIT_COLUMNS.checklist_step.from_template_id":
    "From template",
  "server.audit-columns.AUDIT_COLUMNS.checklist_result.step_id": "Step",
  "server.audit-columns.AUDIT_COLUMNS.checklist_result.outcome": "Result",
  "server.audit-columns.AUDIT_COLUMNS.checklist_result.outcome.pass": "Pass",
  "server.audit-columns.AUDIT_COLUMNS.checklist_result.outcome.fail": "Fail",
  "server.audit-columns.AUDIT_COLUMNS.checklist_result.reading": "Reading",
  "server.audit-columns.AUDIT_COLUMNS.checklist_result.note": "Note",
  "server.audit-columns.AUDIT_COLUMNS.checklist_result.recorded_at": "Recorded",
  "server.audit-columns.AUDIT_COLUMNS.checklist_signoff.signed_at":
    "Signed off",
  "server.audit-columns.AUDIT_COLUMNS.checklist_template.name": "Template",
  "server.audit-columns.AUDIT_COLUMNS.checklist_template.steps.name": "Steps",
  "server.audit-columns.AUDIT_COLUMNS.checklist_template.steps.show":
    "{length} steps",
  "server.audit-columns.AUDIT_COLUMNS.checklist_template.retired_at": "Retired",
  "server.audit-columns.AUDIT_COLUMNS.work_order_time.person_id": "Whose time",
  "server.audit-columns.AUDIT_COLUMNS.work_order_time.kind": "Entry",
  "server.audit-columns.AUDIT_COLUMNS.work_order_time.kind.start":
    "Timer started",
  "server.audit-columns.AUDIT_COLUMNS.work_order_time.kind.stop":
    "Timer stopped",
  "server.audit-columns.AUDIT_COLUMNS.work_order_time.kind.manual":
    "Added by hand",
  "server.audit-columns.AUDIT_COLUMNS.work_order_time.started_at": "From",
  "server.audit-columns.AUDIT_COLUMNS.work_order_time.ended_at": "To",
  "server.audit-columns.AUDIT_COLUMNS.work_order_time.stop_reason":
    "Why it stopped",
  "server.audit-columns.AUDIT_COLUMNS.work_order_time.stop_reason.stopped_by_me":
    "Stopped by them",
  "server.audit-columns.AUDIT_COLUMNS.work_order_time.stop_reason.switched":
    "Switched to another work order",
  "server.audit-columns.AUDIT_COLUMNS.work_order_time.stop_reason.hold":
    "Put on hold",
  "server.audit-columns.AUDIT_COLUMNS.work_order_time.stop_reason.completed":
    "Completed",
  "server.audit-columns.AUDIT_COLUMNS.request.description": "Request",
  "server.audit-columns.AUDIT_COLUMNS.request.state": "Request state",
  "server.audit-columns.AUDIT_COLUMNS.request.state.sent": "Sent",
  "server.audit-columns.AUDIT_COLUMNS.request.state.approved": "Approved",
  "server.audit-columns.AUDIT_COLUMNS.request.state.merged": "Merged",
  "server.audit-columns.AUDIT_COLUMNS.request.state.rejected": "Rejected",
  "server.audit-columns.AUDIT_COLUMNS.request.reject_reason":
    "Reason the requester sees",
  "server.audit-columns.AUDIT_COLUMNS.request.suggestion_urgency_decision":
    "Hum’s urgency suggestion",
  "server.audit-columns.AUDIT_COLUMNS.request.suggestion_urgency_decision.accepted":
    "Accepted",
  "server.audit-columns.AUDIT_COLUMNS.request.suggestion_urgency_decision.edited":
    "Edited",
  "server.audit-columns.AUDIT_COLUMNS.request.suggestion_urgency_decision.rejected":
    "Rejected",
  "server.audit-columns.AUDIT_COLUMNS.request.suggestion_duplicate_decision":
    "Hum’s duplicate suggestion",
  "server.audit-columns.AUDIT_COLUMNS.request.suggestion_duplicate_decision.accepted":
    "Accepted",
  "server.audit-columns.AUDIT_COLUMNS.request.suggestion_duplicate_decision.edited":
    "Edited",
  "server.audit-columns.AUDIT_COLUMNS.request.suggestion_duplicate_decision.rejected":
    "Rejected",
  "server.audit-columns.AUDIT_COLUMNS.work_order.follow_up_of": "Follow-up of",
  "server.audit-columns.AUDIT_COLUMNS.work_order.follow_up_step_id":
    "Raised from step",
  "server.audit-columns.AUDIT_COLUMNS.work_order.code": "Code",
  "server.audit-columns.AUDIT_COLUMNS.work_order.asset_id": "Asset",
  "server.audit-columns.AUDIT_COLUMNS.work_order.location_id": "Location",
  "server.audit-columns.AUDIT_COLUMNS.work_order.title": "Title",
  "server.audit-columns.AUDIT_COLUMNS.work_order.work_type": "Work type",
  "server.audit-columns.AUDIT_COLUMNS.work_order.description": "Description",
  "server.audit-columns.AUDIT_COLUMNS.work_order.status": "Status",
  "server.audit-columns.AUDIT_COLUMNS.work_order.urgency": "Urgency",
  "server.audit-columns.AUDIT_COLUMNS.work_order.priority.name": "Priority",
  "server.audit-columns.AUDIT_COLUMNS.work_order.priority.show": "Priority {v}",
  "server.audit-columns.AUDIT_COLUMNS.work_order.readiness.name": "Readiness",
  "server.audit-columns.AUDIT_COLUMNS.work_order.readiness.show": "No checks",
  "server.audit-columns.AUDIT_COLUMNS.work_order.lead_id": "Lead",
  "server.audit-columns.AUDIT_COLUMNS.work_order.assignee_ids":
    "Other technicians",
  "server.audit-columns.AUDIT_COLUMNS.work_order.crew_id": "Crew",
  "server.audit-columns.AUDIT_COLUMNS.work_order.scheduled_day": "Day",
  "server.audit-columns.AUDIT_COLUMNS.work_order.scheduled_shift_id": "Shift",
  "server.audit-columns.AUDIT_COLUMNS.work_order.scheduled_start_time":
    "Start time",
  "server.audit.auditCsv.companyWide": "Company-wide",
  "server.audit-columns.AUDIT_COLUMNS.site.language":
    "Close-out draft language",
  "server.audit-columns.AUDIT_COLUMNS.closeout_draft.state": "AI draft",
  "server.audit-columns.AUDIT_COLUMNS.closeout_draft.state.drafting":
    "Drafting",
  "server.audit-columns.AUDIT_COLUMNS.closeout_draft.state.ready":
    "Waiting for a confirm",
  "server.audit-columns.AUDIT_COLUMNS.closeout_draft.state.failed":
    "Couldn't draft",
  "server.audit-columns.AUDIT_COLUMNS.closeout_draft.state.dismissed":
    "Dismissed",
  "server.audit-columns.AUDIT_COLUMNS.closeout_draft.state.confirmed":
    "Confirmed",
  "server.audit-columns.AUDIT_COLUMNS.closeout_ai_field.ai_value":
    "Hum’s draft",
  "server.audit-columns.AUDIT_COLUMNS.closeout_ai_field.saved_value": "Saved",
  "server.audit-columns.AUDIT_COLUMNS.closeout_ai_field.decided_for":
    "Confirmed for",
  "server.audit-columns.AUDIT_COLUMNS.closeout_ai_field.confirm_reason":
    "Why they couldn't",
  "server.audit-columns.AUDIT_COLUMNS.closeout_ai_field.confirm_note": "Reason",
  "server.audit-columns.AUDIT_COLUMNS.work_order.sub_type_id": "Sub-type",
  "server.database-login.databaseLoginProblem.reason": "is a superuser",
  "server.database-login.databaseLoginProblem.reason.2":
    "owns the schema, tables or functions in public (or is a member of a role that does)",
  "server.database-login.databaseLoginProblem.reason.3": "can create roles",
  "server.database-login.databaseLoginProblem":
    'Hum won\'t start: its database login "{login}" {reason}, so it could switch off the audit trail. ',
  "server.database-login.databaseLoginProblem.2":
    "Set DATABASE_URL to a login that is not a superuser and owns nothing, with only SELECT, INSERT and UPDATE on the tables and USAGE on the sequences. ",
  "server.database-login.databaseLoginProblem.3":
    'README.md, "Host Hum yourself", shows how.',
  "server.database-login.CAUSES.notAnswering.line":
    "the database at {at} did not answer, and Hum exits because it can't confirm its database login is safe. ",
  "server.database-login.CAUSES.notAnswering.line.2":
    "Check that PostgreSQL is running and that DATABASE_URL's host and port are right.",
  "server.database-login.CAUSES.unreadableUrl.line":
    "DATABASE_URL is not a connection URL it can read. Check it has the form postgres://login:password@host:port/database.",
  "server.database-login.CAUSES.wrongPassword.line":
    "the database at {at} refused the password for its login. Check the password in DATABASE_URL.",
  "server.database-login.CAUSES.loginRefused.line":
    "the database at {at} refused its login (the role doesn't exist or pg_hba.conf doesn't allow it). ",
  "server.database-login.CAUSES.loginRefused.line.2":
    "Check the login in DATABASE_URL and the server's pg_hba.conf.",
  "server.database-login.CAUSES.unknownDatabase.line":
    'the database "{database}" doesn\'t exist on {at}. ',
  "server.database-login.CAUSES.unknownDatabase.line.2":
    'Create it or fix the name in DATABASE_URL; README.md, "Host Hum yourself", shows how.',
  "server.database-login.CAUSES.stillStarting.line":
    "PostgreSQL at {at} is still starting up. Hum exits and should be restarted by its host; ",
  "server.database-login.CAUSES.stillStarting.line.2":
    'README.md, "Host Hum yourself", has the restart policy.',
  "server.database-login.databaseUnreachableMessage": "Hum won't start: {line}",
  "server.database-login.databaseUnreachableMessage.2":
    'Hum won\'t start: it could not check its database login on {at}, database "{database}" ({error}).',
  "server.audit-columns.labourHidden": "Hidden",
  "server.audit-columns.AUDIT_COLUMNS.site_labour_setting.open":
    "Labour cost open to everyone who reads the site",
  "server.audit-columns.AUDIT_COLUMNS.site_labour_setting.categories":
    "Time categories",
  "server.audit-columns.AUDIT_COLUMNS.labour_rate.kind": "Rate for",
  "server.audit-columns.AUDIT_COLUMNS.labour_rate.kind.person": "A person",
  "server.audit-columns.AUDIT_COLUMNS.labour_rate.kind.site_default":
    "Site default",
  "server.audit-columns.AUDIT_COLUMNS.labour_rate.kind.guest_default":
    "Default guest rate",
  "server.audit-columns.AUDIT_COLUMNS.labour_rate.person_id": "Person",
  "server.audit-columns.AUDIT_COLUMNS.labour_rate.rate": "Hourly rate",
  "server.audit-columns.AUDIT_COLUMNS.labour_rate.effective_from": "From",
  "server.audit-columns.AUDIT_COLUMNS.work_order_time_cost.person_id":
    "Whose time",
  "server.audit-columns.AUDIT_COLUMNS.work_order_time_cost.kind": "Cost entry",
  "server.audit-columns.AUDIT_COLUMNS.work_order_time_cost.kind.recorded":
    "Recorded",
  "server.audit-columns.AUDIT_COLUMNS.work_order_time_cost.kind.corrected":
    "Corrected",
  "server.audit-columns.AUDIT_COLUMNS.work_order_time_cost.rate": "Hourly rate",
  "server.audit-columns.AUDIT_COLUMNS.work_order_time_cost.category":
    "Time category",
  "server.audit-columns.AUDIT_COLUMNS.work_order_time_cost.reason": "Reason",
  "server.audit.labour.opened":
    "Labour cost opened to everyone who reads the site",
  "server.audit.labour.closed": "Labour cost closed to Managers and Admins",
  "server.audit.labour.categoriesChanged": "Time categories changed",
  "server.audit.labour.category": "{name} × {multiplier}",
  "server.audit.labour.categoryRetired": "{name} × {multiplier} (retired)",
  "server.audit.labour.categoryName": "Time category",
  "server.audit.labour.rateSet": "Labour rate set",
  "server.audit.labour.rateEnded": "Labour rate ended",
  "server.audit.labour.defaultRateSet": "Default labour rate set",
  "server.audit.labour.defaultRateEnded": "Default labour rate ended",
  "server.audit.labour.guestRateSet": "Default guest rate set",
  "server.audit.labour.guestRateEnded": "Default guest rate ended",
  "server.audit.labour.rate": "{rate} {currency} an hour",
  "server.audit.labour.noRate": "None from this day",
  "server.audit.labour.corrected": "Time category corrected",
  "server.audit-columns.AUDIT_COLUMNS.site_other_cost_setting.categories":
    "Other cost categories",
  "server.audit-columns.AUDIT_COLUMNS.work_order_other_cost.description":
    "Description",
  "server.audit-columns.AUDIT_COLUMNS.work_order_other_cost.amount": "Amount",
  "server.audit-columns.AUDIT_COLUMNS.work_order_other_cost.category":
    "Category",
  "server.audit-columns.AUDIT_COLUMNS.work_order_other_cost.receipt":
    "Receipt photo",
  "server.audit-columns.AUDIT_COLUMNS.work_order_other_cost.reason": "Reason",
  "server.audit.otherCost.categoryName": "Other cost category",
  "server.audit.otherCost.categoriesChanged": "Other cost categories changed",
  "server.audit.otherCost.added": "Other cost added",
  "server.audit.otherCost.corrected": "Other cost corrected",
  "server.audit.otherCost.receipt": "Attached",
  "server.labour.timeSheet.person": "Person",
  "server.labour.timeSheet.workOrder": "Work order",
  "server.labour.timeSheet.title": "Work order title",
  "server.labour.timeSheet.started": "Started ({timeZone})",
  "server.labour.timeSheet.ended": "Ended ({timeZone})",
  "server.labour.timeSheet.category": "Category",
  "server.labour.timeSheet.hours": "Hours",
  "server.labour.timeSheet.rate": "Rate ({currency} an hour)",
  "server.labour.timeSheet.multiplier": "Multiplier",
  "server.labour.timeSheet.cost": "Cost ({currency})",
  "server.labour.timeSheet.noRate": "No rate",
  "server.labour.timeSheet.yes": "Yes",
  "server.labour.timeSheet.no": "No",
} as const satisfies Catalog;
