import type { NameplateField } from "@hum/session";
import { assetChildrenDescription } from "@hum/session";

export const assetsCopy = {
  tree: "Tree",
  list: "List",
  view: "Assets view",
  find: "Find location, asset or code",
  searchHint:
    "Search finds location and asset names and codes, like LOC-0213 or AST-0304.",
  treeLabel: (site: string) => `Locations and assets at ${site}`,
  count: (n: number) =>
    `${n.toLocaleString("en-US")} ${n === 1 ? "asset" : "assets"}`,
  childCount: (n: number) =>
    `${n.toLocaleString("en-US")} child ${n === 1 ? "asset" : "assets"}`,
  inside: (direct: number, all: number) =>
    direct === all
      ? `${direct.toLocaleString("en-US")} ${direct === 1 ? "asset" : "assets"}`
      : `${direct.toLocaleString("en-US")} ${direct === 1 ? "asset" : "assets"} directly inside · ${all.toLocaleString("en-US")} in all`,
  inAll: "Assets in all",
  childAssets: "Child assets",
  noAssets: "No assets yet",
  noChildAssets: "No child assets yet.",
  newAsset: "New asset",
  addAsset: "Add asset",
  newAssetIn: (name: string) => `New asset in ${name}`,
  addChild: "Add child asset",
  addChildTo: (name: string) => `Add child asset to ${name}`,
  edit: "Edit",
  editName: (name: string) => `Edit ${name}`,
  created: (name: string) => `${name} added.`,
  updated: (name: string) => `${name} saved.`,
  emptyTitle: "No locations or assets yet",
  emptyBody: "Add a location to start organising the assets in this site.",
  noneInside: (name: string) => `Nothing inside ${name} yet.`,
  formLocationFirst: "Add a location to this site before adding an asset.",
  place: "Location",
  parent: "Parent asset",
  optionalParent: "Parent asset (optional)",
  parentHelp: "Choose one to add this as a child asset.",
  findParent: "Find a parent asset by name or code",
  noParentMatches: "No parent assets match.",
  locationPath: "Location path",
  assetPath: "Asset path",
  noParent: "None",
  noType: "No type",
  type: "Asset type",
  state: "Asset state",
  typeColumn: "Type",
  rowActions: "Row actions",
  detailsLabel: "Asset details",
  stateColumn: "State",
  added: "Added",
  basics: "Basics",
  name: "Name",
  code: "Code",
  nameplate: "Nameplate",
  typeFields: (type: string) => `${type} fields`,
  fromType: (type: string) => `From the ${type} asset type`,
  typeHelp: "The type brings the fields below.",
  placeHelp: "The asset stays in this location when you save.",
  codeGiven: "Assigned when you add the asset",
  required: "required",
  removed: "Removed",
  removedFields: "Removed fields",
  removedChoice: "Removed choice",
  notSet: "Not set",
  yes: "Yes",
  no: "No",
  chooseLocation: "Choose a location.",
  enterName: "Give the asset a name so people can find it.",
  tooLong: "Use 200 characters or fewer.",
  badDate: "Enter a real date.",
  typeUnavailable: "This asset type didn’t load. Try again.",
  chooseAnotherType: "That asset type changed. Choose an available asset type.",
  save: "Save changes",
  saving: "Saving…",
  adding: "Adding…",
  cancel: "Cancel",
  retry: "Try again",
  photoFailed: "Main photo didn’t load",
  offline: "No connection",
  offlineBody:
    "Adding and editing assets need a connection. Nothing is saved on this computer.",
  offlineDraft:
    "Adding and editing assets need a connection. What you typed stays here. Check Wi-Fi or the network, then try again.",
  writeFailed: "The asset couldn’t be saved. Try again.",
  writeRefused: "Your role at this site can’t add or edit assets.",
  assetGone: "This asset is no longer available. Choose another record.",
  parentGone: "This parent asset is no longer available for new child assets.",
  placeGone: "This location is no longer available. Choose another location.",
  retired: "This asset is retired and read-only.",
  loadList: "Loading assets",
  loadDetail: "Loading asset details",
  listFailed: "Assets didn’t load",
  detailFailed: "Asset details didn’t load",
  problems: "Check these fields before saving",
  prev: "Previous",
  next: "Next",
  page: (first: number, last: number, total: number) =>
    `${first}–${last} of ${total.toLocaleString("en-US")}`,
} as const;

