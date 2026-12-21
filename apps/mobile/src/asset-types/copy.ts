import { t } from "@hum/i18n/mobile";

const plural = (
  n: number,
  one: string,
  many = t("mobile.asset-types.copy.plural", { one }),
) => `${n} ${n === 1 ? one : many}`;

export const typesScreen = {
  title: t("mobile.asset-types.copy.typesScreen.title"),
  back: t("mobile.asset-types.copy.typesScreen.back"),
  newType: t("mobile.asset-types.copy.typesScreen.newType"),
  mostUsed: t("mobile.asset-types.copy.typesScreen.mostUsed"),
  find: t("mobile.asset-types.copy.typesScreen.find.summary"),
  clearSearch: t("mobile.asset-types.copy.typesScreen.clearSearch"),
  all: t("mobile.asset-types.copy.typesScreen.all"),
  starter: t("mobile.asset-types.copy.typesScreen.starter"),
  custom: t("mobile.asset-types.copy.typesScreen.custom"),
  archived: t("mobile.asset-types.copy.typesScreen.archived"),
  segment: (label: string, n: number) => `${label} · ${n}`,
  /** `Northfield Foods · 34 starter, 1 custom` */
  summary: (org: string, starter: number, custom: number) =>
    t("mobile.asset-types.copy.typesScreen.summary", { org, starter, custom }),
  /** `4 fields · 142 assets · Custom` */
  rowLine: (fields: number, assets: number, custom: boolean) =>
    [
      plural(fields, t("mobile.asset-types.copy.typesScreen.rowLine")),
      plural(assets, t("mobile.asset-types.copy.typesScreen.rowLine.2")),
      custom ? t("mobile.asset-types.copy.typesScreen.rowLine.3") : null,
    ]
      .filter(Boolean)
      .join(" · "),
  crit: (level: string) =>
    t("mobile.asset-types.copy.typesScreen.crit", { level }),
  notScored: t("mobile.asset-types.copy.typesScreen.notScored"),
  readOnly: t("mobile.asset-types.copy.typesScreen.readOnly"),
  showArchived: (n: number) =>
    t("mobile.asset-types.copy.typesScreen.showArchived", { n }),
  archivedHelp: t("mobile.asset-types.copy.typesScreen.archivedHelp"),
  archivedBack: t("mobile.asset-types.copy.typesScreen.archivedBack"),
  loading: t("mobile.asset-types.copy.typesScreen.loading"),
};

export const emptyTypes = {
  customTitle: t("mobile.asset-types.copy.emptyTypes.customTitle"),
  customBody: t("mobile.asset-types.copy.emptyTypes.customBody"),
  browseStarter: (n: number) =>
    t("mobile.asset-types.copy.emptyTypes.browseStarter", { n }),
  noMatchTitle: (query: string) =>
    t("mobile.asset-types.copy.emptyTypes.noMatchTitle", { query }),
  noMatchBody: t("mobile.asset-types.copy.emptyTypes.noMatchBody"),
  resetSearch: t("mobile.asset-types.copy.emptyTypes.resetSearch"),
  newNamed: (query: string) =>
    t("mobile.asset-types.copy.emptyTypes.newNamed", { query }),
  archivedTitle: t("mobile.asset-types.copy.emptyTypes.archivedTitle"),
  archivedBody: t("mobile.asset-types.copy.emptyTypes.archivedBody"),
  firstTitle: t("mobile.asset-types.copy.emptyTypes.firstTitle"),
  firstBody: t("mobile.asset-types.copy.emptyTypes.firstBody"),
};

export const loadError = {
  title: t("mobile.asset-types.copy.loadError.title"),
  body: t("mobile.asset-types.copy.loadError.body"),
  action: t("mobile.asset-types.copy.loadError.action"),
};

export const noConnection = {
  title: t("mobile.asset-types.copy.noConnection.title"),
  body: t("mobile.asset-types.copy.noConnection.body"),
};

