import { type WorkOrderStatus, workOrderStatusLabels } from "@hum/session";

export const holdCopy = {
  // Hold panel (DESIGN.md "Hold panel (work order on hold)")
  onHold: "On hold",
  holdDurationLabel: "Time on hold",
  heldByAt: (name: string, at: string) => `by ${name} · ${at}`,
  resumeWork: "Resume work",
  resumeConsequence: (from: WorkOrderStatus, personCount: number): string => {
    const target = workOrderStatusLabels[from];
    if (personCount === 2)
      return `Back to ${target} · both timers stay stopped`;
    if (personCount === 1) return `Back to ${target} · timer stays stopped`;
    return `Back to ${target} · timers stay stopped`;
  },
  resumeAnnouncement: (from: WorkOrderStatus) =>
    `Resumed. ${workOrderStatusLabels[from]}. Timers stay stopped until each person starts their own.`,
  holdAnnouncement: (stoppedMine: boolean) =>
    stoppedMine ? "On hold. Your timer stopped." : "Work order put on hold.",
  timerStartedAnnouncement: "Your timer is running.",
  timerStoppedAnnouncement: "Your timer stopped.",

  // Time worked strip (DESIGN.md "Time worked" strip C)
  timeWorked: "Time worked",
  onHoldLabel: "On hold",
  timersStopped: "Timers stopped",
  timeSeparateNote: "Time on hold is counted separately from time worked.",
  noTimeYet: "No time logged yet.",
  youSuffix: "(you)",
  running: "Running",
  stopped: "Stopped",
  loggedWhileOnHold: "Logged while on hold",
  startTimer: "Start timer",
  stopTimer: "Stop timer",
  addTime: "Add time",
  stoppedByHold: (at: string, by: string, reason: string) =>
    `Stopped at ${at}: put on hold by ${by} (${reason}).`,
  lateTimeHeading: "Late time waiting for review",
  lateTimeRow: (name: string, detail: string) => `${name} · ${detail}`,
  lateTimeStatus: (
    status: "open" | "resolved",
    resolution: "accepted" | "rejected" | null,
  ) => {
    if (status === "open") return "Needs supervisor review";
    return resolution === "accepted" ? "Accepted" : "Rejected";
  },

  // Put on hold dialog (#144-06)
  putOnHoldAction: "Put on hold…",
  putOnHoldTitle: (code: string) => `Put ${code} on hold`,
  putOnHoldIntro: (from: WorkOrderStatus) =>
    `Time on hold is counted separately. When you take this work order off hold, it returns to ${workOrderStatusLabels[from]}.`,
  reasonLegend: "Why is the work stopping?",
  reasonRequired: "Choose a reason before putting this work order on hold.",
  reasonListNote: (siteName: string) =>
    `An admin can change this list for ${siteName}.`,
  noteLabel: "Note (optional)",
  notePlaceholder: "Supplier ETA, permit number, or context for the team",
  noteTooLong: "Keep the note under 1,000 characters.",
  keepStatus: (from: WorkOrderStatus) => `Keep ${workOrderStatusLabels[from]}`,
  confirmHold: "Put on hold",
  confirmHoldNamed: (reason: string) => `Put on hold · ${reason}`,
  saving: "Saving…",
  retry: "Try again",
  offlineHoldNote:
    "No connection. Changing status needs a connection; the web keeps nothing on this computer.",
  offlineTimeNote:
    "No connection. Logging time needs a connection; the web keeps nothing on this computer.",

  // Running timers stop warning (Compass #158 product call)
  stopsYourTimer: (at: string) => `Your timer stops at ${at}.`,
  stopsOtherTimer: (name: string, at: string) =>
    `${name}'s timer stops at ${at}.`,
  stopsYourAndOther: (other: string, at: string) =>
    `Your timer and ${other}'s stop at ${at}.`,
  stopsYourAndMany: (othersCount: number, at: string) =>
    `Your timer and ${othersCount} other timers stop at ${at}.`,
  stopsManyTimers: (count: number, at: string) =>
    `${count} running timers stop at ${at}.`,

  // Undo toast (Compass #158 product call: 10s window)
  holdToast: (reason: string, stoppedCount: number, at: string) => {
    if (stoppedCount === 0) return `On hold · ${reason}.`;
    if (stoppedCount === 1)
      return `On hold · ${reason}. 1 timer stopped at ${at}.`;
    return `On hold · ${reason}. ${stoppedCount} timers stopped at ${at}.`;
  },
  undo: "Undo",
  undoneToast: (code: string) => `${code} hold undone. Timers restored.`,
  undoRefusedToast:
    "Hold couldn't be undone because something changed since. Use Resume work instead.",
  resumedToast: (code: string, from: WorkOrderStatus) =>
    `${code} resumed · back to ${workOrderStatusLabels[from]}.`,

  // Manual time dialog
  manualTimeTitle: (code: string) => `Add time to ${code}`,
  manualTimeIntro:
    "Add a stretch of your own time worked. Time entries are add-only and never overwrite earlier entries.",
  hoursLabel: "Hours",
  minutesLabel: "Minutes",
  manualTimeInvalid: "Enter a duration between 1 minute and 24 hours.",
  manualTimeSubmit: "Add time",
  manualTimeToast: (duration: string) =>
    `Added ${duration} to your time worked.`,
  cancel: "Cancel",

  // Errors
  genericError: "Couldn't save that change. Try again.",
  statusChangedError:
    "This work order's status changed before your request arrived. Refresh and try again.",
  lockedError: "This work order is locked and can't be changed.",
  roleRefusedError: "Your role doesn't allow this action on this work order.",
  reasonNotOfferedError:
    "That hold reason is no longer offered at this site. Choose another reason.",
  timerAlreadyRunning: "Your timer is already running on this work order.",
  timerNotRunning: "Your timer isn't running on this work order.",
} as const;
