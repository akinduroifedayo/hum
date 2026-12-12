import { t } from "@hum/i18n/web";
import type { NameplateField } from "@hum/session";
import { assetChildrenDescription, sitePhotoTime } from "@hum/session";

export const assetsCopy = {
  tree: t("web.assets-copy.assetsCopy.tree"),
  list: t("web.assets-copy.assetsCopy.list"),
  view: t("web.assets-copy.assetsCopy.view"),
  find: t("web.assets-copy.assetsCopy.find"),
  searchHint: t("web.assets-copy.assetsCopy.searchHint"),
  treeLabel: (site: string) =>
    t("web.assets-copy.assetsCopy.treeLabel", { site }),
  count: (n: number) =>
    `${n.toLocaleString("en-US")} ${n === 1 ? t("web.assets-copy.assetsCopy.count") : t("web.assets-copy.assetsCopy.count.2")}`,
  childCount: (n: number) =>
    t("web.assets-copy.assetsCopy.childCount.3", {
      toLocaleString: n.toLocaleString("en-US"),
      value:
        n === 1
          ? t("web.assets-copy.assetsCopy.childCount")
          : t("web.assets-copy.assetsCopy.childCount.2"),
    }),
  inside: (direct: number, all: number) =>
    direct === all
      ? `${direct.toLocaleString("en-US")} ${direct === 1 ? t("web.assets-copy.assetsCopy.inside") : t("web.assets-copy.assetsCopy.inside.2")}`
      : t("web.assets-copy.assetsCopy.inside.3", {
          toLocaleString: direct.toLocaleString("en-US"),
          value:
            direct === 1
              ? t("web.assets-copy.assetsCopy.inside")
              : t("web.assets-copy.assetsCopy.inside.2"),
          toLocaleString2: all.toLocaleString("en-US"),
        }),
  inAll: t("web.assets-copy.assetsCopy.inAll"),
  childAssets: t("web.assets-copy.assetsCopy.childAssets"),
  noAssets: t("web.assets-copy.assetsCopy.noAssets"),
  noChildAssets: t("web.assets-copy.assetsCopy.noChildAssets"),
  newAsset: t("web.assets-copy.assetsCopy.newAsset"),
  addAsset: t("web.assets-copy.assetsCopy.addAsset"),
  newAssetIn: (name: string) =>
    t("web.assets-copy.assetsCopy.newAssetIn", { name }),
  addChild: t("web.assets-copy.assetsCopy.addChild"),
  addChildTo: (name: string) =>
    t("web.assets-copy.assetsCopy.addChildTo", { name }),
  edit: t("web.assets-copy.assetsCopy.edit"),
  editName: (name: string) =>
    t("web.assets-copy.assetsCopy.editName", { name }),
  created: (name: string) => t("web.assets-copy.assetsCopy.created", { name }),
  updated: (name: string) => t("web.assets-copy.assetsCopy.updated", { name }),
  emptyTitle: t("web.assets-copy.assetsCopy.emptyTitle"),
  emptyBody: t("web.assets-copy.assetsCopy.emptyBody"),
  noneInside: (name: string) =>
    t("web.assets-copy.assetsCopy.noneInside", { name }),
  formLocationFirst: t("web.assets-copy.assetsCopy.formLocationFirst"),
  place: t("web.assets-copy.assetsCopy.place"),
  parent: t("web.assets-copy.assetsCopy.parent"),
  optionalParent: t("web.assets-copy.assetsCopy.optionalParent"),
  parentHelp: t("web.assets-copy.assetsCopy.parentHelp"),
  findParent: t("web.assets-copy.assetsCopy.findParent"),
  noParentMatches: t("web.assets-copy.assetsCopy.noParentMatches"),
  locationPath: t("web.assets-copy.assetsCopy.locationPath"),
  assetPath: t("web.assets-copy.assetsCopy.assetPath"),
  noParent: t("web.assets-copy.assetsCopy.noParent"),
  noType: t("web.assets-copy.assetsCopy.noType"),
  type: t("web.assets-copy.assetsCopy.type"),
  state: t("web.assets-copy.assetsCopy.state"),
  typeColumn: t("web.assets-copy.assetsCopy.typeColumn"),
  rowActions: t("web.assets-copy.assetsCopy.rowActions"),
  detailsLabel: t("web.assets-copy.assetsCopy.detailsLabel"),
  stateColumn: t("web.assets-copy.assetsCopy.stateColumn"),
  added: t("web.assets-copy.assetsCopy.added"),
  basics: t("web.assets-copy.assetsCopy.basics"),
  name: t("web.assets-copy.assetsCopy.name"),
  code: t("web.assets-copy.assetsCopy.code"),
  nameplate: t("web.assets-copy.assetsCopy.nameplate"),
  typeFields: (type: string) =>
    t("web.assets-copy.assetsCopy.typeFields", { type }),
  fromType: (type: string) =>
    t("web.assets-copy.assetsCopy.fromType", { type }),
  typeHelp: t("web.assets-copy.assetsCopy.typeHelp"),
  placeHelp: t("web.assets-copy.assetsCopy.placeHelp"),
  codeGiven: t("web.assets-copy.assetsCopy.codeGiven"),
  required: t("web.assets-copy.assetsCopy.required"),
  removed: t("web.assets-copy.assetsCopy.removed"),
  removedFields: t("web.assets-copy.assetsCopy.removedFields"),
  removedChoice: t("web.assets-copy.assetsCopy.removedChoice"),
  notSet: t("web.assets-copy.assetsCopy.notSet"),
  yes: t("web.assets-copy.assetsCopy.yes"),
  no: t("web.assets-copy.assetsCopy.no"),
  chooseLocation: t("web.assets-copy.assetsCopy.chooseLocation"),
  enterName: t("web.assets-copy.assetsCopy.enterName"),
  tooLong: t("web.assets-copy.assetsCopy.tooLong"),
  badDate: t("web.assets-copy.assetsCopy.badDate"),
  typeUnavailable: t("web.assets-copy.assetsCopy.typeUnavailable"),
  chooseAnotherType: t("web.assets-copy.assetsCopy.chooseAnotherType"),
  save: t("web.assets-copy.assetsCopy.save"),
  saving: t("web.assets-copy.assetsCopy.saving"),
  adding: t("web.assets-copy.assetsCopy.adding"),
  cancel: t("web.assets-copy.assetsCopy.cancel"),
  retry: t("web.assets-copy.assetsCopy.retry"),
  photoFailed: t("web.assets-copy.assetsCopy.photoFailed"),
  offline: t("web.assets-copy.assetsCopy.offline"),
  offlineBody: t("web.assets-copy.assetsCopy.offlineBody"),
  offlineDraft: t("web.assets-copy.assetsCopy.offlineDraft"),
  reportProblem: t("web.assets-copy.assetsCopy.reportProblem"),
  reportOfflineBody: t("web.assets-copy.assetsCopy.reportOfflineBody"),
  reportLoading: t("web.assets-copy.assetsCopy.reportLoading"),
  reportFailedTitle: t("web.assets-copy.assetsCopy.reportFailedTitle"),
  reportNoAccessBody: t("web.assets-copy.assetsCopy.reportNoAccessBody"),
  backToAsset: t("web.assets-copy.assetsCopy.backToAsset"),
  writeFailed: t("web.assets-copy.assetsCopy.writeFailed"),
  writeRefused: t("web.assets-copy.assetsCopy.writeRefused"),
  assetGone: t("web.assets-copy.assetsCopy.assetGone"),
  parentGone: t("web.assets-copy.assetsCopy.parentGone"),
  placeGone: t("web.assets-copy.assetsCopy.placeGone"),
  retired: t("web.assets-copy.assetsCopy.retired"),
  loadList: t("web.assets-copy.assetsCopy.loadList"),
  loadDetail: t("web.assets-copy.assetsCopy.loadDetail"),
  listFailedTitle: t("web.assets-copy.assetsCopy.listFailedTitle"),
  listOfflineBody: t("web.assets-copy.assetsCopy.listOfflineBody"),
  detailFailedTitle: t("web.assets-copy.assetsCopy.detailFailedTitle"),
  detailOfflineBody: t("web.assets-copy.assetsCopy.detailOfflineBody"),
  problems: t("web.assets-copy.assetsCopy.problems"),
  prev: t("web.assets-copy.assetsCopy.prev"),
  next: t("web.assets-copy.assetsCopy.next"),
  page: (first: number, last: number, total: number) =>
    t("web.assets-copy.assetsCopy.page", {
      first,
      last,
      toLocaleString: total.toLocaleString("en-US"),
    }),
} as const;