/** Asset states, moves, retiring and restoring (#71, DESIGN.md #53). */
export const lifecycleCopy = {
  more: "More actions",
  changeState: "Change state",
  move: "Move",
  retire: "Retire",
  restore: "Restore",
  change: "Change",
  now: "Now",
  queued: "Queued",
  stateHelp: {
    in_service: "Working and in use.",
    out_of_service:
      "Broken down or taken out of use for now. Its PMs pause until it’s back in service.",
    in_storage: "Kept for later and not in use. Its PMs pause too.",
  },
  reason: "Reason",
  reasonOptional: "Reason (optional)",
  reasonHelp:
    "For In service, Out of service and In storage. Retiring always asks for a reason.",
  retireRow: "Retire…",
  retireRowHelp:
    "Left use for good. Opens the retire confirm: you give a reason and choose what happens to any child assets.",
  retireOnlyManagers: "Only a Manager or Admin can retire an asset.",
  stateNote:
    "Asset state is separate from condition. Condition comes from readings.",
  saveState: "Save state",
  stateSaved: (name: string, state: string) => `${name} is now ${state}.`,
  moveTitle: (name: string) => `Move ${name}`,
  findPlace: "Find a location or asset",
  hereNow: "Here now",
  noPlaces: "No locations or assets match.",
  from: "From",
  to: "To",
  moveHistory: (name: string, from: string, to: string) =>
    `History stays with ${name}. ${from} and ${to} both show the move.`,
  moveChildren: (direct: number, total: number) =>
    `Its ${assetChildrenDescription(direct, total)} ${total === 1 ? "moves" : "move"} with it.`,
  moveHere: "Move here",
  moved: (name: string, place: string) => `${name} moved to ${place}.`,
  retireTitle: (name: string) => `Retire ${name}?`,
  retireIntro: (name: string) =>
    `${name} leaves use for good. Its record becomes read-only and stays in Hum with its history and audit trail. Nothing is deleted.`,
  itsChildren: (n: number) => `Its ${n} child ${n === 1 ? "asset" : "assets"}`,
  childrenChoice: "What happens to them",
  moveUp: (place: string) => `Move them up to ${place}`,
  moveUpHelp: (place: string) =>
    `They stay in use, directly in ${place}. Each keeps its history.`,
  defaultTag: "Default",
  retireToo: "Retire these too",
  retireTooHelp: (name: string, direct: number, total: number) =>
    total > direct
      ? `All ${total + 1} become read-only. That includes ${name}, its ${assetChildrenDescription(direct, total)}.`
      : `All ${total + 1} become read-only, with the same reason.`,
  lateEntries:
    "Readings or work saved offline that arrive after this go to the review queue, not onto the asset.",
  keepInUse: "Keep in use",
  retireAsset: "Retire asset",
  retired: (name: string) => `${name} retired.`,
  restoreTitle: (name: string) => `Restore ${name}?`,
  restoreIntro: (name: string) =>
    `${name} comes back as In storage, so nothing restarts by itself. Any PMs that ended stay ended and must be set up again.`,
  restoreTo: "Restore to",
  restoreToHelp: "A restored asset always comes back In storage.",
  restoreNote: "Goes in Activity and the audit trail.",
  restoreAsset: "Restore asset",
  restored: (name: string) => `${name} restored to In storage.`,
  restoreParentFirst: (parent: string) =>
    `Restore ${parent} first. A child asset comes back only under a parent asset that is in use.`,
  openParent: (parent: string) => `Open ${parent}`,
  retiredOn: (day: string, who: string) => `Retired on ${day} by ${who}`,
  retiredBefore: "This asset is retired and read-only.",
  arrived: (
    from: string,
    when: { today: boolean; day: string; time: string },
    who: string,
  ) =>
    `Moved here from ${from} ${when.today ? "today" : `on ${when.day}`} at ${when.time} by ${who}. Its history came with it.`,
  seeActivity: "See in Activity",
  movedFrom: (from: string, when: string) => `Moved from ${from} · ${when}`,
  movedOut: "Moved out",
  lastMove: "Last move",
  movedOutNote:
    "Moved-out assets show here for 7 days. Their history went with them, and the move stays in Activity.",
  showsUntil: (day: string) => `Shows until ${day}`,
  details: "Details",
  activity: "Activity",
  activityCount: (n: number) => `Activity · ${n.toLocaleString("en-US")}`,
  railTabs: "Details or activity",
  noActivity: "No state changes or moves yet.",
  activityFailed: "Activity didn’t load.",
  activityLoading: "Loading activity",
  today: "Today",
  retry: "Try again",
  cancel: "Cancel",
  saving: "Saving…",
  noConnection:
    "No connection. Nothing changed. Try again when you’re back online.",
  refused:
    "Your role no longer allows this. The page now shows what you may do.",
  stateChanged:
    "Someone changed its state first. The page now shows its state.",
  movedFirst: "Someone moved it first. The page now shows where it is.",
  childrenChanged:
    "Its child assets changed while this was open. Check the list and try again.",
  retiredFirst: "It was retired first, so it’s read-only now.",
  restoredFirst: "It was restored first.",
  parentRetired:
    "Its parent asset is retired. Restore the parent asset first, then this one.",
  intoRetired: "That parent asset is retired. Choose another place.",
  cycle: "An asset can’t go inside itself or one of its child assets.",
  placeGone: "That place is no longer available. Choose another.",
  reasonBlank: "Give a reason so people know why.",
  reasonLong: "Use 500 characters or fewer.",
  failed: "The change couldn’t be saved. Try again.",
} as const;

