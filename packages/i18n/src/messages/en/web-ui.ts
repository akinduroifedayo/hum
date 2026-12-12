import type { Catalog } from "../../index.ts";

// English words for the copied web parts in apps/web/src/ui and their proof
// page in apps/web/src/ui-proof (#881), keyed "web-ui.<area>.<what>". Apart
// from the web catalog, so a shipped screen carries them only once it uses a
// part. Keys never change meaning: give changed words a new key.
export const webUi = {
  "web-ui.ProofPage.title": "Parts proof",
  "web-ui.ProofPage.theme": "Theme",
  "web-ui.ProofPage.light": "Light",
  "web-ui.ProofPage.dark": "Dark",
  "web-ui.ProofPage.reduceMotion": "Reduce motion",
  "web-ui.ProofPage.gallery": "Gallery",
  "web-ui.ProofPage.galleryNote":
    "Every copied part in each state it has. Hover, focus and pressed are forced so a still capture shows them.",
  "web-ui.spinner.loading": "Loading",
  "web-ui.label.optional": "(optional)",
  "web-ui.close-button.close": "Close",
  "web-ui.combobox.noResults": "No results",
  "web-ui.command-palette.close": "Close",
  "web-ui.command-palette.move": "Move",
  "web-ui.command-palette.open": "Open",
  "web-ui.command-palette.escapeKey": "Esc",
  "web-ui.toast.dismiss": "Dismiss",
  "web-ui.gallery.longAction": "Save and send to the whole night shift",
  "web-ui.gallery.save": "Save",
  "web-ui.gallery.cancel": "Cancel",
  "web-ui.gallery.add": "Add",
  "web-ui.gallery.delete": "Delete",
  "web-ui.gallery.undo": "Undo",
  "web-ui.gallery.more": "More",
  "web-ui.gallery.close": "Close",
  "web-ui.gallery.status.readiness": "Readiness",
  "web-ui.gallery.status.noOneYet": "No one yet",
  "web-ui.gallery.status.all": "All",
  "web-ui.gallery.status.ready": "Ready",
  "web-ui.gallery.status.notReady": "Not ready",
  "web-ui.gallery.status.down": "Down",
  "web-ui.gallery.status.crewA": "Crew A",
  "web-ui.gallery.status.crewB": "Crew B",
  "web-ui.gallery.status.nightShift": "Night shift",
  "web-ui.gallery.status.danaReyes": "Dana Reyes",
  "web-ui.gallery.status.marcoVLez": "Marco Vélez",
  "web-ui.gallery.status.oluwaseunAdeyemiWhitaker":
    "Oluwaseun Adeyemi-Whitaker",
  "web-ui.gallery.status.ahmedSiddiqui": "Ahmed Siddiqui",
  "web-ui.gallery.status.peopleOnWo1048": "People on WO-1048",
  "web-ui.gallery.status.notReadyWaitingForMachine":
    "Not ready · Waiting for machine access",
  "web-ui.gallery.status.needsReview": "Needs review",
  "web-ui.gallery.status.sent": "Sent",
  "web-ui.gallery.status.locked": "Locked",
  "web-ui.gallery.status.scheduled": "Scheduled",
  "web-ui.gallery.status.backlog": "Backlog",
  "web-ui.gallery.status.agent": "Agent",
  "web-ui.gallery.status.holdReasonWaitingForMachine":
    "Hold reason: Waiting for machine access",
  "web-ui.gallery.status.statusPlannedScheduled": "Status: Planned, Scheduled",
  "web-ui.gallery.status.crews": "Crews",
  "web-ui.gallery.status.pickAtLeastOneCrew": "Pick at least one crew.",
  "web-ui.gallery.status.casePackerCp04Runs":
    "Case Packer CP-04 runs on these crews.",
  "web-ui.gallery.status.nightShiftWeekendsAndHoliday":
    "Night shift, weekends and holiday cover",
  "web-ui.gallery.choice.view": "View",
  "web-ui.gallery.choice.details": "Details",
  "web-ui.gallery.choice.activityFromEveryShiftThis":
    "Activity from every shift this week",
  "web-ui.gallery.choice.activity": "Activity",
  "web-ui.gallery.choice.units": "Units",
  "web-ui.gallery.choice.us": "US",
  "web-ui.gallery.choice.metric": "Metric",
  "web-ui.gallery.choice.driveMotorM304": "Drive Motor M-304",
  "web-ui.gallery.choice.activityAndCommentsFromCrew":
    "Activity and comments from Crew A",
  "web-ui.gallery.choice.driveMotorM304Line": "Drive Motor M-304, Line 3.",
  "web-ui.gallery.choice.12UpdatesSinceMonday": "12 updates since Monday.",
  "web-ui.gallery.choice.notifyTheRequester": "Notify the requester",
  "web-ui.gallery.choice.allShifts": "All shifts",
  "web-ui.gallery.choice.chooseWhetherTheRequesterHears":
    "Choose whether the requester hears about this.",
  "web-ui.gallery.choice.theyGetOneMessageWhen":
    "They get one message when the work order is complete.",
  "web-ui.gallery.choice.notifyTheRequesterWhenThe":
    "Notify the requester when the work order is complete, with the close-out notes",
  "web-ui.gallery.choice.shifts": "Shifts",
  "web-ui.gallery.choice.chooseAtLeastOneShift": "Choose at least one shift.",
  "web-ui.gallery.choice.dayShift": "Day shift",
  "web-ui.gallery.choice.nightShiftIncludingTheWeekend":
    "Night shift, including the weekend changeover crew",
  "web-ui.gallery.choice.shift": "Shift",
  "web-ui.gallery.choice.chooseAShift": "Choose a shift.",
  "web-ui.gallery.choice.humPlansTheWeekAround":
    "Hum plans the week around it.",
  "web-ui.gallery.choice.notifyTheRequesterWhenThe2":
    "Notify the requester when the work order is complete",
  "web-ui.gallery.fields.waitingForParts": "Waiting for parts",
  "web-ui.gallery.fields.longAssetValue":
    "Case Packer CP-04, infeed conveyor drive and guard",
  "web-ui.gallery.fields.waitingForAccess": "Waiting for access",
  "web-ui.gallery.fields.waitingForThePlannedShutdown":
    "Waiting for the planned shutdown window on Line 3",
  "web-ui.gallery.fields.waitingForShutdown": "Waiting for shutdown",
  "web-ui.gallery.fields.waitingForVendor": "Waiting for vendor",
  "web-ui.gallery.fields.assetShownOnTheWork":
    "Asset shown on the work order and on every printed label",
  "web-ui.gallery.fields.useTheNameOnThe": "Use the name on the asset's plate.",
  "web-ui.gallery.fields.asset": "Asset",
  "web-ui.gallery.fields.enterTheAssetsName": "Enter the asset's name.",
  "web-ui.gallery.fields.noteForTheNextShift":
    "Note for the next shift, shown on the work order",
  "web-ui.gallery.fields.note": "Note",
  "web-ui.gallery.fields.theCrewOnThisWork":
    "The crew on this work order sees it.",
  "web-ui.gallery.fields.addANoteBeforeYou":
    "Add a note before you close the work order.",
  "web-ui.gallery.fields.replacedTheDriveBeltOn":
    "Replaced the drive belt on Case Packer CP-04 and checked the tension. Guard bolts were loose; tightened and marked. Watch for a squeal on start-up.",
  "web-ui.gallery.fields.replacedTheDriveBelt": "Replaced the drive belt.",
  "web-ui.gallery.fields.quantity": "Quantity",
  "web-ui.gallery.fields.drawnFromStores": "Drawn from stores.",
  "web-ui.gallery.fields.enterANumberFrom1": "Enter a number from 1 to 50.",
  "web-ui.gallery.fields.reasonTheWorkIsOn":
    "Reason the work is on hold, shown to the requester",
  "web-ui.gallery.fields.holdReason": "Hold reason",
  "web-ui.gallery.fields.theRequesterSeesThis": "The requester sees this.",
  "web-ui.gallery.fields.chooseAReason": "Choose a reason.",
  "web-ui.gallery.fields.chooseAReason2": "Choose a reason",
  "web-ui.gallery.fields.leadTechnicianForThisWork":
    "Lead technician for this work order",
  "web-ui.gallery.fields.assignee": "Assignee",
  "web-ui.gallery.fields.onlyPeopleAtDallasPlant":
    "Only people at Dallas Plant 02.",
  "web-ui.gallery.fields.chooseSomeoneFromTheList":
    "Choose someone from the list.",
  "web-ui.gallery.fields.searchPeople": "Search people",
  "web-ui.gallery.overlays.reason": "Reason",
  "web-ui.gallery.overlays.waitingOnAPartFrom": "Waiting on a part from stores",
  "web-ui.gallery.overlays.putWo1048OnHold": "Put WO-1048 on hold",
  "web-ui.gallery.overlays.itLeavesTheScheduleUntil":
    "It leaves the schedule until someone resumes it.",
  "web-ui.gallery.overlays.putOnHold": "Put on hold",
  "web-ui.gallery.overlays.leavePage": "Leave page",
  "web-ui.gallery.overlays.leaveWithoutSaving": "Leave without saving?",
  "web-ui.gallery.overlays.yourChangesToCasePacker":
    "Your changes to Case Packer CP-04 are not saved.",
  "web-ui.gallery.overlays.keepEditing": "Keep editing",
  "web-ui.gallery.overlays.discard": "Discard",
  "web-ui.gallery.overlays.danaReyesOpenedWo1048":
    "Dana Reyes opened WO-1048 for Case Packer CP-04.",
  "web-ui.gallery.overlays.marcoVLezAddedA":
    "Marco Vélez added a reading: gearbox temperature 71 degrees.",
  "web-ui.gallery.overlays.priyaNairAssignedTheWork":
    "Priya Nair assigned the work order to Sam Kim.",
  "web-ui.gallery.overlays.samKimPutWo1048":
    "Sam Kim put WO-1048 on hold: waiting on a part from stores.",
  "web-ui.gallery.overlays.tomSRuizResumedWo":
    "Tomás Ruiz resumed WO-1048 when the part arrived.",
  "web-ui.gallery.overlays.samKimClosedWo1048":
    "Sam Kim closed WO-1048 with a note on the drive belt.",
  "web-ui.gallery.overlays.exportAuditTrail": "Export audit trail",
  "web-ui.gallery.overlays.everyChangeToWo1048":
    "Every change to WO-1048 and Case Packer CP-04, oldest first.",
  "web-ui.gallery.overlays.export": "Export",
  "web-ui.gallery.overlays.danaReyesMovesToTuesdays":
    "Dana Reyes moves to Tuesday's early shift.",
  "web-ui.gallery.overlays.marcoVLezTakesWo":
    "Marco Vélez takes WO-1048 on Case Packer CP-04.",
  "web-ui.gallery.overlays.priyaNairIsAwayOn": "Priya Nair is away on Friday.",
  "web-ui.gallery.overlays.scheduleChanges": "Schedule changes",
  "web-ui.gallery.overlays.bottomSheet": "Bottom sheet",
  "web-ui.gallery.overlays.threeChangesToThisWeeks":
    "Three changes to this week's plan.",
  "web-ui.gallery.overlays.applyChanges": "Apply changes",
  "web-ui.gallery.overlays.opensInSpreadsheet":
    "The file opens in any spreadsheet app.",
  "web-ui.gallery.overlays.reasonStaysOffline":
    "No connection. Your reason stays here until you are back online.",
  "web-ui.gallery.overlays.openWo1048": "Open WO-1048",
  "web-ui.gallery.overlays.putOnHold2": "Put on hold…",
  "web-ui.gallery.overlays.copyLink": "Copy link",
  "web-ui.gallery.overlays.cancelWorkOrderAsks": "Cancel work order…",
  "web-ui.gallery.overlays.startWork": "Start work",
  "web-ui.gallery.overlays.startWorkBlocked":
    "Permit or lockout must be met before work can start",
  "web-ui.gallery.overlays.priority": "Priority",
  "web-ui.gallery.overlays.dueDate": "Due date",
  "web-ui.gallery.overlays.putWo1048OnCase":
    "Put WO-1048 on Case Packer CP-04 on hold until stores restock the drive belt",
  "web-ui.gallery.overlays.itLeavesTheScheduleUntil2":
    "It leaves the schedule until someone resumes it. Dana Reyes and Sam Kim are told.",
  "web-ui.gallery.overlays.auditTrailExportIsReady":
    "Audit trail export is ready",
  "web-ui.gallery.overlays.download": "Download",
  "web-ui.gallery.overlays.casePackerCp04Is":
    "Case Packer CP-04 is set up with three meters, two procedures and a weekly lubrication schedule for Marco Vélez",
  "web-ui.gallery.overlays.priyaNairsTimeSheetFor":
    "Priya Nair's time sheet for the week is approved",
  "web-ui.gallery.overlays.showExportToast": "Show export toast",
  "web-ui.gallery.overlays.casePackerCp04Set": "Case Packer CP-04 set up",
  "web-ui.gallery.overlays.showDoneToast": "Show done toast",
  "web-ui.gallery.overlays.exportProblem":
    "The audit trail export for Tulsa Plant 01 did not finish because the connection dropped before the file was ready. Nothing was lost.",
  "web-ui.gallery.overlays.tryAgain": "Try again",
  "web-ui.gallery.overlays.showProblemToast": "Show problem toast",
  "web-ui.gallery.overlays.casePackerCp04": "Case Packer CP-04",
  "web-ui.gallery.overlays.casePackerCp04Is2":
    "Case Packer CP-04 is due for lubrication by Marco Vélez on Thursday",
  "web-ui.gallery.overlays.aboutThisAsset": "About this asset",
  "web-ui.gallery.overlays.line2PackagingHallOwner":
    "Line 2, packaging hall. Owner: Priya Nair.",
  "web-ui.gallery.overlays.nextServiceLubricationDueThursday":
    "Next service: lubrication, due Thursday.",
  "web-ui.gallery.overlays.openAsset": "Open asset",
  "web-ui.gallery.overlays.assetDetails": "Asset details",
  "web-ui.gallery.overlays.workOrderActions": "Work order actions",
  "web-ui.gallery.overlays.sortBy": "Sort by",
  "web-ui.gallery.overlays.moreActionsForWo1048": "More actions for WO-1048",
  "web-ui.gallery.overlays.tomSRuizAndSam":
    "Tomás Ruiz and Sam Kim are told it leaves the schedule.",
  "web-ui.gallery.overlays.putWo1048OnCase2":
    "Put WO-1048 on Case Packer CP-04 on hold",
  "web-ui.gallery.overlays.exportTheAuditTrailFor":
    "Export the audit trail for every work order on this asset",
  "web-ui.gallery.overlays.cancelWorkOrderAndTellAsks":
    "Cancel work order and tell Dana Reyes…",
  "web-ui.gallery.overlays.sort": "Sort",
  "web-ui.gallery.overlays.sortWorkOrders": "Sort work orders",
  "web-ui.ProofPage.dialogChecks": "Dialog checks",
  "web-ui.ProofPage.dialogChecksNote":
    "The checks from #654, #656 and #679, run against the copied Modal and Drawer. Open each with the keyboard, then follow the steps.",
  "web-ui.ProofPage.check654":
    "#654, one frame: the form dialog, the confirmation and the side sheet share one header, body and footer, with the dismiss button first and the primary last.",
  "web-ui.ProofPage.check656":
    "#656, one title size: every title is in Section title type, Geist 15px, weight 600.",
  "web-ui.ProofPage.check679":
    "#679, focus return: Esc, × or the dismiss button closes the dialog and focus goes back to the button that opened it. While the form dialog is busy, Esc and × do nothing.",
  "web-ui.ProofPage.motionProposals": "Motion clips: proposals, not approved",
  "web-ui.ProofPage.motionProposalsNote":
    "The two Motion uses are proposed, not approved (DESIGN.md, motion limits). Each clip sits beside the CSS version Hum uses today. No shipped screen uses them.",
  "web-ui.motion.dragDown": "Drag the sheet down to dismiss it.",
  "web-ui.motion.dragTitle": "Drag to dismiss",
  "web-ui.motion.reset": "Show the toasts again",
  "web-ui.motion.sheetTitle": "Schedule changes",
  "web-ui.motion.showAgain": "Show the sheet again",
  "web-ui.motion.swipeTitle": "Swipe away and stack reflow",
  "web-ui.motion.toastExport": "Audit trail export is ready",
  "web-ui.motion.toastHold": "WO-1048 is on hold",
  "web-ui.motion.toastReading": "Reading saved for Drive Motor M-304",
  "web-ui.motion.cssVersion": "CSS version, as today",
  "web-ui.motion.motionProposal": "Motion · proposal, needs Ife's yes",
  "web-ui.picks.onGround": "On the page ground",
  "web-ui.picks.onSheet": "On a sheet",
  "web-ui.picks.default": "Hum's look, the default",
  "web-ui.picks.proposalLabel": "Proposal · needs Ife's yes",
  "web-ui.picks.bare": "Bare",
  "web-ui.picks.wrapped": "Inside a Hum screen",
  "web-ui.picks.queue": "Queue",
  "web-ui.picks.wo1048": "Chiller 2 tripping on high pressure",
  "web-ui.picks.wo1048Place": "Chiller 2 · Plant room B",
  "web-ui.picks.wo1051": "Quarterly check of rooftop air handlers",
  "web-ui.picks.wo1051Place": "AHU-3 · Roof",
  "web-ui.picks.wo1053": "Replace the worn drive belt",
  "web-ui.picks.wo1053Place": "Conveyor C-12 · Line 3",
  "web-ui.picks.wo1060": "Check the fire door closers",
  "web-ui.picks.wo1060Place": "Stair core B · Level 2",
  "web-ui.picks.high": "High",
  "web-ui.picks.medium": "Medium",
  "web-ui.picks.low": "Low",
  "web-ui.picks.corrective": "Corrective",
  "web-ui.picks.preventive": "Preventive",
  "web-ui.picks.inspection": "Inspection",
  "web-ui.picks.monNight": "Mon · Night",
  "web-ui.picks.tueDay": "Tue · Day",
  "web-ui.picks.wedDay": "Wed · Day",
  "web-ui.picks.thuDay": "Thu · Day",
  "web-ui.picks.danaReyes": "Dana Reyes",
  "web-ui.picks.samKim": "Sam Kim",
  "web-ui.picks.priyaNair": "Priya Nair",
  "web-ui.picks.marcoVelez": "Marco Vélez",
  "web-ui.picks.change1": "Moved to In progress",
  "web-ui.picks.change2": "Put on hold: waiting for parts",
  "web-ui.picks.change3": "Reading recorded: 1,204 running hours",
  "web-ui.picks.change4": "Planned for Thursday, day shift",
  "web-ui.picks.change5": "Lead changed from Sam Kim to Dana Reyes",
  "web-ui.picks.who": "Who",
  "web-ui.picks.everyone": "Everyone",
  "web-ui.picks.searchEntries": "Search entries",
  "web-ui.picks.open": "Open",
  "web-ui.picks.entries": "{n} entries",
  "web-ui.picks.p1": "P1 · Table frame and toolbar",
  "web-ui.picks.p1Advice":
    "Design lead: undecided. A tidier frame, but three rows take the room of four and a half. A still until the tables step.",
  "web-ui.picks.madeOffline": "Made offline",
  "web-ui.picks.aiOnly": "AI decisions only",
  "web-ui.picks.allShifts": "All shifts",
  "web-ui.picks.checkedReading": "I have checked the reading",
  "web-ui.picks.checkReading": "Check the reading before you sign off.",
  "web-ui.picks.noErrorState": "The stock look has no error state.",
  "web-ui.picks.approvedBy": "Approved by",
  "web-ui.picks.pickApprover": "Pick who approves this.",
  "web-ui.picks.emailCopy": "Email me a copy",
  "web-ui.picks.p2": "P2 · Tick box, single choice, switch",
  "web-ui.picks.p2Advice":
    "Design lead: no, unless Hum's border and error colour are kept. The stock border is too faint and it has no error state.",
  "web-ui.picks.boards": "Board",
  "web-ui.picks.range": "Range",
  "web-ui.picks.day": "Day",
  "web-ui.picks.week": "Week",
  "web-ui.picks.month": "Month",
  "web-ui.picks.year": "Year",
  "web-ui.picks.p3": "P3 · Segmented control",
  "web-ui.picks.p3Advice":
    "Design lead: undecided. The stock track only reads on a white sheet, not on Hum's grey ground. In the Work orders page it is the view switcher, with the segments the shipped page gives this person.",
  "web-ui.picks.px": "{px} px",
  "web-ui.picks.p4": "P4 · Control heights",
  "web-ui.picks.p4Advice":
    "Design lead: undecided. A small button for table rows, at the cost of three sizes to choose between. Shown in the Audit trail toolbar (dense) and the Add person form (roomy).",
  "web-ui.picks.exportFilters": "Work orders · Last 30 days",
  "web-ui.picks.close": "Close",
  "web-ui.picks.p5": "P5 · Dialog layout",
  "web-ui.picks.p5Advice":
    "Design lead: undecided. Adds a close button Hum does not have today. A short export (1,284 entries) and a long one (48,210 entries).",
  "web-ui.reports.standIn": "Stand-in · Reports has no shipped page yet",
  "web-ui.reports.period":
    "{site} · last 12 weeks, w39 to w50 · compared with w27 to w38",
  "web-ui.reports.days7": "7 days",
  "web-ui.reports.days30": "30 days",
  "web-ui.reports.weeks12": "12 weeks",
  "web-ui.reports.quarter": "Quarter",
  "web-ui.reports.export": "Export",
  "web-ui.reports.hours": "{n} h",
  "web-ui.reports.pmCompliance": "PM compliance",
  "web-ui.reports.pmComplianceValue": "96%",
  "web-ui.reports.pmComplianceTarget": "target at least 95% · On target",
  "web-ui.reports.upFourPoints": "Up 4 points",
  "web-ui.reports.backlog": "Backlog",
  "web-ui.reports.backlogValue": "2.1 wk",
  "web-ui.reports.backlogTarget": "target at most 3 wk · On target",
  "web-ui.reports.upWeeks": "Up 0.3 wk",
  "web-ui.reports.timeToRepair": "Time to repair",
  "web-ui.reports.timeToRepairTarget": "target at most 2 h · On target",
  "web-ui.reports.noChange": "No change",
  "web-ui.reports.timeBetweenStops": "Time between stops",
  "web-ui.reports.noData": "No data",
  "web-ui.reports.noTargetSet": "No target set",
  "web-ui.reports.downtimeByLine": "Downtime by line",
  "web-ui.reports.line1": "Line 1",
  "web-ui.reports.line2": "Line 2",
  "web-ui.reports.line3": "Line 3",
  "web-ui.reports.utilities": "Utilities",
  "web-ui.reports.packagingHall": "Packaging hall, east mezzanine conveyors",
  "web-ui.reports.boilerHouse": "Boiler house and compressed air",
  "web-ui.reports.targetsWholeSite": "Targets apply to the whole site",
  "web-ui.reports.workInOut": "Work in and out",
  "web-ui.reports.workClosedByType": "Work closed by type",
  "web-ui.reports.backlogByAge": "Backlog by age",
  "web-ui.picks.p6": "P6 · Card padding",
  "web-ui.picks.p6Advice":
    "Design lead: no. A card inside a card is the look Hum's rules steer away from, and it nearly vanishes in dark.",
  "web-ui.picks.trendNone": "Nothing to compare with yet",
  "web-ui.picks.p7": "P7 · Stat card second line",
  "web-ui.picks.p7Advice":
    "Design lead: undecided, leaning yes. Says whether the number is better or worse, in words, with no colour.",
  "web-ui.picks.stockPairs": "Stock-look pairs",
  "web-ui.picks.stockPairsNote":
    "Ife decides each pair. Hum's look is the default; each stock look is a proposal on this page only, and nothing stock ships without Ife's yes for that part. Each pair shows bare, then inside the Hum screen that wraps it. Check both at 1440 and 390 wide, at 200% text and in dark.",
  "web-ui.choices.title": "Open choices",
  "web-ui.choices.note":
    "Ife has decided neither choice. Shipped screens stay as built in #821.",
  "web-ui.choices.shortTitle": "Chiller 2 tripping on high pressure",
  "web-ui.choices.shortFacts":
    "Reported by Front desk · 08:12 · Updated 6 min ago",
  "web-ui.choices.longTitle":
    "Quarterly inspection of the rooftop air handling units, kitchen extract fans and stairwell pressurisation system, Tower B",
  "web-ui.choices.longFacts":
    "Reported by Oluwadamilola Adeyemi-Fitzgerald · 08:12 · Updated 6 min ago",
  "web-ui.choices.overdue": "Overdue 2 d",
  "web-ui.choices.loading": "Loading the work order",
  "web-ui.choices.view": "View",
  "web-ui.choices.details": "Details",
  "web-ui.choices.activity": "Activity",
  "web-ui.choices.variantA": "A · Pill on the ID line, the design lead's pick",
  "web-ui.choices.variantB": "B · Pill under the facts line",
  "web-ui.choices.recordHeader": "Record header: where the status pill sits",
  "web-ui.choices.recordHeaderAdvice":
    "A costs no height. B keeps the ID line plain but adds a line, and under a long title the status lands four lines down. C, the pill beside the title, is ruled out and left off.",
  "web-ui.choices.statuses": "Statuses",
  "web-ui.choices.nonePicked": "None picked",
  "web-ui.choices.onePicked": "One picked",
  "web-ui.choices.wrapping": "Many chips in a narrow place: they wrap",
  "web-ui.choices.filter": "Work orders filter: a second tray or chips",
  "web-ui.choices.filterAdvice":
    "The view switcher above is the adopted segmented control. The filter as chips (B) is a test on this page only; shipped screens keep the second tray (A).",
  "web-ui.choices.trayA": "A · Second tray, as built",
  "web-ui.choices.roundChipsB": "B · Round chips",
  "web-ui.choices.chipsLoading": "B · Loading: chips without counts",
  "web-ui.choices.chipsEmpty": "B · Nothing closed or cancelled yet",
  "web-ui.choices.chipsFailed": "B · Load failed: chips kept, counts dropped",
  "web-ui.rebuild.loading": "Loading the form",
  "web-ui.sections.loading": "Add person, loading",
  "web-ui.sections.loadingNote":
    "Board 03 does not draw a loading state yet, so this follows DESIGN.md: still bars in the field places while the site and role lists arrive.",
  "web-ui.sections.exportEmptyLoading":
    "Board 04 does not draw the empty or loading export yet, so the rebuild keeps the shipped behaviour: while the count is loading, or when the filters match no entries, the Audit trail page shows no Export CSV button, so the dialog cannot open.",
  "web-ui.ProofPage.drawerNote":
    "The Drawer has no board yet. It is built to the written rule: a 440px side sheet.",
  "web-ui.sections.addPerson": "Add person",
  "web-ui.sections.exportAudit": "Export audit trail",
  "web-ui.sections.exportFilters": "Work orders · Last 30 days",
  "web-ui.sections.openRebuilt": "Open the rebuilt dialog",
  "web-ui.sections.openToday": "Open today's dialog",
  "web-ui.sections.organisation": "Northfield Foods",
  "web-ui.sections.rebuilt": "Rebuilt on the parts",
  "web-ui.sections.sideBySide": "Side by side",
  "web-ui.sections.sideBySideNote":
    "Today's screen on the left with stub data, the rebuild on the copied parts on the right. The originals are unchanged.",
  "web-ui.sections.today": "Today",
} as const satisfies Catalog;