/** Asset states, moves, retiring and restoring (#71, DESIGN.md #53). */
export const lifecycleCopy = {
  more: t("web.assets-copy.lifecycleCopy.more"),
  changeState: t("web.assets-copy.lifecycleCopy.changeState"),
  move: t("web.assets-copy.lifecycleCopy.move"),
  retire: t("web.assets-copy.lifecycleCopy.retire"),
  restore: t("web.assets-copy.lifecycleCopy.restore"),
  change: t("web.assets-copy.lifecycleCopy.change"),
  now: t("web.assets-copy.lifecycleCopy.now"),
  queued: t("web.assets-copy.lifecycleCopy.queued"),
  stateHelp: {
    in_service: t("web.assets-copy.lifecycleCopy.stateHelp.in_service"),
    out_of_service: t("web.assets-copy.lifecycleCopy.stateHelp.out_of_service"),
    in_storage: t("web.assets-copy.lifecycleCopy.stateHelp.in_storage"),
  },
  reason: t("web.assets-copy.lifecycleCopy.reason"),
  reasonOptional: t("web.assets-copy.lifecycleCopy.reasonOptional"),
  reasonHelp: t("web.assets-copy.lifecycleCopy.reasonHelp"),
  retireRow: t("web.assets-copy.lifecycleCopy.retireRow"),
  retireRowHelp: t("web.assets-copy.lifecycleCopy.retireRowHelp"),
  retireOnlyManagers: t("web.assets-copy.lifecycleCopy.retireOnlyManagers"),
  stateNote: t("web.assets-copy.lifecycleCopy.stateNote"),
  saveState: t("web.assets-copy.lifecycleCopy.saveState"),
  stateSaved: (name: string, state: string) =>
    t("web.assets-copy.lifecycleCopy.stateSaved", { name, state }),
  moveTitle: (name: string) =>
    t("web.assets-copy.lifecycleCopy.moveTitle", { name }),
  findPlace: t("web.assets-copy.lifecycleCopy.findPlace"),
  hereNow: t("web.assets-copy.lifecycleCopy.hereNow"),
  noPlaces: t("web.assets-copy.lifecycleCopy.noPlaces"),
  resetSearch: t("web.assets-copy.lifecycleCopy.resetSearch"),
  from: t("web.assets-copy.lifecycleCopy.from"),
  to: t("web.assets-copy.lifecycleCopy.to"),
  moveHistory: (name: string, from: string, to: string) =>
    t("web.assets-copy.lifecycleCopy.moveHistory", { name, from, to }),
  moveChildren: (direct: number, total: number) =>
    t("web.assets-copy.lifecycleCopy.moveChildren.3", {
      assetChildrenDescription: assetChildrenDescription(direct, total),
      value:
        total === 1
          ? t("web.assets-copy.lifecycleCopy.moveChildren")
          : t("web.assets-copy.lifecycleCopy.moveChildren.2"),
    }),
  moveHere: t("web.assets-copy.lifecycleCopy.moveHere"),
  moved: (name: string, place: string) =>
    t("web.assets-copy.lifecycleCopy.moved", { name, place }),
  retireTitle: (name: string) =>
    t("web.assets-copy.lifecycleCopy.retireTitle", { name }),
  retireIntro: (name: string) =>
    t("web.assets-copy.lifecycleCopy.retireIntro", { name }),
  itsChildren: (n: number) =>
    t("web.assets-copy.lifecycleCopy.itsChildren.3", {
      n,
      value:
        n === 1
          ? t("web.assets-copy.lifecycleCopy.itsChildren")
          : t("web.assets-copy.lifecycleCopy.itsChildren.2"),
    }),
  childrenChoice: t("web.assets-copy.lifecycleCopy.childrenChoice"),
  moveUp: (place: string) =>
    t("web.assets-copy.lifecycleCopy.moveUp", { place }),
  moveUpHelp: (place: string) =>
    t("web.assets-copy.lifecycleCopy.moveUpHelp", { place }),
  defaultTag: t("web.assets-copy.lifecycleCopy.defaultTag"),
  retireToo: t("web.assets-copy.lifecycleCopy.retireToo"),
  retireTooHelp: (name: string, direct: number, total: number) =>
    total > direct
      ? t("web.assets-copy.lifecycleCopy.retireTooHelp", {
          value: total + 1,
          name,
          assetChildrenDescription: assetChildrenDescription(direct, total),
        })
      : t("web.assets-copy.lifecycleCopy.retireTooHelp.2", {
          value: total + 1,
        }),
  lateEntries: t("web.assets-copy.lifecycleCopy.lateEntries"),
  keepInUse: t("web.assets-copy.lifecycleCopy.keepInUse"),
  retireAsset: t("web.assets-copy.lifecycleCopy.retireAsset"),
  retired: (name: string) =>
    t("web.assets-copy.lifecycleCopy.retired", { name }),
  restoreTitle: (name: string) =>
    t("web.assets-copy.lifecycleCopy.restoreTitle", { name }),
  restoreIntro: (name: string) =>
    t("web.assets-copy.lifecycleCopy.restoreIntro", { name }),
  restoreTo: t("web.assets-copy.lifecycleCopy.restoreTo"),
  restoreToHelp: t("web.assets-copy.lifecycleCopy.restoreToHelp"),
  restoreNote: t("web.assets-copy.lifecycleCopy.restoreNote"),
  restoreAsset: t("web.assets-copy.lifecycleCopy.restoreAsset"),
  restored: (name: string) =>
    t("web.assets-copy.lifecycleCopy.restored", { name }),
  restoreParentFirst: (parent: string) =>
    t("web.assets-copy.lifecycleCopy.restoreParentFirst", { parent }),
  openParent: (parent: string) =>
    t("web.assets-copy.lifecycleCopy.openParent", { parent }),
  retiredOn: (day: string, who: string) =>
    t("web.assets-copy.lifecycleCopy.retiredOn", { day, who }),
  retiredBefore: t("web.assets-copy.lifecycleCopy.retiredBefore"),
  arrived: (
    from: string,
    when: { today: boolean; day: string; time: string },
    who: string,
  ) =>
    t("web.assets-copy.lifecycleCopy.arrived.3", {
      from,
      value: when.today
        ? t("web.assets-copy.lifecycleCopy.arrived")
        : t("web.assets-copy.lifecycleCopy.arrived.2", { day: when.day }),
      time: when.time,
      who,
    }),
  seeActivity: t("web.assets-copy.lifecycleCopy.seeActivity"),
  movedFrom: (from: string, when: string) =>
    t("web.assets-copy.lifecycleCopy.movedFrom", { from, when }),
  movedOut: t("web.assets-copy.lifecycleCopy.movedOut"),
  lastMove: t("web.assets-copy.lifecycleCopy.lastMove"),
  movedOutNote: t("web.assets-copy.lifecycleCopy.movedOutNote"),
  showsUntil: (day: string) =>
    t("web.assets-copy.lifecycleCopy.showsUntil", { day }),
  details: t("web.assets-copy.lifecycleCopy.details"),
  activity: t("web.assets-copy.lifecycleCopy.activity"),
  activityCount: (n: number) =>
    t("web.assets-copy.lifecycleCopy.activityCount", {
      toLocaleString: n.toLocaleString("en-US"),
    }),
  railTabs: t("web.assets-copy.lifecycleCopy.railTabs"),
  noActivity: t("web.assets-copy.lifecycleCopy.noActivity"),
  activityFailed: t("web.assets-copy.lifecycleCopy.activityFailed"),
  activityLoading: t("web.assets-copy.lifecycleCopy.activityLoading"),
  today: t("web.assets-copy.lifecycleCopy.today"),
  retry: t("web.assets-copy.lifecycleCopy.retry"),
  cancel: t("web.assets-copy.lifecycleCopy.cancel"),
  saving: t("web.assets-copy.lifecycleCopy.saving"),
  noConnection: t("web.assets-copy.lifecycleCopy.noConnection"),
  refused: t("web.assets-copy.lifecycleCopy.refused"),
  stateChanged: t("web.assets-copy.lifecycleCopy.stateChanged"),
  movedFirst: t("web.assets-copy.lifecycleCopy.movedFirst"),
  childrenChanged: t("web.assets-copy.lifecycleCopy.childrenChanged"),
  retiredFirst: t("web.assets-copy.lifecycleCopy.retiredFirst"),
  restoredFirst: t("web.assets-copy.lifecycleCopy.restoredFirst"),
  parentRetired: t("web.assets-copy.lifecycleCopy.parentRetired"),
  intoRetired: t("web.assets-copy.lifecycleCopy.intoRetired"),
  cycle: t("web.assets-copy.lifecycleCopy.cycle"),
  placeGone: t("web.assets-copy.lifecycleCopy.placeGone"),
  reasonBlank: t("web.assets-copy.lifecycleCopy.reasonBlank"),
  reasonLong: t("web.assets-copy.lifecycleCopy.reasonLong"),
  failed: t("web.assets-copy.lifecycleCopy.failed"),
} as const;

