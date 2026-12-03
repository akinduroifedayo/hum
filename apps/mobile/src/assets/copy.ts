import type { NameplateField } from "@hum/session";
import type { Refusal } from "../locations/store.ts";
import type { AssetEditResult } from "./store.ts";

export const assetCopy = {
  name: "Name",
  code: "Code",
  none: "None",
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
    default:
      return "Hum couldn’t save this asset change as it was entered.";
  }
}
