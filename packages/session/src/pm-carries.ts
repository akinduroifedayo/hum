import {
  type ChecklistStepFields,
  checklistStepProblem,
  MAX_TEMPLATE_STEPS,
  normaliseStepFields,
  templateStepsOf,
} from "./checklist.ts";
import {
  MAX_PART_NAME_LENGTH,
  MAX_PART_QUANTITY,
  MAX_PARTS,
  type PartUsed,
} from "./close-out.ts";
import { isObject } from "./parse.ts";

/**
 * A planned part linked to a catalogue item (#1115, PM rule 13). Carries the
 * confirmed catalogue item identity, stock unit, and quantity onto the PM,
 * its immutable version snapshots, and newly generated Preventive work orders.
 */
export interface LinkedPlannedPart extends PartUsed {
  part_id: string;
  part_code: string;
  stock_unit: string;
}

/**
 * A PM planned part: either a preserved legacy free-text entry (`PartUsed`)
 * or a part explicitly linked to a catalogue item (`LinkedPlannedPart`).
 */
export type PlannedPart = PartUsed | LinkedPlannedPart;

/** Input a caller sends when saving a PM's planned parts. */
export type PlannedPartInput =
  | PartUsed
  | {
      part_id: string;
      quantity: number;
      name?: string;
      part_code?: string;
      stock_unit?: string;
    };

/** What a PM carries to each work order it makes (PM rules 11 to 13). */
export interface PmCarries {
  checklist: ChecklistStepFields[];
  parts: PlannedPart[];
}

export type PmCarriesRefusal = {
  field: "checklist" | "parts";
  problem: string;
  index?: number;
};

const MAX_PART_CODE_LENGTH = 12;
const MAX_STOCK_UNIT_LENGTH = 60;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const chars = (text: string) => [...text].length;

const validQuantity = (q: unknown): q is number =>
  typeof q === "number" &&
  Number.isFinite(q) &&
  q > 0 &&
  q <= MAX_PART_QUANTITY &&
  Number(q.toFixed(3)) === q;

/** True when a planned part is linked to a catalogue item. */
export function isLinkedPlannedPart(part: unknown): part is LinkedPlannedPart {
  return (
    isObject(part) &&
    typeof part.part_id === "string" &&
    UUID_RE.test(part.part_id) &&
    typeof part.part_code === "string" &&
    typeof part.name === "string" &&
    typeof part.stock_unit === "string" &&
    typeof part.quantity === "number"
  );
}

/** A PM's whole checklist as a Planner sends it, stored trimmed, or why not. */
export function readPmChecklist(
  value: unknown,
): ChecklistStepFields[] | PmCarriesRefusal {
  const steps = templateStepsOf(value);
  if (!steps) return { field: "checklist", problem: "invalid" };
  if (steps.length > MAX_TEMPLATE_STEPS)
    return { field: "checklist", problem: "too_many_steps" };
  for (const [index, step] of steps.entries()) {
    const problem = checklistStepProblem(step);
    if (problem) return { field: "checklist", problem: problem.problem, index };
  }
  return steps.map(normaliseStepFields);
}

/**
 * Stored planned parts (`pm.parts`, `pm_version.snapshot.parts`,
 * `work_order.planned_parts`): accepts both preserved unlinked `{ name, quantity }`
 * entries and linked `{ part_id, part_code, name, stock_unit, quantity }` entries.
 */
