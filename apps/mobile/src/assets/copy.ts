import type { NameplateField } from "@hum/session";
import { assetChildrenDescription } from "@hum/session";
import type { Refusal } from "../locations/store.ts";
import type { AssetCommandProblem, AssetEditResult } from "./store.ts";

export const assetCopy = {
  photoFailed: "Main photo didn’t load",
  photoRetry: "Try again",
  mainPhoto: "Main photo",
  chooseMainPhoto: "Choose main photo",
  changeMainPhoto: "Change main photo",
  useMainPhoto: "Use as main photo",
  clearMainPhoto: "Clear main photo",
  uploadMainPhoto: "Upload a photo",
  mainPhotoChosen: "Main photo saved",
  mainPhotoCleared: "Main photo cleared",
  loadingPhotos: "Loading photos…",
  noMainPhotoSources: "No verified photos for this asset yet.",
  photoReadOnly: "You can view this asset’s photo.",
  photoConnection: "Connect to change the main photo.",
  photoChoicesFailed: "Photos didn’t load.",
  photoChoiceFailed: "Main photo didn’t save. Try again.",
  name: "Name",
  code: "Code",
  none: "None",
  noType: "No type",
  type: "Asset type",
  typeFields: (name: string) => `${name} fields`,
  nameplate: "Nameplate",
  basics: "Basics",
  section: "Assets",
  state: "Asset state",
  location: "Location",
  parent: "Parent asset",
  optionalParent: "Parent asset (optional)",
  pickLocation: "Choose location",
  pickParent: "Choose parent asset",
  findLocation: "Find a location",
  findParent: "Find a parent asset",
  noMatchingPlaces: "No matches.",
  placeUnavailable: "Location unavailable",
  place: "Place in the trees",
  children: "Child assets",
  childCount: (n: number) => `${n} child ${n === 1 ? "asset" : "assets"}`,
  assetCount: (n: number) => `${n} ${n === 1 ? "asset" : "assets"}`,
  noChildren: "No child assets yet.",
  atLocation: (name: string) => `Assets directly on ${name}`,
  empty: (name: string) => `Nothing inside ${name} yet.`,
  edit: "Edit asset",
  actions: "Asset actions",
  newAsset: "New asset",
  newIn: (name: string) => `New asset in ${name}`,
  newChild: "Add child asset",
  add: "Add",
  addIn: (name: string) => `Add to ${name}`,
  save: "Save",
  blank: "Give the asset a name so people can find it.",
  long: "Use 200 characters or fewer.",
  date: "Enter a real date in YYYY-MM-DD format.",
  dateHint: "YYYY-MM-DD",
  removedFields: "Removed fields",
  removed: "Removed · Read-only",
  removedChoice: "Removed choice · Read-only",
  retired: "This retired asset is read-only.",
  typeUnavailable:
    "Asset types haven’t been downloaded. Connect to use type fields.",
  unknownType: "Type unavailable on this phone",
  offline: "Works with no signal. It uploads when you’re back online.",
  codeHelp:
    "Only Hum’s server gives codes, so two phones never pick the same one.",
  mapEmpty: "—",
};

export const nameplateLabels: Record<NameplateField, string> = {
  make: "Make",
  model: "Model",
  serial_number: "Serial number",
  installed_on: "Installed",
};

export const assetEditProblem: Record<
  Extract<AssetEditResult, { ok: false }>["problem"],
  string
> = {
  asset_retired: assetCopy.retired,
  asset_place_missing: "The place for this asset is no longer on this phone.",
  not_allowed: "Your role doesn’t allow changing assets.",
};

export function assetRefusal(refusal: Refusal | null): string {
  if (!refusal)
    return "Changed on another device at the same time. It waits for review.";
  if (refusal.reason === "not_allowed") return assetEditProblem.not_allowed;
  if (refusal.reason === "not_a_member")
    return "You no longer belong to this site.";
  switch (refusal.detail) {
    case "asset_retired":
    case "asset_parent_retired":
      return "This asset or its parent was retired before the change uploaded.";
    case "asset_location_missing":
    case "asset_parent_missing":
      return "The location or parent asset isn’t at this site any more.";
    case "asset_type_archived":
      return "The selected asset type was archived before this change uploaded.";
    case "asset_value_field_removed":
      return "One of the asset type fields was removed before this change uploaded.";
    case "asset_moved":
      return "Not moved: someone moved it first. It shows where it is now.";
    case "asset_state_changed":
      return "State not changed: someone changed it first.";
    case "asset_children_changed":
      return "Not retired: its child assets changed before this uploaded.";
    case "asset_not_retired":
      return "Not restored: it was restored first.";
    case "asset_criticality_changed":
      return "Not scored: someone scored it first. It shows their answers.";
    case "asset_move_cycle":
      return "Not moved: an asset can’t go inside one of its own child assets.";
    default:
      return "Hum couldn’t save this asset change as it was entered.";
  }
}

