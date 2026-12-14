import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/session";
import {
  type AssetTypeInputField,
  type AssetTypeProblem,
  type DefaultPm,
  type DefaultPmInput,
  defaultPmInputProblems,
  defaultPmProblemMessage,
  normaliseDefaultPmInput,
} from "./asset-types.ts";

export type DefaultPmFormField = "title" | "interval" | "lead" | "steps";

export const defaultPmFormFields: readonly DefaultPmFormField[] = [
  "title",
  "interval",
  "lead",
  "steps",
];

export const defaultPmFieldLabels: Record<DefaultPmFormField, string> =
  perLanguage(() => ({
    title: t("session.default-pm-form.title"),
    interval: t("session.default-pm-form.interval"),
    lead: t("session.default-pm-form.lead"),
    steps: t("session.default-pm-form.steps"),
  }));

/** The words around the form's fields. */
export const defaultPmFormText = {
  addTitle: () => t("session.default-pm-form.addTitle"),
  editTitle: () => t("session.default-pm-form.editTitle"),
  /** `For the Conveyor type · Shared across Northfield Foods`. */
  forType: (type: string, organisation: string) =>
    t("session.default-pm-form.forType", { type, organisation }),
  titlePlaceholder: () => t("session.default-pm-form.titlePlaceholder"),
  days: () => t("session.default-pm-form.days"),
  daysBefore: () => t("session.default-pm-form.daysBefore"),
  addStep: () => t("session.default-pm-form.addStep"),
  stepPlace: (place: number) =>
    t("session.default-pm-form.stepPlace", { place }),
  removeStep: () => t("session.default-pm-form.removeStep"),
  undo: () => t("session.default-pm-form.undo"),
  moveUp: () => t("session.default-pm-form.moveUp"),
  moveDown: () => t("session.default-pm-form.moveDown"),
  edit: () => t("session.default-pm-form.edit"),
  cancel: () => t("session.default-pm-form.cancel"),
  close: () => t("session.default-pm-form.close"),
  saveAdd: () => t("session.default-pm-form.saveAdd"),
  saveEdit: () => t("session.default-pm-form.saveEdit"),
  offlineTitle: () => t("session.default-pm-form.offlineTitle"),
  offlineBody: () => t("session.default-pm-form.offlineBody"),
  connectToSave: () => t("session.default-pm-form.connectToSave"),
  listOffline: () => t("session.default-pm-form.listOffline"),
  loadFailedTitle: () => t("session.default-pm-form.loadFailedTitle"),
  loadFailedBody: (type: string) =>
    t("session.default-pm-form.loadFailedBody", { type }),
  loadFailedPill: () => t("session.default-pm-form.loadFailedPill"),
  rowActions: (title: string) =>
    t("session.default-pm-form.rowActions", { title }),
  placeIn: (title: string, place: number, count: number) =>
    t("session.default-pm-form.placeIn", { title, place, count }),
};

/** One step as typed; `key` stays with the step through edits and moves. */
export interface DefaultPmStepDraft {
  key: string;
  text: string;
}

/** The add and edit form as typed. Numbers stay text until checked. */
export interface DefaultPmForm {
  title: string;
  interval: string;
  lead: string;
  steps: DefaultPmStepDraft[];
  /** Removed steps and where they were, last removal last, for `Undo`. */
  removed: Array<{ step: DefaultPmStepDraft; at: number }>;
  nextKey: number;
}

export function newDefaultPmForm(): DefaultPmForm {
  return {
    title: "",
    interval: "",
    lead: "",
    steps: [],
    removed: [],
    nextKey: 1,
  };
}

export function defaultPmFormOf(pm: DefaultPmInput): DefaultPmForm {
  return {
    title: pm.title,
    interval: String(pm.interval_days),
    lead: String(pm.lead_days),
    steps: pm.steps.map((text, i) => ({ key: `s${i + 1}`, text })),
    removed: [],
    nextKey: pm.steps.length + 1,
  };
}

/** Adds an empty step at the end; it is the form's last step. */
export function addDefaultPmStep(form: DefaultPmForm): DefaultPmForm {
  return {
    ...form,
    steps: [...form.steps, { key: `s${form.nextKey}`, text: "" }],
    nextKey: form.nextKey + 1,
  };
}

export function editDefaultPmStep(
  form: DefaultPmForm,
  key: string,
  text: string,
): DefaultPmForm {
  return {
    ...form,
    steps: form.steps.map((s) => (s.key === key ? { ...s, text } : s)),
  };
}

