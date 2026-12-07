import {
  type PlanProblem,
  type WorkOrderField,
  type WorkOrderProblem,
  type WorkOrderStatus,
  workOrderStatusLabels,
} from "@hum/session";

export type RefusalReasonText =
  | "cancelled"
  | "closed"
  | "locked"
  | "moved"
  | "role"
  | "invalid"
  | "gone"
  | "followUpMissing"
  | "media"
  | "priority"
  | "permit"
  | "readiness"
  | "readinessNotAssigned"
  | "shiftOff"
  | "scheduleIncomplete"
  | "needsSchedule"
  | "person"
  | "crew"
  | "shift"
  | "leadTwice"
  | "notAssigned"
  | "stepRemoved"
  | "signedOff"
  | "noChecklist";

export const workOrderCopy = {
  workOrders: "Work orders",
  back: "Work orders",
  resumeWork: "Resume work",
  startWork: "Start work",
  startWorkNote: (code: string) =>
    `Moves ${code} to In progress and starts your timer. Each person logs their own time.`,
  search: "Find a work order",
  open: (n: number) => `Open ${n}`,
  closedAndCancelled: (n: number) => `Closed and cancelled ${n}`,
  views: "Work order views",
  codeOnUpload: "Code given when it uploads",
  noCodeYet: "No code yet",
  noOpenTitle: "All caught up",
  noOpenBody: (site: string) =>
    `No open work orders at ${site}. New work shows up here as Approved.`,
  noClosedTitle: "Nothing closed or cancelled yet",
  noClosedBody: "Closed and cancelled work orders are kept here for good.",
  noMatches: (query: string) => `No work orders match “${query}”.`,
  noReadTitle: "No work orders to show",
  noReadBody: (site: string) =>
    `Your role at ${site} doesn’t include work orders.`,
  newWorkOrder: "New work order",
  followUpTitle: "New follow-up work order",
  raiseFollowUp: "Raise follow-up work order",
  followUps: "Follow-up work orders",
  noFollowUps: "None yet",
  followUpOf: (code: string, title: string) => `Follow-up of ${code} ${title}`,
  followUpAsset: (code: string) => `Same asset as ${code}. You can change it.`,
  followUpLinks:
    "Linked both ways. The new work order lands in the planner’s queue as Approved.",

  status: "Status",
  since: (when: string) => `since ${when}`,
  locked: "locked",
  history: "Status history",
  notReached: "–",
  plan: "Plan",
  asset: "Asset",
  location: "Location",
  estimatedDuration: "Estimated duration",
  problem: "Problem",
  none: "—",
  changeStatus: "Change status",
  reopenAction: "Reopen…",
  edit: "Edit",
  activity: "Activity",
  madeOffline: "Made offline",
  cancelledBy: (when: string, who: string) => `${when} by ${who}`,
  cancelledNote: "Locked and kept. It doesn’t count as open work.",
  cancelledForGood:
    "A cancelled work order is locked and kept with its history. It can’t be reopened. To do the work later, raise a new work order.",
  quoted: (text: string) => `“${text}”`,

  noSignal:
    "No signal. Saved on this phone. It uploads when you’re back online.",

  refusedTitle: "Your change wasn’t applied",
  refusedMove: (code: string, to: WorkOrderStatus, time: string, why: string) =>
    `You moved ${code} to ${workOrderStatusLabels[to]} on this phone at ${time}. ${why} Nothing else changed.`,
  refusedPriority: (code: string, to: number, time: string, why: string) =>
    `You changed ${code} to Priority ${to} on this phone at ${time}. ${why} Nothing else changed.`,
  refusedReadiness: (
    code: string,
    check: string,
    met: boolean | null,
    time: string,
    why: string,
  ) =>
    met === null
      ? `You changed the readiness checks on ${code} on this phone at ${time}. ${why} Nothing else changed.`
      : `You marked ${check} ${met ? "met" : "not met"} on ${code} on this phone at ${time}. ${why} Nothing else changed.`,
  refusedEdit: (code: string, time: string, why: string) =>
    `You changed ${code} on this phone at ${time}. ${why} Nothing else changed.`,
  discard: "Discard",
  why: {
    cancelled: "It had already been cancelled, and it’s locked.",
    closed: "It had already been closed, and it’s locked.",
    locked: "It was already locked when it reached Hum.",
    moved: "Someone had already moved it, so the move no longer fits.",
    role: "Your role doesn’t allow that change.",
    invalid: "Hum couldn’t take one of the values.",
    gone: "It isn’t at this site any more.",
    followUpMissing: "The original work order isn’t available at this site.",
    media: "Hum hadn’t verified every photo and recording on it yet.",
    priority: "Someone had already changed its priority.",
    permit:
      "Permit or lockout wasn’t met when it reached Hum. A person must meet it before work starts.",
    readiness:
      "The readiness checks had already changed, so the change no longer fits.",
    readinessNotAssigned:
      "It’s assigned to other people. Its lead, others, crew, a team lead, planner or supervisor mark Permit or lockout.",
    shiftOff: "That shift doesn’t work on the day picked.",
    scheduleIncomplete: "A day needs a shift, and a start time needs a day.",
    needsSchedule: "It needed a day and shift to be Scheduled.",
    person: "Someone picked can’t be given work at this site any more.",
    crew: "That crew is archived or isn’t at this site.",
    shift: "That shift is archived or isn’t at this site.",
    leadTwice: "The lead was also picked as another technician.",
    notAssigned:
      "It’s assigned to other people. Its lead, others, crew or a supervisor start and complete it.",
    stepRemoved: "That step was taken off the checklist.",
    signedOff: "The checklist was already signed off.",
    // `noChecklist` names the work type: `closeOutCopy.needsChecklist` (#400).
  } satisfies Record<Exclude<RefusalReasonText, "noChecklist">, string>,

  // Readiness (#159): beside the status, never a status, never "Blocked".
  readiness: "Readiness",
  ready: "Ready",
  notReady: "Not ready",
  readinessNone: "No readiness checks apply.",
  met: "Met",
  notMet: "Not met",
  metBy: (name: string, role: string, time: string) =>
    `Met by ${name}, ${role} · ${time}`,
  setBackBy: (name: string, role: string, time: string) =>
    `Set back to not met by ${name}, ${role} · ${time}`,
  addedBy: (name: string, role: string, time: string) =>
    `Added by ${name}, ${role} · ${time}`,
  markMet: "Mark met",
  setBack: "Set back to not met",
  chooseChecks: "Choose checks",
  chooseTitle: (code: string) => `Readiness checks for ${code}`,
  chooseIntro:
    "Tick the checks this work order needs before it starts. Nothing applies until you tick it.",
  saveChecks: "Save checks",
  checksSaved: (code: string) => `Readiness checks saved on ${code}.`,
  setBackTitle: (check: string) => `Set ${check} back to not met?`,
  setBackIntro: (code: string) =>
    `${code} shows Not ready until someone marks it met again.`,
  note: "Note (optional)",
  noteHelp: "Say why, so the next person knows.",
  noteLong: "Keep the note to 500 characters.",
  markedMet: (check: string) => `${check} marked met.`,
  setBackDone: (check: string) => `${check} set back to not met.`,
  startTitle: (code: string) => `Start ${code} while not ready?`,
  startWarn: (checks: string) =>
    `These checks aren’t met: ${checks}. You can still start it.`,
  startAnyway: "Start anyway",
  dontStart: "Don’t start",
  startHeldTitle: (code: string) => `${code} can’t start yet`,
  startHeld: (others: string | null) =>
    `Permit or lockout isn’t met. A person must meet it before work starts.${others ? ` Also not met: ${others}.` : ""}`,
  ok: "OK",

  moveTitle: "Change status",
  moveHeader: (code: string, from: WorkOrderStatus) =>
    `Move ${code} from ${workOrderStatusLabels[from]} to`,
  moveMeta: (code: string, from: WorkOrderStatus, since: string) =>
    `${code} · ${workOrderStatusLabels[from]} since ${since}`,
  forward: {
    planned: "The work is planned. Next it is scheduled.",
    scheduled: "It’s scheduled. Next someone starts it.",
    in_progress: "Work starts now.",
    complete:
      "The work is done. A supervisor, manager or admin closes it next.",
    closed:
      "Locks the work order. A supervisor, manager or admin can reopen it with a reason.",
  } as Partial<Record<WorkOrderStatus, string>>,
  backTo: (status: WorkOrderStatus) =>
    `Back to ${workOrderStatusLabels[status]}…`,
  requiresReason: "Asks for a reason",
  cancelAction: "Cancel work order…",
  cancelEffect: "Cancelled and locked, kept with its history.",
  sheetFooter: "Each move keeps its own date in the status history.",
  cancel: "Cancel",
  moved: (code: string, status: WorkOrderStatus) =>
    `${code} moved to ${workOrderStatusLabels[status]}.`,

  backTitle: (code: string, status: WorkOrderStatus) =>
    `Move ${code} back to ${workOrderStatusLabels[status]}?`,
  backIntro: "The reason stays in Activity.",
  backOffDay: (dayShift: string) =>
    `This takes it off ${dayShift}. The reason stays in Activity.`,
  reason: "Reason",
  reasonPlaceholder: "Why is it moving back?",
  moveBack: "Move back",
  cancelTitle: (code: string) => `Cancel ${code}?`,
  cancelIntro:
    "It becomes Cancelled and locked. It stays in Hum with its history and no longer counts as open work. Nothing is deleted.",
  cancelReason: "Why is this work order cancelled?",
  cancelReasonBlank: (code: string) =>
    `Give a reason. People who open ${code} later will see it.`,
  keepWorkOrder: "Keep work order",
  cancelWorkOrder: "Cancel work order",
  cancelled: (code: string) => `${code} cancelled.`,
  closeTitle: (code: string) => `Close ${code}?`,
  closeBody:
    "Closing locks the work order. If something comes up later, a supervisor, manager or admin can reopen it with a reason.",
  closeWorkOrder: "Close work order",
  closed: (code: string) => `${code} closed.`,
  reopenTitle: (code: string) => `Reopen ${code}?`,
  reopenIntro:
    "Closed work orders are locked. Reopening unlocks it and moves it back to In progress. The reason stays in its history for good.",
  keepClosed: "Keep closed",
  reopenWorkOrder: "Reopen work order",
  reopened: (code: string) => `${code} reopened. It’s In progress.`,
  reasonBlank: "Give a reason. It stays in Activity.",
  reasonLong: "Keep the reason to 500 characters.",

  newTitle: "New work order",
  editTitle: (code: string) => `Edit ${code}`,
  create: "Create",
  save: "Save",
  close: "Close",
  workIsOn: "Work is on",
  anAsset: "An asset",
  aLocation: "A location",
  locationNote:
    "Work on a location with no asset is treated as Crit C when Hum sets priority.",
  chooseAsset: "Choose an asset",
  chooseLocation: "Choose a location",
  pickAsset: "Choose the asset the work is on.",
  pickLocation: "Choose the location the work is on.",
  workType: "Work type",
  subType: "Sub-type",
  noSubType: "None",
  title: "Title",
  hoursLabel: "Estimated duration (hours)",
  hoursHelp: "For example 2.5",
  problemOptional: "Problem (optional)",
  urgency: "Urgency",
  pickUrgency: "Choose how urgent it is.",
  priority: (n: number) => `Priority ${n}`,
  priorityLevel: "Priority",
  finishWithin: (target: string) => `Finish within ${target}`,
  finishByMeta: (n: number, when: string) =>
    `Priority ${n} · Finish by ${when}`,
  priorityChanged: (from: number, to: number) =>
    `Priority changed from ${from} to ${to}`,
  usePriority: (n: number) => `Use Priority ${n}`,
  overrideNote: "The reason goes in Activity with the priority Hum gave.",
  humGave: (n: number) => `Hum gave Priority ${n}`,
  changePriorityAction: "Change priority…",
  changePriorityTitle: (code: string) => `Change priority of ${code}?`,
  changePriority: "Change priority",
  keepPriority: (n: number) => `Keep Priority ${n}`,
  finishByLine: (when: string, target: string) =>
    `Finish by ${when} · ${target} from when it was created.`,
  alreadyPast: "That’s already past.",
  priorityToast: (code: string, n: number) => `${code} is Priority ${n}.`,
  formFooter:
    "Starts as Approved, open in the planner’s queue. Saved on this phone first, then synced.",
  editFooter: "Saved on this phone first, then synced. Changes go in Activity.",
  createdToast: "Work order saved. It gets its code when it uploads.",
  savedToast: (code: string) => `${code} saved.`,
  problems: {
    title_blank: "Give the work order a title so people can find it.",
    title_too_long: "Keep the title to 200 characters.",
    description_too_long: "Keep the problem to 4,000 characters.",
    estimated_hours_not_hours: "Give the hours as a number above 0, like 2.5.",
    reason_blank: "Give a reason. It stays in Activity.",
    reason_too_long: "Keep the reason to 500 characters.",
  } as Partial<Record<`${WorkOrderField}_${WorkOrderProblem}`, string>>,

  // Assignment and scheduling (#157, WO rules 7 and 8; DESIGN.md #144, #150).
  dayAndShift: "Day and shift",
  notScheduled: "Not scheduled yet",
  lead: "Lead",
  noLead: "No lead yet",
  with: "With",
  nobodyElse: "Nobody else yet",
  ownTime: "Each person logs their own time",
  plannerOnly: "Only the planner changes it.",
  planAction: "Assign and schedule…",
  planTitle: (code: string) => `Assign and schedule ${code}`,
  savePlan: "Save plan",
  keepPlan: "Keep as it was",
  planFooter: "Saved on this phone first, then synced. Changes go in Activity.",
  planToast: (code: string) => `${code} plan saved.`,
  // WO rule 7: every route into Scheduled picks a day and shift first.
  scheduleTitle: (code: string) => `Schedule ${code}`,
  scheduleAct: "Schedule",
  scheduleIntro: "Scheduled work needs a day and a shift. Pick both.",
  pickDayFirst: (code: string) =>
    `Pick a day and shift for ${code}, then move it back to Scheduled.`,
  pickLead: "Choose the lead",
  leadHelp: "The technician accountable for this work order.",
  otherTechnicians: "Other technicians",
  crew: "Crew",
  noCrew: "No crew",
  day: "Day",
  noDay: "Not scheduled",
  typedDay: "Or type a day (YYYY-MM-DD)",
  shift: "Shift",
  pickShift: "Choose a shift",
  offShift: "Off shift",
  startTime: "Start time (optional)",
  startTimeHelp:
    "HH:MM, for example 07:30. Leave it empty if the shift is enough.",
  shiftOffDay: (shift: string, day: string, runs = "") =>
    runs === ""
      ? `${shift} is off on ${day}.`
      : `${shift} is off on ${day}. It works ${runs}.`,
  shiftArchived: "This shift was archived. Pick another.",
  crewArchived: "This crew was archived. Pick another.",
  noLongerHere: "No longer at this site",
  withNoLongerHere: (name: string) => `${name} (No longer at this site)`,
  noShiftThatDay: (day: string) => `No shift works on ${day}.`,
  noShiftsYet: "This site has no shifts yet. An admin sets them up on the web.",
  planProblems: {
    not_day: "Give the day as YYYY-MM-DD, for example 2026-12-03.",
    not_time: "Give the start time as HH:MM, for example 07:30.",
    schedule_incomplete: "Pick a shift for the day, or clear the day.",
    needs_schedule: "Scheduled work needs a day and a shift. Pick both.",
    lead_twice: "The lead is already on the work order. Pick someone else.",
    duplicate_person: "Pick each technician once.",
  } satisfies Record<PlanProblem, string>,
  leadMeta: (name: string) => `Lead ${name}`,

  openWork: "Open work",
  workHistory: "Work history",
  includesChildren: (n: number) =>
    `Includes its ${n} child ${n === 1 ? "asset" : "assets"}`,
  noOpenWork: "No open work on this asset.",
  noWorkHistory: "No closed or cancelled work yet.",

  // Photos and recordings (#160, DESIGN.md #145).
  photosAndRecordings: "Photos and recordings",
  photo: "Photo",
  voiceNote: "Voice note",
  stopRecording: "Stop recording",
  recordingNow: "Recording",
  stoppedAfter: (seconds: number) =>
    `Stopped, ${seconds} ${Number(seconds) === 1 ? "second" : "seconds"}`,
  voiceNoteRow: (length: string) => `Voice note, ${length}`,
  playVoiceNote: (length: string) => `Play voice note, ${length}`,
  pauseVoiceNote: "Pause voice note",
  uploadingVerified: (verified: number, total: number) =>
    `Uploading · ${verified} of ${total} ${total === 1 ? "file" : "files"} verified`,
  closeWaits:
    "Close work order waits until every photo and recording is uploaded and verified, or marked missing.",
  tooLarge: (what: string, size: string, site: string, max: string) =>
    `This ${what} is ${size}. ${site} takes files up to ${max}.`,
  notSaved: (what: string) => `The ${what} didn’t save. Try again.`,
  aPhoto: "photo",
  aVoiceNote: "voice note",
  takePhoto: "Take photo",
  cameraDenied:
    "Hum can’t use the camera. Allow it in Settings to add a photo.",
  microphoneDenied:
    "Hum can’t use the microphone. Allow it in Settings to record a voice note.",
  allowCamera: "Allow camera",
  openSettings: "Open Settings",
  fileNotWhole: "The file didn’t arrive whole at Hum.",
  fileMissing: "The file is no longer on this phone.",
  fileChanged: "The file changed on this phone after it was saved.",
  fileLimit: (site: string, max: string) => `${site} takes files up to ${max}.`,
  fileRole: "Your role doesn’t allow adding it.",
  fileLocked: "The work order was already locked.",
  fileRefused: "Hum couldn’t take this file.",
  missing: "Missing",
  markedBy: (name: string, role: string, time: string) =>
    `Marked missing by ${name}, ${role} · ${time}`,
} as const;

