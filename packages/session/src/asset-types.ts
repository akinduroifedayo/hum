import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/session";
import { MAX_CHECKLIST_TITLE, MAX_TEMPLATE_STEPS } from "./checklist.ts";
import { isObject, SessionViewError, str } from "./parse.ts";

/**
 * Asset types (#69, Foundation rules 2, 4 and 12): shared by every site of
 * the organisation, changed only by a company-level Manager or Admin, with a
 * connection. The asset types API answers these shapes; both apps read them.
 */

export const fieldKinds = [
  "text",
  "number",
  "date",
  "choice",
  "boolean",
] as const;

export type FieldKind = (typeof fieldKinds)[number];

export const fieldKindLabels: Record<FieldKind, string> = perLanguage(() => ({
  text: t("session.asset-types.fieldKindLabels.text"),
  number: t("session.asset-types.fieldKindLabels.number"),
  date: t("session.asset-types.fieldKindLabels.date"),
  choice: t("session.asset-types.fieldKindLabels.choice"),
  boolean: t("session.asset-types.fieldKindLabels.boolean"),
}));

export function isFieldKind(value: unknown): value is FieldKind {
  return (fieldKinds as readonly unknown[]).includes(value);
}

/** Each answer is 1 to 5 (Assets rule 5). */
export interface CriticalityAnswers {
  safety: number;
  production: number;
  quality: number;
  repairCost: number;
}

export type CriticalityQuestion = keyof CriticalityAnswers;

export const criticalityQuestions: readonly CriticalityQuestion[] = [
  "safety",
  "production",
  "quality",
  "repairCost",
];

export const criticalityLabels: Record<CriticalityQuestion, string> =
  perLanguage(() => ({
    safety: t("session.asset-types.criticalityLabels.safety"),
    production: t("session.asset-types.criticalityLabels.production"),
    quality: t("session.asset-types.criticalityLabels.quality"),
    repairCost: t("session.asset-types.criticalityLabels.repairCost"),
  }));

/** What 1 and 5 mean for each question (Foundation rule 11). */
export const criticalityAnchors: Record<
  CriticalityQuestion,
  { 1: string; 5: string }
> = perLanguage(() => ({
  safety: {
    1: t("session.asset-types.criticalityAnchors.safety"),
    5: t("session.asset-types.criticalityAnchors.safety.2"),
  },
  production: {
    1: t("session.asset-types.criticalityAnchors.production"),
    5: t("session.asset-types.criticalityAnchors.production.2"),
  },
  quality: {
    1: t("session.asset-types.criticalityAnchors.quality"),
    5: t("session.asset-types.criticalityAnchors.quality.2"),
  },
  repairCost: {
    1: t("session.asset-types.criticalityAnchors.repairCost"),
    5: t("session.asset-types.criticalityAnchors.repairCost.2"),
  },
}));

export type CriticalityLevel = "A" | "B" | "C" | "D";

export function isCriticalityAnswers(
  value: unknown,
): value is CriticalityAnswers {
  if (!isObject(value)) return false;
  const keys = Object.keys(value);
  return (
    keys.length === criticalityQuestions.length &&
    criticalityQuestions.every((q) => {
      const answer = value[q];
      return (
        typeof answer === "number" &&
        Number.isInteger(answer) &&
        answer >= 1 &&
        answer <= 5
      );
    })
  );
}

/**
 * The question whose answer sets the level: the highest single answer, the
 * first in question order on a tie. Null when the answers are not complete.
 */
export function criticalitySetBy(
  answers: CriticalityAnswers | null,
): CriticalityQuestion | null {
  if (!isCriticalityAnswers(answers)) return null;
  let top: CriticalityQuestion = "safety";
  for (const q of criticalityQuestions) if (answers[q] > answers[top]) top = q;
  return top;
}

/** 5 is A, 4 is B, 3 is C, 1 or 2 is D; never a sum. Null: not scored. */
export function criticalityLevel(
  answers: CriticalityAnswers | null,
): CriticalityLevel | null {
  const top = criticalitySetBy(answers);
  if (!answers || !top) return null;
  const highest = answers[top];
  return highest === 5 ? "A" : highest === 4 ? "B" : highest === 3 ? "C" : "D";
}

/** Line drawings "01" to "34", one per starter row; null uses the fallback. */
export const assetTypeDrawingIds: readonly string[] = Array.from(
  { length: 34 },
  (_, i) => String(i + 1).padStart(2, "0"),
);