export function readPlannedParts(
  value: unknown,
): PlannedPart[] | PmCarriesRefusal {
  if (!Array.isArray(value)) return { field: "parts", problem: "invalid" };
  if (value.length > MAX_PARTS)
    return { field: "parts", problem: "too_many_parts" };
  const parts: PlannedPart[] = [];
  for (const [index, part] of value.entries()) {
    if (!isObject(part)) return { field: "parts", problem: "invalid", index };
    const keys = Object.keys(part).sort();
    const isUnlinked =
      keys.length === 2 && keys[0] === "name" && keys[1] === "quantity";
    const isLinked =
      keys.length === 5 &&
      keys[0] === "name" &&
      keys[1] === "part_code" &&
      keys[2] === "part_id" &&
      keys[3] === "quantity" &&
      keys[4] === "stock_unit";
    if (!isUnlinked && !isLinked)
      return { field: "parts", problem: "invalid", index };

    if (typeof part.name !== "string" || typeof part.quantity !== "number")
      return { field: "parts", problem: "invalid", index };
    const name = part.name.trim();
    if (name === "")
      return { field: "parts", problem: "part_name_blank", index };
    if (chars(name) > MAX_PART_NAME_LENGTH)
      return { field: "parts", problem: "too_long", index };
    if (!validQuantity(part.quantity))
      return { field: "parts", problem: "quantity", index };

    if (isLinked) {
      if (
        typeof part.part_id !== "string" ||
        !UUID_RE.test(part.part_id) ||
        typeof part.part_code !== "string" ||
        typeof part.stock_unit !== "string"
      )
        return { field: "parts", problem: "invalid", index };
      const part_code = part.part_code.trim();
      const stock_unit = part.stock_unit.trim();
      if (part_code === "" || chars(part_code) > MAX_PART_CODE_LENGTH)
        return { field: "parts", problem: "invalid", index };
      if (stock_unit === "" || chars(stock_unit) > MAX_STOCK_UNIT_LENGTH)
        return { field: "parts", problem: "invalid", index };
      parts.push({
        part_id: part.part_id.toLowerCase(),
        part_code,
        name,
        stock_unit,
        quantity: part.quantity,
      });
    } else {
      parts.push({ name, quantity: part.quantity });
    }
  }
  return parts;
}

const ALLOWED_LINKED_INPUT_KEYS = new Set([
  "part_id",
  "quantity",
  "name",
  "part_code",
  "stock_unit",
]);

/**
 * Validates planned part inputs sent to save a PM or edit an AI draft part.
 * Callers may send either `{ name, quantity }` (unlinked) or `{ part_id, quantity }`
 * (optionally with `name`, `part_code`, `stock_unit`, which the server hydrates
 * authoritatively from the catalogue `part` row).
 */
export function readPlannedPartInputs(
  value: unknown,
): PlannedPartInput[] | PmCarriesRefusal {
  if (!Array.isArray(value)) return { field: "parts", problem: "invalid" };
  if (value.length > MAX_PARTS)
    return { field: "parts", problem: "too_many_parts" };
  const parts: PlannedPartInput[] = [];
  for (const [index, part] of value.entries()) {
    if (!isObject(part)) return { field: "parts", problem: "invalid", index };
    if (
      "part_id" in part &&
      part.part_id !== null &&
      part.part_id !== undefined
    ) {
      if (
        Object.keys(part).some((k) => !ALLOWED_LINKED_INPUT_KEYS.has(k)) ||
        typeof part.part_id !== "string" ||
        !UUID_RE.test(part.part_id)
      )
        return { field: "parts", problem: "invalid_part_id", index };
      if (!validQuantity(part.quantity))
        return { field: "parts", problem: "quantity", index };
      parts.push({
        part_id: part.part_id.toLowerCase(),
        quantity: part.quantity,
      });
      continue;
    }

    if (
      Object.keys(part).length !== 2 ||
      typeof part.name !== "string" ||
      typeof part.quantity !== "number"
    )
      return { field: "parts", problem: "invalid", index };
    const name = part.name.trim();
    if (name === "")
      return { field: "parts", problem: "part_name_blank", index };
    if (chars(name) > MAX_PART_NAME_LENGTH)
      return { field: "parts", problem: "too_long", index };
    if (!validQuantity(part.quantity))
      return { field: "parts", problem: "quantity", index };
    parts.push({ name, quantity: part.quantity });
  }
  return parts;
}

export const isPmCarriesRefusal = (value: unknown): value is PmCarriesRefusal =>
  isObject(value) && "problem" in value;
