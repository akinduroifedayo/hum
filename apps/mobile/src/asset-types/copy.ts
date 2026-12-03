const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

export const typesScreen = {
  title: "Asset types",
  back: "Manage",
  newType: "New asset type",
  find: "Find an asset type",
  clearSearch: "Clear search",
  all: "All",
  starter: "Starter",
  custom: "Custom",
  archived: "Archived",
  segment: (label: string, n: number) => `${label} · ${n}`,
  /** `Northfield Foods · 34 starter, 1 custom` */
  summary: (org: string, starter: number, custom: number) =>
    `${org} · ${starter} starter, ${custom} custom`,
  /** `4 fields · 142 assets · Custom` */
  rowLine: (fields: number, assets: number, custom: boolean) =>
    [plural(fields, "field"), plural(assets, "asset"), custom ? "Custom" : null]
      .filter(Boolean)
      .join(" · "),
  crit: (level: string) => `Crit ${level}`,
  notScored: "Not scored",
  readOnly: "Read-only · Company-level Manager or Admin can edit",
  showArchived: (n: number) => `Archived types · ${n}`,
  archivedHelp:
    "Archived types are hidden from lists and pickers. Nothing was deleted.",
  archivedBack: "Asset types",
  loading: "Loading…",
};

export const emptyTypes = {
  customTitle: "No custom asset types yet",
  customBody:
    "Custom types are shared across your organisation, alongside the 34 starter types.",
  browseStarter: (n: number) => `Browse ${n} starter types`,
  noMatchTitle: (query: string) => `No asset types match "${query}"`,
  noMatchBody: "Check the spelling, or reset the search.",
  resetSearch: "Reset search",
  newNamed: (query: string) => `New type "${query}"`,
  archivedTitle: "No archived types",
  archivedBody: "A custom type with no assets can be archived from its page.",
  firstTitle: "Asset types haven't loaded yet",
  firstBody:
    "Connect to the internet once to see your organisation's asset types on this phone.",
};

export const loadError = {
  title: "Couldn’t refresh.",
  body: "Showing what this phone saved.",
  action: "Try again",
};

export const noConnection = {
  title: "No connection.",
  body: "Asset types are read-only.",
};

export const typePage = {
  back: "Asset types",
  more: "More actions",
  details: "Details",
  activity: "Activity",
  activityCount: (n: number) => `Activity · ${n}`,
  starterType: "Starter type",
  customType: "Custom type",
  /** `Starter type · 142 assets at Dallas Plant 02` */
  subline: (starter: boolean, assets: number, site: string) =>
    `${starter ? "Starter type" : "Custom type"} · ${plural(assets, "asset")} at ${site}`,
  archivedSubline: (assets: number) =>
    `Custom type · ${plural(assets, "asset")} · Hidden from pickers`,
  archivedTag: "Archived",
  archivedTitle: (when: string, who: string | null) =>
    who ? `Archived on ${when} by ${who}` : `Archived on ${when}`,
  archivedBody:
    "Hidden from asset type lists and pickers. Nothing was deleted; bring it back any time.",
  archivedFoot: (type: string) =>
    `Read-only while archived. Bring ${type} back to edit its fields or use it on new assets.`,
  bringBack: "Bring back",
  extraFields: (type: string) => `${type} extra fields`,
  extraFieldsShort: "Extra fields",
  addField: "Add field",
  fieldsFootEdit:
    "Every asset also has Make, Model, Serial number and Installed. Tap a field to rename, reorder or remove it.",
  fieldsFoot: "Every asset also has Make, Model, Serial number and Installed.",
  noFields: "No extra fields yet.",
  /** `Number (mm) · Required` */
  fieldLine: (kind: string, unit: string | undefined, required: boolean) =>
    [unit ? `${kind} (${unit})` : kind, required ? "Required" : null]
      .filter(Boolean)
      .join(" · "),
  usage: (used: number, total: number) =>
    used > total ? String(used) : `${used} of ${total}`,
  usageSpoken: (used: number, total: number) =>
    used > total
      ? `${plural(used, "asset")} ${used === 1 ? "has" : "have"} a value`
      : `${used} of ${total} assets have a value`,
  criticalityGroup: "Default criticality",
  criticalityRow: "Default criticality",
  criticalityFoot: (type: string) =>
    `Used for new ${type} assets with no parent asset. Child assets start from their parent's answers.`,
  notScoredTitle: "No default criticality answers",
  notScoredBody: (type: string) =>
    `New ${type} assets with no parent asset start as Not scored and are treated as C for priority.`,
  editDefaults: "Edit defaults",
  setDefaults: "Set defaults",
  laterGroup: "Added in a later version",
  defaultPms: "Default PMs",
  spareParts: "Spare parts list",
  nothingYet: "Nothing yet",
  drawingGroup: "Line drawing",
  noDrawing: "No drawing · Uses SIG-02 fallback",
  chooseDrawing: "Choose drawing",
  changeDrawing: "Change",
  source: "Source",
  starterSource: "Built-in Hum library · Cannot be archived",
  scope: "Scope",
  scopeValue: (org: string) => `Shared across ${org}`,
  scopeEdit: "Company-level Manager or Admin can edit",
  assetsUsing: "Assets using this type",
  assetsUsingValue: (site: number, siteName: string, total: number) =>
    `${plural(site, "asset")} at ${siteName} · ${total} across all sites`,
  lastUpdated: "Last updated",
  editType: "Edit type",
  archive: "Archive",
  moveUp: "Move up",
  moveDown: "Move down",
  renameOrEdit: "Rename or edit",
  removeField: "Remove field",
  cancel: "Cancel",
  noActivity: "No changes yet.",
  pageOffline:
    "This type opens on this phone once it has been seen with a connection.",
  activityOffline:
    "Activity shows once this phone has opened the type with a connection.",
  removedGroup: "Removed fields",
  removedLine: (line: string, when: string, who: string) =>
    `${line} · Removed on ${when} by ${who}`,
  removedKept: (n: number) =>
    n === 0 ? "No saved values" : `${plural(n, "asset")} keep saved values`,
  removedFoot: (type: string) =>
    `Removed fields no longer show on ${type} forms. Assets with a saved value keep it read-only, in exports and in the audit trail.`,
  laterNote:
    "Default PMs and spare parts lists are added in a later version of Hum.",
  about: "About this type",
  moving: "Moving…",
};

