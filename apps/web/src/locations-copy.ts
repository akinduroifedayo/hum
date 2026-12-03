import { LOCATION_NAME_MESSAGES, type LocationNameProblem } from "@hum/session";
import { authCopy } from "./auth-copy.ts";
import { sitesCopy } from "./sites-copy.ts";

const number = (n: number) => n.toLocaleString("en-US");

const locations = (n: number) =>
  `${number(n)} ${n === 1 ? "location" : "locations"}`;

const checkNetwork = "Check Wi-Fi or the network, then try again.";

export const locationsCopy = {
  tree: "Tree",
  openTree: "Open the location tree",
  closeTree: "Close the location tree",
  treeLabel: (site: string) => `Locations at ${site}`,
  findLabel: "Find a location",
  findPlaceholder: "Find location or code",
  searching: (site: string) => `Searching all of ${site}`,
  noResults: (query: string) => `No results for “${query}”`,
  noResultsHint: "Search finds location names and codes, like LOC-0213.",
  resetSearch: "Reset search",
  moreMatches: (shown: number, all: number) =>
    `Showing ${shown} of ${all} matches. Keep typing to narrow it.`,
  locationCount: locations,
  number,
  expand: (name: string) => `Open ${name}`,
  collapse: (name: string) => `Close ${name}`,

  breadcrumb: "Breadcrumb",
  fullPath: (names: readonly string[]) => names.join(" › "),
  location: "Location",
  site: "Site",
  inside: (direct: number, all: number) =>
    direct === all
      ? `${locations(direct)} directly inside`
      : `${locations(direct)} directly inside · ${number(all)} in all`,
  columns: { code: "Code", name: "Name", inside: "Inside" },
  rowActions: (name: string) => `Actions for ${name}`,
  nothingInside: (name: string) => `No locations inside ${name} yet.`,

  emptyTitle: "No locations yet",
  emptyBody:
    "Add the places in this site first, like areas and lines. Locations nest to any depth.",
  emptyBodyReadOnly: (site: string) =>
    `No locations have been added to ${site} yet.`,

  addLocation: "Add location",
  addInside: (name: string) => `Add location inside ${name}`,
  rename: "Rename",
  renameKey: "F2",
  move: "Move to another location…",

  newLocationName: "New location name",
  addHelp: (name: string) =>
    `New location inside ${name}. Hum assigns a code when you add the location.`,
  keysHelpAdd: "Enter to add, Esc to cancel.",
  adding: "Adding…",
  locationName: (code: string) => `Name of ${code}`,
  renameHelp: (code: string) => `Code ${code} stays the same.`,
  keysHelpRename: "Enter to save, Esc to cancel.",
  saveName: "Save name",
  saving: "Saving…",
  cancel: "Cancel",

  moveTitle: (name: string) => `Move ${name}`,
  moveIntro: (name: string, below: number) =>
    below === 0
      ? `Choose where ${name} goes.`
      : `Choose where ${name} goes. Its ${locations(below)} move with it.`,
  findMoveTarget: "Find a location",
  moveTargets: "Places to move to",
  nowHere: "Now here",
  cannotMoveIntoItself: "Can’t move into itself",
  insideItself: (name: string) => `Inside ${name}`,
  afterMove: "After the move",
  historyStays: (name: string) => `History stays with ${name}.`,
  moveHere: "Move here",
  moveTo: (name: string) => `Move to ${name}`,
  moving: "Moving…",
  noMoveMatches: (query: string) => `No locations match “${query}”`,

  details: "Details",
  detailsLabel: "Location details",
  rows: {
    code: "Code",
    inside: "Inside",
    directlyInside: "Locations directly inside",
    inAll: "Locations in all",
  },
  fullPathHeading: "Full path",

  loading: "Loading locations",
  loadFailedTitle: "Locations didn’t load",
  loadNoConnection: `Locations need a connection to load. ${checkNetwork}`,
  serverErrorTitle: authCopy.serverErrorTitle,
  serverErrorBody: authCopy.serverErrorBody,
  tryAgain: "Try again",

  offlineTitle: authCopy.noConnection,
  offlineBody: `Adding, renaming and moving need a connection. Nothing is saved on this computer. ${checkNetwork}`,
  noConnection: "No connection.",
  addOffline: `Adding a location needs a connection. What you typed stays here. ${checkNetwork}`,
  renameOffline: `Renaming needs a connection. What you typed stays here. ${checkNetwork}`,
  moveOffline: `Moving needs a connection. ${checkNetwork}`,

  refusedTitle: sitesCopy.refusedTitle,
  refusedBody: (site: string) =>
    sitesCopy.refusedBody(site, "add, rename or move locations"),
  cycle: (name: string) =>
    `${name} can’t move there: that place is inside ${name} now. Nothing was changed.`,
  parentGone:
    "That place was changed by someone else. Nothing was changed. The tree now shows the latest.",
  locationGone:
    "That location was changed by someone else. Nothing was changed. The tree now shows the latest.",
  ok: sitesCopy.ok,
} as const;

export function nameMessage(problem: LocationNameProblem): string {
  return LOCATION_NAME_MESSAGES[problem];
}