export const criticalityCopy = {
  criticality: t("web.assets-copy.criticalityCopy.criticality"),
  column: t("web.assets-copy.criticalityCopy.column"),
  crit: (level: string) => t("web.assets-copy.criticalityCopy.crit", { level }),
  critLabel: (level: string) =>
    t("web.assets-copy.criticalityCopy.critLabel", { level }),
  notScored: t("web.assets-copy.criticalityCopy.notScored"),
  setsLevel: (question: string, answer: number) =>
    t("web.assets-copy.criticalityCopy.setsLevel", { question, answer }),
  score: t("web.assets-copy.criticalityCopy.score"),
  scoreCriticality: t("web.assets-copy.criticalityCopy.scoreCriticality"),
  scoreTitle: (name: string) =>
    t("web.assets-copy.criticalityCopy.scoreTitle", { name }),
  unscoredTitle: t("web.assets-copy.criticalityCopy.unscoredTitle"),
  unscoredBody: (name: string) =>
    t("web.assets-copy.criticalityCopy.unscoredBody", { name }),
  levelTitle: (level: string) =>
    t("web.assets-copy.criticalityCopy.levelTitle", { level }),
  intro: t("web.assets-copy.criticalityCopy.intro"),
  fromParent: (name: string, parent: string) =>
    t("web.assets-copy.criticalityCopy.fromParent", {
      name,
      parent,
      parent2: parent,
    }),
  fromType: (name: string, type: string) =>
    t("web.assets-copy.criticalityCopy.fromType", { name, type }),
  tagType: (type: string) =>
    t("web.assets-copy.criticalityCopy.tagType", { type }),
  tagParent: (parent: string) =>
    t("web.assets-copy.criticalityCopy.tagParent", { parent }),
  tagChanged: (name: string) =>
    t("web.assets-copy.criticalityCopy.tagChanged", { name }),
  fromTypeDefaults: (type: string) =>
    t("web.assets-copy.criticalityCopy.fromTypeDefaults", { type }),
  changedCount: (count: number, name: string, day?: string) =>
    t("web.assets-copy.criticalityCopy.changedCount.3", {
      countText: count,
      value:
        count === 1
          ? t("web.assets-copy.criticalityCopy.changedCount")
          : t("web.assets-copy.criticalityCopy.changedCount.2"),
      name,
      value2: day ? `, ${day}` : "",
    }),
  changedQuestions: (name: string, questions: string, day?: string) =>
    t("web.assets-copy.criticalityCopy.changedQuestions.2", {
      name,
      questions,
      value: day
        ? t("web.assets-copy.criticalityCopy.changedQuestions", { day })
        : "",
    }),
  foot: t("web.assets-copy.criticalityCopy.foot"),
  save: t("web.assets-copy.criticalityCopy.save"),
  saved: (name: string, level: string) =>
    t("web.assets-copy.criticalityCopy.saved", { name, level }),
  scoredFirst: t("web.assets-copy.criticalityCopy.scoredFirst"),
  previewFromType: (type: string) =>
    t("web.assets-copy.criticalityCopy.previewFromType", { type }),
  previewFromParent: (parent: string) =>
    t("web.assets-copy.criticalityCopy.previewFromParent", { parent }),
  previewNone: t("web.assets-copy.criticalityCopy.previewNone"),
} as const;