export const criticality = {
  title: "Default criticality",
  save: "Save",
  /** `Production 4` */
  setter: (question: string, answer: number) => `${question} ${answer}`,
  setsLevel: "Sets the level",
  levelTitle: (level: string) => `Default Criticality ${level}`,
  levelBody: (question: string, answer: number) =>
    `Set by the highest answer: ${question} ${answer}. 5 is A, 4 is B, 3 is C, 1 or 2 is D.`,
  unsetTitle: "Not scored yet",
  unsetBody: "Answer all four questions to set a default level.",
  info: (type: string, n: number) =>
    `Default answers apply only to new ${type} assets that have no parent asset. Child assets start from their parent's answers. Existing ${plural(n, `${type} asset`)} keep the answers they already have.`,
  answer: (question: string, n: number) => `${question}, ${n}`,
  incomplete: "Answer all four questions.",
  /** `1 · No risk` */
  anchor: (n: number, text: string) => `${n} · ${text}`,
  /** The signed-off #53 questions behind each answer. */
  questions: {
    safety: "If it fails, could someone get hurt?",
    production: "If it stops, how much output is lost?",
    quality: "If it runs badly, does product quality suffer?",
    repairCost: "How costly is a repair or replacement?",
  },
};

export const fieldForm = {
  addTitle: "Add extra field",
  editTitle: "Rename or edit field",
  add: "Add",
  save: "Save",
  close: "Close",
  /** `Conveyor · Northfield Foods` */
  context: (type: string, org: string) => `${type} · ${org}`,
  name: "Field name",
  nameHelp: (type: string) => `Shown on ${type} assets, forms and exports.`,
  was: (old: string) => `Was "${old}"`,
  kind: "Field type",
  unit: "Unit",
  unitHelp: "Optional. For example mm, kW or psi.",
  choices: "Choices",
  choicesHelp: "Separate choices with commas.",
  choicesKept: "Existing choices keep their saved values when renamed.",
  choiceLabel: (n: number) => `Choice ${n}`,
  addChoice: "Add choice",
  removeChoice: (n: number) => `Remove choice ${n}`,
  moveChoice: (n: number, direction: "up" | "down") =>
    `Move choice ${n} ${direction}`,
  required: "Required on new assets",
  requiredHelp: (type: string) => `Asked when creating or editing a ${type}.`,
  locked: (n: number, type: string) =>
    `Locked because ${plural(n, `${type} asset`)} already ${n === 1 ? "has" : "have"} saved values here.`,
  impactAddTitle: (type: string, n: number) =>
    `What happens to existing ${type} assets (${n})`,
  impactAddOptional: (type: string, n: number, field: string) =>
    `Existing ${plural(n, `${type} asset`)} start with ${field} blank. Nothing else changes.`,
  impactAddRequired: (type: string, n: number, field: string) =>
    `Existing ${plural(n, `${type} asset`)} keep working with ${field} blank. People are asked to fill it in only when they edit one of those assets or add a new ${type}.`,
  impactEditTitle: "What happens to existing assets",
  impactEdit: (type: string, n: number, saved: number) =>
    `Renaming updates the label on all ${plural(n, `${type} asset`)} right away. All ${plural(saved, "saved value")} stay intact — nothing is cleared. The previous name stays in the audit trail.`,
  audit: "Goes in the audit trail.",
  thisField: "this field",
  errorSummary: (n: number) =>
    n === 1 ? "Fix 1 thing to save." : `Fix ${n} things to save.`,
  pickKind: "Field type",
};

