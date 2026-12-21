import { t } from "@hum/i18n/web";
import { LOCATION_NAME_MESSAGES, type LocationNameProblem } from "@hum/session";
import { authCopy } from "./auth-copy.ts";
import { sitesCopy } from "./sites-copy.ts";

const number = (n: number) => n.toLocaleString("en-US");

const locations = (n: number) =>
  `${number(n)} ${n === 1 ? t("web.locations-copy.locations") : t("web.locations-copy.locations.2")}`;

const checkNetwork = t("web.locations-copy.checkNetwork");

export const locationsCopy = {
  restricted: t("web.locations.restricted"),
  requesterHint: (site: string) => t("web.locations.requesterHint", { site }),
  tree: t("web.locations-copy.locationsCopy.tree"),
  openTree: t("web.locations-copy.locationsCopy.openTree"),
  closeTree: t("web.locations-copy.locationsCopy.closeTree"),
  treeLabel: (site: string) =>
    t("web.locations-copy.locationsCopy.treeLabel", { site }),
  findLabel: t("web.locations-copy.locationsCopy.findLabel"),
  findPlaceholder: t("web.locations-copy.locationsCopy.findPlaceholder"),
  searching: (site: string) =>
    t("web.locations-copy.locationsCopy.searching", { site }),
  noResults: (query: string) =>
    t("web.locations-copy.locationsCopy.noResults", { query }),
  noResultsHint: t("web.locations-copy.locationsCopy.noResultsHint"),
  resetSearch: t("web.locations-copy.locationsCopy.resetSearch"),
  moreMatches: (shown: number, all: number) =>
    t("web.locations-copy.locationsCopy.moreMatches", { shown, all }),
  locationCount: locations,
  number,
  expand: (name: string) =>
    t("web.locations-copy.locationsCopy.expand", { name }),
  collapse: (name: string) =>
    t("web.locations-copy.locationsCopy.collapse", { name }),

  breadcrumb: t("web.locations-copy.locationsCopy.breadcrumb"),
  fullPath: (names: readonly string[]) => names.join(" › "),
  location: t("web.locations-copy.locationsCopy.location"),
  site: t("web.locations-copy.locationsCopy.site"),
  inside: (direct: number, all: number) =>
    direct === all
      ? t("web.locations-copy.locationsCopy.inside", {
          locations: locations(direct),
        })
      : t("web.locations-copy.locationsCopy.inside.2", {
          locations: locations(direct),
          number: number(all),
        }),
  columns: {
    code: t("web.locations-copy.locationsCopy.columns.code"),
    name: t("web.locations-copy.locationsCopy.columns.name"),
    inside: t("web.locations-copy.locationsCopy.columns.inside"),
  },
  rowActions: (name: string) =>
    t("web.locations-copy.locationsCopy.rowActions", { name }),
  nothingInside: (name: string) =>
    t("web.locations-copy.locationsCopy.nothingInside", { name }),

  emptyTitle: t("web.locations-copy.locationsCopy.emptyTitle"),
  emptyBody: t("web.locations-copy.locationsCopy.emptyBody"),
  emptyBodyReadOnly: (site: string) =>
    t("web.locations-copy.locationsCopy.emptyBodyReadOnly", { site }),

  addLocation: t("web.locations-copy.locationsCopy.addLocation"),
  addInside: (name: string) =>
    t("web.locations-copy.locationsCopy.addInside", { name }),
  rename: t("web.locations-copy.locationsCopy.rename"),
  move: t("web.locations-copy.locationsCopy.move"),

  newLocationName: t("web.locations-copy.locationsCopy.newLocationName"),
  addHelp: (name: string) =>
    t("web.locations-copy.locationsCopy.addHelp", { name }),
  keysHelpAdd: t("web.locations-copy.locationsCopy.keysHelpAdd"),
  adding: t("web.locations-copy.locationsCopy.adding"),
  locationName: (code: string) =>
    t("web.locations-copy.locationsCopy.locationName", { code }),
  renameHelp: (code: string) =>
    t("web.locations-copy.locationsCopy.renameHelp", { code }),
  keysHelpRename: t("web.locations-copy.locationsCopy.keysHelpRename"),
  saveName: t("web.locations-copy.locationsCopy.saveName"),
  saving: t("web.locations-copy.locationsCopy.saving"),
  cancel: t("web.locations-copy.locationsCopy.cancel"),

  moveTitle: (name: string) =>
    t("web.locations-copy.locationsCopy.moveTitle", { name }),
  moveIntro: (name: string, below: number) =>
    below === 0
      ? t("web.locations-copy.locationsCopy.moveIntro", { name })
      : t("web.locations-copy.locationsCopy.moveIntro.2", {
          name,
          locations: locations(below),
        }),
  findMoveTarget: t("web.locations-copy.locationsCopy.findMoveTarget"),
  moveTargets: t("web.locations-copy.locationsCopy.moveTargets"),
  nowHere: t("web.locations-copy.locationsCopy.nowHere"),
  cannotMoveIntoItself: t(
    "web.locations-copy.locationsCopy.cannotMoveIntoItself",
  ),
  insideItself: (name: string) =>
    t("web.locations-copy.locationsCopy.insideItself", { name }),
  afterMove: t("web.locations-copy.locationsCopy.afterMove"),
  historyStays: (name: string) =>
    t("web.locations-copy.locationsCopy.historyStays", { name }),
  moveHere: t("web.locations-copy.locationsCopy.moveHere"),
  moveTo: (name: string) =>
    t("web.locations-copy.locationsCopy.moveTo", { name }),
  moving: t("web.locations-copy.locationsCopy.moving"),
  noMoveMatches: (query: string) =>
    t("web.locations-copy.locationsCopy.noMoveMatches", { query }),

  details: t("web.locations-copy.locationsCopy.details"),
  detailsLabel: t("web.locations-copy.locationsCopy.detailsLabel"),
  rows: {
    code: t("web.locations-copy.locationsCopy.rows.code"),
    inside: t("web.locations-copy.locationsCopy.rows.inside"),
    directlyInside: t("web.locations-copy.locationsCopy.rows.directlyInside"),
    inAll: t("web.locations-copy.locationsCopy.rows.inAll"),
  },
  fullPathHeading: t("web.locations-copy.locationsCopy.fullPathHeading"),

  loading: t("web.locations-copy.locationsCopy.loading"),
  loadFailedTitleV2: t("web.locations-copy.locationsCopy.loadFailedTitleV2"),
  loadNoConnection: t("web.locations-copy.locationsCopy.loadNoConnection", {
    checkNetwork,
  }),
  serverErrorTitle: authCopy.serverErrorTitle,
  serverErrorBody: authCopy.serverErrorBody,

  offlineTitle: authCopy.noConnection,
  offlineBody: t("web.locations-copy.locationsCopy.offlineBody", {
    checkNetwork,
  }),
  noConnection: t("web.locations-copy.locationsCopy.noConnection"),
  addOffline: t("web.locations-copy.locationsCopy.addOffline", {
    checkNetwork,
  }),
  renameOffline: t("web.locations-copy.locationsCopy.renameOffline", {
    checkNetwork,
  }),
  moveOffline: t("web.locations-copy.locationsCopy.moveOffline", {
    checkNetwork,
  }),

  refusedTitle: sitesCopy.refusedTitle,
  refusedBody: (site: string) =>
    sitesCopy.refusedBody(
      site,
      t("web.locations-copy.locationsCopy.refusedBody"),
    ),
  cycle: (name: string) =>
    t("web.locations-copy.locationsCopy.cycle", { name, name2: name }),
  parentGone: t("web.locations-copy.locationsCopy.parentGone"),
  locationGone: t("web.locations-copy.locationsCopy.locationGone"),
  ok: sitesCopy.ok,
} as const;

export function nameMessage(problem: LocationNameProblem): string {
  return LOCATION_NAME_MESSAGES[problem];
}
