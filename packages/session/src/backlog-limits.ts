import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/session";
import { type LabourPlan, labourTotal } from "./labour-estimate.ts";
import { isObject, SessionViewError } from "./parse.ts";

export const BACKLOG_MEASURES = ["count", "hours"] as const;
/** The measure a viewer puts first; the other stays beside it. */
export type BacklogMeasure = (typeof BACKLOG_MEASURES)[number];

/** A site's two upper limits, each null until an Admin sets it. */
export type BacklogLimits = Record<BacklogMeasure, number | null>;

export type BacklogLimitProblem =
  | "not_whole"
  | "not_one_decimal"
  | "not_above_zero"
  | "too_high";

/**
 * What each limit can hold exactly. `backlog_count_limit` is a Postgres
 * integer. Hours travel as a JSON number, which keeps any 15 digits: 14
 * before the decimal point and one after.
 */
const precision = {
  count: { decimals: 0, problem: "not_whole", max: 2_147_483_647 },
  hours: { decimals: 1, problem: "not_one_decimal", max: 99_999_999_999_999.9 },
} as const;

/** Why a site can't take this limit (Metric target rule 10); null clears it. */
export function backlogLimitProblem(
  measure: BacklogMeasure,
  value: unknown,
): BacklogLimitProblem | null {
  if (value === null) return null;
  const { decimals, problem, max } = precision[measure];
  if (typeof value !== "number" || Number.isNaN(value)) return problem;
  if (value <= 0) return "not_above_zero";
  if (value > max) return "too_high";
  return Number(value.toFixed(decimals)) === value ? null : problem;
}

export function parseBacklogLimits(value: unknown): BacklogLimits {
  if (!isObject(value)) throw new SessionViewError("limits is not an object");
  const read = (measure: BacklogMeasure) => {
    const limit = value[measure];
    if (backlogLimitProblem(measure, limit))
      throw new SessionViewError(`limits.${measure} is not a limit`);
    return limit as number | null;
  };
  return { count: read("count"), hours: read("hours") };
}

export const backlogLimitInput = (limit: number | null): string =>
  limit === null ? "" : String(limit);

export type BacklogLimitEdit =
  | { value: number | null; changed: boolean }
  | { problem: BacklogLimitProblem; changed: true };

/**
 * What an Admin typed for one limit; blank clears it. The typed decimals are
 * counted too, as reading them as a number can round an extra one away.
 */
export function backlogLimitEdit(
  measure: BacklogMeasure,
  typed: string,
  saved: number | null,
): BacklogLimitEdit {
  const trimmed = typed.trim();
  const value =
    trimmed === ""
      ? null
      : /^-?\d+([.,]\d{1,2})?$/.test(trimmed)
        ? Number(trimmed.replace(",", "."))
        : Number.NaN;
  const { decimals, problem: imprecise } = precision[measure];
  const typedDecimals = /[.,](\d*?)0*$/.exec(trimmed)?.[1]?.length ?? 0;
  const problem =
    backlogLimitProblem(measure, value) ??
    (typedDecimals > decimals ? imprecise : null);
  return problem
    ? { problem, changed: true }
    : { value, changed: value !== saved };
}

export type BacklogTarget =
  | { state: "no_target_set" }
  | { state: "no_data" | "on_target" | "off_target"; limit: number };

export interface BacklogJudgement
  extends Record<BacklogMeasure, BacklogTarget> {
  /** The warning with the largest overrun as a share of its limit. */
  lead: BacklogMeasure | null;
}

export type BacklogCoverage = "whole_site" | "part_of_site";

function judge(
  limit: number | null,
  shown: number,
  complete: boolean,
): BacklogTarget {
  if (limit === null) return { state: "no_target_set" };
  if (shown > limit) return { state: "off_target", limit };
  return { state: complete ? "on_target" : "no_data", limit };
}

/** Hours are shown to one decimal, so whole tenths compare exactly. */
const tenths = (hours: number) => Math.round(hours * 10);

function leadOf(
  orders: number,
  hours: number,
  count: BacklogTarget,
  labour: BacklogTarget,
): BacklogMeasure | null {
  if (count.state !== "off_target")
    return labour.state === "off_target" ? "hours" : null;
  if (labour.state !== "off_target") return "count";
  const hoursLimit = tenths(labour.limit);
  // Two large limits multiply past what a number holds exactly.
  return BigInt(tenths(hours) - hoursLimit) * BigInt(count.limit) >
    BigInt(orders - count.limit) * BigInt(hoursLimit)
    ? "hours"
    : "count";
}

