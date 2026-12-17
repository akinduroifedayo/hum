import { t } from "@hum/i18n/session";
import {
  type ChecklistStepFields,
  type ChecklistTemplate,
  MAX_TEMPLATE_STEPS,
  normaliseStepFields,
  templateStepsOf,
} from "./checklist.ts";
import { MAX_PARTS } from "./close-out.ts";
import { isObject } from "./parse.ts";
import {
  isLinkedPlannedPart,
  isPmCarriesRefusal,
  type PlannedPart,
  type PlannedPartInput,
  type PmCarriesRefusal,
  readPlannedPartInputs,
  readPlannedParts,
  readPmChecklist,
} from "./pm-carries.ts";
import {
  type IntervalChange,
  type IntervalMeter,
  intervalVersionNote,
  readIntervalChange,
  readIntervalMeter,
} from "./pm-interval-proposal.ts";
import {
  type PmTriggerSettings,
  readPmTriggerSettings,
} from "./pm-meter-read.ts";
import type { PmAnyOpenOrder } from "./pms.ts";
import { type RouteStop, readRouteStops } from "./routes.ts";
import { isUrgency, type Urgency } from "./work-order-priority.ts";

// What a PM carries, as both clients edit and show it (#521): the checklist,
// planned parts, the version history and what happens to the open work
// order after a save. Hum judges the values with `readPmChecklist` and
// `readPlannedParts`, the same readers the server uses.

/** A planned part as typed or linked to a catalogue item; the quantity stays text until checked. */
export interface PmPartDraft {
  name: string;
  quantity: string;
  part_id?: string | null;
  part_code?: string | null;
  stock_unit?: string | null;
}

export interface PmChecklistSection {
  /** "" for steps outside any section. */
  name: string;
  steps: { index: number; step: ChecklistStepFields }[];
}

export function pmChecklistSections(
  steps: readonly ChecklistStepFields[],
): PmChecklistSection[] {
  const sections: PmChecklistSection[] = [];
  for (const [index, step] of steps.entries()) {
    let section = sections.find((s) => s.name === step.section);
    if (!section) {
      section = { name: step.section, steps: [] };
      sections.push(section);
    }
    section.steps.push({ index, step });
  }
  return sections;
}

const grouped = (steps: readonly ChecklistStepFields[]) =>
  pmChecklistSections(steps).flatMap((s) => s.steps.map((x) => x.step));

/** Adds a step at the end of its section, or at the end for a new section. */
export function addPmStep(
  steps: readonly ChecklistStepFields[],
  step: ChecklistStepFields,
): ChecklistStepFields[] {
  return grouped([...steps, normaliseStepFields(step)]);
}

/** Edits one step; a changed section moves it to the end of that section. */
export function editPmStep(
  steps: readonly ChecklistStepFields[],
  index: number,
  step: ChecklistStepFields,
): ChecklistStepFields[] {
  const was = steps[index];
  if (!was) return [...steps];
  const next = normaliseStepFields(step);
  if (next.section === was.section)
    return steps.map((s, i) => (i === index ? next : s));
  return addPmStep(
    steps.filter((_, i) => i !== index),
    next,
  );
}

export function removePmStep(
  steps: readonly ChecklistStepFields[],
  index: number,
): ChecklistStepFields[] {
  return steps.filter((_, i) => i !== index);
}

/** Moves a step up or down within its section; at the section's edge it stays. */
export function movePmStep(
  steps: readonly ChecklistStepFields[],
  index: number,
  by: -1 | 1,
): ChecklistStepFields[] {
  const step = steps[index];
  const other = steps[index + by];
  if (!step || !other || other.section !== step.section) return [...steps];
  const out = [...steps];
  out[index] = other;
  out[index + by] = step;
  return out;
}

/** Moves a whole section before or after its neighbour. */
export function movePmSection(
  steps: readonly ChecklistStepFields[],
  name: string,
  by: -1 | 1,
): ChecklistStepFields[] {
  const sections = pmChecklistSections(steps);
  const at = sections.findIndex((s) => s.name === name);
  const other = sections[at + by];
  if (at < 0 || !other) return [...steps];
  const order = [...sections];
  order[at + by] = sections[at] as PmChecklistSection;
  order[at] = other;
  return order.flatMap((s) => s.steps.map((x) => x.step));
}

/** Renames a section; a name already used joins the two, in the first one's place. */
export function renamePmSection(
  steps: readonly ChecklistStepFields[],
  from: string,
  to: string,
): ChecklistStepFields[] {
  const name = to.trim();
  return grouped(
    steps.map((s) => (s.section === from ? { ...s, section: name } : s)),
  );
}