export const removeField = {
  title: "Remove field",
  heading: (field: string, type: string) => `Remove "${field}" from ${type}?`,
  sub: (org: string) =>
    `Changes apply across ${org} and go in the audit trail.`,
  impact: (used: number, total: number, type: string) =>
    `${used > total ? plural(used, `${type} asset`) : `${used} of ${plural(total, `${type} asset`)}`} ${used === 1 ? "has" : "have"} a saved value`,
  none: (type: string) =>
    `No ${type} assets have a saved value for this field.`,
  more: (n: number, type: string) => `and ${n} more ${type} assets`,
  rulesTitle: "What happens to existing assets",
  ruleStops: (field: string, type: string) =>
    `${field} stops showing on ${type} forms and blank assets.`,
  ruleKept: (n: number) =>
    `On those ${plural(n, "asset")}, saved values stay read-only under Removed fields on the asset page, in exports and in the audit trail.`,
  ruleNothing: "Nothing is deleted. Retired assets stay untouched.",
  bullet: (rule: string) => `• ${rule}`,
  ruleReAdd:
    "Adding a field with the same name later starts it as a new field.",
  confirm: "Remove field",
  keep: "Keep field",
};

export const archiveType = {
  title: (type: string) => `Archive "${type}"?`,
  body: (type: string, org: string) =>
    `${type} has no assets across ${org}. Archiving hides ${type} from asset type lists and pickers. Its fields and audit trail stay in Hum, and a company-level Manager or Admin can bring it back any time. Nothing is deleted.`,
  keep: "Keep active",
  confirm: "Archive type",
  blockedTitle: (type: string) => `Can't archive "${type}"`,
  blockedBody: (n: number, org: string, type: string) =>
    `${plural(n, "asset")} at ${org} still use ${type}. Only a custom type with no assets can be archived. Change those assets to another type first.`,
  close: "Close",
};

export const newType = {
  title: "New asset type",
  editTitle: "Edit type",
  create: "Create",
  save: "Save",
  close: "Close",
  name: "Asset type name",
  namePlaceholder: "For example, Washdown station",
  nameHelp: (org: string) => `Shared across ${org}. Must be unique.`,
  fields: "Extra fields",
  startBlank: "Start blank",
  copyFrom: (type: string) => `Copy from ${type}`,
  pickCopy: "Copy extra fields from",
  drawing: "Line drawing",
  noDrawing: "No drawing (uses fallback)",
  criticalityNote:
    "Default criticality starts as Not scored. Set it on the type page.",
  audit: "Goes in the audit trail.",
};

export const saveError = {
  conflict:
    "Someone else changed this type a moment ago. Hum loaded their version; check it and try again.",
  noConnection: "No connection. Changing a type needs a connection.",
  tryAgain: "Try again",
};

export const activity = {
  created: (n: number) => `Started with ${plural(n, "extra field")}`,
  added: (field: string) => `Added field "${field}"`,
  removed: (field: string) => `Removed field "${field}" · Saved values kept`,
  renamed: (from: string, to: string) => `Renamed field "${from}" → "${to}"`,
  required: (field: string, required: boolean) =>
    `"${field}" is now ${required ? "required" : "optional"} on new assets`,
  unit: (field: string, from: string, to: string) =>
    `"${field}" unit: ${from || "none"} → ${to || "none"}`,
  kind: (field: string, from: string, to: string) =>
    `"${field}" type: ${from} → ${to}`,
  choices: (field: string) => `Changed the choices on "${field}"`,
  order: (names: readonly string[]) => `New order: ${names.join(", ")}`,
  name: (from: string, to: string) => `Name: "${from}" → "${to}"`,
  drawing: (from: string, to: string) => `Line drawing: ${from} → ${to}`,
  defaults: (from: string, to: string) =>
    `Default criticality: ${from} → ${to}`,
  /** `2 Dec 2026 · Priya Natarajan` */
  meta: (when: string, who: string) => `${when} · ${who}`,
};
