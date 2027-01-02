import {
  type ChecklistFinding,
  type ChecklistResult,
  type ChecklistResultInput,
  type ChecklistSignoff,
  type ChecklistState,
  type ChecklistStep,
  type ChecklistStepFields,
  type ChecklistStepKind,
  type ChecklistTemplate,
  type CheckpointResult,
  checklistCountLine,
  checklistFindingOf,
  checklistResultOf,
  checklistSignoffOf,
  checklistState,
  checklistStepKindLabels,
  checklistStepOf,
  checklistStepProblem,
  checklistTemplateOf,
  checkpointResultOf,
  checkpointShown,
  countedCheckpointResults,
  creditedWords,
  findingLines,
  findingWords,
  type LateChecklistResult,
  lateChecklistResultOf,
  limitsLine,
  normaliseStepFields,
  orderedSteps,
  outsideLimitsLine,
  RECORDED_AFTER_SIGNOFF,
  readingLine,
  resultValueFor,
  type StepState,
  signedOffLine,
  siteClock,
  stepsHoldingComplete,
  type WorkOrder,
  type WorkOrderCheckpoint,
  workOrderCheckpointOf,
} from "@hum/session";
import { checklistCopy as words } from "./checklist-copy.ts";
import type { IconId } from "./shell-model.ts";
import type { WorkOrdersFailure } from "./work-orders-api.ts";

// A work order's checklist on the web (#171; WO rule 22): what the sheet
// reads from Hum, the Planner's one-step editor, the rows everyone sees and
// what close-out waits for. Status, counts and wording come from
// `checklistState` and its helpers in `@hum/session`; nothing here judges a
// result on its own.

/** `GET /api/work-orders/:id/checklist`, read the way the session reads rows. */
export interface ChecklistRecord {
  steps: ChecklistStep[];
  results: ChecklistResult[];
  signoff: ChecklistSignoff | null;
  late: LateChecklistResult[];
  /** A route's stops on this work order and how they were decided; empty for any other (#522). */
  checkpoints: WorkOrderCheckpoint[];
  checkpointResults: CheckpointResult[];
  /** Its failed steps and out-of-range readings, and what was decided (#1701). */
  findings: ChecklistFinding[];
  /** What the person asking may do now (Hum's answer, not guessed here). */
  may: {
    build: boolean;
    record: boolean;
    sign: boolean;
    recheck?: boolean;
    waive?: boolean;
  };
}

/** Only the checkpoints issued with this order. PM versions can change mid-cycle. */
export function orderWalk(
  record: Pick<ChecklistRecord, "steps" | "checkpoints" | "checkpointResults">,
  assets: ReadonlyMap<string, { name: string; code?: string | null }>,
) {
  const results = countedCheckpointResults(record.checkpointResults);
  const links = new Map<string, string>();
  for (const step of orderedSteps(record.steps)) {
    if (step.checkpoint_id && !links.has(step.checkpoint_id))
      links.set(step.checkpoint_id, step.id);
  }
  const walk = new Map<
    string,
    {
      position: number;
      name?: string;
      code?: string | null;
      status: Exclude<ReturnType<typeof checkpointShown>, "dropped">;
      stepId?: string;
    }
  >();
  for (const checkpoint of [...record.checkpoints].sort(
    (a, b) => a.position - b.position,
  )) {
    const status = checkpointShown(checkpoint, results);
    if (status === "dropped") continue;
    const asset = assets.get(checkpoint.asset_id);
    walk.set(checkpoint.id, {
      position: checkpoint.position,
      name: asset?.name,
      code: asset?.code,
      status,
      stepId: links.get(checkpoint.id),
    });
  }
  return walk;
}
export type OrderWalk = ReturnType<typeof orderWalk>;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function listOf<T>(
  value: unknown,
  read: (row: unknown) => T | null,
): T[] | null {
  if (!Array.isArray(value)) return null;
  const list: T[] = [];
  for (const row of value) {
    const item = read(row);
    if (item === null) return null;
    list.push(item);
  }
  return list;
}

