import { t } from "@hum/i18n/mobile";
export const notOnDevice = {
  title: (site: string) => t("mobile.sites.copy.notOnDevice.title", { site }),
  body: (current: string) =>
    t("mobile.sites.copy.notOnDevice.body", { current }),
  ok: t("mobile.sites.copy.notOnDevice.ok"),
};

export const bar = {
  backTo: (parent: string) =>
    parent === bar.back
      ? parent
      : t("mobile.sites.copy.bar.backTo", { parent }),
  /** The back pill's middle step, when the parent's name doesn't fit. */
  back: t("mobile.sites.copy.bar.back"),
};

export const sitesScreen = {
  title: t("mobile.sites.copy.sitesScreen.title"),
  back: t("mobile.sites.copy.sitesScreen.back"),
  manage: t("mobile.sites.copy.sitesScreen.manage"),
  newSite: t("mobile.sites.copy.sitesScreen.newSite"),
  current: t("mobile.sites.copy.sitesScreen.current"),
  people: (count: number) =>
    count === 1 ? t("mobile.sites.one") : t("mobile.sites.people", { count }),
  /** `Central Time (Chicago) · USD`; a site saved before #65 may have no currency yet. */
  line: (timeZone: string, currency: string) =>
    currency ? `${timeZone} · ${currency}` : timeZone,
  onlySite: {
    title: (site: string) =>
      t("mobile.sites.copy.sitesScreen.onlySite.title", { site }),
    body: t("mobile.sites.copy.sitesScreen.onlySite.body"),
  },
};

export const loadError = {
  title: t("mobile.sites.copy.loadError.title"),
  body: t("mobile.sites.copy.loadError.body"),
  action: t("mobile.sites.copy.loadError.action"),
};

export const noConnection = {
  title: t("mobile.states.noConnection"),
  body: t("mobile.sites.copy.noConnection.body"),
};

export const siteForm = {
  newTitle: t("mobile.sites.copy.siteForm.newTitle"),
  editTitle: t("mobile.sites.copy.siteForm.editTitle"),
  save: t("mobile.sites.copy.siteForm.save"),
  cancel: t("mobile.sites.copy.siteForm.cancel"),
  close: t("mobile.sites.copy.siteForm.close"),
  name: t("mobile.sites.copy.siteForm.name"),
  namePlaceholder: t("mobile.sites.copy.siteForm.namePlaceholder"),
  nameInlinePlaceholder: t("mobile.sites.copy.siteForm.nameInlinePlaceholder"),
  code: t("mobile.sites.copy.siteForm.code"),
  codePlaceholder: t("mobile.sites.copy.siteForm.codePlaceholder"),
  codeHelp: t("mobile.sites.copy.siteForm.codeHelp"),
  timeZone: t("mobile.sites.copy.siteForm.timeZone"),
  currency: t("mobile.sites.copy.siteForm.currency"),
  adminNote: t("mobile.sites.copy.siteForm.adminNote"),
  codeTaken: (code: string, takenBy: string | null) =>
    t("mobile.sites.copy.siteForm.codeTaken.2", {
      code,
      value: takenBy ?? t("mobile.sites.copy.siteForm.codeTaken"),
    }),
  failed: t("mobile.sites.copy.siteForm.failed"),
  partlySaved: t("mobile.sites.copy.siteForm.partlySaved"),
};

export const discard = {
  title: t("mobile.sites.copy.discard.title"),
  /** The site's name before this edit, or null for a new site. */
  body: (site: string | null) =>
    site === null
      ? t("mobile.sites.copy.discard.body")
      : t("mobile.sites.copy.discard.body.2", { site }),
  keep: t("mobile.sites.copy.discard.keep"),
  discard: t("mobile.sites.copy.discard.discard"),
};

export const refused = {
  title: t("mobile.sites.copy.refused.title"),
  body: (site: string, action: string) =>
    t("mobile.sites.copy.refused.body", { site, action }),
  addSites: t("mobile.sites.copy.refused.addSites"),
  editSite: t("mobile.sites.copy.refused.editSite"),
  ok: t("mobile.sites.copy.refused.ok"),
};