export function isAssetTypeDrawingId(value: unknown): value is string {
  return typeof value === "string" && assetTypeDrawingIds.includes(value);
}

/** Fields every asset has (Foundation rule 12); never a type's extra field. */
export const standardAssetFields: readonly string[] = perLanguage(() => [
  t("session.asset-types.standardAssetFields"),
  t("session.asset-types.standardAssetFields.2"),
  t("session.asset-types.standardAssetFields.3"),
  t("session.asset-types.standardAssetFields.4"),
  t("session.asset-types.standardAssetFields.5"),
  t("session.asset-types.standardAssetFields.6"),
  t("session.asset-types.standardAssetFields.7"),
  t("session.asset-types.standardAssetFields.8"),
  t("session.asset-types.standardAssetFields.9"),
  t("session.asset-types.standardAssetFields.10"),
]);

export interface AssetTypeOptionInput {
  /** Set to keep (and rename) an existing option; leave out for a new one. */
  id?: string;
  label: string;
}

export interface AssetTypeFieldInput {
  name: string;
  kind: FieldKind;
  required: boolean;
  /** Number fields only. */
  unit?: string;
  /** Choice fields only: the offered options in order. Leaving out an existing id removes it. */
  options?: AssetTypeOptionInput[];
}

export interface AssetTypeOption {
  id: string;
  label: string;
  /** No longer offered; assets that saved it keep it and show it read-only. */
  removed: boolean;
}

/** A saved value on one asset, for a field's impact preview. */
export interface AssetValueSample {
  code: string;
  value: string;
}

export interface AssetTypeField extends AssetTypeFieldInput {
  /** Stable for the field's life: renaming keeps it, re-adding makes a new one. */
  id: string;
  /** Offered options first in order, then removed ones. Choice fields only. */
  options?: AssetTypeOption[];
  /** Assets in the organisation (any site, any state) with a saved value. */
  usedOn: number;
  /** A few of those, from sites the person can see. */
  samples: AssetValueSample[];
}

/** A removed field: assets keep its saved values read-only (Foundation rule 12). */
export interface RemovedAssetTypeField extends AssetTypeField {
  /** ISO 8601. */
  removedAt: string;
  /** The person's name, or the system actor. */
  removedBy: string;
}

export interface AssetType {
  id: string;
  /** Send back in a change; a newer version on the server answers version_conflict. */
  version: number;
  name: string;
  /** One of the 34 built-in types: never archived. */
  starter: boolean;
  /** "01" to "34"; null uses the fallback drawing. */
  drawing: string | null;
  /** ISO 8601 when archived (custom types with no assets only). */
  archivedAt: string | null;
  /** ISO 8601. */
  updatedAt: string;
  /** Live assets of this type at the site in the request. */
  siteCount: number;
  /** Live assets of this type across the organisation. */
  totalCount: number;
  /** Extra fields in order. */
  fields: AssetTypeField[];
  /** Removed fields, newest removal first. */
  removedFields: RemovedAssetTypeField[];
  /** Null: not scored; new assets with no parent start Not scored. */
  defaults: CriticalityAnswers | null;
  /** Copied, switched off, to each new asset of the type, in this order. */
  defaultPms: DefaultPm[];
  /** One of the five starter types that carry the frequent-check note. */
  frequentCheck: boolean;
}

/** What a company-level Manager or Admin sets on a default PM (#527). */
export interface DefaultPmInput {
  title: string;
  interval_days: number;
  /** Fewer days than the interval (PM rule 4). */
  lead_days: number;
  /** Each step is one line; a copy makes it a Pass / Fail step, not required. */
  steps: string[];
}

export interface DefaultPm extends DefaultPmInput {
  /** Stable for the PM's life on the type; never a PM's id. */
  id: string;
}

export type AssetTypeActivityAction =
  | "create"
  | "edit-type"
  | "set-defaults"
  | "add-field"
  | "edit-field"
  | "move-field"
  | "remove-field"
  | "add-default-pm"
  | "edit-default-pm"
  | "move-default-pm"
  | "remove-default-pm"
  | "archive"
  | "restore"
  | "update";

export interface AssetTypeActivity {
  id: string;
  /** ISO 8601. */
  at: string;
  /** The person's name, or the system actor (`system:migration`). */
  actor: string;
  action: AssetTypeActivityAction;
  /** The changed columns before (null on create) and after. */
  before: unknown;
  after: unknown;
}

