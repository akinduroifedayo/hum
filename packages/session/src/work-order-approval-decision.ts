import { isObject, isUuid } from "./parse.ts";
import {
  moveReasonProblem,
  type ReasonProblem,
} from "./work-order-lifecycle.ts";

/** A decision on a work order's approval, as it was made (Approval rule 13). */
export interface ApprovalDecision {
  approval_id: string;
  work_order_id: string;
  decision: "approved" | "rejected";
  /** Why it was rejected; null for an approval. */
  reason: string | null;
  by: { id: string; name: string };
  /** What let them decide. */
  decided_as: "approver" | "backup";
  at: string;
  rule: { id: string; name: string };
  /** The estimated cost at that moment, or null for none. */
  estimated_cost: number | null;
  /** They asked for the work themselves (rule 11). */
  own_request: boolean;
  /**
   * The work had started before the decision, so it carries on (rule 6). It
   * turns true later when a start made with no signal arrives (rule 7).
   */
  started_before: boolean;
}

/** Whether nobody can start the work until it is submitted again and approved (rules 5 and 6). */
export function decisionStopsStart(
  decided: Pick<ApprovalDecision, "decision" | "started_before">,
): boolean {
  return decided.decision === "rejected" && !decided.started_before;
}

/** `version`: the work order's version the person was shown. */
export type ApprovalDecisionInput = { version: number } & (
  | { decision: "approved" }
  | { decision: "rejected"; reason: string }
);

/** `version`: the approval's version the Admin was shown. */
export interface ApprovalReassignInput {
  version: number;
  approver_person_id: string;
}

/** A waiting approval after it was reassigned. */
export interface ApprovalReassigned {
  approval_id: string;
  work_order_id: string;
  version: number;
  approver: { id: string; name: string };
}

export type ApprovalDecisionError =
  | { error: "not_found" | "role_refused" | "bad_request" }
  | { error: "invalid"; field: "reason"; problem: ReasonProblem }
  /** A key, an agent or an integration: only a person decides (rule 12). */
  | { error: "approval_needs_person" }
  /** The approval doesn't ask this person, or no longer does. */
  | { error: "approval_not_asked" }
  /** They asked for the work, and the rule leaves it to someone else (rule 11). */
  | { error: "approval_own_request" }
  /** What they were shown of the work has changed since. */
  | { error: "approval_work_changed" }
  /** Its rule or its work order ended it, or another rule asks now. */
  | { error: "approval_ended" }
  /** Someone decided first, and that stands. */
  | { error: "approval_decided"; decided: ApprovalDecision };

export type ApprovalReassignError =
  | Exclude<
      ApprovalDecisionError,
      {
        error:
          | "invalid"
          | "approval_not_asked"
          | "approval_own_request"
          | "approval_work_changed";
      }
    >
  | {
      error: "invalid";
      field: "approver";
      problem: "cannot_decide" | "already_decides" | "own_request";
    }
  /** Another Admin reassigned it since. */
  | { error: "approval_reassigned" };

const isVersion = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) > 0;

/** Reads a decision as sent. A rejection needs its reason (rule 8). */
export function readApprovalDecision(
  body: unknown,
): ApprovalDecisionInput | ApprovalDecisionError {
  if (!isObject(body) || !isVersion(body.version))
    return { error: "bad_request" };
  const { version, decision, reason } = body;
  if (decision === "approved" && reason === undefined)
    return { version, decision };
  if (decision !== "rejected") return { error: "bad_request" };
  const text = typeof reason === "string" ? reason.trim() : "";
  const problem = moveReasonProblem(text);
  return problem
    ? { error: "invalid", field: "reason", problem }
    : { version, decision, reason: text };
}

export function readApprovalReassign(
  body: unknown,
): ApprovalReassignInput | { error: "bad_request" } {
  if (
    !isObject(body) ||
    !isVersion(body.version) ||
    !isUuid(body.approver_person_id)
  )
    return { error: "bad_request" };
  return {
    version: body.version,
    approver_person_id: body.approver_person_id.toLowerCase(),
  };
}
