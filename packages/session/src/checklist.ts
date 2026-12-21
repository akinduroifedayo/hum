import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/session";
import { isObject } from "./parse.ts";
import type { LateReason, ReviewResolution } from "./review.ts";
import type { Role } from "./roles.ts";
import { can } from "./roles.ts";
import { mayWorkOn, type SiteCrew, type WorkOrderPlan } from "./schedule.ts";

// Checklists on work orders (#171; WO rule 22, PM rule 11). A Planner builds
// the steps; whoever works on the work order records results and signs it
// off, on the phone with no signal. Results and the sign-off are only ever
// added: two results for one step both stay, and the first to reach Hum
// counts. This module is the one reading of them for the server, the web
// and the phone: each step's status, the counts, what Complete waits for,
// and the follow-up a failed step offers.

export const checklistStepKinds = ["pass_fail", "reading", "note"] as const;
export type ChecklistStepKind = (typeof checklistStepKinds)[number];

export const checklistStepKindLabels: Record<ChecklistStepKind, string> =
  perLanguage(() => ({
    pass_fail: t("session.checklist.checklistStepKindLabels.pass_fail"),
    reading: t("session.checklist.checklistStepKindLabels.reading"),
    note: t("session.checklist.checklistStepKindLabels.note"),
  }));

export const MAX_CHECKLIST_TITLE = 200;
export const MAX_CHECKLIST_SECTION = 120;
export const MAX_CHECKLIST_UNIT = 20;
export const MAX_CHECKLIST_NOTE = 2000;
export const MAX_TEMPLATE_NAME = 120;
export const MAX_TEMPLATE_STEPS = 200;
/** The largest reading or limit Hum keeps, either way of zero. */
export const MAX_READING = 1e12;

/** What a Planner sets on a step; also one step of a template. */
export interface ChecklistStepFields {
  /** Its section's heading; '' for no heading. */
  section: string;
  kind: ChecklistStepKind;
  title: string;
  required: boolean;
  /** Limits and unit, only on a reading; either limit may be open. */
  reading_min: number | null;
  reading_max: number | null;
  reading_unit: string | null;
}

export interface ChecklistStep extends ChecklistStepFields {
  id: string;
  site_id: string;
  work_order_id: string;
  position: number;
  /** The template it was copied from, if any (the copy is the work order's own). */
  from_template_id: string | null;
  version: number;
  /** The route stop it belongs to (#522); absent on an asset's work order. */
  checkpoint_id?: string;
}

export type ChecklistValue =
  | { kind: "pass_fail"; outcome: "pass" | "fail" }
  | { kind: "reading"; reading: number }
  | { kind: "note"; note: string };

export interface ChecklistResult {
  id: string;
  site_id: string;
  work_order_id: string;
  step_id: string;
  value: ChecklistValue;
  /** When the person recorded it, by their device's clock. */
  recorded_at: string;
  recorded_by: string;
  recorded_by_name: string;
  made_offline: boolean;
  /** Hum's arrival order; null while it is only on this phone. */
  sync_seq: number | null;
}

export interface ChecklistSignoff {
  id: string;
  site_id: string;
  work_order_id: string;
  signed_at: string;
  signed_by: string;
  /** Their name when they signed. */
  signed_by_name: string;
  made_offline: boolean;
  /** Hum's arrival order; null while it is only on this phone. */
  sync_seq: number | null;
}

/** A result Hum holds in the review queue (WO rules 18 and 22), open or decided. */
export interface LateChecklistResult {
  review_id: string;
  step_id: string;
  person_id: string;
  value: ChecklistValue | null;
  late_reason: LateReason;
  late_at: string | null;
  status: "open" | "resolved";
  resolution: ReviewResolution | null;
}

export interface ChecklistTemplate {
  id: string;
  site_id: string;
  name: string;
  steps: ChecklistStepFields[];
  source_work_order_id: string | null;
  retired_at: string | null;
  retired_by: string | null;
  version: number;
  created_at: string;
  created_by: string;
}

// Who.

/** Builds checklists and saves templates: the Planner (role table). */
export function mayBuildChecklist(roles: readonly Role[]): boolean {
  return roles.some((r) => can(r, "buildChecklists"));
}

