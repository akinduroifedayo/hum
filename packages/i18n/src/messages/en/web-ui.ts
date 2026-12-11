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
  "web-ui.toast.dismiss": "Dismiss",
  "web-ui.gallery.longAction": "Save and send to the whole night shift",
  "web-ui.gallery.save": "Save",
  "web-ui.gallery.cancel": "Cancel",
  "web-ui.gallery.add": "Add",
  "web-ui.gallery.delete": "Delete",
  "web-ui.gallery.undo": "Undo",
  "web-ui.gallery.more": "More",
  "web-ui.gallery.close": "Close",
  "web-ui.gallery.align": "Align",
  "web-ui.gallery.alignStart": "Start",
  "web-ui.gallery.alignCenter": "Center",
  "web-ui.gallery.alignEnd": "End",
  "web-ui.gallery.alignEndLong": "End of the shift handover",
  "web-ui.gallery.history": "History",
  "web-ui.gallery.previous": "Previous",
  "web-ui.gallery.next": "Next",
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
  "web-ui.gallery.status.synced": "Synced",
  "web-ui.gallery.status.queued": "Queued",
  "web-ui.gallery.status.stopped": "Stopped",
  "web-ui.gallery.status.uploading": "Uploading",
  "web-ui.gallery.status.savedOnDevice": "Saved on device",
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
  "web-ui.gallery.overlays.cancelWorkOrder": "Cancel work order",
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
  "web-ui.gallery.overlays.cancelWorkOrderAndTell":
    "Cancel work order and tell Dana Reyes",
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
  "web-ui.ProofPage.motionClips": "Motion clips",
  "web-ui.ProofPage.motionClipsNote":
    "The two proposed Motion uses, each beside a CSS version. Proposed only: no shipped screen uses them.",
  "web-ui.motion.dragDown": "Drag the sheet down to dismiss it.",
  "web-ui.motion.dragTitle": "Drag to dismiss",
  "web-ui.motion.reset": "Show the toasts again",
  "web-ui.motion.sheetTitle": "Schedule changes",
  "web-ui.motion.showAgain": "Show the sheet again",
  "web-ui.motion.swipeTitle": "Swipe away and stack reflow",
  "web-ui.motion.toastExport": "Audit trail export is ready",
  "web-ui.motion.toastHold": "WO-1048 is on hold",
  "web-ui.motion.toastReading": "Reading saved for Drive Motor M-304",
  "web-ui.motion.withCss": "CSS",
  "web-ui.motion.withMotion": "Motion",
  "web-ui.rebuild.removeSite": "Remove site",
  "web-ui.rebuild.site": "Site",
  "web-ui.sections.activity": "Activity",
  "web-ui.sections.addPerson": "Add person",
  "web-ui.sections.allShifts": "All shifts",
  "web-ui.sections.boardsPending": "Boards pending from the design lead.",
  "web-ui.sections.details": "Details",
  "web-ui.sections.export": "Export",
  "web-ui.sections.exportAudit": "Export audit trail",
  "web-ui.sections.exportFilters": "Work orders · Last 30 days",
  "web-ui.sections.humLook": "{what}: Hum's look",
  "web-ui.sections.openRebuilt": "Open the rebuilt dialog",
  "web-ui.sections.openToday": "Open today's dialog",
  "web-ui.sections.organisation": "Northfield Foods",
  "web-ui.sections.pillOnEyebrow": "Status pill on the eyebrow line",
  "web-ui.sections.pillOnFacts": "Status pill on the facts line",
  "web-ui.sections.rebuilt": "Rebuilt on the parts",
  "web-ui.sections.recordHeader": "Record header",
  "web-ui.sections.recordHeaderNote":
    "The #821 title block with a status pill on and off the eyebrow line, then the Details and Activity switch. Where the pill goes is still open with the product lead.",
  "web-ui.sections.sideBySide": "Side by side",
  "web-ui.sections.sideBySideNote":
    "Today's screen on the left with stub data, the rebuild on the copied parts on the right. The originals are unchanged.",
  "web-ui.sections.stockControlHeight": "Control height",
  "web-ui.sections.stockDrawnCheckbox": "Drawn checkbox",
  "web-ui.sections.stockFooterBand": "Dialog footer band",
  "web-ui.sections.stockFooterBandBody":
    "Every change on this site, oldest first.",
  "web-ui.sections.stockLook": "{what}: stock look",
  "web-ui.sections.stockLooks": "Stock looks",
  "web-ui.sections.stockLooksNote":
    "Before and after pairs for the stock library looks DESIGN.md lists as look changes. Each goes to Ife on its own.",
  "web-ui.sections.today": "Today",
  "web-ui.sections.view": "View",
  "web-ui.sections.waitingForParts": "Waiting for parts",
  "web-ui.sections.workOrderFacts":
    "Reported by Dana Reyes · 08:12 · Updated 6 min ago",
  "web-ui.sections.workOrderId": "WO-1048",
  "web-ui.sections.workOrderTitle":
    "Replace the drive belt on Case Packer CP-04",
} as const satisfies Catalog;