/**
 * `GET /api/sites/:siteId/asset-types`: types A–Z, archived ones only with
 * `?archived=include`.
 */
export interface AssetTypesView {
  types: AssetType[];
  /** A company-level Manager or Admin: may create and change types. */
  mayEdit: boolean;
}

/** `GET /api/sites/:siteId/asset-types/:id` and the answer to every write. */
export interface AssetTypeDetail {
  type: AssetType;
  /** Newest first. */
  activity: AssetTypeActivity[];
  mayEdit: boolean;
  /** The last change a person made to the default PMs; null when none has. */
  defaultPmsChanged: { at: string; by: string } | null;
}

/** `POST /api/sites/:siteId/asset-types`. */
export interface CreateAssetType {
  name: string;
  drawing: string | null;
  /** Start with a copy of this type's extra fields (new ids, nothing removed). */
  copyFromId?: string;
}

export type AssetTypeCommand =
  | { kind: "edit-type"; name: string; drawing: string | null }
  | { kind: "set-defaults"; defaults: CriticalityAnswers | null }
  | { kind: "add-field"; field: AssetTypeFieldInput }
  | { kind: "edit-field"; fieldId: string; field: AssetTypeFieldInput }
  | { kind: "move-field"; fieldId: string; direction: "up" | "down" }
  | { kind: "remove-field"; fieldId: string }
  | { kind: "add-default-pm"; pm: DefaultPmInput }
  | { kind: "edit-default-pm"; defaultPmId: string; pm: DefaultPmInput }
  | { kind: "move-default-pm"; defaultPmId: string; direction: "up" | "down" }
  | { kind: "remove-default-pm"; defaultPmId: string }
  | { kind: "archive" }
  | { kind: "restore" };

export type AssetTypeCommandKind = AssetTypeCommand["kind"];

/** `PATCH /api/sites/:siteId/asset-types/:id`. */
export interface AssetTypePatch {
  version: number;
  command: AssetTypeCommand;
}

export type AssetTypeInputField =
  | "name"
  | "drawing"
  | "copyFromId"
  | "defaults"
  | "field.name"
  | "field.kind"
  | "field.unit"
  | "field.options"
  | "pm.title"
  | "pm.interval_days"
  | "pm.lead_days"
  | "pm.steps";

export type AssetTypeProblem =
  | "blank"
  | "too_long"
  | "taken"
  | "taken_archived"
  | "bad_drawing"
  | "copy_missing"
  | "bad_answers"
  | "field_taken"
  | "standard_field"
  | "too_many_fields"
  | "bad_kind"
  | "kind_locked"
  | "unit_too_long"
  | "too_few_options"
  | "too_many_options"
  | "option_blank"
  | "option_too_long"
  | "option_taken"
  | "option_unknown"
  | "too_many_default_pms"
  | "pm_title_blank"
  | "pm_title_too_long"
  | "pm_title_taken"
  | "interval_not_whole"
  | "interval_too_long"
  | "lead_not_whole"
  | "lead_not_shorter"
  | "too_many_steps"
  | "step_too_long";

/** The `error` of every 4xx answer from the asset types API. */
export type AssetTypeError =
  | { error: "invalid"; field: AssetTypeInputField; problem: AssetTypeProblem }
  /** A body that is not a create or a `{ version, command }`. */
  | { error: "bad_request" }
  /** Only a company-level Manager or Admin changes asset types. */
  | { error: "role_refused" }
  /** The site or the type is not one the person can see. */
  | { error: "not_found" }
  | { error: "field_not_found" }
  | { error: "default_pm_not_found" }
  /** Someone changed the type since `version`; `current` is the type now. */
  | { error: "version_conflict"; current: AssetTypeDetail }
  /** Starter types are never archived. */
  | { error: "starter_locked" }
  /** `assets`: every asset of the type in the organisation. */
  | { error: "type_in_use"; assets: number }
  /** An archived type is read-only until it is brought back. */
  | { error: "archived" }
  | { error: "signed_out" }
  | { error: "session_ended" };

export type AssetTypeErrorCode = AssetTypeError["error"];