export const typePage = {
  back: t("mobile.asset-types.copy.typePage.back"),
  more: t("mobile.asset-types.copy.typePage.more"),
  details: t("mobile.asset-types.copy.typePage.details"),
  activity: t("mobile.asset-types.copy.typePage.activity"),
  activityCount: (n: number) =>
    t("mobile.asset-types.copy.typePage.activityCount", {
      toLocaleString: n.toLocaleString("en-US"),
    }),
  starterType: t("mobile.asset-types.copy.typePage.starterType"),
  customType: t("mobile.asset-types.copy.typePage.customType"),
  /** `Starter type · 142 assets at Dallas Plant 02` */
  subline: (starter: boolean, assets: number, site: string) =>
    t("mobile.asset-types.copy.typePage.subline.4", {
      value: starter
        ? t("mobile.asset-types.copy.typePage.subline")
        : t("mobile.asset-types.copy.typePage.subline.2"),
      plural: plural(assets, t("mobile.asset-types.copy.typePage.subline.3")),
      site,
    }),
  archivedSubline: (assets: number) =>
    t("mobile.asset-types.copy.typePage.archivedSubline.2", {
      plural: plural(
        assets,
        t("mobile.asset-types.copy.typePage.archivedSubline"),
      ),
    }),
  archivedTag: t("mobile.asset-types.copy.typePage.archivedTag"),
  archivedTitle: (when: string, who: string | null) =>
    who
      ? t("mobile.asset-types.copy.typePage.archivedTitle", { when, who })
      : t("mobile.asset-types.copy.typePage.archivedTitle.2", { when }),
  archivedBody: t("mobile.asset-types.copy.typePage.archivedBody"),
  archivedFoot: (type: string) =>
    t("mobile.asset-types.copy.typePage.archivedFoot", { type }),
  bringBack: t("mobile.asset-types.copy.typePage.bringBack"),
  extraFields: (type: string) =>
    t("mobile.asset-types.copy.typePage.extraFields", { type }),
  extraFieldsShort: t("mobile.asset-types.copy.typePage.extraFieldsShort"),
  addField: t("mobile.asset-types.copy.typePage.addField"),
  fieldsFootEdit: t("mobile.asset-types.copy.typePage.fieldsFootEdit"),
  fieldsFoot: t("mobile.asset-types.copy.typePage.fieldsFoot"),
  noFields: t("mobile.asset-types.copy.typePage.noFields"),
  /** `Number (mm) · Required` */
  fieldLine: (kind: string, unit: string | undefined, required: boolean) =>
    [
      unit ? `${kind} (${unit})` : kind,
      required ? t("mobile.asset-types.copy.typePage.fieldLine") : null,
    ]
      .filter(Boolean)
      .join(" · "),
  usage: (used: number, total: number) =>
    used > total
      ? String(used)
      : t("mobile.asset-types.copy.typePage.usage", { used, total }),
  usageSpoken: (used: number, total: number) =>
    used > total
      ? t("mobile.asset-types.copy.typePage.usageSpoken.4", {
          plural: plural(
            used,
            t("mobile.asset-types.copy.typePage.usageSpoken"),
          ),
          value:
            used === 1
              ? t("mobile.asset-types.copy.typePage.usageSpoken.2")
              : t("mobile.asset-types.copy.typePage.usageSpoken.3"),
        })
      : t("mobile.asset-types.copy.typePage.usageSpoken.5", { used, total }),
  criticalityGroup: t("mobile.asset-types.copy.typePage.criticalityGroup"),
  criticalityRow: t("mobile.asset-types.copy.typePage.criticalityRow"),
  criticalityAnswers: t("mobile.asset-types.copy.typePage.criticalityAnswers"),
  criticalityFoot: (type: string) =>
    t("mobile.asset-types.copy.typePage.criticalityFoot", { type }),
  notScoredTitle: t("mobile.asset-types.copy.typePage.notScoredTitle"),
  notScoredBody: (type: string) =>
    t("mobile.asset-types.copy.typePage.notScoredBody", { type }),
  editDefaults: t("mobile.asset-types.copy.typePage.editDefaults"),
  setDefaults: t("mobile.asset-types.copy.typePage.setDefaults"),
  spareParts: t("mobile.asset-types.copy.typePage.spareParts"),
  laterParts: t("mobile.asset-types.copy.typePage.laterParts"),
  drawingGroup: t("mobile.asset-types.copy.typePage.drawingGroup"),
  noDrawing: t("mobile.asset-types.copy.typePage.noDrawing"),
  chooseDrawing: t("mobile.asset-types.copy.typePage.chooseDrawing"),
  changeDrawing: t("mobile.asset-types.copy.typePage.changeDrawing"),
  source: t("mobile.asset-types.copy.typePage.source"),
  starterSource: t("mobile.asset-types.copy.typePage.starterSource"),
  scope: t("mobile.asset-types.copy.typePage.scope"),
  scopeValue: (org: string) =>
    t("mobile.asset-types.copy.typePage.scopeValue", { org }),
  scopeEdit: t("mobile.asset-types.copy.typePage.scopeEdit"),
  assetsUsing: t("mobile.asset-types.copy.typePage.assetsUsing"),
  assetsUsingValue: (site: number, siteName: string, total: number) =>
    t("mobile.asset-types.copy.typePage.assetsUsingValue.2", {
      plural: plural(
        site,
        t("mobile.asset-types.copy.typePage.assetsUsingValue"),
      ),
      siteName,
      total,
    }),
  lastUpdated: t("mobile.asset-types.copy.typePage.lastUpdated"),
  editType: t("mobile.asset-types.copy.typePage.editType"),
  archive: t("mobile.asset-types.copy.typePage.archive"),
  moveUp: t("mobile.asset-types.copy.typePage.moveUp"),
  moveDown: t("mobile.asset-types.copy.typePage.moveDown"),
  renameOrEdit: t("mobile.asset-types.copy.typePage.renameOrEdit"),
  removeField: t("mobile.asset-types.copy.typePage.removeField"),
  cancel: t("mobile.asset-types.copy.typePage.cancel"),
  noActivity: t("mobile.asset-types.copy.typePage.noActivity"),
  pageOffline: t("mobile.asset-types.copy.typePage.pageOffline"),
  activityOffline: t("mobile.asset-types.copy.typePage.activityOffline"),
  removedGroup: t("mobile.asset-types.copy.typePage.removedGroup"),
  removedLine: (line: string, when: string, who: string) =>
    t("mobile.asset-types.copy.typePage.removedLine", { line, when, who }),
  removedKept: (n: number) =>
    n === 0
      ? t("mobile.asset-types.copy.typePage.removedKept")
      : t("mobile.asset-types.copy.typePage.removedKept.3", {
          plural: plural(
            n,
            t("mobile.asset-types.copy.typePage.removedKept.2"),
          ),
        }),
  removedFoot: (type: string) =>
    t("mobile.asset-types.copy.typePage.removedFoot", { type }),
  about: t("mobile.asset-types.copy.typePage.about"),
  moving: t("mobile.asset-types.copy.typePage.moving"),
};

