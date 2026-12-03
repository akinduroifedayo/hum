export const comingLater = {
  today: "Work orders are coming in a later version.",
  parts: "Parts are coming in a later version.",
  add: "Adding assets and locations is coming in a later version.",
  scan: "Scanning QR labels is coming in a later version.",
  addLocation: "Adding locations is coming in a later version.",
  account: "Your account is coming in a later version.",
};

export const sheetLinks = {
  sites: {
    label: "Sites & locations",
    message: "Sites & locations are coming in a later version.",
  },
  locations: {
    label: "Locations",
    message: "Locations are coming in a later version.",
  },
  people: {
    label: "People & roles",
    message: "People & roles are coming in a later version.",
  },
  audit: {
    label: "Audit trail",
    message: "The audit trail is coming in a later version.",
  },
  settings: {
    label: "Settings",
    message: "Settings are coming in a later version.",
  },
  "sign-out": {
    label: "Sign out",
    message: "Signing out is coming in a later version.",
  },
};

export const tabLabels = {
  today: "Today",
  assets: "Assets",
  parts: "Parts",
  inbox: "Inbox",
};

export const emptyAssets = {
  title: "No assets yet",
  canAdd: (site: string) =>
    `Tap + to add the first asset for ${site}. It works without signal.`,
  readOnly: (site: string) => `No assets have been added to ${site} yet.`,
  addLocation: "Add location",
};

export const emptyInbox = {
  title: "Nothing needs review",
  body: "Changes that need a decision show up here.",
};

export const header = {
  noConnection: "No connection",
  siteChip: (site: string) => `${site}, site and account`,
  scan: "Scan QR label",
  add: "Add asset",
};

export const syncError = {
  title: "Couldn’t sync with the Hum server",
  body: (queued: number) =>
    `${queued === 1 ? "1 change is" : `${queued} changes are`} queued on this phone and will upload on their own.`,
  action: "Try again",
};

export const toast = { ok: "OK" };

export const sheet = {
  done: "Done",
  close: "Close",
  siteGroup: "Site",
  manageGroup: "Manage",
  peopleCount: (n: number) => `${n} people`,
  devGroup: "Development",
  devRole: (role: string) => `Role: ${role}`,
  devSync: (state: string) => `Sync state: ${state}`,
  designTokens: "Design tokens",
};

export type StoreStatus =
  | { status: "opening" }
  | { status: "ready"; pending: number }
  | { status: "failed"; error: string };

export function storeLine(store: StoreStatus): string {
  switch (store.status) {
    case "opening":
      return "Phone store: Opening...";
    case "ready":
      return `Phone store: Ready · ${store.pending === 1 ? "1 change" : `${store.pending} changes`} waiting`;
    case "failed":
      return `Phone store: Failed (${store.error})`;
  }
}
