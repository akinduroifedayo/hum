import { t } from "@hum/i18n/web";
import type { SetupProblem, SiteField } from "@hum/session";
import { authCopy, setupProblemMessage } from "./auth-copy.ts";

const sites = (n: number) =>
  `${n} ${n === 1 ? t("web.sites-copy.sites") : t("web.sites-copy.sites.2")}`;

export const sitesCopy = {
  switchSite: t("web.sites-copy.sitesCopy.switchSite"),
  findSite: t("web.sites-copy.sitesCopy.findSite"),
  organisationSites: (organisation: string, n: number) =>
    `${organisation} · ${sites(n)}`,
  yourSites: (n: number) => t("web.sites-copy.sitesCopy.yourSites", { n }),
  noSiteMatches: (query: string) =>
    t("web.sites-copy.sitesCopy.noSiteMatches", { query }),
  resetSearch: t("web.sites-copy.sitesCopy.resetSearch"),
  manageSites: t("web.sites-copy.sitesCopy.manageSites"),

  settings: t("web.sites-copy.sitesCopy.settings"),
  settingsNav: t("web.sites-copy.sitesCopy.settingsNav"),
  you: t("web.sites-copy.sitesCopy.you"),
  yourProfile: t("web.sites-copy.sitesCopy.yourProfile"),
  profileLater: t("web.sites-copy.sitesCopy.profileLater"),
  sites: t("web.sites-copy.sitesCopy.sites"),
  siteCount: sites,
  sitesIntro: t("web.sites-copy.sitesCopy.sitesIntro"),
  openSettingsTray: t("web.sites-copy.sitesCopy.openSettingsTray"),
  closeSettingsTray: t("web.sites-copy.sitesCopy.closeSettingsTray"),
  columns: {
    code: t("web.sites-copy.sitesCopy.columns.code"),
    name: t("web.sites-copy.sitesCopy.columns.name"),
    timeZone: t("web.sites-copy.sitesCopy.columns.timeZone"),
    currency: t("web.sites-copy.sitesCopy.columns.currency"),
    people: t("web.sites-copy.sitesCopy.columns.people"),
  },
  current: t("web.sites-copy.sitesCopy.current"),
  createdToday: t("web.sites-copy.sitesCopy.createdToday"),
  currentSite: t("web.sites-copy.sitesCopy.currentSite"),
  created: (day: string, by: string | null) =>
    by
      ? t("web.sites-copy.sitesCopy.created", { day, by })
      : t("web.sites-copy.sitesCopy.created.2", { day }),
  today: t("web.sites-copy.sitesCopy.today"),
  editSite: t("web.sites-copy.sitesCopy.editSite"),
  newSite: t("web.sites-copy.sitesCopy.newSite"),
  siteDetails: (name: string) =>
    t("web.sites-copy.sitesCopy.siteDetails", { name }),
  closeDetails: t("web.sites-copy.sitesCopy.closeDetails"),
  rows: {
    shortCode: t("web.sites-copy.sitesCopy.rows.shortCode"),
    timeZone: t("web.sites-copy.sitesCopy.rows.timeZone"),
    currency: t("web.sites-copy.sitesCopy.rows.currency"),
    people: t("web.sites-copy.sitesCopy.rows.people"),
    yourRole: t("web.sites-copy.sitesCopy.rows.yourRole"),
  },
  emptySite: (name: string) =>
    t("web.sites-copy.sitesCopy.emptySite", { name }),
  onlySiteTitle: (name: string) =>
    t("web.sites-copy.sitesCopy.onlySiteTitle", { name }),
  onlySiteBody: t("web.sites-copy.sitesCopy.onlySiteBody"),
  loading: t("web.sites-copy.sitesCopy.loading"),
  tryAgain: t("web.sites-copy.sitesCopy.tryAgain"),
  loadNoConnection: t("web.sites-copy.sitesCopy.loadNoConnection"),

  newSiteTitle: t("web.sites-copy.sitesCopy.newSiteTitle"),
  newSiteIntro: (organisation: string) =>
    t("web.sites-copy.sitesCopy.newSiteIntro", { organisation }),
  editSiteTitle: t("web.sites-copy.sitesCopy.editSiteTitle"),
  name: t("web.sites-copy.sitesCopy.name"),
  shortCode: authCopy.shortCode,
  shortCodeHelp: authCopy.shortCodeHelp,
  codePreview: (code: string) =>
    t("web.sites-copy.sitesCopy.codePreview", { code }),
  timeZone: authCopy.timeZone,
  timeZoneHelp: t("web.sites-copy.sitesCopy.timeZoneHelp"),
  currency: authCopy.currency,
  currencyHelp: t("web.sites-copy.sitesCopy.currencyHelp"),
  chooseCurrency: authCopy.chooseCurrency,
  adminFooter: t("web.sites-copy.sitesCopy.adminFooter"),
  cancel: t("web.sites-copy.sitesCopy.cancel"),
  close: t("web.sites-copy.sitesCopy.close"),
  createSite: t("web.sites-copy.sitesCopy.createSite"),
  creatingSite: t("web.sites-copy.sitesCopy.creatingSite"),
  saveChanges: t("web.sites-copy.sitesCopy.saveChanges"),
  saving: t("web.sites-copy.sitesCopy.saving"),
  offlineTitle: t("web.sites-copy.sitesCopy.offlineTitle"),
  offlineBody: t("web.sites-copy.sitesCopy.offlineBody"),
  serverErrorTitle: authCopy.serverErrorTitle,
  serverErrorBody: authCopy.serverErrorBody,
  codeTaken: (code: string, by: string | null) =>
    t("web.sites-copy.sitesCopy.codeTaken.2", {
      code,
      value: by ?? t("web.sites-copy.sitesCopy.codeTaken"),
    }),
  refusedTitle: t("web.sites-copy.sitesCopy.refusedTitle"),
  refusedBody: (site: string, action: string) =>
    t("web.sites-copy.sitesCopy.refusedBody", { site, action }),
  refusedCreate: t("web.sites-copy.sitesCopy.refusedCreate"),
  refusedEdit: t("web.sites-copy.sitesCopy.refusedEdit"),
  ok: t("web.sites-copy.sitesCopy.ok"),

  chooseTitle: t("web.sites-copy.sitesCopy.chooseTitle"),
  chooseBody: (n: number, organisation: string) =>
    t("web.sites-copy.sitesCopy.chooseBody", { n, organisation }),
  lastOpened: t("web.sites-copy.sitesCopy.lastOpened"),
  signedInAs: authCopy.signedInAs,
  signOut: authCopy.signOut,
} as const;

export type SiteFieldProblem =
  | { field: SiteField; problem: SetupProblem }
  | { field: "code"; taken: { code: string; by: string | null } };

export function siteFieldMessage(problem: SiteFieldProblem): string {
  if ("taken" in problem)
    return sitesCopy.codeTaken(problem.taken.code, problem.taken.by);
  return (
    setupProblemMessage(`site.${problem.field}`, problem.problem) ??
    // i18n-ignore: "blank" is a problem code, not words
    setupProblemMessage(`site.${problem.field}`, "blank") ??
    ""
  );
}
