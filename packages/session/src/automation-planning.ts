import type { AutomationRuleInput, RuleCondition } from "./automation-rules.ts";
import { isObject, isUuid } from "./parse.ts";
import {
  isReadinessCheck,
  type ReadinessCheckName,
  readinessChecks,
} from "./work-order-readiness.ts";

/**
 * The actions of an automation rule that fill gaps on a work order (#1501;
 * Automation rules 3, 4 and 6), and which rules may fill the same one.
 */

export type PlanningAction =
  | { kind: "fill_lead" | "fill_crew" | "fill_sub_type"; value: string }
  /** The checks that apply. It takes none off, and marks none met. */
  | { kind: "apply_readiness"; checks: ReadinessCheckName[] }
  /** A checklist template of the site. */
  | { kind: "apply_checklist"; value: string };

/** The work order's own column that an action fills. */
export const planningColumn = {
  fill_lead: "lead_id",
  fill_crew: "crew_id",
  fill_sub_type: "sub_type_id",
} as const;
export type FilledColumn = (typeof planningColumn)[keyof typeof planningColumn];

/** One gap. The first rule in the list to fill it wins (rule 6). */
export type PlanningTarget =
  | FilledColumn
  | "checklist"
  | `readiness:${ReadinessCheckName}`;

/** Reads one planning action, or null when it isn't one or can't be used. */
export function readPlanningAction(raw: unknown): PlanningAction | null {
  if (!isObject(raw)) return null;
  switch (raw.kind) {
    case "fill_lead":
    case "fill_crew":
    case "fill_sub_type":
    case "apply_checklist":
      return isUuid(raw.value)
        ? { kind: raw.kind, value: raw.value.toLowerCase() }
        : null;
    case "apply_readiness": {
      const { checks } = raw;
      if (!Array.isArray(checks) || checks.length === 0) return null;
      return checks.every(isReadinessCheck)
        ? {
            kind: raw.kind,
            checks: readinessChecks.filter((check) => checks.includes(check)),
          }
        : null;
    }
    default:
      return null;
  }
}

/** Whether an action is a planning one, by its kind. */
export const isPlanningAction = (action: {
  kind: string;
}): action is PlanningAction =>
  action.kind in planningColumn ||
  action.kind === "apply_readiness" ||
  action.kind === "apply_checklist";

export function planningTargets(action: PlanningAction): PlanningTarget[] {
  switch (action.kind) {
    case "apply_readiness":
      return action.checks.map((check) => `readiness:${check}` as const);
    case "apply_checklist":
      return ["checklist"];
    default:
      return [planningColumn[action.kind]];
  }
}

/** A rule with the planning actions it takes, in their order. */
export interface PlanningRule
  extends Pick<AutomationRuleInput, "name" | "event" | "conditions"> {
  id: string;
  actions: PlanningAction[];
}

/** Two rules that may both match one event and fill the same gap. */
export interface PlanningOverlap {
  target: PlanningTarget;
  /** The earlier in the list, which wins when both could fill it. */
  first: { id: string; name: string };
  second: { id: string; name: string };
}

/**
 * Each of the site's locations by id, with the id of the one it is in, or
 * null at the top. The caller supplies them all, as they are now. One that is
 * missing has an unknown place, so rules that name it are warned about.
 */
export type LocationParents = ReadonlyMap<string, string | null>;

/** Whether `id` is `other` or in it; null when the tree can't settle it. */
function isWithin(
  id: string,
  other: string,
  parents: LocationParents,
): boolean | null {
  const seen = new Set<string>();
  let at: string | null | undefined = id;
  while (typeof at === "string" && !seen.has(at)) {
    if (at === other) return true;
    seen.add(at);
    at = parents.get(at);
  }
  return at === null ? false : null;
}

/** A title holds many words, a reading can pass many limits, and a record is in a location and all above it. It has one of anything else. */
function mayBothHold(
  a: RuleCondition,
  b: RuleCondition,
  parents: LocationParents,
): boolean {
  if (a.kind !== b.kind || a.kind === "title_words" || a.kind === "reading")
    return true;
  if (a.kind !== "location" || b.kind !== "location")
    return a.value === b.value;
  return (
    isWithin(a.value, b.value, parents) !== false ||
    isWithin(b.value, a.value, parents) !== false
  );
}

/** The overlaps to warn about between `rules`, given in the order they run. */
export function planningOverlaps(
  rules: readonly PlanningRule[],
  parents: LocationParents,
): PlanningOverlap[] {
  return rules.flatMap((second, at) =>
    rules
      .slice(0, at)
      .filter(
        (first) =>
          first.event === second.event &&
          first.conditions.every((a) =>
            second.conditions.every((b) => mayBothHold(a, b, parents)),
          ),
      )
      .flatMap((first) => {
        const filled = new Set(first.actions.flatMap(planningTargets));
        return [...new Set(second.actions.flatMap(planningTargets))]
          .filter((target) => filled.has(target))
          .map((target) => ({
            target,
            first: { id: first.id, name: first.name },
            second: { id: second.id, name: second.name },
          }));
      }),
  );
}
