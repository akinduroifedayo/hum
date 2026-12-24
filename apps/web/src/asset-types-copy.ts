import { t } from "@hum/i18n/web";

const number = (n: number) => n.toLocaleString("en-US");

const assets = (n: number) =>
  `${number(n)} ${n === 1 ? t("web.asset-types-copy.assets") : t("web.asset-types-copy.assets.2")}`;

const fields = (n: number) =>
  t("web.asset-types-copy.fields.3", {
    number: number(n),
    value:
      n === 1
        ? t("web.asset-types-copy.fields")
        : t("web.asset-types-copy.fields.2"),
  });

const typeAssets = (n: number, type: string) =>
  `${number(n)} ${type} ${n === 1 ? t("web.asset-types-copy.typeAssets") : t("web.asset-types-copy.typeAssets.2")}`;

const types = (n: number) =>
  `${number(n)} ${n === 1 ? t("web.asset-types-copy.types") : t("web.asset-types-copy.types.2")}`;

const checkNetwork = t("web.asset-types-copy.checkNetwork");

/** Every word the web Asset types screens show (#69, DESIGN.md #54). */
export const assetTypesCopy = {
  number,
  assets,
  manage: t("web.asset-types-copy.assetTypesCopy.manage"),
  assetTypes: t("web.asset-types-copy.assetTypesCopy.assetTypes"),
  custom: t("web.asset-types-copy.assetTypesCopy.custom"),
  starter: t("web.asset-types-copy.assetTypesCopy.starter"),
  all: t("web.asset-types-copy.assetTypesCopy.all"),
  archived: t("web.asset-types-copy.assetTypesCopy.archived"),
  filterLabel: t("web.asset-types-copy.assetTypesCopy.filterLabel"),
  mostUsed: t("web.asset-types-copy.assetTypesCopy.mostUsed"),
  findLabel: t("web.asset-types-copy.assetTypesCopy.findLabel.summary"),
  typesButton: t("web.asset-types-copy.assetTypesCopy.typesButton"),
  openTypes: t("web.asset-types-copy.assetTypesCopy.openTypes"),
  closeTypes: t("web.asset-types-copy.assetTypesCopy.closeTypes"),
  typesLabel: t("web.asset-types-copy.assetTypesCopy.typesLabel"),
  breadcrumb: t("web.asset-types-copy.assetTypesCopy.breadcrumb"),
  typeCount: types,
  footCount: (all: number, starter: number) =>
    t("web.asset-types-copy.assetTypesCopy.footCount", {
      types: types(all),
      number: number(starter),
    }),
  archivedGroup: (n: number) =>
    t("web.asset-types-copy.assetTypesCopy.archivedGroup", {
      number: number(n),
    }),
  rowCount: (n: number, site: string) =>
    t("web.asset-types-copy.assetTypesCopy.rowCount", {
      assets: assets(n),
      site,
    }),
  loading: t("web.asset-types-copy.assetTypesCopy.loading"),

  noMatches: (query: string) =>
    t("web.asset-types-copy.assetTypesCopy.noMatches", { query }),
  noMatchesHint: (starter: number) =>
    t("web.asset-types-copy.assetTypesCopy.noMatchesHint", {
      number: number(starter),
    }),
  resetSearch: t("web.asset-types-copy.assetTypesCopy.resetSearch"),
  newTypeNamed: (query: string) =>
    t("web.asset-types-copy.assetTypesCopy.newTypeNamed", { query }),
  noCustomTitle: t("web.asset-types-copy.assetTypesCopy.noCustomTitle"),
  noCustomBody: (starter: number) =>
    t("web.asset-types-copy.assetTypesCopy.noCustomBody", {
      number: number(starter),
    }),
  browseStarter: (starter: number) =>
    t("web.asset-types-copy.assetTypesCopy.browseStarter", {
      number: number(starter),
    }),

  archive: t("web.asset-types-copy.assetTypesCopy.archive"),
  editType: t("web.asset-types-copy.assetTypesCopy.editType"),
  newAssetType: t("web.asset-types-copy.assetTypesCopy.newAssetType"),
  bringBack: t("web.asset-types-copy.assetTypesCopy.bringBack"),
  bringingBack: t("web.asset-types-copy.assetTypesCopy.bringingBack"),

  starterType: t("web.asset-types-copy.assetTypesCopy.starterType"),
  customType: t("web.asset-types-copy.assetTypesCopy.customType"),
  subtitle: (starter: boolean, org: string, count: number, site: string) =>
    t("web.asset-types-copy.assetTypesCopy.subtitle.3", {
      value: starter
        ? t("web.asset-types-copy.assetTypesCopy.subtitle")
        : t("web.asset-types-copy.assetTypesCopy.subtitle.2"),
      org,
      assets: assets(count),
      site,
    }),
  archivedChip: t("web.asset-types-copy.assetTypesCopy.archivedChip"),
  fieldsChip: fields,
  fallbackChip: t("web.asset-types-copy.assetTypesCopy.fallbackChip"),
  notScored: t("web.asset-types-copy.assetTypesCopy.notScored"),
  treatedAsC: t("web.asset-types-copy.assetTypesCopy.treatedAsC"),
  crit: (level: string) =>
    t("web.asset-types-copy.assetTypesCopy.crit", { level }),
  setsLevel: (question: string, answer: number) =>
    t("web.asset-types-copy.assetTypesCopy.setsLevel", { question, answer }),
  readOnly: t("web.asset-types-copy.assetTypesCopy.readOnly"),
  archivedTitle: (when: string, by: string | null) =>
    by
      ? t("web.asset-types-copy.assetTypesCopy.archivedTitle", { when, by })
      : t("web.asset-types-copy.assetTypesCopy.archivedTitle.2", { when }),
  archivedBody: (name: string) =>
    t("web.asset-types-copy.assetTypesCopy.archivedBody", { name }),
  archivedBodyEditable: (name: string) =>
    t("web.asset-types-copy.assetTypesCopy.archivedBodyEditable", { name }),

  extraFields: t("web.asset-types-copy.assetTypesCopy.extraFields"),
  addField: t("web.asset-types-copy.assetTypesCopy.addField"),
  extraFieldsNote: (name: string) =>
    t("web.asset-types-copy.assetTypesCopy.extraFieldsNote.summary", { name }),
  noFields: (name: string) =>
    t("web.asset-types-copy.assetTypesCopy.noFields", { name }),
  columns: {
    name: t("web.asset-types-copy.assetTypesCopy.columns.name"),
    kind: t("web.asset-types-copy.assetTypesCopy.columns.kind"),
    unit: t("web.asset-types-copy.assetTypesCopy.columns.unit"),
    required: t("web.asset-types-copy.assetTypesCopy.columns.required"),
    usedOn: t("web.asset-types-copy.assetTypesCopy.columns.usedOn"),
  },
  required: t("web.asset-types-copy.assetTypesCopy.required"),
  optional: t("web.asset-types-copy.assetTypesCopy.optional"),
  usedOn: (used: number, total: number) =>
    t("web.asset-types-copy.assetTypesCopy.usedOn", {
      number: number(used),
      number2: number(total),
    }),
  fieldActions: (name: string) =>
    t("web.asset-types-copy.assetTypesCopy.fieldActions", { name }),
  renameOrEdit: t("web.asset-types-copy.assetTypesCopy.renameOrEdit"),
  moveUp: t("web.asset-types-copy.assetTypesCopy.moveUp"),
  moveDown: t("web.asset-types-copy.assetTypesCopy.moveDown"),
  removeField: t("web.asset-types-copy.assetTypesCopy.removeField"),
  choicesList: (labels: readonly string[]) => labels.join(", "),

  removedFields: t("web.asset-types-copy.assetTypesCopy.removedFields"),
  removedNote: t("web.asset-types-copy.assetTypesCopy.removedNote"),
  removedOn: (when: string, by: string) =>
    t("web.asset-types-copy.assetTypesCopy.removedOn", { when, by }),
  valuesKept: (n: number) =>
    n === 0
      ? t("web.asset-types-copy.assetTypesCopy.valuesKept")
      : t("web.asset-types-copy.assetTypesCopy.valuesKept.4", {
          number: number(n),
          value:
            n === 1
              ? t("web.asset-types-copy.assetTypesCopy.valuesKept.2")
              : t("web.asset-types-copy.assetTypesCopy.valuesKept.3"),
        }),

  defaultsTitle: t("web.asset-types-copy.assetTypesCopy.defaultsTitle"),
  editDefaults: t("web.asset-types-copy.assetTypesCopy.editDefaults"),
  defaultsNote: (name: string) =>
    t("web.asset-types-copy.assetTypesCopy.defaultsNote.summary", { name }),
  levelTitle: (level: string) =>
    t("web.asset-types-copy.assetTypesCopy.levelTitle", { level }),
  levelBody: (question: string, answer: number) =>
    t("web.asset-types-copy.assetTypesCopy.levelBody", { question, answer }),
  levelSetsTag: t("web.asset-types-copy.assetTypesCopy.levelSetsTag"),
  outOfFive: "/ 5",
  noDefaultsTitle: t("web.asset-types-copy.assetTypesCopy.noDefaultsTitle"),
  noDefaultsBody: (name: string) =>
    t("web.asset-types-copy.assetTypesCopy.noDefaultsBody", { name }),

  spareParts: t("web.asset-types-copy.assetTypesCopy.spareParts"),
  laterParts: t("web.asset-types-copy.assetTypesCopy.laterParts"),

  details: t("web.asset-types-copy.assetTypesCopy.details"),
  activity: t("web.asset-types-copy.assetTypesCopy.activity"),
  activityCount: (n: number) =>
    t("web.asset-types-copy.assetTypesCopy.activityCount", {
      number: number(n),
    }),
  railLabel: (name: string) =>
    t("web.asset-types-copy.assetTypesCopy.railLabel", { name }),
  railTabs: t("web.asset-types-copy.assetTypesCopy.railTabs"),
  source: t("web.asset-types-copy.assetTypesCopy.source"),
  builtIn: t("web.asset-types-copy.assetTypesCopy.builtIn"),
  addedBy: (name: string) =>
    t("web.asset-types-copy.assetTypesCopy.addedBy", { name }),
  canBringBack: t("web.asset-types-copy.assetTypesCopy.canBringBack"),
  lineDrawing: t("web.asset-types-copy.assetTypesCopy.lineDrawing"),
  change: t("web.asset-types-copy.assetTypesCopy.change"),
  chooseDrawing: t("web.asset-types-copy.assetTypesCopy.chooseDrawing"),
  drawingName: (name: string) => name,
  drawingNote: t("web.asset-types-copy.assetTypesCopy.drawingNote"),
  fallbackName: t("web.asset-types-copy.assetTypesCopy.fallbackName"),
  fallbackNote: t("web.asset-types-copy.assetTypesCopy.fallbackNote"),
  scope: t("web.asset-types-copy.assetTypesCopy.scope"),
  sharedAcross: (org: string) =>
    t("web.asset-types-copy.assetTypesCopy.sharedAcross", { org }),
  whoEdits: t("web.asset-types-copy.assetTypesCopy.whoEdits"),
  assetsUsing: t("web.asset-types-copy.assetTypesCopy.assetsUsing"),
  atSite: (site: string) =>
    t("web.asset-types-copy.assetTypesCopy.atSite", { site }),
  acrossSites: (n: number) =>
    t("web.asset-types-copy.assetTypesCopy.acrossSites", { number: number(n) }),
  requiredCount: (n: number) =>
    t("web.asset-types-copy.assetTypesCopy.requiredCount", {
      number: number(n),
    }),
  defaultCriticality: t(
    "web.asset-types-copy.assetTypesCopy.defaultCriticality",
  ),
  edit: t("web.asset-types-copy.assetTypesCopy.edit"),
  lastUpdated: t("web.asset-types-copy.assetTypesCopy.lastUpdated"),
  updated: (when: string, by: string | null) => (by ? `${when} · ${by}` : when),
  noActivity: t("web.asset-types-copy.assetTypesCopy.noActivity"),
  activityLoading: t("web.asset-types-copy.assetTypesCopy.activityLoading"),
  activityFailed: t("web.asset-types-copy.assetTypesCopy.activityFailed"),

  offlineTitle: t("web.asset-types-copy.assetTypesCopy.offlineTitle"),
  offlineBody: t("web.asset-types-copy.assetTypesCopy.offlineBody"),
  savedCopy: t("web.asset-types-copy.assetTypesCopy.savedCopy"),
  savedCopyBody: t("web.asset-types-copy.assetTypesCopy.savedCopyBody"),
  loadFailedTitle: t("web.asset-types-copy.assetTypesCopy.loadFailedTitle"),
  loadNoConnection: t("web.asset-types-copy.assetTypesCopy.loadNoConnection"),
  serverErrorBody: t("web.asset-types-copy.assetTypesCopy.serverErrorBody"),
  tryAgain: t("web.asset-types-copy.assetTypesCopy.tryAgain"),
  saveFailedTitle: (what: string, type: string) =>
    t("web.asset-types-copy.assetTypesCopy.saveFailedTitle", { what, type }),
  saveFailedBody: t("web.asset-types-copy.assetTypesCopy.saveFailedBody", {
    checkNetwork,
  }),
  conflictTitle: (type: string) =>
    t("web.asset-types-copy.assetTypesCopy.conflictTitle", { type }),
  conflictBody: t("web.asset-types-copy.assetTypesCopy.conflictBody"),
  refusedTitle: t("web.asset-types-copy.assetTypesCopy.refusedTitle"),
  refusedBody: t("web.asset-types-copy.assetTypesCopy.refusedBody"),
  goneTitle: t("web.asset-types-copy.assetTypesCopy.goneTitle"),
  goneBody: t("web.asset-types-copy.assetTypesCopy.goneBody"),
  ok: t("web.asset-types-copy.assetTypesCopy.ok"),
  dismiss: t("web.asset-types-copy.assetTypesCopy.dismiss"),

  close: t("web.asset-types-copy.assetTypesCopy.close"),
  cancel: t("web.asset-types-copy.assetTypesCopy.cancel"),
  auditFoot: t("web.asset-types-copy.assetTypesCopy.auditFoot"),
  changesAuditFoot: t("web.asset-types-copy.assetTypesCopy.changesAuditFoot"),
  noConnectionNote: t("web.asset-types-copy.assetTypesCopy.noConnectionNote"),
  serverErrorNote: t("web.asset-types-copy.assetTypesCopy.serverErrorNote"),

  addTitle: (type: string) =>
    t("web.asset-types-copy.assetTypesCopy.addTitle", { type }),
  addIntro: (type: string) =>
    t("web.asset-types-copy.assetTypesCopy.addIntro", { type }),
  editTitle: (type: string) =>
    t("web.asset-types-copy.assetTypesCopy.editTitle", { type }),
  editIntro: (type: string, org: string) =>
    t("web.asset-types-copy.assetTypesCopy.editIntro", { type, org }),
  fieldName: t("web.asset-types-copy.assetTypesCopy.fieldName"),
  fieldNameHelp: (type: string) =>
    t("web.asset-types-copy.assetTypesCopy.fieldNameHelp", { type }),
  was: (name: string) => t("web.asset-types-copy.assetTypesCopy.was", { name }),
  fieldType: t("web.asset-types-copy.assetTypesCopy.fieldType"),
  lockedKind: (n: number, type: string) =>
    t("web.asset-types-copy.assetTypesCopy.lockedKind.3", {
      typeAssets: typeAssets(n, type),
      value:
        n === 1
          ? t("web.asset-types-copy.assetTypesCopy.lockedKind")
          : t("web.asset-types-copy.assetTypesCopy.lockedKind.2"),
    }),
  unit: t("web.asset-types-copy.assetTypesCopy.unit"),
  unitHelp: t("web.asset-types-copy.assetTypesCopy.unitHelp"),
  choices: t("web.asset-types-copy.assetTypesCopy.choices"),
  choicesHelp: t("web.asset-types-copy.assetTypesCopy.choicesHelp"),
  choicesEdit: t("web.asset-types-copy.assetTypesCopy.choicesEdit"),
  choiceLabel: (n: number) =>
    t("web.asset-types-copy.assetTypesCopy.choiceLabel", { n }),
  takeOutChoice: (label: string) =>
    t("web.asset-types-copy.assetTypesCopy.takeOutChoice", { label }),
  addChoice: t("web.asset-types-copy.assetTypesCopy.addChoice"),
  choicesKeptHelp: t("web.asset-types-copy.assetTypesCopy.choicesKeptHelp"),
  requiredLabel: t("web.asset-types-copy.assetTypesCopy.requiredLabel"),
  requiredHelp: (type: string) =>
    t("web.asset-types-copy.assetTypesCopy.requiredHelp", { type }),
  impactTitle: (type: string, n: number) =>
    t("web.asset-types-copy.assetTypesCopy.impactTitle", {
      type,
      number: number(n),
    }),
  impactAddOptional: (type: string, field: string) =>
    t("web.asset-types-copy.assetTypesCopy.impactAddOptional", { type, field }),
  impactAddRequired: (type: string, field: string) =>
    t("web.asset-types-copy.assetTypesCopy.impactAddRequired", {
      type,
      field,
      type2: type,
    }),
  impactRename: (total: number, type: string, used: number, was: string) =>
    used === 0
      ? t("web.asset-types-copy.assetTypesCopy.impactRename", {
          typeAssets: typeAssets(total, type),
          was,
        })
      : t("web.asset-types-copy.assetTypesCopy.impactRename.4", {
          typeAssets: typeAssets(total, type),
          number: number(used),
          value:
            used === 1
              ? t("web.asset-types-copy.assetTypesCopy.impactRename.2")
              : t("web.asset-types-copy.assetTypesCopy.impactRename.3"),
          was,
        }),
  impactEdit: (total: number, type: string, used: number) =>
    used === 0
      ? t("web.asset-types-copy.assetTypesCopy.impactEdit", {
          typeAssets: typeAssets(total, type),
        })
      : t("web.asset-types-copy.assetTypesCopy.impactEdit.4", {
          typeAssets: typeAssets(total, type),
          number: number(used),
          value:
            used === 1
              ? t("web.asset-types-copy.assetTypesCopy.impactEdit.2")
              : t("web.asset-types-copy.assetTypesCopy.impactEdit.3"),
        }),
  thisField: t("web.asset-types-copy.assetTypesCopy.thisField"),
  saveField: t("web.asset-types-copy.assetTypesCopy.saveField"),
  savingField: t("web.asset-types-copy.assetTypesCopy.savingField"),
  addingField: t("web.asset-types-copy.assetTypesCopy.addingField"),
  fixProblems: (n: number, adding: boolean) =>
    t("web.asset-types-copy.assetTypesCopy.fixProblems.5", {
      value:
        n === 1
          ? t("web.asset-types-copy.assetTypesCopy.fixProblems")
          : t("web.asset-types-copy.assetTypesCopy.fixProblems.2", {
              number: number(n),
            }),
      value2: adding
        ? t("web.asset-types-copy.assetTypesCopy.fixProblems.3")
        : t("web.asset-types-copy.assetTypesCopy.fixProblems.4"),
    }),
  problems: {
    nameBlank: t("web.asset-types-copy.assetTypesCopy.problems.nameBlank"),
    nameTaken: (name: string, type: string) =>
      t("web.asset-types-copy.assetTypesCopy.problems.nameTaken", {
        name,
        type,
        name2: name,
      }),
    choicesFew: t("web.asset-types-copy.assetTypesCopy.problems.choicesFew"),
    choicesRepeat: (label: string) =>
      t("web.asset-types-copy.assetTypesCopy.problems.choicesRepeat", {
        label,
      }),
  },
  summary: {
    name: t("web.asset-types-copy.assetTypesCopy.summary.name"),
    choices: t("web.asset-types-copy.assetTypesCopy.summary.choices"),
    unit: t("web.asset-types-copy.assetTypesCopy.summary.unit"),
  },

  removeTitle: (field: string, type: string) =>
    t("web.asset-types-copy.assetTypesCopy.removeTitle", { field, type }),
  removeIntro: (type: string, org: string) =>
    t("web.asset-types-copy.assetTypesCopy.removeIntro", { type, org }),
  removeCount: (used: number, total: number, type: string, field: string) =>
    t("web.asset-types-copy.assetTypesCopy.removeCount.3", {
      number: number(used),
      typeAssets: typeAssets(total, type),
      value:
        used === 1
          ? t("web.asset-types-copy.assetTypesCopy.removeCount")
          : t("web.asset-types-copy.assetTypesCopy.removeCount.2"),
      field,
    }),
  removeCountAll: (used: number, type: string, field: string) =>
    t("web.asset-types-copy.assetTypesCopy.removeCountAll.3", {
      typeAssets: typeAssets(used, type),
      value:
        used === 1
          ? t("web.asset-types-copy.assetTypesCopy.removeCountAll")
          : t("web.asset-types-copy.assetTypesCopy.removeCountAll.2"),
      field,
    }),
  removeNone: (type: string, field: string) =>
    t("web.asset-types-copy.assetTypesCopy.removeNone", { type, field }),
  removeNoneBody: t("web.asset-types-copy.assetTypesCopy.removeNoneBody"),
  removeMore: (n: number, type: string) =>
    t("web.asset-types-copy.assetTypesCopy.removeMore.3", {
      number: number(n),
      type,
      value:
        n === 1
          ? t("web.asset-types-copy.assetTypesCopy.removeMore")
          : t("web.asset-types-copy.assetTypesCopy.removeMore.2"),
    }),
  removeWhat: t("web.asset-types-copy.assetTypesCopy.removeWhat"),
  removeRuleForms: (field: string, type: string) =>
    t("web.asset-types-copy.assetTypesCopy.removeRuleForms", {
      field,
      type,
      type2: type,
    }),
  removeRuleKept: (used: number) =>
    t("web.asset-types-copy.assetTypesCopy.removeRuleKept", {
      assets: assets(used),
    }),
  removeRuleRetired: (type: string, field: string) =>
    t("web.asset-types-copy.assetTypesCopy.removeRuleRetired", { type, field }),
  keepField: t("web.asset-types-copy.assetTypesCopy.keepField"),
  removing: t("web.asset-types-copy.assetTypesCopy.removing"),

  defaultsDialogTitle: (type: string) =>
    t("web.asset-types-copy.assetTypesCopy.defaultsDialogTitle", { type }),
  defaultsDialogIntro: t(
    "web.asset-types-copy.assetTypesCopy.defaultsDialogIntro",
  ),
  defaultsInfo: (type: string, n: number) =>
    t("web.asset-types-copy.assetTypesCopy.defaultsInfo", {
      type,
      typeAssets: typeAssets(n, type),
    }),
  questions: {
    safety: t("web.asset-types-copy.assetTypesCopy.questions.safety"),
    production: t("web.asset-types-copy.assetTypesCopy.questions.production"),
    quality: t("web.asset-types-copy.assetTypesCopy.questions.quality"),
    repairCost: t("web.asset-types-copy.assetTypesCopy.questions.repairCost"),
  },
  answerAll: t("web.asset-types-copy.assetTypesCopy.answerAll"),
  saveDefaults: t("web.asset-types-copy.assetTypesCopy.saveDefaults"),
  savingDefaults: t("web.asset-types-copy.assetTypesCopy.savingDefaults"),
  answer: (question: string, n: number) => `${question}: ${n}`,

  newTitle: t("web.asset-types-copy.assetTypesCopy.newTitle"),
  newIntro: (org: string) =>
    t("web.asset-types-copy.assetTypesCopy.newIntro", { org }),
  typeName: t("web.asset-types-copy.assetTypesCopy.typeName"),
  typeNameHelp: (org: string) =>
    t("web.asset-types-copy.assetTypesCopy.typeNameHelp", { org }),
  startFields: t("web.asset-types-copy.assetTypesCopy.startFields"),
  startBlank: t("web.asset-types-copy.assetTypesCopy.startBlank"),
  copyFrom: (name: string, n: number) =>
    t("web.asset-types-copy.assetTypesCopy.copyFrom", {
      name,
      fields: fields(n),
    }),
  startFieldsHelp: t("web.asset-types-copy.assetTypesCopy.startFieldsHelp"),
  drawing: t("web.asset-types-copy.assetTypesCopy.drawing"),
  drawingsAvailable: (n: number) =>
    t("web.asset-types-copy.assetTypesCopy.drawingsAvailable", {
      number: number(n),
    }),
  noDrawing: t("web.asset-types-copy.assetTypesCopy.noDrawing"),
  noDrawingHelp: t("web.asset-types-copy.assetTypesCopy.noDrawingHelp"),
  newNotScoredTitle: t("web.asset-types-copy.assetTypesCopy.newNotScoredTitle"),
  newNotScoredBody: (name: string) =>
    t("web.asset-types-copy.assetTypesCopy.newNotScoredBody", { name }),
  newNotScoredUnnamed: t(
    "web.asset-types-copy.assetTypesCopy.newNotScoredUnnamed",
  ),
  createType: t("web.asset-types-copy.assetTypesCopy.createType"),
  creatingType: t("web.asset-types-copy.assetTypesCopy.creatingType"),
  typeProblems: {
    nameBlank: t("web.asset-types-copy.assetTypesCopy.typeProblems.nameBlank"),
    nameTaken: (name: string, org: string) =>
      t("web.asset-types-copy.assetTypesCopy.typeProblems.nameTaken", {
        name,
        org,
      }),
  },

  editTypeTitle: (type: string) =>
    t("web.asset-types-copy.assetTypesCopy.editTypeTitle", { type }),
  editTypeIntro: (org: string) =>
    t("web.asset-types-copy.assetTypesCopy.editTypeIntro", { org }),
  saveType: t("web.asset-types-copy.assetTypesCopy.saveType"),
  savingType: t("web.asset-types-copy.assetTypesCopy.savingType"),

  archiveTitle: (type: string) =>
    t("web.asset-types-copy.assetTypesCopy.archiveTitle", { type }),
  archiveIntro: t("web.asset-types-copy.assetTypesCopy.archiveIntro"),
  archiveCardTitle: (type: string, org: string) =>
    t("web.asset-types-copy.assetTypesCopy.archiveCardTitle", { type, org }),
  archiveCardBody: (type: string) =>
    t("web.asset-types-copy.assetTypesCopy.archiveCardBody", { type }),
  starterNever: t("web.asset-types-copy.assetTypesCopy.starterNever"),
  keepActive: t("web.asset-types-copy.assetTypesCopy.keepActive"),
  archiveType: t("web.asset-types-copy.assetTypesCopy.archiveType"),
  archiving: t("web.asset-types-copy.assetTypesCopy.archiving"),
  blockedTitle: (type: string) =>
    t("web.asset-types-copy.assetTypesCopy.blockedTitle", { type }),
  blockedIntro: t("web.asset-types-copy.assetTypesCopy.blockedIntro"),
  blockedCardTitle: (n: number, org: string, type: string) =>
    t("web.asset-types-copy.assetTypesCopy.blockedCardTitle", {
      assets: assets(n),
      org,
      type,
    }),
  blockedCardBody: (atSite: number, site: string) =>
    t("web.asset-types-copy.assetTypesCopy.blockedCardBody", {
      number: number(atSite),
      site,
    }),
  blockedGuide: (n: number, type: string) =>
    t("web.asset-types-copy.assetTypesCopy.blockedGuide.3", {
      value:
        n === 1
          ? t("web.asset-types-copy.assetTypesCopy.blockedGuide")
          : t("web.asset-types-copy.assetTypesCopy.blockedGuide.2", {
              number: number(n),
            }),
      type,
    }),
  starterNeverFull: t("web.asset-types-copy.assetTypesCopy.starterNeverFull"),
  nothingChanged: t("web.asset-types-copy.assetTypesCopy.nothingChanged"),

  toastAdded: (field: string, type: string) =>
    t("web.asset-types-copy.assetTypesCopy.toastAdded", { field, type }),
  toastSaved: (field: string) =>
    t("web.asset-types-copy.assetTypesCopy.toastSaved", { field }),
  toastRemoved: (field: string, type: string) =>
    t("web.asset-types-copy.assetTypesCopy.toastRemoved", { field, type }),
  toastMoved: (field: string) =>
    t("web.asset-types-copy.assetTypesCopy.toastMoved", { field }),
  toastDefaults: (type: string) =>
    t("web.asset-types-copy.assetTypesCopy.toastDefaults", { type }),
  toastCreated: (type: string) =>
    t("web.asset-types-copy.assetTypesCopy.toastCreated", { type }),
  toastTypeSaved: (type: string) =>
    t("web.asset-types-copy.assetTypesCopy.toastTypeSaved", { type }),
  toastArchived: (type: string) =>
    t("web.asset-types-copy.assetTypesCopy.toastArchived", { type }),
  toastRestored: (type: string) =>
    t("web.asset-types-copy.assetTypesCopy.toastRestored", { type }),

  saveLabels: {
    defaults: t("web.asset-types-copy.assetTypesCopy.saveLabels.defaults"),
    order: t("web.asset-types-copy.assetTypesCopy.saveLabels.order"),
    archive: t("web.asset-types-copy.assetTypesCopy.saveLabels.archive"),
    restore: t("web.asset-types-copy.assetTypesCopy.saveLabels.restore"),
  },

  activityActions: {
    created: t("web.asset-types-copy.assetTypesCopy.activityActions.created"),
    renamed: t("web.asset-types-copy.assetTypesCopy.activityActions.renamed"),
    drawing: t("web.asset-types-copy.assetTypesCopy.activityActions.drawing"),
    edited: t("web.asset-types-copy.assetTypesCopy.activityActions.edited"),
    defaults: t("web.asset-types-copy.assetTypesCopy.activityActions.defaults"),
    fieldAdded: (field: string) =>
      t("web.asset-types-copy.assetTypesCopy.activityActions.fieldAdded", {
        field,
      }),
    fieldEdited: (field: string) =>
      t("web.asset-types-copy.assetTypesCopy.activityActions.fieldEdited", {
        field,
      }),
    fieldsReordered: t(
      "web.asset-types-copy.assetTypesCopy.activityActions.fieldsReordered",
    ),
    fieldRemoved: (field: string) =>
      t("web.asset-types-copy.assetTypesCopy.activityActions.fieldRemoved", {
        field,
      }),
    archived: t("web.asset-types-copy.assetTypesCopy.activityActions.archived"),
    restored: t("web.asset-types-copy.assetTypesCopy.activityActions.restored"),
    defaultPmAdded: t(
      "web.asset-types-copy.assetTypesCopy.activityActions.defaultPmAdded",
    ),
    defaultPmEdited: t(
      "web.asset-types-copy.assetTypesCopy.activityActions.defaultPmEdited",
    ),
    defaultPmMoved: t(
      "web.asset-types-copy.assetTypesCopy.activityActions.defaultPmMoved",
    ),
    defaultPmRemoved: t(
      "web.asset-types-copy.assetTypesCopy.activityActions.defaultPmRemoved",
    ),
  },
  activityWho: (actor: string, when: string) => `${actor} · ${when}`,
  systemActor: t("web.asset-types-copy.assetTypesCopy.systemActor"),
  activityChange: (before: string, after: string) => `${before} → ${after}`,
  activityValuesKept: t(
    "web.asset-types-copy.assetTypesCopy.activityValuesKept",
  ),
  activityOrder: (names: readonly string[]) =>
    t("web.asset-types-copy.assetTypesCopy.activityOrder", {
      join: names.join(", "),
    }),
  activityField: {
    kind: (change: string) =>
      t("web.asset-types-copy.assetTypesCopy.activityField.kind", { change }),
    unit: (change: string) =>
      t("web.asset-types-copy.assetTypesCopy.activityField.unit", { change }),
    choices: (change: string) =>
      t("web.asset-types-copy.assetTypesCopy.activityField.choices", {
        change,
      }),
    none: t("web.asset-types-copy.assetTypesCopy.activityField.none"),
  },
} as const;