function readResult(row: unknown): ChecklistResult | null {
  if (
    !isObject(row) ||
    !isObject(row.value) ||
    typeof row.recorded_by !== "string"
  )
    return null;
  // REST supplies the result value and actor that the server parsed from the database row.
  const result = checklistResultOf({
    ...row,
    ...row.value,
    created_by: row.recorded_by,
  });
  return result?.value.kind === row.value.kind ? result : null;
}

export function parseChecklistRecord(body: unknown): ChecklistRecord | null {
  if (!isObject(body) || !isObject(body.may)) return null;
  const { build, record, sign } = body.may;
  if (
    typeof build !== "boolean" ||
    typeof record !== "boolean" ||
    typeof sign !== "boolean"
  )
    return null;
  const steps = listOf(body.steps, checklistStepOf);
  const results = listOf(body.results, readResult);
  const late = listOf(body.late_results, (row) => {
    if (!isObject(row)) return null;
    const parsed = lateChecklistResultOf(row);
    if (parsed && isObject(row.value) && parsed.value?.kind !== row.value.kind)
      return null;
    return parsed;
  });
  const signoff = isObject(body.signoff)
    ? checklistSignoffOf({
        ...body.signoff,
        created_by: body.signoff.signed_by,
      })
    : null;
  const checkpoints = listOf(body.checkpoints ?? [], workOrderCheckpointOf);
  const checkpointResults = listOf(
    body.checkpoint_results ?? [],
    checkpointResultOf,
  );
  if (!steps || !results || !late || (body.signoff !== null && !signoff))
    return null;
  const findings = listOf(body.findings ?? [], checklistFindingOf);
  if (!checkpoints || !checkpointResults || !findings) return null;
  return {
    steps,
    results,
    signoff,
    late,
    checkpoints,
    checkpointResults,
    findings,
    may: {
      build,
      record,
      sign,
      recheck: body.may.recheck === true,
      waive: body.may.waive === true,
    },
  };
}

export function parseTemplates(body: unknown): ChecklistTemplate[] | null {
  return isObject(body) ? listOf(body.templates, checklistTemplateOf) : null;
}

export function parseTemplate(body: unknown): ChecklistTemplate | null {
  return isObject(body) ? checklistTemplateOf(body.template) : null;
}

/** The ids of the steps that hold Complete: none at a stop skipped or left out (#522). */
const holdingOf = (record: ChecklistRecord) =>
  new Set(
    stepsHoldingComplete(
      record.steps,
      record.checkpoints,
      record.checkpointResults,
    ).map((step) => step.id),
  );

/** Every step in order; the ones that don't hold Complete are never missing. */
export function stateOf(record: ChecklistRecord): ChecklistState {
  const state = checklistState({
    steps: record.steps,
    results: record.results,
    signoff: record.signoff,
    late: record.late,
  });
  if (record.checkpoints.length === 0) return state;
  const holding = holdingOf(record);
  const sections = state.sections.map((section) => {
    const steps = section.steps.map((step) => ({
      ...step,
      missing: step.missing && holding.has(step.step.id),
    }));
    return {
      ...section,
      steps,
      required_left: steps.filter((step) => step.missing).length,
    };
  });
  const missing = sections.flatMap((section) =>
    section.steps.filter((step) => step.missing),
  );
  return {
    ...state,
    sections,
    required_left: missing.length,
    first_missing_step_id: missing[0]?.step.id ?? null,
    done_for_complete: missing.length === 0,
  };
}

/** The steps the next-step line picks from: not one at a stop skipped or left out. */
export function stepsToDoOf(
  record: ChecklistRecord,
): Pick<ChecklistState, "sections" | "total"> {
  const { sections, total } = stateOf(record);
  const holding = holdingOf(record);
  return {
    total,
    sections: sections.map((section) => ({
      ...section,
      steps: section.steps.filter((step) => holding.has(step.step.id)),
    })),
  };
}