export const MAX_ASSET_TYPE_NAME_LENGTH = 200;
export const MAX_FIELD_NAME_LENGTH = 200;
export const MAX_UNIT_LENGTH = 20;
export const MAX_OPTION_LENGTH = 200;
export const MAX_FIELDS = 100;
export const MAX_OPTIONS = 100;
export const MAX_TEXT_VALUE_LENGTH = 1000;
export const MAX_DEFAULT_PMS = 100;
/** A PM's title and a checklist step's text (`pm`, `checklist_step`). */
export const MAX_DEFAULT_PM_TITLE_LENGTH = 200;
export const MAX_DEFAULT_PM_STEP_LENGTH = MAX_CHECKLIST_TITLE;
export const MAX_DEFAULT_PM_STEPS = MAX_TEMPLATE_STEPS;
/** A hundred years: a copy switched on far ahead still has a due point. */
export const MAX_DEFAULT_PM_INTERVAL = 36_500;

/** Starter types whose checks may be needed daily, per shift or weekly. */
const FREQUENT_CHECK_KEYS: readonly string[] = ["05", "10", "27", "29", "30"];

export function carriesFrequentCheck(starterKey: string | null): boolean {
  return starterKey !== null && FREQUENT_CHECK_KEYS.includes(starterKey);
}

/** Field-level copy for each problem. */
export const assetTypeProblemMessages: Record<AssetTypeProblem, string> =
  perLanguage(() => ({
    blank: t("session.asset-types.assetTypeProblemMessages.blank"),
    too_long: t("session.asset-types.assetTypeProblemMessages.too_long"),
    taken: t("session.asset-types.assetTypeProblemMessages.taken"),
    taken_archived: t(
      "session.asset-types.assetTypeProblemMessages.taken_archived",
    ),
    bad_drawing: t("session.asset-types.assetTypeProblemMessages.bad_drawing"),
    copy_missing: t(
      "session.asset-types.assetTypeProblemMessages.copy_missing",
    ),
    bad_answers: t("session.asset-types.assetTypeProblemMessages.bad_answers"),
    field_taken: t("session.asset-types.assetTypeProblemMessages.field_taken"),
    standard_field: t(
      "session.asset-types.assetTypeProblemMessages.standard_field",
    ),
    too_many_fields: t(
      "session.asset-types.assetTypeProblemMessages.too_many_fields",
    ),
    bad_kind: t("session.asset-types.assetTypeProblemMessages.bad_kind"),
    kind_locked: t("session.asset-types.assetTypeProblemMessages.kind_locked"),
    unit_too_long: t(
      "session.asset-types.assetTypeProblemMessages.unit_too_long",
    ),
    too_few_options: t(
      "session.asset-types.assetTypeProblemMessages.too_few_options",
    ),
    too_many_options: t(
      "session.asset-types.assetTypeProblemMessages.too_many_options",
    ),
    option_blank: t(
      "session.asset-types.assetTypeProblemMessages.option_blank",
    ),
    option_too_long: t(
      "session.asset-types.assetTypeProblemMessages.option_too_long",
    ),
    option_taken: t(
      "session.asset-types.assetTypeProblemMessages.option_taken",
    ),
    option_unknown: t(
      "session.asset-types.assetTypeProblemMessages.option_unknown",
    ),
    too_many_default_pms: t(
      "session.asset-types.assetTypeProblemMessages.too_many_default_pms",
    ),
    pm_title_blank: t(
      "session.asset-types.assetTypeProblemMessages.pm_title_blank",
    ),
    pm_title_too_long: t(
      "session.asset-types.assetTypeProblemMessages.pm_title_too_long",
    ),
    pm_title_taken: t(
      "session.asset-types.assetTypeProblemMessages.pm_title_taken",
    ),
    interval_not_whole: t(
      "session.asset-types.assetTypeProblemMessages.interval_not_whole",
    ),
    interval_too_long: t(
      "session.asset-types.assetTypeProblemMessages.interval_too_long",
    ),
    lead_not_whole: t(
      "session.asset-types.assetTypeProblemMessages.lead_not_whole",
    ),
    lead_not_shorter: t(
      "session.asset-types.assetTypeProblemMessages.lead_not_shorter",
    ),
    too_many_steps: t(
      "session.asset-types.assetTypeProblemMessages.too_many_steps",
    ),
    step_too_long: t(
      "session.asset-types.assetTypeProblemMessages.step_too_long",
    ),
  }));