/** Close-out by hand on the phone (#162; DESIGN.md v4 boards P1 to P13). */
export const closeOutCopy = {
  title: "Close out",
  cancel: "Cancel",
  back: "Back",
  done: "Done",
  metaLine: (type: string, asset: string | null, priority: number | null) =>
    [type, asset, priority === null ? null : `Priority ${priority}`]
      .filter((part): part is string => part !== null)
      .join(" · "),
  aiOff: (site: string) =>
    `AI drafting is off at ${site}. Your voice note is kept as an attachment, with no transcript and no draft. The keyboard’s own dictation still works for typed entries.`,
  voice: {
    holdToTalk: "Hold to talk",
    tapToTalk: "Tap to talk",
    hint: "Problem, cause, fix, parts. Any language.",
    release: "Release to stop",
    tapToStop: "Tap to stop",
    recording: "Recording",
    saving: "Saving voice note…",
    toggle: "Tap to start and stop recording",
    on: "On",
    off: "Off",
    preferenceFailed: "Couldn’t save this recording preference. Try again.",
  },
  ai: {
    proposal: "Proposal from voice · Fields aren’t saved until you confirm",
    confirm: "Confirm all",
    confirmAllFor: (first: string) => `Confirm all for ${first}`,
    confirmTyped: "Confirm close-out",
    dismiss: "Dismiss and type instead",
    dismissHelp: "Dismissing keeps the recording and photos.",
    showOriginal: "Show original",
    hideOriginal: "Hide original",
    spoken: (spoken: string, fields: string) =>
      `Spoken in ${spoken} · fields in ${fields}`,
    followUp: (title: string) =>
      `New work order: ${title} · Goes to the planner’s queue`,
    leftOut: "Left out",
    edited: "Edited",
    drafting: (length: string | null) =>
      length
        ? `Drafting from your ${length} note…`
        : "Drafting from your note…",
    failed: "Hum couldn't draft from your note. Type the fields, or try again.",
    retry: "Try again",
    retryFailed: "Couldn’t restart drafting. Try again.",
    titleBlank: "Enter a follow-up title.",
    titleLong: "Keep the follow-up title to 200 characters.",
    leaveOut: "Leave out",
    leaveOutFollowUp: "Leave out follow-up",
    restoreFollowUp: "Keep proposed follow-up",
    standInFollowUp:
      "Keeping the follow-up when you confirm for someone requires permission to plan work. Leave it out to confirm the other fields.",
    needsConnection: "Needs a connection.",
    offline: (photos: number, notes: number) => {
      if (!photos && !notes)
        return "You can take photos and record a note offline. Hum drafts from the note after sync.";
      const photo = photos === 1 ? "photo" : "photos";
      const note = notes === 1 ? "note" : "notes";
      if (notes && photos)
        return `Your ${note} and ${photo} are saved on this phone. Hum drafts the fields after sync.`;
      return notes
        ? `Your ${note} ${notes === 1 ? "is" : "are"} saved on this phone. Hum drafts the fields after sync.`
        : `Your ${photo} ${photos === 1 ? "is" : "are"} saved on this phone. Record a note to let Hum draft the fields after sync.`;
    },
    saved: "Saved on device",
    afterSyncTitle: "Drafted after sync — waiting for you to confirm",
    afterSync: (length: string | null, at: string, who: string | null) =>
      `Hum drafted these from your ${length === null ? "note" : `${length} note`} which Hum received and verified on ${at}.${who ? ` Your supervisor sees “waiting for ${who} to confirm”.` : ""}`,
    review: "Review close-out",
    waiting: "Close waits for the close-out.",
    refused: "Your change wasn’t applied",
    inbox: "Settle in Conflict Inbox",
    discard: "Discard",
    refusalMissing: "This work order no longer has a voice proposal.",
    refusalDecided:
      "Someone already decided this voice proposal. Their decision stands.",
    refusalNotReady:
      "Hum hasn’t finished drafting. Try again when the proposal is ready.",
    refusalChanged:
      "Hum’s voice proposal changed. Review the current proposal and try again.",
    refusalOff: "AI drafting is off at this site.",
  },
  noConnection: "No connection.",
  noLists: (site: string) =>
    ` This phone hasn’t saved ${site}’s lists yet, so type each one. Hum keeps it as Other, in your words.`,
  gettingLists: (site: string) =>
    `Getting ${site}’s lists. Photo and voice note already work.`,
  whatHappened: "What happened",
  requiredCount: (filled: number, of: number) => `${filled} of ${of} required`,
  required: "Required",
  optional: "Optional",
  other: "Other",
  keptAsOther: "kept as Other",
  chooseFromList: "Choose from the site list",
  typePlaceholder: {
    problem: "Type what you found",
    cause: "Type the cause",
    remedy: "Type what you did",
  },
  fieldName: {
    problem: "Problem",
    cause: "Cause",
    remedy: "Remedy",
    time: "Time",
    parts: "Parts used",
    checklist: "Checklist",
  },
  listIntro: (site: string, types: string) =>
    `${site}’s list for ${types} work. An admin edits it in work settings.`,
  otherPlaceholder: "Say it in your own words",
  partsUsed: "Parts used",
  partCount: (n: number) => (n === 1 ? "1 part" : `${n} parts`),
  addPart: "Add a part",
  partNamePlaceholder: "Type the part name",
  addThisPart: "Add",
  noPartsUsed: "No parts used",
  typedBefore: (siteCode: string) =>
    `Typed at ${siteCode} before · kept as typed`,
  suggestion: (name: string) => `Use ${name}, typed here before`,
  fewer: (name: string) => `One fewer ${name}`,
  removePart: (name: string) => `Remove ${name}`,
  more: (name: string) => `One more ${name}`,
  quantityOf: (name: string, n: number) => `${name}, quantity ${n}`,
  time: "Time",
  fromTimer: "From your timer · not editable here",
  myTime: "My time worked",
  noneLogged: "None logged",
  downtimeOn: (asset: string) => `Downtime on ${asset}`,
  noneRecorded: "None recorded",
  stillStopped: "still stopped",
  checklist: "Checklist",
  noChecklist: "No checklist on this work order",
  /**
   * The work type requires Checklist and the work order has none (#400).
   * Phones can't add steps, so this always asks a planner; also Hum's refusal.
   */
  needsChecklist: (type: string) =>
    `${type} work needs a checklist first. Ask a planner to add one.`,
  note: "Note",
  notePlaceholder: "Anything the next person should know",
  routineNote: (type: string) =>
    `${type} work needs the checklist and your time. No failure fields.`,
  closesItself: (site: string) =>
    ` At ${site} it closes itself once Hum has it; an admin set this in work settings.`,
  slide: "Slide to complete",
  completeButton: "Complete with a button",
  completeA11y: (code: string) => `Complete ${code}`,
  slideHint: "Slide right, or double-tap, to complete.",
  confirmTitle: (code: string) => `Complete ${code}?`,
  confirmBody:
    "Hum saves your close-out as confirmed by you and marks it Complete. It works with no signal.",
  confirmAct: "Complete",
  completed: (code: string) => `${code} marked Complete.`,
  completeFailed: "Couldn’t mark it Complete. Try again.",
  gapsTitle: (n: number) =>
    `${n} ${n === 1 ? "field" : "fields"} needed to complete`,
  gapsBody: (type: string, list: string) => `${type} work needs ${list}.`,
  goTo: (field: string) => `Go to ${field}`,
  gapWord: {
    problem: "a problem",
    cause: "a cause",
    remedy: "a remedy",
    time: "time worked",
    parts: "the parts used",
    checklist: "the checklist",
  },
  fieldError: {
    problem:
      "Add a problem. Pick one, or choose Other and say it in your own words.",
    cause:
      "Add a cause. Pick one, or choose Other and say it in your own words.",
    remedy:
      "Add a remedy. Pick one, or choose Other and say it in your own words.",
    time: "No time logged yet. Start your timer or add time on the work order.",
    parts: "Add a part, or choose No parts used.",
    checklist: "Finish the checklist.",
  },
  otherBlank: "Say it in your own words, or pick from the list.",
  tooLong: (max: number) =>
    `Keep it under ${max.toLocaleString("en-US")} characters.`,
  entryUnknown: "That choice is no longer on the site’s list. Pick again.",
  partNameBlank: "Name the part.",
  quantity: "Use a quantity above 0.",
  tooManyParts: (max: number) => `Up to ${max} parts.`,
  savedOnDevice: (time: string) => `Saved on device · ${time}`,
  madeOffline: (closesItself: boolean) =>
    `Made offline. It uploads when the phone reconnects. ${
      closesItself
        ? "Hum closes it once it has it."
        : "A supervisor reviews and closes it after."
    }`,
  parts: "Parts",
  partLine: (name: string, quantity: number) => `${name} × ${quantity}`,
  savedNotConfirmed: "Close-out saved · not confirmed yet",
  continueCloseOut: "Continue close out",
  waitingFor: (name: string) => `Waiting for ${name} to confirm`,
  cantCloseYet: "Can’t be Closed yet",
  lockNote: (first: string) =>
    `You can confirm for ${first}, but not change a field. Only someone who may complete this work order can edit it.`,
  lockNoteNoConfirm:
    "Only someone who may complete this work order can edit or confirm it.",
  confirmFor: (first: string) => `Confirm for ${first}…`,
  confirmForLine: (first: string) =>
    `Only when ${first} can’t · your name and reason are recorded`,
  confirmForTitle: (name: string) => `Confirm for ${name}`,
  confirmForIntro: (first: string) =>
    `Only when ${first} can’t confirm. Your name and the reason are recorded.`,
  whyCant: (first: string) => `Why ${first} can’t`,
  chooseWhy: (first: string) => `Choose why ${first} can’t confirm.`,
  reason: "Reason",
  reasonHelp: (first: string) =>
    `Required with Other. Type why ${first} can’t confirm.`,
  recordedAs: (me: string, name: string, why: string | null) =>
    `Recorded as “Confirmed by ${me} for ${name}${why ? ` · ${why}` : ""}” in Activity and the audit trail.`,
  confirmForAct: (first: string) => `Confirm for ${first}`,
  confirmedFor: (name: string) => `Confirmed for ${name}.`,
  confirmChanged:
    "The close-out changed since you opened it. Read it again, then confirm.",
  lateTitle: "Confirmed after it was closed",
  lateBody: "Kept as recorded and sent to the supervisor review queue.",
} as const;

