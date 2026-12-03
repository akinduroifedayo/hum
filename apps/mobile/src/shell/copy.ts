export const comingLater = {
  today: "Work orders are coming in a later version.",
  parts: "Parts are coming in a later version.",
  scan: "Scanning QR labels is coming in a later version.",
  account: "Your account is coming in a later version.",
};

export const sheetLinks = {
  audit: {
    label: "Audit trail",
    message: "The audit trail is coming in a later version.",
  },
  settings: {
    label: "Settings",
    message: "Settings are coming in a later version.",
  },
};

export const tabLabels = {
  today: "Today",
  assets: "Assets",
  parts: "Parts",
  inbox: "Inbox",
};

export const emptyInbox = {
  title: "Nothing needs review",
  body: "Changes that need a decision show up here.",
};

export const header = {
  noConnection: "No connection",
  siteChip: (site: string) => `${site}, site and account`,
  scan: "Scan QR label",
};

export const syncError = {
  title: "Couldn’t sync with the Hum server",
  body: (queued: number) =>
    queued === 0
      ? "Nothing on this phone is waiting to upload."
      : queued === 1
        ? "1 change is queued on this phone and stays here until Hum syncs."
        : `${queued} changes are queued on this phone and stay here until Hum syncs.`,
  action: "Try again",
};

export const toast = { ok: "OK" };

export const sheet = {
  done: "Done",
  close: "Close",
  siteGroup: "Site",
  sites: "Sites",
  people: "People & roles",
  locations: "Locations",
  assetTypes: "Asset types",
  assetTypesNote:
    "Company-level Manager and Admin can create and change asset types.",
  allSites: "all sites",
  currentSite: "Current site",
  manageGroup: "Manage",
  devGroup: "Development",
  devRole: (role: string) => `Role: ${role}`,
  devSync: (state: string) => `Sync state: ${state}`,
  designTokens: "Design tokens",
  signOut: "Sign out",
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