/** Templates a Planner can apply: live ones, by name. */
export function offeredTemplates(
  templates: readonly ChecklistTemplate[],
): ChecklistTemplate[] {
  return templates
    .filter((t) => t.retired_at === null)
    .sort((a, b) => a.name.localeCompare(b.name));
}

// The one-step editor (148-04–08). Limits stay text until Save step.

export interface StepDraft {
  section: string;
  kind: ChecklistStepKind;
  title: string;
  required: boolean;
  min: string;
  max: string;
  unit: string;
}

export type StepDraftField =
  | "section"
  | "title"
  | "reading_min"
  | "reading_max"
  | "reading_unit";

/** A step's draft, or a new step's under the section it is added to. */
export function draftOfStep(
  step: ChecklistStepFields | null,
  section = "",
): StepDraft {
  if (!step)
    return {
      section,
      kind: "pass_fail",
      title: "",
      required: false,
      min: "",
      max: "",
      unit: "",
    };
  return {
    section: step.section,
    kind: step.kind,
    title: step.title,
    required: step.required,
    min: step.reading_min === null ? "" : String(step.reading_min),
    max: step.reading_max === null ? "" : String(step.reading_max),
    unit: step.reading_unit ?? "",
  };
}

/** Whether anything in the editor differs from what it opened with. */
export const stepDraftChanged = (opened: StepDraft, now: StepDraft): boolean =>
  (Object.keys(opened) as (keyof StepDraft)[]).some(
    (field) => opened[field] !== now[field],
  );

const numberOf = (text: string): number | null | "bad" => {
  const t = text.trim();
  if (t === "") return null;
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(t)) return "bad";
  const n = Number(t);
  return Number.isFinite(n) ? n : "bad";
};

export function resultOfDraft(
  step: ChecklistStep,
  draft: string,
): ChecklistResultInput | null {
  const reading = step.kind === "reading" ? numberOf(draft) : null;
  const value = resultValueFor(step, {
    ...(typeof reading === "number" ? { reading } : {}),
    ...(step.kind === "note" ? { note: draft } : {}),
  });
  if (value?.kind === "reading")
    return { step_id: step.id, reading: value.reading };
  if (value?.kind === "note") return { step_id: step.id, note: value.note };
  return null;
}

export type StepDraftCheck =
  | { ok: true; fields: ChecklistStepFields }
  | { ok: false; field: StepDraftField; message: string };

/**
 * The fields a draft stands for, or the one problem to show beside its
 * field. Limits and unit only count on a Reading, so changing the type
 * never leaves a hidden value behind.
 */
export function checkStepDraft(draft: StepDraft): StepDraftCheck {
  const reading = draft.kind === "reading";
  const min = reading ? numberOf(draft.min) : null;
  const max = reading ? numberOf(draft.max) : null;
  if (min === "bad")
    return { ok: false, field: "reading_min", message: words.notNumber };
  if (max === "bad")
    return { ok: false, field: "reading_max", message: words.notNumber };
  const fields = normaliseStepFields({
    section: draft.section,
    kind: draft.kind,
    title: draft.title,
    required: draft.required,
    reading_min: min,
    reading_max: max,
    reading_unit: reading ? draft.unit : null,
  });
  const found = checklistStepProblem(fields);
  if (!found) return { ok: true, fields };
  return { ok: false, field: found.field, message: problemText(found) };
}

function problemText({
  field,
  problem,
}: NonNullable<ReturnType<typeof checklistStepProblem>>): string {
  if (problem === "limits_reversed") return words.limitsReversed;
  if (problem === "out_of_range") return words.outOfRange;
  if (field === "title")
    return problem === "blank" ? words.titleBlank : words.titleLong;
  if (field === "section") return words.sectionLong;
  if (field === "reading_unit") return words.unitLong;
  return words.notNumber;
}