/** Asset states, moves, retiring and restoring on phones (#71, DESIGN.md #53). */
export const lifecycleCopy = {
  actions: "Asset actions",
  edit: "Edit asset",
  changeState: "Change state",
  move: "Move to another place",
  retire: "Retire asset",
  stateTitle: "Asset state",
  save: "Save",
  stateHelp: {
    in_service: "Working and in use.",
    out_of_service:
      "Broken down or taken out of use for now. Its PMs pause until it’s back in service.",
    in_storage: "Kept for later and not in use. Its PMs pause too.",
  },
  now: "Now",
  retireRow: "Retire…",
  retireRowHelp:
    "Left use for good. You give a reason and choose what happens to any child assets.",
  retireOnlyManagers: "Only a Manager or Admin can retire an asset.",
  stateNote:
    "Asset state is separate from condition. Condition comes from readings.",
  reason: "Reason",
  reasonOptional: "Reason (optional)",
  reasonHelp:
    "For In service, Out of service and In storage. Retiring always asks for a reason.",
  stateSaved: "State saved on this phone",
  moveTitle: (name: string) => `Move ${name}`,
  moveHere: "Move here",
  findPlace: "Find a location or asset",
  hereNow: "Here now",
  openPlace: (name: string) => `Open ${name}`,
  moveChildCount: (count: number) =>
    count === 0 ? "No child assets" : assetCopy.childCount(count),
  newPath: (path: string) => `New path: ${path}`,
  noPlaces: "No locations or assets match.",
  movePath: (from: string, to: string) => `From ${from} to ${to}`,
  moveHistory: (name: string, from: string, to: string) =>
    `History stays with ${name}. ${from} and ${to} both show the move.`,
  moveChildren: (direct: number, total: number) =>
    `Its ${assetChildrenDescription(direct, total)} ${total === 1 ? "moves" : "move"} with it.`,
  moved: (name: string, place: string) => `${name} moved to ${place}.`,
  retireTitle: "Retire asset",
  retireConfirm: "Retire",
  retireIntro: (name: string) =>
    `${name} leaves use for good. Its record becomes read-only and stays in Hum with its history and audit trail. Nothing is deleted.`,
  itsChildren: (n: number) => `Its ${n} child ${n === 1 ? "asset" : "assets"}`,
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
  retired: (name: string) => `${name} retired.`,
  restoreRow: "Restore to In storage",
  restoreRowFoot:
    "You give a reason. It comes back In storage, and the restore shows in Activity.",
  restoreTitle: "Restore",
  restoreConfirm: "Restore asset",
  restoreIntro: (name: string) =>
    `${name} comes back as In storage, so nothing restarts by itself. Any PMs that ended stay ended and must be set up again.`,
  restoreTo: "Restore to",
  restoreToHelp: "A restored asset always comes back In storage.",
  restoreNote: "Goes in Activity and the audit trail.",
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
  movedFrom: (from: string, when: string) => `Moved from ${from} · ${when}`,
  movedOut: "Moved out",
  movedOutRow: (to: string, when: string, who: string, until: string) =>
    `→ ${to} · ${when} · ${who} · Shows until ${until}`,
  movedOutNote:
    "Moved-out assets show here for 7 days. Their history went with them, and the move stays in Activity.",
  details: "Details",
  activity: "Activity",
  today: "Today",
} as const;

export const criticalityCopy = {
  criticality: "Criticality",
  scoreCriticality: "Score criticality",
  sheetTitle: "Criticality",
  save: "Save",
  levelTitle: (level: string) => `Criticality ${level}`,
  setsLevel: (question: string, answer: number) =>
    `${question} ${answer} sets the level`,
  unscoredTitle: "Criticality not scored",
  unscoredBody: (name: string) =>
    `Nothing is blocked. Until someone answers the four questions, Hum treats ${name} as C when it sets priority.`,
  answerAll: "Answer all four questions to set a level.",
  fromParent: (name: string, parent: string) =>
    `${name} is a child asset of ${parent}, so its answers start from ${parent}’s answers. Change any that differ.`,
  fromType: (name: string, type: string) =>
    `${name} has no parent asset, so its answers start from the ${type} type’s defaults.`,
  tagType: (type: string) => `${type} default`,
  tagParent: (parent: string) => `From ${parent}`,
  tagChanged: (name: string) => `Changed by ${name}`,
  foot: "Changes go in the audit trail.",
  saved: "Criticality saved on this phone",
  scoredFirst:
    "Someone scored it first. Close and reopen to see the latest answers.",
  previewFromType: (type: string) =>
    `Starts from the ${type} type’s default answers. Score it after adding to change any.`,
  previewFromParent: (parent: string) =>
    `Starts from ${parent}’s answers, because it’s a child asset. Score it after adding to change any.`,
  previewNone:
    "Starts Not scored: no parent asset and no type defaults. Hum treats it as C until someone scores it.",
} as const;

/** Why the phone didn't queue a command: shown before anything is saved. */
export const commandProblemText: Record<AssetCommandProblem, string> = {
  asset_place_missing: "That place is no longer on this phone. Choose another.",
  asset_retired: "This retired asset is read-only.",
  asset_not_retired: "It isn’t retired.",
  asset_parent_retired:
    "Its parent asset is retired. Restore the parent asset first.",
  asset_move_cycle:
    "An asset can’t go inside itself or one of its child assets.",
  reason_blank: "Give a reason so people know why.",
  reason_too_long: "Use 500 characters or fewer.",
  not_allowed: "Your role doesn’t allow this.",
};
