// Settings › Close-out (#162, DESIGN #151 Close-out row; b7-05 rows and lane).

export const closeOutSettingsCopy = {
  title: "Close-out",
  navLabel: "Close-out",
  navHelper: "Required fields and pick lists per work type",
  scope: (siteName: string) =>
    `Applies to work completed at ${siteName} from now on. Past close-outs keep what was recorded.`,
  workTypes: "Work type",
  requiredHeading: "Required to complete",
  requiredHelp:
    "Marking Complete waits for these. Time worked comes from each person’s timer.",
  closeAutomatically: "Close automatically",
  closeAutomaticallyHelp:
    "Closes once it’s Complete, its close-out is ready and no file is still uploading. Off: a supervisor reviews and closes it.",
  closeAutomaticallyLater:
    "Applies from now on. Work already Complete closes once a later confirmation or file change leaves it ready with no file still uploading. Or close it by hand.",
  humDefault: "Hum default",
  changed: "Changed",
  reset: "Reset",
  resetLabel: (type: string) => `Reset ${type} to Hum’s default`,
  listHeading: {
    problem: "Problem list",
    cause: "Cause list",
    remedy: "Remedy list",
  },
  listCount: (live: number, max: number) =>
    `${live + 1} of ${max} choices · Other is always last`,
  otherRow: "Other",
  otherHelp: "Always last. Asks for the words.",
  addLabel: {
    problem: "New problem",
    cause: "New cause",
    remedy: "New remedy",
  },
  addPlaceholder: {
    problem: "e.g. Seized",
    cause: "e.g. Overload",
    remedy: "e.g. Rebuilt",
  },
  add: "Add",
  listFull: (max: number) =>
    `A list holds ${max} choices, Other included. Retire one to add another.`,
  moveUp: (name: string) => `Move ${name} up`,
  moveDown: (name: string) => `Move ${name} down`,
  rename: "Rename",
  renameLabel: (name: string) => `Rename ${name}`,
  saveName: "Keep",
  cancelName: "Cancel",
  retire: "Retire",
  retireLabel: (name: string) => `Retire ${name}`,
  restore: "Restore",
  restoreLabel: (name: string) => `Restore ${name}`,
  retiredNote:
    "Retired choices aren’t offered on new close-outs and stay on past ones.",
  save: "Save changes",
  saving: "Saving…",
  discard: "Discard",
  retry: "Try again",
  reload: "Reload settings",
  savedToast: (siteName: string) => `Close-out settings saved for ${siteName}.`,
  loadFailedTitle: "Couldn’t load close-out settings",
  loadFailedBody: "Hum didn’t answer. Try loading them again.",
  offlineNote:
    "No connection. Changing close-out settings needs a connection; the web keeps nothing on this computer.",
  staleError:
    "Someone else changed close-out settings while you were editing. Reload to see their changes.",
  blankError: (list: string, type: string) =>
    `Give every choice on the ${type} ${list} a name.`,
  tooLongError: (list: string, type: string) =>
    `Keep each choice on the ${type} ${list} under 120 characters.`,
  duplicateError: (list: string, type: string) =>
    `Two choices on the ${type} ${list} read the same. “Other” is taken too.`,
  fullError: (list: string, type: string, max: number) =>
    `The ${type} ${list} holds ${max} choices at most, Other included.`,
  nameTakenError:
    "Two choices on one list read the same, or one reads “Other”. Rename one and save again.",
  keptError: "Hum keeps every choice a list ever had. Reload and try again.",
  genericError: "Couldn’t save close-out settings. Try again.",
} as const;