/** Only what changed on an existing step, for one PATCH; empty is nothing to save. */
export function stepChanges(
  step: ChecklistStepFields,
  fields: ChecklistStepFields,
): Partial<ChecklistStepFields> {
  const out: Partial<ChecklistStepFields> = {};
  for (const key of Object.keys(fields) as (keyof ChecklistStepFields)[])
    if (step[key] !== fields[key])
      (out as Record<string, unknown>)[key] = fields[key];
  return out;
}

/** Section names already used, for the editor's suggestions. */
export function sectionNames(steps: readonly ChecklistStep[]): string[] {
  return [...new Set(steps.map((s) => s.section).filter((s) => s !== ""))];
}

/**
 * Where a step added to an earlier section belongs: after that section's
 * last step, so numbers run in the order people read (null when it is
 * already there). Only before the first result, when order may change.
 */
export function orderAfterAdd(
  steps: readonly ChecklistStep[],
  added: ChecklistStep,
): string[] | null {
  const ordered = [...steps]
    .filter((s) => s.id !== added.id)
    .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
  const lastOfSection = ordered.findLastIndex(
    (s) => s.section === added.section,
  );
  if (lastOfSection < 0 || lastOfSection === ordered.length - 1) return null;
  const ids = ordered.map((s) => s.id);
  ids.splice(lastOfSection + 1, 0, added.id);
  return ids;
}

// The rows (Quiet Flow states, #171).

export const kindIcons: Record<ChecklistStepKind, IconId> = {
  pass_fail: "checklist",
  reading: "reading",
  note: "note",
};

export type ResultTone = "clear" | "redline" | "amber" | "plain";

/** A result in words and an icon, never colour alone. */
export interface ResultLine {
  icon: IconId;
  tone: ResultTone;
  label: string;
  detail: string | null;
}

export interface FollowUpRow {
  id: string;
  /** `WO-1057 · Replace drive bearing`, or `Code given when it uploads`. */
  label: string;
  status: WorkOrder["status"];
  approval: WorkOrder["approval"];
}

export interface StepRow {
  id: string;
  number: number;
  title: string;
  kindIcon: IconId;
  kindLabel: string;
  required: boolean;
  /** `Limits 2.0–11.0 mm/s`, on a reading with limits. */
  limits: string | null;
  result: ResultLine | null;
  /** Who recorded the counted result and when, in the site's time. */
  by: string | null;
  /** Required, blank, and someone tried Complete: circle-bang + Required. */
  missing: boolean;
  afterSignoff: ResultLine | null;
  followUps: FollowUpRow[];
  /** Who has its finding, or why it needs no action (#1701). */
  finding: string[];
  /** Its finding has no live work and no reason, so a follow-up may be raised. */
  unanswered: boolean;
  /** That finding, once Hum has it: what a link or a reason answers (#1701). */
  answers: Pick<ChecklistFinding, "id" | "kind"> | null;
}

export interface SectionView {
  key: string;
  /** Its heading; null for steps under none. */
  heading: string | null;
  count: string;
  steps: StepRow[];
}

export function resultLine(state: StepState): ResultLine | null {
  const value = state.counted?.value;
  if (!value) return null;
  switch (state.status) {
    case "pass":
      return {
        icon: "status-complete",
        tone: "clear",
        label: words.pass,
        detail: null,
      };
    case "fail":
      return {
        icon: "alert",
        tone: "redline",
        label: words.fail,
        detail: null,
      };
    case "outside_limits":
      return value.kind === "reading"
        ? {
            icon: "warning",
            tone: "amber",
            label: words.outsideLimits,
            detail: outsideLimitsLine(state.step, value.reading),
          }
        : null;
    case "in_limits":
      return value.kind === "reading"
        ? {
            icon: "status-complete",
            tone: "clear",
            label: words.withinLimits,
            detail: readingLine(state.step, value.reading),
          }
        : null;
    case "noted":
      return value.kind === "note"
        ? {
            icon: "note",
            tone: "plain",
            label: words.noted,
            detail: value.note,
          }
        : null;
    default:
      return null;
  }
}

