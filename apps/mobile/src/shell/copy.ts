import { t } from "@hum/i18n/mobile";
export const comingLater = {
  parts: t("mobile.shell.copy.comingLater.parts"),
  account: t("mobile.shell.copy.comingLater.account"),
};

export const sheetLinks = {
  settings: {
    label: t("mobile.shell.copy.sheetLinks.settings.label"),
    message: t("mobile.shell.copy.sheetLinks.settings.message"),
  },
};

export const tabLabels = {
  today: t("mobile.shell.copy.tabLabels.today"),
  assets: t("mobile.shell.copy.tabLabels.assets"),
  parts: t("mobile.shell.copy.tabLabels.parts"),
  inbox: t("mobile.shell.copy.tabLabels.inbox"),
  account: t("mobile.shell.copy.tabLabels.account"),
};

/** A guest's own account (#176): who they are, where, and until when. */
export const guestAccount = {
  title: t("mobile.shell.copy.guestAccount.title"),
  badge: t("mobile.shell.copy.guestAccount.badge"),
  site: (site: string) => t("mobile.shell.copy.guestAccount.site", { site }),
  endsOn: (day: string) => t("mobile.shell.copy.guestAccount.endsOn", { day }),
  boundary: t("mobile.shell.copy.guestAccount.boundary"),
  signOut: t("mobile.shell.copy.guestAccount.signOut"),
};

export const header = {
  /** The Hum mark tile's name (DESIGN.md "Hum mark: files and sizes"). */
  hum: t("mobile.shell.copy.header.hum"),
  noConnection: t("mobile.shell.copy.header.noConnection"),
  siteChip: (site: string) => t("mobile.shell.copy.header.siteChip", { site }),
  scan: t("mobile.shell.copy.header.scan"),
};

export const syncError = {
  title: t("mobile.shell.copy.syncError.title"),
  body: (queued: number) =>
    queued === 0
      ? t("mobile.shell.copy.syncError.body")
      : queued === 1
        ? t("mobile.shell.copy.syncError.body.2")
        : t("mobile.shell.copy.syncError.body.3", { queued }),
  action: t("mobile.shell.copy.syncError.action"),
};

export const toast = { ok: t("mobile.shell.copy.toast.ok") };

export const sheet = {
  done: t("mobile.shell.copy.sheet.done"),
  close: t("mobile.shell.copy.sheet.close"),
  siteGroup: t("mobile.shell.copy.sheet.siteGroup"),
  sites: t("mobile.shell.copy.sheet.sites"),
  people: t("mobile.shell.copy.sheet.people"),
  locations: t("mobile.shell.copy.sheet.locations"),
  assetTypes: t("mobile.shell.copy.sheet.assetTypes"),
  audit: t("mobile.shell.copy.sheet.audit"),
  ai: t("mobile.shell.copy.sheet.ai"),
  labour: t("mobile.shell.copy.sheet.labour"),
  assetTypesNote: t("mobile.shell.copy.sheet.assetTypesNote"),
  allSites: t("mobile.shell.copy.sheet.allSites"),
  currentSite: t("mobile.shell.copy.sheet.currentSite"),
  manageGroup: t("mobile.shell.copy.sheet.manageGroup"),
  devGroup: t("mobile.shell.copy.sheet.devGroup"),
  devRole: (role: string) => t("mobile.shell.copy.sheet.devRole", { role }),
  devSync: (state: string) => t("mobile.shell.copy.sheet.devSync", { state }),
  designTokens: t("mobile.shell.copy.sheet.designTokens"),
  signOut: t("mobile.shell.copy.sheet.signOut"),
};

export type StoreStatus =
  | { status: "opening" }
  | { status: "ready"; pending: number }
  | { status: "failed"; error: string };

export function storeLine(store: StoreStatus): string {
  switch (store.status) {
    case "opening":
      return t("mobile.shell.copy.storeLine");
    case "ready":
      return t("mobile.shell.copy.storeLine.4", {
        value:
          store.pending === 1
            ? t("mobile.shell.copy.storeLine.2")
            : t("mobile.shell.copy.storeLine.3", { pending: store.pending }),
      });
    case "failed":
      return t("mobile.shell.copy.storeLine.5", { error: store.error });
  }
}
