import type { SetupProblem, SiteField } from "@hum/session";
import { authCopy, setupProblemMessage } from "./auth-copy.ts";

const sites = (n: number) => `${n} ${n === 1 ? "site" : "sites"}`;

/** Every word the site switcher, Settings › Sites, the site form and `Choose a site` show (DESIGN.md "Sites & Site Switcher", "Choose a site"). */
export const sitesCopy = {
  switchSite: "Switch site",
  findSite: "Find a site",
  organisationSites: (organisation: string, n: number) =>
    `${organisation} · ${sites(n)}`,
  yourSites: (n: number) => `Your sites · ${n}`,
  noSiteMatches: (query: string) => `No results for "${query}"`,
  manageSites: "Manage sites",

  settings: "Settings",
  settingsNav: "Settings",
  you: "You",
  yourProfile: "Your profile",
  profileLater: "Your profile is coming in a later version.",
  sites: "Sites",
  siteCount: sites,
  sitesIntro: "Each site keeps its own assets, people, time zone and currency.",
  openSettingsTray: "Open settings",
  closeSettingsTray: "Close settings",
  columns: {
    code: "Code",
    name: "Name",
    timeZone: "Time zone",
    currency: "Currency",
    people: "People",
  },
  current: "Current",
  createdToday: "Created today",
  currentSite: "Current site",
  created: (day: string, by: string | null) =>
    by ? `Created ${day} by ${by}` : `Created ${day}`,
  today: "today",
  editSite: "Edit site",
  newSite: "+ New site",
  siteDetails: (name: string) => `${name} details`,
  closeDetails: "Close details",
  rows: {
    shortCode: "Short code",
    timeZone: "Time zone",
    currency: "Currency",
    people: "People",
    yourRole: "Your role",
  },
  emptySite: (name: string) =>
    `No assets yet. Switch to ${name} from the site badge to add its first locations and assets.`,
  onlySiteTitle: (name: string) => `${name} is your only site.`,
  onlySiteBody:
    "Add a site when you run more than one plant. Each site keeps its own assets, people, time zone and currency.",
  loading: "Loading sites",
  tryAgain: "Try again",
  loadNoConnection:
    "Sites need a connection to load. Check Wi-Fi or the network, then try again.",

  newSiteTitle: "New site",
  newSiteIntro: (organisation: string) =>
    `One plant or facility in ${organisation}. It keeps its own assets, people, time zone and currency.`,
  editSiteTitle: "Edit site",
  name: "Name",
  shortCode: authCopy.shortCode,
  shortCodeExample: authCopy.shortCodeExample,
  shortCodeHelp: authCopy.shortCodeHelp,
  codePreview: (code: string) => `Site badge preview: ${code}`,
  timeZone: authCopy.timeZone,
  timeZoneHelp: "Due dates and reports at this site use this time zone.",
  currency: authCopy.currency,
  currencyHelp: "Costs at this site are recorded in this currency.",
  chooseCurrency: authCopy.chooseCurrency,
  adminFooter: "You’ll be the Admin of this site.",
  cancel: "Cancel",
  close: "Close",
  createSite: "Create site",
  creatingSite: "Creating site…",
  saveChanges: "Save changes",
  saving: "Saving…",
  offlineTitle: "No connection.",
  offlineBody: "Sites need a connection to change.",
  serverErrorTitle: authCopy.serverErrorTitle,
  serverErrorBody: authCopy.serverErrorBody,
  codeTaken: (code: string, by: string | null) =>
    `${code} is already used by ${by ?? "another site"}. Choose another code.`,
  refusedTitle: "Your roles changed",
  refusedBody: (site: string, action: string) =>
    `Your roles at ${site} no longer let you ${action}. Nothing was changed. This screen now shows what you can do.`,
  refusedCreate: "create sites",
  refusedEdit: "edit this site",
  ok: "OK",

  chooseTitle: "Choose a site",
  chooseBody: (n: number, organisation: string) =>
    `You belong to ${n} sites at ${organisation}. You can switch later from the site code in the dock.`,
  lastOpened: "Last opened",
  signedInAs: authCopy.signedInAs,
  signOut: authCopy.signOut,
} as const;

/** What the site form shows under a field. */
export type SiteFieldProblem =
  | { field: SiteField; problem: SetupProblem }
  | { field: "code"; taken: { code: string; by: string | null } };

export function siteFieldMessage(problem: SiteFieldProblem): string {
  if ("taken" in problem)
    return sitesCopy.codeTaken(problem.taken.code, problem.taken.by);
  return (
    setupProblemMessage(`site.${problem.field}`, problem.problem) ??
    setupProblemMessage(`site.${problem.field}`, "blank") ??
    ""
  );
}
