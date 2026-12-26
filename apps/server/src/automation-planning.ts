import type {
  AutomationRuleInput,
  ChecklistStepFields,
  ReadinessCheckName,
  RuleCondition,
  WorkOrderStatus,
  WorkType,
} from "@hum/session";

/**
 * What a rule's planning actions fill on a work order, and why they leave the
 * rest alone (#1501; Automation rules 3, 4, 6 and 10). It decides only:
 * `automation-planning-take.ts` reads, writes and previews.
 */

export type PlanningAction =
  | { kind: "fill_lead" | "fill_crew" | "fill_sub_type"; value: string }
  /** The checks that apply. It takes none off, and marks none met. */
  | { kind: "apply_readiness"; checks: ReadinessCheckName[] }
  | { kind: "apply_checklist"; value: string };

const COLUMN = {
  fill_lead: "lead_id",
  fill_crew: "crew_id",
  fill_sub_type: "sub_type_id",
} as const;
export type FilledColumn = (typeof COLUMN)[keyof typeof COLUMN];
/** One gap. The first rule in the list to fill it wins (rule 6). */
export type PlanningTarget =
  | FilledColumn
  | "checklist"
  | `readiness:${ReadinessCheckName}`;

/** A work order as it was at one moment, with what was ever on it. */
export interface PlanningState {
  site_id: string;
  status: WorkOrderStatus;
  work_type: WorkType;
  /** Made on the spot, or started at any time before. */
  begun: boolean;
  lead_id: string | null;
  crew_id: string | null;
  sub_type_id: string | null;
  assignee_ids: readonly string[];
  /** The columns changed since it was made. An empty one of these was cleared. */
  changed: readonly string[];
  /** The checks that apply, and those that ever did. */
  checks: readonly string[];
  past_checks: readonly string[];
  /** It has, or had, a checklist step. */
  has_checklist: boolean;
}

/** What the actions name that the site can use now. */
export interface PlanningThings {
  leads: ReadonlySet<string>;
  crews: ReadonlySet<string>;
  sub_types: ReadonlyMap<string, WorkType>;
  templates: ReadonlyMap<string, readonly ChecklistStepFields[]>;
}

export type PlanningKept =
  /** Its status is past the ones the action works in, or it has begun. */
  | "status"
  | "begun"
  | "filled"
  /** Someone emptied it, and a rule doesn't put it back. */
  | "cleared"
  /** The lead is already one of the others on the work. */
  | "assigned"
  /** Archived, removed, from another site, or for another work type. */
  | "unusable";

/** What one action does: the write, or null, and why it leaves each other gap. */
export interface PlanningDecision {
  write:
    | { column: FilledColumn; value: string }
    | { checks: ReadinessCheckName[] }
    | { template: string; steps: readonly ChecklistStepFields[] }
    | null;
  kept: { target: PlanningTarget; why: PlanningKept }[];
}

const TO_FILL: readonly WorkOrderStatus[] = ["approved", "planned"];
const BEFORE_START: readonly WorkOrderStatus[] = [...TO_FILL, "scheduled"];

export function planningTargets(action: PlanningAction): PlanningTarget[] {
  switch (action.kind) {
    case "apply_readiness":
      return action.checks.map((check) => `readiness:${check}` as const);
    case "apply_checklist":
      return ["checklist"];
    default:
      return [COLUMN[action.kind]];
  }
}

export function decidePlanning(
  order: PlanningState,
  action: PlanningAction,
  things: PlanningThings,
): PlanningDecision {
  const keep = (why: PlanningKept): PlanningDecision => ({
    write: null,
    kept: planningTargets(action).map((target) => ({ target, why })),
  });
  const fills = action.kind in COLUMN;
  if (order.begun) return keep("begun");
  if (!(fills ? TO_FILL : BEFORE_START).includes(order.status))
    return keep("status");

  if (action.kind === "apply_readiness") {
    const checks = action.checks.filter((c) => !order.past_checks.includes(c));
    return {
      write: checks.length > 0 ? { checks } : null,
      kept: action.checks
        .filter((check) => !checks.includes(check))
        .map((check) => ({
          target: `readiness:${check}`,
          why: order.checks.includes(check) ? "filled" : "cleared",
        })),
    };
  }
  if (action.kind === "apply_checklist") {
    if (order.has_checklist) return keep("filled");
    const steps = things.templates.get(action.value);
    if (!steps?.length) return keep("unusable");
    return { write: { template: action.value, steps }, kept: [] };
  }

  const { value } = action;
  const column = COLUMN[action.kind];
  if (order[column] !== null) return keep("filled");
  if (order.changed.includes(column)) return keep("cleared");
  if (action.kind === "fill_lead" && order.assignee_ids.includes(value))
    return keep("assigned");
  const usable = {
    fill_lead: things.leads.has(value),
    fill_crew: things.crews.has(value),
    fill_sub_type: things.sub_types.get(value) === order.work_type,
  }[action.kind];
  return usable ? { write: { column, value }, kept: [] } : keep("unusable");
}

/** The work order after `write`, for the actions that follow it. */
export function afterPlanning(
  order: PlanningState,
  write: PlanningDecision["write"],
): PlanningState {
  if (!write) return order;
  if ("column" in write)
    return {
      ...order,
      [write.column]: write.value,
      changed: [...order.changed, write.column],
    };
  if ("checks" in write)
    return {
      ...order,
      checks: [...order.checks, ...write.checks],
      past_checks: [...order.past_checks, ...write.checks],
    };
  return { ...order, has_checklist: true };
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

/** A title holds many words, and a record is in a location and all above it. It has one of anything else. */
function mayBothHold(
  a: RuleCondition,
  b: RuleCondition,
  parents: LocationParents,
): boolean {
  if (a.kind !== b.kind || a.kind === "title_words") return true;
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