function pmTemplateFits(
  steps: readonly ChecklistStepFields[],
  template: Pick<ChecklistTemplate, "steps">,
): boolean {
  return steps.length + template.steps.length <= MAX_TEMPLATE_STEPS;
}

/**
 * A template's steps copied after the draft's own (PM rule 11: the PM keeps
 * a copy, and a later template change leaves it alone). Null when they don't fit.
 */
export function insertPmTemplate(
  steps: readonly ChecklistStepFields[],
  template: Pick<ChecklistTemplate, "steps">,
): ChecklistStepFields[] | null {
  if (!pmTemplateFits(steps, template)) return null;
  return grouped([...steps, ...template.steps.map(normaliseStepFields)]);
}

const newPmPart = (): PmPartDraft => ({ name: "", quantity: "1" });

export function addPmPart(parts: readonly PmPartDraft[]): PmPartDraft[] {
  return parts.length >= MAX_PARTS ? [...parts] : [...parts, newPmPart()];
}

export function editPmPart(
  parts: readonly PmPartDraft[],
  index: number,
  change: Partial<PmPartDraft>,
): PmPartDraft[] {
  return parts.map((p, i) => (i === index ? { ...p, ...change } : p));
}

export function removePmPart(
  parts: readonly PmPartDraft[],
  index: number,
): PmPartDraft[] {
  return parts.filter((_, i) => i !== index);
}

export function pmPartDraftsOf(parts: readonly PlannedPart[]): PmPartDraft[] {
  return parts.map((p) =>
    isLinkedPlannedPart(p)
      ? {
          name: p.name,
          quantity: String(p.quantity),
          part_id: p.part_id,
          part_code: p.part_code,
          stock_unit: p.stock_unit,
        }
      : { name: p.name, quantity: String(p.quantity) },
  );
}

const quantityOf = (typed: string): number => {
  const text = typed.trim().replace(",", ".");
  return text === "" ? Number.NaN : Number(text);
};

/** The checklist and parts a save sends, or the first problem and where it is. */
export function pmContentsOf(contents: {
  checklist: readonly ChecklistStepFields[];
  parts: readonly PmPartDraft[];
}):
  | { checklist: ChecklistStepFields[]; parts: PlannedPartInput[] }
  | PmCarriesRefusal {
  const checklist = readPmChecklist(contents.checklist);
  if (isPmCarriesRefusal(checklist)) return checklist;
  const parts = readPlannedPartInputs(
    contents.parts.map((p) =>
      p.part_id
        ? {
            part_id: p.part_id,
            quantity: quantityOf(p.quantity),
          }
        : {
            name: p.name,
            quantity: quantityOf(p.quantity),
          },
    ),
  );
  if (isPmCarriesRefusal(parts)) return parts;
  return { checklist, parts };
}

const quantityText = (quantity: number | string) =>
  typeof quantity === "number" ? String(quantity) : quantity.trim();

export function pmChecklistLine(steps: readonly ChecklistStepFields[]): string {
  if (steps.length === 0) return t("session.pm-contents.checklistNone");
  const count = t("session.pm-contents.checklistSteps", {
    count: steps.length,
  });
  const names = pmChecklistSections(steps)
    .map((s) => s.name)
    .filter((n) => n !== "");
  return names.length === 0
    ? count
    : t("session.pm-contents.checklistSections", {
        steps: count,
        sections: names.join(" / "),
      });
}

export function pmPartsLine(
  parts: readonly {
    name: string;
    quantity: number | string;
    stock_unit?: string | null;
  }[],
): string {
  const named = parts.filter((p) => p.name.trim() !== "");
  const first = named[0];
  if (!first) return t("session.pm-contents.partsNone");
  const line = pmPartLine(first);
  return named.length === 1
    ? line
    : t("session.pm-contents.andMore", { line, count: named.length - 1 });
}

/** `2 × Intake filter` */
export function pmPartLine(part: {
  name: string;
  quantity: number | string;
  stock_unit?: string | null;
}): string {
  if (part.stock_unit)
    return t("session.pm-part-choice.linkedLine", {
      quantity: quantityText(part.quantity),
      unit: part.stock_unit,
      name: part.name.trim(),
    });
  return t("session.pm-contents.part", {
    quantity: quantityText(part.quantity),
    name: part.name.trim(),
  });
}

/** A work instruction as the contents row and a version show it. */
export interface PmInstructionLine {
  title: string;
  safety: boolean;
  /** The version a work order is issued, or null when none can be yet. */
  number: number | null;
}

