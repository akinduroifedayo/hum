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
  | "notAssigned";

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
  } satisfies Record<RefusalReasonText, string>,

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
