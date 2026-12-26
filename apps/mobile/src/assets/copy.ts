import { t } from "@hum/i18n/mobile";
import type { NameplateField } from "@hum/session";
import { assetChildrenDescription } from "@hum/session";
import type { Refusal } from "../locations/store.ts";
import type { AssetCommandProblem, AssetEditResult } from "./store.ts";

export const assetCopy = {
  photoFailed: t("mobile.assets.copy.assetCopy.photoFailed"),
  photoRetry: t("mobile.assets.copy.assetCopy.photoRetry"),
  mainPhoto: t("mobile.assets.copy.assetCopy.mainPhoto"),
  chooseMainPhoto: t("mobile.assets.copy.assetCopy.chooseMainPhoto"),
  changeMainPhoto: t("mobile.assets.copy.assetCopy.changeMainPhoto"),
  useMainPhoto: t("mobile.assets.copy.assetCopy.useMainPhoto"),
  clearMainPhoto: t("mobile.assets.copy.assetCopy.clearMainPhoto"),
  uploadMainPhoto: t("mobile.assets.copy.assetCopy.uploadMainPhoto"),
  mainPhotoChosen: t("mobile.assets.copy.assetCopy.mainPhotoChosen"),
  mainPhotoCleared: t("mobile.assets.copy.assetCopy.mainPhotoCleared"),
  loadingPhotos: t("mobile.assets.copy.assetCopy.loadingPhotos"),
  noMainPhotoSources: t("mobile.assets.copy.assetCopy.noMainPhotoSources"),
  photoReadOnly: t("mobile.assets.copy.assetCopy.photoReadOnly"),
  photoConnection: t("mobile.assets.copy.assetCopy.photoConnection"),
  photoChoicesFailed: t("mobile.assets.copy.assetCopy.photoChoicesFailed"),
  photoChoiceFailed: t("mobile.assets.copy.assetCopy.photoChoiceFailed"),
  name: t("mobile.assets.copy.assetCopy.name"),
  code: t("mobile.assets.copy.assetCopy.code"),
  none: t("mobile.assets.copy.assetCopy.none"),
  noType: t("mobile.assets.copy.assetCopy.noType"),
  type: t("mobile.assets.copy.assetCopy.type"),
  typeFields: (name: string) =>
    t("mobile.assets.copy.assetCopy.typeFields", { name }),
  nameplate: t("mobile.assets.copy.assetCopy.nameplate"),
  basics: t("mobile.assets.copy.assetCopy.basics"),
  section: t("mobile.assets.copy.assetCopy.section"),
  state: t("mobile.assets.copy.assetCopy.state"),
  location: t("mobile.assets.copy.assetCopy.location"),
  parent: t("mobile.assets.copy.assetCopy.parent"),
  optionalParent: t("mobile.assets.copy.assetCopy.optionalParent"),
  pickLocation: t("mobile.assets.copy.assetCopy.pickLocation"),
  pickParent: t("mobile.assets.copy.assetCopy.pickParent"),
  findLocation: t("mobile.assets.copy.assetCopy.findLocation"),
  findParent: t("mobile.assets.copy.assetCopy.findParent"),
  noMatchingPlaces: t("mobile.assets.copy.assetCopy.noMatchingPlaces"),
  placeUnavailable: t("mobile.assets.copy.assetCopy.placeUnavailable"),
  place: t("mobile.assets.copy.assetCopy.place"),
  children: t("mobile.assets.copy.assetCopy.children"),
  childCount: (n: number) =>
    t("mobile.assets.copy.assetCopy.childCount.3", {
      n,
      value:
        n === 1
          ? t("mobile.assets.copy.assetCopy.childCount")
          : t("mobile.assets.copy.assetCopy.childCount.2"),
    }),
  assetCount: (n: number) =>
    `${n} ${n === 1 ? t("mobile.assets.copy.assetCopy.assetCount") : t("mobile.assets.copy.assetCopy.assetCount.2")}`,
  noChildren: t("mobile.assets.copy.assetCopy.noChildren"),
  atLocation: (name: string) =>
    t("mobile.assets.copy.assetCopy.atLocation", { name }),
  empty: (name: string) => t("mobile.assets.copy.assetCopy.empty", { name }),
  edit: t("mobile.assets.copy.assetCopy.edit"),
  actions: t("mobile.assets.copy.assetCopy.actions"),
  newAsset: t("mobile.assets.copy.assetCopy.newAsset"),
  newIn: (name: string) => t("mobile.assets.copy.assetCopy.newIn", { name }),
  newChild: t("mobile.assets.copy.assetCopy.newChild"),
  add: t("mobile.assets.copy.assetCopy.add"),
  addIn: (name: string) => t("mobile.assets.copy.assetCopy.addIn", { name }),
  save: t("mobile.assets.copy.assetCopy.save"),
  blank: t("mobile.assets.copy.assetCopy.blank"),
  long: t("mobile.assets.copy.assetCopy.long"),
  date: t("mobile.assets.copy.assetCopy.date"),
  dateHint: t("mobile.assets.copy.assetCopy.dateHint"),
  removedFields: t("mobile.assets.copy.assetCopy.removedFields"),
  removed: t("mobile.assets.copy.assetCopy.removed"),
  removedChoice: t("mobile.assets.copy.assetCopy.removedChoice"),
  retired: t("mobile.assets.copy.assetCopy.retired"),
  typeUnavailable: t("mobile.assets.copy.assetCopy.typeUnavailable"),
  unknownType: t("mobile.assets.copy.assetCopy.unknownType"),
  offline: t("mobile.assets.copy.assetCopy.offline"),
  codeHelp: t("mobile.assets.copy.assetCopy.codeHelp"),
  mapEmpty: "—",
};