/**
 * The checklist as sections of rows. `followUps` are the site's work
 * orders; a row lists those raised from its step or linked to its finding.
 * `missingShown` marks blank required steps once someone tried Complete.
 */
export function checklistSections(
  state: ChecklistState,
  {
    timeZone,
    followUps,
    missingShown,
    findings = [],
    finished = false,
    nameOf = () => null,
  }: {
    timeZone: string;
    followUps: readonly Pick<
      WorkOrder,
      | "id"
      | "code"
      | "title"
      | "title_by"
      | "status"
      | "approval"
      | "follow_up_step_id"
      | "lead_id"
    >[];
    missingShown: boolean;
    findings?: readonly ChecklistFinding[];
    /** The work order is Complete or Closed. */
    finished?: boolean;
    nameOf?: (personId: string) => string | null | undefined;
  },
): SectionView[] {
  const answersOf = (stepId: string) => {
    const finding = findings.find((f) => f.step_id === stepId);
    const linked = followUps.filter(
      (w) => w.follow_up_step_id === stepId || w.id === finding?.work_order_id,
    );
    // The list can be newer than the checklist: work raised or cancelled since.
    const live = linked.find((w) => w.status !== "cancelled");
    const elsewhere =
      !!finding?.work_order_id &&
      !linked.some((w) => w.id === finding.work_order_id);
    const answered = !!live || elsewhere;
    const unanswered =
      finding?.another_repair === true ||
      (!answered && !finding?.decision && !finding?.settled_by);
    return {
      linked,
      unanswered,
      answers:
        unanswered && finding ? { id: finding.id, kind: finding.kind } : null,
      finding: finding
        ? findingLines(
            {
              ...finding,
              responsible_id: live
                ? live.lead_id
                : elsewhere
                  ? finding.responsible_id
                  : null,
              decision: answered ? null : finding.decision,
            },
            { finished, timeZone, nameOf },
          )
        : [],
    };
  };
  return state.sections.map((section, i) => ({
    key: `${i}-${section.name}`,
    heading: section.name === "" ? null : section.name,
    count: checklistCountLine(section),
    steps: section.steps.map((s) => {
      const { linked, unanswered, answers, finding } = answersOf(s.step.id);
      return {
        unanswered,
        answers,
        finding,
        id: s.step.id,
        number: s.number,
        title: s.step.title,
        kindIcon: kindIcons[s.step.kind],
        kindLabel: checklistStepKindLabels[s.step.kind],
        required: s.step.required,
        limits: s.step.kind === "reading" ? limitsLine(s.step) : null,
        result: resultLine(s),
        by: s.counted
          ? words.by(
              s.counted.recorded_by_name,
              siteClock(s.counted.recorded_at, timeZone),
            )
          : null,
        missing: missingShown && s.missing,
        afterSignoff: s.after_signoff
          ? {
              icon: "history",
              tone: "plain",
              label: RECORDED_AFTER_SIGNOFF,
              detail: null,
            }
          : null,
        followUps: linked.map((w) => ({
          id: w.id,
          label:
            w.code === null
              ? words.followUpUploading
              : `${w.code} · ${creditedWords(w.title, w.title_by)}`,
          status: w.status,
          approval: w.approval,
        })),
      };
    }),
  }));
}

/** The summary under the heading: counts, then who signed it off and when. */
export function checklistSummary(
  state: ChecklistState,
  timeZone: string,
): { count: string; signedOff: string | null } {
  return {
    count: checklistCountLine(state),
    signedOff: state.signoff
      ? `${signedOffLine(state.signoff)} · ${siteClock(state.signoff.signed_at, timeZone)}`
      : null,
  };
}