/** Running a work order's checklist on the phone (#171; DESIGN.md "Checklists (#148)"). */
export const checklistCopy = {
  title: "Checklist",
  required: "Required",
  pass: "Pass",
  fail: "Fail",
  outsideLimits: "Outside limits",
  stepA11y: (n: number, title: string, required: boolean) =>
    `Step ${n}, ${title}${required ? ", required" : ""}`,
  passA11y: (title: string) => `Pass, ${title}`,
  failA11y: (title: string) => `Fail, ${title}`,
  readingLabel: (title: string, unit: string | null) =>
    unit ? `${title}, reading in ${unit}` : `${title}, reading`,
  readingPlaceholder: "Enter the reading",
  readingInvalid: "Enter a number, like 12.4.",
  readingTooBig: "That number is too large to record.",
  noteLabel: (title: string) => `${title}, note`,
  notePlaceholder: "Add a note",
  noteRequired: "Enter a note.",
  noteTooLong: (max: number) =>
    `Use ${max.toLocaleString("en-US")} characters or fewer.`,
  recorded: (title: string, what: string) => `${title}: ${what}. Saved.`,
  none: "No checklist on this work order.",
  unavailableTitle: "Checklist unavailable on this phone",
  unavailableBody:
    "This phone hasn’t saved this checklist yet. Reconnect once to get it; then it works with no signal.",
  loading: "Getting the checklist",
  errorTitle: "Couldn’t get the checklist",
  errorBody: "Hum couldn’t be reached. Check the connection and try again.",
  tryAgain: "Try again",
  signOff: "Sign off checklist",
  signoffRefused: "Hum didn’t take this sign-off. It’s kept on this phone.",
  signoffByFinisher:
    "The technician who completed the checklist must sign off.",
  signoffLate: "Sign-off sent to the supervisor review queue.",
  saveReading: "Save reading",
  saveNote: "Save note",
  stepChanged: "This step changed before your result could be saved.",
  signOffChanged: "Check the required steps before signing off.",
  followUpSaved: "Follow-up saved on this phone",
  reviewAccepted: "Accepted in review",
  reviewNoted: "Kept as a note in review",
  reviewRejected: "Rejected in review",
  lateRecord: "Recorded after the work order was locked",
  afterAccessEnded: "Recorded after access ended",
  signOffNote: (name: string) =>
    `Recorded with your name, ${name}, and the time. It works with no signal.`,
  signedOffAt: (line: string, time: string) => `${line} · ${time}`,
  signedOffToast: "Checklist signed off.",
  recordedAfterSignOff: "Recorded after sign-off",
  inReview: "In the supervisor review queue",
  raiseFollowUp: "Raise a follow-up",
  openInInbox: "Open in Inbox",
  refused: (why: string) =>
    `Hum didn’t take this result. ${why} It’s kept on this phone.`,
  goToStep: (n: number) => `Go to step ${n}`,
  stepsLeft: (n: number) =>
    n === 1 ? "1 required step left" : `${n} required steps left`,
  holdsComplete: "Required steps hold Complete",
  missingAnnounce: (n: number, step: number) =>
    `${n === 1 ? "1 required step" : `${n} required steps`} left. Step ${step}.`,
} as const;