export const nameplateLabels: Record<NameplateField, string> = {
  make: t("mobile.assets.copy.nameplateLabels.make"),
  model: t("mobile.assets.copy.nameplateLabels.model"),
  serial_number: t("mobile.assets.copy.nameplateLabels.serial_number"),
  installed_on: t("mobile.assets.copy.nameplateLabels.installed_on"),
};

export const assetEditProblem: Record<
  Extract<AssetEditResult, { ok: false }>["problem"],
  string
> = {
  asset_retired: assetCopy.retired,
  asset_place_missing: t(
    "mobile.assets.copy.assetEditProblem.asset_place_missing",
  ),
  not_allowed: t("mobile.assets.copy.assetEditProblem.not_allowed"),
};

export function assetRefusal(refusal: Refusal | null): string {
  if (!refusal) return t("mobile.assets.copy.assetRefusal");
  if (refusal.reason === "not_allowed") return assetEditProblem.not_allowed;
  if (refusal.reason === "not_a_member")
    return t("mobile.assets.copy.assetRefusal.2");
  if (refusal.reason === "unknown_record")
    return t("mobile.assets.copy.assetRefusal.gone");
  switch (refusal.detail) {
    case "asset_retired":
    case "asset_parent_retired":
      return t("mobile.assets.copy.assetRefusal.3");
    case "asset_location_missing":
    case "asset_parent_missing":
      return t("mobile.assets.copy.assetRefusal.4");
    case "asset_type_archived":
      return t("mobile.assets.copy.assetRefusal.5");
    case "asset_value_field_removed":
      return t("mobile.assets.copy.assetRefusal.6");
    case "asset_moved":
      return t("mobile.assets.copy.assetRefusal.7");
    case "asset_state_changed":
      return t("mobile.assets.copy.assetRefusal.8");
    case "asset_children_changed":
      return t("mobile.assets.copy.assetRefusal.9");
    case "asset_not_retired":
      return t("mobile.assets.copy.assetRefusal.10");
    case "asset_criticality_changed":
      return t("mobile.assets.copy.assetRefusal.11");
    case "asset_move_cycle":
      return t("mobile.assets.copy.assetRefusal.12");
    default:
      return t("mobile.assets.copy.assetRefusal.13");
  }
}

