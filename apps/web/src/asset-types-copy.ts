const number = (n: number) => n.toLocaleString("en-US");

const assets = (n: number) => `${number(n)} ${n === 1 ? "asset" : "assets"}`;

const fields = (n: number) =>
  `${number(n)} extra ${n === 1 ? "field" : "fields"}`;

const typeAssets = (n: number, type: string) =>
  `${number(n)} ${type} ${n === 1 ? "asset" : "assets"}`;

const types = (n: number) => `${number(n)} ${n === 1 ? "type" : "types"}`;

const checkNetwork = "Check your connection and try again.";

/** Every word the web Asset types screens show (#69, DESIGN.md #54). */
export const assetTypesCopy = {
  number,
  assets,
  manage: "Manage",
  assetTypes: "Asset types",
  custom: "Custom",
  starter: "Starter",
  all: "All",
  archived: "Archived",
  filterLabel: "Show asset types",
  findLabel: "Find an asset type",
  typesButton: "Types",
  openTypes: "Open the asset types list",
  closeTypes: "Close the asset types list",
  typesLabel: "Asset types",
  breadcrumb: "Breadcrumb",
  typeCount: types,
  footCount: (all: number, starter: number) =>
    `${types(all)} · ${number(starter)} starter`,
  archivedGroup: (n: number) => `Archived · ${number(n)}`,
  rowCount: (n: number, site: string) => `${assets(n)} at ${site}`,
  loading: "Loading asset types",

  noMatches: (query: string) => `No asset types match “${query}”`,
  noMatchesHint: (starter: number) =>
    `Search checks all ${number(starter)} starter types and your custom types by name.`,
  resetSearch: "Reset search",
  newTypeNamed: (query: string) => `New type “${query}”`,
  noCustomTitle: "No custom asset types yet",
  noCustomBody: (starter: number) =>
    `Hum ships with ${number(starter)} starter types. Add a custom type when your plant runs assets with their own fields or default criticality.`,
  browseStarter: (starter: number) => `Browse ${number(starter)} starter types`,

  archive: "Archive",
  editType: "Edit type",
  newAssetType: "New asset type",
  bringBack: "Bring back",
  bringingBack: "Bringing back…",

  starterType: "Starter type",
  customType: "Custom type",
  subtitle: (starter: boolean, org: string, count: number, site: string) =>
    `${starter ? "Starter" : "Custom"} type · Shared across ${org} · ${assets(count)} at ${site}`,
  archivedChip: "Archived · Hidden from pickers",
  fieldsChip: fields,
  fallbackChip: "Fallback drawing · No custom drawing",
  notScored: "Not scored",
  treatedAsC: "Treated as C until scored",
  crit: (level: string) => `Crit ${level}`,
  setsLevel: (question: string, answer: number) =>
    `${question} ${answer} sets the level`,
  readOnly: "Read-only · Company-level Manager or Admin can edit",
  archivedTitle: (when: string, by: string | null) =>
    by ? `Archived on ${when} by ${by}` : `Archived on ${when}`,
  archivedBody: (name: string) =>
    `${name} is hidden from asset type lists and pickers. Its fields and audit trail stay in Hum; nothing was deleted.`,
  archivedBodyEditable: (name: string) =>
    `${name} is hidden from asset type lists and pickers. Its fields and audit trail stay in Hum; nothing was deleted. Bring it back any time to use it again.`,

  extraFields: "Extra fields",
  addField: "Add field",
  extraFieldsNote: (name: string) =>
    `Shown on every ${name} asset alongside the standard fields every asset has (Make, Model, Serial number, Installed).`,
  noFields: (name: string) =>
    `${name} has no extra fields yet. Its assets have only the standard fields.`,
  columns: {
    name: "Field name",
    kind: "Type",
    unit: "Unit",
    required: "Required",
    usedOn: "Used on",
  },
  required: "Required",
  optional: "Optional",
  usedOn: (used: number, total: number) =>
    `${number(used)} of ${number(total)}`,
  fieldActions: (name: string) => `Actions for ${name}`,
  renameOrEdit: "Rename or edit",
  moveUp: "Move up",
  moveDown: "Move down",
  removeField: "Remove field",
  choicesList: (labels: readonly string[]) => labels.join(", "),

  removedFields: "Removed fields",
  removedNote:
    "No longer on forms. Assets that saved a value keep it read-only on the asset page, in exports and in the audit trail.",
  removedOn: (when: string, by: string) => `Removed on ${when} by ${by}`,
  valuesKept: (n: number) =>
    n === 0
      ? "No saved values"
      : `${number(n)} saved ${n === 1 ? "value" : "values"} kept`,

  defaultsTitle: "Default criticality answers",
  editDefaults: "Edit defaults",
  defaultsNote: (name: string) =>
    `Used when a new ${name} has no parent asset. Child assets start from their parent’s answers instead.`,
  levelTitle: (level: string) => `Default Criticality ${level}`,
  levelBody: (question: string, answer: number) =>
    `Set by the highest answer: ${question} ${answer}. 5 is A, 4 is B, 3 is C, 1 or 2 is D.`,
  levelSetsTag: "Sets the level",
  outOfFive: "/ 5",
  noDefaultsTitle: "No default criticality answers",
  noDefaultsBody: (name: string) =>
    `New ${name} assets with no parent asset start as Not scored and are treated as C for priority.`,

  laterTitle: "Default PMs and spare parts list",
  defaultPms: "Default PMs",
  spareParts: "Spare parts list",
  nothingYet: "Nothing yet",
  laterNote: (name: string) =>
    `Default PMs and spare parts lists are added in a later version of Hum. They will apply to new ${name} assets.`,

  details: "Details",
  activity: "Activity",
  activityCount: (n: number) => `Activity · ${number(n)}`,
  railLabel: (name: string) => `${name} details and activity`,
  railTabs: "Details or activity",
  source: "Source",
  builtIn: "Built-in Hum library · Cannot be archived",
  addedBy: (name: string) => `Added by ${name}`,
  canBringBack: "Archived · Can be brought back",
  lineDrawing: "Line drawing",
  change: "Change",
  chooseDrawing: "Choose drawing",
  drawingName: (name: string) => `${name} · SIG-02`,
  drawingNote: "Orthographic CAD line · 1.4px",
  fallbackName: "Fallback (no drawing)",
  fallbackNote: "Shown until you pick a drawing",
  scope: "Scope",
  sharedAcross: (org: string) => `Shared across ${org}`,
  whoEdits: "Company-level Manager or Admin can edit",
  assetsUsing: "Assets using this type",
  atSite: (site: string) => `at ${site}`,
  acrossSites: (n: number) => `${number(n)} across all sites`,
  requiredCount: (n: number) => `(${number(n)} required)`,
  defaultCriticality: "Default criticality",
  edit: "Edit",
  lastUpdated: "Last updated",
  updated: (when: string, by: string | null) => (by ? `${when} · ${by}` : when),
  noActivity: "No changes yet.",
  activityLoading: "Loading activity",
  activityFailed: "Couldn’t load activity.",

  offlineTitle: "No connection · Asset types are read-only",
  offlineBody:
    "Asset types need a connection to change. You can browse saved types and their fields while offline. Changes to assets and locations still queue.",
  savedCopy: "Couldn’t refresh asset types",
  savedCopyBody:
    "Showing what this browser saved. Try again when you’re back online.",
  loadFailedTitle: "Couldn’t load asset types",
  loadNoConnection:
    "Asset types need a connection the first time they load in this browser. Check Wi-Fi or the network, then try again.",
  serverErrorBody: "Hum couldn’t answer just now. Try again in a moment.",
  tryAgain: "Try again",
  saveFailedTitle: (what: string, type: string) =>
    `Couldn’t save “${what}” to ${type}`,
  saveFailedBody: `Your change wasn’t saved. ${checkNetwork}`,
  conflictTitle: (type: string) => `${type} changed while you were editing`,
  conflictBody:
    "Someone else saved a change first. You’re now seeing the latest version, so check it and make your change again.",
  refusedTitle: "Only a company-level Manager or Admin can change asset types",
  refusedBody: "Nothing was saved. Asset types are read-only for you.",
  goneTitle: "This asset type is no longer available",
  goneBody:
    "It may have been archived or removed. The list now shows the latest.",
  ok: "OK",
  dismiss: "Dismiss",

  close: "Close",
  cancel: "Cancel",
  auditFoot: "Goes in the audit trail.",
  changesAuditFoot: "Changes go in the audit trail.",
  noConnectionNote: "No connection. Asset types need a connection to change.",
  serverErrorNote: "Hum couldn’t save this just now. Try again in a moment.",

  addTitle: (type: string) => `Add extra field · ${type}`,
  addIntro: (type: string) =>
    `Extra fields show on every ${type} asset and form.`,
  editTitle: (type: string) => `Rename or edit field · ${type}`,
  editIntro: (type: string, org: string) =>
    `Changes apply to every ${type} asset across ${org}.`,
  fieldName: "Field name",
  fieldNameHelp: (type: string) =>
    `Shown on ${type} assets, forms and exports.`,
  was: (name: string) => `Was “${name}”.`,
  fieldType: "Field type",
  lockedKind: (n: number, type: string) =>
    `Locked because ${typeAssets(n, type)} already ${n === 1 ? "has a saved value" : "have saved values"} here.`,
  unit: "Unit (optional)",
  unitHelp:
    "Shown after the number on assets and forms. Existing values keep their numbers.",
  choices: "Choices (one per line or separated by commas)",
  choicesHelp:
    "Separate choices with commas or new lines. You can add more later.",
  choicesEdit: "Choices",
  choiceLabel: (n: number) => `Choice ${n}`,
  takeOutChoice: (label: string) => `Take out ${label}`,
  addChoice: "Add choice",
  choicesKeptHelp:
    "Assets that already hold a choice you take out keep it as a saved value.",
  requiredLabel: "Required on new assets",
  requiredHelp: (type: string) =>
    `People must fill this in when adding a new ${type} or editing an existing one.`,
  impactTitle: (type: string, n: number) =>
    `What happens to existing ${type} assets (${number(n)})`,
  impactAddOptional: (type: string, field: string) =>
    `Existing ${type} assets keep working with ${field} blank. Nothing is filled in for them.`,
  impactAddRequired: (type: string, field: string) =>
    `Existing ${type} assets keep working with ${field} blank. People are asked to fill it in only the next time they edit one of those assets, or when adding a new ${type}.`,
  impactRename: (total: number, type: string, used: number, was: string) =>
    used === 0
      ? `Renaming updates the label on all ${typeAssets(total, type)} right away. No asset has a saved value here yet, so nothing is cleared. The previous name “${was}” stays in the audit trail.`
      : `Renaming updates the label on all ${typeAssets(total, type)} right away. All ${number(used)} saved ${used === 1 ? "value stays" : "values stay"} intact — nothing is cleared. The previous name “${was}” stays in the audit trail.`,
  impactEdit: (total: number, type: string, used: number) =>
    used === 0
      ? `This updates the field on all ${typeAssets(total, type)} right away. No asset has a saved value here yet, so nothing is cleared.`
      : `This updates the field on all ${typeAssets(total, type)} right away. All ${number(used)} saved ${used === 1 ? "value stays" : "values stay"} intact — nothing is cleared.`,
  thisField: "this field",
  saveField: "Save field",
  savingField: "Saving…",
  addingField: "Adding…",
  fixProblems: (n: number, adding: boolean) =>
    `Fix ${n === 1 ? "1 problem" : `${number(n)} problems`} before ${adding ? "adding" : "saving"} this field`,
  problems: {
    nameBlank: "Give the field a name.",
    nameTooLong: "Keep the name to 80 characters or fewer.",
    nameTaken: (name: string, type: string) =>
      `${name} is already a field on ${type}. Choose a different name, or edit ${name} instead.`,
    choicesFew: "Add at least two choices so people can pick one.",
    choicesRepeat: (label: string) => `“${label}” is listed twice.`,
    unitTooLong: "Keep the unit to 16 characters or fewer.",
  },
  summary: {
    name: "Field name",
    choices: "Choices",
    unit: "Unit",
  },

  removeTitle: (field: string, type: string) =>
    `Remove “${field}” from ${type}?`,
  removeIntro: (type: string, org: string) =>
    `This changes the ${type} asset type across ${org}.`,
  removeCount: (used: number, total: number, type: string, field: string) =>
    `${number(used)} of ${typeAssets(total, type)} ${used === 1 ? "has" : "have"} a saved value for ${field}`,
  removeCountAll: (used: number, type: string, field: string) =>
    `${typeAssets(used, type)} ${used === 1 ? "has" : "have"} a saved value for ${field}`,
  removeNone: (type: string, field: string) =>
    `No ${type} assets have a saved value for ${field}`,
  removeNoneBody: "Nothing is kept or lost on any asset.",
  removeMore: (n: number, type: string) =>
    `and ${number(n)} more ${type} ${n === 1 ? "asset" : "assets"}`,
  removeWhat: "What happens when you remove this field",
  removeRuleForms: (field: string, type: string) =>
    `${field} stops showing on ${type} create and edit forms, and on ${type} assets where it is blank.`,
  removeRuleKept: (used: number) =>
    `On the ${assets(used)} with a saved value, the value is kept read-only under “Removed fields” on the asset page, in exports and in the audit trail. Nothing is deleted.`,
  removeRuleRetired: (type: string, field: string) =>
    `Retired ${type} assets are untouched. Adding a field named “${field}” later starts as a new field.`,
  keepField: "Keep field",
  removing: "Removing…",

  defaultsDialogTitle: (type: string) => `Default criticality · ${type}`,
  defaultsDialogIntro:
    "Answer four questions, each from 1 to 5. The highest single answer sets the level.",
  defaultsInfo: (type: string, n: number) =>
    `Default answers apply only to new ${type} assets that have no parent asset. Child assets start from their parent’s answers. Existing ${typeAssets(n, type)} keep the answers they already have.`,
  questions: {
    safety: "If it fails, could someone get hurt?",
    production: "If it stops, how much output is lost?",
    quality: "If it runs badly, does product quality suffer?",
    repairCost: "How costly is a repair or replacement?",
  },
  answerAll: "Answer all four questions to set a level.",
  saveDefaults: "Save defaults",
  savingDefaults: "Saving…",
  answer: (question: string, n: number) => `${question}: ${n}`,

  newTitle: "New asset type",
  newIntro: (org: string) =>
    `Custom types work the same as starter types across ${org}.`,
  typeName: "Asset type name",
  typeNameHelp: (org: string) => `Unique across ${org}.`,
  startFields: "Extra fields",
  startBlank: "Start blank (add fields next)",
  copyFrom: (name: string, n: number) => `Copy from ${name} (${fields(n)})`,
  startFieldsHelp: "Or copy extra fields from an existing starter type.",
  drawing: "Line drawing (SIG-02)",
  drawingsAvailable: (n: number) => `${number(n)} starter drawings available`,
  noDrawing: "No drawing (uses fallback)",
  noDrawingHelp: "Clean orthographic datum frame until you pick a drawing.",
  newNotScoredTitle: "Default criticality: Not scored",
  newNotScoredBody: (name: string) =>
    `You can set the four default criticality answers on the type page after creating it. Until then, new ${name} assets with no parent asset start as Not scored (treated as C).`,
  newTypePlaceholder: "this type",
  createType: "Create asset type",
  creatingType: "Creating…",
  typeProblems: {
    nameBlank: "Give the asset type a name.",
    nameTooLong: "Keep the name to 80 characters or fewer.",
    nameTaken: (name: string, org: string) =>
      `${name} is already an asset type at ${org}. Choose a different name.`,
  },

  editTypeTitle: (type: string) => `Edit type · ${type}`,
  editTypeIntro: (org: string) =>
    `The name and drawing change everywhere across ${org}.`,
  saveType: "Save type",
  savingType: "Saving…",

  archiveTitle: (type: string) => `Archive “${type}”?`,
  archiveIntro: "Custom asset type · 0 assets across all sites.",
  archiveCardTitle: (type: string, org: string) =>
    `${type} has no assets across ${org}`,
  archiveCardBody: (type: string) =>
    `Archiving hides ${type} from asset type lists and pickers. Its fields and audit trail stay in Hum, and a company-level Manager or Admin can bring it back any time. Nothing is deleted.`,
  starterNever: "Starter types can never be archived or deleted.",
  keepActive: "Keep active",
  archiveType: "Archive type",
  archiving: "Archiving…",
  blockedTitle: (type: string) => `Can’t archive “${type}”`,
  blockedIntro: "A type in use by existing assets cannot be archived.",
  blockedCardTitle: (n: number, org: string, type: string) =>
    `${assets(n)} at ${org} still use ${type}`,
  blockedCardBody: (atSite: number, site: string) =>
    `${number(atSite)} at ${site}. Only a custom type with no assets can be archived.`,
  blockedGuide: (n: number, type: string) =>
    `Change ${n === 1 ? "that asset" : `those ${number(n)} assets`} to another type first, or leave ${type} active. Nothing was changed.`,
  starterNeverFull:
    "Starter types can never be archived or deleted; their extra fields and defaults can still be changed.",
  nothingChanged: "Nothing was changed.",

  toastAdded: (field: string, type: string) => `${field} added to ${type}.`,
  toastSaved: (field: string) => `${field} saved.`,
  toastRemoved: (field: string, type: string) =>
    `${field} removed from ${type}. Saved values are kept.`,
  toastMoved: (field: string) => `${field} moved.`,
  toastDefaults: (type: string) => `Default criticality saved for ${type}.`,
  toastCreated: (type: string) => `${type} created.`,
  toastTypeSaved: (type: string) => `${type} saved.`,
  toastArchived: (type: string) => `${type} archived.`,
  toastRestored: (type: string) => `${type} is back in lists and pickers.`,

  saveLabels: {
    defaults: "Default criticality",
    order: "Field order",
    archive: "Archive",
    restore: "Bring back",
  },

  activityActions: {
    created: "Created",
    renamed: "Renamed",
    drawing: "Changed the line drawing",
    edited: "Changed the type",
    defaults: "Changed default criticality",
    fieldAdded: (field: string) => `Added ${field}`,
    fieldEdited: (field: string) => `Changed ${field}`,
    fieldsReordered: "Changed the field order",
    fieldRemoved: (field: string) => `Removed ${field}`,
    archived: "Archived",
    restored: "Brought back",
  },
  activityWho: (actor: string, when: string) => `${actor} · ${when}`,
  systemActor: "Hum",
  activityChange: (before: string, after: string) => `${before} → ${after}`,
  activityValuesKept: "Saved values kept",
  activityOrder: (names: readonly string[]) => `New order: ${names.join(", ")}`,
  activityField: {
    kind: (change: string) => `Field type: ${change}`,
    unit: (change: string) => `Unit: ${change}`,
    choices: (change: string) => `Choices: ${change}`,
    none: "none",
  },
} as const;