export const defaultPmsCopy = {
  tapToRead: t("mobile.asset-types.copy.defaultPms.tapToRead"),
  remove: t("mobile.asset-types.copy.defaultPms.remove"),
  save: t("mobile.asset-types.copy.defaultPms.save"),
  newPm: t("mobile.asset-types.copy.defaultPms.newPm"),
  goneTitle: t("mobile.asset-types.copy.defaultPms.goneTitle"),
  goneBody: t("mobile.asset-types.copy.defaultPms.goneBody"),
  assetNone: t("mobile.asset-types.copy.defaultPms.assetNone"),
};

export const criticality = {
  title: t("mobile.asset-types.copy.criticality.title"),
  save: t("mobile.asset-types.copy.criticality.save"),
  /** `Production 4` */
  setter: (question: string, answer: number) => `${question} ${answer}`,
  score: (label: string, score: number) =>
    t("mobile.asset-types.copy.criticality.score", { label, score }),
  setsLevel: t("mobile.asset-types.copy.criticality.setsLevel"),
  levelTitle: (level: string) =>
    t("mobile.asset-types.copy.criticality.levelTitle", { level }),
  levelBody: (question: string, answer: number) =>
    t("mobile.asset-types.copy.criticality.levelBody", { question, answer }),
  unsetTitle: t("mobile.asset-types.copy.criticality.unsetTitle"),
  unsetBody: t("mobile.asset-types.copy.criticality.unsetBody"),
  info: (type: string, n: number) =>
    t("mobile.asset-types.copy.criticality.info.2", {
      type,
      plural: plural(
        n,
        t("mobile.asset-types.copy.criticality.info", { type }),
      ),
    }),
  answer: (question: string, n: number) => `${question}, ${n}`,
  incomplete: t("mobile.asset-types.copy.criticality.incomplete"),
  /** `1 · No risk` */
  anchor: (n: number, text: string) => `${n} · ${text}`,
  /** The signed-off #53 questions behind each answer. */
  questions: {
    safety: t("mobile.asset-types.copy.criticality.questions.safety"),
    production: t("mobile.asset-types.copy.criticality.questions.production"),
    quality: t("mobile.asset-types.copy.criticality.questions.quality"),
    repairCost: t("mobile.asset-types.copy.criticality.questions.repairCost"),
  },
};