/** Asset states, moves, retiring and restoring on phones (#71, DESIGN.md #53). */
export const lifecycleCopy = {
  actions: t("mobile.assets.copy.lifecycleCopy.actions"),
  edit: t("mobile.assets.copy.lifecycleCopy.edit"),
  changeState: t("mobile.assets.copy.lifecycleCopy.changeState"),
  move: t("mobile.assets.copy.lifecycleCopy.move"),
  retire: t("mobile.assets.copy.lifecycleCopy.retire"),
  stateTitle: t("mobile.assets.copy.lifecycleCopy.stateTitle"),
  save: t("mobile.assets.copy.lifecycleCopy.save"),
  stateHelp: {
    in_service: t("mobile.assets.copy.lifecycleCopy.stateHelp.in_service"),
    out_of_service: t(
      "mobile.assets.copy.lifecycleCopy.stateHelp.out_of_service",
    ),
    in_storage: t("mobile.assets.copy.lifecycleCopy.stateHelp.in_storage"),
  },
  now: t("mobile.assets.copy.lifecycleCopy.now"),
  retireRow: t("mobile.assets.copy.lifecycleCopy.retireRow"),
  retireRowHelp: t("mobile.assets.copy.lifecycleCopy.retireRowHelp"),
  retireOnlyManagers: t("mobile.assets.copy.lifecycleCopy.retireOnlyManagers"),
  stateNote: t("mobile.assets.copy.lifecycleCopy.stateNote"),
  reason: t("mobile.assets.copy.lifecycleCopy.reason"),
  reasonOptional: t("mobile.assets.copy.lifecycleCopy.reasonOptional"),
  reasonHelp: t("mobile.assets.copy.lifecycleCopy.reasonHelp"),
  stateSaved: t("mobile.assets.copy.lifecycleCopy.stateSaved"),
  moveTitle: (name: string) =>
    t("mobile.assets.copy.lifecycleCopy.moveTitle", { name }),
  moveHere: t("mobile.assets.copy.lifecycleCopy.moveHere"),
  findPlace: t("mobile.assets.copy.lifecycleCopy.findPlace"),
  hereNow: t("mobile.assets.copy.lifecycleCopy.hereNow"),
  openPlace: (name: string) =>
    t("mobile.assets.copy.lifecycleCopy.openPlace", { name }),
  moveChildCount: (count: number) =>
    count === 0
      ? t("mobile.assets.copy.lifecycleCopy.moveChildCount")
      : assetCopy.childCount(count),
  newPath: (path: string) =>
    t("mobile.assets.copy.lifecycleCopy.newPath", { path }),
  noPlaces: t("mobile.assets.copy.lifecycleCopy.noPlaces"),
  movePath: (from: string, to: string) =>
    t("mobile.assets.copy.lifecycleCopy.movePath", { from, to }),
  moveHistory: (name: string, from: string, to: string) =>
    t("mobile.assets.copy.lifecycleCopy.moveHistory", { name, from, to }),
  moveChildren: (direct: number, total: number) =>
    t("mobile.assets.copy.lifecycleCopy.moveChildren.3", {
      assetChildrenDescription: assetChildrenDescription(direct, total),
      value:
        total === 1
          ? t("mobile.assets.copy.lifecycleCopy.moveChildren")
          : t("mobile.assets.copy.lifecycleCopy.moveChildren.2"),
    }),
  moved: (name: string, place: string) =>
    t("mobile.assets.copy.lifecycleCopy.moved", { name, place }),
  retireTitle: t("mobile.assets.copy.lifecycleCopy.retireTitle"),
  retireConfirm: t("mobile.assets.copy.lifecycleCopy.retireConfirm"),
  retireIntro: (name: string) =>
    t("mobile.assets.copy.lifecycleCopy.retireIntro", { name }),
  itsChildren: (n: number) =>
    t("mobile.assets.copy.lifecycleCopy.itsChildren.3", {
      n,
      value:
        n === 1
          ? t("mobile.assets.copy.lifecycleCopy.itsChildren")
          : t("mobile.assets.copy.lifecycleCopy.itsChildren.2"),
    }),
  moveUp: (place: string) =>
    t("mobile.assets.copy.lifecycleCopy.moveUp", { place }),
  moveUpHelp: (place: string) =>
    t("mobile.assets.copy.lifecycleCopy.moveUpHelp", { place }),
  defaultTag: t("mobile.assets.copy.lifecycleCopy.defaultTag"),
  retireToo: t("mobile.assets.copy.lifecycleCopy.retireToo"),
  retireTooHelp: (name: string, direct: number, total: number) =>
    total > direct
      ? t("mobile.assets.copy.lifecycleCopy.retireTooHelp", {
          value: total + 1,
          name,
          assetChildrenDescription: assetChildrenDescription(direct, total),
        })
      : t("mobile.assets.copy.lifecycleCopy.retireTooHelp.2", {
          value: total + 1,
        }),
  lateEntries: t("mobile.assets.copy.lifecycleCopy.lateEntries"),
  retired: (name: string) =>
    t("mobile.assets.copy.lifecycleCopy.retired", { name }),
  restoreRow: t("mobile.assets.copy.lifecycleCopy.restoreRow"),
  restoreRowFoot: t("mobile.assets.copy.lifecycleCopy.restoreRowFoot"),
  restoreTitle: t("mobile.assets.copy.lifecycleCopy.restoreTitle"),
  restoreConfirm: t("mobile.assets.copy.lifecycleCopy.restoreConfirm"),
  restoreIntro: (name: string) =>
    t("mobile.assets.copy.lifecycleCopy.restoreIntro", { name }),
  restoreTo: t("mobile.assets.copy.lifecycleCopy.restoreTo"),
  restoreToHelp: t("mobile.assets.copy.lifecycleCopy.restoreToHelp"),
  restoreNote: t("mobile.assets.copy.lifecycleCopy.restoreNote"),
  restored: (name: string) =>
    t("mobile.assets.copy.lifecycleCopy.restored", { name }),
  restoreParentFirst: (parent: string) =>
    t("mobile.assets.copy.lifecycleCopy.restoreParentFirst", { parent }),
  openParent: (parent: string) =>
    t("mobile.assets.copy.lifecycleCopy.openParent", { parent }),
  retiredOn: (day: string, who: string) =>
    t("mobile.assets.copy.lifecycleCopy.retiredOn", { day, who }),
  retiredBefore: t("mobile.assets.copy.lifecycleCopy.retiredBefore"),
  arrived: (
    from: string,
    when: { today: boolean; day: string; time: string },
    who: string,
  ) =>
    t("mobile.assets.copy.lifecycleCopy.arrived.3", {
      from,
      value: when.today
        ? t("mobile.assets.copy.lifecycleCopy.arrived")
        : t("mobile.assets.copy.lifecycleCopy.arrived.2", { day: when.day }),
      time: when.time,
      who,
    }),
  movedFrom: (from: string, when: string) =>
    t("mobile.assets.copy.lifecycleCopy.movedFrom", { from, when }),
  movedOut: t("mobile.assets.copy.lifecycleCopy.movedOut"),
  movedOutRow: (to: string | null, when: string, who: string, until: string) =>
    to
      ? t("mobile.assets.copy.lifecycleCopy.movedOutRow", {
          to,
          when,
          who,
          until,
        })
      : t("mobile.assets.copy.lifecycleCopy.movedOutRow.2", {
          when,
          who,
          until,
        }),
  movedOutNote: t("mobile.assets.copy.lifecycleCopy.movedOutNote"),
  details: t("mobile.assets.copy.lifecycleCopy.details"),
  activity: t("mobile.assets.copy.lifecycleCopy.activity"),
  today: t("mobile.assets.copy.lifecycleCopy.today"),
} as const;

