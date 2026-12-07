/** Draft week and locked week (#175): DESIGN.md "Draft week and locked week: build spec". */
export const weekCopy = {
  draftWeek: "Draft week",
  drafting: "Drafting…",
  lockWeek: "Lock week…",
  unlockWeek: "Unlock week…",
  locked: "Locked",
  unlocked: "Unlocked",
  weekOptions: "Week options",
  scheduleChanges: (n: number) => `Schedule changes · ${n}`,
  proposal: "Proposal",
  needsConnection: "Locking and Draft week need a connection",
  cancel: "Cancel",
  tryAgain: "Try again",
  dismiss: "Dismiss",
  close: "Close",

  lockTitle: (week: number) => `Lock week ${week}?`,
  weekSpan: (span: string, zone: string) => `${span} · site time, ${zone}`,
  inBaseline: (n: number) =>
    n === 0
      ? "No work orders in the baseline"
      : `${n} ${n === 1 ? "work order" : "work orders"} in the baseline`,
  crewsHours: (crews: number, hours: string) =>
    `${crews} ${crews === 1 ? "crew" : "crews"} · ${hours}`,
  leftInBacklogCount: (n: number) => `${n} left in the backlog`,
  lockBody:
    "Hum measures schedule compliance and break-in work against this baseline. You can still move work; each move asks for a reason.",
  lockNote:
    "Locking needs a connection. Work done offline is never made late by a lock.",
  emptyBaselineNote:
    "Compliance shows no percentage until the baseline has work.",
  lockAction: "Lock week",
  locking: "Locking…",
  lockFailed: "Couldn’t lock the week. Nothing changed.",

  unlockTitle: (week: number) => `Unlock week ${week}?`,
  unlockBody: (lockedAt: string) =>
    `The baseline from ${lockedAt} and its history stay. Hum keeps reporting against it until you lock again.`,
  reasonLabel: "Reason",
  unlockReasonMissing: "Add a reason to unlock.",
  keepLocked: "Keep locked",
  unlockAction: "Unlock week",
  unlocking: "Unlocking…",
  unlockFailed: "Couldn’t unlock the week. Nothing changed.",

  bandLabel: "Week reports",
  compliance: "Schedule compliance",
  complianceQualifier: (percent: number) =>
    `baseline work orders complete · ${percent}%`,
  noBaselineWork: "No work in the baseline",
  breakInWork: "Break-in work",
  breakInQualifier: "done outside the baseline",
  baseline: "Baseline",
  baselineNumber: (number: number) => `Baseline ${number}`,
  lockedBy: (at: string, name: string) => `Locked ${at} by ${name}`,
  unlockedBy: (at: string, name: string) => `Unlocked ${at} by ${name}`,
  bandFailed: "Couldn’t load the week’s reports",

  breakIn: "Break-in",
  breakInName: "break-in work",

  changeReasonLabel: "Reason for the change",
  changeReasonHelper: "The baseline stays as it was.",
  changeReasonMissing: "Add a reason for the change.",
  notInBaseline:
    "Not in the baseline · counts as break-in work when it’s done this week",

  changesSubtitle: (week: number, site: string, zone: string) =>
    `Week ${week} · ${site} · site time, ${zone}`,
  baselines: "Baselines",
  currentBaseline: (number: number) => `Baseline ${number} · Current`,
  complete: (done: number, total: number) => `${done} / ${total} complete`,
  changesSince: (number: number) => `Changes since baseline ${number}`,
  changesDuring: (number: number, count: number) =>
    `Changes during baseline ${number} · ${count}`,
  backlog: "Backlog",
  byAt: (name: string, at: string) => `${name} · ${at}`,
  reasonLine: (reason: string) => `Reason: ${reason}`,
  quoted: (reason: string) => `“${reason}”`,
  noChanges: "No changes since the lock.",
  changesFailed: "Couldn’t load schedule changes.",

  draftingRow: (week: number) => `Hum is drafting week ${week}…`,
  keepPlanning: "You can keep planning by hand.",
  stopDrafting: "Stop drafting",
  nothingToDraft: "Nothing to draft · no Planned work orders are waiting",
  draftFailed: "Draft failed",
  draftFailedBody:
    "Nothing changed on the week, and planning by hand still works.",
  draftNote:
    "Nothing is scheduled until you confirm. Hum checks each placement again when you confirm.",
  draftSummary: (n: number, hours: string) =>
    `${n} ${n === 1 ? "placement" : "placements"} · ${hours} h`,
  placements: (n: number) => `Placements · ${n}`,
  leftInBacklog: (n: number) => `Left in the backlog · ${n}`,
  noCrewHours: "No crew with free hours",
  editPlacement: "Edit placement",
  leaveInBacklog: "Leave in backlog",
  confirmDraft: "Confirm Draft week",
  confirming: "Confirming…",
  dayLabel: "Day",
  shiftAndCrew: "Shift and crew",
  noCrew: "No crew",
  changesProposalOnly: "Changes the Proposal only",
  updateProposal: "Update Proposal",
  invalidSummary: (n: number) =>
    `${n} ${n === 1 ? "placement" : "placements"} changed since Hum drafted. Fix them or leave them in the backlog, then confirm again.`,
  confirmFailed: "Couldn’t confirm the Draft week. Nothing was scheduled.",
  discardTitle: "Discard your edits to this draft?",
  keepEditing: "Keep editing",
  discard: "Discard",
  confirmedToast: (scheduled: number, left: number) =>
    `Draft week confirmed · ${scheduled} work ${scheduled === 1 ? "order" : "orders"} scheduled · ${left} ${left === 1 ? "stays" : "stay"} in the backlog`,
  openBacklog: "Open backlog",
  lead: (name: string) => `Lead ${name}`,
};
