import {
  amount,
  bool,
  isObject,
  isUuid,
  list,
  named,
  object,
  oneOf,
  str,
  strOrNull,
} from "./parse.ts";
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

/** `facts_version`: the item's, sent back as it came with the facts the person was shown. */
export type ApprovalDecisionInput = { facts_version: string } & (
  | { decision: "approved" }
  | { decision: "rejected"; reason: string }
);

/** `version`: the approval's version the Admin was shown. */
export interface ApprovalReassignInput {
  version: number;
  approver_person_id: string;
}

/** `approval_id`: the rejected approval the planner was shown. */
export interface ApprovalSubmitInput {
  approval_id: string;
}

/** What an approver goes by. A change to one of them asks them to look again. */
export const approvalFacts = [
  "title",
  "description",
  "work_type",
  "asset",
  "location",
  "priority",
  "urgency",
  "finish_by",
  "labour_hours",
  "estimated_cost",
  "reserved_parts",
] as const;
export type ApprovalFact = (typeof approvalFacts)[number];

/** `by` is null when no one person made it, as when a part's price moved. */
export interface ApprovalFactChange {
  field: ApprovalFact;
  by: { id: string; name: string } | null;
  at: string;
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
  | { error: "approval_work_changed"; changes: ApprovalFactChange[] }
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

export type ApprovalSubmitError =
  | { error: "not_found" | "role_refused" | "bad_request" }
  | { error: "approval_needs_person" }
  /** It isn't a rejection, or another approval has taken its place. */
  | { error: "approval_not_rejected" }
  | { error: "approval_ended" }
  /** The work started, so the rejection stops nothing (rule 6). */
  | { error: "work_order_started" }
  /** Its rule is on, and the work is as it was when it was rejected (rule 8). */
  | { error: "approval_nothing_changed" };

const FACTS_VERSION_MAX = 1000;
const isVersion = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) > 0;

/** Reads a decision as sent. A rejection needs its reason (rule 8). */
export function readApprovalDecision(
  body: unknown,
): ApprovalDecisionInput | ApprovalDecisionError {
  if (!isObject(body)) return { error: "bad_request" };
  const { facts_version, decision, reason } = body;
  if (
    typeof facts_version !== "string" ||
    facts_version === "" ||
    facts_version.length > FACTS_VERSION_MAX
  )
    return { error: "bad_request" };
  if (decision === "approved" && reason === undefined)
    return { facts_version, decision };
  if (decision !== "rejected") return { error: "bad_request" };
  const text = typeof reason === "string" ? reason.trim() : "";
  const problem = moveReasonProblem(text);
  return problem
    ? { error: "invalid", field: "reason", problem }
    : { facts_version, decision, reason: text };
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

export function readApprovalSubmit(
  body: unknown,
): ApprovalSubmitInput | { error: "bad_request" } {
  return isObject(body) && isUuid(body.approval_id)
    ? { approval_id: body.approval_id.toLowerCase() }
    : { error: "bad_request" };
}

export function parseApprovalDecision(value: unknown): ApprovalDecision {
  const sent = object(value, "decided");
  return {
    approval_id: str(sent.approval_id, "decided.approval_id"),
    work_order_id: str(sent.work_order_id, "decided.work_order_id"),
    decision: oneOf(
      sent.decision,
      ["approved", "rejected"],
      "decided.decision",
    ),
    reason: strOrNull(sent.reason, "decided.reason"),
    by: named(sent.by, "decided.by"),
    decided_as: oneOf(
      sent.decided_as,
      ["approver", "backup"],
      "decided.decided_as",
    ),
    at: str(sent.at, "decided.at"),
    rule: named(sent.rule, "decided.rule"),
    estimated_cost:
      sent.estimated_cost === null
        ? null
        : amount(sent.estimated_cost, "decided.estimated_cost"),
    own_request: bool(sent.own_request, "decided.own_request"),
    started_before: bool(sent.started_before, "decided.started_before"),
  };
}

export function parseApprovalReassigned(value: unknown): ApprovalReassigned {
  const sent = object(value, "reassigned");
  return {
    approval_id: str(sent.approval_id, "reassigned.approval_id"),
    work_order_id: str(sent.work_order_id, "reassigned.work_order_id"),
    version: amount(sent.version, "reassigned.version"),
    approver: named(sent.approver, "reassigned.approver"),
  };
}

/** The changes sent with `approval_work_changed`. */
export function parseApprovalChanges(value: unknown): ApprovalFactChange[] {
  return list(value, "changes").map((raw) => {
    const change = object(raw, "change");
    return {
      field: oneOf(change.field, approvalFacts, "change.field"),
      by: change.by === null ? null : named(change.by, "change.by"),
      at: str(change.at, "change.at"),
    };
  });
}