export const fieldForm = {
  addTitle: t("mobile.asset-types.copy.fieldForm.addTitle"),
  editTitle: t("mobile.asset-types.copy.fieldForm.editTitle"),
  add: t("mobile.asset-types.copy.fieldForm.add"),
  save: t("mobile.asset-types.copy.fieldForm.save"),
  close: t("mobile.asset-types.copy.fieldForm.close"),
  /** `Conveyor · Northfield Foods` */
  context: (type: string, org: string) => `${type} · ${org}`,
  name: t("mobile.asset-types.copy.fieldForm.name"),
  nameHelp: (type: string) =>
    t("mobile.asset-types.copy.fieldForm.nameHelp", { type }),
  was: (old: string) => t("mobile.asset-types.copy.fieldForm.was", { old }),
  kind: t("mobile.asset-types.copy.fieldForm.kind"),
  unit: t("mobile.asset-types.copy.fieldForm.unit"),
  unitHelp: t("mobile.asset-types.copy.fieldForm.unitHelp"),
  choices: t("mobile.asset-types.copy.fieldForm.choices"),
  choicesHelp: t("mobile.asset-types.copy.fieldForm.choicesHelp"),
  choicesKept: t("mobile.asset-types.copy.fieldForm.choicesKept"),
  choiceLabel: (n: number) =>
    t("mobile.asset-types.copy.fieldForm.choiceLabel", { n }),
  addChoice: t("mobile.asset-types.copy.fieldForm.addChoice"),
  removeChoice: (n: number) =>
    t("mobile.asset-types.copy.fieldForm.removeChoice", { n }),
  moveChoice: (n: number, direction: "up" | "down") =>
    t("mobile.asset-types.copy.fieldForm.moveChoice", { n, direction }),
  required: t("mobile.asset-types.copy.fieldForm.required"),
  requiredHelp: (type: string) =>
    t("mobile.asset-types.copy.fieldForm.requiredHelp", { type }),
  locked: (n: number, type: string) =>
    t("mobile.asset-types.copy.fieldForm.locked.4", {
      plural: plural(
        n,
        t("mobile.asset-types.copy.fieldForm.locked", { type }),
      ),
      value:
        n === 1
          ? t("mobile.asset-types.copy.fieldForm.locked.2")
          : t("mobile.asset-types.copy.fieldForm.locked.3"),
    }),
  impactAddTitle: (type: string, n: number) =>
    t("mobile.asset-types.copy.fieldForm.impactAddTitle", { type, n }),
  impactAddOptional: (type: string, n: number, field: string) =>
    t("mobile.asset-types.copy.fieldForm.impactAddOptional.2", {
      plural: plural(
        n,
        t("mobile.asset-types.copy.fieldForm.impactAddOptional", { type }),
      ),
      field,
    }),
  impactAddRequired: (type: string, n: number, field: string) =>
    t("mobile.asset-types.copy.fieldForm.impactAddRequired.2", {
      plural: plural(
        n,
        t("mobile.asset-types.copy.fieldForm.impactAddRequired", { type }),
      ),
      field,
      type,
    }),
  impactEditTitle: t("mobile.asset-types.copy.fieldForm.impactEditTitle"),
  impactEdit: (type: string, n: number, saved: number) =>
    t("mobile.asset-types.copy.fieldForm.impactEdit.3", {
      plural: plural(
        n,
        t("mobile.asset-types.copy.fieldForm.impactEdit", { type }),
      ),
      plural2: plural(
        saved,
        t("mobile.asset-types.copy.fieldForm.impactEdit.2"),
      ),
    }),
  audit: t("mobile.asset-types.copy.fieldForm.audit"),
  thisField: t("mobile.asset-types.copy.fieldForm.thisField"),
  errorSummary: (n: number) =>
    n === 1
      ? t("mobile.asset-types.copy.fieldForm.errorSummary")
      : t("mobile.asset-types.copy.fieldForm.errorSummary.2", { n }),
  pickKind: t("mobile.asset-types.copy.fieldForm.pickKind"),
};

