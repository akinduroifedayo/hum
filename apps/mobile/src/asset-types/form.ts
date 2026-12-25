import {
  type AssetType,
  type AssetTypeError,
  type AssetTypeField,
  type AssetTypeFieldInput,
  type AssetTypeInputField,
  type AssetTypeOptionInput,
  assetTypeErrorMessages,
  assetTypeNameProblem,
  assetTypeProblemMessages,
  type FieldKind,
  fieldInputProblem,
  MAX_OPTION_LENGTH,
  normaliseFieldInput,
} from "@hum/session";
import { fieldForm, saveError } from "./copy.ts";

type ChoiceDraft = AssetTypeOptionInput & { key: string };

export interface FieldDraft {
  name: string;
  kind: FieldKind;
  unit: string;
  choices: string;
  options: ChoiceDraft[];
  required: boolean;
}

export function newFieldDraft(): FieldDraft {
  return {
    name: "",
    kind: "text",
    unit: "",
    choices: "",
    options: [],
    required: false,
  };
}

export function fieldDraftOf(field: AssetTypeField): FieldDraft {
  return {
    name: field.name,
    kind: field.kind,
    unit: field.unit ?? "",
    choices: "",
    options: (field.options ?? [])
      .filter((o) => !o.removed)
      .map(({ id, label }) => ({ key: id, id, label })),
    required: field.required,
  };
}

const saysOf = ({ options, ...draft }: FieldDraft) =>
  JSON.stringify([draft, options.map(({ id, label }) => [id, label])]);

/** Something was typed, chosen, moved or removed since the form opened. */
export const fieldDraftChanged = (draft: FieldDraft, openedAt: FieldDraft) =>
  saysOf(draft) !== saysOf(openedAt);

/** Choices as typed: split on commas and new lines, blanks dropped. */
export function splitChoices(text: string): string[] {
  return text
    .split(/[,\n]/)
    .map((c) => c.trim())
    .filter((c) => c !== "");
}

export function fieldInput(
  draft: FieldDraft,
  current?: AssetTypeField,
): AssetTypeFieldInput {
  return normaliseFieldInput({
    name: draft.name,
    kind: draft.kind,
    required: draft.required,
    unit: draft.unit,
    options: current
      ? draft.options.map(({ id, label }) =>
          id === undefined ? { label } : { id, label },
        )
      : splitChoices(draft.choices).map((label) => ({ label })),
  });
}

export type FieldErrors = Partial<
  Record<"name" | "kind" | "unit" | "choices", string>
>;

const formField: Record<string, keyof FieldErrors> = {
  "field.name": "name",
  "field.kind": "kind",
  "field.unit": "unit",
  "field.options": "choices",
};

/** The field form's own order, for the first one to fix. */
export const fieldOrder: readonly (keyof FieldErrors)[] = [
  "name",
  "kind",
  "unit",
  "choices",
];

/** The field form's messages before it is sent, using the shared rules the server applies. */
export function fieldErrors(
  draft: FieldDraft,
  type: AssetType,
  current?: AssetTypeField,
): FieldErrors {
  const problem = fieldInputProblem(
    fieldInput(draft, current),
    type.fields,
    current,
  );
  if (!problem) return {};
  const at = formField[problem.field] ?? "name";
  return { [at]: assetTypeProblemMessages[problem.problem] };
}

/**
 * The saved choice its message is about, found in the shared rule's order: the
 * first that is empty, too long or said twice, else the longest. -1 when none
 * is left.
 */
export function wrongChoice(options: readonly { label: string }[]): number {
  const labels = options.map((o) => o.label.trim());
  const said = labels.map((label) => label.toLocaleLowerCase());
  const wrong = labels.findIndex(
    (label, i) =>
      label === "" ||
      [...label].length > MAX_OPTION_LENGTH ||
      said.indexOf(label.toLocaleLowerCase()) < i,
  );
  if (wrong >= 0) return wrong;
  return labels.reduce(
    (longest, label, i) =>
      longest < 0 || label.length > (labels[longest]?.length ?? 0)
        ? i
        : longest,
    -1,
  );
}

/** The kind can't change once any asset holds a saved value (Foundation rule 12). */
export const kindLocked = (field?: AssetTypeField) =>
  field !== undefined && field.usedOn > 0;

/** The add-field impact box, before saving. */
export function addImpact(type: AssetType, draft: FieldDraft): string {
  const name = draft.name.trim() || fieldForm.thisField;
  return draft.required
    ? fieldForm.impactAddRequired(type.name, type.totalCount, name)
    : fieldForm.impactAddOptional(type.name, type.totalCount, name);
}

export interface NewTypeDraft {
  name: string;
  drawing: string | null;
  copyFromId: string | null;
}

export function typeNameError(name: string): string | undefined {
  const problem = assetTypeNameProblem(name);
  return problem ? assetTypeProblemMessages[problem] : undefined;
}

/**
 * Where a refused save lands: a field's message, the whole form's, a newer
 * version to show (someone else changed the type), or the session ending.
 */
export type Refusal =
  | { kind: "field"; field: AssetTypeInputField; text: string }
  | { kind: "form"; text: string }
  | { kind: "conflict"; text: string }
  | { kind: "lost"; error: "signed_out" | "session_ended" };

export function refusal(error: AssetTypeError): Refusal {
  switch (error.error) {
    case "invalid":
      return {
        kind: "field",
        field: error.field,
        text: assetTypeProblemMessages[error.problem],
      };
    case "signed_out":
    case "session_ended":
      return { kind: "lost", error: error.error };
    case "version_conflict":
      return { kind: "conflict", text: saveError.conflict };
    default:
      return { kind: "form", text: assetTypeErrorMessages[error.error] };
  }
}
