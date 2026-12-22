import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/session";
import {
  estimateProblem,
  estimateValue,
  headcountTypedProblem,
  headcountValue,
  hoursText,
  type NewWorkOrder,
  type WorkOrderDraft,
} from "./work-orders.ts";

export type LabourPlan = Pick<
  NewWorkOrder,
  "estimated_hours" | "planned_headcount" | "labour_hours_override"
>;
type LabourInput = "estimated_hours" | "planned_headcount";

/** Whole hundredths of an hour, so a sum stays exact until it is rounded. */
export type LabourEstimate =
  | { kind: "calculated" | "override"; hundredths: number }
  | { kind: "missing"; missing: LabourInput[] };

const hundredthsOf = (hours: number) => Math.round(hours * 100);

function calculatedLabour({
  estimated_hours: hours,
  planned_headcount: people = null,
}: LabourPlan): LabourEstimate {
  if (hours !== null && people !== null)
    return { kind: "calculated", hundredths: hundredthsOf(hours) * people };
  const missing: LabourInput[] = [];
  if (hours === null) missing.push("estimated_hours");
  if (people === null) missing.push("planned_headcount");
  return { kind: "missing", missing };
}

/** A work order's labour: the planner's hours, else duration × crew size. */
export function labourEstimate(plan: LabourPlan): LabourEstimate {
  const override = plan.labour_hours_override ?? null;
  return override === null
    ? calculatedLabour(plan)
    : { kind: "override", hundredths: hundredthsOf(override) };
}

/** Known hours in exact hundredths, and the orders left out. */
export function labourSum(plans: readonly LabourPlan[]): {
  hundredths: number;
  missing: number;
} {
  let hundredths = 0;
  let missing = 0;
  for (const plan of plans) {
    const estimate = labourEstimate(plan);
    if (estimate.kind === "missing") missing += 1;
    else hundredths += estimate.hundredths;
  }
  return { hundredths, missing };
}

/** Known hours, rounded half up once to one decimal, and the orders left out. */
export function labourTotal(plans: readonly LabourPlan[]): {
  hours: number;
  missing: number;
} {
  const { hundredths, missing } = labourSum(plans);
  return { hours: Math.floor((hundredths + 5) / 10) / 10, missing };
}

export const labourCopy = perLanguage(() => ({
  crewSize: t("session.labour.crewSize"),
  crewSizeHelp: t("session.labour.crewSizeHelp"),
  crewSizeProblem: t("session.labour.crewSizeProblem"),
  hours: t("session.labour.hours"),
  overrideLabel: t("session.labour.overrideLabel"),
  overrideHelp: (calculated: string) =>
    t("session.labour.overrideHelp", { calculated }),
  overrideProblem: t("session.labour.overrideProblem"),
  useCalculated: t("session.labour.useCalculated"),
}));

export function labourEstimateText(plan: LabourPlan): string {
  const estimate = labourEstimate(plan);
  if (estimate.kind === "missing")
    return estimate.missing.length === 2
      ? t("session.labour.needsBoth")
      : estimate.missing[0] === "estimated_hours"
        ? t("session.labour.needsDuration")
        : t("session.labour.needsCrewSize");
  const hours = hoursText(estimate.hundredths / 100);
  return estimate.kind === "override"
    ? t("session.labour.setByPlanner", { hours })
    : hours;
}

/** What Hum works out from the typed duration and crew size, before saving. */
export function calculatedLabourText(
  draft: Pick<WorkOrderDraft, "hours" | "headcount">,
): string {
  const estimate = calculatedLabour({
    estimated_hours: estimateProblem(draft.hours)
      ? null
      : estimateValue(draft.hours),
    planned_headcount: headcountTypedProblem(draft.headcount)
      ? null
      : headcountValue(draft.headcount),
  });
  return estimate.kind === "missing"
    ? t("session.labour.calculatedFrom")
    : t("session.labour.calculated", {
        hours: hoursText(estimate.hundredths / 100),
      });
}