export const removeField = {
  title: t("mobile.asset-types.copy.removeField.title"),
  heading: (field: string, type: string) =>
    t("mobile.asset-types.copy.removeField.heading", { field, type }),
  sub: (org: string) => t("mobile.asset-types.copy.removeField.sub", { org }),
  impact: (used: number, total: number, type: string) =>
    t("mobile.asset-types.copy.removeField.impact.5", {
      value:
        used > total
          ? plural(
              used,
              t("mobile.asset-types.copy.removeField.impact", { type }),
            )
          : t("mobile.asset-types.copy.removeField.impact.2", {
              used,
              plural: plural(
                total,
                t("mobile.asset-types.copy.removeField.impact", { type }),
              ),
            }),
      value2:
        used === 1
          ? t("mobile.asset-types.copy.removeField.impact.3")
          : t("mobile.asset-types.copy.removeField.impact.4"),
    }),
  none: (type: string) =>
    t("mobile.asset-types.copy.removeField.none", { type }),
  more: (n: number, type: string) =>
    t("mobile.asset-types.copy.removeField.more", { n, type }),
  rulesTitle: t("mobile.asset-types.copy.removeField.rulesTitle"),
  ruleStops: (field: string, type: string) =>
    t("mobile.asset-types.copy.removeField.ruleStops", { field, type }),
  ruleKept: (n: number) =>
    t("mobile.asset-types.copy.removeField.ruleKept.2", {
      plural: plural(n, t("mobile.asset-types.copy.removeField.ruleKept")),
    }),
  ruleNothing: t("mobile.asset-types.copy.removeField.ruleNothing"),
  bullet: (rule: string) => `• ${rule}`,
  ruleReAdd: t("mobile.asset-types.copy.removeField.ruleReAdd"),
  confirm: t("mobile.asset-types.copy.removeField.confirm"),
  keep: t("mobile.asset-types.copy.removeField.keep"),
};

