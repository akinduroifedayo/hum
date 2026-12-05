export const priorityCopy = {
  priority: "Priority",
  trayHelp: "Priority table and target finish times",
  tableTitle: "Priority table",
  targetsTitle: "Target finish times",
  targetsRow: "Target finish times",
  scope: (site: string) =>
    `Changes apply to new work orders at ${site}. Existing work orders keep their priority and Finish by.`,
  tableIntro:
    "Hum reads the asset’s criticality and the urgency someone picks. An unscored asset, or a location with no asset, counts as Crit C.",
  targetsIntro:
    "How long each priority has to finish, counted from when the work order is created.",
  urgency: "Urgency",
  crit: (level: string) => `Crit ${level}`,
  cellLabel: (urgency: string, level: string) =>
    `${urgency} urgency, Crit ${level}`,
  finishWithin: (p: number) => `Priority ${p} finish within`,
  hours: "Hours",
  days: "Days",
  unit: (p: number) => `Priority ${p} unit`,
  notWhole: "Give a whole number above 0, like 4 or 24.",
  tooLong: "Keep it to 365 days or less.",
  fixTargets: "Fix the target finish times before saving.",
  saveChanges: "Save changes",
  saving: "Saving…",
  discard: "Discard",
  saved: (site: string) => `Priority settings saved for ${site}.`,
  loading: "Loading priority settings",
  loadFailed: "Couldn’t load priority settings",
  tryAgain: "Try again",
  noConnection: "No connection",
  offlineBody:
    "Connect to change priority settings. You can still read them here.",
  serverError: "Hum couldn’t save that. Try again.",
  refusedTitle: "Your role changed",
  refusedBody: (site: string) =>
    `You no longer manage priority settings at ${site}. Ask an Admin there if you need access.`,
  staleBody:
    "Another Admin changed these settings. Hum shows their values, with your changes on top. Review them, then save again.",
  leaveTitle: "Leave without saving?",
  leaveIntro: (site: string) =>
    `Your changes to priority at ${site} aren’t saved. Leaving discards them.`,
  keepEditing: "Keep editing",
  leave: "Discard and leave",
} as const;
