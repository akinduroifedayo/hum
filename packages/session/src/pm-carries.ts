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

/** What a PM carries to each work order it makes (PM rules 11 to 13). */
export interface PmCarries {
  checklist: ChecklistStepFields[];
  parts: PartUsed[];
}

export type PmCarriesRefusal = {
  field: "checklist" | "parts";
  problem: string;
  index?: number;
};

const chars = (text: string) => [...text].length;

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

/** A PM's planned parts as a Planner sends them, stored trimmed, or why not. */
export function readPlannedParts(
  value: unknown,
): PartUsed[] | PmCarriesRefusal {
  if (!Array.isArray(value)) return { field: "parts", problem: "invalid" };
  if (value.length > MAX_PARTS)
    return { field: "parts", problem: "too_many_parts" };
  const parts: PartUsed[] = [];
  for (const [index, part] of value.entries()) {
    if (
      !isObject(part) ||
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
    const q = part.quantity;
    if (
      !Number.isFinite(q) ||
      q <= 0 ||
      q > MAX_PART_QUANTITY ||
      Number(q.toFixed(3)) !== q
    )
      return { field: "parts", problem: "quantity", index };
    parts.push({ name, quantity: q });
  }
  return parts;
}

export const isPmCarriesRefusal = (value: unknown): value is PmCarriesRefusal =>
  isObject(value) && "problem" in value;