/**
 * Records results, signs off and raises a step's follow-up: the Start and
 * Complete row on the work (WO rule 8), so on assigned work its lead, the
 * others on it, its crew and a Supervisor.
 */
export function mayRecordChecklist(
  plan: Pick<WorkOrderPlan, "lead_id" | "assignee_ids" | "crew_id">,
  personId: string,
  crews: readonly Pick<SiteCrew, "id" | "member_ids">[],
  roles: readonly Role[],
): boolean {
  return (
    roles.some((r) => can(r, "startAndCompleteWork")) &&
    mayWorkOn(plan, personId, crews, roles)
  );
}

// Reading rows.

/** Trimmed the way the database trims. */
export function trimmed(value: string): string {
  // JavaScript's trim takes exactly the characters the database's checks do.
  return value.trim();
}

const isKind = (v: unknown): v is ChecklistStepKind =>
  typeof v === "string" &&
  (checklistStepKinds as readonly string[]).includes(v);

const text = (v: unknown): string | null => (typeof v === "string" ? v : null);

/** A numeric column: a JSON number, or the text `pg` gives for `numeric`. */
function numberOf(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function timeOf(v: unknown): string | null {
  if (v instanceof Date) return v.toISOString();
  return typeof v === "string" ? v : null;
}

function stepFieldsOf(
  row: Record<string, unknown>,
): ChecklistStepFields | null {
  const { section, kind, title, required } = row;
  if (
    typeof section !== "string" ||
    !isKind(kind) ||
    typeof title !== "string" ||
    typeof required !== "boolean"
  )
    return null;
  return {
    section,
    kind,
    title,
    required,
    reading_min: numberOf(row.reading_min),
    reading_max: numberOf(row.reading_max),
    reading_unit: text(row.reading_unit),
  };
}

/** A live step from a row (pull or the server); null when removed or malformed. */
export function checklistStepOf(row: unknown): ChecklistStep | null {
  if (
    !isObject(row) ||
    (row.deleted_at !== null && row.deleted_at !== undefined)
  )
    return null;
  const fields = stepFieldsOf(row);
  const { id, site_id, work_order_id, position } = row;
  if (
    !fields ||
    typeof id !== "string" ||
    typeof site_id !== "string" ||
    typeof work_order_id !== "string" ||
    typeof position !== "number"
  )
    return null;
  return {
    id,
    site_id,
    work_order_id,
    position,
    from_template_id: text(row.from_template_id),
    version: typeof row.version === "number" ? row.version : 0,
    ...(typeof row.checkpoint_id === "string"
      ? { checkpoint_id: row.checkpoint_id }
      : {}),
    ...fields,
  };
}

/** The value a result's columns hold: exactly one of outcome, reading and note. */
export function checklistValueOf(
  row: Record<string, unknown>,
): ChecklistValue | null {
  const outcome = row.outcome ?? null;
  const reading = row.reading ?? null;
  const note = row.note ?? null;
  const given = [outcome, reading, note].filter((v) => v !== null);
  if (given.length !== 1) return null;
  if (outcome === "pass" || outcome === "fail")
    return { kind: "pass_fail", outcome };
  if (reading !== null) {
    const n = numberOf(reading);
    return n === null ? null : { kind: "reading", reading: n };
  }
  if (typeof note === "string" && trimmed(note) !== "")
    return { kind: "note", note };
  return null;
}

export function checklistResultOf(row: unknown): ChecklistResult | null {
  if (!isObject(row)) return null;
  const { id, site_id, work_order_id, step_id, created_by } = row;
  const value = checklistValueOf(row);
  const recorded = timeOf(row.recorded_at);
  if (
    typeof id !== "string" ||
    typeof site_id !== "string" ||
    typeof work_order_id !== "string" ||
    typeof step_id !== "string" ||
    !value ||
    recorded === null
  )
    return null;
  return {
    id,
    site_id,
    work_order_id,
    step_id,
    value,
    recorded_at: recorded,
    recorded_by: typeof created_by === "string" ? created_by : "",
    recorded_by_name: text(row.recorded_by_name) ?? "",
    made_offline: row.made_offline === true,
    sync_seq: numberOf(row.sync_seq),
  };
}

export function checklistSignoffOf(row: unknown): ChecklistSignoff | null {
  if (!isObject(row)) return null;
  const { id, site_id, work_order_id, created_by } = row;
  const signed = timeOf(row.signed_at);
  if (
    typeof id !== "string" ||
    typeof site_id !== "string" ||
    typeof work_order_id !== "string" ||
    signed === null
  )
    return null;
  return {
    id,
    site_id,
    work_order_id,
    signed_at: signed,
    signed_by: typeof created_by === "string" ? created_by : "",
    signed_by_name: text(row.signed_by_name) ?? "",
    made_offline: row.made_offline === true,
    sync_seq: numberOf(row.sync_seq),
  };
}

const LATE_REASONS: readonly LateReason[] = [
  "retired",
  "access_ended",
  "closed",
  "cancelled",
  "completed",
  "signed_off",
];

/** A late result from `GET /api/work-orders/:id/checklist`; null for anything else. */
export function lateChecklistResultOf(
  row: unknown,
): LateChecklistResult | null {
  if (!isObject(row)) return null;
  const { review_id, step_id, person_id, late_reason, status, resolution } =
    row;
  if (
    typeof review_id !== "string" ||
    typeof step_id !== "string" ||
    typeof person_id !== "string" ||
    !LATE_REASONS.includes(late_reason as LateReason) ||
    (status !== "open" && status !== "resolved")
  )
    return null;
  return {
    review_id,
    step_id,
    person_id,
    value: isObject(row.value) ? checklistValueOf(row.value) : null,
    late_reason: late_reason as LateReason,
    late_at: timeOf(row.late_at),
    status,
    resolution:
      resolution === "accepted" ||
      resolution === "noted" ||
      resolution === "rejected"
        ? resolution
        : null,
  };
}

export function checklistTemplateOf(row: unknown): ChecklistTemplate | null {
  if (!isObject(row)) return null;
  const { id, site_id, name, created_by } = row;
  const steps = templateStepsOf(row.steps);
  const created = timeOf(row.created_at);
  if (
    typeof id !== "string" ||
    typeof site_id !== "string" ||
    typeof name !== "string" ||
    !steps ||
    created === null
  )
    return null;
  return {
    id,
    site_id,
    name,
    steps,
    source_work_order_id: text(row.source_work_order_id),
    retired_at: timeOf(row.retired_at),
    retired_by: text(row.retired_by),
    version: typeof row.version === "number" ? row.version : 0,
    created_at: created,
    created_by: typeof created_by === "string" ? created_by : "",
  };
}

/** A template's steps, each exactly the step fields, or null. */
export function templateStepsOf(value: unknown): ChecklistStepFields[] | null {
  if (!Array.isArray(value)) return null;
  const steps: ChecklistStepFields[] = [];
  for (const item of value) {
    if (!isObject(item) || !exactKeys(item, STEP_FIELDS)) return null;
    const fields = stepFieldsOf(item);
    if (!fields) return null;
    steps.push(fields);
  }
  return steps;
}

// What a Planner sends.

const STEP_FIELDS = [
  "section",
  "kind",
  "title",
  "required",
  "reading_min",
  "reading_max",
  "reading_unit",
] as const satisfies readonly (keyof ChecklistStepFields)[];

function exactKeys(value: Record<string, unknown>, keys: readonly string[]) {
  const have = Object.keys(value);
  return have.length === keys.length && have.every((k) => keys.includes(k));
}

const optionalNumber = (v: unknown): v is number | null =>
  v === null || (typeof v === "number" && Number.isFinite(v));
const optionalText = (v: unknown): v is string | null =>
  v === null || typeof v === "string";

/**
 * The step fields a body carries, by shape only (`checklistStepProblem`
 * judges the values): every field for a new step, any of them for an edit.
 */
export function parseChecklistStepChanges(
  value: unknown,
): Partial<ChecklistStepFields> | null {
  if (!isObject(value)) return null;
  const out: Partial<ChecklistStepFields> = {};
  for (const [key, v] of Object.entries(value)) {
    if (key === "section" || key === "title") {
      if (typeof v !== "string") return null;
      out[key] = v;
    } else if (key === "kind") {
      if (!isKind(v)) return null;
      out.kind = v;
    } else if (key === "required") {
      if (typeof v !== "boolean") return null;
      out.required = v;
    } else if (key === "reading_min" || key === "reading_max") {
      if (!optionalNumber(v)) return null;
      out[key] = v;
    } else if (key === "reading_unit") {
      if (!optionalText(v)) return null;
      out.reading_unit = v;
    } else return null;
  }
  return out;
}

/** A new step's fields with the defaults filled: no section, not required, no limits. */
export function newStepFields(
  changes: Partial<ChecklistStepFields>,
): ChecklistStepFields | null {
  if (changes.kind === undefined || changes.title === undefined) return null;
  return {
    section: "",
    required: false,
    reading_min: null,
    reading_max: null,
    reading_unit: null,
    ...changes,
    kind: changes.kind,
    title: changes.title,
  };
}

/** A step's fields as Hum stores them: text trimmed, an empty unit none. */
export function normaliseStepFields(
  fields: ChecklistStepFields,
): ChecklistStepFields {
  const unit =
    fields.reading_unit === null ? null : trimmed(fields.reading_unit);
  return {
    ...fields,
    section: trimmed(fields.section),
    title: trimmed(fields.title),
    reading_unit: unit === "" ? null : unit,
  };
}

export type ChecklistStepField =
  | "section"
  | "title"
  | "reading_min"
  | "reading_max"
  | "reading_unit";
export type ChecklistStepProblem =
  | "blank"
  | "too_long"
  | "out_of_range"
  | "limits_reversed"
  | "reading_only";

/**
 * Why a step can't be saved, beside the field it is about (148-08: an
 * invalid range shows beside the limit and keeps the rest of the form), or
 * null. Judged after `normaliseStepFields`.
 */
export function checklistStepProblem(
  fields: ChecklistStepFields,
): { field: ChecklistStepField; problem: ChecklistStepProblem } | null {
  const f = normaliseStepFields(fields);
  if (f.title === "") return { field: "title", problem: "blank" };
  if (f.title.length > MAX_CHECKLIST_TITLE)
    return { field: "title", problem: "too_long" };
  if (f.section.length > MAX_CHECKLIST_SECTION)
    return { field: "section", problem: "too_long" };
  if (f.kind !== "reading") {
    if (f.reading_min !== null)
      return { field: "reading_min", problem: "reading_only" };
    if (f.reading_max !== null)
      return { field: "reading_max", problem: "reading_only" };
    if (f.reading_unit !== null)
      return { field: "reading_unit", problem: "reading_only" };
    return null;
  }
  if (f.reading_unit !== null && f.reading_unit.length > MAX_CHECKLIST_UNIT)
    return { field: "reading_unit", problem: "too_long" };
  for (const key of ["reading_min", "reading_max"] as const) {
    const v = f[key];
    if (v !== null && Math.abs(v) > MAX_READING)
      return { field: key, problem: "out_of_range" };
  }
  if (
    f.reading_min !== null &&
    f.reading_max !== null &&
    f.reading_min > f.reading_max
  )
    return { field: "reading_max", problem: "limits_reversed" };
  return null;
}

/** A template name's problem, or null. */
export function templateNameProblem(name: string): "blank" | "too_long" | null {
  const t = trimmed(name);
  if (t === "") return "blank";
  return t.length > MAX_TEMPLATE_NAME ? "too_long" : null;
}

/** A template's steps: the work order's live steps in order, as fields only. */
export function templateStepsFrom(
  steps: readonly ChecklistStep[],
): ChecklistStepFields[] {
  return orderedSteps(steps).map((s) => ({
    section: s.section,
    kind: s.kind,
    title: s.title,
    required: s.required,
    reading_min: s.reading_min,
    reading_max: s.reading_max,
    reading_unit: s.reading_unit,
  }));
}

// What a phone sends.

/** A result as a phone sends it: the step and exactly one value. */
export interface ChecklistResultInput {
  step_id: string;
  outcome?: "pass" | "fail";
  reading?: number;
  note?: string;
  /** When the person recorded it; Hum's now when not given. */
  recorded_at?: string;
}

/**
 * The value a result carries, if it fits the step's kind: Pass or Fail (no
 * third), a valid number (outside the limits is still a value), or a note
 * with words in it. An optional note left empty is no result at all.
 */
export function resultValueFor(
  step: Pick<ChecklistStep, "kind">,
  input: Pick<ChecklistResultInput, "outcome" | "reading" | "note">,
): ChecklistValue | null {
  const value = checklistValueOf({
    outcome: input.outcome ?? null,
    reading: input.reading ?? null,
    note: input.note ?? null,
  });
  if (!value || value.kind !== step.kind) return null;
  if (value.kind === "note") {
    const note = trimmed(value.note);
    return note.length > MAX_CHECKLIST_NOTE ? null : { kind: "note", note };
  }
  if (value.kind === "reading" && Math.abs(value.reading) > MAX_READING)
    return null;
  return value;
}

/** A result body or sync change's fields, by shape only. */
export function parseChecklistResultInput(
  value: unknown,
): ChecklistResultInput | null {
  if (!isObject(value)) return null;
  const allowed = ["step_id", "outcome", "reading", "note", "recorded_at"];
  if (Object.keys(value).some((k) => !allowed.includes(k))) return null;
  const { step_id, outcome, reading, note, recorded_at } = value;
  if (typeof step_id !== "string") return null;
  const given = [outcome, reading, note].filter(
    (v) => v !== undefined && v !== null,
  );
  if (given.length !== 1) return null;
  if (outcome != null && outcome !== "pass" && outcome !== "fail") return null;
  if (
    reading != null &&
    (typeof reading !== "number" || !Number.isFinite(reading))
  )
    return null;
  if (note != null && typeof note !== "string") return null;
  if (recorded_at !== undefined && !isTime(recorded_at)) return null;
  return {
    step_id: step_id.toLowerCase(),
    ...(outcome != null ? { outcome } : {}),
    ...(reading != null ? { reading } : {}),
    ...(note != null ? { note } : {}),
    ...(recorded_at !== undefined ? { recorded_at } : {}),
  };
}

function isTime(v: unknown): v is string {
  if (typeof v !== "string") return false;
  const t = new Date(v);
  return !Number.isNaN(t.getTime()) && t.getUTCFullYear() >= 2000;
}

/** A sign-off body or sync change's fields: optionally when they signed. */
export function parseChecklistSignoffInput(
  value: unknown,
): { signed_at?: string } | null {
  if (!isObject(value)) return null;
  if (Object.keys(value).some((k) => k !== "signed_at")) return null;
  if (value.signed_at !== undefined && !isTime(value.signed_at)) return null;
  return value.signed_at === undefined ? {} : { signed_at: value.signed_at };
}

// The run.

/** Steps in the order people see them: by position, then when made. */
export function orderedSteps<T extends Pick<ChecklistStep, "position" | "id">>(
  steps: readonly T[],
): T[] {
  return [...steps].sort(
    (a, b) => a.position - b.position || a.id.localeCompare(b.id),
  );
}

/** Results in the order they reached Hum; ones still on this phone last, as recorded. */
export function arrivalOrder(
  results: readonly ChecklistResult[],
): ChecklistResult[] {
  return [...results].sort((a, b) => {
    if (a.sync_seq !== null && b.sync_seq !== null)
      return a.sync_seq - b.sync_seq;
    if (a.sync_seq !== null) return -1;
    if (b.sync_seq !== null) return 1;
    return 0;
  });
}

export type ReadingCheck =
  | { within: true }
  | {
      within: false;
      side: "over" | "under";
      /** The limit it passed. */
      limit: number;
      /** How far past it, never negative, to the reading's or limit's decimals. */
      by: number;
    };

function decimals(n: number): number {
  const s = String(n);
  const exp = /e([+-]\d+)$/.exec(s);
  const [mantissa = s] = s.split("e");
  const dot = mantissa.indexOf(".");
  const places = dot < 0 ? 0 : mantissa.length - dot - 1;
  return Math.max(0, places - (exp ? Number(exp[1]) : 0));
}

function places(...ns: number[]): number {
  return Math.min(10, Math.max(...ns.map(decimals)));
}

function subtract(a: number, b: number): number {
  const f = 10 ** places(a, b);
  return Math.round(a * f - b * f) / f;
}

/** Where a reading falls against its step's limits (an open limit never fails). */
export function readingCheck(
  step: Pick<ChecklistStep, "reading_min" | "reading_max">,
  reading: number,
): ReadingCheck {
  if (step.reading_max !== null && reading > step.reading_max)
    return {
      within: false,
      side: "over",
      limit: step.reading_max,
      by: subtract(reading, step.reading_max),
    };
  if (step.reading_min !== null && reading < step.reading_min)
    return {
      within: false,
      side: "under",
      limit: step.reading_min,
      by: subtract(step.reading_min, reading),
    };
  return { within: true };
}

export type StepStatus =
  | "blank"
  | "pass"
  | "fail"
  | "in_limits"
  | "outside_limits"
  | "noted";

export interface StepState {
  step: ChecklistStep;
  /** Its number in the whole checklist, from 1 ("step 4"). */
  number: number;
  /** From the result that counts: the first to reach Hum. */
  status: StepStatus;
  counted: ChecklistResult | null;
  /** For an outside-limits reading: which limit, and how far past it. */
  outside: Extract<ReadingCheck, { within: false }> | null;
  /** Every result for it, in arrival order, the counted one first. */
  results: ChecklistResult[];
  /** Its results Hum holds in the review queue, open or decided. */
  late: LateChecklistResult[];
  /** A result for it reached Hum, or will, after the sign-off (148-22). */
  after_signoff: boolean;
  /** Required with no result: Complete waits for it. */
  missing: boolean;
  /** A Fail or a reading outside its limits offers a linked follow-up. */
  offers_follow_up: boolean;
}

export interface ChecklistCounts {
  /** Steps with a result. */
  done: number;
  total: number;
  /** Required steps with no result. */
  required_left: number;
}

export interface ChecklistSection extends ChecklistCounts {
  /** Its heading; '' for steps under none. */
  name: string;
  steps: StepState[];
}

export interface ChecklistState extends ChecklistCounts {
  /**
   * The work order has steps, for a work type that requires a checklist (WO
   * rule 11). A route keeps its own when every stop with steps was skipped
   * or left out, though none of them holds Complete then (#522).
   */
  attached: boolean;
  sections: ChecklistSection[];
  /** The first required step with no result, where "Complete" links to. */
  first_missing_step_id: string | null;
  /** Every required step has a result: Complete may go ahead (WO rule 22). */
  done_for_complete: boolean;
  /** A result is recorded: existing steps stay as they are; steps can still be added. */
  started: boolean;
  signoff: ChecklistSignoff | null;
  signer_id: string | null;
}

/** Whether a result reached Hum, or will, after the sign-off did. */
function afterSignoff(
  result: ChecklistResult,
  signoff: ChecklistSignoff | null,
): boolean {
  if (!signoff) return false;
  if (result.sync_seq !== null)
    return signoff.sync_seq !== null && result.sync_seq > signoff.sync_seq;
  return signoff.sync_seq !== null || result.recorded_at > signoff.signed_at;
}

function statusOf(
  step: ChecklistStep,
  value: ChecklistValue,
): { status: StepStatus; outside: StepState["outside"] } {
  if (value.kind === "pass_fail")
    return { status: value.outcome, outside: null };
  if (value.kind === "note") return { status: "noted", outside: null };
  const check = readingCheck(step, value.reading);
  return check.within
    ? { status: "in_limits", outside: null }
    : { status: "outside_limits", outside: check };
}

/**
 * A work order's checklist as everyone sees it (WO rule 22): each step's
 * status from the first result to reach Hum, the section and summary
 * counts, the first blank required step, and whether Complete may go
 * ahead. A Fail or a valid reading outside its limits counts as recorded.
 * `late` are its results in the review queue; they never count.
 */
export function checklistState({
  steps,
  results,
  signoff = null,
  late = [],
  attached = steps.length > 0,
}: {
  steps: readonly ChecklistStep[];
  results: readonly ChecklistResult[];
  signoff?: ChecklistSignoff | null;
  late?: readonly LateChecklistResult[];
  /** Given when `steps` leaves out a route's skipped or left-out stops. */
  attached?: boolean;
}): ChecklistState {
  const arrived = arrivalOrder(results);
  const sections: ChecklistSection[] = [];
  let number = 0;
  for (const step of orderedSteps(steps)) {
    number += 1;
    const mine = arrived.filter((r) => r.step_id === step.id);
    const counted = mine[0] ?? null;
    const judged = counted
      ? statusOf(step, counted.value)
      : { status: "blank" as const, outside: null };
    const lateHere = late.filter((l) => l.step_id === step.id);
    const state: StepState = {
      step,
      number,
      status: judged.status,
      counted,
      outside: judged.outside,
      results: mine,
      late: lateHere,
      after_signoff:
        mine.some((r) => afterSignoff(r, signoff)) ||
        lateHere.some((l) => l.late_reason === "signed_off"),
      missing: step.required && counted === null,
      offers_follow_up:
        judged.status === "fail" || judged.status === "outside_limits",
    };
    let section = sections.find((s) => s.name === step.section);
    if (!section) {
      section = { name: step.section, steps: [], ...countsOf([]) };
      sections.push(section);
    }
    section.steps.push(state);
  }
  for (const section of sections)
    Object.assign(section, countsOf(section.steps));
  const all = sections.flatMap((s) => s.steps);
  const counts = countsOf(all);
  const required = new Set(
    all.filter(({ step }) => step.required).map(({ step }) => step.id),
  );
  let signer =
    required.size === 0 ? (arrived.at(-1)?.recorded_by ?? null) : null;
  if (required.size > 0 && counts.required_left === 0) {
    for (const result of arrived) {
      if (required.delete(result.step_id) && required.size === 0) {
        signer = result.recorded_by;
        break;
      }
    }
  }
  return {
    ...counts,
    attached,
    sections,
    first_missing_step_id: all.find((s) => s.missing)?.step.id ?? null,
    done_for_complete: counts.required_left === 0,
    started: results.length > 0,
    signoff,
    signer_id: signer,
  };
}

/** Each short checklist shows results in display order, including failures. On long lists a single bar keeps each result legible as a share of the total. */
export function checklistProgress(state: ChecklistState) {
  if (state.total > 16)
    return [{ id: "total", fraction: state.done / state.total }];
  return state.sections.flatMap((section) =>
    section.steps.map((row) => ({
      id: row.step.id,
      fraction: row.counted === null ? 0 : 1,
    })),
  );
}

function countsOf(steps: readonly StepState[]): ChecklistCounts {
  return {
    done: steps.filter((s) => s.counted !== null).length,
    total: steps.length,
    required_left: steps.filter((s) => s.missing).length,
  };
}

/**
 * What close-out reads (`closeOutMissing`): whether the work order has a
 * checklist at all, and if so whether Complete may go ahead and where to go.
 */
export type ChecklistGate =
  | { attached: false }
  | {
      attached: true;
      required_left: number;
      first_missing_step_id: string | null;
    };

export function checklistGate(state: ChecklistState): ChecklistGate {
  if (!state.attached) return { attached: false };
  return {
    attached: true,
    required_left: state.required_left,
    first_missing_step_id: state.first_missing_step_id,
  };
}

/** Whether the result that completed the checklist belongs to this person. */
export function maySignOff(state: ChecklistState, personId: string): boolean {
  return state.signoff === null && state.signer_id === personId;
}

// Words.

/** `3 of 5 done · 2 required left`, or `5 of 5 done`. */
export function checklistCountLine(counts: ChecklistCounts): string {
  const done = t("session.checklist.checklistCountLine.done", {
    done: counts.done,
    total: counts.total,
  });
  return counts.required_left > 0
    ? t("session.checklist.checklistCountLine", {
        done,
        required_left: counts.required_left,
      })
    : done;
}

/** A number with the decimals it is shown with (`11.0` beside `12.4`). */
function fixed(n: number, digits: number): string {
  return n.toFixed(digits);
}

/** A reading with its unit: `12.4 mm/s`. */
export function readingLine(
  step: Pick<ChecklistStep, "reading_unit">,
  reading: number,
): string {
  return step.reading_unit
    ? `${reading} ${step.reading_unit}`
    : String(reading);
}

/** `12.4 mm/s · 1.4 over the 11.0 limit`, the outside-limits line (#171). */
export function outsideLimitsLine(
  step: Pick<ChecklistStep, "reading_min" | "reading_max" | "reading_unit">,
  reading: number,
): string | null {
  const check = readingCheck(step, reading);
  if (check.within) return null;
  const digits = places(reading, check.limit);
  return t(
    check.side === "over"
      ? "session.checklist.outsideLimitsLine.over"
      : "session.checklist.outsideLimitsLine.under",
    {
      readingLine: readingLine(step, reading),
      fixed: fixed(check.by, digits),
      fixed2: fixed(check.limit, digits),
    },
  );
}

/** The limits as a line under a reading step: `Limits 2.0–11.0 mm/s`, `At most 11 mm/s`. */
export function limitsLine(
  step: Pick<ChecklistStep, "reading_min" | "reading_max" | "reading_unit">,
): string | null {
  const unit = step.reading_unit ? ` ${step.reading_unit}` : "";
  const { reading_min: min, reading_max: max } = step;
  if (min !== null && max !== null) {
    const digits = places(min, max);
    return t("session.checklist.limitsLine", {
      fixed: fixed(min, digits),
      fixed2: fixed(max, digits),
      unit,
    });
  }
  if (max !== null) return t("session.checklist.limitsLine.2", { max, unit });
  if (min !== null) return t("session.checklist.limitsLine.3", { min, unit });
  return null;
}

/** `Signed off by Dana Reyes`; the screen adds the time in the site's zone. */
export function signedOffLine(
  signoff: Pick<ChecklistSignoff, "signed_by_name">,
) {
  return t("session.checklist.signedOffLine", {
    signed_by_name: signoff.signed_by_name,
  });
}

export const RECORDED_AFTER_SIGNOFF = t(
  "session.checklist.RECORDED_AFTER_SIGNOFF",
);
export const CHECKLIST_FROZEN_LINE = t(
  "session.checklist.CHECKLIST_FROZEN_LINE",
);

// The follow-up a step offers (WO rules 13 and 22, PM rule 11).

export interface ChecklistFollowUp {
  follow_up_of: string;
  follow_up_step_id: string;
  asset_id: string | null;
  location_id: string;
  work_type: "corrective";
  title: string;
  description: string;
  /** `Prefilled with M-304, WO-1056 and step 4`. */
  line: string;
}

/**
 * The linked Corrective follow-up a Fail or an outside-limits reading
 * offers, pre-filled with the asset, the source work order and the step.
 * Raising it is optional, and the parent can still be completed. Null for
 * a step that offers none.
 */
export function followUpFor(
  order: {
    id: string;
    code: string | null;
    asset_id: string | null;
    location_id: string;
  },
  assetCode: string | null,
  state: StepState,
): ChecklistFollowUp | null {
  if (!state.offers_follow_up || !state.counted) return null;
  const { step } = state;
  const value = state.counted.value;
  const what =
    value.kind === "reading"
      ? (outsideLimitsLine(step, value.reading) ??
        readingLine(step, value.reading))
      : t("session.checklist.followUpFor.what");
  const source = order.code ?? t("session.checklist.followUpFor.source");
  const named = [
    assetCode,
    order.code,
    t("session.checklist.followUpFor.named", { number: state.number }),
  ].filter((x): x is string => x !== null);
  const last = named.pop() as string;
  const prefilled =
    named.length > 0
      ? t("session.checklist.followUpFor.prefilled", {
          join: named.join(", "),
          last,
        })
      : last;
  return {
    follow_up_of: order.id,
    follow_up_step_id: step.id,
    asset_id: order.asset_id,
    location_id: order.location_id,
    work_type: "corrective",
    title:
      `${state.status === "fail" ? t("session.checklist.followUpFor.title") : t("session.checklist.followUpFor.title.2")}: ${step.title}`.slice(
        0,
        MAX_CHECKLIST_TITLE,
      ),
    description: t("session.checklist.followUpFor.description", {
      source,
      number: state.number,
      title: step.title,
      what,
    }),
    line: t("session.checklist.followUpFor.line", { prefilled }),
  };
}