/** `Version 2 · Approved safety procedure`; a safety one with no approved version says so. */
export function pmInstructionState(instruction: PmInstructionLine): string {
  if (instruction.number === null)
    return instruction.safety
      ? t("session.pm-contents.safetyNotApproved")
      : t("session.pm-contents.notIssued");
  return instruction.safety
    ? t("session.pm-contents.safetyIssued", { number: instruction.number })
    : t("session.pm-contents.issued", { number: instruction.number });
}

export function pmInstructionsLine(
  instructions: readonly PmInstructionLine[],
): string {
  const first = instructions[0];
  if (!first) return t("session.pm-contents.instructionsNone");
  const line = t("session.pm-contents.instruction", {
    title: first.title,
    state: pmInstructionState(first),
  });
  return instructions.length === 1
    ? line
    : t("session.pm-contents.andMore", {
        line,
        count: instructions.length - 1,
      });
}

// Versions (REST only: `pm_version` is not synced).

export interface PmVersionInterval extends IntervalChange {
  id: string;
  meter: IntervalMeter | null;
  approved_by_name: string | null;
  approved_at: string | null;
  evidence_count: number;
}

export interface PmVersionEntry {
  id: string;
  number: number;
  created_at: string;
  created_by: string | null;
  created_by_name: string | null;
  /** Null when no approval made it, or Hum's note of one can't be read. */
  interval_proposal: PmVersionInterval | null;
}

/** A work instruction as a version issues it: the exact document version. */
export interface PmIssuedInstruction {
  document_id: string;
  title: string;
  safety: boolean;
  version_id: string;
  number: number;
  file_name: string | null;
  mime_type: string | null;
  byte_size: number | null;
  approved_at: string | null;
  approved_by_name: string | null;
}

/** What one version holds: schedule, defaults and what it carries. */
export interface PmSnapshot extends PmTriggerSettings {
  title: string;
  sub_type_id: string | null;
  mode: "fixed" | "floating";
  estimated_hours: number | null;
  default_crew_id: string | null;
  urgency: Urgency;
  tolerance_share: number | null;
  checklist: ChecklistStepFields[];
  parts: PlannedPart[];
  instructions: PmIssuedInstruction[];
  /** A route's location and stops (#522); an asset PM's version has neither. */
  location_id?: string;
  checkpoints?: RouteStop[];
}

export interface PmVersion extends PmVersionEntry {
  snapshot: PmSnapshot;
}

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const num = (v: unknown): number | null => {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};
const time = (v: unknown): string | null =>
  v instanceof Date ? v.toISOString() : str(v);

function readPmVersionInterval(raw: unknown): PmVersionInterval | null {
  if (!isObject(raw)) return null;
  const id = str(raw.id);
  const change = readIntervalChange(raw);
  const meter = readIntervalMeter(raw.meter);
  const count = num(raw.evidence_count);
  if (!id || !change || count === null || (raw.meter != null && !meter))
    return null;
  return {
    ...change,
    id,
    meter,
    approved_by_name: str(raw.approved_by_name),
    approved_at: time(raw.approved_at),
    evidence_count: count,
  };
}

/**
 * The note on a version an approval made, or null. Whoever approves also
 * makes the version, so its author stands in for a missing approver.
 */
export function pmVersionIntervalNote(
  entry: Pick<PmVersionEntry, "created_by_name" | "interval_proposal">,
): string | null {
  const made = entry.interval_proposal;
  const name = made?.approved_by_name ?? entry.created_by_name;
  return made && name
    ? intervalVersionNote(made, made.meter, name, made.evidence_count)
    : null;
}

export function readPmVersionEntry(row: unknown): PmVersionEntry | null {
  if (!isObject(row)) return null;
  const id = str(row.id);
  const number = num(row.number);
  const created = time(row.created_at);
  if (!id || number === null || !created) return null;
  return {
    id,
    number,
    created_at: created,
    created_by: str(row.created_by),
    created_by_name: str(row.created_by_name),
    interval_proposal: readPmVersionInterval(row.interval_proposal),
  };
}

/** `GET …/pms/:id/versions`, newest first. */
export function readPmVersions(body: unknown): PmVersionEntry[] | null {
  if (!isObject(body) || !Array.isArray(body.versions)) return null;
  const list: PmVersionEntry[] = [];
  for (const row of body.versions) {
    const entry = readPmVersionEntry(row);
    if (!entry) return null;
    list.push(entry);
  }
  return list.sort((a, b) => b.number - a.number);
}

