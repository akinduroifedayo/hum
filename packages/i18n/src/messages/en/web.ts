import type { Catalog } from "../../index.ts";

// English words for the web surface, keyed "web.<area>.<what>". Keys never
// change meaning: give changed words a new key so translations can't go stale.
export const web = {
  "web.estimatedCost.label": "Estimated cost",
  "web.estimatedCost.none": "None",
  "web.estimatedCost.edit": "Edit estimate",
  "web.estimatedCost.optionalLabel": "Estimated cost (optional)",
  "web.estimatedCost.visibility":
    "One figure for the whole job. Everyone who can open the work order sees it.",
  "web.estimatedCost.invalid":
    "Enter 0 or more, with up to two decimals, below {limit}.",
  "web.estimatedCost.reserved": "Reserved parts come to {amount}",
  "web.estimatedCost.use": "Use {amount}",
  "web.estimatedCost.noParts": "No parts reserved yet",
  "web.estimatedCost.unpriced": {
    one: "{count} reserved part has no price, so it isn’t counted.",
    other: "{count} reserved parts have no price, so they aren’t counted.",
  },
  "web.estimatedCost.labour": "Labour hours {hours}, not in this amount",
  "web.estimatedCost.loading": "Checking reserved parts…",
  "web.estimatedCost.unavailable": "Couldn’t check the cost of reserved parts.",
  "web.statusMove.permit": "Waits for the permit or lockout check",
  "web.statusMove.approval": "Waits for approval",
  "web.statusMove.signoff": "Waits for checklist sign-off",
  "web.statusMove.closeout": "Waits for close-out",
  "web.statusMove.scheduleWait": "Needs a day and shift",
  "web.statusMove.media": "Waits for uploads",
  "web.statusMove.assignment": "Needs an assignment",
  "web.statusMove.checkpoints": "Waits for checkpoint decisions",
  "web.statusMove.access": "Needs permission",
  "web.statusMove.changed": "Review the changed status",
  "web.statusMove.holdWait": "Check the hold",
  "web.statusMove.reasonWait": "Needs a reason",
  "web.statusMove.review": "Review the work order",
  "web.statusMove.plan": "Plan it",
  "web.statusMove.schedule": "Schedule it",
  "web.statusMove.start": "Start it",
  "web.statusMove.hold": "Put it on hold",
  "web.statusMove.resume": "Resume it",
  "web.statusMove.complete": "Complete it",
  "web.statusMove.close": "Close it",
  "web.statusMove.reopen": "Reopen it",
  "web.statusMove.back": "Move it back",
  "web.statusMove.cancel": "Cancel it",
  "web.statusMove.choose": "Choose a status",
  "web.statusMove.pick": "Choose a hold reason",
  "web.statusMove.signed": "The checklist isn’t signed off yet.",
  "web.register.preview": "Preview plan for {title}",
  "web.register.actions": "Actions for {code}",
  "web.register.open": "Open work order",
  "web.register.copy": "Copy ID",
  "web.register.copied": "Copied {code}",
  "web.register.copyFailed": "Couldn’t copy {code}",
  "web.register.kit": "Parts kit",
  "web.register.machine": "Machine",
  "web.register.permit": "Permit",
  "web.register.tools": "Tools",
  "web.register.waiting": "Waiting on",
  "web.register.history": "History",
  "web.labour.find": "Find a person or role",
  "web.labour.noMatch": "No matching people",
  "web.stock.locate": "Find stock",
  "web.findSite": "Find a site by name or code",
  "web.noSiteMatches": "No sites match your search.",
  "web.record.sections": "Sections",
  "web.review.answered": "{done} of {total} answered",
  "web.review.changes": "Search changes",
  "web.review.empty": "No matching changes",
  "web.planner.jump": "Jump to date",
  "web.planner.go": "Show day",
  "web.planner.close": "Close preview",
  "web.planner.wide": "Wide columns",
  "web.sidebar.resize": "Resize list. Arrow keys adjust width, Enter resets.",
  "web.pms.fold": "Collapse asset groups",
  "web.pms.unfold": "Expand asset groups",
  "web.pms.search": "Search PMs",
  "web.sidebar.find": "Find an action",
  "web.sidebar.shortcuts": "Quick access",
  "web.settings.find": "Find a setting",
  "web.settings.noResults": "No matching settings",
  "web.settings.foot.discard": "Discard",
  "web.settings.foot.unsaved": "Unsaved changes",
  "web.settings.foot.notSaved": "These changes weren’t saved",
  "web.settings.foot.reloadFailed":
    "Hum couldn’t reload the saved settings. Try again.",
  "web.sidebar.toggle": "Toggle sidebar",
  "web.register.workspace": "Workspace",
  "web.register.maintenance": "Maintenance",
  "web.job.history": "Status history",
  "web.job.asset": "Open {name}",
  "web.pmHistory.chart": "Due cycles",
  "web.pmHistory.onTime": "On time",
  "web.pmHistory.missed": "Not on time",
  "web.pmHistory.compare": "{onTime} of {due} on time",
  "web.pmHistory.open": "Open {date}, {summary}",
  "web.pmHistory.controls": "Due cycles by date",
  "web.pmHistory.noDue": "No cycles due",
  "web.pmCompare.title": "Compared with the period before",
  "web.pmCompare.current": "This period",
  "web.pmCompare.previous": "Previous period",
  "web.pmCompare.trend": "Trend by date",
  "web.pmCompare.basis":
    "Each rate is on-time cycles over all due cycles in its period, not an average of percentages.",
  "web.pmCompare.up": {
    one: "Up {count} percentage point",
    other: "Up {count} percentage points",
  },
  "web.pmCompare.down": {
    one: "Down {count} percentage point",
    other: "Down {count} percentage points",
  },
  "web.pmCompare.same": "No change",
  "web.pmCompare.noRecords": "No PM records",
  "web.pmCompare.noHistory":
    "Hum has no PM records before {date}, so there is no change to show.",
  "web.pmCompare.noHistoryYet":
    "Hum has no PM records yet, so there is no change to show.",
  "web.pmCompare.partialHistory":
    "PM records start on {date}, partway through the previous period, so there is no change to show.",
  "web.pmCompare.nothingDueNow":
    "No PM cycles fell due in this period, so there is no change to show.",
  "web.pmCompare.nothingDueBefore":
    "No PM cycles fell due in the previous period, so there is no change to show.",
  "web.workQueue.layout": "Table layout",
  "web.workQueue.columns": "Columns",
  "web.workQueue.group": "Group by",
  "web.workQueue.ungroup": "No grouping",
  "web.workQueue.grouped": "Group by {field}",
  "web.workQueue.groupCount": { one: "{count} job", other: "{count} jobs" },
  "web.workQueue.priorityShort": "P{level}",
  "web.workQueue.find": "Find work, asset or location",
  "web.workQueue.mine": "Mine",
  "web.workQueue.dense": "Compact rows",
  "web.workQueue.split": "Split view",
  "web.workQueue.findLabel":
    "Find a work order by title, ID, asset or location",
  "web.workQueue.ascending": "{column} ascending",
  "web.workQueue.descending": "{column} descending",
  "web.workQueue.chosenStatuses": "Status: {statuses}",
  "web.purchase-approval.section": "Purchasing",
  "web.purchase-approval.title": "Limits and escalation",
  "web.purchase-approval.loading": "Loading purchasing settings",
  "web.purchase-approval.loadFailed": "Couldn’t load the purchasing settings",
  "web.purchase-approval.saveFailed": "Hum couldn’t save that. Try again.",
  "web.purchase-approval.reload": "Discard and reload",
  "web.purchase-approval.stale":
    "These settings changed. Reload before saving.",
  "web.purchase-approval.invalid":
    "Enter a valid amount for both limits, or leave both blank.",
  "web.purchase-approval.missing-request":
    "Add a request limit, or leave both blank.",
  "web.purchase-approval.missing-order":
    "Add an order limit, or leave both blank.",
  "web.purchase-approval.limits": "Approval limits",
  "web.purchase-approval.request": "Request limit",
  "web.purchase-approval.order": "Order limit",
  "web.purchase-approval.no-escalation": "No escalation manager",
  "web.purchase-approval.leave":
    "You have unsaved purchasing settings for {site}.",
  "web.purchases.exampleManager": "Casey",
  "web.purchases.filterStatus": "Purchase status",
  "web.purchases.allStates": "All statuses",
  "web.purchases.shown": "{count} shown",
  "web.purchases.shownLoaded": "{count} in loaded results",
  "web.purchases.openingSuggestion": "Opening the suggestion…",
  "web.purchases.chooseOrder": "Select a purchase order",
  "web.purchases.noOrders": "No purchase orders yet",
  "web.purchases.noRequests": "No purchase requests yet",
  "web.purchases.reset": "Clear filters",
  "web.purchases.needsApproval": "Needs approval",
  "web.purchases.fixtureActor": "Fixture actor",
  "web.purchases.confirmExternalDispatch":
    "Confirm that the order has already been sent outside Hum.",
  "web.purchases.backToNotifications": "Back to notifications",
  "web.purchases.loadingOrder": "Loading purchase order…",
  "web.purchases.backToPurchases": "Back to Purchases",
  "web.purchases.pickBin": "Select by bin",
  "web.purchases.searchBins": "Find bin, storeroom or part",
  "web.purchases.findWork": "Find work order or ID",
  "web.purchases.currentTerms": "Current terms",
  "web.purchases.pricing": "Quantity & pricing",
  "web.purchases.deliveryTerms": "Delivery",
  "web.purchases.perUnit": "{price} {currency} / {unit}",
  "web.purchases.wholePack": "{price} {currency} · Packs of {size} only",
  "web.purchases.pack": "{price} {currency} · Pack of {size}",
  "web.purchases.onHand": "On hand",
  "web.purchases.free": "Available",
  "web.purchases.inbound": "On order",
  "web.purchases.siteStock": "All bins at this site",
  "web.purchases.rounding": "{ordered} units in whole packs · {extra} extra",
  "web.purchases.leadEstimate": "Lead estimate",
  "web.purchases.leadDays": { one: "{count} day", other: "{count} days" },
  "web.purchases.vendorChanged": "Vendor changed",
  "web.purchases.unitsIncreased": "Stock units increased",
  "web.purchases.costIncreased": "{amount} increase",
  "web.purchases.unitCostIncreased": "Unit cost increased",
  "web.purchases.invalidUnits":
    "Enter a positive whole quantity that fits the offer.",
  "web.purchases.invalidJobUnits":
    "Enter whole job units within the requested quantity.",
  "web.purchases.loadFailed": "Couldn’t load purchases",
  "web.purchases.moreFailed": "Couldn’t load more purchases.",
  "web.purchases.recordFailed": "This purchase didn’t load.",
  "web.purchases.ordered": "Ordered",
  "web.purchases.amount": "Amount",
  "web.purchases.madeFor": "What it is for",
  "web.purchases.enterDelivery": "Enter the units that arrived.",
  "web.purchases.leftOver": "Held and still due",
  "web.purchases.rejectReason": "Write a reason to reject.",
  "web.purchases.closeReason": "Write a reason to close units.",
  "web.purchases.dateFailed": "The date didn’t save. Try again.",
  "web.purchases.optionsFailed":
    "The parts, vendors or prices didn’t load. Try again.",
  "web.purchases.binsFailed": "The storerooms didn’t load. Try again.",
  "web.purchases.draftIncomplete":
    "Choose a part, where it goes, a vendor and the units first.",
  "web.purchases.changeFailed":
    "This change didn’t go through. Check what you entered and try again.",
  "web.documents-copy.words.partFile": "Part · {name} · {file}",
  "web.comments.photo": "Comment photo",
  "web.comments.uploading": "Uploading",
  "web.comments.guest": "Guest",
  "web.comments.actions": "Comment actions",
  "web.comments.edit": "Edit",
  "web.comments.withdraw": "Withdraw",
  "web.comments.toRequester": "To requester",
  "web.comments.withdrawn": "Withdrawn by {name} · {time}",
  "web.comments.edited": "edited",
  "web.comments.history": "History",
  "web.comments.historyTitle": "Comment history",
  "web.comments.current": "Now showing",
  "web.comments.version": "Version {number}",
  "web.comments.internal": "Internal",
  "web.comments.reachStatusOnly": "Shown on the status page only.",
  "web.comments.reachByEmail":
    "The requester sees this on their status page and by email.",
  "web.comments.reachWithoutEmail":
    "Shown on the status page. No email: the requester didn’t give one.",
  "web.comments.label": "Comment",
  "web.comments.write": "Write a comment…",
  "web.comments.canReadRequest": "Can read this request",
  "web.comments.canRead": "Can read {record}",
  "web.comments.removePhoto": "Remove photo",
  "web.comments.lateEdit":
    "Your edit wasn’t applied. It reached Hum after the 15 minutes.",
  "web.comments.uploadFailed":
    "The comment is posted. The photo upload paused.",
  "web.comments.writeFailed":
    "The change didn’t reach Hum. Your draft is kept.",
  "web.comments.offline": "Connect to Hum to post your comment.",
  "web.comments.attachPhoto": "Attach a photo",
  "web.comments.mention": "Mention someone",
  "web.comments.discard": "Discard",
  "web.comments.cancel": "Cancel",
  "web.comments.postNew": "Post as new comment",
  "web.comments.retry": "Try again",
  "web.comments.save": "Save edit",
  "web.comments.send": "Send to requester",
  "web.comments.comment": "Comment",
  "web.comments.loadFailedTitle": "Couldn’t load comments",
  "web.comments.loadOfflineBody": "Connect to Hum to load comments.",
  "web.comments.draftKept": "Your draft is kept.",
  "web.comments.loading": "Loading comments",
  "web.comments.empty": "No comments yet",
  "web.comments.emptyPrompt":
    "Ask a question or tell the next shift what you found.",
  "web.comments.emptyWorkOrder":
    "Everyone who can read this work order sees it.",
  "web.comments.emptyPurchaseOrder":
    "Everyone who can read this purchase order sees it.",
  "web.comments.emptyAsset": "Everyone who can read this asset sees it.",
  "web.comments.emptyRequest":
    "Everyone who can read this request sees it. The requester sees only messages marked To requester.",
  "web.comments.confirmWithdraw": "Withdraw this comment?",
  "web.comments.details": "Details",
  "web.comments.activity": "Activity",
  "web.comments.messages": "Messages from the maintenance team",
  "web.comments.message": "Message from the maintenance team",
  "web.comments.saved": "Saved on device",
  "web.comments.queued": "Queued",
  "web.comments.needsReview": "Needs review",
  "web.comments.editLeft": {
    one: "Edit · {count} min left",
    other: "Edit · {count} min left",
  },

  "web.ask.title": "Ask Hum",
  "web.ask.place": "{site} · {scope}",
  "web.ask.about": "About {scope}",
  "web.ask.restore": "Return to Ask Hum",
  "web.ask.restoreScope": "Ask Hum: {scope}",
  "web.ask.move": "Move Ask Hum to the other side",
  "web.ask.moveHelp":
    "Drag to move. Arrow keys also move the window, and Home returns it to the corner.",
  "web.ask.resize": "Resize Ask Hum",
  "web.ask.resizeHelp":
    "Drag to resize. Arrow keys also change the size, and Home resets it.",
  "web.ask.larger": "Make Ask Hum larger",
  "web.ask.smaller": "Make Ask Hum smaller",
  "web.ask.minimize": "Minimize Ask Hum",
  "web.ask.close": "End conversation and close",
  "web.ask.new": "New conversation",
  "web.ask.checking": "Checking your access and records",
  "web.ask.empty": "What do you need to know?",
  "web.ask.conversation": "Conversation",
  "web.ask.suggested": "Suggested questions",
  "web.ask.question": "Your question",
  "web.ask.placeholder": "Ask about these jobs",
  "web.ask.send": "Send question",
  "web.ask.note":
    "Answers come from this site’s Backlog. Open a job to check it.",
  "web.ask.offline": "Connect to Hum to ask a question.",
  "web.ask.weekPlaceholder": "Ask about this site",
  "web.ask.weekNote":
    "Answers come from this site’s records. Open a record to check it.",
  "web.ask.weekUnsupported":
    "Hum can’t answer that from this site’s records. Try a suggested question.",
  "web.ask.sources": "Records in this answer",
  "web.ask.critical": "Covers a critical asset",
  "web.ask.sourceGone":
    "That record is no longer in this answer, so Hum didn’t open it.",
  "web.ask.records": "Work orders in this answer",
  "web.ask.showAll": "Show all {total}",
  "web.ask.showFewer": "Show fewer",
  "web.ask.citationGone":
    "That job is no longer in this answer, so Hum didn’t open it.",
  "web.ask.draftGone":
    "That draft is no longer available, so there is nothing to review.",
  "web.ask.reviewDraft": "Review draft",
  "web.ask.rejectDraft": "Reject draft",
  "web.ask.switchJob": "Ask about this job",
  "web.ask.switchAsset": "Ask about this asset",
  "web.ask.switchPage": "Ask about this page",
  "web.ask.backlog": "Ask about this backlog",
  "web.ask.starter.asset": "Which backlog jobs concern this asset?",
  "web.ask.starter.jobs": "Which jobs are in the backlog?",
  "web.ask.starter.urgent": "Show P1 jobs",
  "web.ask.starter.high": "Show P1 and P2 jobs",
  "web.ask.starter.jobAsset": "Which jobs concern this asset?",
  "web.ask.starter.jobAssetUrgent": "Which P1 jobs concern this asset?",
  "web.ask.starter.followUp": "Draft a follow-up work order",
  "web.ask.starter.followUpFill": "Draft a follow-up: ",

  "web.recordSearch.clear": "Clear search",
  "web.assets.total": "Assets",
  "web.assets.chooseVisible": "Select all assets on this page",
  "web.assets.sections": "Asset sections",
  "web.assets.maintenance": "Maintenance",
  "web.assets.spares": "Spare parts",
  "web.assets.copiedPm": "Copied from {type} defaults",
  "web.assets.register": "Asset register",
  "web.assets.withWork": "With open work",
  "web.assets.openWork": "Open jobs",
  "web.assets.filter": "Filter equipment",
  "web.assets.sort": "Sort equipment",
  "web.assets.sortAscending": "Sort ascending",
  "web.assets.sortDescending": "Sort descending",
  "web.assets.openAt": {
    one: "Open {count} job on {asset}",
    other: "Open {count} jobs on {asset}",
  },
  "web.assets.openRecord": "Open asset",
  "web.assets.direct": "Open work on this asset only",
  "web.assets.openCount": {
    one: "{count} open job here",
    other: "{count} open jobs here",
  },
  "web.assets.stopped": "Stopped",
  "web.assets.return": "Back to register",
  "web.assets.directory": "Locations",
  "web.assets.allStates": "All",
  "web.assets.check": "Readings to check",
  "web.assets.reset": "Clear filters",
  "web.assets.empty": "No matching assets",
  "web.workOrders.reportPhoto": "Request photo",
  "web.workOrders.closePhoto": "Close photo",
  "web.workOrders.noPhoto": "Photo unavailable",
  "web.workQueue.new": "New",
  "web.workQueue.kit": "Parts kit pending",
  "web.workQueue.machine": "Machine check pending",
  "web.workQueue.permit": "Permit or lockout pending",
  "web.workQueue.tools": "Tools or contractor pending",
  "web.record-page.reviewChecks": "Review checks",
  "web.record-page.confirmFirst": "Confirm before starting",
  "web.workOrders.unplanned": "Unplanned",
  "web.imported.mark": "Imported",
  "web.imported.heading": "From the old system",
  "web.imported.kept":
    "Kept as the file gave it. It adds no time, stock or cost in Hum.",
  "web.imported.notInFile": "Not in the file",
  "web.imported.noClosedDay": "No closing date",
  "web.imported.number": "Old number",
  "web.imported.created": "Created",
  "web.imported.due": "Due",
  "web.imported.started": "Started",
  "web.imported.completed": "Completed",
  "web.imported.closed": "Closed",
  "web.imported.assignedTo": "Assigned to",
  "web.imported.completedBy": "Completed by",
  "web.imported.primaryUser": "Primary user",
  "web.imported.contractors": "Contractors",
  "web.imported.line": "Line {number} of {count}",
  "web.imported.problem": "Problem",
  "web.imported.cause": "Cause",
  "web.imported.remedy": "Remedy",
  "web.imported.timeTaken": "Time taken",
  "web.imported.partsUsed": "Parts used",
  "web.workOrders.startedBy": "Started on the spot by {name}",
  "web.App.App": "Hum",
  "web.App.App.2": "Server",
  "web.App.App.3": "Database",
  "web.App.App.4": "Re-check",
  "web.agents-copy.agentsCopy.programs": "Agents and integrations",
  "web.agents-copy.agentsCopy.programsTab": "Agents & integrations",
  "web.agents-copy.agentsCopy.agentCount": {
    one: "{count} agent",
    other: "{count} agents",
  },
  "web.agents-copy.agentsCopy.integrationCount": {
    one: "{count} integration",
    other: "{count} integrations",
  },
  "web.agents-copy.agentsCopy.badge": "Agent",
  "web.agents-copy.agentsCopy.integrationBadge": "Integration",
  "web.agents-copy.agentsCopy.serviceAccount":
    "Service account · acts for nobody",
  "web.agents-copy.agentsCopy.actsFor": "Acts for {name} · own key",
  "web.agents-copy.agentsCopy.keyRevoked": "Key revoked",
  "web.agents-copy.agentsCopy.actsForEnded":
    "Acts for {name} · access ended {day}",
  "web.agents-copy.agentsCopy.keyOff": { one: "Key off", other: "Keys off" },
  "web.agents-copy.agentsCopy.offUntil":
    "off until {first}’s access is restored",
  "web.agents-copy.agentsCopy.issueOnceRestored":
    "You can issue a new key once {first}’s access is restored.",
  "web.agents-copy.agentsCopy.noKey": "—",
  "web.agents-copy.agentsCopy.ending": "…{last}",
  "web.agents-copy.agentsCopy.emptyTitleV2":
    "No agents or integrations connected",
  "web.agents-copy.agentsCopy.emptyBodyV2":
    "Add one to give it a role and a key. It can read what that role can and propose changes for a person to confirm.",
  "web.agents-copy.agentsCopy.addProgram": "Add agent or integration",
  "web.agents-copy.agentsCopy.addTitle": "Add an agent or integration",
  "web.agents-copy.agentsCopy.whatIsIt": "What is it?",
  "web.agents-copy.agentsCopy.whatIsItHelp":
    "Both follow the same rules: a key, a role, and changes that wait for a person until you allow them.",
  "web.agents-copy.agentsCopy.kindHelp.agent":
    "An AI program, such as an assistant that plans work.",
  "web.agents-copy.agentsCopy.kindHelp.integration":
    "A program that isn’t AI, such as a sensor gateway or an ERP.",
  "web.agents-copy.agentsCopy.kindBlank": "Choose what it is.",
  "web.agents-copy.agentsCopy.markHelp":
    "Everything it does will be marked like this. The kind can’t be changed later.",
  "web.agents-copy.agentsCopy.addAndIssueKey": "Add and issue key",
  "web.agents-copy.agentsCopy.addAndIssue": "Add agent and issue key",
  "web.agents-copy.agentsCopy.addIntegrationAndIssue":
    "Add integration and issue key",
  "web.agents-copy.agentsCopy.notAdded":
    "Couldn’t add {name}. Nothing was saved.",
  "web.agents-copy.agentsCopy.name": "Name",
  "web.agents-copy.agentsCopy.actsForLabel": "Acts for",
  "web.agents-copy.agentsCopy.nobodyV2": "Nobody, it’s a service account",
  "web.agents-copy.agentsCopy.roles": "Roles",
  "web.agents-copy.agentsCopy.nameBlankV2": "Give it a name.",
  "web.agents-copy.agentsCopy.actsForInvalid": "Pick someone from the list.",
  "web.agents-copy.agentsCopy.addedBy": "Added by {name} · {day}",
  "web.agents-copy.agentsCopy.addedOn": "Added {day}",
  "web.agents-copy.agentsCopy.key": "Key",
  "web.agents-copy.agentsCopy.keyEndingIn": "Key ending in",
  "web.agents-copy.agentsCopy.issuedBy": "Issued {day} by {name}",
  "web.agents-copy.agentsCopy.issuedOn": "Issued {day}",
  "web.agents-copy.agentsCopy.noExpiry": "no expiry",
  "web.agents-copy.agentsCopy.worksForApiV2":
    "works for the API and the MCP server",
  "web.agents-copy.agentsCopy.lastUsed": "Last used {time}",
  "web.agents-copy.agentsCopy.notUsedYet": "Not used yet",
  "web.agents-copy.agentsCopy.revokeKey": "Revoke key",
  "web.agents-copy.agentsCopy.issueNewKey": "Issue new key",
  "web.agents-copy.agentsCopy.revokedBy":
    "{name} · {time} · its calls are refused.",
  "web.agents-copy.agentsCopy.revokedAt": "{time} · its calls are refused.",
  "web.agents-copy.agentsCopy.onceTitle":
    "Copy {name}’s key now. You won’t see it again.",
  "web.agents-copy.agentsCopy.onceHelpV2":
    "Works for the API and the MCP server. It has no expiry. Revoke it here at any time; its next call is then refused. Hum keeps only the last 4 characters.",
  "web.agents-copy.agentsCopy.copy": "Copy",
  "web.agents-copy.agentsCopy.lastActivity": "Last activity",
  "web.agents-copy.agentsCopy.keyLastUsed": "Key last used",
  "web.agents-copy.agentsCopy.otherSites": {
    one: "1 other site",
    other: "{count} other sites",
  },
  "web.agents-copy.agentsCopy.onlyAdminAtSettings":
    "Only an Admin at {sites} can change {name}’s key and read-only.",
  "web.agents-copy.agentsCopy.onlyCompanyAdminSettings":
    "Only a company-level Admin can change {name}’s key and read-only.",
  "web.agents-copy.agentsCopy.youreAdminAt": "You’re Admin at {sites}.",
  "web.agents-copy.agentsCopy.readOnlyOn": "On",
  "web.agents-copy.agentsCopy.readOnlyOff": "Off",
  "web.agents-copy.agentsCopy.neverGranted": "Never granted",
  "web.agents-copy.agentsCopy.neverGrantedHelp":
    "No agent or integration can be given these.",
  "web.agents-copy.agentsCopy.refusedGrants": "change this agent’s grants",
  "web.agents-copy.agentsCopy.refusedGrantsIntegration":
    "change this integration’s grants",
  "web.agents-copy.agentsCopy.refusedReadOnlyIntegration":
    "change this integration’s key and read-only",
  "web.agents-copy.agentsCopy.refusedReadOnly":
    "change this agent’s key and read-only",
  "web.agent-proposals-copy.proposalsCopy.segment": "Agent proposals",
  "web.agent-proposals-copy.proposalsCopy.introV2":
    "What agents and integrations want to change at {site}. Nothing is saved until a person confirms.",
  "web.agent-proposals-copy.proposalsCopy.from": "Show proposals from",
  "web.agent-proposals-copy.proposalsCopy.fromEveryone": "From: everyone",
  "web.agent-proposals-copy.proposalsCopy.fromProgram": "From: {agent}",
  "web.agent-proposals-copy.proposalsCopy.newChip": "New",
  "web.agent-proposals-copy.proposalsCopy.newWorkOrder": "New work order",
  "web.agent-proposals-copy.proposalsCopy.newWorkOrderAt":
    "New work order · {place}",
  "web.agent-proposals-copy.proposalsCopy.openWorkOrder": "Open work order",
  "web.agent-proposals-copy.proposalsCopy.newAsset": "New asset",
  "web.agent-proposals-copy.proposalsCopy.newAssetAt": "New asset · {place}",
  "web.agent-proposals-copy.proposalsCopy.newLocation": "New location",
  "web.agent-proposals-copy.proposalsCopy.newLocationAt":
    "New location · {place}",
  "web.agent-proposals-copy.proposalsCopy.newRequest": "New request",
  "web.agent-proposals-copy.proposalsCopy.newRequestOn":
    "New request on {place}",
  "web.agent-proposals-copy.proposalsCopy.on": "On",
  "web.agent-proposals-copy.proposalsCopy.requestSent":
    "Request sent to triage",
  "web.agent-proposals-copy.proposalsCopy.requestPaused":
    "Requests are paused for this asset or location, so nothing was sent. Confirm this once they are back on, or reject it.",
  "web.agent-proposals-copy.proposalsCopy.requestPlaceGone":
    "This asset or location was removed or retired, so nothing was sent. You can reject this proposal.",
  "web.agent-proposals-copy.proposalsCopy.requestWordsProblem":
    "Say what’s wrong, in up to {max} characters.",
  "web.agent-proposals-copy.proposalsCopy.openAsset": "Open asset",
  "web.agent-proposals-copy.proposalsCopy.openLocation": "Open location",
  "web.agent-proposals-copy.proposalsCopy.openRequest": "Open request",
  "web.agent-proposals-copy.proposalsCopy.proposalWaiting": "Proposal waiting",
  "web.agent-proposals-copy.proposalsCopy.agentsWords": "{agent}’s words",
  "web.agent-proposals-copy.proposalsCopy.aboutAgent": "About this agent",
  "web.agent-proposals-copy.proposalsCopy.aboutIntegration":
    "About this integration",
  "web.agent-proposals-copy.proposalsCopy.earlierIntegration":
    "Earlier from this integration",
  "web.agent-proposals-copy.proposalsCopy.role": "Role",
  "web.agent-proposals-copy.proposalsCopy.roleAt": "{role} at {site}",
  "web.agent-proposals-copy.proposalsCopy.canWrite": "Can write",
  "web.agent-proposals-copy.proposalsCopy.proposalsOnly": "Proposals only",
  "web.agent-proposals-copy.proposalsCopy.key": "Key",
  "web.agent-proposals-copy.proposalsCopy.keyEnding": "…{ending}",
  "web.agent-proposals-copy.proposalsCopy.earlier": "Earlier from this agent",
  "web.agent-proposals-copy.proposalsCopy.confirmedWord": "Confirmed",
  "web.agent-proposals-copy.proposalsCopy.editedWord": "Edited",
  "web.agent-proposals-copy.proposalsCopy.rejectedWord": "Rejected",
  "web.agent-proposals-copy.proposalsCopy.keyConfirm": "C confirm",
  "web.agent-proposals-copy.proposalsCopy.keyEdit": "E edit",
  "web.agent-proposals-copy.proposalsCopy.field": "Field",
  "web.agent-proposals-copy.proposalsCopy.now": "Now",
  "web.agent-proposals-copy.proposalsCopy.proposed": "Proposed",
  "web.agent-proposals-copy.proposalsCopy.basedOn": "Proposal was based on",
  "web.agent-proposals-copy.proposalsCopy.changed": "Changed",
  "web.agent-proposals-copy.proposalsCopy.notChanged":
    "Not changed since the proposal",
  "web.agent-proposals-copy.proposalsCopy.alreadyMatches":
    "Already matches the proposal",
  "web.agent-proposals-copy.proposalsCopy.keepFor": "For {field} keep:",
  "web.agent-proposals-copy.proposalsCopy.keepNow": "{value} (now)",
  "web.agent-proposals-copy.proposalsCopy.keepProposed": "{value} (proposed)",
  "web.agent-proposals-copy.proposalsCopy.why": "Why:",
  "web.agent-proposals-copy.proposalsCopy.noSources": "No sources given",
  "web.agent-proposals-copy.proposalsCopy.noSupport":
    "No support given. Check the change yourself before you confirm.",
  "web.agent-proposals-copy.proposalsCopy.noSupportReader": "No support given.",
  "web.agent-proposals-copy.proposalsCopy.confirm": "Confirm",
  "web.agent-proposals-copy.proposalsCopy.confirmChoices":
    "Confirm with my choices",
  "web.agent-proposals-copy.proposalsCopy.edit": "Edit",
  "web.agent-proposals-copy.proposalsCopy.reject": "Reject",
  "web.agent-proposals-copy.proposalsCopy.nothingSaved":
    "Nothing saved until you confirm",
  "web.agent-proposals-copy.proposalsCopy.saveAndConfirm": "Save and confirm",
  "web.agent-proposals-copy.proposalsCopy.cancel": "Cancel",
  "web.agent-proposals-copy.proposalsCopy.editedNote":
    "Edited · {agent} proposed {value}",
  "web.agent-proposals-copy.proposalsCopy.urgency": "Urgency",
  "web.agent-proposals-copy.proposalsCopy.suggests":
    "{agent} suggests {urgency}. A person always sets urgency.",
  "web.agent-proposals-copy.proposalsCopy.setFromUrgency":
    "Set from urgency and criticality",
  "web.agent-proposals-copy.proposalsCopy.prioritySaved":
    "This is the priority saved.",
  "web.agent-proposals-copy.proposalsCopy.offline":
    "No connection since {time}. You can read proposals. Confirm, Edit and Reject come back when you reconnect, so a decision is never made on old data.",
  "web.agent-proposals-copy.proposalsCopy.commentConfirmedToast":
    "Confirmed {agent}’s comment on {code}",
  "web.agent-proposals-copy.proposalsCopy.commentEditConfirmedToast":
    "Confirmed {agent}’s edit to its comment on {code}",
  "web.agent-proposals-copy.proposalsCopy.tells": "Tells",
  "web.agent-proposals-copy.proposalsCopy.tellsYou":
    "{names}, when you confirm",
  "web.agent-proposals-copy.proposalsCopy.tellsOnce":
    "{names}, once it’s confirmed",
  "web.agent-proposals-copy.proposalsCopy.confirmUntil":
    "Can be confirmed until {time}",
  "web.agent-proposals-copy.proposalsCopy.editedComment":
    "Edited before it was confirmed",
  "web.agent-proposals-copy.proposalsCopy.commentTooLong":
    "Use 4,000 characters or fewer.",
  "web.agent-proposals-copy.proposalsCopy.mentionRefused":
    "Someone this mentions can’t read the work order, so it can’t be posted.",
  "web.agent-proposals-copy.proposalsCopy.confirmedToast": {
    one: "Confirmed 1 change to {code}",
    other: "Confirmed {count} changes to {code}",
  },
  "web.agent-proposals-copy.proposalsCopy.rejectedToast":
    "Rejected {agent}’s proposal",
  "web.agent-proposals-copy.proposalsCopy.createdToast":
    "Created {code} from {agent}’s proposal",
  "web.agent-proposals-copy.proposalsCopy.openCode": "Open {code}",
  "web.agent-proposals-copy.proposalsCopy.rejectTitle":
    "Reject {agent}’s proposal?",
  "web.agent-proposals-copy.proposalsCopy.rejectReason":
    "Reason · required, {agent} gets this back",
  "web.agent-proposals-copy.proposalsCopy.rejectTooLong":
    "Use 500 characters or fewer.",
  "web.agent-proposals-copy.proposalsCopy.rejectFailed":
    "Hum couldn’t reject this proposal. Your reason is still here. Try again.",
  "web.agent-proposals-copy.proposalsCopy.roleRefused":
    "Your roles here changed, so nothing was saved.",
  "web.agent-proposals-copy.proposalsCopy.gone":
    "This proposal isn’t here any more, so nothing was saved.",
  "web.agent-proposals-copy.proposalsCopy.lateNotSaved":
    "{name}: Hum didn’t save your choice on {agent}’s proposal. If it’s still waiting, try again.",
  "web.agent-proposals-copy.proposalsCopy.lateGone":
    "{name}: {agent}’s proposal isn’t here any more, so nothing was saved.",
  "web.agent-proposals-copy.proposalsCopy.lateUnsure":
    "{name}: The connection dropped, so Hum can’t tell if your choice on {agent}’s proposal was saved. Check the proposal.",
  "web.agent-proposals-copy.proposalsCopy.confirmedReading":
    "Confirmed the reading for {meter} on {code}",
  "web.agent-proposals-copy.proposalsCopy.meter": "Meter",
  "web.agent-proposals-copy.proposalsCopy.lastReading": "Last reading",
  "web.agent-proposals-copy.proposalsCopy.newReading": "New reading",
  "web.agent-proposals-copy.proposalsCopy.ifFlagged":
    "{flag}. If you confirm it, it’s saved as flagged and doesn’t count towards due points until someone checks it.",
  "web.agent-proposals-copy.proposalsCopy.ifFlaggedReader":
    "{flag}. If it’s confirmed, it’s saved as flagged and doesn’t count towards due points until someone checks it.",
  "web.agent-proposals-copy.proposalsCopy.returned.role":
    "This was confirmed but not saved: whoever confirmed it can’t make this change here any more. It’s waiting again.",
  "web.agent-proposals-copy.proposalsCopy.returned.flag":
    "This was confirmed but not saved: something else changed on the meter first, and Hum now checks this reading differently. It’s waiting again.",
  "web.agent-proposals-copy.proposalsCopy.returned.mention":
    "This was confirmed but not posted: someone it mentions can’t read the work order any more. It’s waiting again.",
  "web.agent-proposals-copy.proposalsCopy.returned.notSaved":
    "This was confirmed but Hum couldn’t save it. It’s waiting again.",
  "web.agent-proposals-copy.proposalsCopy.returnedToast.role":
    "{name}: {agent}’s proposal wasn’t saved. Your role can’t make this change here any more, so it’s waiting again.",
  "web.agent-proposals-copy.proposalsCopy.returnedToast.flag":
    "{name}: {agent}’s reading wasn’t saved. Something else changed on the meter first, so it’s waiting again. Check it once more.",
  "web.agent-proposals-copy.proposalsCopy.returnedToast.mention":
    "{name}: {agent}’s comment wasn’t posted. Someone it mentions can’t read the work order any more, so it’s waiting again.",
  "web.agent-proposals-copy.proposalsCopy.returnedToast.notSaved":
    "{name}: Hum couldn’t save {agent}’s proposal, so it’s waiting again.",
  "web.agent-proposals-copy.proposalsCopy.undoRefused":
    "{name}: Hum couldn’t undo your choice on {agent}’s proposal. It has changed since, or isn’t here any more.",
  "web.agent-proposals-copy.proposalsCopy.undoTooLate":
    "{name}: It was too late to undo your choice on {agent}’s proposal.",
  "web.agent-proposals-copy.proposalsCopy.undoUnsure":
    "{name}: Hum can’t tell if your choice on {agent}’s proposal was undone. Check the proposal.",
  "web.agent-proposals-copy.proposalsCopy.keepProposal": "Keep proposal",
  "web.agent-proposals-copy.proposalsCopy.rejectProposal": "Reject proposal",
  "web.agent-proposals-copy.proposalsCopy.emptyTitle": "Nothing to review",
  "web.agent-proposals-copy.proposalsCopy.emptyBodyV2":
    "When an agent or integration proposes a change you could make yourself, it waits here and in your Inbox.",
  "web.agent-proposals-copy.proposalsCopy.queueFailed":
    "Couldn’t load proposals",
  "web.agent-proposals-copy.proposalsCopy.tryAgain": "Try again",
  "web.agent-proposals-copy.proposalsCopy.oneFailed":
    "Couldn’t load this proposal",
  "web.agent-proposals-copy.proposalsCopy.oneFailedRecord":
    "Nothing was changed. Try again, or open {code} to see the record.",
  "web.agent-proposals-copy.proposalsCopy.oneFailedCreate":
    "Nothing was created. Try again.",
  "web.agent-proposals-copy.proposalsCopy.confirmedBy":
    "Proposed by {agent} · confirmed by {name}",
  "web.agent-proposals-copy.proposalsCopy.editedBy":
    "Proposed by {agent} · edited by {name}",
  "web.agent-proposals-copy.proposalsCopy.someone": "Someone",
  "web.ai-copy.aiCopy.ai": "AI settings",
  "web.ai-copy.aiCopy.settings": "Settings",
  "web.ai-copy.aiCopy.providerSetup": "AI provider setup",
  "web.ai-copy.aiCopy.providerSetupRow": "Provider setup",
  "web.ai-copy.aiCopy.noTraining":
    "Customer data is never used for model training.",
  "web.ai-copy.aiCopy.onTitle": "AI is on",
  "web.ai-copy.aiCopy.offTitle": "AI is off for this site",
  "web.ai-copy.aiCopy.unavailableTitle": "AI provider couldn’t be reached",
  "web.ai-copy.aiCopy.setUpAgainTitle": "AI provider must be set up again",
  "web.ai-copy.aiCopy.atSite": "AI at this site",
  "web.ai-copy.aiCopy.provider": "Provider in use",
  "web.ai-copy.aiCopy.providerGroup": "Provider",
  "web.ai-copy.aiCopy.providerOptions":
    "On · Own key · Own agent · Local model on self-host · Off",
  "web.ai-copy.aiCopy.siteChanged": "on",
  "web.ai-copy.aiCopy.siteChanged.2": "off",
  "web.ai-copy.aiCopy.siteChanged.3": "AI turned {value} at this site.",
  "web.ai-copy.aiCopy.features": "Features",
  "web.ai-copy.aiCopy.featureSaved": "on",
  "web.ai-copy.aiCopy.featureSaved.2": "off",
  "web.ai-copy.aiCopy.featureSaved.3": "{feature} turned {value}.",
  "web.ai-copy.aiCopy.useFeature.structured_close_out":
    "Use AI for structured close-out",
  "web.ai-copy.aiCopy.useFeature.ask_hum": "Use Ask Hum",
  "web.ai-copy.aiCopy.useFeature.triage_suggestions":
    "Use AI for triage suggestions",
  "web.ai-copy.aiCopy.useFeature.pm_drafts": "Use AI for PM drafts",
  "web.ai-copy.aiCopy.useFeature.pm_interval_proposals":
    "Use AI for PM interval proposals",
  "web.ai-copy.aiCopy.useFeature.week_drafts": "Use AI for week drafts",
  "web.ai-copy.aiCopy.useFeature.purchase_suggestions":
    "Use AI for purchase suggestions",
  "web.ai-copy.aiCopy.useFeature.nameplate_reading":
    "Use AI for nameplate reading",
  "web.ai-copy.aiCopy.useFeature.import_matching": "Use AI for import matching",
  "web.ai-copy.aiCopy.useFeature.report_drafts": "Use AI for report drafts",
  "web.ai-copy.aiCopy.useFeature.similar_fixes":
    "Use AI to sum up similar past fixes",
  "web.ai-copy.aiCopy.useFeature.rule_drafts": "Use AI for rule drafts",
  "web.ai-copy.aiCopy.useFeature.first_week_suggestions":
    "Use AI for first week suggestions",
  "web.ai-copy.aiCopy.useFeature.approver_brief":
    "Use AI for the approver’s brief",
  "web.ai-copy.aiCopy.dataSent": "Data sent to {provider}",
  "web.ai-copy.aiCopy.saveFeature": "Save feature setting",
  "web.ai-copy.aiCopy.proposalNote":
    "A Proposal does nothing until someone with permission selects Confirm.",
  "web.ai-copy.aiCopy.loading": "Loading AI settings",
  "web.ai-copy.aiCopy.loadFailed": "Couldn’t load AI settings",
  "web.ai-copy.aiCopy.loadOfflineBody": "Connect to Hum to load AI settings.",
  "web.ai-copy.aiCopy.tryAgain": "Try again",
  "web.ai-copy.aiCopy.noConnection": "No connection",
  "web.ai-copy.aiCopy.offlineBody":
    "Connect to change AI settings. You can still read them here.",
  "web.ai-copy.aiCopy.serverError": "Hum couldn’t save that. Try again.",
  "web.ai-copy.aiCopy.refusedTitle": "Your role changed",
  "web.ai-copy.aiCopy.refusedBody":
    "You no longer manage AI settings at {site}. Ask an Admin there if you need access.",
  "web.ai-copy.aiCopy.staleBody":
    "Another Admin changed AI settings. Review the latest settings, then save again.",
  "web.ai-copy.aiCopy.dataFollows": "Data follows the provider",
  "web.ai-copy.aiCopy.dataFollowsBody":
    "A local model on self-host keeps AI processing on site. Review what each feature sends before saving.",
  "web.ai-copy.aiCopy.modes": "Provider mode",
  "web.ai-copy.aiCopy.selected": "Selected",
  "web.ai-copy.aiCopy.setUp": "Set up",
  "web.ai-copy.aiCopy.selfHostOnly": "Self-host only",
  "web.ai-copy.aiCopy.cloudOnly": "Hum Cloud only",
  "web.ai-copy.aiCopy.modeDetail.on": "Hum’s provider for Hum Cloud.",
  "web.ai-copy.aiCopy.modeDetail.own_key":
    "Your organisation’s account with an approved provider.",
  "web.ai-copy.aiCopy.modeDetail.own_agent":
    "An agent your server operator connected.",
  "web.ai-copy.aiCopy.modeDetail.local":
    "A model server inside your building. Nothing leaves it.",
  "web.ai-copy.aiCopy.modeDetail.off":
    "No AI at this site. Every feature works by hand.",
  "web.ai-copy.aiCopy.save": "Save provider mode",
  "web.ai-copy.aiCopy.checking": "Checking connection…",
  "web.ai-copy.aiCopy.cancel": "Cancel",
  "web.ai-copy.aiCopy.saved": "AI now uses {mode} for {site}.",
  "web.ai-copy.aiCopy.show": "Show",
  "web.ai-copy.aiCopy.choose": "Choose…",
  "web.ai-copy.aiCopy.onlyNoTraining":
    "Only destinations that don’t train on your data are listed.",
  "web.ai-copy.aiCopy.replace": "Replace",
  "web.ai-copy.aiCopy.fields.own_key.profile": "Provider",
  "web.ai-copy.aiCopy.fields.own_key.secret": "API key",
  "web.ai-copy.aiCopy.fields.own_agent.profile": "Agent",
  "web.ai-copy.aiCopy.fields.own_agent.secret": "Access token",
  "web.ai-copy.aiCopy.fields.local.profile": "Model server",
  "web.ai-copy.aiCopy.fields.local.secret": "Access token (optional)",
  "web.ai-copy.aiCopy.secretHelp.own_key":
    "Hum stores the key encrypted. After saving, only its last 4 characters show.",
  "web.ai-copy.aiCopy.secretHelp.own_agent":
    "Your agent receives the same data each feature lists below.",
  "web.ai-copy.aiCopy.secretHelp.local":
    "Leave the token empty if your model server doesn’t use one.",
  "web.ai-copy.aiCopy.savedSecret.own_key": "Key ending in",
  "web.ai-copy.aiCopy.savedSecret.own_agent": "Token ending in",
  "web.ai-copy.aiCopy.savedSecret.local": "Token ending in",
  "web.ai-copy.aiCopy.savedSecretShort.own_key": "Key saved",
  "web.ai-copy.aiCopy.savedSecretShort.own_agent": "Token saved",
  "web.ai-copy.aiCopy.savedSecretShort.local": "Token saved",
  "web.ai-copy.aiCopy.empty.own_key":
    "No providers are set up for this installation yet. Your server operator adds them.",
  "web.ai-copy.aiCopy.empty.own_agent":
    "No agents are set up for this installation yet. Your server operator adds them.",
  "web.ai-copy.aiCopy.empty.local":
    "No model servers are set up for this installation yet. Your server operator adds them.",
  "web.ai-copy.aiCopy.chooseProfile.own_key": "Choose a provider.",
  "web.ai-copy.aiCopy.chooseProfile.own_agent": "Choose an agent.",
  "web.ai-copy.aiCopy.chooseProfile.local": "Choose a model server.",
  "web.ai-copy.aiCopy.enterSecret.own_key": "Enter the API key.",
  "web.ai-copy.aiCopy.enterSecret.own_agent": "Enter the access token.",
  "web.ai-copy.aiCopy.enterSecret.local": "Enter the access token.",
  "web.ai-copy.aiCopy.secretTooLong": "That’s too long for a key or token.",
  "web.ai-copy.aiCopy.checkFailed.own_key":
    "Hum couldn’t reach {p} with this key. Check the key and try again.",
  "web.ai-copy.aiCopy.checkFailed.own_agent":
    "Hum couldn’t reach {p} with this token. Check the token and try again.",
  "web.ai-copy.aiCopy.checkFailed.local":
    "Hum couldn’t reach {p}. Ask your server operator to check it, then try again.",
  "web.ai-copy.aiCopy.back": "Back to AI",
  "web.asset-types-copy.assets": "asset",
  "web.asset-types-copy.assets.2": "assets",
  "web.asset-types-copy.fields": "field",
  "web.asset-types-copy.fields.2": "fields",
  "web.asset-types-copy.fields.3": "{number} extra {value}",
  "web.asset-types-copy.typeAssets": "asset",
  "web.asset-types-copy.typeAssets.2": "assets",
  "web.asset-types-copy.types": "type",
  "web.asset-types-copy.types.2": "types",
  "web.asset-types-copy.checkNetwork": "Check your connection and try again.",
  "web.asset-types-copy.assetTypesCopy.manage": "Manage",
  "web.asset-types-copy.assetTypesCopy.assetTypes": "Asset types",
  "web.asset-types-copy.assetTypesCopy.custom": "Custom",
  "web.asset-types-copy.assetTypesCopy.starter": "Starter",
  "web.asset-types-copy.assetTypesCopy.all": "All",
  "web.asset-types-copy.assetTypesCopy.archived": "Archived",
  "web.asset-types-copy.assetTypesCopy.filterLabel": "Show asset types",
  "web.asset-types-copy.assetTypesCopy.findLabel.summary": "Find type or field",
  "web.asset-types-copy.assetTypesCopy.mostUsed": "Most used",
  "web.asset-types-copy.assetTypesCopy.typesButton": "Types",
  "web.asset-types-copy.assetTypesCopy.openTypes": "Open the asset types list",
  "web.asset-types-copy.assetTypesCopy.closeTypes":
    "Close the asset types list",
  "web.asset-types-copy.assetTypesCopy.typesLabel": "Asset types",
  "web.asset-types-copy.assetTypesCopy.breadcrumb": "Breadcrumb",
  "web.asset-types-copy.assetTypesCopy.footCount": "{types} · {number} starter",
  "web.asset-types-copy.assetTypesCopy.archivedGroup": "Archived · {number}",
  "web.asset-types-copy.assetTypesCopy.rowCount": "{assets} at {site}",
  "web.asset-types-copy.assetTypesCopy.loading": "Loading asset types",
  "web.asset-types-copy.assetTypesCopy.noMatches":
    "No asset types match “{query}”",
  "web.asset-types-copy.assetTypesCopy.noMatchesHint":
    "Search checks all {number} starter types and your custom types by name.",
  "web.asset-types-copy.assetTypesCopy.resetSearch": "Reset search",
  "web.asset-types-copy.assetTypesCopy.newTypeNamed": "New type “{query}”",
  "web.asset-types-copy.assetTypesCopy.noCustomTitle":
    "No custom asset types yet",
  "web.asset-types-copy.assetTypesCopy.noCustomBody":
    "Hum ships with {number} starter types. Add a custom type when your plant runs assets with their own fields or default criticality.",
  "web.asset-types-copy.assetTypesCopy.browseStarter":
    "Browse {number} starter types",
  "web.asset-types-copy.assetTypesCopy.archive": "Archive",
  "web.asset-types-copy.assetTypesCopy.editType": "Edit type",
  "web.asset-types-copy.assetTypesCopy.newAssetType": "New asset type",
  "web.asset-types-copy.assetTypesCopy.bringBack": "Bring back",
  "web.asset-types-copy.assetTypesCopy.bringingBack": "Bringing back…",
  "web.asset-types-copy.assetTypesCopy.starterType": "Starter type",
  "web.asset-types-copy.assetTypesCopy.customType": "Custom type",
  "web.asset-types-copy.assetTypesCopy.subtitle": "Starter",
  "web.asset-types-copy.assetTypesCopy.subtitle.2": "Custom",
  "web.asset-types-copy.assetTypesCopy.subtitle.3":
    "{value} type · Shared across {org} · {assets} at {site}",
  "web.asset-types-copy.assetTypesCopy.archivedChip":
    "Archived · Hidden from pickers",
  "web.asset-types-copy.assetTypesCopy.fallbackChip": "Generic icon",
  "web.asset-types-copy.assetTypesCopy.notScored": "Not scored",
  "web.asset-types-copy.assetTypesCopy.treatedAsC": "Treated as C until scored",
  "web.asset-types-copy.assetTypesCopy.crit": "Crit {level}",
  "web.asset-types-copy.assetTypesCopy.setsLevel":
    "{question} {answer} sets the level",
  "web.asset-types-copy.assetTypesCopy.readOnly":
    "Read-only · Company-level Manager or Admin can edit",
  "web.asset-types-copy.assetTypesCopy.archivedTitle":
    "Archived on {when} by {by}",
  "web.asset-types-copy.assetTypesCopy.archivedTitle.2": "Archived on {when}",
  "web.asset-types-copy.assetTypesCopy.archivedBody":
    "{name} is hidden from asset type lists and pickers. Its fields and audit trail stay in Hum; nothing was deleted.",
  "web.asset-types-copy.assetTypesCopy.archivedBodyEditable":
    "{name} is hidden from asset type lists and pickers. Its fields and audit trail stay in Hum; nothing was deleted. Bring it back any time to use it again.",
  "web.asset-types-copy.assetTypesCopy.extraFields": "Extra fields",
  "web.asset-types-copy.assetTypesCopy.addField": "Add field",
  "web.asset-types-copy.assetTypesCopy.extraFieldsNote.summary":
    "In addition to the standard fields on every {name} asset.",
  "web.asset-types-copy.assetTypesCopy.noFields":
    "{name} has no extra fields yet. Its assets have only the standard fields.",
  "web.asset-types-copy.assetTypesCopy.columns.name": "Field name",
  "web.asset-types-copy.assetTypesCopy.columns.kind": "Type",
  "web.asset-types-copy.assetTypesCopy.columns.unit": "Unit",
  "web.asset-types-copy.assetTypesCopy.columns.required": "Required",
  "web.asset-types-copy.assetTypesCopy.columns.usedOn": "Used on",
  "web.asset-types-copy.assetTypesCopy.required": "Required",
  "web.asset-types-copy.assetTypesCopy.optional": "Optional",
  "web.asset-types-copy.assetTypesCopy.usedOn": "{number} of {number2}",
  "web.asset-types-copy.assetTypesCopy.fieldActions": "Actions for {name}",
  "web.asset-types-copy.assetTypesCopy.renameOrEdit": "Rename or edit",
  "web.asset-types-copy.assetTypesCopy.moveUp": "Move up",
  "web.asset-types-copy.assetTypesCopy.moveDown": "Move down",
  "web.asset-types-copy.assetTypesCopy.removeField": "Remove field",
  "web.asset-types-copy.assetTypesCopy.removedFields": "Removed fields",
  "web.asset-types-copy.assetTypesCopy.removedNote":
    "No longer on forms. Assets that saved a value keep it read-only on the asset page, in exports and in the audit trail.",
  "web.asset-types-copy.assetTypesCopy.removedOn": "Removed on {when} by {by}",
  "web.asset-types-copy.assetTypesCopy.valuesKept": "No saved values",
  "web.asset-types-copy.assetTypesCopy.valuesKept.2": "value",
  "web.asset-types-copy.assetTypesCopy.valuesKept.3": "values",
  "web.asset-types-copy.assetTypesCopy.valuesKept.4":
    "{number} saved {value} kept",
  "web.asset-types-copy.assetTypesCopy.defaultsTitle":
    "Default criticality answers",
  "web.asset-types-copy.assetTypesCopy.editDefaults": "Edit defaults",
  "web.asset-types-copy.assetTypesCopy.defaultsNote.summary":
    "For new {name} assets. Child assets inherit their parent’s answers.",
  "web.asset-types-copy.assetTypesCopy.levelTitle":
    "Default Criticality {level}",
  "web.asset-types-copy.assetTypesCopy.levelBody":
    "Set by the highest answer: {question} {answer}. 5 is A, 4 is B, 3 is C, 1 or 2 is D.",
  "web.asset-types-copy.assetTypesCopy.levelSetsTag": "Sets the level",
  "web.asset-types-copy.assetTypesCopy.noDefaultsTitle":
    "No default criticality answers",
  "web.asset-types-copy.assetTypesCopy.noDefaultsBody":
    "New {name} assets with no parent asset start as Not scored and are treated as C for priority.",
  "web.asset-types-copy.assetTypesCopy.spareParts": "Spare parts list",
  "web.asset-types-copy.assetTypesCopy.laterParts":
    "Nothing yet · Added in a later version of Hum",
  "web.asset-types-copy.assetTypesCopy.details": "Details",
  "web.asset-types-copy.assetTypesCopy.activity": "Activity",
  "web.asset-types-copy.assetTypesCopy.activityCount": "Activity · {number}",
  "web.asset-types-copy.assetTypesCopy.railLabel":
    "{name} details and activity",
  "web.asset-types-copy.assetTypesCopy.railTabs": "Details or activity",
  "web.asset-types-copy.assetTypesCopy.source": "Source",
  "web.asset-types-copy.assetTypesCopy.builtIn":
    "Built-in Hum library · Cannot be archived",
  "web.asset-types-copy.assetTypesCopy.addedBy": "Added by {name}",
  "web.asset-types-copy.assetTypesCopy.canBringBack":
    "Archived · Can be brought back",
  "web.asset-types-copy.assetTypesCopy.lineDrawing": "Icon",
  "web.asset-types-copy.assetTypesCopy.change": "Change",
  "web.asset-types-copy.assetTypesCopy.chooseDrawing": "Choose icon",
  "web.asset-types-copy.assetTypesCopy.drawingNote":
    "Shown on assets of this type with no main photo",
  "web.asset-types-copy.assetTypesCopy.fallbackName": "Generic icon",
  "web.asset-types-copy.assetTypesCopy.fallbackNote":
    "Shown until you pick an icon",
  "web.asset-types-copy.assetTypesCopy.scope": "Scope",
  "web.asset-types-copy.assetTypesCopy.sharedAcross": "Shared across {org}",
  "web.asset-types-copy.assetTypesCopy.whoEdits":
    "Company-level Manager or Admin can edit",
  "web.asset-types-copy.assetTypesCopy.assetsUsing": "Assets using this type",
  "web.asset-types-copy.assetTypesCopy.atSite": "at {site}",
  "web.asset-types-copy.assetTypesCopy.acrossSites":
    "{number} across all sites",
  "web.asset-types-copy.assetTypesCopy.requiredCount": "({number} required)",
  "web.asset-types-copy.assetTypesCopy.defaultCriticality":
    "Default criticality",
  "web.asset-types-copy.assetTypesCopy.edit": "Edit",
  "web.asset-types-copy.assetTypesCopy.lastUpdated": "Last updated",
  "web.asset-types-copy.assetTypesCopy.noActivity": "No changes yet.",
  "web.asset-types-copy.assetTypesCopy.activityLoading": "Loading activity",
  "web.asset-types-copy.assetTypesCopy.activityFailed":
    "Couldn’t load activity.",
  "web.asset-types-copy.assetTypesCopy.offlineTitle":
    "No connection · Asset types are read-only",
  "web.asset-types-copy.assetTypesCopy.offlineBody":
    "Asset types need a connection to change. You can browse saved types and their fields while offline. Changes to assets and locations still queue.",
  "web.asset-types-copy.assetTypesCopy.savedCopy":
    "Couldn’t refresh asset types",
  "web.asset-types-copy.assetTypesCopy.savedCopyBody":
    "Showing what this browser saved. Try again when you’re back online.",
  "web.asset-types-copy.assetTypesCopy.loadFailedTitle":
    "Couldn’t load asset types",
  "web.asset-types-copy.assetTypesCopy.loadNoConnection":
    "Asset types need a connection the first time they load in this browser. Check Wi-Fi or the network, then try again.",
  "web.asset-types-copy.assetTypesCopy.serverErrorBody":
    "Hum couldn’t answer just now. Try again in a moment.",
  "web.asset-types-copy.assetTypesCopy.tryAgain": "Try again",
  "web.asset-types-copy.assetTypesCopy.saveFailedTitle":
    "Couldn’t save “{what}” to {type}",
  "web.asset-types-copy.assetTypesCopy.saveFailedBody":
    "Your change wasn’t saved. {checkNetwork}",
  "web.asset-types-copy.assetTypesCopy.conflictTitle":
    "{type} changed while you were editing",
  "web.asset-types-copy.assetTypesCopy.conflictBody":
    "Someone else saved a change first. You’re now seeing the latest version, so check it and make your change again.",
  "web.asset-types-copy.assetTypesCopy.refusedTitle":
    "Only a company-level Manager or Admin can change asset types",
  "web.asset-types-copy.assetTypesCopy.refusedBody":
    "Nothing was saved. Asset types are read-only for you.",
  "web.asset-types-copy.assetTypesCopy.goneTitle":
    "This asset type is no longer available",
  "web.asset-types-copy.assetTypesCopy.goneBody":
    "It may have been archived or removed. The list now shows the latest.",
  "web.asset-types-copy.assetTypesCopy.ok": "OK",
  "web.asset-types-copy.assetTypesCopy.dismiss": "Dismiss",
  "web.asset-types-copy.assetTypesCopy.close": "Close",
  "web.asset-types-copy.assetTypesCopy.cancel": "Cancel",
  "web.asset-types-copy.assetTypesCopy.auditFoot": "Goes in the audit trail.",
  "web.asset-types-copy.assetTypesCopy.changesAuditFoot":
    "Changes go in the audit trail.",
  "web.asset-types-copy.assetTypesCopy.noConnectionNote":
    "No connection. Asset types need a connection to change.",
  "web.asset-types-copy.assetTypesCopy.serverErrorNote":
    "Hum couldn’t save this just now. Try again in a moment.",
  "web.asset-types-copy.assetTypesCopy.addTitle": "Add extra field · {type}",
  "web.asset-types-copy.assetTypesCopy.addIntro":
    "Extra fields show on every {type} asset and form.",
  "web.asset-types-copy.assetTypesCopy.editTitle":
    "Rename or edit field · {type}",
  "web.asset-types-copy.assetTypesCopy.editIntro":
    "Changes apply to every {type} asset across {org}.",
  "web.asset-types-copy.assetTypesCopy.fieldName": "Field name",
  "web.asset-types-copy.assetTypesCopy.fieldNameHelp":
    "Shown on {type} assets, forms and exports.",
  "web.asset-types-copy.assetTypesCopy.was": "Was “{name}”.",
  "web.asset-types-copy.assetTypesCopy.fieldType": "Field type",
  "web.asset-types-copy.assetTypesCopy.lockedKind": "has a saved value",
  "web.asset-types-copy.assetTypesCopy.lockedKind.2": "have saved values",
  "web.asset-types-copy.assetTypesCopy.lockedKind.3":
    "Locked because {typeAssets} already {value} here.",
  "web.asset-types-copy.assetTypesCopy.unit": "Unit (optional)",
  "web.asset-types-copy.assetTypesCopy.unitHelp":
    "Shown after the number on assets and forms. Existing values keep their numbers.",
  "web.asset-types-copy.assetTypesCopy.choices":
    "Choices (one per line or separated by commas)",
  "web.asset-types-copy.assetTypesCopy.choicesHelp":
    "Separate choices with commas or new lines. You can add more later.",
  "web.asset-types-copy.assetTypesCopy.choicesEdit": "Choices",
  "web.asset-types-copy.assetTypesCopy.choiceLabel": "Choice {n}",
  "web.asset-types-copy.assetTypesCopy.takeOutChoice": "Take out {label}",
  "web.asset-types-copy.assetTypesCopy.addChoice": "Add choice",
  "web.asset-types-copy.assetTypesCopy.choicesKeptHelp":
    "Assets that already hold a choice you take out keep it as a saved value.",
  "web.asset-types-copy.assetTypesCopy.requiredLabel": "Required on new assets",
  "web.asset-types-copy.assetTypesCopy.requiredHelp":
    "People must fill this in when adding a new {type} or editing an existing one.",
  "web.asset-types-copy.assetTypesCopy.impactTitle":
    "What happens to existing {type} assets ({number})",
  "web.asset-types-copy.assetTypesCopy.impactAddOptional":
    "Existing {type} assets keep working with {field} blank. Nothing is filled in for them.",
  "web.asset-types-copy.assetTypesCopy.impactAddRequired":
    "Existing {type} assets keep working with {field} blank. People are asked to fill it in only the next time they edit one of those assets, or when adding a new {type2}.",
  "web.asset-types-copy.assetTypesCopy.impactRename":
    "Renaming updates the label on all {typeAssets} right away. No asset has a saved value here yet, so nothing is cleared. The previous name “{was}” stays in the audit trail.",
  "web.asset-types-copy.assetTypesCopy.impactRename.2": "value stays",
  "web.asset-types-copy.assetTypesCopy.impactRename.3": "values stay",
  "web.asset-types-copy.assetTypesCopy.impactRename.4":
    "Renaming updates the label on all {typeAssets} right away. All {number} saved {value} intact — nothing is cleared. The previous name “{was}” stays in the audit trail.",
  "web.asset-types-copy.assetTypesCopy.impactEdit":
    "This updates the field on all {typeAssets} right away. No asset has a saved value here yet, so nothing is cleared.",
  "web.asset-types-copy.assetTypesCopy.impactEdit.2": "value stays",
  "web.asset-types-copy.assetTypesCopy.impactEdit.3": "values stay",
  "web.asset-types-copy.assetTypesCopy.impactEdit.4":
    "This updates the field on all {typeAssets} right away. All {number} saved {value} intact — nothing is cleared.",
  "web.asset-types-copy.assetTypesCopy.thisField": "this field",
  "web.asset-types-copy.assetTypesCopy.saveField": "Save field",
  "web.asset-types-copy.assetTypesCopy.savingField": "Saving…",
  "web.asset-types-copy.assetTypesCopy.addingField": "Adding…",
  "web.asset-types-copy.assetTypesCopy.fixProblems": "1 problem",
  "web.asset-types-copy.assetTypesCopy.fixProblems.2": "{number} problems",
  "web.asset-types-copy.assetTypesCopy.fixProblems.3": "adding",
  "web.asset-types-copy.assetTypesCopy.fixProblems.4": "saving",
  "web.asset-types-copy.assetTypesCopy.fixProblems.5":
    "Fix {value} before {value2} this field",
  "web.asset-types-copy.assetTypesCopy.problems.nameBlank":
    "Give the field a name.",
  "web.asset-types-copy.assetTypesCopy.problems.nameTaken":
    "{name} is already a field on {type}. Choose a different name, or edit {name2} instead.",
  "web.asset-types-copy.assetTypesCopy.problems.choicesFew":
    "Add at least two choices so people can pick one.",
  "web.asset-types-copy.assetTypesCopy.problems.choicesRepeat":
    "“{label}” is listed twice.",
  "web.asset-types-copy.assetTypesCopy.summary.name": "Field name",
  "web.asset-types-copy.assetTypesCopy.summary.choices": "Choices",
  "web.asset-types-copy.assetTypesCopy.summary.unit": "Unit",
  "web.asset-types-copy.assetTypesCopy.removeTitle":
    "Remove “{field}” from {type}?",
  "web.asset-types-copy.assetTypesCopy.removeIntro":
    "This changes the {type} asset type across {org}.",
  "web.asset-types-copy.assetTypesCopy.removeCount": "has",
  "web.asset-types-copy.assetTypesCopy.removeCount.2": "have",
  "web.asset-types-copy.assetTypesCopy.removeCount.3":
    "{number} of {typeAssets} {value} a saved value for {field}",
  "web.asset-types-copy.assetTypesCopy.removeCountAll": "has",
  "web.asset-types-copy.assetTypesCopy.removeCountAll.2": "have",
  "web.asset-types-copy.assetTypesCopy.removeCountAll.3":
    "{typeAssets} {value} a saved value for {field}",
  "web.asset-types-copy.assetTypesCopy.removeNone":
    "No {type} assets have a saved value for {field}",
  "web.asset-types-copy.assetTypesCopy.removeNoneBody":
    "Nothing is kept or lost on any asset.",
  "web.asset-types-copy.assetTypesCopy.removeMore": "asset",
  "web.asset-types-copy.assetTypesCopy.removeMore.2": "assets",
  "web.asset-types-copy.assetTypesCopy.removeMore.3":
    "and {number} more {type} {value}",
  "web.asset-types-copy.assetTypesCopy.removeWhat":
    "What happens when you remove this field",
  "web.asset-types-copy.assetTypesCopy.removeRuleForms":
    "{field} stops showing on {type} create and edit forms, and on {type2} assets where it is blank.",
  "web.asset-types-copy.assetTypesCopy.removeRuleKept":
    "On the {assets} with a saved value, the value is kept read-only under “Removed fields” on the asset page, in exports and in the audit trail. Nothing is deleted.",
  "web.asset-types-copy.assetTypesCopy.removeRuleRetired":
    "Retired {type} assets are untouched. Adding a field named “{field}” later starts as a new field.",
  "web.asset-types-copy.assetTypesCopy.keepField": "Keep field",
  "web.asset-types-copy.assetTypesCopy.removing": "Removing…",
  "web.asset-types-copy.assetTypesCopy.defaultsDialogTitle":
    "Default criticality · {type}",
  "web.asset-types-copy.assetTypesCopy.defaultsDialogIntro":
    "Answer four questions, each from 1 to 5. The highest single answer sets the level.",
  "web.asset-types-copy.assetTypesCopy.defaultsInfo":
    "Default answers apply only to new {type} assets that have no parent asset. Child assets start from their parent’s answers. Existing {typeAssets} keep the answers they already have.",
  "web.asset-types-copy.assetTypesCopy.questions.safety":
    "If it fails, could someone get hurt?",
  "web.asset-types-copy.assetTypesCopy.questions.production":
    "If it stops, how much output is lost?",
  "web.asset-types-copy.assetTypesCopy.questions.quality":
    "If it runs badly, does product quality suffer?",
  "web.asset-types-copy.assetTypesCopy.questions.repairCost":
    "How costly is a repair or replacement?",
  "web.asset-types-copy.assetTypesCopy.answerAll":
    "Answer all four questions to set a level.",
  "web.asset-types-copy.assetTypesCopy.saveDefaults": "Save defaults",
  "web.asset-types-copy.assetTypesCopy.savingDefaults": "Saving…",
  "web.asset-types-copy.assetTypesCopy.newTitle": "New asset type",
  "web.asset-types-copy.assetTypesCopy.newIntro":
    "Custom types work the same as starter types across {org}.",
  "web.asset-types-copy.assetTypesCopy.typeName": "Asset type name",
  "web.asset-types-copy.assetTypesCopy.typeNameHelp": "Unique across {org}.",
  "web.asset-types-copy.assetTypesCopy.startFields": "Extra fields",
  "web.asset-types-copy.assetTypesCopy.startBlank":
    "Start blank (add fields next)",
  "web.asset-types-copy.assetTypesCopy.copyFrom": "Copy from {name} ({fields})",
  "web.asset-types-copy.assetTypesCopy.startFieldsHelp":
    "Or copy extra fields from an existing starter type.",
  "web.asset-types-copy.assetTypesCopy.drawing": "Icon",
  "web.asset-types-copy.assetTypesCopy.drawingsAvailable":
    "Generic icon or one of {number}",
  "web.asset-types-copy.assetTypesCopy.noDrawing": "Generic icon",
  "web.asset-types-copy.assetTypesCopy.noDrawingHelp":
    "Used until you pick one of the starter icons.",
  "web.asset-types-copy.assetTypesCopy.newNotScoredTitle":
    "Default criticality: Not scored",
  "web.asset-types-copy.assetTypesCopy.newNotScoredBody":
    "You can set the four default criticality answers on the type page after creating it. Until then, new {name} assets with no parent asset start as Not scored (treated as C).",
  "web.asset-types-copy.assetTypesCopy.newNotScoredUnnamed":
    "You can set the four default criticality answers on the type page after creating it. Until then, new assets of this type with no parent asset start as Not scored (treated as C).",
  "web.asset-types-copy.assetTypesCopy.createType": "Create asset type",
  "web.asset-types-copy.assetTypesCopy.creatingType": "Creating…",
  "web.asset-types-copy.assetTypesCopy.typeProblems.nameBlank":
    "Give the asset type a name.",
  "web.asset-types-copy.assetTypesCopy.typeProblems.nameTaken":
    "{name} is already an asset type at {org}. Choose a different name.",
  "web.asset-types-copy.assetTypesCopy.editTypeTitle": "Edit type · {type}",
  "web.asset-types-copy.assetTypesCopy.editTypeIntro":
    "The name and drawing change everywhere across {org}.",
  "web.asset-types-copy.assetTypesCopy.saveType": "Save type",
  "web.asset-types-copy.assetTypesCopy.savingType": "Saving…",
  "web.asset-types-copy.assetTypesCopy.archiveTitle": "Archive “{type}”?",
  "web.asset-types-copy.assetTypesCopy.archiveIntro":
    "Custom asset type · 0 assets across all sites.",
  "web.asset-types-copy.assetTypesCopy.archiveCardTitle":
    "{type} has no assets across {org}",
  "web.asset-types-copy.assetTypesCopy.archiveCardBody":
    "Archiving hides {type} from asset type lists and pickers. Its fields and audit trail stay in Hum, and a company-level Manager or Admin can bring it back any time. Nothing is deleted.",
  "web.asset-types-copy.assetTypesCopy.starterNever":
    "Starter types can never be archived or deleted.",
  "web.asset-types-copy.assetTypesCopy.keepActive": "Keep active",
  "web.asset-types-copy.assetTypesCopy.archiveType": "Archive type",
  "web.asset-types-copy.assetTypesCopy.archiving": "Archiving…",
  "web.asset-types-copy.assetTypesCopy.blockedTitle": "Can’t archive “{type}”",
  "web.asset-types-copy.assetTypesCopy.blockedIntro":
    "A type in use by existing assets cannot be archived.",
  "web.asset-types-copy.assetTypesCopy.blockedCardTitle":
    "{assets} at {org} still use {type}",
  "web.asset-types-copy.assetTypesCopy.blockedCardBody":
    "{number} at {site}. Only a custom type with no assets can be archived.",
  "web.asset-types-copy.assetTypesCopy.blockedGuide": "that asset",
  "web.asset-types-copy.assetTypesCopy.blockedGuide.2": "those {number} assets",
  "web.asset-types-copy.assetTypesCopy.blockedGuide.3":
    "Change {value} to another type first, or leave {type} active. Nothing was changed.",
  "web.asset-types-copy.assetTypesCopy.starterNeverFull":
    "Starter types can never be archived or deleted; their extra fields and defaults can still be changed.",
  "web.asset-types-copy.assetTypesCopy.nothingChanged": "Nothing was changed.",
  "web.asset-types-copy.assetTypesCopy.toastAdded": "{field} added to {type}.",
  "web.asset-types-copy.assetTypesCopy.toastSaved": "{field} saved.",
  "web.asset-types-copy.assetTypesCopy.toastRemoved":
    "{field} removed from {type}. Saved values are kept.",
  "web.asset-types-copy.assetTypesCopy.toastMoved": "{field} moved.",
  "web.asset-types-copy.assetTypesCopy.toastDefaults":
    "Default criticality saved for {type}.",
  "web.asset-types-copy.assetTypesCopy.toastCreated": "{type} created.",
  "web.asset-types-copy.assetTypesCopy.toastTypeSaved": "{type} saved.",
  "web.asset-types-copy.assetTypesCopy.toastArchived": "{type} archived.",
  "web.asset-types-copy.assetTypesCopy.toastRestored":
    "{type} is back in lists and pickers.",
  "web.asset-types-copy.assetTypesCopy.saveLabels.defaults":
    "Default criticality",
  "web.asset-types-copy.assetTypesCopy.saveLabels.order": "Field order",
  "web.asset-types-copy.assetTypesCopy.saveLabels.archive": "Archive",
  "web.asset-types-copy.assetTypesCopy.saveLabels.restore": "Bring back",
  "web.asset-types-copy.assetTypesCopy.activityActions.created": "Created",
  "web.asset-types-copy.assetTypesCopy.activityActions.renamed": "Renamed",
  "web.asset-types-copy.assetTypesCopy.activityActions.drawing":
    "Changed the icon",
  "web.asset-types-copy.assetTypesCopy.activityActions.edited":
    "Changed the type",
  "web.asset-types-copy.assetTypesCopy.activityActions.defaults":
    "Changed default criticality",
  "web.asset-types-copy.assetTypesCopy.activityActions.fieldAdded":
    "Added {field}",
  "web.asset-types-copy.assetTypesCopy.activityActions.fieldEdited":
    "Changed {field}",
  "web.asset-types-copy.assetTypesCopy.activityActions.fieldsReordered":
    "Changed the field order",
  "web.asset-types-copy.assetTypesCopy.activityActions.fieldRemoved":
    "Removed {field}",
  "web.asset-types-copy.assetTypesCopy.activityActions.archived": "Archived",
  "web.asset-types-copy.assetTypesCopy.activityActions.restored":
    "Brought back",
  "web.asset-types-copy.assetTypesCopy.activityActions.defaultPmAdded":
    "Added default PM",
  "web.asset-types-copy.assetTypesCopy.activityActions.defaultPmEdited":
    "Edited default PM",
  "web.asset-types-copy.assetTypesCopy.activityActions.defaultPmMoved":
    "Moved default PM",
  "web.asset-types-copy.assetTypesCopy.activityActions.defaultPmRemoved":
    "Removed default PM",
  "web.asset-types-copy.assetTypesCopy.systemActor": "Hum",
  "web.asset-types-copy.assetTypesCopy.activityValuesKept": "Saved values kept",
  "web.asset-types-copy.assetTypesCopy.activityOrder": "New order: {join}",
  "web.asset-types-copy.assetTypesCopy.activityField.kind":
    "Field type: {change}",
  "web.asset-types-copy.assetTypesCopy.activityField.unit": "Unit: {change}",
  "web.asset-types-copy.assetTypesCopy.activityField.choices":
    "Choices: {change}",
  "web.asset-types-copy.assetTypesCopy.activityField.none": "none",
  "web.assets-copy.assetsCopy.tree": "Tree",
  "web.assets-copy.assetsCopy.list": "List",
  "web.assets-copy.assetsCopy.view": "Assets view",
  "web.assets-copy.assetsCopy.find": "Find location, asset or code",
  "web.assets-copy.assetsCopy.searchHint":
    "Search finds location and asset names and codes, like LOC-0213 or AST-0304.",
  "web.assets-copy.assetsCopy.treeLabel": "Locations and assets at {site}",
  "web.assets-copy.assetsCopy.count": "asset",
  "web.assets-copy.assetsCopy.count.2": "assets",
  "web.assets-copy.assetsCopy.childCount": "asset",
  "web.assets-copy.assetsCopy.childCount.2": "assets",
  "web.assets-copy.assetsCopy.childCount.3": "{toLocaleString} child {value}",
  "web.assets-copy.assetsCopy.inside": "asset",
  "web.assets-copy.assetsCopy.inside.2": "assets",
  "web.assets-copy.assetsCopy.inside.3":
    "{toLocaleString} {value} directly inside · {toLocaleString2} in all",
  "web.assets-copy.assetsCopy.inAll": "Assets in all",
  "web.assets-copy.assetsCopy.childAssets": "Child assets",
  "web.assets-copy.assetsCopy.noAssets": "No assets yet",
  "web.assets-copy.assetsCopy.noChildAssets": "No child assets yet.",
  "web.assets-copy.assetsCopy.newAsset": "New asset",
  "web.assets-copy.assetsCopy.addAsset": "Add asset",
  "web.assets-copy.assetsCopy.newAssetIn": "New asset in {name}",
  "web.assets-copy.assetsCopy.addChild": "Add child asset",
  "web.assets-copy.assetsCopy.addChildTo": "Add child asset to {name}",
  "web.assets-copy.assetsCopy.edit": "Edit",
  "web.assets-copy.assetsCopy.editName": "Edit {name}",
  "web.assets-copy.assetsCopy.created": "{name} added.",
  "web.assets-copy.assetsCopy.updated": "{name} saved.",
  "web.assets-copy.assetsCopy.emptyTitle": "No locations or assets yet",
  "web.assets-copy.assetsCopy.emptyBody":
    "Add a location to start organising the assets in this site.",
  "web.assets-copy.assetsCopy.noneInside": "Nothing inside {name} yet.",
  "web.assets-copy.assetsCopy.formLocationFirst":
    "Add a location to this site before adding an asset.",
  "web.assets-copy.assetsCopy.place": "Location",
  "web.assets-copy.assetsCopy.parent": "Parent asset",
  "web.assets-copy.assetsCopy.optionalParent": "Parent asset (optional)",
  "web.assets-copy.assetsCopy.parentHelp":
    "Choose one to add this as a child asset.",
  "web.assets-copy.assetsCopy.findParent":
    "Find a parent asset by name or code",
  "web.assets-copy.assetsCopy.noParentMatches": "No parent assets match.",
  "web.assets-copy.assetsCopy.locationPath": "Location path",
  "web.assets-copy.assetsCopy.assetPath": "Asset path",
  "web.assets-copy.assetsCopy.noParent": "None",
  "web.assets-copy.assetsCopy.noType": "No type",
  "web.assets-copy.assetsCopy.type": "Asset type",
  "web.assets-copy.assetsCopy.state": "Asset state",
  "web.assets-copy.assetsCopy.typeColumn": "Type",
  "web.assets-copy.assetsCopy.rowActions": "Row actions",
  "web.assets-copy.assetsCopy.detailsLabel": "Asset details",
  "web.assets-copy.assetsCopy.stateColumn": "State",
  "web.assets-copy.assetsCopy.added": "Added",
  "web.assets-copy.assetsCopy.basics": "Basics",
  "web.assets-copy.assetsCopy.name": "Name",
  "web.assets-copy.assetsCopy.code": "Code",
  "web.assets-copy.assetsCopy.nameplate": "Nameplate",
  "web.assets-copy.assetsCopy.typeFields": "{type} fields",
  "web.assets-copy.assetsCopy.fromType": "From the {type} asset type",
  "web.assets-copy.assetsCopy.typeHelp": "The type brings the fields below.",
  "web.assets-copy.assetsCopy.placeHelp":
    "The asset stays in this location when you save.",
  "web.assets-copy.assetsCopy.codeGiven": "Assigned when you add the asset",
  "web.assets-copy.assetsCopy.required": "required",
  "web.assets-copy.assetsCopy.removed": "Removed",
  "web.assets-copy.assetsCopy.removedFields": "Removed fields",
  "web.assets-copy.assetsCopy.removedChoice": "Removed choice",
  "web.assets-copy.assetsCopy.notSet": "Not set",
  "web.assets-copy.assetsCopy.yes": "Yes",
  "web.assets-copy.assetsCopy.no": "No",
  "web.assets-copy.assetsCopy.chooseLocation": "Choose a location.",
  "web.assets-copy.assetsCopy.enterName":
    "Give the asset a name so people can find it.",
  "web.assets-copy.assetsCopy.tooLong": "Use 200 characters or fewer.",
  "web.assets-copy.assetsCopy.badDate": "Enter a real date.",
  "web.assets-copy.assetsCopy.typeUnavailable":
    "This asset type didn’t load. Try again.",
  "web.assets-copy.assetsCopy.chooseAnotherType":
    "That asset type changed. Choose an available asset type.",
  "web.assets-copy.assetsCopy.save": "Save changes",
  "web.assets-copy.assetsCopy.saving": "Saving…",
  "web.assets-copy.assetsCopy.adding": "Adding…",
  "web.assets-copy.assetsCopy.cancel": "Cancel",
  "web.assets-copy.assetsCopy.retry": "Try again",
  "web.assets-copy.assetsCopy.photoFailed": "Main photo didn’t load",
  "web.assets-copy.assetsCopy.offline": "No connection",
  "web.assets-copy.assetsCopy.offlineBody":
    "Adding and editing assets need a connection. Nothing is saved on this computer.",
  "web.assets-copy.assetsCopy.offlineDraft":
    "Adding and editing assets need a connection. What you typed stays here. Check Wi-Fi or the network, then try again.",
  "web.assets-copy.assetsCopy.reportProblem": "Report a problem",
  "web.assets-copy.assetsCopy.reportOfflineBody":
    "Reporting a problem needs a connection. Nothing is saved on this computer.",
  "web.assets-copy.assetsCopy.reportLoading": "Getting the form ready…",
  "web.assets-copy.assetsCopy.reportFailedTitle": "Couldn’t open the form",
  "web.assets-copy.assetsCopy.reportNoAccessBody":
    "Hum doesn’t take requests from you at this site.",
  "web.assets-copy.assetsCopy.backToAsset": "Back to asset",
  "web.assets-copy.assetsCopy.writeFailed":
    "The asset couldn’t be saved. Try again.",
  "web.assets-copy.assetsCopy.writeRefused":
    "Your role at this site can’t add or edit assets.",
  "web.assets-copy.assetsCopy.assetGone":
    "This asset is no longer available. Choose another record.",
  "web.assets-copy.assetsCopy.parentGone":
    "This parent asset is no longer available for new child assets.",
  "web.assets-copy.assetsCopy.placeGone":
    "This location is no longer available. Choose another location.",
  "web.assets-copy.assetsCopy.retired": "This asset is retired and read-only.",
  "web.assets-copy.assetsCopy.loadList": "Loading assets",
  "web.assets-copy.assetsCopy.loadDetail": "Loading asset details",
  "web.assets-copy.assetsCopy.listFailedTitle": "Couldn’t load assets",
  "web.assets-copy.assetsCopy.listOfflineBody":
    "Connect to Hum to load assets.",
  "web.assets-copy.assetsCopy.detailFailedTitle": "Couldn’t load asset details",
  "web.assets-copy.assetsCopy.detailOfflineBody":
    "Connect to Hum to load asset details.",
  "web.assets-copy.assetsCopy.problems": "Check these fields before saving",
  "web.assets-copy.assetsCopy.prev": "Previous",
  "web.assets-copy.assetsCopy.next": "Next",
  "web.assets-copy.assetsCopy.page": "{first}–{last} of {toLocaleString}",
  "web.assets-copy.lifecycleCopy.more": "More actions",
  "web.assets-copy.lifecycleCopy.changeState": "Change state",
  "web.assets-copy.lifecycleCopy.move": "Move",
  "web.assets-copy.lifecycleCopy.retire": "Retire",
  "web.assets-copy.lifecycleCopy.restore": "Restore",
  "web.assets-copy.lifecycleCopy.change": "Change",
  "web.assets-copy.lifecycleCopy.now": "Now",
  "web.assets-copy.lifecycleCopy.queued": "Queued",
  "web.assets-copy.lifecycleCopy.stateHelp.in_service": "Working and in use.",
  "web.assets-copy.lifecycleCopy.stateHelp.out_of_service":
    "Broken down or taken out of use for now. Its PMs pause until it’s back in service.",
  "web.assets-copy.lifecycleCopy.stateHelp.in_storage":
    "Kept for later and not in use. Its PMs pause too.",
  "web.assets-copy.lifecycleCopy.reason": "Reason",
  "web.assets-copy.lifecycleCopy.reasonOptional": "Reason (optional)",
  "web.assets-copy.lifecycleCopy.reasonHelp":
    "For In service, Out of service and In storage. Retiring always asks for a reason.",
  "web.assets-copy.lifecycleCopy.retireRow": "Retire…",
  "web.assets-copy.lifecycleCopy.retireRowHelp":
    "Left use for good. Opens the retire confirm: you give a reason and choose what happens to any child assets.",
  "web.assets-copy.lifecycleCopy.retireOnlyManagers":
    "Only a Manager or Admin can retire an asset.",
  "web.assets-copy.lifecycleCopy.stateNote":
    "Asset state is separate from condition. Condition comes from readings.",
  "web.assets-copy.lifecycleCopy.saveState": "Save state",
  "web.assets-copy.lifecycleCopy.stateSaved": "{name} is now {state}.",
  "web.assets-copy.lifecycleCopy.moveTitle": "Move {name}",
  "web.assets-copy.lifecycleCopy.findPlace": "Find a location or asset",
  "web.assets-copy.lifecycleCopy.hereNow": "Here now",
  "web.assets-copy.lifecycleCopy.noPlaces": "No locations or assets match.",
  "web.assets-copy.lifecycleCopy.resetSearch": "Reset search",
  "web.assets-copy.lifecycleCopy.from": "From",
  "web.assets-copy.lifecycleCopy.to": "To",
  "web.assets-copy.lifecycleCopy.moveHistory":
    "History stays with {name}. {from} and {to} both show the move.",
  "web.assets-copy.lifecycleCopy.moveChildren": "moves",
  "web.assets-copy.lifecycleCopy.moveChildren.2": "move",
  "web.assets-copy.lifecycleCopy.moveChildren.3":
    "Its {assetChildrenDescription} {value} with it.",
  "web.assets-copy.lifecycleCopy.moveHere": "Move here",
  "web.assets-copy.lifecycleCopy.moved": "{name} moved to {place}.",
  "web.assets-copy.lifecycleCopy.retireTitle": "Retire {name}?",
  "web.assets-copy.lifecycleCopy.retireIntro":
    "{name} leaves use for good. Its record becomes read-only and stays in Hum with its history and audit trail. Nothing is deleted.",
  "web.assets-copy.lifecycleCopy.itsChildren": "asset",
  "web.assets-copy.lifecycleCopy.itsChildren.2": "assets",
  "web.assets-copy.lifecycleCopy.itsChildren.3": "Its {n} child {value}",
  "web.assets-copy.lifecycleCopy.childrenChoice": "What happens to them",
  "web.assets-copy.lifecycleCopy.moveUp": "Move them up to {place}",
  "web.assets-copy.lifecycleCopy.moveUpHelp":
    "They stay in use, directly in {place}. Each keeps its history.",
  "web.assets-copy.lifecycleCopy.defaultTag": "Default",
  "web.assets-copy.lifecycleCopy.retireToo": "Retire these too",
  "web.assets-copy.lifecycleCopy.retireTooHelp":
    "All {value} become read-only. That includes {name}, its {assetChildrenDescription}.",
  "web.assets-copy.lifecycleCopy.retireTooHelp.2":
    "All {value} become read-only, with the same reason.",
  "web.assets-copy.lifecycleCopy.lateEntries":
    "Readings or work saved offline that arrive after this go to the review queue, not onto the asset.",
  "web.assets-copy.lifecycleCopy.keepInUse": "Keep in use",
  "web.assets-copy.lifecycleCopy.retireAsset": "Retire asset",
  "web.assets-copy.lifecycleCopy.retired": "{name} retired.",
  "web.assets-copy.lifecycleCopy.restoreTitle": "Restore {name}?",
  "web.assets-copy.lifecycleCopy.restoreIntro":
    "{name} comes back as In storage, so nothing restarts by itself. Any PMs that ended stay ended and must be set up again.",
  "web.assets-copy.lifecycleCopy.restoreTo": "Restore to",
  "web.assets-copy.lifecycleCopy.restoreToHelp":
    "A restored asset always comes back In storage.",
  "web.assets-copy.lifecycleCopy.restoreNote":
    "Goes in Activity and the audit trail.",
  "web.assets-copy.lifecycleCopy.restoreAsset": "Restore asset",
  "web.assets-copy.lifecycleCopy.restored": "{name} restored to In storage.",
  "web.assets-copy.lifecycleCopy.restoreParentFirst":
    "Restore {parent} first. A child asset comes back only under a parent asset that is in use.",
  "web.assets-copy.lifecycleCopy.openParent": "Open {parent}",
  "web.assets-copy.lifecycleCopy.retiredOn": "Retired on {day} by {who}",
  "web.assets-copy.lifecycleCopy.retiredBefore":
    "This asset is retired and read-only.",
  "web.assets-copy.lifecycleCopy.arrived": "today",
  "web.assets-copy.lifecycleCopy.arrived.2": "on {day}",
  "web.assets-copy.lifecycleCopy.arrived.3":
    "Moved here from {from} {value} at {time} by {who}. Its history came with it.",
  "web.assets-copy.lifecycleCopy.seeActivity": "See in Activity",
  "web.assets-copy.lifecycleCopy.movedFrom": "Moved from {from} · {when}",
  "web.assets-copy.lifecycleCopy.movedOut": "Moved out",
  "web.assets-copy.lifecycleCopy.lastMove": "Last move",
  "web.assets-copy.lifecycleCopy.movedOutNote":
    "Moved-out assets show here for 7 days. Their history went with them, and the move stays in Activity.",
  "web.assets-copy.lifecycleCopy.showsUntil": "Shows until {day}",
  "web.assets-copy.lifecycleCopy.details": "Details",
  "web.assets-copy.lifecycleCopy.activity": "Activity",
  "web.assets-copy.lifecycleCopy.activityCount": "Activity · {toLocaleString}",
  "web.assets-copy.lifecycleCopy.railTabs": "Details or activity",
  "web.assets-copy.lifecycleCopy.noActivity": "No state changes or moves yet.",
  "web.assets-copy.lifecycleCopy.activityFailed": "Activity didn’t load.",
  "web.assets-copy.lifecycleCopy.activityLoading": "Loading activity",
  "web.assets-copy.lifecycleCopy.today": "Today",
  "web.assets-copy.lifecycleCopy.retry": "Try again",
  "web.assets-copy.lifecycleCopy.cancel": "Cancel",
  "web.assets-copy.lifecycleCopy.saving": "Saving…",
  "web.assets-copy.lifecycleCopy.noConnection":
    "No connection. Nothing changed. Try again when you’re back online.",
  "web.assets-copy.lifecycleCopy.refused":
    "Your role no longer allows this. The page now shows what you may do.",
  "web.assets-copy.lifecycleCopy.stateChanged":
    "Someone changed its state first. The page now shows its state.",
  "web.assets-copy.lifecycleCopy.movedFirst":
    "Someone moved it first. The page now shows where it is.",
  "web.assets-copy.lifecycleCopy.childrenChanged":
    "Its child assets changed while this was open. Check the list and try again.",
  "web.assets-copy.lifecycleCopy.retiredFirst":
    "It was retired first, so it’s read-only now.",
  "web.assets-copy.lifecycleCopy.restoredFirst": "It was restored first.",
  "web.assets-copy.lifecycleCopy.parentRetired":
    "Its parent asset is retired. Restore the parent asset first, then this one.",
  "web.assets-copy.lifecycleCopy.intoRetired":
    "That parent asset is retired. Choose another place.",
  "web.assets-copy.lifecycleCopy.cycle":
    "An asset can’t go inside itself or one of its child assets.",
  "web.assets-copy.lifecycleCopy.placeGone":
    "That place is no longer available. Choose another.",
  "web.assets-copy.lifecycleCopy.reasonBlank":
    "Give a reason so people know why.",
  "web.assets-copy.lifecycleCopy.reasonLong": "Use 500 characters or fewer.",
  "web.assets-copy.lifecycleCopy.failed":
    "The change couldn’t be saved. Try again.",
  "web.assets-copy.criticalityCopy.criticality": "Criticality",
  "web.assets-copy.criticalityCopy.column": "Criticality",
  "web.assets-copy.criticalityCopy.crit": "Crit {level}",
  "web.assets-copy.criticalityCopy.critLabel": "Criticality {level}",
  "web.assets-copy.criticalityCopy.notScored": "Not scored",
  "web.assets-copy.criticalityCopy.setsLevel":
    "{question} {answer} sets the level",
  "web.assets-copy.criticalityCopy.score": "Score",
  "web.assets-copy.criticalityCopy.scoreCriticality": "Score criticality",
  "web.assets-copy.criticalityCopy.scoreTitle": "Score criticality · {name}",
  "web.assets-copy.criticalityCopy.unscoredTitle": "Criticality not scored",
  "web.assets-copy.criticalityCopy.unscoredBody":
    "Nothing is blocked. Until someone answers the four questions, Hum treats {name} as C when it sets priority.",
  "web.assets-copy.criticalityCopy.levelTitle": "Criticality {level}",
  "web.assets-copy.criticalityCopy.intro":
    "Answer four questions, each from 1 to 5. The highest single answer sets the level.",
  "web.assets-copy.criticalityCopy.fromParent":
    "{name} is a child asset of {parent}, so its answers start from {parent2}’s answers. Change any that differ.",
  "web.assets-copy.criticalityCopy.fromType":
    "{name} has no parent asset, so its answers start from the {type} type’s defaults.",
  "web.assets-copy.criticalityCopy.tagType": "{type} default",
  "web.assets-copy.criticalityCopy.tagParent": "From {parent}",
  "web.assets-copy.criticalityCopy.tagChanged": "Changed by {name}",
  "web.assets-copy.criticalityCopy.fromTypeDefaults": "{type} type defaults",
  "web.assets-copy.criticalityCopy.changedCount": "answer",
  "web.assets-copy.criticalityCopy.changedCount.2": "answers",
  "web.assets-copy.criticalityCopy.changedCount.3":
    "{countText} {value} changed by {name}{value2}",
  "web.assets-copy.criticalityCopy.changedQuestions": " on {day}",
  "web.assets-copy.criticalityCopy.changedQuestions.2":
    "{name} changed {questions}{value}.",
  "web.assets-copy.criticalityCopy.foot": "Changes go in the audit trail.",
  "web.assets-copy.criticalityCopy.save": "Save criticality",
  "web.assets-copy.criticalityCopy.saved": "{name} is now Crit {level}.",
  "web.assets-copy.criticalityCopy.scoredFirst":
    "Someone scored it first. Close and reopen to see the latest answers.",
  "web.assets-copy.criticalityCopy.previewFromType":
    "Starts from the {type} type’s default answers. Score it after adding to change any.",
  "web.assets-copy.criticalityCopy.previewFromParent":
    "Starts from {parent}’s answers, because it’s a child asset. Score it after adding to change any.",
  "web.assets-copy.criticalityCopy.previewNone":
    "Starts Not scored: no parent asset and no type defaults. Hum treats it as C until someone scores it.",
  "web.assets-copy.mainPhotoCopy.choose": "Choose main photo",
  "web.assets-copy.mainPhotoCopy.change": "Change main photo",
  "web.assets-copy.mainPhotoCopy.title": "Main photo",
  "web.assets-copy.mainPhotoCopy.loading": "Loading photos…",
  "web.assets-copy.mainPhotoCopy.loadFailed": "The photos didn’t load.",
  "web.assets-copy.mainPhotoCopy.retry": "Try again",
  "web.assets-copy.mainPhotoCopy.readOnly":
    "You can see this asset’s picture, but not change it.",
  "web.assets-copy.mainPhotoCopy.none":
    "No photos yet. Upload one, or add a photo to a work order on this asset.",
  "web.assets-copy.mainPhotoCopy.current": "Now",
  "web.assets-copy.mainPhotoCopy.version": "Version {n}",
  "web.assets-copy.mainPhotoCopy.photo": "Photo {n}",
  "web.assets-copy.mainPhotoCopy.upload": "Upload a photo",
  "web.assets-copy.mainPhotoCopy.uploading": "Uploading… {percent}%",
  "web.assets-copy.mainPhotoCopy.uploadHelp":
    "Kept with this asset’s documents. JPEG, PNG, WebP or GIF.",
  "web.assets-copy.mainPhotoCopy.note":
    "Everyone sees it wherever this asset shows. The change goes in Activity.",
  "web.assets-copy.mainPhotoCopy.use": "Use this photo",
  "web.assets-copy.mainPhotoCopy.saving": "Saving…",
  "web.assets-copy.mainPhotoCopy.clear": "Clear main photo",
  "web.assets-copy.mainPhotoCopy.cancel": "Cancel",
  "web.assets-copy.mainPhotoCopy.chosen": "Main photo set for {name}.",
  "web.assets-copy.mainPhotoCopy.cleared": " It shows its type’s icon.",
  "web.assets-copy.mainPhotoCopy.cleared.2":
    "Main photo cleared for {name}.{value}",
  "web.assets-copy.mainPhotoCopy.unavailable":
    "That photo isn’t available any more. Choose another.",
  "web.assets-copy.mainPhotoCopy.noConnection":
    "No connection. Try again when you’re back online.",
  "web.assets-copy.mainPhotoCopy.saveFailed":
    "The main photo couldn’t be saved. Try again.",
  "web.assets-copy.mainPhotoCopy.uploadFailed":
    "The photo couldn’t be uploaded. Try again.",
  "web.assets-copy.mainPhotoCopy.tooLarge":
    "That photo is larger than this site allows.",
  "web.assets-copy.nameplateLabels.make": "Make",
  "web.assets-copy.nameplateLabels.model": "Model",
  "web.assets-copy.nameplateLabels.serial_number": "Serial number",
  "web.assets-copy.nameplateLabels.installed_on": "Installed",
  "web.audit-api.parseField.name": "field name",
  "web.audit-api.parseField.before": "field before",
  "web.audit-api.parseField.after": "field after",
  "web.audit-api.parseAuditPage.people.id": "person id",
  "web.audit-api.parseAuditPage.people.name": "person name",
  "web.audit-api.parseAuditExport.state": "export state",
  "web.audit-api.parseAuditExport.id": "export id",
  "web.audit-api.parseAuditExport.count": "export count",
  "web.audit-api.parseAuditExport.startedAt": "export startedAt",
  "web.audit-api.parseAuditExport.finishedAt": "export finishedAt",
  "web.audit-copy.auditCopy.auditTrail": "Audit trail",
  "web.audit-copy.auditCopy.manage": "Manage",
  "web.audit-copy.auditCopy.breadcrumb": "Breadcrumb",
  "web.audit-copy.auditCopy.manageNav": "Manage",
  "web.audit-copy.auditCopy.closeManageTray": "Close Manage",
  "web.audit-copy.auditCopy.openManageTray": "Open Manage",
  "web.audit-copy.auditCopy.subtitle":
    "Every change at {site}: who, when, and the value before and after. Entries are kept for good and can’t be edited.",
  "web.audit-copy.auditCopy.entries": "entry",
  "web.audit-copy.auditCopy.entries.2": "entries",
  "web.audit-copy.auditCopy.matches": "match",
  "web.audit-copy.auditCopy.matches.2": "matches",
  "web.audit-copy.auditCopy.asOf": "as of {time}",
  "web.audit-copy.auditCopy.filters": "Filters",
  "web.audit-copy.auditCopy.search": "Find by code or name",
  "web.audit-copy.auditCopy.clearSearch": "Clear search",
  "web.audit-copy.auditCopy.date": "Date",
  "web.audit-copy.auditCopy.person": "Person",
  "web.audit-copy.auditCopy.record": "Record",
  "web.audit-copy.auditCopy.change": "Change",
  "web.audit-copy.auditCopy.source": "Source",
  "web.audit-copy.auditCopy.clear": "Clear {chip}",
  "web.audit-copy.auditCopy.dates.any": "Any time",
  "web.audit-copy.auditCopy.dates.today": "Today",
  "web.audit-copy.auditCopy.dates.week": "Last 7 days",
  "web.audit-copy.auditCopy.dates.month": "Last 30 days",
  "web.audit-copy.auditCopy.anyone": "Anyone",
  "web.audit-copy.auditCopy.anyRecord": "Any record",
  "web.audit-copy.auditCopy.anyChange": "Any change",
  "web.audit-copy.auditCopy.allSources": "All sources",
  "web.audit-copy.auditCopy.sourceChip": "Source: All",
  "web.audit-copy.auditCopy.sourceChip.2": "Source: {join}",
  "web.audit-copy.auditCopy.sourceChip.3": "Source: {length} sources",
  "web.audit-copy.auditCopy.moreFilters": "More filters ({countText})",
  "web.audit-copy.auditCopy.ledgerLabel": "Audit trail for {site}",
  "web.audit-copy.auditCopy.columns.when": "When",
  "web.audit-copy.auditCopy.columns.who": "Who",
  "web.audit-copy.auditCopy.columns.record": "Record",
  "web.audit-copy.auditCopy.columns.change": "Change",
  "web.audit-copy.auditCopy.columns.beforeAfter": "Before → After",
  "web.audit-copy.auditCopy.columns.beforeAfterSpoken": "Before and after",
  "web.audit-copy.auditCopy.today": "Today",
  "web.audit-copy.auditCopy.dayHeader": "Today · {day}",
  "web.audit-copy.auditCopy.moreFields": "more field",
  "web.audit-copy.auditCopy.moreFields.2": "more fields",
  "web.audit-copy.auditCopy.showing": "Showing {n} of {n2} · newest first",
  "web.audit-copy.auditCopy.loadOlder": "Load older entries",
  "web.audit-copy.auditCopy.loading": "Loading…",
  "web.audit-copy.auditCopy.olderFailed": "Couldn’t load older entries.",
  "web.audit-copy.auditCopy.tryAgain": "Try again",
  "web.audit-copy.auditCopy.allShown": "entry",
  "web.audit-copy.auditCopy.allShown.2": "entries",
  "web.audit-copy.auditCopy.allShown.3":
    "That’s all {plural} for these filters.",
  "web.audit-copy.auditCopy.lookFurther": "Look further back",
  "web.audit-copy.auditCopy.olderOffline":
    "Older entries load when you’re back online.",
  "web.audit-copy.auditCopy.madeOffline": "Made offline",
  "web.audit-copy.auditCopy.companyWide": "Company-wide",
  "web.audit-copy.auditCopy.was": "Was",
  "web.audit-copy.auditCopy.hum": "Hum",
  "web.audit-copy.auditCopy.now": "Now",
  "web.audit-copy.auditCopy.confirmedAsRead": "confirmed as read",
  "web.audit-copy.auditCopy.edited": "edited",
  "web.audit-copy.auditCopy.cleared": "cleared",
  "web.audit-copy.auditCopy.typedNotRead": "typed, not read",
  "web.audit.signingSecretAdded": "Added",
  "web.audit-copy.auditCopy.alsoAdded": "Also added",
  "web.audit-copy.auditCopy.alreadyInHum": "Already in Hum",
  "web.audit-copy.auditCopy.entered": "Entered",
  "web.audit-copy.auditCopy.empty": "Empty",
  "web.audit-copy.auditCopy.showFull": "Show full value",
  "web.audit-copy.auditCopy.companyRole": "{role} (company)",
  "web.audit-copy.auditCopy.entry": "Entry",
  "web.audit-copy.auditCopy.closeEntry": "Close entry",
  "web.audit-copy.auditCopy.who": "Who",
  "web.audit-copy.auditCopy.when": "When",
  "web.audit-copy.auditCopy.roleThen": "{role} at {site} when this happened",
  "web.audit-copy.auditCopy.receivedBy": "Received by Hum {time}",
  "web.audit-copy.auditCopy.clockAhead":
    "Device clock was ahead; showing when Hum received it.",
  "web.audit-copy.auditCopy.reason": "Reason",
  "web.audit-copy.auditCopy.open": "Open {record}",
  "web.audit-copy.auditCopy.locked":
    "Entries can’t be edited or deleted. Every entry is in the export.",
  "web.audit-copy.auditCopy.exportCsv": "Export CSV",
  "web.audit-copy.auditCopy.exportTitle": "Export audit trail",
  "web.audit-copy.auditCopy.exportBody":
    "A CSV file with every entry that matches your filters. Entries stay in Hum after you export.",
  "web.audit-copy.auditCopy.exportBodyLarge":
    "This is a large export, so Hum prepares it in the background. You can keep working or leave this page; you’ll get a download link here when the file is ready. Entries stay in Hum after you export.",
  "web.audit-copy.auditCopy.summarySite": "Site",
  "web.audit-copy.auditCopy.summaryFilters": "Filters",
  "web.audit-copy.auditCopy.summaryEntries": "Entries",
  "web.audit-copy.auditCopy.noFilters": "None",
  "web.audit-copy.auditCopy.rowHas": "Each row has",
  "web.audit-copy.auditCopy.rowFields": "When made (site time and UTC)",
  "web.audit-copy.auditCopy.rowFields.2": "Received by Hum",
  "web.audit-copy.auditCopy.rowFields.3": "Made offline",
  "web.audit-copy.auditCopy.rowFields.4": "Company-wide",
  "web.audit-copy.auditCopy.rowFields.5": "Source",
  "web.audit-copy.auditCopy.rowFields.6": "Run",
  "web.audit-copy.auditCopy.rowFields.7": "Who and their role at the time",
  "web.audit-copy.auditCopy.rowFields.8": "Email",
  "web.audit-copy.auditCopy.rowFields.9": "Record code and name",
  "web.audit-copy.auditCopy.rowFields.10": "Change",
  "web.audit-copy.auditCopy.rowFields.11": "Field",
  "web.audit-copy.auditCopy.rowFields.12": "Was",
  "web.audit-copy.auditCopy.rowFields.13": "Now",
  "web.audit-copy.auditCopy.rowFields.14": "AI decision",
  "web.audit-copy.auditCopy.rowFields.15": "Reason",
  "web.audit-copy.auditCopy.zoneNote":
    "Times are {site} time, {zone}. Nobody can edit or delete an entry.",
  "web.audit-copy.auditCopy.timeZoneNote":
    "Times are in {zone}, the site’s time zone. Each row adds UTC.",
  "web.audit-copy.auditCopy.cancel": "Cancel",
  "web.audit-copy.auditCopy.exportNow": "entry",
  "web.audit-copy.auditCopy.exportNow.2": "entries",
  "web.audit-copy.auditCopy.exportNow.3": "Export {plural}",
  "web.audit-copy.auditCopy.prepare": "entry",
  "web.audit-copy.auditCopy.prepare.2": "entries",
  "web.audit-copy.auditCopy.prepare.3": "Prepare {plural}",
  "web.audit-copy.auditCopy.exporting": "Exporting…",
  "web.audit-copy.auditCopy.exportFailed":
    "Couldn’t export. Nothing was lost; every entry is still kept.",
  "web.audit-copy.auditCopy.exportOffline":
    "Export comes back when you’re online.",
  "web.audit-copy.auditCopy.exportRefused":
    "You can no longer export this site’s audit trail.",
  "web.audit-copy.auditCopy.downloaded": "Audit trail exported",
  "web.audit-copy.auditCopy.preparingChip": "Preparing export…",
  "web.audit-copy.auditCopy.preparingTitle": "entry",
  "web.audit-copy.auditCopy.preparingTitle.2": "entries",
  "web.audit-copy.auditCopy.preparingTitle.3":
    "Preparing your export of {plural}",
  "web.audit-copy.auditCopy.preparingBody":
    "Started {time}. You can keep working or leave this page; we’ll tell you when it’s ready.",
  "web.audit-copy.auditCopy.readyTitle": "Your export is ready",
  "web.audit-copy.auditCopy.readyBody": "entry",
  "web.audit-copy.auditCopy.readyBody.2": "entries",
  "web.audit-copy.auditCopy.readyBody.3": "{plural} · CSV · {time}",
  "web.audit-copy.auditCopy.downloadCsv": "Download CSV",
  "web.audit-copy.auditCopy.downloadAgain": "Download again",
  "web.audit-copy.auditCopy.downloadOffline":
    "Download when you’re back online",
  "web.audit-copy.auditCopy.readyToast": "Audit trail export is ready",
  "web.audit-copy.auditCopy.readyToastAction": "Download",
  "web.audit-copy.auditCopy.failedTitle": "Couldn’t prepare the export",
  "web.audit-copy.auditCopy.failedBody":
    "Nothing was lost; every entry is still kept.",
  "web.audit-copy.auditCopy.expiredTitle": "This download has expired",
  "web.audit-copy.auditCopy.expiredBody":
    "Prepare it again with the same filters.",
  "web.audit-copy.auditCopy.prepareAgain": "Prepare again",
  "web.audit-copy.auditCopy.noMatchTitle": "No changes match these filters",
  "web.audit-copy.auditCopy.clearFilters": "Clear filters",
  "web.audit-copy.auditCopy.noHits": "No entries for “{query}”",
  "web.audit-copy.auditCopy.noHitsBody":
    "Search looks at record codes and names. To find a person, use the Person filter.",
  "web.audit-copy.auditCopy.newTitle": "No changes yet",
  "web.audit-copy.auditCopy.newBody":
    "When someone adds or changes an asset, location, person’s roles or a setting at {site}, it shows here with the value before and after. Company-wide changes show here too.",
  "web.audit-copy.auditCopy.failedLoadTitle": "Couldn’t load the audit trail",
  "web.audit-copy.auditCopy.failedLoadBody":
    "Hum didn’t hear back from the server. Nothing was lost; every entry is still kept.",
  "web.audit-copy.auditCopy.offlineTitle": "No connection",
  "web.audit-copy.auditCopy.offlineBody":
    "Showing entries loaded before {time}. New entries and Export come back when you’re online.",
  "web.audit-copy.auditCopy.offlineNothing":
    "The audit trail loads when you’re back online. Nothing was lost; every entry is still kept.",
  "web.audit-copy.auditCopy.refusedTitle":
    "Audit trail is for Managers and Admins",
  "web.audit-copy.auditCopy.refusedBody":
    "Your roles at {site} changed, so this page closed. Ask an Admin if you need it back.",
  "web.audit-copy.auditCopy.filterSentence.person":
    "{name} hasn’t made changes",
  "web.audit-copy.auditCopy.filterSentence.anyone": "No one has made changes",
  "web.audit-copy.auditCopy.filterSentence.noProgram":
    "No {source} has changed anything at {site}",
  "web.audit-copy.auditCopy.filterSentence.noSource":
    "No {sources} has made changes at {site}",
  "web.audit-copy.auditCopy.filterSentence.kind": " to {toLowerCase}",
  "web.audit-copy.auditCopy.filterSentence.source": " from {sources}",
  "web.audit-copy.auditCopy.filterSentence.record": " on {record}",
  "web.audit-copy.auditCopy.filterSentence.when.today": " today",
  "web.audit-copy.auditCopy.filterSentence.when.week": " in the last 7 days",
  "web.audit-copy.auditCopy.filterSentence.when.month": " in the last 30 days",
  "web.audit-copy.auditCopy.activity": "Activity",
  "web.audit-copy.auditCopy.proposedBy": "Proposed by",
  "web.audit-copy.auditCopy.activityCount": "Activity · {n}",
  "web.audit-copy.auditCopy.activityLabel": "Activity on {record}",
  "web.audit-copy.auditCopy.activityLoading": "Loading activity",
  "web.audit-copy.auditCopy.activityFailed": "Couldn’t load activity.",
  "web.activity.wide": "Widen activity",
  "web.activity.narrow": "Restore activity width",
  "web.activity.jump": "Jump to a loaded day",
  "web.activity.filter": "Filter",
  "web.audit-copy.auditCopy.kind": "Kind",
  "web.audit-copy.auditCopy.kindChip": "All",
  "web.audit-copy.auditCopy.kindChip.2": "Kind: {value}",
  "web.audit-copy.auditCopy.all": "All",
  "web.audit-copy.auditCopy.emptyKindTitle": "No changes of this kind",
  "web.audit-copy.auditCopy.emptyKind":
    "No {toLowerCase} on {record} yet. They show here when they are.",
  "web.audit-copy.auditCopy.showAll": "Show all activity",
  "web.audit-copy.auditCopy.openInTrail": "Open in audit trail",
  "web.audit-copy.auditCopy.noActivity": "No activity yet.",
  "web.audit-copy.auditCopy.inHumAsOf": "In Hum · as of {time}",
  "web.audit-model.listWords": "{join} or {at}",
  "web.audit-model.recordKinds.asset": "Field edits",
  "web.audit-model.recordKinds.asset.2": "State and moves",
  "web.audit-model.recordKinds.asset.3": "Flags",
  "web.audit-model.recordKinds.asset.4": "Documents",
  "web.audit-model.recordKinds.asset.5": "Conflicts",
  "web.audit-model.recordKinds.location": "Field edits",
  "web.audit-model.recordKinds.location.2": "State and moves",
  "web.audit-model.recordKinds.location.3": "Flags",
  "web.audit-model.recordKinds.location.4": "Documents",
  "web.audit-model.recordKinds.location.5": "Conflicts",
  "web.audit-model.recordKinds.asset_type": "Fields",
  "web.audit-model.recordKinds.asset_type.2": "Defaults and drawing",
  "web.audit-model.recordKinds.asset_type.3": "Archive",
  "web.audit-model.recordKinds.asset_type.4": "Documents",
  "web.audit-model.recordKinds.person": "Roles and access",
  "web.audit-model.recordKinds.person.2": "Details",
  "web.audit.AuditEntry.whoText": "Hum",
  "web.auth-copy.authCopy.hum": "Hum",
  "web.auth-copy.authCopy.noConnection": "No connection",
  "web.auth-copy.authCopy.signInTo": "Sign in to {organisation}",
  "web.auth-copy.authCopy.signInHelp":
    "Use the email your admin added you with.",
  "web.auth-copy.authCopy.signedOutHelp":
    "You signed out. Sign in again when you’re ready.",
  "web.auth-copy.authCopy.sessionEndedTitle": "Your session ended",
  "web.auth-copy.authCopy.guestEndedTitle": "Your guest access ended",
  "web.work-orders.assignBinCount.open": "Assign bin count",
  "web.work-orders.assignBinCount.confirm": "Assign count",
  "web.work-orders.assignBinCount.revoke": "Revoke assignment",
  "web.work-orders.assignBinCount.noGuest":
    "No eligible guest on this work order",
  "web.work-orders.assignBinCount.noBin": "No eligible bin at this site",
  "web.work-orders.assignBinCount.pickGuest": "Choose guest",
  "web.work-orders.assignBinCount.pickBin": "Choose bin",
  "web.work-orders.assignBinCount.failed":
    "Could not update the assignment. Try again.",
  "web.guest-copy.guestCopy.assignedBinCount": "Assigned bin count",
  "web.guest-copy.guestCopy.countReady": "Ready to count",
  "web.guest-copy.guestCopy.countReview": "Sent for review",
  "web.guest-copy.guestCopy.countRejected": "Count rejected",
  "web.guest-copy.guestCopy.today": "Today",
  "web.guest-copy.guestCopy.account": "Your account",
  "web.guest-copy.guestCopy.badge": "Guest",
  "web.guest-copy.guestCopy.working": "Working on",
  "web.guest-copy.guestCopy.upNext": "Up next",
  "web.guest-copy.guestCopy.waiting": "Complete, waiting to be closed",
  "web.guest-copy.guestCopy.none": "No work orders assigned",
  "web.guest-copy.guestCopy.loading": "Loading your assigned work orders",
  "web.guest-copy.guestCopy.reconnect":
    "No connection. Reconnect to see your work orders.",
  "web.guest-copy.guestCopy.loadFailedTitle": "Couldn’t load your work",
  "web.guest-copy.guestCopy.start": "Start work",
  "web.guest-copy.guestCopy.startTimer": "Start my timer",
  "web.guest-copy.guestCopy.stopTimer": "Stop my timer",
  "web.guest-copy.guestCopy.yourTime": "Your time: {minutes} min",
  "web.guest-copy.guestCopy.accessTitle": "Guest access",
  "web.guest-copy.guestCopy.accessBody":
    "You see only the work orders assigned to you. Your access ends after {day}, or when your last assigned work order is closed.",
  "web.guest-copy.guestCopy.timeWorked": "Time worked",
  "web.guest-copy.guestCopy.photosAndRecordings": "Photos and recordings",
  "web.guest-copy.guestCopy.noPhotosOrRecordings":
    "No photos or recordings yet",
  "web.guest-copy.guestCopy.addPhoto": "Add photo",
  "web.guest-copy.guestCopy.photoAdded": "Photo uploaded and verified",
  "web.guest-copy.guestCopy.retryPhoto": "Try again",
  "web.guest-copy.guestCopy.photoUnreadable":
    "That file isn’t a photo Hum can read. Choose a JPEG, PNG or HEIC.",
  "web.guest-copy.guestCopy.photoTooLarge":
    "That photo is larger than this site takes.",
  "web.guest-copy.guestCopy.refused":
    "Hum didn’t take that. Reload and try again.",
  "web.guest-copy.guestCopy.timerUnanswered":
    "Hum didn’t answer, so your timer may have changed. Open the work order to check.",
  "web.guest-copy.guestCopy.closeOutPartly":
    "Not all of your close-out went through. Open the work order and check it.",
  "web.guest-copy.guestCopy.closeOutUnanswered":
    "Hum didn’t answer, so some or all of your close-out may have gone through. Open the work order to check.",
  "web.guest-copy.guestCopy.draftUnanswered":
    "Hum didn’t answer, so your change to Hum’s draft may have gone through. Open the work order to check.",
  "web.guest-copy.guestCopy.closeOutRefused":
    "Your close-out didn’t go through. Open the work order and check it.",
  "web.guest-copy.guestCopy.draftRefused":
    "Your change to Hum’s draft didn’t go through. Open the work order and check it.",
  "web.guest-copy.guestCopy.startRefused":
    "Start work didn’t go through. Open the work order and check it.",
  "web.guest-copy.guestCopy.startUnanswered":
    "Hum didn’t answer, so the work may have started. Open the work order to check.",
  "web.guest-copy.guestCopy.startHeld":
    "Can’t start yet. This is waiting for approval.",
  "web.guest-copy.guestCopy.back": "Back to Today",
  "web.guest-copy.guestCopy.site": "Contractor at {site}",
  "web.guest-copy.guestCopy.endsOn":
    "Your access ends after {day}, or when your last assigned work order is closed.",
  "web.guest-copy.guestCopy.boundary":
    "You see only the work orders assigned to you.",
  "web.guest-copy.guestCopy.signOut": "Sign out",
  "web.auth-copy.authCopy.guestEndedHelp.end_date":
    "Your end date has passed. Ask the person who invited you if you need more time.",
  "web.auth-copy.authCopy.guestEndedHelp.last_work_closed":
    "Your last assigned work order was closed. Ask the person who invited you if there is more work.",
  "web.auth-copy.authCopy.guestEndedHelp.ended_by_person":
    "Your access was ended. Ask the person who invited you if you need it again.",
  "web.auth-copy.authCopy.sessionEndedHelp":
    "This device hasn’t connected to Hum for 30 days. Sign in to {organisation} again to carry on.",
  "web.auth-copy.authCopy.notYou": "Not {firstName}?",
  "web.auth-copy.authCopy.differentEmail": "Sign in with a different email.",
  "web.auth-copy.authCopy.newToHum":
    "New to Hum? Ask your admin for an invite link.",
  "web.auth-copy.authCopy.email": "Email",
  "web.auth-copy.authCopy.password": "Password",
  "web.auth-copy.authCopy.forgotLink": "Forgot password?",
  "web.auth-copy.authCopy.showPassword": "Show password",
  "web.auth-copy.authCopy.signIn": "Sign in",
  "web.auth-copy.authCopy.signingIn": "Signing in…",
  "web.auth-copy.authCopy.wrongDetails":
    "That email and password don’t match. Check both and try again.",
  "web.auth-copy.authCopy.pausedTitle": "Sign-in is paused",
  "web.auth-copy.authCopy.pausedBody":
    "Too many wrong tries. Wait 15 minutes, or try again after your admin unlocks sign-in.",
  "web.auth-copy.authCopy.noConnectionBody":
    "Signing in needs a connection. Check Wi-Fi or the network, then try again.",
  "web.auth-copy.authCopy.setupNoConnectionBody":
    "Setting up Hum needs a connection. Check Wi-Fi or the network, then try again.",
  "web.auth-copy.authCopy.serverErrorTitle": "Hum’s server didn’t answer",
  "web.auth-copy.authCopy.serverErrorBody":
    "Try again in a moment. If it keeps happening, tell your admin.",
  "web.auth-copy.authCopy.forgotTitle": "Forgot your password?",
  "web.auth-copy.authCopy.forgotBody":
    "Ask your admin for a reset link. They copy it from People & roles and send it to you. The link works once, for 24 hours.",
  "web.auth-copy.authCopy.backToSignIn": "Back to sign in",
  "web.auth-copy.authCopy.forgotNote":
    "When your site has email set up, Hum sends reset links for you.",
  "web.auth-copy.authCopy.stepOf": "Step {step} of 3",
  "web.auth-copy.authCopy.setupTitles": "Set up Hum",
  "web.auth-copy.authCopy.setupTitles.2": "Create your admin login",
  "web.auth-copy.authCopy.setupTitles.3": "Add your first site",
  "web.auth-copy.authCopy.setupIntroChosen":
    "Create your organisation, your admin login and your first site.",
  "web.auth-copy.authCopy.adminIntro":
    "You’ll be the first Admin of {organisation}. You can invite everyone else later.",
  "web.auth-copy.authCopy.siteIntro":
    "A site is one plant or facility, with its own assets, storerooms, crews, time zone and currency. You can add more sites later.",
  "web.auth-copy.authCopy.organisationName": "Organisation name",
  "web.auth-copy.authCopy.organisationExample": "For example, Northfield Foods",
  "web.auth-copy.authCopy.organisationHelp":
    "The company using Hum. Every site and person sits inside it.",
  "web.auth-copy.authCopy.units": "Units",
  "web.auth-copy.authCopy.us": "US",
  "web.auth-copy.authCopy.metric": "Metric",
  "web.auth-copy.authCopy.unitsHelp":
    "Sets starter asset type units (in, psi, °F or mm, bar, °C). You can change any field’s unit later.",
  "web.auth-copy.authCopy.name": "Name",
  "web.auth-copy.authCopy.newPasswordHelp":
    "At least 12 characters. Hum checks it against lists of leaked passwords.",
  "web.auth-copy.authCopy.siteName": "Site name",
  "web.auth-copy.authCopy.siteNameExample": "For example, Dallas Plant 02",
  "web.auth-copy.authCopy.shortCode": "Short code",
  "web.auth-copy.authCopy.shortCodeExample": "D02",
  "web.auth-copy.authCopy.shortCodeHelp":
    "Shown on the site badge in the dock. 2 to 4 characters.",
  "web.auth-copy.authCopy.timeZone": "Time zone",
  "web.auth-copy.authCopy.currency": "Currency",
  "web.auth-copy.authCopy.chooseCurrency": "Choose a currency",
  "web.auth-copy.authCopy.continue": "Continue",
  "web.auth-copy.authCopy.back": "Back",
  "web.auth-copy.authCopy.createOrganisation": "Create organisation and site",
  "web.auth-copy.authCopy.creating": "Creating {organisation}…",
  "web.auth-copy.authCopy.setUp": "{organisation} and {site} are set up.",
  "web.auth-copy.authCopy.joinTitle": "Join {organisation} on Hum",
  "web.auth-copy.authCopy.yourName": "Your name",
  "web.auth-copy.authCopy.setPasswordAndJoin": "Set password and join",
  "web.auth-copy.authCopy.notInvitee":
    "Not {firstName}? Ask your admin to check the invite.",
  "web.auth-copy.authCopy.resetTitle": "Set a new password",
  "web.auth-copy.authCopy.resetHelp":
    "This reset link works once, for 24 hours. Your old password stops working when you save.",
  "web.auth-copy.authCopy.newPassword": "New password",
  "web.auth-copy.authCopy.savePasswordAndSignIn": "Save password and sign in",
  "web.auth-copy.authCopy.notResetHolder":
    "Not {firstName}? Ask your admin to check the link.",
  "web.auth-copy.authCopy.savingPassword": "Saving password…",
  "web.auth-copy.authCopy.inviteBrokenTitle":
    "This invite link no longer works",
  "web.auth-copy.authCopy.inviteBrokenBody":
    "Invite links work once, for 7 days. Ask your admin to copy you a new one. If you already set a password, sign in instead.",
  "web.auth-copy.authCopy.resetBrokenTitle": "This reset link no longer works",
  "web.auth-copy.authCopy.resetBrokenBody":
    "Reset links work once, for 24 hours. Ask your admin to copy you a new one.",
  "web.auth-copy.authCopy.goToSignIn": "Go to sign in",
  "web.auth-copy.authCopy.linkNoConnectionBody":
    "Setting a password needs a connection. Check Wi-Fi or the network, then try again.",
  "web.auth-copy.authCopy.tryAgain": "Try again",
  "web.auth-copy.authCopy.noSiteTitle": "You don’t belong to a site yet",
  "web.auth-copy.authCopy.noSiteBody":
    "Ask your admin to add you to a site, then sign in again.",
  "web.auth-copy.authCopy.signedInAs": "Signed in as {email}",
  "web.auth-copy.authCopy.signOut": "Sign out",
  "web.auth-copy.authCopy.signOutNeedsConnection":
    "Signing out needs a connection. Check Wi-Fi or the network, then try again.",
  "web.auth-copy.blank.organisation_name": "Enter the organisation name.",
  "web.auth-copy.blank.admin_name": "Enter your name.",
  "web.auth-copy.blank.admin_email": "Enter your email.",
  "web.auth-copy.blank.admin_password": "Enter a password.",
  "web.auth-copy.blank.site_name": "Enter the site name.",
  "web.auth-copy.blank.site_code": "Enter a short code.",
  "web.auth-copy.blank.site_time_zone": "Choose a time zone from the list.",
  "web.auth-copy.blank.site_currency": "Choose a currency.",
  "web.auth-copy.problems.too_long": "Use 200 characters or fewer.",
  "web.auth-copy.problems.bad_email": "Enter a full email address, with an @.",
  "web.auth-copy.problems.password_too_short": "Use at least 12 characters.",
  "web.auth-copy.problems.password_too_long": "Use 1,000 characters or fewer.",
  "web.auth-copy.problems.password_leaked":
    "This password is on a list of leaked passwords, so anyone could guess it. Choose a different one.",
  "web.auth-copy.problems.bad_code": "Use 2–4 letters, numbers or hyphens.",
  "web.auth-copy.problems.bad_time_zone": "Choose a time zone from the list.",
  "web.auth-copy.problems.bad_currency": "Choose a currency.",
  "web.auth-copy.problems.bad_units": "Choose US or metric.",
  "web.auth-copy.joinHelp.finish": "Set a password to finish.",
  "web.auth-copy.joinHelp.roles": "{join} and {at}",
  "web.auth-copy.joinHelp.article": "an",
  "web.auth-copy.joinHelp.article.2": "a",
  "web.auth-copy.joinHelp":
    "{added_by} added you as {article} {roles} at {name}. {finish}",
  "web.checklist-copy.checklistCopy.heading": "Checklist",
  "web.checklist-copy.checklistCopy.empty":
    "No steps yet. Add the first step, or start from a template.",
  "web.checklist-copy.checklistCopy.emptyRead":
    "No checklist on this work order",
  "web.checklist-copy.checklistCopy.required": "Required",
  "web.checklist-copy.checklistCopy.stepLabel": "Step {n}",
  "web.checklist-copy.checklistCopy.noSection": "Steps",
  "web.checklist-copy.checklistCopy.addStep": "Add step",
  "web.checklist-copy.checklistCopy.editStep": "Edit step {n}",
  "web.checklist-copy.checklistCopy.removeStep": "Remove step {n}",
  "web.checklist-copy.checklistCopy.section": "Section",
  "web.checklist-copy.checklistCopy.title": "Step",
  "web.checklist-copy.checklistCopy.titlePlaceholder": "What to check",
  "web.checklist-copy.checklistCopy.type": "Type",
  "web.checklist-copy.checklistCopy.requiredLabel": "Required before Complete",
  "web.checklist-copy.checklistCopy.minimum": "Minimum",
  "web.checklist-copy.checklistCopy.maximum": "Maximum",
  "web.checklist-copy.checklistCopy.unit": "Unit",
  "web.checklist-copy.checklistCopy.optional": "optional",
  "web.checklist-copy.checklistCopy.optionalLabel": "{label} (optional)",
  "web.checklist-copy.checklistCopy.saveStep": "Save step",
  "web.checklist-copy.checklistCopy.saving": "Saving…",
  "web.checklist-copy.checklistCopy.cancel": "Cancel",
  "web.checklist-copy.checklistCopy.needsConnection":
    "Needs a connection. What you typed stays here until you’re back online.",
  "web.checklist-copy.checklistCopy.added": "Step {n} added.",
  "web.checklist-copy.checklistCopy.addedOutOfOrder":
    "The step was saved at the end. Its position couldn’t be changed.",
  "web.checklist-copy.checklistCopy.saved": "Step {n} saved.",
  "web.checklist-copy.checklistCopy.removed": "Step {n} removed.",
  "web.checklist-copy.checklistCopy.titleBlank": "Say what to check.",
  "web.checklist-copy.checklistCopy.titleLong": "Use 200 characters or fewer.",
  "web.checklist-copy.checklistCopy.sectionLong":
    "Use 120 characters or fewer.",
  "web.checklist-copy.checklistCopy.unitLong": "Use 20 characters or fewer.",
  "web.checklist-copy.checklistCopy.notNumber":
    "Enter a number, or leave it empty.",
  "web.checklist-copy.checklistCopy.outOfRange": "That number is too large.",
  "web.checklist-copy.checklistCopy.limitsReversed":
    "The maximum can’t be below the minimum.",
  "web.checklist-copy.checklistCopy.saveTemplate": "Save as template",
  "web.checklist-copy.checklistCopy.templateName": "Template name",
  "web.checklist-copy.checklistCopy.saveTemplateAction": "Save template",
  "web.checklist-copy.checklistCopy.templateSaved": "Saved template “{name}”.",
  "web.checklist-copy.checklistCopy.templateNameBlank": "Name the template.",
  "web.checklist-copy.checklistCopy.templateNameLong":
    "Use 120 characters or fewer.",
  "web.checklist-copy.checklistCopy.useTemplate": "Use a template",
  "web.checklist-copy.checklistCopy.template": "Template",
  "web.checklist-copy.checklistCopy.chooseTemplate": "Choose a template…",
  "web.checklist-copy.checklistCopy.templateOption": "1 step",
  "web.checklist-copy.checklistCopy.templateOption.2": "{steps} steps",
  "web.checklist-copy.checklistCopy.applyTemplate": "Add its steps",
  "web.checklist-copy.checklistCopy.applied": "1 step",
  "web.checklist-copy.checklistCopy.applied.2": "{steps} steps",
  "web.checklist-copy.checklistCopy.applied.3": "Added {value} from “{name}”.",
  "web.checklist-copy.checklistCopy.noTemplates":
    "No templates at {site} yet. Save one from a checklist.",
  "web.checklist-copy.checklistCopy.loadingTemplates": "Getting templates…",
  "web.checklist-copy.checklistCopy.templatesFailed":
    "Couldn’t get the templates.",
  "web.checklist-copy.checklistCopy.applyHelp":
    "Its steps go on the end. Later changes to the template leave this checklist as it is.",
  "web.checklist-copy.checklistCopy.pass": "Pass",
  "web.checklist-copy.checklistCopy.fail": "Fail",
  "web.checklist-copy.checklistCopy.withinLimits": "Within limits",
  "web.checklist-copy.checklistCopy.outsideLimits": "Outside limits",
  "web.checklist-copy.checklistCopy.noted": "Note",
  "web.checklist-copy.checklistCopy.reading": "Reading",
  "web.checklist-copy.checklistCopy.saveResult": "Record result",
  "web.checklist-copy.checklistCopy.signOff": "Sign off",
  "web.checklist-copy.checklistCopy.signedOffToast": "Checklist signed off.",
  "web.checklist-copy.checklistCopy.signOffHelp":
    "Sign-off records your name and the time and closes the checklist to new results.",
  "web.checklist-copy.checklistCopy.readingInvalid": "Enter a valid reading.",
  "web.checklist-copy.checklistCopy.noteInvalid":
    "Enter a note of 2,000 characters or fewer.",
  "web.checklist-copy.checklistCopy.raiseFollowUp": "Raise a follow-up",
  "web.checklist-copy.checklistCopy.followUpUploading":
    "Code given when it uploads",
  "web.checklist-copy.checklistCopy.loading": "Getting the checklist…",
  "web.checklist-copy.checklistCopy.failed": "Couldn’t get the checklist.",
  "web.checklist-copy.checklistCopy.loadFailedTitle":
    "Couldn’t load the checklist",
  "web.checklist-copy.checklistCopy.loadOfflineBody":
    "Connect to Hum to load the checklist.",
  "web.checklist-copy.checklistCopy.blockTitle":
    "1 required step left on the checklist",
  "web.checklist-copy.checklistCopy.blockTitle.2":
    "{n} required steps left on the checklist",
  "web.checklist-copy.checklistCopy.blockBody":
    "Each required step needs a result before Complete.",
  "web.checklist-copy.checklistCopy.goToStep": "Go to step {n}",
  "web.checklist-copy.checklistCopy.refused.checklist_signed_off":
    "This checklist has already been signed off.",
  "web.checklist-copy.checklistCopy.refused.checklist_signer_required":
    "The technician who completed the checklist must sign off.",
  "web.checklist-copy.checklistCopy.refused.checklist_incomplete":
    "Record a result for every required step before signing off.",
  "web.checklist-copy.checklistCopy.refused.checklist_result_invalid":
    "This result no longer fits the step. Check the checklist and try again.",
  "web.checklist-copy.checklistCopy.refused.checklist_step_removed":
    "This step was removed while you were looking.",
  "web.checklist-copy.checklistCopy.refused.checklist_frozen":
    "Results came in while you were editing, so existing steps stay as they are. You can still add steps.",
  "web.checklist-copy.checklistCopy.refused.checklist_order_changed":
    "The checklist changed while you were looking. Check it again.",
  "web.checklist-copy.checklistCopy.refused.checklist_empty":
    "Add a step before saving a template.",
  "web.checklist-copy.checklistCopy.refused.checklist_step_invalid":
    "A step couldn’t be read. Check the steps again.",
  "web.checklist-copy.checklistCopy.refused.checklist_template_retired":
    "That template is no longer offered.",
  "web.checklist-copy.checklistCopy.refused.checklist_template_name_taken":
    "A template at this site already has that name.",
  "web.guestChoice.followUpUnsent":
    "Your later follow-up edit wasn’t saved. {value}",
  "web.guestChoice.newer": "{result} Your newer edits aren’t saved.",
  "web.guestChoice.earlier": "Your earlier answers are saved.",
  "web.guestChoice.save": "Nothing was saved",
  "web.guestChoice.complete":
    "Nothing was saved, and the work order isn’t complete",
  "web.guestChoice.confirmedIncomplete":
    "Close-out saved and confirmed. The work order isn’t complete.",
  "web.guestChoice.partial":
    "Your close-out was saved. The work order isn’t complete.",
  "web.guestChoice.confirm": "Nothing was saved or confirmed",
  "web.guestChoice.confirmPartial":
    "Your note was saved. The proposal wasn’t confirmed.",
  "web.guestChoice.somePartial":
    "Your close-out was saved. The proposal wasn’t confirmed.",
  "web.guestChoice.passive": "This changed in Hum while you were editing",
  "web.guestChoice.changedFields":
    "These changed in Hum while you were editing",
  "web.guestChoice.unsent":
    "You haven’t sent anything. Choose what to keep before you save.",
  "web.guestChoice.beforeSave": "Choose what to keep before you save.",
  "web.guestChoice.retrySave": "Choose what to keep, then save again.",
  "web.guestChoice.retryComplete":
    "Choose what to keep, then complete it again.",
  "web.guestChoice.retryConfirm": "Choose what to keep, then confirm again.",
  "web.guestChoice.saveOne":
    "This changed in Hum while you were editing. Choose what to keep, then save again. What you typed is still here.",
  "web.guestChoice.saveBody":
    "These changed in Hum while you were editing. Choose what to keep in each, then save again. What you typed is still here.",
  "web.guestChoice.completeOne":
    "This changed in Hum while you were editing. Choose what to keep, then complete it again. What you typed is still here.",
  "web.guestChoice.completeBody":
    "These changed in Hum while you were editing. Choose what to keep in each, then complete it again. What you typed is still here.",
  "web.guestChoice.partialBody":
    "This changed in Hum after your save. Choose what to keep, then complete it again.",
  "web.guestChoice.confirmOne":
    "This changed in Hum while you were editing. Choose what to keep, then confirm again. What you typed is still here.",
  "web.guestChoice.confirmBody":
    "These changed in Hum while you were editing. Choose what to keep in each, then confirm again. What you typed is still here.",
  "web.guestChoice.confirmPartialOne":
    "This changed in Hum while you were editing. Choose what to keep, then confirm again. Your edits are still here.",
  "web.guestChoice.confirmPartialBody":
    "These changed in Hum while you were editing. Choose what to keep in each, then confirm again. Your edits are still here.",
  "web.guestChoice.unanswered":
    "Hum didn’t answer. Some or all of it may be saved.",
  "web.guestChoice.checkBody":
    "What you typed is still here. Checking shows what Hum has now and sends nothing.",
  "web.guestChoice.unavailable": "Work order unavailable",
  "web.guestChoice.noAccess":
    "You can’t view this work order. Check with the person who assigned it to you.",
  "web.guestChoice.cancelled": "This work order was cancelled.",
  "web.guestChoice.checkedInProgress":
    "The work order is still in progress. Review your answers before you complete it.",
  "web.guestChoice.checkedDifferent":
    "The saved answers differ from what you sent. The work order is still in progress.",
  "web.guestChoice.stillProposed": "The proposal hasn’t been dismissed.",
  "web.guestChoice.moveUnanswered":
    "Hum didn’t answer. The work order may be complete.",
  "web.guestChoice.moveCheck":
    "Check again before editing. Checking won’t send your answers again.",
  "web.guestChoice.check": "Check again",
  "web.guestChoice.first": "Check again first.",
  "web.guestChoice.pending": "Not chosen",
  "web.guestChoice.againStatus": "Changed again. Not chosen",
  "web.guestChoice.mine": "Keeping yours",
  "web.guestChoice.saved": "Keeping what’s saved",
  "web.guestChoice.list": "Keeping this list",
  "web.guestChoice.both": "Keeping this list, both {name} rows",
  "web.guestChoice.changed":
    "Changed while you were editing. Which should Hum keep?",
  "web.guestChoice.changedAgain": "Changed again. Which should Hum keep?",
  "web.guestChoice.keeping": "{choice}. Not saved yet.",
  "web.guestChoice.remaining":
    "{count} fields still to choose. Your choices aren’t saved yet.",
  "web.guestChoice.oneLeft":
    "1 field still to choose. Your choices aren’t saved yet.",
  "web.guestChoice.all": "All {count} chosen. Your choices aren’t saved yet.",
  "web.guestChoice.chosen": "Choice made. Your choice isn’t saved yet.",
  "web.guestChoice.choose": "Choose in {count} fields first",
  "web.guestChoice.chooseOne": "Choose in {field} first",
  "web.guestChoice.instruction": "{instruction}.",
  "web.guestChoice.back": "Back to {action}",
  "web.guestChoice.current": "Saved in Hum now",
  "web.guestChoice.yours": "Yours, not saved",
  "web.guestChoice.thisList": "This list, not saved",
  "web.guestChoice.none": "No parts used, not saved",
  "web.guestChoice.replace":
    "Choosing this replaces the whole saved list. Make it match the parts used on this job.",
  "web.guestChoice.replaceNone":
    "Choosing this replaces the whole saved list with No parts used.",
  "web.guestChoice.omissionsNone": "Saved parts this leaves out",
  "web.guestChoice.keptSaved":
    "Kept what’s saved. Save for later can’t change an existing follow-up.",
  "web.guestChoice.followUpFixed":
    "Save for later can’t change an existing follow-up.",
  "web.guestChoice.omissions": "Saved parts this list leaves out",
  "web.guestChoice.empty": "Empty.",
  "web.guestChoice.cleared": "Empty. The note was cleared.",
  "web.guestChoice.youCleared": "Empty. You cleared it.",
  "web.guestChoice.combine":
    "Need both? Add the saved words to yours, then choose yours.",
  "web.guestChoice.origin": "Your edit to Hum’s proposal",
  "web.guestChoice.twice": "{name} is listed twice",
  "web.guestChoice.many": "{name} is listed {count} times",
  "web.guestChoice.remove":
    "If only one is right, change or remove the other. Hum won’t add them together.",
  "web.guestChoice.right": "Both rows are right, {quantities}",
  "web.guestChoice.allRight": "All rows are right, {quantities}",
  "web.guestChoice.verify": "Check the repeated rows before keeping this list.",
  "web.guestChoice.below": "Your edit is in {field} below",
  "web.guestChoice.partsBelow": "Your edits are in Parts used below",
  "web.guestChoice.dismiss":
    "Dismissing removes Hum’s {removed}. It keeps your {kept} below, the recording and photos.",
  "web.guestChoice.dismissEmpty":
    "Dismissing keeps your {kept} below, the recording and photos.",
  "web.close-out-copy.closeOutCopy.heading": "Close out",
  "web.close-out-copy.closeOutCopy.needs":
    "{type} needs nothing more to complete",
  "web.close-out-copy.closeOutCopy.needs.2": "{type} needs {listOf}",
  "web.close-out-copy.closeOutCopy.required": "Required",
  "web.close-out-copy.closeOutCopy.optional": "optional",
  "web.close-out-copy.closeOutCopy.optionalLabel": "{label} (optional)",
  "web.close-out-copy.closeOutCopy.pickCount": "{filled} of {of} required",
  "web.close-out-copy.closeOutCopy.choose": "Choose…",
  "web.close-out-copy.closeOutCopy.otherLabel": "{field} in your own words",
  "web.close-out-copy.closeOutCopy.otherPlaceholder":
    "Say it in your own words",
  "web.close-out-copy.closeOutCopy.retiredOption":
    "{name} (no longer on the list)",
  "web.failedComponent.inside": "On this asset",
  "web.failedComponent.listed": "Site list",
  "web.failedComponent.code": "{name} ({code})",
  "web.failedComponent.list": "Failed component list",
  "web.failedComponent.add": "New component",
  "web.failedComponent.example": "e.g. Casing",
  "web.failedComponent.listHelp":
    "For parts that have no asset record. Breakdown and Corrective close-outs share this list and offer it with the asset’s own components. A name here creates no asset.",
  "web.failedComponent.listFull":
    "This list holds {max} names, retired ones included.",
  "web.failedComponent.listBlank":
    "Give every name on the failed component list some words.",
  "web.failedComponent.listLong":
    "Use 120 characters or fewer for each name on the failed component list.",
  "web.failedComponent.listDuplicate":
    "Two names on the failed component list read the same.",
  "web.failedComponent.unknownHelp": "Always offered, just before Other.",
  "web.failedComponent.unknownTaken":
    "“Cause unknown” is already offered on every cause list. Remove or rename the one on the {type} cause list.",
  "web.close-out-copy.closeOutCopy.partsHelp":
    "Typed until the parts catalogue arrives · suggestions from parts typed at {siteCode}",
  "web.close-out-copy.closeOutCopy.partName": "Part name",
  "web.close-out-copy.closeOutCopy.partNameLabel": "Part {n} name",
  "web.close-out-copy.closeOutCopy.quantityLabel": "Part {n} quantity",
  "web.close-out-copy.closeOutCopy.removePart": "Remove {trim}",
  "web.close-out-copy.closeOutCopy.removePart.2": "Remove part {n}",
  "web.close-out-copy.closeOutCopy.addPart": "Add a part",
  "web.close-out-copy.closeOutCopy.noPartsUsed": "No parts used",
  "web.close-out-copy.closeOutCopy.checklist": "Checklist",
  "web.close-out-copy.closeOutCopy.noChecklist":
    "No checklist on this work order",
  "web.close-out-copy.closeOutCopy.needsChecklist":
    "{type} work needs a checklist first. Add one in Checklist.",
  "web.close-out-copy.closeOutCopy.needsChecklist.2":
    "{type} work needs a checklist first. Ask a planner to add one.",
  "web.close-out-copy.closeOutCopy.goToChecklist": "Go to Checklist",
  "web.close-out-copy.closeOutCopy.note": "Note",
  "web.close-out-copy.closeOutCopy.notePlaceholder":
    "Anything the next person should know",
  "web.close-out-copy.closeOutCopy.myTime": "My time worked",
  "web.close-out-copy.closeOutCopy.fromYourTimer": "from your timer",
  "web.close-out-copy.closeOutCopy.teamTime": "Time worked",
  "web.close-out-copy.closeOutCopy.everyone": "everyone on it",
  "web.close-out-copy.closeOutCopy.eachTimer": "from each person’s timer",
  "web.close-out-copy.closeOutCopy.notEditable":
    "From each timer · not editable here",
  "web.close-out-copy.closeOutCopy.downtimeOn": "Downtime on {asset}",
  "web.close-out-copy.closeOutCopy.stoppedAndRestarted":
    "stopped and restarted",
  "web.close-out-copy.closeOutCopy.stillStopped": "stopped",
  "web.close-out-copy.closeOutCopy.stillStoppedValue": "now",
  "web.close-out-copy.closeOutCopy.complete": "Complete",
  "web.close-out-copy.closeOutCopy.completing": "Completing…",
  "web.close-out-copy.closeOutCopy.cancel": "Cancel",
  "web.close-out-copy.closeOutCopy.saveForLater": "Save for later",
  "web.close-out-copy.closeOutCopy.savedForLater":
    "Close-out saved. Mark Complete when the work is done.",
  "web.close-out-copy.closeOutCopy.reviewer":
    "{name} reviews and closes it after.",
  "web.close-out-copy.closeOutCopy.aSupervisor":
    "A supervisor reviews and closes it after.",
  "web.close-out-copy.closeOutCopy.autoClose":
    "{type} work closes automatically once it’s complete.",
  "web.close-out-copy.closeOutCopy.completed": "{code} marked Complete.",
  "web.close-out-copy.closeOutCopy.loadingLists": "Getting {site}’s lists…",
  "web.close-out-copy.closeOutCopy.listsFailed": "Couldn’t get {site}’s lists.",
  "web.close-out-copy.closeOutCopy.needed": "1 field needed to complete",
  "web.close-out-copy.closeOutCopy.needed.2": "{n} fields needed to complete",
  "web.close-out-copy.closeOutCopy.neededBody": "Fix the fields marked below.",
  "web.close-out-copy.closeOutCopy.neededBody.2": "{type} work needs {listOf}.",
  "web.close-out-copy.closeOutCopy.goTo": "Go to {field}",
  "web.close-out-copy.closeOutCopy.nouns.problem": "a problem",
  "web.close-out-copy.closeOutCopy.nouns.cause": "a cause",
  "web.close-out-copy.closeOutCopy.nouns.remedy": "a remedy",
  "web.close-out-copy.closeOutCopy.nouns.time": "time worked",
  "web.close-out-copy.closeOutCopy.nouns.parts": "the parts used",
  "web.close-out-copy.closeOutCopy.nouns.checklist": "the checklist",
  "web.close-out-copy.closeOutCopy.missingPick":
    "Add {noun}. Pick one, or choose Other and say it in your own words.",
  "web.close-out-copy.closeOutCopy.otherBlank":
    "Say it in your own words, or pick from the list.",
  "web.close-out-copy.closeOutCopy.otherLong": "Use 200 characters or fewer.",
  "web.close-out-copy.closeOutCopy.entryGone":
    "That choice is no longer on the list. Pick again.",
  "web.close-out-copy.closeOutCopy.missingParts":
    "Add a part, or choose No parts used.",
  "web.close-out-copy.closeOutCopy.partBlank":
    "Name each part, or remove the row.",
  "web.close-out-copy.closeOutCopy.partLong":
    "Use 200 characters or fewer for each part name.",
  "web.close-out-copy.closeOutCopy.quantity":
    "Enter a quantity above 0, with up to 3 decimals.",
  "web.close-out-copy.closeOutCopy.tooManyParts":
    "Up to 100 parts on one work order.",
  "web.close-out-copy.closeOutCopy.missingTime":
    "Log your time with the timer before completing.",
  "web.close-out-copy.closeOutCopy.noteLong": "Use 2,000 characters or fewer.",
  "web.close-out-copy.closeOutCopy.offlineBody":
    "You can read this work order. Completing needs a connection; the web keeps nothing on this computer. Your phone can complete with no signal.",
  "web.close-out-copy.closeOutCopy.needsConnection":
    "Needs a connection. Your phone can complete with no signal.",
  "web.close-out-copy.closeOutCopy.waitingFor": "Waiting for {name} to confirm",
  "web.close-out-copy.closeOutCopy.waitingForSomeone":
    "Waiting for the technician to confirm",
  "web.close-out-copy.closeOutCopy.confirmFor": "Confirm for {first}…",
  "web.close-out-copy.closeOutCopy.confirmForLine":
    "Only when {first} can’t · your name and reason are recorded",
  "web.close-out-copy.closeOutCopy.panelTitle": "Confirm for {name}",
  "web.close-out-copy.closeOutCopy.panelIntro":
    "Only when {first} can’t confirm. Your name and the reason are recorded.",
  "web.close-out-copy.closeOutCopy.confirmingFor": "Confirming for",
  "web.close-out-copy.closeOutCopy.why": "Why {first} can’t",
  "web.close-out-copy.closeOutCopy.reason": "Reason",
  "web.close-out-copy.closeOutCopy.reasonHelp":
    "Required with Other. Type why {first} can’t confirm.",
  "web.close-out-copy.closeOutCopy.reasonBlank":
    "Type why {first} can’t confirm.",
  "web.close-out-copy.closeOutCopy.reasonLong": "Use 500 characters or fewer.",
  "web.close-out-copy.closeOutCopy.recorded":
    "Recorded as “{line}” in Activity and the audit trail",
  "web.close-out-copy.closeOutCopy.confirmedForLine":
    "Confirmed by {by} for {forName} · {reason}{value}",
  "web.close-out-copy.closeOutCopy.confirmAllFor": "Confirm for {first}",
  "web.close-out-copy.closeOutCopy.confirming": "Confirming…",
  "web.close-out-copy.closeOutCopy.confirmNeedsConnection":
    "Needs a connection.",
  "web.close-out-copy.closeOutCopy.confirmedToast":
    "Close-out confirmed for {name}.",
  "web.close-out-copy.closeOutCopy.confirmedBy": "Confirmed by {name} · {at}",
  "web.close-out-copy.closeOutCopy.notConfirmed": "Not confirmed yet",
  "web.close-out-copy.closeOutCopy.someone": "Someone",
  "web.close-out-copy.closeOutCopy.confirmOwn": "Confirm close-out",
  "web.close-out-copy.closeOutCopy.confirmedOwnToast": "Close-out confirmed.",
  "web.close-out-copy.closeOutCopy.notGiven": "Not given",
  "web.close-out-copy.closeOutCopy.late.confirm": "Confirmed",
  "web.close-out-copy.closeOutCopy.late.confirm_for": "Confirmed for someone",
  "web.close-out-copy.closeOutCopy.late.confirm_draft": "AI draft confirmed",
  "web.close-out-copy.closeOutCopy.late.confirm_draft_for":
    "AI draft confirmed for someone",
  "web.close-out-copy.closeOutCopy.late.dismiss_draft": "AI draft dismissed",
  "web.close-out-copy.closeOutCopy.late.edit": "Changed",
  "web.close-out-copy.closeOutCopy.lateWhen": "after it was cancelled",
  "web.close-out-copy.closeOutCopy.lateWhen.2": "after their access ended",
  "web.close-out-copy.closeOutCopy.lateWhen.3": "after it was closed",
  "web.close-out-copy.closeOutCopy.lateKept": "kept as recorded",
  "web.close-out-copy.closeOutCopy.lateOpen":
    "sent to the supervisor review queue",
  "web.close-out-copy.closeOutCopy.lateDecided.accepted":
    "accepted in the supervisor review queue",
  "web.close-out-copy.closeOutCopy.lateDecided.noted":
    "kept as a note in the supervisor review queue",
  "web.close-out-copy.closeOutCopy.lateDecided.rejected":
    "rejected in the supervisor review queue",
  "web.close-out-copy.closeOutCopy.refused.work_order_closeout_incomplete":
    "Fill in the required close-out fields first.",
  "web.close-out-copy.closeOutCopy.refused.work_order_closeout_unconfirmed":
    "The close-out needs confirming before this can move on.",
  "web.close-out-copy.closeOutCopy.refused.work_order_closeout_changed":
    "The close-out changed while you were looking. Check it again, then confirm.",
  "web.close-out-copy.closeOutCopy.refused.work_order_closeout_entry_invalid":
    "A choice is no longer on the site’s list. Pick again.",
  "web.close-out-copy.closeOutCopy.refused.work_order_closeout_confirm_for_invalid":
    "That person isn’t on this work order, so you can’t confirm for them.",
  "web.close-out-copy.closeOutCopy.refused.work_order_closeout_invalid":
    "Hum couldn’t read the close-out. Try again.",
  "web.close-out-copy.closeOutCopy.refused.work_order_closeout_kept":
    "Hum couldn’t read the close-out. Try again.",
  "web.close-out-copy.listOf": "{join} and {at}",
  "web.close-out-settings-copy.closeOutSettingsCopy.title": "Close-out",
  "web.close-out-settings-copy.closeOutSettingsCopy.navLabel": "Close-out",
  "web.close-out-settings-copy.closeOutSettingsCopy.navHelper":
    "Required fields and pick lists per work type",
  "web.close-out-settings-copy.closeOutSettingsCopy.scope":
    "Applies to work completed at {siteName} from now on. Past close-outs keep what was recorded.",
  "web.close-out-settings-copy.closeOutSettingsCopy.workTypes": "Work type",
  "web.close-out-settings-copy.closeOutSettingsCopy.requiredHeading":
    "Required to complete",
  "web.close-out-settings-copy.closeOutSettingsCopy.requiredHelp":
    "Marking Complete waits for these. Time worked comes from each person’s timer.",
  "web.close-out-settings-copy.closeOutSettingsCopy.closeAutomatically":
    "Close automatically",
  "web.close-out-settings-copy.closeOutSettingsCopy.closeAutomaticallyHelp":
    "Closes once it’s Complete, its close-out is ready and no file is still uploading. Off: a supervisor reviews and closes it.",
  "web.close-out-settings-copy.closeOutSettingsCopy.closeAutomaticallyLater":
    "Applies from now on. Work already Complete closes once a later confirmation or file change leaves it ready with no file still uploading. Or close it by hand.",
  "web.close-out-settings-copy.closeOutSettingsCopy.humDefault": "Hum default",
  "web.close-out-settings-copy.closeOutSettingsCopy.changed": "Changed",
  "web.close-out-settings-copy.closeOutSettingsCopy.reset": "Reset",
  "web.close-out-settings-copy.closeOutSettingsCopy.resetLabel":
    "Reset {type} to Hum’s default",
  "web.close-out-settings-copy.closeOutSettingsCopy.listHeading.problem":
    "Problem list",
  "web.close-out-settings-copy.closeOutSettingsCopy.listHeading.cause":
    "Cause list",
  "web.close-out-settings-copy.closeOutSettingsCopy.listHeading.remedy":
    "Remedy list",
  "web.close-out-settings-copy.closeOutSettingsCopy.listCount":
    "{value} of {max} choices · Other is always last",
  "web.close-out-settings-copy.closeOutSettingsCopy.otherRow": "Other",
  "web.close-out-settings-copy.closeOutSettingsCopy.otherHelp":
    "Always last. Asks for the words.",
  "web.close-out-settings-copy.closeOutSettingsCopy.addLabel.problem":
    "New problem",
  "web.close-out-settings-copy.closeOutSettingsCopy.addLabel.cause":
    "New cause",
  "web.close-out-settings-copy.closeOutSettingsCopy.addLabel.remedy":
    "New remedy",
  "web.close-out-settings-copy.closeOutSettingsCopy.addPlaceholder.problem":
    "e.g. Seized",
  "web.close-out-settings-copy.closeOutSettingsCopy.addPlaceholder.cause":
    "e.g. Overload",
  "web.close-out-settings-copy.closeOutSettingsCopy.addPlaceholder.remedy":
    "e.g. Rebuilt",
  "web.close-out-settings-copy.closeOutSettingsCopy.add": "Add",
  "web.close-out-settings-copy.closeOutSettingsCopy.listFull":
    "A list holds {max} choices, Other included. Retire one to add another.",
  "web.close-out-settings-copy.closeOutSettingsCopy.moveUp": "Move {name} up",
  "web.close-out-settings-copy.closeOutSettingsCopy.moveDown":
    "Move {name} down",
  "web.close-out-settings-copy.closeOutSettingsCopy.rename": "Rename",
  "web.close-out-settings-copy.closeOutSettingsCopy.renameLabel":
    "Rename {name}",
  "web.close-out-settings-copy.closeOutSettingsCopy.saveName": "Keep",
  "web.close-out-settings-copy.closeOutSettingsCopy.cancelName": "Cancel",
  "web.close-out-settings-copy.closeOutSettingsCopy.finishName":
    "Keep or cancel the new name first.",
  "web.close-out-settings-copy.closeOutSettingsCopy.retire": "Retire",
  "web.close-out-settings-copy.closeOutSettingsCopy.retireLabel":
    "Retire {name}",
  "web.close-out-settings-copy.closeOutSettingsCopy.restore": "Restore",
  "web.close-out-settings-copy.closeOutSettingsCopy.restoreLabel":
    "Restore {name}",
  "web.close-out-settings-copy.closeOutSettingsCopy.retiredNote":
    "Retired choices aren’t offered on new close-outs and stay on past ones.",
  "web.close-out-settings-copy.closeOutSettingsCopy.save": "Save changes",
  "web.close-out-settings-copy.closeOutSettingsCopy.saving": "Saving…",
  "web.close-out-settings-copy.closeOutSettingsCopy.discard": "Discard",
  "web.close-out-settings-copy.closeOutSettingsCopy.reload": "Reload settings",
  "web.close-out-settings-copy.closeOutSettingsCopy.savedToast":
    "Close-out settings saved for {siteName}.",
  "web.close-out-settings-copy.closeOutSettingsCopy.loadFailedTitle":
    "Couldn’t load close-out settings",
  "web.close-out-settings-copy.closeOutSettingsCopy.loadingLabel":
    "Loading close-out settings",
  "web.close-out-settings-copy.closeOutSettingsCopy.loadOfflineBody":
    "Connect to Hum to load close-out settings.",
  "web.close-out-settings-copy.closeOutSettingsCopy.offlineNote":
    "No connection. Changing close-out settings needs a connection; the web keeps nothing on this computer.",
  "web.close-out-settings-copy.closeOutSettingsCopy.staleError":
    "Someone else changed close-out settings while you were editing. Reload to see their changes.",
  "web.close-out-settings-copy.closeOutSettingsCopy.blankError":
    "Give every choice on the {type} {list} a name.",
  "web.close-out-settings-copy.closeOutSettingsCopy.tooLongError":
    "Use 120 characters or fewer for each choice on the {type} {list}.",
  "web.close-out-settings-copy.closeOutSettingsCopy.duplicateError":
    "Two choices on the {type} {list} read the same. “Other” is taken too.",
  "web.close-out-settings-copy.closeOutSettingsCopy.fullError":
    "The {type} {list} holds {max} choices at most, Other included.",
  "web.close-out-settings-copy.closeOutSettingsCopy.nameTakenError":
    "Two choices on one list read the same, or one reads “Other”. Rename one and save again.",
  "web.close-out-settings-copy.closeOutSettingsCopy.keptError":
    "Hum keeps every choice a list ever had. Reload and try again.",
  "web.close-out-settings-copy.closeOutSettingsCopy.genericError":
    "Couldn’t save close-out settings. Try again.",
  "web.close-out.CloseOutSettingsPage.CloseOutSettingsPage.title":
    "No connection",
  "web.conflicts-copy.conflictsCopy.title": "Conflict Inbox",
  "web.conflicts-copy.conflictsCopy.intro":
    "Values that clashed or weren’t applied. Nothing changes until someone chooses.",
  "web.conflicts-copy.conflictsCopy.needsReview": "Needs review",
  "web.conflicts-copy.conflictsCopy.everyones": "Everyone’s",
  "web.conflicts-copy.conflictsCopy.mine": "Mine",
  "web.conflicts-copy.conflictsCopy.yours": "Needs review · yours",
  "web.conflicts-copy.conflictsCopy.clashed": "Two values clashed",
  "web.conflicts-copy.conflictsCopy.twoValues": "Needs review · 2 values",
  "web.conflicts-copy.conflictsCopy.reviewInInbox": "Review in Conflict Inbox",
  "web.conflicts-copy.conflictsCopy.openClashes": "Open clashes",
  "web.conflicts-copy.conflictsCopy.settledFirstGroup":
    "Settled first by someone else",
  "web.conflicts-copy.conflictsCopy.settledFirstPill":
    "Settled first by someone else",
  "web.conflicts-copy.conflictsCopy.of": "{n} of {toLocaleString}",
  "web.conflicts-copy.conflictsCopy.previous": "Previous",
  "web.conflicts-copy.conflictsCopy.next": "Next",
  "web.conflicts-copy.conflictsCopy.openRecord": "Open {noun}",
  "web.conflicts-copy.conflictsCopy.changedInTwo":
    "{field} was changed in two places",
  "web.conflicts-copy.conflictsCopy.nothingChanges":
    "Nothing changes until someone chooses.",
  "web.conflicts-copy.conflictsCopy.onPhone": "On {name}’s phone",
  "web.conflicts-copy.conflictsCopy.onWeb": "On {name}’s web browser",
  "web.conflicts-copy.conflictsCopy.onThisBrowser": "In this browser",
  "web.conflicts-copy.conflictsCopy.device": "Device",
  "web.conflicts-copy.conflictsCopy.server": "Server",
  "web.conflicts-copy.conflictsCopy.alreadyInHum": "Already in Hum",
  "web.conflicts-copy.conflictsCopy.was": "Was {value}",
  "web.conflicts-copy.conflictsCopy.wasThen": "Was {value}, then {steps}",
  "web.conflicts-copy.conflictsCopy.stepAt": "{value} at {at}",
  "web.conflicts-copy.conflictsCopy.madeOnDevice":
    "Made {at} by the device’s clock",
  "web.conflicts-copy.conflictsCopy.clockAhead":
    "device clock was ahead, shown as received",
  "web.conflicts-copy.conflictsCopy.reachedHum": "Reached Hum {at}",
  "web.conflicts-copy.conflictsCopy.noSignal": "no signal",
  "web.conflicts-copy.conflictsCopy.keepDevice": "Keep device",
  "web.conflicts-copy.conflictsCopy.keepServer": "Keep server",
  "web.conflicts-copy.conflictsCopy.keepThisValue": "Keep this value",
  "web.conflicts-copy.conflictsCopy.inbox": "Inbox",
  "web.conflicts-copy.conflictsCopy.neither": "Neither is right?",
  "web.conflicts-copy.conflictsCopy.neitherHelp":
    "Enter the {toLowerCase} that should replace both.",
  "web.conflicts-copy.conflictsCopy.enterCorrected": "Enter corrected value",
  "web.conflicts-copy.conflictsCopy.correctedHelp":
    "This value replaces both, and both stay in the audit trail.",
  "web.conflicts-copy.conflictsCopy.correctedProblem":
    "Enter a value Hum can keep.",
  "web.conflicts-copy.conflictsCopy.cancel": "Cancel",
  "web.conflicts-copy.conflictsCopy.saveCorrected": "Save corrected value",
  "web.conflicts-copy.conflictsCopy.footer":
    "Your choice, both values and your name go in the audit trail. {a} and {b} see what was kept.",
  "web.conflicts-copy.conflictsCopy.history": "{field} · history",
  "web.conflicts-copy.conflictsCopy.edited": "Edited {field}",
  "web.conflicts-copy.conflictsCopy.madeOffline": "Made offline",
  "web.conflicts-copy.conflictsCopy.noCode": "No code yet",
  "web.conflicts-copy.conflictsCopy.whoCanSettle":
    "Who can settle this: the person whose device made the change, and a Supervisor, Manager or Admin at this site.",
  "web.conflicts-copy.conflictsCopy.keys": "Keys",
  "web.conflicts-copy.conflictsCopy.keyChoices":
    "1 · 2 · 3 keep device / keep server / enter",
  "web.conflicts-copy.conflictsCopy.keyMove": "J · K next / previous",
  "web.conflicts-copy.conflictsCopy.keyUndo": "⌘Z undo the last choice",
  "web.conflicts-copy.conflictsCopy.settled":
    "Settled · kept {value} from {from}",
  "web.conflicts-copy.conflictsCopy.settledCorrected":
    "Settled · saved {value}",
  "web.conflicts-copy.conflictsCopy.fromDevice": "the device",
  "web.conflicts-copy.conflictsCopy.fromHum": "Hum",
  "web.conflicts-copy.conflictsCopy.undo": "Undo",
  "web.conflicts-copy.conflictsCopy.settledFirstTitle":
    "{name} settled this first",
  "web.conflicts-copy.conflictsCopy.settledFirstBody":
    "You chose {choice} in this browser. {name} chose before your choice reached Hum, so yours wasn’t applied. If {value} is right, edit the field as normal.",
  "web.conflicts-copy.conflictsCopy.kept": "Kept",
  "web.conflicts-copy.conflictsCopy.notApplied": "Not applied",
  "web.conflicts-copy.conflictsCopy.notAppliedYours": "Not applied · yours",
  "web.conflicts-copy.conflictsCopy.whatYouEntered": "What you entered",
  "web.conflicts-copy.conflictsCopy.wasntAdded": "This {record} wasn’t added",
  "web.conflicts-copy.conflictsCopy.wasntChanged": "Your change wasn’t applied",
  "web.conflicts-copy.conflictsCopy.refusedInvalid":
    "Hum couldn’t accept what you entered.",
  "web.conflicts-copy.conflictsCopy.refusedPermission":
    "Your role at this site no longer allows this change.",
  "web.conflicts-copy.conflictsCopy.refusedMissing":
    "This record is no longer available at this site.",
  "web.conflicts-copy.conflictsCopy.correctAndResend": "Correct and resend",
  "web.conflicts-copy.conflictsCopy.resend": "Send again",
  "web.conflicts-copy.conflictsCopy.choosePlace": "Choose where it goes",
  "web.conflicts-copy.conflictsCopy.discard": "Discard",
  "web.conflicts-copy.conflictsCopy.correctionHelp":
    "Fix what you entered and send it again.",
  "web.conflicts-copy.conflictsCopy.discardHelp":
    "Drop your change. Hum keeps what it has.",
  "web.conflicts-copy.conflictsCopy.refusalFooter":
    "Only you see this item. Your choice and the reason go in the audit trail.",
  "web.conflicts-copy.conflictsCopy.details": "Details",
  "web.conflicts-copy.conflictsCopy.made": "Made",
  "web.conflicts-copy.conflictsCopy.refused": "Refused",
  "web.conflicts-copy.conflictsCopy.why": "Why",
  "web.conflicts-copy.conflictsCopy.byYou": "By you",
  "web.conflicts-copy.conflictsCopy.refusedBy": "Hum · {at}",
  "web.conflicts-copy.conflictsCopy.whyRole": "Role doesn’t allow it",
  "web.conflicts-copy.conflictsCopy.whyMissing": "Record no longer here",
  "web.conflicts-copy.conflictsCopy.whyInvalid": "Value not accepted",
  "web.conflicts-copy.conflictsCopy.printedLabel":
    "If you printed a QR label for this asset, take it off the machine. The label opens nothing.",
  "web.conflicts-copy.conflictsCopy.ok": "OK",
  "web.conflicts-copy.conflictsCopy.edit": "Edit {toLowerCase}",
  "web.conflicts-copy.conflictsCopy.bothInTrail":
    "Both choices are in the audit trail.",
  "web.conflicts-copy.conflictsCopy.emptyTitle": "Nothing to review",
  "web.conflicts-copy.conflictsCopy.emptyBody":
    "When two values clash, or Hum can’t apply a change, it shows here. Nothing changes until someone chooses.",
  "web.conflicts-copy.conflictsCopy.loadFailedTitle":
    "Couldn’t load the Conflict Inbox",
  "web.conflicts-copy.conflictsCopy.loadFailedBody":
    "Your choices so far are saved. Nothing was lost.",
  "web.conflicts-copy.conflictsCopy.loadOfflineBody":
    "Connect to Hum to load the Conflict Inbox.",
  "web.conflicts-copy.conflictsCopy.offline":
    "No connection. Showing the inbox as of {at}. Reconnect to choose; phones keep working offline.",
  "web.conflicts-copy.conflictsCopy.none": "None",
  "web.conflicts-copy.conflictsCopy.timeUnavailable": "Time unavailable",
  "web.conflicts-copy.conflictsCopy.someone": "Someone",
  "web.conflicts-copy.conflictsCopy.changed":
    "Changed the value in Hum since you looked. Choose again with what’s there now.",
  "web.conflicts-copy.conflictsCopy.failed": "Hum couldn’t apply that choice.",
  "web.conflicts-copy.conflictsCopy.undoFailed":
    "Hum couldn’t undo that choice.",
  "web.conflicts-copy.conflictsCopy.undoUnknown":
    "No connection. Hum can’t tell if that choice was undone.",
  "web.conflicts-copy.conflictsCopy.tooLateToUndo":
    "Too late to undo: the choice was kept.",
  "web.conflicts-copy.conflictsCopy.recordNeedsReview": "{field} needs review",
  "web.conflicts-copy.conflictsCopy.showFieldActivity":
    "{field} needs review, 2 values. Show in Activity",
  "web.conflicts-copy.conflictsCopy.fieldsNeedReview": "{n} fields need review",
  "web.conflicts-copy.conflictsCopy.settleInInbox": "Settle in Conflict Inbox",
  "web.conflicts-copy.conflictsCopy.noun": "location",
  "web.conflicts-copy.conflictsCopy.noun.2": "asset",
  "web.conflicts-copy.conflictsCopy.noun.3": "work order",
  "web.conflicts-copy.conflictsCopy.noun.4": "downtime record",
  "web.conflicts-copy.conflictsCopy.document": "document",
  "web.conflicts-copy.conflictsCopy.noun.5": "record",
  "web.conflicts-copy.conflictsCopy.sentForReview": "Sent for review",
  "web.conflicts-copy.conflictsCopy.sentFooter":
    "Only a reviewer can decide this entry.",
  "web.conflicts-copy.conflictsCopy.sentEmpty":
    "No entries match these filters",
  "web.conflicts-copy.conflictsCopy.reviewQueue": "Review queue",
  "web.conflicts-copy.conflictsCopy.lateEntry": "Late entry",
  "web.conflicts-copy.conflictsCopy.lateEntries": "Late entries",
  "web.conflicts-copy.conflictsCopy.awaitingApproval": "Awaiting approval",
  "web.conflicts-copy.conflictsCopy.whyApprovalIsNeeded":
    "Why approval is needed",
  "web.conflicts-copy.conflictsCopy.approvalNeededExplained":
    "The value of this adjustment meets or exceeds the site’s approval limit.",
  "web.conflicts-copy.conflictsCopy.whyLate": "Why late",
  "web.conflicts-copy.conflictsCopy.record": "Record",
  "web.conflicts-copy.conflictsCopy.filterChip": "All",
  "web.conflicts-copy.conflictsCopy.reviewQueueFilters":
    "Filter the review queue",
  "web.conflicts-copy.conflictsCopy.anyReason": "Any reason",
  "web.conflicts-copy.conflictsCopy.anyRecord": "Any record",
  "web.conflicts-copy.conflictsCopy.assets": "Assets",
  "web.conflicts-copy.conflictsCopy.locations": "Locations",
  "web.conflicts-copy.conflictsCopy.afterRetired": "After it was Retired",
  "web.conflicts-copy.conflictsCopy.afterAccessEnded": "After access ended",
  "web.conflicts-copy.conflictsCopy.afterClosed": "After it was Closed",
  "web.conflicts-copy.conflictsCopy.afterCancelled": "After it was Cancelled",
  "web.conflicts-copy.conflictsCopy.afterSignedOff": "Recorded after sign-off",
  "web.conflicts-copy.conflictsCopy.discardedKept":
    "Change discarded. Hum kept what it has.",
  "web.conflicts-copy.conflictsCopy.countReplayed":
    "Late count applied. Later movements kept.",
  "web.conflicts-copy.conflictsCopy.countTiming":
    "Recount needed: count and movement recorded within five minutes",
  "web.conflicts-copy.conflictsCopy.countDiscrepancy":
    "Count adjustment awaiting approval",
  "web.conflicts-copy.conflictsCopy.afterCompleted":
    "Before they saw it marked Complete",
  "web.conflicts-copy.conflictsCopy.lateTitleCompleted":
    "Made before {name} saw this work order marked Complete",
  "web.conflicts-copy.conflictsCopy.workOrderCompleted":
    "{name} was marked Complete",
  "web.conflicts-copy.conflictsCopy.lateTitleAssetRetired":
    "Arrived after this work order’s asset was Retired",
  "web.conflicts-copy.conflictsCopy.workOrderAssetRetired":
    "{name}’s asset was Retired",
  "web.conflicts-copy.conflictsCopy.workOrders": "Work orders",
  "web.conflicts-copy.conflictsCopy.lateTitleRetired":
    "Arrived after this {noun} was Retired",
  "web.conflicts-copy.conflictsCopy.lateTitleAccess":
    "Arrived after {name}’s access ended",
  "web.conflicts-copy.conflictsCopy.lateTitleLocked":
    "Arrived after this work order was {status}",
  "web.conflicts-copy.conflictsCopy.workOrderWas": "{name} was {status}",
  "web.conflicts-copy.conflictsCopy.lateBody":
    "{name} made this at {made} and it reached Hum at {received}. Nothing changes until someone decides.",
  "web.conflicts-copy.conflictsCopy.lateChoiceBody":
    " Nothing changes until someone decides.",
  "web.conflicts-copy.conflictsCopy.lateChoiceBody.2":
    "{name} picked {value} in the Conflict Inbox at {made}. It reached Hum at {received}.{value2}",
  "web.conflicts-copy.conflictsCopy.newRecord": "New record",
  "web.conflicts-copy.conflictsCopy.wasLabel": "Was",
  "web.conflicts-copy.conflictsCopy.nowLabel": "Now",
  "web.conflicts-copy.conflictsCopy.currentLabel": "Already in Hum",
  "web.conflicts-copy.conflictsCopy.pickedLabel": "{name} picked",
  "web.conflicts-copy.conflictsCopy.sent": "Sent",
  "web.conflicts-copy.conflictsCopy.whyItsLate": "Why it’s late",
  "web.conflicts-copy.conflictsCopy.keepAsNote":
    "Keep as note (fields unchanged)",
  "web.conflicts-copy.conflictsCopy.acceptAndReopen": "Accept & reopen",
  "web.conflicts-copy.conflictsCopy.acceptAndAttach":
    "Accept & attach (status unchanged)",
  "web.conflicts-copy.conflictsCopy.accept": "Accept",
  "web.conflicts-copy.conflictsCopy.reject": "Reject",
  "web.conflicts-copy.conflictsCopy.rejectWithReason": "Reject with reason",
  "web.conflicts-copy.conflictsCopy.reviewQueueIntro":
    "Late entries and counts awaiting approval wait here for a Supervisor, Manager or Admin to review.",
  "web.conflicts-copy.conflictsCopy.lateEntriesExplained":
    "An entry is late when it reaches Hum after its asset was Retired or after its author’s access ended.",
  "web.conflicts-copy.conflictsCopy.fieldEdited": "{field} edited",
  "web.conflicts-copy.conflictsCopy.fieldsEdited": "{countText} fields edited",
  "web.conflicts-copy.conflictsCopy.valuePicked":
    "{field} value picked in a clash",
  "web.conflicts-copy.conflictsCopy.keepNoteTitle": "Keep as a note",
  "web.conflicts-copy.conflictsCopy.stateRemains": "{record} stays Retired.",
  "web.conflicts-copy.conflictsCopy.fieldRemains": "{field} stays {value}.",
  "web.conflicts-copy.conflictsCopy.authorNote": "{name}’s note",
  "web.conflicts-copy.conflictsCopy.authorThen": "Recorded by {name} · {role}",
  "web.conflicts-copy.conflictsCopy.contractorGuest": "Contractor guest",
  "web.conflicts-copy.conflictsCopy.editedOnPhone": "{name} edits on a phone",
  "web.conflicts-copy.conflictsCopy.editedOnWeb": "{name} edits on the web",
  "web.conflicts-copy.conflictsCopy.editedOnDevice": "{name} edits on a device",
  "web.conflicts-copy.conflictsCopy.lateNoSignal": "No signal",
  "web.conflicts-copy.conflictsCopy.byRetirer": "{actor} retires {record}",
  "web.conflicts-copy.conflictsCopy.assetWasRetired": "{record} was Retired",
  "web.conflicts-copy.conflictsCopy.authorAccessEnded": "{name}’s access ended",
  "web.conflicts-copy.conflictsCopy.pickedOnPhone":
    "{name} picks a value on a phone",
  "web.conflicts-copy.conflictsCopy.pickedOnDevice":
    "{name} picks a value on a device",
  "web.conflicts-copy.conflictsCopy.choiceReceived":
    "{name}’s choice reaches Hum",
  "web.conflicts-copy.conflictsCopy.editReceived": "{name}’s edit reaches Hum",
  "web.conflicts-copy.conflictsCopy.editHeld": "Held here. Nothing applied.",
  "web.conflicts-copy.conflictsCopy.noteHelp":
    "{name}’s edit is kept on the asset as a note, with their name and time.",
  "web.conflicts-copy.conflictsCopy.acceptHelp":
    "Hum applies it as {name}’s change, with the usual checks.",
  "web.conflicts-copy.conflictsCopy.acceptChoiceHelp":
    "Hum keeps {value} for {field} and settles the clash as {name}’s choice.",
  "web.conflicts-copy.conflictsCopy.rejectChoiceEffect":
    "An open clash stays in Needs review.",
  "web.conflicts-copy.conflictsCopy.rejectHelp":
    "{name} sees your reason on the {noun} and in the Inbox. The entry stays in the audit trail.",
  "web.conflicts-copy.conflictsCopy.rejectChoiceTitle":
    "Reject {name}’s choice for {record}?",
  "web.conflicts-copy.conflictsCopy.rejectTitle":
    "Reject {name}’s edit to {record}?",
  "web.conflicts-copy.conflictsCopy.rejectReason": "Reason",
  "web.conflicts-copy.conflictsCopy.rejectReasonHint":
    "· required, {name} sees this",
  "web.conflicts-copy.conflictsCopy.rejectEntry": "Reject entry",
  "web.conflicts-copy.conflictsCopy.rejectProblem":
    "Enter a reason to reject this entry.",
  "web.conflicts-copy.conflictsCopy.rejectTooLong":
    "Use 500 characters or fewer.",
  "web.conflicts-copy.conflictsCopy.reviewFooter":
    "Your decision and your name go in the audit trail. {name} sees what you decided.",
  "web.conflicts-copy.conflictsCopy.reviewEmptyTitle":
    "Nothing in the review queue",
  "web.conflicts-copy.conflictsCopy.reviewEmptyBody":
    "When an offline entry reaches Hum late, it waits here for a Supervisor, Manager or Admin.",
  "web.conflicts-copy.conflictsCopy.reviewChanged":
    "The record changed since you looked. Check what it holds now, then decide.",
  "web.conflicts-copy.conflictsCopy.authorNotAllowed":
    "{name}’s roles at this site no longer allow this change. Reject it with a reason instead.",
  "web.conflicts-copy.conflictsCopy.reviewFailed":
    "Hum couldn’t apply that decision.",
  "web.conflicts-copy.conflictsCopy.lateWaiting":
    "A late entry is waiting in the review queue",
  "web.conflicts-copy.conflictsCopy.lateWaitingMany":
    "{n} late entries are waiting in the review queue",
  "web.conflicts-copy.conflictsCopy.openInReviewQueue": "Open in review queue",
  "web.conflicts-copy.conflictsCopy.yourLateRejected":
    "{name} rejected your late entry: {reason}",
  "web.conflicts.ConflictInboxPage.InboxRows.row":
    "{value} vs {value2} · {clock}",
  "web.conflicts.ConflictInboxPage.ClashSheet.serverWas": ", then ",
  "web.conflicts.ConflictInboxPage.ClashSheet": " with {noSignal}",
  "web.conflicts.ConflictInboxPage.ClashSheet.2":
    "{value} changed it {inSentence} at {at}{value2}. {value3} changed it in Hum at {at2}. {nothingChanges}",
  "web.documents-copy.words.documents": "Documents",
  "web.documents-copy.words.findFile": "Find technical files",
  "web.documents-copy.words.noFiles": "No matching files",
  "web.documents-copy.words.earlier": "Earlier version",
  "web.documents-copy.words.technical": "Technical documents",
  "web.documents-copy.words.empty": "No technical documents yet",
  "web.documents-copy.words.add": "Add technical document",
  "web.documents-copy.words.loading": "Loading documents",
  "web.documents-copy.words.refreshFailed":
    "Couldn’t refresh documents. Showing the last list.",
  "web.documents-copy.words.loadFailed": "Couldn’t load documents.",
  "web.documents-copy.words.loadFailedTitle": "Couldn’t load documents",
  "web.documents-copy.words.loadOfflineBody":
    "Connect to Hum to load documents.",
  "web.documents-copy.words.tryAgain": "Try again",
  "web.documents-copy.words.download": "Download",
  "web.documents-copy.words.open": "Open {title}",
  "web.documents-copy.words.openShort": "Open",
  "web.documents-copy.words.downloadTitle": "Download {title}",
  "web.documents-copy.words.needsUpdate": "Needs update",
  "web.documents-copy.words.close": "Close",
  "web.documents-copy.words.moreActions": "More document actions",
  "web.documents-copy.words.versionHistory": "Version history",
  "web.documents-copy.words.newest": "Newest",
  "web.documents-copy.words.archived": "Archived",
  "web.documents-copy.words.archivedNote":
    "This document is archived. It is out of everyday views, and its versions still open from history.",
  "web.documents-copy.words.version": "v{n}",
  "web.documents-copy.words.openVersion": "Open v{n}",
  "web.documents-copy.words.versionBy": "Someone",
  "web.documents-copy.words.uploadNewVersion": "Upload new version",
  "web.documents-copy.words.archive": "Archive document",
  "web.documents-copy.words.archiveTitle": "Archive this document?",
  "web.documents-copy.words.archiveBody":
    "{title} leaves everyday views. Nothing is deleted: every version stays in its history and the audit trail.",
  "web.documents-copy.words.cancel": "Cancel",
  "web.documents-copy.words.archiveFailed":
    "Couldn’t archive the document. Try again.",
  "web.documents-copy.words.fit": "Fit",
  "web.documents-copy.words.zoomIn": "Zoom in",
  "web.documents-copy.words.zoomOut": "Zoom out",
  "web.documents-copy.words.viewerLoading": "Loading file",
  "web.documents-copy.words.viewerFailed": "Couldn’t open this file.",
  "web.documents-copy.words.downloadOnly": "This file type opens outside Hum.",
  "web.documents-copy.words.notesTitle": "1 open note",
  "web.documents-copy.words.notesTitle.2": "{n} open notes",
  "web.documents-copy.words.noteAgainst": "Someone",
  "web.documents-copy.words.noteAgainst.2": "On v{version} · {value}",
  "web.documents-copy.words.notesSettle":
    "Uploading a new version settles these notes.",
  "web.documents-copy.words.markNeedsUpdate": "Mark Needs update",
  "web.documents-copy.words.discardNote":
    "Your note on v{version} hasn’t been sent.",
  "web.documents-copy.words.noteLabel": "What needs to change",
  "web.documents-copy.words.noteHelp":
    "People who can change this document see your note.",
  "web.documents-copy.words.sendNote": "Send note",
  "web.documents-copy.words.noteSent":
    "Note sent. People who can change this document will see it.",
  "web.documents-copy.words.noteFailed": "Couldn’t send the note. Try again.",
  "web.documents-copy.words.chooseFile": "Choose file",
  "web.documents-copy.words.changeFile": "Change file",
  "web.documents-copy.words.titleLabel": "Title",
  "web.documents-copy.words.siteLimit":
    "Files up to {fileSizeText} on this site.",
  "web.documents-copy.words.tooLarge":
    "File is too large. This site accepts files up to {fileSizeText}.",
  "web.documents-copy.words.upload": "Upload",
  "web.documents-copy.words.uploading": "Uploading · {percent}%",
  "web.documents-copy.words.uploadFailed":
    "Upload stopped. Your file and title are kept. Try again to send the rest.",
  "web.documents-copy.words.noConnectionStays":
    "No connection. Your file and title stay here. Upload them when you’re back online.",
  "web.documents-copy.words.noteNoConnectionStays":
    "No connection. Your note stays here. Send it when you’re back online.",
  "web.documents-copy.words.added": "{title} added",
  "web.documents-copy.words.newVersionAdded":
    "v{n} uploaded. It is now the newest.",
  "web.documents-copy.words.archivedToast": "{title} archived",
  "web.documents-copy.words.sources.asset": "On this asset",
  "web.documents-copy.words.sources.parent": "Parent assets",
  "web.documents-copy.words.sources.asset_type": "Asset type",
  "web.documents-copy.words.sources.location": "Location",
  "web.documents-copy.words.problems.required": "Enter a title.",
  "web.documents-copy.words.problems.required.2": "Enter a note.",
  "web.documents-copy.words.problems.too_long":
    "Use {MAX_DOCUMENT_TITLE} characters or fewer.",
  "web.documents-copy.words.problems.too_long.2":
    "Use {MAX_DOCUMENT_NOTE} characters or fewer.",
  "web.flags-copy.flagsCopy.flagEquipment": "Flag equipment",
  "web.flags-copy.flagsCopy.flagHere": "Flag equipment here",
  "web.flags-copy.flagsCopy.flagNotInHum": "Flag equipment that isn’t in Hum",
  "web.flags-copy.flagsCopy.flagQuery": "Flag “{query}”",
  "web.flags-copy.flagsCopy.noHitsOffer":
    "Can you see it, but it isn’t in Hum? Flag it. Someone who adds assets will add it or dismiss it with a reason. You’ll see which in Your flags.",
  "web.flags-copy.flagsCopy.noHitsOfferHandler":
    "Can you see it, but you can’t add it now? Flag it, and it waits in Flags to handle until you or someone else adds it.",
  "web.flags-copy.flagsCopy.toHandle": "Flags to handle",
  "web.flags-copy.flagsCopy.yours": "Your flags",
  "web.flags-copy.flagsCopy.status.waiting": "Waiting",
  "web.flags-copy.flagsCopy.status.added": "Added",
  "web.flags-copy.flagsCopy.status.dismissed": "Dismissed",
  "web.flags-copy.flagsCopy.statusChip": "Status: Waiting",
  "web.flags-copy.flagsCopy.statusChip.2": "Status: All",
  "web.flags-copy.flagsCopy.locationChip": "All",
  "web.flags-copy.flagsCopy.locationChip.2": "Location: {value}",
  "web.flags-copy.flagsCopy.showHandled": "Show added and dismissed flags",
  "web.flags-copy.flagsCopy.waitingGroup": "Waiting {n}",
  "web.flags-copy.flagsCopy.handledGroup": "Added and dismissed {n}",
  "web.flags-copy.flagsCopy.columns.name": "Name, in their words",
  "web.flags-copy.flagsCopy.columns.location": "Location",
  "web.flags-copy.flagsCopy.columns.by": "Flagged by",
  "web.flags-copy.flagsCopy.columns.when": "Flagged",
  "web.flags-copy.flagsCopy.columns.photo": "Photo",
  "web.flags-copy.flagsCopy.columns.status": "Status",
  "web.flags-copy.flagsCopy.emptyTitle": "No flags waiting",
  "web.flags-copy.flagsCopy.emptyBody":
    "When someone finds equipment with no record in Hum, their flag shows up here so you can add it as an asset or dismiss it.",
  "web.flags-copy.flagsCopy.emptyYours": "You haven’t flagged anything yet.",
  "web.flags-copy.flagsCopy.emptyYoursBody":
    "Flag something that isn’t in Hum yet, and you’ll see here whether it’s added or dismissed.",
  "web.flags-copy.flagsCopy.loadFailedTitle": "Couldn’t load flags",
  "web.flags-copy.flagsCopy.loadOfflineBody": "Connect to Hum to load flags.",
  "web.flags-copy.flagsCopy.tryAgain": "Try again",
  "web.flags-copy.flagsCopy.formTitle": "Flag equipment",
  "web.flags-copy.flagsCopy.editTitle": "Edit flag",
  "web.flags-copy.flagsCopy.formIntro":
    "For equipment with no record in Hum. Someone who adds assets at {site} will add it or dismiss it with a reason. You’ll see which in Your flags.",
  "web.flags-copy.flagsCopy.editIntro":
    "You can change your flag while it’s waiting. Whoever handles it sees the latest version.",
  "web.flags-copy.flagsCopy.name": "Name",
  "web.flags-copy.flagsCopy.nameHelp":
    "In your own words: what it is, or what’s written on it.",
  "web.flags-copy.flagsCopy.nameBlank":
    "Write what it is, in your own words, so someone can find it.",
  "web.flags-copy.flagsCopy.nameLong": "Use 200 characters or fewer.",
  "web.flags-copy.flagsCopy.location": "Location",
  "web.flags-copy.flagsCopy.near": "Found on or near (optional)",
  "web.flags-copy.flagsCopy.nearAsset": "Found on or near",
  "web.flags-copy.flagsCopy.nearNone": "None",
  "web.flags-copy.flagsCopy.photo": "Photo (optional)",
  "web.flags-copy.flagsCopy.takePhoto": "Take a photo",
  "web.flags-copy.flagsCopy.retake": "Retake",
  "web.flags-copy.flagsCopy.removePhoto": "Remove",
  "web.flags-copy.flagsCopy.photoBad":
    "That photo couldn’t be used. Try a JPEG or PNG under 1 MB once shrunk.",
  "web.flags-copy.flagsCopy.note": "Note (optional)",
  "web.flags-copy.flagsCopy.noteLong": "Use 2,000 characters or fewer.",
  "web.flags-copy.flagsCopy.submit": "Flag equipment",
  "web.flags-copy.flagsCopy.saveChanges": "Save changes",
  "web.flags-copy.flagsCopy.saving": "Saving…",
  "web.flags-copy.flagsCopy.cancel": "Cancel",
  "web.flags-copy.flagsCopy.raised": "Flag sent",
  "web.flags-copy.flagsCopy.edited": "Flag changed",
  "web.flags-copy.flagsCopy.youFlagged": "You flagged this on {date}.",
  "web.flags-copy.flagsCopy.you": "You",
  "web.flags-copy.flagsCopy.noteDetail": "Note",
  "web.flags-copy.flagsCopy.whatYouSent": "What you sent",
  "web.flags-copy.flagsCopy.whyDismissed": "Why it was dismissed",
  "web.flags-copy.flagsCopy.withdrawnBy": "Withdrawn by {name}",
  "web.flags-copy.flagsCopy.addedAs": "Added as {join}",
  "web.flags-copy.flagsCopy.kept":
    "The flag stays in Hum with this reason. Nothing was deleted.",
  "web.flags-copy.flagsCopy.editFlag": "Edit flag",
  "web.flags-copy.flagsCopy.withdrawFlag": "Withdraw flag",
  "web.flags-copy.flagsCopy.changeHint":
    "You can change or withdraw it while it’s waiting. A withdrawn flag stays in Hum as dismissed.",
  "web.flags-copy.flagsCopy.withdrawTitle": "Withdraw this flag?",
  "web.flags-copy.flagsCopy.withdrawBody":
    "It shows as dismissed, withdrawn by you. Nothing is deleted, and nobody needs to handle it.",
  "web.flags-copy.flagsCopy.withdraw": "Withdraw",
  "web.flags-copy.flagsCopy.withdrawn": "Flag withdrawn",
  "web.flags-copy.flagsCopy.addFromFlag": "Add asset from this flag",
  "web.flags-copy.flagsCopy.attach": "Attach to an asset already added",
  "web.flags-copy.flagsCopy.dismissWithReason": "Dismiss with a reason",
  "web.flags-copy.flagsCopy.addTitle": "Add asset from this flag",
  "web.flags-copy.flagsCopy.wherePut": "Where {name} said it is.",
  "web.flags-copy.flagsCopy.parent": "Parent asset",
  "web.flags-copy.flagsCopy.parentNone": "No parent",
  "web.flags-copy.flagsCopy.parentFromFlag":
    "Found on or near it, from the flag.",
  "web.flags-copy.flagsCopy.keepPhoto": "Keep the flag’s photo on the asset",
  "web.flags-copy.flagsCopy.addNote":
    "You can fill in the type’s fields and score criticality on the asset page once it’s added.",
  "web.flags-copy.flagsCopy.addFooter":
    "{name} will see the flag as added, with a link to this asset.",
  "web.flags-copy.flagsCopy.addAsset": "Add asset",
  "web.flags-copy.flagsCopy.added": "Asset added from the flag",
  "web.flags-copy.flagsCopy.dismissTitle": "Dismiss this flag?",
  "web.flags-copy.flagsCopy.dismissBody":
    "{name} sees your reason on the flag. The flag is kept with your reason; nothing is deleted.",
  "web.flags-copy.flagsCopy.reason": "Reason",
  "web.flags-copy.flagsCopy.reasonPlaceholder":
    "For example: already in Hum as AST-0388, or not plant equipment.",
  "web.flags-copy.flagsCopy.reasonBlank":
    "Write a reason. {name} sees it on the flag.",
  "web.flags-copy.flagsCopy.reasonLong": "Use 500 characters or fewer.",
  "web.flags-copy.flagsCopy.dismissFlag": "Dismiss flag",
  "web.flags-copy.flagsCopy.dismissed": "Flag dismissed",
  "web.flags-copy.flagsCopy.attachTitle": "Attach to an asset already added",
  "web.flags-copy.flagsCopy.attachSearch":
    "Find any asset at {site} by name or code",
  "web.flags-copy.flagsCopy.attachHere":
    "In {location}, where {name} flagged it {n}",
  "web.flags-copy.flagsCopy.attachElsewhere": "Elsewhere at {site} {n}",
  "web.flags-copy.flagsCopy.attachedAssetOrigin":
    "Added {date} from {name}’s flag",
  "web.flags-copy.flagsCopy.attachNote":
    "Nothing is merged by itself. Both flags stay on the asset’s activity.",
  "web.flags-copy.flagsCopy.attachTo": "this asset",
  "web.flags-copy.flagsCopy.attachTo.2": "Attach to {value}",
  "web.flags-copy.flagsCopy.attachNone": "No assets match.",
  "web.flags-copy.flagsCopy.attached": "Flag attached",
  "web.flags-copy.flagsCopy.needsReview": "1 needs review",
  "web.flags-copy.flagsCopy.refusedTitle":
    "Your change to this flag wasn’t applied",
  "web.flags-copy.flagsCopy.refusedBody":
    "{name} {what} it at {when}, before your change reached Hum. The first action stands.",
  "web.flags-copy.flagsCopy.refusedWhat.added": "added",
  "web.flags-copy.flagsCopy.refusedWhat.dismissed": "dismissed",
  "web.flags-copy.flagsCopy.refusedAsset": "You added {asset}.",
  "web.flags-copy.flagsCopy.refusedAssetStays":
    "The asset stays in Hum. You can attach the flag to it, or leave the flag dismissed.",
  "web.flags-copy.flagsCopy.attachThis": "it",
  "web.flags-copy.flagsCopy.attachThis.2": "Attach this flag to {value}",
  "web.flags-copy.flagsCopy.leaveIt": "Leave it",
  "web.flags-copy.flagsCopy.assetFlags": "From flags",
  "web.flags-copy.flagsCopy.assetFlagLine": "Added from {name}’s flag",
  "web.flags-copy.flagsCopy.assetFlagLine.2": "{name}’s flag attached",
  "web.flags-copy.flagsCopy.photoAlt": "Photo flagged as {name}",
  "web.flags-copy.flagsCopy.keptPhotoAlt":
    "Photo kept on this asset from a flag",
  "web.flags-copy.flagsCopy.noConnection":
    "No connection. Try again when you’re back online.",
  "web.flags-copy.flagErrorText": "They",
  "web.flags-copy.flagErrorText.2":
    "Someone acted on this flag first. The first action stands.",
  "web.flags-copy.flagErrorText.3":
    "That location is no longer in Hum. Pick another.",
  "web.flags-copy.flagErrorText.4":
    "That asset is no longer in Hum. Pick another.",
  "web.flags-copy.flagErrorText.5": "That didn’t work. Try again.",
  "web.flags.FlagsUI.AddDialog.body.label.make": "Make",
  "web.flags.FlagsUI.AddDialog.body.label.model": "Model",
  "web.flags.FlagsUI.AddDialog.body.label.serial_number": "Serial number",
  "web.flags.FlagsUI.AddDialog.body.label.installed_on": "Installed",
  "web.flags.FlagsUI.AddDialog.body.options.label": "Yes",
  "web.flags.FlagsUI.AddDialog.body.options.label.2": "No",
  "web.health.fetchHealth.error": "Server answered HTTP {status}",
  "web.health.summarizeHealth.server": "Checking...",
  "web.health.summarizeHealth.database": "Checking...",
  "web.health.summarizeHealth.message": "Checking the Hum server.",
  "web.health.summarizeHealth.server.2": "Unreachable",
  "web.health.summarizeHealth.database.2": "Unknown",
  "web.health.summarizeHealth.message.2":
    "Hum can’t reach its server ({error}). Is pnpm dev running?",
  "web.health.summarizeHealth.server.3": "Reachable",
  "web.health.summarizeHealth.database.3": "Reachable ({shortVersion})",
  "web.health.summarizeHealth.message.3": "Server and database are both up.",
  "web.health.summarizeHealth.database.4": "Unreachable",
  "web.health.summarizeHealth.message.4":
    "The server is up but can’t reach the database{value}.",
  "web.health.shortVersion": "version unknown",
  "web.hold-reasons-copy.holdReasonsCopy.title": "Hold reasons",
  "web.hold-reasons-copy.holdReasonsCopy.navLabel": "Hold reasons",
  "web.hold-reasons-copy.holdReasonsCopy.navHelper":
    "Reasons offered when putting work on hold",
  "web.hold-reasons-copy.holdReasonsCopy.scope":
    "Applies to new holds at {siteName}. Existing holds keep the reason recorded at the time.",
  "web.hold-reasons-copy.holdReasonsCopy.addLabel": "New hold reason",
  "web.hold-reasons-copy.holdReasonsCopy.addPlaceholder":
    "e.g. Waiting for crane",
  "web.hold-reasons-copy.holdReasonsCopy.addButton": "Add reason",
  "web.hold-reasons-copy.holdReasonsCopy.iconLegend": "Icon",
  "web.hold-reasons-copy.holdReasonsCopy.iconLabels.hold": "Hold",
  "web.hold-reasons-copy.holdReasonsCopy.iconLabels.part": "Parts",
  "web.hold-reasons-copy.holdReasonsCopy.iconLabels.machine-access":
    "Machine access",
  "web.hold-reasons-copy.holdReasonsCopy.iconLabels.vendor": "Vendor",
  "web.hold-reasons-copy.holdReasonsCopy.iconLabels.approval": "Approval",
  "web.hold-reasons-copy.holdReasonsCopy.iconLabels.information": "Information",
  "web.hold-reasons-copy.holdReasonsCopy.activeHeading":
    "Offered on work orders",
  "web.hold-reasons-copy.holdReasonsCopy.retiredHeading": "Retired reasons",
  "web.hold-reasons-copy.holdReasonsCopy.retiredNote":
    "Retired reasons are not offered for new holds, but stay in history on past work orders.",
  "web.hold-reasons-copy.holdReasonsCopy.usedCount": "Not used yet",
  "web.hold-reasons-copy.holdReasonsCopy.usedCount.2": "Used once",
  "web.hold-reasons-copy.holdReasonsCopy.usedCount.3": "Used {n} times",
  "web.hold-reasons-copy.holdReasonsCopy.rename": "Rename",
  "web.hold-reasons-copy.holdReasonsCopy.renameLabel": "Rename {name}",
  "web.hold-reasons-copy.holdReasonsCopy.saveName": "Save",
  "web.hold-reasons-copy.holdReasonsCopy.cancelName": "Cancel",
  "web.hold-reasons-copy.holdReasonsCopy.finishName":
    "Save or cancel the new name first.",
  "web.hold-reasons-copy.holdReasonsCopy.retire": "Retire",
  "web.hold-reasons-copy.holdReasonsCopy.restore": "Restore",
  "web.hold-reasons-copy.holdReasonsCopy.moveUp": "Move {name} up",
  "web.hold-reasons-copy.holdReasonsCopy.moveDown": "Move {name} down",
  "web.hold-reasons-copy.holdReasonsCopy.save": "Save changes",
  "web.hold-reasons-copy.holdReasonsCopy.saving": "Saving…",
  "web.hold-reasons-copy.holdReasonsCopy.discard": "Discard",
  "web.hold-reasons-copy.holdReasonsCopy.savedToast":
    "Hold reasons saved for {siteName}.",
  "web.hold-reasons-copy.holdReasonsCopy.loadFailedTitle":
    "Couldn’t load hold reasons",
  "web.hold-reasons-copy.holdReasonsCopy.loadingLabel": "Loading hold reasons",
  "web.hold-reasons-copy.holdReasonsCopy.loadOfflineBody":
    "Connect to Hum to load hold reasons.",
  "web.hold-reasons-copy.holdReasonsCopy.offlineNote":
    "No connection. Changing hold reasons needs a connection; the web keeps nothing on this computer.",
  "web.hold-reasons-copy.holdReasonsCopy.staleError":
    "Someone else updated hold reasons while you were editing. Reload to see their changes.",
  "web.hold-reasons-copy.holdReasonsCopy.reload": "Reload list",
  "web.hold-reasons-copy.holdReasonsCopy.blankError":
    "Enter a name for every hold reason.",
  "web.hold-reasons-copy.holdReasonsCopy.tooLongError":
    "Use 120 characters or fewer for each reason.",
  "web.hold-reasons-copy.holdReasonsCopy.duplicateError":
    "Two active hold reasons can’t have the same name.",
  "web.hold-reasons-copy.holdReasonsCopy.noneLiveError":
    "Keep at least one active hold reason.",
  "web.hold-reasons-copy.holdReasonsCopy.genericError":
    "Couldn’t save hold reasons. Try again.",
  "web.hold-reasons-copy.holdReasonsCopy.unsavedTitle": "Discard your changes?",
  "web.hold-reasons-copy.holdReasonsCopy.unsavedBody":
    "Your edits to hold reasons haven’t been saved yet.",
  "web.hold-reasons-copy.holdReasonsCopy.keepEditing": "Keep editing",
  "web.hold-reasons-copy.holdReasonsCopy.discardAndLeave": "Discard",
  "web.hold-reasons.HoldReasonsPage.HoldReasonsPage.title": "No connection",
  "web.labels-copy.labelsCopy.printOne": "Print QR label",
  "web.labels-copy.labelsCopy.printMany": "Print QR labels",
  "web.labels-copy.labelsCopy.title": "Print QR labels",
  "web.labels-copy.labelsCopy.breadcrumb": "Assets",
  "web.labels-copy.labelsCopy.pureBw": "Pure B&W preview",
  "web.labels-copy.labelsCopy.pageOf": "Page {n} of {n2}",
  "web.labels-copy.labelsCopy.prevPage": "Previous page",
  "web.labels-copy.labelsCopy.nextPage": "Next page",
  "web.labels-copy.labelsCopy.openBatch": "Open batch print",
  "web.labels-copy.labelsCopy.chooseLabels": "Choose labels · {n}",
  "web.labels-copy.labelsCopy.pickerTitle": "Choose labels",
  "web.labels-copy.labelsCopy.labelCount": "label",
  "web.labels-copy.labelsCopy.labelCount.2": "labels",
  "web.labels-copy.labelsCopy.pickedKinds": "location",
  "web.labels-copy.labelsCopy.pickedKinds.2": "locations",
  "web.labels-copy.labelsCopy.pickedKinds.3": "asset",
  "web.labels-copy.labelsCopy.pickedKinds.4": "assets",
  "web.labels-copy.labelsCopy.clearShort": "Clear",
  "web.labels-copy.labelsCopy.copiesLabel": "Copies",
  "web.labels-copy.labelsCopy.singleNote": "the code",
  "web.labels-copy.labelsCopy.singleNote.2":
    "Carries a permanent link so editing {value} or its name never breaks this label. Need many labels?",
  "web.labels-copy.labelsCopy.pickLocation": "Select {name} ({n})",
  "web.labels-copy.labelsCopy.close": "Close",
  "web.labels-copy.labelsCopy.qrCard": "QR label",
  "web.labels-copy.labelsCopy.permanentLink":
    "Permanent link. Editing the code or name never breaks printed labels.",
  "web.labels-copy.labelsCopy.publicRequests": "Public requests",
  "web.labels-copy.labelsCopy.openRequestLinks": "Open",
  "web.labels-copy.labelsCopy.openRequestLinksLabel":
    "Open Settings › Request links",
  "web.labels-copy.labelsCopy.requestsLine": "Checking this code…",
  "web.labels-copy.labelsCopy.requestsLine.2":
    "Couldn’t check this code · See Settings › Request links",
  "web.labels-copy.labelsCopy.requestsLine.3":
    "Paused for this code · Resume in Settings › Request links",
  "web.labels-copy.labelsCopy.requestsLine.4":
    "Sign-in required at this site · Change in Settings › Request links",
  "web.labels-copy.labelsCopy.requestsLine.5":
    "On for this code · Pause in Settings › Request links",
  "web.labels-copy.labelsCopy.filters.all": "All",
  "web.labels-copy.labelsCopy.filters.assets": "Assets",
  "web.labels-copy.labelsCopy.filters.locations": "Locations",
  "web.labels-copy.labelsCopy.find": "Find location, asset or code",
  "web.labels-copy.labelsCopy.includeChildren":
    "Include child assets & locations",
  "web.labels-copy.labelsCopy.choose": "Choose {name}",
  "web.labels-copy.labelsCopy.copiesOf": "Copies of {name}",
  "web.labels-copy.labelsCopy.fewer": "One fewer copy",
  "web.labels-copy.labelsCopy.more": "One more copy",
  "web.labels-copy.labelsCopy.selected.kinds": "location",
  "web.labels-copy.labelsCopy.selected.kinds.2": "locations",
  "web.labels-copy.labelsCopy.selected.kinds.3": "asset",
  "web.labels-copy.labelsCopy.selected.kinds.4": "assets",
  "web.labels-copy.labelsCopy.selected.selected": "{n} selected",
  "web.labels-copy.labelsCopy.clear": "Clear selection",
  "web.labels-copy.labelsCopy.noLabels": "No labels selected",
  "web.labels-copy.labelsCopy.noResults": "No results for “{query}”",
  "web.labels-copy.labelsCopy.resetSearch": "Reset search",
  "web.labels-copy.labelsCopy.searchScope":
    "Search finds names and codes at this site.",
  "web.labels-copy.labelsCopy.size": "Size",
  "web.labels-copy.labelsCopy.labelSize": "Label size",
  "web.labels-copy.labelsCopy.sizes.small.name": "Small sticker",
  "web.labels-copy.labelsCopy.sizes.small.use":
    "Thermal: PDF at exact label size",
  "web.labels-copy.labelsCopy.sizes.standard.name": "Standard label",
  "web.labels-copy.labelsCopy.sizes.standard.use":
    "Default plant tag for machines",
  "web.labels-copy.labelsCopy.sizes.sheet.name": "Office printer sheet",
  "web.labels-copy.labelsCopy.sizes.sheet.use":
    "Laser printer, Letter or A4 stock",
  "web.labels-copy.labelsCopy.rollMeasure.small.metric": "25 × 50 mm",
  "web.labels-copy.labelsCopy.rollMeasure.small.both": "25 × 50 mm · 1 × 2 in",
  "web.labels-copy.labelsCopy.rollMeasure.standard.metric": "50 × 75 mm",
  "web.labels-copy.labelsCopy.rollMeasure.standard.both":
    "50 × 75 mm · 2 × 3 in",
  "web.labels-copy.labelsCopy.sheetMeasure.avery_5163":
    "Avery 5163 · 4 × 2 in · 10 / page",
  "web.labels-copy.labelsCopy.sheetMeasure.avery_l7173":
    "Avery L7173 · 99.1 × 57 mm · 10 / page",
  "web.labels-copy.labelsCopy.sheetRow": "Avery L7173",
  "web.labels-copy.labelsCopy.sheetRow.2": "Avery 5163",
  "web.labels-copy.labelsCopy.sheetRow.3": "label",
  "web.labels-copy.labelsCopy.sheetRow.4": "labels",
  "web.labels-copy.labelsCopy.bedHeading.small":
    "Small sticker · 25 × 50 mm · 1 × 2 in · 1 per page",
  "web.labels-copy.labelsCopy.bedHeading.standard":
    "Standard label · 50 × 75 mm · 2 × 3 in · 1 per page",
  "web.labels-copy.labelsCopy.bedHeading.avery_5163":
    "Avery 5163 · US Letter · 4 × 2 in · 10 per sheet",
  "web.labels-copy.labelsCopy.bedHeading.avery_l7173":
    "Avery L7173 · A4 · 99.1 × 57 mm · 10 per sheet",
  "web.labels-copy.labelsCopy.paperGuides": "Paper & guides",
  "web.labels-copy.labelsCopy.stockLabel": "Paper stock",
  "web.labels-copy.labelsCopy.stocks.avery_5163": "5163 · Letter",
  "web.labels-copy.labelsCopy.stocks.avery_l7173": "L7173 · A4",
  "web.labels-copy.labelsCopy.stockNote": "metric",
  "web.labels-copy.labelsCopy.stockNote.2": "US",
  "web.labels-copy.labelsCopy.stockNote.3":
    "Picked because your organisation uses {value} units. Avery 5163 on Letter, Avery L7173 on A4; both 10 labels a page.",
  "web.labels-copy.labelsCopy.cutGuides": "Print cut guides (plain paper)",
  "web.labels-copy.labelsCopy.printedOnEvery": "Printed on every label",
  "web.labels-copy.labelsCopy.printedOnEveryBody":
    "QR code (permanent link), code, and name in pure black and white. Editing a code or name later never breaks printed labels.",
  "web.labels-copy.labelsCopy.batchTotal": "Batch total",
  "web.labels-copy.labelsCopy.total": "label",
  "web.labels-copy.labelsCopy.total.2": "labels",
  "web.labels-copy.labelsCopy.total.3": "page",
  "web.labels-copy.labelsCopy.total.4": "pages",
  "web.labels-copy.labelsCopy.print": "Print 1 label",
  "web.labels-copy.labelsCopy.print.2": "Print {n} labels",
  "web.labels-copy.labelsCopy.download": "Download PDF",
  "web.labels-copy.labelsCopy.preparing": "Preparing PDF…",
  "web.labels-copy.labelsCopy.tooMany":
    "That’s more than one PDF can hold. Print fewer labels at a time.",
  "web.labels-copy.labelsCopy.preview": "Label preview",
  "web.labels-copy.labelsCopy.problems.no_connection": "label stays",
  "web.labels-copy.labelsCopy.problems.no_connection.2": "labels stay",
  "web.labels-copy.labelsCopy.problems.no_connection.3":
    "No connection. Making the print PDF needs a connection. Your {plural} chosen here. Check Wi‑Fi or the network, then try again.",
  "web.labels-copy.labelsCopy.problems.failed":
    "Couldn’t prepare the print sheet",
  "web.labels-copy.labelsCopy.problems.role_refused":
    "Your roles at this site no longer let you print QR labels.",
  "web.labels-copy.labelsCopy.problems.missing":
    "Some of these records were removed or moved to another site. Choose again.",
  "web.labels-copy.labelsCopy.problems.signed_out":
    "You’re signed out. Sign in again to print.",
  "web.labels-copy.labelsCopy.tryAgain": "Try again",
  "web.labels-copy.labelsCopy.printed": "label",
  "web.labels-copy.labelsCopy.printed.2": "labels",
  "web.labels-copy.labelsCopy.printed.3": "Print PDF for {plural} is open.",
  "web.labels-copy.labelsCopy.downloaded": "label",
  "web.labels-copy.labelsCopy.downloaded.2": "labels",
  "web.labels-copy.labelsCopy.downloaded.3": "PDF for {plural} downloaded.",
  "web.labels-copy.labelsCopy.editCode": "Edit code",
  "web.labels-copy.labelsCopy.codeLabel": "Code",
  "web.labels-copy.labelsCopy.codeHelp":
    "Letters, numbers and hyphens. Unique at this site.",
  "web.labels-copy.labelsCopy.save": "Save",
  "web.labels-copy.labelsCopy.cancel": "Cancel",
  "web.labels-copy.labelsCopy.codeSaved": "Code changed to {code}.",
  "web.labels-copy.labelsCopy.codeOffline":
    "Editing a code needs a connection.",
  "web.labels-copy.labelsCopy.scan.opened": "Opened from QR scan · {code}",
  "web.labels-copy.labelsCopy.scan.otherSite": "This label is at {site}",
  "web.labels-copy.labelsCopy.scan.switchOpen": "Switch to {site} & open",
  "web.labels-copy.labelsCopy.scan.noAccess":
    "You don’t have access to this site",
  "web.labels-copy.labelsCopy.scan.noAccessBody":
    "This label belongs to a site you’re not part of. Ask an Admin if you need it.",
  "web.labels-copy.labelsCopy.scan.unknown": "Hum doesn’t know this label yet",
  "web.labels-copy.labelsCopy.scan.unknownBody":
    "If it was printed recently on a device with no signal, it opens once that device syncs.",
  "web.labels-copy.labelsCopy.scan.offline":
    "No connection. Opening a label needs a connection on the web.",
  "web.labels-copy.labelsCopy.scan.checking": "Opening label…",
  "web.labels.LabelChoice.SelectAllLabels.aria-label":
    "Select all labels in contents",
  "web.locations-copy.locations": "location",
  "web.locations-copy.locations.2": "locations",
  "web.locations-copy.checkNetwork":
    "Check Wi-Fi or the network, then try again.",
  "web.locations-copy.locationsCopy.tree": "Tree",
  "web.locations-copy.locationsCopy.openTree": "Open the location tree",
  "web.locations-copy.locationsCopy.closeTree": "Close the location tree",
  "web.locations-copy.locationsCopy.treeLabel": "Locations at {site}",
  "web.locations-copy.locationsCopy.findLabel": "Find a location",
  "web.locations-copy.locationsCopy.findPlaceholder": "Find location or code",
  "web.locations-copy.locationsCopy.searching": "Searching all of {site}",
  "web.locations-copy.locationsCopy.noResults": "No results for “{query}”",
  "web.locations-copy.locationsCopy.noResultsHint":
    "Search finds location names and codes, like LOC-0213.",
  "web.locations-copy.locationsCopy.resetSearch": "Reset search",
  "web.locations-copy.locationsCopy.moreMatches":
    "Showing {shown} of {all} matches. Keep typing to narrow it.",
  "web.locations-copy.locationsCopy.expand": "Open {name}",
  "web.locations-copy.locationsCopy.collapse": "Close {name}",
  "web.locations-copy.locationsCopy.breadcrumb": "Breadcrumb",
  "web.locations-copy.locationsCopy.location": "Location",
  "web.locations-copy.locationsCopy.site": "Site",
  "web.locations-copy.locationsCopy.inside": "{locations} directly inside",
  "web.locations-copy.locationsCopy.inside.2":
    "{locations} directly inside · {number} in all",
  "web.locations-copy.locationsCopy.columns.code": "Code",
  "web.locations-copy.locationsCopy.columns.name": "Name",
  "web.locations-copy.locationsCopy.columns.inside": "Inside",
  "web.locations-copy.locationsCopy.rowActions": "Actions for {name}",
  "web.locations-copy.locationsCopy.nothingInside":
    "No locations inside {name} yet.",
  "web.locations-copy.locationsCopy.emptyTitle": "No locations yet",
  "web.locations-copy.locationsCopy.emptyBody":
    "Add the places in this site first, like areas and lines. Locations nest to any depth.",
  "web.locations-copy.locationsCopy.emptyBodyReadOnly":
    "No locations have been added to {site} yet.",
  "web.locations-copy.locationsCopy.addLocation": "Add location",
  "web.locations-copy.locationsCopy.addInside": "Add location inside {name}",
  "web.locations-copy.locationsCopy.rename": "Rename",
  "web.locations-copy.locationsCopy.move": "Move to another location…",
  "web.locations-copy.locationsCopy.newLocationName": "New location name",
  "web.locations-copy.locationsCopy.addHelp":
    "New location inside {name}. Hum assigns a code when you add the location.",
  "web.locations-copy.locationsCopy.keysHelpAdd":
    "Enter to add, Esc to cancel.",
  "web.locations-copy.locationsCopy.adding": "Adding…",
  "web.locations-copy.locationsCopy.locationName": "Name of {code}",
  "web.locations-copy.locationsCopy.renameHelp": "Code {code} stays the same.",
  "web.locations-copy.locationsCopy.keysHelpRename":
    "Enter to save, Esc to cancel.",
  "web.locations-copy.locationsCopy.saveName": "Save name",
  "web.locations-copy.locationsCopy.saving": "Saving…",
  "web.locations-copy.locationsCopy.cancel": "Cancel",
  "web.locations-copy.locationsCopy.moveTitle": "Move {name}",
  "web.locations-copy.locationsCopy.moveIntro": "Choose where {name} goes.",
  "web.locations-copy.locationsCopy.moveIntro.2":
    "Choose where {name} goes. Its {locations} move with it.",
  "web.locations-copy.locationsCopy.findMoveTarget": "Find a location",
  "web.locations-copy.locationsCopy.moveTargets": "Places to move to",
  "web.locations-copy.locationsCopy.nowHere": "Now here",
  "web.locations-copy.locationsCopy.cannotMoveIntoItself":
    "Can’t move into itself",
  "web.locations-copy.locationsCopy.insideItself": "Inside {name}",
  "web.locations-copy.locationsCopy.afterMove": "After the move",
  "web.locations-copy.locationsCopy.historyStays": "History stays with {name}.",
  "web.locations-copy.locationsCopy.moveHere": "Move here",
  "web.locations-copy.locationsCopy.moveTo": "Move to {name}",
  "web.locations-copy.locationsCopy.moving": "Moving…",
  "web.locations-copy.locationsCopy.noMoveMatches":
    "No locations match “{query}”",
  "web.locations-copy.locationsCopy.details": "Details",
  "web.locations-copy.locationsCopy.detailsLabel": "Location details",
  "web.locations-copy.locationsCopy.rows.code": "Code",
  "web.locations-copy.locationsCopy.rows.inside": "Inside",
  "web.locations-copy.locationsCopy.rows.directlyInside":
    "Locations directly inside",
  "web.locations-copy.locationsCopy.rows.inAll": "Locations in all",
  "web.locations-copy.locationsCopy.fullPathHeading": "Full path",
  "web.locations-copy.locationsCopy.loading": "Loading locations",
  "web.locations.restricted": "Limited site access",
  "web.locations.requesterHint":
    "Scan a machine’s code to report a problem at {site}. Keep the link to follow your request.",
  "web.locations-copy.locationsCopy.loadFailedTitleV2":
    "Couldn’t load locations",
  "web.locations-copy.locationsCopy.loadNoConnection":
    "Locations need a connection to load. {checkNetwork}",
  "web.locations-copy.locationsCopy.offlineBody":
    "Adding, renaming and moving need a connection. Nothing is saved on this computer. {checkNetwork}",
  "web.locations-copy.locationsCopy.noConnection": "No connection.",
  "web.locations-copy.locationsCopy.addOffline":
    "Adding a location needs a connection. What you typed stays here. {checkNetwork}",
  "web.locations-copy.locationsCopy.renameOffline":
    "Renaming needs a connection. What you typed stays here. {checkNetwork}",
  "web.locations-copy.locationsCopy.moveOffline":
    "Moving needs a connection. {checkNetwork}",
  "web.locations-copy.locationsCopy.refusedBody":
    "add, rename or move locations",
  "web.locations-copy.locationsCopy.cycle":
    "{name} can’t move there: that place is inside {name2} now. Nothing was changed.",
  "web.locations-copy.locationsCopy.parentGone":
    "That place was changed by someone else. Nothing was changed. The tree now shows the latest.",
  "web.locations-copy.locationsCopy.locationGone":
    "That location was changed by someone else. Nothing was changed. The tree now shows the latest.",
  "web.locations.AssetDialogs.MoveAssetDialog.intro": "the new location",
  "web.locations.AssetPicture.AssetPicture.label": "Main photo of {name}",
  "web.locations.LocationTree.LocationTree.aria-keyshortcuts": "Space",
  "web.main.Preview.sites.organisation": "Northfield Foods",
  "web.media-copy.mediaCopy.headingCount": "Photos and recordings · {n}",
  "web.media-copy.mediaCopy.photo": "Photo {n}",
  "web.media-copy.mediaCopy.openPhoto": "Open photo {n} full size",
  "web.media-copy.mediaCopy.recording": "Recording",
  "web.media-copy.mediaCopy.verifiedAt": "Uploaded and verified {time}",
  "web.media-copy.mediaCopy.uploading": "Uploading",
  "web.media-copy.mediaCopy.cleared":
    "Removed after the time this site keeps recordings.",
  "web.media-copy.mediaCopy.deletedByAdmin": "Deleted by an admin.",
  "web.media-copy.mediaCopy.playOnly":
    "Only the speaker and the site’s Supervisors, Managers and Admins can play this recording.",
  "web.media-copy.mediaCopy.uploadingTitle.parts": "photo",
  "web.media-copy.mediaCopy.uploadingTitle.parts.2": "photos",
  "web.media-copy.mediaCopy.uploadingTitle.parts.3": "recording",
  "web.media-copy.mediaCopy.uploadingTitle.parts.4": "recordings",
  "web.media-copy.mediaCopy.uploadingTitle": " and ",
  "web.media-copy.mediaCopy.uploadingTitle.2": "Uploading {join}",
  "web.media-copy.mediaCopy.verifiedCount": "file",
  "web.media-copy.mediaCopy.verifiedCount.2": "files",
  "web.media-copy.mediaCopy.verifiedCount.3":
    "{verified} of {total} {value} verified",
  "web.media-copy.mediaCopy.closeWaits":
    "Close work order waits until every photo and recording is uploaded and verified, or marked missing.",
  "web.media-copy.mediaCopy.deleteRecording": "Delete recording…",
  "web.media-copy.mediaCopy.deleteTitle": "Delete this recording?",
  "web.media-copy.mediaCopy.deleteIntro":
    "Hum removes the recording for everyone. The delete stays in the audit trail. It can’t be undone.",
  "web.media-copy.mediaCopy.keepRecording": "Keep recording",
  "web.media-copy.mediaCopy.confirmDelete": "Delete recording",
  "web.media-copy.mediaCopy.deleting": "Deleting…",
  "web.media-copy.mediaCopy.deleted": "Recording deleted.",
  "web.media-copy.mediaCopy.deleteRefused":
    "Your role no longer allows this. Nothing was changed.",
  "web.media-copy.mediaCopy.deleteFailed":
    "Hum couldn’t delete this recording. Try again.",
  "web.media-copy.mediaCopy.noConnection":
    "No connection. Nothing is deleted until Hum answers; the web keeps nothing on this computer.",
  "web.media-copy.mediaCopy.playVoiceNote": "Play voice note, {length}",
  "web.media-copy.mediaCopy.pauseVoiceNote": "Pause voice note",
  "web.media-copy.mediaCopy.playbackPosition": "{position} / {length}",
  "web.media-copy.mediaCopy.markMissing": "Mark missing…",
  "web.media-copy.mediaCopy.markTitle": "Mark this {kind} missing?",
  "web.media-copy.mediaCopy.markIntro":
    "Use this when the file can’t arrive, for example the phone was lost or broken. Nothing is deleted. If it arrives later, Hum attaches it and clears the mark.",
  "web.media-copy.mediaCopy.reason": "Reason",
  "web.media-copy.mediaCopy.markReasonHelp":
    "People who open {code} later will see it.",
  "web.media-copy.mediaCopy.markReasonBlank":
    "Give a reason. People who open {code} later will see it.",
  "web.media-copy.mediaCopy.keepWaiting": "Keep waiting",
  "web.media-copy.mediaCopy.confirmMark": "Mark missing",
  "web.media-copy.mediaCopy.marking": "Marking…",
  "web.media-copy.mediaCopy.marked":
    "Marked missing. Close no longer waits for it.",
  "web.media-copy.mediaCopy.missing": "Missing",
  "web.media-copy.mediaCopy.markedBy":
    "Marked missing by {name}, {role} · {time}",
  "web.media-copy.mediaCopy.arrivedAfterMissing":
    "Arrived after it was marked missing",
  "web.media-copy.mediaCopy.markRefused":
    "Your role no longer allows this. Nothing was changed.",
  "web.media-copy.mediaCopy.markArrived":
    "The file arrived, so it isn’t missing. Nothing was changed.",
  "web.media-copy.mediaCopy.markTaken":
    "Someone else marked it missing first. Nothing was changed.",
  "web.media-copy.mediaCopy.markLocked":
    "This work order is closed or cancelled, so its files can’t be marked. Nothing was changed.",
  "web.media-copy.mediaCopy.markFailed":
    "Hum couldn’t mark this file missing. Try again.",
  "web.media-copy.mediaCopy.markNoConnection":
    "No connection. Nothing is marked until Hum answers; the web keeps nothing on this computer.",
  "web.nameplate-copy.fields": "field",
  "web.nameplate-copy.fields.2": "fields",
  "web.nameplate-copy.notReadBecause.glare": "glare covers it",
  "web.nameplate-copy.notReadBecause.out_of_focus": "it’s out of focus",
  "web.nameplate-copy.notReadBecause.cut_off":
    "it’s cut off at the edge of the photo",
  "web.nameplate-copy.notReadBecause.worn": "it’s worn away",
  "web.nameplate-copy.notReadBecause.covered": "something covers it",
  "web.nameplate-copy.unreadableBecause.out_of_focus":
    "The plate is out of focus",
  "web.nameplate-copy.unreadableBecause.glare": "Glare covers the plate",
  "web.nameplate-copy.unreadableBecause.cut_off":
    "The plate is cut off at the edge of the photo",
  "web.nameplate-copy.nameplateCopy.panel": "Nameplate photo",
  "web.nameplate-copy.nameplateCopy.startTitle": "Start from a nameplate photo",
  "web.nameplate-copy.nameplateCopy.startBody":
    "Hum reads the make, model, serial number and ratings, and shows where it read each one. You check them before adding the asset.",
  "web.nameplate-copy.nameplateCopy.choosePhoto": "Choose photo",
  "web.nameplate-copy.nameplateCopy.orDrop": "or drop it here",
  "web.nameplate-copy.nameplateCopy.hint":
    "Best results: the whole plate, straight on, no glare. JPG, PNG or HEIC.",
  "web.nameplate-copy.nameplateCopy.noPhoto":
    "No photo? Fill in the fields yourself. Everything works without one.",
  "web.nameplate-copy.nameplateCopy.undecodable":
    "This browser can’t open that photo. Choose a JPG or PNG, or fill in the fields yourself.",
  "web.nameplate-copy.nameplateCopy.photoAlt": "The nameplate photo",
  "web.nameplate-copy.nameplateCopy.reading": "Reading the nameplate…",
  "web.nameplate-copy.nameplateCopy.stopReading": "Stop reading",
  "web.nameplate-copy.nameplateCopy.readingNote":
    "Hum needs a connection to read the plate. Usually a few seconds. Keep filling in the form: nothing you type is replaced.",
  "web.nameplate-copy.nameplateCopy.readNameplate": "Read the nameplate",
  "web.nameplate-copy.nameplateCopy.readingUnavailable":
    "This reading is no longer available. Choose the photo again or remove it and add the asset by hand.",
  "web.nameplate-copy.nameplateCopy.stopped":
    "Hum stopped reading. Nothing was filled in.",
  "web.nameplate-copy.nameplateCopy.bannerTitle":
    "Hum read {fields} from the nameplate photo",
  "web.nameplate-copy.nameplateCopy.bannerBody":
    "They’re a proposal, marked AI. Check each against the photo and fix any that’s wrong. Hum adds the asset when you confirm.",
  "web.nameplate-copy.nameplateCopy.bannerMarked":
    "None are marked AI now. Review the fields before adding the asset.",
  "web.nameplate-copy.nameplateCopy.bannerMarked.2": "is",
  "web.nameplate-copy.nameplateCopy.bannerMarked.3": "are",
  "web.nameplate-copy.nameplateCopy.bannerMarked.4":
    "{marked} {value} still marked AI. Check each against the photo and fix any that’s wrong. Hum adds the asset when you confirm.",
  "web.nameplate-copy.nameplateCopy.clear": "Clear what Hum read",
  "web.nameplate-copy.nameplateCopy.clearedTitle": "You cleared what Hum read",
  "web.nameplate-copy.nameplateCopy.clearedBody":
    "Every field is yours to fill in.",
  "web.nameplate-copy.nameplateCopy.pairing":
    "Each number on the photo matches a field. Point at a field to see where Hum read it.",
  "web.nameplate-copy.nameplateCopy.retake": "Retake",
  "web.nameplate-copy.nameplateCopy.remove": "Remove",
  "web.nameplate-copy.nameplateCopy.keepPhoto": "Keep this photo on the asset",
  "web.nameplate-copy.nameplateCopy.keepPhotoFailed":
    "The nameplate photo couldn’t be saved. Add it from Documents.",
  "web.nameplate-copy.nameplateCopy.aiChip": "AI · {n}",
  "web.nameplate-copy.nameplateCopy.aiChipLabel": "Read by Hum, mark {n}",
  "web.nameplate-copy.nameplateCopy.notReadChip": "Not read · {n}",
  "web.nameplate-copy.nameplateCopy.notReadPlaceholder":
    "Type it from the plate",
  "web.nameplate-copy.nameplateCopy.notReadHelp":
    "Hum couldn’t read the {field}: {notReadBecause}. Type it from the plate, or leave it empty.",
  "web.nameplate-copy.nameplateCopy.editedHelp":
    "Edited by you. Hum read {read}.",
  "web.nameplate-copy.nameplateCopy.alsoTitle": "Also on the plate · not added",
  "web.nameplate-copy.nameplateCopy.alsoBody":
    "The {type} type has no fields for these. They stay on the photo.",
  "web.nameplate-copy.nameplateCopy.alsoBody.2":
    "No field holds these. They stay on the photo.",
  "web.nameplate-copy.nameplateCopy.confirm": "Confirm and add asset",
  "web.nameplate-copy.nameplateCopy.confirmNote":
    "{fields} marked AI. Confirm and add asset accepts them as you see them, in your name. Edit a field and its AI mark goes.",
  "web.nameplate-copy.nameplateCopy.unreadableTitle":
    "Hum couldn’t read this photo",
  "web.nameplate-copy.nameplateCopy.unreadableBody":
    "{unreadableBecause}, so nothing was filled in. Hum doesn’t guess. Take it again, or fill in the fields yourself.",
  "web.nameplate-copy.nameplateCopy.noPlateTitle":
    "Hum couldn’t find a nameplate in this photo",
  "web.nameplate-copy.nameplateCopy.noPlateBody":
    "No plate is in view, so nothing was filled in. Hum doesn’t guess. Take it again closer to the plate, or fill in the fields yourself.",
  "web.nameplate-copy.nameplateCopy.tip":
    "Tip: the whole plate, straight on, no glare, held still.",
  "web.nameplate-copy.nameplateCopy.retakePhoto": "Retake photo",
  "web.nameplate-copy.nameplateCopy.removePhoto": "Remove photo",
  "web.nameplate-copy.nameplateCopy.nothingRead":
    "Nothing was read from the photo. Every field is yours to fill in.",
  "web.nameplate-copy.nameplateCopy.failedTitle":
    "Hum couldn’t read the photo just now",
  "web.nameplate-copy.nameplateCopy.failedBody":
    "Reading didn’t finish, so nothing was filled in. Try again, or fill in the fields from the photo.",
  "web.nameplate-copy.nameplateCopy.readAgain": "Read again",
  "web.nameplate-copy.nameplateCopy.aiOffTitle":
    "Hum doesn’t read photos at {site}",
  "web.nameplate-copy.nameplateCopy.aiOffBody":
    "No AI marks, no proposal: everything here is what you typed.",
  "web.nameplate-copy.nameplateCopy.offlineTitle":
    "No connection, so Hum can’t read it yet",
  "web.nameplate-copy.nameplateCopy.offlineBody":
    "Reading the plate needs a connection. Your photo stays here. When you’re back online, choose Read the nameplate and check what Hum reads. Or fill in the fields from the photo now.",
  "web.nameplate-copy.nameplateCopy.offlineIntro":
    "No connection, so Add asset is off. What you type and the photo stay here, and it turns back on when you’re online.",
  "web.people-copy.refusedAction.open": "add people and give roles",
  "web.people-copy.refusedAction.roles": "change this person’s roles",
  "web.people-copy.refusedAction.invite": "invite people",
  "web.people-copy.refusedAction.addEmail": "add an email",
  "web.people-copy.peopleCopy.peopleAndRoles": "People & roles",
  "web.people-copy.peopleCopy.findPermission": "Find a permission",
  "web.people-copy.peopleCopy.filter": "Filter name or email",
  "web.people-copy.peopleCopy.role": "Role:",
  "web.people-copy.peopleCopy.access": "Access:",
  "web.people-copy.peopleCopy.all": "All",
  "web.people-copy.peopleCopy.accessStates.active": "Active",
  "web.people-copy.peopleCopy.accessStates.invited": "Invited",
  "web.people-copy.peopleCopy.accessStates.not_invited": "Not invited",
  "web.people-copy.peopleCopy.accessStates.ended": "Access ended",
  "web.people-copy.peopleCopy.you": "(you)",
  "web.people-copy.peopleCopy.everySite": "Every site",
  "web.people-copy.peopleCopy.linkExpired": "Link expired",
  "web.people-copy.peopleCopy.peopleAt": "People at {site}",
  "web.people-copy.peopleCopy.noMatches": "No results for “{query}”",
  "web.people-copy.peopleCopy.noFilterMatches": "No one matches these filters.",
  "web.people-copy.peopleCopy.searchScope": "Searching people at {site}.",
  "web.people-copy.peopleCopy.resetSearch": "Reset search",
  "web.people-copy.peopleCopy.clearFilters": "Clear filters",
  "web.people-copy.peopleCopy.openPeopleTray": "Open people",
  "web.people-copy.peopleCopy.closePeopleTray": "Close people",
  "web.people-copy.peopleCopy.loading": "Loading people",
  "web.people-copy.peopleCopy.addPerson": "Add person",
  "web.people-copy.peopleCopy.rolesBySite": "Roles by site",
  "web.people-copy.peopleCopy.moreThanOne":
    "A person can hold more than one role at a site",
  "web.people-copy.peopleCopy.getsAfterPassword":
    "{first} gets these after setting a password",
  "web.people-copy.peopleCopy.companyRole": "Company-level role",
  "web.people-copy.peopleCopy.appliesEverywhere": "Applies at every site",
  "web.people-copy.peopleCopy.none": "None",
  "web.people-copy.peopleCopy.inherited": "{role} · company",
  "web.people-copy.peopleCopy.changeRoles": "Change",
  "web.people-copy.peopleCopy.changeRolesAt": "Change roles at {site}",
  "web.people-copy.peopleCopy.changeCompanyRole": "Change company-level role",
  "web.people-copy.peopleCopy.companyRoleAside": "One role, at every site",
  "web.people-copy.peopleCopy.noCompanyRole": "No company-level role",
  "web.people-copy.peopleCopy.saveRoles": "Save roles",
  "web.people-copy.peopleCopy.removeSiteRoles": "Remove site roles",
  "web.people-copy.peopleCopy.companyRoleStillApplies":
    "The company-level role still applies at this site.",
  "web.people-copy.peopleCopy.staleRoles":
    "Someone changed these roles while the editor was open. Review the current roles before saving again.",
  "web.people-copy.peopleCopy.rolesChanged": "{first}’s roles changed",
  "web.people-copy.peopleCopy.rolesOffline":
    "Roles change when this computer reconnects.",
  "web.people-copy.peopleCopy.lastAdmin":
    "Hum needs at least one company-level Admin. Give someone else Admin first.",
  "web.people-copy.peopleCopy.canDoAt": "What {first} can do at {site}",
  "web.people-copy.peopleCopy.may": "May",
  "web.people-copy.peopleCopy.mayNot": "May not",
  "web.people-copy.peopleCopy.signInAndAccess": "Sign-in and access",
  "web.people-copy.peopleCopy.forgottenPassword": "Forgotten password",
  "web.people-copy.peopleCopy.forgottenHelp":
    "Copy a reset link and send it to {first} yourself.",
  "web.people-copy.peopleCopy.copyResetLink": "Copy password reset link",
  "web.people-copy.peopleCopy.endAccess": "End access",
  "web.people-copy.peopleCopy.endActiveHelp":
    "Signs {first} out on every device. Work and history stay.",
  "web.people-copy.peopleCopy.endInvitedHelp":
    "{first} can’t join with any link. The record and history stay.",
  "web.people-copy.peopleCopy.accessOffline":
    "Reset links and ending access come back when this computer reconnects.",
  "web.people-copy.peopleCopy.lockedOffline":
    "Unlocking, reset links and ending access come back when this computer reconnects.",
  "web.people-copy.peopleCopy.lockedUntil": "Sign-in locked until {time}",
  "web.people-copy.peopleCopy.lockedBody":
    "Too many wrong passwords. It unlocks by itself at {time}.",
  "web.people-copy.peopleCopy.lockedBadge": "Locked",
  "web.people-copy.peopleCopy.guestBadge": "Guest",
  "web.people-copy.peopleCopy.guests": "Guests",
  "web.people-copy.peopleCopy.guestAt": "Contractor guest at {site}",
  "web.people-copy.peopleCopy.guestEndsOn":
    "Access ends after {day}, or when their last assigned work order is closed.",
  "web.people-copy.peopleCopy.guestEndedTitle": "Guest access ended {day}",
  "web.people-copy.peopleCopy.guestEndedReason.end_date":
    "Their end date passed. Their work and history stay.",
  "web.people-copy.peopleCopy.guestEndedReason.last_work_closed":
    "Their last assigned work order was closed. Their work and history stay.",
  "web.people-copy.peopleCopy.guestEndedReason.ended_by_person":
    "An Admin ended their access. Their work and history stay.",
  "web.people-copy.peopleCopy.guestNoRoles":
    "A guest holds no role. They see only the work orders assigned to them.",
  "web.people-copy.peopleCopy.guestNewEndDate": "New end date",
  "web.people-copy.peopleCopy.guestNewEndDateHelp":
    "Restoring needs an end date of today or later at this site.",
  "web.people-copy.peopleCopy.nothingToSave": "Nothing to save yet.",
  "web.people-copy.peopleCopy.unlockNow": "Unlock now",
  "web.people-copy.peopleCopy.unlockSooner":
    "An Admin for all of {first}’s sites can unlock it sooner.",
  "web.people-copy.peopleCopy.onlyAdminForAll":
    "Only an Admin for all of {first}’s sites can copy {first2} a reset link, unlock sign-in or end access.",
  "web.people-copy.peopleCopy.canSignInAgain": "{first} can sign in again.",
  "web.people-copy.peopleCopy.copied": "Copied",
  "web.people-copy.peopleCopy.copyFailed":
    "Copy the link below and send it yourself.",
  "web.people-copy.peopleCopy.inviteExpiredTitle":
    "{first}’s invite link expired on {day}",
  "web.people-copy.peopleCopy.inviteExpiredBody":
    "{first} hasn’t set a password yet. Invite links work once, for 7 days. Copy a new link and send it to {first2} yourself. The old link stops working.",
  "web.people-copy.peopleCopy.inviteLiveTitle":
    "{first}’s invite link works until {day}",
  "web.people-copy.peopleCopy.inviteLiveBody":
    "{first} hasn’t set a password yet. Copy a new link if the first one is lost, and send it to {first2} yourself. The old link stops working.",
  "web.people-copy.peopleCopy.copyNewInviteLink": "Copy new invite link",
  "web.people-copy.peopleCopy.newInviteHelp":
    "The new link works once, for 7 days.",
  "web.people-copy.peopleCopy.endTitle": "End {name}’s access?",
  "web.people-copy.peopleCopy.endBody":
    "{first} is signed out everywhere: at once on devices that are online, the next time the others connect. Unsynced work stays on the phone. {first2}’s work and history stay.",
  "web.people-copy.peopleCopy.rolesThatEnd": "Roles that end",
  "web.people-copy.peopleCopy.keepAccess": "Keep access",
  "web.people-copy.peopleCopy.accessEndedOn": "Access ended {day}",
  "web.people-copy.peopleCopy.endedBy":
    "{by} ended it. {first}’s work orders, readings and history stay in Hum.",
  "web.people-copy.peopleCopy.endedStays":
    "{first}’s work orders, readings and history stay in Hum.",
  "web.people-copy.peopleCopy.rolesHad": "Roles {first} had",
  "web.people-copy.peopleCopy.restoredWithAccess": "Restored with access",
  "web.people-copy.peopleCopy.changeAfterRestoring":
    "You can change {first}’s roles after restoring.",
  "web.people-copy.peopleCopy.restoreAccess": "Restore access",
  "web.people-copy.peopleCopy.restoreHelp":
    "{first} sets a new password from a reset link you copy next",
  "web.people-copy.peopleCopy.restoreHelpMailOn":
    "{first} sets a new password from a reset link Hum emails next",
  "web.people-copy.peopleCopy.addHelper":
    "You copy an invite link for {first} next",
  "web.people-copy.peopleCopy.addHelper.2": "You copy an invite link next",
  "web.people-copy.peopleCopy.addHelperMailOn":
    "Hum emails {first} an invite link next",
  "web.people-copy.peopleCopy.addHelperMailOn.2":
    "Hum emails an invite link next",
  "web.people-copy.peopleCopy.addIntro":
    "You’ll get an invite link to copy and send. They set their own password.",
  "web.people-copy.peopleCopy.addIntroMailOn":
    "Hum emails them an invite link. They set their own password.",
  "web.people-copy.peopleCopy.fullName": "Full name",
  "web.people-copy.peopleCopy.email": "Email",
  "web.people-copy.peopleCopy.site": "Site",
  "web.people-copy.peopleCopy.rolesAt": "Roles at {site}",
  "web.people-copy.peopleCopy.pickOneOrMore": "Pick one or more",
  "web.people-copy.peopleCopy.requesterOrOthers":
    "Requester alone, or one or more of the others",
  "web.people-copy.peopleCopy.othersCleared":
    "Requester stands alone, so the other roles at {site} were cleared.",
  "web.people-copy.peopleCopy.requesterCleared":
    "Requester was cleared. Members can already report a problem.",
  "web.people-copy.peopleCopy.giveAnotherSite": "Give a role at another site",
  "web.people-copy.peopleCopy.giveCompanyRole": "Give a company-level role",
  "web.people-copy.peopleCopy.pickOne": "Pick one",
  "web.people-copy.peopleCopy.remove": "Remove",
  "web.people-copy.peopleCopy.cancel": "Cancel",
  "web.people-copy.peopleCopy.adding": "Adding…",
  "web.people-copy.peopleCopy.takenTitle": "This email belongs to {name}",
  "web.people-copy.peopleCopy.takenEnded": "{role} · Access ended {day}",
  "web.people-copy.peopleCopy.takenEnded.2": "Access ended {day}",
  "web.people-copy.peopleCopy.takenBody":
    "One email is one person at {organisation}. Restore {first}’s access instead of adding a second person. {first2}’s work and history are still here.",
  "web.people-copy.peopleCopy.restoreThem": "Restore {first}’s access",
  "web.people-copy.peopleCopy.sameRoles":
    "{first} comes back with the same roles",
  "web.people-copy.peopleCopy.restoring": "Restoring…",
  "web.people-copy.peopleCopy.alreadyHere": "{name} is already here",
  "web.people-copy.peopleCopy.openPage": "Open {first}’s page",
  "web.people-copy.peopleCopy.emailTaken":
    "This email belongs to someone at {organisation}.",
  "web.people-copy.peopleCopy.isAdded": "{name} is added",
  "web.people-copy.peopleCopy.roleAtSite": "{roles} at {site}",
  "web.people-copy.peopleCopy.roleEverySite": "{role} at every site",
  "web.people-copy.peopleCopy.sendInvite": "Send {first} this invite link",
  "web.people-copy.peopleCopy.sendInviteBody":
    "Send it yourself by message or email. {first} opens it, sets a password and signs in.",
  "web.people-copy.peopleCopy.copyInviteLink": "Copy invite link",
  "web.people-copy.peopleCopy.inviteHelp":
    "The link works once, for 7 days. Hum emails invites itself once this site has a mail service set up.",
  "web.people-copy.peopleCopy.sendReset": "Send {first} this reset link",
  "web.people-copy.peopleCopy.sendResetBody":
    "Send it yourself by message or email. {first} opens it, sets a new password and signs in.",
  "web.people-copy.peopleCopy.resetHelp": "The link works once, for 24 hours.",
  "web.people-copy.peopleCopy.addAnother": "Add another person",
  "web.people-copy.peopleCopy.emailingInvite":
    "Hum is emailing the invite to {email}.",
  "web.people-copy.peopleCopy.emailingReset":
    "Hum is emailing a reset link to {email}.",
  "web.people-copy.peopleCopy.inviteHelpMailOn":
    "The link works once, for 7 days.",
  "web.people-copy.peopleCopy.copyPasswordResetLink":
    "Copy password reset link",
  "web.people-copy.peopleCopy.done": "Done",
  "web.people-copy.peopleCopy.onlyYouTitle": "Only you are here so far",
  "web.people-copy.peopleCopy.onlyYouBody":
    "Add the people who work at {site}. You give each person a role at each site, then copy an invite link for them. They open it and set a password.",
  "web.people-copy.peopleCopy.onlyYouSteps":
    "Add a person with their name and email",
  "web.people-copy.peopleCopy.onlyYouSteps.2":
    "Pick their roles at this site. A person can hold more than one.",
  "web.people-copy.peopleCopy.onlyYouSteps.3":
    "Copy the invite link and send it to them yourself",
  "web.people-copy.peopleCopy.offlineTitle": "No connection",
  "web.people-copy.peopleCopy.loadFailedTitle": "Couldn’t load people",
  "web.people-copy.peopleCopy.offlineSaved":
    "People and roles change only with a connection. This is what was saved on this computer at {time}.",
  "web.people-copy.peopleCopy.offlineChange":
    "People and roles change only with a connection.",
  "web.people-copy.peopleCopy.loadNoConnection":
    "People need a connection to load. Check Wi-Fi or the network, then try again.",
  "web.people-copy.peopleCopy.tryAgain": "Try again",
  "web.people-copy.peopleCopy.refusedTitle": "Your roles changed",
  "web.people-copy.peopleCopy.refusedBody":
    "Your roles at {site} no longer let you {action}. Nothing was changed. This screen now shows what you can do.",
  "web.people-copy.peopleCopy.refusedAway":
    "Your roles changed. Your roles at {site} no longer let you {action}. Nothing was changed. This screen now shows what you can do.",
  "web.people-copy.peopleCopy.ok": "OK",
  "web.people-copy.notInvitedCopy.noRole": "No role",
  "web.people-copy.notInvitedCopy.fromImport": "from Import {number}",
  "web.people-copy.notInvitedCopy.noEmail": "no email",
  "web.people-copy.notInvitedCopy.count": "{total} not invited",
  "web.people-copy.notInvitedCopy.choose": "Select {name} to invite",
  "web.people-copy.notInvitedCopy.notYet": "Not invited yet",
  "web.people-copy.notInvitedCopy.cameIn":
    "Came in with Import {number} on {day}. {first} can’t sign in and isn’t offered for work.",
  "web.people-copy.notInvitedCopy.invite": "Invite",
  "web.people-copy.notInvitedCopy.inviteCount": "Invite {total}",
  "web.people-copy.notInvitedCopy.invitePeople": {
    one: "Invite {count} person",
    other: "Invite {count} people",
  },
  "web.people-copy.notInvitedCopy.inviteOne": "Invite {name}",
  "web.people-copy.notInvitedCopy.inviteSeveral": "Invite people",
  "web.people-copy.notInvitedCopy.inviting": "Inviting…",
  "web.people-copy.notInvitedCopy.addEmail": "Add an email",
  "web.people-copy.notInvitedCopy.save": "Save",
  "web.people-copy.notInvitedCopy.saving": "Saving…",
  "web.people-copy.notInvitedCopy.emailUsed": "{name} already uses this email.",
  "web.people-copy.notInvitedCopy.noLongerWaiting":
    "{name} is no longer waiting for an invite.",
  "web.people-copy.notInvitedCopy.needEmail":
    "{total} can’t be invited until they have an email: {names}.",
  "web.people-copy.notInvitedCopy.unsure":
    "Hum didn’t get an answer, so some invites may have gone out. Invite again to find out. Nobody is invited twice.",
  "web.people-copy.notInvitedCopy.invited": {
    one: "{count} person invited",
    other: "{count} people invited",
  },
  "web.people-copy.notInvitedCopy.noneInvited": "No new invites",
  "web.people-copy.notInvitedCopy.sendLinks": {
    one: "Send the link yourself by message or email. It works once, for 7 days.",
    other:
      "Send each person their own link by message or email. Links work once, for 7 days.",
  },
  "web.people-copy.notInvitedCopy.linksWork": {
    one: "The link works once, for 7 days.",
    other: "Links work once, for 7 days.",
  },
  "web.people-copy.notInvitedCopy.emailing": {
    one: "Hum is emailing {count} invite.",
    other: "Hum is emailing {count} invites.",
  },
  "web.people-copy.notInvitedCopy.copyLinkFor": "Copy invite link for {name}",
  "web.people-copy.notInvitedCopy.copyAll": "Copy all {total} links",
  "web.people-copy.notInvitedCopy.failedTitle": {
    one: "{count} person not invited this time",
    other: "{count} people not invited this time",
  },
  "web.people-copy.notInvitedCopy.alreadyTitle": {
    one: "{count} person was already invited",
    other: "{count} people were already invited",
  },
  "web.people-copy.notInvitedCopy.alreadyBody":
    "If a link is lost, copy a new one from their page.",
  "web.people-copy.notInvitedCopy.reasons.failed":
    "Hum couldn’t invite them. Try again.",
  "web.people-copy.notInvitedCopy.reasons.changed":
    "Their email changed, or they already have an invite with other roles. Check their page.",
  "web.people-copy.notInvitedCopy.reasons.missing_email":
    "They need an email first.",
  "web.people-copy.notInvitedCopy.reasons.not_found":
    "They’re no longer waiting here, and may already have an invite. Check their page.",
  "web.people-copy.blank.name": "Enter their full name.",
  "web.people-copy.blank.email": "Enter their email.",
  "web.people-copy.problems.no_role": "Pick at least one role.",
  "web.people-copy.problems.bad_role": "Pick roles from the list.",
  "web.people-copy.problems.requester_no_sign_in":
    "Requester is only for sites that require sign-in to make a request.",
  "web.people-copy.problems.requester_alone":
    "Requester can’t be combined with another role at the same site. Members can already report a problem.",
  "web.people-copy.problems.requester_company_role":
    "{name} is already a member here through their company role. Members can report problems without the Requester role.",
  "web.people-copy.problems.company_role_requester":
    "Remove {name}’s Requester role at {site} first.",
  "web.people-copy.problems.company_role_requester_more": {
    one: "Remove {name}’s Requester roles at {site} and 1 other site first.",
    other:
      "Remove {name}’s Requester roles at {site} and {count} other sites first.",
  },
  "web.people-copy.problems.duplicate_site": "Pick each site once.",
  "web.planner-week-copy.plannerWeekCopy.placementGroupApprovedNote":
    "Only Planned work can enter the schedule. Confirm the shared shift after saving as Planned.",
  "web.planner.capacity": "Capacity",
  "web.planner.loadCount": { one: "{count} job", other: "{count} jobs" },
  "web.planner.loadWarnings": "{count} not ready",
  "web.planner.loadUnknown": {
    one: "{count} missing estimate",
    other: "{count} missing estimates",
  },
  "web.planner.notReadyChecks": "Not ready, {checks}",
  "web.planner.shortCheck.permit": "Permit",
  "web.planner.shortCheck.parts": "Parts",
  "web.planner.shortCheck.machine": "Machine",
  "web.planner.shortCheck.tools": "Tools",
  "web.planner.view": "Schedule view",
  "web.planner.week": "Full week",
  "web.planner.day": "Day",
  "web.planner.focusDay": "Focus on {day}",
  "web.planner.emptyShift": "No work scheduled",
  "web.planner-week-copy.plannerWeekCopy.title": "Planner’s week",
  "web.planner-week-copy.plannerWeekCopy.tabLabel": "Planner’s week",
  "web.planner-week-copy.plannerWeekCopy.siteTime":
    "{siteName} · Site time, {zone}",
  "web.planner-week-copy.plannerWeekCopy.prevWeek": "Previous week",
  "web.planner-week-copy.plannerWeekCopy.nextWeek": "Next week",
  "web.planner-week-copy.plannerWeekCopy.today": "This week",
  "web.planner-week-copy.plannerWeekCopy.plannedAvailable":
    "Planned / available",
  "web.planner-week-copy.plannerWeekCopy.crewsCount": "crew",
  "web.planner-week-copy.plannerWeekCopy.crewsCount.2": "crews",
  "web.planner-week-copy.plannerWeekCopy.allCrews": "All crews",
  "web.planner-week-copy.plannerWeekCopy.allShifts": "All shifts",
  "web.planner-week-copy.plannerWeekCopy.crewFilterLabel": "Filter by crew",
  "web.planner-week-copy.plannerWeekCopy.shiftFilterLabel": "Filter by shift",
  "web.planner-week-copy.plannerWeekCopy.backlogTitle": "Backlog",
  "web.planner-week-copy.plannerWeekCopy.closeBacklog": "Close backlog",
  "web.planner-week-copy.plannerWeekCopy.backlogToggle": "Backlog {countText}",
  "web.planner-week-copy.plannerWeekCopy.backlogSearch": "Search backlog…",
  "web.planner-week-copy.plannerWeekCopy.backlogFilterAll": "All",
  "web.planner-week-copy.plannerWeekCopy.backlogFilterReady": "Ready",
  "web.planner-week-copy.plannerWeekCopy.backlogFilterNotReady": "Not ready",
  "web.planner-week-copy.plannerWeekCopy.resetSearch": "Reset search",
  "web.planner-week-copy.plannerWeekCopy.noBacklogTitle": "Backlog is clear",
  "web.planner-week-copy.plannerWeekCopy.noBacklogBody":
    "All open work orders are already placed or in progress.",
  "web.planner-week-copy.plannerWeekCopy.noFilteredBacklogTitle":
    "No matching work orders",
  "web.planner-week-copy.plannerWeekCopy.noFilteredBacklogBody":
    "Try clearing your search or readiness filter.",
  "web.planner-week-copy.plannerWeekCopy.emptyWeekTitle":
    "No crews or shifts set up yet",
  "web.planner-week-copy.plannerWeekCopy.emptyWeekBody":
    "Set up shifts and crews in Settings so work orders can be scheduled onto the week.",
  "web.planner-week-copy.plannerWeekCopy.openCrewsAndShifts":
    "Crews and shifts",
  "web.planner-week-copy.plannerWeekCopy.crewHeaderTitle": "Crew within shift",
  "web.planner-week-copy.plannerWeekCopy.crewHeaderSub": "Site-local time",
  "web.planner-week-copy.plannerWeekCopy.capacityLegend":
    "Capacity · Planned / available",
  "web.planner-week-copy.plannerWeekCopy.offShift": "Off shift",
  "web.planner-week-copy.plannerWeekCopy.offShiftCrews": "Off shift",
  "web.planner-week-copy.plannerWeekCopy.notReady": "Not ready",
  "web.planner-week-copy.plannerWeekCopy.chooseShift": "Choose shift",
  "web.planner-week-copy.plannerWeekCopy.planWorkOrder": "Plan work order",
  "web.planner-week-copy.plannerWeekCopy.openWorkOrder": "Open work order",
  "web.planner-week-copy.plannerWeekCopy.reschedule": "Reschedule",

  "web.planner-week-copy.plannerWeekCopy.readOnlyHint":
    "Only the planner schedules work orders.",

  "web.planner-week-copy.plannerWeekCopy.tryAgain": "Try again",

  "web.planner-week-copy.plannerWeekCopy.roleChanged": "Your roles changed.",
  "web.planner-week-copy.plannerWeekCopy.placementTitle": "Schedule {code}",
  "web.planner-week-copy.plannerWeekCopy.placementPlanTitle":
    "Plan {code} first",
  "web.planner-week-copy.plannerWeekCopy.placementApprovedNote":
    "Only Planned work can enter the schedule. Save this work order as Planned first, then confirm its shift.",
  "web.planner-week-copy.plannerWeekCopy.saveAsPlanned": "Save as Planned",
  "web.planner-week-copy.plannerWeekCopy.confirmSchedule": "Confirm schedule",
  "web.planner-week-copy.plannerWeekCopy.cancel": "Cancel",
  "web.planner-week-copy.plannerWeekCopy.dayLabel": "Day",
  "web.planner-week-copy.plannerWeekCopy.shiftLabel": "Shift",
  "web.planner-week-copy.plannerWeekCopy.crewLabel": "Crew",
  "web.planner-week-copy.plannerWeekCopy.noCrew": "No crew",
  "web.planner-week-copy.plannerWeekCopy.leadLabel": "Lead",
  "web.planner-week-copy.plannerWeekCopy.noLead": "No lead yet",
  "web.planner-week-copy.plannerWeekCopy.startTimeLabel":
    "Start time (optional)",
  "web.planner-week-copy.plannerWeekCopy.capacityPreviewLabel":
    "Shift capacity",
  "web.planner-week-copy.plannerWeekCopy.readinessWarningTitle":
    "Not ready yet",
  "web.planner-week-copy.plannerWeekCopy.readinessPermitNote":
    "Permit or lockout is not met. You can schedule it now, but starting work stays blocked until a person marks it met.",
  "web.planner-week-copy.plannerWeekCopy.readinessOtherNote":
    "Starting work will show a warning naming the unmet checks.",
  "web.planner-week-copy.plannerWeekCopy.offShiftDropTitle":
    "Cannot drop on an off-shift cell",
  "web.planner-week-copy.plannerWeekCopy.availableShiftsPrompt":
    "Working shifts on this day:",
  "web.planner-week-copy.plannerWeekCopy.pickWorkingShift":
    "Place on {shiftName} ({hours})",
  "web.planner-week-copy.plannerWeekCopy.dismiss": "Dismiss",
  "web.planner-week-copy.plannerWeekCopy.scheduledToast":
    "Scheduled {code} for {day} · {shift}.",
  "web.planner-week-copy.plannerWeekCopy.movedToast":
    "Moved {code} to {day} · {shift}.",
  "web.planner-week-copy.plannerWeekCopy.plannedToast":
    "Saved {code} as Planned.",
  "web.planner-week-copy.plannerWeekCopy.saveFailed":
    "Hum couldn’t save this placement. Try again.",
  "web.planner-week-copy.plannerWeekCopy.versionChanged":
    "Someone changed this work order since you opened it. Close and try again.",
  "web.planner.PlannerWeekPage.PlannerWeekPage.backlogPanel":
    "{length} · {formatHours} h",
  "web.planner.PlannerWeekPage.PlannerWeekPage.backlogPanel.2":
    "Backlog filter",
  "web.planner.PlannerWeekPage.PlannerWeekPage.backlogPanel.3":
    "{formatHours} h",
  "web.planner.PlannerWeekPage.PlannerWeekPage.aria-label":
    "Week capacity summary",
  "web.planner.PlannerWeekPage.PlannerWeekPage.aria-label.2": "Day agenda",
  "web.planner.PlannerWeekPage.PlannerWeekPage": "Days of week",
  "web.planner.PlannerWeekPage.PlannerWeekPage.2": "{formatHours} h",
  "web.planner.PlannerWeekPage.PlannerWeekPage.3":
    "{backlogTitle} · {length} · {formatHours} h",

  "web.priority-copy.priorityCopy.priority": "Priority",
  "web.priority-copy.priorityCopy.trayHelp":
    "Priority table and target finish times",
  "web.priority-copy.priorityCopy.tableTitle": "Priority table",
  "web.priority-copy.priorityCopy.targetsTitle": "Target finish times",
  "web.priority-copy.priorityCopy.targetsRow": "Target finish times",
  "web.priority-copy.priorityCopy.scope":
    "Changes apply to new work orders at {site}. Existing work orders keep their priority and Finish by.",
  "web.priority-copy.priorityCopy.tableIntro":
    "Hum reads the asset’s criticality and the urgency someone picks. An unscored asset, or a location with no asset, counts as Crit C.",
  "web.priority-copy.priorityCopy.targetsIntro":
    "How long each priority has to finish, counted from when the work order is created.",
  "web.priority-copy.priorityCopy.urgency": "Urgency",
  "web.priority-copy.priorityCopy.crit": "Crit {level}",
  "web.priority-copy.priorityCopy.cellLabel": "{urgency} urgency, Crit {level}",
  "web.priority-copy.priorityCopy.finishWithin": "Priority {p} finish within",
  "web.priority-copy.priorityCopy.hours": "Hours",
  "web.priority-copy.priorityCopy.days": "Days",
  "web.priority-copy.priorityCopy.unit": "Priority {p} unit",
  "web.priority-copy.priorityCopy.notWhole":
    "Give a whole number above 0, like 4 or 24.",
  "web.priority-copy.priorityCopy.tooLong": "Keep it to 365 days or less.",
  "web.priority-copy.priorityCopy.fixTargets":
    "Fix the target finish times before saving.",
  "web.priority-copy.priorityCopy.saveChanges": "Save changes",
  "web.priority-copy.priorityCopy.saving": "Saving…",
  "web.priority-copy.priorityCopy.discard": "Discard",
  "web.priority-copy.priorityCopy.saved": "Priority settings saved for {site}.",
  "web.priority-copy.priorityCopy.loading": "Loading priority settings",
  "web.priority-copy.priorityCopy.loadFailed":
    "Couldn’t load priority settings",
  "web.priority-copy.priorityCopy.loadOfflineBody":
    "Connect to Hum to load priority settings.",
  "web.priority-copy.priorityCopy.noConnection": "No connection",
  "web.priority-copy.priorityCopy.offlineBody":
    "Connect to change priority settings. You can still read them here.",
  "web.priority-copy.priorityCopy.serverError":
    "Hum couldn’t save that. Try again.",
  "web.priority-copy.priorityCopy.refusedTitle": "Your role changed",
  "web.priority-copy.priorityCopy.refusedBody":
    "You no longer manage priority settings at {site}. Ask an Admin there if you need access.",
  "web.priority-copy.priorityCopy.staleBody":
    "Another Admin changed these settings. Hum shows their values, with your changes on top. Review them, then save again.",
  "web.priority-copy.priorityCopy.changed":
    "These settings changed. Reload before saving.",
  "web.priority-copy.priorityCopy.reload": "Reload settings",
  "web.priority-copy.priorityCopy.leaveTitle": "Discard your changes?",
  "web.priority-copy.priorityCopy.leaveIntro":
    "Your changes to priority at {site} aren’t saved. Leaving discards them.",
  "web.leave-guard.intro.hold-reasons":
    "Your changes to hold reasons at {site} aren’t saved. Leaving discards them.",
  "web.leave-guard.intro.close-out":
    "Your changes to close-out at {site} aren’t saved. Leaving discards them.",
  "web.leave-guard.intro.notification-settings":
    "Your changes to your notifications at {site} aren’t saved. Leaving discards them.",
  "web.leave-guard.intro.notification-defaults":
    "Your changes to notification defaults at {site} aren’t saved. Leaving discards them.",
  "web.leave-guard.intro.ai":
    "Your changes to AI settings at {site} aren’t saved. Leaving discards them.",
  "web.leave-guard.intro.labour":
    "Your changes to labour and cost at {site} aren’t saved. Leaving discards them.",
  "web.leave-guard.intro.mail-service":
    "Your changes to mail service at {site} aren’t saved. Leaving discards them.",
  "web.leave-guard.intro.automation-rules":
    "Your changes to this automation rule at {site} aren’t saved. Leaving discards them.",
  "web.leave-guard.intro.reports":
    "Your changes to the report layout at {site} aren’t saved. Leaving discards them.",
  "web.leave-guard.intro.pms":
    "Your changes to this PM at {site} aren’t saved. Leaving discards them.",
  "web.guest.leaveFailed":
    "Discard removes only unsent changes. To recover your answers, reopen this job in this tab while it’s in progress and you still have access.",
  "web.guest.leaveEnded":
    "Discard removes only unsent changes. The answers you sent are no longer available to recover here.",
  "web.guest.leaveFinishedSave":
    "The answers you sent were saved. Discard removes only unsent changes.",
  "web.guest.leaveSending":
    "Discard removes only unsent changes. Your save may still go through. If it fails, reopen this job in this tab while it’s in progress and you still have access.",
  "web.leave-guard.draft.close-out":
    "What you entered in this close-out isn’t saved. Leaving discards it.",
  "web.leave-guard.draft.report":
    "Your problem report hasn’t been sent. Leaving discards it.",
  "web.priority-copy.priorityCopy.keepEditing": "Keep editing",
  "web.priority-copy.priorityCopy.leave": "Discard",
  "web.priority.PrioritySettingsPage.TablePage.cell": "Priority {p}",
  "web.readiness-copy.readinessCopy.heading": "Readiness",
  "web.readiness-copy.readinessCopy.notReady": "Not ready",
  "web.readiness-copy.readinessCopy.met": "Met",
  "web.readiness-copy.readinessCopy.notMet": "Not met",
  "web.readiness-copy.readinessCopy.metBy": "Met by {name}, {role} · {time}",
  "web.readiness-copy.readinessCopy.setBackBy":
    "Set back to not met by {name}, {role} · {time}",
  "web.readiness-copy.readinessCopy.addedBy":
    "Added by {name}, {role} · {time}",
  "web.readiness-copy.readinessCopy.markMet": "Mark met",
  "web.readiness-copy.readinessCopy.setBack": "Set back to not met",
  "web.readiness-copy.readinessCopy.choose": "Choose checks…",
  "web.readiness-copy.readinessCopy.chooseTitle": "Readiness checks for {code}",
  "web.readiness-copy.readinessCopy.chooseIntro":
    "Tick the checks this work order needs before it starts. Nothing applies until you tick it.",
  "web.readiness-copy.readinessCopy.chooseLegend": "Checks that apply",
  "web.readiness-copy.readinessCopy.saveChecks": "Save checks",
  "web.readiness-copy.readinessCopy.saving": "Saving…",
  "web.readiness-copy.readinessCopy.cancel": "Cancel",
  "web.readiness-copy.readinessCopy.checksSaved":
    "Readiness checks saved on {code}.",
  "web.readiness-copy.readinessCopy.setBackTitle":
    "Set {check} back to not met?",
  "web.readiness-copy.readinessCopy.setBackIntro":
    "{code} shows Not ready until someone marks it met again.",
  "web.readiness-copy.readinessCopy.note": "Note (optional)",
  "web.readiness-copy.readinessCopy.noteHelp":
    "Say why, so the next person knows.",
  "web.readiness-copy.readinessCopy.noteLong": "Use 500 characters or fewer.",
  "web.readiness-copy.readinessCopy.confirmSetBack": "Set back to not met",
  "web.readiness-copy.readinessCopy.markedMet": "{check} marked met.",
  "web.readiness-copy.readinessCopy.setBackDone":
    "{check} set back to not met.",
  "web.readiness-copy.readinessCopy.startTitle":
    "Start {code} while not ready?",
  "web.readiness-copy.readinessCopy.startWarn":
    "These checks aren’t met: {checks}. You can still start it.",
  "web.readiness-copy.readinessCopy.startAnyway": "Start anyway",
  "web.readiness-copy.readinessCopy.dontStart": "Don’t start",
  "web.readiness-copy.readinessCopy.startHeldTitle": "{code} can’t start yet",
  "web.readiness-copy.readinessCopy.startHeld": " Also not met: {others}.",
  "web.readiness-copy.readinessCopy.startHeld.2":
    "Permit or lockout isn’t met. A person must meet it before work starts.{value}",
  "web.readiness-copy.readinessCopy.close": "Close",
  "web.readiness-copy.readinessCopy.started": "{code} started.",
  "web.readiness-copy.readinessCopy.refused.work_order_permit_not_met":
    "{code} can’t start until Permit or lockout is met. Nothing was changed.",
  "web.readiness-copy.readinessCopy.refused.work_order_readiness_not_applicable":
    "That check no longer applies to {code}. Nothing was changed.",
  "web.readiness-copy.readinessCopy.refused.work_order_readiness_choice_status":
    "Checks on {code} can only be chosen before work starts. Nothing was changed.",
  "web.readiness-copy.readinessCopy.refused.work_order_readiness_not_assigned":
    "Only the people on {code}, a team lead, planner or supervisor mark Permit or lockout. Nothing was changed.",
  "web.readiness-copy.readinessCopy.noConnection":
    "No connection. Readiness changes need Hum.",
  "web.request-links-copy.requestLinksCopy.requestLinks": "Request links",
  "web.request-links-copy.requestLinksCopy.signInOffTitle":
    "Turn off sign-in for requests at {site}?",
  "web.request-links-copy.requestLinksCopy.signInOffBody": {
    one: "1 requester will stop signing in here. Their requests stay, and they can still follow them by link or email.",
    other:
      "{n} requesters will stop signing in here. Their requests stay, and they can still follow them by link or email.",
  },
  "web.request-links-copy.requestLinksCopy.keepSignIn": "Keep sign-in",
  "web.request-links-copy.requestLinksCopy.turnOffSignIn": "Turn off sign-in",
  "web.request-links-copy.requestLinksCopy.signInOffFailed":
    "Couldn’t turn off sign-in. Nothing changed. Try again.",
  "web.request-links-copy.requestLinksCopy.signInOffToast": {
    one: "Sign-in is off at {site}. 1 requester role ended.",
    other: "Sign-in is off at {site}. {n} requester roles ended.",
  },
  "web.request-links-copy.requestLinksCopy.noSignInToast":
    "Requests at {site} no longer need sign-in.",
  "web.request-links-copy.requestLinksCopy.scope":
    "Changes apply to new requests at {site}. Requests already sent keep going.",
  "web.request-links-copy.requestLinksCopy.requireSignIn": "Require sign-in",
  "web.request-links-copy.requestLinksCopy.requireSignInDetail":
    "Only this site’s people can send a request. Anyone else who scans a label is asked to sign in.",
  "web.request-links-copy.requestLinksCopy.limits": "Limits",
  "web.request-links-copy.requestLinksCopy.perCode":
    "Requests per QR code an hour",
  "web.request-links-copy.requestLinksCopy.perDevice":
    "Requests per device an hour",
  "web.request-links-copy.requestLinksCopy.photos": "Photos per request",
  "web.request-links-copy.requestLinksCopy.range": "{min} to {max}",
  "web.request-links-copy.requestLinksCopy.whole": "Enter a whole number.",
  "web.request-links-copy.requestLinksCopy.outOfRange":
    "Enter a number from {min} to {max}.",
  "web.request-links-copy.requestLinksCopy.wrong": {
    one: "Check the 1 field marked above.",
    other: "Check the {count} fields marked above.",
  },
  "web.request-links-copy.requestLinksCopy.save": "Save changes",
  "web.request-links-copy.requestLinksCopy.saving": "Saving…",
  "web.request-links-copy.requestLinksCopy.discard": "Discard",
  "web.request-links-copy.requestLinksCopy.saved":
    "Request links saved for {site}.",
  "web.request-links-copy.requestLinksCopy.qrCodes": "QR codes",
  "web.request-links-copy.requestLinksCopy.codeCounts":
    "{active} active · {paused} paused",
  "web.request-links-copy.requestLinksCopy.noCodes":
    "No QR codes at this site yet.",
  "web.request-links-copy.requestLinksCopy.active": "Active",
  "web.request-links-copy.requestLinksCopy.paused": "Paused",
  "web.request-links-copy.requestLinksCopy.pause": "Pause",
  "web.request-links-copy.requestLinksCopy.resume": "Resume",
  "web.request-links-copy.requestLinksCopy.pauseRow": "Pause {name}",
  "web.request-links-copy.requestLinksCopy.resumeRow": "Resume {name}",
  "web.request-links-copy.requestLinksCopy.pauseTitle":
    "Pause requests from {name}?",
  "web.request-links-copy.requestLinksCopy.pauseBody":
    "People who scan this label can’t send a request until you resume it. The label still opens the record for this site’s people.",
  "web.request-links-copy.requestLinksCopy.resumeTitle":
    "Resume requests from {name}?",
  "web.request-links-copy.requestLinksCopy.resumeBody":
    "Anyone who scans this label can send a request again, within this site’s limits.",
  "web.request-links-copy.requestLinksCopy.confirmPause": "Pause label",
  "web.request-links-copy.requestLinksCopy.confirmResume": "Resume label",
  "web.request-links-copy.requestLinksCopy.cancel": "Cancel",
  "web.request-links-copy.requestLinksCopy.pausedToast":
    "Requests from {name} paused.",
  "web.request-links-copy.requestLinksCopy.resumedToast":
    "Requests from {name} resumed.",
  "web.request-links-copy.requestLinksCopy.leaveTitle": "Discard your changes?",
  "web.request-links-copy.requestLinksCopy.leaveBody":
    "Your changes to request links aren’t saved.",
  "web.request-links-copy.requestLinksCopy.keepEditing": "Keep editing",
  "web.request-links-copy.requestLinksCopy.loading": "Loading request links",
  "web.request-links-copy.requestLinksCopy.loadFailed":
    "Couldn’t load request links",
  "web.request-links-copy.requestLinksCopy.loadOfflineBody":
    "Connect to Hum to load request links.",
  "web.request-links-copy.requestLinksCopy.codesFailedTitle":
    "Couldn’t load QR codes",
  "web.request-links-copy.requestLinksCopy.codesOfflineBody":
    "Connect to Hum to load QR codes.",
  "web.request-links-copy.requestLinksCopy.offlineBody":
    "Connect to change request links. You can still read them here.",
  "web.request-links-copy.requestLinksCopy.serverError":
    "Hum couldn’t save that. Try again.",
  "web.request-links-copy.requestLinksCopy.refusedTitle": "Your role changed",
  "web.request-links-copy.requestLinksCopy.refusedBody":
    "You no longer manage request links at {site}. Ask an Admin there if you need access.",
  "web.requests-copy.count": "{one}s",
  "web.requests-copy.uploadedText": "{toFixed} / {toFixed2} MB",
  "web.requests-copy.requestsCopy.hum": "Hum",
  "web.requests-copy.requestsCopy.noAccount": "No account needed",
  "web.requests-copy.requestsCopy.title": "Report a problem",
  "web.requests-copy.requestsCopy.steps": "Say what’s wrong",
  "web.requests-copy.requestsCopy.steps.2": "Add a photo if you can",
  "web.requests-copy.requestsCopy.steps.3": "Keep the link to follow it",
  "web.requests-copy.requestsCopy.addPhoto": "Add photo",
  "web.requests-copy.requestsCopy.photoCount": "{n} of {limit}",
  "web.requests-copy.requestsCopy.removePhoto": "Remove {name}",
  "web.requests-copy.requestsCopy.preparingPhoto": "Getting the photo ready…",
  "web.requests-copy.requestsCopy.unreadablePhoto":
    "Hum couldn’t read that photo. Try another one.",
  "web.requests-copy.requestsCopy.required": "· required",
  "web.requests-copy.requestsCopy.whatsWrong": "What’s wrong?",
  "web.requests-copy.requestsCopy.whatsWrongHint":
    "What you see, hear or smell, and when it started.",
  "web.requests-copy.requestsCopy.tooLong": "character",
  "web.requests-copy.requestsCopy.tooLong.2":
    "Use {max} characters or fewer. Remove {countText}.",
  "web.requests-copy.requestsCopy.send": "Send request",
  "web.requests-copy.requestsCopy.sending": "Sending…",
  "web.requests-copy.requestsCopy.sendFrom": "Send from {time}",
  "web.requests-copy.requestsCopy.sendHint":
    "You get a link to follow it. No account, no app.",
  "web.requests-copy.requestsCopy.followRequestHint":
    "You get a link to follow it.",
  "web.requests-copy.requestsCopy.emptyHint":
    "Say what’s wrong to send. A photo helps the planner.",
  "web.requests-copy.requestsCopy.creating":
    "Sending your request · Keep this page open",
  "web.requests-copy.requestsCopy.uploading": "photo",
  "web.requests-copy.requestsCopy.uploading.2": "photos",
  "web.requests-copy.requestsCopy.uploading.3":
    "Uploading {value} · {uploadedText} · Keep this page open",
  "web.requests-copy.requestsCopy.finding": "Finding this label…",
  "web.requests-copy.requestsCopy.tryAgain": "Try again",
  "web.requests-copy.requestsCopy.sentTitle": "Request sent",
  "web.requests-copy.requestsCopy.sentBody":
    "A planner at {site} will look at it. This link shows what they decide.",
  "web.requests-copy.requestsCopy.keepLink": "Keep this link",
  "web.requests-copy.requestsCopy.copyLink": "Copy link",
  "web.requests-copy.requestsCopy.anyoneWithLink":
    "Anyone with this link can see this page.",
  "web.requests-copy.requestsCopy.reportAnother": "Report another problem",
  "web.requests-copy.requestsCopy.noConnection":
    "Couldn’t send. No connection.",
  "web.requests-copy.requestsCopy.serverError":
    "Couldn’t send. Hum had a problem.",
  "web.requests-copy.requestsCopy.browserKeeps":
    "A phone browser can’t keep it for later. The Hum app can. Keep this page open and try again.",
  "web.requests-copy.requestsCopy.deviceLimitTitle": "request",
  "web.requests-copy.requestsCopy.deviceLimitTitle.2":
    "This phone has sent {countText} in the last hour",
  "web.requests-copy.requestsCopy.deviceLimitBody":
    "That’s this site’s limit for one phone right now. Your words and photos are still here. You can send from {time}.",
  "web.requests-copy.requestsCopy.networkLimitTitle":
    "This network has sent a lot of requests",
  "web.requests-copy.requestsCopy.networkLimitBody":
    "Your words and photos are still here. You can send from {time}.",
  "web.requests-copy.requestsCopy.urgentShort":
    "Urgent or unsafe? Tell your supervisor now.",
  "web.requests-copy.requestsCopy.tooManyPhotos": "photo",
  "web.requests-copy.requestsCopy.tooManyPhotos.2":
    "This site allows {countText} per request. You picked {picked}, so Hum kept the first {kept}. Remove one to add another.",
  "web.requests-copy.requestsCopy.photoLimitReached": "photo",
  "web.requests-copy.requestsCopy.photoLimitReached.2":
    "This site allows {countText} per request. Remove one to add another.",
  "web.requests-copy.requestsCopy.fileTooLarge":
    "A photo is larger than this site takes ({size}). Remove it, then send.",
  "web.requests-copy.requestsCopy.invalid":
    "Hum couldn’t read this request. Check what you wrote, then send.",
  "web.requests-copy.requestsCopy.signInTitle": "Sign in to report a problem",
  "web.requests-copy.requestsCopy.signInBody":
    "This site takes requests from its people only.",
  "web.requests-copy.requestsCopy.signIn": "Sign in",
  "web.requests-copy.requestsCopy.signInHelp":
    "No account? Ask your supervisor or the site’s admin to add you.",
  "web.requests-copy.requestsCopy.pausedTitle":
    "Requests from this label are paused",
  "web.requests-copy.requestsCopy.pausedBody":
    "An admin at {site} has paused this label for now. To report a problem with {place}, tell your supervisor or the maintenance team.",
  "web.requests-copy.requestsCopy.pausedOther":
    "Other labels at this site still work.",
  "web.requests-copy.requestsCopy.labelLimitTitle":
    "This label has had a lot of requests",
  "web.requests-copy.requestsCopy.labelLimitBody":
    "It’s had {limit} in the last hour. That’s this site’s limit for one label right now. Someone has probably reported this already. You can send yours from {time}.",
  "web.requests-copy.requestsCopy.urgent":
    "Urgent or unsafe? Tell your supervisor now. Don’t wait for this page.",
  "web.requests-copy.requestsCopy.noAccessTitle":
    "You don’t have access to this site",
  "web.requests-copy.requestsCopy.noAccessBody":
    "This label belongs to a site that takes requests only from its people.",
  "web.requests-copy.requestsCopy.openMySite": "Open my site",
  "web.requests-copy.requestsCopy.unknownTitle":
    "Hum doesn’t know this label yet",
  "web.requests-copy.requestsCopy.unknownBody":
    "If it was printed recently on a device with no signal, it opens once that device syncs.",
  "web.requests-copy.requestsCopy.lookupFailedTitle":
    "Couldn’t open this label",
  "web.requests-copy.requestsCopy.lookupOffline":
    "No connection. Check your signal, then try again.",
  "web.requests-copy.requestsCopy.lookupError":
    "Hum had a problem. Try again in a moment.",
  "web.requests-copy.requestsCopy.requestAbout": "Your request about",
  "web.requests-copy.requestsCopy.states.sent": "Sent",
  "web.requests-copy.requestsCopy.states.approved": "Approved",
  "web.requests-copy.requestsCopy.states.merged": "Merged",
  "web.requests-copy.requestsCopy.states.rejected": "Rejected",
  "web.requests-copy.requestsCopy.headline.sent":
    "A planner will look at your request.",
  "web.requests-copy.requestsCopy.headline.approved":
    "A planner approved your request.",
  "web.requests-copy.requestsCopy.headline.merged":
    "Added to work already planned.",
  "web.requests-copy.requestsCopy.headline.rejected":
    "A planner rejected your request, with this reason:",
  "web.requests-copy.requestsCopy.workStatus": "Work status",
  "web.requests-copy.requestsCopy.rejectedAt": "Rejected {when} · {site} time",
  "web.requests-copy.requestsCopy.reportAgain":
    "Still happening? Report it again",
  "web.requests-copy.requestsCopy.youWrote": "What you wrote",
  "web.requests-copy.requestsCopy.notApplied": "Not applied",
  "web.requests-copy.requestsCopy.needsReview": "Needs review",
  "web.requests-copy.requestsCopy.whatYouEntered": "You entered",
  "web.requests-copy.requestsCopy.enteredPhoto": "A photo",
  "web.requests-copy.requestsCopy.enteredRecording": "A recording",
  "web.requests-copy.requestsCopy.copyText": "Copy what you entered",
  "web.requests-copy.requestsCopy.correctAndResend": "Correct and resend",
  "web.requests-copy.requestsCopy.resend": "Resend",
  "web.requests-copy.requestsCopy.cancel": "Cancel",
  "web.requests-copy.requestsCopy.discard": "Discard",
  "web.requests-copy.requestsCopy.discarded":
    "Change discarded. Hum kept what it has.",
  "web.requests-copy.requestsCopy.resent": "Sent again. Hum applied it.",
  "web.requests-copy.requestsCopy.actionFailed":
    "Hum couldn’t do that. Check your connection and try again.",
  "web.requests-copy.requestsCopy.emailLabel": "Email for updates",
  "web.requests-copy.requestsCopy.optional": "Optional",
  "web.requests-copy.requestsCopy.emailHint": "Your email",
  "web.requests-copy.requestsCopy.emailHelper":
    "Hum emails you when your request changes, and nothing else.",
  "web.requests-copy.requestsCopy.emailBad":
    "That doesn’t look like an email address. Check it, or leave it blank.",
  "web.requests-copy.requestsCopy.updatesAlsoGoTo": "Updates also go to",
  "web.requests-copy.requestsCopy.stopEmailsTitle":
    "Stop emails about this request?",
  "web.requests-copy.requestsCopy.stopEmailsBody":
    "You can still check your request on this page.",
  "web.requests-copy.requestsCopy.stopEmails": "Stop emails",
  "web.requests-copy.requestsCopy.emailsStoppedTitle": "Emails stopped",
  "web.requests-copy.requestsCopy.emailsStoppedBody":
    "Hum won’t email you about this request again. You can still check it on this page.",
  "web.requests-copy.requestsCopy.sendNewRequest":
    "If something has changed, send a new request.",
  "web.requests-copy.requestsCopy.sendNewRequestLink": "New request for {name}",
  "web.requests-copy.requestsCopy.notSavedAt": "Not saved · {at}",
  "web.requests-copy.requestsCopy.notAppliedCount": "{count} · newest first",
  "web.requests-copy.requestsCopy.refusalPrivate":
    "Only you see this. Discard keeps the request as it is.",
  "web.requests-copy.requestsCopy.refusalLeavesChange":
    "Leaving this page discards the change.",
  "web.requests-copy.requestsCopy.copied": "Copied",
  "web.requests-copy.requestsCopy.refusedText":
    "Hum didn’t apply this: the text must be 1 to 2,000 characters.",
  "web.requests-copy.requestsCopy.refusedDecided":
    "Hum didn’t apply this: the request was already decided, so it no longer changes.",
  "web.requests-copy.requestsCopy.refusedRole":
    "Hum didn’t apply this: your role no longer allows this change.",
  "web.requests-copy.requestsCopy.refusedGone":
    "Hum didn’t apply this: the request is no longer there.",
  "web.requests-copy.requestsCopy.refusedOther":
    "Hum didn’t apply this change.",
  "web.requests-copy.requestsCopy.photos": "Photos",
  "web.requests-copy.requestsCopy.photoUploading": "Photo still uploading",
  "web.requests-copy.requestsCopy.photoOf": "Photo {n} of {total}",
  "web.requests-copy.requestsCopy.timeline": "What’s happened",
  "web.requests-copy.requestsCopy.timesAre": "Times are {site} local time.",
  "web.requests-copy.requestsCopy.statusLoading": "Loading your request",
  "web.requests-copy.requestsCopy.notFoundTitle": "Hum can’t find this request",
  "web.requests-copy.requestsCopy.notFoundBody":
    "Check the link is complete. A request link is the whole address you copied.",
  "web.requests-copy.requestsCopy.statusFailedTitle":
    "Couldn’t load this request",
  "web.requests.TriagePage.BoardSwitch.label": "Week",
  "web.requests.TriagePage.BoardSwitch.aria-label": "Planner’s week",
  "web.requests.TriagePage.RequestAssetMeta": "Crit {level}",
  "web.requests.TriagePage.RequestAssetMeta.2": "Not scored",
  "web.requests.TriagePage.RequestCard": "AI · {urgencyLabels}",
  "web.requests.TriagePage.RequestSheet": "AI",
  "web.requests.TriagePage.RequestSheet.2":
    "{workOrderStatusLabels} · Priority {priority}",
  "web.requests.photo.preparePhoto.name": "Photo",
  "web.review-undo.reviewUndoCopy.note": "Kept as note · fields unchanged",
  "web.review-undo.reviewUndoCopy.accepted":
    "Accepted · applies as {author}’s change",
  "web.review-undo.reviewUndoCopy.rejected": "Rejected · {reason}",
  "web.schedule-copy.scheduleCopy.crewsAndShifts": "Crews & shifts",
  "web.schedule-copy.scheduleCopy.trayHelp":
    "Shifts, rotations and crews for this site",
  "web.schedule-copy.scheduleCopy.scope":
    "Shifts and crews belong to {site}. Planners schedule work to a day and shift.",
  "web.schedule-copy.scheduleCopy.timeZone": "Site time zone: {zone}",
  "web.schedule-copy.scheduleCopy.shifts": "Shifts",
  "web.schedule-copy.scheduleCopy.crews": "Crews",
  "web.schedule-copy.scheduleCopy.archived": "Archived",
  "web.schedule-copy.scheduleCopy.addShift": "Add shift",
  "web.schedule-copy.scheduleCopy.addCrew": "Add crew",
  "web.schedule-copy.scheduleCopy.edit": "Edit",
  "web.schedule-copy.scheduleCopy.archive": "Archive",
  "web.schedule-copy.scheduleCopy.restore": "Restore",
  "web.schedule-copy.scheduleCopy.noShifts": "No shifts yet",
  "web.schedule-copy.scheduleCopy.noShiftsBody":
    "Add the site’s shifts so planners can schedule work to them.",
  "web.schedule-copy.scheduleCopy.noCrews": "No crews yet",
  "web.schedule-copy.scheduleCopy.noCrewsBody":
    "Group the people who work together, with the shift they work.",
  "web.schedule-copy.scheduleCopy.readOnly":
    "Only a planner, supervisor, manager or admin changes crews and shifts.",
  "web.schedule-copy.scheduleCopy.takesEffect": "Takes effect {day}",
  "web.schedule-copy.scheduleCopy.previewLabel": "{name}: the next 14 days",
  "web.schedule-copy.scheduleCopy.previousWeek": "Previous week",
  "web.schedule-copy.scheduleCopy.nextWeek": "Next week",
  "web.schedule-copy.scheduleCopy.works": "On",
  "web.schedule-copy.scheduleCopy.off": "Off",
  "web.schedule-copy.scheduleCopy.repeats": "Repeats",
  "web.schedule-copy.scheduleCopy.dayState": "on shift",
  "web.schedule-copy.scheduleCopy.dayState.2": "off shift",
  "web.schedule-copy.scheduleCopy.dayState.3": ", the pattern starts again",
  "web.schedule-copy.scheduleCopy.defaultShift": "Default shift: {name}",
  "web.schedule-copy.scheduleCopy.noDefaultShift": "No default shift",
  "web.schedule-copy.scheduleCopy.members": "1 member",
  "web.schedule-copy.scheduleCopy.members.2": "{n} members",
  "web.schedule-copy.scheduleCopy.noMembers": "No members yet",
  "web.schedule-copy.scheduleCopy.shiftTitleNew": "Add shift",
  "web.schedule-copy.scheduleCopy.shiftTitleEdit": "Edit {name}",
  "web.schedule-copy.scheduleCopy.shiftIntro":
    "Times are the site’s. A shift that ends before it starts ends the next day.",
  "web.schedule-copy.scheduleCopy.crewTitleNew": "Add crew",
  "web.schedule-copy.scheduleCopy.crewTitleEdit": "Edit {name}",
  "web.schedule-copy.scheduleCopy.crewIntro":
    "Members are people at this site who start and complete work.",
  "web.schedule-copy.scheduleCopy.name": "Name",
  "web.schedule-copy.scheduleCopy.starts": "Starts",
  "web.schedule-copy.scheduleCopy.ends": "Ends",
  "web.schedule-copy.scheduleCopy.rotation": "Rotation",
  "web.schedule-copy.scheduleCopy.weekly": "Same days each week",
  "web.schedule-copy.scheduleCopy.cycle": "Repeating cycle",
  "web.schedule-copy.scheduleCopy.days": "Days",
  "web.schedule-copy.scheduleCopy.cycleDays": "Cycle",
  "web.schedule-copy.scheduleCopy.cycleHelp":
    "Each day from the day it takes effect, then the cycle repeats. Weekends count.",
  "web.schedule-copy.scheduleCopy.cycleDay": "Day {n}",
  "web.schedule-copy.scheduleCopy.addDay": "Add a day",
  "web.schedule-copy.scheduleCopy.removeDay": "Remove the last day",
  "web.schedule-copy.scheduleCopy.effectiveOn": "Takes effect",
  "web.schedule-copy.scheduleCopy.shift": "Default shift",
  "web.schedule-copy.scheduleCopy.none": "None",
  "web.schedule-copy.scheduleCopy.membersLabel": "Members",
  "web.schedule-copy.scheduleCopy.leadsLabel": "Crew leads",
  "web.schedule-copy.scheduleCopy.leadsHelp":
    "Pick from members with the Team lead role here. Leading a crew gives no extra permission.",
  "web.schedule-copy.scheduleCopy.noLeadChoices":
    "No member of this crew has the Team lead role here.",
  "web.schedule-copy.scheduleCopy.leadIneligible":
    "Can’t lead now: not an active Team lead here.",
  "web.schedule-copy.scheduleCopy.leadGone": "Someone no longer at this site",
  "web.schedule-copy.scheduleCopy.cancel": "Cancel",
  "web.schedule-copy.scheduleCopy.save": "Save",
  "web.schedule-copy.scheduleCopy.saving": "Saving…",
  "web.schedule-copy.scheduleCopy.saved": "{name} saved.",
  "web.schedule-copy.scheduleCopy.archivedToast": "{name} archived.",
  "web.schedule-copy.scheduleCopy.restoredToast": "{name} restored.",
  "web.schedule-copy.scheduleCopy.problems.name_blank": "Give it a name.",
  "web.schedule-copy.scheduleCopy.problems.name_too_long":
    "Use 80 characters or fewer.",
  "web.schedule-copy.scheduleCopy.problems.time": "Give a time like 06:00.",
  "web.schedule-copy.scheduleCopy.problems.same_time":
    "A shift can’t end when it starts.",
  "web.schedule-copy.scheduleCopy.problems.no_days": "Pick at least one day.",
  "web.schedule-copy.scheduleCopy.problems.cycle_length":
    "A cycle is 2 to 28 days.",
  "web.schedule-copy.scheduleCopy.problems.no_on_day":
    "Mark at least one day on.",
  "web.schedule-copy.scheduleCopy.problems.not_day":
    "Give the day it takes effect.",
  "web.schedule-copy.scheduleCopy.problems.duplicate":
    "Each person can be on a crew once.",
  "web.schedule-copy.scheduleCopy.problems.name_taken":
    "This site already has one with that name.",
  "web.schedule-copy.scheduleCopy.problems.member_invalid":
    "Someone picked can’t work at this site any more. Take them off and save again.",
  "web.schedule-copy.scheduleCopy.problems.lead_duplicate":
    "Each person can lead a crew once.",
  "web.schedule-copy.scheduleCopy.problems.lead_invalid":
    "Someone picked can’t lead this crew. A crew lead is a member with the Team lead role here. Untick them and save again.",
  "web.schedule-copy.scheduleCopy.problems.shift_invalid":
    "That shift is archived or not at this site.",
  "web.schedule-copy.scheduleCopy.problems.stale":
    "Another admin changed this since you opened it. Close and try again.",
  "web.schedule-copy.scheduleCopy.problems.refused":
    "Your role no longer allows this. Nothing was changed.",
  "web.schedule-copy.scheduleCopy.problems.noConnection":
    "No connection. Nothing is saved until Hum answers.",
  "web.schedule-copy.scheduleCopy.problems.other":
    "Hum couldn’t save this. Try again.",
  "web.schedule-copy.scheduleCopy.loading": "Loading crews and shifts",
  "web.schedule-copy.scheduleCopy.loadFailed": "Couldn’t load crews and shifts",
  "web.schedule-copy.scheduleCopy.loadOfflineBody":
    "Connect to Hum to load crews and shifts.",
  "web.schedule-copy.scheduleCopy.offlineBody":
    "Connect to change crews and shifts. You can still read them here.",
  "web.shell-model.modules.home": "Home",
  "web.shell-model.modules.label": "Work orders",
  "web.shell-model.modules.label.2": "PMs",
  "web.shell-model.modules.label.3": "Assets",
  "web.shell-model.modules.label.4": "Parts",
  "web.shell-model.modules.label.5": "Reports",
  "web.shell-model.moduleTooltip.badge": "Coming later",
  "web.shell-model.moduleTooltip.body":
    "{label} will be added in a later version. Sites, locations, assets, and people are ready now.",
  "web.shell-model.laterMessages.manage":
    "The Manage menu is coming in a later version.",
  "web.shell-model.syncPill.text": "Saved on device",
  "web.shell-model.syncPill.text.2": "Queued · {countText}",
  "web.shell-model.syncPill.text.3": "Uploading · {done} of {total}",
  "web.shell-model.syncPill.text.4": "Synced",
  "web.shell-model.syncPill.text.5": "needs",
  "web.shell-model.syncPill.text.6": "need",
  "web.shell-model.syncPill.text.7": "{countText} {value} review",
  "web.shell-model.copy.modulesNav": "Modules",
  "web.shell-model.copy.hum": "Hum",
  "web.shell-model.copy.siteBadgeLabel": "Site {code}, {name}",
  "web.shell-model.copy.manage": "Manage",
  "web.shell-model.copy.settings": "Settings",
  "web.shell-model.copy.accountLabel": "Your account, {name}",
  "web.shell-model.copy.signOut": "Sign out",
  "web.shell-model.copy.dismiss": "Dismiss",
  "web.shell-model.copy.commandMenu": "Command menu",
  "web.shell-model.copy.searchAndCommands": "Search and commands",
  "web.shell-model.copy.assets": "Assets",
  "web.shell-model.copy.clearFilter": "Clear filter",
  "web.shell-model.copy.breadcrumb": "Breadcrumb",
  "web.shell-model.copy.syncLabel": "Sync status: ",
  "web.shell-model.copy.noConnection": "No connection",
  "web.shell-model.copy.conflictInbox": "Conflict Inbox",
  "web.shell-model.copy.more": "More",
  "web.shell-model.copy.onShift": "{count} on shift",
  "web.shell-model.copy.signedInAs": "Signed in as {name}",
  "web.command-menu-model.label.requestTriage": "Request triage",
  "web.command-menu-model.label.notificationSettings": "Notification settings",
  "web.command-menu-model.aliases.workOrders": "work jobs orders wo",
  "web.command-menu-model.aliases.requestTriage": "requests triage intake",
  "web.command-menu-model.aliases.week": "week schedule crews shifts capacity",
  "web.command-menu-model.aliases.pms":
    "maintenance preventive inspections routes",
  "web.command-menu-model.aliases.parts": "stock inventory spares stores bins",
  "web.command-menu-model.aliases.purchases":
    "purchase requests orders vendors procurement",
  "web.command-menu-model.aliases.reports": "compliance performance metrics",
  "web.command-menu-model.aliases.assets": "assets equipment locations",
  "web.command-menu-model.aliases.notifications":
    "notifications alerts mentions",
  "web.command-menu-model.aliases.conflictInbox":
    "conflict clashes sync review refusals",
  "web.command-menu-model.aliases.notificationSettings":
    "notifications alerts settings preferences email",
  "web.command-menu-model.group.goTo": "Go to",
  "web.command-menu-model.group.settings": "Settings",
  "web.command-menu-model.searchLabel": "Search commands",
  "web.command-menu-model.placeholder": "Find a command…",
  "web.command-menu-model.scope": "Commands at {siteName}",
  "web.command-menu-model.empty": "No commands available.",
  "web.command-menu-model.noMatches": "No matching commands.",
  "web.command-menu-model.tryAnother": "Try another word.",
  "web.command-menu-model.unavailable":
    "That command is no longer available here.",
  "web.command-menu-model.ctrlKey": "Ctrl+K",
  "web.site-fields.timeZoneOptions.options.detail": "UTC",
  "web.sites-copy.sites": "site",
  "web.sites-copy.sites.2": "sites",
  "web.sites-copy.sitesCopy.switchSite": "Switch site",
  "web.sites-copy.sitesCopy.findSite": "Find a site",
  "web.sites-copy.sitesCopy.yourSites": "Your sites · {n}",
  "web.sites-copy.sitesCopy.noSiteMatches": "No results for “{query}”",
  "web.sites-copy.sitesCopy.resetSearch": "Reset search",
  "web.sites-copy.sitesCopy.manageSites": "Manage sites",
  "web.sites-copy.sitesCopy.settings": "Settings",
  "web.sites-copy.sitesCopy.settingsNav": "Settings",
  "web.sites-copy.sitesCopy.you": "You",
  "web.sites-copy.sitesCopy.yourProfile": "Your profile",
  "web.sites-copy.sitesCopy.profileLater":
    "Your profile is coming in a later version.",
  "web.sites-copy.sitesCopy.sites": "Sites",
  "web.sites-copy.sitesCopy.sitesIntro":
    "Each site keeps its own assets, people, time zone and currency.",
  "web.sites-copy.sitesCopy.openSettingsTray": "Open settings",
  "web.sites-copy.sitesCopy.closeSettingsTray": "Close settings",
  "web.sites-copy.sitesCopy.columns.code": "Code",
  "web.sites-copy.sitesCopy.columns.name": "Name",
  "web.sites-copy.sitesCopy.columns.timeZone": "Time zone",
  "web.sites-copy.sitesCopy.columns.currency": "Currency",
  "web.sites-copy.sitesCopy.columns.people": "People",
  "web.sites-copy.sitesCopy.current": "Current",
  "web.sites-copy.sitesCopy.createdToday": "Created today",
  "web.sites-copy.sitesCopy.currentSite": "Current site",
  "web.sites-copy.sitesCopy.created": "Created {day} by {by}",
  "web.sites-copy.sitesCopy.created.2": "Created {day}",
  "web.sites-copy.sitesCopy.today": "today",
  "web.sites-copy.sitesCopy.editSite": "Edit site",
  "web.sites-copy.sitesCopy.newSite": "New site",
  "web.sites-copy.sitesCopy.siteDetails": "{name} details",
  "web.sites-copy.sitesCopy.closeDetails": "Close details",
  "web.sites-copy.sitesCopy.rows.shortCode": "Short code",
  "web.sites-copy.sitesCopy.rows.timeZone": "Time zone",
  "web.sites-copy.sitesCopy.rows.currency": "Currency",
  "web.sites-copy.sitesCopy.rows.people": "People",
  "web.sites-copy.sitesCopy.rows.yourRole": "Your role",
  "web.sites-copy.sitesCopy.emptySite":
    "No assets yet. Switch to {name} from the site badge to add its first locations and assets.",
  "web.sites-copy.sitesCopy.onlySiteTitle": "{name} is your only site.",
  "web.sites-copy.sitesCopy.onlySiteBody":
    "Add a site when you run more than one plant. Each site keeps its own assets, people, time zone and currency.",
  "web.sites-copy.sitesCopy.loading": "Loading sites",
  "web.sites-copy.sitesCopy.loadNoConnection":
    "Sites need a connection to load. Check Wi-Fi or the network, then try again.",
  "web.sites-copy.sitesCopy.newSiteTitle": "New site",
  "web.sites-copy.sitesCopy.newSiteIntro":
    "One plant or facility in {organisation}. It keeps its own assets, people, time zone and currency.",
  "web.sites-copy.sitesCopy.editSiteTitle": "Edit site",
  "web.sites-copy.sitesCopy.name": "Name",
  "web.sites-copy.sitesCopy.codePreview": "Site badge preview: {code}",
  "web.sites-copy.sitesCopy.timeZoneHelp":
    "Due dates and reports at this site use this time zone.",
  "web.sites-copy.sitesCopy.currencyHelp":
    "Costs at this site are recorded in this currency.",
  "web.sites-copy.sitesCopy.adminFooter": "You’ll be the Admin of this site.",
  "web.sites-copy.sitesCopy.cancel": "Cancel",
  "web.sites-copy.sitesCopy.close": "Close",
  "web.sites-copy.sitesCopy.createSite": "Create site",
  "web.sites-copy.sitesCopy.creatingSite": "Creating site…",
  "web.sites-copy.sitesCopy.saveChanges": "Save changes",
  "web.sites-copy.sitesCopy.saving": "Saving…",
  "web.sites-copy.sitesCopy.offlineTitle": "No connection.",
  "web.sites-copy.sitesCopy.offlineBody": "Sites need a connection to change.",
  "web.sites-copy.sitesCopy.nothingToSave": "Nothing to save yet.",
  "web.sites-copy.sitesCopy.codeTaken": "another site",
  "web.sites-copy.sitesCopy.codeTaken.2":
    "{code} is already used by {value}. Choose another code.",
  "web.sites-copy.sitesCopy.refusedTitle": "Your roles changed",
  "web.sites-copy.sitesCopy.refusedBody":
    "Your roles at {site} no longer let you {action}. Nothing was changed. This screen now shows what you can do.",
  "web.sites-copy.sitesCopy.refusedCreate": "add sites",
  "web.sites-copy.sitesCopy.refusedEdit": "edit this site",
  "web.sites-copy.sitesCopy.ok": "OK",
  "web.sites-copy.sitesCopy.chooseTitle": "Choose a site",
  "web.sites-copy.sitesCopy.chooseBody":
    "You belong to {n} sites at {organisation}. You can switch later from the site code in the dock.",
  "web.sites-copy.sitesCopy.lastOpened": "Last opened",
  "web.triage-copy.triageCopy.requests": "Requests",
  "web.triage-copy.triageCopy.workOrders": "Work orders",
  "web.triage-copy.triageCopy.switchLabel": "Requests or work orders",
  "web.triage-copy.triageCopy.queueLabel": "Requests waiting at {site}",
  "web.triage-copy.triageCopy.openQueue": "Open the request queue",
  "web.triage-copy.triageCopy.closeQueue": "Close the request queue",
  "web.triage-copy.triageCopy.queueButton": "Requests {n}",
  "web.triage-copy.triageCopy.search": "Find a request",
  "web.triage-copy.triageCopy.searchLabel": "Find a request by place or words",
  "web.triage-copy.triageCopy.waiting": "{n} waiting",
  "web.triage-copy.triageCopy.footer": "Oldest first · {n} waiting",
  "web.triage-copy.triageCopy.suggestedFooter":
    "By urgency, then oldest · {n} waiting",
  "web.triage-copy.triageCopy.likelyDuplicate": "Likely {code}",
  "web.triage-copy.triageCopy.allFilter": "All {n}",
  "web.triage-copy.triageCopy.filtersLabel": "Show requests",
  "web.triage-copy.triageCopy.likelyFilter": "Likely duplicate {n}",
  "web.triage-copy.triageCopy.suggestion": "Hum’s suggestion",
  "web.triage-copy.triageCopy.suggestionHelp":
    "Nothing changes until you decide.",
  "web.triage-copy.triageCopy.why": "Why: {reason}",
  "web.triage-copy.triageCopy.requestSource": "Request text",
  "web.triage-copy.triageCopy.humsMatch": "AI · Hum’s match",
  "web.triage-copy.triageCopy.beforeToday": "Before today",
  "web.triage-copy.triageCopy.today": "Today",
  "web.triage-copy.triageCopy.oldest": "oldest {age}",
  "web.triage-copy.triageCopy.photos": "No photo",
  "web.triage-copy.triageCopy.photos.2": "1 photo",
  "web.triage-copy.triageCopy.photos.3": "{n} photos",
  "web.triage-copy.triageCopy.openWork": "Open work {code}",
  "web.triage-copy.triageCopy.emptyTitle": "No requests waiting",
  "web.triage-copy.triageCopy.emptyBody":
    "New ones show up here within seconds of being sent.",
  "web.triage-copy.triageCopy.decidedLine":
    "Approved {a} · Merged {m} · Rejected {r}",
  "web.triage-copy.triageCopy.noMatches": "No waiting requests match “{q}”.",
  "web.triage-copy.triageCopy.resetSearch": "Reset search",
  "web.triage-copy.triageCopy.loading": "Loading requests",
  "web.triage-copy.triageCopy.loadFailedTitleV2": "Couldn’t load requests",
  "web.triage-copy.triageCopy.loadFailedBody":
    "Hum couldn’t reach the request list. Your filters are kept.",
  "web.triage-copy.triageCopy.loadOfflineBody":
    "Connect to Hum to load requests.",
  "web.triage-copy.triageCopy.stillFailing":
    "Still not loading. Check the status bar, or tell your admin.",
  "web.triage-copy.triageCopy.lastUpdated": "Last updated {at}",
  "web.triage-copy.triageCopy.states.sent": "Sent",
  "web.triage-copy.triageCopy.states.approved": "Approved",
  "web.triage-copy.triageCopy.states.merged": "Merged",
  "web.triage-copy.triageCopy.states.rejected": "Rejected",
  "web.triage-copy.triageCopy.waitingSince":
    "Waiting for triage · sent {at}, {ago}",
  "web.triage-copy.triageCopy.requesterSees":
    "The requester sees the request’s state, and the work order’s status, on their link. Nothing is sent to them.",
  "web.triage-copy.triageCopy.photo": "Photo {n}",
  "web.triage-copy.triageCopy.openPhoto": "Open photo {n}",
  "web.triage-copy.triageCopy.photoWaiting": "Photo still uploading",
  "web.triage-copy.triageCopy.approve": "Approve into work order",
  "web.triage-copy.triageCopy.merge": "Merge…",
  "web.triage-copy.triageCopy.reject": "Reject…",
  "web.triage-copy.triageCopy.cancel": "Cancel",
  "web.triage-copy.triageCopy.approveTitle": "Approve into a work order",
  "web.triage-copy.triageCopy.title": "Title",
  "web.triage-copy.triageCopy.titleHelp":
    "From the request’s words. The full request stays on the work order.",
  "web.triage-copy.triageCopy.workType": "Work type",
  "web.triage-copy.triageCopy.urgency": "Urgency",
  "web.triage-copy.triageCopy.urgencyRequired": "Pick an urgency to approve.",
  "web.triage-copy.triageCopy.priorityLine":
    "Priority {p} · Crit {level} with {urgency} urgency.",
  "web.triage-copy.triageCopy.finishLine": "Finish within {within}, by {by}.",
  "web.triage-copy.triageCopy.openWorkNote":
    "{asset} already has open work, {code} ({status}, Priority {p}). Approving makes a second work order on it. If it is the same problem, merge instead.",
  "web.triage-copy.triageCopy.startsToPlan":
    "The new work order starts as To plan. Nothing is saved until you approve.",
  "web.triage-copy.triageCopy.approveAndCreate":
    "Approve and create work order",
  "web.triage-copy.triageCopy.titleBlank": "Give the work order a title.",
  "web.triage-copy.triageCopy.titleTooLong": "Use 200 characters or fewer.",
  "web.triage-copy.triageCopy.mergeTitle": "Merge into a work order",
  "web.triage-copy.triageCopy.mergeSearch": "Find an open work order",
  "web.triage-copy.triageCopy.mergeSearchLabel":
    "Find an open work order by code or title",
  "web.triage-copy.triageCopy.onThisAsset": "Open work on this asset",
  "web.triage-copy.triageCopy.otherOpen": "Other open work",
  "web.triage-copy.triageCopy.noOpenWork": "No open work orders match.",
  "web.triage-copy.triageCopy.mergeNote":
    "{code} keeps Priority {p}. Merging doesn’t change its priority or schedule.",
  "web.triage-copy.triageCopy.mergeInto": "Merge into {code}",
  "web.triage-copy.triageCopy.mergePair": "Merge 2 requests into {code}",
  "web.triage-copy.triageCopy.mergeRelated": "Also merge the {at} request",
  "web.triage-copy.triageCopy.relatedUnavailable":
    "The related request is no longer waiting. You can still merge this request.",
  "web.triage-copy.triageCopy.pickTarget": "Pick the work order to merge into.",
  "web.triage-copy.triageCopy.rejectTitle": "Reject the request",
  "web.triage-copy.triageCopy.reasonLabel": "Reason the requester sees",
  "web.triage-copy.triageCopy.reasonBlank":
    "Write a reason to reject. The requester sees it on their link.",
  "web.triage-copy.triageCopy.reasonTooLong": "Use 500 characters or fewer.",
  "web.triage-copy.triageCopy.starters": "Starters",
  "web.triage-copy.triageCopy.preview": "What the requester sees",
  "web.triage-copy.triageCopy.rejectRequest": "Reject request",
  "web.triage-copy.triageCopy.approved":
    "Approved. {code} made from the {place} request, Priority {p}.",
  "web.triage-copy.triageCopy.merged":
    "Merged. The {place} request is now on {code}.",
  "web.triage-copy.triageCopy.rejected":
    "Rejected. The {place} request shows your reason on its link.",
  "web.triage-copy.triageCopy.openOrder": "Open {code}",
  "web.triage-copy.triageCopy.decidedFirst": "{who} {what} at {at}.",
  "web.triage-copy.triageCopy.decidedWhat.approved":
    "approved this request into {code}",
  "web.triage-copy.triageCopy.decidedWhat.merged":
    "merged this request into {code}",
  "web.triage-copy.triageCopy.decidedWhat.rejected": "rejected this request",
  "web.triage-copy.triageCopy.decidedNote":
    "First decision to reach Hum stands. Nothing you started was saved.",
  "web.triage-copy.triageCopy.youTyped": "What you typed",
  "web.triage-copy.triageCopy.nextRequest": "Next request",
  "web.triage-copy.triageCopy.noConnection":
    "No connection. Your reason stays in the box; decide when Hum is back. Nothing is saved or sent from this browser.",
  "web.triage-copy.triageCopy.roleChanged":
    "Your roles changed. Only a Planner triages requests.",
  "web.triage-copy.triageCopy.gone":
    "This request isn’t at this site any more.",
  "web.triage-copy.triageCopy.locked":
    "{code} is Closed or Cancelled. Pick an open work order.",
  "web.triage-copy.triageCopy.retired":
    "The asset is Retired, so it can’t take new work. Reject or merge instead.",
  "web.triage-copy.triageCopy.failed": "Hum couldn’t save that. Try again.",
  "web.triage-copy.triageCopy.lateNotSaved":
    "Hum didn’t save your choice on the {place} request. If it’s still waiting, try again.",
  "web.triage-copy.triageCopy.lateUnsure":
    "The connection dropped, so Hum can’t tell if your choice on the {place} request was saved. Check the request.",
  "web.triage-copy.triageCopy.lateGone":
    "The {place} request isn’t at this site any more, so your choice wasn’t saved.",
  "web.triage-copy.triageCopy.lateRoleChanged":
    "Your roles changed, so your choice on the {place} request wasn’t saved. Only a Planner triages requests.",
  "web.triage-copy.triageCopy.railAsset": "Asset",
  "web.triage-copy.triageCopy.railPlace": "Place",
  "web.triage-copy.triageCopy.railOpenWork": "Open work on this asset",
  "web.triage-copy.triageCopy.railWaiting": "Waiting requests on this asset",
  "web.triage-copy.triageCopy.railHistory": "Work history · 90 days",
  "web.triage-copy.triageCopy.railNone": "None",
  "web.triage-copy.triageCopy.railLabel": "Request context",
  "web.triage-model.ago": "just now",
  "web.triage-model.ago.2": "{minutes} min ago",
  "web.triage-model.ago.3": "{hours} h ago",
  "web.triage-model.ago.4": "{floor} d ago",
  "web.triage-model.decidedFirstText.who": "Someone",
  "web.triage-model.failureText": "That work order",
  "web.week-copy.weekCopy.draftWeek": "Draft week",
  "web.week-copy.weekCopy.drafting": "Drafting…",
  "web.week-copy.weekCopy.lockWeek": "Lock week…",
  "web.week-copy.weekCopy.unlockWeek": "Unlock week…",
  "web.week-copy.weekCopy.locked": "Locked",
  "web.week-copy.weekCopy.unlocked": "Unlocked",
  "web.week-copy.weekCopy.weekOptions": "Week options",
  "web.week-copy.weekCopy.scheduleChanges": "Schedule changes · {n}",
  "web.week-copy.weekCopy.proposal": "Proposal",
  "web.week-copy.weekCopy.needsConnection":
    "Locking and Draft week need a connection",
  "web.week-copy.weekCopy.cancel": "Cancel",
  "web.week-copy.weekCopy.tryAgain": "Try again",
  "web.week-copy.weekCopy.dismiss": "Dismiss",
  "web.week-copy.weekCopy.close": "Close",
  "web.week-copy.weekCopy.lockTitle": "Lock week {week}?",
  "web.week-copy.weekCopy.weekSpan": "{span} · site time, {zone}",
  "web.week-copy.weekCopy.inBaseline": "No work orders in the baseline",
  "web.week-copy.weekCopy.inBaseline.2": "work order",
  "web.week-copy.weekCopy.inBaseline.3": "work orders",
  "web.week-copy.weekCopy.inBaseline.4": "{n} {value} in the baseline",
  "web.week-copy.weekCopy.crewsHours": "crew",
  "web.week-copy.weekCopy.crewsHours.2": "crews",
  "web.week-copy.weekCopy.leftInBacklogCount": "{n} left in the backlog",
  "web.week-copy.weekCopy.lockBody":
    "Hum measures schedule compliance and break-in work against this baseline. You can still move work; each move asks for a reason.",
  "web.week-copy.weekCopy.lockNote":
    "Locking needs a connection. Work done offline is never made late by a lock.",
  "web.week-copy.weekCopy.emptyBaselineNote":
    "Compliance shows no percentage until the baseline has work.",
  "web.week-copy.weekCopy.lockAction": "Lock week",
  "web.week-copy.weekCopy.locking": "Locking…",
  "web.week-copy.weekCopy.lockFailed":
    "Couldn’t lock the week. Nothing changed.",
  "web.week-copy.weekCopy.unlockTitle": "Unlock week {week}?",
  "web.week-copy.weekCopy.unlockBody":
    "The baseline from {lockedAt} and its history stay. Hum keeps reporting against it until you lock again.",
  "web.week-copy.weekCopy.reasonLabel": "Reason",
  "web.week-copy.weekCopy.unlockReasonMissing": "Add a reason to unlock.",
  "web.week-copy.weekCopy.keepLocked": "Keep locked",
  "web.week-copy.weekCopy.unlockAction": "Unlock week",
  "web.week-copy.weekCopy.unlocking": "Unlocking…",
  "web.week-copy.weekCopy.unlockFailed":
    "Couldn’t unlock the week. Nothing changed.",
  "web.week-copy.weekCopy.bandLabel": "Week reports",
  "web.week-copy.weekCopy.compliance": "Schedule compliance",
  "web.week-copy.weekCopy.complianceQualifier":
    "baseline work orders complete · {percent}%",
  "web.week-copy.weekCopy.noBaselineWork": "No work in the baseline",
  "web.week-copy.weekCopy.breakInWork": "Break-in work",
  "web.week-copy.weekCopy.breakInQualifier": "done outside the baseline",
  "web.week-copy.weekCopy.baseline": "Baseline",
  "web.week-copy.weekCopy.baselineNumber": "Baseline {number}",
  "web.week-copy.weekCopy.lockedBy": "Locked {at} by {name}",
  "web.week-copy.weekCopy.unlockedBy": "Unlocked {at} by {name}",
  "web.week-copy.weekCopy.bandFailed": "Couldn’t load the week’s reports",
  "web.week-copy.weekCopy.breakIn": "Break-in",
  "web.week-copy.weekCopy.breakInName": "break-in work",
  "web.week-copy.weekCopy.changeReasonLabel": "Reason for the change",
  "web.week-copy.weekCopy.changeReasonHelper": "The baseline stays as it was.",
  "web.week-copy.weekCopy.changeReasonMissing": "Add a reason for the change.",
  "web.week-copy.weekCopy.notInBaseline":
    "Not in the baseline · counts as break-in work when it’s done this week",
  "web.week-copy.weekCopy.changesSubtitle":
    "Week {week} · {site} · site time, {zone}",
  "web.week-copy.weekCopy.baselines": "Baselines",
  "web.week-copy.weekCopy.currentBaseline": "Baseline {number} · Current",
  "web.week-copy.weekCopy.complete": "{done} / {total} complete",
  "web.week-copy.weekCopy.changesSince": "Changes since baseline {number}",
  "web.week-copy.weekCopy.changesDuring":
    "Changes during baseline {number} · {countText}",
  "web.week-copy.weekCopy.backlog": "Backlog",
  "web.week-copy.weekCopy.byRule": "Automation rule · {name} · {at}",
  "web.week-copy.weekCopy.reasonLine": "Reason: {reason}",
  "web.week-copy.weekCopy.noChanges": "No changes since the lock.",
  "web.week-copy.weekCopy.changesFailed": "Couldn’t load schedule changes.",
  "web.week-copy.weekCopy.draftingRow": "Hum is drafting week {week}…",
  "web.week-copy.weekCopy.keepPlanning": "You can keep planning by hand.",
  "web.week-copy.weekCopy.stopDrafting": "Stop drafting",
  "web.week-copy.weekCopy.nothingToDraft":
    "Nothing to draft · no Planned work orders are waiting",
  "web.week-copy.weekCopy.draftFailed": "Draft failed",
  "web.week-copy.weekCopy.draftFailedBody":
    "Nothing changed on the week, and planning by hand still works.",
  "web.week-copy.weekCopy.draftNote.summary":
    "Confirm to schedule. Hum rechecks each placement.",
  "web.week-copy.weekCopy.draftSummary": "placement",
  "web.week-copy.weekCopy.draftSummary.2": "placements",
  "web.week-copy.weekCopy.draftSummary.3": "{n} {value} · {hours} h",
  "web.week-copy.weekCopy.placements": "Placements · {n}",
  "web.week-copy.weekCopy.leftInBacklog": "Left in the backlog · {n}",
  "web.week-copy.weekCopy.leftByYou": "You left it in the backlog",
  "web.week-copy.weekCopy.finishPlacement":
    "Update or cancel the open placement first.",
  "web.week-copy.weekCopy.noCrewHours": "No crew with free hours",
  "web.week-copy.weekCopy.editPlacement": "Edit placement",
  "web.week-copy.weekCopy.leaveInBacklog": "Leave in backlog",
  "web.week-copy.weekCopy.confirmDraft": "Confirm Draft week",
  "web.week-copy.weekCopy.confirming": "Confirming…",
  "web.week-copy.weekCopy.dayLabel": "Day",
  "web.week-copy.weekCopy.shiftAndCrew": "Shift and crew",
  "web.week-copy.weekCopy.noCrew": "No crew",
  "web.week-copy.weekCopy.changesProposalOnly": "Changes the Proposal only",
  "web.week-copy.weekCopy.updateProposal": "Update proposal",
  "web.week-copy.weekCopy.invalidSummary": "placement",
  "web.week-copy.weekCopy.invalidSummary.2": "placements",
  "web.week-copy.weekCopy.invalidSummary.3.summary":
    "Review {n} flagged {value}. Edit or leave in the backlog before confirming.",
  "web.week-copy.weekCopy.confirmFailed":
    "Couldn’t confirm the Draft week. Nothing was scheduled.",
  "web.week-copy.weekCopy.discardTitle": "Discard your edits to this draft?",
  "web.week-copy.weekCopy.discardBody":
    "Your edits to the Draft week haven’t been confirmed yet.",
  "web.week-copy.weekCopy.keepEditing": "Keep editing",
  "web.week-copy.weekCopy.discard": "Discard",
  "web.week-copy.weekCopy.confirmedToast": "order",
  "web.week-copy.weekCopy.confirmedToast.2": "orders",
  "web.week-copy.weekCopy.confirmedToast.3": "stays",
  "web.week-copy.weekCopy.confirmedToast.4": "stay",
  "web.week-copy.weekCopy.confirmedToast.5":
    "Draft week confirmed · {scheduled} work {value} scheduled · {left} {value2} in the backlog",
  "web.week-copy.weekCopy.openBacklog": "Open backlog",
  "web.week-copy.weekCopy.lead": "Lead {name}",
  "web.week-draft-model.draftSheetOf.rows.notReady": "Not ready · {checkList}",
  "web.week-draft-model.draftSheetOf.left.reason": "Not ready · {checkList}",
  "web.week-draft-model.editorPreview.notReady": "Not ready · {checkList}",
  "web.week-model.MONTHS": "Jan",
  "web.week-model.MONTHS.2": "Feb",
  "web.week-model.MONTHS.3": "Mar",
  "web.week-model.MONTHS.4": "Apr",
  "web.week-model.MONTHS.5": "May",
  "web.week-model.MONTHS.6": "Jun",
  "web.week-model.MONTHS.7": "Jul",
  "web.week-model.MONTHS.8": "Aug",
  "web.week-model.MONTHS.9": "Sep",
  "web.week-model.MONTHS.10": "Oct",
  "web.week-model.MONTHS.11": "Nov",
  "web.week-model.MONTHS.12": "Dec",
  "web.work-order-hold-copy.holdCopy.onHold": "On hold",
  "web.work-order-hold-copy.holdCopy.holdDurationLabel": "Time on hold",
  "web.work-order-hold-copy.holdCopy.heldByAt": "by {name} · {at}",
  "web.work-order-hold-copy.holdCopy.resumeWork": "Resume work",
  "web.work-order-hold-copy.holdCopy.resumeConsequence":
    "Back to {target} · both timers stay stopped",
  "web.work-order-hold-copy.holdCopy.resumeConsequence.2":
    "Back to {target} · timer stays stopped",
  "web.work-order-hold-copy.holdCopy.resumeConsequence.3":
    "Back to {target} · timers stay stopped",
  "web.work-order-hold-copy.holdCopy.resumeAnnouncement":
    "Resumed. {workOrderStatusLabels}. Timers stay stopped until each person starts their own.",
  "web.work-order-hold-copy.holdCopy.holdAnnouncement":
    "On hold. Your timer stopped.",
  "web.work-order-hold-copy.holdCopy.holdAnnouncement.2":
    "Work order put on hold.",
  "web.work-order-hold-copy.holdCopy.timerStartedAnnouncement":
    "Your timer is running.",
  "web.work-order-hold-copy.holdCopy.timerStoppedAnnouncement":
    "Your timer stopped.",
  "web.work-order-hold-copy.holdCopy.timeWorked": "Time worked",
  "web.work-order-hold-copy.holdCopy.onHoldLabel": "On hold",
  "web.work-order-hold-copy.holdCopy.timersStopped": "Timers stopped",
  "web.work-order-hold-copy.holdCopy.timeSeparateNote":
    "Time on hold is counted separately from time worked.",
  "web.work-order-hold-copy.holdCopy.noTimeYet": "No time logged yet",
  "web.work-order-hold-copy.holdCopy.youSuffix": "(you)",
  "web.work-order-hold-copy.holdCopy.running": "Running",
  "web.work-order-hold-copy.holdCopy.stopped": "Stopped",
  "web.work-order-hold-copy.holdCopy.loggedWhileOnHold": "Logged while on hold",
  "web.work-order-hold-copy.holdCopy.startTimer": "Start timer",
  "web.work-order-hold-copy.holdCopy.stopTimer": "Stop timer",
  "web.work-order-hold-copy.holdCopy.addTime": "Add time",
  "web.work-order-hold-copy.holdCopy.stoppedByHold":
    "Stopped at {at}: put on hold by {by} ({reason}).",
  "web.work-order-hold-copy.holdCopy.lateTimeHeading":
    "Late time waiting for review",
  "web.work-order-hold-copy.holdCopy.lateTimeStatus": "Needs supervisor review",
  "web.work-order-hold-copy.holdCopy.lateTimeStatus.2": "Accepted",
  "web.work-order-hold-copy.holdCopy.lateTimeStatus.3": "Rejected",
  "web.work-order-hold-copy.holdCopy.putOnHoldAction": "Put on hold…",
  "web.work-order-hold-copy.holdCopy.putOnHoldTitle": "Put {code} on hold",
  "web.work-order-hold-copy.holdCopy.putOnHoldIntro":
    "Time on hold is counted separately. When you take this work order off hold, it returns to {workOrderStatusLabels}.",
  "web.work-order-hold-copy.holdCopy.reasonLegend": "Why is the work stopping?",
  "web.work-order-hold-copy.holdCopy.reasonRequired":
    "Choose a reason before putting this work order on hold.",
  "web.work-order-hold-copy.holdCopy.reasonListNote":
    "An admin can change this list for {siteName}.",
  "web.work-order-hold-copy.holdCopy.noteLabel": "Note (optional)",
  "web.work-order-hold-copy.holdCopy.notePlaceholder":
    "Vendor ETA, permit number, or context for the team",
  "web.work-order-hold-copy.holdCopy.noteTooLong":
    "Use 1,000 characters or fewer.",
  "web.work-order-hold-copy.holdCopy.keepStatus":
    "Keep {workOrderStatusLabels}",
  "web.work-order-hold-copy.holdCopy.confirmHold": "Put on hold",
  "web.work-order-hold-copy.holdCopy.confirmHoldNamed":
    "Put on hold · {reason}",
  "web.work-order-hold-copy.holdCopy.saving": "Saving…",
  "web.work-order-hold-copy.holdCopy.retry": "Try again",
  "web.work-order-hold-copy.holdCopy.offlineHoldNote":
    "No connection. Changing status needs a connection; the web keeps nothing on this computer.",
  "web.work-order-hold-copy.holdCopy.offlineTimeNote":
    "No connection. Logging time needs a connection; the web keeps nothing on this computer.",
  "web.work-order-hold-copy.holdCopy.stopsYourTimer":
    "Your timer stops at {at}.",
  "web.work-order-hold-copy.holdCopy.stopsOtherTimer":
    "{name}’s timer stops at {at}.",
  "web.work-order-hold-copy.holdCopy.stopsYourAndOther":
    "Your timer and {other}’s stop at {at}.",
  "web.work-order-hold-copy.holdCopy.stopsYourAndMany":
    "Your timer and {othersCount} other timers stop at {at}.",
  "web.work-order-hold-copy.holdCopy.stopsManyTimers":
    "{countText} running timers stop at {at}.",
  "web.work-order-hold-copy.holdCopy.holdToast": "On hold · {reason}.",
  "web.work-order-hold-copy.holdCopy.holdToast.2":
    "On hold · {reason}. 1 timer stopped at {at}.",
  "web.work-order-hold-copy.holdCopy.holdToast.3":
    "On hold · {reason}. {stoppedCount} timers stopped at {at}.",
  "web.work-order-hold-copy.holdCopy.undo": "Undo",
  "web.work-order-hold-copy.holdCopy.undoneToast":
    "{code} hold undone. Timers restored.",
  "web.work-order-hold-copy.holdCopy.undoRefusedToast":
    "Hold couldn’t be undone because something changed since. Use Resume work instead.",
  "web.work-order-hold-copy.holdCopy.resumedToast":
    "{code} resumed · back to {workOrderStatusLabels}.",
  "web.work-order-hold-copy.holdCopy.stopTimeTitle": "Stop timer for {code}",
  "web.work-order-hold-copy.holdCopy.stopTimeIntro":
    "Choose a category for the time you worked.",
  "web.work-order-hold-copy.holdCopy.timeCategory": "Time category",
  "web.work-order-hold-copy.holdCopy.moreTimeCategories": "More categories",
  "web.work-order-hold-copy.holdCopy.timeCategoriesLoading":
    "Loading time categories…",
  "web.work-order-hold-copy.holdCopy.timeCategoriesFailed":
    "Time categories didn’t load.",
  "web.work-order-hold-copy.holdCopy.timeCategoryUnavailable":
    "This time category is no longer available. Choose another category.",
  "web.work-order-hold-copy.holdCopy.manualTimeTitle": "Add time to {code}",
  "web.work-order-hold-copy.holdCopy.manualTimeIntro":
    "Add a stretch of your own time worked. Time entries are add-only and never overwrite earlier entries.",
  "web.work-order-hold-copy.holdCopy.hoursLabel": "Hours",
  "web.work-order-hold-copy.holdCopy.minutesLabel": "Minutes",
  "web.work-order-hold-copy.holdCopy.manualTimeInvalid":
    "Enter a duration between 1 minute and 24 hours.",
  "web.work-order-hold-copy.holdCopy.manualTimeHoursInvalid":
    "Enter a whole number from 0 to 24.",
  "web.work-order-hold-copy.holdCopy.manualTimeMinutesInvalid":
    "Enter a whole number from 0 to 59.",
  "web.work-order-hold-copy.holdCopy.manualTimeSubmit": "Add time",
  "web.work-order-hold-copy.holdCopy.manualTimeToast":
    "Added {duration} to your time worked.",
  "web.work-order-hold-copy.holdCopy.cancel": "Cancel",
  "web.work-order-hold-copy.holdCopy.genericError":
    "Couldn’t save that change. Try again.",
  "web.work-order-hold-copy.holdCopy.statusChangedError":
    "This work order’s status changed before your request arrived. Refresh and try again.",
  "web.work-order-hold-copy.holdCopy.lockedError":
    "This work order is locked and can’t be changed.",
  "web.work-order-hold-copy.holdCopy.roleRefusedError":
    "Your role doesn’t allow this action on this work order.",
  "web.work-order-hold-copy.holdCopy.reasonNotOfferedError":
    "That hold reason is no longer offered at this site. Choose another reason.",
  "web.work-order-hold-copy.holdCopy.timerAlreadyRunning":
    "Your timer is already running on this work order.",
  "web.work-order-hold-copy.holdCopy.timerNotRunning":
    "Your timer isn’t running on this work order.",
  "web.work-order-hold-model.formatDuration": "{safe} min",
  "web.work-order-hold-model.formatDuration.2": "{hours} h {mins} min",
  "web.work-order-hold-model.personName": "Team member",
  "web.work-order-hold-model.lateDetail": "{formatDuration} added offline",
  "web.work-order-hold-model.lateDetail.2": "Timer start at {siteDayTime}",
  "web.work-order-hold-model.lateDetail.3": "Timer stop at {siteDayTime}",
  "web.work-order-hold-model.lateDetail.4": "Late offline time entry",
  "web.work-orders-copy.workOrdersCopy.workOrders": "Work orders",
  "web.work-orders-copy.workOrdersCopy.queueLabel": "Work orders at {site}",
  "web.work-orders-copy.workOrdersCopy.openQueue": "Open the work order queue",
  "web.work-orders-copy.workOrdersCopy.closeQueue":
    "Close the work order queue",
  "web.work-orders-copy.workOrdersCopy.jumpTo": "Jump to",
  "web.work-orders-copy.workOrdersCopy.overview": "Overview",
  "web.work-orders-copy.workOrdersCopy.queueButton": "Queue {n}",
  "web.work-orders-copy.workOrdersCopy.search": "Find a work order",
  "web.work-orders-copy.workOrdersCopy.searchLabel":
    "Find a work order by code or title",
  "web.work-orders-copy.workOrdersCopy.open": "Open",
  "web.work-orders-copy.workOrdersCopy.closedAndCancelled":
    "Closed and cancelled",
  "web.work-orders-copy.workOrdersCopy.views": "Work order views",
  "web.work-orders-copy.workOrdersCopy.openCount": "{n} open",
  "web.work-orders-copy.workOrdersCopy.closedCount": "{n} closed and cancelled",
  "web.work-orders-copy.workOrdersCopy.filteredCount": "{shown} of {total}",
  "web.work-orders-copy.workOrdersCopy.listFooter.kind": "open",
  "web.work-orders-copy.workOrdersCopy.listFooter.kind.2":
    "closed and cancelled",
  "web.work-orders-copy.workOrdersCopy.listFooter.kind.3": "work order",
  "web.work-orders-copy.workOrdersCopy.listFooter.kind.4": "work orders",
  "web.work-orders-copy.workOrdersCopy.listFooter.sort":
    "sorted by priority, then day",
  "web.work-orders-copy.workOrdersCopy.listFooter.sort.2": "latest first",
  "web.work-orders-copy.workOrdersCopy.listFooter":
    "{shown} of {total} {kind} match · {sort}",
  "web.work-orders-copy.workOrdersCopy.priorityChip": "Priority",
  "web.work-orders-copy.workOrdersCopy.priorityChipOn": "Priority: {levels}",
  "web.work-orders-copy.workOrdersCopy.clearFilters": "Clear filters",
  "web.work-orders-copy.workOrdersCopy.newWorkOrder": "New work order",
  "web.work-orders-copy.workOrdersCopy.columns.id": "ID",
  "web.work-orders-copy.workOrdersCopy.columns.workOrder": "Work order",
  "web.work-orders-copy.workOrdersCopy.columns.status": "Status",
  "web.work-orders-copy.workOrdersCopy.columns.type": "Type",
  "web.work-orders-copy.workOrdersCopy.columns.priority": "Priority",
  "web.work-orders-copy.workOrdersCopy.columns.dayAndShift": "Day and shift",
  "web.work-orders-copy.workOrdersCopy.columns.lead": "Lead",
  "web.work-orders-copy.workOrdersCopy.backToList": "Back to work orders",
  "web.work-orders-copy.workOrdersCopy.breadcrumb": "Breadcrumb",
  "web.work-orders-copy.workOrdersCopy.noResults": "No results for “{query}”",
  "web.work-orders-copy.workOrdersCopy.searchScope.open":
    "Searching open work orders at {site}.",
  "web.work-orders-copy.workOrdersCopy.searchScope.closed":
    "Searching closed and cancelled work orders at {site}.",
  "web.work-orders-copy.workOrdersCopy.clearSearch": "Clear search",
  "web.work-orders-copy.workOrdersCopy.noFilterMatches":
    "No work orders match these filters.",
  "web.work-orders-copy.workOrdersCopy.emptyOpenTitle": "All caught up",
  "web.work-orders-copy.workOrdersCopy.emptyOpenToPlan":
    "No open work orders at {site}. New work shows up here as To plan.",
  "web.work-orders-copy.workOrdersCopy.emptyClosedTitle":
    "Nothing closed or cancelled yet",
  "web.work-orders-copy.workOrdersCopy.emptyClosedBody":
    "Closed and cancelled work orders are kept here for good.",
  "web.work-orders-copy.workOrdersCopy.loading": "Loading work orders",
  "web.work-orders-copy.workOrdersCopy.noReadBody":
    "Your role at {site} doesn’t include work orders.",
  "web.work-orders-copy.workOrdersCopy.loadFailedTitle":
    "Couldn’t load work orders",
  "web.work-orders-copy.workOrdersCopy.tryAgain": "Try again",
  "web.work-orders-copy.workOrdersCopy.status": "Status",
  "web.work-orders-copy.workOrdersCopy.since": "since {when}",
  "web.work-orders-copy.workOrdersCopy.locked": "locked",
  "web.work-orders-copy.workOrdersCopy.stepper": "Status history",
  "web.work-orders-copy.workOrdersCopy.changeStatus": "Change status",
  "web.work-orders-copy.workOrdersCopy.moreActions": "More actions",
  "web.work-orders-copy.workOrdersCopy.priority": "Priority {p}",
  "web.work-orders-copy.workOrdersCopy.finishBy": "Finish by {when}",
  "web.work-orders-copy.workOrdersCopy.urgency": "Urgency",
  "web.work-orders-copy.workOrdersCopy.reopenAction": "Reopen…",
  "web.work-orders-copy.workOrdersCopy.edit": "Edit",
  "web.work-orders-copy.workOrdersCopy.plan": "Plan",
  "web.work-orders-copy.workOrdersCopy.dayAndShift": "Day and shift",
  "web.work-orders-copy.workOrdersCopy.notScheduled": "Not scheduled",
  "web.work-orders-copy.workOrdersCopy.lead": "Lead",
  "web.work-orders-copy.workOrdersCopy.noLead": "No lead yet",
  "web.work-orders-copy.workOrdersCopy.with": "With",
  "web.work-orders-copy.workOrdersCopy.nobodyElse": "Nobody else yet",
  "web.work-orders-copy.workOrdersCopy.crewNamed": "Crew: {name}",
  "web.work-orders-copy.workOrdersCopy.eachLogs":
    "Each person logs their own time",
  "web.work-orders-copy.workOrdersCopy.notSet": "Not set",
  "web.work-orders-copy.workOrdersCopy.onlyPlanner":
    "Only the planner changes it.",
  "web.work-orders-copy.workOrdersCopy.assignAction": "Assign and schedule…",
  "web.work-orders-copy.workOrdersCopy.assignTitle":
    "Assign and schedule {code}",
  "web.work-orders-copy.workOrdersCopy.scheduleTitle": "Schedule {code}",
  "web.work-orders-copy.workOrdersCopy.scheduleIntro":
    "Scheduled work needs a day and a shift. Pick both, then it moves to Scheduled.",
  "web.work-orders-copy.workOrdersCopy.backPlanIntro":
    "Scheduled work needs a day and a shift. Pick both, then give the reason for moving it back.",
  "web.work-orders-copy.workOrdersCopy.scheduleAction": "Schedule",
  "web.work-orders-copy.workOrdersCopy.pickDayAndShiftFirst":
    "Asks for a day and shift first.",
  "web.work-orders-copy.workOrdersCopy.backPickFirst":
    "Asks for a day and shift, then a reason.",
  "web.work-orders-copy.workOrdersCopy.scheduledNeedsBoth":
    "Scheduled work needs a day and a shift. Choose both.",
  "web.work-orders-copy.workOrdersCopy.crewsAndShiftsLink": "Crews and shifts",
  "web.work-orders-copy.workOrdersCopy.assignIntro":
    "One lead is accountable. Others and a crew can join; each logs their own time.",
  "web.work-orders-copy.workOrdersCopy.otherTechnicians": "Other technicians",
  "web.work-orders-copy.workOrdersCopy.noWorkers":
    "No one at this site starts work yet.",
  "web.work-orders-copy.workOrdersCopy.contractors": "Contractors",
  "web.work-orders-copy.workOrdersCopy.noContractors":
    "No contractor guests at this site yet.",
  "web.work-orders-copy.workOrdersCopy.guestBadge": "Guest",
  "web.work-orders-copy.workOrdersCopy.inviteGuest":
    "Invite a contractor as a guest",
  "web.work-orders-copy.workOrdersCopy.inviteGuestHelp":
    "They see only the work orders assigned to them, until the end date you choose.",
  "web.work-orders-copy.workOrdersCopy.guestName": "Name",
  "web.work-orders-copy.workOrdersCopy.guestEmail": "Email",
  "web.work-orders-copy.workOrdersCopy.guestEndsOn": "Access ends after",
  "web.work-orders-copy.workOrdersCopy.guestEndsOnHelp":
    "Or when their last assigned work order is closed, whichever comes first.",
  "web.work-orders-copy.workOrdersCopy.sendGuestInvite": "Invite guest",
  "web.work-orders-copy.workOrdersCopy.cancelGuestInvite": "Cancel",
  "web.work-orders-copy.workOrdersCopy.copyInviteLink": "Copy invite link",
  "web.work-orders-copy.workOrdersCopy.guestEmailing":
    "Hum is emailing the invite to {email}.",
  "web.work-orders-copy.workOrdersCopy.guestInvited":
    "{name} is invited and ticked below. Send them the link to set a password.",
  "web.work-orders-copy.workOrdersCopy.guestInvitedMailOn":
    "{name} is invited and ticked below.",
  "web.work-orders-copy.workOrdersCopy.guestAlready":
    "{name} is already a guest here and is now ticked below.",
  "web.work-orders-copy.workOrdersCopy.guestEmailTaken":
    "Someone in Hum already has this email. An Admin can find them in People & roles.",
  "web.work-orders-copy.workOrdersCopy.guestNameBlank": "Type their name.",
  "web.work-orders-copy.workOrdersCopy.guestEmailBad":
    "Type an email like name@company.com.",
  "web.work-orders-copy.workOrdersCopy.guestDateBlank": "Choose an end date.",
  "web.work-orders-copy.workOrdersCopy.guestDatePassed":
    "Choose today or a later day.",
  "web.work-orders-copy.workOrdersCopy.guestInviteRefused":
    "Hum didn’t take the invite. Check the connection and try again.",
  "web.work-orders-copy.workOrdersCopy.crew": "Crew",
  "web.work-orders-copy.workOrdersCopy.noCrew": "No crew",
  "web.work-orders-copy.workOrdersCopy.day": "Day",
  "web.work-orders-copy.workOrdersCopy.shift": "Shift",
  "web.work-orders-copy.workOrdersCopy.chooseShift": "Choose a shift",
  "web.work-orders-copy.workOrdersCopy.shiftsThatDay": "Working that day",
  "web.work-orders-copy.workOrdersCopy.otherShifts": "Off that day",
  "web.work-orders-copy.workOrdersCopy.startTime": "Start time",
  "web.work-orders-copy.workOrdersCopy.startTimeOptional":
    "Start time (optional)",
  "web.work-orders-copy.workOrdersCopy.optional": "Optional",
  "web.work-orders-copy.workOrdersCopy.clearSchedule": "Clear day and shift",
  "web.work-orders-copy.workOrdersCopy.offShift": "{shift} is off on {day}.",
  "web.work-orders-copy.workOrdersCopy.offShift.2":
    "{shift} is off on {day}. It works {runs}.",
  "web.work-orders-copy.workOrdersCopy.shiftArchived":
    "This shift was archived. Pick another.",
  "web.work-orders-copy.workOrdersCopy.crewArchived":
    "This crew was archived. Pick another.",
  "web.work-orders-copy.workOrdersCopy.noLongerHere": "No longer at this site",
  "web.work-orders-copy.workOrdersCopy.withNoLongerHere":
    "{name} (No longer at this site)",
  "web.work-orders-copy.workOrdersCopy.shiftWeekly":
    "{shift} works {days}, {hours}",
  "web.work-orders-copy.workOrdersCopy.shiftEveryDay":
    "{shift} works every day, {hours}",
  "web.work-orders-copy.workOrdersCopy.shiftCycle":
    "{shift} works {cycle} from {from}, {hours}",
  "web.work-orders-copy.workOrdersCopy.pickShift": "Pick a shift for this day.",
  "web.work-orders-copy.workOrdersCopy.pickDay": "Pick a day for this shift.",
  "web.work-orders-copy.workOrdersCopy.startNeedsDay":
    "Choose a day and shift before a start time.",
  "web.work-orders-copy.workOrdersCopy.leadTwice":
    "The lead is already on the work order. Take them off the others.",
  "web.work-orders-copy.workOrdersCopy.planned":
    "{code} assigned and scheduled.",
  "web.work-orders-copy.workOrdersCopy.backIntroScheduled":
    "This takes it off {dayShift}. The reason stays in Activity.",
  "web.work-orders-copy.workOrdersCopy.estimatedDuration": "Estimated duration",
  "web.work-orders-copy.workOrdersCopy.problem": "Problem",
  "web.work-orders-copy.workOrdersCopy.workIsOn": "Work is on",
  "web.work-orders-copy.workOrdersCopy.asset": "Asset",
  "web.work-orders-copy.workOrdersCopy.location": "Location",
  "web.work-orders-copy.workOrdersCopy.details": "Details",
  "web.work-orders-copy.workOrdersCopy.activity": "Activity",
  "web.work-orders-copy.workOrdersCopy.activityCount": "Activity",
  "web.work-orders-copy.workOrdersCopy.activityCount.2":
    "Activity · {toLocaleString}",
  "web.work-orders-copy.workOrdersCopy.workType": "Work type",
  "web.work-orders-copy.workOrdersCopy.subType": "Sub-type",
  "web.work-orders-copy.workOrdersCopy.created": "Created",
  "web.work-orders-copy.workOrdersCopy.createdBy": "{when} by {name}",
  "web.work-orders-copy.workOrdersCopy.railLabel": "{code} details",
  "web.work-orders-copy.workOrdersCopy.codeOnUpload":
    "Code given when it uploads",
  "web.work-orders-copy.workOrdersCopy.cancelledBy": "{when} by {who}",
  "web.work-orders-copy.workOrdersCopy.cancelledNote":
    "Locked and kept. It doesn’t count as open work.",
  "web.work-orders-copy.workOrdersCopy.historyLine": "Dated history",
  "web.work-orders-copy.workOrdersCopy.refreshTitle":
    "Couldn’t load the latest for {code}",
  "web.work-orders-copy.workOrdersCopy.refreshBody":
    "You’re seeing it as Hum had it at {time}. Changes since then may be missing. Changing it needs Hum to answer; the web keeps nothing on this computer.",
  "web.work-orders-copy.workOrdersCopy.openFailedTitle": "Couldn’t open {code}",
  "web.work-orders-copy.workOrdersCopy.openFailedBody":
    "Hum didn’t answer, and this computer has nothing saved for {code} yet. Work orders you’ve opened before still open.",
  "web.work-orders-copy.workOrdersCopy.openOfflineBody":
    "Connect to Hum to load {code}.",
  "web.work-orders-copy.workOrdersCopy.listOfflineBody":
    "This is the list as Hum last sent it. It updates when you reconnect.",
  "web.work-orders-copy.workOrdersCopy.listOfflineBodyAt":
    "This is the list as Hum last sent it at {at}. It updates when you reconnect.",
  "web.work-orders-copy.workOrdersCopy.lastTried": "Last tried {time}",
  "web.work-orders-copy.workOrdersCopy.thisWorkOrder": "this work order",
  "web.work-orders-copy.workOrdersCopy.noConnectionBanner":
    "No connection. You can read this work order. Changing its status needs a connection; the web keeps nothing on this computer.",
  "web.work-orders-copy.workOrdersCopy.gone":
    "This work order isn’t at this site any more.",
  "web.work-orders-copy.workOrdersCopy.moveHeader":
    "Move {code} from {workOrderStatusLabels} to",
  "web.work-orders-copy.workOrdersCopy.forward.planned":
    "The work is planned. Next it is scheduled.",
  "web.work-orders-copy.workOrdersCopy.forward.scheduled":
    "It’s scheduled. Next someone starts it.",
  "web.work-orders-copy.workOrdersCopy.forward.in_progress": "Work starts now.",
  "web.work-orders-copy.workOrdersCopy.forward.complete":
    "The work is done. A supervisor, manager or admin closes it next.",
  "web.work-orders-copy.workOrdersCopy.forward.closed":
    "Locks the work order. A supervisor, manager or admin can reopen it with a reason.",
  "web.work-orders-copy.workOrdersCopy.backTo":
    "Back to {workOrderStatusLabels}…",
  "web.work-orders-copy.workOrdersCopy.requiresReason": "Requires a reason",
  "web.work-orders-copy.workOrdersCopy.cancelWorkOrderAction":
    "Cancel work order…",
  "web.work-orders-copy.workOrdersCopy.cancelEffect":
    "Cancelled and locked, kept with its history.",
  "web.work-orders-copy.workOrdersCopy.moved":
    "{code} moved to {workOrderStatusLabels}.",
  "web.work-orders-copy.workOrdersCopy.backTitle":
    "Move {code} back to {workOrderStatusLabels}?",
  "web.work-orders-copy.workOrdersCopy.backIntro":
    "The reason stays in Activity.",
  "web.work-orders-copy.workOrdersCopy.reason": "Reason",
  "web.work-orders-copy.workOrdersCopy.reasonBlank":
    "Give a reason. It stays in Activity.",
  "web.work-orders-copy.workOrdersCopy.reasonLong":
    "Use 500 characters or fewer.",
  "web.work-orders-copy.workOrdersCopy.cancel": "Cancel",
  "web.work-orders-copy.workOrdersCopy.moveBack": "Move back",
  "web.work-orders-copy.workOrdersCopy.cancelTitle": "Cancel {code}?",
  "web.work-orders-copy.workOrdersCopy.cancelIntro":
    "It becomes Cancelled and locked. It stays in Hum with its history and no longer counts as open work. Nothing is deleted.",
  "web.work-orders-copy.workOrdersCopy.cancelReason":
    "Why is this work order cancelled?",
  "web.work-orders-copy.workOrdersCopy.cancelReasonBlank":
    "Give a reason. People who open {code} later will see it.",
  "web.work-orders-copy.workOrdersCopy.keepWorkOrder": "Keep work order",
  "web.work-orders-copy.workOrdersCopy.cancelWorkOrder": "Cancel work order",
  "web.work-orders-copy.workOrdersCopy.cancelled": "{code} cancelled.",
  "web.work-orders-copy.workOrdersCopy.closeTitle": "Close {code}?",
  "web.work-orders-copy.workOrdersCopy.closeIntro":
    "Closing locks the work order. If something comes up later, a supervisor, manager or admin can reopen it with a reason.",
  "web.work-orders-copy.workOrdersCopy.closeWorkOrder": "Close work order",
  "web.work-orders-copy.workOrdersCopy.closed": "{code} closed.",
  "web.work-orders-copy.workOrdersCopy.reopenTitle": "Reopen {code}?",
  "web.work-orders-copy.workOrdersCopy.reopenIntro":
    "Closed work orders are locked. Reopening unlocks it and moves it back to In progress. The reason stays in its history for good.",
  "web.work-orders-copy.workOrdersCopy.keepClosed": "Keep closed",
  "web.work-orders-copy.workOrdersCopy.reopenWorkOrder": "Reopen work order",
  "web.work-orders-copy.workOrdersCopy.reopened":
    "{code} reopened. It’s In progress.",
  "web.work-orders-copy.workOrdersCopy.newTitle": "New work order",
  "web.work-orders-copy.workOrdersCopy.followUpAction": "Follow-up work order",
  "web.work-orders-copy.workOrdersCopy.followUpTitle":
    "New follow-up work order",
  "web.work-orders-copy.workOrdersCopy.raiseFollowUp":
    "Raise follow-up work order",
  "web.work-orders-copy.workOrdersCopy.followUps": "Follow-up work orders",
  "web.work-orders-copy.workOrdersCopy.noFollowUps": "None yet",
  "web.work-orders-copy.workOrdersCopy.followUpOf":
    "Follow-up of {code} {title}",
  "web.work-orders-copy.workOrdersCopy.followUpAsset":
    "Same asset as {code}. You can change it.",
  "web.work-orders-copy.workOrdersCopy.followUpToPlan":
    "Linked both ways. The new work order lands in the planner’s queue as To plan.",
  "web.work-orders-copy.workOrdersCopy.newIntro":
    "A Planner’s work order, on an asset or a location.",
  "web.work-orders-copy.workOrdersCopy.editTitle": "Edit {code}",
  "web.work-orders-copy.workOrdersCopy.editIntro":
    "Changes go in Activity and the audit trail.",
  "web.work-orders-copy.workOrdersCopy.anAsset": "An asset",
  "web.work-orders-copy.workOrdersCopy.aLocation": "A location",
  "web.work-orders-copy.workOrdersCopy.locationNote":
    "Work on a location with no asset is treated as Crit C when Hum sets priority.",
  "web.work-orders-copy.workOrdersCopy.chooseAsset": "Choose an asset",
  "web.work-orders-copy.workOrdersCopy.chooseLocation": "Choose a location",
  "web.work-orders-copy.workOrdersCopy.pickAsset":
    "Choose the asset the work is on.",
  "web.work-orders-copy.workOrdersCopy.pickLocation":
    "Choose the location the work is on.",
  "web.work-orders-copy.workOrdersCopy.noSubType": "None",
  "web.work-orders-copy.workOrdersCopy.hours": "Hours",
  "web.work-orders-copy.workOrdersCopy.hoursHelp": "For example 2.5",
  "web.work-orders-copy.workOrdersCopy.hoursProblem":
    "Give the hours as a number above 0, like 2.5.",
  "web.work-orders-copy.workOrdersCopy.title": "Title",
  "web.work-orders-copy.workOrdersCopy.titleBlank":
    "Give the work order a title so people can find it.",
  "web.work-orders-copy.workOrdersCopy.titleLong":
    "Use 200 characters or fewer.",
  "web.work-orders-copy.workOrdersCopy.problemOptional": "Problem (optional)",
  "web.work-orders-copy.workOrdersCopy.problemLong":
    "Use 4,000 characters or fewer.",
  "web.work-orders-copy.workOrdersCopy.urgencyMissing":
    "Choose an urgency so Hum can set the priority.",
  "web.work-orders-copy.workOrdersCopy.finishWithin": "Finish within {target}",
  "web.work-orders-copy.workOrdersCopy.priorityLevels": "Priority level",
  "web.work-orders-copy.workOrdersCopy.priorityChanged":
    "Priority changed from {from} to {to}",
  "web.work-orders-copy.workOrdersCopy.usePriority": "Use Priority {p}",
  "web.work-orders-copy.workOrdersCopy.overrideHelp":
    "The reason goes in Activity with the priority Hum gave.",
  "web.work-orders-copy.workOrdersCopy.finishLine":
    "Finish by {when} · {target} from when it was created.",
  "web.work-orders-copy.workOrdersCopy.alreadyPast": "That’s already past.",
  "web.work-orders-copy.workOrdersCopy.humGave": "Hum gave Priority {p}",
  "web.work-orders-copy.workOrdersCopy.changePriorityAction":
    "Change priority…",
  "web.work-orders-copy.workOrdersCopy.changePriorityTitle":
    "Change priority of {code}?",
  "web.work-orders-copy.workOrdersCopy.changePriorityIntro":
    "The target counts from when the work order was created. The reason stays in Activity.",
  "web.work-orders-copy.workOrdersCopy.keepPriority": "Keep Priority {p}",
  "web.work-orders-copy.workOrdersCopy.changePriority": "Change priority",
  "web.work-orders-copy.workOrdersCopy.priorityChangedToast":
    "{code} is Priority {p} now.",
  "web.work-orders-copy.workOrdersCopy.startsToPlan":
    "Starts as To plan. Open in the planner’s queue.",
  "web.work-orders-copy.workOrdersCopy.createWorkOrder": "Create work order",
  "web.work-orders-copy.workOrdersCopy.saveChanges": "Save changes",
  "web.work-orders-copy.workOrdersCopy.saving": "Saving…",
  "web.work-orders-copy.workOrdersCopy.createdToPlan":
    "{code} created. It’s To plan.",
  "web.work-orders-copy.workOrdersCopy.saved": "{code} saved.",
  "web.work-orders-copy.workOrdersCopy.noConnectionNote":
    "No connection. Nothing is saved until Hum answers; the web keeps nothing on this computer.",
  "web.work-orders-copy.workOrdersCopy.serverErrorNote":
    "Hum couldn’t save this. Try again.",
  "web.work-orders-copy.workOrdersCopy.refused.work_order_status_changed":
    "Someone moved {code} since you opened it. It’s {workOrderStatusLabels} now.",
  "web.work-orders-copy.workOrdersCopy.refused.work_order_priority_changed":
    "Someone changed the priority of {code} since you opened it. Nothing was changed.",
  "web.work-orders-copy.workOrdersCopy.refused.work_order_locked":
    "{code} is locked. Nothing was changed.",
  "web.work-orders-copy.workOrdersCopy.refused.work_order_media_uploading":
    "Close work order waits until every photo and recording is uploaded and verified, or marked missing. Nothing was changed.",
  "web.work-orders-copy.workOrdersCopy.refused.role_refused":
    "Your role no longer allows this. Nothing was changed.",
  "web.work-orders-copy.workOrdersCopy.refused.sub_type":
    "That sub-type isn’t under this work type. Choose another.",
  "web.work-orders-copy.workOrdersCopy.refused.asset":
    "That asset can’t take new work. Choose another.",
  "web.work-orders-copy.workOrdersCopy.refused.location":
    "That location isn’t at this site any more.",
  "web.work-orders-copy.workOrdersCopy.refused.followUp":
    "The original work order isn’t available at this site. Nothing was created.",
  "web.work-orders-copy.workOrdersCopy.refused.stepLinked":
    "This checklist step already has a work order. Nothing was created.",
  "web.work-orders-copy.workOrdersCopy.refused.stepDecided":
    "Someone already gave the reason this step needs no action. Nothing was created.",
  "web.work-orders-copy.workOrdersCopy.refused.other":
    "Hum couldn’t make this change. Nothing was changed.",
  "web.work-orders-copy.workOrdersCopy.refused.work_order_shift_off":
    "That shift doesn’t work on the day chosen. Pick a shift that works that day.",
  "web.work-orders-copy.workOrdersCopy.refused.work_order_needs_schedule":
    "{code} needs a day and a shift to be Scheduled. Pick both, then try again. Nothing was changed.",
  "web.work-orders-copy.workOrdersCopy.refused.work_order_schedule_incomplete":
    "A day needs a shift, and a start time needs both. Nothing was changed.",
  "web.work-orders-copy.workOrdersCopy.refused.work_order_person_invalid":
    "Someone picked can’t work at this site any more. Take them off and save again.",
  "web.work-orders-copy.workOrdersCopy.refused.work_order_crew_invalid":
    "This crew was archived. Pick another.",
  "web.work-orders-copy.workOrdersCopy.refused.work_order_shift_invalid":
    "This shift was archived. Pick another.",
  "web.work-orders-copy.workOrdersCopy.refused.work_order_lead_twice":
    "The lead is already one of the others. Take them off the others.",
  "web.work-orders-copy.workOrdersCopy.refused.work_order_not_assigned":
    "Only the people on this work order, or a supervisor, start and complete it. Nothing was changed.",
  "web.work-orders-copy.workOrdersCopy.openWork": "Open work",
  "web.work-orders-copy.workOrdersCopy.workHistory": "Work history",
  "web.work-orders-copy.workOrdersCopy.includesChildren": "asset",
  "web.work-orders-copy.workOrdersCopy.includesChildren.2": "assets",
  "web.work-orders-copy.workOrdersCopy.includesChildren.3":
    "Includes its {n} child {value}",
  "web.work-orders-copy.workOrdersCopy.noOpenWork":
    "No open work on this asset.",
  "web.work-orders-copy.workOrdersCopy.noWorkHistory":
    "No closed or cancelled work yet.",
  "web.work-orders-copy.workOrdersCopy.workLoadFailedTitle":
    "Couldn’t load work",
  "web.work-orders-copy.workOrdersCopy.openWorkOrder": "Open {code}",
  "web.work-orders-model.statusLabel.requested": "Requested",
  "web.work-orders-model.statusLabel.to_plan": "To plan",
  "web.work-orders-model.statusLabel.planned": "Planned",
  "web.work-orders-model.statusLabel.scheduled": "Scheduled",
  "web.work-orders-model.statusLabel.in_progress": "In progress",
  "web.work-orders-model.statusLabel.on_hold": "On hold",
  "web.work-orders-model.statusLabel.complete": "Complete",
  "web.work-orders-model.statusLabel.closed": "Closed",
  "web.work-orders-model.statusLabel.cancelled": "Cancelled",
  "web.work-orders-model.offShiftReason": " and ",
  "web.work-orders.AssetDowntime.problems.downtime_already_stopped":
    "Another stop is already open on this asset. Open it and record the restart there.",
  "web.work-orders.AssetDowntime.problems.downtime_already_restarted":
    "Someone else has already recorded the restart. Reopen the asset to see it.",
  "web.work-orders.AssetDowntime.problems.downtime_changed":
    "This record changed. Reopen it to see the latest times.",
  "web.work-orders.AssetDowntime.problems.downtime_not_assigned":
    "Only a technician assigned to the linked work order can record downtime.",
  "web.work-orders.AssetDowntime.problems.role_refused":
    "Your role doesn’t allow this downtime change.",
  "web.work-orders.AssetDowntime.problems.no_connection":
    "Reconnect before saving downtime here.",
  "web.stops.title": "Downtime",
  "web.stops.loading": "Loading downtime",
  "web.stops.failed": "Downtime didn’t load.",
  "web.stops.none": "No downtime recorded.",
  "web.stops.stopped": "Stopped",
  "web.stops.planned": "Planned?",
  "web.stops.lasted": "Lasted",
  "web.stops.workOrder": "Work order",
  "web.stops.recordedBy": "Recorded by",
  "web.stops.reachedHum": "Reached Hum",
  "web.stops.open": "Open stop",
  "web.stops.showAll": "Show all {count} stops",
  "web.stops.openStop": "Open stop, {start}",
  "web.stops.close": "Close",
  "web.stops.link": "Link work order",
  "web.stops.linkTitle": "Link a work order to downtime on {name}",
  "web.stops.linkIntro":
    "This adds no downtime. The stop shows on the work order you choose.",
  "web.stops.unlink": "Unlink work order",
  "web.stops.unlinkTitle": "Unlink the work order from downtime on {name}",
  "web.stops.unlinkIntro": "The stop and its times stay as they are.",
  "web.stops.unlinkReason": "Why it doesn’t belong to this work order",
  "web.stops.intro":
    "Enter the actual stop and restart in the site’s time zone ({timeZone}).",
  "web.stops.uncertain": "It was already stopped. I don’t know exactly when.",
  "web.stops.wasPlanned": "Was it planned?",
  "web.stops.noWorkOrder": "None",
  "web.stops.choose": "Choose a work order",
  "web.stops.pickOrder": "Choose a work order.",
  "web.stops.problem.linked": "This stop is already on a work order.",
  "web.stops.problem.beforeStop": "The restart is before the stop.",
  "web.stops.problem.retired":
    "This asset is retired, so its downtime can’t change.",
  "web.stops.problem.notFound":
    "That isn’t here for you to change. Close this and look again.",
  "web.stops.grant": "Record downtime without a work order",
  "web.stops.grantHelp":
    "On any machine at this site. Gives no rights to work orders or to correct downtime.",
  "web.work-orders.AssetDowntime.StoppedSignal": "Stopped",
  "web.work-orders.AssetDowntime.AssetDowntimePanel.2":
    "Open linked work order",
  "web.work-orders.AssetDowntime.AssetDowntimePanel.3": "Record restart",
  "web.work-orders.AssetDowntime.AssetDowntimePanel.4": "Record downtime",
  "web.work-orders.AssetDowntime.AssetDowntimePanel.5": "Correct downtime",
  "web.work-orders.AssetDowntime.DowntimeDialog.submit":
    "Enter a valid stop and a later restart in the site’s time zone.",
  "web.work-orders.AssetDowntime.DowntimeDialog.submit.2":
    "Enter a reason for the correction, up to {MAX_WORK_ORDER_REASON_LENGTH} characters.",
  "web.work-orders.AssetDowntime.DowntimeDialog.submit.3":
    "Hum couldn’t save the downtime. Check the times and try again.",
  "web.work-orders.AssetDowntime.DowntimeDialog.title": "Downtime on {name}",
  "web.work-orders.AssetDowntime.DowntimeDialog.body.label": "Stopped",
  "web.work-orders.AssetDowntime.DowntimeDialog.body.label.2": "Restarted",
  "web.work-orders.AssetDowntime.DowntimeDialog.body.help":
    "Not yet. Still stopped.",
  "web.work-orders.AssetDowntime.DowntimeDialog.body":
    "Restarted now? Set it to {siteClock}.",
  "web.work-orders.AssetDowntime.DowntimeDialog.body.label.3":
    "Reason for correction",
  "web.work-orders.AssetDowntime.DowntimeDialog.note":
    "{name} shows Stopped until a restart time is saved.",
  "web.work-orders.AssetDowntime.DowntimeDialog.actions": "Cancel",
  "web.work-orders.AssetDowntime.DowntimeDialog.actions.2": "Saving…",
  "web.work-orders.AssetDowntime.DowntimeDialog.actions.3": "Save downtime",
  "web.work-orders.AssetWork.only": "This asset only",
  "web.work-orders.AssetWork.offlineBody": "Connect to Hum to load work.",
  "web.work-orders.AssetWork.AssetWork.3":
    "Choose the work order for this downtime.",
  "web.work-orders.ChecklistSection.StepRowView.aria-label":
    "Move step {number} up",
  "web.work-orders.ChecklistSection.StepRowView.aria-label.2":
    "Move step {number} down",
  "web.work-orders.CloseOutSection.CloseOutEditor": "See checklist below",
  "web.work-orders.WorkOrderDialogs.StatusPopover": "Put on hold…",
  "web.work-orders.WorkOrderDialogs.StatusPopover.2":
    "Choose why. Time on hold is counted apart from time worked.",
  "web.work-orders.WorkOrdersPage.WorkOrderSheet": "Asset downtime",
  "web.conflicts-copy.lockedStatus.closed": "Closed",
  "web.conflicts-copy.lockedStatus.cancelled": "Cancelled",
  "web.TokensSample.SampleButton": "Saving…",
  "web.TokensSample.SampleInput": "Meter reading ({state})",
  "web.TokensSample.SampleInput.placeholder": "Hours",
  "web.TokensSample.SampleInput.2": "Enter a reading of 0 or more",
  "web.TokensSample.TokensSample": "Design tokens",
  "web.TokensSample.TokensSample.2":
    "Light and OLED dark follow the system appearance. Reduce Motion drops the press scale.",
  "web.TokensSample.TokensSample.3": "Semantic and component colours",
  "web.TokensSample.TokensSample.4": "Primitives",
  "web.TokensSample.TokensSample.5": "Type",
  "web.TokensSample.TokensSample.6": "Radius and spacing",
  "web.TokensSample.TokensSample.7": "{name} · {px}px",
  "web.TokensSample.TokensSample.8": "Buttons",
  "web.TokensSample.TokensSample.9": "Inputs and segmented control",
  "web.TokensSample.TokensSample.aria-label": "Right rail",
  "web.TokensSample.TokensSample.10": "Details",
  "web.TokensSample.TokensSample.11": "Activity",
  "web.tokens-sample.sampleText.title-page":
    "WO-1042 Replace drive belt on Line 3",
  "web.tokens-sample.sampleText.title-section": "Drive Motor M-304",
  "web.tokens-sample.sampleText.row-title": "Parts kitted",
  "web.tokens-sample.sampleText.body":
    "Lock out the isolator, then check belt tension at both pulleys.",
  "web.tokens-sample.sampleText.meta": "BIN C-14 · LEAD TIME 2D",
  "web.tokens-sample.sampleText.pill": "Ready",
  "web.tokens-sample.sampleText.telemetry": "00:42:18 · 68.4 °C · AST-0304",
  "web.tokens-sample.buttonLabels.primary": "Mark met",
  "web.tokens-sample.buttonLabels.secondary": "Dismiss",
  "web.documents-copy.words.reviewVersion": "Review v{n}",
  "web.documents-copy.words.pageOf": "Page {page} of {pages}",
  "web.documents-copy.words.instructionsAndDocuments":
    "Instructions and documents",
  "web.documents-copy.words.instructions": "Work instructions",
  "web.documents-copy.words.instructionsCount": "Work instructions · {n}",
  "web.documents-copy.words.emptyInstructions": "No work instructions yet",
  "web.documents-copy.words.addInstruction": "Add work instruction",
  "web.documents-copy.words.safetyProcedure": "Safety procedure",
  "web.documents-copy.words.safetyHelp":
    "A Supervisor, Manager or Admin approves each version before field work sees it.",
  "web.documents-copy.words.issuedWithWorkOrder": "Issued with work order",
  "web.documents-copy.words.waitingForApproval": "v{n} waiting for approval",
  "web.documents-copy.words.notShownOnFieldWork":
    "Waiting for approval · not shown on field work",
  "web.documents-copy.words.approve": "Approve v{n}",
  "web.documents-copy.words.approveBody":
    "Check v{n} before approving. Field work sees only approved versions.",
  "web.documents-copy.words.approveFailed":
    "Couldn’t approve this version. Try again.",
  "web.documents-copy.words.approveNotOffered":
    "You can’t approve this version now. Hum’s answer changed; ask an admin if that’s wrong.",
  "web.documents-copy.words.approveMismatch":
    "What’s on screen doesn’t match Hum’s file. Open it again, then approve.",
  "web.documents-copy.words.approveNeedsPdf":
    "Upload this procedure as a PDF or image to approve it.",
  "web.documents-copy.words.approveNewer":
    "v{newer} is newer. This approves v{n} only.",
  "web.documents-copy.words.replacesImported":
    "v{n} replaces safety text imported with this PM. Approving it switches the PM off until someone switches it on again.",
  "web.documents-copy.words.replacesImportedNotPdf":
    "Only a PDF can replace safety text imported with this PM. If you approve v{n}, this PM can’t make work orders.",
  "web.documents-copy.words.approvedToast": "v{n} approved",
  "web.documents-copy.words.versionSummary": "Issued v{issued}",
  "web.documents-copy.words.versionSummary.2":
    "Issued v{issued} · Newest v{newest}",
  "web.documents-copy.words.use": "Use v{n}",
  "web.documents-copy.words.useTitle": "Use v{n} on {code}?",
  "web.documents-copy.words.useBody":
    "People on {code} will open v{to} instead of v{from}. If work starts first, it keeps v{from2}.",
  "web.documents-copy.words.keepVersion": "Keep v{n}",
  "web.documents-copy.words.usedToast": "{code} moved to v{n}",
  "web.documents-copy.words.workStarted":
    "Work started on {code}, so it keeps v{n}.",
  "web.documents-copy.words.useFailed":
    "Couldn’t change the version. Try again.",
  "web.documents-copy.words.keepOnPhones": "Keep on phones",
  "web.documents-copy.words.keepHelp":
    "Phones keep the newest version for the people assigned to work on this asset.",
  "web.documents-copy.words.keepFailed":
    "Couldn’t change Keep on phones. Try again.",
  "web.documents-copy.words.offlineNote":
    "No connection. Adding, approving and changing documents need a connection; the web keeps nothing on this computer.",
  "web.documents-copy.words.sourceNamed.parent": "From {name}",
  "web.documents-copy.words.sourceNamed.asset_type": "From asset type {name}",
  "web.documents-copy.words.sourceNamed.location": "From location {name}",
  "web.ai.features.onlyAdmin": "Only an Admin can change AI settings.",
  "web.ai.setup.modeInUse":
    "{mode} is already in use. Choose another mode to save it.",
  "web.ai.recordings.days": "Days kept",
  "web.ai.recordings.daysHelp": "1 to {max} days",
  "web.ai.recordings.heading": "Recordings and language",
  "web.ai.recordings.keepForSetTime": "For a set time",
  "web.ai.recordings.keepForever": "Keep recordings",
  "web.ai.recordings.keepUntilConfirmed": "Delete once the draft is confirmed",
  "web.ai.recordings.language": "Site language",
  "web.ai.recordings.languageHelp":
    "Hum drafts close-out fields in this language. People can speak in any language; the original transcript is kept.",
  "web.ai.recordings.loadFailed": "Couldn’t load recording settings.",
  "web.ai.recordings.retention": "Recording retention",
  "web.ai.recordings.retentionDetail":
    "Voice notes on work orders. The transcript stays on the record.",
  "web.ai.recordings.save": "Save changes",
  "web.ai.recordings.saved": "Recording settings saved for {site}.",
  "web.ai.recordings.saving": "Saving…",
  "web.closeOut.confirmAllFor": "Confirm all for {first}",
  "web.closeOut.draft.cancel": "Cancel",
  "web.closeOut.draft.chipLabel": {
    one: "Hum filled 1 field",
    other: "Hum filled {count} fields",
  },
  "web.closeOut.draft.closeWaits":
    "It can’t close until the drafted fields are confirmed.",
  "web.closeOut.draft.completeLine":
    "You can complete now. Close waits until the drafted fields are confirmed.",
  "web.closeOut.draft.confirmAll": "Confirm all",
  "web.closeOut.draft.confirmedToast": "Hum’s draft confirmed.",
  "web.closeOut.draft.dismiss": "Dismiss and type instead",
  "web.closeOut.draft.dismissHelp":
    "Dismissing keeps the recording and photos.",
  "web.closeOut.draft.dismissedToast":
    "Draft dismissed. Type the fields instead.",
  "web.closeOut.draft.dismissing": "Dismissing…",
  "web.closeOut.draft.done": "Done",
  "web.closeOut.draft.draftingOther": "Drafting from the note…",
  "web.closeOut.draft.draftingOtherLength": "Drafting from the {length} note…",
  "web.closeOut.draft.draftingOwn": "Drafting from your note…",
  "web.closeOut.draft.draftingOwnLength": "Drafting from your {length} note…",
  "web.closeOut.draft.edit": "Edit {label}",
  "web.closeOut.draft.edited": "Edited",
  "web.closeOut.draft.error.aiOff":
    "AI drafting is off at this site. Type the fields instead.",
  "web.closeOut.draft.error.changed":
    "Hum’s draft changed while you were looking. Check it again, then confirm.",
  "web.closeOut.draft.error.decided":
    "Someone already confirmed or dismissed this draft.",
  "web.closeOut.draft.error.invalid": "Hum couldn’t read the draft. Try again.",
  "web.closeOut.draft.error.kept": "Hum keeps every draft. Dismiss it instead.",
  "web.closeOut.draft.error.missing":
    "Hum has no draft for this work order. Type the fields instead.",
  "web.closeOut.draft.error.needsPerson":
    "Only a person can confirm or dismiss a draft.",
  "web.closeOut.draft.error.notReady":
    "Hum is still drafting. Wait for the proposal, or type the fields.",
  "web.closeOut.draft.failedOther":
    "Hum couldn’t draft from the note. Type the fields, or try again.",
  "web.closeOut.draft.failedOwn":
    "Hum couldn’t draft from your note. Type the fields, or try again.",
  "web.closeOut.draft.followUp":
    "New work order: {title} · Goes to the planner’s queue",
  "web.closeOut.draft.followUpTitle": "Follow-up title",
  "web.closeOut.draft.heading":
    "Proposal from voice · Fields aren’t saved until you confirm",
  "web.closeOut.draft.hideOriginal": "Hide original",
  "web.closeOut.draft.leaveOut": "Leave out",
  "web.closeOut.draft.leaveOutFollowUp": "Leave out the follow-up",
  "web.closeOut.draft.leftOut": "Left out",
  "web.closeOut.draft.mark": "AI",
  "web.closeOut.draft.markLabel": "Drafted by Hum, not confirmed yet",
  "web.closeOut.draft.saveAndConfirm": "Save and confirm",
  "web.closeOut.draft.savedToast": "Close-out saved and confirmed.",
  "web.closeOut.draft.saving": "Saving…",
  "web.closeOut.draft.showOriginal": "Show original",
  "web.closeOut.draft.spoken": "Spoken in {spoken} · fields in {fields}",
  "web.closeOut.draft.standInFollowUp":
    "Only a planner can keep the follow-up. Leave it out to confirm now.",
  "web.closeOut.draft.titleBlank":
    "Give the follow-up a title, or leave it out.",
  "web.closeOut.draft.titleLong": "Use 200 characters or fewer.",
  "web.closeOut.draft.transcript": "Transcript",
  "web.closeOut.draft.tryAgain": "Try again",
  "web.closeOut.draft.trying": "Trying again…",
  "web.closeOut.draft.typeFields": "Type the fields",
  "web.closeOut.waitingForYou": "Waiting for you to confirm",
  "web.requests-copy.requestsCopy.refusedEditTitle":
    "Your change to what’s wrong wasn’t saved",
  "web.requests-copy.requestsCopy.refusedPhotosTitle":
    "Your photo wasn’t saved",
  "web.requests-copy.requestsCopy.stillOnRequest": "Still on the request",
  "web.requests-copy.requestsCopy.refusedConnection":
    "No connection. Your correction is still on this page. Try again before you leave.",
  "web.requests-copy.requestsCopy.editApproved":
    "A planner approved this request before your change arrived. A decided request can’t change.",
  "web.requests-copy.requestsCopy.editMerged":
    "A planner merged this request before your change arrived. A decided request can’t change.",
  "web.requests-copy.requestsCopy.editRejected":
    "A planner rejected this request before your change arrived. A decided request can’t change.",
  "web.cost.title": "Cost",
  "web.cost.total": "Total",
  "web.cost.excludingLabour": "excluding labour",
  "web.cost.kind.labour": "Labour",
  "web.cost.kind.parts": "Parts",
  "web.cost.kind.services": "Services",
  "web.cost.kind.other": "Other",
  "web.cost.noKindLines.labour": "No labour lines",
  "web.cost.noKindLines.parts": "No parts lines",
  "web.cost.noKindLines.services": "No services lines",
  "web.cost.noKindLines.other": "No other lines",
  "web.cost.lines": {
    one: "{count} line",
    other: "{count} lines",
  },
  "web.cost.kindLines": {
    one: "{kind} · {count} line",
    other: "{kind} · {count} lines",
  },
  "web.cost.removeFilter": "Remove filter: {chip}",
  "web.cost.filterByKind": "Filter cost lines by kind",
  "web.cost.all": "All",
  "web.cost.notShown": "Not shown",
  "web.cost.noRate": "No rate",
  "web.cost.noCost": "No cost yet",
  "web.cost.ledger": "Cost lines",
  "web.cost.addOther": "Add other cost",
  "web.cost.correctOther": "Correct other cost",
  "web.cost.correct": "Correct",
  "web.cost.otherActions": "Actions for {description}",
  "web.cost.addIntro": "Record money spent outside Hum on this work order.",
  "web.cost.correctIntro":
    "Hum keeps the previous cost and your reason in history.",
  "web.cost.description": "What was it for?",
  "web.cost.amount": "Amount ({currency})",
  "web.cost.category": "Category",
  "web.cost.chooseCategory": "Choose a category",
  "web.cost.reason": "Reason for correction",
  "web.cost.cancel": "Cancel",
  "web.cost.save": "Save correction",
  "web.cost.saving": "Saving…",
  "web.cost.descriptionInvalid":
    "Enter a description up to {count} characters.",
  "web.cost.amountInvalid":
    "Enter an amount with up to 10 whole digits and 2 decimal places.",
  "web.cost.categoryInvalid": "Choose an available category.",
  "web.cost.reasonInvalid": "Enter a reason up to {count} characters.",
  "web.cost.saveFailed": "The cost didn’t save. Try again.",
  "web.cost.retrySame":
    "Hum didn’t confirm the save. Try again with the same details.",
  "web.cost.offline": "Reconnect to save this cost.",
  "web.cost.stopped": "This work order no longer allows this change.",
  "web.cost.changed":
    "This cost has changed. Reopen the current cost to correct it.",
  "web.cost.unchanged":
    "Change the description, amount, category or receipt before saving.",
  "web.cost.receiptInvalid":
    "Hum couldn’t use this receipt. Remove or replace it.",
  "web.cost.optionalReceipt": "Receipt (optional)",
  "web.cost.chooseReceipt": "Choose photo",
  "web.cost.retakeReceipt": "Replace photo",
  "web.cost.removeReceipt": "Remove photo",
  "web.cost.receiptPreparing": "Preparing photo…",
  "web.cost.receiptUnreadable": "Hum couldn’t read this photo. Choose another.",
  "web.cost.receiptUploadFailed":
    "The receipt didn’t upload. Try saving again or choose another photo.",
  "web.cost.correction": "Corrected by {name} · {at} · “{reason}”",
  "web.cost.correctionHistory": "Correction history",
  "web.cost.receipt": "Receipt",
  "web.cost.timerRunning": "Timer running",
  "web.cost.notCosted": "Not costed yet",
  "web.cost.timeCategory": "{name} × {multiplier}",
  "web.cost.loading": "Loading cost",
  "web.cost.loadFailedTitle": "Couldn’t load cost",
  "web.cost.loadOfflineBody": "Connect to Hum to load cost.",
  "web.cost.refreshFailed": "Couldn’t load cost.",
  "web.cost.tryAgain": "Try again",
  "web.cost.period.30d": "30 days",
  "web.cost.period.year": "This year",
  "web.cost.periodLabel": "Cost period",
  "web.cost.periodWithChildren": {
    one: "{period}, with {count} child asset",
    other: "{period}, with {count} child assets",
  },
  "web.cost.allAssets": "All assets",
  "web.cost.filterByAsset": "Filter cost lines by asset",
  "web.cost.ledgerNewestFirst": "Cost lines · {count} · newest first",
  "web.cost.groupTitle": {
    one: "{kind} on {code} · {count} line",
    other: "{kind} on {code} · {count} lines",
  },
  "web.cost.andMore": "{first} and {count} more",
  "web.cost.showMore": "Show more",
  "web.cost.noAssetLines": "No cost lines for {asset}",
  "web.cost.openWorkOrder": "Open {code}",
  "web.cost.timeEntries": "Time entries",
  "web.cost.timeEntriesLoadFailedTitle": "Couldn’t load time entries",
  "web.cost.timeEntriesOfflineBody": "Connect to Hum to load time entries.",
  "web.cost.correctCategory": "Correct category",
  "web.cost.correctCategoryFor": "Correct category for {name}, {duration}",
  "web.cost.correctCategoryIntro":
    "Hum keeps the original category and your reason in history. The cost uses the rate in force when the work was done.",
  "web.cost.categoriesLoading": "Loading categories…",
  "web.cost.categoriesFailed": "Categories didn’t load.",
  "web.cost.timeChanged":
    "This time entry has changed. Reopen it to correct the current category.",
  "web.cost.timeUnchanged": "Choose a different category before saving.",
  "web.cost.timeStopped": "This time entry can no longer be corrected.",
  "web.cost.timeOffline": "Reconnect to save this correction.",
  "web.cost.timeSaveFailed": "The correction didn’t save. Try again.",
  "web.labour.title": "Labour and cost",
  "web.labour.export": "Export time sheets",
  "web.labour.exportAccessLost": "You no longer have access to time sheets.",
  "web.labour.exportStartingChip": "Starting export…",
  "web.labour.exportPreparingChip": "Preparing export…",
  "web.labour.exportStartingTitle": "Starting your export",
  "web.labour.exportStartingBody": "Hum is counting the entries.",
  "web.labour.exportPreparingTitle":
    "Preparing your export of {entries} time entries",
  "web.labour.exportPreparingBody":
    "Started {time}. You can keep working or leave this page; we’ll tell you when it’s ready.",
  "web.labour.exportReadyTitle": "Your export is ready",
  "web.labour.exportReadyBody": {
    one: "{entries} entry · CSV · {time}",
    other: "{entries} entries · CSV · {time}",
  },
  "web.labour.exportReadyToast": "Time sheet export is ready",
  "web.labour.exportDownload": "Download",
  "web.labour.exportDownloadCsv": "Download CSV",
  "web.labour.exportDownloadAgain": "Download again",
  "web.labour.exportDownloadOffline": "Download when you’re back online",
  "web.labour.exportDownloadFailed": "The download didn’t start. Try again.",
  "web.labour.exportEmptyTitle": "Nothing to export",
  "web.labour.exportEmptyPeople":
    "No time logged by these people in this period.",
  "web.labour.exportEmptySite": "No time logged at {site} in this period.",
  "web.labour.exportChange": "Change export",
  "web.labour.exportFailedTitle": "Couldn’t prepare the export",
  "web.labour.exportFailedBody":
    "Nothing was lost; every time entry is still kept.",
  "web.labour.exportExpiredTitle": "This download has expired",
  "web.labour.exportExpiredBody":
    "Prepare it again with the same people and period.",
  "web.labour.exportPrepareAgain": "Prepare again",
  "web.labour.exportRefusedTitle":
    "Another of your time sheet exports is still running",
  "web.labour.exportRefusedBody": "Try again when it’s done.",
  "web.labour.exportUnconfirmedTitle": "Couldn’t confirm the export started",
  "web.labour.exportUnconfirmedBody":
    "It may already be running. Nothing was lost.",
  "web.labour.exportCountingNote": "Counting entries…",
  "web.labour.exportNeedsConnection":
    "Exporting time sheets needs a connection.",
  "web.labour.exportPrepareEntries": "Prepare {entries} entries",
  "web.labour.exportLargeHelp":
    "This is a large export, so Hum prepares it in the background. You can keep working or leave this page; you’ll get a download link here when the file is ready. Time entries stay in Hum after you export.",
  "web.labour.siteDefault": "Site default rate",
  "web.labour.guestDefault": "Default guest rate",
  "web.labour.otherCategories": "Other cost categories",
  "web.labour.open": "Who sees labour money",
  "web.labour.openLabel": "Open labour cost to everyone who can read this site",
  "web.labour.fixed":
    "Costs already recorded never change. Pick today or a later date in the site’s time zone.",
  "web.labour.offline":
    "No connection. Connect to Hum to load settings, save changes or export.",
  "web.labour.signedOut":
    "Your session ended. Sign in again to use labour and cost.",
  "web.labour.refused":
    "Labour and cost is unavailable with your current access at this site.",
  "web.labour.backdated":
    "Choose today or a later date in the site’s time zone.",
  "web.labour.personUnavailable":
    "This person is no longer eligible for a rate at this site.",
  "web.labour.nameTaken":
    "A category already uses that name. Pick a different name.",
  "web.labour.keepOther": "Keep at least one other cost category available.",
  "web.labour.categoryInvalid":
    "Enter a category name of up to 120 characters. Time multipliers must be above 0 and at most 10, with up to two decimal places.",
  "web.labour.tryAgain": "Hum couldn’t complete the request. Try again.",
  "web.labour.scheduled": "{rate} from {date}",
  "web.labour.useDefault": "Use default rate",
  "web.labour.unset": "Not set",
  "web.labour.siteCurrency": "{site} · {currency}",
  "web.labour.retry": "Try again",
  "web.labour.loadFailedTitle": "Couldn’t load labour and cost",
  "web.labour.offlineBody":
    "Connect to Hum to load settings, save changes or export.",
  "web.labour.loadingLabel": "Loading labour and cost",
  "web.labour.loadingOther": "Loading other cost categories",
  "web.labour.rates": "Labour rates",
  "web.labour.noPeople": "There are no people or guests listed at this site.",
  "web.labour.person": "Person",
  "web.labour.role": "Role",
  "web.labour.hourly": "Rate per hour",
  "web.labour.from": "From",
  "web.labour.next": "Next change",
  "web.labour.actions": "Actions",
  "web.labour.roleGuest": "Guest",
  "web.labour.noRate": "No rate",
  "web.labour.changeRate": "Change rate for {name}",
  "web.labour.edit": "Edit",
  "web.labour.defaultNext": "Next change · {change}",
  "web.labour.timeCategories": "Time categories",
  "web.labour.retired": "Retired",
  "web.labour.default": "Default",
  "web.labour.multiplierValue": "× {value}",
  "web.labour.editCategory": "Edit {name}",
  "web.labour.addCategory": "Add category",
  "web.labour.visibilityOn":
    "Site readers can see labour cost. Rates and time sheet exports are limited to Managers and Admins.",
  "web.labour.visibilityOff":
    "Only Managers and Admins see labour rates and cost. Other readers see totals excluding labour.",
  "web.labour.editVisibility": "Edit visibility",
  "web.labour.newRate": "New rate per hour ({currency})",
  "web.labour.appliesFrom": "Applies from",
  "web.labour.clearDefault": "End this default rate",
  "web.labour.categoryName": "Category name",
  "web.labour.multiplier": "Multiplier",
  "web.labour.retire": "Retire this category",
  "web.labour.people": "People",
  "web.labour.everyone": "Everyone at {site} ({count})",
  "web.labour.period": "Period",
  "web.labour.through": "Through",
  "web.labour.csvHelp":
    "CSV, one row per finished time entry, with person, date, work order, category, hours, rate, multiplier and cost. Corrected entries show once, as corrected. Use this export for time and cost reporting.",
  "web.labour.stale":
    "These settings changed while you were editing. Reload the saved settings and reopen the edit.",
  "web.labour.reloadFailed":
    "Hum couldn’t reload the saved settings. Try again.",
  "web.labour.periodInvalid":
    "Choose a valid start and end date no more than 366 days apart.",
  "web.labour.rateInvalid":
    "Enter an hourly rate of zero or more with up to two decimal places, and an effective date.",
  "web.labour.exportEntries": {
    one: "Export {entries} entry",
    other: "Export {entries} entries",
  },
  "web.labour.exportPending": "Export – entries",
  "web.labour.exportSpokenEntries": {
    one: "{entries} entry",
    other: "{entries} entries",
  },
  "web.labour.exportPickOne": "Pick at least one person, or Everyone.",
  "web.labour.exportCountFailed": "Couldn’t count entries.",
  "web.labour.exportNoTimeYet": "No time logged at {site} yet.",
  "web.labour.saveRate": "Save rate",
  "web.labour.save": "Save changes",
  "web.labour.cancel": "Cancel",
  "web.labour.reload": "Reload settings",
  "web.labour.working": "Working…",
  "web.labour.peopleCount": { one: "{count} person", other: "{count} people" },
  "web.labour.pickerEveryoneAt": "Everyone at {site}",
  "web.labour.pickerEveryoneShort": "Everyone ({count})",
  "web.labour.pickerEveryone": "Everyone",
  "web.labour.pickerNobody": "Nobody picked",
  "web.labour.pickerTwo": "{first}, {second}",
  "web.labour.pickerFieldEveryone": {
    one: "People, Everyone at {site}, {count} person",
    other: "People, Everyone at {site}, {count} people",
  },
  "web.labour.pickerFieldEveryoneAt": "People, Everyone at {site}",
  "web.labour.pickerFieldPicked": "People, {count} picked: {names}",
  "web.labour.pickerFieldPickedCount": "People, {count} picked",
  "web.labour.pickerFieldNobody": "People, nobody picked",
  "web.labour.pickerSearch": "Search people",
  "web.labour.pickerPicked": "{count} picked",
  "web.labour.pickerClear": "Clear",
  "web.labour.pickerDone": "Done",
  "web.labour.pickerBack": "Back",
  "web.labour.pickerAccessEnded": "Access ended",
  "web.labour.pickerEntries": {
    one: "{entries} entry",
    other: "{entries} entries",
  },
  "web.labour.pickerNoCount": "–",
  "web.labour.pickerNoCountSpoken": "entry count unavailable",
  "web.labour.pickerLoading": "Loading people",
  "web.labour.pickerFailed": "Couldn’t load people",
  "web.labour.pickerOffline": "Offline. Picks still work.",
  "web.labour.pickerNeedsConnection": "People need a connection to load.",
  "web.labour.pickerNoResults": "No results for “{query}”",
  "web.labour.pickerScope": "Searching people at {site}.",
  "web.labour.pickerResetSearch": "Reset search",
  "web.labour.pickerMatches": {
    one: "{count} person matches",
    other: "{count} people match",
  },
  "web.notifications.title": "Notifications",
  "web.notifications.hum": "Hum",
  "web.notifications.bellLabel": "Notifications, {unread} unread",
  "web.notifications.close": "Close",
  "web.notifications.markAllRead": "Mark all read",
  "web.notifications.filterLabel": "Filter notifications",
  "web.notifications.filter.all": "All",
  "web.notifications.filter.unread": "Unread",
  "web.notifications.filter.unreadCount": "Unread · {unread}",
  "web.notifications.filter.mentions": "Mentions",
  "web.notifications.waiting": "Waiting for you",
  "web.notifications.requests": "Requests",
  "web.notifications.waitingSub": "{count} waiting · oldest {age}",
  "web.notifications.needReview": {
    one: "{count} needs review",
    other: "{count} need review",
  },
  "web.notifications.nothingToReview": "Nothing to review",
  "web.notifications.today": "Today",
  "web.notifications.earlier": "Earlier",
  "web.notifications.yesterday": "Yesterday",
  "web.notifications.upgradeOrders": {
    one: "{count} work order",
    other: "{count} work orders",
  },
  "web.notifications.moreOrders": "Load more work orders",
  "web.notifications.ordersFailed": "Couldn’t load work orders.",
  "web.notifications.updates": {
    one: "{count} update",
    other: "{count} updates",
  },
  "web.notifications.programMentioned": "{program} mentioned you on {code}",
  "web.notifications.who": "{name}, {role}",
  "web.notifications.unread": "Unread",
  "web.notifications.everyDevice": "Reading one marks it read on every device",
  "web.notifications.openFullList": "Open full list",
  "web.notifications.back": "Back",
  "web.notifications.emptyMentions": "No mentions yet",
  "web.notifications.noUnread": "No unread notifications",
  "web.notifications.showAll": "Show all notifications",
  "web.notifications.emptyTitle": "You’re up to date",
  "web.notifications.emptyBody":
    "Work assigned to you, mentions and changes to your work orders show here.",
  "web.notifications.emptyWaiting":
    "Requests and conflicts keep their counts in Waiting for you.",
  "web.notifications.loading": "Loading notifications",
  "web.notifications.loadFailedBody": "Hum couldn’t reach the list.",
  "web.notifications.loadOfflineBody": "Connect to Hum to load notifications.",
  "web.notifications.loadFailedTitle": "Couldn’t load notifications",
  "web.notifications.loadOlder": "Load older notifications",
  "web.notifications.loadingOlder": "Loading…",
  "web.notifications.olderFailed": "Couldn’t load older notifications.",
  "web.meters.meter": "Meter",
  "web.meters.meters": "Meters",
  "web.meters.railCount": "Meters · {count}",
  "web.meters.add": "Add meter",
  "web.meters.edit": "Edit meter",
  "web.meters.record": "Record reading",
  "web.meters.recordMany": "Record readings",
  "web.meters.lastConfirmed": "Last confirmed",
  "web.meters.forecast": "Forecast",
  "web.meters.flagAt": "Flag at",
  "web.meters.flagAtHelp": "the 30-day average, set by an Admin",
  "web.meters.flagAtRail": "{multiple} × the 30-day average · Admin",
  "web.meters.multiple": "{multiple} ×",
  "web.meters.hours": "Hours",
  "web.meters.counter": "Counter",
  "web.meters.hourUnit": "hr",
  "web.meters.numberUnit": "{value} {unit}",
  "web.meters.rate": "{reading} a day",
  "web.meters.averageLabel": "Average use per day, last 30 days",
  "web.meters.noForecast": "No forecast",
  "web.meters.noForecastHelp":
    "A forecast needs two confirmed readings in the last 30 days.",
  "web.meters.noForecastShortSpan":
    "A forecast needs readings at least a day apart in the last 30 days.",
  "web.meters.noPM": "No PM uses this meter yet",
  "web.meters.needsCheck": {
    one: "1 reading to check",
    other: "{count} readings to check",
  },
  "web.meters.check": "Check this reading",
  "web.meters.confirm": "Confirm reading",
  "web.meters.reset": "Record rollover or replacement",
  "web.meters.needsCheckBody":
    "{reading} on {when} {reason}. It’s saved. Hum leaves it out of the forecast and due points until someone confirms it or records a rollover or replacement.",
  "web.meters.needsCheckBodyHigh":
    "{reading} on {when} {reason}. It’s saved. Hum leaves it out of the forecast and due points until someone confirms it or corrects it.",
  "web.meters.checkRoles": "A Team lead, Planner or Supervisor can confirm it.",
  "web.meters.checkOffline": "Checking a reading needs a connection.",
  "web.meters.useChart": "Use per day · Last 30 days",
  "web.meters.earlier": "Previous reading on chart",
  "web.meters.later": "Next reading on chart",
  "web.meters.excluded": "Flagged · Excluded from forecast",
  "web.meters.findReading": "Show reading",
  "web.meters.chartAverage": "avg {value} a day",
  "web.meters.chartFlaggedOutline":
    "The flagged reading. Not counted until someone checks it.",
  "web.meters.readingsTitle": "Readings",
  "web.meters.filters": "Reading filters",
  "web.meters.all": "All",
  "web.meters.toCheck": "To check {count}",
  "web.meters.treeReadingWarning": "Has readings to check",
  "web.meters.voidCount": "Void {count}",
  "web.meters.when": "When",
  "web.meters.reading": "Reading",
  "web.meters.use": "Use",
  "web.meters.bySource": "By · source",
  "web.meters.status": "Status",
  "web.meters.actions": "Actions",
  "web.meters.readingActions": "Actions for {reading}",
  "web.meters.typed": "Typed",
  "web.meters.scanned": "Scanned",
  "web.meters.route": "Route checkpoint",
  "web.meters.sensor": "Sensor",
  "web.meters.api": "API",
  "web.meters.confirmedBy": "Flagged, confirmed by {name} {when}",
  "web.meters.voidBy": "Void · {name}: {reason}",
  "web.meters.voidReading": "Void reading…",
  "web.meters.showActivity": "Show in Activity",
  "web.meters.allReadingsActivity": "All readings activity",
  "web.meters.thisReading": "This reading",
  "web.meters.beforeIt": "Last confirmed before it",
  "web.meters.readingMeta": "{when} · {name} · {source}",
  "web.meters.voidTitle": "Void this reading?",
  "web.meters.voidBody":
    "It stays in the history, struck through, with who voided it, when and why. It’s never deleted. It counts for nothing: new readings compare with the last confirmed reading that isn’t void, and the forecast and due points are worked out again.",
  "web.meters.reason": "Reason",
  "web.meters.reasonHelp": "Required. Everyone who opens the meter sees it.",
  "web.meters.activityNote": "Goes in Activity and the audit trail.",
  "web.meters.voidSubmit": "Void reading",
  "web.meters.kind": "Kind",
  "web.meters.unit": "Unit",
  "web.meters.asset": "Asset",
  "web.meters.added": "Added",
  "web.meters.counts": "Counts",
  "web.meters.countsRule": "Confirmed readings only",
  "web.meters.skip": "Leave blank to skip",
  "web.meters.lastLine": "Last confirmed {reading} · {when}",
  "web.meters.lastNone": "Last confirmed —",
  "web.meters.delta": "{value} since {date}",
  "web.meters.taken": "Taken now, {when}. Readings are added, never edited.",
  "web.meters.saveCount": {
    one: "Save 1 reading",
    other: "Save {count} readings",
  },
  "web.meters.saveShort": "Save {count}",
  "web.meters.save": "Save",
  "web.meters.cancel": "Cancel",
  "web.meters.close": "Close",
  "web.meters.dismissCheck": "Not now",
  "web.meters.acceptedBy": "Accepted by {name}",
  "web.meters.editedBy": "Edited and confirmed by {name}",
  "web.meters.numberError": "Use numbers only, like 14,298.",
  "web.meters.recordFailed":
    "Couldn’t save. Nothing was saved, and what you typed is still here. Try Save again.",
  "web.meters.confirmFailed":
    "Couldn’t confirm this reading. Try Confirm reading again.",
  "web.meters.rolloverFailed":
    "Couldn’t record the rollover. What you typed is still here. Try Record rollover again.",
  "web.meters.replacementFailed":
    "Couldn’t record the replacement. What you typed is still here. Try Record replacement again.",
  "web.meters.voidFailed":
    "Couldn’t void this reading. Your reason is still here. Try Void reading again.",
  "web.meters.meterFailed":
    "Couldn’t save this meter. What you typed is still here.",
  "web.meters.meterChanged":
    "This meter has readings now. Its kind and unit stay fixed.",
  "web.meters.readingChanged":
    "This reading has changed. Check the current readings before trying again.",
  "web.meters.unknown":
    "Hum couldn’t verify the save. Refresh the readings before trying again. What you typed stays here.",
  "web.meters.unknownAdd":
    "Hum couldn’t verify whether it added this meter. Check the meter list before adding it again.",
  "web.meters.lower": "Lower than the last confirmed reading ({last})",
  "web.meters.lowerShort": "Lower than the last confirmed reading",
  "web.meters.lowerBody": "is lower than the last confirmed reading ({last})",
  "web.meters.lowerBodyShort": "is lower than the last confirmed reading",
  "web.meters.counterNext":
    "If the meter was replaced or rolled over, a Team lead, Planner or Supervisor records that next.",
  "web.meters.highUse":
    "{change} in {days}. More than {multiple} × the usual {average} a day",
  "web.meters.highUseShort": "More than {multiple} × the usual use per day",
  "web.meters.highUseBody":
    "implies more than {multiple} × the usual use per day",
  "web.meters.hoursLimit":
    "{change} in {days}. An hour meter can’t run more than 24 hours a day",
  "web.meters.hoursLimitShort":
    "An hour meter can’t run more than 24 hours a day",
  "web.meters.hoursLimitBody": "implies more than 24 hours a day",
  "web.meters.days": { one: "1 day", other: "{value} days" },
  "web.meters.lessThanDay": "less than a day",
  "web.meters.flagStillSaves":
    "It still saves. Hum leaves it out of the forecast until a Team lead, Planner or Supervisor checks it.",
  "web.meters.offline":
    "No connection. What you typed stays here. {action} turns back on when you’re online. The web doesn’t keep unsent readings.",
  "web.meters.confirmHelp":
    "if the meter really reads {value}. New readings compare with it, and it counts for the forecast and due points.",
  "web.meters.resetHelp":
    "if the counter started again or a new meter was fitted.",
  "web.meters.confirmNote": "Confirming goes in Activity and the audit trail.",
  "web.meters.rollover": "Rollover",
  "web.meters.replacement": "Replacement",
  "web.meters.rolloverHelp":
    "The counter passed its highest number and started again.",
  "web.meters.replacementHelp":
    "A new meter was fitted, or the old one was reset.",
  "web.meters.oldFinal": "Old meter’s final reading",
  "web.meters.oldFinalHelp": "At least the last confirmed, {value}",
  "web.meters.newStart": "New meter’s start reading",
  "web.meters.newStartHelp": "Usually 0",
  "web.meters.changedWhen": "When it changed",
  "web.meters.resetAtError":
    "Enter a time on or after the last confirmed reading.",
  "web.meters.resetFinalError":
    "Enter a final reading at least as high as the last confirmed reading.",
  "web.meters.resetStartError": "Enter zero or a positive reading.",
  "web.meters.carryUse": "Use carries on across the change",
  "web.meters.carryMath": "{before} + {after} = {total}",
  "web.meters.resetReadings": "{old} → {start}",
  "web.meters.countsNew": "Counts, on the new meter",
  "web.meters.stillWaiting": "The reading still needs checking.",
  "web.meters.duePoints": "Due points",
  "web.meters.dueShift":
    "Every due point on this meter moves by the same amount.",
  "web.meters.recordRollover": "Record rollover",
  "web.meters.recordReplacement": "Record replacement",
  "web.meters.name": "Name",
  "web.meters.nameExample": "For example, Run hours",
  "web.meters.nameError": "Give the meter a name.",
  "web.meters.unitError": "Give the meter a unit.",
  "web.meters.flagAtError": "Enter a multiple greater than zero.",
  "web.meters.hourUnitHelp": "Hours meters always use hr.",
  "web.meters.startingReading": "Starting reading (optional)",
  "web.meters.kindLocked":
    "Kind and unit stay fixed once the meter has readings.",
  "web.meters.flagAtSettingHelp":
    "Hum flags a reading when daily use is more than this many times the 30-day average. Hum skips this check when there’s no forecast or the average is zero.",
  "web.meters.adminSets": "An Admin sets this",
  "web.meters.noMeters": "No meters on this asset",
  "web.meters.noMetersEditor":
    "Add a meter to track run hours or counts. PMs can then fall due on a reading.",
  "web.meters.noMetersReader": "A Planner or Storekeeper can add one.",
  "web.meters.noReadings": "No readings yet",
  "web.meters.noConfirmed": "No confirmed reading yet",
  "web.meters.loading": "Loading readings",
  "web.meters.noConnection": "No connection",
  "web.meters.offlineBody": "Connect to Hum to load readings.",
  "web.meters.loadFailedTitle": "Couldn’t load readings",
  "web.meters.offlineSaved": "Saved {when}",
  "web.meters.tryAgain": "Try again",
  "web.meters.refreshFailed":
    "Couldn’t refresh. Showing the last readings this device saved.",
  "web.meters.noFlagged": "No readings to check",
  "web.meters.noVoids": "No void readings",
  "web.meters.showAll": "Show all readings",
  "web.meters.lateEntry": "Late entry · {reason}",
  "web.meters.held": "Waiting for a Supervisor · guest access ended",
  "web.meters.lateRetired": "Sent after the asset retired",
  "web.meters.lateAccess": "Sent after access ended",
  "web.meters.lateClosed": "Sent after the PM closed",
  "web.meters.lateCancelled": "Sent after the PM was cancelled",
  "web.meters.lateCompleted": "Sent after the PM was completed",
  "web.meters.lateSignedOff": "Sent after sign-off",
  "web.meters.overview": "Overview",
  "web.meters.details": "Details",
  "web.meters.activity": "Activity",
  "web.meters.activityCount": "Activity · {count}",
  "web.meters.views": "Meter views",
  "web.meters.dash": "—",
  "web.webhookLog.title": "Webhook delivery log",
  "web.webhookLog.settings": "Settings",
  "web.webhookLog.webhooks": "Webhooks",
  "web.webhookLog.subtitle":
    "Every event Hum sent, tried to send or skipped at {site}. Entries are removed after 30 days.",
  "web.webhookLog.ledgerLabel": "Webhook delivery log for {site}",
  "web.webhookLog.column.choose": "Choose",
  "web.webhookLog.column.webhook": "Webhook",
  "web.webhookLog.column.result": "Result",
  "web.webhookLog.column.nextTry": "Next try",
  "web.webhookLog.chooseRow": "Choose {row}",
  "web.webhookLog.row": "{webhook}, {event}, {time}",
  "web.webhookLog.entryLine": "{time} · {webhook} · {event}",
  "web.webhookLog.removedWebhook": "{name}, removed",
  "web.webhookLog.event.test": "Test",
  "web.webhookLog.event.unknown": "Event",
  "web.webhookLog.record.work_order": "Work order",
  "web.webhookLog.record.asset": "Asset",
  "web.webhookLog.record.document": "Document",
  "web.webhookLog.record.equipment_flag": "Equipment flag",
  "web.webhookLog.record.request": "Request",
  "web.webhookLog.record.pm": "PM",
  "web.webhookLog.record.part": "Part",
  "web.webhookLog.record.meter_reading": "Meter reading",
  "web.webhookLog.record.location": "Location",
  "web.webhookLog.record.vendor": "Vendor",
  "web.webhookLog.record.purchase_request": "Purchase request",
  "web.webhookLog.record.purchase_order": "Purchase order",
  "web.webhookLog.record.report_run": "Report",
  "web.webhookLog.record.sync_conflict": "Conflict",
  "web.webhookLog.record.agent": "Agent",
  "web.webhookLog.record.agent_proposal": "Agent proposal",
  "web.webhookLog.record.agent_grant": "Agent access",
  "web.webhookLog.record.site": "Site",
  "web.webhookLog.record.home_default": "Home default",
  "web.webhookLog.record.part_stock_alert": "Stock alert",
  "web.webhookLog.record.part_transfer_site": "Part transfer",
  "web.webhookLog.openRecord": "Open {record}",
  "web.webhookLog.result.accepted": "Accepted",
  "web.webhookLog.result.retry": "Trying again",
  "web.webhookLog.result.waiting": "Waiting to be sent",
  "web.webhookLog.result.failed": "Failed",
  "web.webhookLog.result.skipped": "Skipped",
  "web.webhookLog.answered": "Answered {status}.",
  "web.webhookLog.noAnswer": "No answer.",
  "web.webhookLog.triedTimes": {
    one: "Tried {count} time.",
    other: "Tried {count} times.",
  },
  "web.webhookLog.skipped.paused": "Webhook was paused",
  "web.webhookLog.skipped.workspace": "Workspace was read-only",
  "web.webhookLog.skipped.off": "Webhook was switched off",
  "web.webhookLog.skipped.removed": "Webhook was removed",
  "web.webhookLog.skipped.no_access":
    "What the webhook runs as may not see this",
  "web.webhookLog.skipped.unsubscribed":
    "Webhook no longer asks for this event",
  "web.webhookLog.skipped.changed": "Webhook changed while this was being sent",
  "web.webhookLog.skipped.secret": "Webhook’s signing secret couldn’t be used",
  "web.webhookLog.skipped.other": "Hum didn’t send it",
  "web.webhookLog.refusal.too_large": "This event was too large to send.",
  "web.webhookLog.refusal.other": "Hum can’t send to this address.",
  "web.webhookLog.filter.allResults": "All results",
  "web.webhookLog.filter.allWebhooks": "All webhooks",
  "web.webhookLog.emptyTitle": "No webhook deliveries in the last 30 days",
  "web.webhookLog.emptyBody":
    "Events Hum sends to a webhook from {site} show here for 30 days, then are removed.",
  "web.webhookLog.noMatches": "No deliveries match these filters.",
  "web.webhookLog.failedTitle": "Couldn’t load the webhook delivery log",
  "web.webhookLog.loading": "Loading the webhook delivery log",
  "web.webhookLog.offline":
    "No connection. Showing what was loaded at {time}. Filters, Refresh, older entries and sending again need a connection.",
  "web.webhookLog.olderRemoved": "Older entries were removed after 30 days.",
  "web.webhookLog.refusedTitle":
    "Only an Admin at {site} can read webhook deliveries.",
  "web.webhookLog.chosen": "{count} chosen",
  "web.webhookLog.sendAgain": "Send again",
  "web.webhookLog.sendCount": "Send {count} again",
  "web.webhookLog.sending": "Sending…",
  "web.webhookLog.confirmTitle": "Send {count} deliveries again?",
  "web.webhookLog.confirmBody": "They may arrive in any order.",
  "web.webhookLog.cancel": "Cancel",
  "web.webhookLog.wait.offline": "Sending again needs a connection.",
  "web.webhookLog.wait.readOnly":
    "This workspace is read-only, so webhooks send nothing.",
  "web.webhookLog.wait.paused": "{name} is paused. Resume it first.",
  "web.webhookLog.wait.failures": "{name} is switched off. Switch it on first.",
  "web.webhookLog.wait.restore":
    "Switch {name} on with its new signing secret first.",
  "web.webhookLog.wait.tooMany":
    "Hum sends {max} at a time. Choose {max} or fewer.",
  "web.webhookLog.wait.unsettled":
    "Hum hasn’t settled the last send yet. Finish that one first.",
  "web.webhookLog.sent": {
    one: "{count} delivery was sent again.",
    other: "{count} deliveries were sent again.",
  },
  "web.webhookLog.alreadySent": {
    one: "{count} delivery had already been sent again. Hum didn’t send it twice.",
    other:
      "{count} deliveries had already been sent again. Hum didn’t send them twice.",
  },
  "web.webhookLog.sentAccepted": {
    one: "{count} was accepted.",
    other: "{count} were accepted.",
  },
  "web.webhookLog.sentNotAccepted": {
    one: "{count} wasn’t accepted.",
    other: "{count} weren’t accepted.",
  },
  "web.webhookLog.sentUnread": {
    one: "{count} result couldn’t be loaded. Refresh to see it.",
    other: "{count} results couldn’t be loaded. Refresh to see them.",
  },
  "web.webhookLog.unreached": {
    one: "Hum couldn’t send {count} this time. You can send it again.",
    other: "Hum couldn’t send {count} this time. You can send them again.",
  },
  "web.webhookLog.notSentNow": {
    one: "{count} wasn’t sent. What its webhook runs as may not see it, the webhook may have changed, or a try was already on its way.",
    other:
      "{count} weren’t sent. What their webhook runs as may not see them, the webhook may have changed, or a try was already on its way.",
  },
  "web.webhookLog.noReply": {
    one: "Hum didn’t answer, so {count} delivery may or may not have been sent again. Trying again won’t send it twice.",
    other:
      "Hum didn’t answer, so {count} deliveries may or may not have been sent again. Trying again won’t send them twice.",
  },
  "web.webhookLog.unfinished": {
    one: "Hum is still sending {count} delivery, or stopped part way. Check again in a minute. If this stays, look at its tries before you send it again.",
    other:
      "Hum is still sending {count} deliveries, or stopped part way. Check again in a minute. If this stays, look at their tries before you send them again.",
  },
  "web.webhookLog.checkAgain": "Check again",
  "web.webhookLog.checked": "I’ve looked at the tries",
  "web.webhookLog.refused.gone":
    "Nothing was sent. A delivery is no longer in the log, or its webhook was removed. Refresh, then choose again.",
  "web.webhookLog.refused.off":
    "Nothing was sent. A webhook is paused or switched off.",
  "web.webhookLog.refused.readOnly":
    "Nothing was sent. This workspace is read-only, so webhooks send nothing.",
  "web.webhookLog.refused.unavailable":
    "Nothing was sent. This version of Hum can’t send it yet.",
  "web.webhookLog.refused.other": "Nothing was sent. Try again in a minute.",
  "web.webhookLog.involved": "Deliveries to look at",
  "web.webhookLog.happened": "Happened {happened}. Reached Hum {reached}.",
  "web.webhookLog.deliveryId": "Delivery ID",
  "web.webhookLog.copyId": "Copy",
  "web.webhookLog.tries": "Tries",
  "web.webhookLog.noTries": "Not tried yet.",
  "web.webhookLog.try": "Sent, {time}",
  "web.webhookLog.tryBy": "Sent again by {name}, {time}",
  "web.webhookLog.tryByHand": "Sent again by hand, {time}",
  "web.webhookLog.nextTry": "Next try {time}.",
  "web.webhookLog.detailGone":
    "This delivery is no longer in the log. Entries are removed after 30 days.",
  "web.webhookLog.detailFailed": "Couldn’t load this delivery’s tries.",
  "web.webhookLog.detailLoading": "Loading this delivery’s tries",
  "web.deliveryLog.title": "Delivery log",
  "web.deliveryLog.openLog": "Open log",
  "web.deliveryLog.manage": "Manage",
  "web.deliveryLog.notifications": "Notifications",
  "web.deliveryLog.breadcrumb": "Breadcrumb",
  "web.deliveryLog.back": "Notifications",
  "web.deliveryLog.entries": {
    one: "{shown} entry",
    other: "{shown} entries",
  },
  "web.deliveryLog.matches": {
    one: "{shown} match",
    other: "{shown} matches",
  },
  "web.deliveryLog.refresh": "Refresh",
  "web.deliveryLog.subtitle":
    "Every push and email Hum sent, tried to send or dropped at {site}, so “I never got it” can be checked. Entries are removed after 90 days. This isn’t the audit trail.",
  "web.deliveryLog.ledgerLabel": "Delivery log for {site}",
  "web.deliveryLog.filters": "Filters",
  "web.deliveryLog.column.when": "When",
  "web.deliveryLog.column.channel": "Channel",
  "web.deliveryLog.column.event": "Event",
  "web.deliveryLog.column.recipient": "Recipient",
  "web.deliveryLog.column.record": "Record",
  "web.deliveryLog.column.outcome": "Outcome",
  "web.deliveryLog.outcomeTip":
    "Email: accepted by your mail server. Push: the phone confirmed it.",
  "web.deliveryLog.channel.push": "Push",
  "web.deliveryLog.channel.email": "Email",
  "web.deliveryLog.event.invite": "Invite",
  "web.deliveryLog.event.passwordReset": "Password reset",
  "web.deliveryLog.event.scheduledReport": "Scheduled report",
  "web.deliveryLog.event.fullExport": "Full export",
  "web.deliveryLog.event.requesterUpdate":
    "My request decided, or a message on it",
  "web.deliveryLog.outsideHum": "Requester (outside Hum)",
  "web.deliveryLog.request": "Request",
  "web.deliveryLog.noRecord": "—",
  "web.deliveryLog.noEvent": "—",
  "web.deliveryLog.dayToday": "Today · {day}",
  "web.deliveryLog.stackedLine": "{time} · {channel} · {event}",
  "web.deliveryLog.outcome.sent": "Sent",
  "web.deliveryLog.outcome.delivered": "Delivered",
  "web.deliveryLog.outcome.failed": "Failed",
  "web.deliveryLog.outcome.notSent": "Not sent",
  "web.deliveryLog.detail.mailOff": "mail service turned off",
  "web.deliveryLog.detail.noSealedKey":
    "placeholder (this phone had no Sealed text key yet)",
  "web.deliveryLog.detail.relayUnreachable":
    "Can’t reach Hum’s push relay. The inbox has it.",
  "web.deliveryLog.detail.relayRateLimited":
    "Held by Hum’s push relay (rate limit). The inbox has it.",
  "web.deliveryLog.detail.invalidDevice":
    "This phone no longer takes pushes from Hum (signed out, or Hum was removed). The inbox has it.",
  "web.deliveryLog.detail.reasonHint": "{reason} {hint}",
  "web.deliveryLog.mail.connect": "Hum couldn’t reach {server}.",
  "web.deliveryLog.mail.connectNoServer": "Hum couldn’t reach the mail server.",
  "web.deliveryLog.mail.connectHint": "Check the host and port.",
  "web.deliveryLog.mail.timeout": "The server didn’t answer in 30 seconds.",
  "web.deliveryLog.mail.timeoutHint":
    "Check the host, port and any firewall between Hum and the server.",
  "web.deliveryLog.mail.auth":
    "The server refused the username or password ({code}).",
  "web.deliveryLog.mail.authNoCode":
    "The server refused the username or password.",
  "web.deliveryLog.mail.authHint":
    "Check the sign-in, or replace the password.",
  "web.deliveryLog.mail.starttls":
    "The server at {server} didn’t answer STARTTLS.",
  "web.deliveryLog.mail.starttlsNoServer": "The server didn’t answer STARTTLS.",
  "web.deliveryLog.mail.starttlsHint": "Port 465 usually needs TLS.",
  "web.deliveryLog.mail.tls": "The server at {server} didn’t start TLS.",
  "web.deliveryLog.mail.tlsNoServer": "The server didn’t start TLS.",
  "web.deliveryLog.mail.tlsHint": "Port 587 usually needs STARTTLS.",
  "web.deliveryLog.mail.certificate": "The server’s certificate isn’t trusted.",
  "web.deliveryLog.mail.certificateHint":
    "Ask whoever runs the server for a valid certificate.",
  "web.deliveryLog.mail.sender":
    "The server refused the From address ({code}).",
  "web.deliveryLog.mail.senderNoCode": "The server refused the From address.",
  "web.deliveryLog.mail.senderHint":
    "Use an address this server is allowed to send from.",
  "web.deliveryLog.mail.refused": "The server refused the email ({code}).",
  "web.deliveryLog.mail.interrupted": "Hum stopped before the server answered.",
  "web.deliveryLog.mail.interruptedHint":
    "Hum didn’t hear whether it left, and tries again while mail service is on.",
  "web.deliveryLog.mail.interruptedRestored":
    "Hum couldn’t confirm delivery. It won’t resend this email after restore.",
  "web.deliveryLog.mail.unknown": "Hum couldn’t send the email.",
  "web.deliveryLog.mail.settingsHint": "Check the settings, then send a test.",
  "web.deliveryLog.tried": "Tried {count} times",
  "web.deliveryLog.sealed": "Sealed text",
  "web.deliveryLog.filter.outcome": "Outcome",
  "web.deliveryLog.filter.channel": "Channel",
  "web.deliveryLog.filter.person": "Person",
  "web.deliveryLog.filter.report": "Report",
  "web.deliveryLog.filter.schedule": "Schedule",
  "web.deliveryLog.filter.allReports": "All reports",
  "web.deliveryLog.filter.allSchedules": "All schedules",
  "web.deliveryLog.filter.unavailable": "Not available",
  "web.deliveryLog.reportSchedule": "{report} · {schedule}",
  "web.deliveryLog.filter.chip": "{label}: {value}",
  "web.deliveryLog.filter.all": "All",
  "web.deliveryLog.filter.anyone": "Anyone",
  "web.deliveryLog.filter.allOutcomes": "All outcomes",
  "web.deliveryLog.filter.search": "Name or email address",
  "web.deliveryLog.filter.searching": "Searching…",
  "web.deliveryLog.filter.noPeople": "No one matches.",
  "web.deliveryLog.filter.searchFailed": "Couldn’t search. Try again.",
  "web.deliveryLog.filter.clear": "Clear {label}",
  "web.deliveryLog.filter.more": "More filters ({count})",
  "web.deliveryLog.filter.fewer": "Fewer filters",
  "web.deliveryLog.clearFilters": "Clear filters",
  "web.deliveryLog.showing": "Showing {shown} of {total} · newest first",
  "web.deliveryLog.loadOlder": "Load older entries",
  "web.deliveryLog.loadingOlder": "Loading…",
  "web.deliveryLog.olderRemoved": "Older entries were removed after 90 days.",
  "web.deliveryLog.olderFailed": "Couldn’t load older entries.",
  "web.deliveryLog.tryAgain": "Try again",
  "web.deliveryLog.emptyTitle": "No delivery entries in the last 90 days",
  "web.deliveryLog.emptyBody":
    "Pushes and emails Hum sends at {site} show here for 90 days, then are removed.",
  "web.deliveryLog.noMatches": "No entries match these filters.",
  "web.deliveryLog.failedTitle": "Delivery log didn’t load",
  "web.deliveryLog.failedBody": "Hum couldn’t reach the server.",
  "web.deliveryLog.offline":
    "No connection. Showing what was loaded at {time}. Filters, Refresh and older entries need a connection.",
  "web.deliveryLog.offlineNothing":
    "No connection. The delivery log needs a connection to load.",
  "web.deliveryLog.loading": "Loading delivery log",
  "web.pushMode.title": "Push from this server",
  "web.pushMode.selfHosted": "Self-hosted only",
  "web.pushMode.fetch.title": "Fetch text from this server",
  "web.pushMode.fetch.body":
    "Default. The relay carries a sealed wake-up; each phone fetches the words from your server. If it can’t reach the server in time, the push says only “New activity in Hum”.",
  "web.pushMode.sealed.title": "Sealed text",
  "web.pushMode.sealed.body":
    "The short text travels inside the push, encrypted for that phone only. The relay, Apple and Google see ciphertext. Works off-site and over VPN.",
  "web.pushMode.off.title": "Off",
  "web.pushMode.off.body": "No pushes. Inbox and email still work.",
  "web.pushMode.scope": "Applies to every site on this server.",
  "web.pushMode.relayNote":
    "Pushes reach phones through Hum’s free relay, then Apple and Google. The relay never sees record content.",
  "web.pushMode.noConnection": "No connection",
  "web.pushMode.saving": "Saving…",
  "web.pushMode.loadFailed": "Couldn’t load how pushes travel.",
  "web.pushMode.tryAgain": "Try again",
  "web.pushMode.saveFailed": "Couldn’t confirm the push setting. Try again.",
  "web.pushMode.done.fetch": "Pushes now fetch their text from this server.",
  "web.pushMode.done.sealed":
    "Pushes now carry sealed text. Phones get their key the next time they open Hum.",
  "web.pushMode.done.off":
    "Push from this server is off. Inbox and email still work.",
  "web.pushMode.offTitle": "Turn off push from this server?",
  "web.pushMode.offBody":
    "Nobody on this server gets pushes on their phone. Inbox and email still work, and you can turn push back on here.",
  "web.pushMode.keep": "Keep push",
  "web.pushMode.turnOff": "Turn off push",
  "web.pushMode.turningOff": "Turning off…",
  "web.fullExport.title": "Full export",
  "web.fullExport.lede":
    "All of {organisation} in one file that is yours to keep, across every site.",
  "web.fullExport.atTime": "at {time}",
  "web.fullExport.onDay": "on {day} at {time}",
  "web.fullExport.make": "Make a full export",
  "web.fullExport.makeNew": "Make a new one",
  "web.fullExport.tryAgain": "Try again",
  "web.fullExport.starting": "Starting…",
  "web.fullExport.startFailed": "Hum couldn’t start the export. Try again.",
  "web.fullExport.downloadSize": "Download {size}",
  "web.fullExport.none.title": "Take everything as it is now",
  "web.fullExport.none.body":
    "Hum builds the file in the background, and it holds Hum as it is at the moment you start. Everyone can keep working.",
  "web.fullExport.none.bodyLast": {
    one: "Hum builds the file in the background, and it holds Hum as it is at the moment you start. Everyone can keep working. The last one took {count} minute.",
    other:
      "Hum builds the file in the background, and it holds Hum as it is at the moment you start. Everyone can keep working. The last one took {count} minutes.",
  },
  "web.fullExport.building.title": "Building the export",
  "web.fullExport.building.bodyEmail":
    "It holds Hum as it was {moment}. Everyone can keep working, and you can leave this page. Hum emails you when it’s ready.",
  "web.fullExport.building.body":
    "It holds Hum as it was {moment}. Everyone can keep working, and you can leave this page. Come back to this page when it’s ready.",
  "web.fullExport.building.progress": "How much of the export is done",
  "web.fullExport.building.step": "{group}, {done} of {total}",
  "web.fullExport.building.started": "Started {time} by {name}",
  "web.fullExport.ready.title": "Ready to download",
  "web.fullExport.ready.body":
    "Hum as it was {moment}. One ZIP file, {size}, made by {name}.",
  "web.fullExport.ready.by": "Download it by {day}, {time}.",
  "web.fullExport.ready.after": "After that Hum deletes the file.",
  "web.fullExport.failed.title": "Couldn’t finish the export",
  "web.fullExport.failed.noRoom":
    "The server ran out of room {moment}. Nothing in Hum changed, and the unfinished file was deleted.",
  "web.fullExport.failed.noRoomNeeds":
    "The server ran out of room {moment}. The export needs about {size} free. Nothing in Hum changed, and the unfinished file was deleted.",
  "web.fullExport.failed.unknown":
    "Something went wrong on the server {moment}. Nothing in Hum changed, and the unfinished file was deleted.",
  "web.fullExport.failed.access":
    "Hum stopped it {moment}, because {name} is no longer an Admin for all sites. Nothing in Hum changed, and the unfinished file was deleted.",
  "web.fullExport.expired.title": "This download has expired",
  "web.fullExport.expired.body": "Hum deleted the file {moment}.",
  "web.fullExport.contents.title": "What’s in it",
  "web.fullExport.group.people": "People, crews and roles",
  "web.fullExport.group.assets": "Assets and locations",
  "web.fullExport.group.work": "Work orders and requests",
  "web.fullExport.group.pms": "PMs and routes",
  "web.fullExport.group.parts": "Parts, stock and purchasing",
  "web.fullExport.group.files": "Photos, documents and recordings",
  "web.fullExport.group.audit": "Audit trail",
  "web.fullExport.never":
    "Never in it: passwords, keys, secrets and who is signed in. Keep the file somewhere safe all the same. It holds people’s names and everything they wrote.",
  "web.fullExport.earlier.title": "Earlier exports",
  "web.fullExport.earlier.when": "{day}, {time}",
  "web.fullExport.earlier.deleted": "Deleted {day}",
  "web.fullExport.earlier.download": "Download",
  "web.fullExport.earlier.downloadOf": "Download the export of {when}",
  "web.fullExport.restore":
    "To bring an export back, set up Hum on a new server and choose Restore from an export.",
  "web.fullExport.loading": "Loading full exports",
  "web.fullExport.loadFailed": "Couldn’t load full exports",
  "web.fullExport.loadFailedBody": "Something went wrong on the server.",
  "web.fullExport.loadOffline": "Connect to see them.",
  "web.fullExport.offline":
    "No connection. An export that is being built goes on.",
  "web.fullExport.lostAccess":
    "Full export is for Admins of all sites. Your role changed.",
  "web.fullExport.toast.ready": "The full export is ready",
  "web.fullExport.toast.failed": "Couldn’t finish the full export",
  "web.fullExport.toast.open": "Open",
  "web.restore.choice.title": "Set up Hum",
  "web.restore.choice.intro":
    "This server is new. Start with an empty Hum, or bring one back from a full export.",
  "web.restore.choice.fresh": "Start fresh",
  "web.restore.choice.freshHelp":
    "Create your organisation, your admin login and your first site.",
  "web.restore.choice.restore": "Restore from an export",
  "web.restore.choice.restoreHelp":
    "Bring back a whole Hum as it was: records, photos, people and history.",
  "web.restore.offline":
    "Restoring needs a connection. Check Wi-Fi or the network, then try again.",
  "web.restore.tryAgain": "Try again",
  "web.restore.file.title": "Choose the export",
  "web.restore.file.intro":
    "The ZIP file that Hum made under Settings › Full export. Give this server the old server’s address before you start, so phones find it. Nothing is restored until you say so.",
  "web.restore.file.drop": "Drop the ZIP file here",
  "web.restore.file.choose": "Choose file",
  "web.restore.file.roomLeast":
    "This file needs at least {needed} free, and the server has {free}. Make room, then choose it again.",
  "web.restore.file.roomUnknown":
    "The server doesn’t have enough room for this file. Make room, then choose it again.",
  "web.restore.room.gb": "{value} GB",
  "web.restore.room.mb": "{value} MB",
  "web.restore.file.gone":
    "The server no longer has this file. Choose it again.",
  "web.restore.file.unreadable":
    "This browser can’t read the file any more. Choose it again.",
  "web.restore.upload.keepOpen":
    "Keep this page open. If the connection drops, Hum carries on where it stopped.",
  "web.restore.upload.sending": "Uploading, {done} of {total}",
  "web.restore.upload.waiting": "Waiting for the connection, {done} of {total}",
  "web.restore.upload.progress": "How much of the file is uploaded",
  "web.restore.upload.stop": "Stop",
  "web.restore.upload.saidSending": "Uploading",
  "web.restore.upload.saidWaiting": "Waiting for the connection",
  "web.restore.check.busy": "Checking the files",
  "web.restore.check.done":
    "Every file is here and none has changed since the export was made.",
  "web.restore.check.change": "Change",
  "web.restore.check.from": "From",
  "web.restore.check.made": "Made",
  "web.restore.check.madeBy": "{day} at {time} by {name}",
  "web.restore.check.holds": "Holds",
  "web.restore.check.records": {
    one: "{total} record",
    other: "{total} records",
  },
  "web.restore.check.files": { one: "{total} file", other: "{total} files" },
  "web.restore.check.all": "{records}, {files}, {size}",
  "web.restore.check.hum": "Hum",
  "web.restore.check.version": "Version {version}. This server runs {current}",
  "web.restore.check.older":
    "Version {version}. This server runs {current} and brings it up to date",
  "web.restore.admin.title": "Create your admin login",
  "web.restore.admin.intro":
    "Passwords are never in an export. Choose which Admin you are and set a new one.",
  "web.restore.admin.youAre": "You are",
  "web.restore.admin.choose": "Choose an Admin",
  "web.restore.admin.option": "{name}, {email}",
  "web.restore.admin.blank": "Choose which Admin you are.",
  "web.restore.admin.notEligible":
    "This person can’t sign in as an Admin. Choose another.",
  "web.restore.means.title": "Hum goes back to {day}, {time}",
  "web.restore.means.intro": "That is when this export was made.",
  "web.restore.means.work": "Work done after that isn’t in it",
  "web.restore.means.workBody":
    "Anything saved in the old Hum since {day}, {time} won’t come back. Stop work there before you go on.",
  "web.restore.means.phones": "Phones sign in again and download everything",
  "web.restore.means.phonesBody":
    "Phones look for Hum at the old server’s address, so this server must have it and the old one must be off. Once a phone has everything, changes still waiting on it are sent and saved once. Where one differs from what came back, a person chooses. Changes the old Hum had already saved after {time} are not on phones to send again.",
  "web.restore.means.passwords": "Everyone sets a new password",
  "web.restore.means.passwordsBody":
    "Work, history and roles are as they were. Passwords and keys were never in the export.",
  "web.restore.means.off": "Some things come back switched off",
  "web.restore.means.offBody":
    "Webhooks, automation rules, agents and integrations, and invitations. You switch them on afterwards. A restore tells nobody and sends nothing.",
  "web.restore.means.restore": "Restore {organisation}",
  "web.restore.means.starting": "Starting the restore…",
  "web.restore.refused.title": "This export can’t be restored",
  "web.restore.refused.changed": {
    one: "One file isn’t the same as when the export was made. It was damaged or changed since.",
    other:
      "{many} files aren’t the same as when the export was made. They were damaged or changed since.",
  },
  "web.restore.refused.missing": {
    one: "One file that belongs in it is missing.",
    other: "{many} files that belong in it are missing.",
  },
  "web.restore.refused.damaged": "It was damaged or changed since it was made.",
  "web.restore.refused.after":
    "Nothing was restored. Download the export again, or make a new one in the old Hum.",
  "web.restore.refused.fileChanged": "Changed",
  "web.restore.refused.fileMissing": "Missing",
  "web.restore.refused.files": "Files that are changed or missing",
  "web.restore.refused.more": {
    one: "Show {count} more",
    other: "Show {count} more",
  },
  "web.restore.refused.limit":
    "It holds more than this server can restore. Nothing was restored.",
  "web.restore.refused.newerTitle": "This export is from a newer Hum",
  "web.restore.refused.newer":
    "It was made with Hum {found}, and this server runs Hum {supported}. Update this server to {found} or later, then choose the file again.",
  "web.restore.refused.newerUnknown":
    "This server runs an older Hum than the one that made it. Update this server, then choose the file again.",
  "web.restore.refused.notHumTitle": "This isn’t a full export from Hum",
  "web.restore.refused.notHum":
    "{file} isn’t a file that Hum made. Choose the ZIP as it was downloaded, not one packed again.",
  "web.restore.refused.notHumUnnamed":
    "This isn’t a file that Hum made. Choose the ZIP as it was downloaded, not one packed again.",
  "web.restore.refused.another": "Choose another file",
  "web.restore.refused.setUpTitle": "This server is already set up",
  "web.restore.refused.setUp":
    "Someone set it up while this page was open. An export only goes into a new server, so nothing here can be overwritten.",
  "web.restore.many.2": "Two",
  "web.restore.many.3": "Three",
  "web.restore.many.4": "Four",
  "web.restore.many.5": "Five",
  "web.restore.many.6": "Six",
  "web.restore.many.7": "Seven",
  "web.restore.many.8": "Eight",
  "web.restore.many.9": "Nine",
  "web.restore.busy.title": "Restoring {organisation}",
  "web.restore.busy.titleOther": "Restoring an export",
  "web.restore.busy.intro":
    "You can close this page and open this address again to see how far it is.",
  "web.restore.busy.progress": "How much is restored",
  "web.restore.busy.left": {
    one: "About {count} minute left",
    other: "About {count} minutes left",
  },
  "web.restore.busy.finishing": "Everything is copied. Finishing the restore",
  "web.restore.busy.of": "{done} of {total}",
  "web.restore.busy.next": "Next",
  "web.restore.busy.done": "Restored",
  "web.restore.busy.now": "Restoring now",
  "web.restore.busy.offline": "The restore runs on the server and goes on.",
  "web.restore.stopped.title": "The restore stopped",
  "web.restore.stopped.noRoom":
    "The server ran out of room. Hum took everything out again, so this server is new, as before.",
  "web.restore.stopped.noRoomNeeds":
    "The server ran out of room. Hum took everything out again, so this server is new, as before. It needs about {size} free.",
  "web.restore.stopped.interrupted":
    "The server restarted. Hum took everything out again, so this server is new, as before.",
  "web.restore.stopped.failed":
    "Something went wrong on the server. Hum took everything out again, so this server is new, as before.",
  "web.restored.title": "{organisation} is back",
  "web.restored.lede": "Hum is as it was {moment}. Nobody else has been told.",
  "web.restored.back": "{records} and {files} came back, all checked",
  "web.restored.records": { one: "{n} record", other: "{n} records" },
  "web.restored.files": { one: "{n} file", other: "{n} files" },
  "web.restored.finished": "Finished {moment}.",
  "web.restored.off.title": "Came back switched off",
  "web.restored.again.title": "Set up again",
  "web.restored.webhooks": "Webhooks, {n}",
  "web.restored.webhooks.line":
    "Each gets a new signing secret. Put it in the system that listens.",
  "web.restored.automations": "Automation rules, {n}",
  "web.restored.automations.line": "Look through each one, then switch it on.",
  "web.restored.agents": "Agents and integrations, {n}",
  "web.restored.agents.line": "Each needs a new key. The old ones don’t work.",
  "web.restored.invitations": "Invitations, {n}",
  "web.restored.invitations.line":
    "Make a new link for each one. The old links don’t work.",
  "web.restored.mail": { one: "Mail", other: "Mail, {n} sites" },
  "web.restored.mail.line":
    "Type the mail server’s password again. Hum can’t email anyone until then.",
  "web.restored.passwords": "Passwords for everyone else, {n}",
  "web.restored.passwords.line":
    "With mail set up, each person uses Forgot password. Without it, copy a reset link for each.",
  "web.restored.ai": "AI",
  "web.restored.ai.line":
    "Enter the provider’s key again. Everything else in Hum works without it.",
  "web.restored.open": "Open",
  "web.restored.openRow": "Open {name}",
  "web.restored.toFinish": "{n} to finish",
  "web.restored.settles":
    "Each line goes when it’s settled. What you leave off stays off.",
  "web.restored.close": "Close this list",
  "web.restored.closing": "Closing…",
  "web.restored.closeFailed": "Hum couldn’t close the list. Try again.",
  "web.restored.offline": "No connection. This is the list as Hum last had it.",
  "web.restored.notChecked":
    "Hum couldn’t check what a restore left to finish. You can still make and download an export.",
  "web.offSinceRestore.agent": "Off since the restore on {day}",
  "web.offSinceRestore.link": "Link off since the restore on {day}",
  "web.offSinceRestore.password": "No password since the restore",
  "web.offSinceRestore.filter.agent": "Off since the restore",
  "web.offSinceRestore.filter.link": "Link off since the restore",
  "web.offSinceRestore.issueKey": "Switch on and issue new key",
  "web.offSinceRestore.makeLink": "Make new link",
  "web.mailService.title": "Mail service",
  "web.mailService.lede":
    "Hum emails invites, password resets, requester updates and the notifications people choose, through your own mail server. Applies to {site} only.",
  "web.mailService.connections": "Connections",
  "web.mailService.meta.off": "Off",
  "web.mailService.meta.on": "On",
  "web.mailService.meta.failed": "Failed",
  "web.mailService.statusOff":
    "Off · Nothing is emailed at {site}. Invites and password resets use copied links.",
  "web.mailService.statusOffSinceRestore":
    "Off since the restore on {day} · Type the password, then save. Invites and password resets use copied links until then.",
  "web.mailService.statusSent": "On · last email sent {time}",
  "web.mailService.statusNoneSent": "On · no email sent yet",
  "web.mailService.failedToday": "Last send failed · {time} today",
  "web.mailService.failedOn": "Last send failed · {day}, {time}",
  "web.mailService.failedRetry": "Emails wait and Hum tries again.",
  "web.mailService.openDeliveryLog": "Open delivery log",
  "web.mailService.server": "Server",
  "web.mailService.host": "Host",
  "web.mailService.hostPlaceholder": "smtp.example.com",
  "web.mailService.port": "Port",
  "web.mailService.security": "Security",
  "web.mailService.securityTls": "TLS",
  "web.mailService.securityStarttls": "STARTTLS",
  "web.mailService.securityNone": "None",
  "web.mailService.securityHelp":
    "TLS usually uses port 465, STARTTLS 587. None sends mail unencrypted: use it only inside your own network.",
  "web.mailService.signIn": "Sign-in",
  "web.mailService.signInCaption":
    "Optional. Leave both empty if your server doesn’t ask for one.",
  "web.mailService.username": "Username",
  "web.mailService.password": "Password",
  "web.mailService.newPassword": "New password",
  "web.mailService.show": "Show",
  "web.mailService.passwordNew":
    "Hum stores it encrypted. After saving it’s never shown again.",
  "web.mailService.passwordSaved": "Password saved",
  "web.mailService.passwordSavedHelp":
    "Hum stores it encrypted and never shows it again.",
  "web.mailService.replace": "Replace",
  "web.mailService.keepHelp": "Leave it empty to keep the saved password.",
  "web.mailService.keepSaved": "Keep saved password",
  "web.mailService.removesSaved": "Saving removes the saved password.",
  "web.mailService.usernameEmpty":
    "Username is empty: clearing this and saving removes the saved password.",
  "web.mailService.noSignIn":
    "No sign-in saved. Fill both fields only if your server asks for one.",
  "web.mailService.sender": "Sender",
  "web.mailService.fromName": "From name",
  "web.mailService.fromNamePlaceholder": "{site} Maintenance",
  "web.mailService.fromAddress": "From address",
  "web.mailService.fromAddressPlaceholder": "maintenance@example.com",
  "web.mailService.senderHelp":
    "People see this name and address on every email from {site}.",
  "web.mailService.save": "Save mail service",
  "web.mailService.saving": "Saving…",
  "web.mailService.sendTest": "Send test email",
  "web.mailService.sendingTest": "Sending test…",
  "web.mailService.cancel": "Cancel",
  "web.mailService.testHelp":
    "The test goes to {address} (your address) and uses what’s typed above. Saving doesn’t need a passing test.",
  "web.mailService.testSent":
    "Test email sent to {address} at {time}. Check that inbox (and its spam folder).",
  "web.mailService.testFailed":
    "Hum couldn’t send the test. {reason} Nothing changed.",
  "web.mailService.testUnreached":
    "Hum couldn’t reach the server, so no test was sent. Try again.",
  "web.mailService.deliveryLog": "Delivery log",
  "web.mailService.deliveryLogHelp":
    "Sent, delivered and failed emails, kept 90 days.",
  "web.mailService.turnOffTitle": "Turn off mail service",
  "web.mailService.turnOffHelp":
    "Deletes these settings and the saved password. Email stops at {site}.",
  "web.mailService.turnOff": "Turn off…",
  "web.mailService.confirmTitle": "Turn off mail service?",
  "web.mailService.confirmBody":
    "Hum deletes the mail server settings and saved password, and stops emailing at {site}.",
  "web.mailService.confirmDropped": {
    one: "1 email waiting to send will be dropped and show as Not sent in the delivery log.",
    other:
      "{count} emails waiting to send will be dropped and show as Not sent in the delivery log.",
  },
  "web.mailService.confirmAfter":
    "Invites and password resets go back to copied links. Requesters follow their status page. Email choices hide until mail is set up again.",
  "web.mailService.keep": "Keep mail service",
  "web.mailService.confirm": "Turn off and delete settings",
  "web.mailService.turnOffFailed":
    "Couldn’t turn off mail service. Nothing changed. Try again.",
  "web.mailService.saved":
    "Mail service saved. {site} now emails from {address}.",
  "web.mailService.turnedOff": {
    one: "Mail service turned off. 1 waiting email wasn’t sent.",
    other: "Mail service turned off. {count} waiting emails weren’t sent.",
  },
  "web.mailService.turnedOffNone": "Mail service turned off.",
  "web.mailService.saveFailed":
    "Couldn’t save mail service. Nothing changed. Try again.",
  "web.mailService.secretUnavailable":
    "Hum can’t store passwords on this server yet. Nothing changed. Ask whoever runs Hum to set the mail secret key.",
  "web.mailService.errors.host":
    "Enter the server host, like smtp.example.com.",
  "web.mailService.errors.port": "Enter a port from 1 to 65535.",
  "web.mailService.errors.password":
    "Enter the password too, or clear the username.",
  "web.mailService.errors.username":
    "Enter the username too, or clear the password.",
  "web.mailService.errors.fromName":
    "Enter a From name, like {site} Maintenance.",
  "web.mailService.errors.fromAddress":
    "Enter an email address, like maintenance@example.com.",
  "web.mailService.summary": {
    one: "Check the 1 field marked above.",
    other: "Check the {count} fields marked above.",
  },
  "web.mailService.offline":
    "No connection. Mail settings need a connection to save or test. What you type stays.",
  "web.mailService.loadFailedTitle": "Couldn’t load mail service",
  "web.mailService.loadFailedBody":
    "Hum couldn’t reach the server. Nothing was changed.",
  "web.mailService.offlineLoadBody": "Connect to Hum to load mail service.",
  "web.mailService.refusedTitle": "Your role changed",
  "web.mailService.refusedBody":
    "You no longer manage the mail service at {site}. Ask an Admin there if you need access.",
  "web.mailService.lostAccess":
    "You no longer manage the mail service at {site}.",
  "web.mailService.loading": "Loading mail service",
  "web.states.loadFailed": "Load failed",
  "web.states.tryAgain": "Try again",
  "web.states.noConnection": "No connection",
  "web.states.serverBody":
    "Hum couldn’t reach the server. Nothing was changed.",
  "web.states.connectWorkOrders": "Connect to Hum to load work orders.",
  "web.states.connectGuestWork": "Connect to Hum to load your work.",

  "web.requestView.notifications": "Notifications",
  "web.requestView.request": "Request",
  "web.requestView.crumb": "Request · {name} · {time}",
  "web.requestWaysIn.carriedName": "From request, {place}, sent {time}",
  "web.requestWaysIn.decisionName": "{title}, request sent {time}",
  "web.requestWaysIn.nth": "{name}, {index} of {count}",
  "web.requestView.readAndComment":
    "You can read and comment. Planners decide requests.",
  "web.requestView.readOnly": "You can read this request.",
  "web.requestView.fromLabelNoAccount":
    "From the QR label on {place} · no account",
  "web.requestView.fromLabelSignedIn":
    "From the QR label on {place} · signed in",
  "web.requestView.raisedBy": "Raised by",
  "web.requestView.raisedConfirmed": "confirmed by {name}",
  "web.requestView.raisedEdited": "edited and confirmed by {name}",
  "web.requestView.decision": "Decision",
  "web.requestView.decidedBy": "By {name} · {time}",
  "web.requestView.whereItStands": "Where it stands",
  "web.requestView.nextStep": "Next step",
  "web.requestView.nextStepBody":
    "A planner approves it into a work order, adds it to work already planned, or rejects it.",
  "web.requestView.plannersHere": "Planners here: {names}.",
  "web.requestView.openWorkOn": "Open work on {place}",
  "web.requestView.noOtherOpenWork": "No other open work",
  "web.requestView.whereItWent": "Where it went",
  "web.requestView.workOrder": "Work order",
  "web.requestView.alsoOpenOn": "Also open on {place}",
  "web.requestView.carryPhotoAndComments": {
    one: "The request’s photo and comments are on it too.",
    other: "The request’s photos and comments are on it too.",
  },
  "web.requestView.carryComments": "The request’s comments are on it too.",
  "web.requestView.carryPhotos": {
    one: "The request’s photo is on it too.",
    other: "The request’s photos are on it too.",
  },
  "web.requestView.emailOn":
    "Email updates on · the requester sees the request’s state on their link",
  "web.requestView.emailStopped":
    "Email updates off: the requester stopped them. · the requester sees the request’s state on their link",
  "web.requestView.emailNone": "No email: the requester didn’t give one.",
  "web.requestView.emailWithAddress": "{line} · {address}",
  "web.requestView.helper":
    "Everyone who can read this request sees it. The requester doesn’t.",
  "web.requestView.helperCarried":
    "Comments here also show on {code}, under From request · {place}. The requester doesn’t see them.",
  "web.requestView.photoCaption": {
    one: "1 photo · click to open full size",
    other: "{count} photos · click to open full size",
  },
  "web.requestView.photoCaptionTap": {
    one: "1 photo · tap to open full size",
    other: "{count} photos · tap to open full size",
  },
  "web.requestView.loading": "Loading request",
  "web.requestView.failedTitle": "Couldn’t load request",
  "web.requestView.failedBody":
    "Hum couldn’t reach this request. Nothing old is shown in its place.",
  "web.requestView.stillFailingNarrow": "Still not loading. Tell your admin.",
  "web.requestView.connect": "Connect to Hum to load request.",
  "web.requestView.offlineShowing":
    "No connection. Showing this request as it was at {time}.",
  "web.requestView.offlineDraft":
    "Your comment stays in the box; send it when Hum is back.",
  "web.requestView.closeActivity": "Close Activity",
  "web.requestView.mentionLanded": "Comment by {author}, mentions you",
  "web.requestView.back": "Back",
  "web.flags-copy.flagsCopy.noFilterMatches": "No flags match these filters",
  "web.record-page.nextStep": "Next step",
  "web.record-page.startBlocked":
    "Permit or lockout must be met before work can start.",
  "web.record-page.notReadyOne": "Not ready: {check}. You can still start.",
  "web.record-page.notReadyMany": "Not ready: {n} checks. You can still start.",
  "web.record-page.readyToStart": "Ready to start.",
  "web.record-page.step": "Step {number} of {total}: {text}",
  "web.record-page.completeWhenDone":
    "Complete the work order when the job is done.",
  "web.record-page.checkCloseOut": "Check the close-out, then close it.",
  "web.record-page.startWork": "Start work",
  "web.record-page.previous": "Previous work order",
  "web.record-page.next": "Next work order",
  "web.pms.backToProposal": "Back to PM proposal",
  "web.pms.previewAfterOpenOrder":
    "Applies after the open work order, due {date}",
  "web.pms.title": "PMs",
  "web.pms.newPm": "New PM",
  "web.pms.stateFilter": "Schedule state",
  "web.pms.filter.all": "All states",
  "web.pms.filter.on": "On",
  "web.pms.filter.paused": "Paused",
  "web.pms.filter.switched_off": "Switched off",
  "web.pms.filter.ended": "Ended",
  "web.pms.countOne": "{count} PM",
  "web.pms.countMany": "{count} PMs",
  "web.pms.colPm": "PM",
  "web.pms.colInterval": "Interval",
  "web.pms.dueFirst": "Due first",
  "web.pms.dueFirstLabel": "Sort assets by next due date",
  "web.pms.colNextDue": "Next due",
  "web.pms.colState": "Schedule state",
  "web.pms.colLast": "Last outcome",
  "web.pms.everyOne": "Every {count} day",
  "web.pms.everyMany": "Every {count} days",
  "web.pms.weekBand": "Same asset · {range}",
  "web.pms.state.next_due": "Next due",
  "web.pms.state.awaiting_completion": "Awaiting completion",
  "web.pms.state.not_scheduled": "Not scheduled",
  "web.pms.state.paused": "Paused",
  "web.pms.state.switched_off": "Switched off",
  "web.pms.state.ended": "Ended",
  "web.pms.outcome.on_time": "On time",
  "web.pms.outcome.early": "Early",
  "web.pms.outcome.late": "Late",
  "web.pms.outcome.overdue": "Overdue",
  "web.pms.outcome.skipped": "Skipped",
  "web.pms.outcome.paused": "Paused",
  "web.pms.outcome.switched_off": "Switched off",
  "web.pms.next.after_completion": "After completion",
  "web.pms.next.switched_off": "Not while switched off",
  "web.pms.next.ended": "No more cycles",
  "web.pms.next.not_scheduled": "Not scheduled yet",
  "web.pms.noOutcome": "No outcome yet",
  "web.pms.crumbRecord": "PM record",
  "web.pms.crumbSetup": "Setup",
  "web.pms.editPm": "Edit PM",
  "web.pms.skipCycle": "Skip cycle",
  "web.pms.dueGroup": "Due and last outcome",
  "web.pms.cardNext": "Next due",
  "web.pms.cardOpen": "Open work order",
  "web.pms.openOrder": "Open work order",
  "web.pms.openDue": "Due {date} · On-time window {range}",
  "web.pms.noOpenOrder": "No open work order",
  "web.pms.cardLast": "Last recorded outcome",
  "web.pms.withOrder": "{text} · {code}",
  "web.pms.history": "Cycle history",
  "web.pms.colDue": "Due point",
  "web.pms.colOutcome": "Outcome",
  "web.pms.colHappened": "What happened",
  "web.pms.happenedCompleted": "Completed {date}",
  "web.pms.happenedSkipped": "Skipped",
  "web.pms.happenedCancelled": "{text} · {code} cancelled",
  "web.pms.happenedOverdue":
    "The previous work order was still open. No additional work order was created.",
  "web.pms.happenedPaused": "Asset not in service. Left out of compliance.",
  "web.pms.happenedSwitchedOff":
    "Switched off. No work order was created. Left out of compliance.",
  "web.pms.noHistoryTitle": "No cycle outcomes yet",
  "web.pms.noHistoryBody": "The first recorded cycle outcome will appear here.",
  "web.pms.activity": "Activity",
  "web.pms.settings": "Schedule and work defaults",
  "web.pms.trigger": "Trigger",
  "web.pms.triggerTime": "Time interval",
  "web.pms.interval": "Interval",
  "web.pms.daysOne": "{count} day",
  "web.pms.daysMany": "{count} days",
  "web.pms.schedule": "Schedule",
  "web.pms.mode.fixed": "Fixed",
  "web.pms.mode.floating": "Floating",
  "web.pms.startDate": "Start date",
  "web.pms.leadTime": "Lead time",
  "web.pms.toleranceWindow": "Tolerance window",
  "web.pms.toleranceSite": "{percent}% each side · Site default",
  "web.pms.tolerancePm": "{percent}% each side · Set on this PM",
  "web.pms.urgency": "Urgency",
  "web.pms.estimatedHours": "Estimated hours",
  "web.pms.hours": "{hours} hr",
  "web.pms.notSet": "Not set",
  "web.pms.defaultCrew": "Default crew",
  "web.pms.workType": "Work type",
  "web.pms.subType": "Sub-type",
  "web.pms.version": "PM version",
  "web.pms.versionNumber": "Version {number}",
  "web.pms.pausedTitle": "Paused",
  "web.pms.pausedOutOfService":
    "Asset Out of service. New work orders are paused.",
  "web.pms.pausedInStorage": "Asset In storage. New work orders are paused.",
  "web.pms.switchedOffTitle": "Switched off",
  "web.pms.switchedOffImport":
    "This PM was imported switched off. It won’t create work orders.",
  "web.pms.switchedOffOther":
    "This PM is switched off. It won’t create work orders.",
  "web.pms.retiredTitle": "Asset retired",
  "web.pms.retiredBody": "PM ended. Earlier cycle outcomes remain visible.",
  "web.pms.lateNote":
    "A late completion scores its own cycle. The next date counts from that completion.",
  "web.pms.emptyTitle": "No PMs at this site",
  "web.pms.emptyAssetTitle": "No asset PMs at this site",
  "web.pms.emptyBody": "Set up recurring maintenance for an asset.",
  "web.pms.emptyViewerBody": "PMs will appear after someone sets them up.",
  "web.pms.noMatchesTitle": "No results for “{query}”",
  "web.pms.noFilterTitle": "No PMs in this state",
  "web.pms.resetSearch": "Reset search",
  "web.pms.loadFailedTitle": "PMs didn’t load",
  "web.pms.loadFailedBody": "Check your connection and try again.",
  "web.pms.refreshFailed": "Couldn’t refresh PMs",
  "web.pms.refreshFailedBody": "Showing the saved list.",
  "web.pms.offlineSaved":
    "Showing saved PMs. Dates and outcomes may have changed.",
  "web.pms.offlineSavedAt":
    "Showing PMs saved at {time}. Dates and outcomes may have changed.",
  "web.pms.offlineNoneTitle": "PMs aren’t saved on this device",
  "web.pms.offlineNoneBody": "Connect to load PMs for this site.",
  "web.pms.pmLoadFailedTitle": "PM didn’t load",
  "web.pms.pmOfflineNoneTitle": "This PM isn’t saved on this device",
  "web.pms.pmOfflineNoneBody": "Connect to load this PM.",
  "web.pms.pmOfflineSaved":
    "Showing the saved PM. Dates and outcomes may have changed.",
  "web.pms.pmRefreshFailed": "Couldn’t refresh this PM. Showing the saved PM.",
  "web.pms.loading": "Loading PMs",
  "web.pms.controlUnread":
    "Hum’s answer didn’t arrive, and this PM couldn’t be read again. Check it before you try again.",
  "web.pms.intervalFailedOffline":
    "That didn’t save. Reconnect before you retry.",
  "web.pms.intervalUncertainOffline":
    "Hum’s answer didn’t arrive. Reconnect to check whether the proposal changed.",
  "web.pms.intervalDismissed": "Proposal dismissed",
  "web.pms.intervalNotAllowed": "You can’t approve or dismiss this proposal.",
  "web.pms.loadingPm": "Loading PM",
  "web.pms.accessTitle": "You can’t open this PM",
  "web.pms.accessBody": "Your access to this site has changed.",
  "web.pms.backToPms": "Back to PMs",
  "web.pms.listAccessTitle": "You can’t see PMs at this site",
  "web.pms.listAccessBody": "Ask an Admin for a role that reads site records.",
  "web.pms.setupNew": "New PM",
  "web.pms.setupEdit": "Edit PM",
  "web.pms.savePm": "Save PM",
  "web.pms.saving": "Saving PM",
  "web.pms.cancel": "Cancel",
  "web.pms.leaveIntro":
    "Your changes to this PM aren’t saved. Leaving discards them.",
  "web.pms.details": "PM details",
  "web.pms.fieldTitle": "Title",
  "web.pms.fieldAsset": "Asset",
  "web.pms.fieldAssetHelp": "One asset per PM.",
  "web.pms.chooseAsset": "Choose an asset",
  "web.pms.assetOption": "{code} · {name}",
  "web.pms.assetsFailed": "Assets didn’t load. Try again to choose an asset.",
  "web.pms.fieldTrigger": "Trigger",
  "web.pms.fieldInterval": "Interval (days)",
  "web.pms.fieldIntervalHelp": "Use whole calendar days.",
  "web.pms.fieldStart": "Start date",
  "web.pms.fieldStartHelp": "The first due date is one interval after this.",
  "web.pms.fieldMode": "Schedule",
  "web.pms.fixedHelp": "Keep the original dates.",
  "web.pms.floatingHelp": "Count from completion.",
  "web.pms.fieldLead": "Lead time (days)",
  "web.pms.fieldLeadHelp": "Must be shorter than the interval.",
  "web.pms.fieldLeadMax":
    "Must be shorter than the interval: up to {count} days.",
  "web.pms.fieldTolerance": "Tolerance",
  "web.pms.toleranceUseSite": "Use site default ({percent}%)",
  "web.pms.toleranceSetPm": "Set on this PM",
  "web.pms.fieldToleranceHelp": "Applies on each side of the due date.",
  "web.pms.fieldTolerancePercent": "Tolerance share (%)",
  "web.pms.toleranceReadoutHelp": "An Admin can change this.",
  "web.pms.defaults": "Work order defaults",
  "web.pms.workTypePreventive": "Preventive",
  "web.pms.fieldSubType": "Sub-type (optional)",
  "web.pms.none": "None",
  "web.pms.fieldHours": "Estimated hours",
  "web.pms.fieldCrew": "Default crew (optional)",
  "web.pms.fieldUrgency": "Urgency",
  "web.pms.fieldUrgencyHelp":
    "With asset criticality, this sets work order priority.",
  "web.pms.lookupsFailed":
    "Sub-types and crews didn’t load. Save keeps the current choices.",
  "web.pms.preview": "Schedule preview",
  "web.pms.previewFirstDue": "First scheduled due",
  "web.pms.previewOrder": "Planned order creation",
  "web.pms.previewOrderNone": "Before the start date",
  "web.pms.previewWindow": "On-time window",
  "web.pms.previewFollowing": "Following due",
  "web.pms.previewCurrent": "Current next due",
  "web.pms.previewNote":
    "First-cycle example. Hum supplies live dates from the site schedule.",
  "web.pms.previewEmpty":
    "Enter an interval, start date and lead time to see the dates.",
  "web.pms.previewFailed":
    "The preview didn’t work out. Check the schedule fields and try again.",
  "web.pms.previewRetry": "Try again",
  "web.pms.problem.asset_id": "Choose an asset.",
  "web.pms.problem.title.blank": "Enter a title.",
  "web.pms.problem.title.too_long": "Use a shorter title.",
  "web.pms.problem.blank_days": "Enter whole days.",
  "web.pms.problem.not_whole_days": "Use whole days.",
  "web.pms.problem.interval_not_positive": "Enter at least 1 day.",
  "web.pms.problem.too_far": "Enter a shorter interval.",
  "web.pms.problem.lead_not_shorterOne": "Enter fewer than {count} day.",
  "web.pms.problem.lead_not_shorterMany": "Enter fewer than {count} days.",
  "web.pms.problem.not_a_date": "Enter a date.",
  "web.pms.problem.not_hours": "Enter hours above 0, like 1.5.",
  "web.pms.problem.share_out_of_range": "Enter a percent from 0 to 99.99.",
  "web.pms.problem.field": "Check this field.",
  "web.pm-meter.optionNone": "{name} · {state}",
  "web.pm-meter.pickMeter": "Choose a meter",
  "web.pm-meter.intervalName": "Meter interval, {unit}",
  "web.pm-meter.startName": "Start reading, {unit}",
  "web.pm-meter.leadName": "Meter lead, percent",
  "web.pm-meter.percent": "%",
  "web.pm-meter.readingRange": "{from}–{to}",
  "web.pm-meter.loadingPreview": "Loading preview…",
  "web.pm-meter.intervalBoth": "{days} or {reading}",
  "web.pm-meter.meterEvery": "{meter} · every {reading}",
  "web.pm-meter.every": "Every {reading}",
  "web.pm-meter.everyBoth": "Every {days} or {reading}",
  "web.pm-meter.meterUsed": "{used} of {interval} used",
  "web.pm-meter.meterUsedOrder":
    "{used} of {interval} used · work order at {reading}",
  "web.pm-meter.timeUsed": "{used} of {interval} days used",
  "web.pm-meter.timeUsedOrder":
    "{used} of {interval} days used · work order on {date}",
  "web.pm-meter.startThisCycle": "{reading} · this cycle",
  "web.pm-meter.lead": "Lead",
  "web.pm-meter.leadShare": "{percent}% ({reading})",
  "web.pm-meter.leadPercent": "{percent}%",
  "web.pm-meter.leadBoth": "{days} · {meter}",
  "web.pms.saveFailedTitle": "PM didn’t save",
  "web.pms.saveFailedBody": "Your changes are still here. Try saving again.",
  "web.pms.offlineSaveTitle": "Connect to save this PM",
  "web.pms.offlineSaveBody": "Your edits stay in this open form.",
  "web.pms.changedTitle": "This PM changed",
  "web.pms.changedBody": "Open the current PM before applying your edits.",
  "web.pms.openCurrent": "Open current PM",
  "web.pms.currentShown":
    "The current PM is shown beside your edits. Save applies your edits to it.",
  "web.pms.currentPm": "Current PM",
  "web.pms.assetRetiredSave":
    "This asset is retired. Choose an asset in service.",
  "web.pms.saved": "PM saved",
  "web.pms.created": "{code} created",
  "web.pms.skipTitle": "Skip cycle due {date}?",
  "web.pms.skipTitleNoDate": "Skip this cycle?",
  "web.pms.skipIntroOrder":
    "{code} will be cancelled with this reason. This cycle counts as missed.",
  "web.pms.skipIntroNoOrder":
    "No work order is open for this cycle. This cycle counts as missed.",
  "web.pms.skipPausedIntro":
    "The asset is {state}. Hum records Paused for this cycle and leaves it out of compliance.",
  "web.pms.skipPausedState.out_of_service": "Out of service",
  "web.pms.skipPausedState.in_storage": "In storage",
  "web.pms.skipBecausePaused": "Skipped because the asset is paused",
  "web.pms.skipReason": "Reason",
  "web.pms.skipReasonHelp": "Saved in cycle history and the audit trail.",
  "web.pms.skipReasonBlank": "Enter a reason.",
  "web.pms.skipReasonTooLong": "Use a shorter reason.",
  "web.pms.skipFailed":
    "The cycle wasn’t skipped. Your reason is still here. Try again.",
  "web.pms.skipOffline": "Connect to skip this cycle. Your reason stays here.",
  "web.pms.skipCycleChanged":
    "This cycle changed. Close and open the PM again to see the current cycle.",
  "web.pms.skipped": "Cycle skipped",
  "web.pms.woPm": "PM",
  "web.pms.woPmLink": "Open PM",
  "web.pms.woPmVersion": "PM version",
  "web.pms.woDuePoint": "Due point",
  "web.pms.woWindow": "On-time window",
  "web.pms.siteTolerance": "Site tolerance share (%)",
  "web.pms.siteToleranceHelp":
    "Applies on each side for PMs that use the site default.",
  "web.pms.saveDefault": "Save default",
  "web.pms.siteToleranceSaved": "Site tolerance saved",
  "web.pms.siteToleranceFailed": "The site tolerance didn’t save. Try again.",
  "web.pms.siteToleranceLoadFailed": "The site tolerance didn’t load.",
  "web.pms.siteToleranceValue": "{percent}% each side",

  "web.pm-contents.when": "{date}, {time}",
  "web.pm-contents.stamp": "{name} · {when}",
  "web.pm-contents.tooManySteps": "A PM checklist holds up to {max} steps.",
  "web.pm-contents.stepRefused":
    "Hum couldn’t save this step. Edit it and try again.",
  "web.pm-contents.tooManyParts": "Up to {max} planned parts on one PM.",
  "web.pm-contents.partRefused":
    "Hum couldn’t save this part. Edit it and try again.",
  "web.pm-contents.stepProblem": "Checklist step {n}: {text}",
  "web.pm-contents.partProblem": "Planned part {n}: {text}",
  "web.pm-contents.refusedStarted":
    "Work started on {code} before the update. It keeps its version.",
  "web.pm-contents.refusedOrderChanged":
    "{code} is no longer this PM’s open work order. Nothing changed on it.",
  "web.pm-contents.refusedPmChanged":
    "The PM changed again after this save. Nothing changed on {code}.",
  "web.pm-contents.refusedNotAllowed":
    "You can no longer update work orders at this site.",
  "web.pm-contents.refusedFailed":
    "The update didn’t go through. Nothing changed on {code}.",
  "web.pm-contents.contents": "PM contents",
  "web.pm-contents.checklist": "Checklist",
  "web.pm-contents.instructions": "Work instructions",
  "web.pm-contents.parts": "Planned parts",
  "web.pm-contents.edit": "Edit",
  "web.pm-contents.editRow": "Edit {label}",
  "web.pm-contents.close": "Close",
  "web.pm-contents.moveSectionUp": "Move section {name} up",
  "web.pm-contents.moveSectionDown": "Move section {name} down",
  "web.pm-contents.templateTooBig":
    "{name} doesn’t fit. A PM checklist holds up to {max} steps.",
  "web.pm-contents.templateCopied":
    "Steps from {name} added. Save PM to keep them.",
  "web.pm-contents.templateAfterSave":
    "Save PM first, then you can save these steps as a template.",
  "web.pm-contents.addPart": "Add part",
  "web.pm-contents.removePart": "Remove part {n}",
  "web.pm-contents.noParts": "No planned parts yet.",
  "web.pm-contents.instructionsOwn":
    "Work instructions save on their own, not with Save PM. Each change makes a new PM version.",
  "web.pm-contents.instructionsNewPm":
    "Save this PM first, then add its work instructions.",
  "web.pm-contents.instructionsUnapproved":
    "A safety procedure goes out on work orders only once it is approved.",
  "web.pm-contents.instructionsLoading": "Loading work instructions…",
  "web.pm-contents.templateFailed": "Hum didn’t save the template. Try again.",
  "web.pm-contents.currentVersion": "Current version · {number}",
  "web.pm-contents.currentVersionBody": "Saving creates a new version.",
  "web.pm-contents.currentVersionOpen":
    "Saving creates a new version. The open order keeps its issued version.",
  "web.pm-contents.offlineDraftBody":
    "Your checklist and schedule changes are still in this draft.",
  "web.pm-contents.versionRow": "Version {number}",
  "web.pm-contents.versionCurrent": "Version {number} · Current",
  "web.pm-contents.history": "Version history",
  "web.pm-contents.historyLoading": "Loading versions…",
  "web.pm-contents.historyFailedTitle": "History didn’t refresh",
  "web.pm-contents.historySavedFrom": "Showing saved versions from {when}.",
  "web.pm-contents.historyOfflineFrom":
    "No connection. Showing saved versions from {when}.",
  "web.pm-contents.historyLoadFailedTitle": "Version history didn’t load",
  "web.pm-contents.historyOfflineTitle": "Version history needs a connection",
  "web.pm-contents.historyOfflineBody":
    "Hum hasn’t saved this PM’s versions on this device. Connect to see them.",
  "web.pm-contents.historyEmpty": "No versions yet",
  "web.pm-contents.historyEmptyBody":
    "Hum records a version each time this PM changes.",
  "web.pm-contents.versionFailedTitle": "Version didn’t refresh",
  "web.pm-contents.versionSavedFrom":
    "Showing this version as saved on {when}.",
  "web.pm-contents.versionLoading": "Loading version…",
  "web.pm-contents.versionLoadFailedTitle": "This version didn’t load",
  "web.pm-contents.versionOfflineTitle": "This version needs a connection",
  "web.pm-contents.versionOfflineBody":
    "Hum hasn’t saved this version on this device. Connect to see it.",
  "web.pm-contents.versionOfflineFrom":
    "No connection. Showing this version as saved on {when}.",
  "web.pm-contents.versionReadOnly":
    "A version never changes. This is what the PM carried then.",
  "web.pm-contents.backToOrder": "Back to {code}",
  "web.pm-contents.scheduleAndDefaults": "Schedule and defaults",
  "web.pm-contents.issuedInstructions": "Issued work instructions",
  "web.pm-contents.noSteps": "No steps",
  "web.pm-contents.noInstructions": "No work instructions",
  "web.pm-contents.noPlannedParts": "No planned parts",
  "web.pm-contents.askTitle": "Update this work order?",
  "web.pm-contents.askBody":
    "PM saved as version {to}. Keep this order on version {from} or update it to version {to}.",
  "web.pm-contents.askBodyNew":
    "PM saved as version {to}. Keep this order as it is or update it to version {to}.",
  "web.pm-contents.orderLine": "{code} · {status}",
  "web.pm-contents.orderMove": "Version {from} → {to} · Due {date}",
  "web.pm-contents.orderMoveNew": "Update to version {to} · Due {date}",
  "web.pm-contents.keepVersion": "Keep current version",
  "web.pm-contents.updateOrder": "Update work order",
  "web.pm-contents.updating": "Updating…",
  "web.pm-contents.applyOffline": "Connect to update this work order.",
  "web.pm-contents.updated": "{code} now carries version {number}",
  "web.pm-contents.keepsTitle": "Work order keeps its version",
  "web.pm-contents.keepsStarted":
    "It has already started. Its issued version and instructions stay in place.",
  "web.pm-contents.keepsNotAllowed":
    "PM saved. Only a Planner can update the open order, so it keeps its issued version.",
  "web.pm-contents.keepsLine": "Keeps version {number} · Due {date}",
  "web.pm-contents.keepsLineNone": "Keeps its issued contents · Due {date}",
  "web.pm-contents.carriesNow": "{code} carries version {number}.",
  "web.pm-contents.noOpenOrderNow": "This PM has no open work order now.",
  "web.pm-contents.checking": "Checking the work order…",
  "web.pm-contents.done": "Done",
  "web.pm-contents.plannedParts": "Planned parts",
  "web.pm-drafts.documentsLoading": "Loading documents",
  "web.pm-drafts.documentsFailed": "Couldn’t load the documents.",
  "web.pm-drafts.readingWords":
    "Reading your words. You can keep building by hand.",
  "web.pm-drafts.wordsTooLong": "Keep it under 4,000 characters.",
  "web.pm-drafts.regionDraft": "Draft",
  "web.pm-drafts.regionSource": "Source",
  "web.pm-drafts.confirmName": "Confirm {label}",
  "web.pm-drafts.clearName": "Clear {label}",
  "web.pm-drafts.undoName": "Undo {label}",
  "web.pm-drafts.editName": "Edit {label}",
  "web.pm-drafts.save": "Save",
  "web.pm-drafts.cancelEdit": "Cancel",
  "web.pm-drafts.partName": "{label} name",
  "web.pm-drafts.quantity": "{label} quantity",
  "web.pm-drafts.invalid": "Check this value.",
  "web.pm-drafts.saveFailed": "Couldn’t save. Try again.",
  "web.pm-drafts.formRefused":
    "Hum couldn’t save the PM with the form’s start date, sub type or crew. Leave the draft to change them.",
  "web.pm-drafts.approving": "Saving…",
  "web.pm-drafts.closeSheet": "Close the page",
  "web.pm-drafts.quoteStart": "Start of what Hum read.",
  "web.pm-drafts.quoteEnd": "End of what Hum read.",
  "web.pm-drafts.noPageText":
    "Hum has no text for this page. Open the document to see it.",
  "web.pm-drafts.procedureLoading": "Loading the procedure",
  "web.pm-drafts.procedureFailed":
    "Couldn’t show the procedure here. Open it to read it.",
  "web.pm-drafts.pickProcedure": "Pick an approved procedure",
  "web.pm-drafts.pickTitle": "Pick an approved procedure",
  "web.pm-drafts.pickIntro":
    "Hum links the procedure as it was approved. It never changes a safety step.",
  "web.pm-drafts.pickPlace": "On {asset} · {number}",
  "web.pm-drafts.pickUse": "Link procedure",
  "web.pm-drafts.rejecting": "Rejecting…",
  "web.pm-drafts.rejectFailed": "Couldn’t reject the draft. Try again.",
  "web.pm-drafts.reasonBlank": "Say why you’re rejecting it.",
  "web.pm-drafts.reasonTooLong": "Keep the reason under 500 characters.",
  "web.pm-drafts.savedTitle": "Schedule and checklist",
  "web.pm-drafts.savedStep": "Step {place}",
  "web.pm-drafts.savedPart": "Part {place}",
  "web.pm-drafts.unlinkName": "Remove the link to {title}",
  "web.pm-drafts.unlinked": "Procedure link removed",
  "web.pm-drafts.unlinkFailed": "Couldn’t remove the link. Try again.",
  "web.default-pms.back": "Back to {type}",
  "web.default-pms.more": "More about {type}",
  "web.default-pms.toastAdded": "{title} added to the {type} defaults.",
  "web.default-pms.toastSaved": "{title} saved.",
  "web.default-pms.toastRemoved": "{title} removed from the {type} defaults.",
  "web.default-pms.leaveIntro":
    "Your changes to this default PM aren’t saved. Leaving discards them.",
  "web.default-pms.changedTitle": "This default PM changed",
  "web.default-pms.changedBody":
    "Someone else saved it first. What you typed is kept, and the current values are shown below. Saving applies your edits to it.",
  "web.default-pms.goneTitle": "This default PM was removed",
  "web.default-pms.goneBody":
    "Someone else removed it first. What you typed is kept here, but it can’t be saved.",
  "web.default-pms.current": "Current default PM",
  "web.default-pms.stepActions": "Actions for step {place}",
  "web.asset-pms.heading": "PMs",
  "web.asset-pms.none": "No PMs on this asset yet.",
  "web.asset-pms.loadFailed": "Couldn’t load this asset’s PMs",
  "web.reports-overview.title": "Reports",
  "web.reports-overview.facts": "{site}, {date}",
  "web.reports-overview.views": "Views",
  "web.reports-overview.export": "Export CSV",
  "web.reports-overview.edit": "Edit report",
  "web.reports-overview.period": "Period",
  "web.reports-overview.changePeriod": "Change the period",
  "web.reports-overview.today": "Today",
  "web.reports-overview.thisWeek": "This week",
  "web.reports-overview.thisMonth": "This month",
  "web.reports-overview.thisQuarter": "This quarter",
  "web.reports-overview.thisYear": "This year",
  "web.reports-overview.lastDays": "Last {count} days",
  "web.reports-overview.lastWeeks": "Last {count} weeks",
  "web.reports-overview.datesSoFar": "{dates}, today so far",
  "web.reports-overview.comparison": "Comparison",
  "web.reports-overview.comparePrevious": "Compare with previous period",
  "web.reports-overview.compareNothing": "No comparison",
  "web.reports-overview.comparedDates": "Compared with {dates}",
  "web.reports-overview.comparedDatesTo": "Compared with {dates}, up to {time}",
  "web.reports-overview.datesOffline":
    "These dates will be saved when you reconnect.",
  "web.reports-overview.datesNotSaved":
    "These dates apply now, but weren’t saved for next time.",
  "web.reports-overview.nowAt": "Now, {at}",
  "web.reports-overview.nowOn": "Now, {date}",
  "web.reports-overview.nowCompared": "Now, {at}, compared with {before}",
  "web.reports-overview.pmDates": "PM cycles due, {dates}",
  "web.reports-overview.notByPriority": "Not filtered by priority",
  "web.reports-overview.notByAssignee": "Not filtered by assigned person",
  "web.reports-overview.notByEither":
    "Not filtered by priority or assigned person",
  "web.reports-overview.previousPeriod": "Previous period",
  "web.reports-overview.noMatchingDay": "No matching day",
  "web.reports-overview.removeFilter": "Remove filter: {filter}",
  "web.reports-overview.reading": "Loading",
  "web.reports-overview.readFailed": "Couldn’t load",
  "web.reports-overview.backlog": "Open backlog",
  "web.reports-overview.backlogSame": "Same as {date}",
  "web.reports-overview.backlogUp": "Up from {count} on {date}",
  "web.reports-overview.backlogDown": "Down from {count} on {date}",
  "web.reports-overview.backlogUnrecorded": "No record for {date}",
  "web.reports-overview.overLimit": "{over} above the limit of {limit}",
  "web.reports-overview.withinLimit": "Within the limit of {limit}",
  "web.reports-overview.noTargets": "No targets set",
  "web.reports-overview.topPriority": "Priority {priority}",
  "web.reports-overview.ofOpen": "of {count} open",
  "web.reports-overview.labourOf": "{hours} of labour",
  "web.reports-overview.pm": "PM compliance",
  "web.reports-overview.pmOnTime": "{onTime} of {due} on time",
  "web.reports-overview.pmFailed": "PM compliance didn’t load.",
  "web.reports-overview.cyclesFailed": "PM cycles didn’t load.",
  "web.reports-overview.cyclesOffline": "Connect to Hum to load PM cycles.",
  "web.reports-overview.hours": "{hours} h",
  "web.reports-overview.labour": "Labour to clear",
  "web.reports-overview.labourAverage": "{hours} h average per work order",
  "web.reports-overview.trend": "Backlog trend",
  "web.reports-overview.trendFacts": "Open work orders, {from} to {to}",
  "web.reports-overview.trendFactsFiltered":
    "Open work orders that match the filters, {from} to {to}",
  "web.reports-overview.current": "This period",
  "web.reports-overview.limitKey": "Limit {limit}",
  "web.reports-overview.date": "Date",
  "web.reports-overview.pointUnrecorded": "No record",
  "web.reports-overview.pointUnread": "Not loaded",
  "web.reports-overview.pointAbove": "{count} above the limit",
  "web.reports-overview.pointAt": "At the limit",
  "web.reports-overview.pointBelow": "{count} below the limit",
  "web.reports-overview.historyLoading": "Loading earlier readings",
  "web.reports-overview.historyFailed": "Some earlier readings didn’t load.",
  "web.reports-overview.historyOffline":
    "Connect to Hum to load the earlier readings.",
  "web.reports-overview.historyStart":
    "Backlog records start on {date}. Gaps are unknown, not zero.",
  "web.reports-overview.historyGaps":
    "Dates without a complete record are left blank, not counted as zero.",
  "web.reports-overview.byPriority": "Open by priority",
  "web.reports-overview.byAssignee": "Open by assigned person",
  "web.reports-overview.sharedWork":
    "Shared work counts once for each person assigned.",
  "web.reports-overview.unassigned": "No one assigned",
  "web.reports-overview.groupSpoken": {
    one: "{name}, {count} work order, {hours}",
    other: "{name}, {count} work orders, {hours}",
  },
  "web.reports-overview.groupBefore": "{count} on {date}",
  "web.reports-overview.records": "Report records",
  "web.reports-overview.openTab": "Open work {count}",
  "web.reports-overview.pmTab": "PM cycles due {count}",
  "web.reports-overview.pmTabPlain": "PM cycles due",
  "web.reports-overview.tab": "Overview",
  "web.reports-overview.opened": "Opened",
  "web.reports-overview.openedAny": "Opened on any date",
  "web.reports-overview.openedBy": "Opened on or before {date}",
  "web.reports-overview.openedNote":
    "Showing open work opened on or before {date}.",
  "web.reports-overview.undated": {
    one: "{count} work order has no opened date and is left out.",
    other: "{count} work orders have no opened date and are left out.",
  },
  "web.reports-overview.openedUnknown": "Not available",
  "web.reports-overview.openedOn": "Opened {date}",
  "web.reports-overview.openedOnUnknown": "Opened date not available",
  "web.reports-overview.openedFailed":
    "Opened dates didn’t load, so days open aren’t shown.",
  "web.reports-overview.openedOffline":
    "Connect to Hum to load the opened dates.",
  "web.reports-overview.openedLoading": "Loading opened dates",
  "web.reports-overview.daysOpen": {
    one: "{count} day open",
    other: "{count} days open",
  },
  "web.reports-overview.age": "Age",
  "web.reports-overview.byAge": "Open by age",
  "web.reports-overview.ageDays": "{from} to {to} days",
  "web.reports-overview.ageOver": "Over {days} days",
  "web.reports-overview.ageMark": "{from}–{to}",
  "web.reports-overview.ageMarkOver": "{from}+",
  "web.reports-overview.ageUnknown": "No date",
  "web.reports-overview.ageNote": "Showing work by age: {age}.",
  "web.reports-overview.ageMissing":
    "Work can’t be grouped by age until its opened dates load.",
  "web.reports-overview.assigneeNote": "Showing work for {name}.",
  "web.reports-overview.fileCode": "Code",
  "web.reports-overview.fileDaysOpen": "Days open",
  "web.reports-overview.fileOpen": "Hum open work {date}.csv",
  "web.reports-overview.filePm": "Hum PM cycles {date}.csv",
  "web.reports-overview.exported": {
    one: "Exported {count} row",
    other: "Exported {count} rows",
  },
  "web.reports-overview.cancel": "Cancel",
  "web.reports-overview.cancelClose": "Cancel and close",
  "web.reports-overview.save": "Save changes",
  "web.reports-overview.saving": "Saving",
  "web.reports-overview.unsaved":
    "Unsaved changes. The report shows a preview.",
  "web.reports-overview.saveOffline": "Connect to Hum to save them.",
  "web.reports-overview.layoutYours": "This layout is yours, at {site}.",
  "web.reports-overview.layoutSaved": "Layout saved",
  "web.reports-overview.layoutChanged":
    "Your layout was saved somewhere else since you opened it. Save again to replace it, or cancel to keep it.",
  "web.reports-overview.layoutNotSaved":
    "Your layout wasn’t saved. Your changes are still here, so try again.",
  "web.reports-overview.layoutFailed":
    "Your saved layout didn’t load. This is Hum’s standard one.",
  "web.reports-overview.layoutOffline":
    "Connect to Hum to load your saved layout. This is Hum’s standard one.",
  "web.reports-overview.chartTitle": "Chart title",
  "web.reports-overview.chartType": "Chart type",
  "web.reports-overview.styleLine": "Line",
  "web.reports-overview.styleBars": "Bars",
  "web.reports-overview.chartHeight": "Chart height",
  "web.reports-overview.heightStandard": "Standard",
  "web.reports-overview.heightTall": "Tall",
  "web.reports-overview.compare": "Compare with previous period",
  "web.reports-overview.showLimit": "Show the limit of {limit}",
  "web.reports-overview.showNoLimit": "Show the limit (none set)",
  "web.reports-overview.breakdown": "Break down open work by",
  "web.reports-overview.restore": "Restore defaults",
  "web.reports-overview.customReport": "Build a custom report",
  "web.reports-overview.openBacklogReport": "Open Backlog report",
  "web.reports-overview.openPmReport": "Open PM compliance report",
  "web.reports-overview.labourColumn": "Labour",
  "web.reports-overview.due": "Due",
  "web.reports-overview.result": "Result",
  "web.reports-overview.dueReading": "Reading {reading}",
  "web.reports-overview.total": "{hours} in total",
  "web.reports-overview.cycles": {
    one: "{count} PM cycle",
    other: "{count} PM cycles",
  },
  "web.reports-overview.cyclesLoading": "Loading PM cycles",
  "web.reports.views": "Reports",
  "web.reports.link.gone": "This report isn’t available to you.",
  "web.reports.link.failed":
    "Couldn’t check this report. Open the link in the email again.",
  "web.report-viewer.overview": "Reports overview",
  "web.report-viewer.backTo": "Back to {report}",
  "web.report-viewer.opening": "Opening the report",
  "web.report-viewer.failed": "Couldn’t open this report",
  "web.report-viewer.failedBody": "Something went wrong at our end. Try again.",
  "web.report-viewer.failedOffline":
    "Connect to Hum to open this report. It opens by itself when you’re back online.",
  "web.report-viewer.gone": "Report not available",
  "web.report-viewer.goneBody":
    "It was deleted, or it isn’t shared with you any more.",
  "web.report-viewer.facts": "{site} · Figures from {time}",
  "web.report-viewer.view": "View: {view}",
  "web.report-viewer.views": "Views",
  "web.report-viewer.edit": "Edit report",
  "web.report-viewer.refresh": "Refresh",
  "web.report-viewer.editFailed":
    "Couldn’t open this report to edit. Try again.",
  "web.report-viewer.editRefused": "You can’t edit this report any more.",
  "web.report-viewer.editOpening": "Opening the report’s settings",
  "web.report-viewer.unsaved": "Your last changes to the report weren’t saved.",
  "web.report-viewer.editChart": "Edit {chart}",
  "web.report-viewer.preparing": "Preparing the figures",
  "web.report-viewer.progress": "{done} of {total} charts",
  "web.report-viewer.keepWorking":
    "You can keep working. Hum tells you when it’s ready.",
  "web.report-viewer.offline":
    "No connection. Hum goes on checking when you’re back online.",
  "web.report-viewer.cancel": "Cancel",
  "web.report-viewer.cancelling": "Cancelling",
  "web.report-viewer.ready": "{report} is ready",
  "web.report-viewer.open": "Open report",
  "web.report-viewer.problem.busy":
    "Hum is still preparing another report for you. Try again when it’s done.",
  "web.report-viewer.problem.cancelled": "Cancelled. No figures were prepared.",
  "web.report-viewer.problem.expired":
    "These figures are too old to show. Prepare them again.",
  "web.report-viewer.problem.failed":
    "Hum couldn’t prepare this. Try again, or choose fewer records.",
  "web.report-viewer.problem.server_error":
    "Couldn’t prepare the figures. Try again.",
  "web.report-viewer.notice.view_outdated":
    "Your saved view no longer fits this report, so it shows as published.",
  "web.report-viewer.notice.filters_outdated":
    "Your filters no longer fit this report, so it shows as published.",
  "web.report-viewer.notice.link_outdated":
    "This link no longer fits the report it opens. Its author can fix it.",
  "web.report-viewer.notice.link_gone":
    "The linked report isn’t available to you.",
  "web.report-viewer.notice.link_failed":
    "Couldn’t open the linked report. Try again.",
  "web.report-viewer.notice.selection_failed":
    "Couldn’t read every record for that choice, so the whole report shows.",
  "web.report-viewer.filters": "Period and filters",
  "web.report-viewer.clearChanges": "Undo my changes",
  "web.report-viewer.ownChanges":
    "Only you see these changes. Save them as a view from Views.",
  "web.report-viewer.pages": "Pages",
  "web.report-viewer.noFigures": "No figures for this chart yet.",
  "web.report-viewer.pick": "Focus on a group in {chart}",
  "web.report-viewer.pickAll": "All groups",
  "web.report-viewer.noGroup": "Not set",
  "web.report-viewer.filtered": "Shows only your choice.",
  "web.report-viewer.share": "Your choice is {percent}% of this.",
  "web.report-viewer.wholeChart":
    "The figures and explanation cover the whole chart, not only your choice.",
  "web.report-viewer.incomplete": "Reading every record for your choice",
  "web.report-viewer.clearChoice": "Clear choice",
  "web.report-viewer.openLink": "Open linked report",
  "web.report-viewer.records.show": "View records",
  "web.report-viewer.records.showFor": "View records behind {chart}",
  "web.report-viewer.records.title": "Records",
  "web.report-viewer.records.loading": "Loading records",
  "web.report-viewer.records.none": "No records behind this figure.",
  "web.report-viewer.records.failed": "Couldn’t load the records. Try again.",
  "web.report-viewer.records.failedOffline":
    "Connect to Hum to load the records.",
  "web.report-viewer.records.more": "Show more",
  "web.report-viewer.records.openOrder": "Open {code}",
  "web.report-viewer.records.ongoing": "Still stopped",
  "web.report-viewer.records.until": "Until {time}",
  "web.report-viewer.snapshot.kind": "Snapshot",
  "web.report-viewer.snapshot.facts":
    "{site} · Figures from {time} · Kept by {name}",
  "web.report-viewer.snapshot.note":
    "This is the report as it was then. It doesn’t change.",
  "web.report-viewer.snapshot.withheld": "Hum can’t show this snapshot now",
  "web.report-viewer.snapshot.withheldBody":
    "You may no longer see some of what it holds.",
  "web.report-viewer.snapshot.gone": "Snapshot not available",
  "web.report-viewer.snapshot.failed": "Couldn’t open this snapshot",
  "web.report-viewer.snapshot.opening": "Opening the snapshot",
  "web.charts.valueSoFar": "{value} so far",
  "web.charts.rate": "Rate",
  "web.charts.target": "Target {value}",
  "web.charts.noneDue": "None due",
  "web.charts.noData": "No data",
  "web.charts.share": "Share",
  "web.charts.shadeUpTo": "Up to {to}",
  "web.charts.shadeOver": "Over {from} to {to}",
  "web.chart-insight.explain": "Explain {chart}",
  "web.chart-insight.ask": "Ask Hum about {chart}",
  "web.chart-insight.dismiss": "Dismiss the observation on {chart}",
  "web.chart-insight.facts": "How {chart} was worked out",
  "web.chart-insight.reading": "Working out the explanation",
  "web.chart-insight.offline":
    "The explanation comes back when you’re connected.",
  "web.chart-insight.busy":
    "Another report of yours is still running. Try again when it finishes.",
  "web.chart-insight.gone":
    "Hum can’t show this explanation now. The chart may have changed, or you may no longer see its records.",
  "web.chart-insight.failed": "Couldn’t explain this chart.",
  "web.report-library.title": "Views and reports",
  "web.report-library.close": "Close views and reports",
  "web.report-library.back": "Views and reports",
  "web.report-library.parts": "Show",
  "web.report-library.tab.views": "My views",
  "web.report-library.tab.reports": "Reports",
  "web.report-library.tab.templates": "Templates",
  "web.report-library.loading": "Loading",
  "web.report-library.stale": "Couldn’t refresh. This may be out of date.",
  "web.report-library.peopleFailed":
    "Couldn’t load the people and crews at this site.",
  "web.report-library.cancel": "Cancel",
  "web.report-library.manage": "Manage {name}",
  "web.report-library.rename": "Name",
  "web.report-library.renameSave": "Rename",
  "web.report-library.delete": "Delete",
  "web.report-library.remove": "Remove",
  "web.report-library.open": "Open",
  "web.report-library.openName": "Open {name}",
  "web.report-library.favorite": "Favorite",
  "web.report-library.chart": "Chart",
  "web.report-library.chooseChart": "Choose a chart",
  "web.report-library.choosePerson": "Choose a person",
  "web.report-library.unknownPerson": "Someone no longer listed",
  "web.report-library.access": "Access",
  "web.report-library.access.viewer": "Can view",
  "web.report-library.access.editor": "Can edit",
  "web.report-library.access.none": "No access",
  "web.report-library.pm.headline": "Headline",
  "web.report-library.pm.timeline": "Timeline",
  "web.report-library.pm.comparison": "Comparison",
  "web.report-library.pm.days": {
    one: "Last {count} day",
    other: "Last {count} days",
  },
  "web.report-library.views.filters": {
    one: "{count} filter",
    other: "{count} filters",
  },
  "web.report-library.views.failed": "Couldn’t load your views",
  "web.report-library.views.none": "No saved views yet.",
  "web.report-library.views.private":
    "Only you see these views. They always show current records.",
  "web.report-library.views.saveCurrent": "Save the current view",
  "web.report-library.views.save": "Save view",
  "web.report-library.views.saved": "View saved.",
  "web.report-library.views.renamed": "View renamed.",
  "web.report-library.views.update": "Update to the current view",
  "web.report-library.views.updated": "View updated.",
  "web.report-library.views.deleteAsk":
    "Delete this view? You can’t get it back.",
  "web.report-library.views.deletePinned":
    "Delete this view? You can’t get it back, and its linked pin on Home stops showing numbers.",
  "web.report-library.views.deleteConfirm": "Delete view",
  "web.report-library.views.deleted": "View deleted.",
  "web.report-library.pin.linked": "Pin to Home",
  "web.report-library.pin.copy": "Pin a copy",
  "web.report-library.pin.remove": "Remove from Home",
  "web.report-library.pin.onHome": "On Home",
  "web.report-library.pin.added": "Pinned to Home.",
  "web.report-library.pin.removed": "Removed from Home.",
  "web.report-library.pin.help":
    "A pin follows changes to this view. A copy keeps the settings it has now.",
  "web.report-library.pin.chart": "Pin a chart to Home",
  "web.report-library.pin.reportHelp":
    "The pin follows this report each time it is published.",
  "web.report-library.drafts.title": "Your unpublished changes",
  "web.report-library.drafts.failed": "Couldn’t load your unpublished changes",
  "web.report-library.drafts.open": "Keep editing",
  "web.report-library.drafts.discard": "Discard",
  "web.report-library.drafts.ask":
    "Discard these changes? You can’t get them back.",
  "web.report-library.drafts.discarded": "Changes discarded.",
  "web.report-library.reports.failed": "Couldn’t load your reports",
  "web.report-library.reports.empty":
    "Choose a template to start your first report.",
  "web.report-library.reports.templates": "Open templates",
  "web.report-library.reports.clear": "Clear filters",
  "web.report-library.reports.owner": "Owner",
  "web.report-library.reports.you": "You",
  "web.report-library.reports.more": "More",
  "web.report-library.reports.noMatch": "No reports match.",
  "web.report-library.reports.found": {
    one: "{count} report found",
    other: "{count} reports found",
  },
  "web.report-library.reports.search": "Search reports",
  "web.report-library.reports.whose": "Whose reports",
  "web.report-library.reports.all": "All",
  "web.report-library.reports.mine": "Mine",
  "web.report-library.reports.shared": "Shared with me",
  "web.report-library.reports.favorites": "Favorites only",
  "web.report-library.reports.tag": "Tag",
  "web.report-library.reports.anyTag": "Any tag",
  "web.report-library.reports.anyFolder": "Any folder",
  "web.report-library.reports.folderFrom": "{folder}, from {name}",
  "web.report-library.reports.recent": "Recently opened",
  "web.report-library.reports.every": "All reports",
  "web.report-library.report.open": "Open report",
  "web.report-library.report.gone": "Report not available",
  "web.report-library.report.failed": "Couldn’t load this report",
  "web.report-library.report.yours": "You own this report.",
  "web.report-library.report.yoursShort": "Yours",
  "web.report-library.report.from": "From {name}",
  "web.report-library.report.canEdit": "From {name}. You can edit it.",
  "web.report-library.report.canView": "From {name}. You can view it.",
  "web.report-library.report.views": "My views of this report",
  "web.report-library.report.noViews": "No saved views of this report yet.",
  "web.report-library.report.viewsHelp":
    "To save a view, open this report, change what it shows, then come back here.",
  "web.report-library.report.organize": "Tags and folder",
  "web.report-library.report.reuse": "Pin or save as a template",
  "web.report-library.report.sharing": "Sharing",
  "web.report-library.report.versions": "Versions",
  "web.report-library.report.snapshots": "Snapshots",
  "web.report-library.report.delete": "Delete report",
  "web.report-library.tags.label": "Tags",
  "web.report-library.tags.help":
    "Put a comma between tags. Only you see your tags.",
  "web.report-library.tags.tooMany": "Keep 20 tags or fewer.",
  "web.report-library.tags.tooLong": "Keep each tag to 40 characters or fewer.",
  "web.report-library.tags.save": "Save tags",
  "web.report-library.tags.saved": "Tags saved.",
  "web.report-library.folder.title": "Your folders",
  "web.report-library.folder.label": "Folder",
  "web.report-library.folder.noFolder": "No folder",
  "web.report-library.folder.noneOwn":
    "To put this report in a folder, make one under Reports first.",
  "web.report-library.folder.new": "New folder",
  "web.report-library.folder.create": "Create folder",
  "web.report-library.folder.created": "Folder created.",
  "web.report-library.folder.renamed": "Folder renamed.",
  "web.report-library.folder.manage": "Manage a folder",
  "web.report-library.folder.choose": "Choose a folder",
  "web.report-library.folder.delete": "Delete folder",
  "web.report-library.folder.deleteAsk":
    "Delete this folder? The reports in it stay.",
  "web.report-library.folder.deleted": "Folder deleted.",
  "web.report-library.folder.shareHelp":
    "People you share a folder with see it, but only the reports they can already open.",
  "web.report-library.folder.sharePerson": "Share this folder with",
  "web.report-library.folder.share": "Share folder",
  "web.report-library.folder.shareChanged": "Folder sharing updated.",
  "web.report-library.folder.peopleFailed":
    "Couldn’t load who shares this folder",
  "web.report-library.folder.rightsFailed":
    "Couldn’t check who can open this report",
  "web.report-library.folder.noChange":
    "Moving a report changes nobody’s access to it. Choose any changes you want below.",
  "web.report-library.folder.accessFor": "Change access for {name}",
  "web.report-library.folder.keep": "No change",
  "web.report-library.folder.removeOwn": "Remove their own access",
  "web.report-library.folder.step": "{name}: {access}",
  "web.report-library.folder.gains": "Gains access: {people}",
  "web.report-library.folder.loses": "Loses access: {people}",
  "web.report-library.folder.after":
    "After you move the report, you confirm each change on its own.",
  "web.report-library.folder.confirm": "Confirm",
  "web.report-library.folder.confirmName": "Confirm the change for {name}",
  "web.report-library.folder.move": "Move report",
  "web.report-library.folder.moved": "Report moved.",
  "web.report-library.share.failed": "Couldn’t load who can open this report",
  "web.report-library.share.given": "Shared with",
  "web.report-library.share.none": "Not shared with anyone.",
  "web.report-library.share.site": "Everyone at this site",
  "web.report-library.share.role": "Role: {role}",
  "web.report-library.share.crew": "Crew: {crew}",
  "web.report-library.share.unknownCrew": "no longer listed",
  "web.report-library.share.direct": "Shared with them",
  "web.report-library.share.person": "Person",
  "web.report-library.share.withPerson": "Share",
  "web.report-library.share.group": "Site, role or crew",
  "web.report-library.share.chooseGroup": "Choose a group",
  "web.report-library.share.withGroup": "Share with group",
  "web.report-library.share.records":
    "Each person sees only the records they can already open.",
  "web.report-library.share.readers": "Who can open it now",
  "web.report-library.share.onlyYou": "Only you.",
  "web.report-library.share.removeName": "Remove access for {name}",
  "web.report-library.share.changed": "Access updated.",
  "web.report-library.block.title": "Kept out",
  "web.report-library.block.help":
    "They can’t open this report, whatever else it is shared with.",
  "web.report-library.block.blocked": "Kept out of this report",
  "web.report-library.block.person": "Keep someone out",
  "web.report-library.block.add": "Keep out",
  "web.report-library.block.undo": "Allow again",
  "web.report-library.block.undoName": "Allow {name} again",
  "web.report-library.versions.failed": "Couldn’t load the versions",
  "web.report-library.versions.help":
    "Restoring opens a past version as your own draft. The report changes only when you publish it.",
  "web.report-library.versions.current": "{name} (published now)",
  "web.report-library.versions.by": "{when}, {person}",
  "web.report-library.versions.first": "First version",
  "web.report-library.versions.none": "No change to the charts",
  "web.report-library.versions.renamed": "Renamed from “{name}”",
  "web.report-library.versions.added": {
    one: "{count} chart added",
    other: "{count} charts added",
  },
  "web.report-library.versions.changed": {
    one: "{count} chart changed",
    other: "{count} charts changed",
  },
  "web.report-library.versions.removed": {
    one: "{count} chart removed",
    other: "{count} charts removed",
  },
  "web.report-library.versions.rearranged": "Charts reordered",
  "web.report-library.versions.pages": "Layout or shared filters changed",
  "web.report-library.versions.dates": "Period changed",
  "web.report-library.versions.combined": "Combined records changed",
  "web.report-library.versions.restore": "Restore as draft",
  "web.report-library.versions.replaceDraft":
    "You have unpublished changes to this report. Restoring replaces them.",
  "web.report-library.versions.replace": "Replace my draft",
  "web.report-library.versions.older": "Show older versions",
  "web.report-library.snapshots.failed": "Couldn’t load the snapshots",
  "web.report-library.snapshots.none": "No snapshots yet.",
  "web.report-library.snapshots.by": "As of {when}, kept by {person}",
  "web.report-library.snapshots.name": "Keep these results as a snapshot",
  "web.report-library.snapshots.capture": "Keep snapshot",
  "web.report-library.snapshots.captured": "Snapshot kept.",
  "web.report-library.snapshots.runFirst":
    "To keep a snapshot, open this report and wait for its results, then come back here.",
  "web.report-library.snapshots.withheld":
    "Hum can’t show this snapshot to you safely now, so its results stay hidden.",
  "web.report-library.snapshots.readers": "Who can open this snapshot",
  "web.report-library.snapshots.readersFailed":
    "Couldn’t load who can open this snapshot",
  "web.report-library.snapshots.readersHelp":
    "Someone needs access to the report before you can share a snapshot of it.",
  "web.report-library.snapshots.reader": "Share this snapshot with",
  "web.report-library.snapshots.addReader": "Share snapshot",
  "web.report-library.templates.starters": "Start from a template",
  "web.report-library.templates.yours": "Your templates",
  "web.report-library.templates.failed": "Couldn’t load your templates",
  "web.report-library.templates.none":
    "No templates of your own yet. Save one from any report you can open.",
  "web.report-library.templates.charts": {
    one: "{count} chart",
    other: "{count} charts",
  },
  "web.report-library.templates.backlogByPriority": "Backlog by priority",
  "web.report-library.templates.pmByCrew": "PM compliance by crew",
  "web.report-library.templates.name": "Report name",
  "web.report-library.templates.recordFor":
    "{field} for chart {number}, {chart}",
  "web.report-library.templates.all": "All",
  "web.report-library.templates.chooseRecord": "Choose a record or All",
  "web.report-library.templates.loadingRecords": "Loading records…",
  "web.report-library.templates.recordsUnavailable":
    "Records could not be loaded.",
  "web.report-library.templates.recordsOffline":
    "Connect to choose this site's records.",
  "web.report-library.templates.help":
    "The new report is yours alone until you share it. You can change these filters later.",
  "web.report-library.templates.start": "Start report",
  "web.report-library.templates.saveAs": "Save as a template",
  "web.report-library.templates.save": "Save template",
  "web.report-library.templates.saved": "Template saved.",
  "web.report-library.templates.saveHelp":
    "A template keeps the charts and layout, without titles, notes or chosen records. Only you see it.",
  "web.report-library.field.asset": "Asset",
  "web.report-library.field.location": "Location",
  "web.report-library.field.assignee": "Assigned to",
  "web.report-library.field.crew": "Crew",
  "web.report-library.field.plan": "PM",
  "web.report-library.field.assetType": "Asset type",
  "web.report-library.field.part": "Part",
  "web.report-library.field.storeroom": "Storeroom",
  "web.report-library.trash.title": "Trash",
  "web.report-library.trash.failed": "Couldn’t load the trash",
  "web.report-library.trash.none": "The trash is empty.",
  "web.report-library.trash.until": "Can be restored until {day}",
  "web.report-library.trash.restore": "Restore",
  "web.report-library.trash.restoreName": "Restore {name}",
  "web.report-library.trash.restored": "Report restored.",
  "web.report-library.trash.dependentsFailed":
    "Couldn’t check what uses this report",
  "web.report-library.trash.help": {
    one: "You can restore a deleted report for {count} day.",
    other: "You can restore a deleted report for {count} days.",
  },
  "web.report-library.trash.affected":
    "These use the report. Choose what happens to each one.",
  "web.report-library.trash.nothing": "Nothing you can see uses this report.",
  "web.report-library.trash.move": "Move to trash",
  "web.report-library.trash.ask":
    "Move this report to the trash? Nobody can open it while it’s there.",
  "web.report-library.trash.link": "Report that links to it",
  "web.report-library.trash.pin": "Pin on your Home",
  "web.report-library.trash.schedule": "Scheduled email",
  "web.report-library.trash.choose": "What happens to {name}",
  "web.report-library.trash.pick": "Choose what happens",
  "web.report-library.trash.leave": "Leave it as it is",
  "web.report-library.trash.replace": "Use another report",
  "web.report-library.trash.copy": "Keep a copy",
  "web.report-library.trash.remove": "Remove it",
  "web.report-library.trash.replacement": "Other report",
  "web.report-library.trash.chooseReport": "Choose a report",
  "web.report-library.trash.copyName": "Name of the copy",
  "web.report-library.owners.title": "Reports without an owner",
  "web.report-library.owners.help":
    "These reports belong to people who can no longer open this site. Give each one a new owner.",
  "web.report-library.owners.failed": "Couldn’t load reports without an owner",
  "web.report-library.owners.none": "Every report has an owner.",
  "web.report-library.owners.was": "From {name}",
  "web.report-library.owners.newFor": "New owner for {name}",
  "web.report-library.owners.give": "Give report",
  "web.report-library.owners.given": "{name} now owns the report.",
  "web.report-library.error.nameTaken":
    "That name is taken. Choose another name.",
  "web.report-library.error.changed":
    "This changed since you opened it. Check it, then try again.",
  "web.report-library.error.offline":
    "No connection. Try again when you’re back online.",
  "web.report-library.error.notFound": "This isn’t available to you now.",
  "web.report-library.error.refused": "Your access doesn’t allow this.",
  "web.report-library.error.personNotHere":
    "This person doesn’t have the access they need for this.",
  "web.report-library.error.personBlocked":
    "This person is kept out of the report, so they can’t own it.",
  "web.report-library.error.ownerActive":
    "This report’s owner can open this site again, so it stays with them.",
  "web.report-library.error.audienceNotHere":
    "That crew or role can’t be given this report.",
  "web.report-library.error.replacementRefused":
    "One of the other reports you chose can’t be used here. Choose another.",
  "web.report-library.error.nothingToCapture":
    "Those results are no longer kept. Open the report again for new ones.",
  "web.report-library.error.chartUnresolved":
    "A chart uses a measure Hum no longer has. Replace or remove it first.",
  "web.report-library.error.viewOutdated":
    "This view no longer fits the report. Save it again.",
  "web.report-library.error.other": "That didn’t go through. Try again.",
  "web.report-library.templates.renamed": "Template renamed.",
  "web.report-library.duplicate.start": "Duplicate report",
  "web.report-library.duplicate.name": "Copy of {name}",
  "web.report-library.duplicate.help":
    "The copy is yours alone and isn’t saved until you save it.",
  "web.report-library.activity.title": "Report activity",
  "web.report-library.activity.help":
    "Who changed reports at this site, and who can open them. Only Admins see this.",
  "web.report-library.activity.failed": "Couldn’t load the report activity",
  "web.report-library.activity.none": "No activity yet.",
  "web.report-library.activity.noMatch": "No activity matches these filters.",
  "web.report-library.activity.report": "Report",
  "web.report-library.activity.anyReport": "Any report",
  "web.report-library.activity.person": "Changed by",
  "web.report-library.activity.anyPerson": "Anyone",
  "web.report-library.activity.event": "Activity",
  "web.report-library.activity.anyEvent": "Any activity",
  "web.report-library.activity.from": "From",
  "web.report-library.activity.to": "To",
  "web.report-library.activity.dates":
    "Choose a first day that isn’t after the last day.",
  "web.report-library.activity.clear": "Clear filters",
  "web.report-library.activity.older": "Show older activity",
  "web.report-library.activity.hiddenReport": "A report you can’t open",
  "web.report-library.activity.unknown": "Person not recorded",
  "web.report-library.activity.created": "Report created",
  "web.report-library.activity.changed": "Report changed",
  "web.report-library.activity.removed": "Report moved to the trash",
  "web.report-library.activity.restored": "Report restored",
  "web.report-library.activity.transferred": "New owner",
  "web.report-library.activity.accessGiven": "Access given",
  "web.report-library.activity.accessChanged": "Access changed",
  "web.report-library.activity.accessRemoved": "Access removed",
  "web.report-library.activity.blocked": "Kept out",
  "web.report-library.activity.unblocked": "Allowed again",
  "web.report-library.activity.fromTo": "{from} to {to}",
  "web.report-library.activity.access": "{who}: {access}",
  "web.report-library.activity.accessFromTo": "{who}: {was} to {now}",
  "web.report-delivery.exportCsv": "Export CSV",
  "web.report-delivery.sheetTitle": "Export report",
  "web.report-delivery.fileTitle": "Report file",
  "web.report-delivery.fromReport": "From {report}",
  "web.report-delivery.finding": "Finding the report file…",
  "web.report-delivery.waitingForFile":
    "Another report file is in progress. Hum will look for the file you selected when it finishes.",
  "web.report-delivery.findFailed": "Couldn’t find the report file",
  "web.report-delivery.findOffline": "Connect to Hum to find the report file.",
  "web.report-delivery.noFile":
    "Hum has no file to open for this report. Export the report again.",
  "web.report-delivery.tabs": "Ways to send this report",
  "web.report-delivery.exportTab": "Export",
  "web.report-delivery.handoverTab": "Handover",
  "web.report-delivery.scheduleTab": "Schedule",
  "web.report-delivery.formatLabel": "File type",
  "web.report-delivery.pdf": "PDF",
  "web.report-delivery.pdfContents":
    "Charts and tables, with their filters and dates.",
  "web.report-delivery.charts": "Charts in the PDF",
  "web.report-delivery.chartsChosen": "{chosen} of {total} charts",
  "web.report-delivery.chooseChart": "Choose at least one chart.",
  "web.report-delivery.choiceBehind":
    "The PDF below was made with different charts. Preview it again to update it.",
  "web.report-delivery.summaryCsv": "Summary CSV",
  "web.report-delivery.summaryHelp":
    "One row for each figure in the report’s charts.",
  "web.report-delivery.detailCsv": "Detail CSV",
  "web.report-delivery.detailHelp":
    "One row for each record behind the figures.",
  "web.report-delivery.previewPdf": "Preview PDF",
  "web.report-delivery.previewTitle": "PDF preview",
  "web.report-delivery.openPreview": "Open preview",
  "web.report-delivery.download": "Download",
  "web.report-delivery.downloadAgain": "Download again",
  "web.report-delivery.cancel": "Cancel",
  "web.report-delivery.dismiss": "Dismiss",
  "web.report-delivery.save": "Save",
  "web.report-delivery.saving": "Saving…",
  "web.report-delivery.tryAgain": "Try again",
  "web.report-delivery.startAgain": "Start again",
  "web.report-delivery.prepareAgain": "Prepare again",
  "web.report-delivery.statusLabel": "Report file",
  "web.report-delivery.preparingFigures": "Preparing the figures…",
  "web.report-delivery.makingFile": "Making the {format}…",
  "web.report-delivery.cancelling": "Cancelling…",
  "web.report-delivery.cancelled": "Cancelled. No file was made.",
  "web.report-delivery.ready": "{format} ready",
  "web.report-delivery.downloaded": "{format} downloaded",
  "web.report-delivery.failedToast": "Couldn’t make the report file.",
  "web.report-delivery.keepWorking":
    "You can keep working. Hum tells you when it’s ready.",
  "web.report-delivery.workingOffline":
    "No connection. This updates when you’re back online.",
  "web.report-delivery.progressLabel": "Charts prepared",
  "web.report-delivery.progress": "{done} of {total} charts",
  "web.report-delivery.fileFacts": {
    one: "{count} record · Figures from {time}",
    other: "{count} records · Figures from {time}",
  },
  "web.report-delivery.behind":
    "The report’s filters changed after this file was made.",
  "web.report-delivery.handoverBehind":
    "The report’s filters changed after this handover was made. Check it again, then preview a new PDF.",
  "web.report-delivery.fetchOffline":
    "No connection. The file is still ready. Try again when you’re back online.",
  "web.report-delivery.fetchFailed": "Couldn’t get the file. Try again.",
  "web.report-delivery.gone": "This report isn’t available to you now.",
  "web.report-delivery.problem.busy":
    "Hum is already preparing something for you. Try again when it’s done.",
  "web.report-delivery.problem.empty": "This report has no charts to export.",
  "web.report-delivery.problem.failed":
    "Hum couldn’t prepare this. Try again, or choose fewer records.",
  "web.report-delivery.problem.stale":
    "These figures are out of date. Check the report again.",
  "web.report-delivery.problem.server":
    "Hum couldn’t reach the server. Try again.",
  "web.report-delivery.handover.checking": "Checking the report’s figures…",
  "web.report-delivery.handover.cancelled":
    "Cancelled. Your handover wasn’t changed.",
  "web.report-delivery.handover.checkAgain": "Check again",
  "web.report-delivery.handover.gone":
    "This report or handover isn’t available to you now.",
  "web.report-delivery.handover.stale":
    "These figures have expired. Check again before you save or share.",
  "web.report-delivery.handover.changed":
    "This handover changed on another screen. Your words are kept here. Saving puts them over the latest version.",
  "web.report-delivery.handover.unsupported":
    "The report doesn’t support that line now. Check again.",
  "web.report-delivery.handover.offline":
    "No connection. Your words stay here until you’re back online.",
  "web.report-delivery.handover.unsavedWords": "Your commentary",
  "web.report-delivery.handover.commentary": "Commentary",
  "web.report-delivery.handover.commentaryHelp":
    "Your own words. Hum doesn’t check them against the report.",
  "web.report-delivery.handover.summary": "Summary",
  "web.report-delivery.handover.summaryHelp":
    "Hum can choose figures from this report for you to check, one line at a time.",
  "web.report-delivery.handover.draft": "Draft with Hum",
  "web.report-delivery.handover.drafting": "Drafting…",
  "web.report-delivery.handover.aiOff":
    "Drafting is off at this site. You can still write commentary.",
  "web.report-delivery.handover.aiUnavailable":
    "Hum couldn’t draft a summary. You can still write commentary.",
  "web.report-delivery.handover.noFigures":
    "This report has no figures Hum can draft from yet.",
  "web.report-delivery.handover.needsCheck": "Needs your check",
  "web.report-delivery.handover.confirmed": "Confirmed",
  "web.report-delivery.handover.withNote": "Confirmed with a note",
  "web.report-delivery.handover.confirm": "Confirm",
  "web.report-delivery.handover.reject": "Reject",
  "web.report-delivery.handover.addNote": "Add note",
  "web.report-delivery.handover.editNote": "Edit note",
  "web.report-delivery.handover.removeNote": "Remove note",
  "web.report-delivery.handover.noteLabel": "Your note on this line",
  "web.report-delivery.handover.saveNote": "Save note",
  "web.report-delivery.handover.showRecords": "Show records",
  "web.report-delivery.handover.withheldOutdated":
    "A line is hidden because its figure or filters changed.",
  "web.report-delivery.handover.withheldOther":
    "A line is hidden because it came from another report.",
  "web.report-delivery.handover.withheldUnchecked":
    "A line is hidden because Hum couldn’t check it.",
  "web.report-delivery.handover.removeLine": "Remove line",
  "web.report-delivery.handover.removeSummary": "Remove all lines",
  "web.report-delivery.handover.toCheck": {
    one: "{count} line still needs your check.",
    other: "{count} lines still need your check.",
  },
  "web.report-delivery.handover.unsaved": "Not saved yet.",
  "web.report-delivery.handover.saved": "Saved. Only you can see it.",
  "web.report-delivery.handover.private": "Only you can see this handover.",
  "web.report-delivery.handover.discard": "Discard",
  "web.report-delivery.handover.discardTitle": "Discard this handover?",
  "web.report-delivery.handover.discardBody":
    "Your commentary, notes and checked lines are removed for good.",
  "web.report-delivery.handover.keep": "Keep it",
  "web.report-delivery.handover.others": "Your handovers for this report",
  "web.report-delivery.handover.startNew": "Start a new handover",
  "web.report-delivery.handover.openEarlier": "Open {time}",
  "web.report-delivery.schedule.about":
    "Hum emails each person a link to this report. Downloading a file never starts a schedule.",
  "web.report-delivery.schedule.ownerOnly":
    "Only this report’s owner can schedule it.",
  "web.report-delivery.schedule.publishFirst":
    "Publish this report first. Then you can email it on a schedule.",
  "web.report-delivery.schedule.none": "No schedules yet.",
  "web.report-delivery.schedule.add": "Add schedule",
  "web.report-delivery.schedule.edit": "Edit",
  "web.report-delivery.schedule.pause": "Pause",
  "web.report-delivery.schedule.resume": "Resume",
  "web.report-delivery.schedule.paused": "Paused",
  "web.report-delivery.schedule.pausedByPerson": "No emails go out.",
  "web.report-delivery.schedule.pausedDeleted":
    "Paused when the report was deleted. No emails go out.",
  "web.report-delivery.schedule.pausedOwner":
    "Paused because the report’s owner lost access. No emails go out.",
  "web.report-delivery.schedule.nextRun": "Next: {time}",
  "web.report-delivery.schedule.goesTo": {
    one: "Goes to {count} person",
    other: "Goes to {count} people",
  },
  "web.report-delivery.schedule.newTitle": "New schedule",
  "web.report-delivery.schedule.editTitle": "Edit schedule",
  "web.report-delivery.schedule.repeats": "Repeats",
  "web.report-delivery.schedule.daily": "Daily",
  "web.report-delivery.schedule.weekly": "Weekly",
  "web.report-delivery.schedule.monthly": "Monthly",
  "web.report-delivery.schedule.weekday": "Day",
  "web.report-delivery.schedule.day": "Day of the month",
  "web.report-delivery.schedule.dayHelp":
    "A shorter month runs on its last day.",
  "web.report-delivery.schedule.dayProblem": "Enter a day from 1 to 31.",
  "web.report-delivery.schedule.time": "Time",
  "web.report-delivery.schedule.timeHelp": "On the site’s clock.",
  "web.report-delivery.schedule.timeProblem": "Enter a time.",
  "web.report-delivery.schedule.recipients": "Send to",
  "web.report-delivery.schedule.recipientsHelp":
    "People who can open this report. Share it to add someone.",
  "web.report-delivery.schedule.noRecipients": "Choose at least one person.",
  "web.report-delivery.schedule.tooMany": "Choose {max} people or fewer.",
  "web.report-delivery.schedule.lostAccess":
    "Someone who can’t open this report now",
  "web.report-delivery.schedule.summary": "Add a summary written by AI",
  "web.report-delivery.schedule.summaryHelp":
    "It uses only what you and that person can both see.",
  "web.report-delivery.schedule.preview": "Preview",
  "web.report-delivery.schedule.previewing": "Preparing the preview…",
  "web.report-delivery.schedule.previewFirst":
    "Preview these settings before you save them.",
  "web.report-delivery.schedule.previewed":
    "This preview matches your settings. Nothing is sent until the first run.",
  "web.report-delivery.schedule.removeFirst":
    "Remove anyone who can’t open the report, then preview again.",
  "web.report-delivery.schedule.previewTitle": "What this sends",
  "web.report-delivery.schedule.firstRun": "First email: {time}",
  "web.report-delivery.schedule.mailOff":
    "Email isn’t set up for this site, so nothing will be delivered yet.",
  "web.report-delivery.schedule.someone": "Someone at this site",
  "web.report-delivery.schedule.willReceive": "Will receive it",
  "web.report-delivery.schedule.noAccess": "Can’t open the report",
  "web.report-delivery.schedule.noEmail": "No email address",
  "web.report-delivery.schedule.summaryFor":
    "AI summary, not checked against the report",
  "web.report-delivery.schedule.noSummary":
    "No summary. The email goes without one.",
  "web.report-delivery.schedule.save": "Save schedule",
  "web.report-delivery.schedule.changed":
    "This schedule changed on another screen. Your settings are kept here. Preview them again to save over it.",
  "web.report-delivery.schedule.personNotHere":
    "Someone you chose can’t open this report now. Preview again to see who.",
  "web.report-delivery.schedule.retryPaused":
    "Resume this schedule before you send a failed email again.",
  "web.report-delivery.schedule.notRetryable":
    "That email can’t be sent again. The log below is up to date.",
  "web.report-delivery.schedule.offline":
    "No connection. Nothing was changed. Try again when you’re back online.",
  "web.report-delivery.schedule.loading": "Loading schedules…",
  "web.report-delivery.schedule.loadFailed": "Couldn’t load schedules",
  "web.report-delivery.schedule.loadOffline":
    "Connect to Hum to load schedules.",
  "web.report-delivery.schedule.log": "Delivery log",
  "web.report-delivery.schedule.logLoading": "Loading the delivery log…",
  "web.report-delivery.schedule.logFailed": "Couldn’t load the delivery log",
  "web.report-delivery.schedule.logOffline":
    "Connect to Hum to load the delivery log.",
  "web.report-delivery.schedule.logEmpty": "Nothing has been sent yet.",
  "web.report-delivery.schedule.failed": "Failed",
  "web.report-delivery.schedule.waiting": "Waiting",
  "web.report-delivery.schedule.delivered": "Delivered",
  "web.report-delivery.schedule.skipped": "Not sent",
  "web.report-delivery.schedule.ranAt": "Run {time}",
  "web.report-delivery.schedule.lastTried": "Last tried {time}",
  "web.report-delivery.schedule.retry": "Send again",
  "web.report-delivery.schedule.retryFor": "Send again to {name}",
  "web.report-delivery.schedule.skippedAccess":
    "This person couldn’t open the report.",
  "web.report-delivery.schedule.skippedEmail":
    "This person has no email address.",
  "web.report-delivery.schedule.skippedMail": "Email wasn’t set up.",
  "web.report-delivery.schedule.skippedStopped": "Stopped before it was sent.",
  "web.report-builder.back": "Back to reports",
  "web.report-builder.heading": "Edit {report}",
  "web.report-builder.untitled": "Untitled report",
  "web.report-builder.name": "Report name",
  "web.report-builder.undo": "Undo",
  "web.report-builder.redo": "Redo",
  "web.report-builder.discard": "Discard",
  "web.report-builder.publish": "Publish",
  "web.report-builder.cancel": "Cancel",
  "web.report-builder.restore": "Restore defaults",
  "web.report-builder.tryAgain": "Try again",
  "web.report-builder.settings": "Report settings",
  "web.report-builder.opening": "Opening the report",
  "web.report-builder.start":
    "Add a chart, or describe one under Ask Hum. Only you see this report until you publish it.",
  "web.report-builder.recovered":
    "These are changes you left unpublished. Readers still see the published version.",
  "web.report-builder.numberBetween": "Enter a number from {min} to {max}.",
  "web.report-builder.noGroup": "Not recorded",
  "web.report-builder.amount.stock": "{amount} {unit}",
  "web.report-builder.failed.title": "Couldn’t open this report",
  "web.report-builder.failed.body":
    "Your unpublished changes are safe. Try again.",
  "web.report-builder.failed.gone":
    "It isn’t available for you to edit. Ask its owner for access.",
  "web.report-builder.closed.title": "This report isn’t available to you",
  "web.report-builder.closed.body":
    "Your access to it ended, so Hum closed it here.",
  "web.report-builder.published.body":
    "Published. Readers now see this version of “{report}”.",
  "web.report-builder.published.open": "Open report",
  "web.report-builder.status.publishing": "Publishing…",
  "web.report-builder.status.saving": "Saving draft…",
  "web.report-builder.status.unsaved": "Not saved",
  "web.report-builder.status.draft": "Draft saved, not published",
  "web.report-builder.status.published": "Published",
  "web.report-builder.incomplete.needs_name":
    "Name the report to save your changes.",
  "web.report-builder.incomplete.needs_chart":
    "Add a chart to save your changes.",
  "web.report-builder.incomplete.too_many_charts":
    "This report has too many charts to save. Remove one.",
  "web.report-builder.incomplete.invalid":
    "Hum can’t save the report like this. Undo your last change.",
  "web.report-builder.problem.changed":
    "This draft also changed in another window or device. Choose which one to keep.",
  "web.report-builder.problem.published_since":
    "Someone published this report after you began. Your changes aren’t published.",
  "web.report-builder.problem.name_taken":
    "Another report has this name. Choose a different one.",
  "web.report-builder.problem.record_not_here":
    "A filter uses a record that isn’t at this site any more. Choose another.",
  "web.report-builder.problem.chart_unresolved":
    "Replace or remove the chart Hum can’t read, then publish.",
  "web.report-builder.problem.access_refused":
    "You can’t change this report any more. Your last changes weren’t saved.",
  "web.report-builder.problem.no_connection":
    "No connection. Keep this page open, and Hum saves when it’s back.",
  "web.report-builder.problem.server_error":
    "Couldn’t save your changes. They’re still on this page.",
  "web.report-builder.conflict.mine": "Keep mine",
  "web.report-builder.conflict.moved":
    "It changed again before your choice was saved. Choose again.",
  "web.report-builder.conflict.theirs.changed": "Use the other draft",
  "web.report-builder.conflict.theirs.published_since":
    "Use the published version",
  "web.report-builder.discard.title.changes": "Discard your changes?",
  "web.report-builder.discard.title.report": "Discard this report?",
  "web.report-builder.discard.title.leave": "Leave without saving?",
  "web.report-builder.discard.body.changes":
    "The report goes back to the version readers see.",
  "web.report-builder.discard.body.report":
    "It was never published, so nothing of it is kept.",
  "web.report-builder.discard.body.leave":
    "Hum couldn’t save your last changes. They’re lost if you leave.",
  "web.report-builder.discard.keep": "Keep editing",
  "web.report-builder.discard.confirm": "Discard",
  "web.report-builder.discard.leave": "Leave",
  "web.report-builder.preview.running": "Updating the figures…",
  "web.report-builder.preview.progress": "{done} of {total} charts ready",
  "web.report-builder.preview.cancel": "Stop updating",
  "web.report-builder.preview.outdated":
    "The figures shown are from before your last changes.",
  "web.report-builder.preview.waiting": "No figures yet.",
  "web.report-builder.preview.empty": "Nothing matches these settings.",
  "web.report-builder.preview.how": "How this is worked out",
  "web.report-builder.preview.unsaved":
    "The figures update once your changes are saved.",
  "web.report-builder.preview.chart_unresolved":
    "The figures update once every chart can be read.",
  "web.report-builder.preview.record_not_here":
    "A filter uses a record that isn’t at this site any more.",
  "web.report-builder.preview.run_active":
    "Another report of yours is still running. Try again when it finishes.",
  "web.report-builder.preview.failed": "Couldn’t work out the figures.",
  "web.report-builder.preview.cancelled": "You stopped the update.",
  "web.report-builder.preview.expired":
    "The figures took too long and were cleared.",
  "web.report-builder.preview.access_refused":
    "You can’t see this report’s figures.",
  "web.report-builder.preview.no_connection":
    "No connection, so the figures didn’t update.",
  "web.report-builder.preview.server_error": "Couldn’t update the figures.",
  "web.report-builder.inspector.title": "Edit report",
  "web.report-builder.inspector.close": "Cancel and close",
  "web.report-builder.inspector.save": "Save changes",
  "web.report-builder.inspector.more": "More settings",
  "web.report-builder.inspector.gone":
    "This chart isn’t in the report any more.",
  "web.report-builder.inspector.recovered":
    "Includes changes you left unpublished earlier. Saving publishes them too.",
  "web.report-builder.pages": "Pages",
  "web.report-builder.page.name": "Page {place}",
  "web.report-builder.page.title": "Page name",
  "web.report-builder.page.add": "Add page",
  "web.report-builder.page.remove": "Remove page",
  "web.report-builder.group.name": "Group {place}",
  "web.report-builder.group.title": "Group name",
  "web.report-builder.group.add": "Add group",
  "web.report-builder.group.remove": "Remove group",
  "web.report-builder.group.empty":
    "Nothing in this group yet. Drag a chart here, or use its move buttons.",
  "web.report-builder.panel.chart": "Chart",
  "web.report-builder.panel.report": "Whole report",
  "web.report-builder.panel.ask": "Ask Hum",
  "web.report-builder.words.heading": "Heading",
  "web.report-builder.words.text": "Text",
  "web.report-builder.words.add.heading": "Add heading",
  "web.report-builder.words.add.text": "Add text",
  "web.report-builder.words.new.heading": "New heading",
  "web.report-builder.words.new.text": "New text",
  "web.report-builder.block.edit": "Edit {name}",
  "web.report-builder.block.done": "Done",
  "web.report-builder.block.duplicate": "Duplicate {name}",
  "web.report-builder.block.remove": "Remove {name}",
  "web.report-builder.block.width": "Width of {name}",
  "web.report-builder.block.columns": "{width} of {all} wide",
  "web.report-builder.block.height": "Height of {name}",
  "web.report-builder.block.rows": {
    one: "{count} row high",
    other: "{count} rows high",
  },
  "web.report-builder.block.page": "Page for {name}",
  "web.report-builder.block.moved": "{name} is now {place} of {all}",
  "web.report-builder.unresolved.name": "Chart to replace",
  "web.report-builder.unresolved.body":
    "Hum can’t read this chart’s measure, “{measure}”. Choose another measure or remove the chart.",
  "web.report-builder.unresolved.label": "Replace with",
  "web.report-builder.unresolved.choose": "Choose a measure",
  "web.report-builder.move.earlier": "Move {name} earlier",
  "web.report-builder.move.later": "Move {name} later",
  "web.report-builder.section.advanced": "More chart settings",
  "web.report-builder.section.dates": "Dates",
  "web.report-builder.section.filters": "Filters",
  "web.report-builder.section.table": "Table and sorting",
  "web.report-builder.section.formula": "Formula",
  "web.report-builder.section.connections": "When a group is selected",
  "web.report-builder.chart.add": "Add chart",
  "web.report-builder.chart.pick":
    "Choose Edit on a chart to change its settings.",
  "web.report-builder.chart.title": "Chart title",
  "web.report-builder.chart.measure": "Measure",
  "web.report-builder.chart.type": "Chart type",
  "web.report-builder.chart.group": "Break down by",
  "web.report-builder.chart.noGroup": "No breakdown",
  "web.report-builder.chart.height": "Chart height",
  "web.report-builder.chart.height.standard": "Standard",
  "web.report-builder.chart.height.tall": "Tall",
  "web.report-builder.chart.compare": "Compare with previous period",
  "web.report-builder.chart.compareLive":
    "A live chart shows now, so it has no previous period.",
  "web.report-builder.view.headline": "Headline",
  "web.report-builder.view.bar": "Bar",
  "web.report-builder.view.table": "Table",
  "web.report-builder.view.line": "Line",
  "web.report-builder.view.area": "Area",
  "web.report-builder.view.stacked_bar": "Stacked bar",
  "web.report-builder.view.combo": "Bar and line",
  "web.report-builder.view.pie": "Pie",
  "web.report-builder.view.donut": "Donut",
  "web.report-builder.view.gauge": "Gauge",
  "web.report-builder.view.heatmap": "Heatmap",
  "web.report-builder.view.pareto": "Pareto",
  "web.report-builder.view.refused": "{view}: {reason}",
  "web.report-builder.view.recommended": "{view} (recommended)",
  "web.report-builder.field.asset": "Asset",
  "web.report-builder.field.location": "Location",
  "web.report-builder.field.priority": "Priority",
  "web.report-builder.field.assignee": "Assignee",
  "web.report-builder.field.crew": "Crew",
  "web.report-builder.field.part": "Part",
  "web.report-builder.field.storeroom": "Storeroom",
  "web.report-builder.field.asset_type": "Asset type",
  "web.report-builder.field.status": "Status",
  "web.report-builder.field.plan": "PM",
  "web.report-builder.field.kind": "Kind of cost",
  "web.report-builder.field.cost_centre": "Cost centre",
  "web.report-builder.field.month": "Month",
  "web.report-builder.field.part_storeroom": "Part and storeroom",
  "web.report-builder.field.day": "Day",
  "web.report-builder.field.shift": "Shift",
  "web.report-builder.field.cause": "Cause",
  "web.report-builder.column.priority": "Priority",
  "web.report-builder.column.status": "Status",
  "web.report-builder.column.labour": "Estimated labour",
  "web.report-builder.column.asset": "Asset",
  "web.report-builder.column.location": "Location",
  "web.report-builder.column.assignee": "Assignee",
  "web.report-builder.column.from": "Stopped",
  "web.report-builder.column.to": "Restarted",
  "web.report-builder.column.hours": "Hours",
  "web.report-builder.column.workOrder": "Work order",
  "web.report-builder.column.date": "Date",
  "web.report-builder.column.kind": "Kind",
  "web.report-builder.column.item": "Item",
  "web.report-builder.column.costCentre": "Cost centre",
  "web.report-builder.column.amount": "Amount",
  "web.report-builder.column.part": "Part",
  "web.report-builder.column.storeroom": "Storeroom",
  "web.report-builder.column.quantity": "Quantity",
  "web.report-builder.column.plan": "PM",
  "web.report-builder.column.crew": "Crew",
  "web.report-builder.column.outcome": "Outcome",
  "web.report-builder.columns.label": "Columns",
  "web.report-builder.sort.label": "Sort by",
  "web.report-builder.sort.direction": "Order",
  "web.report-builder.sort.asc": "Ascending",
  "web.report-builder.sort.desc": "Descending",
  "web.report-builder.dates.label": "Dates",
  "web.report-builder.dates.live": "Live, as of now",
  "web.report-builder.dates.shared": "Report dates: {dates}",
  "web.report-builder.dates.own": "Its own dates",
  "web.report-builder.period.label": "Period",
  "web.report-builder.period.last": {
    one: "Last {count} day",
    other: "Last {count} days",
  },
  "web.report-builder.period.week": "This week to date",
  "web.report-builder.period.month": "This month to date",
  "web.report-builder.period.quarter": "This quarter to date",
  "web.report-builder.period.year": "This year to date",
  "web.report-builder.period.between": "{from} to {to}",
  "web.report-builder.period.days": "Another number of days",
  "web.report-builder.period.fixed": "Fixed dates",
  "web.report-builder.period.count": "Days",
  "web.report-builder.period.from": "First day",
  "web.report-builder.period.to": "Last day",
  "web.report-builder.period.wrongOrder":
    "The last day is before the first day.",
  "web.report-builder.comparison.label": "Compare with",
  "web.report-builder.comparison.none": "Nothing",
  "web.report-builder.comparison.matched_elapsed":
    "Same days of the previous period",
  "web.report-builder.comparison.full_previous": "Full previous period",
  "web.report-builder.comparison.custom": "Other dates",
  "web.report-builder.filter.all": "All",
  "web.report-builder.filter.noCrew": "No crew",
  "web.report-builder.filter.loading": "Loading…",
  "web.report-builder.filter.failed": "Couldn’t load this list.",
  "web.report-builder.filter.missing":
    "The chosen record isn’t in this list any more.",
  "web.report-builder.filter.clear": "Clear",
  "web.report-builder.filter.clearNamed": "Clear {label}",
  "web.report-builder.filter.fromReport":
    "Set for the whole report. Change it under Whole report.",
  "web.report-builder.report.dates": "Report dates",
  "web.report-builder.report.sharedDates": "Share one period across charts",
  "web.report-builder.report.followDates": "Use these dates in every chart",
  "web.report-builder.report.filters": "Report filters",
  "web.report-builder.report.filtersHelp":
    "A report filter replaces the same filter on each chart you leave checked.",
  "web.report-builder.report.noFilters":
    "Add a chart to choose report filters.",
  "web.report-builder.report.appliesTo": "Applies to",
  "web.report-builder.connect.group":
    "Choose what this chart breaks down by, so readers can select a group.",
  "web.report-builder.connect.help":
    "Choose what each other chart does when a reader selects a group here.",
  "web.report-builder.connect.none": "Stay the same",
  "web.report-builder.connect.filter": "Show only that group",
  "web.report-builder.connect.highlight": "Highlight its share",
  "web.report-builder.link.label": "Open another report",
  "web.report-builder.link.none": "Don’t open a report",
  "web.report-builder.link.missing": "A report you can’t open",
  "web.report-builder.link.loading": "Loading your reports…",
  "web.report-builder.link.failed": "Couldn’t load your reports.",
  "web.report-builder.link.pass": "Take along with the selected group",
  "web.report-builder.link.dates": "This chart’s dates",
  "web.report-builder.link.refused":
    "“{report}” has no chart that can use everything this link takes along.",
  "web.report-builder.series.due": "Due",
  "web.report-builder.series.previous": "Previous period",
  "web.report-builder.series.running": "Running share",
  "web.report-builder.series.before": "{amount} in the previous period",
  "web.report-builder.movement.issue": "Issued",
  "web.report-builder.movement.return": "Returned",
  "web.report-builder.table.records": "Records",
  "web.report-builder.table.ongoing": "Still stopped",
  "web.report-builder.table.place": "Group or date",
  "web.report-builder.table.more": {
    one: "{count} more record in the report",
    other: "{count} more records in the report",
  },
  "web.report-builder.heatmap.offShift": "Off shift",
  "web.report-builder.heatmap.no_run_in_period": "No shift",
  "web.report-builder.heatmap.not_reached": "Not yet",
  "web.report-builder.heatmap.not_recorded": "Not recorded",
  "web.report-builder.pivot.on": "Summary table",
  "web.report-builder.pivot.rows": "Rows",
  "web.report-builder.pivot.inside": "Then by",
  "web.report-builder.pivot.columns": "Across the top",
  "web.report-builder.pivot.order": "Row order",
  "web.report-builder.pivot.order.own": "Usual order",
  "web.report-builder.pivot.order.desc": "Largest first",
  "web.report-builder.pivot.order.asc": "Smallest first",
  "web.report-builder.pivot.total": "Total",
  "web.report-builder.pivot.tooLarge":
    "This summary has too many groups to show. Add a filter or remove a level.",
  "web.report-builder.pivot.omitted": {
    one: "{count} group isn’t shown. The total includes it.",
    other: "{count} groups aren’t shown. The total includes them.",
  },
  "web.report-builder.option.interval": "Each point covers",
  "web.report-builder.option.byGroup": "One group",
  "web.report-builder.option.stack": "Split each bar by",
  "web.report-builder.option.amounts": "Show amounts as",
  "web.report-builder.option.labels": "Show values on the chart",
  "web.report-builder.option.legend": "Legend",
  "web.report-builder.option.colors": "Main colour",
  "web.report-builder.option.precision": "Decimal places",
  "web.report-builder.option.trendline": "Trendline",
  "web.report-builder.option.max": "Full scale",
  "web.report-builder.option.refused":
    "This setting doesn’t work with the others. Nothing changed.",
  "web.report-builder.interval.day": "A day",
  "web.report-builder.interval.week": "A week",
  "web.report-builder.interval.month": "A month",
  "web.report-builder.color.iris": "Blue",
  "web.report-builder.color.teal": "Teal",
  "web.report-builder.color.rose": "Rose",
  "web.report-builder.amounts.measure": "Amounts",
  "web.report-builder.amounts.share": "Shares",
  "web.report-builder.legend.none": "Hidden",
  "web.report-builder.legend.top": "Above",
  "web.report-builder.legend.right": "Right",
  "web.report-builder.legend.bottom": "Below",
  "web.report-builder.precision.auto": "Automatic",
  "web.report-builder.precision.count": {
    one: "{count} place",
    other: "{count} places",
  },
  "web.report-builder.axis.title": "Title",
  "web.report-builder.axis.min": "Lowest value",
  "web.report-builder.axis.max": "Highest value",
  "web.report-builder.axis.automatic": "Automatic",
  "web.report-builder.axis.x": "Bottom axis title",
  "web.report-builder.axis.y": "Side axis",
  "web.report-builder.axis.bars": "Bar axis",
  "web.report-builder.reference.label": "Reference lines",
  "web.report-builder.reference.help":
    "Your own lines to compare with. They aren’t the site’s targets.",
  "web.report-builder.reference.name": "Line name",
  "web.report-builder.reference.value": "Value",
  "web.report-builder.reference.new": "Reference",
  "web.report-builder.reference.add": "Add reference line",
  "web.report-builder.reference.remove": "Remove {name}",
  "web.report-builder.limit.label": "Groups to show",
  "web.report-builder.limit.all": "All",
  "web.report-builder.limit.top": "Largest",
  "web.report-builder.limit.bottom": "Smallest",
  "web.report-builder.limit.count": "How many",
  "web.report-builder.formula.add": "Add formula",
  "web.report-builder.formula.new": "New formula",
  "web.report-builder.formula.apply": "Use formula",
  "web.report-builder.formula.remove": "Remove formula",
  "web.report-builder.formula.notHere":
    "This measure can’t be used in a formula.",
  "web.report-builder.formula.needsName": "Name the formula.",
  "web.report-builder.formula.refused":
    "Hum can’t use this formula with the chart’s other settings.",
  "web.report-builder.formula.name": "Formula name",
  "web.report-builder.formula.description": "Description",
  "web.report-builder.formula.start": "Calculate",
  "web.report-builder.formula.advanced": "Show advanced functions",
  "web.report-builder.formula.onlySome": "Count only some records",
  "web.report-builder.formula.where": "Where",
  "web.report-builder.formula.kind.result": "This formula’s result",
  "web.report-builder.formula.kind.field": "A field",
  "web.report-builder.formula.kind.number": "A number",
  "web.report-builder.formula.amount": "Number",
  "web.report-builder.formula.unit": "Unit",
  "web.report-builder.formula.field": "Field",
  "web.report-builder.formula.of": "Of",
  "web.report-builder.formula.when": "When",
  "web.report-builder.formula.yes": "If so",
  "web.report-builder.formula.no": "Otherwise",
  "web.report-builder.formula.first": "First value",
  "web.report-builder.formula.second": "Second value",
  "web.report-builder.library.label": "Start from a formula",
  "web.report-builder.library.choose": "Choose a formula",
  "web.report-builder.library.builtIn": "Built in",
  "web.report-builder.library.mine": "My formulas",
  "web.report-builder.library.private":
    "Only you see your formulas. A report keeps its own copy, so changing yours never changes a report.",
  "web.report-builder.library.loading": "Loading your formulas…",
  "web.report-builder.library.failed": "Couldn’t load your formulas.",
  "web.report-builder.library.none": "You have no saved formulas yet.",
  "web.report-builder.library.unfit": "It can’t be used with this chart. {why}",
  "web.report-builder.library.open": "Open in editor",
  "web.report-builder.library.copy": "Make a copy",
  "web.report-builder.library.copyName": "Copy of {name}",
  "web.report-builder.library.copyNameAgain": "Copy {place} of {name}",
  "web.report-builder.library.copied":
    "Saved “{name}”. Open it to make changes.",
  "web.report-builder.library.opened": "Opened from your formula “{name}”.",
  "web.report-builder.library.save": "Save to my formulas",
  "web.report-builder.library.saveNew": "Save as a new formula",
  "web.report-builder.library.saved": "Saved to your formulas.",
  "web.report-builder.library.update": "Update my formula",
  "web.report-builder.library.updated":
    "Your formula is updated. Reports keep the copy they had.",
  "web.report-builder.library.problem.nameTaken":
    "You already have a formula with this name. Change the name, or open that one to update it.",
  "web.report-builder.library.problem.changed":
    "Your formula changed in another window. Open it again, or save this as a new formula.",
  "web.report-builder.library.problem.offline":
    "No connection. Your formula isn’t saved. Try again when you’re back online.",
  "web.report-builder.library.problem.failed":
    "Couldn’t save your formula. Try again.",
  "web.report-builder.library.problem.refused":
    "You can’t save this formula here any more.",
  "web.report-builder.condition.compare": "Compare two values",
  "web.report-builder.condition.known": "A value is recorded",
  "web.report-builder.condition.range": "A value is in a range",
  "web.report-builder.condition.class": "The result is in a class",
  "web.report-builder.condition.and": "All of these",
  "web.report-builder.condition.or": "Any of these",
  "web.report-builder.condition.op": "Comparison",
  "web.report-builder.condition.place": "Condition {place}",
  "web.report-builder.condition.add": "Add condition",
  "web.report-builder.condition.remove": "Remove condition {place}",
  "web.report-builder.op.lt": "Less than",
  "web.report-builder.op.lte": "At most",
  "web.report-builder.op.eq": "Equal to",
  "web.report-builder.op.neq": "Not equal to",
  "web.report-builder.op.gte": "At least",
  "web.report-builder.op.gt": "More than",
  "web.report-builder.range.from": "From",
  "web.report-builder.range.to": "To",
  "web.report-builder.range.inclusive": "Include this value",
  "web.report-builder.classes.on": "Sort the result into classes",
  "web.report-builder.classes.low": "Low",
  "web.report-builder.classes.high": "High",
  "web.report-builder.classes.name": "Class {place}",
  "web.report-builder.classes.to": "Up to",
  "web.report-builder.classes.above": "Above the last class",
  "web.report-builder.classes.add": "Add class",
  "web.report-builder.classes.remove": "Remove {name}",
  "web.report-builder.format.label": "Highlights",
  "web.report-builder.format.help":
    "Shows a labelled colour when the result meets a condition. The first match wins.",
  "web.report-builder.format.name": "Label",
  "web.report-builder.format.tone": "Colour",
  "web.report-builder.format.add": "Add highlight",
  "web.report-builder.format.remove": "Remove {name}",
  "web.report-builder.tone.good": "Good",
  "web.report-builder.tone.attention": "Needs attention",
  "web.report-builder.tone.critical": "Critical",
  "web.report-builder.ask.new": "Describe a new chart",
  "web.report-builder.ask.change": "Change “{name}”",
  "web.report-builder.ask.placeholder":
    "For example, pumps by downtime this quarter",
  "web.report-builder.ask.help":
    "Hum changes only your draft. Undo takes it back.",
  "web.report-builder.ask.send": "Ask Hum",
  "web.report-builder.ask.stop": "Stop",
  "web.report-builder.ask.startNew": "Describe a new chart instead",
  "web.report-builder.ask.working": "Hum is working on it…",
  "web.report-builder.ask.which.measure": "Which measure do you mean?",
  "web.report-builder.ask.which.equipment": "Which asset type do you mean?",
  "web.report-builder.ask.assumed": "What Hum assumed",
  "web.report-builder.ask.review":
    "This is a proposal. The chart doesn’t have it until you add it.",
  "web.report-builder.ask.accept": "Add formula",
  "web.report-builder.ask.try": "Preview",
  "web.report-builder.ask.edit": "Edit formula",
  "web.report-builder.ask.reject": "Reject",
  "web.report-builder.ask.update": "Update proposal",
  "web.report-builder.ask.ai_off":
    "AI is off at this site. Every setting still works by hand.",
  "web.report-builder.ask.unavailable":
    "Hum couldn’t make that. Try other words, or set it up by hand.",
  "web.report-builder.ask.unsupported":
    "No measure can show that with every filter you asked for.",
  "web.report-builder.ask.no_formula":
    "This measure can’t be used in a formula.",
  "web.report-builder.ask.edited":
    "You changed the report first, so Hum dropped its answer. Ask again.",
  "web.report-builder.ask.no_room":
    "This report is full. Remove a chart, then ask again.",
  "web.report-builder.ask.record_not_here":
    "That needs a record that isn’t at this site.",
  "web.report-builder.ask.run_active":
    "Another report of yours is still running. Try again when it finishes.",
  "web.report-builder.ask.no_connection": "No connection. Ask again later.",
  "web.report-builder.ask.server_error": "Couldn’t reach Hum’s AI. Try again.",
  "web.report-combined.add": "Combine records",
  "web.report-combined.heading": "Combined records",
  "web.report-combined.how":
    "Count and add up assets with their work orders, labour and parts. Hum counts each record once.",
  "web.report-combined.edit": "Edit",
  "web.report-combined.editNamed": "Edit {name}",
  "web.report-combined.title": "Title",
  "web.report-combined.untitled": "Combined records",
  "web.report-combined.byGroup": "{measures} by {group}",
  "web.report-combined.activity": "Assets to include",
  "web.report-combined.measure.label": "What to show",
  "web.report-combined.measure.calculate": "Total or average a field",
  "web.report-combined.measure.sum": "Total of {field}",
  "web.report-combined.measure.average": "Average of {field}",
  "web.report-combined.measure.full":
    "You can show up to {count} figures. Remove one to add another.",
  "web.report-combined.field.asset": "{field} (asset)",
  "web.report-combined.field.workOrder": "{field} (work order)",
  "web.report-combined.field.refused": "{field}: {reason}",
  "web.report-combined.field.choose": "Choose a field",
  "web.report-combined.field.missing": "Field that isn’t available",
  "web.report-combined.needsGroup": "Choose a breakdown to use bars.",
  "web.report-combined.datesHelp":
    "Covers work orders raised on these days, with all their labour and parts.",
  "web.report-combined.filter.help": "Records must match every filter.",
  "web.report-combined.filter.add": "Add a filter",
  "web.report-combined.filter.match": "Match",
  "web.report-combined.filter.mode.range": "A range",
  "web.report-combined.filter.mode.is": "One value",
  "web.report-combined.filter.from": "From",
  "web.report-combined.filter.to": "To",
  "web.report-combined.filter.anyOf": "Any of these",
  "web.report-combined.filter.value": "Value",
  "web.report-combined.filter.choose": "Choose",
  "web.report-combined.filter.yes": "Yes",
  "web.report-combined.filter.no": "No",
  "web.report-combined.filter.needsValue": "Give this filter a value first.",
  "web.report-combined.filter.apply": "Add filter",
  "web.report-combined.remove": "Remove",
  "web.report-combined.removeNamed": "Remove {name}",
  "web.report-combined.removeAll": "Remove combined records",
  "web.report-combined.refused":
    "Hum can’t use that setting, so nothing changed. Fixed dates can cover up to a year.",
  "web.report-combined.fieldsLoading": "Loading the fields you can use",
  "web.report-combined.fieldsFailed": "Couldn’t load the fields",
  "web.report-combined.loading": "Working out the figures…",
  "web.report-combined.updating": "Updating the figures…",
  "web.report-combined.problem.gone":
    "These records aren’t available to you. Ask an Admin for access.",
  "web.report-combined.problem.period":
    "Hum can’t use these dates. Choose dates that have started, up to a year.",
  "web.report-combined.problem.field":
    "This uses a field that isn’t available any more. Choose another in its settings.",
  "web.report-combined.problem.no_connection": "No connection.",
  "web.report-combined.problem.server_error": "Couldn’t work out the figures.",
  "web.report-combined.problem.earlier":
    "The figures below are from before this.",
  "web.report-combined.raised": "Work orders raised {from} to {to}",
  "web.report-combined.onlyAssets": "Assets: {activity}",
  "web.report-combined.notRecorded": "Not recorded",
  "web.report-combined.mixedUnits": "Different units",
  "web.report-combined.withMissing": "{amount} ({count} not recorded)",
  "web.report-combined.missingHours": {
    one: "{count} work order has no time logged",
    other: "{count} work orders have no time logged",
  },
  "web.report-combined.missingValues": {
    one: "{count} record has no value",
    other: "{count} records have no value",
  },
  "web.report-combined.overlap":
    "A record can be in more than one group, so the groups can add up to more than the total for: {measures}.",
  "web.report-combined.moreGroups": {
    one: "{count} more group isn’t shown. The total includes it.",
    other: "{count} more groups aren’t shown. The totals include them.",
  },
  "web.report-combined.leftLabour": {
    one: "{count} labour entry on these work orders isn’t for the chosen assets, so it’s left out.",
    other:
      "{count} labour entries on these work orders aren’t for the chosen assets, so they’re left out.",
  },
  "web.report-combined.leftParts": {
    one: "{count} parts entry on these work orders isn’t for the chosen assets, so it’s left out.",
    other:
      "{count} parts entries on these work orders aren’t for the chosen assets, so they’re left out.",
  },
  "web.report-combined.credit.title": "Work credit",
  "web.report-combined.credit.label": "Give credit to",
  "web.report-combined.credit.help":
    "Decides who a shared work order counts for. The work order itself still counts once.",
  "web.report-combined.credit.none": "Don’t show credit",
  "web.report-combined.credit.by": "Work credit: {method}",
  "web.report-combined.credit.covered":
    "{credited} of {total} work orders credited",
  "web.report-combined.credit.person": "Person",
  "web.report-combined.credit.credit": "Work orders credited",
  "web.report-combined.credit.uncredited": {
    one: "{reason}: {count} work order without credit",
    other: "{reason}: {count} work orders without credit",
  },
  "web.report-combined.credit.overlap":
    "Everyone on a shared work order gets full credit, so credits can add up to more than the work orders.",
  "web.report-combined.credit.running": {
    one: "{count} work order still has a timer running, so its credit can change.",
    other:
      "{count} work orders still have a timer running, so their credit can change.",
  },
  "web.report-combined.records.show": "Records behind these figures",
  "web.report-combined.records.of": "Show records for",
  "web.report-combined.records.all": "Everything",
  "web.report-combined.records.credited": "Credited to {person}",
  "web.report-combined.records.assets": "Assets",
  "web.report-combined.records.workOrders": "Work orders",
  "web.report-combined.records.showMore": "{list}: show {count} more",
  "web.report-combined.records.notListed": {
    one: "{count} more can’t be listed here. The figures include it. Shorter dates or more filters on this card shorten the list.",
    other:
      "{count} more can’t be listed here. The figures include them. Shorter dates or more filters on this card shorten the list.",
  },
  "web.report-combined.independent":
    "Each card reads live records with its own dates and filters. The report’s period and filters don’t change these cards.",
  "web.report-combined.noFilters": "No filters",
  "web.report-combined.readAt": "Records read {time}",
  "web.report-combined.leftOut.delivery": {
    one: "{count} card under Combined records isn’t included here. It reads live records, so it shows only in the open report.",
    other:
      "{count} cards under Combined records aren’t included here. They read live records, so they show only in the open report.",
  },
  "web.report-combined.leftOut.snapshot": {
    one: "A snapshot won’t include {count} card under Combined records. It reads live records, so it shows only in the open report.",
    other:
      "A snapshot won’t include {count} cards under Combined records. They read live records, so they show only in the open report.",
  },
  "web.report-combined.leftOut.template": {
    one: "The template will leave out {count} card under Combined records, because it uses this site’s own fields.",
    other:
      "The template will leave out {count} cards under Combined records, because they use this site’s own fields.",
  },
  "web.pm-compliance.title": "PM compliance",
  "web.pm-compliance.filter.title": "Filter PM compliance",
  "web.pm-compliance.filter.allCrews": "All crews",
  "web.pm-compliance.filter.allAssets": "All assets",
  "web.pm-compliance.filter.allLocations": "All locations",
  "web.pm-compliance.filter.allPms": "All PMs",
  "web.pm-compliance.filter.gone": "Not in these dates",
  "web.pm-compliance.filter.clear": "Clear filters",
  "web.pm-compliance.filter.failed":
    "Nothing was changed. The filters and dates stay as they were.",
  "web.pm-compliance.filter.recovery":
    "PM work needing attention still covers the whole site.",
  "web.pm-compliance.showFirst": "Show first",
  "web.pm-compliance.part.name": "Part of the site",
  "web.pm-compliance.part.inline": "part of the site",
  "web.pm-compliance.part.target": "Targets apply to the whole site",
  "web.pm-compliance.part.total": "Total for these filters",
  "web.pm-compliance.part.range": "{range}, part of the site",
  "web.pm-compliance.part.spoken":
    "PM compliance for part of the site is {rate}%. Targets apply to the whole site.",
  "web.pm-compliance.part.eyebrowDays":
    "PM compliance · part of the site · last {count} days",
  "web.pm-compliance.part.eyebrowDates":
    "PM compliance · part of the site · {dates}",
  "web.pm-compliance.headFacts": "{site} · {group} · {dates}",
  "web.pm-compliance.dates": "{from} to {to}",
  "web.pm-compliance.lastDays": "Last {count} days",
  "web.pm-compliance.chooseDates": "Choose dates",
  "web.pm-compliance.rangeLabel": "Range: {range}",
  "web.pm-compliance.eyebrowDays":
    "PM compliance · whole site · last {count} days",
  "web.pm-compliance.eyebrowDates": "PM compliance · whole site · {dates}",
  "web.pm-compliance.wholeSite": "Whole site",
  "web.pm-compliance.wholeSiteInline": "whole site",
  "web.pm-compliance.noCrew": "No crew",
  "web.pm-compliance.targetAtLeast": "target at least {target}%",
  "web.pm-compliance.belowTarget": "Below target",
  "web.pm-compliance.onTarget": "On target",
  "web.pm-compliance.noTargetSet": "No target set",
  "web.pm-compliance.rate": "{rate}%",
  "web.pm-compliance.doneOnTimeOne":
    "{onTime} of {due} due cycle was done on time.",
  "web.pm-compliance.doneOnTimeMany":
    "{onTime} of {due} due cycles were done on time.",
  "web.pm-compliance.moreOne":
    "1 more on-time cycle would have met the target.",
  "web.pm-compliance.moreMany":
    "{count} more on-time cycles would have met the target.",
  "web.pm-compliance.spokenWithState":
    "PM compliance for the whole site is {rate}%, target at least {target}%: {state}.",
  "web.pm-compliance.spokenNoTarget":
    "PM compliance for the whole site is {rate}%. No target set.",
  "web.pm-compliance.howCounted": "How this is counted",
  "web.pm-compliance.nothingDueTitle": "No PM cycles fell due",
  "web.pm-compliance.nothingDueBody":
    "No PM cycle reached its due point in this range, so there is no share to show.",
  "web.pm-compliance.leftPausedOne":
    "1 cycle was left out because its PM was paused.",
  "web.pm-compliance.leftPausedMany":
    "{count} cycles were left out because their PMs were paused.",
  "web.pm-compliance.leftOffOne":
    "1 cycle was left out because its PM was switched off.",
  "web.pm-compliance.leftOffMany":
    "{count} cycles were left out because their PMs were switched off.",
  "web.pm-compliance.leftBoth":
    "{count} cycles were left out because their PMs were paused or switched off.",
  "web.pm-compliance.changeRange": "Change range",
  "web.pm-compliance.cyclesOne": "1 cycle",
  "web.pm-compliance.cyclesMany": "{count} cycles",
  "web.pm-compliance.inRange": "Cycles in range",
  "web.pm-compliance.inRangeNote": "{cycles} · each row opens its cycles",
  "web.pm-compliance.counted": "Counted",
  "web.pm-compliance.countedNoteOne": "1 due cycle",
  "web.pm-compliance.countedNoteMany": "{count} due cycles",
  "web.pm-compliance.leftOut": "Left out",
  "web.pm-compliance.leftOutNote": "{cycles}, not in the {due}",
  "web.pm-compliance.note.on_time": "Done inside the tolerance window",
  "web.pm-compliance.note.early": "Done before the window opened",
  "web.pm-compliance.note.late":
    "Done after the window closed, or still open after it",
  "web.pm-compliance.note.overdue":
    "Fell due while the previous work order was still open",
  "web.pm-compliance.note.skipped": "Skipped with a reason",
  "web.pm-compliance.note.paused":
    "The PM was paused because its asset was not in service",
  "web.pm-compliance.note.switched_off": "The PM was switched off",
  "web.pm-compliance.note.switched_off_right":
    "The PM was switched off; listed on the right",
  "web.pm-compliance.note.switched_off_below":
    "The PM was switched off; listed below",
  "web.pm-compliance.shareWide": "{share}% of due cycles",
  "web.pm-compliance.shareShort": "{share}%",
  "web.pm-compliance.named.dueOne": "{count} due cycle, {group}",
  "web.pm-compliance.named.dueMany": "{count} due cycles, {group}",
  "web.pm-compliance.named.on_timeOne": "{count} on-time cycle, {group}",
  "web.pm-compliance.named.on_timeMany": "{count} on-time cycles, {group}",
  "web.pm-compliance.named.earlyOne": "{count} early cycle, {group}",
  "web.pm-compliance.named.earlyMany": "{count} early cycles, {group}",
  "web.pm-compliance.named.lateOne": "{count} late cycle, {group}",
  "web.pm-compliance.named.lateMany": "{count} late cycles, {group}",
  "web.pm-compliance.named.overdueOne": "{count} overdue cycle, {group}",
  "web.pm-compliance.named.overdueMany": "{count} overdue cycles, {group}",
  "web.pm-compliance.named.skippedOne": "{count} skipped cycle, {group}",
  "web.pm-compliance.named.skippedMany": "{count} skipped cycles, {group}",
  "web.pm-compliance.named.pausedOne": "{count} paused cycle, {group}",
  "web.pm-compliance.named.pausedMany": "{count} paused cycles, {group}",
  "web.pm-compliance.named.switched_offOne":
    "{count} switched-off cycle, {group}",
  "web.pm-compliance.named.switched_offMany":
    "{count} switched-off cycles, {group}",
  "web.pm-compliance.named.rate": "PM compliance {rate}%, {group}",
  "web.pm-compliance.off.title": "PMs switched off in range",
  "web.pm-compliance.off.titleNarrow": "PMs switched off",
  "web.pm-compliance.off.note": "{pms} · {cycles}",
  "web.pm-compliance.off.pmsOne": "1 PM",
  "web.pm-compliance.off.pmsMany": "{count} PMs",
  "web.pm-compliance.off.imported": "Switched off by an import",
  "web.pm-compliance.personRole": "{name}, {role}",
  "web.pm-compliance.at": "{date}, {time}",
  "web.pm-compliance.quote": "“{text}”",
  "web.pm-compliance.byCrew": "By crew",
  "web.pm-compliance.crewNote":
    "The PM’s default crew when the cycle fell due · every number opens its cycles",
  "web.pm-compliance.crewNoteNarrow":
    "The PM’s default crew at the due point. Targets apply to the whole site.",
  "web.pm-compliance.col.crew": "Crew",
  "web.pm-compliance.col.asset": "Asset",
  "web.pm-compliance.col.due": "Due",
  "web.pm-compliance.siteTotal": "Site total",
  "web.pm-compliance.crewFoot":
    "Crew rows show no target or state. Targets apply to the whole site.",
  "web.pm-compliance.siteTotalTarget": "Site total: target at least {target}%",
  "web.pm-compliance.byAsset": "By asset",
  "web.pm-compliance.findAsset": "Find asset or code",
  "web.pm-compliance.noAssets": "No assets match “{query}”",
  "web.pm-compliance.matches": "{shown} of {total} assets",
  "web.pm-compliance.assetNote":
    "Lowest PM compliance first · route checkpoints count against the asset they check",
  "web.pm-compliance.assetNoteNarrow":
    "Lowest first · {shown} of {total} assets",
  "web.pm-compliance.noneDue": "No PM cycles fell due",
  "web.pm-compliance.assetFootSome":
    "Showing {shown} of {total} assets with PM cycles in range. Asset rows show no target or state. Targets apply to the whole site.",
  "web.pm-compliance.assetFootAllOne":
    "1 asset with PM cycles in range. Asset rows show no target or state. Targets apply to the whole site.",
  "web.pm-compliance.assetFootAllMany":
    "{total} assets with PM cycles in range. Asset rows show no target or state. Targets apply to the whole site.",
  "web.pm-compliance.showAll": "Show all {total} assets",
  "web.pm-compliance.noLocation": "No location",
  "web.pm-compliance.col.location": "Location",
  "web.pm-compliance.byLocation": "By location",
  "web.pm-compliance.findLocation": "Find location or code",
  "web.pm-compliance.noLocations": "No locations match “{query}”",
  "web.pm-compliance.locationMatches": "{shown} of {total} locations",
  "web.pm-compliance.locationNote":
    "Lowest PM compliance first · counted by where each asset is now",
  "web.pm-compliance.locationNoteNarrow":
    "Lowest first · {shown} of {total} locations, by where each asset is now. Targets apply to the whole site.",
  "web.pm-compliance.locationFootSome":
    "Showing {shown} of {total} locations with PM cycles in range. Location rows show no target or state. Targets apply to the whole site.",
  "web.pm-compliance.locationFootAllOne":
    "1 location with PM cycles in range. Location rows show no target or state. Targets apply to the whole site.",
  "web.pm-compliance.locationFootAllMany":
    "{total} locations with PM cycles in range. Location rows show no target or state. Targets apply to the whole site.",
  "web.pm-compliance.showAllLocations": "Show all {total} locations",
  "web.pm-compliance.col.pm": "PM",
  "web.pm-compliance.byPm": "By PM",
  "web.pm-compliance.findPm": "Find PM or ID",
  "web.pm-compliance.noPms": "No PMs match “{query}”",
  "web.pm-compliance.pmMatches": "{shown} of {total} PMs",
  "web.pm-compliance.pmNote":
    "Lowest PM compliance first · a route counts each checkpoint",
  "web.pm-compliance.pmNoteNarrow":
    "Lowest first · {shown} of {total} PMs. A route counts each checkpoint. Targets apply to the whole site.",
  "web.pm-compliance.pmFootSome":
    "Showing {shown} of {total} PMs with cycles in range. PM rows show no target or state. Targets apply to the whole site.",
  "web.pm-compliance.pmFootAllOne":
    "1 PM with cycles in range. PM rows show no target or state. Targets apply to the whole site.",
  "web.pm-compliance.pmFootAllMany":
    "{total} PMs with cycles in range. PM rows show no target or state. Targets apply to the whole site.",
  "web.pm-compliance.showAllPms": "Show all {total} PMs",
  "web.pm-compliance.rowOnTime": "{onTime} of {due} on time",
  "web.pm-compliance.rowLeftOut": "{count} left out",
  "web.pm-compliance.sheet.due": "Due cycles",
  "web.pm-compliance.sheet.on_time": "On time cycles",
  "web.pm-compliance.sheet.early": "Early cycles",
  "web.pm-compliance.sheet.late": "Late cycles",
  "web.pm-compliance.sheet.overdue": "Overdue cycles",
  "web.pm-compliance.sheet.skipped": "Skipped cycles",
  "web.pm-compliance.sheet.paused": "Paused cycles",
  "web.pm-compliance.sheet.switched_off": "Switched-off cycles",
  "web.pm-compliance.sheet.sub": "{cycles} · {group} · {dates}",
  "web.pm-compliance.sheet.lateNote":
    "Late means done after the tolerance window closed, or still open after it. Late cycles do not count as on time.",
  "web.pm-compliance.sheet.openOrder": "Open work order {code}",
  "web.pm-compliance.sheet.close": "Close",
  "web.pm-compliance.sheet.listFoot": "Each row opens its cycles.",
  "web.pm-compliance.sheet.back": "Back to {group}",
  "web.pm-compliance.sheet.loading": "Loading cycles",
  "web.pm-compliance.sheet.failed": "Couldn’t load these cycles",
  "web.pm-compliance.sheet.failedBody":
    "Nothing was changed. Try again, or close this and open the number again.",
  "web.pm-compliance.sheet.offlineBody": "Connect to Hum to load these cycles.",
  "web.pm-compliance.sheet.none": "No cycles to show for this number.",
  "web.pm-compliance.dueOn": "due {date}",
  "web.pm-compliance.dueAt": "due at reading {reading}",
  "web.pm-compliance.status.lateDone": "Late · done {date}",
  "web.pm-compliance.status.lateDoneAfterOne":
    "Late · done {date}, 1 day after the window closed",
  "web.pm-compliance.status.lateDoneAfterMany":
    "Late · done {date}, {count} days after the window closed",
  "web.pm-compliance.status.lateOpen": "Late · still open",
  "web.pm-compliance.status.lateOpenClosed":
    "Late · still open, window closed {date}",
  "web.pm-compliance.status.done": "{outcome} · done {date}",
  "web.pm-compliance.status.floats":
    "This PM floats from the last completion, so it shows as late, not overdue.",
  "web.pm-compliance.status.route":
    "Route checkpoint on {asset}. Counted against that asset, not against the route.",
  "web.pm-compliance.loading": "Loading PM compliance",
  "web.pm-compliance.loadFailed": "Couldn’t load PM compliance",
  "web.pm-compliance.errorBody":
    "Nothing was changed. The range stays at {range}.",
  "web.pm-compliance.offline": "No connection · loaded {at}",
  "web.pm-compliance.offlineNothing": "Connect to Hum to load PM compliance.",
  "web.pm-compliance.announce": "{range}: PM compliance {rate}%.",
  "web.pm-compliance.announceNothing": "{range}: no PM cycles fell due.",
  "web.pm-compliance.accessTitle": "You can’t see PM compliance at this site",
  "web.pm-compliance.accessBody":
    "Ask an Admin for a role that reads site records.",
  "web.pm-compliance.choose.first": "First day",
  "web.pm-compliance.choose.last": "Last day",
  "web.pm-compliance.choose.apply": "Show these dates",
  "web.pm-compliance.choose.cancel": "Cancel",
  "web.pm-compliance.choose.missing": "Choose a first and a last day.",
  "web.pm-compliance.choose.afterToday": "Choose days no later than today.",
  "web.pm-compliance.choose.afterTo":
    "The first day can’t be after the last day.",
  "web.pm-compliance.backToReport": "PM compliance",
  "web.pm-recovery.title": "PM work needing attention",
  "web.pm-recovery.note": "Open work orders now, whatever the range above",
  "web.pm-recovery.late": "Late · window closed {date}",
  "web.pm-recovery.atRisk": "At risk · window closes {date}",
  "web.pm-recovery.upcoming": "Upcoming · window opens {date}",
  "web.pm-recovery.lateAt": "Late · window closed at {reading}",
  "web.pm-recovery.atRiskAt": "At risk · window closes at {reading}",
  "web.pm-recovery.upcomingAt": "Upcoming · window opens at {reading}",
  "web.pm-recovery.readingNeeded":
    "Reading needed · window is {from} to {through}",
  "web.pm-recovery.dueAt": "due at {reading}",
  "web.pm-recovery.lastConfirmed": "last confirmed {reading}",
  "web.pm-recovery.missingReading":
    "This meter has no confirmed reading, so Hum can’t tell if the work is late.",
  "web.pm-recovery.missingReadingDated":
    "The meter has no confirmed reading. This goes by the date alone.",
  "web.pm-recovery.none": "No PM work orders are open.",
  "web.pm-recovery.loading": "Loading PM work",
  "web.pm-recovery.failed": "Couldn’t load PM work needing attention",
  "web.pm-recovery.failedBody": "Nothing was changed.",
  "web.pm-recovery.offlineBody": "Connect to Hum to load this list.",
  "web.pm-recovery-plan.title": "Suggested plan",
  "web.pm-recovery-plan.note":
    "Open PM work by priority. Nothing changes until a Planner confirms.",
  "web.pm-recovery-plan.week": "Week to plan",
  "web.pm-recovery-plan.thisWeek": "This week",
  "web.pm-recovery-plan.nextWeek": "Next week",
  "web.pm-recovery-plan.none": "No PM work is waiting to be scheduled.",
  "web.pm-recovery-plan.noneFit": "No work fits this week on time.",
  "web.pm-recovery-plan.plannerOnly": "Only a Planner can apply this plan.",
  "web.pm-recovery-plan.review": "Review in Planner",
  "web.pm-recovery-plan.openPlanner": "Open Planner",
  "web.pm-recovery-plan.openPlannerFor": "Open Planner for {code}",
  "web.pm-recovery-plan.loading": "Loading the suggested plan",
  "web.pm-recovery-plan.failed": "Couldn’t load the suggested plan",
  "web.pm-recovery-plan.offlineBody": "Connect to Hum to load this plan.",
  "web.pm-recovery-plan.taken":
    "The plan no longer fits, so nothing was scheduled. Place the work here.",
  "web.pm-recovery-plan.locked":
    "The week was locked, so nothing was scheduled. Place the work here with a reason.",
  "web.routes.closeOutProgressUnavailable": "Checkpoint progress unavailable",
  "web.routes.closeOutLeftOut": "{count} left out",
  "web.routes.closeOutSkipped": "{count} skipped",
  "web.routes.closeOutHandled": "All checkpoints handled · {done} done",
  "web.routes.previewInvalid": "Check the schedule fields to see the dates.",
  "web.routes.previewDailyLead": "Use 0 days before due to see the dates.",
  "web.routes.leadDayUnit": "day before due",
  "web.routes.intervalDayUnit": "day",
  "web.routes.assetPmCount": {
    one: "{count} asset PM",
    other: "{count} asset PMs",
  },
  "web.routes.routeCount": { one: "{count} route", other: "{count} routes" },
  "web.routes.listMeta": "{site} · {pms} · {routes}",
  "web.routes.newRoute": "New route",
  "web.routes.search": "Search PMs and routes",
  "web.routes.noMatchesBody":
    "Search by PM name, PM ID, asset name, asset code or route location.",
  "web.routes.kind": "Kind of PM",
  "web.routes.kindAll": "All",
  "web.routes.kindAsset": "Asset PMs",
  "web.routes.kindRoute": "Routes",
  "web.routes.showFilter": "Schedule filter",
  "web.routes.colSchedule": "Schedule",
  "web.routes.group": "Routes",
  "web.routes.alsoOn": {
    one: "Also on {count} route",
    other: "Also on {count} routes",
  },
  "web.routes.listLoadFailed": "Couldn’t load routes",
  "web.routes.offlineNoneTitle": "Routes aren’t saved on this device",
  "web.routes.checkpointCount": {
    one: "{count} checkpoint",
    other: "{count} checkpoints",
  },
  "web.routes.placeLine": "{location} · {checkpoints}",
  "web.routes.noNextDue": "No next due",
  "web.routes.nextDueNarrow": "Next due {date}",
  "web.routes.orderOpen": "{code} open",
  "web.routes.orderOpenDue": "{code} open · due {date}",
  "web.routes.orderDue": "Due {date}",
  "web.routes.noOutcome": "No outcome yet",
  "web.routes.emptyTitle": "No routes yet",
  "web.routes.emptyBody":
    "A route checks many assets in one location on one work order.",
  "web.routes.crumb": "Route",
  "web.routes.line": "Route · {location} · {checkpoints} · {interval}",
  "web.routes.editRoute": "Edit route",
  "web.routes.inDays": { one: "In {count} day", other: "In {count} days" },
  "web.routes.today": "Today",
  "web.routes.daysAgo": { one: "{count} day ago", other: "{count} days ago" },
  "web.routes.everyWeekday": "every {weekday}",
  "web.routes.resumes": "Resumes when an asset is back in service",
  "web.routes.nextDue": "Next due",
  "web.routes.openOrder": "Open work order",
  "web.routes.noOrder": "None",
  "web.routes.wasCancelled": "{code} was cancelled",
  "web.routes.doneOf": "{done} of {total} checkpoints done",
  "web.routes.lastOutcome": "Last outcome",
  "web.routes.orderCheckpoint": "Checkpoint {number}",
  "web.routes.walkAll": "Show all {count} checkpoints",
  "web.routes.walkLess": "Show fewer checkpoints",
  "web.routes.walkStep": "Go to step for {asset}",
  "web.routes.walkDone": "Done",
  "web.routes.walkSkipped": "Skipped",
  "web.routes.walkPending": "To do",
  "web.routes.walkLeftOut": "Left out",
  "web.routes.checkpoints": "Checkpoints",
  "web.routes.walkNote": "Walked in this order · one work order per cycle",
  "web.routes.steps": { one: "{count} step", other: "{count} steps" },
  "web.routes.readings": { one: "{count} reading", other: "{count} readings" },
  "web.routes.noWork": "No steps or readings",
  "web.routes.readingsNamed": "{readings}, {meters}",
  "web.routes.assetIs": "asset is {state}",
  "web.routes.leftOut": "Left out · asset paused",
  "web.routes.retired": "{asset} was retired and dropped from this route",
  "web.routes.unnamedAsset": "An asset",
  "web.routes.showAllCheckpoints": "Show all {count} checkpoints",
  "web.routes.history": "Cycle history",
  "web.routes.historyNote": "Scored for each checkpoint",
  "web.routes.noHistory": "No cycles yet",
  "web.routes.noHistoryBody": "The first finished cycle will appear here.",
  "web.routes.showAllCycles": "Show all {count} cycles",
  "web.routes.noWorkOrder": "No work order",
  "web.routes.schedule": "Schedule",
  "web.routes.repeats": "Repeats",
  "web.routes.byTime": "{interval}, by time",
  "web.routes.opens": "Work order opens",
  "web.routes.opensBefore": {
    one: "{count} day before it is due",
    other: "{count} days before it is due",
  },
  "web.routes.opensDueDay": "On the day it is due",
  "web.routes.location": "Location",
  "web.routes.versionLabel": "Version",
  "web.routes.versionChanged": "{number} · changed {date} by {name}",
  "web.routes.versionDated": "{number} · changed {date}",
  "web.routes.loadFailed": "Couldn’t load route",
  "web.routes.builderLine":
    "One work order each cycle, with a checkpoint for each asset in this order.",
  "web.routes.saveRoute": "Save route",
  "web.routes.saving": "Saving route",
  "web.routes.name": "Name",
  "web.routes.chooseLocation": "Choose a location",
  "web.routes.repeatsEvery": "Repeats every",
  "web.routes.days": "days",
  "web.routes.createOrder": "Create work order",
  "web.routes.daysBeforeDue": "days before due",
  "web.routes.preview": "Schedule preview",
  "web.routes.previewAfter": "then one interval after each completion",
  "web.routes.opensWeekday": "work orders open on the {weekday} before",
  "web.routes.opensDays": {
    one: "work orders open {count} day before",
    other: "work orders open {count} days before",
  },
  "web.routes.opensOnDueDay": "work orders open on the due day",
  "web.routes.more": "More schedule and work order fields",
  "web.routes.walkOrder": "Walked in this order",
  "web.routes.addAsset": "Add asset",
  "web.routes.from": "From {location}",
  "web.routes.locationFirst": "Choose a location first.",
  "web.routes.moveUp": "Move {asset} up",
  "web.routes.moveDown": "Move {asset} down",
  "web.routes.moved": "{asset}, checkpoint {number} of {total}",
  "web.routes.checkpointOf": "Checkpoint {number} of {total}",
  "web.routes.moreCheckpoints": {
    one: "{count} more checkpoint",
    other: "{count} more checkpoints",
  },
  "web.routes.removeFromRoute": "Remove from route",
  "web.routes.removeTitle": "Remove from route?",
  "web.routes.removeIntro":
    "{asset} and its {work} leave this route. Past work orders keep them.",
  "web.routes.stepsAndReadings": "{steps} and {readings}",
  "web.routes.keepCheckpoint": "Keep checkpoint",
  "web.routes.moveTitle": "Change location?",
  "web.routes.moveIntro": {
    one: "The {count} checkpoint is for an asset in {location}. Changing the location removes it from this route.",
    other:
      "The {count} checkpoints are for assets in {location}. Changing the location removes them from this route.",
  },
  "web.routes.keepLocation": "Keep location",
  "web.routes.changeLocation": "Change location",
  "web.routes.addTitle": "Add assets to the route",
  "web.routes.addIntro":
    "A route walks assets in one location. Showing assets in {location}.",
  "web.routes.addSearch": "Search assets in {location}",
  "web.routes.addNone": "No assets in {location}",
  "web.routes.addNoMatch": "No assets match “{query}”",
  "web.routes.addNote":
    "An asset that is Out of service or In storage can be added. Its checkpoint is left out of work orders while the asset is paused.",
  "web.routes.onThisRoute": "On this route",
  "web.routes.addAssets": "Add assets",
  "web.routes.addCount": {
    one: "Add {count} asset",
    other: "Add {count} assets",
  },
  "web.routes.assetsLoading": "Loading assets",
  "web.routes.assetsFailed": "Couldn’t load assets",
  "web.routes.locationsFailed": "Couldn’t load locations",
  "web.routes.checklist": "Checklist",
  "web.routes.noSteps": "No steps at this checkpoint yet.",
  "web.routes.meterReadings": "Meter readings",
  "web.routes.addReading": "Add meter reading",
  "web.routes.metersOn": "Meters on {asset}",
  "web.routes.noReadings": "No meter readings at this checkpoint yet.",
  "web.routes.lastConfirmed": "Last confirmed {reading} on {date}",
  "web.routes.required": "Required",
  "web.routes.optional": "Optional",
  "web.routes.readingNeeded": "Is {meter} required?",
  "web.routes.removeReading": "Remove {meter}",
  "web.routes.pickMeter": "Meter to read",
  "web.routes.addThisReading": "Add reading",
  "web.routes.metersLoading": "Loading meters",
  "web.routes.metersFailed": "Couldn’t load this asset’s meters",
  "web.routes.metersOffline": "Connect to load this asset’s meters.",
  "web.routes.meterUnknown": "Meter",
  "web.routes.meterGone": "No longer a meter on this asset",
  "web.routes.fixTitle": {
    one: "Fix {count} field to save this route",
    other: "Fix {count} fields to save this route",
  },
  "web.routes.problem.name": "Enter a name.",
  "web.routes.problem.nameLong": "Use a shorter name.",
  "web.routes.problem.location": "Choose a location.",
  "web.routes.problem.lead": "Lead time must be shorter than the interval",
  "web.routes.problem.noStops": "Add at least one asset",
  "web.routes.problem.checkpoints": "Check the checkpoints.",
  "web.routes.problem.tooManyStops": "Use {max} checkpoints or fewer.",
  "web.routes.problem.tooManySteps":
    "Use {max} steps or fewer across the whole route.",
  "web.routes.problem.assetRetired":
    "{asset} is Retired. Remove it from the route.",
  "web.routes.problem.assetOutside":
    "{asset} isn’t in this location any more. Remove it from the route.",
  "web.routes.problem.meterGone":
    "A meter to read at {asset} is no longer on it. Remove that reading.",
  "web.routes.problem.step": "{asset}, step {number}: {problem}",
  "web.routes.offlineTitle": "No connection",
  "web.routes.offlineSave": "Connect to save this route",
  "web.routes.leaveIntro":
    "Your changes to this route aren’t saved. Leaving discards them.",
  "web.routes.changedTitle": "This route changed",
  "web.routes.changedBody":
    "Someone else saved it first. Open the current route before saving your edits.",
  "web.routes.openCurrent": "Open current route",
  "web.routes.currentShown":
    "The current route, version {number}, is shown below your edits. Saving applies your edits to it.",
  "web.routes.currentRoute": "Current route",
  "web.routes.ended":
    "Every asset on this route is Retired, so it can’t be edited.",
  "web.routes.saveFailed": "Route didn’t save",
  "web.routes.saved": "Route saved",
  "web.routes.checkpointsUndecided":
    "Every checkpoint needs a done, or a skip with a reason, before this work order is complete. People record them on the phone. Nothing was changed.",
  "web.routes.late.done":
    "{name} · done {made}, synced {received} · {code} is {status}",
  "web.routes.late.skipped":
    "{name} · skipped {made}, synced {received} · {code} is {status}",
  "web.routes.late.reopens":
    "Accepting reopens the Closed work order as “late offline entry”.",
  "web.routes.late.attaches":
    "{name}’s entry is kept on the work order as a note. Its status does not change.",
  "web.week-pm.meta": {
    one: "{count} PM work order due this week",
    other: "{count} PM work orders due this week",
  },
  "web.week-pm.metaNoForecast": "{due} · {count} with no forecast",
  "web.week-pm.emptyTitle": "Nothing planned for week {week}",
  "web.week-pm.emptyNoneDue":
    "No PMs are due this week. Place work from the backlog, one shift at a time.",
  "web.week-pm.emptyDue": {
    one: "{count} PM is due this week. Place it from the backlog, one shift at a time.",
    other:
      "{count} PMs are due this week. Place them from the backlog, one shift at a time.",
  },
  "web.week-pm.emptyWaiting":
    "Place work from the backlog, one shift at a time.",
  "web.week-pm.toPlace": {
    one: "{count} PM to place",
    other: "{count} PMs to place",
  },
  "web.week-pm.toPlaceNoForecast": "{toPlace} · {count} with no forecast",
  "web.week-pm.more": "and {count} more",
  "web.week-pm.chooseShiftBoth": "Choose shift for both",
  "web.week-pm.chooseShiftAll": "Choose shift for all {count}",
  "web.week-pm.moveBoth": "Move both",
  "web.week-pm.moveAll": "Move all {count}",
  "web.week-pm.backBoth": "Move both back to Planned",
  "web.week-pm.backAll": "Move all {count} back to Planned",
  "web.week-pm.openBoth": "Open both work orders",
  "web.week-pm.openAll": "Open all {count} work orders",
  "web.week-pm.backToBacklog": "Back to backlog",
  "web.week-pm.openPm": "Open PM",
  "web.week-pm.lead": "Lead {name}",
  "web.week-pm.placed": "{shared}. Placed on {day}.",
  "web.week-pm.placedBoth": "{shared}. Placed on {day}, both are on time.",
  "web.week-pm.placedAll":
    "{shared}. Placed on {day}, all {count} are on time.",
  "web.week-pm.counted": "Each estimate is counted once: {parts}.",
  "web.week-pm.plus": "{sum} + {next}",
  "web.week-pm.workOrders": "Work orders · {count}",
  "web.week-pm.separate":
    "These stay separate work orders. Each keeps its own status, history and PM cycle.",
  "web.week-pm.backBody":
    "This takes {codes} off {day} · {shift}. The reason stays in each work order’s Activity.",
  "web.week-pm.codesTwo": "{first} and {last}",
  "web.week-pm.codesList": "{list}, {next}",
  "web.week-pm.movedBack": "Moved {codes} back to Planned.",
  "web.week-pm.moved": "{codes} moved.",
  "web.week-pm.notMoved": "{codes} did not move.",
  "web.week-pm.hoursSpoken": { one: "{count} hour", other: "{count} hours" },
  "web.week-pm.loadFailedTitle": "Couldn’t load the week",
  "web.week-pm.loadFailedBody":
    "Nothing was changed. PM due dates and windows will show once the week loads.",
  "web.week-pm.loadOfflineBody": "Connect to Hum to load the week.",
  "web.week-pm.asLoaded": "Week as loaded {day}, {time}",
  "web.week-pm.offline": "Offline",
  "web.week-pm.insideWindow": {
    one: "{count} PM inside its window",
    other: "{count} PMs inside their window",
  },
  "web.week-pm.placedTogether": {
    one: "{asset} · {count} PM placed together",
    other: "{asset} · {count} PMs placed together",
  },
  "web.parts-copy.partsCopy.pageTitle": "Parts",
  "web.parts-copy.partsCopy.searchLabel": "Search parts",
  "web.parts-copy.partsCopy.searchPlaceholder": "Search by part name or code",
  "web.parts-copy.partsCopy.clearSearch": "Clear",
  "web.parts-copy.partsCopy.addPart": "Add part",
  "web.parts-copy.partsCopy.addBin": "Add bin",
  "web.parts-copy.partsCopy.qrLabel": "QR label",
  "web.parts-copy.partsCopy.backToList": "Back to parts",
  "web.parts-copy.partsCopy.scopeLocal": "Local",
  "web.parts-copy.partsCopy.scopeShared": "Shared",
  "web.parts-copy.partsCopy.availableShort": "{countText} {unit} available",
  "web.parts-copy.partsCopy.onHandShort": "{countText} on hand",
  "web.parts-copy.partsCopy.siteTotalsHeading": "{siteName} totals",
  "web.parts-copy.partsCopy.metricOnHand": "On hand",
  "web.parts-copy.partsCopy.metricReserved": "Reserved",
  "web.parts-copy.partsCopy.metricAvailable": "Available",
  "web.parts-copy.partsCopy.metricOnOrder": "On order",
  "web.parts-copy.partsCopy.counts": "Counts",
  "web.parts-copy.partsCopy.backFromCounts": "Back to Parts",
  "web.parts-copy.binCount.action": "Count bin",
  "web.parts-copy.binCount.quantity": "Counted quantity",
  "web.parts-copy.binCount.reason": "Reason",
  "web.parts-copy.binCount.save": "Record count",
  "web.parts-copy.binCount.awaiting": "Awaiting approval",
  "web.parts-copy.binCount.recorded": "Count recorded",
  "web.parts-copy.binCount.failed": "Could not confirm the count. Try again.",
  "web.parts-copy.binCount.recount":
    "Stock changed while you counted. Refresh the bin and recount.",
  "web.parts-copy.binCount.blocked": "This count could not be recorded.",
  "web.parts-copy.partsCopy.dueBins": "Bins due for counting",
  "web.parts-copy.partsCopy.noDueBins": "No bins due for counting",
  "web.parts-copy.partsCopy.binsHeading": "Storerooms and bins",
  "web.parts-copy.partsCopy.colStoreroom": "Storeroom",
  "web.parts-copy.partsCopy.colBin": "Bin",
  "web.parts-copy.partsCopy.emptyCatalogueTitle": "No parts yet",
  "web.parts-copy.partsCopy.emptyCatalogueBody":
    "Add a local or shared catalogue item to track where it is stored.",
  "web.parts-copy.partsCopy.noMatchesTitle": "No parts match that search",
  "web.parts-copy.partsCopy.noMatchesBody":
    "Check the spelling or clear the search to see all parts.",
  "web.parts-copy.partsCopy.noBinsTitle": "Not placed in any bin at this site",
  "web.parts-copy.partsCopy.noBinsBody":
    "Add a bin placement to show where this part sits in this site's storerooms.",
  "web.parts-copy.partsCopy.selectPromptTitle": "Select a part",
  "web.parts-copy.partsCopy.selectPromptBody":
    "Choose a part from the list to inspect its site totals, bins, and activity.",
  "web.parts-copy.partsCopy.recordLoading": "Loading part",
  "web.parts-copy.partsCopy.recordFailedTitle": "Could not load this part",
  "web.parts-copy.partsCopy.listRefusedTitle": "You can't open Parts here",
  "web.parts-copy.partsCopy.listRefusedBody":
    "Your access at this site doesn't include parts. A Manager or Admin can help.",
  "web.parts-copy.partsCopy.recordRefusedTitle":
    "You can't open this part here",
  "web.parts-copy.partsCopy.recordRefusedBody":
    "It may be kept at another site, or your access may have changed. A Manager or Admin can help.",
  "web.parts-copy.partsCopy.loadFailedTitle": "Could not load parts",
  "web.parts-copy.partsCopy.loadFailedBody":
    "Check your connection and try again.",
  "web.parts-copy.partsCopy.tryAgain": "Try again",
  "web.parts-copy.partsCopy.offlineBanner":
    "Connection lost. You can view loaded parts, but changes cannot be saved while offline.",
  "web.parts-copy.partsCopy.offlineSaveBlocked": "Reconnect to save changes.",
  "web.parts-copy.partsCopy.qrLabelUnavailable":
    "Could not open the QR label. Try again.",
  "web.parts-copy.partsCopy.retryLabel": "Retry QR label",
  "web.parts-copy.partsCopy.tabsDetails": "Details",
  "web.parts-copy.partsCopy.tabsActivity": "Activity",
  "web.parts-copy.partsCopy.partAdded": "Added {name}.",
  "web.parts-copy.partsCopy.binPlaced": "Placed in bin {binName}.",
  "web.parts-copy.partsCopy.addPartDialog.title": "Add part",
  "web.parts-copy.partsCopy.addPartDialog.nameLabel": "Part name",
  "web.parts-copy.partsCopy.addPartDialog.namePlaceholder":
    "e.g. 6205-2RS Bearing",
  "web.parts-copy.partsCopy.addPartDialog.stockUnitLabel": "Stock unit",
  "web.parts-copy.partsCopy.addPartDialog.stockUnitPlaceholder":
    "e.g. each, box, m",
  "web.parts-copy.partsCopy.addPartDialog.scopeLabel": "Catalogue scope",
  "web.parts-copy.partsCopy.addPartDialog.scopeLocalHelp":
    "Visible only at this site.",
  "web.parts-copy.partsCopy.addPartDialog.scopeSharedHelp":
    "Shared across the company; stock counts stay per site.",
  "web.parts-copy.partsCopy.addPartDialog.manufacturerLabel":
    "Manufacturer (optional)",
  "web.parts-copy.partsCopy.addPartDialog.mpnLabel":
    "Manufacturer part number (optional)",
  "web.parts-copy.partsCopy.addPartDialog.descriptionLabel":
    "Description (optional)",
  "web.parts-copy.partsCopy.addPartDialog.submit": "Add part",
  "web.parts-copy.partsCopy.addPartDialog.saving": "Adding…",
  "web.parts-copy.partsCopy.addPartDialog.cancel": "Cancel",
  "web.parts-copy.partsCopy.addPartDialog.nameRequired": "Enter a part name.",
  "web.parts-copy.partsCopy.addPartDialog.stockUnitRequired":
    "Enter a stock unit.",
  "web.parts-copy.partsCopy.addPartDialog.sharedDenied":
    "Only Managers and Admins can add shared catalogue parts.",
  "web.parts-copy.partsCopy.addPartDialog.duplicateName":
    "A part with that name already exists here.",
  "web.parts-copy.partsCopy.addPartDialog.saveFailed":
    "Could not save the part. Your entries were kept.",
  "web.parts-copy.partsCopy.addBinDialog.title": "Add bin",
  "web.parts-copy.partsCopy.addBinDialog.siteLabel": "Site",
  "web.parts-copy.partsCopy.addBinDialog.storeroomLabel": "Storeroom",
  "web.parts-copy.partsCopy.addBinDialog.newStoreroomOption": "+ New storeroom",
  "web.parts-copy.partsCopy.addBinDialog.newStoreroomNameLabel":
    "New storeroom name",
  "web.parts-copy.partsCopy.addBinDialog.newStoreroomPlaceholder":
    "e.g. Main storeroom",
  "web.parts-copy.partsCopy.addBinDialog.binLabel": "Bin",
  "web.parts-copy.partsCopy.addBinDialog.newBinOption": "+ New bin",
  "web.parts-copy.partsCopy.addBinDialog.newBinNameLabel": "New bin name",
  "web.parts-copy.partsCopy.addBinDialog.newBinPlaceholder": "e.g. A1",
  "web.parts-copy.partsCopy.addBinDialog.submit": "Add bin",
  "web.parts-copy.partsCopy.addBinDialog.saving": "Adding…",
  "web.parts-copy.partsCopy.addBinDialog.cancel": "Cancel",
  "web.parts-copy.partsCopy.addBinDialog.storeroomRequired":
    "Choose or enter a storeroom.",
  "web.parts-copy.partsCopy.addBinDialog.binRequired": "Choose or enter a bin.",
  "web.parts-copy.partsCopy.addBinDialog.alreadyPlaced":
    "This part is already in that bin.",
  "web.parts-copy.partsCopy.addBinDialog.duplicateName":
    "That storeroom or bin name already exists.",
  "web.parts-copy.partsCopy.addBinDialog.saveFailed":
    "Could not add the bin. Your entries were kept.",
  "web.parts-copy.partsCopy.fit.assetHeading": "Spare parts",
  "web.parts-copy.partsCopy.fit.typeHeading": "Spare parts list",
  "web.parts-copy.partsCopy.fit.empty": "No spare parts yet",
  "web.parts-copy.partsCopy.fit.addAction": "Add spare part",
  "web.parts-copy.partsCopy.fit.sourceAsset": "This asset",
  "web.parts-copy.partsCopy.fit.sourceType": "From {typeName}",
  "web.parts-copy.partsCopy.fit.availableLine":
    "{countText} available · {unit}",
  "web.parts-copy.partsCopy.fit.removeFromAsset": "Remove from this asset",
  "web.parts-copy.partsCopy.fit.removeFromType": "Remove from {typeName}",
  "web.parts-copy.partsCopy.fit.removing": "Removing…",
  "web.parts-copy.partsCopy.fit.openPartAria": "Open {name}, {code}",
  "web.parts-copy.partsCopy.fit.backToOrigin": "Back to {name}",
  "web.parts-copy.partsCopy.fit.loading": "Loading spare parts",
  "web.parts-copy.partsCopy.fit.loadFailed": "Couldn't load spare parts.",
  "web.parts-copy.partsCopy.fit.refreshFailed":
    "Couldn't refresh spare parts. Showing what was last loaded.",
  "web.parts-copy.partsCopy.fit.offlineCached":
    "Offline · Showing last loaded spare parts",
  "web.parts-copy.partsCopy.fit.offlineUnavailable":
    "Connection needed to load spare parts.",
  "web.parts-copy.partsCopy.fit.accessLost":
    "You no longer have access to spare parts here.",
  "web.parts-copy.partsCopy.fit.managedOnType": "Managed on {typeName}",
  "web.parts-copy.partsCopy.fit.addedToast":
    "Added {partName} to {targetName}.",
  "web.parts-copy.partsCopy.fit.removedToast":
    "Removed {partName} from {targetName}.",
  "web.parts-copy.partsCopy.fit.removeFailed":
    "Couldn't remove {partName}. Try again.",
  "web.parts-copy.partsCopy.fit.dialogAssetTitle": "Add spare part to {name}",
  "web.parts-copy.partsCopy.fit.dialogTypeTitle":
    "Add shared spare part to {name}",
  "web.parts-copy.partsCopy.fit.dialogTypeHint":
    "Only shared parts can be added to an asset type.",
  "web.parts-copy.partsCopy.fit.searchLabel": "Find a part",
  "web.parts-copy.partsCopy.fit.searchPlaceholder":
    "Find a part by name or code",
  "web.parts-copy.partsCopy.fit.noMatches": 'No parts match "{query}".',
  "web.parts-copy.partsCopy.fit.emptyCatalogue": "No parts at this site yet.",
  "web.parts-copy.partsCopy.fit.searchFailed": "Couldn't search parts.",
  "web.parts-copy.partsCopy.fit.choosePartRequired": "Choose a part to add.",
  "web.parts-copy.partsCopy.fit.chooseSharedPart": "Choose a shared part",
  "web.parts-copy.partsCopy.fit.alreadyLinkedBadge": "Already linked",
  "web.parts-copy.partsCopy.fit.alreadyLinkedError":
    "This part is already linked here.",
  "web.parts-copy.partsCopy.fit.assetRetiredError":
    "This asset is retired, so its spare parts can't be changed.",
  "web.parts-copy.partsCopy.fit.roleRefusedError":
    "You don't have permission to change spare parts here.",
  "web.parts-copy.partsCopy.fit.notFoundError":
    "That part or record is no longer available.",
  "web.parts-copy.partsCopy.fit.offlineEditBlocked":
    "No connection. Your selection and note stay here until you're back online.",
  "web.parts-copy.partsCopy.fit.saveFailed":
    "Couldn't add the spare part. Your selection and note were kept.",
  "web.parts-copy.partsCopy.fit.noteLabel": "Note (optional)",
  "web.parts-copy.partsCopy.fit.notePlaceholder":
    "Where it's used, quantity per machine, or fit details",
  "web.parts-copy.partsCopy.fit.submit": "Add spare part",
  "web.parts-copy.partsCopy.fit.saving": "Adding…",

  "web.home.title": "Home",
  "web.home.back": "Back to Home",
  "web.home.where": "{site}, {day}",
  "web.home.lost": "You no longer have access to this Home.",
  "web.home.nothing": "Your role has no work to show at this site.",
  "web.home.loading": "Loading {name}",
  "web.home.open": "Open",
  "web.home.percent": "{value}%",
  "web.home.showFewer": "Show fewer",
  "web.home.showAll": "Show all {count}",
  "web.home.tabs": "Home tabs",
  "web.home.warnings": "Site warnings",
  "web.home.shortcuts": "Shortcuts",
  "web.home.unread": "{count} unread",
  "web.home.unreadMore": "{count}+ unread",
  "web.home.fresh.updated": "Updated {at}",
  "web.home.fresh.stale": "Out of date. Last updated {at}",
  "web.home.fresh.failed": "Couldn’t refresh. Last updated {at}",
  "web.home.fresh.refresh": "Refresh {name}",
  "web.home.failed.offline":
    "No connection. This loads again when you’re back online.",
  "web.home.failed.expired":
    "This is too old to show. Hum needs to check your access again.",
  "web.home.failed.body": "This didn’t load. The rest of Home still works.",
  "web.home.age.days": { one: "{count} day", other: "{count} days" },
  "web.home.age.title": "Open work orders by age",
  "web.home.age.upTo": {
    one: "Up to {count} day",
    other: "Up to {count} days",
  },
  "web.home.age.between": "{from} to {to} days",
  "web.home.age.over": {
    one: "Over {count} day",
    other: "Over {count} days",
  },
  "web.home.age.longHigh": "High priority, open over 30 days",
  "web.home.backlog.title": "Backlog",
  "web.home.backlog.jobs": {
    one: "open work order",
    other: "open work orders",
  },
  "web.home.backlog.same": "open work orders, the same as {at}",
  "web.home.backlog.up": "open work orders, up from {before} at {at}",
  "web.home.backlog.down": "open work orders, down from {before} at {at}",
  "web.home.backlog.split": "Priority",
  "web.home.backlog.all": "All {count}",
  "web.home.backlog.high": "High {count}",
  "web.home.backlog.other": "Other {count}",
  "web.home.backlog.keyHigh": "Priority 1 and 2",
  "web.home.backlog.keyOther": "Priority 3 and 4",
  "web.home.backlog.agesUnread": "Ages show once work orders load.",
  "web.home.backlog.agesUnknown": {
    one: "{count} work order has no known age, so it isn’t in the bars.",
    other: "{count} work orders have no known age, so they aren’t in the bars.",
  },
  "web.home.backlog.ask": "Ask about this backlog",
  "web.home.backlog.report": "Open in Reports",
  "web.home.backlog.oldest": "Oldest work orders",
  "web.home.backlog.clear": "No open work orders.",
  "web.home.backlog.noneHere": "No work orders match.",
  "web.home.pm.title": "PM compliance",
  "web.home.pm.range": "Last 30 days",
  "web.home.pm.nothingDue": "No PMs were due.",
  "web.home.pm.onTimeOfDue": "{onTime} of {due}",
  "web.home.pm.below": "Below the site target of {target}%",
  "web.home.pm.onTarget": "Meets the site target of {target}%",
  "web.home.pm.leftOut": {
    one: "{count} PM is left out of this figure.",
    other: "{count} PMs are left out of this figure.",
  },
  "web.home.pm.report": "Open PM compliance",
  "web.home.reason.onHold": "On hold: {reason}",
  "web.home.reason.onHoldPlain": "On hold",
  "web.home.reason.notReady": "Not ready: {checks}",
  "web.home.reason.late": "Late, planned for {day}",
  "web.home.reason.latePlain": "Late",
  "web.home.reason.complete": "Waiting for review",
  "web.home.member.working": "{title}, {time}",
  "web.home.member.free": "Free",
  "web.home.member.unknown": "Status unavailable",
  "web.home.member.next": "{count} next",
  "web.home.member.blocked": "{count} blocked",
  "web.home.member.upcomingJobs": "Upcoming jobs",
  "web.home.member.blockedJobs": "Blocked jobs",
  "web.home.myWork.title": "My work",
  "web.home.myWork.idle": "You have no active job.",
  "web.home.myWork.next": "Up next",
  "web.home.myWork.stopped": "Started, timer stopped",
  "web.home.myWork.timerRunning": "Timer running",
  "web.home.review.title": "Needs your review",
  "web.home.review.none": "No jobs are waiting for review.",
  "web.home.review.open": "Review",
  "web.home.crew.title": "Crew",
  "web.home.attention.title": "Needs attention",
  "web.home.attention.none": "Nothing needs attention.",
  "web.home.blocked.title": "{crew}: blocked jobs",
  "web.home.blocked.none": "No blocked jobs.",
  "web.home.timer.start": "Start timer",
  "web.home.timer.stop": "Stop timer",
  "web.home.timer.category": "Time type",
  "web.home.timer.failed": "The timer didn’t change. Try again.",
  "web.home.job.open": "Open work order",
  "web.home.shift.title": "My shift",
  "web.home.shift.active": "In progress",
  "web.home.shift.toDo": "To do",
  "web.home.shift.onHold": "On hold",
  "web.home.shift.none": "You have no work assigned.",
  "web.home.guest.title": "Your assigned work",
  "web.home.guest.none": "No work is assigned to you.",
  "web.home.figure.pm_compliance": "PM compliance",
  "web.home.figure.time_to_repair": "Time to repair",
  "web.home.figure.time_between_stops": "Time between stops",
  "web.home.figure.backlog_count": "Backlog",
  "web.home.figure.backlog_hours": "Backlog hours",
  "web.home.figure.downtime": "Downtime",
  "web.home.figure.cost": "Cost",
  "web.home.figure.failed": "Didn’t load",
  "web.home.figure.none": "No reading",
  "web.home.figure.leftOut": {
    one: "{count} record left out",
    other: "{count} records left out",
  },
  "web.home.figure.withoutLabour": "Labour not included",
  "web.home.change.noData": "No reading to compare",
  "web.home.change.noneBefore": "No comparison before {day}",
  "web.home.change.missing": "No earlier period recorded",
  "web.home.change.same": "No change",
  "web.home.change.points": { one: "{count} point", other: "{count} points" },
  "web.home.change.up": "Up {amount}",
  "web.home.change.down": "Down {amount}",
  "web.home.target.none": "No target set",
  "web.home.target.atLeast": "Target at least {value}",
  "web.home.target.atMost": "Target at most {value}",
  "web.home.target.atMostDays": {
    one: "Target at most {value} for this day",
    other: "Target at most {value} for these {count} days",
  },
  "web.home.target.met": "On target. {target}",
  "web.home.target.missed": "Off target. {target}",
  "web.home.breakdown.title": "Behind this figure",
  "web.home.breakdown.close": "Close",
  "web.home.breakdown.loading": "Loading the breakdown",
  "web.home.breakdown.how": "How this is counted",
  "web.home.breakdown.group": "Group",
  "web.home.breakdown.noGroup": "Not set",
  "web.home.breakdown.noJobs": "No jobs to show.",
  "web.home.site.title": "Site performance",
  "web.home.site.range":
    "{from} to {to}, compared with {beforeFrom} to {beforeTo}",
  "web.home.site.noTargets": "No targets set",
  "web.home.approvals.title": "Waiting for your approval",
  "web.home.approvals.none": "No purchases are waiting.",
  "web.home.approvals.purchase": "Purchase",
  "web.home.approvals.more": "There may be more. Open Purchases to see all.",
  "web.home.planner.title": "This week",
  "web.home.planner.oneCrew": "This week, {crew}",
  "web.home.planner.crew": "Crew",
  "web.home.planner.planned": "Planned",
  "web.home.planner.available": "Available",
  "web.home.planner.left": "Left",
  "web.home.planner.unknown": "Not known",
  "web.home.planner.off": "Off shift",
  "web.home.planner.offBooked": "Off shift, {booked} booked",
  "web.home.planner.noShift": "{booked} booked, no shift set",
  "web.home.planner.noCrew": "{booked} booked, no crew",
  "web.home.planner.booked": "{booked} of {available}",
  "web.home.planner.over": "{hours} over",
  "web.home.planner.unestimated": "{count} without an estimate",
  "web.home.planner.unready": "{count} not ready",
  "web.home.planner.dayJobs": "Jobs on {day}",
  "web.home.planner.unplaced": {
    one: "{count} job has no crew or shift.",
    other: "{count} jobs have no crew or shift.",
  },
  "web.home.planner.dayEmpty": "No jobs planned for this day.",
  "web.home.planner.openDay": "Open this day in Planner",
  "web.home.planner.ready": "All planned jobs are ready.",
  "web.home.stock.title": "Stock shortages",
  "web.home.stock.due": "Next delivery {day}",
  "web.home.stock.undated": "On order, no date",
  "web.home.stock.noOrder": "Not on order",
  "web.home.stock.available": "{amount} {unit} available",
  "web.home.stock.ofMinimum":
    "{amount} {unit} available, minimum {minimum} {unit}",
  "web.home.stock.jobs": {
    one: "{count} job affected, {today} today",
    other: "{count} jobs affected, {today} today",
  },
  "web.home.stock.pickFor": "Pick list for {title}",
  "web.home.stock.affected": {
    one: "{count} job is affected.",
    other: "{count} jobs are affected.",
  },
  "web.home.stock.none": "No shortages.",
  "web.home.stock.out": "Out of stock",
  "web.home.stock.low": "Low stock",
  "web.home.stock.jobShort": "Short for planned jobs",
  "web.home.stock.dueUnits": "{count} still to come",
  "web.home.stock.receive": "Receive",
  "web.home.deliveries.title": "Deliveries",
  "web.home.kits.toPick": "Kits to pick",
  "web.home.kits.lines": { one: "{count} part", other: "{count} parts" },
  "web.home.kits.short": {
    one: "{count} part short",
    other: "{count} parts short",
  },
  "web.home.kits.pick": "Pick",
  "web.home.kits.none": "No kits to pick today.",
  "web.home.kits.receive": "Deliveries due",
  "web.home.kits.undated": "Deliveries with no date",
  "web.home.kits.noReceipts": "No deliveries to receive.",
  "web.home.siteWork.title": "Open work at this site",
  "web.home.siteWork.none": "No open work.",
  "web.home.admin.title": "Site summary",
  "web.home.admin.work": "Open work",
  "web.home.admin.maintenance": "PMs due or overdue",
  "web.home.admin.stock": "Low stock",
  "web.home.admin.backlog": "Backlog",
  "web.home.admin.old": "May be out of date",
  "web.home.insight.title": "Backlog changed",
  "web.home.insight.jobs": "View jobs",
  "web.home.insight.hideJobs": "Hide jobs",
  "web.home.insight.report": "Open in Reports",
  "web.home.insight.ask": "Ask Hum",
  "web.home.insight.dismiss": "Dismiss",
  "web.home.insight.hide": "Hide insights",
  "web.home.insight.show": "Show insights",
  "web.home.insight.failed": "That didn’t save. Try again.",
  "web.home.insight.added": {
    one: "{count} work order joined the backlog",
    other: "{count} work orders joined the backlog",
  },
  "web.home.insight.noneAdded": "No work orders joined in this time.",
  "web.home.filters.title": "Home filters",
  "web.home.filters.used": {
    one: "Home filters, {count} on",
    other: "Home filters, {count} on",
  },
  "web.home.filters.hint":
    "These change only the widgets set to follow Home filters. Warnings always cover the whole site.",
  "web.home.filters.follow": "Follow Home filters",
  "web.home.filters.priority": "Priority",
  "web.home.filters.asset": "Asset",
  "web.home.filters.location": "Location",
  "web.home.filters.assignee": "Assigned to",
  "web.home.filters.any": "Any",
  "web.home.filters.unlisted": "Current choice, no open work",
  "web.home.filters.clear": "Clear filters",
  "web.home.filters.failed": "Home filters didn’t load or save. Try again.",
  "web.home.layouts.own": "My Home",
  "web.home.layouts.show": "Layout",
  "web.home.layouts.choose": "Choose a layout",
  "web.home.layouts.published": "{name}, from your site",
  "web.home.layouts.name": "Layout name",
  "web.home.layouts.save": "Save name",
  "web.home.layouts.saved": "{name} saved",
  "web.home.layouts.cancel": "Cancel",
  "web.home.layouts.new": "New layout",
  "web.home.layouts.rename": "Rename",
  "web.home.layouts.remove": "Remove layout",
  "web.home.layouts.removeAsk":
    "Remove {name}? Its widgets stay on your other layouts.",
  "web.home.layouts.removed": "{name} removed",
  "web.home.layouts.keep": "Keep it",
  "web.home.layouts.first": "Home opens with this layout",
  "web.home.layouts.openFirst": "Open this first",
  "web.home.layouts.openOwn": "Open my Home",
  "web.home.layouts.loading": "Loading this layout",
  "web.home.layouts.gone": "This layout is no longer available.",
  "web.home.layouts.taken": "You already have a layout with this name.",
  "web.home.layouts.changed":
    "This layout changed somewhere else. Open it again to rename it.",
  "web.home.layouts.failed": "That didn’t save. Try again.",
  "web.home.choose.title": "Choose how Home opens",
  "web.home.choose.preview": "Preview",
  "web.home.choose.previewName": "Preview {name}",
  "web.home.choose.use": "Use this",
  "web.home.choose.useName": "Use {name}",
  "web.home.publish.open": "Published layouts",
  "web.home.publish.new": "Publish this layout",
  "web.home.publish.edit": "Change published layout",
  "web.home.publish.loading": "Loading published layouts",
  "web.home.publish.none": "No layouts are published at this site.",
  "web.home.publish.order":
    "A person’s own choice comes first, then crew, role and site. Anyone who matches several at the same level picks one.",
  "web.home.publish.openOwn":
    "To publish a layout, open one of your own on Home first.",
  "web.home.publish.empty":
    "This layout has nothing to publish. Pin a saved Backlog or PM compliance view from Reports first.",
  "web.home.publish.unread":
    "Some widgets haven’t loaded. You can publish this layout once they all show.",
  "web.home.publish.crew": "A crew",
  "web.home.publish.noCrews":
    "Crews haven’t loaded, so only the site and its roles are listed.",
  "web.home.publish.tied":
    "Shares its audience with {names}. People with no choice of their own will be asked to pick one.",
  "web.home.publish.summary": "Short summary",
  "web.home.publish.summaryHelp": "People see this when they choose a layout.",
  "web.home.publish.audience": "Who gets it",
  "web.home.publish.audienceKept":
    "This stays as it is. To reach other people, publish another layout.",
  "web.home.publish.replace":
    "Replace its widgets with the ones on the layout you have open",
  "web.home.publish.widgets": {
    one: "{count} widget, with the filters it shows now",
    other: "{count} widgets, with the filters they show now",
  },
  "web.home.publish.left": {
    one: "{count} widget is left out. Only saved Backlog and PM compliance views can be published.",
    other:
      "{count} widgets are left out. Only saved Backlog and PM compliance views can be published.",
  },
  "web.home.publish.told": "Hum notifies the people it reaches.",
  "web.home.publish.publish": "Publish",
  "web.home.publish.publishing": "Publishing…",
  "web.home.publish.done": "{name} published",
  "web.home.publish.change": "Change",
  "web.home.publish.changeName": "Change {name}",
  "web.home.publish.withdraw": "Withdraw",
  "web.home.publish.withdrawName": "Withdraw {name}",
  "web.home.publish.withdrawAsk":
    "Withdraw {name}? People who open Home with it get their next match. Their own layouts stay as they are.",
  "web.home.publish.withdrawn": "{name} withdrawn",
  "web.home.publish.back": "Back",
  "web.home.publish.close": "Close",
  "web.home.publish.closed": "You can no longer publish layouts at this site.",
  "web.home.publish.problem.load": "Couldn’t load published layouts.",
  "web.home.publish.problem.name": "Enter a name.",
  "web.home.publish.problem.summary": "Enter a short summary on one line.",
  "web.home.publish.problem.audience": "Choose who gets this layout.",
  "web.home.publish.problem.widgets":
    "This layout can’t be published as it is. It may have too many widgets.",
  "web.home.publish.problem.changed":
    "This layout changed somewhere else, so nothing was published. Go back and open it again to see the latest.",
  "web.home.publish.problem.withdraw_changed":
    "This layout changed somewhere else, so it wasn’t withdrawn. Check the latest, then try again.",
  "web.home.publish.problem.gone":
    "This layout was withdrawn somewhere else, so nothing was published.",
  "web.home.publish.problem.landed":
    "An earlier try did publish this layout, with other settings. Check who gets it, then publish your changes.",
  "web.home.publish.problem.not_here":
    "The crew or a filter uses a record that isn’t at this site any more. Choose another.",
  "web.home.publish.problem.no_connection":
    "No connection. Try again when you’re back online.",
  "web.home.publish.problem.failed": "That didn’t go through. Try again.",
  "web.home.shortcut.new_work_order": "New work order",
  "web.home.shortcut.assign_work": "Assign work",
  "web.home.shortcut.report_problem": "Report a problem",
  "web.home.shortcut.flag_equipment": "Flag equipment",
  "web.home.shortcut.request_triage": "Request triage",
  "web.home.shortcut.work_order_review": "Review work orders",
  "web.home.shortcut.conflict_review": "Review conflicts",
  "web.home.shortcut.purchase_approvals": "Approve purchases",
  "web.home.shortcut.people": "People and roles",
  "web.home.shortcut.site_settings": "Site settings",
  "web.home.shortcut.inbox": "Inbox",
  "web.home.shortcut.my_requests": "My requests",
  "web.home.present.start": "Full screen",
  "web.home.present.stop": "Leave full screen",
  "web.home.problem.load": "Your Home layout didn’t load.",
  "web.home.problem.draft":
    "Your last change isn’t stored yet. Make another change or choose Save to try again.",
  "web.home.problem.save": "Home didn’t save. Your changes are still here.",
  "web.home.problem.changed":
    "Home changed somewhere else, so nothing was saved. Loading the latest drops the changes you see here.",
  "web.home.problem.discard": "Your changes weren’t discarded. Try again.",
  "web.home.problem.reload": "Load the latest",
  "web.home.resume.title": "Unfinished changes",
  "web.home.resume.body": "You have unfinished changes to this layout.",
  "web.home.resume.resume": "Resume editing",
  "web.home.resume.later": "Not now",
  "web.home.size.small": "Small",
  "web.home.size.medium": "Medium",
  "web.home.size.large": "Large",
  "web.home.color.iris": "Blue",
  "web.home.color.teal": "Teal",
  "web.home.color.rose": "Rose",
  "web.home.pins.unnamed": "Pinned chart",
  "web.home.pins.gone":
    "The report behind this pin was removed or isn’t shared with you.",
  "web.home.pins.unread": "No figures are ready for this chart yet.",
  "web.home.pins.noHistory": "There isn’t enough history for this chart.",
  "web.home.pins.partOfSite": "Covers part of the site",
  "web.home.pins.moreGroups": {
    one: "{count} more group in the report",
    other: "{count} more groups in the report",
  },
  "web.home.pins.report": "Open in Reports",
  "web.home.pins.remove": "Remove from Home",
  "web.home.pins.changeFailed": "That didn’t save. Try again.",
  "web.home.widget.add": "Add widget",
  "web.home.widget.new": "New widget",
  "web.home.widget.edit": "Edit widget",
  "web.home.widget.editName": "Edit widget: {name}",
  "web.home.widget.duplicate": "Duplicate widget",
  "web.home.widget.duplicateName": "Duplicate widget: {name}",
  "web.home.widget.copy": "Copy to a report",
  "web.home.widget.copyName": "Copy to a report: {name}",
  "web.home.widget.preview": "Preview",
  "web.home.widget.homeFilters": "Home filters",
  "web.home.widget.homeFiltersHint":
    "A ticked filter uses Home’s choice in place of the widget’s own.",
  "web.home.widget.addToHome": "Add to Home",
  "web.home.widget.saving": "Saving…",
  "web.home.widget.added": "{name} added to Home",
  "web.home.widget.saved": "{name} saved",
  "web.home.widget.removed": "{name} removed from Home",
  "web.home.widget.removeAsk":
    "Remove this widget from Home? Reports you copied it to stay as they are.",
  "web.home.widget.discardBody":
    "Your changes to this widget aren’t saved. Closing discards them.",
  "web.home.widget.closed":
    "This widget was removed or isn’t available to you any more.",
  "web.home.widget.problem.changed":
    "This widget changed somewhere else, so nothing was saved. Close this and open it again to see the latest.",
  "web.home.widget.problem.record_not_here":
    "A filter uses a record that isn’t at this site any more. Choose another.",
  "web.home.widget.problem.no_connection":
    "No connection. Your changes are still here. Try again when you’re back online.",
  "web.home.widget.problem.failed":
    "That didn’t go through. Your changes are still here. Try again.",
  "web.home.edit.customize": "Customize",
  "web.home.edit.hint":
    "This is a preview until you save. Your role’s sections keep their place.",
  "web.home.edit.reset": "Reset",
  "web.home.edit.wasReset": "Widgets are back to the plain arrangement",
  "web.home.edit.leave": "Finish later",
  "web.home.edit.left": "Your changes are kept as a draft",
  "web.home.edit.discard": "Discard",
  "web.home.edit.wasDiscarded": "Changes discarded",
  "web.home.edit.save": "Save",
  "web.home.edit.wasSaved": "Home saved",
  "web.home.edit.empty":
    "You have no widgets to arrange. Pin a chart or saved view from Reports.",
  "web.home.edit.openReports": "Open Reports",
  "web.home.edit.tools": "Arrange {name}",
  "web.home.edit.drag": "Drag to move",
  "web.home.edit.earlier": "Move {name} earlier",
  "web.home.edit.later": "Move {name} later",
  "web.home.edit.moved": "{name} moved to {position} of {count}",
  "web.home.edit.size": "Size of {name}",
  "web.home.edit.resized": "{name} is now {size}",
  "web.home.edit.title": "Title",
  "web.home.edit.color": "Colour",
  "web.home.edit.section": "Section",
  "web.home.edit.top": "Above the sections",
  "web.home.edit.unnamedSection": "Section with no heading",
  "web.home.edit.spacing": "Spacing",
  "web.home.edit.density": "Density",
  "web.home.edit.standard": "Standard",
  "web.home.edit.compact": "Compact",
  "web.home.edit.addTab": "Add tab",
  "web.home.edit.newTab": "Tab {count}",
  "web.home.edit.tabName": "Tab",
  "web.home.edit.removeTab": "Remove tab {name}",
  "web.home.edit.addSection": "Add section",
  "web.home.edit.newSection": "Section {count}",
  "web.home.edit.sectionName": "Heading",
  "web.home.edit.removeSection": "Remove section {name}",
  "web.home.edit.fold": "Folding",
  "web.home.edit.foldFixed": "Always open",
  "web.home.edit.foldOpen": "Starts open",
  "web.home.edit.foldClosed": "Starts closed",
  "web.home.requests.title": "My requests",
  "web.home.requests.report": "Report a problem",
  "web.home.requests.back": "Back to my requests",
  "web.home.requests.formLoading": "Loading the report form",
  "web.home.requests.noPlace": "You can’t report a problem at this place.",
  "web.home.requests.placesLoading": "Loading places",
  "web.home.requests.find": "Where is the problem?",
  "web.home.requests.noMatch": "No places match.",
  "web.home.requests.morePlaces": {
    one: "{count} more place. Type a name or code to find it.",
    other: "{count} more places. Type a name or code to find one.",
  },
  "web.home.requests.show": "Requests to show",
  "web.home.requests.all": "All",
  "web.home.requests.unread": "Unread {count}",
  "web.home.requests.none": "You haven’t reported a problem yet.",
  "web.home.requests.noUnread": "No unread updates.",
  "web.home.requests.new": "New update",
  "web.home.requests.close": "Close this request",
  "web.home.requests.sent": "Sent {at}",
  "web.home.requests.decided": "Decided {at}",
  "web.home.requests.work": "Work order status: {status}",
  "web.home.requests.photos": {
    one: "{count} photo sent",
    other: "{count} photos sent",
  },
  "web.home.requests.messages": "Messages",
  "web.home.requests.edited": "Edited",
  "web.orderPage.answer": "Answer",
  "web.orderPage.answerStep": "Answer step {step}",
  "web.orderPage.group.late": "Late",
  "web.orderPage.group.today": "Today",
  "web.orderPage.group.thisWeek": "This week",
  "web.orderPage.group.nextWeek": "Next week",
  "web.orderPage.group.later": "Later",
  "web.orderPage.group.count": {
    one: "{count} work order",
    other: "{count} work orders",
  },
  "web.orderPage.soonestFirst": "soonest finish first",
  "web.orderPage.justLate": "Just late",
  "web.orderPage.hoursLate": "{hours} h late",
  "web.orderPage.late": "Late",
  "web.orderPage.checks": { one: "{count} check", other: "{count} checks" },
  "web.orderPage.needsDay": "Needs a day",
  "web.orderPage.breakIn": "Break-in",
  "web.orderPage.machineStopped": "Machine stopped",
  "web.orderPage.filters": "Filters",
  "web.orderPage.noMatch": "No work orders match",
  "web.orderPage.backToList": "Back to list",
  "web.orderPage.refusedElsewhere": "{code}: {reason}",
  "web.orderPage.goHome": "Go to Home",
  "web.orderPage.beforeStart": "Before this can start",
  "web.orderPage.checksMet": "{met} of {total} met",
  "web.orderPage.checksNotMet": {
    one: "{count} check not met",
    other: "{count} checks not met",
  },
  "web.orderPage.partsPulled": "{pulled} of {total} pulled",
  "web.orderPage.stillInService": "Still in service",
  "web.orderPage.notInPlace": "Not in place yet",
  "web.orderPage.notBooked": "Not booked yet",
  "web.orderPage.openParts": "Open parts",
  "web.orderPage.ready": "Ready to start",
  "web.orderPage.showChecks": "Show checks",
  "web.orderPage.hideChecks": "Hide checks",
  "web.orderPage.machine": "Machine",
  "web.orderPage.lastOrder": "Last work order",
  "web.orderPage.planned": "Planned",
  "web.orderPage.finishBy": "Finish by",
  "web.orderPage.estimate": "Estimate",
  "web.orderPage.status": "Status",
  "web.orderPage.moreFacts": { one: "{count} more", other: "{count} more" },
  "web.orderPage.fewerFacts": "Show fewer",
  "web.orderPage.activity": "Activity",
  "web.orderPage.allActivity": "All activity",
  "web.orderPage.lessActivity": "Show less activity",
  "web.orderPage.change": "{name}: {value}",
  "web.orderPage.moreChanges": { one: "{count} more", other: "{count} more" },
  "web.orderPage.timerRunning": "Timer running, {time}",
  "web.orderPage.part": "Part",
  "web.orderPage.parts": "Parts",
  "web.orderPage.bin": "Bin",
  "web.orderPage.actions": "Actions",
  "web.orderPage.partActions": "Actions for {part}",
  "web.orderPage.stepActions": "Actions for step {step}",
  "web.orderPage.moveUp": "Move up",
  "web.orderPage.moveDown": "Move down",
  "web.orderPage.checklistActions": "Checklist actions",
  "web.orderPage.newStep": "New step",
  "web.orderPage.noneYet": "None yet",
  "web.orderPage.sort": "Sort",
  "web.orderPage.byFinish": "Finish time",
  "web.orderPage.newestFirst": "Newest first",
  "web.orderPage.view": "{view} {count}",
  "web.orderPage.asTable": "Show as table",
  "web.orderPage.leaveTyping":
    "What you typed on this work order isn’t saved. Leaving discards it.",
  "web.leaveAsk.entered": "What you entered isn’t saved. Leaving discards it.",
  "web.import.findAllKinds":
    "Bring in locations, assets, parts, people, meters, PMs and work orders from CSV and Excel files",
  "web.import.dropFiles": "Drop CSV or Excel files here",
  "web.import.filesAllKinds":
    "Bring in locations, assets, parts, people, meters, PMs and work orders together. Up to 5 MB and 2,000 data rows across all files.",
  "web.import.chooseFiles": "Choose files",
  "web.import.nextFiles": "Import the next files",
  "web.import.otherFiles": "Choose other files",
  "web.import.localRead":
    "Hum reads these files on your server. You match the columns by hand.",
  "web.import.linkedRecords":
    "A record can use a location, asset or meter in these files or one already in Hum. Opening stock goes to a bin already in Hum. Excel error cells and formulas without a saved result appear blank.",
  "web.import.filesOffline": "Connect to read your files and check the import.",
  "web.import.file.no_header":
    "Move the column names into the first ten rows and try again.",
  "web.import.file.workbook_limit":
    "Hum ran out of time or memory reading this workbook. Save the data sheets as CSV and try again.",
  "web.import.file.xls": "Save this file as .xlsx or CSV and choose it again.",
  "web.import.file.sheet":
    "Hum couldn’t read this sheet. Save it as CSV and try again.",
  "web.import.file.workbook":
    "Hum couldn’t read this workbook. A chart on its own sheet can cause this. Save the data sheets as CSV and try again.",
  "web.import.file.duplicate_file":
    "Two files have the same name. Rename one and try again.",
  "web.import.setBytes": "Choose files that total 5 MB or less.",
  "web.import.setRows": "Choose up to 2,000 data rows across all files.",
  "web.import.fileChoice":
    "Choose one kind first. You can add another kind for other columns.",
  "web.import.addKind": "Add another kind",
  "web.import.notThis": "Not this?",
  "web.import.header": "Column names in row {row}",
  "web.import.headerAsk": "Which row holds the column names in {file}?",
  "web.import.above": {
    one: "{n} row above it left alone",
    other: "{n} rows above it left alone",
  },
  "web.import.confirmRow": "Confirm row {row}",
  "web.import.omit": "Leave this sheet out",
  "web.import.excluded": "Left out of this import",
  "web.import.source": "File or sheet",
  "web.import.total": "Total",
  "web.import.setAction": {
    one: "Import {n} record",
    other: "Import {n} records",
  },
  "web.import.setConfirm": {
    one: "Import {n} record into {site}?",
    other: "Import {n} records into {site}?",
  },
  "web.import.setReady": {
    one: "{n} new record comes in.",
    other: "{n} new records come in.",
  },
  "web.import.setDone": {
    one: "Imported {n} record into {site}.",
    other: "Imported {n} records into {site}.",
  },
  "web.import.title": "Import",
  "web.import.scope":
    "Records go into {site}, and nothing is saved until you confirm.",
  "web.import.help": "Bring assets or locations in from a CSV file",
  "web.import.drop": "Drop a CSV file here",
  "web.import.dropBody":
    "Assets or locations from another system, in any layout. Up to 2,000 records in a file.",
  "web.import.chooseFile": "Choose file",
  "web.import.chooseAnother": "Choose another file",
  "web.import.nextFile": "Import the next file",
  "web.import.reading": "Reading {file}",
  "web.import.nothingSent": "Nothing is sent to an AI provider",
  "web.import.nothingSentBody":
    "Hum reads the file itself, and you match its columns by hand.",
  "web.import.order": "Locations first, then assets",
  "web.import.orderBody":
    "An asset goes to a location that is already in Hum, by its old number, its Hum code or its name.",
  "web.import.past": "Past imports",
  "web.import.none": "No imports yet",
  "web.import.pastFailed": "Past imports didn’t load",
  "web.import.pastOffline": "They load when the connection is back.",
  "web.import.name": "Import {number}",
  "web.import.offline":
    "The file and your choices stay here. Hum checks them again when the connection is back.",
  "web.import.offlineStart":
    "You can choose a file. Hum can’t check or import it until the connection is back.",
  "web.import.kind.location": "Locations",
  "web.import.kind.asset": "Assets",
  "web.import.kind.part": "Parts",
  "web.import.kind.person": "People",
  "web.import.kind.meter": "Meters",
  "web.import.kind.pm": "PMs",
  "web.import.kind.work_order": "Work orders",
  "web.import.kindTitle": "What does {file} hold?",
  "web.import.kindBody": "One file holds one kind of record.",
  "web.import.count.records": { one: "{n} record", other: "{n} records" },
  "web.import.field.name": "Name",
  "web.import.field.parent.location": "Parent location",
  "web.import.field.parent.asset": "Parent asset",
  "web.import.field.location": "Location",
  "web.import.field.serial_number": "Serial number",
  "web.import.field.make": "Make",
  "web.import.field.model": "Model",
  "web.import.field.installed_on": "Installed on",
  "web.import.field.description": "Description",
  "web.import.field.manufacturer": "Manufacturer",
  "web.import.field.manufacturer_part_number": "Manufacturer part number",
  "web.import.field.stock_unit": "Stock unit",
  "web.import.field.storeroom": "Storeroom",
  "web.import.field.bin": "Bin",
  "web.import.field.quantity": "Opening quantity",
  "web.import.field.unit_cost": "Unit cost",
  "web.import.field.attachments": "Photos and documents",
  "web.import.field.title": "Title",
  "web.import.field.asset": "Asset",
  "web.import.field.meter_kind": "Meter kind",
  "web.import.field.unit": "Unit",
  "web.import.field.latest_reading": "Latest reading",
  "web.import.field.mode": "Schedule",
  "web.import.field.interval_days": "Interval (days)",
  "web.import.field.first_due": "First due",
  "web.import.field.last_done_on": "Last done on",
  "web.import.field.meter": "Meter",
  "web.import.field.meter_interval": "Meter interval",
  "web.import.field.last_done_reading": "Reading when last done",
  "web.import.field.steps": "Steps",
  "web.import.field.checklist": "Checklist",
  "web.import.field.procedure": "Procedure",
  "web.import.field.name.pm": "Name in the old system",
  "web.import.field.source_id": "Old system number",
  "web.import.field.email": "Email",
  "web.import.field.rate": "Labour rate",
  "web.import.field.status": "Status",
  "web.import.field.priority": "Priority",
  "web.import.field.work_type": "Work type",
  "web.import.field.estimated_hours": "Estimated hours",
  "web.import.field.created_on": "Created on",
  "web.import.field.due": "Due",
  "web.import.field.started_on": "Started on",
  "web.import.field.completed_on": "Completed on",
  "web.import.field.closed_on": "Closed on",
  "web.import.field.assigned_to": "Assigned to",
  "web.import.field.completed_by": "Completed by",
  "web.import.field.problem": "Problem",
  "web.import.field.cause": "Cause",
  "web.import.field.remedy": "Remedy",
  "web.import.field.time_taken": "Time taken",
  "web.import.field.parts_used": "Parts used",
  "web.import.chooseField": "Choose a field",
  "web.import.leaveOut": "Leave out",
  "web.import.taken": "{field} (used)",
  "web.import.columnLabel": "What {column} holds",
  "web.import.column": "Column {number}",
  "web.import.wholeTab": "Whole import",
  "web.import.decisions": {
    one: "{n} decision left",
    other: "{n} decisions left",
  },
  "web.import.toDecide": "{n} to decide",
  "web.import.decided": "Everything is decided",
  "web.import.decideFirst": "Decide the first one",
  "web.import.leaveRest": {
    one: "Leave out the other column",
    other: "Leave out the other {n} columns",
  },
  "web.import.needsField": "{kind}: match one column to {field} first.",
  "web.import.needsChoices": "Every column and value needs a choice first.",
  "web.import.import.location": {
    one: "Import {n} location",
    other: "Import {n} locations",
  },
  "web.import.import.asset": {
    one: "Import {n} asset",
    other: "Import {n} assets",
  },
  "web.import.import.part": {
    one: "Import {n} part",
    other: "Import {n} parts",
  },
  "web.import.import.person": {
    one: "Import {n} person",
    other: "Import {n} people",
  },
  "web.import.import.meter": {
    one: "Import {n} meter",
    other: "Import {n} meters",
  },
  "web.import.import.pm": {
    one: "Import {n} PM",
    other: "Import {n} PMs",
  },
  "web.import.import.work_order": {
    one: "Import {n} work order",
    other: "Import {n} work orders",
  },
  "web.import.importNone": "Import",
  "web.import.nothingComesIn": "Nothing in this file is new or refreshed.",
  "web.import.nothingSaved": "Nothing is saved.",
  "web.import.checking": "Checking every record",
  "web.import.row": "Row",
  "web.import.onImport": "On import",
  "web.import.result.new": "New",
  "web.import.result.refreshed": "Refreshed",
  "web.import.result.no_change": "No change",
  "web.import.result.left_out": "Left out",
  "web.import.filter.left_out": "Left out",
  "web.import.none.left_out": "No records left out.",
  "web.import.sumWords.left_out": "left out",
  "web.import.reason.left_out": "You chose to leave these records out.",
  "web.import.kindColumn": "What each row is",
  "web.import.kindQuestion": "What does each value in {column} mean?",
  "web.import.kindExplanation":
    "Choose what to import for each value. Each record belongs to one kind.",
  "web.import.skipRecords": "Leave these records out",
  "web.import.inFile": "In the file",
  "web.import.choose": "Choose",
  "web.import.editKinds": "Edit kinds",
  "web.import.place": "Place assets",
  "web.import.placeQuestion": "Where are these assets?",
  "web.import.placeBody":
    "Choose a location for each asset you want to import. An asset without a location stays in Errors.",
  "web.import.clearPlaces": "Clear placements",
  "web.import.chooseBins": "Choose bins",
  "web.import.binQuestion": "Which bins hold this opening stock?",
  "web.import.binBody": "None of these names exactly one bin at {site}.",
  "web.import.binNone":
    "{site} has no bins yet. Leave these records out, or add a bin to a part first.",
  "web.import.binWordsNone": "No storeroom or bin",
  "web.import.binWords": "{storeroom} · {bin}",
  "web.import.chooseUnit": "Choose a stock unit",
  "web.import.unitQuestion": "How are these parts counted?",
  "web.import.unitBody":
    "Their rows give no stock unit. Your choice goes to all of them.",
  "web.import.unitNone": "No stock unit",
  "web.import.unitAll": "Use one unit",
  "web.import.chooseMeterKind": "Choose what the meters count",
  "web.import.meterKindQuestion": "What do these meters count?",
  "web.import.meterKindBody":
    "Their rows don’t say. Your choice goes to all of them.",
  "web.import.meterKindNone": "No meter kind",
  "web.import.confirmRecords": {
    one: "Confirm for {n} record",
    other: "Confirm for {n} records",
  },
  "web.import.result.skipped": "Skipped",
  "web.import.result.error": "Error",
  "web.import.filter.all": "All",
  "web.import.filter.new": "New",
  "web.import.filter.refreshed": "Refreshed",
  "web.import.filter.no_change": "No change",
  "web.import.filter.skipped": "Skipped",
  "web.import.filter.error": "Errors",
  "web.import.filter.missing": "Not in this file",
  "web.import.filters": "Which records show",
  "web.import.none.all": "No records.",
  "web.import.none.new": "No new records.",
  "web.import.none.refreshed": "No records refreshed.",
  "web.import.none.no_change": "No records without a change.",
  "web.import.none.skipped": "No skipped records.",
  "web.import.none.error": "No errors.",
  "web.import.none.missing": "No records that are only in Hum.",
  "web.import.shown": "{shown} of {total} records shown",
  "web.import.shownMissing": {
    one: "{n} record shown",
    other: "{n} records shown",
  },
  "web.import.rowsRead": {
    one: "{n} row read",
    other: "{n} rows read",
  },
  "web.import.onlyToDecide": {
    one: "Only the column to decide",
    other: "Only the {n} columns to decide",
  },
  "web.import.downloadErrors": "Download the error rows",
  "web.import.errorFile": "Import errors, {file}",
  "web.import.errorWhy": "Why it can’t come in",
  "web.import.whatItIs": "What it is",
  "web.import.whereItIs": "Where it is",
  "web.import.records": "Records",
  "web.import.leftForYou": "Left for you",
  "web.import.unknownYet": "Not checked yet",
  "web.import.openList": "{name}: {n}. Show them",
  "web.import.sum": "{parts} make {total}.",
  "web.import.sumOne": {
    one: "{n} record, {name}.",
    other: "{n} records, all {name}.",
  },
  "web.import.sumPart": "{n} {name}",
  "web.import.sumWords.new": "new",
  "web.import.sumWords.refreshed": "refreshed",
  "web.import.sumWords.no_change": "with no change",
  "web.import.sumWords.skipped": "skipped",
  "web.import.sumWords.error": "with an error",
  "web.import.stateDecide.location": {
    one: "{n} decision left, then Hum checks the locations.",
    other: "{n} decisions left, then Hum checks the locations.",
  },
  "web.import.stateDecide.asset": {
    one: "{n} decision left, then Hum checks the assets.",
    other: "{n} decisions left, then Hum checks the assets.",
  },
  "web.import.stateDecide.part": {
    one: "{n} decision left, then Hum checks the parts.",
    other: "{n} decisions left, then Hum checks the parts.",
  },
  "web.import.stateDecide.person": {
    one: "{n} decision left, then Hum checks the people.",
    other: "{n} decisions left, then Hum checks the people.",
  },
  "web.import.stateDecide.meter": {
    one: "{n} decision left, then Hum checks the meters.",
    other: "{n} decisions left, then Hum checks the meters.",
  },
  "web.import.stateDecide.pm": {
    one: "{n} decision left, then Hum checks the PMs.",
    other: "{n} decisions left, then Hum checks the PMs.",
  },
  "web.import.stateDecide.work_order": {
    one: "{n} decision left, then Hum checks the work orders.",
    other: "{n} decisions left, then Hum checks the work orders.",
  },
  "web.import.stateReady.location": {
    one: "{n} new location comes in.",
    other: "{n} new locations come in.",
  },
  "web.import.stateReady.asset": {
    one: "{n} new asset comes in.",
    other: "{n} new assets come in.",
  },
  "web.import.stateReady.part": {
    one: "{n} new part comes in.",
    other: "{n} new parts come in.",
  },
  "web.import.refreshed.location": {
    one: "{n} location will be refreshed.",
    other: "{n} locations will be refreshed.",
  },
  "web.import.refreshed.asset": {
    one: "{n} asset will be refreshed.",
    other: "{n} assets will be refreshed.",
  },
  "web.import.refreshed.records": {
    one: "{n} record will be refreshed.",
    other: "{n} records will be refreshed.",
  },
  "web.import.stateReady.person": {
    one: "{n} new person comes in.",
    other: "{n} new people come in.",
  },
  "web.import.stateReady.meter": {
    one: "{n} new meter comes in.",
    other: "{n} new meters come in.",
  },
  "web.import.stateReady.pm": {
    one: "{n} new PM comes in, Switched off.",
    other: "{n} new PMs come in, Switched off.",
  },
  "web.import.stateReady.work_order": {
    one: "{n} new work order comes in.",
    other: "{n} new work orders come in.",
  },
  "web.import.reason.left_out_value":
    "You chose to leave out records with “{value}”.",
  "web.import.person.new":
    "Comes in Not invited: no access, and no email is sent.",
  "web.import.person.nameOnly":
    "Name only. An Admin has to add an email before inviting them.",
  "web.import.person.inHum":
    "Already in Hum. History links to them, and nothing about them changes.",
  "web.import.person.cameIn":
    "Came in Not invited: no access, and no email was sent.",
  "web.import.people.arrive": {
    one: "{n} person comes in Not invited: no access, and no email is sent.",
    other: "{n} people come in Not invited: no access, and no email is sent.",
  },
  "web.import.people.pairs": {
    one: "{n} pair may be the same person",
    other: "{n} pairs may be the same person",
  },
  "web.import.people.showPairs": "Show them",
  "web.import.people.showAll": "Show everyone",
  "web.import.people.allFiles": "All files",
  "web.import.people.tick": "Tick {name}",
  "web.import.people.ticks": "Tick two people to merge them",
  "web.import.people.merge": "Merge",
  "web.import.people.mergeTitle": "Merge 2 people into one?",
  "web.import.people.keepName": "Which name to keep",
  "web.import.people.keepApart": "Keep them apart",
  "web.import.people.apart.emails":
    "They have different emails, so Hum keeps them as two people.",
  "web.import.people.apart.inHum":
    "One of them is already in Hum, so Hum keeps them as two people.",
  "web.import.people.merged": "Merged as {name}",
  "web.import.people.confirmed": {
    one: "Confirmed for {n} person",
    other: "Confirmed for {n} people",
  },
  "web.import.people.undo": "Undo",
  "web.import.people.noEmail": "No email",
  "web.import.people.rate": "Labour rate {rate}",
  "web.import.next.title": "What to do next",
  "web.import.next.invite": {
    one: "{n} person came in Not invited. Invite them when they need to sign in.",
    other:
      "{n} people came in Not invited. Invite them when they need to sign in.",
  },
  "web.import.next.show": "Show them",
  "web.import.next.people": "Open People & roles",
  "web.import.reason.unplaced": "No match for “{value}”.",
  "web.import.reason.bin_missing": "It names no storeroom or bin.",
  "web.import.reason.bin_unplaced":
    "No bin chosen for storeroom “{storeroom}”, bin “{bin}”.",
  "web.import.reason.unit_missing": "It has no stock unit.",
  "web.import.reason.missing_cost":
    "It has stock but no unit cost. If it cost nothing, write 0.",
  "web.import.reason.invalid_quantity":
    "Hum can’t use “{value}” as a quantity.",
  "web.import.reason.invalid_cost": "Hum can’t use “{value}” as a unit cost.",
  "web.import.reason.balance_out_of_range":
    "Its stock is worth more than Hum can hold. Check the quantity and unit cost.",
  "web.import.reason.source_id_booked":
    "Opening stock for {matches} already uses this old number. Correct the number in the file, or this record stays out.",
  "web.import.reason.email_invalid": "Its email isn’t one Hum can use.",
  "web.import.reason.email_unavailable": "This email can’t be used here.",
  "web.import.reason.name_unusable":
    "Its name holds an email address, and history shows a name to everyone.",
  "web.import.reason.name_ambiguous":
    "Two people have this name, and it has no email to tell them apart.",
  "web.import.reason.rate_invalid": "Hum can’t use its labour rate.",
  "web.import.reason.rates_differ": "Its rows give different labour rates.",
  "web.import.reason.person_unused":
    "Only work orders that don’t come in name this person.",
  "web.import.reason.person_error":
    "Someone in {field} can’t come in. People says why.",
  "web.import.reason.people_unsplit":
    "{field} may name several people. Choose where to split it.",
  "web.import.reason.choice_missing":
    "It has no {field}. Choose one for blanks.",
  "web.import.reason.place_missing": "It names no asset or location.",
  "web.import.reason.asset_retired": "Its asset “{value}” is Retired in Hum.",
  "web.import.reason.asset_elsewhere":
    "Its asset “{value}” is at another location.",
  "web.import.reason.invalid_hours":
    "Hum can’t use “{value}” as estimated hours.",
  "web.import.reason.placeLeftOut": "It is on “{name}”, which you left out.",
  "web.import.reason.placeError": "It is on {place}, which has an error.",
  "web.import.choiceBody":
    "Choose what each of these words means in Hum. Nothing is chosen for you.",
  "web.import.chooseBlanks": "Choose for blanks",
  "web.import.blanksQuestion": "What do work orders with a blank get?",
  "web.import.blanksBody":
    "Their rows give nothing here. Your choice goes to all of them.",
  "web.import.noValue": "{field}: blank",
  "web.import.splitAt": "Split at",
  "web.import.split.semicolon": "Semicolon",
  "web.import.split.comma": "Comma",
  "web.import.split.slash": "Slash",
  "web.import.split.line": "New line",
  "web.import.split.none": "Don’t split",
  "web.import.matches": "Saved matches",
  "web.import.whichSet": "Which saved matches should Hum use?",
  "web.import.matchesFailed": "Saved matches didn’t load",
  "web.import.matchesRetry": "Try again to check which matches fit this file.",
  "web.import.valueCount": { one: "{n} value", other: "{n} values" },
  "web.import.confirmValues.location": {
    one: "Confirm for {n} location",
    other: "Confirm for {n} locations",
  },
  "web.import.confirmValues.asset": {
    one: "Confirm for {n} asset",
    other: "Confirm for {n} assets",
  },
  "web.import.confirmValues.part": {
    one: "Confirm for {n} part",
    other: "Confirm for {n} parts",
  },
  "web.import.confirmValues.person": {
    one: "Confirm for {n} person",
    other: "Confirm for {n} people",
  },
  "web.import.confirmValues.meter": {
    one: "Confirm for {n} meter",
    other: "Confirm for {n} meters",
  },
  "web.import.confirmValues.pm": {
    one: "Confirm for {n} PM",
    other: "Confirm for {n} PMs",
  },
  "web.import.confirmValues.work_order": {
    one: "Confirm for {n} work order",
    other: "Confirm for {n} work orders",
  },
  "web.import.dateHint.day": {
    one: "{n} other date here can only be day first, such as {value}.",
    other: "{n} other dates here can only be day first, such as {value}.",
  },
  "web.import.dateHint.month": {
    one: "{n} other date here can only be month first, such as {value}.",
    other: "{n} other dates here can only be month first, such as {value}.",
  },
  "web.import.uses": "Uses “{name}”",
  "web.import.noMatches": "None",
  "web.import.setFailed": "Hum couldn’t confirm that change. Try again.",
  "web.import.renameSet": "Rename",
  "web.import.deleteSet": "Delete",
  "web.import.deleteNote":
    "Delete these matches? Nothing already imported changes.",
  "web.import.saveSet": "Save these matches for next time",
  "web.import.setName": "Name for these matches",
  "web.import.newSet": "Save as a new set",
  "web.import.updateSet": "Update “{name}”",
  "web.import.nameTaken":
    "That name is used. Choose another, or update the saved set.",
  "web.import.setNewer":
    "“{name}” changed while this file was open, so nothing was imported. Your matches are still here. Save them as a new set, or update “{name}” to replace the newer matches.",
  "web.import.setRenamed":
    "“{was}” changed while this file was open and is now “{name}”, so nothing was imported. Your matches are still here. Save them as a new set, or update “{name}” to replace the newer matches.",
  "web.import.setSame":
    "Someone else saved the same matches in “{name}” while this file was open. Nothing is imported yet. Choose Import to go on.",
  "web.import.setGone":
    "“{name}” was deleted while this file was open, so nothing was imported. Your matches are still here. Save them as a new set.",
  "web.import.values": "Match values",
  "web.import.dates": "How should Hum read these dates?",
  "web.import.readDate": "{value} is {date}",
  "web.import.noMatch": "No match",
  "web.import.target": "In Hum",
  "web.import.keepValue": "Keep this value",
  "web.import.replaceValue": "Use another value",
  "web.import.leftOut": "Columns left out",
  "web.import.leftOutBody": "These columns don’t come in: {columns}.",
  "web.import.sameRows": {
    one: "{n} row repeats another with the same old number, so they are one record.",
    other:
      "{n} rows repeat another with the same old number, so they are one record.",
  },
  "web.import.identify.location": "Which column identifies each location?",
  "web.import.identify.asset": "Which column identifies each asset?",
  "web.import.identify.part": "Which column identifies each part?",
  "web.import.identify.meter": "Which column identifies each meter?",
  "web.import.identify.pm": "Which column identifies each PM?",
  "web.import.identify.work_order": "Which column identifies each work order?",
  "web.import.identifyBody":
    "Hum keeps this number with each record, so a later file finds it again.",
  "web.import.identifyFacts": "Empty {empty} · Repeated {repeated}",
  "web.import.identifyErrors": {
    one: "{n} row has no number here, so it can’t come in.",
    other:
      "{n} rows have no number here, or share one. A row with no number can’t come in, and rows that share one must say the same.",
  },
  "web.import.identifyNone": "None of these",
  "web.import.identifyNoneBody":
    "This file can’t be imported a second time. Hum couldn’t tell which records are already here.",
  "web.import.confirmIdentify.location": {
    one: "Confirm for {n} location",
    other: "Confirm for {n} locations",
  },
  "web.import.confirmIdentify.asset": {
    one: "Confirm for {n} asset",
    other: "Confirm for {n} assets",
  },
  "web.import.confirmIdentify.part": {
    one: "Confirm for {n} part",
    other: "Confirm for {n} parts",
  },
  "web.import.confirmIdentify.meter": {
    one: "Confirm for {n} meter",
    other: "Confirm for {n} meters",
  },
  "web.import.confirmIdentify.pm": {
    one: "Confirm for {n} PM",
    other: "Confirm for {n} PMs",
  },
  "web.import.confirmIdentify.work_order": {
    one: "Confirm for {n} work order",
    other: "Confirm for {n} work orders",
  },
  "web.import.notInFile": "Not in the file",
  "web.import.notChosen": "Not chosen yet",
  "web.import.change": "Change",
  "web.import.changeKind": "Change what the file holds",
  "web.import.close": "Close",
  "web.import.columns": "Columns",
  "web.import.show": "Show",
  "web.import.showMore": { one: "Show {n} more", other: "Show {n} more" },
  "web.import.dialogTitle.location": {
    one: "Import {n} location into {site}?",
    other: "Import {n} locations into {site}?",
  },
  "web.import.dialogTitle.asset": {
    one: "Import {n} asset into {site}?",
    other: "Import {n} assets into {site}?",
  },
  "web.import.dialogTitle.part": {
    one: "Import {n} part into {site}?",
    other: "Import {n} parts into {site}?",
  },
  "web.import.dialogTitle.person": {
    one: "Import {n} person into {site}?",
    other: "Import {n} people into {site}?",
  },
  "web.import.dialogTitle.meter": {
    one: "Import {n} meter into {site}?",
    other: "Import {n} meters into {site}?",
  },
  "web.import.dialogTitle.pm": {
    one: "Import {n} PM into {site}?",
    other: "Import {n} PMs into {site}?",
  },
  "web.import.dialogTitle.work_order": {
    one: "Import {n} work order into {site}?",
    other: "Import {n} work orders into {site}?",
  },
  "web.import.undo.fromFiles": "From {n} files. Nobody is notified.",
  "web.import.missingIdentifier":
    "{file} needs a column that identifies each record",
  "web.import.dialogIntro": "From {file}. Nobody is notified.",
  "web.import.dialogErrors": {
    one: "{n} record with an error stays out. Its row and reason stay in the report.",
    other:
      "{n} records with an error stay out. Their rows and reasons stay in the report.",
  },
  "web.import.dialogHere": {
    one: "{n} record is already in Hum and isn’t changed.",
    other: "{n} records are already in Hum and aren’t changed.",
  },
  "web.import.dialogEdited": {
    one: "{n} record edited in Hum stays as it is.",
    other: "{n} records edited in Hum stay as they are.",
  },
  "web.import.dialogMissing": {
    one: "{n} record is only in Hum. It’s left alone.",
    other: "{n} records are only in Hum. They’re left alone.",
  },
  "web.import.pmsOff": "PMs arrive Switched off",
  "web.import.pmsOffCount": {
    one: "{n} PM comes in Switched off and makes no work orders until someone switches it on. Any steps, checklist or procedure text needs approval first.",
    other:
      "{n} PMs come in Switched off and make no work orders until someone switches them on. Any steps, checklist or procedure text needs approval first.",
  },
  "web.import.dialogOnce": "{file} can’t be imported a second time",
  "web.import.notYet": "Not yet",
  "web.import.confirm": "Import",
  "web.import.confirmKind": "Confirm",
  "web.import.importing": "Importing",
  "web.import.importingNote":
    "A large file takes a few seconds. If anything fails, Hum puts everything back.",
  "web.import.lost":
    "Hum didn’t hear whether the import finished. Press Import again: it never runs twice.",
  "web.import.checkFailed": "Hum couldn’t check the file",
  "web.import.checkFailedBody": "Your choices are still here.",
  "web.import.changed": "{site} changed since the preview",
  "web.import.changedBody":
    "Nothing was saved. These are the counts now, so look at them before you import.",
  "web.import.done": "{name} is done.",
  "web.import.doneToast.location": {
    one: "{n} location imported into {site}",
    other: "{n} locations imported into {site}",
  },
  "web.import.doneToast.asset": {
    one: "{n} asset imported into {site}",
    other: "{n} assets imported into {site}",
  },
  "web.import.doneToast.part": {
    one: "{n} part imported into {site}",
    other: "{n} parts imported into {site}",
  },
  "web.import.doneRefreshed": "{name} is done: {parts}",
  "web.import.doneToast.person": {
    one: "{n} person imported into {site}",
    other: "{n} people imported into {site}",
  },
  "web.import.doneToast.meter": {
    one: "{n} meter imported into {site}",
    other: "{n} meters imported into {site}",
  },
  "web.import.doneToast.pm": {
    one: "{n} PM imported into {site}, Switched off",
    other: "{n} PMs imported into {site}, Switched off",
  },
  "web.import.doneToast.work_order": {
    one: "{n} work order imported into {site}",
    other: "{n} work orders imported into {site}",
  },
  "web.import.by": "{who} · {when}",
  "web.import.nextPms": {
    one: "{n} PM came in Switched off. Open it to approve any safety text, then switch it on.",
    other:
      "{n} PMs came in Switched off. Open each one to approve any safety text, then switch it on.",
  },
  "web.import.code": "In Hum",
  "web.import.reportFailed": "This import didn’t load",
  "web.import.refused": "You can’t import at {site} any more",
  "web.import.refusedBody": "Only an Admin can. Your roles there changed.",
  "web.import.refusedFile": "Hum can’t take {file}",
  "web.import.again": "{file} can’t be imported again",
  "web.import.file.empty": "The file is empty.",
  "web.import.file.no_rows": "It has column names and no rows under them.",
  "web.import.file.excel":
    "It’s an Excel file. Save the sheet as CSV, then choose it again.",
  "web.import.file.not_text":
    "Hum can’t read its letters. Save it as CSV UTF-8, then choose it again.",
  "web.import.file.too_large":
    "It’s over 5 MB. Split it, then import each part.",
  "web.import.file.over_rows":
    "It has more than 2,001 filled rows, counting titles and column names. Take out any titles, or split it and import each part.",
  "web.import.file.too_many_columns":
    "It has more than 200 columns. Take out the ones you don’t need.",
  "web.import.file.bad_quote":
    "Row {row} has a quotation mark that doesn’t close, so Hum can’t tell where its cells end.",
  "web.import.file.several": "Choose one file at a time.",
  "web.import.file.unreadable":
    "The browser couldn’t open it. Choose it again.",
  "web.import.needsSourceId":
    "Choose a column that identifies each record so Hum can tell which ones are in another file or already here.",
  "web.import.needsId.location":
    "Locations came into {site} from an import before. Without a column that identifies each one, Hum can’t tell which are already here.",
  "web.import.needsId.asset":
    "Assets came into {site} from an import before. Without a column that identifies each one, Hum can’t tell which are already here.",
  "web.import.needsId.part":
    "Parts came into {site} from an import before. Without a column that identifies each one, Hum can’t tell which are already here.",
  "web.import.needsId.meter":
    "Meters came into {site} from an import before. Without a column that identifies each one, Hum can’t tell which are already here.",
  "web.import.needsId.pm":
    "PMs came into {site} from an import before. Without a column that identifies each one, Hum can’t tell which are already here.",
  "web.import.needsId.work_order":
    "Work orders came into {site} from an import before. Without a column that identifies each one, Hum can’t tell which are already here.",
  "web.import.broughtNoIds":
    "Import {batch} had no identifying column, so Hum can’t tell which of its records are in this file.",
  "web.import.identifiedBy":
    "Import {batch} used {column} to identify each record. Use it again, so nothing comes in twice.",
  "web.import.identifiedByGone":
    "Import {batch} used {heading} to identify each record, and the column chosen here was another one. Choose the one with the same numbers, so nothing comes in twice.",
  "web.import.unnamedColumn": "a column with no name",
  "web.import.from.systemOf": "Which system is {file} from?",
  "web.import.from.systemBody":
    "An old number only means the same record in files from one system.",
  "web.import.from.suggested":
    "Its columns match {name}, so Hum suggests that system. Two systems can have the same columns, so check it.",
  "web.import.from.severalFit":
    "Its columns match more than one earlier file, so Hum can’t tell. Say which system it’s from before you see what changes.",
  "web.import.from.noneFit":
    "Its columns don’t match an earlier file. Say which system it’s from before you see what changes.",
  "web.import.from.beside":
    "It came with {files}. Say if they’re from the same system, because two systems can use one old number for different records.",
  "web.import.from.fileOf": "{file} from {name}",
  "web.import.from.allOf": "all files from {name}",
  "web.import.from.allFiles": "All files from {name}",
  "web.import.from.allFilesBody":
    "Hum wasn’t told if these are from one system. Choose this if they are.",
  "web.import.from.alsoFrom": "With {files}",
  "web.import.from.fits": "Same columns as this file",
  "web.import.from.sameAs": "The same system as {files}",
  "web.import.from.another": "Another system, new to Hum",
  "web.import.from.anotherBody":
    "Its records come in as new. They aren’t matched to any in Hum.",
  "web.import.from.pair": "Is {file} from the same system as {files}?",
  "web.import.from.same.yes": "The same system",
  "web.import.from.same.yesBody":
    "An old number that is in both is one record.",
  "web.import.from.same.no": "A different system",
  "web.import.from.same.noBody":
    "An old number that is in both is two records.",
  "web.import.from.more": {
    one: "{files} and {n} more",
    other: "{files} and {n} more",
  },
  "web.import.from.continuesFile": "Continues {name}",
  "web.import.from.newAlone":
    "From a system new to Hum, apart from the other files",
  "web.import.from.newWith": "From a system new to Hum, the same as {files}",
  "web.import.from.asked": "Where each file is from",
  "web.import.from.notAsked":
    "{name} is from before Hum asked, so Hum doesn’t know if its files are from one system. Hum asks when you import a newer one.",
  "web.import.from.fix": "Change where it’s from",
  "web.import.from.askedAgain":
    "Imports here may have changed since, such as after an undo. Nothing was saved. Say again which system it’s from.",
  "web.import.from.disagree":
    "You said both that all files from {name} are one system and that they aren’t. Nothing was saved. Say again for each file.",
  "web.import.from.lostAnswers":
    "Imports here may have changed since, such as after an undo. Nothing was saved.",
  "web.import.from.newNumber":
    "Until now, files from this system used {heading} to identify each record, and none had {value}. Hum can’t tell a new record from another kind of number, so check that the column holds the same IDs.",
  "web.import.from.noneShared":
    "It shares no old number with {name}, and its columns are different. Say if it’s from another system.",
  "web.import.from.file": "File it continues",
  "web.import.from.wasColumn": "ID column until now",
  "web.import.from.newId": "Not in that system’s files yet",
  "web.import.reason.unsureSource":
    "{value} from {batch} has this old number. If it’s the same record, check which file this one continues.",
  "web.import.from.unclear": "Where is {file} from?",
  "web.import.from.checkColumn": "{file} needs its ID column checked",
  "web.import.from.oneColumn":
    "It needs another ID column checked too, and Hum takes one for each file. Leave one kind of record out, import the other, then choose the file again.",
  "web.import.from.say": "Say where it’s from",
  "web.import.from.check": "Check the ID column",
  "web.import.from.same": "Does {now} hold the same IDs as {was}?",
  "web.import.from.sameBody":
    "If the column only has a new name, Hum matches by its IDs. If it holds another kind of number, the wrong records would change.",
  "web.import.from.now": "ID column in {file}",
  "web.import.from.samples": "IDs in this file",
  "web.import.from.tick": "{now} holds the same IDs as {was}",
  "web.import.from.notYet":
    "Nothing is imported yet. You see every change first.",
  "web.import.from.confirm": "Confirm and see the changes",
  "web.import.from.cancel": "Cancel",
  "web.import.from.new": "From a system new to Hum",
  "web.import.from.sameIds": "{now} holds the IDs of {was}",
  "web.import.from.change": "Change where {file} is from",
  "web.import.from.lost": "Hum can’t use what you said about {files}",
  "web.import.from.again": "Choose again",
  "web.import.ref.row": "row {row}",
  "web.import.listTwo": "{first} and {last}",
  "web.import.listOr": "{rest} or {last}",
  "web.import.listMany": "{rest} and {last}",
  "web.import.reason.source_id_missing": "It has no old system number.",
  "web.import.reason.rows_differ":
    "Rows {rows} have the same old number and don’t say the same.",
  "web.import.reason.source_id_ambiguous":
    "Its old number matches {matches} in Hum.",
  "web.import.reason.extra_cells":
    "It has more cells than the file has columns.",
  "web.import.reason.name_missing": "It has no name.",
  "web.import.reason.over_limit": "{field} is longer than {limit} characters.",
  "web.import.reason.bad_date":
    "Hum can’t read “{value}” as a date. Write it as 2026-04-03.",
  "web.import.reason.location_missing": "It has no location.",
  "web.import.reason.unknown": "{field} “{value}” isn’t in the file or in Hum.",
  "web.import.reason.unknownLocation":
    "Location “{value}” isn’t in Hum. Import locations first.",
  "web.import.reason.blank": "{field} is blank.",
  "web.import.reason.invalid": "Hum can’t use “{value}” for {field}.",
  "web.import.reason.unreadable":
    "{field} holds only spaces or characters that don’t show. Write its text, or empty the cell.",
  "web.import.reason.conflict.last_done_on":
    "It was last done on {value}, and that isn’t one interval before First due.",
  "web.import.reason.conflict.last_done_reading":
    "It was last done at {value}, and the meter’s latest reading is lower.",
  "web.import.reason.conflict":
    "{field} “{value}” doesn’t agree with the rest of the record.",
  "web.import.reason.invalidPm": "{field}: {problem}",
  "web.import.reason.linkError":
    "{field} {record} has an error, so this record can’t come in.",
  "web.import.reason.linkLeftOut":
    "{field} “{name}” is left out, so this record can’t come in.",
  "web.import.reason.overMegabytes": "{field} is larger than {limit} MB.",
  "web.import.reason.ambiguous": "{field} “{value}” could be {matches}.",
  "web.import.reason.ambiguousInHum":
    "{field} “{value}” could be {matches}. If you mean one in Hum, use its Hum code.",
  "web.import.reason.onlyInHum":
    "{field} “{value}” only matches {match}, maybe from another system. If you mean it, use its Hum code.",
  "web.import.reason.onlyInHumMeter":
    "{field} “{value}” only matches {match}, maybe from another system. If you mean it, use its name in Hum.",
  "web.import.reason.onlyInRow":
    "{field} “{value}” only matches {match}, maybe from another system. If you mean it, import it, then use its Hum code.",
  "web.import.reason.parentLeftOut":
    "It goes under “{name}”, which you left out.",
  "web.import.reason.parent_error":
    "It goes under {parent}, which has an error.",
  "web.import.reason.parent_loop":
    "Its parent “{value}” sits under it, so neither has a place.",
  "web.import.reason.parent_retired": "Its parent “{value}” is Retired in Hum.",
  "web.import.reason.parent_elsewhere":
    "Its parent “{value}” is at another location.",
  "web.import.reason.differs": "Hum’s stays: {differences}.",
  "web.import.reason.no_change": "Hum already has the same values.",
  "web.import.reason.fileChanges": "The file changes {changes}.",
  "web.import.reason.change": "{field} from {hum} to {file}",
  "web.import.reason.revived":
    "It comes back into everyday lists. An undone import had kept it.",
  "web.import.reason.revivedChanges":
    "It comes back into everyday lists. An undone import had kept it. The file changes {changes}.",
  "web.import.reason.missing": "It’s only in Hum, and it’s left alone.",
  "web.import.reason.missingHidden":
    "An undone import kept it, out of everyday lists. It’s left alone.",
  "web.import.reason.edited":
    "{who} edited it in Hum, so Hum’s stays: {differences}.",
  "web.import.reason.editedSame":
    "{who} edited it in Hum. It says the same as the file.",
  "web.import.reason.editor.person": "Someone",
  "web.import.reason.editor.proposal": "An accepted proposal",
  "web.import.reason.editor.agent": "An agent",
  "web.import.reason.editor.integration": "An integration",
  "web.import.reason.editor.automation_rule": "An automation rule",
  "web.import.reason.editor.sensor_feed": "A sensor feed",
  "web.import.reason.editor.hum": "Hum",
  "web.import.reason.child_elsewhere":
    "{value} sits under it and stays where it is, so it can’t move without it.",
  "web.import.reason.difference":
    "{field} is {hum} in Hum and {file} in the file",
  "web.import.reason.differenceText": "{field} isn’t the same text as in Hum",
  "web.import.undo.action": "Undo {name}",
  "web.import.undo.first": "Undo {name} first",
  "web.import.undo.title": "Undo {name}?",
  "web.import.undo.checking": "Checking",
  "web.import.undo.undoing": "Undoing",
  "web.import.undo.keep": "Keep it",
  "web.import.undo.close": "Close",
  "web.import.undo.note":
    "Hum is undoing it. If anything fails, it all stays in.",
  "web.import.undo.goes.location": {
    one: "{n} location goes, with any change made to it since.",
    other: "{n} locations go, with any changes made to them since.",
  },
  "web.import.undo.goes.asset": {
    one: "{n} asset goes, with any change made to it since.",
    other: "{n} assets go, with any changes made to them since.",
  },
  "web.import.undo.goes.part": {
    one: "{n} part goes, with its opening stock and any change made to it since.",
    other:
      "{n} parts go, with their opening stock and any changes made to them since.",
  },
  "web.import.undo.goes.person": {
    one: "{n} person goes, with any change made to them since.",
    other: "{n} people go, with any changes made to them since.",
  },
  "web.import.undo.goes.meter": {
    one: "{n} meter goes, with its first reading and any change made to it since.",
    other:
      "{n} meters go, with their first readings and any changes made to them since.",
  },
  "web.import.undo.goes.pm": {
    one: "{n} PM goes, with its safety text and any change made to it since.",
    other:
      "{n} PMs go, with their safety text and any changes made to them since.",
  },
  "web.import.undo.goes.work_order": {
    one: "{n} work order goes, with any change made to it since.",
    other: "{n} work orders go, with any changes made to them since.",
  },
  "web.import.undo.retired": {
    one: "{n} Retired asset stays, so its history isn’t lost.",
    other: "{n} Retired assets stay, so their history isn’t lost.",
  },
  "web.import.undo.locationsStay": {
    one: "{n} location stays, because a Retired asset sits under it.",
    other: "{n} locations stay, because a Retired asset sits under them.",
  },
  "web.import.undo.on.mixed": {
    one: "On {n} imported record",
    other: "On {n} imported records",
  },
  "web.import.undo.fix.meter":
    "Nothing has changed. To fix a mistake, open the meter on its asset and change it there.",
  "web.import.undo.fix.pm":
    "Nothing has changed. To fix a mistake, open the PM and change it there.",
  "web.import.undo.fix.several":
    "Move or remove what depends on these records, then try again.",
  "web.import.undo.fix.mixedUnchanged":
    "Nothing has changed. Move or remove what depends on these assets and locations, then try again.",
  "web.import.undo.linked": {
    one: "{n} asset stays, because a Retired asset sits under it.",
    other: "{n} assets stay, because a Retired asset sits under them.",
  },
  "web.import.undo.invited": {
    one: "{n} person stays, because they were invited or signed in since.",
    other: "{n} people stay, because they were invited or signed in since.",
  },
  "web.import.undo.cancelled": {
    one: "{n} Cancelled work order stays, so its history isn’t lost.",
    other: "{n} Cancelled work orders stay, so their history isn’t lost.",
  },
  "web.import.undo.linkedWork": {
    one: "{n} record stays, because a Cancelled work order or a Retired asset leads to it.",
    other:
      "{n} records stay, because a Cancelled work order or a Retired asset leads to them.",
  },
  "web.import.undo.hiddenWork":
    "What stays is hidden from everyday lists, except people and parts.",
  "web.import.undo.hidden": "What stays is hidden from everyday lists.",
  "web.import.undo.changedBody": "Here is what undoing it does now.",
  "web.import.undo.lost":
    "Hum didn’t answer, so it may or may not be undone. Try again: it can’t be undone twice.",
  "web.import.undo.checkFailed":
    "Hum couldn’t check what depends on {name}. Nothing has changed.",
  "web.import.undo.afterRestore":
    "Hum was restored from an export since {name}, so this import can’t be undone.",
  "web.import.undo.restore": {
    one: "{n} refreshed record goes back to its old values.",
    other: "{n} refreshed records go back to their old values.",
  },
  "web.import.undo.restored": {
    one: "{n} refreshed record went back to its old values.",
    other: "{n} refreshed records went back to their old values.",
  },
  "web.import.undo.leaveEdited": {
    one: "{n} refreshed record stays as it is because it changed in Hum since the import.",
    other:
      "{n} refreshed records stay as they are because they changed in Hum since the import.",
  },
  "web.import.undo.leftEdited": {
    one: "{n} refreshed record stayed as it was because it changed in Hum after the import.",
    other:
      "{n} refreshed records stayed as they were because they changed in Hum after the import.",
  },
  "web.import.undo.hiddenRetired":
    "Retired assets and the records kept with them are hidden from everyday lists.",
  "web.import.undo.removed": {
    one: "Hum removed {n} record the import added.",
    other: "Hum removed {n} records the import added.",
  },
  "web.import.undo.blocked": "{name} can’t be undone",
  "web.import.undo.depends": "These records depend on the import.",
  "web.import.undo.blockedIntro": "These were made since and depend on it.",
  "web.import.undo.on.location": {
    one: "On {n} imported location",
    other: "On {n} imported locations",
  },
  "web.import.undo.on.asset": {
    one: "On {n} imported asset",
    other: "On {n} imported assets",
  },
  "web.import.undo.on.part": {
    one: "On {n} imported part",
    other: "On {n} imported parts",
  },
  "web.import.undo.on.person": {
    one: "On {n} imported person",
    other: "On {n} imported people",
  },
  "web.import.undo.on.meter": {
    one: "On {n} imported meter",
    other: "On {n} imported meters",
  },
  "web.import.undo.on.pm": {
    one: "On {n} imported PM",
    other: "On {n} imported PMs",
  },
  "web.import.undo.on.work_order": {
    one: "On {n} imported work order",
    other: "On {n} imported work orders",
  },
  "web.import.undo.made.work_order": {
    one: "{n} work order",
    other: "{n} work orders",
  },
  "web.import.undo.made.pm": {
    one: "{n} PM",
    other: "{n} PMs",
  },
  "web.import.undo.made.asset": {
    one: "{n} asset",
    other: "{n} assets",
  },
  "web.import.undo.made.location": {
    one: "{n} location",
    other: "{n} locations",
  },
  "web.import.undo.made.request": {
    one: "{n} request",
    other: "{n} requests",
  },
  "web.import.undo.made.equipment_flag": {
    one: "{n} equipment flag",
    other: "{n} equipment flags",
  },
  "web.import.undo.made.document": {
    one: "{n} document",
    other: "{n} documents",
  },
  "web.import.undo.made.meter": {
    one: "{n} meter",
    other: "{n} meters",
  },
  "web.import.undo.made.machine_signal": {
    one: "{n} machine signal",
    other: "{n} machine signals",
  },
  "web.import.undo.made.meter_reading": {
    one: "{n} meter reading",
    other: "{n} meter readings",
  },
  "web.import.undo.made.meter_decision": {
    one: "{n} meter rollover or replacement",
    other: "{n} meter rollovers or replacements",
  },
  "web.import.undo.made.pm_cycle_outcome": {
    one: "{n} PM cycle recorded",
    other: "{n} PM cycles recorded",
  },
  "web.import.undo.made.asset_downtime": {
    one: "{n} downtime record",
    other: "{n} downtime records",
  },
  "web.import.undo.made.comment": {
    one: "{n} comment",
    other: "{n} comments",
  },
  "web.import.undo.made.asset_part": {
    one: "{n} spare part listed",
    other: "{n} spare parts listed",
  },
  "web.import.undo.made.part_movement": {
    one: "{n} part movement",
    other: "{n} part movements",
  },
  "web.import.undo.made.part_opening_balance": {
    one: "{n} opening stock entry",
    other: "{n} opening stock entries",
  },
  "web.import.undo.made.part_bin": {
    one: "{n} bin placement",
    other: "{n} bin placements",
  },
  "web.import.undo.made.part_transfer": {
    one: "{n} part transfer",
    other: "{n} part transfers",
  },
  "web.import.undo.made.part_count": {
    one: "{n} stock count",
    other: "{n} stock counts",
  },
  "web.import.undo.made.part_vendor": {
    one: "{n} vendor for a part",
    other: "{n} vendors for parts",
  },
  "web.import.undo.made.part_stock_target": {
    one: "{n} minimum and maximum",
    other: "{n} minimums and maximums",
  },
  "web.import.undo.made.purchase": {
    one: "{n} purchase",
    other: "{n} purchases",
  },
  "web.import.undo.made.serial_spare_repair": {
    one: "{n} spare repair",
    other: "{n} spare repairs",
  },
  "web.import.undo.made.pm_ai_draft": {
    one: "{n} PM draft",
    other: "{n} PM drafts",
  },
  "web.import.undo.made.agent_proposal": {
    one: "{n} agent proposal waiting",
    other: "{n} agent proposals waiting",
  },
  "web.import.undo.made.approval_rule": {
    one: "{n} approval rule",
    other: "{n} approval rules",
  },
  "web.import.undo.made.pm_coverage_exception": {
    one: "{n} PM coverage exception",
    other: "{n} PM coverage exceptions",
  },
  "web.import.undo.made.person_use": {
    one: "{n} other record that names them",
    other: "{n} other records that name them",
  },
  "web.import.undo.made.work_order_use": {
    one: "Work or notes on {n} imported work order",
    other: "Work or notes on {n} imported work orders",
  },
  "web.import.undo.more": {
    one: "And {n} more",
    other: "And {n} more",
  },
  "web.import.undo.fix.location":
    "Nothing has changed. To fix a mistake, open the location and change it there.",
  "web.import.undo.fix.asset":
    "Nothing has changed. To fix a mistake, open the asset and change it there, or retire it.",
  "web.import.undo.fix.part":
    "Nothing has changed. To fix a mistake, open the part and change it there.",
  "web.import.undo.fix.person":
    "Nothing has changed. To fix a mistake, open People & roles and change the person there.",
  "web.import.undo.fix.work_order":
    "Nothing has changed. To fix a mistake, open the work order and change it there, or cancel it.",
  "web.import.undo.done": "{name} is undone.",
  "web.import.undo.toast": "{name} is undone",
  "web.import.undo.by": "Undone by {who} · {when}",
  "web.import.undo.importedBy": "Imported by {who} · {when}",
  "web.import.undo.gone": "Everything it brought in is gone from {site}.",
  "web.import.undo.kept": "Still in {site}, hidden from everyday lists",
  "web.import.undo.why.retired": "Retired",
  "web.import.undo.why.linked": "A Retired asset sits under it",
  "web.import.undo.why.invited": "Invited or signed in since",
  "web.import.undo.why.cancelled": "Cancelled",
  "web.import.undo.why.linkedWork":
    "A Cancelled work order or a Retired asset leads to it",
  "web.import.undo.stayed": "Still in {site}",
  "web.import.reason.kept_undone":
    "Hum kept {value} when its import was undone, so it can’t come in again.",
  "web.import.blank": "blank",
  "web.import.files.title": "Photos and documents",
  "web.import.files.add": "Add photos and documents",
  "web.import.files.addMissing": "Add them",
  "web.import.files.folder": "Choose a folder",
  "web.import.files.zip": "Choose a zip",
  "web.import.files.sending": {
    one: "Sending {sent} of {n} file",
    other: "Sending {sent} of {n} files",
  },
  "web.import.files.sent": {
    one: "{n} file or zip added",
    other: "{n} files or zips added",
  },
  "web.import.files.notSent": {
    one: "{n} file wasn’t sent",
    other: "{n} files weren’t sent",
  },
  "web.import.files.remove": "Remove them",
  "web.import.files.retry": "Send again",
  "web.import.files.leaveOut": "Go on without them",
  "web.import.files.waiting": "Photos and documents are still being sent.",
  "web.import.files.unsent":
    "Some photos and documents weren’t sent. Send them again or go on without them.",
  "web.import.files.problem.no_connection":
    "Hum couldn’t be reached, or a file changed after you chose it.",
  "web.import.files.problem.failed": "Something went wrong in Hum.",
  "web.import.files.problem.gone":
    "Hum no longer has the files you added. They’re still on this computer.",
  "web.import.files.problem.too_large":
    "One import takes up to 10,000 photos and documents, and 1 GB of them.",
  "web.import.files.problem.full":
    "Other imports are using all the room Hum has for files. Try again in a few minutes.",
  "web.import.files.problem.unreadable": "Hum can’t open this zip.",
  "web.import.files.comeIn": {
    one: "{n} photo or document comes in with its record.",
    other: "{n} photos and documents come in with their records.",
  },
  "web.import.files.dialogMissing": {
    one: "{n} file named in a file wasn’t supplied.",
    other: "{n} files named in a file weren’t supplied.",
  },
  "web.import.files.line.matched": {
    one: "{n} matched to a record",
    other: "{n} matched to a record",
  },
  "web.import.files.line.missing": {
    one: "{n} named in a file, not supplied",
    other: "{n} named in a file, not supplied",
  },
  "web.import.files.line.leftOut": "Files left out",
  "web.import.files.line.extra": {
    one: "{n} supplied, not named in any file",
    other: "{n} supplied, not named in any file",
  },
  "web.import.files.line.ambiguous": {
    one: "{n} name used twice",
    other: "{n} names used twice",
  },
  "web.import.files.line.links": {
    one: "{n} link to the old system",
    other: "{n} links to the old system",
  },
  "web.import.files.line.rejected": {
    one: "{n} too large or of a kind Hum doesn’t take",
    other: "{n} too large or of a kind Hum doesn’t take",
  },
  "web.import.files.note.extra": "They aren’t kept.",
  "web.import.files.note.ambiguous":
    "Two supplied files share a name, so Hum can’t tell which one is meant. Neither is kept.",
  "web.import.files.note.links":
    "A web address isn’t a file. The address stays in this report only.",
  "web.import.files.note.rejected":
    "This site takes photos and documents up to {size} each.",
  "web.import.files.why.file_too_large": "Too large, {size}",
  "web.import.files.why.empty": "Empty",
  "web.import.files.why.unsupported": "Not a kind Hum takes",
  "web.import.files.why.unreadable": "Can’t be read",
  "web.import.files.why.invalid": "Not a file name Hum takes",
  "web.import.undo.removeAddedFiles": {
    one: "{n} photo or document this import added will be removed.",
    other: "{n} photos and documents this import added will be removed.",
  },
  "web.import.undo.existingFilesStay": "Files already on the records stay.",
  "web.import.ai.mark": "AI",
  "web.import.ai.sentTo":
    "This starts when you choose files. Hum shows what the AI proposes, and nothing counts until you confirm it.",
  "web.import.ai.askSends":
    "The import report can ask for a summary automatically. For that summary, and when you use Ask Hum, {provider} gets only the kind of question and Hum’s fixed category names. It doesn’t get your words or anything from your files.",
  "web.import.ai.settings": "AI settings",
  "web.import.ai.again": "Try again",
  "web.import.ai.waiting":
    "Asking {provider} what these files hold. You can match them by hand meanwhile.",
  "web.import.ai.arrived": {
    one: "The AI’s proposals are in. {n} column needs a look.",
    other: "The AI’s proposals are in. {n} columns need a look.",
  },
  "web.import.ai.arrivedHolds":
    "The AI’s proposals are in. Say what each file holds first.",
  "web.import.ai.offTitle": "Import matching is off",
  "web.import.ai.offBody":
    "Hum shows no proposals. You match the rest by hand.",
  "web.import.ai.changedTitle": "Nothing was sent",
  "web.import.ai.changedBody":
    "AI settings changed after you chose these files. Match them by hand, or choose them again to see what would be sent.",
  "web.import.ai.nothingBody":
    "Hum knows none of these headings, so it had nothing to ask {provider}. Match the columns by hand.",
  "web.import.ai.preparedBody":
    "Hum couldn’t ask {provider} about these files. Match the columns by hand.",
  "web.import.ai.savedBody":
    "Saved matches these files use were changed or deleted, so Hum didn’t ask {provider}. Match the columns by hand.",
  "web.import.ai.downTitle": "No proposals came back",
  "web.import.ai.downBody":
    "What you decided stays. Match the rest by hand, or ask {provider} again.",
  "web.import.ai.misfitTitle": "The AI’s proposals no longer fit these files",
  "web.import.ai.misfitBody":
    "Nothing was imported, and what you decided stays. Ask {provider} again so the audit trail can say what became of its proposals.",
  "web.import.ai.unrecordedTitle":
    "The audit trail won’t say what became of the AI’s proposals",
  "web.import.ai.unrecordedBody":
    "They no longer fit these files. Go back to ask again, or import without that record.",
  "web.import.ai.unrecordedWaiting":
    "They no longer fit these files, and Hum is still asking again. Go back and wait, or import without that record.",
  "web.import.ai.unrecordedConfirm": "Import without that record",
  "web.import.ai.needs_a_look": "Needs a look",
  "web.import.ai.cant_place": "Can’t place",
  "web.import.ai.by_hand": "For you to match",
  "web.import.ai.records": { one: "{n} record", other: "{n} records" },
  "web.import.ai.position": "{n} of {total}",
  "web.import.ai.previous": "Previous question",
  "web.import.ai.next": "Next question",
  "web.import.ai.useAs": "Use {column} as {field}",
  "web.import.ai.useAsBoth": "Use {column} as {first} and as {second}",
  "web.import.ai.kindField": "{kind} · {field}",
  "web.import.ai.chooseFor": "What does {column} hold?",
  "web.import.ai.readAs": "Read {file} as {kind}",
  "web.import.ai.readAsBoth": "Read {file} as {first} and {second}",
  "web.import.ai.holds": {
    one: "{file} holds {n} kind of record",
    other: "{file} holds {n} kinds of record",
  },
  "web.import.ai.splitWhy":
    "Every filled cell under {column} is a word for a kind of record. Hum found this itself.",
  "web.import.ai.splitBlank": "Say what the blank rows are.",
  "web.import.ai.system": "It may come from {name}.",
  "web.import.ai.cantHold": "Hum can’t tell what this file holds.",
  "web.import.ai.why.cant_place":
    "Hum has no field to propose for this column.",
  "web.import.ai.why.rejected":
    "You rejected what the AI proposed. This column still needs a field, or leave it out.",
  "web.import.ai.why.procedure":
    "This looks like steps, a checklist or safety text. The AI never proposes anything for those, and the column wasn’t sent. Match it yourself.",
  "web.import.ai.why.unreadable":
    "Hum doesn’t know this heading, so it wasn’t sent. Match it yourself.",
  "web.import.ai.why.taken": "{field} is filled by {column} already.",
  "web.import.ai.fieldFor": "Field for {column}",
  "web.import.ai.proposed": "Proposed by Hum",
  "web.import.ai.moreValues": {
    one: "and {n} more value",
    other: "and {n} more values",
  },
  "web.import.ai.emptyColumn": "Every cell in this column is blank.",
  "web.import.ai.edit": "Edit",
  "web.import.ai.reject": "Reject",
  "web.import.ai.undo": "Undo",
  "web.import.ai.saidField": "{column} is {field}.",
  "web.import.ai.saidLeftOut": "{column} is left out.",
  "web.import.ai.saidHolds": "{file} is read as {kinds}.",
  "web.import.ai.saidRejected": "Proposal for {column} rejected.",
  "web.import.ai.saidUndone": "Undone.",
  "web.import.ai.saidValues": "The values in {column} are matched.",
  "web.import.ai.saidRule": "Name contains “{words}” means {type}.",
  "web.import.ai.saidParents": {
    one: "{n} asset goes under another.",
    other: "{n} assets go under another.",
  },
  "web.import.ai.parentsProposal": "the hierarchy",
  "web.import.ai.ruleSource":
    "The AI saw no asset names, only equipment words from Hum’s own list. Hum checks every name in the file itself.",
  "web.import.assets.title": "Asset types and hierarchy",
  "web.import.assets.types": "Asset types",
  "web.import.assets.type": "Asset type",
  "web.import.assets.asset": "Asset",
  "web.import.assets.assets": "Assets",
  "web.import.assets.rule": "Name contains “{words}” means {type}",
  "web.import.assets.words": "Words in the name",
  "web.import.assets.ruleFor": "Asset type for “{words}”",
  "web.import.assets.chooseType": "Choose a type",
  "web.import.assets.addRule": "Add a rule",
  "web.import.assets.removeRule": "Remove the rule for “{words}”",
  "web.import.assets.noType": "No type",
  "web.import.assets.showAll": "Show all {n}",
  "web.import.assets.shownOf":
    "The first {shown} of {n} are listed. A rule reaches them all.",
  "web.import.assets.noRule": {
    one: "{n} asset has no rule",
    other: "{n} assets have no rule",
  },
  "web.import.assets.typed": {
    one: "{file}: {n} asset has no type yet. It can come in without one.",
    other: "{file}: {n} assets have no type yet. They can come in without one.",
  },
  "web.import.assets.allTyped": "{file}: every asset has its type decided.",
  "web.import.assets.onlyNew":
    "Only new assets get a type or a place under another. Each new asset also gets its type’s default PMs, switched off.",
  "web.import.assets.editTypes": "Set asset types",
  "web.import.assets.clash": {
    one: "{n} asset fits two types",
    other: "{n} assets fit two types",
  },
  "web.import.assets.clashOf": {
    one: "{n} asset fits both {first} and {second}",
    other: "{n} assets fit both {first} and {second}",
  },
  "web.import.assets.clashBody": "Choose one type for each.",
  "web.import.assets.typesFailed":
    "The asset types didn’t load, so you can’t choose another now.",
  "web.import.assets.problem.words": "Give each rule words to look for.",
  "web.import.assets.problem.type": "Choose a type for each rule.",
  "web.import.assets.problem.twice": "Two rules look for the same words.",
  "web.import.assets.confirmTypes": "Confirm asset types",
  "web.import.assets.parents": {
    one: "{n} asset looks like it sits under another",
    other: "{n} assets look like they sit under another",
  },
  "web.import.assets.under": "Under",
  "web.import.assets.underFor": "What {asset} is under",
  "web.import.assets.noParent": "No parent",
  "web.import.assets.placed": {
    one: "{file}: {n} asset goes under another.",
    other: "{file}: {n} assets go under another.",
  },
  "web.import.assets.seeParents": "See the hierarchy",
  "web.import.assets.clearParents": "Clear the hierarchy",
  "web.import.assets.severalParents": {
    one: "{n} asset has this name",
    other:
      "{n} assets have this name, so what sits under it stays in Errors until you choose",
  },
  "web.import.assets.row": "{name} · row {row}",
  "web.import.reason.typeUnclear": "Its name fits {types}. Choose one type.",
  "web.import.reason.typeUnusable":
    "New assets can’t take the type {value} here. It is archived, or it needs details this import can’t give.",
  "web.import.reason.typeUnknown":
    "Its asset type isn’t in Hum any more. Choose another.",
  "web.import.ask.scope": "This import",
  "web.import.ask.placeholder": "Ask about this import",
  "web.import.ask.note":
    "{provider} gets only what kind of question it is, never your words or anything from your files. Hum counts the records itself and changes nothing.",
  "web.import.ask.starter.all": "What will come in?",
  "web.import.ask.starter.error": "Which rows have errors, and why?",
  "web.import.ask.starter.skipped": "What was skipped, and why?",
  "web.import.ask.starter.decide": "What is left for me to decide?",
  "web.import.ask.waiting": "Asking {provider}",
  "web.import.ask.results": "In this answer",
  "web.import.ask.state.blocked": "Waiting for another record",
  "web.import.ask.state.missing": "Missing something",
  "web.import.ask.none": "{name}: none.",
  "web.import.ask.unsupported":
    "Hum can’t answer that about this import. Ask what comes in, what has errors, or what is left to decide.",
  "web.import.ask.changed":
    "This import changed since you asked, so Hum hid the answer.",
  "web.import.ask.off":
    "Ask Hum or import matching is off at this site. Your files and choices are still here.",
  "web.import.ask.undone": "This import was undone.",
  "web.import.ask.failed": "No answer came back.",
  "web.import.summary.title": "Summary",
  "web.import.summary.by": "Written by Hum",
  "web.import.summary.in": "Came in: {parts}.",
  "web.import.summary.none": "Nothing came in.",
  "web.import.summary.out": "Didn’t come in: {parts}.",
  "web.import.summary.needs": "Needs a person: {parts}.",
  "web.import.summary.people": {
    one: "{n} person not invited",
    other: "{n} people not invited",
  },
  "web.import.summary.pms": {
    one: "{n} PM switched off",
    other: "{n} PMs switched off",
  },
  "web.import.summary.waiting": "Asking {provider} for a summary.",
  "web.import.ai.sentTitle": "What went to {provider}",
  "web.import.ai.sentBody":
    "Only these columns. No other heading went, and no file or sheet name.",
  "web.import.ai.sentSheet": "{file}: {headings}",
  "web.import.leave":
    "This file isn’t imported yet. Leaving drops it and the choices you made for {site}.",
  "web.workOrderApproval.waiting": "Waiting for approval",
  "web.workOrderApproval.startedBefore": "Started before approval",
  "web.workOrderApproval.waitingFrom": "Waiting for approval from {who}",
  "web.workOrderApproval.anyRole": "any {role}",
  "web.workOrderApproval.anyRoleFirst": "Any {role}",
  "web.workOrderApproval.short": "Approval",
  "web.workOrderApproval.check": "Approval",
  "web.workOrderApproval.since": "Waiting for {who} since {day}.",
  "web.workOrderApproval.sinceBackup":
    "Waiting for {who} since {day}. {backup} is the backup.",
  "web.workOrderApproval.approvedMark": "Approved",
  "web.workOrderApproval.rejectedMark": "Rejected",
  "web.workOrderApproval.rejectedLine":
    "Rejected. Submit it again to ask for a new decision.",
  "web.workOrderApproval.heldRejected":
    "Can’t start yet. {who} rejected this, and it has to be approved first.",
  "web.workOrderApproval.review": "Review",
  "web.workOrderApproval.rejectedBy": "Rejected by {who}",
  "web.workOrderApproval.quoted": "“{reason}”",
  "web.workOrderApproval.whatNext":
    "Change the work order and submit it again, or cancel it. It can’t start until it is approved.",
  "web.workOrderApproval.carriesOn":
    "Work had already started, so it carries on.",
  "web.workOrderApproval.submitAgain": "Submit again",
  "web.workOrderApproval.submitting": "Submitting…",
  "web.workOrderApproval.nothingChanged":
    "Nothing has changed since it was rejected",
  "web.workOrderApproval.cancelOrder": "Cancel work order",
  "web.workOrderApproval.asked":
    "Submitted again. Hum asked for a new decision.",
  "web.workOrderApproval.notNeeded":
    "No rule asks about this any more, so it doesn’t need approval.",
  "web.workOrderApproval.submitUnknown":
    "Not sent. Hum doesn’t know if this was recorded. The work order was read again.",
  "web.workOrderApproval.submitMoved":
    "This approval changed before you submitted it. This is how it stands now.",
  "web.workOrderApproval.submitRefused":
    "You can’t submit this work order again.",
  "web.workOrderApproval.nobody":
    "Nobody can decide this one. An Admin has to reassign it.",
  "web.workOrderApproval.held":
    "Can’t start yet. This is waiting for approval from {who}.",
  "web.workOrderApproval.heldNobody":
    "Can’t start yet. This is waiting for approval. Nobody can decide this one. An Admin has to reassign it.",
  "web.workOrderApproval.heldUnsaid":
    "Can’t start yet. This is waiting for approval.",
  "web.workOrderApproval.heldPermitToo": "{reason} 1 more check stops it too.",
  "web.workOrderApproval.refusedFrom":
    "This work order is waiting for approval from {who}.",
  "web.workOrderApproval.refused": "This work order is waiting for approval.",
  "web.workOrderApproval.refusedRejected":
    "This work order was rejected. It can’t start until it is approved.",
  "web.workOrderApproval.emergencyBefore":
    "Emergency work doesn’t wait. {who} is asked, and decides when they can.",
  "web.workOrderApproval.emergencyAfter":
    "Emergency work doesn’t wait. {who} still decides, and either answer goes on the record. Work carries on.",
  "web.workOrderApproval.emergencyNobody":
    "Emergency work doesn’t wait. Nobody can decide this one. An Admin has to reassign it.",
  "web.workOrderApproval.because.every": "A rule covers every work order here",
  "web.workOrderApproval.because.type": "{type} work",
  "web.workOrderApproval.because.place": "Work on {place}",
  "web.workOrderApproval.because.cost": "Over {amount}",
  "web.workOrderApproval.because.typePlace": "{type} work on {place}",
  "web.workOrderApproval.because.typeCost": "{type} work over {amount}",
  "web.workOrderApproval.because.placeCost": "Work on {place} over {amount}",
  "web.workOrderApproval.because.typePlaceCost":
    "{type} work on {place} over {amount}",
  "web.workOrderApproval.asks":
    "{because}, so saving asks {who} to approve it before work starts.",
  "web.workOrderApproval.asksStarted":
    "{because}, so saving asks {who} to approve it. The work carries on.",
  "web.workOrderApproval.asksEmergency":
    "{because}, so saving asks {who} to approve it. Emergency work doesn’t wait.",
  "web.workOrderApproval.asksNobody":
    "{because}, so saving asks for an approval. Nobody can decide it until an Admin chooses someone.",
  "web.approvals.title": "Approvals",
  "web.approvals.intro": "Work orders at {site} that wait for your answer.",
  "web.approvals.introEveryone":
    "Work orders at {site} that wait for approval.",
  "web.approvals.waitingFor": "Waiting for:",
  "web.approvals.me": "me",
  "web.approvals.everyone": "everyone",
  "web.approvals.none": "Nothing is waiting for your approval",
  "web.approvals.noneAnyone": "Nothing is waiting for approval",
  "web.approvals.queueFailed": "Couldn’t load the approvals",
  "web.approvals.itemFailed": "Couldn’t load this approval",
  "web.approvals.itemFailedBody":
    "Nothing was sent. The other approvals are still in the list.",
  "web.approvals.noEstimate": "No estimate",
  "web.approvals.approved": "Approved",
  "web.approvals.rejected": "Rejected",
  "web.approvals.askedBy": "Asked by {name}",
  "web.approvals.raisedByPm": "Raised by the PM {name}",
  "web.approvals.raisedBy": "Raised by {name}",
  "web.approvals.raisedByHum": "Raised by Hum",
  "web.approvals.emergencyStarted": "Emergency, already started",
  "web.approvals.alreadyStarted": "Already started",
  "web.approvals.waitsFor": "Waits for {who}",
  "web.approvals.waitsForNobody": "Nobody can decide this one",
  "web.approvals.either": "{first} or {second}",
  "web.approvals.openOrder": "Open work order",
  "web.approvals.facts": "The facts",
  "web.approvals.reservedParts": "Reserved parts",
  "web.approvals.labourHours": "Labour hours",
  "web.approvals.finishBy": "Finish by",
  "web.approvals.partsUnpriced": {
    one: "{count} part, no price",
    other: "{count} parts, no price",
  },
  "web.approvals.partsSomeUnpriced": {
    one: "{amount}, and {count} part with no price",
    other: "{amount}, and {count} parts with no price",
  },
  "web.approvals.why": "Why it’s needed",
  "web.approvals.noDescription": "No description",
  "web.approvals.priority": "Priority {p}",
  "web.approvals.whyAsked": "Why you’re asked",
  "web.approvals.about": "About this approval",
  "web.approvals.rule": "Rule",
  "web.approvals.matched": "Matched",
  "web.approvals.matchedCost": "Estimated cost was {amount}, over {limit}",
  "web.approvals.matchedPlace": "{name}, under {place}",
  "web.approvals.beforeStart": "Before it can start",
  "web.approvals.asked": "Asked",
  "web.approvals.approver": "Approver",
  "web.approvals.backup": "Backup",
  "web.approvals.untilYou": "Nobody can start this until you approve it.",
  "web.approvals.untilYouOr":
    "Nobody can start this until you or {who} approve it.",
  "web.approvals.nobodyStartsUntil":
    "Nobody can start this until {who} approves it.",
  "web.approvals.startedFoot":
    "Work has started and carries on. Your answer goes on the record.",
  "web.approvals.emergencyFoot":
    "Emergency work doesn’t wait. Your answer goes on the record.",
  "web.approvals.own": "You asked for this yourself. The record will show it.",
  "web.approvals.ownBarred": "You asked for this, so {who} decides.",
  "web.approvals.anyRole": "Any {role}",
  "web.approvals.anotherRole": "another {role}",
  "web.approvals.decidesThis": "{who} decides this one.",
  "web.approvals.approve": "Approve",
  "web.approvals.approving": "Approving…",
  "web.approvals.rejectOpen": "Reject…",
  "web.approvals.next": "Next approval",
  "web.approvals.at": "at {time}",
  "web.approvals.on": "on {time}",
  "web.approvals.today": "today, {time}",
  "web.approvals.youApproved": "You approved this {when}",
  "web.approvals.youRejected": "You rejected this {when}",
  "web.approvals.theyApproved": "{who} approved this {when}",
  "web.approvals.theyRejected": "{who} rejected this {when}",
  "web.approvals.asBackup": "{who} is the backup approver.",
  "web.approvals.asApprover": "{who} is the approver.",
  "web.approvals.quoted": "“{reason}”",
  "web.approvals.brief": "Brief",
  "web.approvals.costInAll": "{amount} in all",
  "web.approvals.costInParts": "{amount} in parts",
  "web.approvals.timeAndCost": "{time}, {cost}",
  "web.approvals.unsent":
    "What you typed wasn’t sent. You can copy it before you go on.",
  "web.approvals.copyReason": "Copy my reason",
  "web.approvals.lost": "You can’t decide this approval any more",
  "web.approvals.lostBody":
    "It moved to someone else, or your access changed. Nothing was sent.",
  "web.approvals.lostRefused":
    "It moved to someone else, or your access changed. Your answer wasn’t recorded.",
  "web.approvals.lostUnknown":
    "It moved to someone else, or your access changed. Hum doesn’t know if this was recorded.",
  "web.approvals.unknown": "Not sent. Hum doesn’t know if this was recorded.",
  "web.approvals.notRecorded": "Your answer wasn’t recorded.",
  "web.approvals.checkAgain": "Check again",
  "web.approvals.checking": "Checking…",
  "web.approvals.offline":
    "You can read this. Approving and rejecting need a connection, so nobody decides on old facts.",
  "web.approvals.lateUnknown":
    "Hum doesn’t know if your answer on “{title}” was recorded. Open it again in Approvals.",
  "web.approvals.lateRefused":
    "Your answer on “{title}” wasn’t recorded. Open it again in Approvals.",
  "web.approvals.ended.title": "This approval has ended",
  "web.approvals.ended.cancelledBy": "{who} cancelled the work order {when}.",
  "web.approvals.ended.cancelled": "The work order was cancelled {when}.",
  "web.approvals.ended.ruleOffBy":
    "{who} switched off the rule “{rule}” {when}.",
  "web.approvals.ended.ruleOff": "The rule “{rule}” was switched off {when}.",
  "web.approvals.ended.ruleRemovedBy":
    "{who} removed the rule “{rule}” {when}.",
  "web.approvals.ended.ruleRemoved": "The rule “{rule}” was removed {when}.",
  "web.approvals.ended.siteOffBy":
    "{who} switched off approvals at this site {when}.",
  "web.approvals.ended.siteOff":
    "Approvals at this site were switched off {when}.",
  "web.approvals.ended.replaced":
    "Another rule asks about this work order now.",
  "web.approvals.ended.notNeeded":
    "It was submitted again, and no rule asks about it any more.",
  "web.approvals.rejectTitle": "Reject this work order?",
  "web.approvals.rejectUntilYou":
    "It goes back to the planners with your reason. It can’t start until someone changes it and you approve it.",
  "web.approvals.rejectUntilYouOr":
    "It goes back to the planners with your reason. It can’t start until someone changes it and you or {who} approve it.",
  "web.approvals.rejectUntil":
    "It goes back to the planners with your reason. It can’t start until someone changes it and {who} approves it.",
  "web.approvals.rejectStarted":
    "The work carries on. Your reason goes on its record, and the planners are told.",
  "web.approvals.reason": "Reason",
  "web.approvals.reasonHelp": "Everyone who can open the work order reads this",
  "web.approvals.reasonBlank": "Write a reason to reject.",
  "web.approvals.reasonLong": "Use 500 characters or fewer.",
  "web.approvals.goBack": "Go back",
  "web.approvals.reject": "Reject",
  "web.approvals.rejecting": "Rejecting…",
  "web.approvals.more": "More",
  "web.approvals.reassignOpen": "Reassign…",
  "web.approvals.reassignTitle": "Reassign this approval?",
  "web.approvals.reassignFrom":
    "{who} is no longer asked. The new approver is told now, and so are the planners. It goes on the work order’s record.",
  "web.approvals.reassignFromRole":
    "{role} at {site} are no longer asked. The new approver is told now, and so are the planners. It goes on the work order’s record.",
  "web.approvals.roleHolders": "{role}s",
  "web.approvals.newApprover": "New approver",
  "web.approvals.choosePerson": "Choose a person",
  "web.approvals.nobodyToChoose": "Nobody else at this site can approve it.",
  "web.approvals.personNeeded": "Choose who approves it.",
  "web.approvals.cannotDecide": "This person can’t approve it any more.",
  "web.approvals.personDecides": "This person can already decide.",
  "web.approvals.personAsked":
    "This person asked for the work, and the rule leaves it to someone else.",
  "web.approvals.backupDecides": "{backup} can already decide, as the backup.",
  "web.approvals.backupStays": "{backup} stays the backup. {rule}",
  "web.approvals.backupKept": "{backup} stays the backup.",
  "web.approvals.ruleGoesTo":
    "The rule “{rule}” doesn’t change, so the next one still goes to {who}.",
  "web.approvals.keep": "Keep {who}",
  "web.approvals.reassign": "Reassign",
  "web.approvals.reassigning": "Reassigning…",
  "web.approvals.reassigned": "The approval moved to {who}.",
  "web.approvals.reassignedFirst":
    "Another Admin reassigned this first. It shows who decides now.",
  "web.approvals.reassignFailed":
    "Hum doesn’t know if this was reassigned. Check who decides, then try again.",
  "web.approvals.reassignNotAllowed":
    "Your role no longer allows this. Nothing was changed.",
  "web.approvals.reassignRefused": "Nothing was changed.",
  "web.approvals.fact.title": "the title",
  "web.approvals.fact.description": "the description",
  "web.approvals.fact.workType": "the work type",
  "web.approvals.fact.asset": "the asset",
  "web.approvals.fact.location": "the location",
  "web.approvals.fact.priority": "the priority",
  "web.approvals.fact.urgency": "the urgency",
  "web.approvals.fact.finishBy": "the finish time",
  "web.approvals.fact.labourHours": "the labour hours",
  "web.approvals.fact.estimatedCost": "the estimated cost",
  "web.approvals.fact.reservedParts": "the reserved parts",
  "web.approvals.changedByTo": "{who} changed {fact} to {value} {when}.",
  "web.approvals.changedBy": "{who} changed {fact} {when}.",
  "web.approvals.changedAtTo":
    "Since you opened this, {fact} changed to {value} {when}.",
  "web.approvals.changedAt": "Since you opened this, {fact} changed {when}.",
  "web.approvals.changedSinceTo":
    "Since you opened this, {fact} changed to {value}.",
  "web.approvals.changedSince": "Since you opened this, {fact} changed.",
  "web.approvalRules.waiting": "{count} waiting",
  "web.approvalRules.offTitle": "Switch off “{name}”?",
  "web.approvalRules.offSiteTitle": "Switch off approvals at {site}?",
  "web.approvalRules.endsFor": {
    one: "{count} work order is waiting for {who} under this rule. Its approval ends now, and the work can start once its other checks are met.",
    other:
      "{count} work orders are waiting for {who} under this rule. Their approvals end now, and the work can start once its other checks are met.",
  },
  "web.approvalRules.ends": {
    one: "{count} work order is waiting for approval under this rule. Its approval ends now, and the work can start once its other checks are met.",
    other:
      "{count} work orders are waiting for approval under this rule. Their approvals end now, and the work can start once its other checks are met.",
  },
  "web.approvalRules.endsSite": {
    one: "{count} work order is waiting for approval. Its approval ends now, and the work can start once its other checks are met.",
    other:
      "{count} work orders are waiting for approval. Their approvals end now, and the work can start once its other checks are met.",
  },
  "web.approvalRules.endsMore": "{count} more",
  "web.approvalRules.noEstimate": "No estimate",
  "web.approvalRules.endsKeeps":
    "What was already approved or rejected keeps its record.",
  "web.approvalRules.endsKeepsRule":
    "What was already approved or rejected keeps its record. Switching the rule on again asks only for work created or edited after that.",
  "web.approvalRules.endsKeepsSite":
    "What was already approved or rejected keeps its record. Switching approvals on again asks only for work created or edited after that.",
  "web.approvalRules.keepOn": "Keep it on",
  "web.approvalRules.offEnds": {
    one: "Switch off and end {count} approval",
    other: "Switch off and end {count} approvals",
  },
  "web.approvalRules.removeEnds": {
    one: "Remove and end {count} approval",
    other: "Remove and end {count} approvals",
  },
  "web.approvalRules.switchingOff": "Switching off…",
  "web.approvalRules.title": "Approval rules",
  "web.approvalRules.intro":
    "Work that matches a rule can be planned, but it can’t start until one person approves it.",
  "web.approvalRules.ask": "Ask for approval at {site}",
  "web.approvalRules.askOn":
    "Applies to work orders created or edited after you switch a rule on.",
  "web.approvalRules.askOff": "Off. Work starts without an approval here.",
  "web.approvalRules.list": "Rules, read from the top",
  "web.approvalRules.listHelp":
    "The first one that matches decides who is asked.",
  "web.approvalRules.add": "Add rule",
  "web.approvalRules.addFirst": "Add the first rule",
  "web.approvalRules.none": "No approval rules yet",
  "web.approvalRules.noneHelp":
    "A rule names the work that needs a yes, and the person who gives it. For example, any job with an estimated cost over a limit you set.",
  "web.approvalRules.emergency":
    "Emergency work can always start. Its approval is asked for afterwards.",
  "web.approvalRules.loading": "Loading approval rules",
  "web.approvalRules.loadFailed": "Couldn’t load the approval rules",
  "web.approvalRules.loadOffline": "Connect to Hum to load the approval rules.",
  "web.approvalRules.offline": "No connection",
  "web.approvalRules.offlineHelp":
    "Changing approval rules needs a connection; the web keeps nothing on this computer.",
  "web.approvalRules.off": "Off",
  "web.approvalRules.matches.every": "Every work order at this site",
  "web.approvalRules.matches.type": "{type} work",
  "web.approvalRules.matches.cost": "Estimated cost over {amount}",
  "web.approvalRules.matches.place": "Work on {place}, with anything under it",
  "web.approvalRules.matches.typeCost":
    "{type} work with an estimated cost over {amount}",
  "web.approvalRules.matches.typePlace":
    "{type} work on {place}, with anything under it",
  "web.approvalRules.matches.placeCost":
    "Work on {place}, with anything under it, with an estimated cost over {amount}",
  "web.approvalRules.matches.typePlaceCost":
    "{type} work on {place}, with anything under it, with an estimated cost over {amount}",
  "web.approvalRules.decides.person":
    "{approver} decides. {backup} is the backup.",
  "web.approvalRules.decides.role":
    "Any {role} decides. {backup} is the backup.",
  "web.approvalRules.gone.approver":
    "{approver} can’t approve here any more. {backup} decides until you choose someone.",
  "web.approvalRules.gone.backup":
    "{backup} can’t approve here any more. Choose another backup.",
  "web.approvalRules.gone.role":
    "Nobody at this site is a {role}. {backup} decides until someone is.",
  "web.approvalRules.gone.roleAdmin":
    "Nobody at this site is an Admin. {backup} decides until someone is.",
  "web.approvalRules.gone.both":
    "Nobody can decide this one. Choose an approver.",
  "web.approvalRules.overlap":
    "Can match the same work order as rule {number}. Rule {number} is higher, so it decides.",
  "web.approvalRules.up": "Move {name} up",
  "web.approvalRules.down": "Move {name} down",
  "web.approvalRules.moved": "{name} is now rule {number}.",
  "web.approvalRules.more": "More for {name}",
  "web.approvalRules.switch": "Ask for approval by {name}",
  "web.approvalRules.edit": "Edit",
  "web.approvalRules.editTitle": "Edit rule",
  "web.approvalRules.remove": "Remove",
  "web.approvalRules.removing": "Removing…",
  "web.approvalRules.removeTitle": "Remove “{name}”?",
  "web.approvalRules.removeHelp":
    "What was already approved or rejected keeps its record.",
  "web.approvalRules.keep": "Keep it",
  "web.approvalRules.name": "Rule name",
  "web.approvalRules.when": "When a work order matches all of these",
  "web.approvalRules.whenHelp": "At {site}. Leave out what doesn’t matter.",
  "web.approvalRules.workType": "Work type",
  "web.approvalRules.anyType": "Any work type",
  "web.approvalRules.costOver": "Estimated cost over",
  "web.approvalRules.anyCost": "Any cost, or a limit such as {amount}",
  "web.approvalRules.place": "Asset or location",
  "web.approvalRules.anyPlace": "Any asset or location",
  "web.approvalRules.placeHelp": "With anything under it",
  "web.approvalRules.who": "Who decides",
  "web.approvalRules.onePerson": "One person",
  "web.approvalRules.anyRole": "Anyone with a role",
  "web.approvalRules.person": "Person",
  "web.approvalRules.role": "Role",
  "web.approvalRules.choosePerson": "Choose a person",
  "web.approvalRules.chooseRole": "Choose a role",
  "web.approvalRules.nobodyHolds":
    "Nobody at this site has this role. The backup decides until someone does.",
  "web.approvalRules.backup": "Backup",
  "web.approvalRules.backupHelp": "Can decide whenever the approver hasn’t.",
  "web.approvalRules.forbidOwn": "Nobody approves their own request",
  "web.approvalRules.forbidOwnHelp":
    "If the approver asked for the work, the backup decides.",
  "web.approvalRules.overlapTitle": "Can match the same work as {name}",
  "web.approvalRules.overlapHelp":
    "{name} is higher in the list, so it decides. Move this rule up if it should decide instead.",
  "web.approvalRules.moveUp": "Move up",
  "web.approvalRules.cancel": "Cancel",
  "web.approvalRules.save": "Save rule",
  "web.approvalRules.saving": "Saving…",
  "web.approvalRules.saved": "{name} saved.",
  "web.approvalRules.removed": "{name} removed.",
  "web.approvalRules.noName": "Give the rule a name.",
  "web.approvalRules.longName": "Use {max} characters or fewer.",
  "web.approvalRules.noApprover": "Choose who decides.",
  "web.approvalRules.noBackup": "Choose a backup.",
  "web.approvalRules.sameBackup": "Choose someone other than the approver.",
  "web.approvalRules.notHere":
    "This person can’t approve here any more. Choose someone else.",
  "web.approvalRules.choosePlace":
    "Choose an asset or location from the list, or empty this field.",
  "web.approvalRules.noPlace":
    "This asset or location was removed. Choose another.",
  "web.approvalRules.changedBy": "{name} changed this rule at {time}.",
  "web.approvalRules.changed": "Someone changed this rule at {time}.",
  "web.approvalRules.showTheirs": "Show their version",
  "web.approvalRules.ruleGone": "Someone removed this rule.",
  "web.approvalRules.orderChanged":
    "Someone else changed the rules. This is the list now.",
  "web.approvalRules.targetGone":
    "The rule you moved this one above was removed. Nothing was saved. Check the order, then save again.",
  "web.approvalRules.alreadyAdded":
    "Hum already added this rule, without your last changes. Save again to make them.",
  "web.approvalRules.noAnswer": "Couldn’t reach Hum. Try again.",
  "web.approvalRules.failed": "Couldn’t save that. Try again.",
  "web.approvalRules.holders": {
    one: "{count} person has this role.",
    other: "{count} people. The first to decide settles it.",
  },
  "web.automationRules.title": "Automation rules",
  "web.automationRules.introGaps":
    "Hum follows these by itself at {site}. They fill gaps and tell people. They never overwrite what a person set.",
  "web.automationRules.list": "Rules, run from the top",
  "web.automationRules.listOrder":
    "Every rule that matches runs. If two fill the same field, the higher one does.",
  "web.automationRules.add": "Add rule",
  "web.automationRules.addFirst": "Add the first rule",
  "web.automationRules.none": "No automation rules yet",
  "web.automationRules.noneExample":
    "A rule does a small job by itself. For example, give every breakdown on Line 3 to Crew B.",
  "web.automationRules.loading": "Loading automation rules",
  "web.automationRules.loadFailed": "Couldn’t load the automation rules",
  "web.automationRules.loadOffline":
    "Connect to Hum to load the automation rules.",
  "web.automationRules.offline": "No connection",
  "web.automationRules.offlineHelp":
    "Changing automation rules needs a connection; the web keeps nothing on this computer.",
  "web.automationRules.noAccess": "You can’t build rules here",
  "web.automationRules.noAccessHelp":
    "A Planner, a Manager or an Admin at {site} builds and changes automation rules.",
  "web.automationRules.restored":
    "Every rule came back switched off after the restore. Look through each one, then switch it on.",
  "web.automationRules.restoredOn":
    "Every rule came back switched off after the restore on {day}. Look through each one, then switch it on.",
  "web.automationRules.author": "By {name}",
  "web.automationRules.ranThisWeek": {
    one: "ran once this week, last {when}",
    other: "ran {count} times this week, last {when}",
  },
  "web.automationRules.ranToday": "today {time}",
  "web.automationRules.lastRan": "last ran {day}",
  "web.automationRules.off": "Off",
  "web.automationRules.offRestored": "Off since the restore",
  "web.automationRules.offRestoredOn": "Off since the restore on {day}",
  "web.automationRules.pausedBy": "Paused by {name}, {when}",
  "web.automationRules.pausedByHum": "Paused by Hum",
  "web.automationRules.pausedByHumAt": "Paused by Hum at {time}",
  "web.automationRules.pausedByHumOn": "Paused by Hum on {day}",
  "web.automationRules.tooManyRuns": "It ran more than 100 times in an hour.",
  "web.automationRules.authorGone":
    "{name} can’t build rules here any more. You become its author when it resumes.",
  "web.automationRules.reviewOn": "Review and switch on",
  "web.automationRules.reviewOnFor": "Review and switch on {name}",
  "web.automationRules.reviewResume": "Review and resume",
  "web.automationRules.reviewResumeFor": "Review and resume {name}",
  "web.automationRules.adminOnly": "An Admin can switch it on.",
  "web.automationRules.switchedOn": "{name}, on",
  "web.automationRules.switchedOff": "{name}, paused",
  "web.automationRules.up": "Move {name} up",
  "web.automationRules.down": "Move {name} down",
  "web.automationRules.moveUp": "Move up",
  "web.automationRules.moveDown": "Move down",
  "web.automationRules.moved": "{name} is now {number} of {count}",
  "web.automationRules.more": "More for {name}",
  "web.automationRules.edit": "Edit",
  "web.automationRules.did": "Show what it did",
  "web.automationRules.did.title": "What “{name}” did",
  "web.automationRules.did.none": "This rule hasn’t done anything yet.",
  "web.automationRules.did.loading": "Loading what it did",
  "web.automationRules.did.loadFailed": "Couldn’t load what it did",
  "web.automationRules.did.loadOffline": "Connect to Hum to see what it did.",
  "web.automationRules.did.more": "Show more",
  "web.automationRules.did.moreFailed": "Couldn’t load more.",
  "web.automationRules.remove": "Remove",
  "web.automationRules.unreadable": "Hum can’t read this rule",
  "web.automationRules.removeTitle": "Remove “{name}”?",
  "web.automationRules.removeHelp":
    "It stops now. What it already did stays on the records.",
  "web.automationRules.keep": "Keep it",
  "web.automationRules.removeRule": "Remove rule",
  "web.automationRules.removing": "Removing…",
  "web.automationRules.removed": "{name} removed.",
  "web.automationRules.open": "Open {name}",
  "web.automationRules.onNow": "{name} is on from now.",
  "web.automationRules.paused": "{name} is paused.",
  "web.automationRules.saved": "{name} saved.",
  "web.automationRules.newTitle": "Add rule",
  "web.automationRules.name": "Rule name",
  "web.automationRules.when": "When",
  "web.automationRules.whenHelp":
    "A change made by a rule, an import or a restore doesn’t start a rule.",
  "web.automationRules.event": "Event",
  "web.automationRules.event.readingConfirmed": "A meter reading is confirmed",
  "web.automationRules.chooseEvent": "Choose an event",
  "web.automationRules.if": "If all of these match",
  "web.automationRules.every.time": "Every time this happens at this site",
  "web.automationRules.or": "For “or”, make a second rule.",
  "web.automationRules.condition": "Condition",
  "web.automationRules.chooseCondition": "Choose a condition",
  "web.automationRules.addCondition": "Add condition",
  "web.automationRules.removeCondition": "Remove this condition",
  "web.automationRules.removeKind": "Remove condition: {kind}",
  "web.automationRules.placeHelp": "With anything under it",
  "web.automationRules.wordsHelp": "Every word, in any order",
  "web.automationRules.misfit":
    "This doesn’t fit the event. Remove it, or choose another event.",
  "web.automationRules.misfitFoot": "A condition doesn’t fit the event.",
  "web.automationRules.misfitAction": "An action doesn’t fit the event.",
  "web.automationRules.then": "Then",
  "web.automationRules.addAction": "Add action",
  "web.automationRules.tell": "Tell people",
  "web.automationRules.tellHelp":
    "They are told as they have chosen in Notifications.",
  "web.automationRules.removeAction": "Remove action: {action}",
  "web.automationRules.fill": "Fill in the lead, crew or sub-type",
  "web.automationRules.fillHelp":
    "Only when it is blank, on work that is To plan or Planned. Never on on-the-spot work.",
  "web.automationRules.fill.lead": "Lead",
  "web.automationRules.fill.crew": "Crew",
  "web.automationRules.fill.subType": "Sub-type",
  "web.automationRules.fill.none": "Leave as it is",
  "web.automationRules.readiness": "Choose readiness checks",
  "web.automationRules.readinessHelp": "It never marks one as met.",
  "web.automationRules.checks": "Readiness checks",
  "web.automationRules.checklist": "Use a checklist",
  "web.automationRules.checklistHelp":
    "Only while no result has been recorded.",
  "web.automationRules.checklist.template": "Checklist",
  "web.automationRules.checklist.hint": "Choose a checklist",
  "web.automationRules.raise": "Raise a work order",
  "web.automationRules.raiseHelp":
    "It is raised on that asset, one open work order at a time. Priority comes from the priority table, and approval rules still apply.",
  "web.automationRules.raise.title": "Title",
  "web.automationRules.noTitle": "Give the work order a title.",
  "web.automationRules.badTitle": "Use 200 characters or fewer.",
  "web.automationRules.overlap.lead":
    "Fills Lead on the same work as rule {number}. Rule {number} is higher, so its lead is used.",
  "web.automationRules.overlap.crew":
    "Fills Crew on the same work as rule {number}. Rule {number} is higher, so its crew is used.",
  "web.automationRules.overlap.subType":
    "Fills Sub-type on the same work as rule {number}. Rule {number} is higher, so its sub-type is used.",
  "web.automationRules.overlap.readiness":
    "Chooses the same readiness check as rule {number} on the same work. Rule {number} is higher, so it does it.",
  "web.automationRules.overlap.checklist":
    "Uses a checklist on the same work as rule {number}. Rule {number} is higher, so its checklist is used.",
  "web.automationRules.purchase": "Suggest a purchase request",
  "web.automationRules.purchaseHelp": "A person approves it.",
  "web.automationRules.part": "Part",
  "web.automationRules.choosePart": "Choose a part",
  "web.automationRules.noPart": "Choose a part.",
  "web.automationRules.quantity": "Quantity",
  "web.automationRules.quantityHelp": "In stock units",
  "web.automationRules.badQuantity": "Use a whole number of 1 or more.",
  "web.automationRules.roles": "Roles",
  "web.automationRules.crews": "Crews",
  "web.automationRules.people": "People",
  "web.automationRules.addPerson": "Add a person",
  "web.automationRules.removePerson": "Remove {name}",
  "web.automationRules.webhook": "Call a webhook",
  "web.automationRules.webhookLabel": "Webhook",
  "web.automationRules.webhookHelp": "An Admin sets these up.",
  "web.automationRules.noWebhooks": "No webhooks at this site yet.",
  "web.automationRules.chooseWebhook": "Choose a webhook.",
  "web.automationRules.webhookState.on": "{name}, on",
  "web.automationRules.webhookState.paused": "{name}, paused",
  "web.automationRules.webhookState.off": "{name}, switched off",
  "web.automationRules.webhookPaused":
    "{name} is paused, so this rule’s call sends nothing.",
  "web.automationRules.webhookOff":
    "{name} is switched off, so this rule’s call sends nothing.",
  "web.automationRules.removeWebhook": "Remove action: Call a webhook",
  "web.automationRules.removeNamedWebhook": "Remove action: Call {name}",
  "web.automationRules.readBack": "What this rule does",
  "web.automationRules.group.workOrders": "Work orders",
  "web.automationRules.group.assets": "Assets",
  "web.automationRules.group.locations": "Locations",
  "web.automationRules.group.pms": "PMs",
  "web.automationRules.group.readings": "Meter readings",
  "web.automationRules.kind.workType": "Work type",
  "web.automationRules.kind.subType": "Work sub-type",
  "web.automationRules.kind.priority": "Priority",
  "web.automationRules.kind.urgency": "Urgency",
  "web.automationRules.kind.asset": "Asset",
  "web.automationRules.kind.assetType": "Asset type",
  "web.automationRules.kind.location": "Location",
  "web.automationRules.kind.criticality": "Criticality",
  "web.automationRules.kind.crew": "Crew",
  "web.automationRules.kind.shift": "Shift",
  "web.automationRules.kind.raisedBy": "Raised by",
  "web.automationRules.kind.titleWords": "Words in the title",
  "web.automationRules.kind.reading": "Reading",
  "web.automationRules.readingHelp": "Only confirmed readings count.",
  "web.automationRules.meter": "Meter or kind of meter",
  "web.automationRules.meterOn": "{meter} on {asset}",
  "web.automationRules.anyHours": "Any hours meter",
  "web.automationRules.anyCounter": "Any counter",
  "web.automationRules.is": "Over or under",
  "web.automationRules.over": "is over",
  "web.automationRules.under": "is under",
  "web.automationRules.limit": "Limit",
  "web.automationRules.badLimit": "Use numbers only, like 14,298.",
  "web.automationRules.choose.meter": "Choose a meter, or a kind of meter.",
  "web.automationRules.choose.workType": "Choose a work type.",
  "web.automationRules.choose.subType": "Choose a sub-type.",
  "web.automationRules.choose.priority": "Choose a priority.",
  "web.automationRules.choose.urgency": "Choose an urgency.",
  "web.automationRules.choose.asset": "Choose an asset.",
  "web.automationRules.choose.assetType": "Choose an asset type.",
  "web.automationRules.choose.location": "Choose a location.",
  "web.automationRules.choose.criticality": "Choose a criticality.",
  "web.automationRules.choose.crew": "Choose a crew.",
  "web.automationRules.choose.shift": "Choose a shift.",
  "web.automationRules.choose.raisedBy": "Choose a person.",
  "web.automationRules.choose.titleWords":
    "Type the words to look for, in 200 characters or fewer.",
  "web.automationRules.when.workOrderCreated": "a work order is created",
  "web.automationRules.when.workOrderStatusMoved":
    "a work order’s status moves",
  "web.automationRules.when.assetCreated": "an asset is created",
  "web.automationRules.when.assetChanged": "an asset is changed",
  "web.automationRules.when.locationCreated": "a location is created",
  "web.automationRules.when.locationChanged": "a location is changed",
  "web.automationRules.when.pmCreated": "a PM is created",
  "web.automationRules.when.pmChanged": "a PM is changed",
  "web.automationRules.when.approvalWaiting": "a work order waits for approval",
  "web.automationRules.when.approvalApproved": "a work order is approved",
  "web.automationRules.when.approvalRejected": "a work order is rejected",
  "web.automationRules.when.approvalReassigned":
    "a work order’s approval is reassigned",
  "web.automationRules.when.workOnHold": "a work order is put on hold",
  "web.automationRules.when.workMovedBack": "a work order is moved back",
  "web.automationRules.when.workCancelled": "a work order is cancelled",
  "web.automationRules.when.workReopened": "a work order is reopened",
  "web.automationRules.when.breakdownOnTheSpot":
    "a Breakdown is raised on the spot",
  "web.automationRules.when.safetyOnTheSpot":
    "Safety work is raised on the spot",
  "web.automationRules.when.priorityOneCreated":
    "a Priority 1 work order is created",
  "web.automationRules.when.workCommented": "someone comments on a work order",
  "web.automationRules.when.pmWorkOrderCreated": "a PM work order is created",
  "web.automationRules.when.pmCycleOutcomeRecorded":
    "a PM cycle outcome is recorded",
  "web.automationRules.when.workAssigned":
    "a work order is assigned to someone or to a crew",
  "web.automationRules.when.workRescheduled":
    "a work order’s day or shift changes",
  "web.automationRules.when.workDueOrOverdue":
    "a work order is due today or overdue",
  "web.automationRules.when.partsMoved":
    "reserved parts are moved to another work order",
  "web.automationRules.when.partsShort":
    "there are not enough parts for a work order",
  "web.automationRules.when.partsIssued": "parts are issued to a work order",
  "web.automationRules.when.partsReturned":
    "parts from a work order are returned to stock",
  "web.automationRules.when.partsPicked": "parts for a work order are picked",
  "web.automationRules.when.partsKitReady":
    "a work order’s parts are ready to collect",
  "web.automationRules.when.readingConfirmed": "a meter reading is confirmed",
  "web.automationRules.on": "on {names}",
  "web.automationRules.with": "with {details}",
  "web.automationRules.with.workType": "work type {value}",
  "web.automationRules.with.subType": "sub-type {name}",
  "web.automationRules.with.priority": "priority {value}",
  "web.automationRules.with.urgency": "urgency {value}",
  "web.automationRules.with.assetType": "asset type {name}",
  "web.automationRules.with.criticality": "criticality {value}",
  "web.automationRules.with.crew": "crew {name}",
  "web.automationRules.with.shift": "shift {name}",
  "web.automationRules.with.titleWords": "“{words}” in the title",
  "web.automationRules.with.anyHours": "any hours meter",
  "web.automationRules.with.anyCounter": "any counter",
  "web.automationRules.with.over": "{name} over {limit}",
  "web.automationRules.with.under": "{name} under {limit}",
  "web.automationRules.every": "every {role}",
  "web.automationRules.does.lead": "{name} as lead",
  "web.automationRules.does.fill": "fill in {names}",
  "web.automationRules.does.readiness": {
    one: "choose the readiness check {checks}",
    other: "choose the readiness checks {checks}",
  },
  "web.automationRules.does.checklist": "use the checklist {name}",
  "web.automationRules.does.raise":
    "raise the work order “{title}” with work type {type} and urgency {urgency}",
  "web.automationRules.does.tell": "tell {who}",
  "web.automationRules.sentenceDoes": "When {start}, {does}.",
  "web.automationRules.sentenceDoesRaisedBy":
    "When {start}, raised by {name}, {does}.",
  "web.automationRules.does.asked": "{quantity} × {part}",
  "web.automationRules.does.purchase": "suggest a purchase request for {asked}",
  "web.automationRules.does.call": "call {webhooks}",
  "web.automationRules.unnamed": "something without a name",
  "web.automationRules.plain": "{label}: {value}",
  "web.automationRules.unsaved":
    "Your changes weren’t saved. You can still copy them from here.",
  "web.automationRules.gone.crew": "{name} was archived. Choose another crew.",
  "web.automationRules.gone.shift":
    "{name} was archived. Choose another shift.",
  "web.automationRules.gone.subType":
    "{name} was removed. Choose another sub-type.",
  "web.automationRules.gone.asset":
    "{name} was retired or removed. Choose another asset.",
  "web.automationRules.gone.assetType":
    "{name} was removed. Choose another asset type.",
  "web.automationRules.gone.location":
    "{name} was removed. Choose another location.",
  "web.automationRules.gone.part": "{name} was removed. Choose another part.",
  "web.automationRules.gone.person":
    "{name} has no access here any more. Choose someone else.",
  "web.automationRules.gone.lead":
    "{name} can’t lead work here any more. Choose another lead.",
  "web.automationRules.gone.checklist":
    "{name} was removed. Choose another checklist.",
  "web.automationRules.gone.meter":
    "{name} was removed, or its asset was retired. Choose another meter.",
  "web.automationRules.gone.meterUnit":
    "{name} counts in {unit} now. Choose it again, then check the limit.",
  "web.automationRules.gone.hours":
    "There is no hours meter here any more. Choose another meter.",
  "web.automationRules.gone.counter":
    "There is no counter in {unit} here any more. Choose another meter.",
  "web.automationRules.gone.webhook":
    "{name} was removed. Choose another webhook.",
  "web.automationRules.noName": "Give the rule a name.",
  "web.automationRules.badName": "Use 100 characters or fewer.",
  "web.automationRules.noEvent": "Choose an event.",
  "web.automationRules.noKind": "Choose a condition.",
  "web.automationRules.noAction": "Add at least one action.",
  "web.automationRules.noRecipient": "Choose who to tell.",
  "web.automationRules.noFill": "Choose a lead, a crew or a sub-type.",
  "web.automationRules.otherWorkType":
    "This isn’t a sub-type of the rule’s work type. Choose another.",
  "web.automationRules.noChecks": "Choose at least one check.",
  "web.automationRules.noChecklist": "Choose a checklist.",
  "web.automationRules.notHere":
    "Something chosen here can’t be used any more. Choose again.",
  "web.automationRules.preview": "The last 30 days",
  "web.automationRules.preview.working": "Working it out…",
  "web.automationRules.preview.waits": "Not worked out yet",
  "web.automationRules.preview.matched": {
    one: "Would have matched once",
    other: "Would have matched {count} times",
  },
  "web.automationRules.preview.suggested": {
    one: "Would have suggested {count} purchase request. Nothing was requested.",
    other:
      "Would have suggested {count} purchase requests. Nothing was requested.",
  },
  "web.automationRules.preview.none":
    "Would not have matched anything. Check the conditions, or switch it on for what comes next.",
  "web.automationRules.preview.called": {
    one: "Would have called {name} once. Nothing was sent.",
    other: "Would have called {name} {count} times. Nothing was sent.",
  },
  "web.automationRules.preview.skipped.paused":
    "Wouldn’t have called {name}: it is paused.",
  "web.automationRules.preview.skipped.off":
    "Wouldn’t have called {name}: it is switched off.",
  "web.automationRules.preview.skipped.removed":
    "Wouldn’t have called {name}: it was removed.",
  "web.automationRules.preview.skipped.noAccess":
    "Wouldn’t have called {name}: its account has no role here.",
  "web.automationRules.preview.days": {
    one: "Hum has kept events for {count} day, so this covers {count} day.",
    other: "Hum has kept events for {count} days, so this covers {count} days.",
  },
  "web.automationRules.preview.tooOften":
    "Would have run {count} times in one hour on {day}. Hum pauses a rule at {most}.",
  "web.automationRules.preview.unknown": {
    one: "{count} more event can’t be judged. Hum didn’t record enough about it.",
    other:
      "{count} more events can’t be judged. Hum didn’t record enough about them.",
  },
  "web.automationRules.preview.showAll": "Show all {count}",
  "web.automationRules.preview.showFewer": "Show fewer",
  "web.automationRules.preview.judgedOnly":
    "Judged on the records as they were then. Nobody was told, and nothing was changed.",
  "web.automationRules.preview.nothingToFill": "Nothing to fill in",
  "web.automationRules.preview.tells": "tells {who}",
  "web.automationRules.preview.raised": {
    one: "Would have raised at least {count} work order. None was raised.",
    other: "Would have raised at least {count} work orders. None was raised.",
  },
  "web.automationRules.preview.raisedNone": "Would have raised no work order.",
  "web.automationRules.preview.didRaise": "work order raised",
  "web.automationRules.preview.didMatchAgain": "matched again",
  "web.automationRules.preview.noAsset":
    "no work order raised: there is no asset on this",
  "web.automationRules.preview.assetRetired":
    "no work order raised: its asset is retired",
  "web.automationRules.preview.voided": "voided since",
  "web.automationRules.raised.by": "Raised by rule “{rule}”, by {author}",
  "web.automationRules.raised.reading":
    "{meter} {value}, limit {limit}, {when}",
  "web.automationRules.raised.readingOnly": "{meter} {value}, {when}",
  "web.automationRules.raised.today": "today {time}",
  "web.automationRules.raised.againAt": "Matched again at {value}, {when}",
  "web.automationRules.raised.again": "Matched again, {when}",
  "web.automationRules.raised.count": {
    one: "Matched {count} more time. {newest}",
    other: "Matched {count} more times. {newest}",
  },
  "web.automationRules.raised.newest": "The newest {count} are shown.",
  "web.automationRules.preview.failed": "Couldn’t work this out",
  "web.automationRules.preview.offline":
    "Connect to Hum to see how often it would have matched.",
  "web.automationRules.cancel": "Cancel",
  "web.automationRules.close": "Close",
  "web.automationRules.save": "Save rule",
  "web.automationRules.saving": "Saving…",
  "web.automationRules.switchOn": "Switch on",
  "web.automationRules.switchingOn": "Switching on…",
  "web.automationRules.resume": "Resume",
  "web.automationRules.resuming": "Resuming…",
  "web.automationRules.waits": "This waits for the preview.",
  "web.automationRules.becomeAuthor": "You become its author when it resumes.",
  "web.automationRules.hum": "Hum",
  "web.automationRules.changedBy": "{name} changed this rule at {time}.",
  "web.automationRules.showTheirs": "Show their version",
  "web.automationRules.ruleGone":
    "This rule isn’t here any more. This is the list now.",
  "web.automationRules.alreadyAdded":
    "Hum already added this rule, without your last changes. Save again to make them.",
  "web.automationRules.previewNeeded":
    "This rule changed since you looked. Look at the preview again, then switch it on.",
  "web.automationRules.orderChanged":
    "Someone else changed the order. This is the list now.",
  "web.automationRules.noAnswer": "Couldn’t reach Hum. Try again.",
  "web.automationRules.failed": "Couldn’t save that. Try again.",
  "web.ruleDraft.describe": "Describe a rule",
  "web.ruleDraft.withAi": ", drafted with AI",
  "web.ruleDraft.say": "Say what should happen, in your own words.",
  "web.ruleDraft.limit": "Up to {max} characters.",
  "web.ruleDraft.tooLong": "Use {max} characters or fewer.",
  "web.ruleDraft.draftIt": "Draft it",
  "web.ruleDraft.drafting": "Drafting…",
  "web.ruleDraft.decideFirst":
    "Confirm or reject this draft before you draft again.",
  "web.ruleDraft.rejectFirst": "Reject this draft before you draft again.",
  "web.ruleDraft.working": "Hum is drafting this from your words.",
  "web.ruleDraft.ai": "AI",
  "web.ruleDraft.byHum": ", drafted by Hum",
  "web.ruleDraft.fieldByHum": "{field}, drafted by Hum",
  "web.ruleDraft.drafted":
    "Hum drafted this from your words. Check what is marked AI. Nothing is saved until you confirm.",
  "web.ruleDraft.draftedPartly":
    "Hum drafted what it could. The rest is left for you. Nothing is saved until you confirm.",
  "web.ruleDraft.emptied": "Draft rejected. Your words are still here.",
  "web.ruleDraft.ended":
    "There was nothing left to reject, so the fields are empty. Your words are still here.",
  "web.ruleDraft.confirm": "Confirm draft",
  "web.ruleDraft.confirming": "Confirming…",
  "web.ruleDraft.reject": "Reject",
  "web.ruleDraft.rejecting": "Rejecting…",
  "web.ruleDraft.savedOff":
    "{name} is saved. It is off until you switch it on.",
  "web.ruleDraft.savedOffAlready":
    "This rule was already saved. It is off until you switch it on.",
  "web.ruleDraft.confirmedAlready":
    "This draft was already confirmed, so the rule is saved. You can remove it from the list.",
  "web.ruleDraft.savedThenRemoved":
    "The rule was saved, and has been removed since.",
  "web.ruleDraft.replaceTitle": "Replace what’s in the rule?",
  "web.ruleDraft.replaceHelp":
    "If Hum can draft your words, the draft takes the place of everything in the fields below.",
  "web.ruleDraft.replaceKeep": "Keep my fields",
  "web.ruleDraft.why.notFound": "Hum found no match for “{said}”.",
  "web.ruleDraft.why.ambiguous": "“{said}” could be more than one.",
  "web.ruleDraft.why.unconfirmed": "Hum isn’t sure about “{said}”.",
  "web.ruleDraft.why.doesNotFit": "“{said}” doesn’t fit the event.",
  "web.ruleDraft.why.moreThanOne": "Your words name more than one.",
  "web.ruleDraft.why.anyStatus":
    "A rule starts on any change of status, not on “{said}” alone.",
  "web.ruleDraft.why.notUsed": "The draft leaves out “{said}”.",
  "web.ruleDraft.ask.role": "Choose a role.",
  "web.ruleDraft.ask.anotherEvent":
    "Choose an event it fits, then add the condition.",
  "web.ruleDraft.ask.redo":
    "Reject this draft, change your words, then draft it again.",
  "web.ruleDraft.left.webhook": "Add the webhook yourself, under Then.",
  "web.ruleDraft.preview.missing": "Waiting for you",
  "web.ruleDraft.preview.typing": "This starts when you leave the field.",
  "web.ruleDraft.preview.tryAgain":
    "The preview couldn’t be worked out. Press Try again there.",
  "web.ruleDraft.previewOld":
    "The preview is out of date. Look at it again, then confirm.",
  "web.ruleDraft.stillOpen":
    "Hum didn’t save this. Something the draft left open still needs you.",
  "web.ruleDraft.cantConfirm":
    "This draft can’t be confirmed. Reject it, then draft it again.",
  "web.ruleDraft.unknown":
    "Hum can’t confirm this draft any more. Reject it, then draft it again. Your words stay in the box.",
  "web.ruleDraft.decidedBefore":
    "This draft was decided already, and no rule from it is in the list. Reject it, then draft it again.",
  "web.ruleDraft.declined.stockV2":
    "A rule can’t change stock. It can tell someone, fill in blanks or raise a work order.",
  "web.ruleDraft.declined.purchasingV2":
    "A rule can’t order, buy or receive parts. It can tell someone, fill in blanks or raise a work order.",
  "web.ruleDraft.declined.request_decisionV2":
    "A rule can’t decide a request. It can tell someone, fill in blanks or raise a work order.",
  "web.ruleDraft.declined.statusV3":
    "A rule can’t close work orders or change their status. It can tell someone, fill in blanks or raise a work order.",
  "web.ruleDraft.declined.priorityV2":
    "A rule can’t set a priority. It can tell someone, fill in blanks or raise a work order.",
  "web.ruleDraft.declined.readiness_metV2":
    "A rule can’t mark a readiness check as met. It can tell someone, fill in blanks or raise a work order.",
  "web.ruleDraft.declined.safety":
    "Hum doesn’t draft rules about safety. A person decides those.",
  "web.ruleDraft.declined.deleteV2":
    "A rule can’t delete, remove or archive anything. It can tell someone, fill in blanks or raise a work order.",
  "web.ruleDraft.declined.overwriteV2":
    "A rule can’t replace what a person set. It can tell someone, fill in blanks or raise a work order.",
  "web.ruleDraft.declined.secret":
    "Hum didn’t send this. It looks like it holds a link, a password or a key. Take that out, then draft it again.",
  "web.ruleDraft.declined.not_a_rule":
    "Hum couldn’t find a rule in this. Say when it starts and who to tell.",
  "web.ruleDraft.unavailable":
    "Hum couldn’t draft this. Build it below, or try again.",
  "web.ruleDraft.aiOff":
    "AI drafting was turned off at this site, so nothing was drafted. Build the rule below.",
  "web.ruleDraft.unreadable":
    "Hum couldn’t read that. Use plain words, up to {max} characters.",
  "web.ruleDraft.noAnswer":
    "Couldn’t reach Hum, so nothing was drafted. Your words are still here. Try again.",
  "web.ruleDraft.rejectUncertain":
    "Hum couldn’t confirm whether the draft was rejected. Press Reject again.",
  "web.ruleDraft.rejectUnsent":
    "Couldn’t reach Hum. Nothing here has changed. Press Reject to try again.",
  "web.ruleDraft.rejectFailed":
    "Something went wrong at Hum. Nothing here has changed. Press Reject to try again.",
  "web.ruleDraft.rejectUnread":
    "Couldn’t read the list to see whether this draft became a rule. Nothing here has changed. Press Reject to try again.",
  "web.ruleDraft.confirmUnsent":
    "No answer from Hum. The rule may be saved already. Press Confirm draft again; it won’t be saved twice.",
  "web.similarFixes.title": "Similar past fixes",
  "web.similarFixes.cause": "Cause",
  "web.similarFixes.remedy": "Remedy",
  "web.similarFixes.parts": "Parts",
  "web.similarFixes.part": "{quantity} × {name}",
  "web.similarFixes.time": "Time",
  "web.similarFixes.where": "Where",
  "web.similarFixes.thisType": "This {type}",
  "web.similarFixes.thisAsset": "This asset",
  "web.similarFixes.thisLocation": "This location",
  "web.similarFixes.sameType": "{asset}, same type",
  "web.similarFixes.noNotes": "Closed without notes",
  "web.similarFixes.noEarlier": "No earlier fixes to show",
  "web.similarFixes.noEarlierOfType":
    "No earlier finished work with a known date on this {type}, or on another of its type at this site.",
  "web.similarFixes.noEarlierHere":
    "No earlier finished work with a known date here.",
  "web.similarFixes.loading": "Looking for similar work",
  "web.similarFixes.failed": "Couldn’t look for similar work",
  "web.similarFixes.offline": "Connect to Hum to look for similar work.",
  "web.similarFixes.ai": "AI",
  "web.similarFixes.from": "From",
  "web.similarFixes.writtenToday": "Written today, {time}",
  "web.similarFixes.writtenOn": "Written {day}, {time}",

  // Settings › Webhooks (#1490). Words follow DESIGN.md › Webhooks.
  "web.webhooks.title": "Webhooks",
  "web.webhooks.lede": "Tell another system when something happens at {site}.",
  "web.webhooks.add": "Add webhook",
  "web.webhooks.edit": "Edit webhook",
  "web.webhooks.editShort": "Edit",
  "web.webhooks.none": "No webhooks yet",
  "web.webhooks.noneHelp":
    "Add one to tell another system when something happens here.",
  "web.webhooks.loading": "Loading webhooks",
  "web.webhooks.loadFailed": "Couldn’t load the webhooks",
  "web.webhooks.loadOffline": "Connect to Hum to load the webhooks.",
  "web.webhooks.offline": "No connection.",
  "web.webhooks.offlineHelp":
    "Changing webhooks needs a connection; the web keeps nothing on this computer.",
  "web.webhooks.onlyAdmin": "Only an Admin at {site} can change webhooks.",
  "web.machineFeeds.title": "Machine feeds",
  "web.machineFeeds.lede":
    "What gateways send from machines at {site}. Hum saves nothing from a feed until you turn it on.",
  "web.machineFeeds.add": "Add feed",
  "web.machineFeeds.none": "No machine feeds",
  "web.machineFeeds.noneHelp":
    "Add one to receive what a gateway sends about machines here. You test it first, then turn it on.",
  "web.machineFeeds.loading": "Loading machine feeds",
  "web.machineFeeds.loadFailed": "Couldn’t load machine feeds",
  "web.machineFeeds.loadOffline": "You’re offline. Connect to see them.",
  "web.machineFeeds.offline": "You’re offline",
  "web.machineFeeds.offlineHelp": "Connect to change a machine feed.",
  "web.machineFeeds.onlyAdmin":
    "Only an Admin at {site} can set up machine feeds.",
  "web.machineFeeds.leave":
    "Leaving discards what you typed for machine feeds at {site}.",
  "web.machineFeeds.open": "Open {name}",
  "web.machineFeeds.more": "More for {name}",
  "web.machineFeeds.state.testing": "Testing",
  "web.machineFeeds.state.on": "On",
  "web.machineFeeds.state.off": "Off",
  "web.machineFeeds.state.restored": "Off since the restore",
  "web.machineFeeds.stateLine.testing":
    "Testing · nothing it sends is saved to a machine",
  "web.machineFeeds.stateLine.on": "On since {time}, turned on by {name}",
  "web.machineFeeds.stateLine.onNobody": "On since {time}",
  "web.machineFeeds.stateLine.off":
    "Off since {time}, turned off by {name} · nothing it sends is saved",
  "web.machineFeeds.stateLine.offNobody":
    "Off since {time} · nothing it sends is saved",
  "web.machineFeeds.stateLine.restored":
    "Off since the restore on {time} · nothing it sends is saved",
  "web.machineFeeds.sendsAs": "Sends as",
  "web.machineFeeds.facts": "Sends as {sender} · {signals} on {machines}",
  "web.machineFeeds.factsNone": "Sends as {sender} · no signals yet",
  "web.machineFeeds.signalCount": {
    one: "{count} signal",
    other: "{count} signals",
  },
  "web.machineFeeds.machineCount": {
    one: "{count} machine",
    other: "{count} machines",
  },
  "web.machineFeeds.keys": { one: "key {keys}", other: "keys {keys}" },
  "web.machineFeeds.sender.no_key":
    "{name} has no key, so nothing it sends arrives. Issue one in Agents and integrations.",
  "web.machineFeeds.sender.no_access":
    "{name} has no role at this site, so nothing it sends arrives.",
  "web.machineFeeds.sender.read_only":
    "{name} is read-only, so nothing it sends arrives.",
  "web.machineFeeds.changed": {
    one: "{count} signal changed. Hum saves nothing for it until you turn the change on.",
    other:
      "{count} signals changed. Hum saves nothing for them until you turn the changes on.",
  },
  "web.machineFeeds.address": "Address it sends to",
  "web.machineFeeds.copyAddress": "Copy address",
  "web.machineFeeds.testEvent": "Test an event",
  "web.machineFeeds.turnOn": "Turn on…",
  "web.machineFeeds.turnOnChanges": "Turn on changes…",
  "web.machineFeeds.turnOff": "Turn off…",
  "web.machineFeeds.rename": "Rename…",
  "web.machineFeeds.remove": "Remove…",
  "web.machineFeeds.needsSignal": "Add a signal first.",
  "web.machineFeeds.field.name": "Name",
  "web.machineFeeds.field.sender": "Sends as",
  "web.machineFeeds.senderHelp":
    "An integration with a role at this site. It sends with its own key.",
  "web.machineFeeds.senderNone":
    "No integration has a role at this site. Add one in People, then come back.",
  "web.machineFeeds.choose": "Choose",
  "web.machineFeeds.save": "Save",
  "web.machineFeeds.cancel": "Cancel",
  "web.machineFeeds.signals": "Signals",
  "web.machineFeeds.signals.none":
    "No signals yet. Add what this gateway sends, one machine value at a time.",
  "web.machineFeeds.signal.add": "Add signal",
  "web.machineFeeds.signal.edit": "Edit signal",
  "web.machineFeeds.signal.save": "Save signal",
  "web.machineFeeds.signal.name": "Name it sends",
  "web.machineFeeds.signal.nameFixed":
    "The name can’t change. Remove this signal and add another.",
  "web.machineFeeds.signal.machine": "Machine",
  "web.machineFeeds.signal.machineChoose": "Code or name",
  "web.machineFeeds.signal.machinesFailed": "Couldn’t load the machines here.",
  "web.machineFeeds.signal.meaning": "What it means",
  "web.machineFeeds.signal.meaningColumn": "Meaning",
  "web.machineFeeds.signal.measures": "What it measures",
  "web.machineFeeds.signal.unit": "Unit",
  "web.machineFeeds.signal.unitHelp":
    "An event in another unit is rejected. Hum doesn’t convert it.",
  "web.machineFeeds.signal.lastGood": "Last good reading",
  "web.machineFeeds.signal.noneYet": "None yet",
  "web.machineFeeds.signal.noUnit": "No unit",
  "web.machineFeeds.signal.changed": "Changed, not turned on",
  "web.machineFeeds.signal.new": "New, not turned on",
  "web.machineFeeds.signal.runningValue": "Sent when running",
  "web.machineFeeds.signal.stoppedValue": "Sent when stopped",
  "web.machineFeeds.signal.valueHelp":
    "Put a comma between two values that mean the same.",
  "web.machineFeeds.signal.codes": "Codes",
  "web.machineFeeds.signal.code": "Code",
  "web.machineFeeds.signal.codeText": "What it means",
  "web.machineFeeds.signal.codeAdd": "Add code",
  "web.machineFeeds.signal.codeRemove": "Remove code {code}",
  "web.machineFeeds.signal.moreCodes": "{first} and {count} more",
  "web.machineFeeds.signal.approvalNote":
    "This feed is on. After you save, Hum saves nothing for this signal until you turn the change on.",
  "web.machineFeeds.meaning.state": "State",
  "web.machineFeeds.meaning.fault": "Fault",
  "web.machineFeeds.meaning.hours": "Hours",
  "web.machineFeeds.meaning.cycles": "Cycles",
  "web.machineFeeds.meaning.condition": "Condition",
  "web.machineFeeds.meaning.stateHelp": "Running or stopped",
  "web.machineFeeds.meaning.faultHelp": "A code from the machine",
  "web.machineFeeds.meaning.hoursHelp": "A running total",
  "web.machineFeeds.meaning.cyclesHelp": "A running total",
  "web.machineFeeds.meaning.conditionHelp": "A value now, such as temperature",
  "web.machineFeeds.noMeter": "Doesn’t change its meter",
  "web.machineFeeds.running": "Running",
  "web.machineFeeds.stopped": "Stopped",
  "web.machineFeeds.wordState": "{value} {state}",
  "web.machineFeeds.problem.blank": "Enter this.",
  "web.machineFeeds.problem.choose": "Choose one.",
  "web.machineFeeds.problem.too_long": "Use {max} characters or fewer.",
  "web.machineFeeds.problem.repeated": "Each value can mean only one thing.",
  "web.machineFeeds.problem.asset":
    "This machine is retired or no longer here. Choose another.",
  "web.machineFeeds.problem.unknown": "Choose one from the list.",
  "web.machineFeeds.failure.unsure":
    "Hum couldn’t confirm whether this was saved. Try again. Nothing is saved twice.",
  "web.machineFeeds.failure.unsureOffline":
    "You’re offline. Hum couldn’t confirm whether this was saved. Try again when you’re connected. Nothing is saved twice.",
  "web.machineFeeds.failure.notYet":
    "Hum couldn’t confirm this. It wasn’t saved when Hum checked right after, but it may still be. You can try again.",
  "web.machineFeeds.failure.unsureRemoved":
    "Hum couldn’t confirm whether this was removed. Try again.",
  "web.machineFeeds.failure.unsureRemovedOffline":
    "You’re offline. Hum couldn’t confirm whether this was removed. Try again when you’re connected.",
  "web.machineFeeds.failure.notRemovedYet":
    "Hum couldn’t confirm this. It wasn’t removed when Hum checked right after, but it may still be. You can try again.",
  "web.machineFeeds.failure.unsureTest":
    "Hum couldn’t confirm this test. If it arrived, it shows below.",
  "web.machineFeeds.failure.senders":
    "Hum couldn’t load the integrations. Close this, then open it again.",
  "web.machineFeeds.failure.server": "Hum couldn’t do that. Try again.",
  "web.machineFeeds.failure.name_taken":
    "Another feed at this site has this name.",
  "web.machineFeeds.failure.signal_taken":
    "This feed already has a signal with this name.",
  "web.machineFeeds.failure.notRemoved":
    "This has changed since you opened it, so it wasn’t removed. Close this and check it before you remove it.",
  "web.machineFeeds.signal.since":
    "This signal’s setup has changed since you opened this form. It’s now {setup}. What’s in this form wasn’t saved. To go on from the current setup, close this form and open it again.",
  "web.machineFeeds.signal.sinceUnread":
    "This signal’s setup has changed since you opened this form, and Hum couldn’t load how it is now. What’s in this form wasn’t saved. Close this form and open it again.",
  "web.machineFeeds.signal.sinceShown":
    "This signal’s setup has changed since you opened this form, so nothing was saved. The form now shows the current setup.",
  "web.machineFeeds.signal.gone":
    "This signal is no longer here. What’s in this form wasn’t saved.",
  "web.machineFeeds.rename.since":
    "This feed has changed since you opened this. Its name now is {name}. The new name wasn’t saved. To rename it, close this and open it again.",
  "web.machineFeeds.rename.sinceUnread":
    "This feed has changed since you opened this, and Hum couldn’t load its name now. The new name wasn’t saved. Close this and open it again.",
  "web.machineFeeds.rename.sinceShown":
    "This feed has changed since you opened this, so nothing was saved. This is its name now.",
  "web.machineFeeds.failure.not_found": "This feed was removed.",
  "web.machineFeeds.failure.sender_unavailable":
    "This integration no longer has a role at this site. Choose another.",
  "web.machineFeeds.failure.no_signals": "Add a signal first.",
  "web.machineFeeds.failure.test_invalid":
    "Hum couldn’t read this as an event. It needs an event_id and a signal, and only the fields shown.",
  "web.machineFeeds.test.title": "Test an event",
  "web.machineFeeds.test.intro":
    "Tests are kept apart for 7 days. They never reach a machine, meter, PM, report, notification or export.",
  "web.machineFeeds.test.event": "Event",
  "web.machineFeeds.test.startFrom": "Start from",
  "web.machineFeeds.test.orGateway":
    "Or have the gateway send to the test address.",
  "web.machineFeeds.test.go": "Test it",
  "web.machineFeeds.test.close": "Close",
  "web.machineFeeds.test.received": "Received",
  "web.machineFeeds.test.readsAs": "Hum reads it as",
  "web.machineFeeds.test.result": "Result",
  "web.machineFeeds.test.accepted": "Would be accepted",
  "web.machineFeeds.test.held": "Would be held",
  "web.machineFeeds.test.rejected": "Would be rejected",
  "web.machineFeeds.test.none": "No tests in the last 7 days.",
  "web.machineFeeds.test.loadFailed": "Couldn’t load the tests.",
  "web.machineFeeds.on.title": "Turn on {name} at {site}?",
  "web.machineFeeds.on.body":
    "From now on Hum saves what it sends for {signals} on {machines}. Earlier tests stay out.",
  "web.machineFeeds.on.changesTitle":
    "Turn on the changes to {name} at {site}?",
  "web.machineFeeds.on.changesBody":
    "From now on Hum saves what it sends for these signals as they are set up now.",
  "web.machineFeeds.on.cannot":
    "It can’t record a stop, change a meter or PM, or raise work.",
  "web.machineFeeds.on.recorded": "Recorded with your name in the audit trail.",
  "web.machineFeeds.on.keep": "Keep testing",
  "web.machineFeeds.on.keepOff": "Keep off",
  "web.machineFeeds.on.keepAsIs": "Not now",
  "web.machineFeeds.on.go": "Turn on",
  "web.machineFeeds.turn.changedTitle": "{name} has changed",
  "web.machineFeeds.turn.changedNow":
    "This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again.",
  "web.machineFeeds.turn.sinceUnread":
    "This feed has changed since you opened this, so this wasn’t saved. Hum couldn’t load how it’s set up now. Close this, then open it again.",
  "web.machineFeeds.turn.alreadyOn": "{name} is already on",
  "web.machineFeeds.turn.nothingOn":
    "No signal is waiting to be turned on. There’s nothing left to do.",
  "web.machineFeeds.turn.noSignals": "{name} has no signals",
  "web.machineFeeds.turn.nothingSignals":
    "There’s nothing to turn on. Add a signal first.",
  "web.machineFeeds.turn.alreadyOff": "{name} is already off",
  "web.machineFeeds.turn.nothingOff": "There’s nothing left to turn off.",
  "web.machineFeeds.turn.close": "Close",
  "web.machineFeeds.off.title": "Turn off {name} at {site}?",
  "web.machineFeeds.off.body":
    "Hum stops saving what it sends. Readings already saved stay.",
  "web.machineFeeds.off.keep": "Keep on",
  "web.machineFeeds.off.go": "Turn off",
  "web.machineFeeds.remove.title": "Remove {name}?",
  "web.machineFeeds.remove.body":
    "Hum stops saving what it sends, and its readings no longer show on machines. A full export still holds what it saved.",
  "web.machineFeeds.remove.signalBody":
    "Hum rejects what comes under this name from now on, and its readings no longer show on the machine. A full export still holds what was saved.",
  "web.machineFeeds.remove.keep": "Keep it",
  "web.machineFeeds.remove.go": "Remove",
  "web.machineFeeds.rename.title": "Rename {name}",
  "web.machineFeeds.events": "Events",
  "web.machineFeeds.events.filter": "Show",
  "web.machineFeeds.events.all": "All",
  "web.machineFeeds.events.happened": "Happened",
  "web.machineFeeds.events.reached": "Reached Hum",
  "web.machineFeeds.events.signal": "Signal",
  "web.machineFeeds.events.received": "Received",
  "web.machineFeeds.events.readAs": "Read as",
  "web.machineFeeds.events.result": "Result",
  "web.machineFeeds.events.accepted": "Accepted",
  "web.machineFeeds.events.held": "Held",
  "web.machineFeeds.events.rejected": "Rejected",
  "web.machineFeeds.events.none": "Nothing has arrived yet.",
  "web.machineFeeds.events.noneOf": "No events with this result.",
  "web.machineFeeds.events.loading": "Loading events",
  "web.machineFeeds.events.loadFailed": "Couldn’t load events.",
  "web.machineFeeds.events.older": "Show older",
  "web.machineFeeds.events.tryAgain": "Try again",
  "web.machineFeeds.events.open":
    "{signal}, {received}, {result}, reached Hum {time}",
  "web.machineFeeds.event.machine": "Machine",
  "web.machineFeeds.event.setup": "Signal setup",
  "web.machineFeeds.event.version": "Version {number}, {date}",
  "web.machineFeeds.event.id": "Event ID",
  "web.machineFeeds.event.sent": "Sent",
  "web.machineFeeds.event.once": "Once",
  "web.machineFeeds.event.times": "{count} times, saved once",
  "web.machineFeeds.event.conflicts": {
    one: "{count} delivery with other values under this ID, not saved",
    other: "{count} deliveries with other values under this ID, not saved",
  },
  "web.machineFeeds.event.gone": "This event is no longer here.",
  "web.machineFeeds.reading": "{what}, {value}",
  "web.machineFeeds.readingAt": "{machine}, {reading} at {time}",
  "web.machineFeeds.noTime": "No usable time",
  "web.machineFeeds.noValue": "No value",
  "web.machineFeeds.noQuality": "no quality",
  "web.machineFeeds.nothing": "–",
  "web.machineFeeds.asset.title": "Machine signals",
  "web.machineFeeds.asset.from": "From",
  "web.machineFeeds.asset.loadFailed": "Couldn’t load machine signals",
  "web.machineFeeds.asset.offline": "Connect to see them.",
  "web.machineFeeds.said.saved": "{name} saved.",
  "web.machineFeeds.said.on": "{name} is on.",
  "web.machineFeeds.said.off": "{name} is off.",
  "web.machineFeeds.said.removed": "{name} removed.",
  "web.machineFeeds.said.alreadyHad":
    "Hum already had {name}. What you just entered wasn’t saved.",
  "web.machineFeeds.said.wasRemoved": "{name} was removed.",
  "web.machineFeeds.said.tested": "{result}. {reason}",
  "web.machineFeeds.audit.state": "State",
  "web.machineFeeds.audit.words": "Values",
  "web.machineFeeds.audit.version": "Setup version",
  "web.machineFeeds.audit.approved": "Version turned on",
  "web.webhooks.leave":
    "Leaving discards what you typed for webhooks at {site}, and any signing secret you haven’t copied.",
  "web.webhooks.state.on": "On",
  "web.webhooks.state.paused": "Paused, {day}",
  "web.webhooks.state.pausedBy": "Paused by {name}, {day}",
  "web.webhooks.state.switchedOff": "Switched off",
  "web.webhooks.state.restore": "Off since the restore on {day}",
  "web.webhooks.spoken.on": "{name}, on",
  "web.webhooks.spoken.paused": "{name}, paused",
  "web.webhooks.spoken.failures": "{name}, switched off after failures",
  "web.webhooks.spoken.restore": "{name}, off since a restore",
  "web.webhooks.oldSecretGone": "Its old signing secret no longer works.",
  "web.webhooks.retrying": {
    one: "1 delivery is being tried again.",
    other: "{count} deliveries are being tried again.",
  },
  "web.webhooks.triedAbout": "Tried about {count} times over {span}.",
  "web.webhooks.days": { one: "1 day", other: "{count} days" },
  "web.webhooks.lastAnswer": "Last answer: {status} at {time}.",
  "web.webhooks.lastAnswerOn": "Last answer: {status} on {day} at {time}.",
  "web.webhooks.noAnswerByDay": "No answer by {day} at {time}.",
  "web.webhooks.resendable": {
    one: "1 event can still be sent by hand",
    other: "{count} events can still be sent by hand",
  },
  "web.webhooks.skipped": {
    one: "1 event skipped",
    other: "{count} events skipped",
  },
  "web.webhooks.noAccess":
    "{account} has no role here any more, so nothing is sent.",
  "web.webhooks.oldSecret": "Old secret works until {time}",
  "web.webhooks.events": { one: "1 event", other: "{count} events" },
  "web.webhooks.runsAsFact": "runs as {account}",
  "web.webhooks.lastAccepted": "last accepted {time}",
  "web.webhooks.more": "More for {name}",
  "web.webhooks.pause": "Pause",
  "web.webhooks.resume": "Resume",
  "web.webhooks.switchOn": "Switch on",
  "web.webhooks.switchOnWithSecret": "Switch on and issue new secret",
  "web.webhooks.newSecret": "New signing secret",
  "web.webhooks.showDeliveries": "Show its deliveries",
  "web.webhooks.remove": "Remove",
  "web.webhooks.isOn": "{name} is on.",
  "web.webhooks.isPaused": "{name} is paused.",
  "web.webhooks.saved": "{name} is saved.",
  "web.webhooks.removed": "{name} is removed.",
  "web.webhooks.field.name": "Name",
  "web.webhooks.field.address": "Address",
  "web.webhooks.addressExample": "https://example.com/hum",
  "web.webhooks.field.runsAs": "Runs as",
  "web.webhooks.runsAsHelp":
    "Hum sends only what this role may see. A change to the role applies from the next send.",
  "web.webhooks.newAccount": "A new one for this webhook",
  "web.webhooks.choose": "Choose",
  "web.webhooks.field.role": "Role",
  "web.webhooks.field.events": "Events",
  "web.webhooks.searchEvents": "Search events",
  "web.webhooks.noEventsFound": "No events match.",
  "web.webhooks.chosen": "{count} chosen",
  "web.webhooks.groupChosen": "{group}, {picked} of {count} chosen",
  "web.webhooks.groupCount": "{picked} of {count}",
  "web.webhooks.cantSee":
    "{role} can’t see these, so nothing is sent for them.",
  "web.webhooks.neverSent":
    "Only the person who asked for a report can open it, so nothing is sent for these.",
  "web.webhooks.noneChosen":
    "No events chosen. It sends only when an automation rule calls it.",
  "web.webhooks.importsSilent": "Imports and restores send nothing.",
  "web.webhooks.cancel": "Cancel",
  "web.webhooks.save": "Save webhook",
  "web.webhooks.showTheirs": "Show their version",
  "web.webhooks.error.noName": "Give the webhook a name.",
  "web.webhooks.error.longName": "Use a name of 200 characters or fewer.",
  "web.webhooks.error.noAddress": "Add an address.",
  "web.webhooks.error.noAccount": "Choose what it runs as.",
  "web.webhooks.error.noRole": "Choose a role.",
  "web.webhooks.error.requesterRole":
    "Choose another role. A Requester sees only their own requests.",
  "web.webhooks.error.unknownEvent":
    "Hum doesn’t know one of these events any more. Reload the page, then choose again.",
  "web.webhooks.address.invalid":
    "Hum can’t use this address. Use a full one, such as https://example.com/hum, with no username or password in it.",
  "web.webhooks.address.https": "Use an address that starts with https://.",
  "web.webhooks.address.cloudInternal":
    "Hum never sends here. This address belongs to the machine Hum runs on.",
  "web.webhooks.address.privateOnCloud":
    "This address is inside a private network. Hum Cloud can only reach public ones.",
  "web.webhooks.address.privateUnstated":
    "This address is inside a private network.",
  "web.webhooks.address.private":
    "This address is inside your own network. You can allow that under Private addresses.",
  "web.webhooks.address.special":
    "Hum can’t send to this kind of address. Use one that other computers can reach.",
  "web.webhooks.address.notFound":
    "Hum can’t find this address. Check the spelling.",
  "web.webhooks.address.noAnswer":
    "Nothing answered at this address. Check that the system there is running, then save again.",
  "web.webhooks.certificate.expiredOn":
    "This address’s certificate expired on {day}. Renew it there, then save again.",
  "web.webhooks.certificate.expired":
    "This address’s certificate has expired. Renew it there, then save again.",
  "web.webhooks.certificate.early":
    "This address’s certificate isn’t valid yet. Check its dates there, then save again.",
  "web.webhooks.certificate.wrongName":
    "This address’s certificate is for another name. Correct it there, then save again.",
  "web.webhooks.certificate.untrusted":
    "This address’s certificate isn’t from an issuer Hum trusts. Replace it there, then save again.",
  "web.webhooks.failure.noAnswer":
    "Hum didn’t answer. Try again. Nothing is done twice.",
  "web.webhooks.failure.unknown":
    "Hum couldn’t do that. Reload the page, then try again.",
  "web.webhooks.failure.removed":
    "This webhook was removed. Close this, and add it again if you still need it.",
  "web.webhooks.failure.addedThenRemoved":
    "This webhook was saved, then removed. Save again to add it back.",
  "web.webhooks.failure.badRequest":
    "Hum couldn’t read that. Nothing changed. Reload the page, then try again.",
  "web.webhooks.failure.changedSince":
    "This was changed again after you saved it. Check it before you go on.",
  "web.webhooks.failure.mayBeDone":
    "Hum may have done this already. Check its state here before you try again.",
  "web.webhooks.failure.settingChanged":
    "Private addresses changed while this was saving. Try again.",
  "web.webhooks.failure.accountUnavailable":
    "This account can’t be used here any more. Choose another.",
  "web.webhooks.failure.noSecretKey":
    "Hum can’t keep signing secrets on this server yet. Nothing changed. Ask whoever runs Hum to set HUM_WEBHOOK_SECRET_KEY.",
  "web.webhooks.failure.alreadyOn": "This webhook is on already.",
  "web.webhooks.failure.alreadyOff": "This webhook is off already.",
  "web.webhooks.failure.off":
    "This webhook is off. Switch it on first, then issue a new secret.",
  "web.webhooks.failure.cloud":
    "Hum Cloud can only reach public addresses. Nothing changed.",
  "web.webhooks.failure.changedBy": "{name} changed this webhook at {time}.",
  "web.webhooks.failure.changedBySomeone":
    "Someone changed this webhook at {time}.",
  "web.webhooks.secret.title": "Signing secret",
  "web.webhooks.secret.copyNow":
    "Copy {name}’s signing secret now. You won’t see it again.",
  "web.webhooks.secret.copy": "Copy",
  "web.webhooks.secret.done": "Done",
  "web.webhooks.secret.help":
    "The system that listens uses it to check that a delivery came from Hum.",
  "web.webhooks.secret.lost":
    "{name} was saved, but its secret didn’t reach this page.",
  "web.webhooks.secret.issue": "Issue new secret",
  "web.webhooks.rotateTitle": "Issue a new signing secret for {name}?",
  "web.webhooks.rotateBody":
    "The old one keeps working for 24 hours, until {time} tomorrow. Put the new one in the system that listens before then.",
  "web.webhooks.test.send": "Send test event",
  "web.webhooks.test.unsaved": "Save first, then test.",
  "web.webhooks.test.paused": "Resume it first, then test.",
  "web.webhooks.test.restore": "Switch it on first, then test.",
  "web.webhooks.test.accepted": "Accepted. {name} answered {status} at {time}.",
  "web.webhooks.test.acceptedNoStatus": "Accepted. {name} answered at {time}.",
  "web.webhooks.test.notSent":
    "Not sent. Hum can’t use this address any more. Open Edit and save it to see why.",
  "web.webhooks.test.mayBeSent":
    "Hum may have sent this test already. Send another if it didn’t arrive.",
  "web.webhooks.test.lost":
    "Hum didn’t answer, so this test may or may not have been sent. Trying again won’t send it twice.",
  "web.webhooks.test.refused": "Not accepted. It answered {status} at {time}.",
  "web.webhooks.test.noAnswer": "No answer by {time}.",
  "web.webhooks.private.title": "Private addresses",
  "web.webhooks.private.allow": "Allow addresses inside your own network",
  "web.webhooks.private.allowHelp":
    "For a system in the plant that isn’t on the internet. Addresses that belong to a cloud machine itself stay refused.",
  "web.webhooks.private.http": "Also allow plain http",
  "web.webhooks.private.httpHelp":
    "Anyone on that network could read what is sent.",
  "web.webhooks.private.offTitle": "Stop allowing private addresses?",
  "web.webhooks.private.httpOffTitle": "Stop allowing plain http?",
  "web.webhooks.private.willFail": {
    one: "{names} sends to an address inside your network. Its deliveries will fail.",
    other:
      "{names} send to addresses inside your network. Their deliveries will fail.",
  },
  "web.webhooks.private.keep": "Keep it on",
  "web.webhooks.private.off": "Switch off",
  "web.webhooks.parked": "What you typed for the webhook is kept.",
  "web.webhooks.unpark": "Go back to it",
  "web.webhooks.removeTitle": "Remove {name}?",
  "web.webhooks.removeBody":
    "Hum stops sending to it now. Its deliveries stay in the log until they are 30 days old.",
  "web.webhooks.removeCalledBy": "“{rule}” calls it and will send nothing.",
  "web.webhooks.removeKeep": "Keep it",
  "web.webhooks.removeConfirm": "Remove webhook",
  "web.webhooks.group.workOrders": "Work orders",
  "web.webhooks.group.requests": "Requests",
  "web.webhooks.group.assets": "Assets",
  "web.webhooks.group.locations": "Locations",
  "web.webhooks.group.pms": "PMs",
  "web.webhooks.group.meterReadings": "Meter readings",
  "web.webhooks.group.documents": "Documents",
  "web.webhooks.group.flags": "Equipment flags",
  "web.webhooks.group.parts": "Parts",
  "web.webhooks.group.stockAlerts": "Stock alerts",
  "web.webhooks.group.transfers": "Stock transfers",
  "web.webhooks.group.purchaseRequests": "Purchase requests",
  "web.webhooks.group.purchaseOrders": "Purchase orders",
  "web.webhooks.group.vendors": "Vendors",
  "web.webhooks.group.conflicts": "Conflicts and review",
  "web.webhooks.group.reports": "Reports",
  "web.webhooks.group.site": "Daily summaries",
  "web.webhooks.group.home": "Home",
  "web.webhooks.group.agents": "Agents",
  "web.webhooks.group.agentProposals": "Agent proposals",
  "web.webhooks.event.assigned": "Work order assigned",
  "web.webhooks.event.onHold": "Work order put on hold",
  "web.webhooks.event.movedBack": "Work order moved back",
  "web.webhooks.event.cancelled": "Work order cancelled",
  "web.webhooks.event.reopened": "Work order reopened",
  "web.webhooks.event.rescheduled": "Work order moved to another day or shift",
  "web.webhooks.event.safetyProcedure": "Safety procedure waiting for approval",
  "web.webhooks.event.approvalWaiting": "Work order waiting for approval",
  "web.webhooks.event.approvalApproved": "Work order approved",
  "web.webhooks.event.approvalRejected": "Work order approval rejected",
  "web.webhooks.event.approvalReassigned": "Work order approval reassigned",
  "web.webhooks.event.flagHandled": "Equipment flag handled",
  "web.webhooks.event.requestDecided": "Request approved, merged or rejected",
  "web.webhooks.event.requesterMessage": "Message sent to a requester",
  "web.webhooks.event.conflict": "Offline change waiting to be settled",
  "web.webhooks.event.mentioned": "Someone mentioned in a comment",
  "web.webhooks.event.commented": "Comment added to a work order",
  "web.webhooks.event.due": "Work order due today or overdue",
  "web.webhooks.event.purchasePlan": "Buying for a work order changed",
  "web.webhooks.event.reportReady": "Report ready",
  "web.webhooks.event.reportFailed": "Report couldn’t be prepared",
  "web.webhooks.event.reportFileReady": "Report file ready to download",
  "web.webhooks.event.reportFileFailed": "Report file couldn’t be made",
  "web.firstWeek.title": "Your first week",
  "web.firstWeek.count": "{done} of {total} done",
  "web.firstWeek.countSkipped": "{done} of {total} done, {skipped} skipped",
  "web.firstWeek.asOf": "as of {time}",
  "web.firstWeek.loading": "Loading your first week",
  "web.firstWeek.failed": "Your first week didn’t load",
  "web.firstWeek.countFailed": "The count didn’t load",
  "web.firstWeek.options": "Your first week options",
  "web.firstWeek.hide": "Hide this list",
  "web.firstWeek.hidden": "Your first week is hidden",
  "web.firstWeek.undo": "Undo",
  "web.firstWeek.skip": "Skip",
  "web.firstWeek.skipStep": "Skip {title}",
  "web.firstWeek.putBack": "Put it back",
  "web.firstWeek.putBackStep": "Put it back: {title}",
  "web.firstWeek.notSaved": "That didn’t save. Try again.",
  "web.firstWeek.finished":
    "That’s the first week done. This list won’t be here next time. It stays in your account menu.",
  "web.firstWeek.onlySkipped": "Everything you didn’t skip is done.",
  "web.firstWeek.step": "Step {at} of {total}, {title}, {state}",
  "web.firstWeek.stepNext": "Step {at} of {total}, {title}, {state}, next",
  "web.firstWeek.state.done": "done",
  "web.firstWeek.state.skipped": "skipped",
  "web.firstWeek.state.toDo": "not done",
  "web.firstWeek.state.unknown": "not counted",
  "web.firstWeek.state.doneAlone": "Done",
  "web.firstWeek.doneToday": "Done today",
  "web.firstWeek.doneOn": "Done on {day}",
  "web.firstWeek.skippedFact": "Skipped. {fact}",
  "web.firstWeek.said.done": "{title} is done.",
  "web.firstWeek.said.skipped": "{title} skipped.",
  "web.firstWeek.said.putBack": "{title} put back.",
  "web.firstWeek.said.count": "{words}.",
  "web.firstWeek.data.title": "Bring in your data",
  "web.firstWeek.data.none":
    "Nothing here yet. Import from the system you use now, or add your first assets by hand.",
  "web.firstWeek.data.assets": {
    one: "{shown} asset",
    other: "{shown} assets",
  },
  "web.firstWeek.data.parts": { one: "{shown} part", other: "{shown} parts" },
  "web.firstWeek.data.both": "{assets} and {parts}",
  "web.firstWeek.data.some":
    "{what} here so far. Import from the system you use now, or add your first assets by hand.",
  "web.firstWeek.data.done": "{what}, the first on {day}",
  "web.firstWeek.data.doneToday": "{what}, the first today",
  "web.firstWeek.data.import": "Import",
  "web.firstWeek.data.addAsset": "Add an asset",
  "web.firstWeek.labels.title": "Print QR labels",
  "web.firstWeek.labels.none": "Anyone can scan one to report a problem",
  "web.firstWeek.labels.done": {
    one: "{labelled} of {assets} asset has a label",
    other: "{labelled} of {assets} assets have a label",
  },
  "web.firstWeek.labels.print": "Print labels",
  "web.firstWeek.people.title": "Invite your people",
  "web.firstWeek.people.none": "Only you so far",
  "web.firstWeek.people.others": {
    one: "{shown} other is here, not invited yet",
    other: "{shown} others are here, none invited yet",
  },
  "web.firstWeek.people.imported": {
    one: "{shown} came in with the import, not invited yet",
    other: "{shown} came in with the import, none invited yet",
  },
  "web.firstWeek.people.done": "{invited} invited, {joined}",
  "web.firstWeek.people.joined": {
    one: "{shown} has joined",
    other: "{shown} have joined",
  },
  "web.firstWeek.people.invite": "Invite people",
  "web.firstWeek.pms.title": "Review and switch on your PMs",
  "web.firstWeek.pms.none": "No PMs yet",
  "web.firstWeek.pms.imported":
    "{off} came in switched off, so none has raised work yet",
  "web.firstWeek.pms.off": {
    one: "{shown} is switched off, so it hasn’t raised work yet",
    other: "{shown} are switched off, so none has raised work yet",
  },
  "web.firstWeek.pms.on": {
    one: "{shown} of {pms} is on",
    other: "{shown} of {pms} are on",
  },
  "web.firstWeek.pms.review": {
    one: "Review {shown} PM",
    other: "Review {shown} PMs",
  },
  "web.firstWeek.pms.add": "Add a PM",
  "web.firstWeek.close.title": "Close a work order from a phone",
  "web.firstWeek.close.none": "No work orders yet",
  "web.firstWeek.close.notReady": "None is ready to close yet",
  "web.firstWeek.close.complete": {
    one: "{shown} is complete, ready to close",
    other: "{shown} are complete, ready to close",
  },
  "web.firstWeek.close.closed": "{closed} closed so far, none from a phone",
  "web.firstWeek.close.done": "{record}, by {name} on {day}",
  "web.firstWeek.close.doneToday": "{record}, by {name} today",
  "web.firstWeek.close.open": { one: "Open it", other: "Open the {shown}" },
  "web.firstWeek.close.openAll": "Open work orders",
  "web.firstWeek.suggestion.chip": "AI suggestion",
  "web.firstWeek.suggestion.from": "From",
  "web.firstWeek.suggestion.more": "and {more} more",
  "web.firstWeek.suggestion.today": "Today, {time}",
  "web.firstWeek.suggestion.on": "{day}, {time}",
  "web.firstWeek.report.title": "Look at your first report",
  "web.firstWeek.report.none": "There’s something to read once work is closed",
  "web.firstWeek.report.closed": {
    one: "{shown} work order closed this week, so there is something to read",
    other:
      "{shown} work orders closed this week, so there is something to read",
  },
  "web.firstWeek.report.done": "{record}, {day}",
  "web.firstWeek.report.doneToday": "{record}, today",
  "web.firstWeek.report.opened": "Opened on {day}",
  "web.firstWeek.report.openedToday": "Opened today",
  "web.firstWeek.report.open": "Open Reports",
} as const satisfies Catalog;
