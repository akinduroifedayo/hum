import { t } from "@hum/i18n/web";

/** Every word the web Conflict Inbox shows (DESIGN.md "Conflict Inbox (#57)"). */
function lockedStatus(status: "closed" | "cancelled"): string {
  return status === "closed"
    ? t("web.conflicts-copy.lockedStatus.closed")
    : t("web.conflicts-copy.lockedStatus.cancelled");
}

export const conflictsCopy = {
  title: t("web.conflicts-copy.conflictsCopy.title"),
  intro: t("web.conflicts-copy.conflictsCopy.intro"),
  needsReview: t("web.conflicts-copy.conflictsCopy.needsReview"),
  everyones: t("web.conflicts-copy.conflictsCopy.everyones"),
  mine: t("web.conflicts-copy.conflictsCopy.mine"),
  yours: t("web.conflicts-copy.conflictsCopy.yours"),
  clashed: t("web.conflicts-copy.conflictsCopy.clashed"),
  twoValues: t("web.conflicts-copy.conflictsCopy.twoValues"),
  reviewInInbox: t("web.conflicts-copy.conflictsCopy.reviewInInbox"),
  openClashes: t("web.conflicts-copy.conflictsCopy.openClashes"),
  settledFirstGroup: t("web.conflicts-copy.conflictsCopy.settledFirstGroup"),
  settledFirstPill: t("web.conflicts-copy.conflictsCopy.settledFirstPill"),
  of: (n: number, total: number) =>
    t("web.conflicts-copy.conflictsCopy.of", {
      n,
      toLocaleString: total.toLocaleString("en-GB"),
    }),
  previous: t("web.conflicts-copy.conflictsCopy.previous"),
  next: t("web.conflicts-copy.conflictsCopy.next"),
  openRecord: (noun: string) =>
    t("web.conflicts-copy.conflictsCopy.openRecord", { noun }),
  changedInTwo: (field: string) =>
    t("web.conflicts-copy.conflictsCopy.changedInTwo", { field }),
  nothingChanges: t("web.conflicts-copy.conflictsCopy.nothingChanges"),
  onPhone: (name: string) =>
    t("web.conflicts-copy.conflictsCopy.onPhone", { name }),
  onWeb: (name: string) =>
    t("web.conflicts-copy.conflictsCopy.onWeb", { name }),
  onThisBrowser: t("web.conflicts-copy.conflictsCopy.onThisBrowser"),
  device: t("web.conflicts-copy.conflictsCopy.device"),
  server: t("web.conflicts-copy.conflictsCopy.server"),
  alreadyInHum: t("web.conflicts-copy.conflictsCopy.alreadyInHum"),
  was: (value: string) => t("web.conflicts-copy.conflictsCopy.was", { value }),
  wasThen: (value: string, steps: string) =>
    t("web.conflicts-copy.conflictsCopy.wasThen", { value, steps }),
  stepAt: (value: string, at: string) =>
    t("web.conflicts-copy.conflictsCopy.stepAt", { value, at }),
  madeOnDevice: (at: string) =>
    t("web.conflicts-copy.conflictsCopy.madeOnDevice", { at }),
  clockAhead: t("web.conflicts-copy.conflictsCopy.clockAhead"),
  reachedHum: (at: string) =>
    t("web.conflicts-copy.conflictsCopy.reachedHum", { at }),
  noSignal: t("web.conflicts-copy.conflictsCopy.noSignal"),
  keepDevice: t("web.conflicts-copy.conflictsCopy.keepDevice"),
  keepServer: t("web.conflicts-copy.conflictsCopy.keepServer"),
  keepThisValue: t("web.conflicts-copy.conflictsCopy.keepThisValue"),
  inbox: t("web.conflicts-copy.conflictsCopy.inbox"),
  neither: t("web.conflicts-copy.conflictsCopy.neither"),
  neitherHelp: (field: string) =>
    t("web.conflicts-copy.conflictsCopy.neitherHelp", {
      toLowerCase: field.toLowerCase(),
    }),
  enterCorrected: t("web.conflicts-copy.conflictsCopy.enterCorrected"),
  correctedHelp: t("web.conflicts-copy.conflictsCopy.correctedHelp"),
  correctedProblem: t("web.conflicts-copy.conflictsCopy.correctedProblem"),
  cancel: t("web.conflicts-copy.conflictsCopy.cancel"),
  saveCorrected: t("web.conflicts-copy.conflictsCopy.saveCorrected"),
  footer: (a: string, b: string) =>
    t("web.conflicts-copy.conflictsCopy.footer", { a, b }),
  history: (field: string) =>
    t("web.conflicts-copy.conflictsCopy.history", { field }),
  edited: (field: string) =>
    t("web.conflicts-copy.conflictsCopy.edited", { field }),
  madeOffline: t("web.conflicts-copy.conflictsCopy.madeOffline"),
  noCode: t("web.conflicts-copy.conflictsCopy.noCode"),
  whoCanSettle: t("web.conflicts-copy.conflictsCopy.whoCanSettle"),
  keys: t("web.conflicts-copy.conflictsCopy.keys"),
  keyChoices: t("web.conflicts-copy.conflictsCopy.keyChoices"),
  keyMove: t("web.conflicts-copy.conflictsCopy.keyMove"),
  keyUndo: t("web.conflicts-copy.conflictsCopy.keyUndo"),
  settled: (value: string, from: string) =>
    t("web.conflicts-copy.conflictsCopy.settled", { value, from }),
  settledCorrected: (value: string) =>
    t("web.conflicts-copy.conflictsCopy.settledCorrected", { value }),
  fromDevice: t("web.conflicts-copy.conflictsCopy.fromDevice"),
  fromHum: t("web.conflicts-copy.conflictsCopy.fromHum"),
  undo: t("web.conflicts-copy.conflictsCopy.undo"),
  settledFirstTitle: (name: string) =>
    t("web.conflicts-copy.conflictsCopy.settledFirstTitle", { name }),
  settledFirstBody: (choice: string, name: string, value: string) =>
    t("web.conflicts-copy.conflictsCopy.settledFirstBody", {
      choice,
      name,
      value,
    }),
  kept: t("web.conflicts-copy.conflictsCopy.kept"),
  notApplied: t("web.conflicts-copy.conflictsCopy.notApplied"),
  notAppliedYours: t("web.conflicts-copy.conflictsCopy.notAppliedYours"),
  whatYouEntered: t("web.conflicts-copy.conflictsCopy.whatYouEntered"),
  wasntAdded: (record: string) =>
    t("web.conflicts-copy.conflictsCopy.wasntAdded", { record }),
  wasntChanged: t("web.conflicts-copy.conflictsCopy.wasntChanged"),
  refusedInvalid: t("web.conflicts-copy.conflictsCopy.refusedInvalid"),
  refusedPermission: t("web.conflicts-copy.conflictsCopy.refusedPermission"),
  refusedMissing: t("web.conflicts-copy.conflictsCopy.refusedMissing"),
  correctAndResend: t("web.conflicts-copy.conflictsCopy.correctAndResend"),
  resend: t("web.conflicts-copy.conflictsCopy.resend"),
  choosePlace: t("web.conflicts-copy.conflictsCopy.choosePlace"),
  discard: t("web.conflicts-copy.conflictsCopy.discard"),
  correctionHelp: t("web.conflicts-copy.conflictsCopy.correctionHelp"),
  discardHelp: t("web.conflicts-copy.conflictsCopy.discardHelp"),
  refusalFooter: t("web.conflicts-copy.conflictsCopy.refusalFooter"),
  details: t("web.conflicts-copy.conflictsCopy.details"),
  made: t("web.conflicts-copy.conflictsCopy.made"),
  refused: t("web.conflicts-copy.conflictsCopy.refused"),
  why: t("web.conflicts-copy.conflictsCopy.why"),
  byYou: t("web.conflicts-copy.conflictsCopy.byYou"),
  refusedBy: (at: string) =>
    t("web.conflicts-copy.conflictsCopy.refusedBy", { at }),
  whyRole: t("web.conflicts-copy.conflictsCopy.whyRole"),
  whyMissing: t("web.conflicts-copy.conflictsCopy.whyMissing"),
  whyInvalid: t("web.conflicts-copy.conflictsCopy.whyInvalid"),
  printedLabel: t("web.conflicts-copy.conflictsCopy.printedLabel"),
  ok: t("web.conflicts-copy.conflictsCopy.ok"),
  edit: (field: string) =>
    t("web.conflicts-copy.conflictsCopy.edit", {
      toLowerCase: field.toLowerCase(),
    }),
  bothInTrail: t("web.conflicts-copy.conflictsCopy.bothInTrail"),
  emptyTitle: t("web.conflicts-copy.conflictsCopy.emptyTitle"),
  emptyBody: t("web.conflicts-copy.conflictsCopy.emptyBody"),
  loadFailedTitle: t("web.conflicts-copy.conflictsCopy.loadFailedTitle"),
  loadFailedBody: t("web.conflicts-copy.conflictsCopy.loadFailedBody"),
  loadOfflineBody: t("web.conflicts-copy.conflictsCopy.loadOfflineBody"),
  offline: (at: string) =>
    t("web.conflicts-copy.conflictsCopy.offline", { at }),
  none: t("web.conflicts-copy.conflictsCopy.none"),
  timeUnavailable: t("web.conflicts-copy.conflictsCopy.timeUnavailable"),
  someone: t("web.conflicts-copy.conflictsCopy.someone"),
  changed: t("web.conflicts-copy.conflictsCopy.changed"),
  failed: t("web.conflicts-copy.conflictsCopy.failed"),
  undoFailed: t("web.conflicts-copy.conflictsCopy.undoFailed"),
  undoUnknown: t("web.conflicts-copy.conflictsCopy.undoUnknown"),
  tooLateToUndo: t("web.conflicts-copy.conflictsCopy.tooLateToUndo"),
  recordNeedsReview: (field: string) =>
    t("web.conflicts-copy.conflictsCopy.recordNeedsReview", { field }),
  showFieldActivity: (field: string) =>
    t("web.conflicts-copy.conflictsCopy.showFieldActivity", { field }),
  fieldsNeedReview: (n: number) =>
    t("web.conflicts-copy.conflictsCopy.fieldsNeedReview", { n }),
  settleInInbox: t("web.conflicts-copy.conflictsCopy.settleInInbox"),
  noun: (table: string) =>
    table === "document_note"
      ? t("web.conflicts-copy.conflictsCopy.document")
      : table === "location"
        ? t("web.conflicts-copy.conflictsCopy.noun")
        : table === "asset"
          ? t("web.conflicts-copy.conflictsCopy.noun.2")
          : table === "work_order"
            ? t("web.conflicts-copy.conflictsCopy.noun.3")
            : table === "asset_downtime"
              ? t("web.conflicts-copy.conflictsCopy.noun.4")
              : t("web.conflicts-copy.conflictsCopy.noun.5"),
  sentForReview: t("web.conflicts-copy.conflictsCopy.sentForReview"),
  sentFooter: t("web.conflicts-copy.conflictsCopy.sentFooter"),
  sentEmpty: t("web.conflicts-copy.conflictsCopy.sentEmpty"),
  reviewQueue: t("web.conflicts-copy.conflictsCopy.reviewQueue"),
  lateEntry: t("web.conflicts-copy.conflictsCopy.lateEntry"),
  lateEntries: t("web.conflicts-copy.conflictsCopy.lateEntries"),
  awaitingApproval: t("web.conflicts-copy.conflictsCopy.awaitingApproval"),
  whyApprovalIsNeeded: t(
    "web.conflicts-copy.conflictsCopy.whyApprovalIsNeeded",
  ),
  approvalNeededExplained: t(
    "web.conflicts-copy.conflictsCopy.approvalNeededExplained",
  ),
  guestAccessEnded: t("web.meters.held"),
  whyLate: t("web.conflicts-copy.conflictsCopy.whyLate"),
  record: t("web.conflicts-copy.conflictsCopy.record"),
  filterChip: (chip: string, picked: string | null) =>
    `${chip}: ${picked ?? t("web.conflicts-copy.conflictsCopy.filterChip")}`,
  reviewFilters: t("web.conflicts-copy.conflictsCopy.reviewQueueFilters"),
  anyReason: t("web.conflicts-copy.conflictsCopy.anyReason"),
  anyRecord: t("web.conflicts-copy.conflictsCopy.anyRecord"),
  assets: t("web.conflicts-copy.conflictsCopy.assets"),
  locations: t("web.conflicts-copy.conflictsCopy.locations"),
  afterRetired: t("web.conflicts-copy.conflictsCopy.afterRetired"),
  afterAccessEnded: t("web.conflicts-copy.conflictsCopy.afterAccessEnded"),
  afterClosed: t("web.conflicts-copy.conflictsCopy.afterClosed"),
  afterCancelled: t("web.conflicts-copy.conflictsCopy.afterCancelled"),
  afterSignedOff: t("web.conflicts-copy.conflictsCopy.afterSignedOff"),
  countDiscrepancy: t("web.conflicts-copy.conflictsCopy.countDiscrepancy"),
  countTiming: t("web.conflicts-copy.conflictsCopy.countTiming"),
  countReplayed: t("web.conflicts-copy.conflictsCopy.countReplayed"),
  afterCompleted: t("web.conflicts-copy.conflictsCopy.afterCompleted"),
  discardedKept: t("web.conflicts-copy.conflictsCopy.discardedKept"),
  lateTitleCompleted: (name: string) =>
    t("web.conflicts-copy.conflictsCopy.lateTitleCompleted", { name }),
  workOrderCompleted: (name: string) =>
    t("web.conflicts-copy.conflictsCopy.workOrderCompleted", { name }),
  lateTitleAssetRetired: t(
    "web.conflicts-copy.conflictsCopy.lateTitleAssetRetired",
  ),
  workOrderAssetRetired: (name: string) =>
    t("web.conflicts-copy.conflictsCopy.workOrderAssetRetired", { name }),
  workOrders: t("web.conflicts-copy.conflictsCopy.workOrders"),
  rowWhy: (why: string, name: string) => `${why} · ${name}`,
  lateTitleRetired: (noun: string) =>
    t("web.conflicts-copy.conflictsCopy.lateTitleRetired", { noun }),
  lateTitleAccess: (name: string) =>
    t("web.conflicts-copy.conflictsCopy.lateTitleAccess", { name }),
  lateTitleLocked: (status: "closed" | "cancelled") =>
    t("web.conflicts-copy.conflictsCopy.lateTitleLocked", {
      status: lockedStatus(status),
    }),
  workOrderWas: (name: string, status: "closed" | "cancelled") =>
    t("web.conflicts-copy.conflictsCopy.workOrderWas", {
      name,
      status: lockedStatus(status),
    }),
  lateBody: (name: string, made: string, received: string) =>
    t("web.conflicts-copy.conflictsCopy.lateBody", { name, made, received }),
  lateChoiceBody: (
    name: string,
    value: string,
    made: string,
    received: string,
    waiting: boolean,
  ) =>
    t("web.conflicts-copy.conflictsCopy.lateChoiceBody.2", {
      name,
      value,
      made,
      received,
      value2: waiting
        ? t("web.conflicts-copy.conflictsCopy.lateChoiceBody")
        : "",
    }),
  newRecord: t("web.conflicts-copy.conflictsCopy.newRecord"),
  wasLabel: t("web.conflicts-copy.conflictsCopy.wasLabel"),
  nowLabel: t("web.conflicts-copy.conflictsCopy.nowLabel"),
  currentLabel: t("web.conflicts-copy.conflictsCopy.currentLabel"),
  pickedLabel: (name: string) =>
    t("web.conflicts-copy.conflictsCopy.pickedLabel", { name }),
  sent: t("web.conflicts-copy.conflictsCopy.sent"),
  whyItsLate: t("web.conflicts-copy.conflictsCopy.whyItsLate"),
  keepAsNote: t("web.conflicts-copy.conflictsCopy.keepAsNote"),
  acceptAndReopen: t("web.conflicts-copy.conflictsCopy.acceptAndReopen"),
  acceptAndAttach: t("web.conflicts-copy.conflictsCopy.acceptAndAttach"),
  accept: t("web.conflicts-copy.conflictsCopy.accept"),
  reject: t("web.conflicts-copy.conflictsCopy.reject"),
  rejectWithReason: t("web.conflicts-copy.conflictsCopy.rejectWithReason"),
  reviewIntro: t("web.conflicts-copy.conflictsCopy.reviewQueueIntro"),
  lateEntriesExplained: t(
    "web.conflicts-copy.conflictsCopy.lateEntriesExplained",
  ),
  fieldEdited: (field: string) =>
    t("web.conflicts-copy.conflictsCopy.fieldEdited", { field }),
  fieldsEdited: (count: number) =>
    t("web.conflicts-copy.conflictsCopy.fieldsEdited", { countText: count }),
  valuePicked: (field: string) =>
    t("web.conflicts-copy.conflictsCopy.valuePicked", { field }),
  keepNoteTitle: t("web.conflicts-copy.conflictsCopy.keepNoteTitle"),
  stateRemains: (record: string) =>
    t("web.conflicts-copy.conflictsCopy.stateRemains", { record }),
  fieldRemains: (field: string, value: string) =>
    t("web.conflicts-copy.conflictsCopy.fieldRemains", { field, value }),
  authorThen: (name: string, role: string) =>
    t("web.conflicts-copy.conflictsCopy.authorThen", { name, role }),
  contractorGuest: t("web.conflicts-copy.conflictsCopy.contractorGuest"),
  authorNote: (name: string) =>
    t("web.conflicts-copy.conflictsCopy.authorNote", { name }),
  editedOnPhone: (name: string) =>
    t("web.conflicts-copy.conflictsCopy.editedOnPhone", { name }),
  editedOnWeb: (name: string) =>
    t("web.conflicts-copy.conflictsCopy.editedOnWeb", { name }),
  editedOnDevice: (name: string) =>
    t("web.conflicts-copy.conflictsCopy.editedOnDevice", { name }),
  lateNoSignal: t("web.conflicts-copy.conflictsCopy.lateNoSignal"),
  byRetirer: (actor: string, record: string) =>
    t("web.conflicts-copy.conflictsCopy.byRetirer", { actor, record }),
  assetWasRetired: (record: string) =>
    t("web.conflicts-copy.conflictsCopy.assetWasRetired", { record }),
  authorAccessEnded: (name: string) =>
    t("web.conflicts-copy.conflictsCopy.authorAccessEnded", { name }),
  pickedOnPhone: (name: string) =>
    t("web.conflicts-copy.conflictsCopy.pickedOnPhone", { name }),
  pickedOnDevice: (name: string) =>
    t("web.conflicts-copy.conflictsCopy.pickedOnDevice", { name }),
  choiceReceived: (name: string) =>
    t("web.conflicts-copy.conflictsCopy.choiceReceived", { name }),
  editReceived: (name: string) =>
    t("web.conflicts-copy.conflictsCopy.editReceived", { name }),
  editHeld: t("web.conflicts-copy.conflictsCopy.editHeld"),
  reasonCount: (count: number, max: number) => `${count} / ${max}`,
  noteHelp: (name: string) =>
    t("web.conflicts-copy.conflictsCopy.noteHelp", { name }),
  acceptHelp: (name: string) =>
    t("web.conflicts-copy.conflictsCopy.acceptHelp", { name }),
  acceptChoiceHelp: (name: string, field: string, value: string) =>
    t("web.conflicts-copy.conflictsCopy.acceptChoiceHelp", {
      value,
      field,
      name,
    }),
  rejectChoiceEffect: t("web.conflicts-copy.conflictsCopy.rejectChoiceEffect"),
  rejectHelp: (name: string, noun: string) =>
    t("web.conflicts-copy.conflictsCopy.rejectHelp", { name, noun }),
  rejectChoiceTitle: (name: string, record: string) =>
    t("web.conflicts-copy.conflictsCopy.rejectChoiceTitle", { name, record }),
  rejectTitle: (name: string, record: string) =>
    t("web.conflicts-copy.conflictsCopy.rejectTitle", { name, record }),
  rejectReason: t("web.conflicts-copy.conflictsCopy.rejectReason"),
  rejectReasonHint: (name: string) =>
    t("web.conflicts-copy.conflictsCopy.rejectReasonHint", { name }),
  rejectEntry: t("web.conflicts-copy.conflictsCopy.rejectEntry"),
  rejectProblem: t("web.conflicts-copy.conflictsCopy.rejectProblem"),
  rejectTooLong: t("web.conflicts-copy.conflictsCopy.rejectTooLong"),
  reviewFooter: (name: string) =>
    t("web.conflicts-copy.conflictsCopy.reviewFooter", { name }),
  reviewEmptyTitle: t("web.conflicts-copy.conflictsCopy.reviewEmptyTitle"),
  reviewEmptyBody: t("web.conflicts-copy.conflictsCopy.reviewEmptyBody"),
  reviewChanged: t("web.conflicts-copy.conflictsCopy.reviewChanged"),
  authorNotAllowed: (name: string) =>
    t("web.conflicts-copy.conflictsCopy.authorNotAllowed", { name }),
  reviewFailed: t("web.conflicts-copy.conflictsCopy.reviewFailed"),
  lateWaiting: t("web.conflicts-copy.conflictsCopy.lateWaiting"),
  lateWaitingMany: (n: number) =>
    t("web.conflicts-copy.conflictsCopy.lateWaitingMany", { n }),
  openInReviewQueue: t("web.conflicts-copy.conflictsCopy.openInReviewQueue"),
  yourLateRejected: (name: string, reason: string) =>
    t("web.conflicts-copy.conflictsCopy.yourLateRejected", { name, reason }),
} as const;