function readPmIssuedInstruction(row: unknown): PmIssuedInstruction | null {
  if (!isObject(row)) return null;
  const documentId = str(row.document_id);
  const title = str(row.title);
  const versionId = str(row.version_id);
  const number = num(row.number);
  if (!documentId || title === null || !versionId || number === null)
    return null;
  return {
    document_id: documentId,
    title,
    safety: row.safety === true,
    version_id: versionId,
    number,
    file_name: str(row.file_name),
    mime_type: str(row.mime_type),
    byte_size: num(row.byte_size),
    approved_at: time(row.approved_at),
    approved_by_name: str(row.approved_by_name),
  };
}

export function readPmIssuedInstructions(
  value: unknown,
): PmIssuedInstruction[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((row) => readPmIssuedInstruction(row) ?? []);
}

function readPmSnapshot(value: unknown): PmSnapshot | null {
  if (!isObject(value)) return null;
  const title = str(value.title);
  const trigger = readPmTriggerSettings(value);
  if (
    title === null ||
    (value.mode !== "fixed" && value.mode !== "floating") ||
    !trigger ||
    !isUrgency(value.urgency)
  )
    return null;
  const location = str(value.location_id);
  const stops = location === null ? null : readRouteStops(value.checkpoints);
  return {
    title,
    sub_type_id: str(value.sub_type_id),
    mode: value.mode,
    ...trigger,
    estimated_hours: num(value.estimated_hours),
    default_crew_id: str(value.default_crew_id),
    urgency: value.urgency,
    tolerance_share: num(value.tolerance_share),
    checklist: templateStepsOf(value.checklist) ?? [],
    parts: readPmPlannedParts(value.parts),
    instructions: readPmIssuedInstructions(value.instructions),
    ...(location !== null && {
      location_id: location,
      checkpoints: Array.isArray(stops) ? stops : [],
    }),
  };
}

/** `GET …/pms/:id/versions/:number`. */
export function readPmVersion(body: unknown): PmVersion | null {
  const entry = readPmVersionEntry(body);
  const snapshot = isObject(body) ? readPmSnapshot(body.snapshot) : null;
  return entry && snapshot ? { ...entry, snapshot } : null;
}

/** Saved parts, as Hum stores them; anything unreadable is none. */
export function readPmPlannedParts(value: unknown): PlannedPart[] {
  const parts = readPlannedParts(value);
  return isPmCarriesRefusal(parts) ? [] : parts;
}

/** A saved checklist, as Hum stores it; anything unreadable is none. */
export function readPmSavedChecklist(value: unknown): ChecklistStepFields[] {
  return templateStepsOf(value) ?? [];
}

export type PmAfterSave =
  /** No open order, or it already carries the saved version. */
  | { kind: "none" }
  /** `Update this work order?`: from the order's version to the saved one. */
  | { kind: "ask"; order: PmAnyOpenOrder; from: number | null; to: number }
  /** It has started, even if back in Scheduled: it keeps its version. */
  | { kind: "started"; order: PmAnyOpenOrder; keeps: number | null }
  /** Saved by someone who may not update orders: it keeps its version. */
  | { kind: "not_allowed"; order: PmAnyOpenOrder; keeps: number | null };

/**
 * What follows a save (or closing setup after an instruction made a newer
 * version), from the detail Hum returned and whether this person may plan
 * work orders.
 */
export function pmAfterSave(
  detail: { version: { number: number } | null; open: PmAnyOpenOrder | null },
  may: { apply: boolean },
): PmAfterSave {
  const order = detail.open;
  const to = detail.version?.number ?? null;
  if (!order || to === null || order.version === to) return { kind: "none" };
  if (order.started) return { kind: "started", order, keeps: order.version };
  if (!may.apply) return { kind: "not_allowed", order, keeps: order.version };
  return { kind: "ask", order, from: order.version, to };
}

/** Why Hum refused `Update work order`, for the words beside the order. */
export type PmApplyRefusal =
  /** Work started, or results were recorded, during the confirmation. */
  | "started"
  /** The PM's open order is another one now, or none. */
  | "order_changed"
  /** The PM changed again; its newest version is not the one confirmed. */
  | "pm_changed"
  | "not_allowed";

export function pmApplyRefusal(error: string): PmApplyRefusal | null {
  switch (error) {
    case "work_order_started":
    case "checklist_frozen":
      return "started";
    case "pm_work_order_changed":
    case "no_open_work_order":
      return "order_changed";
    case "pm_version_changed":
      return "pm_changed";
    case "role_refused":
      return "not_allowed";
    default:
      return null;
  }
}

/** The body `POST …/pms/:id/apply` takes. */
export function pmApplyBody(outcome: Extract<PmAfterSave, { kind: "ask" }>): {
  pm_version: number;
  work_order_id: string;
} {
  return { pm_version: outcome.to, work_order_id: outcome.order.id };
}