export const criticalityCopy = {
  criticality: t("mobile.assets.copy.criticalityCopy.criticality"),
  scoreCriticality: t("mobile.assets.copy.criticalityCopy.scoreCriticality"),
  sheetTitle: t("mobile.assets.copy.criticalityCopy.sheetTitle"),
  save: t("mobile.assets.copy.criticalityCopy.save"),
  levelTitle: (level: string) =>
    t("mobile.assets.copy.criticalityCopy.levelTitle", { level }),
  setsLevel: (question: string, answer: number) =>
    t("mobile.assets.copy.criticalityCopy.setsLevel", { question, answer }),
  unscoredTitle: t("mobile.assets.copy.criticalityCopy.unscoredTitle"),
  unscoredBody: (name: string) =>
    t("mobile.assets.copy.criticalityCopy.unscoredBody", { name }),
  answerAll: t("mobile.assets.copy.criticalityCopy.answerAll"),
  fromParent: (name: string, parent: string) =>
    t("mobile.assets.copy.criticalityCopy.fromParent", {
      name,
      parent,
      parent2: parent,
    }),
  fromType: (name: string, type: string) =>
    t("mobile.assets.copy.criticalityCopy.fromType", { name, type }),
  tagType: (type: string) =>
    t("mobile.assets.copy.criticalityCopy.tagType", { type }),
  tagParent: (parent: string) =>
    t("mobile.assets.copy.criticalityCopy.tagParent", { parent }),
  tagChanged: (name: string) =>
    t("mobile.assets.copy.criticalityCopy.tagChanged", { name }),
  foot: t("mobile.assets.copy.criticalityCopy.foot"),
  saved: t("mobile.assets.copy.criticalityCopy.saved"),
  scoredFirst: t("mobile.assets.copy.criticalityCopy.scoredFirst"),
  previewFromType: (type: string) =>
    t("mobile.assets.copy.criticalityCopy.previewFromType", { type }),
  previewFromParent: (parent: string) =>
    t("mobile.assets.copy.criticalityCopy.previewFromParent", { parent }),
  previewNone: t("mobile.assets.copy.criticalityCopy.previewNone"),
} as const;

/** Why the phone didn't queue a command: shown before anything is saved. */
export const commandProblemText: Record<AssetCommandProblem, string> = {
  asset_place_missing: t(
    "mobile.assets.copy.commandProblemText.asset_place_missing",
  ),
  asset_retired: t("mobile.assets.copy.commandProblemText.asset_retired"),
  asset_not_retired: t(
    "mobile.assets.copy.commandProblemText.asset_not_retired",
  ),
  asset_parent_retired: t(
    "mobile.assets.copy.commandProblemText.asset_parent_retired",
  ),
  asset_move_cycle: t("mobile.assets.copy.commandProblemText.asset_move_cycle"),
  reason_blank: t("mobile.assets.copy.commandProblemText.reason_blank"),
  reason_too_long: t("mobile.assets.copy.commandProblemText.reason_too_long"),
  not_allowed: t("mobile.assets.copy.commandProblemText.not_allowed"),
};