/**
 * A default PM problem as the form shows it, naming the type or the
 * interval where DESIGN.md does (#527, States: Validation).
 */
export function defaultPmProblemMessage(
  problem: AssetTypeProblem,
  at: { typeName: string; intervalDays: number },
): string {
  if (problem === "pm_title_taken")
    return t("session.asset-types.defaultPmProblemMessage.pm_title_taken", {
      type: at.typeName,
    });
  if (problem === "lead_not_shorter")
    return t("session.asset-types.defaultPmProblemMessage.lead_not_shorter", {
      count: at.intervalDays,
    });
  return assetTypeProblemMessages[problem];
}

/** Copy for the errors that are not about one field. */
export const assetTypeErrorMessages: Record<
  Exclude<AssetTypeErrorCode, "invalid">,
  string
> = perLanguage(() => ({
  bad_request: t("session.asset-types.assetTypeErrorMessages.bad_request"),
  role_refused: t("session.asset-types.assetTypeErrorMessages.role_refused"),
  not_found: t("session.asset-types.assetTypeErrorMessages.not_found"),
  field_not_found: t(
    "session.asset-types.assetTypeErrorMessages.field_not_found",
  ),
  default_pm_not_found: t(
    "session.asset-types.assetTypeErrorMessages.default_pm_not_found",
  ),
  version_conflict: t(
    "session.asset-types.assetTypeErrorMessages.version_conflict",
  ),
  starter_locked: t(
    "session.asset-types.assetTypeErrorMessages.starter_locked",
  ),
  type_in_use: t("session.asset-types.assetTypeErrorMessages.type_in_use"),
  archived: t("session.asset-types.assetTypeErrorMessages.archived"),
  signed_out: t("session.asset-types.assetTypeErrorMessages.signed_out"),
  session_ended: t("session.asset-types.assetTypeErrorMessages.session_ended"),
}));

function sameName(a: string, b: string): boolean {
  return a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();
}

function length(text: string): number {
  return [...text.trim()].length;
}

/** Required, at most 200 characters once trimmed. Uniqueness is the server's. */
export function assetTypeNameProblem(name: string): AssetTypeProblem | null {
  if (name.trim() === "") return "blank";
  if (length(name) > MAX_ASSET_TYPE_NAME_LENGTH) return "too_long";
  return null;
}

/** Trims the text, keeps a unit only on Number and options only on Choice. */
export function normaliseFieldInput(
  input: AssetTypeFieldInput,
): AssetTypeFieldInput {
  const field: AssetTypeFieldInput = {
    name: input.name.trim(),
    kind: input.kind,
    required: input.required,
  };
  const unit = input.unit?.trim();
  if (input.kind === "number" && unit) field.unit = unit;
  if (input.kind === "choice")
    field.options = (input.options ?? []).map((o) => ({
      ...(o.id === undefined ? {} : { id: o.id }),
      label: o.label.trim(),
    }));
  return field;
}

/**
 * The first problem with a field as typed, checked against the type's other
 * live fields. `current` is the field being edited, if any: its kind is
 * locked once it is used, and options must keep its ids.
 */
export function fieldInputProblem(
  input: AssetTypeFieldInput,
  others: readonly Pick<AssetTypeField, "id" | "name">[],
  current?: Pick<AssetTypeField, "id" | "kind" | "usedOn" | "options">,
): { field: AssetTypeInputField; problem: AssetTypeProblem } | null {
  const invalid = (field: AssetTypeInputField, problem: AssetTypeProblem) => ({
    field,
    problem,
  });
  if (input.name.trim() === "") return invalid("field.name", "blank");
  if (length(input.name) > MAX_FIELD_NAME_LENGTH)
    return invalid("field.name", "too_long");
  if (standardAssetFields.some((n) => sameName(n, input.name)))
    return invalid("field.name", "standard_field");
  if (others.some((f) => f.id !== current?.id && sameName(f.name, input.name)))
    return invalid("field.name", "field_taken");
  if (!isFieldKind(input.kind)) return invalid("field.kind", "bad_kind");
  if (current && current.kind !== input.kind && current.usedOn > 0)
    return invalid("field.kind", "kind_locked");
  if (input.kind === "number" && length(input.unit ?? "") > MAX_UNIT_LENGTH)
    return invalid("field.unit", "unit_too_long");
  if (input.kind === "choice") {
    const options = input.options ?? [];
    if (options.length < 2) return invalid("field.options", "too_few_options");
    if (options.length > MAX_OPTIONS)
      return invalid("field.options", "too_many_options");
    // Only offered options can be kept; a removed one stays removed.
    const known = new Set(
      (current?.options ?? []).filter((o) => !o.removed).map((o) => o.id),
    );
    const labels = new Set<string>();
    for (const option of options) {
      if (option.label.trim() === "")
        return invalid("field.options", "option_blank");
      if (length(option.label) > MAX_OPTION_LENGTH)
        return invalid("field.options", "option_too_long");
      const label = option.label.trim().toLocaleLowerCase();
      if (labels.has(label)) return invalid("field.options", "option_taken");
      labels.add(label);
      if (option.id !== undefined) {
        if (!known.has(option.id))
          return invalid("field.options", "option_unknown");
        known.delete(option.id);
      }
    }
  }
  return null;
}