export const criticalityCopy = {
  criticality: "Criticality",
  column: "Criticality",
  crit: (level: string) => `Crit ${level}`,
  critLabel: (level: string) => `Criticality ${level}`,
  notScored: "Not scored",
  setsLevel: (question: string, answer: number) =>
    `${question} ${answer} sets the level`,
  score: "Score",
  scoreCriticality: "Score criticality",
  scoreTitle: (name: string) => `Score criticality · ${name}`,
  unscoredTitle: "Criticality not scored",
  unscoredBody: (name: string) =>
    `Nothing is blocked. Until someone answers the four questions, Hum treats ${name} as C when it sets priority.`,
  levelTitle: (level: string) => `Criticality ${level}`,
  intro:
    "Answer four questions, each from 1 to 5. The highest single answer sets the level.",
  fromParent: (name: string, parent: string) =>
    `${name} is a child asset of ${parent}, so its answers start from ${parent}’s answers. Change any that differ.`,
  fromType: (name: string, type: string) =>
    `${name} has no parent asset, so its answers start from the ${type} type’s defaults.`,
  tagType: (type: string) => `${type} default`,
  tagParent: (parent: string) => `From ${parent}`,
  tagChanged: (name: string) => `Changed by ${name}`,
  fromTypeDefaults: (type: string) => `${type} type defaults`,
  changedCount: (count: number, name: string, day?: string) =>
    `${count} ${count === 1 ? "answer" : "answers"} changed by ${name}${day ? `, ${day}` : ""}`,
  changedQuestions: (name: string, questions: string, day?: string) =>
    `${name} changed ${questions}${day ? ` on ${day}` : ""}.`,
  foot: "Changes go in the audit trail.",
  save: "Save criticality",
  saved: (name: string, level: string) => `${name} is now Crit ${level}.`,
  scoredFirst:
    "Someone scored it first. Close and reopen to see the latest answers.",
  previewFromType: (type: string) =>
    `Starts from the ${type} type’s default answers. Score it after adding to change any.`,
  previewFromParent: (parent: string) =>
    `Starts from ${parent}’s answers, because it’s a child asset. Score it after adding to change any.`,
  previewNone:
    "Starts Not scored: no parent asset and no type defaults. Hum treats it as C until someone scores it.",
} as const;

export const mainPhotoCopy = {
  choose: "Choose main photo",
  change: "Change main photo",
  title: "Main photo",
  loading: "Loading photos…",
  loadFailed: "The photos didn’t load.",
  retry: "Try again",
  readOnly: "You can see this asset’s picture, but not change it.",
  none: "No photos yet. Upload one, or add a photo to a work order on this asset.",
  current: "Now",
  version: (n: number) => `Version ${n}`,
  verified: (iso: string, timeZone: string) =>
    new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone,
    }).format(new Date(iso)),
  upload: "Upload a photo",
  uploading: (percent: number) => `Uploading… ${percent}%`,
  uploadHelp: "Kept with this asset’s documents. JPEG, PNG, WebP or GIF.",
  note: "Everyone sees it wherever this asset shows. The change goes in Activity.",
  use: "Use this photo",
  saving: "Saving…",
  clear: "Clear main photo",
  cancel: "Cancel",
  chosen: (name: string) => `Main photo set for ${name}.`,
  cleared: (name: string, hasType: boolean) =>
    `Main photo cleared for ${name}.${hasType ? " It shows its type’s icon." : ""}`,
  unavailable: "That photo isn’t available any more. Choose another.",
  noConnection: "No connection. Try again when you’re back online.",
  saveFailed: "The main photo couldn’t be saved. Try again.",
  uploadFailed: "The photo couldn’t be uploaded. Try again.",
  tooLarge: "That photo is larger than this site allows.",
} as const;

export const nameplateLabels: Record<NameplateField, string> = {
  make: "Make",
  model: "Model",
  serial_number: "Serial number",
  installed_on: "Installed",
};
