/** Every word the web Conflict Inbox shows (DESIGN.md "Conflict Inbox (#57)"). */
export const conflictsCopy = {
  title: "Conflict Inbox",
  intro:
    "Values that clashed or weren’t applied. Nothing changes until someone chooses.",
  needsReview: "Needs review",
  everyones: "Everyone’s",
  mine: "Mine",
  yours: "Needs review · yours",
  clashed: "Two values clashed",
  twoValues: "Needs review · 2 values",
  reviewInInbox: "Review in Conflict Inbox",
  openClashes: "Open clashes",
  settledFirstGroup: "Settled first by someone else",
  settledFirstPill: "Settled first by someone else",
  of: (n: number, total: number) => `${n} of ${total.toLocaleString("en-GB")}`,
  previous: "Previous",
  next: "Next",
  openRecord: (noun: string) => `Open ${noun}`,
  changedInTwo: (field: string) => `${field} was changed in two places`,
  nothingChanges: "Nothing changes until someone chooses.",
  onPhone: (name: string) => `On ${name}’s phone`,
  onWeb: (name: string) => `On ${name}’s web browser`,
  onThisBrowser: "In this browser",
  device: "Device",
  server: "Server",
  alreadyInHum: "Already in Hum",
  was: (value: string) => `Was ${value}`,
  wasThen: (value: string, steps: string) => `Was ${value}, then ${steps}`,
  stepAt: (value: string, at: string) => `${value} at ${at}`,
  madeOnDevice: (at: string) => `Made ${at} by the device’s clock`,
  clockAhead: "device clock was ahead, shown as received",
  reachedHum: (at: string) => `Reached Hum ${at}`,
  noSignal: "no signal",
  keepDevice: "Keep device",
  keepServer: "Keep server",
  neither: "Neither is right?",
  neitherHelp: (field: string) =>
    `Enter the ${field.toLowerCase()} that should replace both.`,
  enterCorrected: "Enter corrected value",
  correctedHelp: "This value replaces both, and both stay in the audit trail.",
  correctedProblem: "Enter a value Hum can keep.",
  cancel: "Cancel",
  saveCorrected: "Save corrected value",
  footer: (a: string, b: string) =>
    `Your choice, both values and your name go in the audit trail. ${a} and ${b} see what was kept.`,
  history: (field: string) => `${field} · history`,
  whoCanSettle:
    "Who can settle this: the person whose device made the change, and a Supervisor, Manager or Admin at this site.",
  keys: "Keys",
  keyChoices: "1 · 2 · 3 keep device / keep server / enter",
  keyMove: "J · K next / previous",
  keyUndo: "⌘Z undo the last choice",
  settled: (value: string, from: string) =>
    `Settled · kept ${value} from ${from}`,
  fromDevice: "the device",
  fromHum: "Hum",
  undo: "Undo",
  settledFirstTitle: (name: string) => `${name} settled this first`,
  settledFirstBody: (choice: string, name: string, value: string) =>
    `You chose ${choice} in this browser. ${name} chose before your choice reached Hum, so yours wasn’t applied. If ${value} is right, edit the field as normal.`,
  kept: "Kept",
  notApplied: "Not applied",
  notAppliedYours: "Not applied · yours",
  whatYouEntered: "What you entered",
  wasntAdded: (record: string) => `This ${record} wasn’t added`,
  wasntChanged: "Your change wasn’t applied",
  refusedInvalid: "Hum couldn’t accept what you entered.",
  refusedPermission: "Your role at this site no longer allows this change.",
  refusedMissing: "This record is no longer available at this site.",
  correctAndResend: "Correct and resend",
  resend: "Send again",
  choosePlace: "Choose where it goes",
  discard: "Discard",
  correctionHelp: "Fix what you entered and send it again.",
  discardHelp: "Drop your change. Hum keeps what it has.",
  refusalFooter:
    "Only you see this item. Your choice and the reason go in the audit trail.",
  printedLabel:
    "If you printed a QR label for this asset, take it off the machine. The label opens nothing.",
  ok: "OK",
  edit: (field: string) => `Edit ${field.toLowerCase()}`,
  bothInTrail: "Both choices are in the audit trail.",
  emptyTitle: "Nothing to review",
  emptyBody:
    "When two values clash, or Hum can’t apply a change, it shows here. Nothing changes until someone chooses.",
  loadFailedTitle: "Couldn’t load the Conflict Inbox",
  loadFailedBody: "Your choices so far are saved. Nothing was lost.",
  tryAgain: "Try again",
  offline: (at: string) =>
    `No connection. Showing the inbox as of ${at}. Reconnect to choose; phones keep working offline.`,
  none: "None",
  timeUnavailable: "Time unavailable",
  someone: "Someone",
  changed:
    "Changed the value in Hum since you looked. Choose again with what’s there now.",
  failed: "Hum couldn’t apply that choice.",
  tooLateToUndo: "Too late to undo: the choice was kept.",
  recordNeedsReview: (field: string) => `${field} needs review`,
  showFieldActivity: (field: string) =>
    `${field} needs review, 2 values. Show in Activity`,
  fieldsNeedReview: (n: number) => `${n} fields need review`,
  settleInInbox: "Settle in Conflict Inbox",
  noun: (table: string) =>
    table === "location"
      ? "location"
      : table === "asset"
        ? "asset"
        : table === "work_order"
          ? "work order"
          : table === "asset_downtime"
            ? "downtime record"
            : "record",
  reviewQueue: "Review queue",
  lateEntry: "Late entry",
  lateEntries: "Late entries",
  whyLate: "Why late",
  record: "Record",
  anyReason: "Any reason",
  anyRecord: "Any record",
  assets: "Assets",
  locations: "Locations",
  afterRetired: "After it was Retired",
  afterAccessEnded: "After access ended",
  afterClosed: "After it was Closed",
  afterCancelled: "After it was Cancelled",
  workOrders: "Work orders",
  rowWhy: (why: string, name: string) => `${why} · ${name}`,
  lateTitleRetired: (noun: string) => `Arrived after this ${noun} was Retired`,
  lateTitleAccess: (name: string) => `Arrived after ${name}’s access ended`,
  lateTitleLocked: (status: "Closed" | "Cancelled") =>
    `Arrived after this work order was ${status}`,
  workOrderWas: (name: string, status: "Closed" | "Cancelled") =>
    `${name} was ${status}`,
  lateBody: (name: string, made: string, received: string) =>
    `${name} made this at ${made} and it reached Hum at ${received}. Nothing changes until someone decides.`,
  lateChoiceBody: (
    name: string,
    value: string,
    made: string,
    received: string,
    waiting: boolean,
  ) =>
    `${name} picked ${value} in the Conflict Inbox at ${made}. It reached Hum at ${received}.${waiting ? " Nothing changes until someone decides." : ""}`,
  newRecord: "New record",
  wasLabel: "Was",
  nowLabel: "Now",
  currentLabel: "Already in Hum",
  pickedLabel: (name: string) => `${name} picked`,
  sent: "Sent",
  whyItsLate: "Why it’s late",
  keepAsNote: "Keep as note (fields unchanged)",
  acceptAndReopen: "Accept & reopen",
  acceptAndAttach: "Accept & attach (status unchanged)",
  accept: "Accept",
  reject: "Reject",
  rejectWithReason: "Reject with reason",
  reviewIntro:
    "Late entries wait here for a Supervisor, Manager or Admin. Nothing in them is applied until someone accepts.",
  lateEntriesExplained:
    "An entry is late when it reaches Hum after its asset was Retired or after its author’s access ended.",
  fieldEdited: (field: string) => `${field} edited`,
  fieldsEdited: (count: number) => `${count} fields edited`,
  valuePicked: (field: string) => `${field} value picked in a clash`,
  keepNoteTitle: "Keep as a note",
  stateRemains: (record: string) => `${record} stays Retired.`,
  fieldRemains: (field: string, value: string) => `${field} stays ${value}.`,
  authorNote: (name: string) => `${name}’s note`,
  editedOnPhone: (name: string) => `${name} edits on a phone`,
  editedOnWeb: (name: string) => `${name} edits on the web`,
  editedOnDevice: (name: string) => `${name} edits on a device`,
  lateNoSignal: "No signal",
  byRetirer: (actor: string, record: string) => `${actor} retires ${record}`,
  assetWasRetired: (record: string) => `${record} was Retired`,
  authorAccessEnded: (name: string) => `${name}’s access ended`,
  pickedOnPhone: (name: string) => `${name} picks a value on a phone`,
  pickedOnDevice: (name: string) => `${name} picks a value on a device`,
  choiceReceived: (name: string) => `${name}’s choice reaches Hum`,
  editReceived: (name: string) => `${name}’s edit reaches Hum`,
  editHeld: "Held here. Nothing applied.",
  retired: "Retired",
  reasonCount: (count: number, max: number) => `${count} / ${max}`,
  noteHelp: (name: string) =>
    `${name}’s edit is kept on the asset as a note, with their name and time.`,
  acceptHelp: (name: string) =>
    `Hum applies it as ${name}’s change, with the usual checks.`,
  acceptChoiceHelp: (name: string, field: string, value: string) =>
    `Hum keeps ${value} for ${field} and settles the clash as ${name}’s choice.`,
  rejectChoiceEffect: "An open clash stays in Needs review.",
  rejectHelp: (name: string, noun: string) =>
    `${name} sees your reason on the ${noun} and in the Inbox. The entry stays in the audit trail.`,
  rejectChoiceTitle: (name: string, record: string) =>
    `Reject ${name}’s choice for ${record}?`,
  rejectTitle: (name: string, record: string) =>
    `Reject ${name}’s edit to ${record}?`,
  rejectReason: "Reason",
  rejectReasonHint: (name: string) => `· required, ${name} sees this`,
  rejectEntry: "Reject entry",
  rejectProblem: "Enter a reason to reject this entry.",
  rejectTooLong: "Keep the reason to 500 characters.",
  reviewFooter: (name: string) =>
    `Your decision and your name go in the audit trail. ${name} sees what you decided.`,
  reviewEmptyTitle: "Nothing in the review queue",
  reviewEmptyBody:
    "When an offline entry reaches Hum late, it waits here for a Supervisor, Manager or Admin.",
  reviewChanged:
    "The record changed since you looked. Check what it holds now, then decide.",
  authorNotAllowed: (name: string) =>
    `${name}’s roles at this site no longer allow this change. Reject it with a reason instead.`,
  reviewFailed: "Hum couldn’t apply that decision.",
  lateWaiting: "A late entry is waiting in the review queue",
  lateWaitingMany: (n: number) =>
    `${n} late entries are waiting in the review queue`,
  openInReviewQueue: "Open in review queue",
  yourLateRejected: (name: string, reason: string) =>
    `${name} rejected your late entry: ${reason}`,
} as const;