/** Trims the title and each step; a step left empty is dropped. */
export function normaliseDefaultPmInput(
  input: DefaultPmInput,
): DefaultPmInput {
  return {
    title: input.title.trim(),
    interval_days: input.interval_days,
    lead_days: input.lead_days,
    steps: input.steps.map((s) => s.trim()).filter((s) => s !== ""),
  };
}

/**
 * Every problem with a default PM as typed, at most one per field, in form
 * order. Titles are unique within the type as field names are.
 */
export function defaultPmInputProblems(
  input: DefaultPmInput,
  others: readonly Pick<DefaultPm, "id" | "title">[],
  currentId?: string,
): Array<{ field: AssetTypeInputField; problem: AssetTypeProblem }> {
  const problems: Array<{
    field: AssetTypeInputField;
    problem: AssetTypeProblem;
  }> = [];
  const add = (field: AssetTypeInputField, problem: AssetTypeProblem) =>
    problems.push({ field, problem });
  if (input.title.trim() === "") add("pm.title", "pm_title_blank");
  else if (length(input.title) > MAX_DEFAULT_PM_TITLE_LENGTH)
    add("pm.title", "pm_title_too_long");
  else if (
    others.some((p) => p.id !== currentId && sameName(p.title, input.title))
  )
    add("pm.title", "pm_title_taken");
  const interval = input.interval_days;
  const intervalOk = Number.isInteger(interval) && interval >= 1;
  if (!intervalOk) add("pm.interval_days", "interval_not_whole");
  else if (interval > MAX_DEFAULT_PM_INTERVAL)
    add("pm.interval_days", "interval_too_long");
  const lead = input.lead_days;
  if (!Number.isInteger(lead) || lead < 0) add("pm.lead_days", "lead_not_whole");
  else if (intervalOk && lead >= interval)
    add("pm.lead_days", "lead_not_shorter");
  if (input.steps.length > MAX_DEFAULT_PM_STEPS)
    add("pm.steps", "too_many_steps");
  else if (input.steps.some((s) => length(s) > MAX_DEFAULT_PM_STEP_LENGTH))
    add("pm.steps", "step_too_long");
  return problems;
}

/**
 * A saved value on an asset, keyed by field id. A Choice value is the
 * option's id, so renaming an option renames it on every asset. A blank
 * value is left out, never stored.
 */
export type AssetFieldValue = string | number | boolean;
export type AssetValues = Record<string, AssetFieldValue>;

export type AssetValueProblem =
  | "required"
  | "wrong_kind"
  | "too_long"
  | "bad_date"
  | "not_offered";

export const assetValueProblemMessages: Record<AssetValueProblem, string> =
  perLanguage(() => ({
    required: t("session.asset-types.assetValueProblemMessages.required"),
    wrong_kind: t("session.asset-types.assetValueProblemMessages.wrong_kind"),
    too_long: t("session.asset-types.assetValueProblemMessages.too_long"),
    bad_date: t("session.asset-types.assetValueProblemMessages.bad_date"),
    not_offered: t("session.asset-types.assetValueProblemMessages.not_offered"),
  }));

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** `YYYY-MM-DD`, a real calendar day. */
export function isAssetDate(value: string): boolean {
  if (!DAY.test(value) || value.startsWith("0000-")) return false;
  const day = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(day.getTime()) && day.toISOString().startsWith(value);
}

/**
 * A new or changed value for a live field, as the database will judge it.
 * `undefined` is blank: a problem only for a required field.
 */