// What close-out waits for (DESIGN "Close-out and follow-up").

export interface ChecklistBlock {
  left: number;
  stepId: string;
  number: number;
  title: string;
  body: string;
  goTo: string;
}

/** The exact count of blank required steps and the first of them, or null when Complete may go ahead. */
export function checklistBlock(
  state: ChecklistState | null,
): ChecklistBlock | null {
  if (!state || state.first_missing_step_id === null) return null;
  const first = state.sections
    .flatMap((s) => s.steps)
    .find((s) => s.step.id === state.first_missing_step_id);
  if (!first) return null;
  return {
    left: state.required_left,
    stepId: first.step.id,
    number: first.number,
    title: words.blockTitle(state.required_left),
    body: words.blockBody,
    goTo: words.goToStep(first.number),
  };
}

/** The close-out's checklist row: the count line, or that there is none. */
export function closeOutChecklistLine(state: ChecklistState | null): string {
  return state && state.total > 0 ? checklistCountLine(state) : words.emptyRead;
}

/** The DOM id a step's row carries, for "Go to step 4". */
export function stepAnchor(stepId: string): string {
  return `checklist-step-${stepId}`;
}

/** The DOM id a work order's Checklist section carries, for "Go to Checklist". */
export function checklistAnchor(orderId: string): string {
  return `checklist-${orderId}`;
}

// Hum's refusals of a Planner's change.

const REFUSALS = Object.keys(words.refused) as (keyof typeof words.refused)[];

/** A field problem Hum named, to show beside its field; null for anything else. */
export function refusedField(
  failure: WorkOrdersFailure,
): { field: StepDraftField | "name"; message: string } | null {
  if (failure.error !== "invalid") return null;
  const { field, problem } = failure;
  if (field === "name")
    return {
      field,
      message:
        problem === "too_long"
          ? words.templateNameLong
          : words.templateNameBlank,
    };
  if (
    field === "section" ||
    field === "title" ||
    field === "reading_min" ||
    field === "reading_max" ||
    field === "reading_unit"
  ) {
    const known =
      problem === "blank" ||
      problem === "too_long" ||
      problem === "out_of_range" ||
      problem === "limits_reversed" ||
      problem === "reading_only";
    return {
      field,
      message: known ? problemText({ field, problem }) : words.notNumber,
    };
  }
  return null;
}

/** A checklist refusal's words, or null when it isn't one. */
export function checklistRefusal(failure: WorkOrdersFailure): string | null {
  if (failure.error in findingWords.refused)
    return findingWords.refused[
      failure.error as keyof typeof findingWords.refused
    ];
  const found = REFUSALS.find((r) => r === failure.error);
  return found ? words.refused[found] : null;
}

/** Whether the checklist should be read again after this refusal. */
export function refusalRereads(failure: WorkOrdersFailure): boolean {
  return (
    failure.error === "checklist_frozen" ||
    failure.error === "checklist_signed_off" ||
    failure.error === "checklist_signer_required" ||
    failure.error === "checklist_incomplete" ||
    failure.error === "checklist_step_removed" ||
    failure.error === "work_order_not_assigned" ||
    failure.error === "checklist_order_changed" ||
    failure.error === "not_found" ||
    failure.error === "role_refused" ||
    failure.error === "work_order_locked" ||
    failure.error in findingWords.refused
  );
}

let wanted: { id: string; step: string } | null = null;
export function focusInspectionStep(id: string, step: string) {
  wanted = { id, step };
}
export function landInspection(id: string) {
  if (wanted?.id !== id) return;
  const row = document.getElementById(stepAnchor(wanted.step));
  if (!row) return;
  wanted = null;
  row.scrollIntoView({ block: "center" });
  row.focus({ preventScroll: true });
}