export const mainPhotoCopy = {
  choose: t("web.assets-copy.mainPhotoCopy.choose"),
  change: t("web.assets-copy.mainPhotoCopy.change"),
  title: t("web.assets-copy.mainPhotoCopy.title"),
  loading: t("web.assets-copy.mainPhotoCopy.loading"),
  loadFailed: t("web.assets-copy.mainPhotoCopy.loadFailed"),
  retry: t("web.assets-copy.mainPhotoCopy.retry"),
  readOnly: t("web.assets-copy.mainPhotoCopy.readOnly"),
  none: t("web.assets-copy.mainPhotoCopy.none"),
  current: t("web.assets-copy.mainPhotoCopy.current"),
  version: (n: number) => t("web.assets-copy.mainPhotoCopy.version", { n }),
  photo: (n: number) => t("web.assets-copy.mainPhotoCopy.photo", { n }),
  /** Day and site clock, so two photos from one work order read apart (#298). */
  verified: (iso: string, timeZone: string) => sitePhotoTime(iso, timeZone),
  upload: t("web.assets-copy.mainPhotoCopy.upload"),
  uploading: (percent: number) =>
    t("web.assets-copy.mainPhotoCopy.uploading", { percent }),
  uploadHelp: t("web.assets-copy.mainPhotoCopy.uploadHelp"),
  note: t("web.assets-copy.mainPhotoCopy.note"),
  use: t("web.assets-copy.mainPhotoCopy.use"),
  saving: t("web.assets-copy.mainPhotoCopy.saving"),
  clear: t("web.assets-copy.mainPhotoCopy.clear"),
  cancel: t("web.assets-copy.mainPhotoCopy.cancel"),
  chosen: (name: string) => t("web.assets-copy.mainPhotoCopy.chosen", { name }),
  cleared: (name: string, hasType: boolean) =>
    t("web.assets-copy.mainPhotoCopy.cleared.2", {
      name,
      value: hasType ? t("web.assets-copy.mainPhotoCopy.cleared") : "",
    }),
  unavailable: t("web.assets-copy.mainPhotoCopy.unavailable"),
  noConnection: t("web.assets-copy.mainPhotoCopy.noConnection"),
  saveFailed: t("web.assets-copy.mainPhotoCopy.saveFailed"),
  uploadFailed: t("web.assets-copy.mainPhotoCopy.uploadFailed"),
  tooLarge: t("web.assets-copy.mainPhotoCopy.tooLarge"),
} as const;

export const nameplateLabels: Record<NameplateField, string> = {
  make: t("web.assets-copy.nameplateLabels.make"),
  model: t("web.assets-copy.nameplateLabels.model"),
  serial_number: t("web.assets-copy.nameplateLabels.serial_number"),
  installed_on: t("web.assets-copy.nameplateLabels.installed_on"),
};