export function assetValueProblem(
  field: Pick<AssetTypeField, "kind" | "required" | "options">,
  value: AssetFieldValue | undefined,
): AssetValueProblem | null {
  if (value === undefined) return field.required ? "required" : null;
  switch (field.kind) {
    case "text":
      if (typeof value !== "string" || value.trim() === "") return "wrong_kind";
      return [...value].length > MAX_TEXT_VALUE_LENGTH ? "too_long" : null;
    case "number":
      return typeof value === "number" && Number.isFinite(value)
        ? null
        : "wrong_kind";
    case "date":
      if (typeof value !== "string") return "wrong_kind";
      return isAssetDate(value) ? null : "bad_date";
    case "boolean":
      return typeof value === "boolean" ? null : "wrong_kind";
    case "choice":
      return (field.options ?? []).some((o) => o.id === value && !o.removed)
        ? null
        : "not_offered";
  }
}

/** A saved value as people read it: the option's label, Yes or No, a number with its unit. */
export function formatAssetValue(
  field: Pick<AssetTypeField, "kind" | "unit" | "options">,
  value: AssetFieldValue,
): string {
  switch (field.kind) {
    case "choice":
      return field.options?.find((o) => o.id === value)?.label ?? String(value);
    case "boolean":
      return value === true
        ? t("session.asset-types.formatAssetValue")
        : value === false
          ? t("session.asset-types.formatAssetValue.2")
          : String(value);
    case "number":
      return field.unit ? `${value} ${field.unit}` : String(value);
    default:
      return String(value);
  }
}

/**
 * How an asset form shows a type's fields: each live field to fill in, and
 * each removed field the asset has a value for, read-only.
 */
export function assetFieldsOf(
  type: Pick<AssetType, "fields" | "removedFields">,
  values: AssetValues,
): {
  live: Array<{ field: AssetTypeField; value: AssetFieldValue | undefined }>;
  removed: Array<{
    field: RemovedAssetTypeField;
    value: AssetFieldValue;
    text: string;
  }>;
} {
  return {
    live: type.fields.map((field) => ({ field, value: values[field.id] })),
    removed: type.removedFields.flatMap((field) => {
      const value = values[field.id];
      return value === undefined
        ? []
        : [{ field, value, text: formatAssetValue(field, value) }];
    }),
  };
}

/** The types a picker offers: never archived ones. */
export function pickableAssetTypes(types: readonly AssetType[]): AssetType[] {
  return types.filter((type) => type.archivedAt === null);
}

function count(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0)
    throw new SessionViewError(`${path} is not a count`);
  return value;
}

function bool(value: unknown, path: string): boolean {
  if (typeof value !== "boolean")
    throw new SessionViewError(`${path} is not true or false`);
  return value;
}

function list(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value))
    throw new SessionViewError(`${path} is not a list`);
  return value;
}

function nullable<T>(
  value: unknown,
  read: (v: unknown, path: string) => T,
  path: string,
): T | null {
  return value === null ? null : read(value, path);
}

function parseField(body: unknown, path: string): AssetTypeField {
  if (!isObject(body)) throw new SessionViewError(`${path} is not an object`);
  if (!isFieldKind(body.kind))
    throw new SessionViewError(`${path}.kind is not a field kind`);
  const field: AssetTypeField = {
    id: str(body.id, `${path}.id`),
    name: str(body.name, `${path}.name`),
    kind: body.kind,
    required: bool(body.required, `${path}.required`),
    usedOn: count(body.usedOn, `${path}.usedOn`),
    samples: list(body.samples, `${path}.samples`).map((s, i) => {
      const at = `${path}.samples[${i}]`;
      if (!isObject(s)) throw new SessionViewError(`${at} is not an object`);
      return {
        code: str(s.code, `${at}.code`),
        value: str(s.value, `${at}.value`),
      };
    }),
  };
  if (body.unit !== undefined) field.unit = str(body.unit, `${path}.unit`);
  if (body.options !== undefined)
    field.options = list(body.options, `${path}.options`).map((o, i) => {
      const at = `${path}.options[${i}]`;
      if (!isObject(o)) throw new SessionViewError(`${at} is not an object`);
      return {
        id: str(o.id, `${at}.id`),
        label: str(o.label, `${at}.label`),
        removed: bool(o.removed, `${at}.removed`),
      };
    });
  return field;
}