export const archiveType = {
  title: (type: string) =>
    t("mobile.asset-types.copy.archiveType.title", { type }),
  body: (type: string, org: string) =>
    t("mobile.asset-types.copy.archiveType.body", { type, org, type2: type }),
  keep: t("mobile.asset-types.copy.archiveType.keep"),
  confirm: t("mobile.asset-types.copy.archiveType.confirm"),
  blockedTitle: (type: string) =>
    t("mobile.asset-types.copy.archiveType.blockedTitle", { type }),
  blockedBody: (n: number, org: string, type: string) =>
    t("mobile.asset-types.copy.archiveType.blockedBody.2", {
      plural: plural(n, t("mobile.asset-types.copy.archiveType.blockedBody")),
      org,
      type,
    }),
  close: t("mobile.asset-types.copy.archiveType.close"),
};

export const newType = {
  title: t("mobile.asset-types.copy.newType.title"),
  editTitle: t("mobile.asset-types.copy.newType.editTitle"),
  create: t("mobile.asset-types.copy.newType.create"),
  save: t("mobile.asset-types.copy.newType.save"),
  close: t("mobile.asset-types.copy.newType.close"),
  name: t("mobile.asset-types.copy.newType.name"),
  namePlaceholder: t("mobile.asset-types.copy.newType.namePlaceholder"),
  nameHelp: (org: string) =>
    t("mobile.asset-types.copy.newType.nameHelp", { org }),
  fields: t("mobile.asset-types.copy.newType.fields"),
  startBlank: t("mobile.asset-types.copy.newType.startBlank"),
  copyFrom: (type: string) =>
    t("mobile.asset-types.copy.newType.copyFrom", { type }),
  pickCopy: t("mobile.asset-types.copy.newType.pickCopy"),
  drawing: t("mobile.asset-types.copy.newType.drawing"),
  noDrawing: t("mobile.asset-types.copy.newType.noDrawing"),
  criticalityNote: t("mobile.asset-types.copy.newType.criticalityNote"),
  audit: t("mobile.asset-types.copy.newType.audit"),
};

export const saveError = {
  conflict: t("mobile.asset-types.copy.saveError.conflict"),
  noConnection: t("mobile.asset-types.copy.saveError.noConnection"),
  tryAgain: t("mobile.asset-types.copy.saveError.tryAgain"),
};

export const activity = {
  created: (n: number) =>
    t("mobile.asset-types.copy.activity.created.2", {
      plural: plural(n, t("mobile.asset-types.copy.activity.created")),
    }),
  added: (field: string) =>
    t("mobile.asset-types.copy.activity.added", { field }),
  removed: (field: string) =>
    t("mobile.asset-types.copy.activity.removed", { field }),
  renamed: (from: string, to: string) =>
    t("mobile.asset-types.copy.activity.renamed", { from, to }),
  required: (field: string, required: boolean) =>
    t("mobile.asset-types.copy.activity.required.3", {
      field,
      value: required
        ? t("mobile.asset-types.copy.activity.required")
        : t("mobile.asset-types.copy.activity.required.2"),
    }),
  unit: (field: string, from: string, to: string) =>
    t("mobile.asset-types.copy.activity.unit.2", {
      field,
      value: from || t("mobile.asset-types.copy.activity.unit"),
      value2: to || t("mobile.asset-types.copy.activity.unit"),
    }),
  kind: (field: string, from: string, to: string) =>
    t("mobile.asset-types.copy.activity.kind", { field, from, to }),
  choices: (field: string) =>
    t("mobile.asset-types.copy.activity.choices", { field }),
  order: (names: readonly string[]) =>
    t("mobile.asset-types.copy.activity.order", { join: names.join(", ") }),
  name: (from: string, to: string) =>
    t("mobile.asset-types.copy.activity.name", { from, to }),
  drawing: (from: string, to: string) =>
    t("mobile.asset-types.copy.activity.drawing", { from, to }),
  defaults: (from: string, to: string) =>
    t("mobile.asset-types.copy.activity.defaults", { from, to }),
  /** `2 Dec 2026 · Priya Natarajan` */
  meta: (when: string, who: string) => `${when} · ${who}`,
};
