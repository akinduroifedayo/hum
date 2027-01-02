import type { Catalog } from "../../index.ts";

// English words for the mobile surface, keyed "mobile.<area>.<what>". Keys never
// change meaning: give changed words a new key so translations can't go stale.
export const mobile = {
  "mobile.similar.title": "Similar past fixes",
  "mobile.similar.cause": "Cause",
  "mobile.similar.remedy": "Remedy",
  "mobile.similar.parts": "Parts",
  "mobile.similar.partUnknown": "Part name unavailable",
  "mobile.similar.part": "{quantity} × {name}",
  "mobile.similar.time": "Time",
  "mobile.similar.same": "{asset}, same type",
  "mobile.similar.here": "This {type}",
  "mobile.similar.asset": "asset",
  "mobile.similar.location": "location",
  "mobile.similar.context": "For {code}, {place}",
  "mobile.similar.typed": "{type} {code}",
  "mobile.similar.dateUnknown": "Date unknown",
  "mobile.similar.notes": "Closed without notes",
  "mobile.similar.empty": "None yet",
  "mobile.similar.none": "No similar work finished yet",
  "mobile.similar.noneHere": "Nothing complete or closed here yet.",
  "mobile.similar.noneType":
    "Nothing complete or closed on this {type}, or on another of its type at this site.",
  "mobile.similar.loading": "Looking for similar work",
  "mobile.similar.failed": "Couldn’t look for similar work",
  "mobile.similar.retry": "Try again",
  "mobile.similar.waiting": "Waiting to send",
  "mobile.similar.waitingHeld":
    "Showing earlier work on this {type} that this phone holds. Hum looks further once this work order has synced.",
  "mobile.similar.waitingEmpty":
    "No earlier work on this {type} is on this phone. Hum looks again once this work order has synced.",
  "mobile.similar.from": "From",
  "mobile.similar.writtenToday": "Written today, {time}",
  "mobile.similar.writtenOn": "Written {day}, {time}",
  "mobile.similar.fetchedToday": "Fetched today, {time}",
  "mobile.similar.fetchedOn": "Fetched {day}, {time}",
  "mobile.similar.bothToday": "Written and fetched today, {time}",
  "mobile.similar.bothOn": "Written and fetched {day}, {time}",
  "mobile.similar.offline": "No signal",
  "mobile.similar.held":
    "Showing earlier work on this {type} that this phone holds. Work on others like it needs a connection.",
  "mobile.similar.local":
    "Showing earlier work on this {type} that this phone holds.",
  "mobile.similar.missing":
    "No earlier work on this {type} is on this phone. Hum looks again when you’re back.",
  "mobile.approvals.raised": "Raised by {name}",
  "mobile.work-orders.approval.held": "Can’t start yet. Approval is required.",
  "mobile.work-orders.approval.rejectedStop":
    "Can’t start. {name} rejected this.",
  "mobile.work-orders.approval.rejectedCheck":
    "Rejected. A planner has to submit it again.",
  "mobile.work-orders.approval.rejectedBy": "Rejected by {name}",
  "mobile.work-orders.approval.quoted": "“{reason}”",
  "mobile.approvals.any": "any {role}",
  "mobile.approvals.decidePair": "You or {other} decide this one.",
  "mobile.approvals.decideAlone": "You decide this one.",
  "mobile.approvals.another": "another {role}",
  "mobile.approvals.heldPair":
    "Nobody can start this until you or {other} approve it.",
  "mobile.approvals.heldAlone": "Nobody can start this until you approve it.",
  "mobile.approvals.emergencyWaits": "Emergency work doesn’t wait.",
  "mobile.approvals.rejectPair":
    "It goes back to the planners with your reason. It can’t start until someone changes it and you or {other} approve it.",
  "mobile.approvals.rejectAlone":
    "It goes back to the planners with your reason. It can’t start until someone changes it and you approve it.",
  "mobile.approvals.whyAsked": "Why you’re asked",
  "mobile.approvals.about": "About this approval",
  "mobile.approvals.before": "Before it can start",
  "mobile.approvals.allWork": "All work orders",
  "mobile.approvals.over": "Estimated cost over {limit}",
  "mobile.approvals.matchedCost": "{amount} was over {limit}.",
  "mobile.approvals.decider": "Approver",
  "mobile.approvals.alternate": "Backup",
  "mobile.approvals.review": "Review",
  "mobile.approvals.reassignOrder": "Reassign",
  "mobile.approvals.unsent":
    "What you typed wasn’t sent. You can copy it before you go on.",
  "mobile.approvals.costBy":
    "{name} changed the estimated cost to {amount} at {time}.",
  "mobile.approvals.costAt":
    "The estimated cost changed to {amount} at {time}.",
  "mobile.approvals.fieldBy": "{name} changed the {field} at {time}.",
  "mobile.approvals.fieldAt": "The {field} changed at {time}.",
  "mobile.approvals.todayAt": "today, {time}",
  "mobile.approvals.dayAt": "on {day}, {time}",
  "mobile.approvals.cancelBy": "{name} cancelled the work order {when}.",
  "mobile.approvals.cancelAt": "The work order was cancelled {when}.",
  "mobile.approvals.offBy": "{name} switched off the rule “{rule}” {when}.",
  "mobile.approvals.offAt": "The rule “{rule}” was switched off {when}.",
  "mobile.approvals.removeBy": "{name} removed the rule “{rule}” {when}.",
  "mobile.approvals.removeAt": "The rule “{rule}” was removed {when}.",
  "mobile.approvals.siteBy":
    "{name} switched off approval rules for this site {when}.",
  "mobile.approvals.siteAt":
    "Approval rules for this site were switched off {when}.",
  "mobile.approvals.replaceBy":
    "{name} changed the work order {when}. Another rule now applies.",
  "mobile.approvals.replaceAt":
    "Another rule took the place of “{rule}” {when}.",
  "mobile.approvals.unneededBy":
    "{name} submitted the work order again {when}. It no longer needs approval.",
  "mobile.approvals.unneededAt":
    "The work order no longer needed approval {when}.",
  "mobile.approvals.replacePerson":
    "{name} is no longer asked. The new approver is told now, and so are the planners. It goes on the work order’s record.",
  "mobile.approvals.replaceRole":
    "{group} at {site} are no longer asked. The new approver is told now, and so are the planners. It goes on the work order’s record.",
  "mobile.approvals.excluded": "{name} can already decide, as the backup.",
  "mobile.approvals.nextRule":
    "The rule “{rule}” doesn’t change, so the next one still goes to {who}.",
  "mobile.approvals.staysBackup": "{backup} stays the backup.",
  "mobile.approvals.roleGroup": "{role}s",
  "mobile.approvals.approvedResult": "Approved",
  "mobile.approvals.rejectedResult": "Rejected",
  "mobile.approvals.reassigned": "Approval reassigned",
  "mobile.approvals.hum": "Raised by Hum",
  "mobile.approvals.asked": "Asked by {name}",
  "mobile.approvals.pm": "Raised by the PM {name}",
  "mobile.approvals.nobody":
    "Nobody can decide this one. An Admin has to reassign it.",
  "mobile.approvals.role": "Any {role}",
  "mobile.approvals.or": "{name} or {backup}",
  "mobile.approvals.emergency": "Emergency, already started",
  "mobile.approvals.started": "Already started",
  "mobile.approvals.typed": "What you typed",
  "mobile.approvals.copy": "Copy what I typed",
  "mobile.approvals.brief": "Brief",
  "mobile.approvals.from": "From",
  "mobile.approvals.written": "Written {when}",
  "mobile.approvals.writtenFetched": "Written and fetched {when}",
  "mobile.approvals.writtenThenFetched": "Written {written}. Fetched {fetched}",
  "mobile.approvals.fetched": "Fetched {when}",
  "mobile.approvals.sourceOrder": "Work order",
  "mobile.approvals.similar": "Similar past fixes",
  "mobile.approvals.similarLoading": "Looking for similar work",
  "mobile.approvals.similarFailed": "Couldn’t look for similar work",
  "mobile.approvals.similarMissing":
    "No similar work was fetched to this phone. Hum looks again when you’re back.",
  "mobile.approvals.noneYet": "No similar work finished yet",
  "mobile.approvals.noneOfType":
    "Nothing complete or closed on this {type}, or on another of its type at this site.",
  "mobile.approvals.noneHere": "Nothing complete or closed here yet.",
  "mobile.approvals.costLabel": "Cost",
  "mobile.approvals.timeCost": "{time}, {cost}",
  "mobile.approvals.costAll": "{amount} in all",
  "mobile.approvals.costParts": "{amount} in parts",
  "mobile.approvals.title": "Approvals",
  "mobile.approvals.denied": "This approval is no longer available.",
  "mobile.approvals.noSignal": "No signal",
  "mobile.approvals.retry": "Try again",
  "mobile.approvals.waitingFor": "Waiting for",
  "mobile.approvals.everyone": "Everyone",
  "mobile.approvals.me": "Me",
  "mobile.approvals.empty": "Nothing is waiting for your approval",
  "mobile.approvals.allEmpty": "Nothing is waiting for approval",
  "mobile.approvals.noEstimate": "No estimate",
  "mobile.approvals.wait": "Waiting for {name}",
  "mobile.approvals.cost": "Estimated cost",
  "mobile.approvals.none": "None",
  "mobile.approvals.machine": "Machine",
  "mobile.approvals.rule": "Rule",
  "mobile.approvals.labour": "Labour hours",
  "mobile.approvals.finish": "Finish by",
  "mobile.approvals.why": "Why it’s needed",
  "mobile.approvals.priority": "Priority {number}",
  "mobile.approvals.first": "{name} decided first",
  "mobile.approvals.approved": "{name} approved this at {time}",
  "mobile.approvals.rejected": "{name} rejected this at {time}",
  "mobile.approvals.backup": "{name} is the backup approver.",
  "mobile.approvals.approver": "{name} is the approver.",
  "mobile.approvals.lateReason": "Work had already started, so it carries on.",
  "mobile.approvals.planner":
    "A planner changes it and submits it again on the web.",
  "mobile.approvals.ended": "This approval has ended",
  "mobile.approvals.fieldTitle": "Title",
  "mobile.approvals.description": "Description",
  "mobile.approvals.workType": "Work type",
  "mobile.approvals.location": "Location",
  "mobile.approvals.priorityLabel": "Priority",
  "mobile.approvals.urgency": "Urgency",
  "mobile.approvals.parts": "Reserved parts",
  "mobile.approvals.offline":
    "You can read this. Approving and rejecting need a connection, so nobody decides on old facts.",
  "mobile.approvals.unknown":
    "Not sent. Hum doesn’t know if this was recorded.",
  "mobile.approvals.failed": "Hum couldn’t load this approval.",
  "mobile.approvals.check": "Check again",
  "mobile.approvals.open": "Open work order",
  "mobile.approvals.position": "{position} of {count}",
  "mobile.approvals.previous": "Previous approval",
  "mobile.approvals.next": "Next approval",
  "mobile.approvals.changed":
    "This approval changed. Check the facts before answering again.",
  "mobile.approvals.self":
    "You asked for this yourself. The record will show it.",
  "mobile.approvals.more": "More",
  "mobile.approvals.offlineBar":
    "Approve and Reject come back when you reconnect.",
  "mobile.approvals.late":
    "Work has started and carries on. Your answer goes on the record.",
  "mobile.approvals.reject": "Reject…",
  "mobile.approvals.approve": "Approve",
  "mobile.approvals.barred": "You asked for this, so {name} decides.",
  "mobile.approvals.decides": "{name} decides this one.",
  "mobile.approvals.reassign": "Reassign…",
  "mobile.approvals.rejectTitle": "Reject this work order?",
  "mobile.approvals.reassignTitle": "Reassign this approval?",
  "mobile.approvals.rejectLate":
    "The work carries on. Your reason goes on its record, and the planners are told.",
  "mobile.approvals.reason": "Reason",
  "mobile.approvals.help": "Everyone who can open the work order reads this",
  "mobile.approvals.long": "Use {limit} characters or fewer.",
  "mobile.approvals.blank": "Write a reason to reject.",
  "mobile.approvals.new": "New approver",
  "mobile.approvals.noPeople": "Nobody else can be named approver.",
  "mobile.approvals.back": "Go back",
  "mobile.approvals.keep": "Keep {name}",
  "mobile.approvals.confirmReject": "Reject",
  "mobile.approvals.confirmReassign": "Reassign",
  "mobile.automation.title": "Automation rules",
  "mobile.automation.on": "On",
  "mobile.automation.off": "Off",
  "mobile.automation.restored": "Off since the restore",
  "mobile.automation.restoredOn": "Off since the restore on {day}",
  "mobile.automation.person": "Paused by {by}, {at}",
  "mobile.automation.humAt": "Paused by Hum at {time}",
  "mobile.automation.humOn": "Paused by Hum on {day}",
  "mobile.automation.hum": "Paused by Hum",
  "mobile.automation.gone": "{author} can’t build rules here any more.",
  "mobile.automation.limit": "It ran more than 100 times in an hour.",
  "mobile.automation.takeOver": "You become its author when it resumes.",
  "mobile.automation.matches":
    "Days covered: {days}. Would have matched: {total}.",
  "mobile.automation.unknown": "Events Hum couldn’t check: {total}.",
  "mobile.automation.unreadable": "Hum can’t read this rule",
  "mobile.automation.unreadableRule": "Hum can’t read “{name}”.",
  "mobile.automation.ruleGone":
    "This rule isn’t here any more. This is the list now.",
  "mobile.automation.unavailable": "Unavailable",
  "mobile.automation.missing": "{name} (no longer available)",
  "mobile.automation.event.work_order_created": "a work order is created",
  "mobile.automation.event.work_order_status_moved":
    "a work order changes status",
  "mobile.automation.event.asset_created": "an asset is created",
  "mobile.automation.event.asset_changed": "an asset changes",
  "mobile.automation.event.location_created": "a location is created",
  "mobile.automation.event.location_changed": "a location changes",
  "mobile.automation.event.pm_created": "a PM is created",
  "mobile.automation.event.pm_changed": "a PM changes",
  "mobile.automation.event.approval_waiting": "a work order waits for approval",
  "mobile.automation.event.approval_approved": "a work order is approved",
  "mobile.automation.event.approval_rejected": "a work order is rejected",
  "mobile.automation.event.approval_reassigned":
    "a work order’s approval is reassigned",
  "mobile.automation.event.work_on_hold": "a work order is put on hold",
  "mobile.automation.event.work_moved_back": "a work order is moved back",
  "mobile.automation.event.work_cancelled": "a work order is cancelled",
  "mobile.automation.event.work_reopened": "a work order is reopened",
  "mobile.automation.event.breakdown_on_the_spot":
    "a Breakdown is raised on the spot",
  "mobile.automation.event.safety_on_the_spot":
    "Safety work is raised on the spot",
  "mobile.automation.event.priority_one_created":
    "a Priority 1 work order is created",
  "mobile.automation.event.work_commented": "someone comments on a work order",
  "mobile.automation.event.pm_work_order_created": "a PM work order is created",
  "mobile.automation.event.pm_cycle_outcome_recorded":
    "a PM cycle outcome is recorded",
  "mobile.automation.event.work_assigned":
    "a work order is assigned to someone or to a crew",
  "mobile.automation.event.work_rescheduled":
    "a work order’s day or shift changes",
  "mobile.automation.event.work_due": "a work order is due today or overdue",
  "mobile.automation.event.work_parts_moved":
    "reserved parts are moved to another work order",
  "mobile.automation.event.work_parts_short":
    "there are not enough parts for a work order",
  "mobile.automation.event.work_parts_issued":
    "parts are issued to a work order",
  "mobile.automation.event.work_parts_returned":
    "parts from a work order are returned to stock",
  "mobile.automation.event.work_parts_picked":
    "parts for a work order are picked",
  "mobile.automation.event.work_parts_kit_ready":
    "a work order’s parts are ready to collect",
  "mobile.automation.event.meter_reading_confirmed":
    "a meter reading is confirmed",
  "mobile.automation.if.workType": "the work type is {value}",
  "mobile.automation.if.words": "the title contains all the words “{value}”",
  "mobile.automation.if.criticality": "the criticality is {value}",
  "mobile.automation.if.priority": "the priority is P{value}",
  "mobile.automation.if.urgency": "the urgency is {value}",
  "mobile.automation.if.location": "the location is at or under {value}",
  "mobile.automation.if.raised": "{value} raised it",
  "mobile.automation.if.asset": "the asset is {value}",
  "mobile.automation.if.assetType": "the asset type is {value}",
  "mobile.automation.if.subType": "the sub-type is {value}",
  "mobile.automation.if.crew": "the crew is {value}",
  "mobile.automation.if.shift": "the shift is {value}",
  "mobile.automation.if.over": "{name} is over {limit}",
  "mobile.automation.if.under": "{name} is under {limit}",
  "mobile.automation.meterOn": "{meter} on {asset}",
  "mobile.automation.anyHours": "any hours meter",
  "mobile.automation.anyCounter": "any counter",
  "mobile.automation.does.lead": "{name} as lead",
  "mobile.automation.does.subType": "sub-type {name}",
  "mobile.automation.does.fill": "fill in {names}",
  "mobile.automation.does.readiness": {
    one: "choose the readiness check {checks}",
    other: "choose the readiness checks {checks}",
  },
  "mobile.automation.does.checklist": "use the checklist {name}",
  "mobile.automation.does.raise":
    "raise the work order “{title}” with work type {type} and urgency {urgency}",
  "mobile.automation.does.purchase":
    "suggest a purchase request for {quantity} × {part}",
  "mobile.automation.does.tell": "tell {people}",
  "mobile.automation.does.call": "call {webhooks}",
  "mobile.automation.whenIfDoes": "When {event}, if {conditions}, {does}.",
  "mobile.automation.whenDoes": "When {event}, {does}.",
  "mobile.automation.empty": "No automation rules at this site.",
  "mobile.automation.computer": "Build and change rules on a computer.",
  "mobile.automation.switch":
    "Switch it on from a computer, where you can see what it would have done.",
  "mobile.automation.admin": "An Admin can switch it on, from a computer.",
  "mobile.automation.pause": "Pause",
  "mobile.automation.resume": "Resume",
  "mobile.automation.confirm": "Resume “{name}”?",
  "mobile.automation.cancel": "Cancel",
  "mobile.automation.paused": "{name} is paused.",
  "mobile.automation.resumed": "{name} is on from now.",
  "mobile.automation.pauseFailed": "Not paused. Try again.",
  "mobile.automation.resumeFailed": "Not resumed. Try again.",
  "mobile.automation.changed": "The rules changed. Check them again.",
  "mobile.automation.denied": "You can’t open automation rules at this site.",
  "mobile.automation.loading": "Loading automation rules",
  "mobile.automation.loadFailed": "Couldn’t load the automation rules",
  "mobile.automation.retry": "Try again",
  "mobile.automation.offline": "Needs a connection.",
  "mobile.automation.asOf": "As it was at {time}",
  "mobile.automation.author": "Author",
  "mobile.automation.lastRan": "Last ran",
  "mobile.automation.notYet": "Not yet",
  "mobile.automation.week": "Ran this week",
  "mobile.automation.times": {
    one: "{count} time",
    other: "{count} times",
  },
  "mobile.ask.hint": "Asks about the page you are on.",
  "mobile.ask.restore": "Return to {scope}",
  "mobile.ask.restoreHidden": "Return to your conversation",
  "mobile.ask.dismissEnded": "{message} Dismiss",
  "mobile.ask.aboutJob": "Ask about this job",
  "mobile.ask.aboutAsset": "Ask about this asset",
  "mobile.ask.aboutPage": "Ask about this page",
  "mobile.ask.starter.jobs": "Which jobs are in the backlog?",
  "mobile.ask.starter.p1": "Show P1 jobs",
  "mobile.ask.starter.p1p2": "Show P1 and P2 jobs",
  "mobile.ask.starter.priority": "Show jobs by priority",
  "mobile.ask.starter.assetJobs": "Which backlog jobs concern this asset?",
  "mobile.ask.starter.assetP1": "Show P1 jobs for this asset",
  "mobile.ask.starter.draft": "Draft a follow-up job",
  "mobile.ask.starter.draftFill": "Draft a follow-up: ",
  "mobile.ask.welcome": "What do you need to know?",
  "mobile.ask.checking": "Checking Hum’s records",
  "mobile.ask.tryAgain": "Try again",
  "mobile.ask.needsConnection":
    "Ask Hum needs a connection. You can ask here once you’re back online.",
  "mobile.ask.startHere": "Start a new conversation",
  "mobile.ask.new": "New conversation",
  "mobile.ask.minimize": "Minimize conversation",
  "mobile.ask.close": "Close",
  "mobile.ask.limit": "Hum keeps your last {count} questions here.",
  "mobile.ask.youAsked": "You asked: {question}",
  "mobile.ask.review": "Review draft",
  "mobile.ask.reject": "Reject draft",
  "mobile.ask.showAll": {
    one: "Show {count} job",
    other: "Show all {count} jobs",
  },
  "mobile.ask.showFewer": "Show fewer",
  "mobile.ask.gettingJob": "Getting this job. It opens when it arrives.",
  "mobile.ask.jobLate":
    "This job hasn’t reached this phone yet. Tap to try again.",
  "mobile.ask.openHint": "Opens the job. The conversation stays minimized.",
  "mobile.ask.question": "Your question",
  "mobile.ask.placeholder": "Ask about these jobs",
  "mobile.ask.send": "Send question",
  "mobile.ask.pmScope":
    "Ask Hum answers about Backlog jobs now, not PM compliance or this report’s dates.",
  "mobile.ask.pmUnused": "It doesn’t use these filters: {filters}.",
  "mobile.ask.chart.ask": "Ask Hum",
  "mobile.ask.chart.askNamed": "Ask Hum about {chart}",
  "mobile.ask.chart.about": "About {chart}.",
  "mobile.ask.chart.aboutIn": "About {chart} in {report}.",
  "mobile.ask.chart.dates": "The chart covers {dates}.",
  "mobile.ask.chart.scope":
    "Ask Hum answers about Backlog jobs now, not this chart’s figures or dates.",
  "mobile.ask.chart.scopeDated":
    "Ask Hum answers about Backlog jobs as they stood when this chart’s figures were counted.",
  "mobile.ask.chart.used": "It uses these filters: {filters}.",
  "mobile.ask.chart.choice": "It doesn’t use the group you chose.",
  "mobile.sites.one": "1 person",
  "mobile.sites.people": "{count} people",
  "mobile.pmHistory.chart": "Due cycles by date",
  "mobile.pmHistory.onTime": "On time",
  "mobile.pmHistory.missed": "Not on time",
  "mobile.pmHistory.compare": "{onTime} of {due} on time",
  "mobile.pmHistory.open": "Open {date}, {summary}",
  "mobile.pmHistory.previous": "Previous period",
  "mobile.pmHistory.next": "Next period",
  "mobile.pmHistory.noDue": "No cycles due",
  "mobile.pmCompare.title": "Compared with the period before",
  "mobile.pmCompare.current": "This period",
  "mobile.pmCompare.previous": "Previous period",
  "mobile.pmCompare.currentByDate": "This period by date",
  "mobile.pmCompare.previousByDate": "Previous period by date",
  "mobile.pmCompare.basis":
    "Each rate is on-time cycles over all due cycles in its period, not an average of percentages.",
  "mobile.pmCompare.up": {
    one: "Up {count} percentage point",
    other: "Up {count} percentage points",
  },
  "mobile.pmCompare.down": {
    one: "Down {count} percentage point",
    other: "Down {count} percentage points",
  },
  "mobile.pmCompare.same": "No change",
  "mobile.pmCompare.noRecords": "No PM records",
  "mobile.pmCompare.noHistory":
    "Hum has no PM records before {date}, so there is no change to show.",
  "mobile.pmCompare.noHistoryYet":
    "Hum has no PM records yet, so there is no change to show.",
  "mobile.pmCompare.partialHistory":
    "PM records start on {date}, partway through the previous period, so there is no change to show.",
  "mobile.pmCompare.nothingDueNow":
    "No PM cycles fell due in this period, so there is no change to show.",
  "mobile.pmCompare.nothingDueBefore":
    "No PM cycles fell due in the previous period, so there is no change to show.",
  "mobile.charts.valueSoFar": "{value} so far",
  "mobile.charts.due": "Due",
  "mobile.charts.rate": "Rate",
  "mobile.charts.target": "Target {value}",
  "mobile.charts.noneDue": "None due",
  "mobile.charts.noData": "No data",
  "mobile.pms.copiedPm": "Copied from {type} defaults",
  "mobile.planning.metrics": "Week summary",
  "mobile.labour.find": "Find a person",
  "mobile.labour.noResults": "No matching people",
  "mobile.register.byPriority": "Priority",
  "mobile.register.byTitle": "Title",
  "mobile.register.byCode": "ID",
  "mobile.register.kit": "Parts kit",
  "mobile.register.machine": "Machine",
  "mobile.register.permit": "Permit",
  "mobile.register.tools": "Tools",
  "mobile.workQueue.find": "Find work, asset or location",
  "mobile.workQueue.week": "Week",
  "mobile.workQueue.assetOnly": "This asset only",
  "mobile.workQueue.children": "Include children",
  "mobile.people.findAgent": "Find agent",
  "mobile.workQueue.otherChecks": " +{count}",
  "mobile.today.continue": "Step {number} of {total}",
  "mobile.workQueue.clear": "Clear filters",
  "mobile.workQueue.none": "No work orders match these filters",
  "mobile.workQueue.results": "{shown} of {total}",
  "mobile.work-orders.list.title": "Work",
  "mobile.work-orders.list.open": "Open",
  "mobile.work-orders.list.notReady": "Not ready",
  "mobile.work-orders.list.history": "History",
  "mobile.work-orders.list.search": "Search work",
  "mobile.work-orders.list.searchClose": "Close search",
  "mobile.work-orders.list.filter": "Filter work",
  "mobile.work-orders.list.filterOn": {
    one: "Filter work, {count} on",
    other: "Filter work, {count} on",
  },
  "mobile.work-orders.list.sort": "Sort by",
  "mobile.work-orders.list.sortedBy": "Sorted by {sort}",
  "mobile.work-orders.list.byFinish": "Finish time",
  "mobile.work-orders.list.show": "Show",
  "mobile.work-orders.list.mine": "Mine",
  "mobile.work-orders.list.unplanned": "Unplanned",
  "mobile.work-orders.list.plan": "Plan and readiness",
  "mobile.work-orders.list.clear": "Clear",
  "mobile.work-orders.list.clearSpoken": "Clear filters and sort",
  "mobile.work-orders.list.remove": "Remove {filter}",
  "mobile.work-orders.list.showJobs": {
    one: "Show {count} job",
    other: "Show {count} jobs",
  },
  "mobile.work-orders.list.finish": "Finish by {day}",
  "mobile.work-orders.list.late": "Late, finish by {day}",
  "mobile.work-orders.list.heldFor": "{reason}, since {time}",
  "mobile.work-orders.list.breakIn": "Break-in",
  "mobile.work-orders.list.running": "Your running job",
  "mobile.work-orders.list.noneReady": "Every open job is ready to start",
  "mobile.work-orders.list.showOpen": "Show open work",
  "mobile.work-orders.list.loading": "Loading work orders",
  "mobile.work-orders.list.failed": "Work orders didn’t load",
  "mobile.work-orders.list.offline": "No work orders on this phone yet",
  "mobile.work-orders.list.offlineBody":
    "You’re offline. They load when you’re back online.",
  "mobile.work-orders.record.checksBefore": {
    one: "{count} check before this can start",
    other: "{count} checks before this can start",
  },
  "mobile.work-orders.record.checksNotMet": {
    one: "{count} check not met",
    other: "{count} checks not met",
  },
  "mobile.work-orders.record.noChecks": "No checks apply",
  "mobile.work-orders.approval.startedBefore": "Started before approval",
  "mobile.work-orders.approval.spoken.person":
    "Waiting for approval from {name}",
  "mobile.work-orders.approval.spoken.role":
    "Waiting for approval from any {role}",
  "mobile.work-orders.approval.asOf": "as of {time}",
  "mobile.work-orders.approval.stop.person":
    "Can’t start yet. This is waiting for approval from {name}.",
  "mobile.work-orders.approval.stop.role":
    "Can’t start yet. This is waiting for approval from any {role}.",
  "mobile.work-orders.approval.stopAsOf.person":
    "Can’t start yet. Waiting for approval from {name}, as of {time}.",
  "mobile.work-orders.approval.stopAsOf.role":
    "Can’t start yet. Waiting for approval from any {role}, as of {time}.",
  "mobile.work-orders.approval.alsoCheck": "1 more check stops it too.",
  "mobile.work-orders.approval.check.label": "Approval",
  "mobile.work-orders.approval.check.person":
    "Waiting for {name} since {since}.",
  "mobile.work-orders.approval.check.role":
    "Waiting for any {role} since {since}.",
  "mobile.work-orders.approval.check.since": "{day}, as of {time}",
  "mobile.work-orders.approval.check.backup": "{name} is the backup.",
  "mobile.work-orders.approval.stillWorks":
    "You can still read this, comment and add photos. They go when you’re back.",
  "mobile.work-orders.approval.emergency.person":
    "Emergency work doesn’t wait. {name} is asked, and decides when they can.",
  "mobile.work-orders.approval.emergency.role":
    "Emergency work doesn’t wait. Any {role} is asked, and decides when they can.",
  "mobile.work-orders.approval.emergencyStarted.person":
    "Emergency work doesn’t wait. {name} still decides, and either answer goes on the record. Work carries on.",
  "mobile.work-orders.approval.emergencyStarted.role":
    "Emergency work doesn’t wait. Any {role} still decides, and either answer goes on the record. Work carries on.",
  "mobile.work-orders.record.why.permit": "Must be met before work can start",
  "mobile.work-orders.record.why.permitStarted": "Nobody has marked it met yet",
  "mobile.work-orders.record.why.parts":
    "Hum marks this when the parts are kitted",
  "mobile.work-orders.record.why.machine":
    "Nobody has marked the machine available yet",
  "mobile.work-orders.record.why.tools": "Nobody has marked it booked yet",
  "mobile.work-orders.record.why.booked":
    "Hum marks this from the purchase order",
  "mobile.work-orders.record.seeParts": "See parts",
  "mobile.work-orders.record.setBack": "Set back",
  "mobile.work-orders.record.setBackSpoken": "Set back to not met, {check}",
  "mobile.work-orders.record.markSpoken": "Mark met, {check}",
  "mobile.work-orders.record.timerRunning": "Timer running, {elapsed}",
  // The phone's words for imported work's days, as the web gives them.
  "mobile.imported.completedOn": "Completed {day}",
  "mobile.imported.noClosedDay": "No closing date",
  "mobile.imported.notInFile": "Not in the file",
  "mobile.work-orders.record.late": "Late, finish by {when}",
  "mobile.work-orders.record.with": "With {names}",
  "mobile.work-orders.record.unplanned": "Unplanned",
  "mobile.work-orders.record.breakIn": "Break-in",
  "mobile.purchase-approval.section": "Purchasing",
  "mobile.purchase-approval.title": "Limits and escalation",
  "mobile.purchase-approval.reload": "Discard and reload",
  "mobile.purchase-approval.stale":
    "These settings changed. Reload before saving.",
  "mobile.purchase-approval.invalid":
    "Enter a valid amount for both limits, or leave both blank.",
  "mobile.purchase-approval.limits": "Approval limits",
  "mobile.purchase-approval.request": "Request limit",
  "mobile.purchase-approval.order": "Order limit",
  "mobile.purchase-approval.no-escalation": "No escalation manager",
  "mobile.purchase-approval.leave": "Discard unsaved purchasing settings?",
  "mobile.purchase-approval.save": "Save changes",
  "mobile.purchases.fixtureControls": "Fixture controls",
  "mobile.purchases.notSaved": "That didn’t save. Try again.",
  "mobile.purchases.unitsInvalid": "Enter a positive whole number of units.",
  "mobile.purchases.jobUnitsInvalid":
    "Enter whole units up to the requested quantity.",
  "mobile.purchases.vendorChanged": "Vendor changed from {before} to {after}.",
  "mobile.purchases.unitsIncreased": "Units increased by {count}.",
  "mobile.purchases.costIncreased": "Total increased by {amount}.",
  "mobile.purchases.unitCostIncreased": "Price per stock unit increased.",
  "mobile.purchases.waiting": "Waiting for you",
  "mobile.purchases.loading": "Loading purchases…",
  "mobile.purchases.loadingRecord": "Loading purchase…",
  "mobile.purchases.loadFailed": "Couldn’t load purchases",
  "mobile.purchases.recordFailed": "This purchase didn’t load.",
  "mobile.purchases.noOrders": "No purchase orders yet",
  "mobile.purchases.noRequests": "No purchase requests yet",
  "mobile.purchases.changeRefused":
    "This change didn’t go through. Check the latest version before you try again.",
  "mobile.purchases.changeUnknown":
    "Hum didn’t answer, so it isn’t known whether this change was saved. Check the recorded status before you try again.",
  "mobile.purchases.requestUnknown":
    "Hum didn’t answer, so it isn’t known whether this request was saved. Submit it again from here and it won’t be raised twice.",
  "mobile.purchases.enterDelivery": "Enter the units that arrived.",
  "mobile.purchases.nothingDue":
    "Nothing is due any more: the rest was received or closed first. This delivery wasn’t recorded.",
  "mobile.purchases.rejectReason": "Write a reason to reject.",
  "mobile.purchases.closeReason": "Write a reason to close units.",
  "mobile.purchases.dateFailed": "The date didn’t save. Try again.",
  "mobile.purchases.optionsFailed":
    "The parts, vendors or prices didn’t load. Try again.",
  "mobile.purchases.draftIncomplete":
    "Choose a part, where it goes, a vendor and the units first.",
  "mobile.purchases.draftRefused":
    "This change didn’t go through. Check what you entered and try again.",
  "mobile.purchases.settingsFailed": "The purchasing settings didn’t load.",
  "mobile.purchases.settingsLoading": "Loading purchasing settings…",
  "mobile.purchases.leftOver": "Held and still due",
  "mobile.purchases.madeFor": "What it is for",
  "mobile.documents.fitVersion": "v{version}",
  "mobile.documents.pendingVersion": "{heading} · {state} · v{version}",
  "mobile.documents.refusedNote": "Needs update · Version {version}",
  "mobile.documents.noteStorageFailed":
    "Could not save this change on this phone. Try again.",
  "mobile.documents.partOwner": "Part",
  "mobile.documents.offlineNoteSaved": "Saved on device",
  "mobile.documents.offlineNoteQueued": "Queued",
  "mobile.documents.offlineNoteUploading": "Uploading",
  "mobile.documents.offlineNoteNeedsReview": "Needs review",
  "mobile.documents.offlineNoteHint":
    "No connection. Your note will be saved on this phone and sent when you’re back online.",
  "mobile.documents.offlineNoteSavedAlert":
    "Saved on this phone. It will send when you’re back online.",
  "mobile.documents.offlineNoteSaveAction": "Save note",
  "mobile.documents.offlineNoteEditRetry": "Edit and try again",
  "mobile.documents.offlineNoteDiscard": "Discard",
  "mobile.documents.offlineNoteRefusedArchived":
    "This document was archived before your note reached Hum.",
  "mobile.documents.offlineNoteRefusedNotAllowed":
    "Your permissions changed before your note reached Hum.",
  "mobile.documents.offlineNoteRefusedMissing":
    "This document or version is no longer available.",
  "mobile.documents.offlineNoteRefusedInvalid":
    "Your note couldn’t be saved. Edit it and try again.",
  "mobile.documents.offlineNoteRefusedTaken":
    "A different note already used this submission ID. Edit and try again.",
  "mobile.documents.offlineNoteRefusedOther": "Hum couldn’t apply this note.",
  "mobile.documents.keepOnPhonesError":
    "Couldn’t change Keep on phones. Try again.",
  "mobile.documents.cachedOfflineBanner":
    "No connection. Showing saved documents; editing comes back on reconnect.",
  "mobile.documents.offlineNotePendingHeading": "Waiting to send",
  "mobile.comments.photo": "Comment photo",
  "mobile.comments.uploading": "Uploading",
  "mobile.comments.guest": "Guest",
  "mobile.comments.actions": "Comment actions",
  "mobile.comments.edit": "Edit",
  "mobile.comments.withdraw": "Withdraw",
  "mobile.comments.toRequester": "To requester",
  "mobile.comments.withdrawn": "Withdrawn by {name} · {time}",
  "mobile.comments.edited": "edited",
  "mobile.comments.history": "History",
  "mobile.comments.historyTitle": "Comment history",
  "mobile.comments.current": "Now showing",
  "mobile.comments.version": "Version {number}",
  "mobile.comments.internal": "Internal",
  "mobile.comments.reach": "Shown on the status page.",
  "mobile.comments.write": "Write a comment…",
  "mobile.comments.canReadRequest": "Can read this request",
  "mobile.comments.canRead": "Can read {record}",
  "mobile.comments.removeRecording": "Remove recording",
  "mobile.comments.removePhoto": "Remove photo",
  "mobile.comments.lateEdit":
    "Your edit wasn’t applied. It reached Hum after the 15 minutes.",
  "mobile.comments.uploadFailed":
    "The comment is posted. The photo upload paused.",
  "mobile.comments.writeFailed":
    "The change didn’t reach Hum. Your draft is kept.",
  "mobile.comments.offline": "Connect to Hum to post your comment.",
  "mobile.comments.attachPhoto": "Attach a photo",
  "mobile.comments.mention": "Mention someone",
  "mobile.comments.discard": "Discard",
  "mobile.comments.cancel": "Cancel",
  "mobile.comments.postNew": "Post as new comment",
  "mobile.comments.retry": "Try again",
  "mobile.comments.save": "Save edit",
  "mobile.comments.send": "Send to requester",
  "mobile.comments.comment": "Comment",
  "mobile.comments.loading": "Loading comments",
  "mobile.comments.empty": "No comments yet",
  "mobile.comments.confirmWithdraw": "Withdraw this comment?",
  "mobile.comments.details": "Details",
  "mobile.comments.activity": "Activity",
  "mobile.comments.messages": "Messages from the maintenance team",
  "mobile.comments.message": "Message from the maintenance team",
  "mobile.comments.saved": "Saved on device",
  "mobile.comments.queued": "Queued",
  "mobile.comments.needsReview": "Needs review",
  "mobile.comments.editLeft": {
    one: "Edit · {count} min left",
    other: "Edit · {count} min left",
  },

  "mobile.onTheSpot.titleBreakdown": "Start a Breakdown now",
  "mobile.onTheSpot.titleSafety": "Start Safety work now",
  "mobile.onTheSpot.subtitle": "Skips triage. Flagged Unplanned.",
  "mobile.onTheSpot.problem": "What’s wrong?",
  "mobile.onTheSpot.stopped": "Machine is stopped",
  "mobile.onTheSpot.offline":
    "No connection. It starts on this phone now. Code given when it uploads; the planner sees it then.",
  "mobile.onTheSpot.start": "Create and start",
  "mobile.onTheSpot.urgency": "Choose urgency",
  "mobile.onTheSpot.urgencyRequired": "Choose an urgency.",
  "mobile.onTheSpot.saveFailed": "Couldn’t start this work order. Try again.",
  "mobile.onTheSpot.titleLength": "Describe the problem in 1–200 characters.",
  "mobile.onTheSpot.scanMiss": "Choose an active asset saved at this site.",
  "mobile.onTheSpot.switch": "Starting this pauses your timer on {work}.",
  "mobile.SignedIn.SignedIn.content.sheetFooter.syncState": "Live",
  "mobile.asset-types.copy.plural": "{one}s",
  "mobile.asset-types.copy.typesScreen.title": "Asset types",
  "mobile.asset-types.copy.typesScreen.back": "Manage",
  "mobile.asset-types.copy.typesScreen.newType": "New asset type",
  "mobile.asset-types.copy.typesScreen.find.summary": "Find type or field",
  "mobile.asset-types.copy.typesScreen.mostUsed": "Most used",
  "mobile.asset-types.copy.typesScreen.all": "All",
  "mobile.asset-types.copy.typesScreen.starter": "Starter",
  "mobile.asset-types.copy.typesScreen.custom": "Custom",
  "mobile.asset-types.copy.typesScreen.archived": "Archived",
  "mobile.asset-types.copy.typesScreen.summary":
    "{org} · {starter} starter, {custom} custom",
  "mobile.asset-types.copy.typesScreen.rowLine": "field",
  "mobile.asset-types.copy.typesScreen.rowLine.2": "asset",
  "mobile.asset-types.copy.typesScreen.rowLine.3": "Custom",
  "mobile.asset-types.copy.typesScreen.crit": "Crit {level}",
  "mobile.asset-types.copy.typesScreen.notScored": "Not scored",
  "mobile.asset-types.copy.typesScreen.readOnly":
    "Read-only · Company-level Manager or Admin can edit",
  "mobile.asset-types.copy.typesScreen.showArchived": "Archived types · {n}",
  "mobile.asset-types.copy.typesScreen.archivedHelp":
    "Archived types are hidden from lists and pickers. Nothing was deleted.",
  "mobile.asset-types.copy.typesScreen.archivedBack": "Asset types",
  "mobile.asset-types.copy.typesScreen.loading": "Loading…",
  "mobile.asset-types.copy.emptyTypes.customTitle": "No custom asset types yet",
  "mobile.asset-types.copy.emptyTypes.customBody":
    "Custom types are shared across your organisation, alongside the 34 starter types.",
  "mobile.asset-types.copy.emptyTypes.browseStarter":
    "Browse {n} starter types",
  "mobile.asset-types.copy.emptyTypes.noMatchTitle":
    "No asset types match “{query}”",
  "mobile.asset-types.copy.emptyTypes.noMatchBody":
    "Check the spelling, or reset the search.",
  "mobile.asset-types.copy.emptyTypes.resetSearch": "Reset search",
  "mobile.asset-types.copy.emptyTypes.newNamed": "New type “{query}”",
  "mobile.asset-types.copy.emptyTypes.archivedTitle": "No archived types",
  "mobile.asset-types.copy.emptyTypes.archivedBody":
    "A custom type with no assets can be archived from its page.",
  "mobile.asset-types.copy.emptyTypes.firstTitle":
    "Asset types haven’t loaded yet",
  "mobile.asset-types.copy.emptyTypes.firstBody":
    "Connect to the internet once to see your organisation’s asset types on this phone.",
  "mobile.asset-types.copy.loadError.title": "Couldn’t refresh.",
  "mobile.asset-types.copy.loadError.body": "Showing what this phone saved.",
  "mobile.asset-types.copy.loadError.action": "Try again",
  "mobile.asset-types.copy.noConnection.title": "No connection.",
  "mobile.asset-types.copy.noConnection.body": "Asset types are read-only.",
  "mobile.asset-types.copy.typePage.back": "Asset types",
  "mobile.asset-types.copy.typePage.more": "More actions",
  "mobile.asset-types.copy.typePage.details": "Details",
  "mobile.asset-types.copy.typePage.activity": "Activity",
  "mobile.asset-types.copy.typePage.activityCount":
    "Activity · {toLocaleString}",
  "mobile.asset-types.copy.typePage.starterType": "Starter type",
  "mobile.asset-types.copy.typePage.customType": "Custom type",
  "mobile.asset-types.copy.typePage.subline": "Starter type",
  "mobile.asset-types.copy.typePage.subline.2": "Custom type",
  "mobile.asset-types.copy.typePage.subline.3": "asset",
  "mobile.asset-types.copy.typePage.subline.4": "{value} · {plural} at {site}",
  "mobile.asset-types.copy.typePage.archivedSubline": "asset",
  "mobile.asset-types.copy.typePage.archivedSubline.2":
    "Custom type · {plural} · Hidden from pickers",
  "mobile.asset-types.copy.typePage.archivedTag": "Archived",
  "mobile.asset-types.copy.typePage.archivedTitle":
    "Archived on {when} by {who}",
  "mobile.asset-types.copy.typePage.archivedTitle.2": "Archived on {when}",
  "mobile.asset-types.copy.typePage.archivedBody":
    "Hidden from asset type lists and pickers. Nothing was deleted; bring it back any time.",
  "mobile.asset-types.copy.typePage.archivedFoot":
    "Read-only while archived. Bring {type} back to edit its fields or use it on new assets.",
  "mobile.asset-types.copy.typePage.bringBack": "Bring back",
  "mobile.asset-types.copy.typePage.extraFields": "{type} extra fields",
  "mobile.asset-types.copy.typePage.extraFieldsShort": "Extra fields",
  "mobile.asset-types.copy.typePage.addField": "Add field",
  "mobile.asset-types.copy.typePage.fieldsFootEdit":
    "Every asset also has Make, Model, Serial number and Installed. Tap a field to rename, reorder or remove it.",
  "mobile.asset-types.copy.typePage.fieldsFoot":
    "Every asset also has Make, Model, Serial number and Installed.",
  "mobile.asset-types.copy.typePage.noFields": "No extra fields yet.",
  "mobile.asset-types.copy.typePage.fieldLine": "Required",
  "mobile.asset-types.copy.typePage.usage": "{used} of {total}",
  "mobile.asset-types.copy.typePage.usageSpoken": "asset",
  "mobile.asset-types.copy.typePage.usageSpoken.2": "has",
  "mobile.asset-types.copy.typePage.usageSpoken.3": "have",
  "mobile.asset-types.copy.typePage.usageSpoken.4": "{plural} {value} a value",
  "mobile.asset-types.copy.typePage.usageSpoken.5":
    "{used} of {total} assets have a value",
  "mobile.asset-types.copy.typePage.criticalityGroup": "Default criticality",
  "mobile.asset-types.copy.typePage.criticalityRow": "Default criticality",
  "mobile.asset-types.copy.typePage.criticalityAnswers":
    "Default criticality answers",
  "mobile.asset-types.copy.typePage.criticalityFoot":
    "Used for new {type} assets with no parent asset. Child assets start from their parent’s answers.",
  "mobile.asset-types.copy.typePage.notScoredTitle":
    "No default criticality answers",
  "mobile.asset-types.copy.typePage.notScoredBody":
    "New {type} assets with no parent asset start as Not scored and are treated as C for priority.",
  "mobile.asset-types.copy.typePage.editDefaults": "Edit defaults",
  "mobile.asset-types.copy.typePage.setDefaults": "Set defaults",
  "mobile.asset-types.copy.typePage.drawingGroup": "Icon",
  "mobile.asset-types.copy.typePage.noDrawing": "Generic icon",
  "mobile.asset-types.copy.typePage.chooseDrawing": "Choose icon",
  "mobile.asset-types.copy.typePage.changeDrawing": "Change",
  "mobile.asset-types.copy.typePage.source": "Source",
  "mobile.asset-types.copy.typePage.starterSource":
    "Built-in Hum library · Cannot be archived",
  "mobile.asset-types.copy.typePage.scope": "Scope",
  "mobile.asset-types.copy.typePage.scopeValue": "Shared across {org}",
  "mobile.asset-types.copy.typePage.scopeEdit":
    "Company-level Manager or Admin can edit",
  "mobile.asset-types.copy.typePage.assetsUsing": "Assets using this type",
  "mobile.asset-types.copy.typePage.assetsUsingValue": "asset",
  "mobile.asset-types.copy.typePage.assetsUsingValue.2":
    "{plural} at {siteName} · {total} across all sites",
  "mobile.asset-types.copy.typePage.lastUpdated": "Last updated",
  "mobile.asset-types.copy.typePage.editType": "Edit type",
  "mobile.asset-types.copy.typePage.archive": "Archive",
  "mobile.asset-types.copy.typePage.moveUp": "Move up",
  "mobile.asset-types.copy.typePage.moveDown": "Move down",
  "mobile.asset-types.copy.typePage.renameOrEdit": "Rename or edit",
  "mobile.asset-types.copy.typePage.removeField": "Remove field",
  "mobile.asset-types.copy.typePage.cancel": "Cancel",
  "mobile.asset-types.copy.typePage.noActivity": "No changes yet.",
  "mobile.asset-types.copy.typePage.pageOffline":
    "This type opens on this phone once it has been seen with a connection.",
  "mobile.asset-types.copy.typePage.activityOffline":
    "Activity shows once this phone has opened the type with a connection.",
  "mobile.asset-types.copy.typePage.removedGroup": "Removed fields",
  "mobile.asset-types.copy.typePage.removedLine":
    "{line} · Removed on {when} by {who}",
  "mobile.asset-types.copy.typePage.removedKept": "No saved values",
  "mobile.asset-types.copy.typePage.removedKept.2": "asset",
  "mobile.asset-types.copy.typePage.removedKept.3":
    "{plural} keep saved values",
  "mobile.asset-types.copy.typePage.removedFoot":
    "Removed fields no longer show on {type} forms. Assets with a saved value keep it read-only, in exports and in the audit trail.",
  "mobile.asset-types.copy.defaultPms.tapToRead": "Tap a PM to read its steps",
  "mobile.asset-types.copy.defaultPms.remove": "Remove",
  "mobile.asset-types.copy.defaultPms.save": "Save",
  "mobile.asset-types.copy.defaultPms.newPm": "+ New PM",
  "mobile.asset-types.copy.defaultPms.goneTitle": "This default PM was removed",
  "mobile.asset-types.copy.defaultPms.goneBody":
    "Someone else removed it first. What you typed is kept here, but it can't be saved.",
  "mobile.asset-types.copy.defaultPms.assetNone": "No PMs on this asset yet.",
  "mobile.asset-types.copy.typePage.about": "About this type",
  "mobile.asset-types.copy.typePage.moving": "Moving…",
  "mobile.asset-types.copy.criticality.title": "Default criticality",
  "mobile.asset-types.copy.criticality.save": "Save",
  "mobile.asset-types.copy.criticality.score": "{label}, {score} of 5",
  "mobile.asset-types.copy.criticality.setsLevel": "Sets the level",
  "mobile.asset-types.copy.criticality.levelTitle":
    "Default Criticality {level}",
  "mobile.asset-types.copy.criticality.levelBody":
    "Set by the highest answer: {question} {answer}. 5 is A, 4 is B, 3 is C, 1 or 2 is D.",
  "mobile.asset-types.copy.criticality.unsetTitle": "Not scored yet",
  "mobile.asset-types.copy.criticality.unsetBody":
    "Answer all four questions to set a default level.",
  "mobile.asset-types.copy.criticality.info": "{type} asset",
  "mobile.asset-types.copy.criticality.info.2":
    "Default answers apply only to new {type} assets that have no parent asset. Child assets start from their parent’s answers. Existing {plural} keep the answers they already have.",
  "mobile.asset-types.copy.criticality.incomplete":
    "Answer all four questions.",
  "mobile.asset-types.copy.criticality.questions.safety":
    "If it fails, could someone get hurt?",
  "mobile.asset-types.copy.criticality.questions.production":
    "If it stops, how much output is lost?",
  "mobile.asset-types.copy.criticality.questions.quality":
    "If it runs badly, does product quality suffer?",
  "mobile.asset-types.copy.criticality.questions.repairCost":
    "How costly is a repair or replacement?",
  "mobile.asset-types.copy.fieldForm.addTitle": "Add extra field",
  "mobile.asset-types.copy.fieldForm.editTitle": "Rename or edit field",
  "mobile.asset-types.copy.fieldForm.add": "Add",
  "mobile.asset-types.copy.fieldForm.save": "Save",
  "mobile.asset-types.copy.fieldForm.close": "Close",
  "mobile.asset-types.copy.fieldForm.name": "Field name",
  "mobile.asset-types.copy.fieldForm.nameHelp":
    "Shown on {type} assets, forms and exports.",
  "mobile.asset-types.copy.fieldForm.was": "Was “{old}”",
  "mobile.asset-types.copy.fieldForm.kind": "Field type",
  "mobile.asset-types.copy.fieldForm.unit": "Unit",
  "mobile.asset-types.copy.fieldForm.unitHelp":
    "Optional. For example mm, kW or psi.",
  "mobile.asset-types.copy.fieldForm.choices": "Choices",
  "mobile.asset-types.copy.fieldForm.choicesHelp":
    "Separate choices with commas.",
  "mobile.asset-types.copy.fieldForm.choicesKept":
    "Existing choices keep their saved values when renamed.",
  "mobile.asset-types.copy.fieldForm.choiceLabel": "Choice {n}",
  "mobile.asset-types.copy.fieldForm.addChoice": "Add choice",
  "mobile.asset-types.copy.fieldForm.removeChoice": "Remove choice {n}",
  "mobile.asset-types.copy.fieldForm.moveChoice": "Move choice {n} {direction}",
  "mobile.asset-types.copy.fieldForm.required": "Required on new assets",
  "mobile.asset-types.copy.fieldForm.requiredHelp":
    "Asked when creating or editing a {type}.",
  "mobile.asset-types.copy.fieldForm.locked": "{type} asset",
  "mobile.asset-types.copy.fieldForm.locked.2": "has",
  "mobile.asset-types.copy.fieldForm.locked.3": "have",
  "mobile.asset-types.copy.fieldForm.locked.4":
    "Locked because {plural} already {value} saved values here.",
  "mobile.asset-types.copy.fieldForm.impactAddTitle":
    "What happens to existing {type} assets ({n})",
  "mobile.asset-types.copy.fieldForm.impactAddOptional": "{type} asset",
  "mobile.asset-types.copy.fieldForm.impactAddOptional.2":
    "Existing {plural} start with {field} blank. Nothing else changes.",
  "mobile.asset-types.copy.fieldForm.impactAddRequired": "{type} asset",
  "mobile.asset-types.copy.fieldForm.impactAddRequired.2":
    "Existing {plural} keep working with {field} blank. People are asked to fill it in only when they edit one of those assets or add a new {type}.",
  "mobile.asset-types.copy.fieldForm.impactEditTitle":
    "What happens to existing assets",
  "mobile.asset-types.copy.fieldForm.impactEdit": "{type} asset",
  "mobile.asset-types.copy.fieldForm.impactEdit.2": "saved value",
  "mobile.asset-types.copy.fieldForm.impactEdit.3":
    "Renaming updates the label on all {plural} right away. All {plural2} stay intact — nothing is cleared. The previous name stays in the audit trail.",
  "mobile.asset-types.copy.fieldForm.audit": "Goes in the audit trail.",
  "mobile.asset-types.copy.fieldForm.thisField": "this field",
  "mobile.asset-types.copy.fieldForm.errorSummary": "Fix 1 thing to save.",
  "mobile.asset-types.copy.fieldForm.errorSummary.2": "Fix {n} things to save.",
  "mobile.asset-types.copy.fieldForm.pickKind": "Field type",
  "mobile.asset-types.copy.removeField.title": "Remove field",
  "mobile.asset-types.copy.removeField.heading":
    "Remove “{field}” from {type}?",
  "mobile.asset-types.copy.removeField.sub":
    "Changes apply across {org} and go in the audit trail.",
  "mobile.asset-types.copy.removeField.impact": "{type} asset",
  "mobile.asset-types.copy.removeField.impact.2": "{used} of {plural}",
  "mobile.asset-types.copy.removeField.impact.3": "has",
  "mobile.asset-types.copy.removeField.impact.4": "have",
  "mobile.asset-types.copy.removeField.impact.5":
    "{value} {value2} a saved value",
  "mobile.asset-types.copy.removeField.none":
    "No {type} assets have a saved value for this field.",
  "mobile.asset-types.copy.removeField.more": "and {n} more {type} assets",
  "mobile.asset-types.copy.removeField.rulesTitle":
    "What happens to existing assets",
  "mobile.asset-types.copy.removeField.ruleStops":
    "{field} stops showing on {type} forms and blank assets.",
  "mobile.asset-types.copy.removeField.ruleKept": "asset",
  "mobile.asset-types.copy.removeField.ruleKept.2":
    "On those {plural}, saved values stay read-only under Removed fields on the asset page, in exports and in the audit trail.",
  "mobile.asset-types.copy.removeField.ruleNothing":
    "Nothing is deleted. Retired assets stay untouched.",
  "mobile.asset-types.copy.removeField.ruleReAdd":
    "Adding a field with the same name later starts it as a new field.",
  "mobile.asset-types.copy.removeField.confirm": "Remove field",
  "mobile.asset-types.copy.removeField.keep": "Keep field",
  "mobile.asset-types.copy.archiveType.title": "Archive “{type}”?",
  "mobile.asset-types.copy.archiveType.body":
    "{type} has no assets across {org}. Archiving hides {type2} from asset type lists and pickers. Its fields and audit trail stay in Hum, and a company-level Manager or Admin can bring it back any time. Nothing is deleted.",
  "mobile.asset-types.copy.archiveType.keep": "Keep active",
  "mobile.asset-types.copy.archiveType.confirm": "Archive type",
  "mobile.asset-types.copy.archiveType.blockedTitle": "Can’t archive “{type}”",
  "mobile.asset-types.copy.archiveType.blockedBody": "asset",
  "mobile.asset-types.copy.archiveType.blockedBody.2":
    "{plural} at {org} still use {type}. Only a custom type with no assets can be archived. Change those assets to another type first.",
  "mobile.asset-types.copy.archiveType.close": "Close",
  "mobile.asset-types.copy.newType.title": "New asset type",
  "mobile.asset-types.copy.newType.editTitle": "Edit type",
  "mobile.asset-types.copy.newType.create": "Create",
  "mobile.asset-types.copy.newType.save": "Save",
  "mobile.asset-types.copy.newType.close": "Close",
  "mobile.asset-types.copy.newType.name": "Asset type name",
  "mobile.asset-types.copy.newType.namePlaceholder":
    "For example, Washdown station",
  "mobile.asset-types.copy.newType.nameHelp":
    "Shared across {org}. Must be unique.",
  "mobile.asset-types.copy.newType.fields": "Extra fields",
  "mobile.asset-types.copy.newType.startBlank": "Start blank",
  "mobile.asset-types.copy.newType.copyFrom": "Copy from {type}",
  "mobile.asset-types.copy.newType.pickCopy": "Copy extra fields from",
  "mobile.asset-types.copy.newType.drawing": "Icon",
  "mobile.asset-types.copy.newType.noDrawing": "Generic icon",
  "mobile.asset-types.copy.newType.criticalityNote":
    "Default criticality starts as Not scored. Set it on the type page.",
  "mobile.asset-types.copy.newType.audit": "Goes in the audit trail.",
  "mobile.asset-types.copy.saveError.conflict":
    "Someone else changed this type a moment ago. Hum loaded their version; check it and try again.",
  "mobile.asset-types.copy.saveError.noConnection":
    "No connection. Changing a type needs a connection.",
  "mobile.asset-types.copy.saveError.tryAgain": "Try again",
  "mobile.asset-types.copy.activity.created": "extra field",
  "mobile.asset-types.copy.activity.created.2": "Started with {plural}",
  "mobile.asset-types.copy.activity.added": "Added field “{field}”",
  "mobile.asset-types.copy.activity.removed":
    "Removed field “{field}” · Saved values kept",
  "mobile.asset-types.copy.activity.renamed": "Renamed field “{from}” → “{to}”",
  "mobile.asset-types.copy.activity.required": "required",
  "mobile.asset-types.copy.activity.required.2": "optional",
  "mobile.asset-types.copy.activity.required.3":
    "“{field}” is now {value} on new assets",
  "mobile.asset-types.copy.activity.unit": "none",
  "mobile.asset-types.copy.activity.unit.2":
    "“{field}” unit: {value} → {value2}",
  "mobile.asset-types.copy.activity.kind": "“{field}” type: {from} → {to}",
  "mobile.asset-types.copy.activity.choices":
    "Changed the choices on “{field}”",
  "mobile.asset-types.copy.activity.order": "New order: {join}",
  "mobile.asset-types.copy.activity.name": "Name: “{from}” → “{to}”",
  "mobile.asset-types.copy.activity.drawing": "Icon: {from} → {to}",
  "mobile.asset-types.copy.activity.defaults":
    "Default criticality: {from} → {to}",
  "mobile.asset-types.page.actionLabels.create": "Created the type",
  "mobile.asset-types.page.actionLabels.edit-type":
    "Changed the name or drawing",
  "mobile.asset-types.page.actionLabels.set-defaults":
    "Changed default criticality",
  "mobile.asset-types.page.actionLabels.add-field": "Added a field",
  "mobile.asset-types.page.actionLabels.edit-field": "Changed a field",
  "mobile.asset-types.page.actionLabels.move-field": "Reordered fields",
  "mobile.asset-types.page.actionLabels.remove-field": "Removed a field",
  "mobile.asset-types.page.actionLabels.add-default-pm": "Added default PM",
  "mobile.asset-types.page.actionLabels.edit-default-pm": "Edited default PM",
  "mobile.asset-types.page.actionLabels.move-default-pm": "Moved default PM",
  "mobile.asset-types.page.actionLabels.remove-default-pm":
    "Removed default PM",
  "mobile.asset-types.page.actionLabels.archive": "Archived the type",
  "mobile.asset-types.page.actionLabels.restore": "Brought the type back",
  "mobile.asset-types.page.actionLabels.update": "Changed the type",
  "mobile.asset-types.page.critText": "Crit {level}",
  "mobile.asset-types.page.critText.2": "Not scored",
  "mobile.asset-types.page.drawingText": "Generic icon",
  "mobile.assets.AssetDetails.AssetRow.label": "Stopped",
  "mobile.assets.AssetForm.AssetForm.entry.options.label": "Yes",
  "mobile.assets.AssetForm.AssetForm.entry.options.label.2": "No",
  "mobile.assets.AssetForm.AssetForm.addLabel": "Confirm and add asset",
  "mobile.assets.AssetForm.AssetForm.label": "Keep this photo on the asset",
  "mobile.assets.AssetForm.AssetForm.hint":
    "Connection needed to keep the photo.",
  "mobile.assets.AssetForm.AssetForm": " · Connection needed",
  "mobile.assets.AssetForm.AssetForm.2": "Keep this photo on the asset{value}",
  "mobile.cost.CostReadout.loading": "Loading cost…",
  "mobile.cost.CostReadout.offline": "Cost needs a connection.",
  "mobile.cost.CostReadout.denied": "Cost isn’t available to you here.",
  "mobile.cost.CostReadout.loadFailedTitle": "Couldn’t load cost",
  "mobile.cost.CostReadout.retry": "Try again",
  "mobile.cost.CostReadout.corrected":
    "Corrected by {name}: was {was}. {reason}",
  "mobile.cost.CostReadout.correct": "Correct",
  "mobile.cost.correct.title": "Correct cost line",
  "mobile.cost.correct.cancel": "Cancel",
  "mobile.cost.correct.close": "Close",
  "mobile.cost.correct.save": "Save correction",
  "mobile.cost.time.loading": "Loading time entries…",
  "mobile.cost.time.offline":
    "Time entries and category corrections need a connection.",
  "mobile.cost.time.loadFailedTitle": "Couldn’t load time entries",
  "mobile.cost.time.history": "Corrected by {name}. {time}. {reason}",
  "mobile.cost.time.currentOption": "{category} (Current)",
  "mobile.cost.time.correct": "Correct category",
  "mobile.cost.time.title": "Correct category",
  "mobile.cost.time.entry": "{name} · {duration} · {category}",
  "mobile.cost.time.reason": "Reason",
  "mobile.cost.time.reasonRequired": "Add a reason for the correction.",
  "mobile.cost.time.save": "Save correction",
  "mobile.cost.time.offlineSave":
    "Correcting a category needs a connection. Your reason is kept.",
  "mobile.cost.time.changed":
    "This entry was changed since you opened it. Close and start again from the current entry. Your reason is kept until then.",
  "mobile.cost.time.unchanged": "Choose a different category.",
  "mobile.cost.time.categoryInvalid":
    "That category isn’t available any more. Choose another.",
  "mobile.cost.time.notCorrectable":
    "This entry can’t be corrected now. The work order may be closed or your access changed.",
  "mobile.cost.time.saveFailed": "The correction wasn’t saved. Try again.",
  "mobile.cost.correct.saving": "Saving…",
  "mobile.cost.correct.description": "Description",
  "mobile.cost.correct.amount": "Amount ({currency})",
  "mobile.cost.correct.category": "Category",
  "mobile.cost.correct.choose": "Choose",
  "mobile.cost.correct.reason": "Reason",
  "mobile.cost.correct.reasonHelp":
    "Shown with the line, alongside what it was.",
  "mobile.cost.correct.receiptKept": "The receipt stays attached as it is.",
  "mobile.cost.correct.newer":
    "This line has changed since you started: it now reads {now}. Your correction hasn’t been saved.",
  "mobile.cost.correct.useNewer": "Apply my correction to the new version",
  "mobile.cost.correct.offline":
    "Correcting needs a connection. Your changes are kept.",
  "mobile.cost.correct.incomplete":
    "Fill in every field. The amount needs two decimal places, like 12.50.",
  "mobile.cost.correct.failed": "The correction couldn’t be saved. Try again.",
  "mobile.cost.correct.roleRefused":
    "Only a Supervisor can correct cost lines.",
  "mobile.cost.correct.notFound": "This cost line no longer exists.",
  "mobile.cost.correct.locked":
    "This work order is closed, so its cost can’t be corrected.",
  "mobile.cost.correct.changed":
    "Someone changed this line while you were editing. Nothing was saved.",
  "mobile.cost.correct.unchanged":
    "Nothing has changed. Edit a field before saving.",
  "mobile.cost.correct.categoryInvalid":
    "That category is no longer in use. Choose another.",
  "mobile.cost.correct.receiptInvalid":
    "The receipt on this line couldn’t be kept. Nothing was saved.",
  "mobile.cost.correct.invalid": "Check the fields and try again.",
  "mobile.cost.CostReadout.excludingLabour": "excluding labour",
  "mobile.cost.CostReadout.notShown": "Not shown",
  "mobile.cost.CostReadout.hours": "{value} h",
  "mobile.cost.CostReadout.lines": "{value} lines",
  "mobile.cost.CostReadout.labour": "Labour",
  "mobile.cost.CostReadout.parts": "Parts",
  "mobile.cost.CostReadout.services": "Services",
  "mobile.cost.CostReadout.other": "Other",
  "mobile.cost.CostReadout.title": "Cost",
  "mobile.cost.CostReadout.all": "All",
  "mobile.cost.CostReadout.kindLines": "{kind} · {value} lines",
  "mobile.cost.CostReadout.empty": "No cost yet",
  "mobile.cost.CostReadout.emptyKind": "No {kind} lines",
  "mobile.cost.CostReadout.noRate": "No rate",
  "mobile.cost.CostReadout.pending": "—",
  "mobile.cost.rollup.period.30d": "Last 30 days",
  "mobile.cost.rollup.period.year": "This year",
  "mobile.cost.rollup.scope": "{from} to {to}",
  "mobile.cost.rollup.scopeAndChildren": {
    one: "{from} to {to} · includes {count} child asset",
    other: "{from} to {to} · includes {count} child assets",
  },
  "mobile.cost.rollup.direct":
    "Direct charges to this asset: {amount} · {value} lines",
  "mobile.cost.rollup.allAssets": "All assets",
  "mobile.cost.rollup.newestFirst": "{value} lines · newest first",
  "mobile.cost.rollup.noAssetLines": "No cost lines on {name} in this period",
  "mobile.cost.rollup.groupTitle": "{kind} on {code} · {value} lines",
  "mobile.cost.rollup.codeOnUpload": "Code on upload",
  "mobile.cost.rollup.showMore": "Show more",
  "mobile.cost.rollup.openWorkOrder": "Open work order {code}",
  "mobile.people.recordStops": "Record downtime without a work order",
  "mobile.people.recordStopsHelp":
    "On any machine at this site. Gives no rights to work orders or to correct downtime.",
  "mobile.stopReview.newTitle": "This downtime record wasn’t added",
  "mobile.stopReview.answerTitle": "Your answers weren’t added",
  "mobile.stopReview.correctTitle": "Your correction wasn’t applied",
  "mobile.stopReview.open": "Open asset",
  "mobile.stopReview.stopped": "Stopped {time}",
  "mobile.stopReview.cleared": "Cleared",
  "mobile.stopReview.blank": "Not answered",
  "mobile.stopReview.notYet": "Not yet",
  "mobile.stopReview.none": "None",
  "mobile.stopReview.other": "Other answers in view",
  "mobile.stopReview.reason": "Reason for the correction",
  "mobile.stopReview.left": "Left as they were: {fields}",
  "mobile.stopReview.discard":
    "Discard drops your change. Hum keeps what it has.",
  "mobile.stopReview.site": "You no longer belong to this site.",
  "mobile.stopReview.gone": "This stop isn’t available to you any more.",
  "mobile.stopReview.recordPermission":
    "You may no longer record downtime here. Ask someone who can to record this stop.",
  "mobile.stopReview.answerPermission":
    "You may no longer add answers to this stop. Ask a Supervisor to correct it.",
  "mobile.stopReview.correctPermission":
    "You may no longer correct downtime here. Ask a Supervisor to correct this stop.",
  "mobile.stopReview.conflict":
    "This stop already has a different answer, and that one stays. If it’s wrong, open the stop and correct it.",
  "mobile.stopReview.evidence":
    "This stop, or another answer you had in view, changed first. Check the stops on this machine, then correct it again.",
  "mobile.stopReview.concurrent":
    "Hum already holds another stop of this machine that isn’t over. Check both stops, then correct the one that’s wrong.",
  "mobile.stopReview.newReason":
    "“{name}” isn’t on this site’s list, so this stop isn’t in Hum. Record it again with a reason from the list.",
  "mobile.stopReview.answerReason":
    "“{name}” isn’t on this site’s list. Tell a Supervisor why the machine stopped.",
  "mobile.stopReview.fixReason":
    "“{name}” isn’t on this site’s list. Open the stop and correct it.",
  "mobile.stopReview.correctReason":
    "“{name}” isn’t on this site’s list. Correct the stop again with a reason from the list.",
  "mobile.stopReview.newComponent":
    "“{name}” isn’t on this machine or the site’s list, so this stop isn’t in Hum. Record it again with another component, or none.",
  "mobile.stopReview.answerComponent":
    "“{name}” isn’t on this machine or the site’s list. Tell a Supervisor which part failed.",
  "mobile.stopReview.fixComponent":
    "“{name}” isn’t on this machine or the site’s list. Open the stop and correct it.",
  "mobile.stopReview.correctComponent":
    "“{name}” isn’t on this machine or the site’s list. Correct the stop again with another component, or none.",
  "mobile.stops.from": "Stop of {start}",
  "mobile.stops.refused.asset_retired":
    "This asset is retired, so its downtime can’t change.",
  "mobile.stops.refused.not_assigned":
    "You may no longer record downtime here. Ask a Supervisor to record it.",
  "mobile.stops.refused.already_stopped":
    "Hum already holds another stop of this machine that isn’t over.",
  "mobile.stops.refused.already_restarted":
    "Hum already holds another restart for this stop.",
  "mobile.stops.refused.before_stop":
    "The restart is before the stop, or the times can’t be read.",
  "mobile.stops.refused.already_linked":
    "This stop is already on a work order.",
  "mobile.stops.refused.changed":
    "Someone changed this stop first. Open it and correct it again.",
  "mobile.stops.refused.already_answered":
    "This stop already has a different answer, and that one stays. If it’s wrong, ask a Supervisor to correct it.",
  "mobile.stops.refused.reason_invalid":
    "That reason isn’t on this site’s list. Tell a Supervisor why the machine stopped.",
  "mobile.stops.refused.component_invalid":
    "That part isn’t on this machine or the site’s list. Tell a Supervisor which part failed.",
  "mobile.stops.refused.link": "This stop can’t be linked to that work order.",
  "mobile.stops.title": "Downtime",
  "mobile.stops.now": "Downtime now",
  "mobile.stops.all": "All stops",
  "mobile.stops.open": "Open this stop",
  "mobile.stops.earlier": "Record an earlier stop",
  "mobile.stops.sendsLater":
    "Sends when you have signal. No work order was made.",
  "mobile.stops.close": "Close",
  "mobile.stops.notHere": "This stop isn’t on this phone.",
  "mobile.stops.planned": "Planned?",
  "mobile.stops.recordedBy": "Recorded by",
  "mobile.stops.reachedHum": "Reached Hum",
  "mobile.stops.workOrder": "Work order",
  "mobile.stops.reason": "Reason",
  "mobile.stops.link": "Link work order",
  "mobile.stops.unlink": "Unlink work order",
  "mobile.stops.unlinkHelp":
    "The stop and its times stay. Say why it doesn’t belong to this work order.",
  "mobile.stops.unlinkReason": "Reason for unlinking",
  "mobile.stops.unlinkReasonMissing": "Enter a reason for unlinking.",
  "mobile.stops.stopClock": "Time stopped",
  "mobile.stops.restartClock": "Time restarted",
  "mobile.stops.clockPlaceholder": "HH:MM",
  "mobile.stops.day": "Day",
  "mobile.stops.uncertain":
    "It was already stopped. I don’t know exactly when.",
  "mobile.stops.wasPlanned": "Was it planned?",
  "mobile.stops.workOrderOptional": "Work order (optional)",
  "mobile.stops.noWorkOrder": "None",
  "mobile.assets.DowntimePanel.AssetDowntimePanel.label":
    "Open linked work order",
  "mobile.assets.DowntimePanel.AssetDowntimePanel.label.2": "Record restart",
  "mobile.assets.DowntimePanel.AssetDowntimePanel.label.3": "Record downtime",
  "mobile.assets.DowntimePanel.AssetDowntimePanel.label.4": "Correct downtime",
  "mobile.assets.DowntimePanel.DowntimeForm.save":
    "Enter a valid stop and a later restart in the site’s time zone.",
  "mobile.assets.DowntimePanel.DowntimeForm.save.2":
    "Enter a reason for the correction.",
  "mobile.assets.DowntimePanel.DowntimeForm.title": "Downtime on {name}",
  "mobile.assets.DowntimePanel.DowntimeForm.leading.label": "Cancel",
  "mobile.assets.DowntimePanel.DowntimeForm":
    "Enter times in the site’s time zone ({timeZone}).",
  "mobile.assets.DowntimePanel.DowntimeForm.2": "Stopped",
  "mobile.assets.DowntimePanel.DowntimeForm.3": "Restarted",
  "mobile.assets.DowntimePanel.DowntimeForm.4":
    "{name} shows Stopped until a restart time is saved.",
  "mobile.assets.DowntimePanel.DowntimeForm.label":
    "Restarted now? Set it to {siteClock}.",
  "mobile.assets.DowntimePanel.DowntimeForm.5": "Reason for correction",
  "mobile.assets.DowntimePanel.DowntimeForm.label.2": "Save downtime",
  "mobile.assets.MainPhotoScreen.MainPhotoScreen.leading.label": "Cancel",
  "mobile.assets.MainPhotoScreen.MainPhotoScreen.meta": "Version {number}",
  "mobile.assets.MainPhotoScreen.MainPhotoScreen.photo": "Photo {number}",
  "mobile.assets.NameplatePanel.notReadReason.cut_off": "it’s cut off",
  "mobile.assets.NameplatePanel.notReadReason.glare": "glare covers it",
  "mobile.assets.NameplatePanel.notReadReason.covered": "something covers it",
  "mobile.assets.NameplatePanel.notReadReason.worn": "it’s worn away",
  "mobile.assets.NameplatePanel.notReadReason.out_of_focus":
    "it’s out of focus",
  "mobile.assets.NameplatePanel.unreadable.cut_off":
    "The plate is cut off. Fit the whole plate in the frame.",
  "mobile.assets.NameplatePanel.unreadable.glare":
    "Glare covers the plate. Try again from straight on without glare.",
  "mobile.assets.NameplatePanel.unreadable.out_of_focus":
    "The plate is out of focus. Hold the phone still and try again.",
  "mobile.assets.NameplatePanel.unreadable.no_plate":
    "Hum couldn’t find a nameplate. Try again closer to the plate.",
  "mobile.assets.NameplatePanel.nameplateFieldReview.label":
    "{label} · AI · {n}",
  "mobile.assets.NameplatePanel.nameplateFieldReview.label.2": "{label} · AI",
  "mobile.assets.NameplatePanel.nameplateFieldReview.help":
    "Hum inferred the asset type from the plate.",
  "mobile.assets.NameplatePanel.nameplateFieldReview.help.2":
    "Hum read {formatRead}.",
  "mobile.assets.NameplatePanel.nameplateFieldReview.label.3":
    "{label} · Not read · {n}",
  "mobile.assets.NameplatePanel.nameplateFieldReview.help.3":
    "Hum couldn’t read this field because {notReadReason}. You can type it from the plate.",
  "mobile.assets.NameplatePanel.NameplatePanel.libraryLabel":
    "Choose from Photos",
  "mobile.assets.NameplatePanel.NameplatePanel.libraryLabel.2": "Choose photo",
  "mobile.assets.NameplatePanel.NameplatePanel.note":
    "Check each numbered field against the matching box on the photo.",
  "mobile.assets.NameplatePanel.NameplatePanel.note.2":
    "You cleared what Hum read. Fill in the fields from the photo.",
  "mobile.assets.NameplatePanel.NameplatePanel.note.3":
    "Reading the nameplate… Keep filling in the form. Hum only fills empty fields.",
  "mobile.assets.NameplatePanel.NameplatePanel.note.4":
    "{unreadable} Nothing was filled in.",
  "mobile.assets.NameplatePanel.NameplatePanel.note.5":
    "No connection. You can fill in the fields from the photo and add the asset on this phone.",
  "mobile.assets.NameplatePanel.NameplatePanel.note.6":
    "Hum doesn’t read photos at this site. Fill in the fields from the photo.",
  "mobile.assets.NameplatePanel.NameplatePanel.note.7":
    "This photo is too large to read. Take a new photo, choose a smaller one, or fill in the fields yourself.",
  "mobile.assets.NameplatePanel.NameplatePanel.note.8":
    "Hum couldn’t read the photo just now. Try again or fill in the fields yourself.",
  "mobile.assets.NameplatePanel.NameplatePanel.note.9":
    "Read the nameplate when you’re ready, or fill in the fields from the photo.",
  "mobile.assets.NameplatePanel.NameplatePanel.accessibilityLabel":
    "Nameplate photo",
  "mobile.assets.NameplatePanel.NameplatePanel.label": "Photo mark {n}",
  "mobile.assets.NameplatePanel.NameplatePanel":
    "Also on the plate · not added",
  "mobile.assets.NameplatePanel.NameplatePanel.label.2": "Stop reading",
  "mobile.assets.NameplatePanel.NameplatePanel.label.3": "Clear what Hum read",
  "mobile.assets.NameplatePanel.NameplatePanel.label.4": "Read the nameplate",
  "mobile.assets.NameplatePanel.NameplatePanel.label.5": "Retake photo",
  "mobile.assets.NameplatePanel.NameplatePanel.label.6": "Remove photo",
  "mobile.assets.NameplatePanel.NameplatePanel.2":
    "Start from a nameplate photo",
  "mobile.assets.NameplatePanel.NameplatePanel.3":
    "Get the whole plate, straight on, with no glare. You can also fill in the fields yourself.",
  "mobile.assets.NameplatePanel.NameplatePanel.label.7": "Take photo",
  "mobile.assets.NameplatePanel.NameplatePanel.4":
    "Hum couldn’t open that photo. Choose another or fill in the fields yourself.",
  "mobile.assets.NameplatePanel.NameplateCamera.accessibilityLabel":
    "Captured nameplate photo",
  "mobile.assets.NameplatePanel.NameplateCamera":
    "Allow camera access to take a nameplate photo.",
  "mobile.assets.NameplatePanel.NameplateCamera.label": "Open settings",
  "mobile.assets.NameplatePanel.NameplateCamera.label.2": "Allow camera",
  "mobile.assets.NameplatePanel.NameplateCamera.2":
    "Hum couldn’t take that photo. Try again.",
  "mobile.assets.NameplatePanel.NameplateCamera.3":
    "Fit the whole plate in the frame. Straight on, no glare, held still.",
  "mobile.assets.NameplatePanel.NameplateCamera.label.3": "Take photo",
  "mobile.assets.NameplatePanel.NameplateCamera.label.4": "Use photo",
  "mobile.assets.NameplatePanel.NameplateCamera.label.5": "Cancel",
  "mobile.assets.NameplatePanel.NameplateCamera.label.6": "Retake",
  "mobile.assets.NameplatePanel.NameplateCamera.label.7": "Turn torch off",
  "mobile.assets.NameplatePanel.NameplateCamera.label.8": "Turn torch on",
  "mobile.assets.copy.assetCopy.photoFailed": "Main photo didn’t load",
  "mobile.assets.copy.assetCopy.photoRetry": "Try again",
  "mobile.assets.copy.assetCopy.mainPhoto": "Main photo",
  "mobile.assets.copy.assetCopy.chooseMainPhoto": "Choose main photo",
  "mobile.assets.copy.assetCopy.changeMainPhoto": "Change main photo",
  "mobile.assets.copy.assetCopy.useMainPhoto": "Use this photo",
  "mobile.assets.copy.assetCopy.clearMainPhoto": "Clear main photo",
  "mobile.assets.copy.assetCopy.uploadMainPhoto": "Upload a photo",
  "mobile.assets.copy.assetCopy.mainPhotoChosen": "Main photo saved",
  "mobile.assets.copy.assetCopy.mainPhotoCleared": "Main photo cleared",
  "mobile.assets.copy.assetCopy.loadingPhotos": "Loading photos…",
  "mobile.assets.copy.assetCopy.noMainPhotoSources":
    "No verified photos for this asset yet.",
  "mobile.assets.copy.assetCopy.photoReadOnly":
    "You can view this asset’s photo.",
  "mobile.assets.copy.assetCopy.photoConnection":
    "Connect to change the main photo.",
  "mobile.assets.copy.assetCopy.photoChoicesFailed": "Photos didn’t load.",
  "mobile.assets.copy.assetCopy.photoChoiceFailed":
    "Main photo didn’t save. Try again.",
  "mobile.assets.copy.assetCopy.name": "Name",
  "mobile.assets.copy.assetCopy.code": "Code",
  "mobile.assets.copy.assetCopy.none": "None",
  "mobile.assets.copy.assetCopy.noType": "No type",
  "mobile.assets.copy.assetCopy.type": "Asset type",
  "mobile.assets.copy.assetCopy.typeFields": "{name} fields",
  "mobile.assets.copy.assetCopy.nameplate": "Nameplate",
  "mobile.assets.copy.assetCopy.basics": "Basics",
  "mobile.assets.copy.assetCopy.section": "Assets",
  "mobile.assets.copy.assetCopy.state": "Asset state",
  "mobile.assets.copy.assetCopy.location": "Location",
  "mobile.assets.copy.assetCopy.parent": "Parent asset",
  "mobile.assets.copy.assetCopy.optionalParent": "Parent asset (optional)",
  "mobile.assets.copy.assetCopy.pickLocation": "Choose location",
  "mobile.assets.copy.assetCopy.pickParent": "Choose parent asset",
  "mobile.assets.copy.assetCopy.findLocation": "Find a location",
  "mobile.assets.copy.assetCopy.findParent": "Find a parent asset",
  "mobile.assets.copy.assetCopy.noMatchingPlaces": "No matches.",
  "mobile.assets.copy.assetCopy.placeUnavailable": "Location unavailable",
  "mobile.assets.copy.assetCopy.place": "Place in the trees",
  "mobile.assets.copy.assetCopy.children": "Child assets",
  "mobile.assets.copy.assetCopy.childCount": "asset",
  "mobile.assets.copy.assetCopy.childCount.2": "assets",
  "mobile.assets.copy.assetCopy.childCount.3": "{n} child {value}",
  "mobile.assets.copy.assetCopy.assetCount": "asset",
  "mobile.assets.copy.assetCopy.assetCount.2": "assets",
  "mobile.assets.copy.assetCopy.noChildren": "No child assets yet.",
  "mobile.assets.copy.assetCopy.atLocation": "Assets directly on {name}",
  "mobile.assets.copy.assetCopy.empty": "Nothing inside {name} yet.",
  "mobile.assets.copy.assetCopy.edit": "Edit asset",
  "mobile.assets.copy.assetCopy.actions": "Asset actions",
  "mobile.assets.copy.assetCopy.newAsset": "New asset",
  "mobile.assets.copy.assetCopy.newIn": "New asset in {name}",
  "mobile.assets.copy.assetCopy.newChild": "Add child asset",
  "mobile.assets.copy.assetCopy.add": "Add",
  "mobile.assets.copy.assetCopy.addIn": "Add to {name}",
  "mobile.assets.copy.assetCopy.save": "Save",
  "mobile.assets.copy.assetCopy.blank":
    "Give the asset a name so people can find it.",
  "mobile.assets.copy.assetCopy.long": "Use 200 characters or fewer.",
  "mobile.assets.copy.assetCopy.date":
    "Enter a real date in YYYY-MM-DD format.",
  "mobile.assets.copy.assetCopy.dateHint": "YYYY-MM-DD",
  "mobile.assets.copy.assetCopy.removedFields": "Removed fields",
  "mobile.assets.copy.assetCopy.removed": "Removed · Read-only",
  "mobile.assets.copy.assetCopy.removedChoice": "Removed choice · Read-only",
  "mobile.assets.copy.assetCopy.retired": "This retired asset is read-only.",
  "mobile.assets.copy.assetCopy.typeUnavailable":
    "Asset types haven’t been downloaded. Connect to use type fields.",
  "mobile.assets.copy.assetCopy.unknownType": "Type unavailable on this phone",
  "mobile.assets.copy.assetCopy.offline":
    "Works with no signal. It uploads when you’re back online.",
  "mobile.assets.copy.assetCopy.codeHelp":
    "Only Hum’s server gives codes, so two phones never pick the same one.",
  "mobile.assets.copy.nameplateLabels.make": "Make",
  "mobile.assets.copy.nameplateLabels.model": "Model",
  "mobile.assets.copy.nameplateLabels.serial_number": "Serial number",
  "mobile.assets.copy.nameplateLabels.installed_on": "Installed",
  "mobile.assets.copy.assetEditProblem.asset_place_missing":
    "The place for this asset is no longer on this phone.",
  "mobile.assets.copy.assetEditProblem.not_allowed":
    "Your role doesn’t allow changing assets.",
  "mobile.assets.copy.assetRefusal":
    "Changed on another device at the same time. It waits for review.",
  "mobile.assets.copy.assetRefusal.2": "You no longer belong to this site.",
  "mobile.assets.copy.assetRefusal.3":
    "This asset or its parent was retired before the change uploaded.",
  "mobile.assets.copy.assetRefusal.4":
    "The location or parent asset isn’t at this site any more.",
  "mobile.assets.copy.assetRefusal.5":
    "The selected asset type was archived before this change uploaded.",
  "mobile.assets.copy.assetRefusal.6":
    "One of the asset type fields was removed before this change uploaded.",
  "mobile.assets.copy.assetRefusal.7":
    "Not moved: someone moved it first. It shows where it is now.",
  "mobile.assets.copy.assetRefusal.8":
    "State not changed: someone changed it first.",
  "mobile.assets.copy.assetRefusal.9":
    "Not retired: its child assets changed before this uploaded.",
  "mobile.assets.copy.assetRefusal.10": "Not restored: it was restored first.",
  "mobile.assets.copy.assetRefusal.11":
    "Not scored: someone scored it first. It shows their answers.",
  "mobile.assets.copy.assetRefusal.12":
    "Not moved: an asset can’t go inside one of its own child assets.",
  "mobile.assets.copy.assetRefusal.13":
    "Hum couldn’t save this asset change as it was entered.",
  "mobile.assets.copy.assetRefusal.gone":
    "This asset is no longer available at this site.",
  "mobile.assets.copy.lifecycleCopy.actions": "Asset actions",
  "mobile.assets.copy.lifecycleCopy.edit": "Edit asset",
  "mobile.assets.copy.lifecycleCopy.changeState": "Change state",
  "mobile.assets.copy.lifecycleCopy.move": "Move to another place",
  "mobile.assets.copy.lifecycleCopy.retire": "Retire asset",
  "mobile.assets.copy.lifecycleCopy.stateTitle": "Asset state",
  "mobile.assets.copy.lifecycleCopy.save": "Save",
  "mobile.assets.copy.lifecycleCopy.stateHelp.in_service":
    "Working and in use.",
  "mobile.assets.copy.lifecycleCopy.stateHelp.out_of_service":
    "Broken down or taken out of use for now. Its PMs pause until it’s back in service.",
  "mobile.assets.copy.lifecycleCopy.stateHelp.in_storage":
    "Kept for later and not in use. Its PMs pause too.",
  "mobile.assets.copy.lifecycleCopy.now": "Now",
  "mobile.assets.copy.lifecycleCopy.retireRow": "Retire…",
  "mobile.assets.copy.lifecycleCopy.retireRowHelp":
    "Left use for good. You give a reason and choose what happens to any child assets.",
  "mobile.assets.copy.lifecycleCopy.retireOnlyManagers":
    "Only a Manager or Admin can retire an asset.",
  "mobile.assets.copy.lifecycleCopy.stateNote":
    "Asset state is separate from condition. Condition comes from readings.",
  "mobile.assets.copy.lifecycleCopy.reason": "Reason",
  "mobile.assets.copy.lifecycleCopy.reasonOptional": "Reason (optional)",
  "mobile.assets.copy.lifecycleCopy.reasonHelp":
    "For In service, Out of service and In storage. Retiring always asks for a reason.",
  "mobile.assets.copy.lifecycleCopy.stateSaved": "State saved on this phone",
  "mobile.assets.copy.lifecycleCopy.moveTitle": "Move {name}",
  "mobile.assets.copy.lifecycleCopy.moveHere": "Move here",
  "mobile.assets.copy.lifecycleCopy.findPlace": "Find a location or asset",
  "mobile.assets.copy.lifecycleCopy.hereNow": "Here now",
  "mobile.assets.copy.lifecycleCopy.openPlace": "Open {name}",
  "mobile.assets.copy.lifecycleCopy.moveChildCount": "No child assets",
  "mobile.assets.copy.lifecycleCopy.newPath": "New path: {path}",
  "mobile.assets.copy.lifecycleCopy.noPlaces": "No locations or assets match.",
  "mobile.assets.copy.lifecycleCopy.movePath": "From {from} to {to}",
  "mobile.assets.copy.lifecycleCopy.moveHistory":
    "History stays with {name}. {from} and {to} both show the move.",
  "mobile.assets.copy.lifecycleCopy.moveChildren": "moves",
  "mobile.assets.copy.lifecycleCopy.moveChildren.2": "move",
  "mobile.assets.copy.lifecycleCopy.moveChildren.3":
    "Its {assetChildrenDescription} {value} with it.",
  "mobile.assets.copy.lifecycleCopy.moved": "{name} moved to {place}.",
  "mobile.assets.copy.lifecycleCopy.retireTitle": "Retire asset",
  "mobile.assets.copy.lifecycleCopy.retireConfirm": "Retire",
  "mobile.assets.copy.lifecycleCopy.retireIntro":
    "{name} leaves use for good. Its record becomes read-only and stays in Hum with its history and audit trail. Nothing is deleted.",
  "mobile.assets.copy.lifecycleCopy.itsChildren": "asset",
  "mobile.assets.copy.lifecycleCopy.itsChildren.2": "assets",
  "mobile.assets.copy.lifecycleCopy.itsChildren.3": "Its {n} child {value}",
  "mobile.assets.copy.lifecycleCopy.moveUp": "Move them up to {place}",
  "mobile.assets.copy.lifecycleCopy.moveUpHelp":
    "They stay in use, directly in {place}. Each keeps its history.",
  "mobile.assets.copy.lifecycleCopy.defaultTag": "Default",
  "mobile.assets.copy.lifecycleCopy.retireToo": "Retire these too",
  "mobile.assets.copy.lifecycleCopy.retireTooHelp":
    "All {value} become read-only. That includes {name}, its {assetChildrenDescription}.",
  "mobile.assets.copy.lifecycleCopy.retireTooHelp.2":
    "All {value} become read-only, with the same reason.",
  "mobile.assets.copy.lifecycleCopy.lateEntries":
    "Readings or work saved offline that arrive after this go to the review queue, not onto the asset.",
  "mobile.assets.copy.lifecycleCopy.retired": "{name} retired.",
  "mobile.assets.copy.lifecycleCopy.restoreRow": "Restore to In storage",
  "mobile.assets.copy.lifecycleCopy.restoreRowFoot":
    "You give a reason. It comes back In storage, and the restore shows in Activity.",
  "mobile.assets.copy.lifecycleCopy.restoreTitle": "Restore",
  "mobile.assets.copy.lifecycleCopy.restoreConfirm": "Restore asset",
  "mobile.assets.copy.lifecycleCopy.restoreIntro":
    "{name} comes back as In storage, so nothing restarts by itself. Any PMs that ended stay ended and must be set up again.",
  "mobile.assets.copy.lifecycleCopy.restoreTo": "Restore to",
  "mobile.assets.copy.lifecycleCopy.restoreToHelp":
    "A restored asset always comes back In storage.",
  "mobile.assets.copy.lifecycleCopy.restoreNote":
    "Goes in Activity and the audit trail.",
  "mobile.assets.copy.lifecycleCopy.restored": "{name} restored to In storage.",
  "mobile.assets.copy.lifecycleCopy.restoreParentFirst":
    "Restore {parent} first. A child asset comes back only under a parent asset that is in use.",
  "mobile.assets.copy.lifecycleCopy.openParent": "Open {parent}",
  "mobile.assets.copy.lifecycleCopy.retiredOn": "Retired on {day} by {who}",
  "mobile.assets.copy.lifecycleCopy.retiredBefore":
    "This asset is retired and read-only.",
  "mobile.assets.copy.lifecycleCopy.arrived": "today",
  "mobile.assets.copy.lifecycleCopy.arrived.2": "on {day}",
  "mobile.assets.copy.lifecycleCopy.arrived.3":
    "Moved here from {from} {value} at {time} by {who}. Its history came with it.",
  "mobile.assets.copy.lifecycleCopy.movedFrom": "Moved from {from} · {when}",
  "mobile.assets.copy.lifecycleCopy.movedOut": "Moved out",
  "mobile.assets.copy.lifecycleCopy.movedOutRow":
    "→ {to} · {when} · {who} · Shows until {until}",
  "mobile.assets.copy.lifecycleCopy.movedOutRow.2":
    "{when} · {who} · Shows until {until}",
  "mobile.assets.copy.lifecycleCopy.movedOutNote":
    "Moved-out assets show here for 7 days. Their history went with them, and the move stays in Activity.",
  "mobile.assets.copy.lifecycleCopy.details": "Details",
  "mobile.assets.copy.lifecycleCopy.activity": "Activity",
  "mobile.assets.copy.lifecycleCopy.today": "Today",
  "mobile.assets.copy.criticalityCopy.criticality": "Criticality",
  "mobile.assets.copy.criticalityCopy.scoreCriticality": "Score criticality",
  "mobile.assets.copy.criticalityCopy.sheetTitle": "Criticality",
  "mobile.assets.copy.criticalityCopy.save": "Save",
  "mobile.assets.copy.criticalityCopy.levelTitle": "Criticality {level}",
  "mobile.assets.copy.criticalityCopy.setsLevel":
    "{question} {answer} sets the level",
  "mobile.assets.copy.criticalityCopy.unscoredTitle": "Criticality not scored",
  "mobile.assets.copy.criticalityCopy.unscoredBody":
    "Nothing is blocked. Until someone answers the four questions, Hum treats {name} as C when it sets priority.",
  "mobile.assets.copy.criticalityCopy.answerAll":
    "Answer all four questions to set a level.",
  "mobile.assets.copy.criticalityCopy.fromParent":
    "{name} is a child asset of {parent}, so its answers start from {parent2}’s answers. Change any that differ.",
  "mobile.assets.copy.criticalityCopy.fromType":
    "{name} has no parent asset, so its answers start from the {type} type’s defaults.",
  "mobile.assets.copy.criticalityCopy.tagType": "{type} default",
  "mobile.assets.copy.criticalityCopy.tagParent": "From {parent}",
  "mobile.assets.copy.criticalityCopy.tagChanged": "Changed by {name}",
  "mobile.assets.copy.criticalityCopy.foot": "Changes go in the audit trail.",
  "mobile.assets.copy.criticalityCopy.saved": "Criticality saved on this phone",
  "mobile.assets.copy.criticalityCopy.scoredFirst":
    "Someone scored it first. Close and reopen to see the latest answers.",
  "mobile.assets.copy.criticalityCopy.previewFromType":
    "Starts from the {type} type’s default answers. Score it after adding to change any.",
  "mobile.assets.copy.criticalityCopy.previewFromParent":
    "Starts from {parent}’s answers, because it’s a child asset. Score it after adding to change any.",
  "mobile.assets.copy.criticalityCopy.previewNone":
    "Starts Not scored: no parent asset and no type defaults. Hum treats it as C until someone scores it.",
  "mobile.assets.copy.commandProblemText.asset_place_missing":
    "That place is no longer on this phone. Choose another.",
  "mobile.assets.copy.commandProblemText.asset_retired":
    "This retired asset is read-only.",
  "mobile.assets.copy.commandProblemText.asset_not_retired":
    "It isn’t retired.",
  "mobile.assets.copy.commandProblemText.asset_parent_retired":
    "Its parent asset is retired. Restore the parent asset first.",
  "mobile.assets.copy.commandProblemText.asset_move_cycle":
    "An asset can’t go inside itself or one of its child assets.",
  "mobile.assets.copy.commandProblemText.reason_blank":
    "Give a reason so people know why.",
  "mobile.assets.copy.commandProblemText.reason_too_long":
    "Use 500 characters or fewer.",
  "mobile.assets.copy.commandProblemText.not_allowed":
    "Your role doesn’t allow this.",
  "mobile.assets.picture.AssetPicture.label": "Main photo of {name}",
  "mobile.assets.picture.AssetPicture.leading.label": "Close",
  "mobile.audit.AuditTrailScreen.AuditTrailScreen.options.leading.label": "all",
  "mobile.audit.copy.trail.title": "Audit trail",
  "mobile.audit.copy.trail.back": "Manage",
  "mobile.audit.copy.trail.subtitle":
    "Every change at {site}: who, when, and the value before and after. Entries are kept for good and can’t be edited.",
  "mobile.audit.copy.trail.entries": "entry",
  "mobile.audit.copy.trail.entries.2": "entries",
  "mobile.audit.copy.trail.asOf": "· as of {time}",
  "mobile.audit.copy.trail.matches": "match",
  "mobile.audit.copy.trail.matches.2": "matches",
  "mobile.audit.copy.trail.search": "Find by code or name",
  "mobile.audit.copy.trail.clearSearch": "Clear search",
  "mobile.audit.copy.trail.loading": "Loading the audit trail",
  "mobile.audit.copy.trail.loadingOlder": "Loading older entries",
  "mobile.audit.copy.trail.olderFailed": "Couldn’t load older entries.",
  "mobile.audit.copy.trail.tryAgain": "Try again",
  "mobile.audit.copy.trail.end": "entry",
  "mobile.audit.copy.trail.end.2": "entries",
  "mobile.audit.copy.trail.end.3": "That’s all {plural} for these filters.",
  "mobile.audit.copy.trail.lookFurther": "Look further back",
  "mobile.audit.copy.trail.olderOffline":
    "Older entries load when you’re back online.",
  "mobile.audit.copy.trail.offlineLead": "No connection",
  "mobile.audit.copy.trail.offlineBody":
    "Showing entries loaded before {time}. New entries and Export come back when you’re online.",
  "mobile.audit.copy.trail.offlineNothing":
    "The audit trail loads when you’re back online. Nothing was lost; every entry is still kept.",
  "mobile.audit.copy.trail.refreshFailed": "Couldn’t refresh activity.",
  "mobile.audit.copy.trail.showingLoaded": "Showing what was loaded at {time}.",
  "mobile.audit.copy.trail.errorTitle": "Couldn’t load the audit trail",
  "mobile.audit.copy.trail.errorBody":
    "Hum didn’t hear back from the server. Nothing was lost; every entry is still kept.",
  "mobile.audit.copy.trail.emptyTitle": "No changes yet",
  "mobile.audit.copy.trail.emptyBody":
    "When someone adds or changes an asset, location, person’s roles or a setting at {site}, it shows here with the value before and after. Company-wide changes show here too.",
  "mobile.audit.copy.trail.noMatchTitle": "No changes match these filters",
  "mobile.audit.copy.trail.clearFilters": "Clear filters",
  "mobile.audit.copy.trail.noHitsTitle": "No entries for “{q}”",
  "mobile.audit.copy.trail.noHitsBody":
    "Search looks at record codes and names. To find a person, use the Person filter.",
  "mobile.audit.copy.trail.today": "Today",
  "mobile.audit.copy.filters.date": "Date",
  "mobile.audit.copy.filters.person": "Person",
  "mobile.audit.copy.filters.record": "Record",
  "mobile.audit.copy.filters.change": "Change",
  "mobile.audit.copy.filters.source": "Source",
  "mobile.audit.copy.filters.all": "All",
  "mobile.audit.copy.filters.anyone": "Anyone",
  "mobile.audit.copy.filters.allRecords": "All records",
  "mobile.audit.copy.filters.allChanges": "All changes",
  "mobile.audit.copy.filters.allSources": "All sources",
  "mobile.audit.copy.filters.done": "Done",
  "mobile.audit.copy.filters.clear": "Clear {label}",
  "mobile.audit.copy.filters.sources": "All",
  "mobile.audit.copy.filters.sources.2": "{length} sources",
  "mobile.audit.copy.filters.ranges.any": "Any time",
  "mobile.audit.copy.filters.ranges.today": "Today",
  "mobile.audit.copy.filters.ranges.week": "Last 7 days",
  "mobile.audit.copy.filters.ranges.month": "Last 30 days",
  "mobile.audit.copy.filters.rangePhrase.today": "today",
  "mobile.audit.copy.filters.rangePhrase.week": "in the last 7 days",
  "mobile.audit.copy.filters.rangePhrase.month": "in the last 30 days",
  "mobile.audit.copy.noMatchSentence": " or ",
  "mobile.audit.copy.noMatchSentence.2":
    "No {join} has made changes at {site}{value}.",
  "mobile.audit.copy.noMatchSentence.program":
    "No {join} has changed anything at {site}{value}.",
  "mobile.audit.copy.noMatchSentence.bits": "by {person}",
  "mobile.audit.copy.noMatchSentence.bits.2": "to {toLowerCase}",
  "mobile.audit.copy.noMatchSentence.bits.3": "on {record}",
  "mobile.audit.copy.noMatchSentence.3": "Nothing at {site} matches.",
  "mobile.audit.copy.noMatchSentence.4": "No changes {join}.",
  "mobile.audit.copy.entry.title": "Entry",
  "mobile.audit.copy.entry.back": "Back",
  "mobile.audit.copy.entry.who": "Who",
  "mobile.audit.copy.entry.when": "When",
  "mobile.audit.copy.entry.source": "Source",
  "mobile.audit.copy.entry.reason": "Reason",
  "mobile.audit.copy.entry.record": "Record",
  "mobile.audit.copy.entry.madeOffline": "Made offline",
  "mobile.audit.copy.entry.companyWide": "Company-wide",
  "mobile.audit.copy.entry.company": "{role} (company)",
  "mobile.audit.copy.entry.roleThen": "{role} at {site} when this happened",
  "mobile.audit.copy.entry.received": "Received by Hum {when}",
  "mobile.audit.copy.entry.clockAhead":
    "Device clock was ahead; showing when Hum received it.",
  "mobile.audit.copy.entry.lock":
    "Entries can’t be edited or deleted. Every entry is in the export.",
  "mobile.audit.copy.entry.was": "Was",
  "mobile.audit.copy.entry.now": "Now",
  "mobile.audit.copy.entry.alreadyInHum": "Already in Hum",
  "mobile.audit.copy.entry.entered": "Entered",
  "mobile.audit.copy.entry.empty": "Empty",
  "mobile.audit.copy.entry.showFull": "Show full value",
  "mobile.audit.copy.entry.moreFields": "more field",
  "mobile.audit.copy.entry.moreFields.2": "more fields",
  "mobile.audit.copy.entry.open": "Open {name}",
  "mobile.audit.copy.activity.activity": "Activity",
  "mobile.audit.copy.activity.count": "Activity · {grouped}",
  "mobile.audit.copy.activity.all": "All",
  "mobile.audit.copy.activity.kinds": "Kind of change",
  "mobile.audit.copy.activity.kindShort": "Kind: {kind}",
  "mobile.audit.copy.activity.onPhone": "On this phone, not sent yet",
  "mobile.audit.copy.activity.inHum": "In Hum · as of {time}",
  "mobile.audit.copy.activity.queuedNote":
    "Goes into the audit trail when Hum receives it.",
  "mobile.audit.copy.activity.review": "Review in Conflict Inbox",
  "mobile.audit.copy.activity.reviewLater":
    "The Conflict Inbox is coming in a later version.",
  "mobile.audit.copy.activity.openTrail": "Open in audit trail",
  "mobile.audit.copy.activity.noCache":
    "Activity shows once this phone has opened it with a connection. Changes made on this phone show above.",
  "mobile.audit.copy.activity.noKindTitle": "No changes of this kind",
  "mobile.audit.copy.activity.noKind":
    "No {toLowerCase} have been made on {name}. They show here when they are.",
  "mobile.audit.copy.activity.noKind.2":
    "{name} hasn’t changed state or moved. Changes show here when it does.",
  "mobile.audit.copy.activity.noKind.3":
    "No flags have been raised on {name}. They show here when they are.",
  "mobile.audit.copy.activity.noKind.4":
    "No conflicts have been settled on {name}. They show here when they are.",
  "mobile.audit.copy.activity.noKind.5":
    "{name}’s roles and access haven’t changed. Changes show here when they do.",
  "mobile.audit.copy.activity.noKind.6":
    "No {toLowerCase} changes on {name} yet. They show here when they happen.",
  "mobile.audit.copy.activity.showAll": "Show all activity",
  "mobile.audit.copy.local.added": "Added",
  "mobile.audit.copy.local.edited": "Edited",
  "mobile.audit.copy.local.removed": "Removed",
  "mobile.audit.copy.local.state": "State changed",
  "mobile.audit.copy.local.moved": "Moved",
  "mobile.audit.copy.local.retired": "Retired",
  "mobile.audit.copy.local.restored": "Restored",
  "mobile.audit.copy.local.priority": "Priority changed",
  "mobile.audit.copy.local.skip": "Skip cycle",
  "mobile.audit.copy.local.fields.name": "Name",
  "mobile.audit.copy.local.fields.code": "Code",
  "mobile.audit.copy.local.fields.make": "Make",
  "mobile.audit.copy.local.fields.model": "Model",
  "mobile.audit.copy.local.fields.serial_number": "Serial number",
  "mobile.audit.copy.local.fields.installed_on": "Installed",
  "mobile.audit.copy.local.fields.asset_type_id": "Asset type",
  "mobile.audit.copy.local.fields.field_values": "Type fields",
  "mobile.audit.copy.local.fields.parent_id": "Parent",
  "mobile.audit.copy.local.fields.location_id": "Location",
  "mobile.audit.copy.local.fields.state": "Asset state",
  "mobile.audit.copy.local.fields.criticality": "Criticality",
  "mobile.audit.copy.local.fields.reason": "Reason",
  "mobile.audit.copy.local.fields.priority": "Priority",
  "mobile.audit.copy.local.changedValues": "Changed",
  "mobile.audit.copy.exporting.action": "Export",
  "mobile.audit.copy.exporting.title": "Export audit trail",
  "mobile.audit.copy.exporting.body":
    "A CSV file with every entry that matches your filters. Entries stay in Hum after you export.",
  "mobile.audit.copy.exporting.largeBody":
    "This is a large export, so Hum prepares it in the background. You can keep working or leave this page; you’ll get a download link here when the file is ready. Entries stay in Hum after you export.",
  "mobile.audit.copy.exporting.summary": "None",
  "mobile.audit.copy.exporting.summary.2":
    "Site: {site}\nFilters: {value}\nEntries: {grouped}",
  "mobile.audit.copy.exporting.rowFields": ", Email",
  "mobile.audit.copy.exporting.rowFields.2":
    "Each row has: When made (site time and UTC), Received by Hum, Made offline, Company-wide, Source, Run, Who and their role at the time{value}, Record code and name, Change, Field, Was, Now, AI decision, Reason.",
  "mobile.audit.copy.exporting.timeZone":
    "Times are in {zone}, with UTC alongside in each row.",
  "mobile.audit.copy.exporting.cancel": "Cancel",
  "mobile.audit.copy.exporting.now": "entry",
  "mobile.audit.copy.exporting.now.2": "entries",
  "mobile.audit.copy.exporting.now.3": "Export {plural}",
  "mobile.audit.copy.exporting.prepare": "entry",
  "mobile.audit.copy.exporting.prepare.2": "entries",
  "mobile.audit.copy.exporting.prepare.3": "Prepare {plural}",
  "mobile.audit.copy.exporting.preparingChip": "Preparing export…",
  "mobile.audit.copy.exporting.preparingTitle": "entry",
  "mobile.audit.copy.exporting.preparingTitle.2": "entries",
  "mobile.audit.copy.exporting.preparingTitle.3":
    "Preparing your export of {plural}",
  "mobile.audit.copy.exporting.preparingBody":
    "Started {time}. You can keep working or leave this page; we’ll tell you when it’s ready.",
  "mobile.audit.copy.exporting.readyTitle": "Your export is ready",
  "mobile.audit.copy.exporting.readyBody": "entry",
  "mobile.audit.copy.exporting.readyBody.2": "entries",
  "mobile.audit.copy.exporting.readyBody.3": "{plural} · CSV · {time}",
  "mobile.audit.copy.exporting.download": "Download CSV",
  "mobile.audit.copy.exporting.downloadAgain": "Download again",
  "mobile.audit.copy.exporting.downloadOffline":
    "Download when you’re back online",
  "mobile.audit.copy.exporting.readyBanner": "Audit trail export is ready",
  "mobile.audit.copy.exporting.readyAction": "Download",
  "mobile.audit.copy.exporting.dismiss": "Dismiss",
  "mobile.audit.copy.exporting.failedTitle": "Couldn’t prepare the export",
  "mobile.audit.copy.exporting.failedBody":
    "Nothing was lost; every entry is still kept.",
  "mobile.audit.copy.exporting.expiredTitle": "This download has expired",
  "mobile.audit.copy.exporting.expiredBody":
    "Prepare it again with the same filters.",
  "mobile.audit.copy.exporting.prepareAgain": "Prepare again",
  "mobile.audit.copy.exporting.couldNotStart":
    "Hum didn’t hear back from the server, so nothing was exported. Try again when you’re online.",
  "mobile.audit.copy.exporting.ok": "OK",
  "mobile.audit.local.valueText": "Yes",
  "mobile.audit.local.valueText.2": "No",
  "mobile.audit.local.describe.fields.now": "Priority {to}",
  "mobile.audit.model.entryWho": "Hum",
  "mobile.audit.model.kindChips.label": "All",
  "mobile.audit.share-csv.shareAuditCsv.dialogTitle": "Export audit trail",
  "mobile.audit.ui.WasNow.was": "Hum",
  "mobile.audit.ui.WasNow.decision": "confirmed as read",
  "mobile.audit.ui.WasNow.decision.2": "typed, not read",
  "mobile.audit.ui.WasNow.edited": "edited",
  "mobile.audit.ui.WasNow.cleared": "cleared",
  "mobile.audit.ui.Chip.label": "Clear {label}",
  "mobile.audit.ui.EntryScreen": "Also added",
  "mobile.auth.copy.changes": "1 change",
  "mobile.auth.copy.changes.2": "{n} changes",
  "mobile.auth.copy.signIn.title": "Hum",
  "mobile.auth.copy.signIn.title.2": "Sign in to {value}",
  "mobile.auth.copy.signIn.help": "Use the email your admin added you with.",
  "mobile.auth.copy.signIn.signedOut":
    "You signed out. Sign in again when you’re ready.",
  "mobile.auth.copy.signIn.alreadySetUp":
    "This server is already set up. Sign in instead.",
  "mobile.auth.copy.signIn.footer":
    "New to Hum? Ask your admin for an invite link.",
  "mobile.auth.copy.signIn.email": "Email",
  "mobile.auth.copy.signIn.password": "Password",
  "mobile.auth.copy.signIn.passwordPlaceholder": "Required",
  "mobile.auth.copy.signIn.showPassword": "Show password",
  "mobile.auth.copy.signIn.forgot": "Forgot password?",
  "mobile.auth.copy.signIn.primary": "Sign in",
  "mobile.auth.copy.signIn.loading": "Signing in…",
  "mobile.auth.copy.signIn.checking": "Checking your sign-in…",
  "mobile.auth.copy.signIn.wrongDetails":
    "That email and password don’t match. Check both and try again.",
  "mobile.auth.copy.signIn.paused.title": "Sign-in is paused",
  "mobile.auth.copy.signIn.paused.body":
    "Too many wrong tries. Wait 15 minutes, or try again after your admin unlocks sign-in.",
  "mobile.auth.copy.signIn.paused.retry": "Try again",
  "mobile.auth.copy.signIn.noConnection.title": "No connection",
  "mobile.auth.copy.signIn.noConnection.body":
    "Signing in needs signal or Wi-Fi the first time on this phone. After that, Hum opens without signal.",
  "mobile.auth.copy.server.label": "Server",
  "mobile.auth.copy.server.humCloud": "Hum Cloud",
  "mobile.auth.copy.server.change": "Change",
  "mobile.auth.copy.server.spokenRow": "Server: {name}. Change",
  "mobile.auth.copy.server.address": "Server address",
  "mobile.auth.copy.server.help":
    "For a company that runs Hum on its own server. Your admin has the address. You type it once on this phone.",
  "mobile.auth.copy.server.useHumCloud": "Use Hum Cloud",
  "mobile.auth.copy.server.inviteFooter":
    "Have an invite link? Open it on this phone and the server fills in for you.",
  "mobile.auth.copy.server.unreachable":
    "Hum can’t find a server at {address}. Check the address with your admin.",
  "mobile.auth.copy.server.insecure":
    "Hum can’t connect securely to {address}. Check the address with your admin.",
  "mobile.auth.copy.server.badAddress":
    "Type the address your admin gave you, like hum.yourcompany.com.",
  "mobile.auth.copy.forgotPassword.title": "Forgot your password?",
  "mobile.auth.copy.forgotPassword.body":
    "Ask your admin for a reset link. They copy it from People & roles and send it to you. The link works once, for 24 hours.",
  "mobile.auth.copy.forgotPassword.back": "Back to sign in",
  "mobile.auth.copy.forgotPassword.note":
    "When your site has email set up, Hum sends reset links for you.",
  "mobile.auth.copy.sessionEnded.title": "Your session ended",
  "mobile.auth.copy.guestEnded.title": "Your guest access ended",
  "mobile.auth.copy.guestEnded.reason.end_date":
    "Your end date has passed. Ask the person who invited you if you need more time.",
  "mobile.auth.copy.guestEnded.reason.last_work_closed":
    "Your last assigned work order was closed. Ask the person who invited you if there is more work.",
  "mobile.auth.copy.guestEnded.reason.unsaid":
    "Ask the person who invited you if you need access again.",
  "mobile.auth.copy.guestEnded.reason.ended_by_person":
    "Your access was ended. Ask the person who invited you if you need it again.",
  "mobile.auth.copy.sessionEnded.restored":
    "Hum was restored from an export. Sign in to {organisation} again to carry on.",
  "mobile.auth.copy.firstRun.restore":
    "Bringing back an export? Open this server’s address in a browser on a computer.",
  "mobile.auth.copy.sessionEnded.body":
    "This phone hasn’t connected to Hum for 30 days. Sign in to {organisation} again to carry on.",
  "mobile.auth.copy.sessionEnded.queuedChip": "Queued · {n}",
  "mobile.auth.copy.sessionEnded.queuedBody": "is",
  "mobile.auth.copy.sessionEnded.queuedBody.2": "are",
  "mobile.auth.copy.sessionEnded.queuedBody.3":
    "{changes} {value} safe on this phone. They upload as soon as you sign in.",
  "mobile.auth.copy.sessionEnded.notYou": "Not {firstName}?",
  "mobile.auth.copy.sessionEnded.differentEmail":
    "Sign in with a different email.",
  "mobile.auth.copy.signOut.title": "hasn’t",
  "mobile.auth.copy.signOut.title.2": "haven’t",
  "mobile.auth.copy.signOut.title.3": "{changes} {value} uploaded yet",
  "mobile.auth.copy.signOut.body":
    "They stay on this phone and upload when you sign in here again. Nobody else who signs in on this phone sees them.",
  "mobile.auth.copy.signOut.confirm": "Sign out",
  "mobile.auth.copy.signOut.cancel": "Cancel",
  "mobile.auth.copy.noSite.title": "You don’t belong to a site yet",
  "mobile.auth.copy.noSite.body":
    "Ask your admin to add you to a site, then sign in again.",
  "mobile.auth.copy.firstRun.stepOf": "Step {n} of 3",
  "mobile.auth.copy.firstRun.noConnection.title": "No connection",
  "mobile.auth.copy.firstRun.noConnection.body":
    "Setting up Hum needs a connection. Check Wi-Fi or the network, then try again.",
  "mobile.auth.copy.firstRun.back": "Back",
  "mobile.auth.copy.firstRun.next": "Continue",
  "mobile.auth.copy.firstRun.steps.title": "Set up Hum",
  "mobile.auth.copy.firstRun.steps.intro":
    "This server is new. Create your organisation, your admin login and your first site.",
  "mobile.auth.copy.firstRun.steps.footer":
    "Joining a company that already uses Hum? Ask your admin for an invite link.",
  "mobile.auth.copy.firstRun.steps.title.2": "Create your admin login",
  "mobile.auth.copy.firstRun.steps.intro.2":
    "You’ll be the first Admin of {organisation}. You can invite everyone else later.",
  "mobile.auth.copy.firstRun.steps.title.3": "Add your first site",
  "mobile.auth.copy.firstRun.steps.intro.3":
    "A site is one plant or facility, with its own assets, storerooms, crews, time zone and currency. You can add more sites later.",
  "mobile.auth.copy.firstRun.organisation": "Organisation name",
  "mobile.auth.copy.firstRun.organisationPlaceholder":
    "For example, Northfield Foods",
  "mobile.auth.copy.firstRun.organisationHelp":
    "The company using Hum. Every site and person sits inside it.",
  "mobile.auth.copy.firstRun.units": "Units",
  "mobile.auth.copy.firstRun.unitNames.us": "US",
  "mobile.auth.copy.firstRun.unitNames.metric": "Metric",
  "mobile.auth.copy.firstRun.unitsHelp":
    "Sets starter asset type units (in, psi, °F or mm, bar, °C). You can change any field’s unit later.",
  "mobile.auth.copy.firstRun.name": "Name",
  "mobile.auth.copy.firstRun.namePlaceholder": "Your full name",
  "mobile.auth.copy.firstRun.email": "Email",
  "mobile.auth.copy.firstRun.password": "Password",
  "mobile.auth.copy.firstRun.passwordHelp":
    "At least 12 characters. Hum checks it against lists of leaked passwords.",
  "mobile.auth.copy.firstRun.siteName": "Site name",
  "mobile.auth.copy.firstRun.siteNamePlaceholder":
    "For example, Dallas Plant 02",
  "mobile.auth.copy.firstRun.siteNameInlinePlaceholder": "Dallas Plant 02",
  "mobile.auth.copy.firstRun.siteCode": "Short code",
  "mobile.auth.copy.firstRun.siteCodePlaceholder": "D02",
  "mobile.auth.copy.firstRun.siteCodeHelp":
    "Shown on the site chip at the top of the app. 2 to 4 characters.",
  "mobile.auth.copy.firstRun.timeZone": "Time zone",
  "mobile.auth.copy.firstRun.currency": "Currency",
  "mobile.auth.copy.firstRun.fromPhone":
    "Filled in from this phone. Change them if the site is somewhere else.",
  "mobile.auth.copy.firstRun.choose": "Choose",
  "mobile.auth.copy.firstRun.find": "Find a {toLowerCase}",
  "mobile.auth.copy.firstRun.use": "Use “{value}”",
  "mobile.auth.copy.firstRun.create": "Create organisation and site",
  "mobile.auth.copy.firstRun.creating": "Creating {organisation}…",
  "mobile.auth.copy.firstRun.done": "{organisation} and {site} are set up.",
  "mobile.auth.copy.firstRun.problems.blank.organisation_name":
    "Enter the organisation name.",
  "mobile.auth.copy.firstRun.problems.blank.admin_name": "Enter your name.",
  "mobile.auth.copy.firstRun.problems.blank.admin_email": "Enter your email.",
  "mobile.auth.copy.firstRun.problems.blank.admin_password":
    "Enter a password.",
  "mobile.auth.copy.firstRun.problems.blank.site_name": "Enter the site name.",
  "mobile.auth.copy.firstRun.problems.blank.site_code": "Enter a short code.",
  "mobile.auth.copy.firstRun.problems.blank.site_time_zone":
    "Choose a time zone from the list.",
  "mobile.auth.copy.firstRun.problems.blank.site_currency":
    "Choose a currency.",
  "mobile.auth.copy.firstRun.problems.tooLong": "Use 200 characters or fewer.",
  "mobile.auth.copy.firstRun.problems.badEmail":
    "Enter a full email address, with an @.",
  "mobile.auth.copy.firstRun.problems.passwordTooShort":
    "Use at least 12 characters.",
  "mobile.auth.copy.firstRun.problems.passwordTooLong":
    "Use 1,000 characters or fewer.",
  "mobile.auth.copy.firstRun.problems.passwordLeaked":
    "This password is on a list of leaked passwords, so anyone could guess it. Choose a different one.",
  "mobile.auth.copy.firstRun.problems.badCode":
    "Use 2–4 letters, numbers or hyphens.",
  "mobile.auth.copy.firstRun.problems.badTimeZone":
    "Choose a time zone from the list.",
  "mobile.auth.copy.firstRun.problems.badCurrency": "Choose a currency.",
  "mobile.auth.copy.firstRun.problems.badUnits": "Choose US or metric.",
  "mobile.auth.copy.firstRun.problems.failed":
    "Hum couldn’t set up this phone. Try again.",
  "mobile.auth.copy.chooseSite.title": "Choose a site",
  "mobile.auth.copy.chooseSite.help":
    "You belong to {sites} sites at {organisation}. You can switch later by tapping the site code at the top.",
  "mobile.auth.copy.chooseSite.lastOpened": "Last opened",
  "mobile.auth.copy.chooseSite.signedInAs": "Signed in as {email}",
  "mobile.auth.copy.chooseSite.signOut": "Sign out",
  "mobile.auth.first-run.timeZoneLabel": "Central Time (Chicago)",
  "mobile.documents.DocumentForms.UploadDocumentForm.pick":
    "Choose a file that contains data.",
  "mobile.documents.DocumentForms.UploadDocumentForm.pick.2":
    "Couldn’t choose a file.",
  "mobile.documents.DocumentForms.UploadDocumentForm.upload":
    "You no longer have permission to upload this document.",
  "mobile.documents.DocumentForms.UploadDocumentForm.label": "Change photo",
  "mobile.documents.DocumentForms.UploadDocumentForm.label.2": "Choose photo",
  "mobile.documents.DocumentForms.UploadDocumentForm.label.3": "Change file",
  "mobile.documents.DocumentForms.UploadDocumentForm.label.4": "Choose file",
  "mobile.documents.DocumentForms.UploadDocumentForm.label.5": "Title",
  "mobile.documents.DocumentForms.UploadDocumentForm": "Preparing upload…",
  "mobile.documents.DocumentForms.UploadDocumentForm.2":
    "Uploading · {percent}%",
  "mobile.documents.DocumentForms.DocumentNoteForm.submit":
    "You no longer have permission to send this note.",
  "mobile.documents.DocumentForms.DocumentNoteForm.submit.2":
    "Couldn’t send note. Your note is still here.",
  "mobile.documents.DocumentForms.DocumentNoteForm.label":
    "What needs to change?",
  "mobile.documents.DocumentForms.DocumentNoteForm.label.2": "Cancel",
  "mobile.documents.DocumentForms.DocumentNoteForm.label.3": "Sending…",
  "mobile.documents.DocumentForms.DocumentNoteForm.label.4": "Send note",
  "mobile.documents.DocumentViewer.DocumentViewer.downloadAction.label":
    "Downloading…",
  "mobile.documents.DocumentViewer.DocumentViewer.label": "Zoom out",
  "mobile.documents.DocumentViewer.DocumentViewer.label.2": "Zoom in",
  "mobile.documents.DocumentViewer.DocumentViewer.label.3": "Fit",
  "mobile.documents.DocumentViewer.DocumentViewer.text":
    "Couldn’t download file.",
  "mobile.documents.DocumentViewer.DocumentViewer":
    "Download to open this file type.",
  "mobile.documents.DocumentViewer.DocumentViewer.text.2":
    "Couldn’t open file.",
  "mobile.documents.DocumentViewer.DocumentViewer.accessibilityLabel":
    "Document image",
  "mobile.documents.DocumentViewer.DocumentViewer.accessibilityLabel.2":
    "PDF preview",
  "mobile.documents.DocumentViewer.DocumentViewer.accessibilityLabel.3":
    "Loading preview",
  "mobile.documents.DocumentViewer.DocumentViewer.2": "Page {page} of {pages}",
  "mobile.documents.DocumentViewer.DocumentViewer.label.4": "Previous page",
  "mobile.documents.DocumentViewer.DocumentViewer.label.5": "Next page",
  "mobile.documents.DocumentsEntry.RecordDocuments.archive":
    "Archive document?",
  "mobile.documents.DocumentsEntry.RecordDocuments.archive.2":
    "It will leave everyday views. Version history is retained.",
  "mobile.documents.DocumentsEntry.RecordDocuments.archive.text": "Cancel",
  "mobile.documents.DocumentsEntry.RecordDocuments.archive.onPress":
    "Couldn’t archive document.",
  "mobile.documents.DocumentsEntry.RecordDocuments.archive.onPress.2":
    "Check your connection and try again.",
  "mobile.documents.DocumentsEntry.RecordDocuments.content.text":
    "Couldn’t refresh documents. Showing the last list.",
  "mobile.documents.DocumentsEntry.RecordDocuments.content.text.2":
    "Couldn’t load documents. Check your connection and try again.",
  "mobile.documents.DocumentsEntry.RecordDocuments.content.accessibilityLabel":
    "Loading documents",
  "mobile.documents.DocumentsEntry.RecordDocuments.content.text.3":
    "Couldn’t load document.",
  "mobile.documents.DocumentsEntry.RecordDocuments.content.accessibilityLabel.2":
    "Loading document",
  "mobile.documents.DocumentsEntry.RecordDocuments.content.title":
    "Version {number}",
  "mobile.documents.DocumentsEntry.RecordDocuments.content.trailing": "Newest",
  "mobile.documents.DocumentsEntry.RecordDocuments.content":
    "{title} · v{number}",
  "mobile.documents.DocumentsEntry.RecordDocuments.content.onSaved":
    "Note sent",
  "mobile.documents.DocumentsEntry.RecordDocuments.content.2": "Archived",
  "mobile.documents.DocumentsEntry.RecordDocuments.content.text.4":
    "Couldn’t refresh document.",
  "mobile.documents.DocumentsEntry.RecordDocuments.content.3":
    "{created_by_name} · v{version_number}",
  "mobile.documents.DocumentsEntry.RecordDocuments.detail": "document",
  "mobile.documents.DocumentsEntry.RecordDocuments.detail.2": "documents",
  "mobile.documents.DocumentsEntry.RecordDocuments.leading.label": "Back",
  "mobile.documents.WorkOrderDocuments.WorkOrderDocumentsEntry.detail":
    "document",
  "mobile.documents.WorkOrderDocuments.WorkOrderDocumentsEntry.detail.2":
    "documents",
  "mobile.documents.WorkOrderDocuments.WorkOrderDocumentsEntry.leading.label":
    "Back",
  "mobile.documents.WorkOrderDocuments.ReadingListScreen.accessibilityLabel":
    "Loading documents",
  "mobile.documents.WorkOrderDocuments.RowScreen.archive": "Archive document?",
  "mobile.documents.WorkOrderDocuments.RowScreen.archive.2":
    "It will leave everyday views. Version history is retained.",
  "mobile.documents.WorkOrderDocuments.RowScreen.archive.text": "Cancel",
  "mobile.documents.WorkOrderDocuments.RowScreen.archive.onPress":
    "Couldn’t archive document. Check your connection and try again.",
  "mobile.documents.WorkOrderDocuments.RowScreen.text":
    "Couldn’t load document.",
  "mobile.documents.WorkOrderDocuments.RowScreen.accessibilityLabel":
    "Loading document",
  "mobile.documents.model.documentCopy.documents": "Documents",
  "mobile.documents.findFile": "Find technical files",
  "mobile.documents.noFiles": "No matching files",
  "mobile.documents.earlier": "Earlier version",
  "mobile.documents.model.documentCopy.technical": "Technical documents",
  "mobile.documents.model.documentCopy.add": "Add technical document",
  "mobile.documents.model.documentCopy.empty": "No technical documents yet",
  "mobile.documents.model.documentCopy.connection": "Connection needed",
  "mobile.documents.model.documentCopy.loadFailed": "Couldn’t load document",
  "mobile.documents.model.documentCopy.listFailed": "Couldn’t load documents",
  "mobile.documents.model.documentCopy.onlineOnly": "Online only",
  "mobile.documents.model.documentCopy.retry": "Try again",
  "mobile.documents.model.documentCopy.needsUpdate": "Needs update",
  "mobile.documents.model.documentCopy.download": "Download",
  "mobile.documents.model.documentCopy.history": "Version history",
  "mobile.documents.model.documentCopy.replace": "Upload new version",
  "mobile.documents.model.documentCopy.archive": "Archive document",
  "mobile.documents.model.documentCopy.upload": "Upload",
  "mobile.documents.model.documentCopy.uploadError":
    "Upload failed. Your file and title are still here.",
  "mobile.documents.model.documentCopy.tooLarge":
    "File is too large. File size limit: {fileSizeText}.",
  "mobile.documents.model.documentCopy.limit":
    "File size limit: {fileSizeText}",
  "mobile.documents.model.groupTitles.asset": "On this asset",
  "mobile.documents.model.groupTitles.parent": "Parent assets",
  "mobile.documents.model.groupTitles.asset_type": "Asset type",
  "mobile.documents.model.groupTitles.location": "Location",
  "mobile.documents.ui.DocumentProblem.label": "Try again",
  "mobile.documents.work-order-documents.workOrderDocumentsCopy.entry":
    "Instructions and documents",
  "mobile.documents.work-order-documents.workOrderDocumentsCopy.instructions":
    "Work instructions",
  "mobile.documents.work-order-documents.workOrderDocumentsCopy.technical":
    "Technical documents",
  "mobile.documents.work-order-documents.workOrderDocumentsCopy.emptyInstructions":
    "No work instructions yet",
  "mobile.documents.work-order-documents.workOrderDocumentsCopy.emptyTechnical":
    "No technical documents yet",
  "mobile.documents.work-order-documents.workOrderDocumentsCopy.add":
    "Add work instruction",
  "mobile.documents.work-order-documents.workOrderDocumentsCopy.safety":
    "Safety procedure",
  "mobile.documents.work-order-documents.workOrderDocumentsCopy.onPhone":
    "On this phone",
  "mobile.documents.work-order-documents.workOrderDocumentsCopy.saving":
    "Saving · {percent}%",
  "mobile.documents.work-order-documents.workOrderDocumentsCopy.failed":
    "Couldn’t save to this phone. Try again.",
  "mobile.documents.work-order-documents.workOrderDocumentsCopy.deviceFull":
    "Not enough space on this phone to keep this file.",
  "mobile.documents.work-order-documents.workOrderDocumentsCopy.connection":
    "Connection needed",
  "mobile.documents.work-order-documents.workOrderDocumentsCopy.approve":
    "Approve v{number}",
  "mobile.documents.work-order-documents.workOrderDocumentsCopy.use":
    "Use v{number}",
  "mobile.documents.work-order-documents.workOrderDocumentsCopy.useTitle":
    "Use v{number} on {code}?",
  "mobile.documents.work-order-documents.workOrderDocumentsCopy.useBody":
    "People on {code} will open v{to} instead of v{from}. If work starts first, it keeps v{from2}.",
  "mobile.documents.work-order-documents.workOrderDocumentsCopy.keepVersion":
    "Keep v{number}",
  "mobile.documents.work-order-documents.workOrderDocumentsCopy.issuedWith":
    "Issued with work order · v{number}",
  "mobile.documents.work-order-documents.workOrderDocumentsCopy.keepOnPhones":
    "Keep on phones",
  "mobile.documents.work-order-documents.workOrderDocumentsCopy.started":
    "Work started on {code}, so it keeps v{number}.",
  "mobile.documents.work-order-documents.workOrderDocumentsCopy.changed":
    "Someone changed this work order since you opened it. Close and try again.",
  "mobile.documents.work-order-documents.workOrderDocumentsCopy.offlineLead":
    "No connection.",
  "mobile.documents.work-order-documents.workOrderDocumentsCopy.offlineBody":
    "Showing what this phone saved. You can approve, switch versions, keep files on phones and add instructions when you’re back online.",
  "mobile.documents.work-order-documents.workOrderDocumentsCopy.loadError":
    "Couldn’t load documents. Check your connection and try again.",
  "mobile.documents.work-order-documents.workOrderDocumentsCopy.refreshError":
    "Couldn’t refresh documents. Showing what this phone saved.",
  "mobile.documents.work-order-documents.useVersionProblem":
    "You no longer have permission to change this version.",
  "mobile.documents.work-order-documents.useVersionProblem.2":
    "Couldn’t change the version. Check your connection and try again.",
  "mobile.documents.work-order-documents.keepProblem":
    "You no longer have permission to change Keep on phones.",
  "mobile.documents.work-order-documents.keepProblem.2":
    "Couldn’t change Keep on phones. Check your connection and try again.",
  "mobile.documents.work-order-documents.technicalGroupTitle": "From {name}",
  "mobile.documents.work-order-documents.technicalGroupTitle.2":
    "From asset type {name}",
  "mobile.documents.work-order-documents.technicalGroupTitle.3":
    "From location {name}",
  "mobile.flags.FlagsScreen.AddForm.add":
    "Check {name} before adding the asset.",
  "mobile.flags.FlagsScreen.AddForm.add.2": "Check the asset fields.",
  "mobile.flags.FlagsScreen.AddForm.label.make": "Make",
  "mobile.flags.FlagsScreen.AddForm.label.model": "Model",
  "mobile.flags.FlagsScreen.AddForm.label.serial_number": "Serial number",
  "mobile.flags.FlagsScreen.AddForm.label.installed_on": "Installed",
  "mobile.flags.FlagsScreen.AddForm.options.label": "Yes",
  "mobile.flags.FlagsScreen.AddForm.options.label.2": "No",
  "mobile.flags.FlagsScreen.AddForm.label": "Confirm and add asset",
  "mobile.flags.copy.flagCopy.flagEquipment": "Flag equipment",
  "mobile.flags.copy.flagCopy.flagNotInHum": "Flag equipment that isn’t in Hum",
  "mobile.flags.copy.flagCopy.flagQuery": "Flag “{query}”",
  "mobile.flags.copy.flagCopy.noHitsOffer":
    "Can you see it, but it isn’t in Hum? Flag it. Someone who adds assets will add it or dismiss it with a reason. You’ll see which in Your flags.",
  "mobile.flags.copy.flagCopy.noHitsOfferHandler":
    "Can you see it, but you can’t add it now? Flag it, and it waits in Flags to handle until you or someone else adds it.",
  "mobile.flags.copy.flagCopy.toHandle": "Flags to handle",
  "mobile.flags.copy.flagCopy.yours": "Your flags",
  "mobile.flags.copy.flagCopy.status.waiting": "Waiting",
  "mobile.flags.copy.flagCopy.status.added": "Added",
  "mobile.flags.copy.flagCopy.status.dismissed": "Dismissed",
  "mobile.flags.copy.flagCopy.waitingGroup": "Waiting {n}",
  "mobile.flags.copy.flagCopy.handledGroup": "Added and dismissed {n}",
  "mobile.flags.copy.flagCopy.showHandled": "Show added and dismissed flags",
  "mobile.flags.copy.flagCopy.showWaiting": "Show waiting flags",
  "mobile.flags.copy.flagCopy.emptyTitle": "No flags waiting",
  "mobile.flags.copy.flagCopy.emptyBody":
    "When someone finds equipment with no record in Hum, their flag shows up here so you can add it as an asset or dismiss it.",
  "mobile.flags.copy.flagCopy.emptyYours": "You haven’t flagged anything yet.",
  "mobile.flags.copy.flagCopy.back": "Back",
  "mobile.flags.copy.flagCopy.close": "Close",
  "mobile.flags.copy.flagCopy.formTitle": "Flag equipment",
  "mobile.flags.copy.flagCopy.editTitle": "Edit flag",
  "mobile.flags.copy.flagCopy.formIntro":
    "For equipment with no record in Hum. Someone who adds assets at {site} will add it or dismiss it with a reason. You’ll see which in Your flags.",
  "mobile.flags.copy.flagCopy.editIntro":
    "You can change your flag while it’s waiting. Whoever handles it sees the latest version.",
  "mobile.flags.copy.flagCopy.name": "Name",
  "mobile.flags.copy.flagCopy.nameHelp":
    "In your own words: what it is, or what’s written on it.",
  "mobile.flags.copy.flagCopy.location": "Location",
  "mobile.flags.copy.flagCopy.whereIsIt": "Where is it?",
  "mobile.flags.copy.flagCopy.useLocation": "Use {name}",
  "mobile.flags.copy.flagCopy.useLocation.2": "Use location",
  "mobile.flags.copy.flagCopy.scanLocation": "Scan a location label",
  "mobile.flags.copy.flagCopy.scanNotLocation":
    "That isn’t a location label at {site}. The location didn’t change.",
  "mobile.flags.copy.flagCopy.near": "Found on or near (optional)",
  "mobile.flags.copy.flagCopy.nearDetail": "Found on or near",
  "mobile.flags.copy.flagCopy.nearNone": "None",
  "mobile.flags.copy.flagCopy.nearFooter":
    "Filled in because you flagged from its page. Clear it if it isn’t on or near {asset}.",
  "mobile.flags.copy.flagCopy.photo": "Photo (optional)",
  "mobile.flags.copy.flagCopy.takePhoto": "Take a photo",
  "mobile.flags.copy.flagCopy.retake": "Retake",
  "mobile.flags.copy.flagCopy.removePhoto": "Remove",
  "mobile.flags.copy.flagCopy.shoot": "Take photo",
  "mobile.flags.copy.flagCopy.cameraDenied":
    "Hum can’t use the camera. Allow it in Settings to add a photo.",
  "mobile.flags.copy.flagCopy.openSettings": "Open Settings",
  "mobile.flags.copy.flagCopy.note": "Note (optional)",
  "mobile.flags.copy.flagCopy.noteDetail": "Note",
  "mobile.flags.copy.flagCopy.submit": "Flag equipment",
  "mobile.flags.copy.flagCopy.saveChanges": "Save changes",
  "mobile.flags.copy.flagCopy.cancel": "Cancel",
  "mobile.flags.copy.flagCopy.footnote":
    "Works with no signal. It uploads when you’re back online.",
  "mobile.flags.copy.flagCopy.savedTitle": "Flag saved on this phone",
  "mobile.flags.copy.flagCopy.savedOffline":
    "No signal. It uploads when you’re back online.",
  "mobile.flags.copy.flagCopy.edited": "Flag changed",
  "mobile.flags.copy.flagCopy.view": "View",
  "mobile.flags.copy.flagCopy.tipBody":
    "For example, a part of {asset} that isn’t listed. The flag opens with {asset2} and {location} filled in.",
  "mobile.flags.copy.flagCopy.youFlagged": "You flagged this on {date}.",
  "mobile.flags.copy.flagCopy.whatYouSent": "What you sent",
  "mobile.flags.copy.flagCopy.whatRaiserSent": "What {name} sent",
  "mobile.flags.copy.flagCopy.whyDismissed": "Why it was dismissed",
  "mobile.flags.copy.flagCopy.withdrawnBy": "Withdrawn by {name}",
  "mobile.flags.copy.flagCopy.addedAs": "Added as {asset}",
  "mobile.flags.copy.flagCopy.kept":
    "The flag stays in Hum with this reason. Nothing was deleted.",
  "mobile.flags.copy.flagCopy.editFlag": "Edit flag",
  "mobile.flags.copy.flagCopy.withdrawFlag": "Withdraw flag",
  "mobile.flags.copy.flagCopy.changeHint":
    "You can change or withdraw it while it’s waiting. A withdrawn flag stays in Hum as dismissed.",
  "mobile.flags.copy.flagCopy.withdrawTitle": "Withdraw this flag?",
  "mobile.flags.copy.flagCopy.withdrawBody":
    "It shows as dismissed, withdrawn by you. Nothing is deleted, and nobody needs to handle it.",
  "mobile.flags.copy.flagCopy.withdraw": "Withdraw",
  "mobile.flags.copy.flagCopy.addFromFlag": "Add asset from this flag",
  "mobile.flags.copy.flagCopy.attach": "Attach to an asset already added",
  "mobile.flags.copy.flagCopy.dismissWithReason": "Dismiss with a reason",
  "mobile.flags.copy.flagCopy.wherePut": "Where {name} said it is.",
  "mobile.flags.copy.flagCopy.parent": "Parent asset",
  "mobile.flags.copy.flagCopy.parentNone": "No parent",
  "mobile.flags.copy.flagCopy.parentFromFlag":
    "Found on or near it, from the flag.",
  "mobile.flags.copy.flagCopy.codeNext": "Next free code.",
  "mobile.flags.copy.flagCopy.keepPhoto": "Keep the flag’s photo on the asset",
  "mobile.flags.copy.flagCopy.addNote":
    "You can fill in the type’s fields and score criticality on the asset page once it’s added.",
  "mobile.flags.copy.flagCopy.addFooter":
    "{name} will see the flag as added, with a link to this asset.",
  "mobile.flags.copy.flagCopy.addAsset": "Add asset",
  "mobile.flags.copy.flagCopy.dismissTitle": "Dismiss this flag?",
  "mobile.flags.copy.flagCopy.dismissBody":
    "{name} sees your reason on the flag. The flag is kept with your reason; nothing is deleted.",
  "mobile.flags.copy.flagCopy.reason": "Reason",
  "mobile.flags.copy.flagCopy.reasonPlaceholder":
    "For example: already in Hum as AST-0388, or not plant equipment.",
  "mobile.flags.copy.flagCopy.dismissFlag": "Dismiss flag",
  "mobile.flags.copy.flagCopy.attachSearch":
    "Find any asset at {site} by name or code",
  "mobile.flags.copy.flagCopy.attachHere":
    "In {location}, where {name} flagged it · {n}",
  "mobile.flags.copy.flagCopy.attachElsewhere": "Elsewhere at {site} · {n}",
  "mobile.flags.copy.flagCopy.attachedAssetOrigin":
    "Added {date} from {name}’s flag",
  "mobile.flags.copy.flagCopy.attachNone": "No assets match.",
  "mobile.flags.copy.flagCopy.attachNote":
    "Nothing is merged by itself. Both flags stay on the asset’s activity.",
  "mobile.flags.copy.flagCopy.attachTo": "this asset",
  "mobile.flags.copy.flagCopy.attachTo.2": "Attach to {value}",
  "mobile.flags.copy.flagCopy.needsReview": "1 needs review",
  "mobile.flags.copy.flagCopy.refusedTitle":
    "Your change to this flag wasn’t applied",
  "mobile.flags.copy.flagCopy.refusedBody":
    "{name} {what} it at {when}, before your change reached Hum. The first action stands.",
  "mobile.flags.copy.flagCopy.refusedWhat": "added",
  "mobile.flags.copy.flagCopy.refusedWhat.2": "dismissed",
  "mobile.flags.copy.flagCopy.refusedWhat.3": "changed",
  "mobile.flags.copy.flagCopy.refusedNotAllowed":
    "Your role here doesn’t allow that change.",
  "mobile.flags.copy.flagCopy.refusedAssetStays":
    "The asset stays in Hum. You can attach the flag to it, or leave the flag dismissed.",
  "mobile.flags.copy.flagCopy.attachThis": "it",
  "mobile.flags.copy.flagCopy.attachThis.2": "Attach this flag to {value}",
  "mobile.flags.copy.flagCopy.leaveIt": "Leave it",
  "mobile.flags.copy.flagCopy.photoAlt": "Photo flagged as {name}",
  "mobile.flags.copy.flagCopy.assetFlags": "From flags",
  "mobile.flags.copy.flagCopy.assetFlagLine": "Added from {name}’s flag",
  "mobile.flags.copy.flagCopy.assetFlagLine.2": "{name}’s flag attached",
  "mobile.flags.copy.flagCopy.keptPhotoAlt":
    "Photo kept on this asset from a flag",
  "mobile.flags.copy.flagProblemText": "They",
  "mobile.flags.copy.flagProblemText.2":
    "Write what it is, in your own words, so someone can find it.",
  "mobile.flags.copy.flagProblemText.3": "Use 200 characters or fewer.",
  "mobile.flags.copy.flagProblemText.4": "Use 2,000 characters or fewer.",
  "mobile.flags.copy.flagProblemText.5":
    "Write a reason. {raiser} sees it on the flag.",
  "mobile.flags.copy.flagProblemText.6": "Use 500 characters or fewer.",
  "mobile.flags.copy.flagProblemText.7":
    "That place is no longer on this phone. Pick another.",
  "mobile.flags.copy.flagProblemText.8":
    "Someone acted on this flag first. The first action stands.",
  "mobile.flags.copy.flagProblemText.9":
    "That photo couldn’t be used. Take it again.",
  "mobile.flags.photo.pictureSizeFor": "Medium",
  "mobile.inbox.InboxTab.rowLine": "{field} · {value} vs {value2} · {at}",
  "mobile.inbox.InboxTab.CorrectedField.placeholder": "YYYY-MM-DD",
  "mobile.inbox.InboxTab.ClashSheet.serverWas": "{show} at {at}",
  "mobile.inbox.InboxTab.ClashSheet.serverWas.2": ", then ",
  "mobile.inbox.InboxTab.ClashSheet.serverWas.3": "Was {show}, then {join}",
  "mobile.inbox.InboxTab.ClashSheet.serverWas.4": "Was {show}",
  "mobile.inbox.InboxTab.ClashSheet.pending":
    "Nothing changes until someone chooses.",
  "mobile.inbox.InboxTab.ClashSheet.who": "Someone",
  "mobile.inbox.InboxTab.ClashSheet.who.2": " with {noSignal}",
  "mobile.inbox.InboxTab.ClashSheet.who.3":
    "{value} changed it {inSentence} at {at}{value2}. {value3} changed it in Hum at {at2}. Nothing changes until someone chooses.",
  "mobile.inbox.InboxTab.ClashSheet.meta":
    "Made {at} on the device{value}{value2}",
  "mobile.inbox.InboxTab.ClashSheet.meta.2": "Reached Hum {at}",
  "mobile.inbox.InboxTab.ClashSheet.was": "Was {show}",
  "mobile.inbox.InboxTab.NotAppliedSheet.labelOf.reading": "Reading",
  "mobile.inbox.InboxTab.NotAppliedSheet.labelOf.note": "Note",
  "mobile.inbox.InboxTab.NotAppliedSheet.labelOf.outcome": "Result",
  "mobile.inbox.InboxTab.NotAppliedSheet.body":
    "Hum couldn’t verify the nameplate reading. You can add the same values as a manual asset.",
  "mobile.inbox.InboxTab.NotAppliedSheet.value": "Pass",
  "mobile.inbox.InboxTab.NotAppliedSheet.value.2": "Fail",
  "mobile.inbox.InboxTab.NotAppliedSheet.label": "Add as manual asset",
  "mobile.inbox.InboxTab.SettledFirstSheet.meta": "Made {at}{value}",
  "mobile.inbox.copy.inboxCopy.yourDecision": "Your decision",
  "mobile.inbox.copy.inboxCopy.section": "Needs review",
  "mobile.inbox.copy.inboxCopy.notAppliedYours": "Not applied · yours",
  "mobile.inbox.copy.inboxCopy.needsReview": "Needs review",
  "mobile.inbox.copy.inboxCopy.noCode": "No code yet",
  "mobile.inbox.copy.inboxCopy.settledFirstPill":
    "Settled first by someone else",
  "mobile.inbox.copy.inboxCopy.openRecord": "Open {noun}",
  "mobile.inbox.copy.inboxCopy.emptyTitle": "Nothing to review",
  "mobile.inbox.copy.inboxCopy.emptyBody":
    "When two values clash, or Hum can’t apply a change, it shows here. Nothing changes until someone chooses.",
  "mobile.inbox.copy.inboxCopy.requestsEmptyTitle": "No requests waiting",
  "mobile.inbox.copy.inboxCopy.device": "Device",
  "mobile.inbox.copy.inboxCopy.server": "Server",
  "mobile.inbox.copy.inboxCopy.alreadyInHum": "Already in Hum",
  "mobile.inbox.copy.inboxCopy.keepDevice": "Keep device",
  "mobile.inbox.copy.inboxCopy.keepServer": "Keep server",
  "mobile.inbox.copy.inboxCopy.neither": "Neither is right?",
  "mobile.inbox.copy.inboxCopy.enterCorrected": "Enter corrected value",
  "mobile.inbox.copy.inboxCopy.correctedHelp":
    "This value replaces both, and both stay in the audit trail.",
  "mobile.inbox.copy.inboxCopy.correctedProblem": "Enter a value Hum can keep.",
  "mobile.inbox.copy.inboxCopy.cancel": "Cancel",
  "mobile.inbox.copy.inboxCopy.saveCorrected": "Save corrected value",
  "mobile.inbox.copy.inboxCopy.undo": "Undo",
  "mobile.inbox.copy.inboxCopy.noSignal": "no signal",
  "mobile.inbox.copy.inboxCopy.clashFooter":
    "Your choice, both values and your name go in the audit trail.",
  "mobile.inbox.copy.inboxCopy.chosenWaiting":
    "Chosen · sends when this phone syncs",
  "mobile.inbox.copy.inboxCopy.chosenSending": "Chosen · sending to Hum",
  "mobile.inbox.copy.inboxCopy.chosen": "Chosen · keeps {value} from {from}",
  "mobile.inbox.copy.inboxCopy.fromDevice": "the device",
  "mobile.inbox.copy.inboxCopy.fromHum": "Hum",
  "mobile.inbox.copy.inboxCopy.whatYouEntered": "What you entered",
  "mobile.inbox.copy.inboxCopy.correctAndResend": "Correct and resend",
  "mobile.inbox.copy.inboxCopy.correctHelp":
    "Fix what you entered and send it again.",
  "mobile.inbox.copy.inboxCopy.correctComponentHelp":
    "Choose another component or leave it out. Everything else you entered goes again with it.",
  "mobile.inbox.copy.inboxCopy.correctComponentCompletes":
    "Choose another component or leave it out. Everything else you entered goes again with it, and the job is completed.",
  "mobile.inbox.copy.inboxCopy.correctComponentReview":
    "Choose another component or leave it out. Everything else you entered goes again with it. Someone else changed this close-out too, so check it on the work order before you complete the job.",
  "mobile.inbox.copy.inboxCopy.correctComponentChanged":
    "This job changed while you were here, so nothing was sent. Check what happens now, then try again.",
  "mobile.inbox.copy.inboxCopy.correctComponentGone":
    "This job changed while you were here, so nothing was sent. The close-out can’t be corrected here any more.",
  "mobile.inbox.copy.inboxCopy.componentNotPicked":
    "Choose a component, or leave it out.",
  "mobile.inbox.copy.inboxCopy.discard": "Discard",
  "mobile.inbox.copy.inboxCopy.discardHelp":
    "Drop your change. Hum keeps what it has.",
  "mobile.inbox.copy.inboxCopy.resend": "Send again",
  "mobile.inbox.copy.inboxCopy.notAppliedFooter":
    "Only you see this item. Your choice and the reason go in the audit trail.",
  "mobile.inbox.copy.inboxCopy.kept": "Kept",
  "mobile.inbox.copy.inboxCopy.notApplied": "Not applied",
  "mobile.inbox.copy.inboxCopy.ok": "OK",
  "mobile.inbox.copy.inboxCopy.editField": "Edit {toLowerCase}",
  "mobile.inbox.copy.inboxCopy.settledFirstFooter":
    "Both choices are in the audit trail.",
  "mobile.inbox.copy.inboxCopy.none": "None",
  "mobile.inbox.copy.inboxCopy.clockAhead": "device clock was ahead",
  "mobile.inbox.copy.inboxCopy.reviewQueue": "Review queue",
  "mobile.inbox.copy.inboxCopy.sentForReview": "Sent for review",
  "mobile.inbox.copy.inboxCopy.lateEntry": "Late entry",
  "mobile.inbox.copy.inboxCopy.awaitingApproval": "Awaiting approval",
  "mobile.inbox.copy.inboxCopy.whyApprovalIsNeeded": "Why approval is needed",
  "mobile.inbox.copy.inboxCopy.approvalNeededExplained":
    "The value of this adjustment meets or exceeds the site’s approval limit.",
  "mobile.inbox.copy.inboxCopy.afterRetired": "After it was Retired",
  "mobile.inbox.copy.inboxCopy.afterAccessEnded": "After access ended",
  "mobile.inbox.copy.inboxCopy.afterClosed": "After it was Closed",
  "mobile.inbox.copy.inboxCopy.afterCancelled": "After it was Cancelled",
  "mobile.inbox.copy.inboxCopy.completedAt": "Marked Complete",
  "mobile.inbox.copy.inboxCopy.countReplayed":
    "Late count applied. Later movements kept.",
  "mobile.inbox.copy.inboxCopy.countTiming":
    "Recount needed: count and movement recorded within five minutes",
  "mobile.inbox.copy.inboxCopy.countDiscrepancy":
    "Count adjustment awaiting approval",
  "mobile.inbox.copy.inboxCopy.afterCompleted":
    "Before they saw it marked Complete",
  "mobile.inbox.copy.inboxCopy.afterSignedOff": "Recorded after sign-off",
  "mobile.inbox.copy.inboxCopy.someone": "Someone",
  "mobile.inbox.copy.inboxCopy.discardedKept":
    "Change discarded. Hum kept what it has.",
  "mobile.inbox.copy.inboxCopy.lateTitleCompleted":
    "Made before {name} saw this work order marked Complete",
  "mobile.inbox.copy.inboxCopy.lateTitleAssetRetired":
    "Arrived after this work order’s asset was Retired",
  "mobile.inbox.copy.inboxCopy.lateTitleLocked":
    "Arrived after this work order was {status}",
  "mobile.inbox.copy.inboxCopy.lateTitleRetired":
    "Arrived after this {noun} was Retired",
  "mobile.inbox.copy.inboxCopy.lateTitleAccess":
    "Arrived after {name}’s access ended",
  "mobile.inbox.copy.inboxCopy.lateBody":
    " Nothing changes until someone decides.",
  "mobile.inbox.copy.inboxCopy.lateBody.2":
    "{name} made this at {made} and it reached Hum at {received}.{value}",
  "mobile.inbox.copy.inboxCopy.lateChoiceBody":
    " Nothing changes until someone decides.",
  "mobile.inbox.copy.inboxCopy.lateChoiceBody.2":
    "{name} picked {value} in the Conflict Inbox at {made}. It reached Hum at {received}.{value2}",
  "mobile.inbox.copy.inboxCopy.newRecord": "New record",
  "mobile.inbox.copy.inboxCopy.wasLabel": "Was",
  "mobile.inbox.copy.inboxCopy.nowLabel": "Now",
  "mobile.inbox.copy.inboxCopy.currentLabel": "Already in Hum",
  "mobile.inbox.copy.inboxCopy.pickedLabel": "{name} picked",
  "mobile.inbox.copy.inboxCopy.whyItsLate": "Why it’s late",
  "mobile.inbox.copy.inboxCopy.pickedOffline": "Value picked offline",
  "mobile.inbox.copy.inboxCopy.pickedOnDevice": "Value picked on the device",
  "mobile.inbox.copy.inboxCopy.choiceReceived": "Choice received by Hum",
  "mobile.inbox.copy.inboxCopy.recordedOffline": "Recorded offline",
  "mobile.inbox.copy.inboxCopy.recordedOnDevice": "Recorded on the device",
  "mobile.inbox.copy.inboxCopy.retiredAt": "Retired",
  "mobile.inbox.copy.inboxCopy.accessEndedAt": "Access ended",
  "mobile.inbox.copy.inboxCopy.closedAt": "Closed",
  "mobile.inbox.copy.inboxCopy.cancelledAt": "Cancelled",
  "mobile.inbox.copy.inboxCopy.signedOffAt": "Signed off",
  "mobile.inbox.copy.inboxCopy.receivedByHum": "Received by Hum",
  "mobile.inbox.copy.inboxCopy.keepAsNote": "Keep as note (fields unchanged)",
  "mobile.inbox.copy.inboxCopy.acceptAndReopen": "Accept & reopen",
  "mobile.inbox.copy.inboxCopy.acceptAndAttach":
    "Accept & attach (status unchanged)",
  "mobile.inbox.copy.inboxCopy.accept": "Accept",
  "mobile.inbox.copy.inboxCopy.rejectWithReason": "Reject with reason",
  "mobile.inbox.copy.inboxCopy.editedFields": "Fields edited",
  "mobile.inbox.copy.inboxCopy.valuePicked": "{field} value picked in a clash",
  "mobile.inbox.copy.inboxCopy.editToRetired": "edit to a Retired asset",
  "mobile.inbox.copy.inboxCopy.editToClosed": "edit to a Closed work order",
  "mobile.inbox.copy.inboxCopy.editToCancelled":
    "edit to a Cancelled work order",
  "mobile.inbox.copy.inboxCopy.resultAfterSignOff":
    "result recorded after sign-off",
  "mobile.inbox.copy.inboxCopy.waitingSupervisor": "waiting for a supervisor",
  "mobile.inbox.copy.inboxCopy.sentOutcome":
    "Sent {at} · you see the outcome here",
  "mobile.inbox.copy.inboxCopy.outcomeHere": "Sent {at} · decision available",
  "mobile.inbox.copy.inboxCopy.backTo": "Back to {screen}",
  "mobile.inbox.copy.inboxCopy.rejected": "Rejected",
  "mobile.inbox.copy.inboxCopy.accepted": "Accepted",
  "mobile.inbox.copy.inboxCopy.keptAsNote": "Kept as a note",
  "mobile.inbox.copy.inboxCopy.staysRetired": "{name} stays Retired.",
  "mobile.inbox.copy.inboxCopy.fieldStays": "{field} stays {value}.",
  "mobile.inbox.copy.inboxCopy.sentFinalFooter":
    "Your entry stays in the audit trail.",
  "mobile.inbox.copy.inboxCopy.noteHelp":
    "{name}’s edit is kept on the asset as a note, with their name and time. The asset’s fields stay unchanged.",
  "mobile.inbox.copy.inboxCopy.acceptHelp":
    "Hum applies it as {name}’s change, with the usual checks.",
  "mobile.inbox.copy.inboxCopy.acceptChoiceHelp":
    "Hum keeps {value} for {field} and settles the clash as {name}’s choice.",
  "mobile.inbox.copy.inboxCopy.rejectChoiceEffect":
    "An open clash stays in Needs review.",
  "mobile.inbox.copy.inboxCopy.rejectHelp":
    "{name} sees your reason on the {noun} and in the Inbox. The entry stays in the audit trail.",
  "mobile.inbox.copy.inboxCopy.rejectReason":
    "Reason · required, {name} sees this",
  "mobile.inbox.copy.inboxCopy.rejectEntry": "Reject entry",
  "mobile.inbox.copy.inboxCopy.rejectProblem":
    "Enter a reason to reject this entry.",
  "mobile.inbox.copy.inboxCopy.rejectTooLong": "Use 500 characters or fewer.",
  "mobile.inbox.copy.inboxCopy.decidedWaiting":
    "Decided · sends when this phone syncs",
  "mobile.inbox.copy.inboxCopy.decidedSending": "Decided · sending to Hum",
  "mobile.inbox.copy.inboxCopy.decidedNote": "Kept as note · fields unchanged",
  "mobile.inbox.copy.inboxCopy.decidedAccept":
    "Accepted · applies as {name}’s change",
  "mobile.inbox.copy.inboxCopy.decidedReject": "Rejected · {reason}",
  "mobile.inbox.copy.inboxCopy.decisionSends": "Sends when this phone syncs",
  "mobile.inbox.copy.inboxCopy.decisionSending": "Sending to Hum",
  "mobile.inbox.copy.inboxCopy.waitingForReview":
    "Waiting for a Supervisor, Manager or Admin",
  "mobile.inbox.copy.inboxCopy.reviewFooter":
    "Your decision and your name go in the audit trail. {name} sees what you decided.",
  "mobile.inbox.copy.inboxCopy.sentFooter":
    "Hum kept your entry. A Supervisor, Manager or Admin decides; you see what they decide here and on the record.",
  "mobile.inbox.copy.inboxCopy.lateWaiting":
    "A late entry is waiting in the review queue",
  "mobile.inbox.copy.inboxCopy.lateWaitingMany":
    "{n} late entries are waiting in the review queue",
  "mobile.inbox.copy.inboxCopy.openInReviewQueue": "Open in review queue",
  "mobile.inbox.copy.inboxCopy.yourLateRejected":
    "Your late entry was rejected: {reason}",
  "mobile.inbox.copy.NOUNS.location": "location",
  "mobile.inbox.copy.NOUNS.asset": "asset",
  "mobile.inbox.copy.NOUNS.work_order": "work order",
  "mobile.inbox.copy.NOUNS.checklist_result": "checklist result",
  "mobile.inbox.copy.NOUNS.work_order_other_cost": "other cost",
  "mobile.inbox.copy.NOUNS.checklist_signoff": "checklist sign-off",
  "mobile.inbox.copy.NOUNS.document_note": "document",
  "mobile.inbox.copy.NOUNS.asset_downtime": "downtime record",
  "mobile.inbox.copy.noun": "record",
  "mobile.inbox.copy.deviceLabel": "On this phone",
  "mobile.inbox.copy.deviceLabel.name": "Someone",
  "mobile.inbox.copy.deviceLabel.2": "On {name}’s web browser",
  "mobile.inbox.copy.deviceLabel.3": "On {name}’s phone",
  "mobile.inbox.copy.clashTitle":
    "{conflictFieldLabel} was changed in two places",
  "mobile.inbox.copy.notAppliedTitle": "Your choice wasn’t applied",
  "mobile.inbox.copy.notAppliedTitle.2": "Your decision wasn’t applied",
  "mobile.inbox.copy.notAppliedTitle.3": "This {noun} wasn’t added",
  "mobile.inbox.copy.notAppliedTitle.4":
    "Your change to {toLowerCase} wasn’t applied",
  "mobile.inbox.copy.notAppliedTitle.5": "Your change wasn’t applied",
  "mobile.inbox.copy.notAppliedTitle.closeOut": "Your close-out wasn’t applied",
  "mobile.inbox.copy.notAppliedTitle.closeOutConfirm":
    "Your close-out wasn’t confirmed",
  "mobile.inbox.copy.DECIDED_WORDS.approved": "approved it into a work order",
  "mobile.inbox.copy.DECIDED_WORDS.merged": "merged it into a work order",
  "mobile.inbox.copy.DECIDED_WORDS.rejected": "rejected it",
  "mobile.inbox.copy.requestRefusal.who": "Someone",
  "mobile.inbox.copy.requestRefusal.what": "decided it",
  "mobile.inbox.copy.requestRefusal":
    "{who} {what} before your decision reached Hum. The first decision stands.",
  "mobile.inbox.copy.requestRefusal.jointMerge":
    "You can’t merge the two requests together. Decide again on this request.",
  "mobile.inbox.copy.requestRefusal.3":
    "That work order is Closed or Cancelled now. Decide again on the request.",
  "mobile.inbox.copy.requestRefusal.4":
    "That work order isn’t at this site any more. Decide again on the request.",
  "mobile.inbox.copy.requestRefusal.5":
    "The asset is Retired, so it can’t take new work. Reject or merge instead.",
  "mobile.inbox.copy.requestRefusal.6":
    "Your role doesn’t allow triaging requests.",
  "mobile.inbox.copy.requestRefusal.7": "Hum couldn’t apply this decision.",
  "mobile.inbox.copy.decisionText": "Approve into a new work order: {trim}",
  "mobile.inbox.copy.decisionText.2": "Merge into a work order",
  "mobile.inbox.copy.decisionText.3": "Reject: {trim}",
  "mobile.inbox.copy.notAppliedReason":
    "The value in Hum changed after you chose. Choose again with what’s there now.",
  "mobile.inbox.copy.notAppliedReason.2":
    "Too late to undo: the choice was kept.",
  "mobile.inbox.copy.notAppliedReason.3":
    "Your role doesn’t allow settling this conflict.",
  "mobile.inbox.copy.notAppliedReason.4": "Hum couldn’t apply this choice.",
  "mobile.inbox.copy.notAppliedReason.component":
    "{name} is no longer part of this machine or on the site’s list.",
  "mobile.inbox.copy.notAppliedReason.closeOutChanged":
    "The close-out in Hum wasn’t the one you confirmed.",
  "mobile.inbox.copy.notAppliedReason.jobMoved":
    "The job’s status had already changed, so this step no longer fits.",
  "mobile.inbox.copy.notAppliedReason.gone":
    "This record is no longer available at this site.",
  "mobile.inbox.copy.settledFirstTitle": "Someone",
  "mobile.inbox.copy.settledFirstTitle.2": "{value} settled this first",
  "mobile.inbox.copy.settledFirstBody.who": "Someone",
  "mobile.inbox.copy.settledFirstBody":
    "You chose {choice} on this phone. {who} chose before your choice reached Hum, so yours wasn’t applied. If {value} is right, edit the field as normal.",
  "mobile.inbox.copy.reviewTitle": "Your change wasn’t applied",
  "mobile.inbox.copy.reviewTitle.2": "{conflictFieldLabel} needs review",
  "mobile.inbox.copy.reviewTitle.3": "{length} fields need review",
  "mobile.inbox.copy.settleInInbox": "Settle in Conflict Inbox",
  "mobile.inbox.copy.clashCopy.mark": "Needs review · 2 values",
  "mobile.inbox.copy.clashCopy.markLabel":
    "{field} needs review, 2 values. Show in Activity",
  "mobile.inbox.copy.clashCopy.clashed": "Two values clashed",
  "mobile.inbox.copy.clashCopy.review": "Review in Conflict Inbox",
  "mobile.labels.copy.labelCopy.scan": "Scan QR label",
  "mobile.labels.copy.labelCopy.scanAt": "Scan QR label · {site}",
  "mobile.labels.copy.labelCopy.point": "Point at a Hum QR label",
  "mobile.labels.copy.labelCopy.opening": "Opening label…",
  "mobile.labels.copy.labelCopy.opened": "Opened from QR scan · {code}",
  "mobile.labels.copy.labelCopy.opened.2": "Opened from QR scan",
  "mobile.labels.copy.labelCopy.openedTyped":
    "Opened from saved record · {code}",
  "mobile.labels.copy.labelCopy.openedTyped.2": "Opened from saved record",
  "mobile.labels.copy.labelCopy.openedOffline":
    "No connection · Opened from saved record",
  "mobile.labels.copy.labelCopy.scanNext": "Scan next",
  "mobile.labels.copy.labelCopy.dismiss": "Dismiss scan message",
  "mobile.labels.copy.labelCopy.close": "Close scanner",
  "mobile.labels.copy.labelCopy.typeCode": "Type code",
  "mobile.labels.copy.labelCopy.torch": "Torch",
  "mobile.labels.copy.labelCopy.typeTitle": "Type code",
  "mobile.labels.copy.labelCopy.typeHint":
    "Find a saved asset or location by code or name.",
  "mobile.labels.copy.labelCopy.typePlaceholder": "AST-0304",
  "mobile.labels.copy.labelCopy.noMatch": "No saved record here has “{code}”.",
  "mobile.labels.copy.labelCopy.printOne": "Print QR label",
  "mobile.labels.copy.labelCopy.printMany": "Print QR labels",
  "mobile.labels.copy.labelCopy.printTitle": "Print QR labels",
  "mobile.labels.copy.labelCopy.back": "Back",
  "mobile.labels.copy.labelCopy.labelSize": "Label size",
  "mobile.labels.copy.labelCopy.sizes.small": "Small",
  "mobile.labels.copy.labelCopy.sizes.standard": "Standard",
  "mobile.labels.copy.labelCopy.sizes.sheet": "Office sheet",
  "mobile.labels.copy.labelCopy.editCode": "Edit code",
  "mobile.labels.copy.labelCopy.code": "Code",
  "mobile.labels.copy.labelCopy.saveCode": "Save code",
  "mobile.labels.copy.labelCopy.codeUnavailable":
    "This record’s code can’t be changed here.",
  "mobile.labels.copy.labelCopy.addMore": "Add more",
  "mobile.labels.copy.labelCopy.doneChoosing": "Done choosing labels",
  "mobile.labels.copy.labelCopy.findLabel": "Find a label by code or name",
  "mobile.labels.copy.labelCopy.paperStock": "Paper stock",
  "mobile.labels.copy.labelCopy.stock.avery_5163": "5163 · Letter",
  "mobile.labels.copy.labelCopy.stock.avery_l7173": "L7173 · A4",
  "mobile.labels.copy.labelCopy.cutGuides": "Print cut guides (plain paper)",
  "mobile.labels.copy.labelCopy.copiesOf": "Copies of {name}",
  "mobile.labels.copy.labelCopy.fewer": "One fewer copy",
  "mobile.labels.copy.labelCopy.more": "One more copy",
  "mobile.labels.copy.labelCopy.remove": "Remove {name}",
  "mobile.labels.copy.labelCopy.noCodeYet": "No code yet",
  "mobile.labels.copy.labelCopy.queued": "Queued",
  "mobile.labels.copy.labelCopy.queuedNote":
    "{name} hasn’t uploaded yet, so its label prints with the QR code and name, no code. It opens the record once it reaches Hum; no need to reprint.",
  "mobile.labels.copy.labelCopy.print": "Print 1 label",
  "mobile.labels.copy.labelCopy.print.2": "Print {n} labels",
  "mobile.labels.copy.labelCopy.share": "Share PDF",
  "mobile.labels.copy.labelCopy.preparing": "Preparing PDF…",
  "mobile.labels.copy.labelCopy.failed": "Couldn’t prepare PDF for print.",
  "mobile.labels.copy.labelCopy.tryAgain": "Try again",
  "mobile.labels.copy.labelCopy.handedOff": "PDF sent to the print dialog.",
  "mobile.labels.copy.labelCopy.shared": "PDF shared.",
  "mobile.labels.copy.labelCopy.nothingChosen": "No labels selected",
  "mobile.labels.copy.labelCopy.results.unknownCode": "Code not recognised",
  "mobile.labels.copy.labelCopy.results.unknownCodeBody":
    "This QR code isn’t a Hum label for this server.",
  "mobile.labels.copy.labelCopy.results.scanAgain": "Scan again",
  "mobile.labels.copy.labelCopy.results.typeInstead": "Type code instead",
  "mobile.labels.copy.labelCopy.results.notYet":
    "Hum doesn’t know this label yet",
  "mobile.labels.copy.labelCopy.results.notYetBody":
    "If it was printed recently on a device with no signal, it opens once that device syncs.",
  "mobile.labels.copy.labelCopy.results.needsReview": "Needs review",
  "mobile.labels.copy.labelCopy.results.noAccess":
    "You don’t have access to this site",
  "mobile.labels.copy.labelCopy.results.noAccessBody":
    "This label belongs to a site you’re not part of.",
  "mobile.labels.copy.labelCopy.results.offline":
    "Can’t look up this code offline",
  "mobile.labels.copy.labelCopy.results.offlineBody":
    "This phone has no connection and no saved record for this label yet.",
  "mobile.labels.copy.labelCopy.results.searchSaved": "Search saved records",
  "mobile.labels.copy.labelCopy.results.atSite": "Asset",
  "mobile.labels.copy.labelCopy.results.atSite.2": "Location",
  "mobile.labels.copy.labelCopy.results.atSite.part": "Part",
  "mobile.labels.copy.labelCopy.results.atSite.3": "{value} is at {site}",
  "mobile.labels.copy.labelCopy.results.queuedStays":
    "Anything queued at this site stays saved on the phone.",
  "mobile.labels.copy.labelCopy.results.switchOpen": "Switch to {site} & open",
  "mobile.labels.copy.labelCopy.results.closeScanner": "Close",
  "mobile.labels.copy.labelCopy.camera.off": "Camera access is turned off",
  "mobile.labels.copy.labelCopy.camera.offBody":
    "Turn on camera access for Hum in Settings to scan QR labels.",
  "mobile.labels.copy.labelCopy.camera.settings": "Open Settings",
  "mobile.labels.copy.labelCopy.refusedLabel":
    "A QR label may have been printed for it. That label opens nothing. Take it off the machine.",
  "mobile.labels.handoff.preparePdf.dialogTitle": "Hum QR labels",
  "mobile.locations.AssetsTab.AssetsTab.onSaved":
    "The nameplate photo couldn’t be saved. Add it from Documents once the asset has synced.",
  "mobile.locations.copy.codeLater": "Code given when it uploads",
  "mobile.locations.copy.count": "No locations inside",
  "mobile.locations.copy.count.2": "1 location",
  "mobile.locations.copy.count.3": "{n} locations",
  "mobile.locations.copy.locations.section": "Locations",
  "mobile.locations.copy.locations.back": "Back",
  "mobile.locations.copy.locations.noCode": "No code yet",
  "mobile.locations.copy.locations.insideCount": "1 location inside",
  "mobile.locations.copy.locations.insideCount.2": "{n} locations inside",
  "mobile.locations.copy.locations.showPath": "Show full path",
  "mobile.locations.copy.locations.hidePath": "Show short path",
  "mobile.locations.copy.locations.emptyLevel":
    "No locations inside {name} yet.",
  "mobile.locations.copy.locations.addInside": "Add location inside {name}",
  "mobile.locations.copy.locations.addToSite": "Add location to {site}",
  "mobile.locations.copy.locations.rename": "Rename",
  "mobile.locations.copy.locations.move": "Move to another location…",
  "mobile.locations.copy.locations.actions": "Actions for {name}",
  "mobile.locations.copy.locations.holdForActions":
    "Touch and hold for actions",
  "mobile.locations.copy.locations.reasonHint": "Shows why",
  "mobile.locations.copy.emptySite.title": "No locations or assets yet",
  "mobile.locations.copy.emptySite.canAdd":
    "Tap + to add the first location for {site}. It works without signal.",
  "mobile.locations.copy.emptySite.readOnly":
    "No locations have been added to {site} yet.",
  "mobile.locations.copy.emptySite.add": "Add location",
  "mobile.locations.copy.search.placeholder": "Find location, asset or code",
  "mobile.locations.copy.search.label":
    "Find a location or asset by name or code",
  "mobile.locations.copy.search.cancel": "Cancel",
  "mobile.locations.copy.search.close": "Close search",
  "mobile.locations.copy.search.everywhere": "Searching all of {site}",
  "mobile.locations.copy.search.noResults": "No results for “{query}”",
  "mobile.locations.copy.search.help":
    "Search finds location and asset names and codes, like LOC-0213 or AST-0304.",
  "mobile.locations.copy.search.reset": "Reset search",
  "mobile.locations.copy.rowPill.saved_on_device": "Saved on device",
  "mobile.locations.copy.rowPill.queued": "Queued",
  "mobile.locations.copy.rowPill.uploading": "Uploading",
  "mobile.locations.copy.rowPill.needs_review": "Needs review",
  "mobile.locations.copy.recordSynced": "Synced",
  "mobile.locations.copy.refusalText":
    "Changed on another device at the same time. It waits for review.",
  "mobile.locations.copy.refusalText.2":
    "Your role doesn’t allow changing locations.",
  "mobile.locations.copy.refusalText.3": "You no longer belong to this site.",
  "mobile.locations.copy.refusalText.4": "Can’t move a location inside itself.",
  "mobile.locations.copy.refusalText.5":
    "The location it goes inside isn’t at this site any more.",
  "mobile.locations.copy.refusalText.6":
    "The location it goes inside is at another site.",
  "mobile.locations.copy.refusalText.7":
    "Hum couldn’t save this change as it was entered.",
  "mobile.locations.copy.refusalText.8":
    "The Hum server didn’t apply this change.",
  "mobile.locations.copy.locationForm.title": "New location",
  "mobile.locations.copy.locationForm.add": "Add",
  "mobile.locations.copy.locationForm.cancel": "Cancel",
  "mobile.locations.copy.locationForm.close": "Close",
  "mobile.locations.copy.locationForm.name": "Name",
  "mobile.locations.copy.locationForm.namePlaceholder": "For example, Line 3",
  "mobile.locations.copy.locationForm.nameInlinePlaceholder": "Required",
  "mobile.locations.copy.locationForm.code": "Code",
  "mobile.locations.copy.locationForm.inside": "Inside",
  "mobile.locations.copy.locationForm.noCodeYet": "No code yet",
  "mobile.locations.copy.locationForm.codeHelp":
    "Code given when it uploads. Hum gives the next free code; you can change it later.",
  "mobile.locations.copy.locationForm.noSignal.title": "No signal.",
  "mobile.locations.copy.locationForm.noSignal.body":
    "Adding works anyway. It uploads when you’re back online.",
  "mobile.locations.copy.renameDialog.title": "Rename location",
  "mobile.locations.copy.renameDialog.name": "Name",
  "mobile.locations.copy.renameDialog.keepsCode": "Code {code} stays the same.",
  "mobile.locations.copy.renameDialog.keepsCode.2":
    "It gets its code when it uploads.",
  "mobile.locations.copy.renameDialog.cancel": "Cancel",
  "mobile.locations.copy.renameDialog.rename": "Rename",
  "mobile.locations.copy.movePicker.title": "Move {name}",
  "mobile.locations.copy.movePicker.nowIn": "Now in",
  "mobile.locations.copy.movePicker.nowHere": "Now here",
  "mobile.locations.copy.movePicker.topLevel": "Top level",
  "mobile.locations.copy.movePicker.insideItself":
    "A location can’t move inside itself",
  "mobile.locations.copy.movePicker.open": "Open {name}",
  "mobile.locations.copy.movePicker.up": "Up one level",
  "mobile.locations.copy.movePicker.newPath": "New path",
  "mobile.locations.copy.movePicker.choose": "Choose where {name} goes.",
  "mobile.locations.copy.movePicker.history": "History stays with {name}.",
  "mobile.locations.copy.movePicker.moveHere": "Move here",
  "mobile.locations.copy.movePicker.cancel": "Cancel",
  "mobile.locations.copy.movePicker.close": "Close",
  "mobile.locations.copy.movePicker.moved": "{name} moved to {into}.",
  "mobile.people.copy.peopleScreen.title": "People & roles",
  "mobile.people.copy.peopleScreen.back": "Back",
  "mobile.people.copy.peopleScreen.manage": "Manage",
  "mobile.people.copy.peopleScreen.addPerson": "Add person",
  "mobile.people.copy.peopleScreen.findPermission": "Find a permission",
  "mobile.people.copy.peopleScreen.noPermission":
    "No permissions match “{query}”.",
  "mobile.people.copy.peopleScreen.filter": "Filter name or email",
  "mobile.people.copy.peopleScreen.loading": "Loading people",
  "mobile.people.copy.peopleScreen.you": "(you)",
  "mobile.people.copy.peopleScreen.invited": "Invited",
  "mobile.people.status": "Status",
  "mobile.people.copy.peopleScreen.all": "All",
  "mobile.people.copy.peopleScreen.notInvited": "Not invited",
  "mobile.people.copy.peopleScreen.separateCount": "{count} not invited",
  "mobile.people.copy.peopleScreen.noEmail": "No role · no email",
  "mobile.people.copy.peopleScreen.fromImport": "No role · from Import {batch}",
  "mobile.people.copy.peopleScreen.notYet": "Not invited yet",
  "mobile.people.copy.peopleScreen.importedNotePhone":
    "Came in with Import {batch} on {day}. {name} can't sign in and isn't offered for work. You can invite them on a computer.",
  "mobile.people.copy.peopleScreen.noStatusMatch": "No one has this status.",
  "mobile.people.copy.peopleScreen.guest": "Guest",
  "mobile.people.copy.peopleScreen.guestAt":
    "Contractor guest at {site}. Access ends after {day}, or when their last assigned work order is closed.",
  "mobile.people.copy.peopleScreen.guestEnded.end_date":
    "Their end date passed. Their work and history stay.",
  "mobile.people.copy.peopleScreen.guestEnded.last_work_closed":
    "Their last assigned work order was closed. Their work and history stay.",
  "mobile.people.copy.peopleScreen.guestEnded.ended_by_person":
    "An Admin ended their access. Their work and history stay.",
  "mobile.people.copy.peopleScreen.everySite": "Every site",
  "mobile.people.copy.peopleScreen.accessEnded": "Access ended",
  "mobile.people.copy.peopleScreen.linkExpired": "Link expired",
  "mobile.people.copy.peopleScreen.noMatch": "No one matches “{query}”.",
  "mobile.people.copy.peopleScreen.searchScope": "Searching people at {site}.",
  "mobile.people.copy.peopleScreen.resetSearch": "Reset search",
  "mobile.people.copy.noConnection.title": "No connection",
  "mobile.people.copy.noConnection.body":
    "People and roles change only with a connection.",
  "mobile.people.copy.noConnection.nothingSaved":
    "Connect to Hum to load people and agents.",
  "mobile.people.copy.noConnection.saved":
    "People and roles change only with a connection. You’re seeing what this phone saved at {time}.",
  "mobile.people.copy.loadError.title": "Showing what this phone saved",
  "mobile.people.copy.loadError.body":
    "Saved at {time}. People and roles can’t be changed until the latest list loads.",
  "mobile.people.copy.loadError.snackbar": "Couldn’t load the latest people",
  "mobile.people.copy.loadError.nothingSaved": "Couldn’t load people.",
  "mobile.people.copy.loadError.action": "Try again",
  "mobile.people.copy.personScreen.title": "Person",
  "mobile.people.copy.personScreen.back": "Back",
  "mobile.people.copy.personScreen.active": "Active",
  "mobile.people.copy.personScreen.companyRole": "Company-level role",
  "mobile.people.copy.personScreen.companyApplies": "Applies at every site",
  "mobile.people.copy.personScreen.none": "None",
  "mobile.people.copy.personScreen.noCompanyRole":
    "Roles apply only at the sites below",
  "mobile.people.copy.personScreen.rolesBySite": "Roles by site",
  "mobile.people.copy.personScreen.moreThanOne": "More than one is fine",
  "mobile.people.copy.personScreen.inherited": "{role} · company",
  "mobile.people.copy.personScreen.signIn": "Sign-in and access",
  "mobile.people.copy.personScreen.shareInvite": "Copy invite link",
  "mobile.people.copy.personScreen.shareReset": "Copy password reset link",
  "mobile.people.copy.personScreen.shared": "Shared",
  "mobile.people.copy.personScreen.endAccess": "End access",
  "mobile.people.copy.personScreen.locked.badge": "Locked",
  "mobile.people.copy.personScreen.locked.title": "Sign-in locked until {time}",
  "mobile.people.copy.personScreen.locked.body":
    "Too many wrong passwords. It unlocks by itself at {time}.",
  "mobile.people.copy.personScreen.locked.unlock": "Unlock now",
  "mobile.people.copy.personScreen.locked.sooner":
    "An Admin for all of {first}’s sites can unlock it sooner.",
  "mobile.people.copy.personScreen.locked.onlyAdmin":
    "Only an Admin for all of {first}’s sites can share {first2} a reset link, unlock sign-in or end access.",
  "mobile.people.copy.personScreen.locked.offline":
    "Unlocking, reset links and ending access come back when this phone reconnects.",
  "mobile.people.copy.personScreen.locked.unlocked":
    "{first} can sign in again.",
  "mobile.people.copy.personScreen.inviteExpired.title":
    "{first}’s invite link expired on {date}",
  "mobile.people.copy.personScreen.inviteExpired.body":
    "{first} hasn’t set a password yet. Invite links work once, for 7 days. Share a new link with {first2} yourself. The old link stops working.",
  "mobile.people.copy.personScreen.inviteExpired.action":
    "Share new invite link",
  "mobile.people.copy.personScreen.inviteExpired.help":
    "The new link works once, for 7 days.",
  "mobile.people.copy.personScreen.ended.title": "Access ended {date}",
  "mobile.people.copy.personScreen.ended.body": "{by} ended it. ",
  "mobile.people.copy.personScreen.ended.body.2":
    "{value}{first}’s work orders, readings and history stay in Hum.",
  "mobile.people.copy.personScreen.ended.rolesHad": "Roles {first} had",
  "mobile.people.copy.personScreen.ended.restoredWith": "Restored with access",
  "mobile.people.copy.personScreen.ended.restore": "Restore access",
  "mobile.people.copy.personScreen.ended.restoreHelp":
    "{first} sets a new password from a reset link you share next",
  "mobile.people.copy.personScreen.ended.restoreHelpMailOn":
    "{first} sets a new password from a reset link Hum emails next",
  "mobile.people.copy.endAccess.title": "End {name}’s access?",
  "mobile.people.copy.endAccess.body":
    "{first} is signed out everywhere: at once on devices that are online, the next time the others connect. Unsynced work stays on the phone. {first2}’s work and history stay.",
  "mobile.people.copy.endAccess.rolesThatEnd": "Roles that end",
  "mobile.people.copy.endAccess.confirm": "End access",
  "mobile.people.copy.endAccess.keep": "Keep access",
  "mobile.people.copy.addPerson.title": "Add person",
  "mobile.people.copy.addPerson.intro":
    "You’ll get an invite link to share. They set their own password.",
  "mobile.people.copy.addPerson.introMailOn":
    "Hum emails them an invite link. They set their own password.",
  "mobile.people.copy.addPerson.cancel": "Cancel",
  "mobile.people.copy.addPerson.close": "Close",
  "mobile.people.copy.addPerson.name": "Full name",
  "mobile.people.copy.addPerson.email": "Email",
  "mobile.people.copy.addPerson.site": "Site",
  "mobile.people.copy.addPerson.rolesAt": "Roles at {site}",
  "mobile.people.copy.addPerson.pickOneOrMore": "Pick one or more",
  "mobile.people.copy.addPerson.requesterOrOthers":
    "Requester alone, or one or more of the others",
  "mobile.people.copy.addPerson.othersCleared":
    "Requester stands alone, so the other roles at {site} were cleared.",
  "mobile.people.copy.addPerson.requesterCleared":
    "Requester was cleared. Members can already report a problem.",
  "mobile.people.copy.addPerson.anotherSite": "Give a role at another site",
  "mobile.people.copy.addPerson.removeSite": "Remove this site",
  "mobile.people.copy.addPerson.giveCompanyRole": "Give a company-level role",
  "mobile.people.copy.addPerson.companyRole": "Company-level role",
  "mobile.people.copy.addPerson.companyApplies": "Applies at every site",
  "mobile.people.copy.addPerson.removeCompanyRole": "Remove company-level role",
  "mobile.people.copy.addPerson.helper":
    "You share an invite link with {first} next",
  "mobile.people.copy.addPerson.helper.2": "You share an invite link next",
  "mobile.people.copy.addPerson.helperMailOn":
    "Hum emails {first} an invite link next",
  "mobile.people.copy.addPerson.helperMailOn.2":
    "Hum emails an invite link next",
  "mobile.people.copy.addPerson.problems.nameBlank": "Enter their full name.",
  "mobile.people.copy.addPerson.problems.emailBlank": "Enter their email.",
  "mobile.people.copy.addPerson.problems.noRole": "Pick at least one role.",
  "mobile.people.copy.addPerson.problems.requesterNoSignIn":
    "Requester is only for sites that require sign-in to make a request.",
  "mobile.people.copy.addPerson.problems.requesterAlone":
    "Requester can’t be combined with another role at the same site. Members can already report a problem.",
  "mobile.people.copy.addPerson.problems.requesterCompanyRole":
    "{name} is already a member here through their company role. Members can report problems without the Requester role.",
  "mobile.people.copy.addPerson.problems.companyRoleRequester":
    "Remove {name}’s Requester role at {site} first.",
  "mobile.people.copy.addPerson.problems.companyRoleRequesterMore": {
    one: "Remove {name}’s Requester roles at {site} and 1 other site first.",
    other:
      "Remove {name}’s Requester roles at {site} and {count} other sites first.",
  },
  "mobile.people.copy.addPerson.problems.duplicateSite":
    "Give each site its roles once.",
  "mobile.people.copy.addPerson.problems.emailTaken":
    "This email belongs to someone in {organisation}.",
  "mobile.people.copy.addPerson.problems.failed":
    "Hum couldn’t add this person. Try again.",
  "mobile.people.copy.addPerson.taken.title": "This email belongs to {name}",
  "mobile.people.copy.addPerson.taken.ended": "{roles} · Access ended {date}",
  "mobile.people.copy.addPerson.taken.body":
    "One email is one person at {organisation}. Restore {first}’s access instead of adding a second person. {first2}’s work and history are still here.",
  "mobile.people.copy.addPerson.taken.rolesHad": "Roles {first} had",
  "mobile.people.copy.addPerson.taken.restore": "Restore {first}’s access",
  "mobile.people.copy.addPerson.taken.restoreHelp":
    "{first} comes back with the same roles",
  "mobile.people.copy.addPerson.taken.here": "{name} is already here",
  "mobile.people.copy.addPerson.taken.open": "Open {first}’s page",
  "mobile.people.copy.linkStep.addedTitle": "Person added",
  "mobile.people.copy.linkStep.done": "Done",
  "mobile.people.guestEndDate.label": "Access ends after",
  "mobile.people.guestEndDate.chooseDate": "Choose an end date",
  "mobile.people.copy.linkStep.close": "Close",
  "mobile.people.copy.linkStep.added": "{name} is added",
  "mobile.people.copy.linkStep.restored": "{name}’s access is restored",
  "mobile.people.copy.linkStep.rolesAt": "{roles} at {site}",
  "mobile.people.copy.linkStep.everySite": "{role} at every site",
  "mobile.people.copy.linkStep.invited": "Invited",
  "mobile.people.copy.linkStep.invite.card": "Send {first} this invite link",
  "mobile.people.copy.linkStep.invite.body":
    "Send it yourself by message or email. {first} opens it, sets a password and signs in.",
  "mobile.people.copy.linkStep.invite.help":
    "The link works once, for 7 days. Hum emails invites itself once this site has a mail service set up.",
  "mobile.people.copy.linkStep.invite.share": "Copy invite link",
  "mobile.people.copy.linkStep.invite.copy": "Copy invite link",
  "mobile.people.copy.linkStep.invite.emailing":
    "Hum is emailing the invite to {email}.",
  "mobile.people.copy.linkStep.invite.helpMailOn":
    "The link works once, for 7 days.",
  "mobile.people.copy.linkStep.reset.card": "Send {first} this reset link",
  "mobile.people.copy.linkStep.reset.body":
    "Send it yourself by message or email. {first} opens it, sets a new password and signs in.",
  "mobile.people.copy.linkStep.reset.help":
    "The link works once, for 24 hours.",
  "mobile.people.copy.linkStep.reset.share": "Copy password reset link",
  "mobile.people.copy.linkStep.reset.copy": "Copy password reset link",
  "mobile.people.copy.linkStep.reset.emailing":
    "Hum is emailing a reset link to {email}.",
  "mobile.people.copy.linkStep.shared": "Shared",
  "mobile.people.copy.linkStep.addAnother": "Add another person",
  "mobile.people.copy.linkStep.shareTitle": "Join {organisation} on Hum",
  "mobile.people.copy.refusedAction.open": "open People & roles",
  "mobile.people.copy.refusedAction.add": "add people",
  "mobile.people.copy.refusedAction.link": "share a link for this person",
  "mobile.people.copy.refusedAction.end": "end this person’s access",
  "mobile.people.copy.refusedAction.restore": "restore this person’s access",
  "mobile.people.copy.refusedAction.unlock": "unlock this person’s sign-in",
  "mobile.people.copy.refusedAction.roles": "change this person’s roles",
  "mobile.people.copy.roleSheet.changeAt": "Change roles at {site}",
  "mobile.people.copy.roleSheet.changeCompany": "Change company-level role",
  "mobile.people.copy.roleSheet.giveAt": "Give a role at {site}",
  "mobile.people.copy.roleSheet.save": "Save",
  "mobile.people.copy.roleSheet.removeSiteRoles": "Remove site roles",
  "mobile.people.copy.roleSheet.companyRoleStillApplies":
    "The company-level role still applies at this site.",
  "mobile.people.copy.roleSheet.staleRoles":
    "Someone changed these roles while the editor was open. Review the current roles before saving again.",
  "mobile.people.copy.roleSheet.changed": "{first}’s roles changed",
  "mobile.people.copy.roleSheet.lastAdmin":
    "Hum needs at least one company-level Admin. Give someone else Admin first.",
  "mobile.people.model.MONTHS":
    "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec",
  "mobile.requests.RequestsSection.codeOf": "WO-…",
  "mobile.requests.RequestsSection.RequestSheet.detail": "Priority {priority}",
  "mobile.requests.copy.requestsCopy.section": "Requests",
  "mobile.requests.copy.requestsCopy.backTo": "Requests",
  "mobile.requests.copy.requestsCopy.photos": "No photo",
  "mobile.requests.copy.requestsCopy.photos.2": "1 photo",
  "mobile.requests.copy.requestsCopy.photos.3": "{n} photos",
  "mobile.requests.copy.requestsCopy.openWork": "Open work {code}",
  "mobile.requests.copy.requestsCopy.sent": "Sent {at}",
  "mobile.requests.copy.requestsCopy.fromLabel": "From the QR label",
  "mobile.requests.copy.requestsCopy.raisedBy": "Raised by",
  "mobile.requests.copy.requestsCopy.raisedByName": "Raised by {badge} {name}",
  "mobile.requests.copy.requestsCopy.raisedConfirmed": "confirmed by {name}",
  "mobile.requests.copy.requestsCopy.raisedEdited":
    "edited and confirmed by {name}",
  "mobile.requests.evidence.title": "Request photo",
  "mobile.requests.evidence.waiting": "Waiting for upload",
  "mobile.requests.evidence.open": "View full screen",
  "mobile.requests.evidence.offline": "Connect to view photo",
  "mobile.requests.evidence.failed": "Photo unavailable",
  "mobile.requests.evidence.zoom": "Zoom in",
  "mobile.requests.evidence.fit": "Fit photo",
  "mobile.requests.evidence.next": "Next photo",
  "mobile.requests.evidence.previous": "Previous photo",
  "mobile.requests.copy.requestsCopy.photoNote":
    "Photos open on the web workbench.",
  "mobile.requests.copy.requestsCopy.approve": "Approve into work order",
  "mobile.requests.copy.requestsCopy.merge": "Merge into a work order",
  "mobile.requests.copy.requestsCopy.reject": "Reject",
  "mobile.requests.copy.requestsCopy.cancel": "Cancel",
  "mobile.requests.copy.requestsCopy.title": "Title",
  "mobile.requests.copy.requestsCopy.titleHelp":
    "From the request’s words. The full request stays on the work order.",
  "mobile.requests.copy.requestsCopy.titleBlank":
    "Give the work order a title.",
  "mobile.requests.copy.requestsCopy.titleTooLong":
    "Use 200 characters or fewer.",
  "mobile.requests.copy.requestsCopy.workType": "Work type",
  "mobile.requests.copy.requestsCopy.urgencyRequired":
    "Pick an urgency to approve.",
  "mobile.requests.copy.requestsCopy.priorityLine":
    "Priority {p} · Crit {level} with {urgency} urgency.",
  "mobile.requests.copy.requestsCopy.startsToPlan":
    "The new work order starts as To plan.",
  "mobile.requests.copy.requestsCopy.approveAndCreate":
    "Approve and create work order",
  "mobile.requests.copy.requestsCopy.pickTarget":
    "Pick the work order to merge into.",
  "mobile.requests.copy.requestsCopy.noOpenWork":
    "No open work orders at this site.",
  "mobile.requests.copy.requestsCopy.mergeInto": "Merge into {code}",
  "mobile.requests.copy.requestsCopy.mergeInto.2":
    "Merge {countText} requests into {code}",
  "mobile.requests.copy.requestsCopy.suggestion": "Hum’s suggestion",
  "mobile.requests.copy.requestsCopy.suggestionHelp":
    "Nothing changes until you decide.",
  "mobile.requests.copy.requestsCopy.aiUrgency": "AI · {urgency}",
  "mobile.requests.copy.requestsCopy.likely": "Likely {code}",
  "mobile.requests.copy.requestsCopy.humsMatch": "AI · Hum’s match",
  "mobile.requests.copy.requestsCopy.sources":
    "Sources: This request · {place}",
  "mobile.requests.copy.requestsCopy.sources.2": "Source: This request",
  "mobile.requests.copy.requestsCopy.alsoMerge":
    "Also merge the request sent {at}",
  "mobile.requests.copy.requestsCopy.mergeNote":
    "{code} keeps Priority {p}. Merging doesn’t change its priority or schedule.",
  "mobile.requests.copy.requestsCopy.reasonLabel": "Reason the requester sees",
  "mobile.requests.copy.requestsCopy.reasonBlank":
    "Write a reason to reject. The requester sees it on their link.",
  "mobile.requests.copy.requestsCopy.reasonTooLong":
    "Use 500 characters or fewer.",
  "mobile.requests.copy.requestsCopy.rejectRequest": "Reject request",
  "mobile.requests.copy.requestsCopy.queued.approve":
    "Approving · sends when this phone syncs",
  "mobile.requests.copy.requestsCopy.queued.merge":
    "Merging · sends when this phone syncs",
  "mobile.requests.copy.requestsCopy.queued.reject":
    "Rejecting · sends when this phone syncs",
  "mobile.requests.copy.requestsCopy.takeBack": "Take back",
  "mobile.requests.copy.requestsCopy.offlineNote":
    "Saved on this phone and sent when it syncs. If someone decides first, theirs stands and yours shows in Needs review.",
  "mobile.shell.copy.comingLater.account":
    "Your account is coming in a later version.",
  "mobile.shell.copy.sheetLinks.settings.label": "Settings",
  "mobile.shell.copy.sheetLinks.settings.message":
    "Settings are coming in a later version.",
  "mobile.shell.copy.tabLabels.home": "Home",
  "mobile.shell.copy.tabLabels.work": "Work",
  "mobile.shell.copy.tabLabels.scan": "Scan",
  "mobile.shell.copy.tabLabels.stock": "Stock",
  "mobile.shell.copy.tabLabels.requests": "Requests",
  "mobile.shell.copy.tabLabels.inbox": "Inbox",
  "mobile.shell.copy.tabLabels.reports": "Reports",
  "mobile.shell.copy.tabLabels.assets": "Assets",
  "mobile.shell.copy.tabLabels.more": "More",
  "mobile.shell.copy.moreBadge.needReview": {
    one: "More, Inbox, {count} needs review",
    other: "More, Inbox, {count} need review",
  },
  "mobile.shell.copy.moreBadge.unread": "More, Inbox, {count} new",
  "mobile.shell.copy.detentSheet.showAll": "Show all fields",
  "mobile.shell.copy.detentSheet.showFewer": "Show fewer fields",
  "mobile.shell.copy.addSheet.title": "Add",
  "mobile.shell.copy.addSheet.workOrder": "Work order",
  "mobile.shell.copy.addSheet.request": "Request",
  "mobile.shell.copy.addSheet.flag": "Flag equipment",
  "mobile.shell.copy.addSheet.asset": "Asset",
  "mobile.shell.copy.guestAccount.title": "Your account",
  "mobile.shell.copy.guestAccount.badge": "Guest",
  "mobile.shell.copy.guestAccount.site": "Contractor at {site}",
  "mobile.shell.copy.guestAccount.endsOn":
    "Your access ends after {day}, or when your last assigned work order is closed.",
  "mobile.shell.copy.guestAccount.boundary":
    "You see only the work orders assigned to you.",
  "mobile.shell.copy.guestAccount.signOut": "Sign out",
  "mobile.shell.copy.header.hum": "Hum",
  "mobile.shell.copy.header.noConnection": "No connection",
  "mobile.shell.copy.header.siteChip": "{site}, site and account",
  "mobile.shell.copy.header.scan": "Scan QR label",
  "mobile.shell.copy.syncError.title": "Couldn’t sync with the Hum server",
  "mobile.shell.copy.syncError.body":
    "Nothing on this phone is waiting to upload.",
  "mobile.shell.copy.syncError.body.2":
    "1 change is queued on this phone and stays here until Hum syncs.",
  "mobile.shell.copy.syncError.body.3":
    "{queued} changes are queued on this phone and stay here until Hum syncs.",
  "mobile.shell.copy.syncError.action": "Try again",
  "mobile.shell.copy.toast.ok": "OK",
  "mobile.shell.copy.sheet.done": "Done",
  "mobile.shell.copy.sheet.close": "Close",
  "mobile.shell.copy.sheet.siteGroup": "Site",
  "mobile.shell.copy.sheet.sites": "Sites",
  "mobile.shell.copy.sheet.people": "People & roles",
  "mobile.shell.copy.sheet.locations": "Locations",
  "mobile.shell.copy.sheet.assetTypes": "Asset types",
  "mobile.shell.copy.sheet.audit": "Audit trail",
  "mobile.shell.copy.sheet.ai": "AI settings",
  "mobile.shell.copy.sheet.labour": "Labour and cost",
  "mobile.labour.title": "Labour and cost",
  "mobile.labour.manage": "Manage",
  "mobile.labour.back": "Back",
  "mobile.labour.siteCurrency": "{site} · {currency}",
  "mobile.labour.rates": "Labour rates",
  "mobile.labour.siteDefault": "Site default rate",
  "mobile.labour.guestDefault": "Default guest rate",
  "mobile.labour.guest": "Guest · contractor",
  "mobile.labour.noRate": "No rate",
  "mobile.labour.unset": "Not set",
  "mobile.labour.noPeople":
    "There are no people or guests listed at this site.",
  "mobile.labour.scheduled": "{rate} from {date}",
  "mobile.labour.hourly": "Rate per hour",
  "mobile.labour.from": "From",
  "mobile.labour.appliesFrom": "Applies from",
  "mobile.labour.useDefault": "Use default rate",
  "mobile.labour.save": "Save rate",
  "mobile.labour.saving": "Saving…",
  "mobile.labour.cancel": "Cancel",
  "mobile.labour.rateInvalid":
    "Enter an hourly rate with up to two decimal places.",
  "mobile.labour.fixed":
    "Costs already recorded never change. Pick today or a later date in the site’s time zone.",
  "mobile.labour.offline":
    "No connection. Connect to Hum to load settings, save changes or export.",
  "mobile.labour.offlineBody":
    "Connect to Hum to load settings, save changes or export.",
  "mobile.labour.refused":
    "Labour and cost is unavailable with your current access at this site.",
  "mobile.labour.backdated":
    "Choose today or a later date in the site’s time zone.",
  "mobile.labour.personUnavailable":
    "This person is no longer eligible for a rate at this site.",
  "mobile.labour.changed":
    "Labour settings changed since you opened them. Your draft is kept: check it and save again.",
  "mobile.labour.tryAgain": "Hum couldn’t complete the request. Try again.",
  "mobile.labour.retry": "Try again",
  "mobile.labour.loading": "Loading…",
  "mobile.labour.timeSheets": "Time sheets",
  "mobile.labour.export": "Export time sheets",
  "mobile.labour.exportOffline": "Connect to Hum to export",
  "mobile.labour.people": "People",
  "mobile.labour.everyone": "Everyone at {site} ({count})",
  "mobile.labour.through": "Through",
  "mobile.labour.csvHelp":
    "CSV, one row per finished time entry, with person, date, work order, category, hours, rate, multiplier and cost. Corrected entries show once, as corrected. Dates are in the site’s time zone.",
  "mobile.labour.periodInvalid":
    "Choose a valid start and end date no more than 366 days apart.",
  "mobile.labour.emptyExport":
    "There are no finished time entries for this scope. Change the people or dates and try again.",
  "mobile.labour.shareCsv": "Share CSV",
  "mobile.labour.exporting": "Preparing…",
  "mobile.labour.exportDialog": "Share time sheet CSV",
  "mobile.labour.timeCategories": "Time categories",
  "mobile.labour.otherCategories": "Other cost categories",
  "mobile.labour.retired": "Retired",
  "mobile.labour.retiredHelp":
    "Not offered for new entries. Entries that already use it keep it.",
  "mobile.labour.available": "Available",
  "mobile.labour.status": "Status",
  "mobile.labour.default": "Default",
  "mobile.labour.multiplierValue": "× {value}",
  "mobile.labour.editCategory": "Edit {name}",
  "mobile.labour.addCategory": "Add category",
  "mobile.labour.categoryName": "Category name",
  "mobile.labour.multiplier": "Multiplier",
  "mobile.labour.normalKept":
    "Normal is the default time category and always stays available.",
  "mobile.labour.open": "Who sees labour money",
  "mobile.labour.openLabel":
    "Open labour cost to everyone who can read this site",
  "mobile.labour.openManagers": "Managers and Admins only",
  "mobile.labour.openEveryone": "Everyone who can read this site",
  "mobile.labour.visibilityOn":
    "Site readers can see labour cost. Rates and time sheet exports are limited to Managers and Admins.",
  "mobile.labour.visibilityOff":
    "Only Managers and Admins see labour rates and cost. Other readers see totals excluding labour.",
  "mobile.labour.saveSetting": "Save",
  "mobile.labour.nameTaken":
    "A category already uses that name. Pick a different name.",
  "mobile.labour.keepOther": "Keep at least one other cost category available.",
  "mobile.labour.categoryInvalid":
    "Enter a category name of up to 120 characters. Time multipliers must be above 0 and at most 10, with up to two decimal places.",
  "mobile.labour.stale":
    "These settings changed while you were editing. Reload the saved settings and reopen the edit.",
  "mobile.labour.reload": "Reload settings",
  "mobile.ai.title": "AI settings",
  "mobile.ai.manage": "Manage",
  "mobile.ai.back": "Back",
  "mobile.ai.onTitle": "AI is on",
  "mobile.ai.offTitle": "AI is off for this site",
  "mobile.ai.unavailableTitle": "AI provider couldn’t be reached",
  "mobile.ai.setUpAgainTitle": "AI provider must be set up again",
  "mobile.ai.tryAgain": "Try again",
  "mobile.ai.providerGroup": "Provider",
  "mobile.ai.atSite": "AI at this site",
  "mobile.ai.provider": "Provider in use",
  "mobile.ai.noTraining": "Customer data is never used for model training.",
  "mobile.ai.webOnly":
    "Provider setup is on the web. Open Hum in a browser to choose or change the provider.",
  "mobile.ai.features": "Features",
  "mobile.ai.turnedOn": "on",
  "mobile.ai.turnedOff": "off",
  "mobile.ai.siteChanged": "AI turned {value} at this site.",
  "mobile.ai.featureSaved": "{feature} turned {value}.",
  "mobile.ai.loading": "Loading AI settings",
  "mobile.ai.loadFailed": "Couldn’t load AI settings",
  "mobile.ai.offlineBody":
    "Connect to change AI settings. You can still read them here.",
  "mobile.ai.offlineLoad": "Connect to load AI settings.",
  "mobile.ai.serverError": "Hum couldn’t save that. Try again.",
  "mobile.ai.refusedTitle": "Your role changed",
  "mobile.ai.refusedBody":
    "You no longer manage AI settings at {site}. Ask an Admin there if you need access.",
  "mobile.ai.staleBody":
    "Another Admin changed AI settings. Review the latest settings, then save again.",
  "mobile.ai.recordings.retention": "Recording retention",
  "mobile.ai.recordings.retentionDetail":
    "Voice notes on work orders. The transcript stays on the record.",
  "mobile.ai.recordings.keepForSetTime": "For a set time",
  "mobile.ai.recordings.keepForever": "Keep recordings",
  "mobile.ai.recordings.keepUntilConfirmed":
    "Delete once the draft is confirmed",
  "mobile.ai.recordings.days": "Days kept",
  "mobile.ai.recordings.daysHelp": "1 to {max} days",
  "mobile.ai.recordings.language": "Site language",
  "mobile.ai.recordings.languageHelp":
    "Hum drafts close-out fields in this language. People can speak in any language; the original transcript is kept.",
  "mobile.ai.recordings.save": "Save",
  "mobile.ai.recordings.saving": "Saving…",
  "mobile.ai.recordings.saved": "Recording settings saved for {site}.",
  "mobile.ai.recordings.loadFailed": "Couldn’t load recording settings.",
  "mobile.shell.copy.sheet.assetTypesNote":
    "Company-level Manager and Admin can create and change asset types.",
  "mobile.shell.copy.sheet.allSites": "all sites",
  "mobile.shell.copy.sheet.currentSite": "Current site",
  "mobile.shell.copy.sheet.manageGroup": "Manage",
  "mobile.shell.copy.sheet.devGroup": "Development",
  "mobile.shell.copy.sheet.devRole": "Role: {role}",
  "mobile.shell.copy.sheet.devSync": "Sync state: {state}",
  "mobile.shell.copy.sheet.designTokens": "Design tokens",
  "mobile.shell.copy.sheet.signOut": "Sign out",
  "mobile.shell.copy.storeLine": "Phone store: Opening...",
  "mobile.shell.copy.storeLine.2": "1 change",
  "mobile.shell.copy.storeLine.3": "{pending} changes",
  "mobile.shell.copy.storeLine.4": "Phone store: Ready · {value} waiting",
  "mobile.shell.copy.storeLine.5": "Phone store: Failed ({error})",
  "mobile.shell.sync.changes": "{countText} changes",
  "mobile.shell.sync.openReview": "Opens Conflicts and review",
  "mobile.shell.sync.syncPill.pill.spokenLabel": "Sync: {spoken}",
  "mobile.shell.sync.syncPill": "Saved on device",
  "mobile.shell.sync.syncPill.2": "Queued · {countText}",
  "mobile.shell.sync.syncPill.3": "Queued",
  "mobile.shell.sync.syncPill.4": "Queued, {changes}",
  "mobile.shell.sync.syncPill.5": "Uploading · {countText} of {countText2}",
  "mobile.shell.sync.syncPill.6": "Uploading",
  "mobile.shell.sync.syncPill.7": "Uploading, {countText} of {changes} sent",
  "mobile.shell.sync.syncPill.8": "Synced · Just now",
  "mobile.shell.sync.syncPill.9": "Synced",
  "mobile.shell.sync.syncPill.10": "Synced, just now",
  "mobile.shell.sync.syncPill.11": "Synced · {agoShort}",
  "mobile.shell.sync.syncPill.12": "Synced, {agoSpoken}",
  "mobile.shell.sync.syncPill.13": "{countText} {verb} review",
  "mobile.shell.sync.syncPill.14": "Needs review",
  "mobile.shell.sync.previewStatuses.name": "Synced",
  "mobile.shell.sync.previewStatuses.name.2": "Saved on device",
  "mobile.shell.sync.previewStatuses.name.3": "Queued",
  "mobile.shell.sync.previewStatuses.name.4": "Uploading",
  "mobile.shell.sync.previewStatuses.name.5": "Needs review",
  "mobile.shell.sync.previewStatuses.name.6": "Offline",
  "mobile.shell.sync.previewStatuses.name.7": "Sync error",
  "mobile.sites.copy.notOnDevice.title": "{site} isn’t on this device yet",
  "mobile.sites.copy.notOnDevice.body":
    "Connect to the internet once to open it. You can keep working at {current}.",
  "mobile.sites.copy.notOnDevice.ok": "OK",
  "mobile.sites.copy.bar.backTo": "Back to {parent}",
  "mobile.sites.copy.bar.back": "Back",
  "mobile.sites.copy.sitesScreen.title": "Sites",
  "mobile.sites.copy.sitesScreen.back": "Back",
  "mobile.sites.copy.sitesScreen.manage": "Manage",
  "mobile.sites.copy.sitesScreen.newSite": "New site",
  "mobile.sites.copy.sitesScreen.current": "Current",
  "mobile.sites.copy.sitesScreen.onlySite.title": "{site} is your only site.",
  "mobile.sites.copy.sitesScreen.onlySite.body":
    "Add a site when you run more than one plant. Each site keeps its own assets, people, time zone and currency.",
  "mobile.sites.copy.loadError.title": "Couldn’t refresh.",
  "mobile.sites.copy.loadError.body": "Showing what this phone saved.",
  "mobile.sites.copy.loadError.action": "Try again",
  "mobile.states.noConnection": "No connection",
  "mobile.sites.copy.noConnection.body": "Sites need a connection to change.",
  "mobile.sites.copy.siteForm.newTitle": "New site",
  "mobile.sites.copy.siteForm.editTitle": "Edit site",
  "mobile.sites.copy.siteForm.save": "Save",
  "mobile.sites.copy.siteForm.cancel": "Cancel",
  "mobile.sites.copy.siteForm.close": "Close",
  "mobile.sites.copy.siteForm.name": "Name",
  "mobile.sites.copy.siteForm.namePlaceholder": "For example, Dallas Plant 02",
  "mobile.sites.copy.siteForm.nameInlinePlaceholder": "Dallas Plant 02",
  "mobile.sites.copy.siteForm.code": "Short code",
  "mobile.sites.copy.siteForm.codePlaceholder": "D02",
  "mobile.sites.copy.siteForm.codeHelp":
    "Shown on the site chip at the top of the app. 2 to 4 characters.",
  "mobile.sites.copy.siteForm.timeZone": "Time zone",
  "mobile.sites.copy.siteForm.currency": "Currency",
  "mobile.sites.copy.siteForm.adminNote": "You’ll be the Admin of this site.",
  "mobile.sites.copy.siteForm.codeTaken": "another site",
  "mobile.sites.copy.siteForm.codeTaken.2":
    "{code} is already used by {value}. Choose another code.",
  "mobile.sites.copy.siteForm.failed":
    "Hum couldn’t save this site. Try again.",
  "mobile.sites.copy.siteForm.partlySaved":
    "Some of your changes are saved. Save again to send the rest.",
  "mobile.sites.copy.discard.title": "Discard your changes?",
  "mobile.sites.copy.discard.body": "This site isn’t saved yet.",
  "mobile.sites.copy.discard.body.2": "Your edits to {site} aren’t saved.",
  "mobile.sites.copy.discard.keep": "Keep editing",
  "mobile.sites.copy.discard.discard": "Discard",
  "mobile.sites.copy.refused.title": "Your roles changed",
  "mobile.sites.copy.refused.body":
    "Your roles at {site} no longer let you {action}. Nothing was changed. This screen now shows what you can do.",
  "mobile.sites.copy.refused.addSites": "add sites",
  "mobile.sites.copy.refused.editSite": "edit this site",
  "mobile.sites.copy.refused.ok": "OK",
  "mobile.work-orders.DraftWeekSheet.DraftWeekSheet": "Placements · {length}",
  "mobile.work-orders.DraftWeekSheet.DraftWeekSheet.2":
    "Left in the backlog · {length}",
  "mobile.work-orders.DraftWeekSheet.EditPlacement.label": "{name} · No crew",
  "mobile.work-orders.DraftWeekSheet.EditPlacement.placeholder": "HH:MM",
  "mobile.work-orders.time.category": "Time category",
  "mobile.work-orders.time.moreCategories": "More categories",
  "mobile.work-orders.time.categoryMultiplier": "{name} ×{multiplier}",
  "mobile.work-orders.time.stopTimer": "Stop timer",
  "mobile.work-orders.time.stopAndSave": "Stop and save",
  "mobile.work-orders.time.timerChanged": "This timer has changed.",
  "mobile.work-orders.HoldSection.PhoneHoldPanel.accessibilityLabel":
    "On hold: {reason}, {duration}, {heldByAt}",
  "mobile.work-orders.HoldSection.PhoneHoldPanel": "On hold",
  "mobile.work-orders.HoldSection.PhoneHoldPanel.2": "Time on hold",
  "mobile.work-orders.HoldSection.PhoneHoldPanel.3": " · Saved on device",
  "mobile.work-orders.HoldSection.PhoneTimeStrip": "Time worked",
  "mobile.work-orders.HoldSection.PhoneTimeStrip.2": "Timers stopped",
  "mobile.work-orders.HoldSection.PhoneTimeStrip.3": "On hold",
  "mobile.work-orders.HoldSection.PhoneTimeStrip.4": "· counted separately",
  "mobile.work-orders.HoldSection.PhoneTimeStrip.5": "No time logged yet",
  "mobile.work-orders.HoldSection.PhoneTimeStrip.6": " (you)",
  "mobile.work-orders.HoldSection.PhoneTimeStrip.7": "Running",
  "mobile.work-orders.HoldSection.PhoneTimeStrip.8": "Stopped",
  "mobile.work-orders.HoldSection.PhoneTimeStrip.9": " · Logged while on hold",
  "mobile.work-orders.HoldSection.PhoneTimeStrip.label": "Start timer",
  "mobile.work-orders.HoldSection.PhoneTimeStrip.label.2": "Stop timer",
  "mobile.work-orders.HoldSection.PhoneTimeStrip.label.3": "Add time",
  "mobile.work-orders.HoldSection.PutOnHoldSheet.confirm":
    "Choose a reason before putting this work order on hold.",
  "mobile.work-orders.HoldSection.PutOnHoldSheet.confirm.2":
    "Use 1,000 characters or fewer.",
  "mobile.work-orders.HoldSection.PutOnHoldSheet": "Put {codeOf} on hold",
  "mobile.work-orders.HoldSection.PutOnHoldSheet.label": "Cancel",
  "mobile.work-orders.HoldSection.PutOnHoldSheet.2":
    "Time on hold is counted separately. When you take this work order off hold, it returns to {workOrderStatusLabels}.",
  "mobile.work-orders.HoldSection.PutOnHoldSheet.3":
    "Why is the work stopping?",
  "mobile.work-orders.HoldSection.PutOnHoldSheet.4":
    "An admin can change this list for {siteName}.",
  "mobile.work-orders.HoldSection.PutOnHoldSheet.5": "Note (optional)",
  "mobile.work-orders.HoldSection.PutOnHoldSheet.placeholder":
    "Vendor ETA, permit number, or context",
  "mobile.work-orders.HoldSection.PutOnHoldSheet.label.2": "Try again",
  "mobile.work-orders.HoldSection.PutOnHoldSheet.label.4": "Put on hold",
  "mobile.work-orders.HoldSection.ManualTimeSheet.confirm":
    "Enter a duration between 1 minute and 24 hours.",
  "mobile.work-orders.HoldSection.ManualTimeSheet": "Add time to {codeOf}",
  "mobile.work-orders.HoldSection.ManualTimeSheet.label": "Cancel",
  "mobile.work-orders.HoldSection.ManualTimeSheet.2":
    "Add a stretch of your own time worked. Saved on this phone first, then synced.",
  "mobile.work-orders.HoldSection.ManualTimeSheet.3": "Hours",
  "mobile.work-orders.HoldSection.ManualTimeSheet.4": "Minutes",
  "mobile.work-orders.HoldSection.ManualTimeSheet.label.2": "Add time",
  "mobile.work-orders.HoldSection.PhoneHoldUndoBar.label": "Undo hold",
  "mobile.work-orders.HoldSection.PhoneHoldUndoBar": "Undo",
  "mobile.work-orders.HoldSection.PhoneHoldUndoBar.label.2": "Dismiss",
  "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.confirmPlacement":
    "Couldn’t save as Planned.",
  "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.confirmPlacement.2":
    "Saved {codeOf} as Planned.",
  "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.confirmPlacement.3":
    "Couldn’t queue placement.",
  "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.confirmPlacement.4":
    "Placement saved. Couldn’t queue the move to Scheduled.",
  "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.confirmPlacement.5":
    "Scheduled {codeOf} for {dayLabel} · {name}.",
  "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.moveWithReason":
    "Couldn’t save the move. Nothing changed.",
  "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.moveWithReason.3":
    "Saved {codeOf} for {dayLabel}; it isn’t Scheduled yet.",
  "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.back.label":
    "Work orders",
  "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen": "Planner’s week",
  "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.label":
    "Previous week",
  "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.label.2": "Next week",
  "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.text":
    "Couldn’t load the week’s reports",
  "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.2":
    "Planned / available",
  "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.3": "{formatHours} h",
  "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.5":
    "Not ready · {join}",
  "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.6": "Off shift",
  "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.8":
    "Plan {codeOf} first",
  "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.9":
    "Schedule {codeOf}",
  "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.label.8": "Cancel",
  "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.10": "Day",
  "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.11": "Crew & Shift",
  "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.12": "Lead",
  "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.label.9":
    "Save as Planned",
  "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.label.10":
    "Confirm schedule",
  "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.13":
    "Backlog · {length}",
  "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.label.11": "Close",
  "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.14":
    "Backlog is clear.",
  "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.label.12":
    "Open work order",
  "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.label.13":
    "Plan work order",
  "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.label.14":
    "Choose shift",
  "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.15":
    "{formatHours} h · {workOrderStatusLabels}",
  "mobile.work-orders.ScheduleChangesScreen.ScheduleChangesScreen.back.label":
    "Planner’s week",
  "mobile.work-orders.ScheduleChangesScreen.ScheduleChangesScreen.summary":
    "{siteName} · {siteTimeWords}",
  "mobile.work-orders.ScheduleChangesScreen.ScheduleChangesScreen.week":
    "Week {isoWeekNumber}",
  "mobile.work-orders.ScheduleChangesScreen.ScheduleChangesScreen.text":
    "Couldn’t load schedule changes.",
  "mobile.work-orders.ScheduleChangesScreen.ScheduleChangesScreen.title":
    "Baselines",
  "mobile.work-orders.ScheduleChangesScreen.ScheduleChangesScreen.title.2":
    "Changes since baseline {number}",
  "mobile.work-orders.ScheduleChangesScreen.ScheduleChangesScreen.label":
    "Changes during baseline {number}, {length}",
  "mobile.work-orders.ScheduleChangesScreen.ScheduleChangesScreen.2":
    "Changes during baseline {number} · {length}",
  "mobile.work-orders.ScheduleChangesScreen.Change": "Reason: {reason}",
  "mobile.work-orders.TodayScreen.TodayScreen": "Today",
  "mobile.work-orders.TodayScreen.TodayScreen.2": " at {savedAt}",
  "mobile.work-orders.TodayScreen.TodayScreen.3":
    "Couldn’t refresh. Showing what this phone saved{value}. Starting work and logging time still work.",
  "mobile.work-orders.TodayScreen.TodayScreen.4":
    "Couldn’t refresh. Showing what this phone saved.",
  "mobile.work-orders.TodayScreen.TodayScreen.label": "Try again",
  "mobile.work-orders.TodayScreen.TodayScreen.title.6": "Done today · {length}",
  "mobile.work-orders.TodayScreen.TodayScreen.accessibilityLabel":
    "Loading today’s work",
  "mobile.work-orders.TodayScreen.TodayScreen.5": "Nothing on your list today",
  "mobile.work-orders.TodayScreen.TodayScreen.later": "Later today",
  "mobile.work-orders.TodayScreen.TodayScreen.nothingNeedsYou":
    "Nothing needs you right now",
  "mobile.work-orders.TodayScreen.lastShift":
    "Done · {shift} · {day} · {length}",
  "mobile.work-orders.TodayScreen.fact.myTime": "My time",
  "mobile.work-orders.TodayScreen.fact.myTimeIs": "My time {time}",
  "mobile.work-orders.TodayScreen.fact.steps": {
    one: "{done} of {count} step",
    other: "{done} of {count} steps",
  },
  "mobile.work-orders.TodayScreen.fact.estimate": "Estimate {time}",
  "mobile.work-orders.TodayScreen.TodayCard.unmet":
    "Not ready · {readinessCheckLabels}",
  "mobile.work-orders.TodayScreen.TodayCard.carried": "Scheduled {dayLabel}",
  "mobile.work-orders.TodayScreen.TodayCard.meta": "Complete {siteDayTime}",
  "mobile.work-orders.TodayScreen.TodayCard.meta.2": "Priority {priority}",
  "mobile.work-orders.TodayScreen.TodayCard.timerLine": "Your timer paused",
  "mobile.work-orders.TodayScreen.TodayCard.timerLine.2":
    "My time worked · Timer running",
  "mobile.work-orders.TodayScreen.TodayCard.timerLine.3":
    "My time worked · Timer stopped by hold",
  "mobile.work-orders.TodayScreen.TodayCard.timerLine.4":
    "My time worked · Timer stopped",
  "mobile.work-orders.TodayScreen.TodayCard.timerLine.5": "My time worked",
  "mobile.work-orders.TodayScreen.TodayCard.accessibilityLabel":
    "Asset stopped",
  "mobile.work-orders.TodayScreen.TodayCard": "Unplanned",
  "mobile.work-orders.TodayScreen.TodayCard.label": "Start work",
  "mobile.work-orders.TodayScreen.TodayCard.label.2": "Start my timer",
  "mobile.work-orders.TodayScreen.TodayCard.label.3": "Put on hold",
  "mobile.work-orders.TodayScreen.TodayCard.label.4": "More",
  "mobile.work-orders.TodayScreen.TodayCard.2": "Put on hold…",
  "mobile.work-orders.TodayStart.todayStartChanged":
    "Couldn’t start this work order. Check its current status and readiness.",
  "mobile.work-orders.TodayStart.promptTodayStart.apply":
    "Your previous timer paused. Your timer is running here.",
  "mobile.work-orders.TodayStart.promptTodayStart.apply.2":
    "Your timer is running.",
  "mobile.work-orders.TodayStart.promptTodayStart.switching":
    "Starting this pauses your timer on {codeOf}. That work order stays In progress.",
  "mobile.work-orders.TodayStart.promptTodayStart.saved":
    "Based on what this phone saved at {siteClock}.",
  "mobile.work-orders.TodayStart.promptTodayStart.saved.2":
    "Based on what this phone saved.",
  "mobile.work-orders.TodayStart.promptTodayStart":
    "Your timer runs on one work order at a time",
  "mobile.work-orders.TodayStart.promptTodayStart.text": "Start work",
  "mobile.work-orders.TodayStart.promptTodayStart.text.2": "Start my timer",
  "mobile.work-orders.WeekParts.WeekBandGroup.accessibilityLabel":
    "Loading the week’s reports",
  "mobile.work-orders.WeekParts.WeekBandGroup.hint": "Opens {changes}",
  "mobile.work-orders.WeekParts.WeekOptionsSheet.label": "Close week options",
  "mobile.work-orders.WorkOrdersScreen.WorkOrdersList.label": "Planner’s week",
  "mobile.work-orders.WorkOrdersScreen.WorkOrdersList": "Planner’s week",
  "mobile.work-orders.WorkOrdersScreen.clearSearch": "Clear search",
  "mobile.work-orders.WorkOrdersScreen.WorkOrdersList.label.2": "Asset stopped",
  "mobile.work-orders.WorkOrdersScreen.WorkOrdersList.label.3": "Break-in work",
  "mobile.work-orders.WorkOrdersScreen.WorkOrderPage.submitHold":
    "That hold reason is no longer offered at this site.",
  "mobile.work-orders.WorkOrdersScreen.WorkOrderPage.submitHold.2":
    "Couldn’t put this work order on hold. Try again.",
  "mobile.work-orders.WorkOrdersScreen.WorkOrderPage.submitHold.3":
    "On hold. Your timer stopped.",
  "mobile.work-orders.WorkOrdersScreen.WorkOrderPage.submitHold.4":
    "Work order put on hold.",
  "mobile.work-orders.WorkOrdersScreen.WorkOrderPage.handleResume":
    "Resumed. {workOrderStatusLabels}. Timers stay stopped until each person starts their own.",
  "mobile.work-orders.WorkOrdersScreen.WorkOrderPage.handleResume.2":
    "{code} resumed · back to {workOrderStatusLabels}.",
  "mobile.work-orders.WorkOrdersScreen.WorkOrderPage.handleUndoHold":
    "Hold couldn’t be undone because something changed since. Use Resume work instead.",
  "mobile.work-orders.WorkOrdersScreen.WorkOrderPage.handleUndoHold.2":
    "{code} hold undone. Timers restored.",
  "mobile.work-orders.WorkOrdersScreen.WorkOrderPage.handleTimer":
    "Your timer is running.",
  "mobile.work-orders.WorkOrdersScreen.WorkOrderPage.handleTimer.2":
    "Your timer stopped.",
  "mobile.work-orders.WorkOrdersScreen.WorkOrderPage.handleManualTime":
    "Added {duration} to your time worked.",
  "mobile.work-orders.WorkOrdersScreen.reviewChecks": "Review checks",
  "mobile.work-orders.WorkOrdersScreen.MoveSheet.label":
    "Put on hold. Choose why. Time on hold is counted apart from time worked.",
  "mobile.work-orders.WorkOrdersScreen.MoveSheet": "Put on hold…",
  "mobile.work-orders.WorkOrdersScreen.MoveSheet.2":
    "Choose why. Time on hold is counted apart from time worked.",
  "mobile.work-orders.WorkOrdersScreen.PhoneWorkOrderDowntime.title":
    "Asset downtime",
  "mobile.work-orders.WorkOrdersScreen.PhoneAssetDowntime.title":
    "Choose the work order for this downtime",
  "mobile.work-orders.close-out-model.joinWords": "{join} and {at}",
  "mobile.work-orders.copy.workOrderCopy.workOrders": "Work orders",
  "mobile.work-orders.copy.workOrderCopy.back": "Work orders",
  "mobile.work-orders.copy.workOrderCopy.resumeWork": "Resume work",
  "mobile.work-orders.copy.workOrderCopy.startWork": "Start work",
  "mobile.work-orders.copy.workOrderCopy.startWorkNote":
    "Moves {code} to In progress and starts your timer. Each person logs their own time.",
  "mobile.work-orders.copy.workOrderCopy.search": "Find a work order",
  "mobile.work-orders.copy.workOrderCopy.open": "Open {n}",
  "mobile.work-orders.copy.workOrderCopy.closedAndCancelled":
    "Closed and cancelled {n}",
  "mobile.work-orders.copy.workOrderCopy.views": "Work order views",
  "mobile.work-orders.copy.workOrderCopy.codeOnUpload":
    "Code given when it uploads",
  "mobile.work-orders.copy.workOrderCopy.noCodeYet": "No code yet",
  "mobile.work-orders.copy.workOrderCopy.noOpenTitle": "All caught up",
  "mobile.work-orders.copy.workOrderCopy.noOpenBodyToPlan":
    "No open work orders at {site}. New work shows up here as To plan.",
  "mobile.work-orders.copy.workOrderCopy.noClosedTitle":
    "Nothing closed or cancelled yet",
  "mobile.work-orders.copy.workOrderCopy.noClosedBody":
    "Closed and cancelled work orders are kept here for good.",
  "mobile.work-orders.copy.workOrderCopy.noMatches":
    "No work orders match “{query}”.",
  "mobile.work-orders.copy.workOrderCopy.noReadTitle": "No work orders to show",
  "mobile.work-orders.copy.workOrderCopy.noReadBody":
    "Your role at {site} doesn’t include work orders.",
  "mobile.work-orders.copy.workOrderCopy.newWorkOrder": "New work order",
  "mobile.work-orders.copy.workOrderCopy.followUpTitle":
    "New follow-up work order",
  "mobile.work-orders.copy.workOrderCopy.raiseFollowUp":
    "Raise follow-up work order",
  "mobile.work-orders.copy.workOrderCopy.followUps": "Follow-up work orders",
  "mobile.work-orders.copy.workOrderCopy.noFollowUps": "None yet",
  "mobile.work-orders.copy.workOrderCopy.followUpOf":
    "Follow-up of {code} {title}",
  "mobile.work-orders.copy.workOrderCopy.followUpAsset":
    "Same asset as {code}. You can change it.",
  "mobile.work-orders.copy.workOrderCopy.followUpLinksToPlan":
    "Linked both ways. The new work order lands in the planner’s queue as To plan.",
  "mobile.work-orders.copy.workOrderCopy.status": "Status",
  "mobile.work-orders.copy.workOrderCopy.since": "since {when}",
  "mobile.work-orders.copy.workOrderCopy.locked": "locked",
  "mobile.work-orders.copy.workOrderCopy.history": "Status history",
  "mobile.work-orders.record-page.nextStep": "Next step",
  "mobile.work-orders.record-page.startBlocked":
    "Permit or lockout must be met before work can start",
  "mobile.work-orders.record-page.notReadyOne":
    "Not ready: {check}. You can still start.",
  "mobile.work-orders.record-page.notReadyMany":
    "Not ready: {n} checks. You can still start.",
  "mobile.work-orders.record-page.readyToStart": "Ready to start.",
  "mobile.work-orders.record-page.step": "Step {number} of {total}: {text}",
  "mobile.work-orders.record-page.completeWhenDone":
    "Complete the work order when the job is done.",
  "mobile.work-orders.record-page.checkCloseOut":
    "Check the close-out, then close it.",
  "mobile.work-orders.record-page.startTimer": "Start timer",
  "mobile.work-orders.copy.workOrderCopy.plan": "Plan",
  "mobile.work-orders.copy.workOrderCopy.asset": "Asset",
  "mobile.work-orders.copy.workOrderCopy.location": "Location",
  "mobile.work-orders.copy.workOrderCopy.estimatedDuration":
    "Estimated duration",
  "mobile.work-orders.copy.workOrderCopy.problem": "Problem",
  "mobile.work-orders.copy.workOrderCopy.changeStatus": "Change status",
  "mobile.work-orders.copy.workOrderCopy.reopenAction": "Reopen…",
  "mobile.work-orders.copy.workOrderCopy.edit": "Edit",
  "mobile.work-orders.copy.workOrderCopy.activity": "Activity",
  "mobile.work-orders.copy.workOrderCopy.madeOffline": "Made offline",
  "mobile.work-orders.copy.workOrderCopy.cancelledBy": "{when} by {who}",
  "mobile.work-orders.copy.workOrderCopy.cancelledNote":
    "Locked and kept. It doesn’t count as open work.",
  "mobile.work-orders.copy.workOrderCopy.cancelledForGood":
    "A cancelled work order is locked and kept with its history. It can’t be reopened. To do the work later, raise a new work order.",
  "mobile.work-orders.copy.workOrderCopy.noSignal":
    "No signal. Saved on this phone. It uploads when you’re back online.",
  "mobile.work-orders.copy.workOrderCopy.refusedTitle":
    "Your change wasn’t applied",
  "mobile.work-orders.copy.workOrderCopy.refusedMove":
    "You moved {code} to {workOrderStatusLabels} on this phone at {time}. {why} Nothing else changed.",
  "mobile.work-orders.copy.workOrderCopy.refusedPriority":
    "You changed {code} to Priority {to} on this phone at {time}. {why} Nothing else changed.",
  "mobile.work-orders.copy.workOrderCopy.refusedReadiness":
    "You changed the readiness checks on {code} on this phone at {time}. {why} Nothing else changed.",
  "mobile.work-orders.copy.workOrderCopy.refusedReadiness.2": "met",
  "mobile.work-orders.copy.workOrderCopy.refusedReadiness.3": "not met",
  "mobile.work-orders.copy.workOrderCopy.refusedReadiness.4":
    "You marked {check} {value} on {code} on this phone at {time}. {why} Nothing else changed.",
  "mobile.work-orders.copy.workOrderCopy.refusedEdit":
    "You changed {code} on this phone at {time}. {why} Nothing else changed.",
  "mobile.work-orders.copy.workOrderCopy.discard": "Discard",
  "mobile.work-orders.copy.workOrderCopy.why.cancelled":
    "It had already been cancelled, and it’s locked.",
  "mobile.work-orders.copy.workOrderCopy.why.closed":
    "It had already been closed, and it’s locked.",
  "mobile.work-orders.copy.workOrderCopy.why.locked":
    "It was already locked when it reached Hum.",
  "mobile.work-orders.copy.workOrderCopy.why.moved":
    "Someone had already moved it, so the move no longer fits.",
  "mobile.work-orders.copy.workOrderCopy.why.role":
    "Your role doesn’t allow that change.",
  "mobile.work-orders.copy.workOrderCopy.why.invalid":
    "Hum couldn’t take one of the values.",
  "mobile.work-orders.copy.workOrderCopy.why.gone":
    "It isn’t at this site any more.",
  "mobile.work-orders.copy.workOrderCopy.why.followUpMissing":
    "The original work order isn’t available at this site.",
  "mobile.work-orders.copy.workOrderCopy.why.stepLinked":
    "This checklist step already has a work order.",
  "mobile.work-orders.copy.workOrderCopy.why.stepDecided":
    "Someone already gave the reason this step needs no action.",
  "mobile.work-orders.copy.workOrderCopy.why.stepLinkedFirst":
    "Another work order answered this step first.",
  "mobile.work-orders.copy.workOrderCopy.why.stepDecidedFirst":
    "This step was marked as needing no action first.",
  "mobile.work-orders.copy.workOrderCopy.why.media":
    "Hum hadn’t verified every photo and recording on it yet.",
  "mobile.work-orders.copy.workOrderCopy.why.priority":
    "Someone had already changed its priority.",
  "mobile.work-orders.copy.workOrderCopy.why.permit":
    "Permit or lockout wasn’t met when it reached Hum. A person must meet it before work starts.",
  "mobile.work-orders.copy.workOrderCopy.why.approval":
    "It was waiting for approval when it reached Hum. Someone must approve it before work starts.",
  "mobile.work-orders.copy.workOrderCopy.why.approvalRejected":
    "This work order was rejected. A planner has to submit it again before work can start.",
  "mobile.work-orders.copy.workOrderCopy.why.readiness":
    "The readiness checks had already changed, so the change no longer fits.",
  "mobile.work-orders.copy.workOrderCopy.why.readinessNotAssigned":
    "It’s assigned to other people. Its lead, others, crew, a team lead, planner or supervisor mark Permit or lockout.",
  "mobile.work-orders.copy.workOrderCopy.why.shiftOff":
    "That shift doesn’t work on the day picked.",
  "mobile.work-orders.copy.workOrderCopy.why.scheduleIncomplete":
    "A day needs a shift, and a start time needs a day.",
  "mobile.work-orders.copy.workOrderCopy.why.needsSchedule":
    "It needed a day and shift to be Scheduled.",
  "mobile.work-orders.copy.workOrderCopy.why.person":
    "Someone picked can’t be given work at this site any more.",
  "mobile.work-orders.copy.workOrderCopy.why.crew":
    "That crew is archived or isn’t at this site.",
  "mobile.work-orders.copy.workOrderCopy.why.shift":
    "That shift is archived or isn’t at this site.",
  "mobile.work-orders.copy.workOrderCopy.why.leadTwice":
    "The lead was also picked as another technician.",
  "mobile.work-orders.copy.workOrderCopy.why.notAssigned":
    "It’s assigned to other people. Its lead, others, crew or a supervisor start and complete it.",
  "mobile.work-orders.copy.workOrderCopy.why.stepRemoved":
    "That step was taken off the checklist.",
  "mobile.work-orders.copy.workOrderCopy.why.signedOff":
    "The checklist was already signed off.",
  "mobile.work-orders.copy.workOrderCopy.why.closeOut":
    "Hum didn’t have its confirmed close-out yet.",
  "mobile.work-orders.copy.workOrderCopy.readiness": "Readiness",
  "mobile.work-orders.copy.workOrderCopy.ready": "Ready",
  "mobile.work-orders.copy.workOrderCopy.notReady": "Not ready",
  "mobile.work-orders.copy.workOrderCopy.readinessNone":
    "No readiness checks apply.",
  "mobile.work-orders.copy.workOrderCopy.met": "Met",
  "mobile.work-orders.copy.workOrderCopy.notMet": "Not met",
  "mobile.work-orders.copy.workOrderCopy.metBy":
    "Met by {name}, {role} · {time}",
  "mobile.work-orders.copy.workOrderCopy.setBackBy":
    "Set back to not met by {name}, {role} · {time}",
  "mobile.work-orders.copy.workOrderCopy.addedBy":
    "Added by {name}, {role} · {time}",
  "mobile.work-orders.copy.workOrderCopy.markMet": "Mark met",
  "mobile.work-orders.copy.workOrderCopy.setBack": "Set back to not met",
  "mobile.work-orders.copy.workOrderCopy.chooseChecks": "Choose checks",
  "mobile.work-orders.copy.workOrderCopy.chooseTitle":
    "Readiness checks for {code}",
  "mobile.work-orders.copy.workOrderCopy.chooseIntro":
    "Tick the checks this work order needs before it starts. Nothing applies until you tick it.",
  "mobile.work-orders.copy.workOrderCopy.saveChecks": "Save checks",
  "mobile.work-orders.copy.workOrderCopy.checksSaved":
    "Readiness checks saved on {code}.",
  "mobile.work-orders.copy.workOrderCopy.setBackTitle":
    "Set {check} back to not met?",
  "mobile.work-orders.copy.workOrderCopy.setBackIntro":
    "{code} shows Not ready until someone marks it met again.",
  "mobile.work-orders.copy.workOrderCopy.note": "Note (optional)",
  "mobile.work-orders.copy.workOrderCopy.noteHelp":
    "Say why, so the next person knows.",
  "mobile.work-orders.copy.workOrderCopy.noteLong":
    "Use 500 characters or fewer.",
  "mobile.work-orders.copy.workOrderCopy.markedMet": "{check} marked met.",
  "mobile.work-orders.copy.workOrderCopy.setBackDone":
    "{check} set back to not met.",
  "mobile.work-orders.copy.workOrderCopy.startTitle":
    "Start {code} while not ready?",
  "mobile.work-orders.copy.workOrderCopy.startWarn":
    "These checks aren’t met: {checks}. You can still start it.",
  "mobile.work-orders.copy.workOrderCopy.startAnyway": "Start anyway",
  "mobile.work-orders.copy.workOrderCopy.dontStart": "Don’t start",
  "mobile.work-orders.copy.workOrderCopy.startHeldTitle":
    "{code} can’t start yet",
  "mobile.work-orders.copy.workOrderCopy.startHeld": " Also not met: {others}.",
  "mobile.work-orders.copy.workOrderCopy.startHeld.2":
    "Permit or lockout isn’t met. A person must meet it before work starts.{value}",
  "mobile.work-orders.copy.workOrderCopy.ok": "OK",
  "mobile.work-orders.copy.workOrderCopy.moveTitle": "Change status",
  "mobile.work-orders.copy.workOrderCopy.moveHeader":
    "Move {code} from {workOrderStatusLabels} to",
  "mobile.work-orders.copy.workOrderCopy.moveMeta":
    "{code} · {workOrderStatusLabels} since {since}",
  "mobile.work-orders.copy.workOrderCopy.forward.planned":
    "The work is planned. Next it is scheduled.",
  "mobile.work-orders.copy.workOrderCopy.forward.scheduled":
    "It’s scheduled. Next someone starts it.",
  "mobile.work-orders.copy.workOrderCopy.forward.in_progress":
    "Work starts now.",
  "mobile.work-orders.copy.workOrderCopy.forward.complete":
    "The work is done. A supervisor, manager or admin closes it next.",
  "mobile.work-orders.copy.workOrderCopy.forward.closed":
    "Locks the work order. A supervisor, manager or admin can reopen it with a reason.",
  "mobile.work-orders.copy.workOrderCopy.backTo":
    "Back to {workOrderStatusLabels}…",
  "mobile.work-orders.copy.workOrderCopy.requiresReason": "Asks for a reason",
  "mobile.work-orders.copy.workOrderCopy.cancelAction": "Cancel work order…",
  "mobile.work-orders.copy.workOrderCopy.cancelEffect":
    "Cancelled and locked, kept with its history.",
  "mobile.work-orders.copy.workOrderCopy.sheetFooter":
    "Each move keeps its own date in the status history.",
  "mobile.work-orders.copy.workOrderCopy.cancel": "Cancel",
  "mobile.work-orders.copy.workOrderCopy.moved":
    "{code} moved to {workOrderStatusLabels}.",
  "mobile.work-orders.copy.workOrderCopy.backTitle":
    "Move {code} back to {workOrderStatusLabels}?",
  "mobile.work-orders.copy.workOrderCopy.backIntro":
    "The reason stays in Activity.",
  "mobile.work-orders.copy.workOrderCopy.backOffDay":
    "This takes it off {dayShift}. The reason stays in Activity.",
  "mobile.work-orders.copy.workOrderCopy.reason": "Reason",
  "mobile.work-orders.copy.workOrderCopy.reasonPlaceholder":
    "Why is it moving back?",
  "mobile.work-orders.copy.workOrderCopy.moveBack": "Move back",
  "mobile.work-orders.copy.workOrderCopy.cancelTitle": "Cancel {code}?",
  "mobile.work-orders.copy.workOrderCopy.cancelIntro":
    "It becomes Cancelled and locked. It stays in Hum with its history and no longer counts as open work. Nothing is deleted.",
  "mobile.work-orders.copy.workOrderCopy.cancelReason":
    "Why is this work order cancelled?",
  "mobile.work-orders.copy.workOrderCopy.cancelReasonBlank":
    "Give a reason. People who open {code} later will see it.",
  "mobile.work-orders.copy.workOrderCopy.keepWorkOrder": "Keep work order",
  "mobile.work-orders.copy.workOrderCopy.cancelWorkOrder": "Cancel work order",
  "mobile.work-orders.copy.workOrderCopy.cancelled": "{code} cancelled.",
  "mobile.work-orders.copy.workOrderCopy.closeTitle": "Close {code}?",
  "mobile.work-orders.copy.workOrderCopy.closeBody":
    "Closing locks the work order. If something comes up later, a supervisor, manager or admin can reopen it with a reason.",
  "mobile.work-orders.copy.workOrderCopy.closeWorkOrder": "Close work order",
  "mobile.work-orders.copy.workOrderCopy.closed": "{code} closed.",
  "mobile.work-orders.copy.workOrderCopy.reopenTitle": "Reopen {code}?",
  "mobile.work-orders.copy.workOrderCopy.reopenIntro":
    "Closed work orders are locked. Reopening unlocks it and moves it back to In progress. The reason stays in its history for good.",
  "mobile.work-orders.copy.workOrderCopy.keepClosed": "Keep closed",
  "mobile.work-orders.copy.workOrderCopy.reopenWorkOrder": "Reopen work order",
  "mobile.work-orders.copy.workOrderCopy.reopened":
    "{code} reopened. It’s In progress.",
  "mobile.work-orders.copy.workOrderCopy.reasonBlank":
    "Give a reason. It stays in Activity.",
  "mobile.work-orders.copy.workOrderCopy.reasonLong":
    "Use 500 characters or fewer.",
  "mobile.work-orders.copy.workOrderCopy.newTitle": "New work order",
  "mobile.work-orders.copy.workOrderCopy.editTitle": "Edit {code}",
  "mobile.work-orders.copy.workOrderCopy.create": "Create",
  "mobile.work-orders.copy.workOrderCopy.save": "Save",
  "mobile.work-orders.copy.workOrderCopy.close": "Close",
  "mobile.work-orders.copy.workOrderCopy.workIsOn": "Work is on",
  "mobile.work-orders.copy.workOrderCopy.anAsset": "An asset",
  "mobile.work-orders.copy.workOrderCopy.aLocation": "A location",
  "mobile.work-orders.copy.workOrderCopy.locationNote":
    "Work on a location with no asset is treated as Crit C when Hum sets priority.",
  "mobile.work-orders.copy.workOrderCopy.chooseAsset": "Choose an asset",
  "mobile.work-orders.copy.workOrderCopy.chooseLocation": "Choose a location",
  "mobile.work-orders.copy.workOrderCopy.pickAsset":
    "Choose the asset the work is on.",
  "mobile.work-orders.copy.workOrderCopy.pickLocation":
    "Choose the location the work is on.",
  "mobile.work-orders.copy.workOrderCopy.workType": "Work type",
  "mobile.work-orders.copy.workOrderCopy.subType": "Sub-type",
  "mobile.work-orders.copy.workOrderCopy.noSubType": "None",
  "mobile.work-orders.copy.workOrderCopy.title": "Title",
  "mobile.work-orders.copy.workOrderCopy.hoursLabel":
    "Estimated duration (hours)",
  "mobile.work-orders.copy.workOrderCopy.hoursHelp": "For example 2.5",
  "mobile.work-orders.copy.workOrderCopy.problemOptional": "Problem (optional)",
  "mobile.work-orders.copy.workOrderCopy.urgency": "Urgency",
  "mobile.work-orders.copy.workOrderCopy.pickUrgency":
    "Choose how urgent it is.",
  "mobile.work-orders.copy.workOrderCopy.priority": "Priority {n}",
  "mobile.work-orders.copy.workOrderCopy.priorityLevel": "Priority",
  "mobile.work-orders.copy.workOrderCopy.finishWithin":
    "Finish within {target}",
  "mobile.work-orders.copy.workOrderCopy.finishBy": "Finish by {when}",
  "mobile.work-orders.copy.workOrderCopy.priorityChanged":
    "Priority changed from {from} to {to}",
  "mobile.work-orders.copy.workOrderCopy.usePriority": "Use Priority {n}",
  "mobile.work-orders.copy.workOrderCopy.overrideNote":
    "The reason goes in Activity with the priority Hum gave.",
  "mobile.work-orders.copy.workOrderCopy.humGave": "Hum gave Priority {n}",
  "mobile.work-orders.copy.workOrderCopy.changePriorityAction":
    "Change priority…",
  "mobile.work-orders.copy.workOrderCopy.changePriorityTitle":
    "Change priority of {code}?",
  "mobile.work-orders.copy.workOrderCopy.changePriority": "Change priority",
  "mobile.work-orders.copy.workOrderCopy.keepPriority": "Keep Priority {n}",
  "mobile.work-orders.copy.workOrderCopy.finishByLine":
    "Finish by {when} · {target} from when it was created.",
  "mobile.work-orders.copy.workOrderCopy.alreadyPast": "That’s already past.",
  "mobile.work-orders.copy.workOrderCopy.priorityToast":
    "{code} is Priority {n}.",
  "mobile.work-orders.copy.workOrderCopy.formFooterToPlan":
    "Starts as To plan, open in the planner’s queue. Saved on this phone first, then synced.",
  "mobile.work-orders.copy.workOrderCopy.editFooter":
    "Saved on this phone first, then synced. Changes go in Activity.",
  "mobile.work-orders.copy.workOrderCopy.createdToast":
    "Work order saved. It gets its code when it uploads.",
  "mobile.work-orders.copy.workOrderCopy.savedToast": "{code} saved.",
  "mobile.work-orders.copy.workOrderCopy.problems.title_blank":
    "Give the work order a title so people can find it.",
  "mobile.work-orders.copy.workOrderCopy.problems.title_too_long":
    "Use 200 characters or fewer.",
  "mobile.work-orders.copy.workOrderCopy.problems.description_too_long":
    "Use 4,000 characters or fewer.",
  "mobile.work-orders.copy.workOrderCopy.problems.estimated_hours_not_hours":
    "Give the hours as a number above 0, like 2.5.",
  "mobile.work-orders.copy.workOrderCopy.problems.reason_blank":
    "Give a reason. It stays in Activity.",
  "mobile.work-orders.copy.workOrderCopy.problems.reason_too_long":
    "Use 500 characters or fewer.",
  "mobile.work-orders.copy.workOrderCopy.dayAndShift": "Day and shift",
  "mobile.work-orders.copy.workOrderCopy.notScheduled": "Not scheduled yet",
  "mobile.work-orders.copy.workOrderCopy.daySpokenUnset":
    "Day and shift, {value}.",
  "mobile.work-orders.copy.workOrderCopy.lead": "Lead",
  "mobile.work-orders.copy.workOrderCopy.noLead": "No lead yet",
  "mobile.work-orders.copy.workOrderCopy.with": "With",
  "mobile.work-orders.copy.workOrderCopy.nobodyElse": "Nobody else yet",
  "mobile.work-orders.copy.workOrderCopy.ownTime":
    "Each person logs their own time",
  "mobile.work-orders.copy.workOrderCopy.plannerOnly":
    "Only the planner changes it.",
  "mobile.work-orders.copy.workOrderCopy.planAction": "Assign and schedule…",
  "mobile.work-orders.copy.workOrderCopy.planTitle":
    "Assign and schedule {code}",
  "mobile.work-orders.copy.workOrderCopy.savePlan": "Save plan",
  "mobile.work-orders.copy.workOrderCopy.keepPlan": "Keep as it was",
  "mobile.work-orders.copy.workOrderCopy.planFooter":
    "Saved on this phone first, then synced. Changes go in Activity.",
  "mobile.work-orders.copy.workOrderCopy.planToast": "{code} plan saved.",
  "mobile.work-orders.copy.workOrderCopy.scheduleTitle": "Schedule {code}",
  "mobile.work-orders.copy.workOrderCopy.scheduleAct": "Schedule",
  "mobile.work-orders.copy.workOrderCopy.scheduleIntro":
    "Scheduled work needs a day and a shift. Pick both.",
  "mobile.work-orders.copy.workOrderCopy.pickDayFirst":
    "Pick a day and shift for {code}, then move it back to Scheduled.",
  "mobile.work-orders.copy.workOrderCopy.pickLead": "Choose the lead",
  "mobile.work-orders.copy.workOrderCopy.leadHelp":
    "The technician accountable for this work order.",
  "mobile.work-orders.copy.workOrderCopy.otherTechnicians": "Other technicians",
  "mobile.work-orders.copy.workOrderCopy.crew": "Crew",
  "mobile.work-orders.copy.workOrderCopy.noCrew": "No crew",
  "mobile.work-orders.copy.workOrderCopy.day": "Day",
  "mobile.work-orders.copy.workOrderCopy.noDay": "Not scheduled",
  "mobile.work-orders.copy.workOrderCopy.typedDay":
    "Or type a day (YYYY-MM-DD)",
  "mobile.work-orders.copy.workOrderCopy.shift": "Shift",
  "mobile.work-orders.copy.workOrderCopy.pickShift": "Choose a shift",
  "mobile.work-orders.copy.workOrderCopy.offShift": "Off shift",
  "mobile.work-orders.copy.workOrderCopy.startTime": "Start time (optional)",
  "mobile.work-orders.copy.workOrderCopy.startTimeHelp":
    "HH:MM, for example 07:30. Leave it empty if the shift is enough.",
  "mobile.work-orders.copy.workOrderCopy.shiftOffDay":
    "{shift} is off on {day}.",
  "mobile.work-orders.copy.workOrderCopy.shiftOffDay.2":
    "{shift} is off on {day}. It works {runs}.",
  "mobile.work-orders.copy.workOrderCopy.shiftArchived":
    "This shift was archived. Pick another.",
  "mobile.work-orders.copy.workOrderCopy.crewArchived":
    "This crew was archived. Pick another.",
  "mobile.work-orders.copy.workOrderCopy.noLongerHere":
    "No longer at this site",
  "mobile.work-orders.copy.workOrderCopy.guestBadge": "Guest",
  "mobile.work-orders.copy.workOrderCopy.contractors": "Contractors",
  "mobile.work-orders.copy.workOrderCopy.inviteGuest":
    "Invite a contractor as a guest",
  "mobile.work-orders.copy.workOrderCopy.inviteGuestHelp":
    "They see only the work orders assigned to them, until the end date you choose.",
  "mobile.work-orders.copy.workOrderCopy.guestName": "Name",
  "mobile.work-orders.copy.workOrderCopy.guestEmail": "Email",
  "mobile.work-orders.copy.workOrderCopy.guestEndsOnHelp":
    "Or when their last assigned work order is closed, whichever comes first.",
  "mobile.work-orders.copy.workOrderCopy.sendGuestInvite": "Invite guest",
  "mobile.work-orders.copy.workOrderCopy.copyGuestInvite": "Copy invite link",
  "mobile.work-orders.copy.workOrderCopy.guestEmailing":
    "Hum is emailing the invite to {email}.",
  "mobile.work-orders.copy.workOrderCopy.guestInviteShared":
    "Invite link shared",
  "mobile.work-orders.copy.workOrderCopy.guestInvited":
    "{name} is invited and ticked. Share the link so they can set a password.",
  "mobile.work-orders.copy.workOrderCopy.guestInvitedMailOn":
    "{name} is invited and ticked.",
  "mobile.work-orders.copy.workOrderCopy.guestAlready":
    "{name} is already a guest here and is now ticked.",
  "mobile.work-orders.copy.workOrderCopy.guestEmailTaken":
    "Someone in Hum already has this email. An Admin can find them in People & roles.",
  "mobile.work-orders.copy.workOrderCopy.guestNameBlank": "Type their name.",
  "mobile.work-orders.copy.workOrderCopy.guestEmailBad":
    "Type an email like name@company.com.",
  "mobile.work-orders.copy.workOrderCopy.guestDateBlank": "Type an end date.",
  "mobile.work-orders.copy.workOrderCopy.guestDateBad":
    "Type the date as YYYY-MM-DD.",
  "mobile.work-orders.copy.workOrderCopy.guestDatePassed":
    "Choose today or a later day.",
  "mobile.work-orders.copy.workOrderCopy.guestInviteOffline":
    "Inviting a guest needs a connection. Nothing was sent.",
  "mobile.work-orders.copy.workOrderCopy.guestInviteRefused":
    "Hum didn’t take the invite. Try again.",
  "mobile.work-orders.copy.workOrderCopy.guestShareTitle": "Hum guest invite",
  "mobile.work-orders.copy.workOrderCopy.withNoLongerHere":
    "{name} (No longer at this site)",
  "mobile.work-orders.copy.workOrderCopy.noShiftThatDay":
    "No shift works on {day}.",
  "mobile.work-orders.copy.workOrderCopy.noShiftsYet":
    "This site has no shifts yet. An admin sets them up on the web.",
  "mobile.work-orders.copy.workOrderCopy.planProblems.not_day":
    "Give the day as YYYY-MM-DD, for example 2026-12-03.",
  "mobile.work-orders.copy.workOrderCopy.planProblems.not_time":
    "Give the start time as HH:MM, for example 07:30.",
  "mobile.work-orders.copy.workOrderCopy.planProblems.schedule_incomplete":
    "Pick a shift for the day, or clear the day.",
  "mobile.work-orders.copy.workOrderCopy.planProblems.needs_schedule":
    "Scheduled work needs a day and a shift. Pick both.",
  "mobile.work-orders.copy.workOrderCopy.planProblems.lead_twice":
    "The lead is already on the work order. Pick someone else.",
  "mobile.work-orders.copy.workOrderCopy.planProblems.duplicate_person":
    "Pick each technician once.",
  "mobile.work-orders.copy.workOrderCopy.leadMeta": "Lead {name}",
  "mobile.work-orders.copy.workOrderCopy.openWork": "Open work",
  "mobile.work-orders.copy.workOrderCopy.workHistory": "Work history",
  "mobile.work-orders.copy.workOrderCopy.includesChildren": "asset",
  "mobile.work-orders.copy.workOrderCopy.includesChildren.2": "assets",
  "mobile.work-orders.copy.workOrderCopy.includesChildren.3":
    "Includes its {n} child {value}",
  "mobile.work-orders.copy.workOrderCopy.noOpenWork":
    "No open work on this asset.",
  "mobile.work-orders.copy.workOrderCopy.noWorkHistory":
    "No closed or cancelled work yet.",
  "mobile.work-orders.copy.workOrderCopy.noAssetWork":
    "No work on this asset yet",
  "mobile.work-orders.copy.workOrderCopy.photosAndRecordings":
    "Photos and recordings",
  "mobile.work-orders.copy.workOrderCopy.photo": "Photo",
  "mobile.work-orders.copy.workOrderCopy.voiceNote": "Voice note",
  "mobile.work-orders.copy.workOrderCopy.stopRecording": "Stop recording",
  "mobile.work-orders.copy.workOrderCopy.recordingNow": "Recording",
  "mobile.work-orders.copy.workOrderCopy.stoppedAfter": "second",
  "mobile.work-orders.copy.workOrderCopy.stoppedAfter.2": "seconds",
  "mobile.work-orders.copy.workOrderCopy.stoppedAfter.3":
    "Stopped, {seconds} {value}",
  "mobile.work-orders.copy.workOrderCopy.voiceNoteRow": "Voice note, {length}",
  "mobile.work-orders.copy.workOrderCopy.restrictedRecording":
    "Recording {length}",
  "mobile.work-orders.copy.workOrderCopy.recordingPermission":
    "Only the speaker and the site’s Supervisors, Managers and Admins can play this recording.",
  "mobile.work-orders.copy.workOrderCopy.playVoiceNote":
    "Play voice note, {length}",
  "mobile.work-orders.copy.workOrderCopy.pauseVoiceNote": "Pause voice note",
  "mobile.work-orders.copy.workOrderCopy.playbackPosition":
    "{position} / {length}",
  "mobile.work-orders.copy.workOrderCopy.uploadingVerified": "file",
  "mobile.work-orders.copy.workOrderCopy.uploadingVerified.2": "files",
  "mobile.work-orders.copy.workOrderCopy.uploadingVerified.3":
    "Uploading · {verified} of {total} {value} verified",
  "mobile.work-orders.copy.workOrderCopy.closeWaits":
    "Close work order waits until every photo and recording is uploaded and verified, or marked missing.",
  "mobile.work-orders.copy.workOrderCopy.tooLarge":
    "This {what} is {size}. {site} takes files up to {max}.",
  "mobile.work-orders.copy.workOrderCopy.notSaved":
    "The {what} didn’t save. Try again.",
  "mobile.work-orders.copy.workOrderCopy.aPhoto": "photo",
  "mobile.work-orders.copy.workOrderCopy.aVoiceNote": "voice note",
  "mobile.work-orders.copy.workOrderCopy.takePhoto": "Take photo",
  "mobile.work-orders.copy.workOrderCopy.cameraDenied":
    "Hum can’t use the camera. Allow it in Settings to add a photo.",
  "mobile.work-orders.copy.workOrderCopy.microphoneDenied":
    "Hum can’t use the microphone. Allow it in Settings to record a voice note.",
  "mobile.work-orders.copy.workOrderCopy.allowCamera": "Allow camera",
  "mobile.work-orders.copy.workOrderCopy.openSettings": "Open Settings",
  "mobile.work-orders.copy.workOrderCopy.fileNotWhole":
    "The file didn’t arrive whole at Hum.",
  "mobile.work-orders.copy.workOrderCopy.fileMissing":
    "The file is no longer on this phone.",
  "mobile.work-orders.copy.workOrderCopy.fileChanged":
    "The file changed on this phone after it was saved.",
  "mobile.work-orders.copy.workOrderCopy.fileLimit":
    "{site} takes files up to {max}.",
  "mobile.work-orders.copy.workOrderCopy.fileRole":
    "Your role doesn’t allow adding it.",
  "mobile.work-orders.copy.workOrderCopy.fileLocked":
    "The work order was already locked.",
  "mobile.work-orders.copy.workOrderCopy.fileRefused":
    "Hum couldn’t take this file.",
  "mobile.work-orders.copy.workOrderCopy.missing": "Missing",
  "mobile.work-orders.copy.workOrderCopy.markedBy":
    "Marked missing by {name}, {role} · {time}",
  "mobile.work-orders.copy.closeOutCopy.title": "Close out",
  "mobile.work-orders.copy.closeOutCopy.cancel": "Cancel",
  "mobile.work-orders.copy.closeOutCopy.back": "Back",
  "mobile.work-orders.copy.closeOutCopy.done": "Done",
  "mobile.work-orders.copy.closeOutCopy.metaLine": "Priority {priority}",
  "mobile.work-orders.copy.closeOutCopy.noConnection": "No connection.",
  "mobile.work-orders.copy.closeOutCopy.noLists":
    " This phone hasn’t saved {site}’s lists yet, so type each one. Hum keeps it as Other, in your words.",
  "mobile.work-orders.copy.closeOutCopy.gettingLists":
    "Getting {site}’s lists. Photo and voice note already work.",
  "mobile.work-orders.copy.closeOutCopy.whatHappened": "What happened",
  "mobile.work-orders.copy.closeOutCopy.requiredCount":
    "{filled} of {of} required",
  "mobile.work-orders.copy.closeOutCopy.required": "Required",
  "mobile.work-orders.copy.closeOutCopy.optional": "Optional",
  "mobile.work-orders.copy.closeOutCopy.noteOptional": "Note (optional)",
  "mobile.work-orders.copy.closeOutCopy.reasonOptional": "Reason (optional)",
  "mobile.work-orders.copy.closeOutCopy.other": "Other",
  "mobile.work-orders.copy.closeOutCopy.keptAsOther": "kept as Other",
  "mobile.work-orders.copy.closeOutCopy.chooseFromList":
    "Choose from the site list",
  "mobile.work-orders.copy.closeOutCopy.typePlaceholder.problem":
    "Type what you found",
  "mobile.work-orders.copy.closeOutCopy.typePlaceholder.cause":
    "Type the cause",
  "mobile.work-orders.copy.closeOutCopy.typePlaceholder.remedy":
    "Type what you did",
  "mobile.work-orders.copy.closeOutCopy.fieldName.problem": "Problem",
  "mobile.work-orders.copy.closeOutCopy.fieldName.cause": "Cause",
  "mobile.work-orders.copy.closeOutCopy.fieldName.remedy": "Remedy",
  "mobile.work-orders.copy.closeOutCopy.fieldName.time": "Time",
  "mobile.work-orders.copy.closeOutCopy.fieldName.parts": "Parts used",
  "mobile.work-orders.copy.closeOutCopy.fieldName.checklist": "Checklist",
  "mobile.failedComponent.choose": "Choose a component",
  "mobile.failedComponent.intro":
    "Components inside {asset}, then {site}’s own list. Pick one only if you know which failed.",
  "mobile.failedComponent.introList":
    "{site}’s own list. Pick one only if you know which failed.",
  "mobile.work-orders.copy.closeOutCopy.listIntro":
    "{site}’s list for {types} work. An admin edits it in work settings.",
  "mobile.work-orders.copy.closeOutCopy.otherPlaceholder":
    "Say it in your own words",
  "mobile.work-orders.copy.closeOutCopy.partsUsed": "Parts used",
  "mobile.work-orders.copy.closeOutCopy.partCount": "1 part",
  "mobile.work-orders.copy.closeOutCopy.partCount.2": "{n} parts",
  "mobile.work-orders.copy.closeOutCopy.addPart": "Add a part",
  "mobile.work-orders.copy.closeOutCopy.partNamePlaceholder":
    "Type the part name",
  "mobile.work-orders.copy.closeOutCopy.addThisPart": "Add",
  "mobile.work-orders.copy.closeOutCopy.noPartsUsed": "No parts used",
  "mobile.work-orders.copy.closeOutCopy.typedBefore":
    "Typed at {siteCode} before · kept as typed",
  "mobile.work-orders.copy.closeOutCopy.suggestion":
    "Use {name}, typed here before",
  "mobile.work-orders.copy.closeOutCopy.fewer": "One fewer {name}",
  "mobile.work-orders.copy.closeOutCopy.removePart": "Remove {name}",
  "mobile.work-orders.copy.closeOutCopy.more": "One more {name}",
  "mobile.work-orders.copy.closeOutCopy.quantityOf": "{name}, quantity {n}",
  "mobile.work-orders.copy.closeOutCopy.time": "Time",
  "mobile.work-orders.copy.closeOutCopy.fromTimer":
    "From your timer · not editable here",
  "mobile.work-orders.copy.closeOutCopy.myTime": "My time worked",
  "mobile.work-orders.copy.closeOutCopy.noneLogged": "None logged",
  "mobile.work-orders.copy.closeOutCopy.downtimeOn": "Downtime on {asset}",
  "mobile.work-orders.copy.closeOutCopy.noneRecorded": "None recorded",
  "mobile.work-orders.copy.closeOutCopy.stillStopped": "still stopped",
  "mobile.work-orders.copy.closeOutCopy.checklist": "Checklist",
  "mobile.work-orders.copy.closeOutCopy.noChecklist":
    "No checklist on this work order",
  "mobile.work-orders.copy.closeOutCopy.needsChecklist":
    "{type} work needs a checklist first. Ask a planner to add one.",
  "mobile.work-orders.copy.closeOutCopy.note": "Note",
  "mobile.work-orders.copy.closeOutCopy.notePlaceholder":
    "Anything the next person should know",
  "mobile.work-orders.copy.closeOutCopy.routineNote":
    "{type} work needs the checklist and your time. No failure fields.",
  "mobile.work-orders.copy.closeOutCopy.routineTimeOnly":
    "Log time on this work order before completing it.",
  "mobile.work-orders.copy.closeOutCopy.closesItself":
    " At {site} it closes itself once Hum has it; an admin set this in work settings.",
  "mobile.work-orders.copy.closeOutCopy.slide": "Slide to complete",
  "mobile.work-orders.copy.closeOutCopy.completeButton":
    "Complete with a button",
  "mobile.work-orders.copy.closeOutCopy.completeA11y": "Complete {code}",
  "mobile.work-orders.copy.closeOutCopy.slideHint":
    "Slide right, or double-tap, to complete.",
  "mobile.work-orders.copy.closeOutCopy.confirmTitle": "Complete {code}?",
  "mobile.work-orders.copy.closeOutCopy.completeDialogBody":
    "Hum saves your entries and marks this work order Complete. It works with no signal.",
  "mobile.work-orders.copy.closeOutCopy.confirmAct": "Complete",
  "mobile.work-orders.copy.closeOutCopy.completed": "{code} marked Complete.",
  "mobile.work-orders.copy.closeOutCopy.completeFailed":
    "Couldn’t mark it Complete. Try again.",
  "mobile.work-orders.copy.closeOutCopy.gapsTitle": "field",
  "mobile.work-orders.copy.closeOutCopy.gapsTitle.2": "fields",
  "mobile.work-orders.copy.closeOutCopy.gapsTitle.3":
    "{n} {value} needed to complete",
  "mobile.work-orders.copy.closeOutCopy.gapsBody": "{type} work needs {list}.",
  "mobile.work-orders.copy.closeOutCopy.goTo": "Go to {field}",
  "mobile.work-orders.copy.closeOutCopy.gapWord.problem": "a problem",
  "mobile.work-orders.copy.closeOutCopy.gapWord.cause": "a cause",
  "mobile.work-orders.copy.closeOutCopy.gapWord.remedy": "a remedy",
  "mobile.work-orders.copy.closeOutCopy.gapWord.time": "time worked",
  "mobile.work-orders.copy.closeOutCopy.gapWord.parts": "the parts used",
  "mobile.work-orders.copy.closeOutCopy.gapWord.checklist": "the checklist",
  "mobile.work-orders.copy.closeOutCopy.fieldError.problem":
    "Add a problem. Pick one, or choose Other and say it in your own words.",
  "mobile.work-orders.copy.closeOutCopy.fieldError.cause":
    "Add a cause. Pick one, or choose Other and say it in your own words.",
  "mobile.work-orders.copy.closeOutCopy.fieldError.remedy":
    "Add a remedy. Pick one, or choose Other and say it in your own words.",
  "mobile.work-orders.copy.closeOutCopy.fieldError.time":
    "No time logged yet. Start your timer or add time on the work order.",
  "mobile.work-orders.copy.closeOutCopy.fieldError.parts":
    "Add a part, or choose No parts used.",
  "mobile.work-orders.copy.closeOutCopy.fieldError.checklist":
    "Finish the checklist.",
  "mobile.work-orders.copy.closeOutCopy.otherBlank":
    "Say it in your own words, or pick from the list.",
  "mobile.work-orders.copy.closeOutCopy.tooLong":
    "Use {toLocaleString} characters or fewer.",
  "mobile.work-orders.copy.closeOutCopy.entryUnknown":
    "That choice is no longer on the site’s list. Pick again.",
  "mobile.work-orders.copy.closeOutCopy.partNameBlank": "Name the part.",
  "mobile.work-orders.copy.closeOutCopy.quantity": "Use a quantity above 0.",
  "mobile.work-orders.copy.closeOutCopy.tooManyParts": "Up to {max} parts.",
  "mobile.work-orders.copy.closeOutCopy.savedOnDevice":
    "Saved on device · {time}",
  "mobile.work-orders.copy.closeOutCopy.madeOffline":
    "Hum closes it once it has it.",
  "mobile.work-orders.copy.closeOutCopy.madeOffline.2":
    "A supervisor reviews and closes it after.",
  "mobile.work-orders.copy.closeOutCopy.madeOffline.3":
    "Made offline. It uploads when the phone reconnects. {value}",
  "mobile.work-orders.copy.closeOutCopy.parts": "Parts",
  "mobile.work-orders.copy.closeOutCopy.savedNotConfirmed":
    "Close-out saved · not confirmed yet",
  "mobile.work-orders.copy.closeOutCopy.continueCloseOut": "Continue close out",
  "mobile.work-orders.copy.closeOutCopy.waitingFor":
    "Waiting for {name} to confirm",
  "mobile.work-orders.copy.closeOutCopy.cantCloseYet": "Can’t be Closed yet",
  "mobile.work-orders.copy.closeOutCopy.lockNote":
    "You can confirm for {first}, but not change a field. Only someone who may complete this work order can edit it.",
  "mobile.work-orders.copy.closeOutCopy.lockNoteNoConfirm":
    "Only someone who may complete this work order can edit or confirm it.",
  "mobile.work-orders.copy.closeOutCopy.confirmFor": "Confirm for {first}…",
  "mobile.work-orders.copy.closeOutCopy.confirmForLine":
    "Only when {first} can’t · your name and reason are recorded",
  "mobile.work-orders.copy.closeOutCopy.confirmForTitle": "Confirm for {name}",
  "mobile.work-orders.copy.closeOutCopy.confirmForIntro":
    "Only when {first} can’t confirm. Your name and the reason are recorded.",
  "mobile.work-orders.copy.closeOutCopy.whyCant": "Why {first} can’t",
  "mobile.work-orders.copy.closeOutCopy.chooseWhy":
    "Choose why {first} can’t confirm.",
  "mobile.work-orders.copy.closeOutCopy.reason": "Reason",
  "mobile.work-orders.copy.closeOutCopy.reasonHelp":
    "Required with Other. Type why {first} can’t confirm.",
  "mobile.work-orders.copy.closeOutCopy.recordedAs":
    "Recorded as “Confirmed by {me} for {name}{value}” in Activity and the audit trail.",
  "mobile.work-orders.copy.closeOutCopy.confirmForAct": "Confirm for {first}",
  "mobile.work-orders.copy.closeOutCopy.confirmedFor": "Confirmed for {name}.",
  "mobile.work-orders.copy.closeOutCopy.cantDecide":
    "This close-out can’t be confirmed now. Check the work order.",
  "mobile.work-orders.copy.closeOutCopy.cantConfirmFor":
    "You can’t confirm for {first} now. Check the work order.",
  "mobile.work-orders.copy.closeOutCopy.nothingFilledIn":
    "Nothing is filled in yet.",
  "mobile.work-orders.copy.closeOutCopy.confirmChanged":
    "The close-out changed since you opened it. Read it again, then confirm.",
  "mobile.work-orders.copy.closeOutCopy.lateTitle":
    "Confirmed after it was closed",
  "mobile.work-orders.copy.closeOutCopy.lateBody":
    "Kept as recorded and sent to the supervisor review queue.",
  "mobile.work-orders.copy.checklistCopy.title": "Checklist",
  "mobile.work-orders.copy.checklistCopy.required": "Required",
  "mobile.work-orders.copy.checklistCopy.pass": "Pass",
  "mobile.work-orders.copy.checklistCopy.fail": "Fail",
  "mobile.work-orders.copy.checklistCopy.outsideLimits": "Outside limits",
  "mobile.work-orders.copy.checklistCopy.stepA11y": ", required",
  "mobile.work-orders.copy.checklistCopy.stepA11y.2":
    "Step {n}, {title}{value}",
  "mobile.work-orders.copy.checklistCopy.passA11y": "Pass, {title}",
  "mobile.work-orders.copy.checklistCopy.failA11y": "Fail, {title}",
  "mobile.work-orders.copy.checklistCopy.readingLabel":
    "{title}, reading in {unit}",
  "mobile.work-orders.copy.checklistCopy.readingLabel.2": "{title}, reading",
  "mobile.work-orders.copy.checklistCopy.readingPlaceholder":
    "Enter the reading",
  "mobile.work-orders.copy.checklistCopy.readingInvalid":
    "Enter a number, like 12.4.",
  "mobile.work-orders.copy.checklistCopy.readingTooBig":
    "That number is too large to record.",
  "mobile.work-orders.copy.checklistCopy.noteLabel": "{title}, note",
  "mobile.work-orders.copy.checklistCopy.notePlaceholder": "Add a note",
  "mobile.work-orders.copy.checklistCopy.noteRequired": "Enter a note.",
  "mobile.work-orders.copy.checklistCopy.noteTooLong":
    "Use {toLocaleString} characters or fewer.",
  "mobile.work-orders.copy.checklistCopy.recorded": "{title}: {what}. Saved.",
  "mobile.work-orders.copy.checklistCopy.none":
    "No checklist on this work order.",
  "mobile.work-orders.copy.checklistCopy.unavailableTitle":
    "Checklist unavailable on this phone",
  "mobile.work-orders.copy.checklistCopy.unavailableBody":
    "This phone hasn’t saved this checklist yet. Reconnect once to get it; then it works with no signal.",
  "mobile.work-orders.copy.checklistCopy.loading": "Getting the checklist",
  "mobile.work-orders.copy.checklistCopy.errorTitle": "Couldn’t load checklist",
  "mobile.work-orders.copy.checklistCopy.errorBody":
    "Hum couldn’t be reached. Check the connection and try again.",
  "mobile.work-orders.copy.checklistCopy.tryAgain": "Try again",
  "mobile.work-orders.copy.checklistCopy.signOff": "Sign off checklist",
  "mobile.work-orders.copy.checklistCopy.signoffRefused":
    "Hum didn’t take this sign-off. It’s kept on this phone.",
  "mobile.work-orders.copy.checklistCopy.signoffByFinisher":
    "The technician who completed the checklist must sign off.",
  "mobile.work-orders.copy.checklistCopy.signoffLate":
    "Sign-off sent to the supervisor review queue.",
  "mobile.work-orders.copy.checklistCopy.saveReading": "Save reading",
  "mobile.work-orders.copy.checklistCopy.saveNote": "Save note",
  "mobile.work-orders.copy.checklistCopy.stepChanged":
    "This step changed before your result could be saved.",
  "mobile.work-orders.copy.checklistCopy.signOffChanged":
    "Check the required steps before signing off.",
  "mobile.work-orders.copy.checklistCopy.followUpSaved":
    "Follow-up saved on this phone",
  "mobile.work-orders.copy.checklistCopy.reviewAccepted": "Accepted in review",
  "mobile.work-orders.copy.checklistCopy.reviewNoted":
    "Kept as a note in review",
  "mobile.work-orders.copy.checklistCopy.reviewRejected": "Rejected in review",
  "mobile.work-orders.copy.checklistCopy.lateRecord":
    "Recorded after the work order was locked",
  "mobile.work-orders.copy.checklistCopy.afterAccessEnded":
    "Recorded after access ended",
  "mobile.work-orders.copy.checklistCopy.signOffNote":
    "Recorded with your name, {name}, and the time. It works with no signal.",
  "mobile.work-orders.copy.checklistCopy.signedOffToast":
    "Checklist signed off.",
  "mobile.work-orders.copy.checklistCopy.recordedAfterSignOff":
    "Recorded after sign-off",
  "mobile.work-orders.copy.checklistCopy.inReview":
    "In the supervisor review queue",
  "mobile.work-orders.copy.checklistCopy.raiseFollowUp": "Raise a follow-up",
  "mobile.work-orders.copy.checklistCopy.openInInbox": "Open in Inbox",
  "mobile.work-orders.copy.checklistCopy.refused":
    "Hum didn’t take this result. {why} It’s kept on this phone.",
  "mobile.work-orders.copy.checklistCopy.refusedReason":
    "Hum didn’t take this reason. {why} It’s kept on this phone.",
  "mobile.work-orders.copy.checklistCopy.refusedLink":
    "Hum didn’t take this link. {why} It’s kept on this phone.",
  "mobile.work-orders.copy.checklistCopy.refusedWork":
    "Hum didn’t take this work order. {why} It’s kept on this phone.",
  "mobile.work-orders.copy.checklistCopy.goToStep": "Go to step {n}",
  "mobile.work-orders.copy.checklistCopy.stepsLeft": "1 required step left",
  "mobile.work-orders.copy.checklistCopy.stepsLeft.2":
    "{n} required steps left",
  "mobile.work-orders.copy.checklistCopy.holdsComplete.summary":
    "Complete the required steps first",
  "mobile.work-orders.copy.checklistCopy.missingAnnounce": "1 required step",
  "mobile.work-orders.copy.checklistCopy.missingAnnounce.2":
    "{n} required steps",
  "mobile.work-orders.copy.checklistCopy.missingAnnounce.3":
    "{value} left. Step {step}.",
  "mobile.work-orders.draft-week.confirmPlanOf.rows.reason":
    "Can’t be scheduled",
  "mobile.work-orders.draft-week.draftCopy.title": "Draft week",
  "mobile.work-orders.draft-week.draftCopy.marker": "Proposal",
  "mobile.work-orders.draft-week.draftCopy.intro.summary":
    "Confirm to schedule. Hum rechecks each placement.",
  "mobile.work-orders.draft-week.draftCopy.confirm": "Confirm Draft week",
  "mobile.work-orders.draft-week.draftCopy.confirming": "Confirming…",
  "mobile.work-orders.draft-week.draftCopy.cancel": "Cancel",
  "mobile.work-orders.draft-week.draftCopy.editPlacement": "Edit placement",
  "mobile.work-orders.draft-week.draftCopy.leave": "Leave in backlog",
  "mobile.work-orders.draft-week.draftCopy.update": "Update proposal",
  "mobile.work-orders.draft-week.draftCopy.proposalOnly":
    "Changes the Proposal only",
  "mobile.work-orders.draft-week.draftCopy.drafting": "Drafting…",
  "mobile.work-orders.draft-week.draftCopy.stop": "Stop drafting",
  "mobile.work-orders.draft-week.draftCopy.keepPlanning":
    "You can keep planning by hand.",
  "mobile.work-orders.draft-week.draftCopy.nothing":
    "Nothing to draft · no Planned work orders are waiting",
  "mobile.work-orders.draft-week.draftCopy.dismiss": "Dismiss",
  "mobile.work-orders.draft-week.draftCopy.failedPill": "Draft failed",
  "mobile.work-orders.draft-week.draftCopy.failedBody":
    "Nothing changed on the week, and planning by hand still works.",
  "mobile.work-orders.draft-week.draftCopy.rejectedPill":
    "Draft couldn’t be used",
  "mobile.work-orders.draft-week.draftCopy.tryAgain": "Try again",
  "mobile.work-orders.draft-week.draftCopy.confirmFailed":
    "Couldn’t confirm the draft. Nothing was scheduled.",
  "mobile.work-orders.draft-week.draftCopy.discardTitle":
    "Discard your edits to this draft?",
  "mobile.work-orders.draft-week.draftCopy.keepEditing": "Keep editing",
  "mobile.work-orders.draft-week.draftCopy.discard": "Discard",
  "mobile.work-orders.draft-week.draftCopy.openBacklog": "Open backlog",
  "mobile.work-orders.draft-week.draftCopy.shiftAndCrew": "Shift and crew",
  "mobile.work-orders.draft-week.draftCopy.lead": "Lead",
  "mobile.work-orders.draft-week.draftCopy.noLead": "No lead",
  "mobile.work-orders.draft-week.draftCopy.startTime": "Start time (optional)",
  "mobile.work-orders.draft-week.draftCopy.startTimeHelp":
    "Use 24-hour time in HH:MM.",
  "mobile.work-orders.draft-week.draftCopy.invalidStartTime":
    "Enter a time in HH:MM, such as 07:30.",
  "mobile.work-orders.draft-week.draftCopy.noCrew": "No crew with free hours",
  "mobile.work-orders.draft-week.draftCopy.leftByYou":
    "You left it in the backlog",
  "mobile.work-orders.draft-week.preparingLine":
    "{marker} · Hum is drafting week {isoWeekNumber}…",
  "mobile.work-orders.draft-week.draftViewOf.rows.line": "Lead {name}",
  "mobile.work-orders.draft-week.draftViewOf.rows.notReady":
    "Not ready · {join}",
  "mobile.work-orders.draft-week.draftViewOf.summary":
    "{length} placement{s} · {formatHours} h",
  "mobile.work-orders.draft-week.draftViewOf.needsReview": {
    one: "Review {count} flagged placement. Edit or leave in the backlog before confirming.",
    other:
      "Review {count} flagged placements. Edit or leave in the backlog before confirming.",
  },
  "mobile.work-orders.draft-week.draftViewOf.flagged":
    "{flaggedCount} placement{s} changed since Hum drafted. Fix {value} or leave {value2} in the backlog, then confirm again.",
  "mobile.work-orders.draft-week.draftViewOf.left.reason": "Not ready · {join}",
  "mobile.work-orders.draft-week.editPreviewOf.lines":
    "Working that day: {join}",
  "mobile.work-orders.draft-week.editPreviewOf.lines.2": "Not ready · {join}",
  "mobile.work-orders.draft-week.confirmedText":
    "Draft week confirmed · {scheduled} work order{s} scheduled · {left} {value} in the backlog",
  "mobile.work-orders.hold-model.formatPhoneDuration": "{safe} min",
  "mobile.work-orders.hold-model.formatPhoneDuration.2": "{hours} h {mins} min",
  "mobile.work-orders.hold-model.phoneHoldPanelOf.consequence":
    "Back to {target} · both timers stay stopped",
  "mobile.work-orders.hold-model.phoneHoldPanelOf.consequence.2":
    "Back to {target} · timer stays stopped",
  "mobile.work-orders.hold-model.phoneHoldPanelOf.consequence.3":
    "Back to {target} · timers stay stopped",
  "mobile.work-orders.hold-model.phoneHoldPanelOf.heldByAt":
    "by {held_by_name} · {siteDayTime}",
  "mobile.work-orders.hold-model.phoneHoldPanelOf.unmetSummary":
    "{length} of {length2} checks not met · {checkList}",
  "mobile.work-orders.hold-model.resolveName": "Team member",
  "mobile.work-orders.hold-model.phoneTimeStripOf.rows.stoppedByHoldLine":
    "Stopped at {siteClock}: put on hold by {held_by_name} ({reason}).",
  "mobile.work-orders.hold-model.phoneTimersWarning.text":
    "Your timer stops at {at}.",
  "mobile.work-orders.hold-model.phoneTimersWarning.text.2":
    "Your timer and {otherName}’s stop at {at}.",
  "mobile.work-orders.hold-model.phoneTimersWarning.text.3":
    "Your timer and {length} other timers stop at {at}.",
  "mobile.work-orders.hold-model.phoneTimersWarning.text.4":
    "{otherName}’s timer stops at {at}.",
  "mobile.work-orders.hold-model.phoneTimersWarning.text.5":
    "{length} running timers stop at {at}.",
  "mobile.work-orders.hold-model.phoneHoldToastText": "On hold · {reason}.",
  "mobile.work-orders.hold-model.phoneHoldToastText.2":
    "On hold · {reason}. 1 timer stopped at {at}.",
  "mobile.work-orders.hold-model.phoneHoldToastText.3":
    "On hold · {reason}. {stoppedCount} timers stopped at {at}.",
  "mobile.work-orders.model.WEEKDAY_LONG": "Monday",
  "mobile.work-orders.model.WEEKDAY_LONG.2": "Tuesday",
  "mobile.work-orders.model.WEEKDAY_LONG.3": "Wednesday",
  "mobile.work-orders.model.WEEKDAY_LONG.4": "Thursday",
  "mobile.work-orders.model.WEEKDAY_LONG.5": "Friday",
  "mobile.work-orders.model.WEEKDAY_LONG.6": "Saturday",
  "mobile.work-orders.model.WEEKDAY_LONG.7": "Sunday",
  "mobile.work-orders.model.MONTH_LONG": "January",
  "mobile.work-orders.model.MONTH_LONG.2": "February",
  "mobile.work-orders.model.MONTH_LONG.3": "March",
  "mobile.work-orders.model.MONTH_LONG.4": "April",
  "mobile.work-orders.model.MONTH_LONG.5": "May",
  "mobile.work-orders.model.MONTH_LONG.6": "June",
  "mobile.work-orders.model.MONTH_LONG.7": "July",
  "mobile.work-orders.model.MONTH_LONG.8": "August",
  "mobile.work-orders.model.MONTH_LONG.9": "September",
  "mobile.work-orders.model.MONTH_LONG.10": "October",
  "mobile.work-orders.model.MONTH_LONG.11": "November",
  "mobile.work-orders.model.MONTH_LONG.12": "December",
  "mobile.work-orders.model.shiftDayNote": " and ",
  "mobile.work-orders.week-lock.weekCopy.locked": "Locked",
  "mobile.work-orders.week-lock.weekCopy.options": "Week options",
  "mobile.work-orders.week-lock.weekCopy.draftWeek": "Draft week",
  "mobile.work-orders.week-lock.weekCopy.lockWeek": "Lock week…",
  "mobile.work-orders.week-lock.weekCopy.unlockWeek": "Unlock week…",
  "mobile.work-orders.week-lock.weekCopy.changes": "Schedule changes",
  "mobile.work-orders.week-lock.weekCopy.changesFailed":
    "Couldn’t load schedule changes",
  "mobile.work-orders.week-lock.weekCopy.needsConnection":
    "Locking and Draft week need a connection",
  "mobile.work-orders.week-lock.weekCopy.compliance": "Schedule compliance",
  "mobile.work-orders.week-lock.weekCopy.breakIn": "Break-in work",
  "mobile.work-orders.week-lock.weekCopy.breakInWord": "Break-in",
  "mobile.work-orders.week-lock.weekCopy.baseline": "Baseline",
  "mobile.work-orders.week-lock.weekCopy.noBaselineWork":
    "No work in the baseline",
  "mobile.work-orders.week-lock.weekCopy.outsideBaseline":
    "done outside the baseline",
  "mobile.work-orders.week-lock.weekCopy.lockBody":
    "Hum measures schedule compliance and break-in work against this baseline. You can still move work; each move asks for a reason.",
  "mobile.work-orders.week-lock.weekCopy.lockNote":
    "Locking needs a connection. Work done offline is never made late by a lock.",
  "mobile.work-orders.week-lock.weekCopy.emptyBaselineRow":
    "No work orders in the baseline",
  "mobile.work-orders.week-lock.weekCopy.emptyBaselineNote":
    "Compliance shows no percentage until the baseline has work.",
  "mobile.work-orders.week-lock.weekCopy.lockAction": "Lock week",
  "mobile.work-orders.week-lock.weekCopy.locking": "Locking…",
  "mobile.work-orders.week-lock.weekCopy.lockFailed":
    "Couldn’t lock the week. Nothing changed.",
  "mobile.work-orders.week-lock.weekCopy.tryAgain": "Try again",
  "mobile.work-orders.week-lock.weekCopy.cancel": "Cancel",
  "mobile.work-orders.week-lock.weekCopy.keepLocked": "Keep locked",
  "mobile.work-orders.week-lock.weekCopy.unlockAction": "Unlock week",
  "mobile.work-orders.week-lock.weekCopy.unlocking": "Unlocking…",
  "mobile.work-orders.week-lock.weekCopy.unlockFailed":
    "Couldn’t unlock the week. Nothing changed.",
  "mobile.work-orders.week-lock.weekCopy.reason": "Reason",
  "mobile.work-orders.week-lock.weekCopy.unlockReasonMissing":
    "Add a reason to unlock.",
  "mobile.work-orders.week-lock.weekCopy.moveReason": "Reason for the change",
  "mobile.work-orders.week-lock.weekCopy.moveHelper":
    "The baseline stays as it was.",
  "mobile.work-orders.week-lock.weekCopy.moveReasonMissing":
    "Add a reason for the change.",
  "mobile.work-orders.week-lock.weekCopy.notInBaseline":
    "Not in the baseline · counts as break-in work when it’s done this week",
  "mobile.work-orders.week-lock.weekCopy.noChanges":
    "No changes since the lock.",
  "mobile.work-orders.week-lock.weekCopy.waiting": "Waiting for the server",
  "mobile.work-orders.week-lock.weekCopy.backlog": "Backlog",
  "mobile.work-orders.week-lock.weekCopy.weekLocked": "Week locked",
  "mobile.work-orders.week-lock.weekCopy.weekUnlocked": "Week unlocked",
  "mobile.work-orders.week-lock.weekCopy.syncWords.saved_on_device":
    "Saved on device",
  "mobile.work-orders.week-lock.weekCopy.syncWords.queued": "Queued",
  "mobile.work-orders.week-lock.weekCopy.syncWords.uploading": "Uploading",
  "mobile.work-orders.week-lock.weekLockOf.baselines.title":
    "Baseline {number} · Current",
  "mobile.work-orders.week-lock.weekLockOf.baselines.title.2":
    "Baseline {number}",
  "mobile.work-orders.week-lock.weekLockOf.baselines.meta":
    "Locked {siteMoment} by {locked_by_name}",
  "mobile.work-orders.week-lock.weekLockOf.baselines.meta.2":
    "Unlocked {siteMoment} by {unlockedBy}",
  "mobile.work-orders.week-lock.weekLockOf.baselines.meta.3":
    "{completedCount} / {baselineCount} complete",
  "mobile.work-orders.week-lock.weekBandOf.lock":
    "Locked {siteMoment} by {locked_by_name}",
  "mobile.work-orders.week-lock.weekBandOf.baseline":
    "Baseline {number} · Unlocked {siteMoment} by {unlocked_by_name}",
  "mobile.work-orders.week-lock.weekBandOf.baseline.2":
    "Baseline {number} · {lock}",
  "mobile.work-orders.week-lock.weekBandOf.compliance.qualifier":
    "baseline work orders complete · {percent}%",
  "mobile.work-orders.week-lock.siteTimeWords": "site time, {city}",
  "mobile.work-orders.week-lock.lockPreviewOf.title":
    "Lock week {isoWeekNumber}?",
  "mobile.work-orders.week-lock.lockPreviewOf.rows.text": "s",
  "mobile.work-orders.week-lock.lockPreviewOf.rows.text.2":
    "{countText} work order{value} in the baseline",
  "mobile.work-orders.week-lock.lockPreviewOf.rows.text.3":
    "{crews} crew{value} · {capacityRatioText}",
  "mobile.work-orders.week-lock.lockPreviewOf.rows.text.4":
    "{backlog} left in the backlog",
  "mobile.work-orders.week-lock.unlockTitle": "Unlock week {isoWeekNumber}?",
  "mobile.work-orders.week-lock.unlockBody.from":
    "The baseline from {siteMoment}",
  "mobile.work-orders.week-lock.unlockBody.from.2": "The baseline",
  "mobile.work-orders.week-lock.unlockBody":
    "{from} and its history stay. Hum keeps reporting against it until you lock again.",
  "mobile.work-orders.week-lock.unlockReason.message":
    "Use {MAX_UNLOCK_REASON_LENGTH} characters or fewer.",
  "mobile.work-orders.week-lock.moveReasonMessage":
    "Use {MAX_WORK_ORDER_REASON_LENGTH} characters or fewer.",
  "mobile.work-orders.week-options.ios.showWeekOptions.options": "Cancel",
  "mobile.inbox.copy.lockedStatus.closed": "Closed",
  "mobile.inbox.copy.lockedStatus.cancelled": "Cancelled",
  "mobile.documents.DocumentViewer.imageAlt": "Document image",
  "mobile.asset-types.NewTypeSheet.fieldCount": {
    one: "{count} field",
    other: "{count} fields",
  },
  "mobile.TokensSample.sampleText.title-page": "WO-1042 Replace drive belt",
  "mobile.TokensSample.sampleText.title-section": "Drive Motor M-304",
  "mobile.TokensSample.sampleText.row-title": "Parts kitted",
  "mobile.TokensSample.sampleText.body":
    "Lock out the isolator, then check belt tension.",
  "mobile.TokensSample.sampleText.body-large":
    "Check belt tension at both pulleys.",
  "mobile.TokensSample.sampleText.meta": "BIN C-14 · LEAD TIME 2D",
  "mobile.TokensSample.sampleText.pill": "Ready",
  "mobile.TokensSample.labels.primary": "Mark met",
  "mobile.TokensSample.labels.secondary": "Dismiss",
  "mobile.TokensSample.SampleButton": "Saving…",
  "mobile.TokensSample.SampleInput": "Meter reading ({state})",
  "mobile.TokensSample.SampleInput.placeholder": "Hours",
  "mobile.TokensSample.SampleInput.accessibilityLabel":
    "Meter reading, {state}",
  "mobile.TokensSample.SampleInput.2": "Enter a reading of 0 or more",
  "mobile.TokensSample.TokensSample": "Design tokens",
  "mobile.TokensSample.TokensSample.2": "Close",
  "mobile.TokensSample.TokensSample.3": "OLED dark",
  "mobile.TokensSample.TokensSample.4": "Light",
  "mobile.TokensSample.TokensSample.5": "on",
  "mobile.TokensSample.TokensSample.6": "off",
  "mobile.TokensSample.TokensSample.7": "{value} · Reduce Motion {value2}",
  "mobile.TokensSample.TokensSample.title": "Theme colours",
  "mobile.TokensSample.TokensSample.title.2": "Primitives",
  "mobile.TokensSample.TokensSample.title.3": "Type",
  "mobile.TokensSample.TokensSample.title.4": "Radius and spacing",
  "mobile.TokensSample.TokensSample.title.5": "Buttons",
  "mobile.TokensSample.TokensSample.title.6": "Inputs and segmented control",
  "mobile.TokensSample.TokensSample.8": "Details",
  "mobile.TokensSample.TokensSample.9": "Activity",
  "mobile.shell.DevGroup.healthLine": "Server: Checking...",
  "mobile.shell.DevGroup.healthLine.2":
    "Server: Unreachable ({server}, {error}). Is pnpm dev running?",
  "mobile.shell.DevGroup.healthLine.3": "Reachable",
  "mobile.shell.DevGroup.healthLine.4": "Unreachable",
  "mobile.shell.DevGroup.healthLine.5": "Server: Reachable · Database: {value}",
  "mobile.requests.copy.requestsCopy.ai": "AI",
  "mobile.requests.copy.requestsCopy.aiValue": "AI · {value}",
  "mobile.work-orders.CloseOutSheet.CloseOutAiProposal.label": "AI",
  "mobile.work-orders.copy.closeOutCopy.aiOff":
    "AI drafting is off at {site}. Your voice note is kept as an attachment, with no transcript and no draft. The keyboard’s own dictation still works for typed entries.",
  "mobile.work-orders.copy.closeOutCopy.voice.holdToTalk": "Hold to talk",
  "mobile.work-orders.copy.closeOutCopy.voice.tapToTalk": "Tap to talk",
  "mobile.work-orders.copy.closeOutCopy.voice.hint":
    "Problem, cause, fix, parts. Any language.",
  "mobile.work-orders.copy.closeOutCopy.voice.release": "Release to stop",
  "mobile.work-orders.copy.closeOutCopy.voice.tapToStop": "Tap to stop",
  "mobile.work-orders.copy.closeOutCopy.voice.recording": "Recording",
  "mobile.work-orders.copy.closeOutCopy.voice.saving": "Saving voice note…",
  "mobile.work-orders.copy.closeOutCopy.voice.toggle":
    "Tap to start and stop recording",
  "mobile.work-orders.copy.closeOutCopy.voice.on": "On",
  "mobile.work-orders.copy.closeOutCopy.voice.off": "Off",
  "mobile.work-orders.copy.closeOutCopy.voice.preferenceFailed":
    "Couldn’t save this recording preference. Try again.",
  "mobile.work-orders.copy.closeOutCopy.voice.livePreview":
    "Live preview · not saved",
  "mobile.work-orders.copy.closeOutCopy.voice.liveNeedsConnection":
    "Live words need a connection on this phone. Hum still records and drafts from the recording when it uploads.",
  "mobile.work-orders.copy.closeOutCopy.voice.liveOff":
    "Live words are off. Turn on Speech Recognition for Hum in Settings to see them while you talk.",
  "mobile.work-orders.copy.closeOutCopy.voice.openSettings": "Open Settings",
  "mobile.work-orders.copy.closeOutCopy.ai.proposal":
    "Proposal from voice · Fields aren’t saved until you confirm",
  "mobile.work-orders.copy.closeOutCopy.ai.confirm": "Confirm all",
  "mobile.work-orders.copy.closeOutCopy.ai.confirmAllFor":
    "Confirm all for {first}",
  "mobile.work-orders.copy.closeOutCopy.ai.confirmTyped": "Confirm close-out",
  "mobile.work-orders.copy.closeOutCopy.ai.dismiss": "Dismiss and type instead",
  "mobile.work-orders.copy.closeOutCopy.ai.dismissHelp":
    "Dismissing keeps the recording and photos.",
  "mobile.work-orders.copy.closeOutCopy.ai.showOriginal": "Show original",
  "mobile.work-orders.copy.closeOutCopy.ai.hideOriginal": "Hide original",
  "mobile.work-orders.copy.closeOutCopy.ai.spoken":
    "Spoken in {spoken} · fields in {fields}",
  "mobile.work-orders.copy.closeOutCopy.ai.followUp":
    "New work order: {title} · Goes to the planner’s queue",
  "mobile.work-orders.copy.closeOutCopy.ai.leftOut": "Left out",
  "mobile.work-orders.copy.closeOutCopy.ai.edited": "Edited",
  "mobile.work-orders.copy.closeOutCopy.ai.drafting":
    "Drafting from your {length} note…",
  "mobile.work-orders.copy.closeOutCopy.ai.drafting.2":
    "Drafting from your note…",
  "mobile.work-orders.copy.closeOutCopy.ai.failed":
    "Hum couldn’t draft from your note. Type the fields, or try again.",
  "mobile.work-orders.copy.closeOutCopy.ai.retry": "Try again",
  "mobile.work-orders.copy.closeOutCopy.ai.retryFailed":
    "Couldn’t restart drafting. Try again.",
  "mobile.work-orders.copy.closeOutCopy.ai.titleBlank":
    "Enter a follow-up title.",
  "mobile.work-orders.copy.closeOutCopy.ai.titleLong":
    "Use 200 characters or fewer.",
  "mobile.work-orders.copy.closeOutCopy.ai.leaveOut": "Leave out",
  "mobile.work-orders.copy.closeOutCopy.ai.leaveOutFollowUp":
    "Leave out follow-up",
  "mobile.work-orders.copy.closeOutCopy.ai.restoreFollowUp":
    "Keep proposed follow-up",
  "mobile.work-orders.copy.closeOutCopy.ai.standInFollowUp":
    "Keeping the follow-up when you confirm for someone requires permission to plan work. Leave it out to confirm the other fields.",
  "mobile.work-orders.copy.closeOutCopy.ai.needsConnection":
    "Needs a connection.",
  "mobile.work-orders.copy.closeOutCopy.ai.offline":
    "You can take photos and record a note offline. Hum drafts from the note after sync.",
  "mobile.work-orders.copy.closeOutCopy.ai.offline.photo": "photo",
  "mobile.work-orders.copy.closeOutCopy.ai.offline.photo.2": "photos",
  "mobile.work-orders.copy.closeOutCopy.ai.offline.note": "note",
  "mobile.work-orders.copy.closeOutCopy.ai.offline.note.2": "notes",
  "mobile.work-orders.copy.closeOutCopy.ai.offline.2":
    "Your {note} and {photo} are saved on this phone. Hum drafts the fields after sync.",
  "mobile.work-orders.copy.closeOutCopy.ai.offline.3": "is",
  "mobile.work-orders.copy.closeOutCopy.ai.offline.4": "are",
  "mobile.work-orders.copy.closeOutCopy.ai.offline.5":
    "Your {note} {value} saved on this phone. Hum drafts the fields after sync.",
  "mobile.work-orders.copy.closeOutCopy.ai.offline.6":
    "Your {photo} {value} saved on this phone. Record a note to let Hum draft the fields after sync.",
  "mobile.work-orders.copy.closeOutCopy.ai.saved": "Saved on device",
  "mobile.work-orders.copy.closeOutCopy.ai.afterSyncTitle":
    "Drafted after sync — waiting for you to confirm",
  "mobile.work-orders.copy.closeOutCopy.ai.afterSync": "note",
  "mobile.work-orders.copy.closeOutCopy.ai.afterSync.2": "{length} note",
  "mobile.work-orders.copy.closeOutCopy.ai.afterSync.3":
    " Your supervisor sees “waiting for {who} to confirm”.",
  "mobile.work-orders.copy.closeOutCopy.ai.afterSync.4":
    "Hum drafted these from your {value} which Hum received and verified on {at}.{value2}",
  "mobile.work-orders.copy.closeOutCopy.ai.review": "Review close-out",
  "mobile.work-orders.copy.closeOutCopy.ai.waiting":
    "Close waits for the close-out.",
  "mobile.work-orders.copy.closeOutCopy.ai.refused":
    "Your change wasn’t applied",
  "mobile.work-orders.copy.closeOutCopy.ai.inbox": "Settle in Conflict Inbox",
  "mobile.work-orders.copy.closeOutCopy.ai.discard": "Discard",
  "mobile.work-orders.copy.closeOutCopy.ai.refusalMissing":
    "This work order no longer has a voice proposal.",
  "mobile.work-orders.copy.closeOutCopy.ai.refusalDecided":
    "Someone already decided this voice proposal. Their decision stands.",
  "mobile.work-orders.copy.closeOutCopy.ai.refusalNotReady":
    "Hum hasn’t finished drafting. Try again when the proposal is ready.",
  "mobile.work-orders.copy.closeOutCopy.ai.refusalChanged":
    "Hum’s voice proposal changed. Review the current proposal and try again.",
  "mobile.work-orders.copy.closeOutCopy.ai.refusalOff":
    "AI drafting is off at this site.",
  "mobile.documents.approveRefused":
    "You can’t approve this version now. Hum’s answer changed; ask an admin if that’s wrong.",
  "mobile.documents.approveMismatch":
    "What’s on screen doesn’t match Hum’s file. Open it again, then approve.",
  "mobile.documents.approveNeedsPdf":
    "Upload this procedure as a PDF or image to approve it.",
  "mobile.documents.approveFailed": "Couldn’t approve this version. Try again.",
  "mobile.documents.WorkOrderDocuments.RowScreen.status.text":
    "v{number} waiting for approval",
  "mobile.documents.reviewVersion": "Review v{number}",
  "mobile.documents.DocumentViewer.pdfPage": "PDF page",
  "mobile.requests.mine.title": "My requests",
  "mobile.requests.mine.empty": "Your sent requests appear here.",
  "mobile.requests.mine.thisLabel": "This label",
  "mobile.requests.mine.newUpdate": "New update",
  "mobile.requests.mine.filterLabel": "Requests to show",
  "mobile.requests.mine.filterAll": "All",
  "mobile.requests.mine.filterUnread": "Unread · {count}",
  "mobile.requests.mine.noUnread": "No unread updates.",
  "mobile.requests.report.title": "Report a problem",
  "mobile.requests.report.opened": "Opened from QR scan",
  "mobile.requests.report.openedAt": "Opened from QR scan · {site}",
  "mobile.requests.report.detailsAfter": "Details show once it sends",
  "mobile.add.locationFirst": "Choose a location first",
  "mobile.requests.report.localDelivery":
    "Saved on this phone · Sends when online",
  "mobile.requests.report.placeholder": "What did you notice?",
  "mobile.requests.report.addPhoto": "Add photo",
  "mobile.requests.report.photosKept": "These photos are still on this phone.",
  "mobile.requests.report.wordsKept": "Your words are still on this phone.",
  "mobile.requests.report.sending": "Sending request",
  "mobile.requests.report.sendFrom": "Send from {time}",
  "mobile.requests.report.failed": "Couldn’t send the request. Try again.",
  "mobile.requests.report.labelLimit":
    "This label has reached its limit of {count} requests an hour. Your draft stays here. Try again from {time}. Urgent or unsafe? Tell your supervisor now.",
  "mobile.requests.report.personLimit":
    "You’ve reached this site’s limit of {count} requests an hour. Your draft stays here. Try again from {time}. Urgent or unsafe? Tell your supervisor now.",
  "mobile.requests.report.networkLimit":
    "This network has reached its hourly request limit. Your draft stays here. Try again from {time}. Urgent or unsafe? Tell your supervisor now.",
  "mobile.requests.report.linkFailed":
    "Couldn’t open the request form in your browser.",
  "mobile.requests.report.scan": "Scan a label",
  "mobile.requests.mine.labelPaused":
    "Requests from this label are paused. Tell your supervisor or the maintenance team.",
  "mobile.requests.mine.labelRefused":
    "Hum couldn’t take this request from this label. Your words and photos are still here until you discard them.",
  "mobile.requests.mine.linkedStatus": "Work order status: {status}",
  "mobile.requests.mine.edit": "Edit what’s wrong",
  "mobile.requests.mine.description": "What’s wrong?",
  "mobile.requests.mine.entered": "You entered",
  "mobile.requests.mine.current": "Still on the request",
  "mobile.requests.mine.badText":
    "Check the request description and try again.",
  "mobile.requests.mine.unavailable":
    "Hum couldn’t apply this change. You can discard it.",
  "mobile.requests.mine.photoLimit": "{count} of {limit} photos for this site",
  "mobile.requests.mine.waiting": "Your corrected change is waiting to send",
  "mobile.requests.mine.canClose":
    "This phone sends it when it connects. You can close the app.",
  "mobile.requests.mine.newRequest": "Send a new request",
  "mobile.requests.mine.sent": "Sent",
  "mobile.requests.mine.approved": "Approved",
  "mobile.requests.mine.merged": "Merged",
  "mobile.requests.mine.rejected": "Rejected",
  "mobile.requests.mine.decidedApproved":
    "A planner approved this request before your change arrived. A decided request can’t change.",
  "mobile.requests.mine.decidedMerged":
    "A planner merged this request before your change arrived. A decided request can’t change.",
  "mobile.requests.mine.decidedRejected":
    "A planner rejected this request before your change arrived. A decided request can’t change.",
  // Today by role (#861, DESIGN.md *Phone Today by role*).
  "mobile.home.roleToday.lastThreeDays": "Last 3 days",
  "mobile.home.roleToday.earlier": "Earlier",
  "mobile.home.roleToday.noneWaiting": "No requests waiting for review",
  "mobile.home.roleToday.allReady": "All work orders are ready",
  "mobile.home.roleToday.emptyWeek": "No work orders scheduled this week",
  "mobile.option.choose": "Choose…",
  "mobile.option.find": "Search",
  "mobile.review.answered": "{done} of {total} answered",
  "mobile.review.readings": "{done} of {total} readings entered",
  "mobile.review.labels": "Showing {shown} of {total} matches",
  "mobile.review.noLabels": "No matching labels",
  "mobile.option.search": "Search · {title}",
  "mobile.option.empty": "No matching options",
  "mobile.option.clear": "Clear search",
  "mobile.date.use": "Use this date",
  "mobile.date.clear": "Clear",
  "mobile.date.clearSpoken": "Clear, {label}",
  "mobile.home.roleToday.clearDay": "Show full week",
  "mobile.home.roleToday.weekTitle": "Work orders this week",
  "mobile.home.roleToday.beforeWeek": "Before this week",
  "mobile.home.roleToday.affected": "Late or not ready",
  "mobile.home.roleToday.weekCount": {
    one: "{count} work order",
    other: "{count} work orders",
  },
  "mobile.home.roleToday.weekCountNoneLate": {
    one: "{count} work order · None late",
    other: "{count} work orders · None late",
  },
  "mobile.home.roleToday.notReadyOn": "{day} · {count} of {total} not ready",
  "mobile.home.roleToday.free": "Free",
  "mobile.home.roleToday.statusUnavailable": "Status unavailable",
  "mobile.home.roleToday.noReview": "No work orders to review",
  "mobile.home.roleToday.saved":
    "Couldn’t refresh. Showing what this phone saved{value}.",
  "mobile.home.roleToday.requestsFailed": "Couldn’t load requests",
  "mobile.home.roleToday.requestsOffline": "Connect to Hum to load requests.",
  "mobile.home.roleToday.workOrdersFailed": "Couldn’t load work orders",
  "mobile.home.roleToday.workOrdersOffline":
    "Connect to Hum to load work orders.",
  "mobile.home.roleToday.crewFailed": "Couldn’t load crew status",
  "mobile.home.roleToday.crewOffline": "Connect to Hum to load crew status.",
  "mobile.home.m5.hours": "{hours} h",
  "mobile.home.m5.days": { one: "{count} day", other: "{count} days" },
  "mobile.home.m5.retry": "Try again",
  "mobile.home.m5.notSet": "Not set",
  "mobile.home.m5.noData": "No data",
  "mobile.home.m5.noReading": "No reading",
  "mobile.home.m5.saved": "Last updated {time}",
  "mobile.home.m5.couldNotRefresh": "Couldn’t refresh. Last updated {time}.",
  "mobile.home.m5.expired": "Connect to Hum to see this again.",
  "mobile.home.m5.showing": "Showing {shown} of {total}",
  "mobile.home.m5.jobNotHere":
    "This work order isn’t on this phone yet. Try again after Hum syncs.",
  "mobile.home.m5.jobAccessChanged":
    "Your site or access changed, so this work order didn’t open.",
  "mobile.home.m5.review.title": "Needs your review",
  "mobile.home.m5.review.action": "Review",
  "mobile.home.m5.review.spoken": "Review {job}",
  "mobile.home.m5.age.upTo": {
    one: "Up to {count} day",
    other: "Up to {count} days",
  },
  "mobile.home.m5.age.between": "{from} to {to} days",
  "mobile.home.m5.age.over": {
    one: "Over {count} day",
    other: "Over {count} days",
  },
  "mobile.home.m5.backlog.title": "Your backlog",
  "mobile.home.m5.backlog.open": {
    one: "open work order",
    other: "open work orders",
  },
  "mobile.home.m5.backlog.same": "same as {before} before",
  "mobile.home.m5.backlog.up": "up from {before}",
  "mobile.home.m5.backlog.down": "down from {before}",
  "mobile.home.m5.backlog.filter": "Filter backlog by priority",
  "mobile.home.m5.backlog.all": "All · {count}",
  "mobile.home.m5.backlog.high": "High · {count}",
  "mobile.home.m5.backlog.other": "Other · {count}",
  "mobile.home.m5.backlog.keyHigh": "Priority 1 and 2",
  "mobile.home.m5.backlog.keyOther": "Priority 3 and 4",
  "mobile.home.m5.backlog.unknown": {
    one: "Age unknown for {count} work order",
    other: "Age unknown for {count} work orders",
  },
  "mobile.home.m5.backlog.oldest": "Oldest work orders",
  "mobile.home.m5.backlog.none": "No work orders match.",
  "mobile.home.m5.backlog.showAll": "Show all {count}",
  "mobile.home.m5.backlog.fewer": "Show fewer",
  "mobile.home.m5.backlog.ask": "Ask about this backlog",
  "mobile.home.m5.backlog.report": "Open Backlog",
  "mobile.home.m5.insight.title": "Backlog changed",
  "mobile.home.m5.insight.report": "Open in Reports",
  "mobile.home.m5.target.atLeast": "Target at least {value}",
  "mobile.home.m5.target.atMost": "Target at most {value}",
  "mobile.home.m5.target.atMostDays": {
    one: "Target at most {value} for this day",
    other: "Target at most {value} for these {count} days",
  },
  "mobile.home.m5.target.on": "On target",
  "mobile.home.m5.target.off": "Off target",
  "mobile.home.m5.target.none": "No target set",
  "mobile.home.m5.target.wholeSite": "Targets apply to the whole site",
  "mobile.home.m5.site.title": "Site performance",
  "mobile.home.m5.site.period": "{period}, compared with {before}",
  "mobile.home.m5.site.failed": "Couldn’t load site performance",
  "mobile.home.m5.site.figureFailed": "Couldn’t load",
  "mobile.home.m5.site.breakdownFailed": "Couldn’t load the breakdown",
  "mobile.home.m5.site.noTargets": "No targets set",
  "mobile.home.m5.site.noGroups": "Nothing to break down in this period",
  "mobile.home.m5.site.pmCompliance": "PM compliance",
  "mobile.home.m5.site.timeToRepair": "Time to repair",
  "mobile.home.m5.site.timeBetweenStops": "Time between stops",
  "mobile.home.m5.site.backlogCount": "Backlog",
  "mobile.home.m5.site.backlogHours": "Backlog labour hours",
  "mobile.home.m5.site.downtime": "Downtime",
  "mobile.home.m5.site.cost": "Cost",
  "mobile.home.m5.change.up": "Up from {before}",
  "mobile.home.m5.change.down": "Down from {before}",
  "mobile.home.m5.change.same": "No change from {before}",
  "mobile.home.m5.change.noHistory": "Not enough history to compare",
  "mobile.home.m5.change.none": "Nothing to compare",
  "mobile.home.m5.gap.leftOut": {
    one: "{count} record not counted",
    other: "{count} records not counted",
  },
  "mobile.home.m5.gap.noLabour": "Labour cost not included",
  "mobile.home.m5.gap.estimates": {
    one: "{count} missing estimate",
    other: "{count} missing estimates",
  },
  "mobile.home.m5.gap.ongoing": {
    one: "{count} stop still open",
    other: "{count} stops still open",
  },
  "mobile.home.m5.gap.noCost": {
    one: "{count} record has no cost",
    other: "{count} records have no cost",
  },
  "mobile.home.m5.gap.nothingDue": "No PMs due in this period",
  "mobile.home.m5.gap.noEvents": "Nothing recorded in this period",
  "mobile.home.m5.gap.mixedUnits": "Parts use different units",
  "mobile.home.m5.gap.history": "Not enough history for this period",
  "mobile.home.m5.gap.future": "This period hasn’t started",
  "mobile.home.m5.gap.empty": "This period has no dates",
  "mobile.home.m5.approvals.title": "Purchases to approve",
  "mobile.home.m5.approvals.quiet": "No purchases waiting for you",
  "mobile.home.m5.approvals.failed": "Couldn’t load purchases to approve",
  "mobile.home.m5.approvals.partial":
    "More may be waiting. This list stopped early.",
  "mobile.home.m5.stores.title": "Parts needing attention",
  "mobile.home.m5.stores.failed": "Couldn’t load parts needing attention",
  "mobile.home.m5.stores.quiet": "No shortages, picks or deliveries",
  "mobile.home.m5.stores.jobs": {
    one: "{count} work order affected",
    other: "{count} work orders affected",
  },
  "mobile.home.m5.stores.stockouts": "Out of stock",
  "mobile.home.m5.stores.low": "Low stock",
  "mobile.home.m5.stores.short": "Short for a work order",
  "mobile.home.m5.stores.available": "{amount} {unit} available",
  "mobile.home.m5.stores.minimum": "minimum {amount}",
  "mobile.home.m5.stores.today": {
    one: "{count} work order needs it today",
    other: "{count} work orders need it today",
  },
  "mobile.home.m5.stores.due": "Delivery due {day}",
  "mobile.home.m5.stores.undated": "On order, no delivery date",
  "mobile.home.m5.stores.notOrdered": "Not on order",
  "mobile.home.m5.stores.kits": "To pick today",
  "mobile.home.m5.stores.lines": {
    one: "{count} part to pick",
    other: "{count} parts to pick",
  },
  "mobile.home.m5.stores.lineShort": {
    one: "{count} short",
    other: "{count} short",
  },
  "mobile.home.m5.stores.receipts": "Deliveries to receive",
  "mobile.home.m5.crew.next": "{count} next",
  "mobile.home.m5.crew.blocked": "{count} blocked",
  "mobile.home.m5.blocked.title": "{crew}: blocked work",
  "mobile.home.m5.blocked.quiet": "No blocked work orders",
  "mobile.home.m5.blocked.failed": "Couldn’t load blocked work",
  "mobile.home.m5.blocked.onHold": "On hold",
  "mobile.home.m5.blocked.notReady": "Not ready: {checks}",
  "mobile.home.m5.blocked.late": "Late",
  "mobile.home.m5.blocked.complete": "Complete",
  "mobile.home.m5.admin.title": "Site summary",
  "mobile.home.m5.admin.work": "Open work",
  "mobile.home.m5.admin.maintenance": "PMs needing attention",
  "mobile.home.m5.admin.stock": "Low stock",
  "mobile.home.m5.admin.backlog": "Backlog",
  "mobile.home.m5.admin.unknown": "Not loaded",
  "mobile.home.m5.links.title": "Go to",
  "mobile.home.m5.links.unread": "{name}, {count} new",
  "mobile.home.m5.links.requests": "Requests to review",
  "mobile.home.m5.links.conflicts": "Conflicts to review",
  "mobile.home.m5.links.people": "People and roles",
  "mobile.home.m5.links.sites": "Site settings",
  "mobile.home.m5.links.inbox": "Inbox",
  "mobile.home.m5.widgets.unnamed": "Widget",
  "mobile.home.m5.widgets.loading": "Loading",
  "mobile.home.m5.widgets.failed": "Couldn’t load this widget",
  "mobile.home.m5.widgets.removed":
    "The saved view behind this widget was removed",
  "mobile.home.m5.widgets.unavailable": "You can’t open this chart any more",
  "mobile.home.m5.widgets.listFailed": "Couldn’t load your widgets",
  "mobile.home.m5.widgets.openCompliance": "Open PM compliance",
  "mobile.home.m5.widgets.tabs": "Home tabs",
  "mobile.home.m5.widgets.hiddenWarning": "{name}: {warning}",
  "mobile.home.m5.widgets.hiddenTitle": "Off target, not shown above",
  "mobile.home.m5.widgets.layoutFailed":
    "Couldn’t load your layout. Widgets are in their usual order.",
  "mobile.home.m5.edit.open": "Edit",
  "mobile.home.m5.edit.openSpoken": "Edit Home",
  "mobile.home.m5.edit.title": "Arrange your widgets",
  "mobile.home.m5.edit.scope":
    "Role cards keep their place. Changes apply to your phone.",
  "mobile.home.m5.edit.reset": "Reset",
  "mobile.home.m5.edit.discard": "Discard",
  "mobile.home.m5.edit.save": "Save",
  "mobile.home.m5.edit.saving": "Saving…",
  "mobile.home.m5.edit.resumeTitle": "You have unsaved changes to Home",
  "mobile.home.m5.edit.resume": "Resume",
  "mobile.home.m5.edit.up": "Move {name} up",
  "mobile.home.m5.edit.down": "Move {name} down",
  "mobile.home.m5.edit.size": "Size of {name}",
  "mobile.home.m5.edit.compact": "Compact",
  "mobile.home.m5.edit.full": "Full",
  "mobile.home.m5.edit.add": "Add to mobile",
  "mobile.home.m5.edit.addNamed": "Add {name} to mobile",
  "mobile.home.m5.edit.addTitle": "New on desktop",
  "mobile.home.m5.edit.moved": "{name} moved to position {position} of {count}",
  "mobile.home.m5.edit.sizedCompact": "{name} set to Compact",
  "mobile.home.m5.edit.sizedFull": "{name} set to Full",
  "mobile.home.m5.edit.added": "{name} added",
  "mobile.home.m5.edit.resetDone": "Default layout restored. Save to keep it.",
  "mobile.home.m5.edit.discarded": "Layout changes discarded",
  "mobile.home.m5.edit.saved": "Home layout saved",
  "mobile.home.m5.edit.changed":
    "Home changed on another device. Load the latest layout to keep editing. Your unsaved changes here will be lost.",
  "mobile.home.m5.edit.reload": "Load latest",
  "mobile.home.m5.edit.failed": "Couldn’t save. Your changes are still here.",
  "mobile.home.m5.edit.draftFailed":
    "Couldn’t keep a draft. Save before you leave Home.",
  "mobile.home.m5.edit.offline": "Connect to Hum to edit Home.",
  "mobile.home.m5.start.own": "My Home",
  "mobile.home.m5.start.spoken": "Home layout, {name}",
  "mobile.home.m5.start.notChosen": "No layout chosen yet",
  "mobile.home.m5.start.phoneTitle": "This phone opens with",
  "mobile.home.m5.start.shared": "Same as your other devices",
  "mobile.home.m5.start.siteTitle": "Layouts from your site",
  "mobile.home.m5.start.siteScope":
    "Using one of these changes Home on all your devices. Your own layouts stay.",
  "mobile.home.m5.start.chooseTitle": "Choose how Home opens",
  "mobile.home.m5.start.current": "Home opens with this layout",
  "mobile.home.m5.start.preview": "Preview",
  "mobile.home.m5.start.previewNamed": "Preview {name}",
  "mobile.home.m5.start.previewClose": "Close preview",
  "mobile.home.m5.start.previewCloseNamed": "Close preview of {name}",
  "mobile.home.m5.start.previewTitle": "Preview of {name}",
  "mobile.home.m5.start.use": "Use this",
  "mobile.home.m5.start.useNamed": "Use {name}",
  "mobile.home.m5.start.useOwn": "Use my own layout on all devices",
  "mobile.home.m5.start.saved": "This phone now opens with {name}",
  "mobile.home.m5.start.savedShared":
    "This phone now opens the same layout as your other devices",
  "mobile.home.m5.start.adopted": "Home now opens with {name}",
  "mobile.home.m5.start.failed": "That didn’t save. Try again.",
  "mobile.home.m5.start.gone": "That layout is no longer available.",
  "mobile.home.m5.start.changed":
    "This layout was updated. Check it, then choose again.",
  "mobile.home.m5.start.phoneKept":
    "Your other devices changed, but this phone didn’t. Try again.",
  "mobile.home.m5.start.loadFailed": "Couldn’t load your Home layouts",
  "mobile.home.m5.start.layoutFailed": "Couldn’t load this layout",
  "mobile.home.m5.start.offline": "Connect to Hum to change how Home opens.",
  "mobile.pms.previewAfterOpenOrder":
    "Applies after the open work order, due {date}",
  "mobile.estimate.none": "None",
  "mobile.estimate.parts": "Reserved parts, {amount}",
  "mobile.estimate.hours": "Labour hours {hours}, not in this amount",
  "mobile.estimate.noParts": "No parts reserved yet",
  "mobile.estimate.unpriced": {
    one: "{count} reserved part has no price, so it isn’t counted.",
    other: "{count} reserved parts have no price, so they aren’t counted.",
  },
  "mobile.estimate.use": "Use it",
  "mobile.estimate.offline": "No signal since {time}",
  "mobile.estimate.wait": "What you save here goes when you’re back.",
  "mobile.estimate.asOf": "As of {time}, before the signal went.",
  "mobile.estimate.save": "Save on this phone",
  "mobile.estimate.invalid":
    "Enter an amount from 0 to 9,999,999,999.99 with up to two decimal places.",
  "mobile.estimate.changed":
    "The estimated cost changed. Close and reopen to see it.",
  "mobile.estimate.unavailable": "The reserved parts total is unavailable.",
  "mobile.work-orders.otherCost.open": "Add other cost",
  "mobile.work-orders.otherCost.title": "Other cost",
  "mobile.work-orders.otherCost.close": "Close",
  "mobile.work-orders.WorkOrdersScreen.more": "More",
  "mobile.work-orders.otherCost.add": "Add",
  "mobile.work-orders.otherCost.description": "What was it for?",
  "mobile.work-orders.otherCost.amount": "Amount ({currency})",
  "mobile.work-orders.otherCost.category": "Category",
  "mobile.work-orders.otherCost.choose": "Choose a category",
  "mobile.work-orders.otherCost.receipt": "Receipt (optional)",
  "mobile.work-orders.otherCost.takePhoto": "Take photo",
  "mobile.work-orders.otherCost.retake": "Retake",
  "mobile.work-orders.otherCost.remove": "Remove photo",
  "mobile.work-orders.otherCost.preview": "Receipt photo preview",
  "mobile.work-orders.otherCost.receiptQueued": "Receipt queued",
  "mobile.work-orders.otherCost.receiptUnavailable":
    "This work order can no longer take a receipt. You can remove the photo.",
  "mobile.work-orders.otherCost.offline":
    "No signal. This phone sends your cost when it reconnects.",
  "mobile.work-orders.otherCost.invalid":
    "Enter a description, an amount with up to two decimal places, and a category.",
  "mobile.work-orders.otherCost.unavailable":
    "This cost can’t be added with the current work order or category.",
  "mobile.work-orders.otherCost.failed":
    "Hum couldn’t queue your cost. Tap Add to try again.",
  "mobile.work-orders.otherCost.queued": "Other cost queued",
  "mobile.inbox.notifications.waitingHeading": "Waiting for you",
  "mobile.inbox.notifications.feedHeading": "Notifications",
  "mobile.inbox.notifications.requests": "Requests",
  "mobile.inbox.notifications.conflicts": "Conflicts and review",
  "mobile.inbox.notifications.waitingLine": "{count} waiting · oldest {age}",
  "mobile.inbox.notifications.needReview": {
    one: "{count} needs review",
    other: "{count} need review",
  },
  "mobile.inbox.notifications.nothingToReview": "Nothing to review",
  "mobile.inbox.notifications.ageMinutes": "{count} min",
  "mobile.inbox.notifications.ageHours": "{count} h",
  "mobile.inbox.notifications.ageDays": "{count} d",
  "mobile.inbox.notifications.today": "Today",
  "mobile.inbox.notifications.earlier": "Earlier",
  "mobile.inbox.notifications.filterAll": "All",
  "mobile.inbox.notifications.filterUnread": "Unread",
  "mobile.inbox.notifications.filterMentions": "Mentions",
  "mobile.inbox.notifications.filterLabel": "Show notifications",
  "mobile.inbox.notifications.markAllRead": "Mark all read",
  "mobile.inbox.notifications.markRead": "Mark read",
  "mobile.inbox.notifications.markedRead": "Marked read.",
  "mobile.inbox.notifications.updatesLatest":
    "{count} updates · latest: {what}",
  "mobile.inbox.notifications.updatesWithin": "{count} updates within {span}",
  "mobile.inbox.notifications.minutes": {
    one: "{count} minute",
    other: "{count} minutes",
  },
  "mobile.inbox.notifications.hum": "Hum",
  "mobile.inbox.notifications.whoRole": "{name}, {role}",
  "mobile.inbox.notifications.unread": "Unread",
  "mobile.inbox.notifications.showUpdates": "Show the updates",
  "mobile.inbox.notifications.hideUpdates": "Hide the updates",
  "mobile.inbox.notifications.nounWorkOrder": "Work order",
  "mobile.inbox.notifications.nounFlag": "Equipment flag",
  "mobile.inbox.notifications.nounDocument": "Document",
  "mobile.inbox.notifications.nounRequest": "Request",
  "mobile.inbox.notifications.nounAsset": "Asset",
  "mobile.inbox.notifications.nounLocation": "Location",
  "mobile.inbox.notifications.nounPm": "PM",
  "mobile.inbox.notifications.emptyMentions": "No mentions yet",
  "mobile.inbox.notifications.noUnread": "No unread notifications",
  "mobile.inbox.notifications.showAll": "Show all notifications",
  "mobile.inbox.notifications.mentionsHint":
    "You’ll see messages that mention you here.",
  "mobile.inbox.notifications.readHint":
    "You’ve read the notifications in this list.",
  "mobile.inbox.notifications.emptyTitle": "You’re up to date",
  "mobile.inbox.notifications.emptyBody":
    "Work assigned to you, mentions and changes to your work orders show here.",
  "mobile.inbox.notifications.offline":
    "Showing what this phone had at {time}. New notifications come when it reconnects.",
  "mobile.inbox.notifications.offlineNothingSaved":
    "New notifications come when it reconnects.",
  "mobile.inbox.notifications.loadFailedTitle": "Couldn’t load notifications",
  "mobile.inbox.notifications.errorBody": "Showing the ones this phone saved.",
  "mobile.inbox.notifications.tryAgain": "Try again",
  "mobile.inbox.notifications.snackbar":
    "Couldn’t refresh. Showing what this phone saved.",
  "mobile.inbox.notifications.loading": "Loading notifications",
  "mobile.inbox.notifications.fetchingTitle": "{code} isn’t on this phone yet",
  "mobile.inbox.notifications.fetchingBody":
    "Hum is fetching it. It opens here by itself when it arrives.",
  "mobile.inbox.notifications.fetchingPill": "Fetching · {code}",
  "mobile.inbox.notifications.fetchingWord": "Fetching",
  "mobile.inbox.notifications.backToInbox": "Back to Inbox",
  "mobile.inbox.notifications.inbox": "Inbox",
  "mobile.push.channel": "Notifications",
  "mobile.meters.duePointShift": "Due {before} → {after}",
  "mobile.meters.meters": "Meters",
  "mobile.meters.add": "Add meter",
  "mobile.meters.edit": "Edit meter",
  "mobile.meters.recordMany": "Record readings",
  "mobile.meters.readingsSheet": "Readings",
  "mobile.meters.lastConfirmed": "Last confirmed",
  "mobile.meters.forecast": "Forecast",
  "mobile.meters.flagAt": "Flag at",
  "mobile.meters.multiple": "{multiple} ×",
  "mobile.meters.hours": "Hours",
  "mobile.meters.counter": "Counter",
  "mobile.meters.kindUnit": "{kind} · {unit}",
  "mobile.meters.hourUnit": "hr",
  "mobile.meters.numberUnit": "{value} {unit}",
  "mobile.meters.rate": "{reading} a day",
  "mobile.meters.readingWhen": "{reading} · {when}",
  "mobile.meters.averageLabel": "Average use per day, last 30 days",
  "mobile.meters.noForecast": "No forecast",
  "mobile.meters.noForecastYet": "No forecast yet",
  "mobile.meters.justNow": "Just now",
  "mobile.meters.noForecastHelp":
    "A forecast needs two confirmed readings in the last 30 days.",
  "mobile.meters.noForecastShortSpan":
    "A forecast needs readings at least a day apart in the last 30 days.",
  "mobile.meters.noPM": "No PM uses this meter yet",
  "mobile.meters.needsCheck": {
    one: "1 reading to check",
    other: "{count} readings to check",
  },
  "mobile.meters.checkReading": "Check reading",
  "mobile.meters.confirm": "Confirm reading",
  "mobile.meters.confirmShort": "Confirm",
  "mobile.meters.reset": "Record rollover or replacement",
  "mobile.meters.resetTitle": "Rollover or replacement",
  "mobile.meters.needsCheckBody":
    "{reading} on {when} {reason}. It’s saved. Hum leaves it out of the forecast and due points until someone confirms it or records a rollover or replacement.",
  "mobile.meters.needsCheckBodyHigh":
    "{reading} on {when} {reason}. It’s saved. Hum leaves it out of the forecast and due points until someone confirms it or corrects it.",
  "mobile.meters.checkRoles":
    "A Team lead, Planner or Supervisor can confirm it.",
  "mobile.meters.checkOffline": "Checking a reading needs a connection.",
  "mobile.meters.useChart": "Use per day · Last 30 days",
  "mobile.meters.earlier": "Previous reading on chart",
  "mobile.meters.later": "Next reading on chart",
  "mobile.meters.excluded": "Flagged · Excluded from forecast",
  "mobile.meters.chartAverage": "avg {value} a day",
  "mobile.meters.chartFlaggedOutline":
    "The flagged reading. Not counted until someone checks it.",
  "mobile.meters.readings": "Readings",
  "mobile.meters.filters": "Reading filters",
  "mobile.meters.all": "All",
  "mobile.meters.toCheck": "To check {count}",
  "mobile.meters.voidCount": "Void {count}",
  "mobile.meters.typed": "Typed",
  "mobile.meters.scanned": "Scanned",
  "mobile.meters.scannedAt": "Scanned {time}",
  "mobile.meters.route": "Route checkpoint",
  "mobile.meters.sensor": "Sensor",
  "mobile.meters.api": "API",
  "mobile.meters.confirmedBy": "Flagged, confirmed by {name} {when}",
  "mobile.meters.voidBy": "Void · {name}: {reason}",
  "mobile.meters.voidReading": "Void reading…",
  "mobile.meters.showActivity": "Show in Activity",
  "mobile.meters.readingActions": "Actions for {reading}",
  "mobile.meters.thisReading": "This reading",
  "mobile.meters.beforeIt": "Last confirmed before it",
  "mobile.meters.readingMeta": "{when} · {name} · {source}",
  "mobile.meters.useSince": "{meta} · {use}",
  "mobile.meters.voidTitle": "Void reading",
  "mobile.meters.voidShort": "Void",
  "mobile.meters.voidBody":
    "It stays in the history, struck through, with who voided it, when and why. It’s never deleted. It counts for nothing: new readings compare with the last confirmed reading that isn’t void, and the forecast and due points are worked out again.",
  "mobile.meters.reason": "Reason",
  "mobile.meters.reasonHelp": "Required. Everyone who opens the meter sees it.",
  "mobile.meters.activityNote": "Goes in Activity and the audit trail.",
  "mobile.meters.kind": "Kind",
  "mobile.meters.unit": "Unit",
  "mobile.meters.skip": "Leave blank to skip",
  "mobile.meters.lastLine": "Last confirmed {reading} · {when}",
  "mobile.meters.delta": "{value} since {date}",
  "mobile.meters.taken": "Taken now, {when}. Readings are added, never edited.",
  "mobile.meters.saveShort": "Save {count}",
  "mobile.meters.save": "Save",
  "mobile.meters.record": "Record",
  "mobile.meters.numberError": "Use numbers only, like 14,298.",
  "mobile.meters.recordFailed":
    "Couldn’t save. Nothing was saved, and what you typed is still here. Try Save again.",
  "mobile.meters.confirmFailed":
    "Couldn’t confirm this reading. Try Confirm reading again.",
  "mobile.meters.rolloverFailed":
    "Couldn’t record the rollover. What you typed is still here. Try Record rollover again.",
  "mobile.meters.replacementFailed":
    "Couldn’t record the replacement. What you typed is still here. Try Record replacement again.",
  "mobile.meters.voidFailed":
    "Couldn’t void this reading. Your reason is still here. Try Void reading again.",
  "mobile.meters.meterFailed":
    "Couldn’t save this meter. What you typed is still here.",
  "mobile.meters.meterChanged":
    "This meter has readings now. Its kind and unit stay fixed.",
  "mobile.meters.readingChanged":
    "This reading has changed. Check the current readings before trying again.",
  "mobile.meters.unknown":
    "Hum couldn’t verify the save. Refresh the readings before trying again. What you typed stays here.",
  "mobile.meters.unknownAdd":
    "Hum couldn’t verify whether it added this meter. Check the meter list before adding it again.",
  "mobile.meters.lower": "Lower than the last confirmed reading ({last})",
  "mobile.meters.lowerShort": "Lower than the last confirmed reading",
  "mobile.meters.lowerBodyShort": "is lower than the last confirmed reading",
  "mobile.meters.lowerBody":
    "is lower than the last confirmed reading ({last})",
  "mobile.meters.counterNext":
    "If the meter was replaced or rolled over, a Team lead, Planner or Supervisor records that next.",
  "mobile.meters.highUse":
    "{change} in {days}. More than {multiple} × the usual {average} a day",
  "mobile.meters.highUseShort": "More than {multiple} × the usual use per day",
  "mobile.meters.highUseBody":
    "implies more than {multiple} × the usual use per day",
  "mobile.meters.hoursLimit":
    "{change} in {days}. An hour meter can’t run more than 24 hours a day",
  "mobile.meters.hoursLimitShort":
    "An hour meter can’t run more than 24 hours a day",
  "mobile.meters.hoursLimitBody": "implies more than 24 hours a day",
  "mobile.meters.days": { one: "1 day", other: "{value} days" },
  "mobile.meters.lessThanDay": "less than a day",
  "mobile.meters.flagStillSaves":
    "It still saves. Hum leaves it out of the forecast until a Team lead, Planner or Supervisor checks it.",
  "mobile.meters.provisional":
    "Checked on this phone. Hum checks again when it uploads, and that check counts.",
  "mobile.meters.rollover": "Rollover",
  "mobile.meters.replacement": "Replacement",
  "mobile.meters.rolloverHelp":
    "The counter passed its highest number and started again.",
  "mobile.meters.replacementHelp":
    "A new meter was fitted, or the old one was reset.",
  "mobile.meters.oldFinal": "Old meter’s final reading",
  "mobile.meters.oldFinalHelp": "At least the last confirmed, {value}",
  "mobile.meters.newStart": "New meter’s start reading",
  "mobile.meters.newStartHelp": "Usually 0",
  "mobile.meters.changedWhen": "When it changed",
  "mobile.meters.changedWhenHelp": "YYYY-MM-DD HH:MM",
  "mobile.meters.resetAtError":
    "Enter a time on or after the last confirmed reading.",
  "mobile.meters.resetFinalError":
    "Enter a final reading at least as high as the last confirmed reading.",
  "mobile.meters.resetStartError": "Enter zero or a positive reading.",
  "mobile.meters.resetReadings": "{old} → {start}",
  "mobile.meters.whatHappened": "What happened?",
  "mobile.meters.reallyReads": "The meter really reads {value}",
  "mobile.meters.reallyReadsHelp":
    "Confirm. New readings compare with it, and it counts for the forecast and due points.",
  "mobile.meters.rolledOver": "It rolled over or was replaced",
  "mobile.meters.rolledOverHelp":
    "Record the old final and the new start reading.",
  "mobile.meters.whatChanges": "What changes",
  "mobile.meters.useAcross": "Use across the change",
  "mobile.meters.theReading": "The {value} reading",
  "mobile.meters.countsNew": "Counts, on the new meter",
  "mobile.meters.stillWaiting": "The reading still needs checking.",
  "mobile.meters.duePoints": "Due points",
  "mobile.meters.dueShift":
    "Every due point on this meter moves by the same amount.",
  "mobile.meters.name": "Name",
  "mobile.meters.nameExample": "For example, Run hours",
  "mobile.meters.nameError": "Give the meter a name.",
  "mobile.meters.unitError": "Give the meter a unit.",
  "mobile.meters.flagAtError": "Enter a multiple greater than zero.",
  "mobile.meters.hourUnitHelp": "Hours meters always use hr.",
  "mobile.meters.startingReading": "Starting reading (optional)",
  "mobile.meters.kindLocked":
    "Kind and unit stay fixed once the meter has readings.",
  "mobile.meters.flagAtSettingHelp":
    "Hum flags a reading when daily use is more than this many times the 30-day average. Hum skips this check when there’s no forecast or the average is zero.",
  "mobile.meters.adminSets": "An Admin sets this",
  "mobile.meters.noMeters": "No meters on this asset",
  "mobile.meters.noMetersEditor":
    "Add a meter to track run hours or counts. PMs can then fall due on a reading.",
  "mobile.meters.noMetersReader": "A Planner or Storekeeper can add one.",
  "mobile.meters.noReadings": "No readings yet",
  "mobile.meters.noConfirmed": "No confirmed reading yet",
  "mobile.meters.loading": "Loading readings",
  "mobile.meters.offlineBody": "Connect to Hum to load readings.",
  "mobile.meters.loadFailedTitle": "Couldn’t load readings",
  "mobile.meters.offlineSaved": "Saved {when}",
  "mobile.meters.tryAgain": "Try again",
  "mobile.meters.refreshFailed":
    "Couldn’t refresh. Showing the last readings this device saved.",
  "mobile.meters.noFlagged": "No readings to check",
  "mobile.meters.noVoids": "No void readings",
  "mobile.meters.showAll": "Show all readings",
  "mobile.meters.lateEntry": "Late entry · {reason}",
  "mobile.meters.held": "Waiting for a Supervisor · guest access ended",
  "mobile.meters.lateRetired": "Sent after the asset retired",
  "mobile.meters.lateAccess": "Sent after access ended",
  "mobile.meters.lateClosed": "Sent after the PM closed",
  "mobile.meters.lateCancelled": "Sent after the PM was cancelled",
  "mobile.meters.lateCompleted": "Sent after the PM was completed",
  "mobile.meters.lateSignedOff": "Sent after sign-off",
  "mobile.meters.savedToast": {
    one: "1 reading saved on this phone",
    other: "{count} readings saved on this phone",
  },
  "mobile.meters.savedToastBody": {
    one: "No signal. It uploads when you’re back online.",
    other: "No signal. They upload when you’re back online.",
  },
  "mobile.meters.savedSnackbar": {
    one: "1 reading saved on this phone. It uploads when you’re back online.",
    other:
      "{count} readings saved on this phone. They upload when you’re back online.",
  },
  "mobile.meters.dash": "—",
  "mobile.pms.copy.linkedInstruction": "Linked from another PM",
  "mobile.pms.copy.linkedInstructionApproved": "Approved v{number}",
  "mobile.pms.copy.linkedInstructionFrom": "Linked from {source}",
  "mobile.pms.copy.title": "PMs",
  "mobile.pms.copy.back": "PMs",
  "mobile.pms.copy.newPm": "New PM",
  "mobile.pms.copy.workOrderBack": "Work order",
  "mobile.pms.copy.cancel": "Cancel",
  "mobile.pms.copy.close": "Close",
  "mobile.pms.copy.editPm": "Edit PM",
  "mobile.pms.copy.search": "Search PMs or assets",
  "mobile.pms.copy.filterLabel": "Schedule state",
  "mobile.pms.copy.filters.allStates": "All states",
  "mobile.pms.copy.filters.on": "On",
  "mobile.pms.copy.filters.paused": "Paused",
  "mobile.pms.copy.filters.switched_off": "Switched off",
  "mobile.pms.copy.filters.ended": "Ended",
  "mobile.pms.copy.stateKinds.next_due": "Next due",
  "mobile.pms.copy.stateKinds.awaiting_completion": "Awaiting completion",
  "mobile.pms.copy.stateKinds.not_scheduled": "Not scheduled",
  "mobile.pms.copy.stateKinds.paused": "Paused",
  "mobile.pms.copy.stateKinds.switched_off": "Switched off",
  "mobile.pms.copy.stateKinds.ended": "Ended",
  "mobile.pms.copy.outcomes.on_time": "On time",
  "mobile.pms.copy.outcomes.early": "Early",
  "mobile.pms.copy.outcomes.late": "Late",
  "mobile.pms.copy.outcomes.overdue": "Overdue",
  "mobile.pms.copy.outcomes.skipped": "Skipped",
  "mobile.pms.copy.outcomes.paused": "Paused",
  "mobile.pms.copy.outcomes.switched_off": "Switched off",
  "mobile.pms.copy.dueFirst": "Due first",
  "mobile.pms.copy.dueFirstLabel": "Sort assets by next due date",
  "mobile.pms.copy.due": "Due {day}",
  "mobile.pms.copy.afterCompletion": "After completion",
  "mobile.pms.copy.switchedOffImported": "Imported switched off for review",
  "mobile.pms.copy.endedRetired": "Asset retired, no more work",
  "mobile.pms.copy.notScheduled": "Not scheduled yet",
  "mobile.pms.copy.every": {
    one: "Every day",
    other: "Every {count} days",
  },
  "mobile.pms.copy.days": {
    one: "{count} day",
    other: "{count} days",
  },
  "mobile.pms.copy.noCyclesYet": "No cycles yet",
  "mobile.pms.copy.weekBand": "Same asset · {range}",
  "mobile.pms.copy.unknownAsset": "Asset not on this phone",
  "mobile.pms.copy.count": {
    one: "{count} PM",
    other: "{count} PMs",
  },
  "mobile.pms.copy.emptyTitle": "No PMs at {site}",
  "mobile.pms.copy.emptyBody":
    "PMs make preventive work orders on a schedule. A Planner or Supervisor sets them up.",
  "mobile.pms.copy.emptyBodyBuild":
    "PMs make preventive work orders on a schedule. Add the first one for an asset.",
  "mobile.pms.copy.noMatchTitle": "No PMs match “{query}”",
  "mobile.pms.copy.noStateTitle": "No PMs are {state}",
  "mobile.pms.copy.noMatchBody":
    "Search looks at PM titles and numbers, and asset names and codes.",
  "mobile.pms.copy.resetSearch": "Reset search",
  "mobile.pms.copy.failedTitle": "PMs didn’t load",
  "mobile.pms.copy.failedBody": "Hum didn’t answer. Try again in a moment.",
  "mobile.pms.copy.tryAgain": "Try again",
  "mobile.pms.copy.uncachedTitle": "Connect to load PMs",
  "mobile.pms.copy.uncachedBody":
    "This phone hasn’t saved this site’s PMs yet. They load by themselves when you’re back online.",
  "mobile.pms.copy.savedOffline": "No connection. Showing saved PMs.",
  "mobile.pms.copy.savedFailed": "Couldn’t refresh. Showing saved PMs.",
  "mobile.pms.copy.notFound": "This PM isn’t on this phone any more.",
  "mobile.pms.copy.nextDue": "Next due",
  "mobile.pms.copy.openWorkOrder": "Open work order",
  "mobile.pms.copy.lastOutcome": "Last outcome",
  "mobile.pms.copy.noneOpen": "None open",
  "mobile.pms.copy.history": "Cycle history",
  "mobile.pms.copy.schedule": "Schedule",
  "mobile.pms.copy.workDefaults": "Work defaults",
  "mobile.pms.copy.trigger": "Trigger",
  "mobile.pms.copy.timeInterval": "Time interval",
  "mobile.pms.copy.interval": "Interval",
  "mobile.pms.copy.mode": "Fixed or floating",
  "mobile.pms.copy.fixed": "Fixed",
  "mobile.pms.copy.floating": "Floating",
  "mobile.pms.copy.fixedLine": "Due dates stay on the calendar",
  "mobile.pms.copy.floatingLine": "The next due date counts from completion",
  "mobile.pms.copy.startDate": "Start date",
  "mobile.pms.copy.leadDays": "Lead days",
  "mobile.pms.copy.tolerance": "Tolerance",
  "mobile.pms.copy.toleranceValue": "{percent}% each side · {days}",
  "mobile.pms.copy.sourceSite": "Site default",
  "mobile.pms.copy.sourcePm": "Set on this PM",
  "mobile.pms.copy.urgency": "Urgency",
  "mobile.pms.copy.estimatedHours": "Estimated hours",
  "mobile.pms.copy.hours": "{hours} h",
  "mobile.pms.copy.defaultCrew": "Default crew",
  "mobile.pms.copy.workType": "Work type",
  "mobile.pms.copy.preventive": "Preventive",
  "mobile.pms.copy.preventiveSub": "Preventive · {sub}",
  "mobile.pms.copy.none": "None",
  "mobile.pms.copy.cycle": "Cycle {n}",
  "mobile.pms.copy.cycleDue": "Cycle {n} · due {day}",
  "mobile.pms.copy.openDue": "Due {day} · On-time window {range}",
  "mobile.pms.copy.withOrder": "{text} · {code}",
  "mobile.pms.copy.happenedCompleted": "Completed {day}",
  "mobile.pms.copy.happenedSkipped": "Skipped",
  "mobile.pms.copy.happenedCancelled": "{text} · {code} cancelled",
  "mobile.pms.copy.happenedOverdue":
    "The previous work order was still open. No additional work order was created.",
  "mobile.pms.copy.happenedPaused":
    "Asset not in service. Left out of compliance.",
  "mobile.pms.copy.happenedSwitchedOff":
    "Switched off. No work order was created. Left out of compliance.",
  "mobile.pms.copy.noHistoryTitle": "No cycles recorded yet",
  "mobile.pms.copy.noHistoryBody":
    "Each cycle’s outcome shows here once it ends.",
  "mobile.pms.copy.pausedNote":
    "Paused while {asset} is {state}. Hum makes no new work orders until it’s back in service.",
  "mobile.pms.copy.importedNote":
    "Imported switched off for review. Hum makes no new work orders for this PM.",
  "mobile.pms.copy.switchedOffNote":
    "Switched off. Hum makes no new work orders for this PM.",
  "mobile.pms.copy.switchedOffReasonNote":
    "Hum makes no new work orders for this PM. Switched off: {reason}",
  "mobile.pms.copy.switchedOffReasonNoteBy":
    "Hum makes no new work orders for this PM. Switched off by {name}: {reason}",
  "mobile.pms.copy.accessLost":
    "Your access here changed. You can no longer do that.",
  "mobile.pms.copy.orderArriving":
    "This work order hasn’t reached this phone yet. Open it in a moment.",
  "mobile.pms.copy.uncertainUnread":
    "Hum’s answer didn’t arrive, so this may or may not have happened. When you’re connected, check this PM before you try again.",
  "mobile.pms.copy.endedNote":
    "{asset} is retired. This PM keeps its history and makes no more work.",
  "mobile.pms.copy.afterCompletionNote":
    "The next due date is set when the open work order is completed.",
  "mobile.pms.copy.version": "Version {n}",
  "mobile.pms.copy.skip": "Skip cycle",
  "mobile.pms.copy.skipQuestion": "Skip the cycle due {day}?",
  "mobile.pms.copy.skipQuestionNoDay": "Skip this cycle?",
  "mobile.pms.copy.skipCancels":
    "Skipping cancels {code} with the same reason.",
  "mobile.pms.copy.skipCancelsOpen":
    "Skipping cancels the open work order with the same reason.",
  "mobile.pms.copy.skipNoOrder":
    "No work order is open for this cycle yet. Hum won’t make one.",
  "mobile.pms.copy.skipMissed": "This cycle counts as missed.",
  "mobile.pms.copy.reason": "Reason",
  "mobile.pms.copy.reasonHelp": "Required. It stays in Activity.",
  "mobile.pms.copy.reasonProblems.blank": "Give a reason to skip this cycle.",
  "mobile.pms.copy.reasonProblems.too_long": "Use 500 characters or fewer.",
  "mobile.pms.copy.skipWhy": "Why skip",
  "mobile.pms.copy.skipBecausePaused": "The asset is {state}",
  "mobile.pms.copy.skipOtherReason": "Another reason",
  "mobile.pms.copy.skipPausedNote":
    "Hum records Paused and leaves the cycle out of compliance.",
  "mobile.pms.copy.skipOffline":
    "No connection. The skip saves on this phone and uploads when you’re back online.",
  "mobile.pms.copy.skipSaved": "Skip saved on this phone",
  "mobile.pms.copy.undo": "Undo",
  "mobile.pms.copy.pendingSkip": "Skip of cycle {n}",
  "mobile.pms.copy.pendingKeeps":
    "Until Hum confirms it, the dates and outcome below are the last synced ones.",
  "mobile.pms.copy.refusedTitle": "Hum didn’t skip this cycle",
  "mobile.pms.copy.refused.pm_cycle_changed":
    "The cycle moved on or the PM was switched off before your skip arrived.",
  "mobile.pms.copy.refused.pm_asset_retired":
    "The asset was retired before your skip arrived.",
  "mobile.pms.copy.refused.not_allowed":
    "Your role here no longer lets you skip cycles.",
  "mobile.pms.copy.refused.unknown_record":
    "This PM is no longer at this site.",
  "mobile.pms.copy.refused.other": "Hum refused the skip.",
  "mobile.pms.copy.discard": "Discard",
  "mobile.pms.copy.skipSynced": "Synced",
  "mobile.pms.copy.skipMissing": "This PM isn’t on this phone any more.",
  "mobile.pms.copy.savePm": "Save PM",
  "mobile.pms.copy.asset": "Asset",
  "mobile.pms.copy.chooseAsset": "Choose an asset",
  "mobile.pms.copy.titleLabel": "Title",
  "mobile.pms.copy.intervalLabel": "Time interval in days",
  "mobile.pms.copy.intervalHelp": "Whole days, 1 or more",
  "mobile.pms.copy.startHelp": "The first due date is one interval after this.",
  "mobile.pms.copy.daysBlank": "Enter whole days.",
  "mobile.pms.copy.hoursShort": "Hours",
  "mobile.pms.copy.leadHelp": "Whole days, 0 to {max}",
  "mobile.pms.copy.leadHelpNoMax": "Whole days, shorter than the interval",
  "mobile.pms.copy.subType": "Sub-type",
  "mobile.pms.copy.chooseSubType": "Choose a sub-type",
  "mobile.pms.copy.chooseCrew": "Choose a default crew",
  "mobile.pms.copy.chooseUrgency": "Choose urgency",
  "mobile.pms.copy.hoursHelp": "Optional, for example 2.5",
  "mobile.pms.copy.toleranceSite": "Site default ({percent}%)",
  "mobile.pms.copy.toleranceSiteUnknown": "Site default",
  "mobile.pms.copy.toleranceOwn": "Set for this PM",
  "mobile.pms.copy.tolerancePercent": "Percent each side",
  "mobile.pms.copy.tolerancePercentOnly": "{percent}% each side",
  "mobile.pms.copy.toleranceHelp":
    "A share of the interval each side of the due date, 0 to 99.99",
  "mobile.pms.copy.problems.blank": "Fill this in.",
  "mobile.pms.copy.problems.too_long": "Use 200 characters or fewer.",
  "mobile.pms.copy.problems.not_whole_days": "Use whole days, like 30.",
  "mobile.pms.copy.problems.interval_not_positive": "Use 1 day or more.",
  "mobile.pms.copy.problems.lead_not_shorter":
    "Make the lead days shorter than the interval.",
  "mobile.pms.copy.problems.too_far":
    "That’s further ahead than Hum schedules.",
  "mobile.pms.copy.problems.not_a_date": "Pick a start date.",
  "mobile.pms.copy.problems.not_hours":
    "Give the hours as a number above 0, like 2.5.",
  "mobile.pms.copy.problems.share_out_of_range":
    "Use a percent from 0 to 99.99.",
  "mobile.pms.copy.assetBlank": "Choose the asset this PM is for.",
  "mobile.pms.copy.titleBlank": "Give the PM a title.",
  "mobile.pms.copy.fieldRefused":
    "Hum didn’t accept this. Check it and save again.",
  "mobile.pms.copy.preview": "Schedule preview",
  "mobile.pms.copy.previewFirstDue": "Due",
  "mobile.pms.copy.previewOrderOn": "Work order made",
  "mobile.pms.copy.previewOrderNow": "When you save",
  "mobile.pms.copy.previewWindow": "On time",
  "mobile.pms.copy.previewFollowing": "Next due after that",
  "mobile.pms.copy.previewCurrent": "Current next due",
  "mobile.pms.copy.previewNone":
    "Fill in the interval, start date and lead days to see the schedule.",
  "mobile.pms.copy.previewFailed": "Hum couldn’t work out this schedule.",
  "mobile.pms.copy.connectToSave": "Connect to save this PM",
  "mobile.pms.copy.editsStay": "Your edits stay in this open form.",
  "mobile.pms.copy.saved": "PM saved",
  "mobile.pms.copy.created": "PM added",
  "mobile.pms.copy.changedTitle": "This PM changed while you edited it",
  "mobile.pms.copy.changedBody":
    "Hum’s current values are under Current. Your edits are still in the form. Save PM again to replace them.",
  "mobile.pms.copy.current": "Current",
  "mobile.pms.copy.notAllowed":
    "Your role here no longer lets you set up PMs. Your edits weren’t saved.",
  "mobile.pms.copy.gone": "This PM or its asset is no longer at this site.",
  "mobile.pms.copy.retired": "The asset is retired, so its PMs can’t change.",
  "mobile.pms.copy.unreachable":
    "Couldn’t reach Hum. Your edits stay in this open form.",
  "mobile.pms.copy.saveFailed":
    "Hum didn’t save this PM. Your edits stay in this open form.",
  "mobile.pms.copy.signedOut": "Sign in again to save this PM.",
  "mobile.pms.copy.discardBody": "This PM keeps its saved setup.",
  "mobile.pms.copy.discardNew": "Nothing has been saved yet.",
  "mobile.pms.copy.provenance": "PM",
  "mobile.pms.copy.provenanceNote":
    "This work order keeps the PM version, due date and window it was made with.",
  "mobile.pms.copy.pmLine": "{code} · {title}",
  "mobile.pms.copy.openPm": "Open PM",
  "mobile.pms.copy.cycleDuePoint": "Cycle due",
  "mobile.pms.copy.onTimeWindow": "On-time window",
  "mobile.pms.copy.pmVersion": "PM version",
  "mobile.pms.copy.windowValue": "{from} to {through}",
  "mobile.pms.copy.siteTolerance": "PM tolerance",
  "mobile.pms.copy.siteToleranceHelp":
    "Percent of a PM’s interval each side of its due date that still counts as on time. PMs use this unless they set their own.",
  "mobile.pms.copy.siteToleranceRefused":
    "Your role here no longer lets you change the PM tolerance.",
  "mobile.pms.copy.siteToleranceUnreachable":
    "Couldn’t reach Hum. Save the PM tolerance again when you’re connected.",
  "mobile.pms.copy.siteToleranceFailed":
    "Hum didn’t save the PM tolerance. Try again.",
  "mobile.shell.copy.sheet.programs": "Agents and integrations",
  "mobile.agents.copy.kindFilter.programs": "Agents & integrations",
  "mobile.agents.copy.agentRow.badge": "Agent",
  "mobile.agents.copy.agentRow.integrationBadge": "Integration",
  "mobile.agents.copy.agentRow.serviceAccount":
    "Service account · acts for nobody",
  "mobile.agents.copy.agentRow.actsFor": "Acts for {name} · own key",
  "mobile.agents.copy.agentRow.keyRevoked": "Key revoked",
  "mobile.agents.copy.agentRow.actsForEnded":
    "Acts for {name} · access ended {day}",
  "mobile.agents.copy.agentRow.keyOff": { one: "Key off", other: "Keys off" },
  "mobile.agents.copy.agentRow.keyEnding": "…{lastFour}",
  "mobile.agents.copy.agentRow.noKey": "—",
  "mobile.agents.copy.agentRow.everySite": "{role} · Every site",
  "mobile.agents.copy.agentsEmpty.titleV2":
    "No agents or integrations connected",
  "mobile.agents.copy.agentsEmpty.bodyV2":
    "Add one to give it a role and a key. It can read what that role can and propose changes for a person to confirm.",
  "mobile.agents.copy.agentsEmpty.webV2":
    "Agents and integrations are added on the web.",
  "mobile.agents.copy.agentScreen.loading": "Loading agent",
  "mobile.agents.copy.agentScreen.loadFailed": "Couldn’t load this agent.",
  "mobile.agents.copy.agentScreen.roles": "Roles",
  "mobile.agents.copy.agentScreen.key": "Key",
  "mobile.agents.copy.agentScreen.keyEndingIn": "Key ending in",
  "mobile.agents.copy.agentScreen.issued": "Issued {day}",
  "mobile.agents.copy.agentScreen.issuedBy": "Issued {day} by {name}",
  "mobile.agents.copy.agentScreen.noExpiry": "no expiry",
  "mobile.agents.copy.agentScreen.worksForV2":
    "works for the API and the MCP server",
  "mobile.agents.copy.agentScreen.lastUsed": "Last used {time}",
  "mobile.agents.copy.agentScreen.notUsedYet": "Not used yet",
  "mobile.agents.copy.agentScreen.offUntil":
    "Off until {first}’s access is restored",
  "mobile.agents.copy.agentScreen.revoke": "Revoke key",
  "mobile.agents.copy.agentScreen.revoked":
    "Key revoked · {time} · its calls are refused.",
  "mobile.agents.copy.agentScreen.revokedBy":
    "Key revoked · {name} · {time} · its calls are refused.",
  "mobile.agents.copy.agentScreen.lastActivity": "Last activity",
  "mobile.agents.copy.agentScreen.keyLastUsed": "Key last used",
  "mobile.agents.copy.agentScreen.webOnlyGrantsV2":
    "Agents, integrations, grants and new keys are set on the web.",
  "mobile.agents.copy.onlyAdmin.sites":
    "Only an Admin at {sites} can change {name}’s key.",
  "mobile.agents.copy.onlyAdmin.company":
    "Only a company-level Admin can change {name}’s key.",
  "mobile.agents.copy.onlyAdmin.sitesReadOnly":
    "Only an Admin at {sites} can change {name}’s key and read-only.",
  "mobile.agents.copy.onlyAdmin.companyReadOnly":
    "Only a company-level Admin can change {name}’s key and read-only.",
  "mobile.agents.copy.onlyAdmin.hiddenOne": "1 site you can’t see",
  "mobile.agents.copy.onlyAdmin.hiddenMany": "{count} sites you can’t see",
  "mobile.agents.copy.onlyAdmin.yours": "You’re Admin at {sites}.",
  "mobile.agents.copy.onlyAdmin.listTwo": "{first} and {last}",
  "mobile.agents.copy.onlyAdmin.listMany": "{rest} and {last}",
  "mobile.agents.copy.revokeKey.refused": "revoke this agent’s key",
  "mobile.agents.copy.revokeKey.refusedIntegration":
    "revoke this integration’s key",
  "mobile.agents.copy.readOnly.refused": "change this agent’s read-only",
  "mobile.agents.copy.readOnly.refusedIntegration":
    "change this integration’s read-only",
  "mobile.agents.copy.readOnly.failed": "Hum couldn’t save that. Try again.",
  "mobile.agent-proposals.copy.queue.title": "Agent proposals",
  "mobile.agent-proposals.copy.queue.subV2":
    "What agents and integrations want to change at {site}. Nothing is saved until a person confirms.",
  "mobile.agent-proposals.copy.queue.newChip": "New",
  "mobile.agent-proposals.copy.queue.newWorkOrder": "New work order · {place}",
  "mobile.agent-proposals.copy.queue.meta": "{agent} · {age}",
  "mobile.agent-proposals.copy.queue.emptyTitle": "Nothing to review",
  "mobile.agent-proposals.copy.queue.emptyBodyV2":
    "New proposals show up here and in your Inbox.",
  "mobile.agent-proposals.copy.queue.failed": "Couldn’t load proposals",
  "mobile.agent-proposals.copy.queue.snackbar": "Couldn’t refresh proposals.",
  "mobile.agent-proposals.copy.queue.tryAgain": "Try again",
  "mobile.agent-proposals.copy.block.now": "Now",
  "mobile.agent-proposals.copy.block.proposed": "Proposed",
  "mobile.agent-proposals.copy.block.basedOn": "Proposal was based on",
  "mobile.agent-proposals.copy.block.changed": "Changed",
  "mobile.agent-proposals.copy.block.notChanged":
    "Not changed since the proposal",
  "mobile.agent-proposals.copy.block.alreadyMatches":
    "Already matches the proposal",
  "mobile.agent-proposals.copy.block.keepFor": "For {field} keep:",
  "mobile.agent-proposals.copy.block.keepNow": "{value} (now)",
  "mobile.agent-proposals.copy.block.keepProposed": "{value} (proposed)",
  "mobile.agent-proposals.copy.block.why": "Why:",
  "mobile.agent-proposals.copy.block.sources": {
    one: "{count} source · {list}",
    other: "{count} sources · {list}",
  },
  "mobile.agent-proposals.copy.block.noSources": "No sources given",
  "mobile.agent-proposals.copy.block.noSupport":
    "No support given. Check the change yourself before you confirm.",
  "mobile.agent-proposals.copy.block.noSupportReader": "No support given.",
  "mobile.agent-proposals.copy.block.confirm": "Confirm",
  "mobile.agent-proposals.copy.block.confirmChoices": "Confirm with my choices",
  "mobile.agent-proposals.copy.block.edit": "Edit",
  "mobile.agent-proposals.copy.block.reject": "Reject",
  "mobile.agent-proposals.copy.block.saveAndConfirm": "Save and confirm",
  "mobile.agent-proposals.copy.block.cancel": "Cancel",
  "mobile.agent-proposals.copy.block.marker": "Nothing saved until you confirm",
  "mobile.agent-proposals.copy.block.offline":
    "No connection since {time}. You can read proposals. Confirm, Edit and Reject come back when you reconnect, so a decision is never made on old data.",
  "mobile.agent-proposals.copy.block.edited":
    "Edited · {agent} proposed {value}",
  "mobile.agent-proposals.copy.block.empty": "—",
  "mobile.agent-proposals.copy.block.hours": "{hours} h",
  "mobile.agent-proposals.copy.block.priority": "Priority {p}",
  "mobile.agent-proposals.copy.block.spokenRow":
    "{field}, now {now}, proposed {proposed}",
  "mobile.agent-proposals.copy.block.spokenStale":
    "{field}, now {now}, proposed {proposed}, {status}",
  "mobile.agent-proposals.copy.block.failedTitle":
    "Couldn’t load this proposal",
  "mobile.agent-proposals.copy.block.failedChange":
    "Nothing was changed. Try again, or open {code} to see the record.",
  "mobile.agent-proposals.copy.block.failedCreate":
    "Nothing was created. Try again.",
  "mobile.agent-proposals.copy.block.tryAgain": "Try again",
  "mobile.agent-proposals.copy.decision.confirmed": {
    one: "Confirmed {count} change to {code}",
    other: "Confirmed {count} changes to {code}",
  },
  "mobile.agent-proposals.copy.decision.rejected":
    "Rejected {agent}’s proposal",
  "mobile.agent-proposals.copy.decision.created":
    "Created {code} from {agent}’s proposal",
  "mobile.agent-proposals.copy.decision.open": "Open {code}",
  "mobile.agent-proposals.copy.decision.undo": "Undo",
  "mobile.agent-proposals.copy.decision.newWorkOrder": "New work order",
  "mobile.agent-proposals.copy.decision.newAsset": "New asset",
  "mobile.agent-proposals.copy.decision.newLocation": "New location",
  "mobile.agent-proposals.copy.decision.lateNotSaved":
    "{name}: Hum didn’t save your choice on {agent}’s proposal. If it’s still waiting, try again.",
  "mobile.agent-proposals.copy.decision.lateGone":
    "{name}: {agent}’s proposal isn’t here any more, so nothing was saved.",
  "mobile.agent-proposals.copy.decision.lateUnsure":
    "{name}: The connection dropped, so Hum can’t tell if your choice on {agent}’s proposal was saved. Check the proposal.",
  "mobile.agent-proposals.copy.decision.roleRefused":
    "Your roles here changed, so nothing was saved.",
  "mobile.agent-proposals.copy.decision.undoRefused":
    "{name}: Hum couldn’t undo your choice on {agent}’s proposal. It has changed since, or isn’t here any more.",
  "mobile.agent-proposals.copy.decision.undoTooLate":
    "{name}: It was too late to undo your choice on {agent}’s proposal.",
  "mobile.agent-proposals.copy.decision.undoUnsure":
    "{name}: Hum can’t tell if your choice on {agent}’s proposal was undone. Check the proposal.",
  "mobile.agent-proposals.copy.reject.title": "Reject {agent}’s proposal?",
  "mobile.agent-proposals.copy.reject.reason":
    "Reason · required, {agent} gets this back",
  "mobile.agent-proposals.copy.reject.count": "{length} / {max}",
  "mobile.agent-proposals.copy.reject.keep": "Keep proposal",
  "mobile.agent-proposals.copy.reject.reject": "Reject proposal",
  "mobile.agent-proposals.copy.reject.barReject": "Reject",
  "mobile.agent-proposals.copy.create.suggests":
    "{agent} suggests {urgency}. A person always sets urgency.",
  "mobile.agent-proposals.copy.create.priority": "Priority",
  "mobile.agent-proposals.copy.create.priorityUnset":
    "Set from urgency and criticality",
  "mobile.agent-proposals.copy.create.prioritySaved":
    "This is the priority saved.",
  "mobile.agent-proposals.copy.provenance.confirmed":
    "Proposed by {agent} · confirmed by {name}",
  "mobile.agent-proposals.copy.provenance.edited":
    "Proposed by {agent} · edited by {name}",
  "mobile.agent-proposals.copy.provenance.someone": "someone",
  "mobile.agent-proposals.copy.queue.newAsset": "New asset · {place}",
  "mobile.agent-proposals.copy.queue.newLocation": "New location · {place}",
  "mobile.agent-proposals.copy.triage.words": "{agent}’s words",
  "mobile.agent-proposals.copy.triage.waiting": "Proposal waiting",
  "mobile.agent-proposals.copy.triage.approved":
    "Approved. {code} made from the {request} request, Priority {p}.",
  "mobile.agent-proposals.copy.queue.newRequest": "New request on {place}",
  "mobile.agent-proposals.copy.block.on": "On",
  "mobile.agent-proposals.copy.block.meter": "Meter",
  "mobile.agent-proposals.copy.block.lastReading": "Last reading",
  "mobile.agent-proposals.copy.block.newReading": "New reading",
  "mobile.agent-proposals.copy.block.requestWordsProblem":
    "Say what’s wrong, in up to {max} characters.",
  "mobile.agent-proposals.copy.block.ifFlagged":
    "{flag}. If you confirm it, it’s saved as flagged and doesn’t count towards due points until someone checks it.",
  "mobile.agent-proposals.copy.block.ifFlaggedReader":
    "{flag}. If it’s confirmed, it’s saved as flagged and doesn’t count towards due points until someone checks it.",
  "mobile.agent-proposals.copy.block.returned.role":
    "This was confirmed but not saved: whoever confirmed it can’t make this change here any more. It’s waiting again.",
  "mobile.agent-proposals.copy.block.returned.flag":
    "This was confirmed but not saved: something else changed on the meter first, and Hum now checks this reading differently. It’s waiting again.",
  "mobile.agent-proposals.copy.block.returned.notSaved":
    "This was confirmed but Hum couldn’t save it. It’s waiting again.",
  "mobile.agent-proposals.copy.decision.confirmedReading":
    "Confirmed the reading for {meter} on {code}",
  "mobile.agent-proposals.copy.decision.requestSent": "Request sent to triage",
  "mobile.agent-proposals.copy.decision.openRequest": "Open request",
  "mobile.agent-proposals.copy.decision.requestPaused":
    "Requests are paused for this asset or location, so nothing was sent. Confirm this once they are back on, or reject it.",
  "mobile.agent-proposals.copy.decision.requestPlaceGone":
    "This asset or location was removed or retired, so nothing was sent. You can reject this proposal.",
  "mobile.agent-proposals.copy.decision.returned.role":
    "{name}: {agent}’s proposal wasn’t saved. Your role can’t make this change here any more, so it’s waiting again.",
  "mobile.agent-proposals.copy.decision.returned.flag":
    "{name}: {agent}’s reading wasn’t saved. Something else changed on the meter first, so it’s waiting again. Check it once more.",
  "mobile.agent-proposals.copy.decision.returned.notSaved":
    "{name}: Hum couldn’t save {agent}’s proposal, so it’s waiting again.",
  "mobile.agent-proposals.copy.decision.newRequest": "New request",
  "mobile.agent-proposals.copy.move.plan": "Plan it",
  "mobile.agent-proposals.copy.move.schedule": "Schedule it",
  "mobile.agent-proposals.copy.move.start": "Start it",
  "mobile.agent-proposals.copy.move.hold": "Put it on hold",
  "mobile.agent-proposals.copy.move.resume": "Resume it",
  "mobile.agent-proposals.copy.move.complete": "Complete it",
  "mobile.agent-proposals.copy.move.close": "Close it",
  "mobile.agent-proposals.copy.move.reopen": "Reopen it",
  "mobile.agent-proposals.copy.move.back": "Move it back",
  "mobile.agent-proposals.copy.move.cancel": "Cancel it",
  "mobile.agent-proposals.copy.wait.permit":
    "Waits for the permit or lockout check",
  "mobile.agent-proposals.copy.wait.approval": "Waits for approval",
  "mobile.agent-proposals.copy.wait.newApproval": "Needs a new approval",
  "mobile.agent-proposals.copy.wait.signoff": "Waits for checklist sign-off",
  "mobile.agent-proposals.copy.wait.closeout": "Waits for close-out",
  "mobile.agent-proposals.copy.wait.schedule": "Needs a day and shift",
  "mobile.agent-proposals.copy.wait.media": "Waits for uploads",
  "mobile.agent-proposals.copy.wait.assignment": "Needs an assignment",
  "mobile.agent-proposals.copy.wait.checkpoints":
    "Waits for checkpoint decisions",
  "mobile.agent-proposals.copy.wait.access": "Needs permission",
  "mobile.agent-proposals.copy.wait.changed": "Review the changed status",
  "mobile.agent-proposals.copy.wait.hold": "Check the hold",
  "mobile.agent-proposals.copy.wait.reason": "Needs a reason",
  "mobile.agent-proposals.copy.wait.review": "Review the work order",
  "mobile.agent-proposals.copy.block.chooseStatus": "Choose a status",
  "mobile.agent-proposals.copy.block.chooseHold": "Choose a hold reason",
  "mobile.agent-proposals.copy.block.spokenMove":
    "{field}, from {now} to {proposed}",
  "mobile.agent-proposals.copy.block.canConfirm": "You can confirm now",
  "mobile.agent-proposals.copy.block.tells": "Tells",
  "mobile.agent-proposals.copy.block.tellsYou": "{names}, when you confirm",
  "mobile.agent-proposals.copy.block.tellsOnce": "{names}, once it’s confirmed",
  "mobile.agent-proposals.copy.block.confirmUntil":
    "Can be confirmed until {time}",
  "mobile.agent-proposals.copy.block.editedComment":
    "Edited before it was confirmed",
  "mobile.agent-proposals.copy.block.commentBlank":
    "Enter a value Hum can keep.",
  "mobile.agent-proposals.copy.block.commentTooLong":
    "Use 4,000 characters or fewer.",
  "mobile.agent-proposals.copy.block.returned.mention":
    "This was confirmed but not posted: someone it mentions can’t read the work order any more. It’s waiting again.",
  "mobile.agent-proposals.copy.decision.confirmedComment":
    "Confirmed {agent}’s comment on {code}",
  "mobile.agent-proposals.copy.decision.confirmedCommentEdit":
    "Confirmed {agent}’s edit to its comment on {code}",
  "mobile.agent-proposals.copy.decision.returned.mention":
    "{name}: {agent}’s comment wasn’t posted. Someone it mentions can’t read the work order any more, so it’s waiting again.",
  "mobile.agent-proposals.copy.decision.mentionRefused":
    "Someone this mentions can’t read the work order, so it can’t be posted.",
  "mobile.agent-proposals.copy.decision.notSigned":
    "The checklist isn’t signed off yet.",
  "mobile.agent-proposals.copy.decision.waitingApproval":
    "This work order is waiting for approval.",
  "mobile.agent-proposals.copy.decision.approvalRejected":
    "This work order was rejected. It can’t start until it is approved.",
  "mobile.pms.copy.contents": "PM contents",
  "mobile.pms.copy.checklist": "Checklist",
  "mobile.pms.copy.instructions": "Work instructions",
  "mobile.pms.copy.parts": "Planned parts",
  "mobile.pms.copy.done": "Done",
  "mobile.pms.copy.pmBack": "PM",
  "mobile.pms.copy.checklistRefused":
    "Hum didn’t accept a checklist step. It’s marked in Checklist. Your edits stay in this open form.",
  "mobile.pms.copy.partsRefused":
    "Hum didn’t accept a planned part. It’s marked in Planned parts. Your edits stay in this open form.",
  "mobile.pms.copy.addStep": "Add step",
  "mobile.pms.copy.fromTemplate": "Start from template",
  "mobile.pms.copy.templatesOffline": "Connect to start from a template.",
  "mobile.pms.copy.templatesEmpty": "No checklist templates at this site yet.",
  "mobile.pms.copy.templatesFailed": "Couldn’t load templates. Try again.",
  "mobile.pms.copy.templateTooMany":
    "That template would make more than {max} steps.",
  "mobile.pms.copy.templateAdded": "Added {count} steps from {name}.",
  "mobile.pms.copy.noStepsTitle": "No checklist yet",
  "mobile.pms.copy.noStepsBody":
    "Add steps, or start from a template. Each work order from this PM gets a copy.",
  "mobile.pms.copy.newStep": "New step",
  "mobile.pms.copy.editStep": "Edit step",
  "mobile.pms.copy.stepType": "Step type",
  "mobile.pms.copy.stepLabel": "Step label",
  "mobile.pms.copy.requiredLabel": "Required",
  "mobile.pms.copy.required": "Required",
  "mobile.pms.copy.optional": "Optional",
  "mobile.pms.copy.section": "Section",
  "mobile.pms.copy.sectionHelp":
    "Steps with the same section show together. Leave blank for none.",
  "mobile.pms.copy.noSection": "No section",
  "mobile.pms.copy.minimum": "Minimum",
  "mobile.pms.copy.maximum": "Maximum",
  "mobile.pms.copy.unit": "Unit",
  "mobile.pms.copy.limitsHelp": "Leave a limit blank for none.",
  "mobile.pms.copy.moveUp": "Move up",
  "mobile.pms.copy.moveDown": "Move down",
  "mobile.pms.copy.removeStep": "Remove step",
  "mobile.pms.copy.renameSection": "Section name",
  "mobile.pms.copy.sectionSheet": "Section",
  "mobile.pms.copy.sectionCount": "{count} steps",
  "mobile.pms.copy.stepProblems.blank": "Name the step.",
  "mobile.pms.copy.stepProblems.out_of_range":
    "Use a number between −1,000,000,000,000 and 1,000,000,000,000.",
  "mobile.pms.copy.stepProblems.limits_reversed":
    "Make the maximum at least the minimum.",
  "mobile.pms.copy.stepProblems.reading_only":
    "Only reading steps have limits.",
  "mobile.pms.copy.stepProblems.not_number": "Use a number, or leave it blank.",
  "mobile.pms.copy.stepProblems.titleTooLong": "Use 200 characters or fewer.",
  "mobile.pms.copy.stepProblems.sectionTooLong": "Use 120 characters or fewer.",
  "mobile.pms.copy.stepProblems.unitTooLong": "Use 20 characters or fewer.",
  "mobile.pms.copy.carriedStep.invalid":
    "Hum couldn’t read this checklist. Check its steps and save again.",
  "mobile.pms.copy.carriedStep.too_many_steps":
    "A checklist holds up to 200 steps.",
  "mobile.pms.copy.carriedStep.blank": "Name this step.",
  "mobile.pms.copy.carriedStep.too_long": "A name in this step is too long.",
  "mobile.pms.copy.carriedStep.out_of_range":
    "A limit in this step is out of range.",
  "mobile.pms.copy.carriedStep.limits_reversed":
    "This step’s maximum is below its minimum.",
  "mobile.pms.copy.carriedStep.reading_only": "Only reading steps have limits.",
  "mobile.pms.copy.partName": "Part",
  "mobile.pms.copy.quantity": "Quantity",
  "mobile.pms.copy.addPart": "Add a part",
  "mobile.pms.copy.removePart": "Remove {name}",
  "mobile.pms.copy.removeThisPart": "Remove part",
  "mobile.pms.copy.partsHelp":
    "Up to {max} parts. Each work order from this PM lists them.",
  "mobile.pms.copy.noPartsTitle": "No planned parts",
  "mobile.pms.copy.noPartsBody": "Add the parts this work usually needs.",
  "mobile.pms.copy.carriedPart.invalid":
    "Hum couldn’t read these parts. Check them and save again.",
  "mobile.pms.copy.carriedPart.too_many_parts": "Up to 100 parts.",
  "mobile.pms.copy.carriedPart.part_name_blank": "Name the part.",
  "mobile.pms.copy.carriedPart.too_long": "Use 200 characters or fewer.",
  "mobile.pms.copy.carriedPart.quantity": "Use a quantity above 0.",
  "mobile.pms.copy.saveFirstTitle": "Save this PM first",
  "mobile.pms.copy.saveFirstBody":
    "Work instructions belong to a saved PM. Save PM, then open setup again to add them.",
  "mobile.pms.copy.saveOwn":
    "Work instructions save on their own as soon as an upload or approval finishes. Save PM isn’t needed for them.",
  "mobile.pms.copy.notIssuedTitle": "Not issued until approved",
  "mobile.pms.copy.notIssuedBody":
    "A safety procedure goes to work orders only once a version is approved.",
  "mobile.pms.copy.addInstruction": "Add work instruction",
  "mobile.pms.copy.noInstructionsTitle": "No work instructions yet",
  "mobile.pms.copy.noInstructionsBody":
    "Add a PDF or picture. Each work order from this PM is issued its newest version.",
  "mobile.pms.copy.instructionsOffline":
    "Connect to add or approve work instructions.",
  "mobile.pms.copy.waitingLine": "{state} · Version {n} waiting for approval",
  "mobile.pms.copy.instructionsWaiting": {
    one: "{count} waiting for approval",
    other: "{count} waiting for approval",
  },
  "mobile.pms.copy.instructionAdded": "Work instruction added.",
  "mobile.pms.copy.instructionApproved": "Version {n} approved.",
  "mobile.pms.copy.replacesImported":
    "v{n} replaces safety text imported with this PM. Approving it switches the PM off until someone switches it on again.",
  "mobile.pms.copy.replacesImportedNotPdf":
    "Only a PDF can replace safety text imported with this PM. If you approve v{n}, this PM can’t make work orders.",
  "mobile.pms.copy.issuedNone":
    "No work instructions were issued with this version.",
  "mobile.pms.copy.currentVersion": "Current version",
  "mobile.pms.copy.versionHistory": "Version history",
  "mobile.pms.copy.versionNote":
    "Saving changes creates a new version. The open work order keeps the version it was issued with.",
  "mobile.pms.copy.historyAsideTitle": "Issued versions stay with each order",
  "mobile.pms.copy.historyAsideBody":
    "Open a version to see the checklist, instructions and parts it contained.",
  "mobile.pms.copy.scheduleAndDefaults": "Schedule and defaults",
  "mobile.pms.copy.byAt": "{name} · {when}",
  "mobile.pms.copy.quantityLine": "Quantity {quantity}",
  "mobile.pms.copy.noChecklist": "No checklist",
  "mobile.pms.copy.noParts": "No planned parts",
  "mobile.pms.copy.noVersionsTitle": "No versions yet",
  "mobile.pms.copy.noVersionsBody":
    "Hum records a version each time this PM is saved.",
  "mobile.pms.copy.noConnection": "No connection",
  "mobile.pms.copy.notRefreshed.history": "History didn’t refresh",
  "mobile.pms.copy.notRefreshed.version": "Version didn’t refresh",
  "mobile.pms.copy.notRefreshed.instructions":
    "Work instructions didn’t refresh",
  "mobile.pms.copy.notRefreshed.stale": "PMs didn’t refresh",
  "mobile.pms.copy.showingFrom.stale": "Showing this list from {when}.",
  "mobile.pms.copy.showingFrom.history": "Showing saved versions from {when}.",
  "mobile.pms.copy.showingFrom.version":
    "Showing this version as loaded {when}.",
  "mobile.pms.copy.showingFrom.instructions":
    "Showing work instructions from {when}.",
  "mobile.pms.copy.needsConnectionTitle": "Connect to see this",
  "mobile.pms.copy.needsConnectionBody":
    "It hasn’t loaded on this phone yet. It loads when you’re connected.",
  "mobile.pms.copy.loadFailedTitle": "Couldn’t load this",
  "mobile.pms.copy.loadFailedBody": "Hum didn’t answer. Try again.",
  "mobile.pms.copy.goneList": "You can no longer see PMs at this site.",
  "mobile.pms.copy.goneBody": "You can no longer see this PM at this site.",
  "mobile.pms.copy.issuedVersion": "Issued version",
  "mobile.pms.copy.applyTitle": "Update this work order?",
  "mobile.pms.copy.applyBody":
    "PM saved as version {to}. Keep this order on version {from} or update it to version {to}.",
  "mobile.pms.copy.applyBodyNew":
    "PM saved as version {to}. Keep this order as it is or update it to version {to}.",
  "mobile.pms.copy.orderStatus": "{code} · {status}",
  "mobile.pms.copy.versionChange": "Version {from} → {to}",
  "mobile.pms.copy.keepCurrent": "Keep current version",
  "mobile.pms.copy.updateOrder": "Update work order",
  "mobile.pms.copy.keepsTitle": "Work order keeps its version",
  "mobile.pms.copy.keepsBody":
    "It has already started. Its issued version and instructions stay in place.",
  "mobile.pms.copy.keepsVersion": "Keeps version {n}",
  "mobile.pms.copy.notAllowedKeeps":
    "PM saved. {code} keeps the version it was issued.",
  "mobile.pms.copy.notAllowedKeepsVersion":
    "PM saved. {code} keeps version {n}, the version it was issued.",
  "mobile.pms.copy.applied": "{code} now uses version {n}.",
  "mobile.pms.copy.applyRefusedTitle": "Work order not updated",
  "mobile.pms.copy.applyRefused.started":
    "{code} started while you were deciding, so it keeps its issued version.",
  "mobile.pms.copy.applyRefused.order_changed":
    "This PM’s open work order changed while you were deciding.",
  "mobile.pms.copy.applyRefused.pm_changed":
    "This PM changed again while you were deciding. Save PM again to see its newest version.",
  "mobile.pms.copy.applyRefused.not_allowed":
    "Your role here no longer lets you update work orders.",
  "mobile.pms.copy.applyRefused.unreachable":
    "Couldn’t reach Hum. The work order wasn’t updated.",
  "mobile.pms.copy.applyRefused.failed": "Hum didn’t update the work order.",
  "mobile.pms.copy.orderHasVersion": "{code} has version {n}.",
  "mobile.pms.copy.versionCurrent": "Version {n} · Current",
  "mobile.pms.copy.checklistProblem":
    "A checklist step needs fixing. Open Checklist to see it.",
  "mobile.pms.copy.partsProblem":
    "A planned part needs fixing. Open Planned parts to see it.",
  "mobile.pms.copy.editSection": "Edit section",
  "mobile.pms.copy.openVersion": "View version {n}",
  "mobile.pms.interval.foot":
    "Nothing changes until you approve. Approve saves Version {version} in your name.",
  "mobile.pms.meter.intervalSpoken": "{label}, {unit}",
  "mobile.pms.meter.leadSpoken": "{label}, percent",
  "mobile.pms.meter.every": "Every {reading}",
  "mobile.pms.meter.meterEvery": "{meter} · every {reading}",
  "mobile.pms.meter.startThisCycle": "{reading} · this cycle",
  "mobile.pms.meter.lead": "Lead",
  "mobile.pms.meter.leadShare": "{percent}% ({reading})",
  "mobile.pms.meter.leadBoth": "{days} · {meter}",
  "mobile.pms.meter.readingRange": "{from}–{to}",
  "mobile.pm-drafts.copy.actionName": "{action} {label}",
  "mobile.pm-drafts.copy.save": "Save",
  "mobile.pm-drafts.copy.unreachable":
    "Couldn’t reach Hum. The draft is as it was.",
  "mobile.pm-drafts.copy.invalid":
    "Hum can’t save this value. Check it and try again.",
  "mobile.pm-drafts.copy.notAllowed":
    "Your role here no longer lets you set up PMs. Nothing was saved.",
  "mobile.pm-drafts.copy.documentsFailed":
    "Couldn’t load this asset’s documents. You can still describe the PM in your words.",
  "mobile.pm-drafts.copy.readOnly":
    "Only someone who sets up PMs here can decide on this draft.",
  "mobile.pm-drafts.copy.noPageText": "Hum kept no text for this page.",
  "mobile.pm-drafts.copy.loadingDocuments": "Loading documents",
  "mobile.pm-drafts.copy.loadingDocument": "Loading document",
  "mobile.pm-drafts.copy.marked": "Marked: {quote}. End of marked words.",
  "mobile.pm-drafts.copy.savedTitle": "Drafted by Hum",
  "mobile.pm-compliance.title": "PM compliance",
  "mobile.pm-compliance.lastDays": "Last {count} days",
  "mobile.pm-compliance.chooseDates": "Choose dates",
  "mobile.pm-compliance.dates": "{from} to {to}",
  "mobile.pm-compliance.rangeLabel": "Range: {range}",
  "mobile.pm-compliance.rangeTitle": "Range",
  "mobile.pm-compliance.wholeSite": "whole site",
  "mobile.pm-compliance.siteScope": "{site} · Whole site",
  "mobile.pm-compliance.partOfSite": "part of the site",
  "mobile.pm-compliance.partScope": "{site} · Part of the site",
  "mobile.pm-compliance.filters.crew": "Crew",
  "mobile.pm-compliance.filters.asset": "Asset",
  "mobile.pm-compliance.filters.location": "Location",
  "mobile.pm-compliance.filters.plan": "PM",
  "mobile.pm-compliance.filters.gone": "Not in these dates",
  "mobile.pm-compliance.filters.unread": "Name not loaded",
  "mobile.pm-compliance.filters.allCrews": "All crews",
  "mobile.pm-compliance.filters.allAssets": "All assets",
  "mobile.pm-compliance.filters.allLocations": "All locations",
  "mobile.pm-compliance.filters.allPlans": "All PMs",
  "mobile.pm-compliance.showFirst": "Show first",
  "mobile.pm-compliance.showFirst.headline": "Headline",
  "mobile.pm-compliance.showFirst.timeline": "Timeline",
  "mobile.pm-compliance.showFirst.comparison": "Comparison",
  "mobile.pm-compliance.views.open": "Save this view",
  "mobile.pm-compliance.views.save": "Save view",
  "mobile.pm-compliance.views.saves":
    "Saves the range, the filters and what shows first. Last 7, 30 or 90 days moves with today. Dates you chose stay as they are.",
  "mobile.pm-compliance.views.saved":
    "Saved “{name}”. Open it from Views in Reports.",
  "mobile.pm-compliance.noCrew": "No crew",
  "mobile.pm-compliance.targetAtLeast": "target at least {target}%",
  "mobile.pm-compliance.belowTarget": "Below target",
  "mobile.pm-compliance.onTarget": "On target",
  "mobile.pm-compliance.noTargetSet": "No target set",
  "mobile.pm-compliance.rate": "{rate}%",
  "mobile.pm-compliance.more.summary": {
    one: "{count} on-time cycle short of target",
    other: "{count} on-time cycles short of target",
  },
  "mobile.pm-compliance.howCounted": "How this is counted",
  "mobile.pm-compliance.nothingDueTitle": "No PM cycles fell due",
  "mobile.pm-compliance.nothingDueBody":
    "No PM cycle reached its due point between {from} and {to}, so there is no share to show.",
  "mobile.pm-compliance.leftPaused": {
    one: "{count} cycle was left out because its PM was paused.",
    other: "{count} cycles were left out because their PMs were paused.",
  },
  "mobile.pm-compliance.leftOff": {
    one: "{count} cycle was left out because its PM was switched off.",
    other: "{count} cycles were left out because their PMs were switched off.",
  },
  "mobile.pm-compliance.leftBoth":
    "{count} cycles were left out because their PMs were paused or switched off.",
  "mobile.pm-compliance.cycles": {
    one: "{count} cycle",
    other: "{count} cycles",
  },
  "mobile.pm-compliance.counted": "Counted",
  "mobile.pm-compliance.countedNote": {
    one: "{count} due cycle",
    other: "{count} due cycles",
  },
  "mobile.pm-compliance.leftOut": "Left out",
  "mobile.pm-compliance.leftOutNote": "{cycles}, not in the {due}",
  "mobile.pm-compliance.note.on_time": "Done inside the tolerance window",
  "mobile.pm-compliance.note.early": "Done before the window opened",
  "mobile.pm-compliance.note.overdue":
    "Fell due while the previous work order was still open",
  "mobile.pm-compliance.note.skipped": "Skipped with a reason",
  "mobile.pm-compliance.note.paused":
    "The PM was paused because its asset was not in service",
  "mobile.pm-compliance.note.switched_off": "The PM was switched off",
  "mobile.pm-compliance.crewNote":
    "The PM’s default crew at the due point. Targets apply to the whole site.",
  "mobile.pm-compliance.byAsset": "By asset",
  "mobile.pm-compliance.findAsset": "Find asset or code",
  "mobile.pm-compliance.assetNote":
    "Lowest first · {shown} of {total} assets. Targets apply to the whole site.",
  "mobile.pm-compliance.showAll": "Show all {total} assets",
  "mobile.pm-compliance.noLocation": "No location",
  "mobile.pm-compliance.byLocation": "By location",
  "mobile.pm-compliance.findLocation": "Find location or code",
  "mobile.pm-compliance.locationNote":
    "Lowest first · {shown} of {total} locations, by where each asset is now. Targets apply to the whole site.",
  "mobile.pm-compliance.showAllLocations": "Show all {total} locations",
  "mobile.pm-compliance.byPm": "By PM",
  "mobile.pm-compliance.findPm": "Find PM or ID",
  "mobile.pm-compliance.pmNote":
    "Lowest first · {shown} of {total} PMs. A route counts each checkpoint. Targets apply to the whole site.",
  "mobile.pm-compliance.showAllPms": "Show all {total} PMs",
  "mobile.pm-compliance.rowOnTime": "{onTime} of {due} on time",
  "mobile.pm-compliance.rowLeftOut": "{count} left out",
  "mobile.pm-compliance.off.note": "{pms} · {cycles} left out",
  "mobile.pm-compliance.off.pms": {
    one: "{count} PM",
    other: "{count} PMs",
  },
  "mobile.pm-compliance.off.imported": "Switched off by an import",
  "mobile.pm-compliance.personRole": "{name}, {role}",
  "mobile.pm-compliance.quote": "“{text}”",
  "mobile.pm-compliance.cyclesTitle.due": "Due cycles",
  "mobile.pm-compliance.cyclesTitle.on_time": "On time cycles",
  "mobile.pm-compliance.cyclesTitle.early": "Early cycles",
  "mobile.pm-compliance.cyclesTitle.late": "Late cycles",
  "mobile.pm-compliance.cyclesTitle.overdue": "Overdue cycles",
  "mobile.pm-compliance.cyclesTitle.skipped": "Skipped cycles",
  "mobile.pm-compliance.cyclesTitle.paused": "Paused cycles",
  "mobile.pm-compliance.cyclesTitle.switched_off": "Switched-off cycles",
  "mobile.pm-compliance.cyclesSub": "{cycles} · {group} · {dates}",
  "mobile.pm-compliance.lateNote":
    "Late means done after the tolerance window closed, or still open after it. Late cycles do not count as on time.",
  "mobile.pmHistory.openOrder": "Open work order {code}",
  "mobile.pm-compliance.cyclesFailed": "Couldn’t load these cycles",
  "mobile.pm-compliance.cyclesFailedBody":
    "Nothing was changed. Try again, or go back and open the number again.",
  "mobile.pm-compliance.cyclesOffline": "Connect to Hum to load these cycles.",
  "mobile.pm-compliance.cyclesNone": "No cycles to show for this number.",
  "mobile.pm-compliance.dueOn": "due {date}",
  "mobile.pm-compliance.dueAt": "due at reading {reading}",
  "mobile.pm-compliance.status.lateDone": "Late · done {date}",
  "mobile.pm-compliance.status.lateDoneAfter": {
    one: "Late · done {date}, {count} day after the window closed",
    other: "Late · done {date}, {count} days after the window closed",
  },
  "mobile.pm-compliance.status.lateOpen": "Late · still open",
  "mobile.pm-compliance.status.lateOpenClosed":
    "Late · still open, window closed {date}",
  "mobile.pm-compliance.status.done": "{outcome} · done {date}",
  "mobile.pm-compliance.status.floats":
    "This PM floats from the last completion, so it shows as late, not overdue.",
  "mobile.pm-compliance.status.route":
    "Route checkpoint on {asset}. Counted against that asset, not against the route.",
  "mobile.pm-compliance.loadFailedPill": "Load failed",
  "mobile.pm-compliance.loadFailed": "Couldn’t load PM compliance",
  "mobile.pm-compliance.errorBody":
    "Nothing was changed. The range stays at {range}.",
  "mobile.pm-compliance.offline": "No connection",
  "mobile.pm-compliance.loaded": "Loaded {at}",
  "mobile.pm-compliance.offlineNothing":
    "Connect to Hum to load PM compliance.",
  "mobile.pm-compliance.announce": "{range}: PM compliance {rate}%.",
  "mobile.pm-compliance.announceNothing": "{range}: no PM cycles fell due.",
  "mobile.pm-compliance.accessTitle":
    "You can’t see PM compliance at this site",
  "mobile.pm-compliance.accessBody":
    "Ask an Admin for a role that reads site records.",
  "mobile.pm-compliance.choose.first": "First day",
  "mobile.pm-compliance.choose.last": "Last day",
  "mobile.pm-compliance.choose.apply": "Show these dates",
  "mobile.pm-compliance.choose.useDate": "Use this date",
  "mobile.pm-compliance.choose.missing": "Choose a first and a last day.",
  "mobile.pm-compliance.choose.afterToday": "Choose days no later than today.",
  "mobile.pm-compliance.choose.afterTo":
    "The first day can’t be after the last day.",
  "mobile.pm-compliance.home.detail": {
    one: "{onTime} of {count} due cycle on time",
    other: "{onTime} of {count} due cycles on time",
  },
  "mobile.pm-compliance.home.openReport": "Open report",
  "mobile.pm-recovery.title": "PM work needing attention",
  "mobile.pm-recovery.note": "Open work orders now, whatever the range",
  "mobile.pm-recovery.late": "Late · window closed {date}",
  "mobile.pm-recovery.atRisk": "At risk · window closes {date}",
  "mobile.pm-recovery.upcoming": "Upcoming · window opens {date}",
  "mobile.pm-recovery.lateAt": "Late · window closed at {reading}",
  "mobile.pm-recovery.atRiskAt": "At risk · window closes at {reading}",
  "mobile.pm-recovery.upcomingAt": "Upcoming · window opens at {reading}",
  "mobile.pm-recovery.readingNeeded":
    "Reading needed · window is {from} to {through}",
  "mobile.pm-recovery.dueAt": "due at {reading}",
  "mobile.pm-recovery.lastConfirmed": "last confirmed {reading}",
  "mobile.pm-recovery.missingReading":
    "This meter has no confirmed reading, so Hum can’t tell if the work is late.",
  "mobile.pm-recovery.missingReadingDated":
    "The meter has no confirmed reading. This goes by the date alone.",
  "mobile.pm-recovery.noneTitle": "Nothing needs attention",
  "mobile.pm-recovery.none": "No PM work orders are open.",
  "mobile.pm-recovery.failed": "Couldn’t load PM work needing attention",
  "mobile.pm-recovery.failedBody": "Nothing was changed.",
  "mobile.pm-recovery.offlineBody": "Connect to Hum to load this list.",
  "mobile.pm-recovery-plan.edit": "Edit PM",
  "mobile.pm-recovery-plan.reviewTitle": "Review",
  "mobile.pm-recovery-plan.title": "Suggested plan",
  "mobile.pm-recovery-plan.note":
    "Open PM work by priority. Nothing changes until a Planner confirms.",
  "mobile.pm-recovery-plan.week": "Week to plan",
  "mobile.pm-recovery-plan.thisWeek": "This week",
  "mobile.pm-recovery-plan.nextWeek": "Next week",
  "mobile.pm-recovery-plan.none": "No PM work is waiting to be scheduled.",
  "mobile.pm-recovery-plan.noneFit": "No work fits this week on time.",
  "mobile.pm-recovery-plan.plannerOnly": "Only a Planner can apply this plan.",
  "mobile.pm-recovery-plan.review": "Review in Planner",
  "mobile.pm-recovery-plan.openPlanner": "Open Planner",
  "mobile.pm-recovery-plan.openPlannerFor": "Open Planner for {code}",
  "mobile.pm-recovery-plan.failed": "Couldn’t load the suggested plan",
  "mobile.pm-recovery-plan.offlineBody": "Connect to Hum to load this plan.",
  "mobile.pm-recovery-plan.taken":
    "The plan no longer fits, so nothing was scheduled.",
  "mobile.pm-recovery-plan.locked":
    "The week was locked, so nothing was scheduled. Place the work by hand with a reason.",
  "mobile.routes.group": "Routes",
  "mobile.routes.kind": "Kind of PM",
  "mobile.routes.kinds.all": "All",
  "mobile.routes.kinds.assets": "Asset PMs",
  "mobile.routes.kinds.routes": "Routes",
  "mobile.routes.assetPmCount": {
    one: "{count} asset PM",
    other: "{count} asset PMs",
  },
  "mobile.routes.routeCount": {
    one: "{count} route",
    other: "{count} routes",
  },
  "mobile.routes.alsoOn": {
    one: "Also on {count} route",
    other: "Also on {count} routes",
  },
  "mobile.routes.search": "Search PMs and routes",
  "mobile.routes.noMatchesBody":
    "Search by PM name, PM ID, asset name, asset code or route location.",
  "mobile.routes.emptyTitle": "No routes yet",
  "mobile.routes.emptyBody":
    "A route checks many assets in one location on one work order.",
  "mobile.routes.checkpointCount": {
    one: "{count} checkpoint",
    other: "{count} checkpoints",
  },
  "mobile.routes.line": "{location} · {checkpoints} · {interval}",
  "mobile.routes.pageLine": "Route · {location} · {interval}",
  "mobile.routes.locationUnknown": "Location not on this phone",
  "mobile.routes.nextDueOn": "Next due {date}",
  "mobile.routes.noNextDue": "No next due",
  "mobile.routes.orderOpen": "{code} open",
  "mobile.routes.orderOpenDue": "{order} · due {date}",
  "mobile.routes.orderOpenNoCode": "Work order open",
  "mobile.routes.orderDue": "Due {date}",
  "mobile.routes.endedNote":
    "Every asset on this route is retired. It keeps its history and makes no more work.",
  "mobile.routes.assigned": "Assigned",
  "mobile.routes.noOutcome": "No outcome yet",
  "mobile.routes.inDays": { one: "In {count} day", other: "In {count} days" },
  "mobile.routes.today": "Today",
  "mobile.routes.daysAgo": {
    one: "{count} day ago",
    other: "{count} days ago",
  },
  "mobile.routes.everyWeekday": "every {weekday}",
  "mobile.routes.resumes": "Resumes when an asset is back in service",
  "mobile.routes.nextDue": "Next due",
  "mobile.routes.openOrder": "Open work order",
  "mobile.routes.noOrder": "None",
  "mobile.routes.wasCancelled": "{code} was cancelled",
  "mobile.routes.doneOf": "{done} of {total} checkpoints done",
  "mobile.routes.lastOutcome": "Last outcome",
  "mobile.routes.checkpoints": "Checkpoints, in walk order",
  "mobile.routes.steps": { one: "{count} step", other: "{count} steps" },
  "mobile.routes.readings": {
    one: "{count} reading",
    other: "{count} readings",
  },
  "mobile.routes.noWork": "No steps or readings",
  "mobile.routes.leftOut": "Left out · asset paused",
  "mobile.routes.retired": "{asset} was retired and dropped from this route",
  "mobile.routes.unnamedAsset": "An asset",
  "mobile.routes.history": "Cycle history",
  "mobile.routes.noHistory": "No cycles yet",
  "mobile.routes.noHistoryBody": "The first finished cycle will appear here.",
  "mobile.routes.showAllCycles": "Show all {count} cycles",
  "mobile.routes.noWorkOrder": "No work order",
  "mobile.routes.skipCycle": "Skip cycle",
  "mobile.routes.activity": "Activity",
  "mobile.route-run.line": "Route · {location} · Due {date}",
  "mobile.route-run.lineNoDate": "Route · {location}",
  "mobile.route-run.next": "Next · Checkpoint {number} of {total}",
  "mobile.route-run.position": "Checkpoint {number} of {total}",
  "mobile.route-run.work": "{steps} · {readings}",
  "mobile.route-run.noSteps": "No steps",
  "mobile.route-run.noReadings": "no readings",
  "mobile.route-run.doneOf": "{done} of {total} done",
  "mobile.route-run.doneCount": { one: "{count} done", other: "{count} done" },
  "mobile.route-run.skippedCount": {
    one: "{count} skipped",
    other: "{count} skipped",
  },
  "mobile.route-run.leftOutCount": {
    one: "{count} left out",
    other: "{count} left out",
  },
  "mobile.route-run.allHandled": "All checkpoints handled",
  "mobile.route-run.allCheckpoints": "All checkpoints",
  "mobile.route-run.toDo": "To do",
  "mobile.route-run.done": "Done",
  "mobile.route-run.stepsFailed": {
    one: "{count} step failed",
    other: "{count} steps failed",
  },
  "mobile.route-run.readingsOutside": {
    one: "reading outside limits",
    other: "{count} readings outside limits",
  },
  "mobile.route-run.readingSaved": "{reading} saved on device",
  "mobile.route-run.skipped": "Skipped",
  "mobile.route-run.dropped": "Dropped · asset retired",
  "mobile.route-run.notSaved": "Not saved in Hum",
  "mobile.route-run.continue": "Continue route",
  "mobile.route-run.complete": "Complete checkpoint",
  "mobile.route-run.completeOrder": "Complete work order",
  "mobile.route-run.skip": "Skip checkpoint",
  "mobile.route-run.skipBody":
    "{asset} will be marked skipped on this work order. The other checkpoints stay as they are.",
  "mobile.route-run.reason": "Reason",
  "mobile.route-run.reasonRequired": "Required",
  "mobile.route-run.reasonTooLong": "Use {max} characters or fewer.",
  "mobile.route-run.requiredLeft": {
    one: "{count} required step left",
    other: "{count} required steps left",
  },
  "mobile.route-run.offline":
    "Steps and readings save on this phone and send when you’re back online.",
  "mobile.route-run.queued": "Queued · {count}",
  "mobile.route-run.lastConfirmed": "Last confirmed {reading} on {date}",
  "mobile.route-run.meterMissing": "This meter isn’t on this phone yet.",
  "mobile.route-run.stepFailed":
    "This step failed. Raise the repair as its own work order.",
  "mobile.route-run.stepFailedAnswers":
    "This step failed. Raise a work order for the repair, link one, or say why no action is needed.",
  "mobile.route-run.followUp": "Create follow-up work order",
  "mobile.route-run.savedAndFlagged":
    "Saved and flagged. You can still complete the checkpoint.",
  "mobile.route-run.lateEntry": "Late entry",
  "mobile.route-run.lateWaiting": "Waiting for a Supervisor",
  "mobile.route-run.lateBody":
    "You recorded this checkpoint offline and it arrived late, so a Supervisor reviews it before it counts.",
  "mobile.route-run.lateBodyOther":
    "{name} recorded this checkpoint offline and it arrived late, so a Supervisor reviews it before it counts.",
  "mobile.route-run.lateRejected": "Late entry rejected",
  "mobile.route-run.rejectReason": "“{reason}”",
  "mobile.route-run.lateKept":
    "Your entry is kept in the activity but does not count for this checkpoint.",
  "mobile.route-run.lateKeptOther":
    "The entry is kept in the activity but does not count for this checkpoint.",
  "mobile.route-run.recordedAt": "Recorded {when}",
  "mobile.route-run.sentAt": "Sent {when}",
  "mobile.route-run.loading": "Loading checkpoint",
  "mobile.route-run.errorTitle": "Couldn’t load checkpoint",
  "mobile.route-run.errorBody":
    "What you already entered is safe on this phone.",
  "mobile.route-run.savedDone": "{asset} done",
  "mobile.route-run.savedSkipped": "{asset} skipped",
  "mobile.route-run.problemLocked":
    "This work order is closed, so its checkpoints can’t change.",
  "mobile.route-run.problemHandled":
    "This checkpoint was already done, skipped or left out.",
  "mobile.route-run.problemRecorded":
    "This reading is already in Hum. Correct it on the asset’s Meters page.",
  "mobile.route-run.recorded": "{what}: {value}",
  "mobile.route-run.changeReading": "Change reading",
  "mobile.route-run.unnamedAsset": "Asset not on this phone",
  "mobile.route-run.assigned": "Assigned",
  "mobile.route-run.fromPm": "From PM",
  "mobile.route-run.fromPmValue": "Route {code}",
  "mobile.inbox.copy.NOUNS.checkpoint_result": "checkpoint",
  "mobile.inbox.copy.NOUNS.findingReason": "reason",
  "mobile.inbox.copy.NOUNS.findingLink": "link to a work order",
  "mobile.inbox.copy.NOUNS.work_order_time": "time",
  "mobile.inbox.copy.NOUNS.media": "photo or recording",
  "mobile.inbox.copy.NOUNS.photo": "photo",
  "mobile.inbox.copy.NOUNS.stockMovement": "stock movement",
  "mobile.inbox.copy.NOUNS.recording": "recording",
  "mobile.inbox.copy.NOUNS.spareAction": "spare part change",
  "mobile.inbox.copy.NOUNS.spareRepair": "spare part repair",
  "mobile.inbox.entered.step": "Step",
  "mobile.inbox.entered.workOrder": "Work order",
  "mobile.inbox.entered.named": "{code} · {name}",
  "mobile.inbox.entered.spare": "Spare part",
  "mobile.inbox.entered.spareChanged": "Change recorded",
  "mobile.inbox.entered.spareRepaired": "Repair recorded",
  "mobile.inbox.copy.NOUNS.comment": "comment",
  "mobile.inbox.copy.inboxCopy.recordedOnIt": "What you recorded on it",
  "mobile.inbox.copy.inboxCopy.moveTo": "Move to {code}",
  "mobile.inbox.copy.inboxCopy.moveHelp":
    "Hum kept this step’s other follow-up, {name}. This can go there.",
  "mobile.inbox.copy.inboxCopy.moveHelp.whole":
    "Hum kept this step’s other follow-up, {name}. What you recorded can go there.",
  "mobile.inbox.copy.inboxCopy.moveHelp.closed":
    "Hum kept this step’s other follow-up, {name}. It’s Closed, so a Supervisor or Manager reviews what you move.",
  "mobile.inbox.copy.inboxCopy.moveHelp.cancelled":
    "Hum kept this step’s other follow-up, {name}. It’s Cancelled, so a Supervisor or Manager reviews what you move.",
  "mobile.inbox.copy.inboxCopy.noMove":
    "This phone doesn’t have this step’s other follow-up. What you recorded stays here.",
  "mobile.inbox.copy.inboxCopy.chooseWork": "Choose a work order",
  "mobile.inbox.copy.inboxCopy.chooseWorkHelp":
    "Choose the work order this belongs to. It stays here until Hum has it.",
  "mobile.inbox.copy.inboxCopy.chooseWorkHelp.whole":
    "Choose the work order that what you recorded belongs to. It stays here until Hum has it.",
  "mobile.inbox.copy.inboxCopy.moveToChosen.title": "Move what you recorded",
  "mobile.inbox.copy.inboxCopy.moveToChosen.intro":
    "Choose the work order this belongs to. The step stays marked as needing no action.",
  "mobile.inbox.copy.inboxCopy.moveToChosen.confirm": "Move",
  "mobile.inbox.copy.inboxCopy.moveToChosen.gone":
    "{work} can’t be used now. It was closed, cancelled or removed, or you can’t open it. Choose another.",
  "mobile.inbox.copy.inboxCopy.discardFollowUpHelp":
    "Drop this follow-up only. What you recorded on it stays here until you move or discard it.",
  "mobile.inbox.copy.inboxCopy.discardRecordedHelp":
    "Drop what you recorded. It can’t be brought back.",
  "mobile.inbox.copy.notAppliedReason.findingNeedsRecheck":
    "A reading outside its limits stays open until it is checked again.",
  "mobile.inbox.copy.notAppliedReason.findingWorkUnlinkable":
    "That work order was closed, cancelled or removed, or isn’t at this site.",
  "mobile.inbox.copy.notAppliedReason.findingNotYours":
    "Only a Planner, or someone who may record on this work order, can answer this step.",
  "mobile.finding.thisWork": "This work order",
  "mobile.inbox.copy.notAppliedReason.findingInvalid":
    "That checklist result isn’t a failed step or a reading outside its limits.",
  "mobile.inbox.copy.notAppliedReason.checkpointLeftOut":
    "This checkpoint was left out of the work order, so it couldn’t be recorded.",
  "mobile.inbox.copy.notAppliedReason.checkpointIncomplete":
    "A required step or reading was still missing.",
  "mobile.inbox.copy.notAppliedReason.checkpointLocked":
    "The work order was already closed or cancelled.",
  "mobile.week-hours.none": "No estimate",
  "mobile.week-hours.estimate": "{count} h",
  "mobile.week-hours.spokenEstimate": {
    one: "{count} hour",
    other: "{count} hours",
  },
  "mobile.week-hours.capacity": "{planned} / {available} h",
  "mobile.week-hours.excess": "+{hours} h",
  "mobile.week-hours.over": "{hours} h over",
  "mobile.week-pm.meta": { one: "{count} PM due", other: "{count} PMs due" },
  "mobile.week-pm.metaNoForecast": "{due} · {count} with no forecast",
  "mobile.week-pm.emptyTitle": "Nothing planned for week {week}",
  "mobile.week-pm.emptyNoneDue":
    "No PMs are due this week. Place work from the backlog, one shift at a time.",
  "mobile.week-pm.emptyDue": {
    one: "{count} PM is due this week. Place it from the backlog, one shift at a time.",
    other:
      "{count} PMs are due this week. Place them from the backlog, one shift at a time.",
  },
  "mobile.week-pm.emptyWaiting":
    "Place work from the backlog, one shift at a time.",
  "mobile.week-pm.toPlace": {
    one: "{count} PM to place",
    other: "{count} PMs to place",
  },
  "mobile.week-pm.backlog": "Backlog {count}",
  "mobile.week-pm.backlogToPlace": "Backlog {count} · {toPlace}",
  "mobile.week-pm.chooseShiftBoth": "Choose shift for both",
  "mobile.week-pm.chooseShiftAll": "Choose shift for all {count}",
  "mobile.week-pm.moveBoth": "Move both",
  "mobile.week-pm.moveAll": "Move all {count}",
  "mobile.week-pm.backBoth": "Move both back to Planned",
  "mobile.week-pm.backAll": "Move all {count} back to Planned",
  "mobile.week-pm.backToBacklog": "Back to backlog",
  "mobile.week-pm.groupReading": "{status} · {reason}",
  "mobile.week-pm.workOrders": "Work orders · {count}",
  "mobile.week-pm.separate":
    "These stay separate work orders. Each keeps its own status, history and PM cycle.",
  "mobile.week-pm.backBody":
    "This takes {codes} off {day} · {shift}. The reason stays in each work order’s Activity.",
  "mobile.week-pm.codesTwo": "{first} and {last}",
  "mobile.week-pm.codesList": "{list}, {next}",
  "mobile.week-pm.movedBack": "Moved {codes} back to Planned.",
  "mobile.week-pm.moved": "{codes} moved.",
  "mobile.week-pm.notMoved": "{codes} did not move.",
  "mobile.week-pm.hoursSpoken": { one: "{count} hour", other: "{count} hours" },
  "mobile.week-pm.loadFailedPill": "Load failed",
  "mobile.week-pm.loadFailedTitle": "Couldn’t load the week",
  "mobile.week-pm.loadFailedBody":
    "Nothing was changed. PM due dates and windows will show once the week loads.",
  "mobile.week-pm.loadOfflineBody": "Connect to Hum to load the week.",
  "mobile.week-pm.tryAgain": "Try again",
  "mobile.week-pm.asLoaded": "Week as loaded {day}, {time}",
  "mobile.week-pm.insideWindow": {
    one: "{count} PM inside its window",
    other: "{count} PMs inside their window",
  },
  "mobile.week-pm.notReadySpoken": "not ready: {join}",
  "mobile.week-pm.breakInSpoken": "break-in work",
  "mobile.week-pm.reason": "Reason",
  "mobile.week-pm.loading": "Loading the week",
  "mobile.week-pm.place": "{day} · {shift}",
  "mobile.week-pm.placeCrew": "{day} · {shift} · {crew}",
  "mobile.week-pm.notSaved": "Couldn’t save the move.",
  "mobile.week-pm.placedTogether": {
    one: "{asset} · {count} PM placed together",
    other: "{asset} · {count} PMs placed together",
  },
  "mobile.parts.copy.stockCopy.title": "Stock",
  "mobile.parts.copy.stockCopy.searchPlaceholder":
    "Search parts by name or code",
  "mobile.parts.copy.stockCopy.clear": "Clear",
  "mobile.parts.copy.stockCopy.back": "Stock",
  "mobile.parts.copy.stockCopy.addPart": "Add part",
  "mobile.parts.copy.stockCopy.addBin": "Add bin",
  "mobile.parts.copy.stockCopy.qrLabel": "QR label",
  "mobile.parts.copy.stockCopy.scopeLocal": "Local",
  "mobile.parts.copy.stockCopy.scopeShared": "Shared",
  "mobile.parts.copy.stockCopy.availableLine": "{countText} {unit} available",
  "mobile.parts.copy.stockCopy.siteTotals": "{siteName} totals",
  "mobile.parts.copy.stockCopy.onHand": "On hand",
  "mobile.parts.copy.stockCopy.reserved": "Reserved",
  "mobile.parts.copy.stockCopy.available": "Available",
  "mobile.parts.copy.stockCopy.onOrder": "On order",
  "mobile.parts.copy.stockCopy.noneFree": "None free",
  "mobile.parts.copy.stockCopy.loading": "Loading stock",
  "mobile.parts.copy.stockCopy.counts": "Counts",
  "mobile.parts.copy.stockCopy.backFromCounts": "Back to Stock",
  "mobile.parts.copy.binCount.action": "Count bin",
  "mobile.work-orders.assignBinCount.open": "Assign bin count",
  "mobile.work-orders.assignBinCount.confirm": "Assign count",
  "mobile.work-orders.assignBinCount.revoke": "Revoke assignment",
  "mobile.work-orders.assignBinCount.noGuest":
    "No eligible guest on this work order",
  "mobile.work-orders.assignBinCount.noBin": "No eligible bin at this site",
  "mobile.work-orders.assignBinCount.pickGuest": "Choose guest",
  "mobile.work-orders.assignBinCount.pickBin": "Choose bin",
  "mobile.work-orders.assignBinCount.failed":
    "Could not update the assignment. Try again.",
  "mobile.work-orders.guestBinCount.title": "Assigned bin count",
  "mobile.work-orders.guestBinCount.ready": "Ready to count",
  "mobile.work-orders.guestBinCount.review": "Sent for review",
  "mobile.work-orders.guestBinCount.rejected": "Count rejected",
  "mobile.parts.copy.binCount.quantity": "Counted quantity",
  "mobile.parts.copy.binCount.reason": "Reason",
  "mobile.parts.copy.binCount.save": "Record count",
  "mobile.parts.copy.binCount.pending": "Pending sync",
  "mobile.parts.copy.binCount.recorded": "Count recorded",
  "mobile.parts.copy.binCount.awaiting": "Awaiting approval",
  "mobile.parts.copy.binCount.failed":
    "Could not confirm the count. Try again.",
  "mobile.parts.copy.binCount.refused":
    "Could not record this count. Refresh the bin before trying again.",
  "mobile.parts.copy.stockCopy.dueBins": "Bins due for counting",
  "mobile.parts.copy.stockCopy.noDueBins": "No bins due for counting",
  "mobile.parts.copy.stockCopy.binsHeading": "Storerooms and bins",
  "mobile.parts.copy.stockCopy.tabDetails": "Details",
  "mobile.parts.copy.stockCopy.tabActivity": "Activity",
  "mobile.parts.copy.stockCopy.emptyCatalogueTitle": "No parts yet",
  "mobile.parts.copy.stockCopy.emptyCatalogueBody":
    "Add a local or shared part to track its bins.",
  "mobile.parts.copy.stockCopy.noMatchesTitle": "No parts match that search",
  "mobile.parts.copy.stockCopy.noMatchesBody":
    "Check the spelling or clear the search.",
  "mobile.parts.copy.stockCopy.noBinsTitle":
    "Not placed in any bin at this site",
  "mobile.parts.copy.stockCopy.noBinsBody":
    "Add a bin placement to track where this part sits.",
  "mobile.parts.copy.stockCopy.loadFailedTitle": "Could not load stock",
  "mobile.parts.copy.stockCopy.loadFailedBody":
    "Check your connection and try again.",
  "mobile.parts.copy.stockCopy.tryAgain": "Try again",
  "mobile.parts.copy.stockCopy.offlineCached":
    "Offline · showing last synced stock",
  "mobile.parts.copy.stockCopy.offlineUnavailableTitle":
    "Stock unavailable offline",
  "mobile.parts.copy.stockCopy.offlineUnavailableBody":
    "Connect once to load this site's parts before viewing offline.",
  "mobile.parts.copy.stockCopy.offlineSaveBlocked":
    "Reconnect to save changes.",
  "mobile.parts.copy.stockCopy.qrRetryMessage":
    "Could not open the QR label. Try again.",
  "mobile.parts.copy.stockCopy.retryLabel": "Retry QR label",
  "mobile.parts.copy.stockCopy.addPartTitle": "Add part",
  "mobile.parts.copy.stockCopy.nameLabel": "Part name",
  "mobile.parts.copy.stockCopy.stockUnitLabel": "Stock unit",
  "mobile.parts.copy.stockCopy.scopeLabel": "Catalogue scope",
  "mobile.parts.copy.stockCopy.save": "Save",
  "mobile.parts.copy.stockCopy.saving": "Saving…",
  "mobile.parts.copy.stockCopy.cancel": "Cancel",
  "mobile.parts.copy.stockCopy.nameRequired": "Enter a part name.",
  "mobile.parts.copy.stockCopy.stockUnitRequired": "Enter a stock unit.",
  "mobile.parts.copy.stockCopy.sharedDenied":
    "Only Managers and Admins can add shared parts.",
  "mobile.parts.copy.stockCopy.duplicateName":
    "A part with that name already exists here.",
  "mobile.parts.copy.stockCopy.saveFailed":
    "Could not save. Your entries were kept.",
  "mobile.parts.copy.stockCopy.addBinTitle": "Add bin",
  "mobile.parts.copy.stockCopy.siteLabel": "Site",
  "mobile.parts.copy.stockCopy.storeroomLabel": "Storeroom",
  "mobile.parts.copy.stockCopy.newStoreroomLabel": "New storeroom name",
  "mobile.parts.copy.stockCopy.binLabel": "Bin",
  "mobile.parts.copy.stockCopy.newBinLabel": "New bin name",
  "mobile.parts.copy.stockCopy.storeroomRequired":
    "Choose or enter a storeroom.",
  "mobile.parts.copy.stockCopy.binRequired": "Choose or enter a bin.",
  "mobile.parts.copy.stockCopy.alreadyPlaced":
    "This part is already in that bin.",
  "mobile.parts.fitCopy.heading": "Spare parts",
  "mobile.parts.fitCopy.loading": "Loading spare parts",
  "mobile.parts.fitCopy.technicalDocuments": "Technical documents",
  "mobile.parts.fitCopy.emptyTitle": "No spare parts yet",
  "mobile.parts.fitCopy.emptyAssetBody":
    "Link parts that fit this asset or its asset type.",
  "mobile.parts.fitCopy.emptyTypeBody":
    "Link shared parts that fit every asset of this type.",
  "mobile.parts.fitCopy.add": "Add spare part",
  "mobile.parts.fitCopy.addTitle": "Add spare part",
  "mobile.parts.fitCopy.addTypeHint":
    "Choose a shared part. Local site parts cannot be linked to an asset type.",
  "mobile.parts.fitCopy.sourceAsset": "This asset",
  "mobile.parts.fitCopy.sourceType": "From {typeName}",
  "mobile.parts.fitCopy.sourceTypeFallback": "From asset type",
  "mobile.parts.fitCopy.availableLine": "{countText} available · {unit}",
  "mobile.parts.fitCopy.noteAsset": "This asset: {note}",
  "mobile.parts.fitCopy.noteType": "From {typeName}: {note}",
  "mobile.parts.fitCopy.noteTypeFallback": "From asset type: {note}",
  "mobile.parts.fitCopy.noteLabel": "Note (optional)",
  "mobile.parts.fitCopy.notePlaceholder":
    "For example, drive-end seal or kit note",
  "mobile.parts.fitCopy.removeFromAsset": "Remove from this asset",
  "mobile.parts.fitCopy.removeFromType": "Remove from {typeName}",
  "mobile.parts.fitCopy.removing": "Removing…",
  "mobile.parts.fitCopy.link": "Link part",
  "mobile.parts.fitCopy.linking": "Linking…",
  "mobile.parts.fitCopy.choosePart": "Choose a part to link.",
  "mobile.parts.fitCopy.chooseSharedPart": "Choose a shared part",
  "mobile.parts.fitCopy.alreadyLinked": "This part is already linked here.",
  "mobile.parts.fitCopy.assetRetired":
    "Retired assets cannot change spare parts.",
  "mobile.parts.fitCopy.roleRefused":
    "You do not have permission to change spare parts here.",
  "mobile.parts.fitCopy.offlineEditBlocked": "Reconnect to change spare parts.",
  "mobile.parts.fitCopy.offlineCached": "Offline · showing saved spare parts",
  "mobile.parts.fitCopy.connectionNeeded": "Connection needed",
  "mobile.parts.fitCopy.offlineUnavailableBody":
    "Connect to load spare parts for this record.",
  "mobile.parts.fitCopy.loadFailedTitle": "Could not load spare parts",
  "mobile.parts.fitCopy.loadFailedBody": "Check your connection and try again.",
  "mobile.parts.fitCopy.removeFailed":
    "Could not remove this spare part link. Try again.",
  "mobile.parts.fitCopy.searchFailed":
    "Could not search parts. Check your connection and try again.",
  "mobile.parts.fitCopy.onThisPhone": "On this phone",
  "mobile.parts.fitCopy.savingCopy": "Saving · {percent}%",
  "mobile.parts.fitCopy.documentsCount": {
    one: "1 technical document",
    other: "{count} technical documents",
  },
  "mobile.parts.fitCopy.openPartHint": "Opens part record",
  "mobile.parts.fitCopy.backTo": "Back to {label}",
  "mobile.equipment.all": "All equipment",
  "mobile.equipment.tab": "Equipment",
  "mobile.equipment.filter": "Filter equipment",
  "mobile.equipment.work": "With open work",
  "mobile.equipment.open": "{count} open here",
  "mobile.equipment.openSpoken": "{count} open on this asset",
  "mobile.assetSections.go": "Go to section",
  "mobile.assetSections.top": "Overview",
  "mobile.assetSections.documents": "Documents & details",
  "mobile.assetSections.downtime": "Downtime",
  "mobile.reportsOverview.name": "Maintenance overview",
  "mobile.reportsOverview.views": "Views",
  "mobile.reportsOverview.exportCsv": "Export CSV",
  "mobile.reportsOverview.edit": "Edit report",
  "mobile.reportsOverview.today": "Today",
  "mobile.reportsOverview.thisWeek": "This week",
  "mobile.reportsOverview.thisMonth": "This month",
  "mobile.reportsOverview.thisQuarter": "This quarter",
  "mobile.reportsOverview.thisYear": "This year",
  "mobile.reportsOverview.lastDays": "Last {count} days",
  "mobile.reportsOverview.lastWeeks": "Last {count} weeks",
  "mobile.reportsOverview.datesSoFar": "{dates}, today so far",
  "mobile.reportsOverview.comparePrevious": "Compare with previous period",
  "mobile.reportsOverview.comparedDates": "Compared with {dates}",
  "mobile.reportsOverview.comparedDatesTo":
    "Compared with {dates}, up to {time}",
  "mobile.reportsOverview.nowAt": "Now, {at}",
  "mobile.reportsOverview.pmDates": "PM cycles due, {dates}",
  "mobile.reportsOverview.notByPriority": "Not filtered by priority",
  "mobile.reportsOverview.notByPerson": "Not filtered by assigned person",
  "mobile.reportsOverview.notByEither":
    "Not filtered by priority or assigned person",
  "mobile.reportsOverview.noMatchingDay": "No matching day",
  "mobile.reportsOverview.trendDayEnds":
    "Each date shows Backlog at the end of that day.",
  "mobile.reportsOverview.trendEndsNow": "The last one is now.",
  "mobile.reportsOverview.filter": "{field}: {value}",
  "mobile.reportsOverview.removeFilter": "Remove filter, {name}",
  "mobile.reportsOverview.openBacklog": "Open backlog",
  "mobile.reportsOverview.topPriority": "Top priority (P1)",
  "mobile.reportsOverview.ofOpen": "of {total} open",
  "mobile.reportsOverview.labour": "Labour to clear",
  "mobile.reportsOverview.hours": "{hours} h",
  "mobile.reportsOverview.average": "About {hours} h a work order",
  "mobile.reportsOverview.labourOf": "{hours} h of labour",
  "mobile.reportsOverview.upFrom": "Up from {before}",
  "mobile.reportsOverview.downFrom": "Down from {before}",
  "mobile.reportsOverview.noChange": "No change",
  "mobile.reportsOverview.noEarlier": "No earlier reading",
  "mobile.reportsOverview.pmOnTime": "{onTime} of {due} on time",
  "mobile.reportsOverview.pmUp": {
    one: "Up {count} point on the period before",
    other: "Up {count} points on the period before",
  },
  "mobile.reportsOverview.pmDown": {
    one: "Down {count} point on the period before",
    other: "Down {count} points on the period before",
  },
  "mobile.reportsOverview.pmSame": "Same as the period before",
  "mobile.reportsOverview.pmNoCompare": "No complete earlier period to compare",
  "mobile.reportsOverview.pmFailed": "PM compliance didn’t load",
  "mobile.reportsOverview.loading": "Loading",
  "mobile.reportsOverview.measures": "Key numbers",
  "mobile.reportsOverview.trend": "Backlog trend",
  "mobile.reportsOverview.now": "Now",
  "mobile.reportsOverview.current": "This period",
  "mobile.reportsOverview.previous": "Previous period",
  "mobile.reportsOverview.trendRange": "Backlog from {from} to {to}",
  "mobile.reportsOverview.limit": "Limit {value}",
  "mobile.reportsOverview.point": "{date}: {value}",
  "mobile.reportsOverview.noRecord": "No record",
  "mobile.reportsOverview.notLoaded": "Not loaded",
  "mobile.reportsOverview.earlier": "Earlier date",
  "mobile.reportsOverview.later": "Later date",
  "mobile.reportsOverview.trendGaps":
    "A gap is a date Hum has no complete record for, not zero.",
  "mobile.reportsOverview.trendFailed": "Some dates didn’t load.",
  "mobile.reportsOverview.openThen": "Show those still open",
  "mobile.reportsOverview.byPriority": "Open by priority",
  "mobile.reportsOverview.priorityRow":
    "{priority}, now {now}, {date} {before}",
  "mobile.reportsOverview.records": "Records",
  "mobile.reportsOverview.openWork": "Open work",
  "mobile.reportsOverview.pmsDue": "PMs due",
  "mobile.reportsOverview.since": "In Backlog on {date}",
  "mobile.reportsOverview.openedToday": "Opened today",
  "mobile.reportsOverview.daysOpen": {
    one: "Open {count} day",
    other: "Open {count} days",
  },
  "mobile.reportsOverview.sort": "Sort",
  "mobile.reportsOverview.sortAsc": "{field}, ascending",
  "mobile.reportsOverview.sortDesc": "{field}, descending",
  "mobile.reportsOverview.showAll": "Show all {total}",
  "mobile.reportsOverview.showFewer": "Show fewer",
  "mobile.reportsOverview.fullBacklog": "Open Backlog",
  "mobile.reportsOverview.fullPms": "Open PM compliance",
  "mobile.reportsOverview.export.title": "Export CSV",
  "mobile.reportsOverview.export.dialog": "Share report",
  "mobile.reportsOverview.export.summary": "Summary",
  "mobile.reportsOverview.export.summaryDetail": "The totals and groups.",
  "mobile.reportsOverview.export.records": "Records",
  "mobile.reportsOverview.export.recordsDetail":
    "Every record behind the totals.",
  "mobile.reportsOverview.export.withPms":
    "Backlog now, and PM compliance for this period.",
  "mobile.reportsOverview.export.withoutPms":
    "Backlog now. PM compliance is left out because its export can’t use these filters.",
  "mobile.reportsOverview.export.running":
    "Preparing report: {done} of {total}",
  "mobile.reportsOverview.export.file": "Making the CSV file",
  "mobile.reportsOverview.export.cancel": "Cancel export",
  "mobile.reportsOverview.export.busy":
    "You already have a report being prepared. Wait for it to finish, then export again.",
  "mobile.reportsOverview.export.failed":
    "Hum couldn’t export this report. Try again.",
  "mobile.reportsOverview.export.gone":
    "You can’t export reports at this site.",
  "mobile.reportsOverview.export.dismiss": "Dismiss",
  "mobile.reportsOverview.export.ready": "Your report CSV is ready",
  "mobile.reportsOverview.export.share": "Share CSV",
  "mobile.reportsOverview.export.open": "Open Reports",
  "mobile.reportsOverview.arrange.title": "Edit report",
  "mobile.reportsOverview.arrange.done": "Done",
  "mobile.reportsOverview.arrange.up": "Move {section} up",
  "mobile.reportsOverview.arrange.down": "Move {section} down",
  "mobile.reportsOverview.arrange.show": "Show {section}",
  "mobile.reportsOverview.arrange.note":
    "This order stays on this phone. Create and edit full reports in Hum on the web.",
  "mobile.reportsOverview.views.saved": "Saved views",
  "mobile.reportsOverview.views.filters": {
    one: "{count} filter",
    other: "{count} filters",
  },
  "mobile.reportsOverview.views.onHome": "On Home",
  "mobile.reportsOverview.views.actions": "Actions for {name}",
  "mobile.reportsOverview.views.pin": "Pin to Home",
  "mobile.reportsOverview.views.pinDetail":
    "Follows changes you make to this view",
  "mobile.reportsOverview.views.pinCopy": "Pin a copy",
  "mobile.reportsOverview.views.pinCopyDetail":
    "Keeps the settings this view has now",
  "mobile.reportsOverview.views.unpin": "Remove from Home",
  "mobile.reportsOverview.views.linked": "Follows its view",
  "mobile.reportsOverview.views.copied": "Copy",
  "mobile.reportsOverview.views.sourceDeleted": "Deleted view",
  "mobile.reportsOverview.views.sourceDeletedDetail":
    "Its saved view was deleted, so this pin shows no numbers.",
  "mobile.reportsOverview.views.homePinsScope":
    "Views and report charts you pinned. Removing one keeps your saved views and the report.",
  "mobile.reportsOverview.views.chartFrom": "Chart from {report}",
  "mobile.reportsOverview.views.chartUnavailable": "Unavailable chart",
  "mobile.reportsOverview.views.chartUnavailableDetail":
    "You can’t open this chart any more, so this pin shows no numbers.",
  "mobile.reportsOverview.views.unpinChart":
    "The report and your saved views stay. Filters set on this pin go.",
  "mobile.reportsOverview.views.unpinTitle": "Remove “{name}” from Home?",
  "mobile.reportsOverview.views.unpinLinked":
    "Your saved view stays. Filters set on this pin go.",
  "mobile.reportsOverview.views.unpinCopy":
    "This copy’s settings go. Your saved views stay.",
  "mobile.reportsOverview.views.pinned": "Pinned to Home.",
  "mobile.reportsOverview.views.unpinned": "Removed from Home.",
  "mobile.reportsOverview.views.pinFailed":
    "Hum didn’t confirm the pin. Check On Home, then try again.",
  "mobile.reportsOverview.views.unpinFailed":
    "Hum didn’t confirm the pin was removed. Check On Home, then try again.",
  "mobile.reportsOverview.views.pmsFailed":
    "Your PM compliance views didn’t load",
  "mobile.reportsOverview.views.pinsFailed": "Your Home pins didn’t load",
  "mobile.reportsOverview.views.retry": "Try again",
  "mobile.reportsOverview.views.deletePinnedBody":
    "This removes the saved view. Its linked pin on Home stops showing numbers. Copies stay.",
  "mobile.reportsOverview.views.deletePmBody":
    "This removes the saved view. PM records aren’t affected.",
  "mobile.reportsOverview.views.close": "Close",
  "mobile.reportsOverview.views.scope":
    "Your own views at this site. Only you see them.",
  "mobile.reportsOverview.views.none": "No saved views yet",
  "mobile.reportsOverview.views.failed": "Your views didn’t load",
  "mobile.reportsOverview.views.failedBody":
    "Hum couldn’t get your saved views. Your current filters are unchanged.",
  "mobile.reportsOverview.views.saveBacklog": "Save current Backlog view",
  "mobile.reportsOverview.views.name": "View name",
  "mobile.reportsOverview.views.saves":
    "Saves the filters, sort and measure. The period and arrangement aren’t part of a view.",
  "mobile.reportsOverview.views.nameNeeded": "Give the view a name.",
  "mobile.reportsOverview.views.nameTaken":
    "You already have a view with this name.",
  "mobile.reportsOverview.views.saveFailed":
    "Hum didn’t save the view. Try again.",
  "mobile.reportsOverview.views.deleteTitle": "Delete “{name}”?",
  "mobile.reportsOverview.views.deleteBody":
    "This removes the saved view. Work orders aren’t affected.",
  "mobile.reportsOverview.views.deleteConfirm": "Delete view",
  "mobile.reportsOverview.views.cancel": "Cancel",
  "mobile.reportsOverview.views.deleteFailed":
    "Hum didn’t delete the view. Try again.",
  "mobile.customReport.viewsAndReports": "Views and reports",
  "mobile.customReport.library.title": "Custom reports",
  "mobile.customReport.library.scope":
    "Published reports open to you at this site. Create and edit them in Hum on the web.",
  "mobile.customReport.library.search": "Find a report",
  "mobile.customReport.library.show": "Show reports",
  "mobile.customReport.library.all": "All",
  "mobile.customReport.library.favorites": "Favorites",
  "mobile.customReport.library.shared": "Shared with you",
  "mobile.customReport.library.personal": "Yours",
  "mobile.customReport.library.by": "By {name}",
  "mobile.customReport.library.favorite": "Favorite",
  "mobile.customReport.library.none": "No published reports yet",
  "mobile.customReport.library.noMatches": "No reports match",
  "mobile.customReport.library.failed": "Your reports didn’t load",
  "mobile.customReport.library.failedBody":
    "Hum couldn’t get the reports open to you. Try again.",
  "mobile.customReport.failed": "Couldn’t open this report",
  "mobile.customReport.failedBody":
    "Something went wrong at our end. Try again.",
  "mobile.customReport.failedOffline":
    "Connect to Hum to open this report. It opens by itself when you’re back online.",
  "mobile.customReport.gone": "Report not available",
  "mobile.customReport.goneBody":
    "It was deleted, or it isn’t shared with you any more.",
  "mobile.customReport.facts": "{site} · Figures from {time}",
  "mobile.customReport.unchecked":
    "Hum couldn’t check this report again. It shows as last read.",
  "mobile.customReport.refresh": "Refresh",
  "mobile.customReport.view": "View: {view}",
  "mobile.customReport.views": "Saved views",
  "mobile.customReport.asPublished": "As published",
  "mobile.customReport.viewsFailed": "Your saved views didn’t load. Try again.",
  "mobile.customReport.pages": "Pages",
  "mobile.customReport.page": "Page {place}",
  "mobile.customReport.preparing": "Preparing the figures",
  "mobile.customReport.progress": "{done} of {total} charts",
  "mobile.customReport.keepWorking":
    "You can keep working. Hum tells you when it’s ready.",
  "mobile.customReport.offline":
    "No connection. Hum goes on checking when you’re back online.",
  "mobile.customReport.cancel": "Cancel",
  "mobile.customReport.cancelling": "Cancelling",
  "mobile.customReport.ready": "{report} is ready",
  "mobile.customReport.open": "Open report",
  "mobile.customReport.tryAgain": "Try again",
  "mobile.customReport.problem.busy":
    "Hum is still preparing another report for you. Try again when it’s done.",
  "mobile.customReport.problem.cancelled":
    "Cancelled. No figures were prepared.",
  "mobile.customReport.problem.expired":
    "These figures are too old to show. Prepare them again.",
  "mobile.customReport.problem.failed":
    "Hum couldn’t prepare this. Try again, or choose fewer records.",
  "mobile.customReport.problem.server_error":
    "Couldn’t prepare the figures. Try again.",
  "mobile.customReport.notice.view_outdated":
    "Your saved view no longer fits this report, so it shows as published.",
  "mobile.customReport.notice.filters_outdated":
    "Your filters no longer fit this report, so it shows as published.",
  "mobile.customReport.notice.link_outdated":
    "This link no longer fits the report it opens. Its author can fix it.",
  "mobile.customReport.notice.link_gone":
    "The linked report isn’t available to you.",
  "mobile.customReport.notice.link_failed":
    "Couldn’t open the linked report. Try again.",
  "mobile.customReport.notice.selection_failed":
    "Couldn’t read every record for that choice, so the whole report shows.",
  "mobile.customReport.filters": "Period and filters",
  "mobile.customReport.clearChanges": "Undo my changes",
  "mobile.customReport.ownChanges": "Only you see these changes.",
  "mobile.customReport.fact": "{name}: {value}",
  "mobile.customReport.noFigures": "No figures for this chart yet.",
  "mobile.customReport.empty": "Nothing matches these settings.",
  "mobile.customReport.showAll": "Show all {count}",
  "mobile.customReport.showFewer": "Show fewer",
  "mobile.customReport.how": "How this is worked out",
  "mobile.customReport.pick": "Focus on a group in {chart}",
  "mobile.customReport.pickAll": "All groups",
  "mobile.customReport.noGroup": "Not recorded",
  "mobile.customReport.filtered": "Shows only your choice.",
  "mobile.customReport.share": "Your choice is {percent}% of this.",
  "mobile.customReport.wholeChart":
    "The figures and explanation cover the whole chart, not only your choice.",
  "mobile.customReport.incomplete": "Reading every record for your choice",
  "mobile.customReport.clearChoice": "Clear choice",
  "mobile.customReport.openLink": "Open linked report",
  "mobile.customReport.pin": "Pin to Home",
  "mobile.customReport.pinNamed": "Pin {chart} to Home",
  "mobile.customReport.pinSaving": "Pinning to Home",
  "mobile.customReport.pinned": "Pinned to Home",
  "mobile.customReport.pinFailed": "Couldn’t pin it. Try again",
  "mobile.customReport.pinBasis":
    "Home shows charts as published, without your changes here.",
  "mobile.customReport.records.show": "View records",
  "mobile.customReport.records.showFor": "View records behind {chart}",
  "mobile.customReport.records.title": "Records",
  "mobile.customReport.records.close": "Close",
  "mobile.customReport.records.none": "No records behind this figure.",
  "mobile.customReport.records.failed": "Couldn’t load the records",
  "mobile.customReport.records.failedBody": "Try again.",
  "mobile.customReport.records.failedOffline":
    "Connect to Hum to load the records.",
  "mobile.customReport.records.more": "Show more",
  "mobile.customReport.records.openOrder": "Open {code}",
  "mobile.customReport.records.notHere":
    "A work order opens here once it’s on this phone.",
  "mobile.customReport.records.ongoing": "Still stopped",
  "mobile.customReport.records.until": "Until {time}",
  "mobile.customReport.series.due": "Due",
  "mobile.customReport.series.previous": "Previous period",
  "mobile.customReport.series.running": "Running share",
  "mobile.customReport.series.before": "{amount} in the previous period",
  "mobile.customReport.amount.stock": "{amount} {unit}",
  "mobile.customReport.table.count": "Records",
  "mobile.customReport.table.more": {
    one: "{count} more record in the report",
    other: "{count} more records in the report",
  },
  "mobile.customReport.heatmap.offShift": "Off shift",
  "mobile.customReport.heatmap.no_run_in_period": "No shift",
  "mobile.customReport.heatmap.not_reached": "Not yet",
  "mobile.customReport.heatmap.not_recorded": "Not recorded",
  "mobile.customReport.pivot.total": "Total",
  "mobile.customReport.pivot.tooLarge":
    "This summary has too many groups to show. Add a filter to see it.",
  "mobile.customReport.pivot.omitted": {
    one: "{count} group isn’t shown. The total includes it.",
    other: "{count} groups aren’t shown. The total includes them.",
  },
  "mobile.customReport.movement.issue": "Issued",
  "mobile.customReport.movement.return": "Returned",
  "mobile.customReport.field.asset": "Asset",
  "mobile.customReport.field.location": "Location",
  "mobile.customReport.field.priority": "Priority",
  "mobile.customReport.field.assignee": "Assignee",
  "mobile.customReport.field.crew": "Crew",
  "mobile.customReport.field.part": "Part",
  "mobile.customReport.field.storeroom": "Storeroom",
  "mobile.customReport.field.asset_type": "Asset type",
  "mobile.customReport.field.plan": "PM",
  "mobile.customReport.insight.title": "Insight",
  "mobile.customReport.insight.records": "View these records",
  "mobile.customReport.insight.recordsFor": "View records for {group}",
  "mobile.customReport.insight.dismiss": "Dismiss",
  "mobile.customReport.insight.dismissFor": "Dismiss the insight on {chart}",
  "mobile.customReport.insight.dismissFailed":
    "That didn’t go through. Try again.",
  "mobile.customReport.insight.failed":
    "Couldn’t check this chart for Insights.",
  "mobile.customReport.column.priority": "Priority",
  "mobile.customReport.column.status": "Status",
  "mobile.customReport.column.labour": "Estimated labour",
  "mobile.customReport.column.asset": "Asset",
  "mobile.customReport.column.location": "Location",
  "mobile.customReport.column.assignee": "Assignee",
  "mobile.customReport.column.from": "Stopped",
  "mobile.customReport.column.to": "Restarted",
  "mobile.customReport.column.hours": "Hours",
  "mobile.customReport.column.workOrder": "Work order",
  "mobile.customReport.column.date": "Date",
  "mobile.customReport.column.kind": "Kind",
  "mobile.customReport.column.item": "Item",
  "mobile.customReport.column.costCentre": "Cost centre",
  "mobile.customReport.column.amount": "Amount",
  "mobile.customReport.column.part": "Part",
  "mobile.customReport.column.storeroom": "Storeroom",
  "mobile.customReport.column.quantity": "Quantity",
  "mobile.customReport.column.plan": "PM",
  "mobile.customReport.column.crew": "Crew",
  "mobile.customReport.column.outcome": "Outcome",
  "mobile.customReport.period.label": "Period",
  "mobile.customReport.period.last": {
    one: "Last {count} day",
    other: "Last {count} days",
  },
  "mobile.customReport.period.week": "This week to date",
  "mobile.customReport.period.month": "This month to date",
  "mobile.customReport.period.quarter": "This quarter to date",
  "mobile.customReport.period.year": "This year to date",
  "mobile.customReport.period.between": "{from} to {to}",
  "mobile.customReport.period.fixed": "Choose dates",
  "mobile.customReport.period.from": "First day",
  "mobile.customReport.period.to": "Last day",
  "mobile.customReport.period.apply": "Apply",
  "mobile.customReport.period.wrongOrder":
    "The last day is before the first day.",
  "mobile.customReport.period.tooLong": "Choose {count} days or fewer.",
  "mobile.customReport.comparison.label": "Compare with",
  "mobile.customReport.comparison.none": "Nothing",
  "mobile.customReport.comparison.matched_elapsed":
    "Same days of the previous period",
  "mobile.customReport.comparison.full_previous": "Full previous period",
  "mobile.customReport.comparison.custom": "Other dates",
  "mobile.customReport.filter.all": "All",
  "mobile.customReport.filter.chosen": "Chosen",
  "mobile.customReport.filter.noCrew": "No crew",
  "mobile.customReport.filter.failed": "Couldn’t load this list",
  "mobile.customReport.filter.failedBody": "Your filters are unchanged.",
  "mobile.customReport.filter.close": "Close",
  "mobile.customReport.combined.title": "Combined records",
  "mobile.customReport.combined.separate":
    "Live figures with their own dates and filters. The report’s period and filters don’t change them.",
  "mobile.customReport.combined.byGroup": "{measures} by {group}",
  "mobile.customReport.combined.loading": "Working out the figures…",
  "mobile.customReport.combined.updating": "Updating the figures…",
  "mobile.customReport.combined.withheld":
    "Hum can’t check your access right now, so these figures are hidden. Reconnect or refresh to see them.",
  "mobile.customReport.combined.problem.gone":
    "These records aren’t available to you. Ask an Admin for access.",
  "mobile.customReport.combined.problem.period":
    "Hum can’t use these dates. The report’s author can change them on the web.",
  "mobile.customReport.combined.problem.field":
    "This uses a field that isn’t available any more. The report’s author can change it on the web.",
  "mobile.customReport.combined.problem.failed":
    "Couldn’t work out the figures.",
  "mobile.customReport.combined.raised": "Work orders raised {from} to {to}",
  "mobile.customReport.combined.onlyAssets": "Assets: {activity}",
  "mobile.customReport.combined.asOf": "Figures from {time}",
  "mobile.customReport.combined.notRecorded": "Not recorded",
  "mobile.customReport.combined.mixedUnits": "Different units",
  "mobile.customReport.combined.withMissing": "{amount} ({count} not recorded)",
  "mobile.customReport.combined.missingHours": {
    one: "{count} work order has no time logged",
    other: "{count} work orders have no time logged",
  },
  "mobile.customReport.combined.missingValues": {
    one: "{count} record has no value",
    other: "{count} records have no value",
  },
  "mobile.customReport.combined.overlap":
    "A record can be in more than one group, so the groups can add up to more than the total for: {measures}.",
  "mobile.customReport.combined.moreGroups": {
    one: "{count} more group isn’t shown. The total includes it.",
    other: "{count} more groups aren’t shown. The totals include them.",
  },
  "mobile.customReport.combined.leftLabour": {
    one: "{count} labour entry on these work orders isn’t for the chosen assets, so it’s left out.",
    other:
      "{count} labour entries on these work orders aren’t for the chosen assets, so they’re left out.",
  },
  "mobile.customReport.combined.leftParts": {
    one: "{count} parts entry on these work orders isn’t for the chosen assets, so it’s left out.",
    other:
      "{count} parts entries on these work orders aren’t for the chosen assets, so they’re left out.",
  },
  "mobile.customReport.combined.credit.by": "Work credit: {method}",
  "mobile.customReport.combined.credit.covered":
    "{credited} of {total} work orders credited",
  "mobile.customReport.combined.credit.credited":
    "Work orders credited: {credit}",
  "mobile.customReport.combined.credit.uncredited": {
    one: "{count} work order without credit",
    other: "{count} work orders without credit",
  },
  "mobile.customReport.combined.credit.overlap":
    "Everyone on a shared work order gets full credit, so credits can add up to more than the work orders.",
  "mobile.customReport.combined.credit.running": {
    one: "{count} work order still has a timer running, so its credit can change.",
    other:
      "{count} work orders still have a timer running, so their credit can change.",
  },
  "mobile.customReport.combined.records.for": "Records for {name}",
  "mobile.customReport.combined.records.assets": "Assets",
  "mobile.customReport.combined.records.workOrders": "Work orders",
  "mobile.customReport.combined.records.more": {
    one: "{count} more isn’t listed. The figures include it.",
    other: "{count} more aren’t listed. The figures include them.",
  },
  "mobile.work-orders.steps.addAmount": "Add {amount}",
  "mobile.work-orders.steps.amountRule": "Up to two decimal places.",
  "mobile.firstWeek.title": "Your first week",
  "mobile.firstWeek.count": "{done} of 6 done",
  "mobile.firstWeek.count.skipped": "{done} of 6 done, {skipped} skipped",
  "mobile.firstWeek.asOf": "{progress}, as of {time}",
  "mobile.firstWeek.seeAll": "See all six steps",
  "mobile.firstWeek.step.data": "Bring in your data",
  "mobile.firstWeek.step.labels": "Print QR labels",
  "mobile.firstWeek.step.people": "Invite your people",
  "mobile.firstWeek.step.pms": "Review and switch on your PMs",
  "mobile.firstWeek.step.close": "Close a work order from a phone",
  "mobile.firstWeek.step.report": "Look at your first report",
  "mobile.firstWeek.button.data": "Add an asset",
  "mobile.firstWeek.button.labels": "Print labels",
  "mobile.firstWeek.button.people": "Invite people",
  "mobile.firstWeek.button.pms": {
    one: "Review {count} PM",
    other: "Review {count} PMs",
  },
  "mobile.firstWeek.button.addPm": "Add a PM",
  "mobile.firstWeek.button.ready": "Open the {count}",
  "mobile.firstWeek.button.close": "Open work orders",
  "mobile.firstWeek.button.report": "Open Reports",
  "mobile.firstWeek.assets": {
    one: "{amount} asset",
    other: "{amount} assets",
  },
  "mobile.firstWeek.parts": { one: "{amount} part", other: "{amount} parts" },
  "mobile.firstWeek.data.none":
    "Nothing here yet. Import from the system you use now, or add your first assets by hand.",
  "mobile.firstWeek.data.here": "{assets} and {parts} are in Hum",
  "mobile.firstWeek.data.since":
    "{assets} and {parts} are in Hum. The first asset was added {day}.",
  "mobile.firstWeek.data.cameIn":
    "{assets} and {parts} are in Hum. The first came in {day}.",
  "mobile.firstWeek.data.imported": "An import finished",
  "mobile.firstWeek.data.importedOn": "An import finished {day}",
  "mobile.firstWeek.labels.none": "Anyone can scan one to report a problem",
  "mobile.firstWeek.labels.done": {
    one: "{labelled} of {amount} asset has a label",
    other: "{labelled} of {amount} assets have a label",
  },
  "mobile.firstWeek.people.none": "Only you so far",
  "mobile.firstWeek.people.haveAccess": {
    one: "{amount} other person has access, not invited yet",
    other: "{amount} other people have access, none invited yet",
  },
  "mobile.firstWeek.people.imported": {
    one: "{amount} came in with the import, not invited yet",
    other: "{amount} came in with the import, none invited yet",
  },
  "mobile.firstWeek.people.invited": "{invited} invited, {joined}",
  "mobile.firstWeek.people.joined": {
    one: "{amount} has joined",
    other: "{amount} have joined",
  },
  "mobile.firstWeek.pms.none": "No PMs yet",
  "mobile.firstWeek.pms.imported":
    "{off} came in switched off, so none has raised work yet",
  "mobile.firstWeek.pms.off": {
    one: "{amount} is switched off, so it hasn’t raised work yet",
    other: "{amount} are switched off, so none has raised work yet",
  },
  "mobile.firstWeek.pms.on": {
    one: "{on} of {amount} is on",
    other: "{on} of {amount} are on",
  },
  "mobile.firstWeek.close.none": "No work orders yet",
  "mobile.firstWeek.close.ready": {
    one: "{amount} is complete, ready to close",
    other: "{amount} are complete, ready to close",
  },
  "mobile.firstWeek.close.notReady": {
    one: "{amount} work order, not ready to close yet",
    other: "{amount} work orders, none ready to close yet",
  },
  "mobile.firstWeek.close.closed": "Closed in the phone app",
  "mobile.firstWeek.by": "by {name}",
  "mobile.firstWeek.on": "on {day}",
  "mobile.firstWeek.today": "today",
  "mobile.firstWeek.report.none":
    "There’s something to read once work is closed",
  "mobile.firstWeek.report.ready": {
    one: "{amount} work order closed this week, so there is something to read",
    other:
      "{amount} work orders closed this week, so there is something to read",
  },
  "mobile.firstWeek.report.record": "{report}, {day}",
  "mobile.firstWeek.report.opened": "You opened a report",
  "mobile.firstWeek.report.openedOn": "You opened a report {day}",
  "mobile.firstWeek.skippedFact": "Skipped. {fact}",
  "mobile.firstWeek.unknown": "The count didn’t load",
  "mobile.firstWeek.tryAgain": "Try again",
  "mobile.firstWeek.loading": "Loading your first week",
  "mobile.firstWeek.failed": "Your first week didn’t load",
  "mobile.firstWeek.failed.kept": "This is the list this phone last had.",
  "mobile.firstWeek.skip": "Skip",
  "mobile.firstWeek.skip.spoken": "Skip {step}",
  "mobile.firstWeek.putBack": "Put it back",
  "mobile.firstWeek.putBack.spoken": "Put back {step}",
  "mobile.firstWeek.spoken": "Step {number} of 6, {step}, {state}. {fact}",
  "mobile.firstWeek.spoken.done": "done",
  "mobile.firstWeek.spoken.skipped": "skipped",
  "mobile.firstWeek.spoken.toDo": "not done",
  "mobile.firstWeek.spoken.next": "not done, next",
  "mobile.firstWeek.spoken.unknown": "not known",
  "mobile.firstWeek.said.skipped": "{step} skipped. {progress}.",
  "mobile.firstWeek.said.putBack": "{step} put back. {progress}.",
  "mobile.firstWeek.said.done": "{step} done. {progress}.",
  "mobile.firstWeek.suggestion.label": "AI suggestion",
  "mobile.firstWeek.suggestion.from": "From",
  "mobile.firstWeek.suggestion.more": "and {more} more",
  "mobile.firstWeek.suggestion.today": "Today, {time}",
  "mobile.firstWeek.suggestion.on": "{day}, {time}",
  "mobile.firstWeek.suggestion.todayWithin": "today, {time}",
  "mobile.firstWeek.suggestion.fetchedThen": "Written and fetched {at}",
  "mobile.firstWeek.suggestion.fetchedLater":
    "Written {written}. Fetched {fetched}",
  "mobile.firstWeek.suggestion.notHere":
    "{code} isn’t on this phone yet. Try again after Hum syncs.",
  "mobile.firstWeek.finished":
    "That’s the first week done. This list won’t be on Today next time. It stays in More.",
  "mobile.firstWeek.onlySkipped": "Everything you didn’t skip is done.",
  "mobile.firstWeek.actions": "More actions",
  "mobile.firstWeek.hide": "Hide this list",
  "mobile.firstWeek.show": "Show on Today",
  "mobile.firstWeek.hidden": "Your first week is hidden",
  "mobile.firstWeek.undo": "Undo",
  "mobile.firstWeek.noSignal": "No signal since {time}",
  "mobile.firstWeek.noSignal.body":
    "These are the counts this phone last had. A step you skip is kept here and sent when you reconnect.",
  "mobile.firstWeek.import": "Import from another system",
  "mobile.firstWeek.import.where": "Done on a computer",
  "mobile.firstWeek.import.title": "Import is done on a computer",
  "mobile.firstWeek.import.body":
    "Open this address in a browser and sign in as you do here. This step turns done here too when the import finishes.",
  "mobile.firstWeek.import.share": "Share the address",
  "mobile.firstWeek.import.shareTitle": "Your Hum address",
} as const satisfies Catalog;
