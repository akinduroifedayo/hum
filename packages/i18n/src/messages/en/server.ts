import type { Catalog } from "../../index.ts";

// English words for the server surface, keyed "server.<area>.<what>". Keys never
// change meaning: give changed words a new key so translations can't go stale.
export const server = {
  "server.import.pmSchedule":
    "Hum found a title, an asset and a schedule in these rows. Imported PMs stay switched off.",
  "server.import.pmColumn":
    "Hum matched this heading to the PM schedule in the file.",
  "server.audit-columns.work_order.estimatedCost": "Estimated cost",
  "server.statusMove.checklist_not_signed":
    "The checklist isn’t signed off yet.",
  "server.statusMove.work_order_permit_not_met":
    "A person must meet the permit or lockout check before work starts.",
  "server.statusMove.work_order_closeout_no_checklist":
    "Attach a checklist before completing this work order.",
  "server.statusMove.work_order_closeout_incomplete":
    "Fill in the required close-out fields and checklist steps first.",
  "server.statusMove.work_order_closeout_unconfirmed":
    "Confirm the close-out before moving this work order.",
  "server.statusMove.work_order_media_uploading":
    "Wait for the files to finish uploading before closing this work order.",
  "server.statusMove.work_order_move_invalid":
    "This work order can’t move to that status from here.",
  "server.statusMove.work_order_hold_changed":
    "The hold changed. Check the current hold.",
  "server.statusMove.work_order_hold_reason_invalid":
    "Choose a current hold reason.",
  "server.statusMove.work_order_checkpoints_undecided":
    "Finish the route checkpoints first.",
  "server.statusMove.work_order_reason_required": "Give a reason for the move.",
  "server.audit.partReservation.created": "Part reservation made",
  "server.audit.partReservation.moved": "Part reservation moved here",
  "server.audit.partReservation.changed": "Part reservation changed",
  "server.audit.partReservation.stockReadiness": "Parts kitted from stock",
  "server.audit.partReservation.readinessChanged": "Parts kitted rechecked",
  "server.audit.partReservation.reserveOnly":
    "Reservations can meet Parts kitted",
  "server.audit.partReservation.kitReady": "Picked kit marked ready",
  "server.audit.partReservation.unplacedPlannedParts": "Unplaced planned parts",
  "server.audit.partReservation.nonStockPending": "Non-stock parts outstanding",
  "server.audit.purchases.servicesBooked": "Purchased services booked",
  "server.audit.partReservation.bin": "Part placement",
  "server.audit.partReservation.movedFrom": "Source reservation",
  "server.audit.partReservation.requested": "Required quantity",
  "server.audit.partReservation.picked": "Picked quantity",
  "server.audit.partReservation.reserved": "Reserved quantity",
  "server.audit.partReservation.shortage": "Shortage",
  "server.audit.partCount.recorded": "Count recorded",
  "server.audit.partCount.reversed": "Count reversed",
  "server.audit.stockTargets.changed": "Stock targets updated",
  "server.audit.stockTargets.minimum": "Minimum",
  "server.audit.stockTargets.maximum": "Maximum",
  "server.audit.partFill.filled": "Shortage filled from another job",
  "server.audit.partFill.quantity": "Quantity moved",
  "server.audit.partKit.picked": "Reserved parts picked to staging",
  "server.audit.partKit.markedReady": "Parts kit marked ready",
  "server.audit.partKit.readyCleared": "Parts kit sign-off cleared",
  "server.audit.partKit.stagingSpotChanged": "Kit staging spot updated",
  "server.audit.partKit.stagingSpot": "Staging spot",
  "server.audit.partKit.pickedQuantity": "Picked quantity",
  "server.audit.partKit.readyAt": "Kit marked ready at",
  "server.audit.partKit.readyBy": "Kit marked ready by",
  "server.backlog.definitionToPlan":
    "Backlog counts To plan and Planned work orders, and Scheduled work orders missing a day or shift. Each work order counts once. Labour hours are estimated duration × planned crew size, or the hours a planner set. Hum adds the exact hours, then rounds the total once to one decimal. Work orders with a missing estimate count as work orders but add no hours.",
  "server.workMovement.definition":
    "Unfinished work is To plan, Planned, Scheduled, In progress and On hold. A work order finishes when it moves to Complete, at the time on the device that moved it, so signing it off later changes nothing. Work that is reopened or moved back can finish again, and each finish counts. A request counts once it becomes a work order. Filters use each work order's details as they are now.",
  "server.backlog.countLimit": "Backlog limit, work orders",
  "server.backlog.countLimitValue": "At most {value}",
  "server.backlog.hoursLimit": "Backlog limit, labour hours",
  "server.backlog.hoursLimitValue": "At most {value} h",
  "server.reliability.downtime":
    "Downtime adds up the hours each asset was stopped within these dates, from its recorded stop and restart times. Stops that overlap on one asset count once. A stop with no restart yet counts up to now, or to the end of the dates if they are over.",
  "server.reliability.timeToRepair":
    "Time to repair (MTTR) is the average full length of the stops that restarted within these dates. Stops that overlap on one asset count as one stop. A stop with no restart yet is left out.",
  "server.reliability.timeBetweenStops":
    "Time between stops (MTBF) is the average recorded time from a restart to the next stop on the same asset, when that next stop falls within these dates. It is not verified running time. A gap that Hum could not record in full is left out.",
  "server.reliability.downtimeTarget": "Target: at most {value} hours a week.",
  "server.reliability.timeToRepairTarget": "Target: at most {value} hours.",
  "server.reliability.timeBetweenStopsTarget":
    "Target: at least {value} hours.",
  "server.cost.definition":
    "Cost adds labour, parts, services and other cost. Labour counts on the day the time started, stock parts on the day they were issued or returned, purchases on the day they were received, and other cost on the day it was spent. A return takes away what the issue cost. Timers still running don't count yet. Each charge counts once, including parts charged straight to an asset or a cost centre. Hum adds the exact amounts, then rounds the total once.",
  "server.cost.definitionExcludingLabour":
    "Cost excluding labour adds parts, services and other cost. Stock parts count on the day they were issued or returned, purchases on the day they were received, and other cost on the day it was spent. A return takes away what the issue cost. Each charge counts once, including parts charged straight to an asset or a cost centre. Hum adds the exact amounts, then rounds the total once.",
  "server.cost.target": "Target: at most {value} a month.",
  "server.targets.downtime": "Downtime target",
  "server.targets.downtimeValue": "At most {value} h a week",
  "server.approvalRules.on": "Approval rules on",
  "server.approvalRules.name": "Rule name",
  "server.approvalRules.position": "Place in the list",
  "server.approvalRules.enabled": "Switched on",
  "server.approvalRules.workType": "Work type",
  "server.approvalRules.costOver": "Estimated cost over",
  "server.approvalRules.location": "Location",
  "server.approvalRules.asset": "Asset",
  "server.approvalRules.approver": "Who decides",
  "server.approvalRules.approverRole": "Role that decides",
  "server.approvalRules.backup": "Backup",
  "server.approvalRules.forbidOwn": "Nobody approves their own request",
  "server.audit.approvalRule.added": "Approval rule “{rule}” added",
  "server.audit.approvalRule.removed": "Approval rule “{rule}” removed",
  "server.audit.approvalRule.moved": "Approval rule “{rule}” moved in the list",
  "server.audit.approvalRule.on": "Approval rule “{rule}” switched on",
  "server.audit.approvalRule.off": "Approval rule “{rule}” switched off",
  "server.audit.approvalRule.changed": "Approval rule “{rule}” changed",
  "server.audit.pmCoverageException.added": "PM coverage exception added",
  "server.audit.pmCoverageException.changed":
    "PM coverage exception reason changed",
  "server.audit.pmCoverageException.withdrawn":
    "PM coverage exception withdrawn",
  "server.audit.pmCoverageException.reason": "Why no PM covers it",
  "server.audit.automationRule.added": "Automation rule “{rule}” added",
  "server.audit.automationRule.removed": "Automation rule “{rule}” removed",
  "server.audit.automationRule.moved":
    "Automation rule “{rule}” moved in the list",
  "server.audit.automationRule.on": "Automation rule “{rule}” switched on",
  "server.audit.automationRule.resumed": "Automation rule “{rule}” resumed",
  "server.audit.automationRule.paused": "Automation rule “{rule}” paused",
  "server.audit.automationRule.pausedByHum":
    "Automation rule “{rule}” paused by Hum",
  "server.audit.automationRule.changed": "Automation rule “{rule}” changed",
  "server.audit.ruleDraft.accepted": "Rule draft confirmed as drafted",
  "server.audit.ruleDraft.edited": "Rule draft confirmed with changes",
  "server.audit.ruleDraft.rejected": "Rule draft rejected",
  "server.ruleDrafts.rule": "Automation rule",
  "server.ruleDrafts.edited": "Changed from the draft",
  "server.ruleDrafts.unsettled": "Left open by the draft",
  "server.ruleDrafts.words": "Words it didn’t use",
  "server.ruleDrafts.name": "Drafted name",
  "server.ruleDrafts.event": "Drafted event",
  "server.ruleDrafts.conditions": "Drafted conditions",
  "server.ruleDrafts.actions": "Drafted actions",
  "server.audit.byRule": "{did} by rule “{rule}”",
  "server.automationRules.did.notify": "Notice raised",
  "server.automationRules.did.lead": "Lead filled in",
  "server.automationRules.did.crew": "Crew filled in",
  "server.automationRules.did.subType": "Sub-type filled in",
  "server.automationRules.did.readiness": "Readiness checks chosen",
  "server.automationRules.did.checklist": "Checklist added",
  "server.automationRules.did.raised": "Work order raised",
  "server.automationRules.did.matchedAgain": "Matched again",
  "server.automationRules.did.suggestPurchase": "Purchase request suggested",
  "server.automationRules.did.call": "Call to {name} queued",
  "server.automationRules.did.callUnnamed": "Webhook call queued",
  "server.automationRules.notCalled.unnamed": "A webhook wasn’t called.",
  "server.automationRules.notCalled.paused":
    "{name} wasn’t called: it is paused.",
  "server.automationRules.notCalled.off":
    "{name} wasn’t called: it is switched off.",
  "server.automationRules.notCalled.removed":
    "{name} wasn’t called: it was removed.",
  "server.automationRules.notCalled.noAccess":
    "{name} wasn’t called: its account can’t see this record.",
  "server.automationRules.notCalled.workspace":
    "{name} wasn’t called: this workspace can’t send anything now.",
  "server.automationRules.notCalled.noSecret":
    "{name} wasn’t called: it has no signing secret.",
  "server.automationRules.notCalled.secretUnavailable":
    "{name} wasn’t called: Hum couldn’t read its signing secret.",
  "server.automationRules.notCalled.changed":
    "{name} wasn’t called: its account or role was changing.",
  "server.automationRules.callUnconfirmedAtStop":
    "Hum couldn’t confirm the call to {name} before automatic retries stopped.",
  "server.automationRules.callUnconfirmedAtStop.unnamed":
    "Hum couldn’t confirm a webhook call before automatic retries stopped.",
  "server.automationRules.callNotRetried":
    "Hum couldn’t confirm the call to {name}. Hum won’t retry it automatically.",
  "server.automationRules.callNotRetried.unnamed":
    "Hum couldn’t confirm a webhook call. Hum won’t retry it automatically.",
  "server.automationRules.name": "Rule name",
  "server.automationRules.position": "Place in the list",
  "server.automationRules.event": "Event",
  "server.automationRules.conditions": "If all of these match",
  "server.automationRules.everyTime": "Every time this happens at this site",
  "server.automationRules.condition": "{label}: {value}",
  "server.automationRules.condition.work_type": "Work type",
  "server.automationRules.condition.sub_type": "Work sub-type",
  "server.automationRules.condition.priority": "Priority",
  "server.automationRules.condition.urgency": "Urgency",
  "server.automationRules.condition.asset": "Asset",
  "server.automationRules.condition.asset_type": "Asset type",
  "server.automationRules.condition.location": "Location",
  "server.automationRules.condition.criticality": "Criticality",
  "server.automationRules.condition.crew": "Crew",
  "server.automationRules.condition.shift": "Shift",
  "server.automationRules.condition.raised_by": "Raised by",
  "server.automationRules.condition.title_words": "Words in the title",
  "server.automationRules.condition.reading": "Reading",
  "server.automationRules.anyHours": "any hours meter",
  "server.automationRules.anyCounter": "any counter",
  "server.automationRules.over": "{meter} over {limit} {unit}",
  "server.automationRules.under": "{meter} under {limit} {unit}",
  "server.automationRules.actions": "Then",
  "server.automationRules.tell": "Tell {who}",
  "server.automationRules.fillLead": "Fill in the lead: {name}",
  "server.automationRules.fillCrew": "Fill in the crew: {name}",
  "server.automationRules.fillSubType": "Fill in the sub-type: {name}",
  "server.automationRules.chooseReadiness": "Choose readiness checks: {checks}",
  "server.automationRules.useChecklist": "Use the checklist: {name}",
  "server.automationRules.raise":
    "Raise a work order: “{title}”, {type}, {urgency}",
  "server.automationRules.every": "every {role}",
  "server.automationRules.suggestPurchase":
    "Suggest a purchase request for {quantity} × {part}",
  "server.automationRules.call": "Call {name}",
  "server.automationRules.callUnnamed": "Call a webhook",
  "server.automationRules.author": "Author",
  "server.automationRules.why": "Why",
  "server.automationRules.why.too_many_runs":
    "It ran more than 100 times in an hour.",
  "server.automationRules.why.author_gone":
    "Its author can’t build rules here any more.",
  "server.targets.timeToRepair": "Time to repair target",
  "server.targets.timeToRepairValue": "At most {value} h",
  "server.targets.timeBetweenStops": "Time between stops target",
  "server.targets.timeBetweenStopsValue": "At least {value} h",
  "server.targets.cost": "Cost target",
  "server.targets.costValue": "At most {value} a month",
  "server.pm.record": "PM",
  "server.pm.code": "PM number",
  "server.pm.created": "PM created",
  "server.pm.changed": "PM changed",
  "server.pm.next_due_changed": "Next due changed",
  "server.pm.schedule_updated": "Schedule updated",
  "server.pm.outcome_recorded": "PM cycle outcome recorded",
  "server.pm.mode": "Schedule",
  "server.pm.fixed": "Fixed",
  "server.pm.floating": "Floating",
  "server.pm.interval_days": "Time interval in days",
  "server.pm.start_on": "Start date",
  "server.pm.lead_days": "Lead days",
  "server.pm.default_crew": "Default crew",
  "server.pm.tolerance": "PM tolerance share",
  "server.pm.tolerance_percent": "{value}%",
  "server.pm.switch": "Switched off",
  "server.pm.next_due": "Next due",
  "server.pm.cycle": "Cycle",
  "server.pm.due": "Due date",
  "server.pm.ended_on": "Cycle ended",
  "server.pm.order": "Work order",
  "server.pm.version": "PM version",
  "server.pm.checklist": "PM checklist",
  "server.pm.checklist_steps": {
    one: "{count} step",
    other: "{count} steps",
  },
  "server.pm.parts": "Planned parts",
  "server.pm.no_parts": "No planned parts",
  "server.pm.outcome": "Outcome",
  "server.pm.reason": "Reason",
  "server.pm.on_time": "On time",
  "server.pm.early": "Early",
  "server.pm.late": "Late",
  "server.pm.overdue": "Overdue",
  "server.pm.skipped": "Skipped",
  "server.pm.paused": "Paused",
  "server.pm.switched_off": "Switched off",
  "server.pm.imported": "Imported switched off for review",
  "server.pm.copied_from_defaults":
    "Copied from {type} defaults · not switched on yet",
  "server.pm.switched_off_reason": "Switch-off reason",
  "server.pm.switched_off_by": "Switched off by",
  "server.pm.switched_off_at": "Switched off at",
  "server.pm.meter": "Meter",
  "server.pm.meter_interval": "Meter interval",
  "server.pm.start_reading": "Start reading",
  "server.pm.meter_lead_percent": "Meter lead",
  "server.pm.share_percent": "{value}%",
  "server.pm.next_due_reading": "Next due reading",
  "server.pm.due_reading": "Due reading",
  "server.pm.ended_reading": "Reading at cycle end",
  "server.pm.governing": "Governing trigger",
  "server.pm.governing_time": "Time",
  "server.pm.governing_meter": "Meter",
  "server.pm.time_share": "Time used",
  "server.pm.meter_share": "Meter used",
  "server.pm.due_point_updated": "Due point updated",
  "server.pm.start_corrected": "Start point corrected",
  "server.pm.compliance_target": "PM compliance target",
  "server.pm.compliance_target_value": "At least {value}%",
  "server.pm.compliance_definition":
    "PM compliance is the share of due PM cycles completed inside their tolerance window. Early, late, skipped and overdue cycles do not count as on time; paused and switched-off cycles are left out.",
  "server.pm.compliance_target_sentence": "Target: at least {value}%.",
  "server.pm.compliance_route":
    "A route checkpoint counts against the asset it checks, not against the route.",
  "server.meter.name": "Meter name",
  "server.meter.unit": "Unit",
  "server.meter.kind": "Meter kind",
  "server.meter.hours": "Hours",
  "server.meter.counter": "Counter",
  "server.meter.flag_multiple": "Flag at",
  "server.meter.old_final": "Old meter’s final reading",
  "server.meter.new_start": "New meter’s starting reading",
  "server.meter.recorded_at": "Taken at",
  "server.meter.effective_at": "When it changed",
  "server.meter.value": "Reading",
  "server.meter.reason": "Reason",
  "server.meter.source": "Reading source",
  "server.meter.typed": "Typed",
  "server.meter.scanned": "Scanned",
  "server.meter.route_checkpoint": "Route checkpoint",
  "server.meter.sensor": "Sensor",
  "server.meter.api": "API",
  "server.meter.flag": "Flag reason",
  "server.meter.lower": "Reading below zero or the last confirmed reading",
  "server.meter.high_use": "More than the usual daily use",
  "server.meter.hours_per_day": "More than 24 hours per day",
  "server.meter.added": "Meter added",
  "server.meter.edited": "Meter edited",
  "server.meter.held": "Reading held for review",
  "server.meter.flagged": "Meter reading flagged",
  "server.meter.recorded": "Meter reading recorded",
  "server.meter.confirm": "Flagged reading confirmed",
  "server.meter.void": "Meter reading voided",
  "server.meter.rollover": "Meter rollover recorded",
  "server.meter.replacement": "Meter replacement recorded",
  "server.meter.release": "Late reading accepted",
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
  "server.audit.importProposal.accepted": "Import proposal accepted · {about}",
  "server.audit.importProposal.edited": "Import proposal edited · {about}",
  "server.audit.importProposal.rejected": "Import proposal rejected · {about}",
  "server.audit.importProposal.heading": "Column “{heading}”",
  "server.audit.importProposal.kinds": "Kind of record",
  "server.audit.importProposal.split": "Row split",
  "server.audit.importProposal.fills": "Hum field",
  "server.audit.importProposal.value": "Value",
  "server.audit.importProposal.type": "Asset type rule",
  "server.audit.importProposal.parents": "Hierarchy",
  "server.audit.importProposal.means": "{value} means {to} ({field})",
  "server.audit.importProposal.typeRule": "Name contains {contains}: {type}",
  "server.audit.importProposal.ownType": "another type",
  "server.audit.importProposal.ownWords": "other words",
  "server.audit.importProposal.answered": {
    one: "{count} asset changed by hand",
    other: "{count} assets changed by hand",
  },
  "server.audit.importProposal.place": "In the files",
  "server.audit.importProposal.rows": "Rows",
  "server.audit.importProposal.import": "Import",
  "server.audit.importProposal.number": "Import {number}",
  "server.audit.importProposal.sheet": "File {file}, sheet {sheet}",
  "server.audit.importProposal.column":
    "File {file}, sheet {sheet}, column {column}",
  "server.audit.importProposal.choice": "{value}: {kind}",
  "server.audit.importProposal.field": "{kind}: {field}",
  "server.audit.importProposal.kind.asset": "Assets",
  "server.audit.importProposal.kind.location": "Locations",
  "server.audit.importProposal.kind.part": "Parts",
  "server.audit.importProposal.kind.person": "People",
  "server.audit.importProposal.kind.meter": "Meters",
  "server.audit.importProposal.field.name": "Name",
  "server.audit.importProposal.field.asset": "Asset",
  "server.audit.importProposal.field.meter_kind": "Meter kind",
  "server.audit.importProposal.field.unit": "Unit",
  "server.audit.importProposal.kind.pm": "PMs",
  "server.audit.importProposal.field.title": "Title",
  "server.audit.importProposal.field.name.pm": "Name in the old system",
  "server.audit.importProposal.field.mode": "Schedule",
  "server.audit.importProposal.field.interval_days": "Interval (days)",
  "server.audit.importProposal.field.meter": "Meter",
  "server.audit.importProposal.field.meter_interval": "Meter interval",
  "server.audit.importProposal.kind.work_order": "Work orders",
  "server.audit.importProposal.field.description": "Description",
  "server.audit.importProposal.field.location": "Location",
  "server.audit.importProposal.field.status": "Status",
  "server.audit.importProposal.field.priority": "Priority",
  "server.audit.importProposal.field.work_type": "Work type",
  "server.audit.importProposal.field.estimated_hours": "Estimated hours",
  "server.audit.importProposal.field.created_on": "Created on",
  "server.audit.importProposal.field.due": "Due",
  "server.audit.importProposal.field.started_on": "Started on",
  "server.audit.importProposal.field.completed_on": "Completed on",
  "server.audit.importProposal.field.closed_on": "Closed on",
  "server.audit.importProposal.field.assigned_to": "Assigned to",
  "server.audit.importProposal.field.completed_by": "Completed by",
  "server.audit.importProposal.field.problem": "Problem",
  "server.audit.importProposal.field.cause": "Cause",
  "server.audit.importProposal.field.remedy": "Remedy",
  "server.audit.importProposal.field.time_taken": "Time taken",
  "server.audit.importProposal.field.parts_used": "Parts used",
  "server.audit.importProposal.kind.left_out": "Left out",
  "server.audit.importProposal.attachments": "Photos and documents",
  "server.audit.importProposal.field.latest_reading": "Latest reading",
  "server.audit.importProposal.field.old_name": "Name in the old system",
  "server.audit.importProposal.field.first_due": "First due",
  "server.audit.importProposal.field.last_done_on": "Last done on",
  "server.audit.importProposal.field.last_done_reading":
    "Reading when last done",
  "server.audit.importProposal.field.steps": "Steps",
  "server.audit.importProposal.field.checklist": "Checklist",
  "server.audit.importProposal.field.procedure": "Procedure",
  "server.audit.pmDraft.approved": "Proposal approved, PM saved",
  "server.audit.pmDraft.rejected": "Proposal rejected",
  "server.audit.pmDraft.confirmed": "Proposal confirmed · {field}",
  "server.audit.pmDraft.edited": "Proposal edited · {field}",
  "server.audit.pmDraft.cleared": "Proposal cleared · {field}",
  "server.audit.pmDraft.undone": "Decision undone · {field}",
  "server.audit.pmDraft.typed": "Typed by hand · {field}",
  "server.audit.pmDraft.typedCleared": "Typed value cleared · {field}",
  "server.audit.pmDraft.linked": "Safety procedure linked",
  "server.audit.pmDraft.unlinked": "Safety procedure link removed",
  "server.audit.pmDraft.procedure": "Safety procedure",
  "server.audit.pmDraft.step": "Checklist step {place}",
  "server.audit.pmDraft.part": "Planned part {place}",
  "server.audit.pmDraft.from": "Drafted from",
  "server.audit.pmDraft.source": "Hum’s source",
  "server.audit.pmDraft.page": "Page {page}: “{quote}”",
  "server.audit.pmDraft.words": "From the description: “{quote}”",
  "server.audit.pmDraft.notInPm": "Not in the PM",
  "server.audit.pmDraft.asDrafted": "Back to Hum’s value",
  "server.audit.intervalProposal.keptProposed":
    "Kept {kept} · Proposed {proposed}",
  "server.audit.intervalProposal.approved":
    "Interval proposal approved, PM saved",
  "server.audit.intervalProposal.dismissed": "Interval proposal dismissed",
  "server.audit.intervalProposal.evidence": "Evidence records",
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
  "server.ready-alternatives.changed":
    "Changed since you looked: {what}. Look again before you schedule it.",
  "server.ready-alternatives.CHANGED.opening": "The opening",
  "server.ready-alternatives.CHANGED.job": "Job details",
  "server.ready-alternatives.CHANGED.planned": "Status",
  "server.ready-alternatives.CHANGED.duration": "Duration",
  "server.ready-alternatives.CHANGED.crew_size": "Crew size",
  "server.ready-alternatives.CHANGED.crew_time": "Crew time",
  "server.ready-alternatives.CHANGED.assignment": "Assignment",
  "server.ready-alternatives.CHANGED.approval": "Approval",
  "server.ready-alternatives.CHANGED.machine": "Machine state",
  "server.ready-alternatives.CHANGED.reservation": "Reserved parts",
  "server.ready-alternatives.notReady": "Not ready for this opening",
  "server.pm-recovery-plan.taken": "This slot is no longer open",
  "server.pm-recovery-plan.notOpen": "No longer waiting to be scheduled",
  "server.pm-recovery-plan.changed": "Changed since the plan",
  "server.pm-recovery-plan.PROBLEM.notOpen": "No longer open PM work",
  "server.pm-recovery-plan.PROBLEM.pastToPlan": "Already past To plan",
  "server.pm-recovery-plan.PROBLEM.started":
    "Work has started, so its day and shift stay",
  "server.pm-recovery-plan.PROBLEM.onHold":
    "Work is on hold, so its day and shift stay",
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
  "server.audit.ruleAction.lead": "{name} assigned as lead by rule “{rule}”",
  "server.audit.ruleAction.crew": "{name} assigned by rule “{rule}”",
  "server.audit.ruleAction.subType": "Sub-type {name} set by rule “{rule}”",
  "server.audit.ruleAction.readiness":
    "Readiness checks chosen by rule “{rule}”: {checks}",
  "server.audit.ruleAction.checklist":
    "Checklist step added from {name} by rule “{rule}”",
  "server.audit.ruleAction.noAsset":
    "No work order raised: there is no asset on this.",
  "server.audit.ruleAction.step": "Checklist step added by rule “{rule}”",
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
  "server.audit.actionOf.requestRaised": "Request raised",
  "server.audit.actionOf.requestApprovedInto": "Request approved into {code}",
  "server.audit.actionOf.requestMergedInto": "Request merged into {code}",
  "server.audit.actionOf.requestApprovedIt": "{name} approved it into {code}",
  "server.audit.actionOf.requestMergedIt": "{name} merged it into {code}",
  "server.audit.actionOf.requestRejectedIt": "{name} rejected the request",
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
  "server.audit.defaultPm.added": "Added default PM",
  "server.audit.defaultPm.edited": "Edited default PM",
  "server.audit.defaultPm.moved": "Moved default PM",
  "server.audit.defaultPm.removed": "Removed default PM",
  "server.audit.defaultPm.pm": "Default PM",
  "server.audit.defaultPm.title": "Title",
  "server.audit.defaultPm.repeats": "Repeats every",
  "server.audit.defaultPm.days": {
    one: "{count} day",
    other: "{count} days",
  },
  "server.audit.defaultPm.opens": "Work order opens",
  "server.audit.defaultPm.opensBefore": {
    one: "{count} day before it is due",
    other: "{count} days before it is due",
  },
  "server.audit.defaultPm.every": {
    one: "Every day",
    other: "Every {count} days",
  },
  "server.audit.defaultPm.opensShort": {
    one: "opens {count} day before",
    other: "opens {count} days before",
  },
  "server.audit.defaultPm.steps": "Steps",
  "server.audit.defaultPm.noSteps": "No steps",
  "server.audit.defaultPm.place1": "First in the list",
  "server.audit.defaultPm.place2": "Second in the list",
  "server.audit.defaultPm.place3": "Third in the list",
  "server.audit.defaultPm.place4": "Fourth in the list",
  "server.audit.defaultPm.place5": "Fifth in the list",
  "server.audit.defaultPm.place6": "Sixth in the list",
  "server.audit.defaultPm.place7": "Seventh in the list",
  "server.audit.defaultPm.place8": "Eighth in the list",
  "server.audit.defaultPm.place9": "Ninth in the list",
  "server.audit.defaultPm.place10": "Tenth in the list",
  "server.audit.defaultPm.placeN": "Number {position} in the list",
  "server.audit.defaultPm.copies": "Copies already on assets",
  "server.audit.defaultPm.keep": "Keep {value}",
  "server.audit.defaultPm.keepOwn": "Keep their own title, timing and steps",
  "server.audit.defaultPm.stay": "Stay as they are",
  "server.audit.defaultPm.copied": {
    one: "Copied {count} PM from {type} defaults",
    other: "Copied {count} PMs from {type} defaults",
  },
  "server.audit.defaultPm.noneOn": {
    one: "Not switched on yet",
    other: "All {count} not switched on yet",
  },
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
  "server.audit.agent.added": "Connected as an outside agent",
  "server.audit.agent.keyIssued": "Agent key issued, ending {lastFour}",
  "server.audit.agent.keyRevoked": "Agent key revoked, ending {lastFour}",
  "server.audit.agent.grantGiven": "Direct-write grant given · {row}",
  "server.audit.agent.grantRemoved": "Direct-write grant removed · {row}",
  "server.audit.agent.readOnlyOn": "Switched to read-only",
  "server.audit.agent.readOnlyOff": "Read-only switched off",
  "server.audit.agentProposal.made": {
    one: "Agent proposal made · {count} field",
    other: "Agent proposal made · {count} fields",
  },
  "server.audit.reading.confirmedBy": "Confirmed by",
  "server.audit.reading.editedAndConfirmedBy": "Edited and confirmed by",
  "server.audit.agentProposal.confirmed": "Agent proposal confirmed · {fields}",
  "server.audit.agentProposal.edited": "Agent proposal edited · {fields}",
  "server.audit.agentProposal.rejected": "Agent proposal rejected",
  "server.audit.agentProposal.closed": "Agent proposal closed",
  "server.audit.agentProposal.backToWaiting": "Agent proposal back to waiting",
  "server.audit.integration.added": "Connected as an integration",
  "server.audit.integration.keyIssued":
    "Integration key issued, ending {lastFour}",
  "server.audit.integration.keyRevoked":
    "Integration key revoked, ending {lastFour}",
  "server.audit.integration.named": "Integration {name}",
  "server.audit.integration.reason": "Integration’s reason",
  "server.audit.integrationProposal.made": {
    one: "Integration proposal made · {count} field",
    other: "Integration proposal made · {count} fields",
  },
  "server.audit.integrationProposal.confirmed":
    "Integration proposal confirmed · {fields}",
  "server.audit.integrationProposal.edited":
    "Integration proposal edited · {fields}",
  "server.audit.integrationProposal.rejected": "Integration proposal rejected",
  "server.audit.integrationProposal.closed": "Integration proposal closed",
  "server.audit.integrationProposal.backToWaiting":
    "Integration proposal back to waiting",
  "server.audit.loginAction.invited": "Invite link copied",
  "server.audit.loginAction.resetLink": "Reset link copied",
  "server.audit.loginAction.inviteEmailed": "Invite emailed",
  "server.audit.loginAction.resetEmailed": "Reset link emailed",
  "server.audit.loginAction.passwordReset": "Password set from a reset link",
  "server.audit.loginAction.emailChanged": "Email changed",
  "server.audit.fullExport.made": "Full export made",
  "server.audit-columns.AUDIT_COLUMNS.full_export.byte_size": "Size",
  "server.audit.restoreCompletion.made": "Restored from an export",
  "server.audit-columns.AUDIT_COLUMNS.restore_completion.package_at":
    "Went back to",
  "server.audit.actionOf.53": "Sign-in locked after 10 wrong tries",
  "server.audit.actionOf.54": "AI settings changed",
  "server.audit.actionOf.55": "Work priority changed",
  "server.audit.actionOf.56": "Hold reasons changed",
  "server.audit.actionOf.57": "Downtime recorded",
  "server.audit.actionOf.58": "Downtime corrected",
  "server.audit.actionOf.59": "Asset restarted",
  "server.audit.actionOf.stopLinked": "Work order linked to downtime",
  "server.audit.actionOf.stopUnlinked": "Work order unlinked from downtime",
  "server.audit.actionOf.stopAlsoReported": "Same downtime also recorded",
  "server.stops.planned": "Was it planned?",
  "server.stops.planned.planned": "Planned",
  "server.stops.planned.unplanned": "Unplanned",
  "server.stops.planned.unknown": "Unknown",
  "server.stops.startUncertain": "Already stopped, exact time not known",
  "server.stops.mayRecord": "Record downtime without a work order",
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
  "server.audit.checkpointAction.done": "Checkpoint done",
  "server.audit.checkpointAction.skipped": "Checkpoint skipped",
  "server.audit.findingAction.linked": "Work order linked to finding",
  "server.audit.findingAction.noAction": "Finding needs no action",
  "server.audit.temporaryFixAction.marked": "Fix marked temporary",
  "server.audit.temporaryFixAction.linked":
    "Work order linked to temporary fix",
  "server.audit.temporaryFixAction.yes": "Linked work resolved temporary fix",
  "server.audit.temporaryFixAction.no":
    "Linked work didn’t resolve temporary fix",
  "server.audit.temporaryFixAction.unsure":
    "Not sure linked work resolved temporary fix",
  "server.audit.temporaryFixAction.resolved":
    "Temporary fix resolved elsewhere",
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
  "server.audit.actionOf.held": "Count adjustment awaiting approval",
  "server.audit.actionOf.held.rejected": "Count adjustment rejected",
  "server.audit.actionOf.held.accepted": "Count adjustment accepted",
  "server.audit.actionOf.held.reopened": "Count adjustment opened again",
  "server.audit.fieldsOf.why_held": "Why approval is needed",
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
  "server.audit.importUndo.removed": "Removed by undoing an import",
  "server.audit.importUndo.kept": "Kept, with its import undone",
  "server.audit.importRefresh.revived": "Brought back by an import",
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
  "server.audit.auditCsv.underGrant": "Under grant",
  "server.audit.agentProposal.closedAs": "Why it closed",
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
  "server.audit-columns.mainPhoto.show.4": "Work photo {n} on {on}",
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
  "server.audit-columns.AUDIT_COLUMNS.asset.undone_at": "Import undone",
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
  "server.first-week.skipped": "Skipped steps",
  "server.first-week.hidden": "Hidden",
  "server.first-week.completion_seen": "Finished list seen",
  "server.first-week.step.data": "Bring in your data",
  "server.first-week.step.labels": "Print QR labels",
  "server.first-week.step.people": "Invite your people",
  "server.first-week.step.pms": "Review and switch on your PMs",
  "server.first-week.step.close": "Close a work order from a phone",
  "server.first-week.step.report": "Look at your first report",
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
  "server.audit-columns.AUDIT_COLUMNS.agent.acts_for_id": "Acts for",
  "server.audit-columns.AUDIT_COLUMNS.agent_proposal.agent_id": "Proposed by",
  "server.audit-columns.AUDIT_COLUMNS.agent_proposal.proposed": "Proposed",
  "server.audit-columns.AUDIT_COLUMNS.agent_proposal.base":
    "Before the proposal",
  "server.audit-columns.AUDIT_COLUMNS.agent_proposal.decision": "Saved",
  "server.audit-columns.AUDIT_COLUMNS.agent_proposal.reason": "Agent’s reason",
  "server.audit-columns.AUDIT_COLUMNS.agent_proposal.decision_reason":
    "Reject reason",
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
  "server.failedComponent.list": "Failed component list",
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
  "server.audit-columns.AUDIT_COLUMNS.site_crew.lead_ids": "Crew leads",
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
  "server.audit-columns.AUDIT_COLUMNS.sync_conflict.late_reason.count_replayed":
    "Late count applied with later movements replayed",
  "server.audit-columns.AUDIT_COLUMNS.sync_conflict.late_reason.count_timing":
    "Count and movement timing unclear",
  "server.audit-columns.AUDIT_COLUMNS.sync_conflict.late_reason.over_approval_limit":
    "The value of this adjustment meets or exceeds the site’s approval limit.",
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
  "server.audit-columns.AUDIT_COLUMNS.checklist_finding_response.decided_at":
    "Decided",
  "server.audit-columns.AUDIT_COLUMNS.temporary_fix_record.decided_at":
    "Decided",
  "server.audit-columns.AUDIT_COLUMNS.checkpoint_result.checkpoint_id":
    "Checkpoint",
  "server.audit-columns.AUDIT_COLUMNS.checkpoint_result.status":
    "Checkpoint result",
  "server.audit-columns.AUDIT_COLUMNS.checkpoint_result.status.done": "Done",
  "server.audit-columns.AUDIT_COLUMNS.checkpoint_result.status.skipped":
    "Skipped",
  "server.audit-columns.AUDIT_COLUMNS.checkpoint_result.reason":
    "Reason for skipping",
  "server.audit-columns.AUDIT_COLUMNS.checkpoint_result.recorded_at":
    "Recorded",
  "server.audit-columns.AUDIT_COLUMNS.pm.checkpoints": "Checkpoints",
  "server.audit-columns.AUDIT_COLUMNS.pm.checkpoints.count": {
    one: "{count} checkpoint",
    other: "{count} checkpoints",
  },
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
  "server.audit-columns.AUDIT_COLUMNS.work_order.undone_at": "Import undone",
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
  "server.workOrderApproval.asked": "Asked for approval",
  "server.workOrderApproval.askedAgain": "Asked again",
  "server.workOrderApproval.askedAgainWhy": "Why",
  "server.workOrderApproval.startedBefore": "Started before approval",
  "server.workOrderApproval.submittedAgain": "Submitted again",
  "server.workOrderApproval.reassigned": "Approval reassigned",
  "server.workOrderApproval.approvedThis": "{name} approved this",
  "server.workOrderApproval.approvedOwn":
    "{name} approved this, their own request",
  "server.workOrderApproval.rejectedThis": "{name} rejected this",
  "server.workOrderApproval.estimatedCost": "Estimated cost",
  "server.workOrderApproval.endCause.no_longer_needed":
    "It was submitted again, and no rule asks about it any more",
  "server.workOrderApproval.ended": "Approval ended",
  "server.workOrderApproval.rule": "Rule",
  "server.workOrderApproval.approver": "Waits for",
  "server.workOrderApproval.approverRole": "Waits for anyone who is",
  "server.workOrderApproval.backup": "Backup",
  "server.workOrderApproval.endCause": "Why",
  "server.workOrderApproval.endCause.cancelled": "The work order was cancelled",
  "server.workOrderApproval.endCause.rule_off":
    "The rule “{rule}” was switched off",
  "server.workOrderApproval.endCause.rule_removed":
    "The rule “{rule}” was removed",
  "server.workOrderApproval.endCause.site_off":
    "Approvals were switched off at the site",
  "server.workOrderApproval.endCause.replaced":
    "The work order changed, and another rule asks now in place of “{rule}”",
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
  "server.report-numbers.recordNotHere":
    "This chart filters by a record that isn’t at this site any more, so it has no figures.",
  "server.report-export.measure.backlog_count": "Backlog work orders",
  "server.report-export.measure.backlog_hours": "Backlog labour hours",
  "server.report-export.measure.pm_compliance": "PM compliance",
  "server.report-export.grouped": "{measure} by {group}",
  "server.report-export.group.priority": "priority",
  "server.report-export.group.status": "status",
  "server.report-export.group.asset": "asset",
  "server.report-export.group.location": "location",
  "server.report-export.group.crew": "crew",
  "server.report-export.group.plan": "PM",
  "server.report-export.noAsset": "No asset",
  "server.report-export.noLocation": "No location",
  "server.report-export.noCrew": "No crew",
  "server.report-export.unit.work_orders": "Work orders",
  "server.report-export.unit.hours": "Hours",
  "server.report-export.unit.percent": "Percent",
  "server.report-export.workOrders": {
    one: "{count} work order",
    other: "{count} work orders",
  },
  "server.report-export.hours": "{hours} h",
  "server.report-export.noData": "No data",
  "server.report-export.wholeSite": "Whole site",
  "server.report-export.filtered": "Filtered",
  "server.report-export.filter": "{field}: {value}",
  "server.report-export.unknownRecord": "A record Hum can’t name",
  "server.report-export.dates": "{from} to {to}",
  "server.report-export.asOf": "Data as of {at}",
  "server.report-export.exported": "Exported {at} ({timeZone})",
  "server.report-export.target": "Target: {target}",
  "server.report-export.targetState": "Target: {target} · {state}",
  "server.report-export.state.no_data": "No data",
  "server.report-export.state.on_target": "On target",
  "server.report-export.state.below_target": "Below target",
  "server.report-export.state.over_target": "Over target",
  "server.report-export.scaledTarget": {
    one: "{target}, {scaled} for this day",
    other: "{target}, {scaled} for these {count} days",
  },
  "server.report-export.gap.missing_estimates": {
    one: "{count} work order has no estimate and is left out of the hours",
    other: "{count} work orders have no estimate and are left out of the hours",
  },
  "server.report-export.gap.left_out": {
    one: "{count} paused or switched-off cycle is left out",
    other: "{count} paused or switched-off cycles are left out",
  },
  "server.report-export.gap.nothing_due": "Nothing was due in these dates",
  "server.report-export.gap.before_history":
    "Not available: these dates are before Hum’s records begin",
  "server.report-export.gap.incomplete_history":
    "Not available: Hum’s records for these dates are incomplete",
  "server.report-export.gap.dates_not_reached":
    "Not available: these dates are still ahead",
  "server.report-export.gap.empty_period":
    "Not available: this period has only just started",
  "server.report-export.noRecords": "No matching records",
  "server.report-export.moreRecords":
    "Showing the first {shown} of {total}. The detail CSV has every record.",
  "server.report-export.moreGroups":
    "Showing the first {shown} of {total}. The summary CSV has every group.",
  "server.report-export.page": "Page {page} of {pages}",
  "server.report-export.yes": "Yes",
  "server.report-export.no": "No",
  "server.report-export.total": "Total",
  "server.report-export.measure.downtime": "Asset downtime",
  "server.report-export.measure.time_to_repair": "Average time to repair",
  "server.report-export.measure.time_between_stops":
    "Average time between stops",
  "server.report-export.measure.cost_total": "Maintenance cost",
  "server.report-export.measure.cost_labour": "Labour cost",
  "server.report-export.measure.cost_parts": "Parts cost",
  "server.report-export.measure.cost_services": "Services cost",
  "server.report-export.measure.cost_other": "Other cost",
  "server.report-export.measure.parts_issued": "Parts issued",
  "server.report-export.measure.parts_returned": "Parts returned",
  "server.report-export.measure.parts_net_used": "Parts used, less returns",
  "server.report-export.excludingLabour": "{measure}, excluding labour",
  "server.report-export.group.kind": "kind of cost",
  "server.report-export.group.cost_centre": "cost centre",
  "server.report-export.group.month": "month",
  "server.report-export.group.part": "part",
  "server.report-export.group.storeroom": "storeroom",
  "server.report-export.group.part_storeroom": "part and storeroom",
  "server.report-export.noCostCentre": "No cost centre",
  "server.report-export.unit.money": "Currency",
  "server.report-export.unit.stock_units": "Stock units",
  "server.report-export.unit.cycles": "PM cycles",
  "server.report-export.unit.share": "Percent of the whole",
  "server.report-export.cycles": {
    one: "{count} PM cycle",
    other: "{count} PM cycles",
  },
  "server.report-export.quantity": "{value} {unit}",
  "server.report-export.mixedUnits": "Different units",
  "server.report-export.notShown": "Not shown",
  "server.report-export.otherCurrency":
    "In another currency, so it isn’t in the {currency} total",
  "server.report-export.groupNote": "{group}: {note}",
  "server.report-export.rounding.records":
    "Before rounding, the records add up to {amount}",
  "server.report-export.rounding.groups":
    "Each rounded by itself, the groups add up to {amount}",
  "server.report-export.noPrice": "No price or rate, so it adds nothing",
  "server.report-export.stillStopped": "Still stopped",
  "server.report-export.movement.issue": "Issue",
  "server.report-export.movement.return": "Return",
  "server.report-export.gap.ongoing": {
    one: "{count} stop is still going on and counts up to the time of this data",
    other:
      "{count} stops are still going on and count up to the time of this data",
  },
  "server.report-export.gap.no_cost": {
    one: "{count} charge has no price or rate and adds nothing",
    other: "{count} charges have no price or rate and add nothing",
  },
  "server.report-export.gap.uncovered": {
    one: "{count} gap between stops is left out: Hum wasn’t recording the asset for all of it",
    other:
      "{count} gaps between stops are left out: Hum wasn’t recording the asset for all of them",
  },
  "server.report-export.gap.no_events": "Nothing to work this out from",
  "server.report-export.gap.excludes_labour":
    "Labour cost isn’t included: you can’t see it at this site",
  "server.report-export.gap.mixed_units":
    "These parts are counted in different units, so they have no single total",
  "server.report-export.gap.history_starts": "Hum’s records begin {at}",
  "server.report-export.gap.no_history": "Hum has no records for these dates",
  "server.report-export.moreFigures":
    "Showing the first {shown} of {total}. The summary CSV has every figure.",
  "server.report-export.pivot": "Pivot table",
  "server.report-export.pivotTooLarge":
    "This pivot table is too large to work out. Use fewer groupings or shorter dates.",
  "server.report-export.pivotOmitted": {
    one: "{count} group not shown",
    other: "{count} groups not shown",
  },
  "server.report-export.drawn": "Chart figures",
  "server.report-export.dueCycles": "Due cycles",
  "server.report-export.trendline": "Trendline",
  "server.report-export.trendlineEnds":
    "{first} for {firstDates}, {last} for {lastDates}",
  "server.report-export.trendlineMeaning":
    "A straight line fitted to every period that has data",
  "server.report-export.trendlineTooFew":
    "No trendline: fewer than 3 periods have data",
  "server.report-export.formula": "Formula: {formula}",
  "server.report-export.change": "Change",
  "server.report-export.changeIs": "Change: {change}",
  "server.report-export.period.current": "This period",
  "server.report-export.period.previous": "Previous period",
  "server.report-export.column.period": "Period",
  "server.report-export.noCause": "No cause recorded",
  "server.report-export.noShift": "Outside every shift",
  "server.report-export.sharedShiftName": "{name} (shift {number})",
  "server.report-export.cell.no_run_in_period": "Shift not running",
  "server.report-export.cell.not_reached": "Not reached yet",
  "server.report-export.cell.not_recorded": "Before Hum’s records begin",
  "server.report-export.shareOfDowntime": "Share of downtime",
  "server.report-export.cumulativeShare": "Cumulative share",
  "server.report-export.causesOverlap":
    "Some stops overlap, so the causes add up to {hours} h more than the total",
  "server.report-export.shiftsOverlap":
    "Some shifts overlap, so the days and shifts add up to {hours} h more than the total",
  "server.report-export.pivotCausesOverlap":
    "Some stops overlap, so the causes add up to {hours} h more than the totals they are part of",
  "server.report-export.pivotShiftsOverlap":
    "Some shifts overlap, so the shifts add up to {hours} h more than the totals they are part of",
  "server.report-export.pivotDaysOverlap":
    "Some shifts overlap, so the days add up to {hours} h more than the totals they are part of",
  "server.report-export.stopOverlaps":
    "Overlaps another stop of this asset, so their shared time counts once in the total",
  "server.report-export.shiftOverlaps":
    "Overlaps another shift of this stop, so their shared time counts once in the total",
  "server.report-export.column.cause": "Cause",
  "server.report-export.column.shift": "Shift",
  "server.report-export.column.shiftDay": "Shift day",
  "server.report-export.column.exactFrom": "Exact start (UTC)",
  "server.report-export.column.exactTo": "Exact end (UTC)",
  "server.report-export.column.dates": "Dates",
  "server.report-export.column.across": "Across",
  "server.report-export.column.fromTime": "From ({timeZone})",
  "server.report-export.column.toTime": "To ({timeZone})",
  "server.report-export.column.length": "Length (hours)",
  "server.report-export.column.kind": "Kind",
  "server.report-export.column.item": "Item",
  "server.report-export.column.part": "Part",
  "server.report-export.column.storeroom": "Storeroom",
  "server.report-export.column.quantity": "Quantity",
  "server.report-export.column.stockUnit": "Stock unit",
  "server.report-export.column.costCentre": "Cost centre",
  "server.report-export.column.amount": "Amount",
  "server.report-export.column.currency": "Currency",
  "server.report-export.column.report": "Report",
  "server.report-export.column.site": "Site",
  "server.report-export.column.chart": "Chart",
  "server.report-export.column.measure": "Measure",
  "server.report-export.column.scope": "Covers",
  "server.report-export.column.filters": "Filters",
  "server.report-export.column.from": "From",
  "server.report-export.column.to": "To",
  "server.report-export.column.asOf": "Data as of ({timeZone})",
  "server.report-export.column.group": "Group",
  "server.report-export.column.value": "Value",
  "server.report-export.column.unit": "Unit",
  "server.report-export.column.records": "Records",
  "server.report-export.column.countedRecords": "Records counted",
  "server.report-export.column.target": "Target",
  "server.report-export.column.state": "Target state",
  "server.report-export.column.exclusions": "Exclusions",
  "server.report-export.column.calculation": "How this is counted",
  "server.report-export.column.workOrder": "Work order",
  "server.report-export.column.title": "Title",
  "server.report-export.column.priority": "Priority",
  "server.report-export.column.status": "Status",
  "server.report-export.column.hours": "Labour hours",
  "server.report-export.column.asset": "Asset",
  "server.report-export.column.assetType": "Asset type",
  "server.report-export.column.location": "Location",
  "server.report-export.column.assignee": "Assigned to",
  "server.report-export.column.plan": "PM",
  "server.report-export.column.crew": "Crew",
  "server.report-export.column.date": "Date",
  "server.report-export.column.outcome": "Outcome",
  "server.report-export.column.doneOn": "Done on",
  "server.report-export.column.reason": "Reason",
  "server.report-export.column.counted": "Counted in the figure",
  "server.report-export.column.note": "Note",
  "server.report-handover.title": "Report handover",
  "server.report-handover.report": "Report: {name}",
  "server.report-handover.author": "Handover by {name}",
  "server.report-handover.decision.drafted": "Not reviewed by a person yet",
  "server.report-handover.decision.confirmed": "Confirmed by {name}",
  "server.report-handover.decision.edited": "Note added by {name}",
  "server.report-handover.writtenBy": "{label} · {name}",
  "server.report-handover.withheld": {
    one: "{count} drafted line isn’t shown: Hum couldn’t check its figure against this report",
    other:
      "{count} drafted lines aren’t shown: Hum couldn’t check their figures against this report",
  },
  "server.report-handover.empty": "This handover has no lines or commentary",
  "server.mailService.testSubject": "Hum mail service test",
  "server.mailService.testBody":
    "This test email was requested from Mail service in Hum.",
  "server.audit.mail.host": "Host",
  "server.audit.mail.port": "Port",
  "server.audit.mail.security": "Security",
  "server.audit.mail.tls": "TLS",
  "server.audit.mail.starttls": "STARTTLS",
  "server.audit.mail.noSecurity": "None",
  "server.audit.mail.username": "Username",
  "server.audit.mail.fromName": "From name",
  "server.audit.mail.fromAddress": "From address",
  "server.audit.mail.password": "Password",
  "server.audit.mail.passwordSet": "Set",
  "server.audit.mail.passwordReplaced": "Replaced",
  "server.audit.mail.passwordRemoved": "Removed",
  "server.audit.mail.setUp": "Mail service set up",
  "server.audit.mail.changed": "Mail service changed",
  "server.audit.mail.turnedOff": "Mail service turned off",
  "server.mail.notification.place": "{site} · {organisation}",
  "server.mail.notification.open": "Open in Hum",
  "server.mail.notification.signIn":
    "You’ll be asked to sign in. Notes, photos and costs stay in Hum.",
  "server.mail.notification.why": "Why you got this: {reason}",
  "server.mail.notification.change": "Change what reaches you",
  "server.mail.notification.whatBy": "{what} by {who}, {role}, at {time}.",
  "server.mail.notification.whatByNoRole": "{what} by {who} at {time}.",
  "server.mail.notification.whatAt": "{what} at {time}.",
  "server.mail.notification.reason.assigned":
    "this work order was assigned to you.",
  "server.mail.notification.reason.assignedToCrew":
    "this work order was assigned to {crew}, a crew you’re in.",
  "server.mail.notification.reason.workPeople": "you’re on this work order.",
  "server.mail.notification.reason.role":
    "your role at {site} is told about this.",
  "server.mail.notification.reason.raiser": "you raised this flag.",
  "server.mail.notification.reason.mentioned":
    "you or a crew you’re in were mentioned.",
  "server.mail.notification.reason.chosen": "you chose email for this in Hum.",
  "server.mail.account.invite.subject": "Join {organisation} on Hum",
  "server.mail.account.invite.line": "{who} invited you to Hum at {site}.",
  "server.mail.account.invite.action": "Set your password",
  "server.mail.account.invite.lifetime": "This link works once, for 7 days.",
  "server.mail.account.reset.subject": "Reset your Hum password",
  "server.mail.account.reset.line":
    "{who} sent you a link to set a new password for Hum.",
  "server.mail.account.reset.action": "Set a new password",
  "server.mail.account.reset.lifetime": "This link works once, for 24 hours.",
  "server.mail.account.ignore":
    "If you weren’t expecting this, you can ignore it.",
  "server.report.noWorkOrderToOpen": "No work order to open",
  "server.report.summaryQuestion":
    "Summarise this report in at most three short sentences of plain text, with no links, markup, symbols or dotted abbreviations. Use only the sources, and copy every number exactly as they give it.",
  "server.mail.report.subject": "Scheduled report: {report}",
  "server.mail.report.line": "{who} sends you this report on a schedule.",
  "server.mail.report.aiSummary": "AI summary",
  "server.mail.report.aiCheck":
    "AI wrote this. Check it against the figures in the report.",
  "server.mail.report.signIn":
    "You’ll be asked to sign in. The report shows what you can see when you open it.",
  "server.mail.fullExport.ready.subject": "The full export is ready",
  "server.mail.fullExport.ready.line":
    "Download it by {time}. After that Hum deletes the file.",
  "server.mail.fullExport.failed.subject": "Couldn’t finish the full export",
  "server.mail.fullExport.failed.line":
    "Nothing in Hum changed, and the unfinished file was deleted. Open Hum to see what happened and try again.",
  "server.mail.fullExport.signIn": "You’ll be asked to sign in.",
  "server.mail.requester.place": "{organisation} · {site}",
  "server.mail.requester.subject.approved":
    "Your request about {about} was approved",
  "server.mail.requester.subject.merged":
    "Your request about {about} was merged",
  "server.mail.requester.subject.rejected":
    "Your request about {about} was rejected",
  "server.mail.requester.subject.message":
    "Your request about {about} · a message from the maintenance team",
  "server.mail.requester.state.sent": "Sent",
  "server.mail.requester.state.approved": "Approved",
  "server.mail.requester.state.merged": "Merged",
  "server.mail.requester.state.rejected": "Rejected",
  "server.mail.requester.headline.approved":
    "The maintenance team made your request a work order.",
  "server.mail.requester.headline.merged": "Added to work already planned",
  "server.mail.requester.headline.rejected":
    "The maintenance team won’t act on your request. Here’s why.",
  "server.mail.requester.about": "Your request about {about}",
  "server.mail.requester.yourRequest": "Your request about",
  "server.mail.requester.reasonLead":
    "A planner rejected your request, with this reason:",
  "server.mail.requester.named": "{name} {code}",
  "server.mail.requester.quoted": "“{text}”",
  "server.mail.requester.again":
    "Still happening after that? Scan the label on {about} and report it again.",
  "server.mail.requester.see": "See your request",
  "server.mail.requester.orOpen": "Or open this link:",
  "server.mail.requester.decisionFooter":
    "You get this because you left your email when you sent a request at {site}. Hum emails you only when your request changes.",
  "server.mail.requester.stopRequest": "Stop emails about this request",
  "server.mail.requester.wrote": "{who}, {role}, wrote:",
  "server.mail.requester.wroteNoRole": "{who} wrote:",
  "server.mail.requester.status": "Status: {state}",
  "server.mail.requester.messageFooter":
    "This link opens your request’s status page; no sign-in. You can’t reply to this email.",
  "server.mail.requester.stopThese": "Stop these emails",
  "server.audit-columns.AUDIT_COLUMNS.part.code": "Code",
  "server.audit-columns.AUDIT_COLUMNS.part.name": "Name",
  "server.audit-columns.AUDIT_COLUMNS.part.description": "Description",
  "server.audit-columns.AUDIT_COLUMNS.part.manufacturer": "Manufacturer",
  "server.audit-columns.AUDIT_COLUMNS.part.manufacturer_part_number":
    "Manufacturer part number",
  "server.audit-columns.AUDIT_COLUMNS.part.tracks_serial_spares":
    "Tracks serialised spares",
  "server.audit-columns.AUDIT_COLUMNS.part.stock_unit": "Stock unit",
  "server.audit-columns.AUDIT_COLUMNS.storeroom.name": "Storeroom name",
  "server.audit-columns.AUDIT_COLUMNS.storeroom.description": "Description",
  "server.audit-columns.AUDIT_COLUMNS.storeroom_bin.storeroom_id": "Storeroom",
  "server.audit-columns.AUDIT_COLUMNS.storeroom_bin.name": "Bin name",
  "server.audit-columns.AUDIT_COLUMNS.part_bin.storeroom_id": "Storeroom",
  "server.audit-columns.AUDIT_COLUMNS.part_bin.bin_id": "Bin",
  "server.audit-columns.AUDIT_COLUMNS.part_bin.part_id": "Part",
  "server.audit-columns.AUDIT_COLUMNS.part_bin.on_hand": "On hand",
  "server.audit-columns.AUDIT_COLUMNS.part_bin.reserved": "Reserved",
  "server.audit-columns.AUDIT_COLUMNS.part_bin.on_order": "On order",
  "server.audit-columns.AUDIT_COLUMNS.asset_part.asset_id": "Asset",
  "server.audit-columns.AUDIT_COLUMNS.asset_part.part_id": "Part",
  "server.audit-columns.AUDIT_COLUMNS.asset_part.notes": "Fit notes",
  "server.audit-columns.AUDIT_COLUMNS.asset_type_part.asset_type_id":
    "Asset type",
  "server.audit-columns.AUDIT_COLUMNS.asset_type_part.part_id": "Part",
  "server.audit-columns.AUDIT_COLUMNS.asset_type_part.notes": "Fit notes",
  "server.audit-columns.AUDIT_COLUMNS.document.part_id": "Part",
  "server.audit-columns.AUDIT_COLUMNS.vendor.name": "Vendor name",
  "server.audit-columns.AUDIT_COLUMNS.vendor.contact_name": "Contact name",
  "server.audit-columns.AUDIT_COLUMNS.vendor.contact_email": "Contact email",
  "server.audit-columns.AUDIT_COLUMNS.vendor.contact_phone": "Contact phone",
  "server.audit-columns.AUDIT_COLUMNS.vendor.website": "Website",
  "server.audit-columns.AUDIT_COLUMNS.vendor.notes": "Notes",
  "server.audit-columns.AUDIT_COLUMNS.part_vendor.part_id": "Part",
  "server.audit-columns.AUDIT_COLUMNS.part_vendor.vendor_id": "Vendor",
  "server.audit-columns.AUDIT_COLUMNS.part_vendor.vendor_part_number":
    "Vendor part number",
  "server.audit-columns.AUDIT_COLUMNS.part_vendor.is_preferred":
    "Preferred vendor",
  "server.audit-columns.AUDIT_COLUMNS.part_vendor.pack_size": "Pack size",
  "server.audit-columns.AUDIT_COLUMNS.part_vendor.pack_unit": "Pack unit",
  "server.audit-columns.AUDIT_COLUMNS.part_vendor.whole_pack_only":
    "Whole packs only",
  "server.audit-columns.AUDIT_COLUMNS.part_vendor.last_price": "Last price",
  "server.audit-columns.AUDIT_COLUMNS.part_vendor.lead_time_days":
    "Usual lead time (days)",
  "server.audit-columns.AUDIT_COLUMNS.part_site_cost.part_id": "Part",
  "server.audit-columns.AUDIT_COLUMNS.part_site_cost.currency": "Currency",
  "server.audit-columns.AUDIT_COLUMNS.part_site_cost.on_hand": "On hand",
  "server.audit-columns.AUDIT_COLUMNS.part_site_cost.stock_value":
    "Stock value",
  "server.audit-columns.AUDIT_COLUMNS.part_site_cost.average_cost":
    "Average cost",
  "server.audit-columns.AUDIT_COLUMNS.part_site_cost.opening_value":
    "Opening value",
  "server.audit-columns.AUDIT_COLUMNS.part_site_cost.has_cost_basis":
    "Cost basis recorded",
  "server.audit-columns.AUDIT_COLUMNS.part_opening_balance.storeroom_id":
    "Storeroom",
  "server.audit-columns.AUDIT_COLUMNS.part_opening_balance.bin_id": "Bin",
  "server.audit-columns.AUDIT_COLUMNS.part_opening_balance.part_id": "Part",
  "server.audit-columns.AUDIT_COLUMNS.part_opening_balance.part_bin_id":
    "Bin placement",
  "server.audit-columns.AUDIT_COLUMNS.part_opening_balance.batch_id": "Batch",
  "server.audit-columns.AUDIT_COLUMNS.part_opening_balance.source_ref":
    "Source reference",
  "server.audit-columns.AUDIT_COLUMNS.part_opening_balance.quantity":
    "Opening quantity",
  "server.audit-columns.AUDIT_COLUMNS.part_opening_balance.unit_cost":
    "Unit cost",
  "server.audit-columns.AUDIT_COLUMNS.part_opening_balance.total_value":
    "Opening value",
  "server.audit-columns.AUDIT_COLUMNS.part_opening_balance.currency":
    "Currency",
  "server.audit-columns.AUDIT_COLUMNS.part_opening_balance.note": "Note",
  "server.key-errors.badRequest":
    "Hum couldn’t read this request. Check its fields and send it again.",
  "server.key-errors.forbidden": "This key may not make this call.",
  "server.key-errors.notFound": "There is nothing here that this key can see.",
  "server.key-errors.methodNotAllowed":
    "This address doesn’t take that method.",
  "server.key-errors.conflict":
    "This doesn’t fit what Hum holds now. Read the record again, then decide.",
  "server.key-errors.gone": "This is no longer kept.",
  "server.key-errors.payloadTooLarge": "This request is too large.",
  "server.key-errors.unsupportedMediaType":
    "Send the body as application/json.",
  "server.key-errors.rangeNotSatisfiable":
    "The file has no bytes in that range.",
  "server.key-errors.unavailable":
    "Hum can’t do this right now. Try again later.",
  "server.key-errors.internalError":
    "Something went wrong in Hum. Try again; a write sent with the same request ID is never made twice.",
  "server.key-errors.requestIdRequired":
    "Every write needs your own request ID: send X-Hum-Request-Id, or call_id in an MCP tool call.",
  "server.key-errors.requestIdInvalid":
    "A request ID is 1 to 128 letters, digits or punctuation marks, with no spaces.",
  "server.key-errors.requestIdReused":
    "This request ID was already used for a different request. Send a new ID.",
  "server.key-errors.feedOff":
    "This machine feed isn’t turned on. An Admin at the site turns it on in Settings, Machine feeds. Until then, send to its test address.",
  "server.key-errors.grantEnded":
    "The direct-write grant this request used has ended, so Hum won’t repeat its answer.",
  "server.key-errors.pageLimitInvalid":
    "limit is a whole number from 1 to {max}.",
  "server.key-errors.cursorInvalid":
    "This cursor isn’t for this list. Send next_cursor as Hum gave it, with the same address and filters.",
  "server.key-errors.cursorExpired":
    "This cursor has expired. Start again from the first page.",
  "server.key-errors.recordsChanged":
    "This list changed while it was being read. Start again from the first page.",
  "server.key-errors.figuresChanged":
    "These figures changed since they were read. Read them again, then open this list.",
  "server.key-errors.tooManyBuckets":
    "These dates have more than {max} days, weeks or months in these sizes. Ask for a larger size, one size or shorter dates.",
  "server.key-errors.invalid": "The value of {field} isn’t allowed.",
  "server.key-errors.notAllowed": "This agent’s role doesn’t allow this.",
  "server.key-errors.idTaken": "That id already belongs to another record.",
  "server.key-errors.expired": "This has expired and is no longer kept.",
  "server.key-errors.exportRunning":
    "An export is already being prepared. Wait for it to finish.",
  "server.key-errors.labelsMissing":
    "Some of these records are no longer at the site, so no labels were printed.",
  "server.key-errors.prioritySettingChanged":
    "The site’s priority table changed. Read it again, then send the work order.",
  "server.key-errors.codeTaken": "Another record already has that code.",
  "server.key-errors.locationCycle": "A location can’t be inside itself.",
  "server.key-errors.locationParentMissing":
    "The parent location doesn’t exist.",
  "server.key-errors.locationParentOtherSite":
    "The parent location is at another site.",
  "server.key-errors.assetLocationMissing":
    "The asset’s location doesn’t exist.",
  "server.key-errors.assetLocationOtherSite":
    "The asset’s location is at another site.",
  "server.key-errors.assetParentMissing": "The parent asset doesn’t exist.",
  "server.key-errors.assetParentOtherSite":
    "The parent asset is at another site.",
  "server.key-errors.assetParentOtherLocation":
    "The parent asset is at another location.",
  "server.key-errors.assetParentRetired": "The parent asset is retired.",
  "server.key-errors.assetRetired":
    "This asset is retired, so it takes no changes.",
  "server.key-errors.assetCreatedRetired":
    "A new asset can’t start as retired.",
  "server.key-errors.assetTypeArchived": "That asset type is archived.",
  "server.key-errors.assetTypeOtherOrganisation":
    "That asset type doesn’t exist.",
  "server.key-errors.assetValueUnknownField":
    "The asset type has no such field.",
  "server.key-errors.assetValueFieldRemoved":
    "That field was removed from the asset type.",
  "server.key-errors.assetValueInvalid": "A field value doesn’t fit its field.",
  "server.key-errors.workOrderStatusChanged":
    "The work order’s status changed. Read it again, then decide.",
  "server.key-errors.workOrderPriorityChanged":
    "The work order’s priority changed. Read it again, then decide.",
  "server.key-errors.workOrderLocked":
    "This work order is closed or cancelled, so it takes no changes.",
  "server.key-errors.workOrderAssetMissing":
    "The work order’s asset doesn’t exist at this site.",
  "server.key-errors.workOrderAssetRetired":
    "The work order’s asset is retired.",
  "server.key-errors.workOrderLocationMissing":
    "The work order’s location doesn’t exist at this site.",
  "server.key-errors.workOrderSubTypeInvalid":
    "That sub-type doesn’t belong to the work type.",
  "server.key-errors.workOrderPlaceFixed":
    "A work order’s asset and location can’t change.",
  "server.key-errors.workOrderFollowUpMissing":
    "The work order this follows up doesn’t exist.",
  "server.key-errors.workOrderFollowUpFixed":
    "A work order’s follow-up link can’t change.",
  "server.key-errors.workOrderScheduleIncomplete":
    "A schedule needs both a day and a shift, and a start time needs them too.",
  "server.key-errors.workOrderNeedsSchedule":
    "A scheduled work order needs a day and a shift.",
  "server.key-errors.workOrderWaitingApproval":
    "The work order is waiting for a person to approve it, so work can’t start.",
  "server.key-errors.workOrderApprovalRejected":
    "A person rejected the work order, so work can’t start until it is submitted again and approved.",
  "server.key-errors.workOrderShiftOff": "That shift doesn’t run on that day.",
  "server.key-errors.workOrderShiftInvalid":
    "That shift doesn’t exist at this site.",
  "server.key-errors.workOrderCrewInvalid":
    "That crew doesn’t exist at this site.",
  "server.key-errors.workOrderPersonInvalid":
    "One of these people can’t be assigned at this site.",
  "server.key-errors.workOrderLeadTwice":
    "The lead can’t also be listed as an assignee.",
  "server.key-errors.workOrderNotAssigned":
    "This agent isn’t assigned to the work order.",
  "server.key-errors.meterInputInvalid":
    "Send only a number in value, and the date, time and time zone it was read in recorded_at.",
  "server.key-errors.commentInputInvalid":
    "Send only the comment’s text in body, and each mention’s kind, id, label and place in the text.",
  "server.key-errors.mentionRefused":
    "Someone this mentions can’t be mentioned on this work order. Mention only people and crews from its comments’ mentionable list.",
  "server.key-errors.commentNotAuthor":
    "Only its author can edit or withdraw a comment.",
  "server.key-errors.commentEditWindow":
    "A comment can be edited for 15 minutes after it was posted. You can still withdraw it.",
  "server.key-errors.commentWithdrawalWindow":
    "The 15-minute window to propose a withdrawal has closed.",
  "server.key-errors.commentWithdrawn":
    "This comment was withdrawn, so it can’t change.",
  "server.key-errors.requestPaused":
    "Requests are paused for this asset or location.",
  "server.key-errors.requestPlaceMissing":
    "The asset or location isn’t at this site, or it was removed or retired.",
  "server.key-errors.requestLimitReached":
    "This place or this sender has reached the site’s limit of requests in an hour. Try again later.",
  "server.key-errors.requestDecided": "This request was already decided.",
  "server.key-errors.requestReasonRequired":
    "A reject needs a reason for the requester.",
  "server.key-errors.requestWorkOrderMissing":
    "The work order to merge into doesn’t exist at this site.",
  "server.key-errors.requestWorkOrderNotNew":
    "That work order can’t take this request.",
  "server.key-errors.requestWorkOrderLocked":
    "The work order to merge into is closed or cancelled.",
  "server.key-errors.relatedRequestUnavailable":
    "A related request is no longer available.",
  "server.key-errors.slowDown": {
    one: "Slow down. Try again in {count} second.",
    other: "Slow down. Try again in {count} seconds.",
  },
  "server.similarFixes.sameCause":
    "The same cause was recorded on {count} of {all} work orders.",
  "server.similarFixes.sameRemedy":
    "The same remedy was recorded on {count} of {all} work orders.",
  "server.similarFixes.samePart":
    "The same part was used on {count} of {all} work orders.",
  "server.similarFixes.sameAsset":
    "{count} of {all} work orders were on this asset.",
  "server.similarFixes.usualTime": "Work usually took about {time}.",
  "server.similarFixes.minutes": "{minutes} min",
  "server.similarFixes.hours": "{hours} h",
  "server.similarFixes.hoursMinutes": "{hours} h {minutes} min",
  "server.approvalBrief.range": "{least} to {most}",
  "server.approvalBrief.inAll": "{amount} in all",
  "server.approvalBrief.inParts": "{amount} in parts",
  "server.approvalBrief.tookAndCost":
    "Similar work took {time} and cost {cost}.",
  "server.approvalBrief.took": "Similar work took {time}.",
  "server.approvalBrief.cost": "Similar work cost {cost}.",
  "server.outsideWrites.about":
    "What would change at this site if every write by an outside program waited for a person. This is a preview: it changed nothing, and nothing has been switched. Agents and keys are shown by their Hum IDs. An Admin of this site can look one up with GET /api/agents/ and the agent’s ID.",
  "server.outsideWrites.notice":
    "Hum has not given the 90 days’ notice for this change, and the 90 days have not started.",
  "server.outsideWrites.keys":
    "Every key counts as uncertain origin, an integration’s too, because Hum can’t verify a fixed integration yet.",
  "server.outsideWrites.destinations":
    "Hum doesn’t record where an outside program runs or where it sends what it reads. This preview sends nothing anywhere.",
  "server.outsideWrites.usage":
    "Hum doesn’t estimate future writes, review time or which clients understand a waiting proposal. Recorded writes are those in this site’s audit trail.",
  "server.outsideWrites.restrictions":
    "Roles, approval rules, read-only and safety rules keep applying as they do today. A grant without effect stays without effect.",
  "server.outsideWrites.note.granted":
    "With every grant the change needs, it is saved at once today. After the move it waits for a person. A client that can’t handle a waiting proposal gets an error and nothing is written; that error isn’t designed yet.",
  "server.outsideWrites.note.alwaysWaits":
    "Nothing changes: this always waits for a person today, under any grant.",
  "server.outsideWrites.note.withdrawal":
    "Needs no grant, so it also affects agents that have none. Today an agent’s own comment is withdrawn at once. After the move the comment stays visible until a person approves. A read-only agent is already refused.",
  "server.outsideWrites.note.trustedAction":
    "Not settled: the plan asks for a trusted action by a person, but not what a key will be answered.",
  "server.outsideWrites.note.machine":
    "Not settled: it depends on how Hum will verify fixed integrations.",
  "server.outsideWrites.note.syncPull":
    "Nothing changes: it sends records the key’s roles may read.",
  "server.outsideWrites.note.mcp":
    "Nothing changes here: each tool call inside it is judged as its own call in this list.",
} as const satisfies Catalog;