/**
 * Both limits against the numbers as shown (Metric target rules 4, 5 and 8).
 * Null for part of the site, which has no target, state or lead (rule 18).
 */
export function backlogJudgement(
  orders: readonly LabourPlan[],
  limits: BacklogLimits,
  coverage: "whole_site",
): BacklogJudgement;
export function backlogJudgement(
  orders: readonly LabourPlan[],
  limits: BacklogLimits,
  coverage: BacklogCoverage,
): BacklogJudgement | null;
export function backlogJudgement(
  orders: readonly LabourPlan[],
  limits: BacklogLimits,
  coverage: BacklogCoverage,
): BacklogJudgement | null {
  if (coverage === "part_of_site") return null;
  const total = labourTotal(orders);
  const count = judge(limits.count, orders.length, true);
  const hours = judge(limits.hours, total.hours, total.missing === 0);
  return {
    count,
    hours,
    lead: leadOf(orders.length, total.hours, count, hours),
  };
}

const limitText = (measure: BacklogMeasure, limit: number): string =>
  measure === "count"
    ? String(limit)
    : t("session.backlog.hours", { hours: limit.toFixed(1) });

export const backlogLimitText = (
  measure: BacklogMeasure,
  limit: number | null,
): string =>
  limit === null
    ? t("session.backlog.noTarget")
    : t("session.backlog.targetAtMost", { limit: limitText(measure, limit) });

/** Each limit as the Admin entered it, for the number's definition (rule 13). */
export function backlogLimitSentences({
  count,
  hours,
}: BacklogLimits): string[] {
  return [
    count === null ? null : t("session.backlog.definitionCount", { count }),
    hours === null
      ? null
      : t("session.backlog.definitionHours", { hours: hours.toFixed(1) }),
  ].filter((sentence): sentence is string => sentence !== null);
}

export interface BacklogTargetLine {
  measure: BacklogMeasure;
  label: string;
  target: string | null;
  state: string;
  tone: "amber" | "clear" | null;
}

export function backlogTargetLine(
  measure: BacklogMeasure,
  target: BacklogTarget,
): BacklogTargetLine {
  const line = {
    measure,
    label:
      measure === "count"
        ? t("session.backlog.measureCount")
        : t("session.backlog.measureHours"),
    target:
      target.state === "no_target_set"
        ? null
        : backlogLimitText(measure, target.limit),
  };
  switch (target.state) {
    case "no_target_set":
      return { ...line, state: t("session.backlog.noTarget"), tone: null };
    case "no_data":
      return { ...line, state: t("session.backlog.noData"), tone: null };
    case "on_target":
      return { ...line, state: t("session.backlog.onTarget"), tone: "clear" };
    case "off_target":
      return { ...line, state: t("session.backlog.overTarget"), tone: "amber" };
  }
}

/** Both targets and states, whichever measure is first; the lead comes first. */
export const backlogTargetLines = (
  judgement: BacklogJudgement,
): BacklogTargetLine[] =>
  (judgement.lead === "hours"
    ? (["hours", "count"] as const)
    : BACKLOG_MEASURES
  ).map((measure) => backlogTargetLine(measure, judgement[measure]));

export const backlogTargetText = ({
  target,
  state,
}: BacklogTargetLine): string => [target, state].filter(Boolean).join(" · ");

export const backlogLimitsCopy = perLanguage(() => ({
  fields: {
    count: {
      label: t("session.backlog.limits.count"),
      help: t("session.backlog.limits.countHelp"),
    },
    hours: {
      label: t("session.backlog.limits.hours"),
      help: t("session.backlog.limits.hoursHelp"),
    },
  } satisfies Record<BacklogMeasure, { label: string; help: string }>,
  problems: {
    not_whole: t("session.backlog.limits.notWhole"),
    not_one_decimal: t("session.backlog.limits.notOneDecimal"),
    not_above_zero: t("session.backlog.limits.notAboveZero"),
  } satisfies Record<Exclude<BacklogLimitProblem, "too_high">, string>,
  save: t("session.backlog.limits.save"),
  saved: t("session.backlog.limits.saved"),
  loadFailed: t("session.backlog.limits.loadFailed"),
  refused: t("session.backlog.limits.refused"),
  unreachable: t("session.backlog.limits.unreachable"),
  failed: t("session.backlog.limits.failed"),
}));

export const backlogLimitProblemText = (
  measure: BacklogMeasure,
  problem: BacklogLimitProblem,
): string =>
  problem === "too_high"
    ? t("session.backlog.limits.tooHigh", {
        max: limitText(measure, precision[measure].max),
      })
    : backlogLimitsCopy.problems[problem];
