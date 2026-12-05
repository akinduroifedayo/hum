export const notOnDevice = {
  title: (site: string) => `${site} isn’t on this device yet`,
  body: (current: string) =>
    `Connect to the internet once to open it. You can keep working at ${current}.`,
  ok: "OK",
};

/** A pushed screen's bar. */
export const bar = {
  backTo: (parent: string) => `Back to ${parent}`,
};

export const sitesScreen = {
  title: "Sites",
  back: "Back",
  manage: "Manage",
  newSite: "New site",
  current: "Current",
  /** `Central Time (Chicago) · USD`; a site saved before #65 may have no currency yet. */
  line: (timeZone: string, currency: string) =>
    currency ? `${timeZone} · ${currency}` : timeZone,
  onlySite: {
    title: (site: string) => `${site} is your only site.`,
    body: "Add a site when you run more than one plant. Each site keeps its own assets, people, time zone and currency.",
  },
};

export const loadError = {
  title: "Couldn’t refresh.",
  body: "Showing what this phone saved.",
  action: "Try again",
};

export const noConnection = {
  title: "No connection.",
  body: "Sites need a connection to change.",
};

export const siteForm = {
  newTitle: "New site",
  editTitle: "Edit site",
  save: "Save",
  cancel: "Cancel",
  close: "Close",
  name: "Name",
  namePlaceholder: "For example, Dallas Plant 02",
  nameInlinePlaceholder: "Dallas Plant 02",
  code: "Short code",
  codePlaceholder: "D02",
  codeHelp: "Shown on the site chip at the top of the app. 2 to 4 characters.",
  timeZone: "Time zone",
  currency: "Currency",
  adminNote: "You’ll be the Admin of this site.",
  codeTaken: (code: string, takenBy: string | null) =>
    `${code} is already used by ${takenBy ?? "another site"}. Choose another code.`,
  failed: "Hum couldn’t save this site. Try again.",
};

export const discard = {
  title: "Discard your changes?",
  /** The site's name before this edit, or null for a new site. */
  body: (site: string | null) =>
    site === null
      ? "This site isn’t saved yet."
      : `Your edits to ${site} aren’t saved.`,
  keep: "Keep editing",
  discard: "Discard",
};

export const refused = {
  title: "Your roles changed",
  body: (site: string, action: string) =>
    `Your roles at ${site} no longer let you ${action}. Nothing was changed. This screen now shows what you can do.`,
  addSites: "add sites",
  editSite: "edit this site",
  ok: "OK",
};
