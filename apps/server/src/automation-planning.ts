import {
  type ChecklistStepFields,
  type FilledColumn,
  type PlanningAction,
  type PlanningTarget,
  planningColumn,
  planningTargets,
  type ReadinessCheckName,
  type WorkOrderStatus,
  type WorkType,
} from "@hum/session";

/**
 * What a rule's planning actions fill on a work order, and why they leave the
 * rest alone (#1501; Automation rules 3, 4, 6 and 10). It decides only:
 * `automation-planning-take.ts` reads, writes and previews.
 */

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
  /** Someone ever recorded a result on its checklist, also one cleared since. */
  results: boolean;
  /**
   * Who last settled its checklist: a person who added, changed or took off
   * a step or a template, or else a rule that applied one. Null for no steps
   * and for steps that only came with its PM.
   */
  checklist: "person" | "rule" | null;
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
  /** Its checklist has had a result. */
  | "recorded"
  /** Someone emptied it, or saw to its checklist, and a rule leaves that as it is. */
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

export function decidePlanning(
  order: PlanningState,
  action: PlanningAction,
  things: PlanningThings,
): PlanningDecision {
  const keep = (why: PlanningKept): PlanningDecision => ({
    write: null,
    kept: planningTargets(action).map((target) => ({ target, why })),
  });
  const fills = action.kind in planningColumn;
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
    if (order.results) return keep("recorded");
    if (order.checklist)
      return keep(order.checklist === "rule" ? "filled" : "cleared");
    const steps = things.templates.get(action.value);
    if (!steps?.length) return keep("unusable");
    return { write: { template: action.value, steps }, kept: [] };
  }

  const { value } = action;
  const column = planningColumn[action.kind];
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
  return { ...order, checklist: order.checklist ?? "rule" };
}
