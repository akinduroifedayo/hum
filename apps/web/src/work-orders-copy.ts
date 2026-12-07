import {
  type Priority,
  type WorkOrderStatus,
  workOrderStatusLabels,
} from "@hum/session";

export const workOrdersCopy = {
  workOrders: "Work orders",
  queueLabel: (site: string) => `Work orders at ${site}`,
  openQueue: "Open the work order queue",
  closeQueue: "Close the work order queue",
  queueButton: (n: number) => `Queue ${n}`,
  search: "Find a work order",
  searchLabel: "Find a work order by code or title",
  open: "Open",
  closedAndCancelled: "Closed and cancelled",
  views: "Work order views",
  openCount: (n: number) => `${n} open`,
  closedCount: (n: number) => `${n} closed and cancelled`,
  filteredCount: (shown: number, total: number) => `${shown} of ${total}`,
  listFooter: (shown: number, total: number, open: boolean) => {
    const kind = `${open ? "open" : "closed and cancelled"} ${total === 1 ? "work order" : "work orders"}`;
    const sort = open ? "sorted by priority, then day" : "latest first";
    return shown === total
      ? `${total} ${kind} · ${sort}`
      : `${shown} of ${total} ${kind} match · ${sort}`;
  },
  priorityChip: "Priority",
  priorityChipOn: (levels: string) => `Priority: ${levels}`,
  clearFilters: "Clear filters",
  newWorkOrder: "New work order",
  columns: {
    id: "ID",
    workOrder: "Work order",
    status: "Status",
    type: "Type",
    priority: "Priority",
    dayAndShift: "Day and shift",
    lead: "Lead",
  },
  backToList: "Back to work orders",
  breadcrumb: "Breadcrumb",
  noMatches: (query: string) => `No work orders match “${query}”.`,
  clearSearch: "Clear search",
  noFilterMatches: "No work orders match these filters.",
  emptyOpenTitle: "All caught up",
  emptyOpenBody: (site: string) =>
    `No open work orders at ${site}. New work shows up here as Approved.`,
  emptyClosedTitle: "Nothing closed or cancelled yet",
  emptyClosedBody: "Closed and cancelled work orders are kept here for good.",
  loading: "Loading work orders",
  noReadTitle: "No work orders to show",
  noReadBody: (site: string) =>
    `Your role at ${site} doesn’t include work orders.`,
  loadFailedTitle: "Couldn’t load work orders",
  loadFailedBody:
    "Hum didn’t answer. Work orders you’ve opened before still open.",
  tryAgain: "Try again",

  status: "Status",
  since: (when: string) => `since ${when}`,
  locked: "locked",
  stepper: "Status history",
  notReached: "–",
  changeStatus: "Change status",
  moreActions: "More actions",
  priority: (p: Priority) => `Priority ${p}`,
  finishBy: (when: string) => `Finish by ${when}`,
  urgency: "Urgency",
  reopenAction: "Reopen…",
  edit: "Edit",
  plan: "Plan",
  dayAndShift: "Day and shift",
  notScheduled: "Not scheduled",
  lead: "Lead",
  noLead: "No lead yet",
  with: "With",
  nobodyElse: "Nobody else yet",
  crewNamed: (name: string) => `Crew: ${name}`,
  eachLogs: "Each person logs their own time",
  notSet: "Not set",
  onlyPlanner: "Only the planner changes it.",
  assignAction: "Assign and schedule…",
  assignTitle: (code: string) => `Assign and schedule ${code}`,
  scheduleTitle: (code: string) => `Schedule ${code}`,
  scheduleIntro:
    "Scheduled work needs a day and a shift. Pick both, then it moves to Scheduled.",
  backPlanIntro:
    "Scheduled work needs a day and a shift. Pick both, then give the reason for moving it back.",
  scheduleAction: "Schedule",
  pickDayAndShiftFirst: "Asks for a day and shift first.",
  backPickFirst: "Asks for a day and shift, then a reason.",
  scheduledNeedsBoth: "Scheduled work needs a day and a shift. Choose both.",
  crewsAndShiftsLink: "Crews and shifts",
  assignIntro:
    "One lead is accountable. Others and a crew can join; each logs their own time.",
  otherTechnicians: "Other technicians",
  noWorkers: "No one at this site starts work yet.",
  crew: "Crew",
  noCrew: "No crew",
  day: "Day",
  shift: "Shift",
  chooseShift: "Choose a shift",
  shiftsThatDay: "Working that day",
  otherShifts: "Off that day",
  startTime: "Start time",
  optional: "Optional",
  clearSchedule: "Clear day and shift",
  offShift: (shift: string, day: string, runs = "") =>
    runs === ""
      ? `${shift} is off on ${day}.`
      : `${shift} is off on ${day}. It works ${runs}.`,
  shiftArchived: "This shift was archived. Pick another.",
  crewArchived: "This crew was archived. Pick another.",
  noLongerHere: "No longer at this site",
  withNoLongerHere: (name: string) => `${name} (No longer at this site)`,
  shiftWeekly: (shift: string, days: string, hours: string) =>
    `${shift} works ${days}, ${hours}`,
  shiftEveryDay: (shift: string, hours: string) =>
    `${shift} works every day, ${hours}`,
  shiftCycle: (shift: string, cycle: string, from: string, hours: string) =>
    `${shift} works ${cycle} from ${from}, ${hours}`,
  pickShift: "Pick a shift for this day.",
  pickDay: "Pick a day for this shift.",
  startNeedsDay: "Choose a day and shift before a start time.",
  leadTwice: "The lead is already on the work order. Take them off the others.",
  planned: (code: string) => `${code} assigned and scheduled.`,
  backIntroScheduled: (dayShift: string) =>
    `This takes it off ${dayShift}. The reason stays in Activity.`,
  estimatedDuration: "Estimated duration",
  problem: "Problem",
  workIsOn: "Work is on",
  asset: "Asset",
  location: "Location",
  none: "—",
  details: "Details",
  railTabs: "Work order details and activity",
  activity: "Activity",
  activityCount: (n: number | null) =>
    n === null ? "Activity" : `Activity · ${n.toLocaleString("en-US")}`,
  workType: "Work type",
  subType: "Sub-type",
  created: "Created",
  createdBy: (when: string, name: string) => `${when} by ${name}`,
  railLabel: (code: string) => `${code} details`,
  codeOnUpload: "Code given when it uploads",

  cancelledBy: (when: string, who: string) => `${when} by ${who}`,
  cancelledNote: "Locked and kept. It doesn’t count as open work.",
  quoted: (text: string) => `“${text}”`,
  historyLine: "Dated history",

  refreshTitle: (code: string) => `Couldn’t load the latest for ${code}`,
  refreshBody: (time: string) =>
    `You’re seeing it as Hum had it at ${time}. Changes since then may be missing. Changing it needs Hum to answer; the web keeps nothing on this computer.`,
  openFailedTitle: (code: string) => `Couldn’t open ${code}`,
  openFailedBody: (code: string) =>
    `Hum didn’t answer, and this computer has nothing saved for ${code} yet. Work orders you’ve opened before still open.`,
  lastTried: (time: string) => `Last tried ${time}`,
  thisWorkOrder: "this work order",
  noConnectionBanner:
    "No connection. You can read this work order. Changing its status needs a connection; the web keeps nothing on this computer.",
  gone: "This work order isn’t at this site any more.",

  moveHeader: (code: string, from: WorkOrderStatus) =>
    `Move ${code} from ${workOrderStatusLabels[from]} to`,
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
  requiresReason: "Requires a reason",
  cancelWorkOrderAction: "Cancel work order…",
  cancelEffect: "Cancelled and locked, kept with its history.",
  moved: (code: string, status: WorkOrderStatus) =>
    `${code} moved to ${workOrderStatusLabels[status]}.`,

  backTitle: (code: string, status: WorkOrderStatus) =>
    `Move ${code} back to ${workOrderStatusLabels[status]}?`,
  backIntro: "The reason stays in Activity.",
  reason: "Reason",
  reasonBlank: "Give a reason. It stays in Activity.",
  reasonLong: "Keep the reason to 500 characters.",
  cancel: "Cancel",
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
  closeIntro:
    "Closing locks the work order. If something comes up later, a supervisor, manager or admin can reopen it with a reason.",
  closeWorkOrder: "Close work order",
  closed: (code: string) => `${code} closed.`,

  reopenTitle: (code: string) => `Reopen ${code}?`,
  reopenIntro:
    "Closed work orders are locked. Reopening unlocks it and moves it back to In progress. The reason stays in its history for good.",
  keepClosed: "Keep closed",
  reopenWorkOrder: "Reopen work order",
  reopened: (code: string) => `${code} reopened. It’s In progress.`,

  newTitle: "New work order",
  followUpAction: "Follow-up work order",
  followUpTitle: "New follow-up work order",
  raiseFollowUp: "Raise follow-up work order",
  followUps: "Follow-up work orders",
  noFollowUps: "None yet",
  followUpOf: (code: string, title: string) => `Follow-up of ${code} ${title}`,
  followUpAsset: (code: string) => `Same asset as ${code}. You can change it.`,
  followUpLinks:
    "Linked both ways. The new work order lands in the planner’s queue as Approved.",
  newIntro: "A Planner’s work order, on an asset or a location.",
  editTitle: (code: string) => `Edit ${code}`,
  editIntro: "Changes go in Activity and the audit trail.",
  anAsset: "An asset",
  aLocation: "A location",
  locationNote:
    "Work on a location with no asset is treated as Crit C when Hum sets priority.",
  chooseAsset: "Choose an asset",
  chooseLocation: "Choose a location",
  pickAsset: "Choose the asset the work is on.",
  pickLocation: "Choose the location the work is on.",
  noSubType: "None",
  hours: "Hours",
  hoursHelp: "For example 2.5",
  hoursProblem: "Give the hours as a number above 0, like 2.5.",
  title: "Title",
  titleBlank: "Give the work order a title so people can find it.",
  titleLong: "Keep the title to 200 characters.",
  problemOptional: "Problem (optional)",
  problemLong: "Keep the problem to 4,000 characters.",
  urgencyMissing: "Choose an urgency so Hum can set the priority.",
  finishWithin: (target: string) => `Finish within ${target}`,
  priorityLevels: "Priority level",
  priorityChanged: (from: Priority, to: Priority) =>
    `Priority changed from ${from} to ${to}`,
  usePriority: (p: Priority) => `Use Priority ${p}`,
  overrideHelp: "The reason goes in Activity with the priority Hum gave.",
  finishLine: (when: string, target: string) =>
    `Finish by ${when} · ${target} from when it was created.`,
  alreadyPast: "That’s already past.",
  humGave: (p: Priority) => `Hum gave Priority ${p}`,

  changePriorityAction: "Change priority…",
  changePriorityTitle: (code: string) => `Change priority of ${code}?`,
  changePriorityIntro:
    "The target counts from when the work order was created. The reason stays in Activity.",
  keepPriority: (p: Priority) => `Keep Priority ${p}`,
  changePriority: "Change priority",
  priorityChangedToast: (code: string, p: Priority) =>
    `${code} is Priority ${p} now.`,

  startsApproved: "Starts as Approved. Open in the planner’s queue.",
  createWorkOrder: "Create work order",
  saveChanges: "Save changes",
  saving: "Saving…",
  createdToast: (code: string) => `${code} created. It’s Approved.`,
  saved: (code: string) => `${code} saved.`,
  noConnectionNote:
    "No connection. Nothing is saved until Hum answers; the web keeps nothing on this computer.",
  serverErrorNote: "Hum couldn’t save this. Try again.",

  refused: {
    work_order_status_changed: (code: string, status: WorkOrderStatus) =>
      `Someone moved ${code} since you opened it. It’s ${workOrderStatusLabels[status]} now.`,
    work_order_priority_changed: (code: string) =>
      `Someone changed the priority of ${code} since you opened it. Nothing was changed.`,
    work_order_locked: (code: string) =>
      `${code} is locked. Nothing was changed.`,
    work_order_media_uploading:
      "Close work order waits until every photo and recording is uploaded and verified, or marked missing. Nothing was changed.",
    role_refused: "Your role no longer allows this. Nothing was changed.",
    sub_type: "That sub-type isn’t under this work type. Choose another.",
    asset: "That asset can’t take new work. Choose another.",
    location: "That location isn’t at this site any more.",
    followUp:
      "The original work order isn’t available at this site. Nothing was created.",
    other: "Hum couldn’t make this change. Nothing was changed.",
    work_order_shift_off:
      "That shift doesn’t work on the day chosen. Pick a shift that works that day.",
    work_order_needs_schedule: (code: string) =>
      `${code} needs a day and a shift to be Scheduled. Pick both, then try again. Nothing was changed.`,
    work_order_schedule_incomplete:
      "A day needs a shift, and a start time needs both. Nothing was changed.",
    work_order_person_invalid:
      "Someone picked can’t work at this site any more. Take them off and save again.",
    work_order_crew_invalid: "This crew was archived. Pick another.",
    work_order_shift_invalid: "This shift was archived. Pick another.",
    work_order_lead_twice:
      "The lead is already one of the others. Take them off the others.",
    work_order_not_assigned:
      "Only the people on this work order, or a supervisor, start and complete it. Nothing was changed.",
  },

  openWork: "Open work",
  workHistory: "Work history",
  includesChildren: (n: number) =>
    `Includes its ${n} child ${n === 1 ? "asset" : "assets"}`,
  noOpenWork: "No open work on this asset.",
  noWorkHistory: "No closed or cancelled work yet.",
  workLoadFailed: "Couldn’t load the work on this asset.",
  openWorkOrder: (code: string) => `Open ${code}`,
} as const;