export function moveDefaultPmStep(
  form: DefaultPmForm,
  key: string,
  direction: "up" | "down",
): DefaultPmForm {
  const from = form.steps.findIndex((s) => s.key === key);
  const to = direction === "up" ? from - 1 : from + 1;
  if (from < 0 || to < 0 || to >= form.steps.length) return form;
  const steps = [...form.steps];
  const [step] = steps.splice(from, 1);
  steps.splice(to, 0, step as DefaultPmStepDraft);
  return { ...form, steps };
}

export function removeDefaultPmStep(
  form: DefaultPmForm,
  key: string,
): DefaultPmForm {
  const at = form.steps.findIndex((s) => s.key === key);
  const step = form.steps[at];
  if (!step) return form;
  return {
    ...form,
    steps: form.steps.filter((s) => s.key !== key),
    removed: [...form.removed, { step, at }],
  };
}

/** Puts the last removed step back where it was. */
export function undoDefaultPmStepRemoval(form: DefaultPmForm): DefaultPmForm {
  const last = form.removed.at(-1);
  if (!last) return form;
  const steps = [...form.steps];
  steps.splice(Math.min(last.at, steps.length), 0, last.step);
  return { ...form, steps, removed: form.removed.slice(0, -1) };
}

const WHOLE = /^\d+$/;

/** A typed number of days, or NaN, which the checks refuse as not whole. */
function days(typed: string): number {
  const trimmed = typed.trim();
  return WHOLE.test(trimmed) ? Number(trimmed) : Number.NaN;
}

/** What the PATCH sends: trimmed, blank steps left out. */
export function defaultPmInputOf(form: DefaultPmForm): DefaultPmInput {
  return normaliseDefaultPmInput({
    title: form.title,
    interval_days: days(form.interval),
    lead_days: days(form.lead),
    steps: form.steps.map((s) => s.text),
  });
}

/** Whether closing the form would lose something typed. `saved` is null when adding. */
export function defaultPmFormDirty(
  form: DefaultPmForm,
  saved: DefaultPmInput | null,
): boolean {
  const typed = {
    title: form.title.trim(),
    interval: form.interval.trim(),
    lead: form.lead.trim(),
    steps: form.steps.map((s) => s.text.trim()).filter((s) => s !== ""),
  };
  const before = saved
    ? {
        title: saved.title.trim(),
        interval: String(saved.interval_days),
        lead: String(saved.lead_days),
        steps: saved.steps,
      }
    : { title: "", interval: "", lead: "", steps: [] as string[] };
  return (
    typed.title !== before.title ||
    typed.interval !== before.interval ||
    typed.lead !== before.lead ||
    typed.steps.length !== before.steps.length ||
    typed.steps.some((s, i) => s !== before.steps[i])
  );
}

const fieldOf: Partial<Record<AssetTypeInputField, DefaultPmFormField>> = {
  "pm.title": "title",
  "pm.interval_days": "interval",
  "pm.lead_days": "lead",
  "pm.steps": "steps",
};

/** The form field a server `invalid` answer names, or null when it is not one of them. */
export function defaultPmFieldOf(
  field: AssetTypeInputField,
): DefaultPmFormField | null {
  return fieldOf[field] ?? null;
}

export interface DefaultPmFormProblem {
  field: DefaultPmFormField;
  problem: AssetTypeProblem;
  message: string;
}

/** The form's problems in field order, each with the words under its field. */
export function defaultPmFormProblems(
  form: DefaultPmForm,
  at: {
    typeName: string;
    others: readonly Pick<DefaultPm, "id" | "title">[];
    currentId?: string;
  },
): DefaultPmFormProblem[] {
  const input = defaultPmInputOf(form);
  return defaultPmInputProblems(input, at.others, at.currentId).flatMap(
    ({ field, problem }) => {
      const formField = defaultPmFieldOf(field);
      return formField
        ? [
            {
              field: formField,
              problem,
              message: defaultPmProblemMessage(problem, {
                typeName: at.typeName,
                intervalDays: input.interval_days,
              }),
            },
          ]
        : [];
    },
  );
}

/** `2 things to fix: PM title, Work order opens`. */
export function defaultPmProblemSummary(
  problems: readonly Pick<DefaultPmFormProblem, "field">[],
): string {
  const fields = defaultPmFormFields.filter((f) =>
    problems.some((p) => p.field === f),
  );
  return t("session.default-pm-form.summary", {
    count: fields.length,
    fields: fields.map((f) => defaultPmFieldLabels[f]).join(", "),
  });
}