/** Reads one asset type of the asset types API from JSON, or throws SessionViewError. */
export function parseAssetType(body: unknown, path = "type"): AssetType {
  if (!isObject(body)) throw new SessionViewError(`${path} is not an object`);
  if (body.defaults !== null && !isCriticalityAnswers(body.defaults))
    throw new SessionViewError(`${path}.defaults is not criticality answers`);
  if (body.drawing !== null && !isAssetTypeDrawingId(body.drawing))
    throw new SessionViewError(`${path}.drawing is not a drawing`);
  return {
    id: str(body.id, `${path}.id`),
    version: count(body.version, `${path}.version`),
    name: str(body.name, `${path}.name`),
    starter: bool(body.starter, `${path}.starter`),
    drawing: body.drawing,
    archivedAt: nullable(body.archivedAt, str, `${path}.archivedAt`),
    updatedAt: str(body.updatedAt, `${path}.updatedAt`),
    siteCount: count(body.siteCount, `${path}.siteCount`),
    totalCount: count(body.totalCount, `${path}.totalCount`),
    fields: list(body.fields, `${path}.fields`).map((f, i) =>
      parseField(f, `${path}.fields[${i}]`),
    ),
    removedFields: list(body.removedFields, `${path}.removedFields`).map(
      (f, i) => {
        const at = `${path}.removedFields[${i}]`;
        if (!isObject(f)) throw new SessionViewError(`${at} is not an object`);
        return {
          ...parseField(f, at),
          removedAt: str(f.removedAt, `${at}.removedAt`),
          removedBy: str(f.removedBy, `${at}.removedBy`),
        };
      },
    ),
    defaults: body.defaults,
    // A cached type or a server from before #527 has neither.
    defaultPms:
      body.defaultPms === undefined
        ? []
        : list(body.defaultPms, `${path}.defaultPms`).map((p, i) =>
            parseDefaultPm(p, `${path}.defaultPms[${i}]`),
          ),
    frequentCheck:
      body.frequentCheck === undefined
        ? false
        : bool(body.frequentCheck, `${path}.frequentCheck`),
  };
}

function parseDefaultPm(body: unknown, path: string): DefaultPm {
  if (!isObject(body)) throw new SessionViewError(`${path} is not an object`);
  return {
    id: str(body.id, `${path}.id`),
    title: str(body.title, `${path}.title`),
    interval_days: count(body.interval_days, `${path}.interval_days`),
    lead_days: count(body.lead_days, `${path}.lead_days`),
    steps: list(body.steps, `${path}.steps`).map((s, i) =>
      str(s, `${path}.steps[${i}]`),
    ),
  };
}

/** Reads `GET /api/sites/:siteId/asset-types` from JSON, or throws SessionViewError. */
export function parseAssetTypesView(body: unknown): AssetTypesView {
  if (!isObject(body))
    throw new SessionViewError("asset types is not an object");
  return {
    types: list(body.types, "types").map((t, i) =>
      parseAssetType(t, `types[${i}]`),
    ),
    mayEdit: bool(body.mayEdit, "mayEdit"),
  };
}

/** Reads an asset type detail answer from JSON, or throws SessionViewError. */
export function parseAssetTypeDetail(body: unknown): AssetTypeDetail {
  if (!isObject(body))
    throw new SessionViewError("asset type is not an object");
  return {
    type: parseAssetType(body.type),
    activity: list(body.activity, "activity").map((a, i) => {
      const at = `activity[${i}]`;
      if (!isObject(a)) throw new SessionViewError(`${at} is not an object`);
      return {
        id: str(a.id, `${at}.id`),
        at: str(a.at, `${at}.at`),
        actor: str(a.actor, `${at}.actor`),
        action: str(a.action, `${at}.action`) as AssetTypeActivityAction,
        before: a.before,
        after: a.after,
      };
    }),
    mayEdit: bool(body.mayEdit, "mayEdit"),
    defaultPmsChanged: parseChanged(body.defaultPmsChanged),
  };
}

function parseChanged(body: unknown): AssetTypeDetail["defaultPmsChanged"] {
  if (body === undefined || body === null) return null;
  if (!isObject(body))
    throw new SessionViewError("defaultPmsChanged is not an object");
  return {
    at: str(body.at, "defaultPmsChanged.at"),
    by: str(body.by, "defaultPmsChanged.by"),
  };
}
