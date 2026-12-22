import {
  BACKLOG_MEASURES,
  type BacklogLimitProblem,
  type BacklogLimits,
  type BacklogMeasure,
  backlogLimitEdit,
  backlogLimitInput,
  backlogLimitsCopy,
} from "@hum/session";
import type { Answer } from "../auth/api.ts";
import type { BacklogError } from "./api.ts";

export type TypedLimits = Partial<Record<BacklogMeasure, string>>;

export interface LimitEdits {
  /** Only the limits that changed, ready to send. */
  changes: Partial<BacklogLimits>;
  problems: Partial<Record<BacklogMeasure, BacklogLimitProblem>>;
  dirty: boolean;
  valid: boolean;
}

export const limitShown = (
  typed: TypedLimits,
  saved: BacklogLimits,
  measure: BacklogMeasure,
): string => typed[measure] ?? backlogLimitInput(saved[measure]);

export function limitEdits(
  typed: TypedLimits,
  saved: BacklogLimits,
): LimitEdits {
  const changes: LimitEdits["changes"] = {};
  const problems: LimitEdits["problems"] = {};
  for (const measure of BACKLOG_MEASURES) {
    const edit = backlogLimitEdit(
      measure,
      limitShown(typed, saved, measure),
      saved[measure],
    );
    if ("problem" in edit) problems[measure] = edit.problem;
    else if (edit.changed) changes[measure] = edit.value;
  }
  const valid = Object.keys(problems).length === 0;
  return {
    changes,
    problems,
    valid,
    dirty: !valid || Object.keys(changes).length > 0,
  };
}

export type LimitsFailure =
  | { kind: "lost"; error: "signed_out" | "session_ended" }
  | { kind: "refused" | "failed"; words: string };

export function limitsFailure(
  answer: Exclude<Answer<BacklogLimits, BacklogError>, { kind: "ok" }>,
): LimitsFailure {
  if (answer.kind === "unreachable")
    return { kind: "failed", words: backlogLimitsCopy.unreachable };
  const { error } = answer.error;
  switch (error) {
    case "signed_out":
    case "session_ended":
      return { kind: "lost", error };
    case "role_refused":
    case "not_found":
      return { kind: "refused", words: backlogLimitsCopy.refused };
    default:
      return { kind: "failed", words: backlogLimitsCopy.failed };
  }
}
