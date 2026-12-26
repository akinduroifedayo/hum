import {
  type ApprovalBrief,
  type ApprovalDecision,
  type ApprovalDecisionError,
  type ApprovalDecisionInput,
  type ApprovalEvidence,
  type ApprovalItem,
  type ApprovalQueue,
  type ApprovalReassignError,
  type ApprovalReassigned,
  type ApprovalReassignInput,
  approvalPaths,
  parseApprovalBrief,
  parseApprovalChanges,
  parseApprovalDecision,
  parseApprovalEvidence,
  parseApprovalItem,
  parseApprovalQueue,
  parseApprovalReassigned,
} from "@hum/session";
import * as api from "./api-call.ts";
import { isObject } from "./conflicts-view.ts";

type SignedOut = { error: "signed_out" | "session_ended" };

export type ApprovalError =
  | ApprovalDecisionError
  | ApprovalReassignError
  | SignedOut;
export type ApprovalFailure = api.Failure<ApprovalError>;
export type ApprovalResult<T> = api.Result<T, ApprovalError>;

/** Work orders waiting for a person's approval (#1488). */
export interface ApprovalsApi {
  /** `automatic` when a timer asks, which isn't the person's activity. */
  queue(
    siteId: string,
    scope: ApprovalQueue["scope"],
    automatic?: boolean,
  ): Promise<ApprovalResult<ApprovalQueue>>;
  item(id: string, automatic?: boolean): Promise<ApprovalResult<ApprovalItem>>;
  /** Similar past work beside an approval (#1492). */
  evidence(
    id: string,
    automatic?: boolean,
    signal?: AbortSignal,
  ): Promise<ApprovalResult<ApprovalEvidence>>;
  /** The AI's brief over the evidence for these facts. */
  brief(
    id: string,
    facts_version: string,
    automatic?: boolean,
    signal?: AbortSignal,
  ): Promise<ApprovalResult<ApprovalBrief>>;
  decide(
    id: string,
    input: ApprovalDecisionInput,
  ): Promise<ApprovalResult<ApprovalDecision>>;
  reassign(
    id: string,
    input: ApprovalReassignInput,
  ): Promise<ApprovalResult<ApprovalReassigned>>;
}

const PLAIN = new Set([
  "not_found",
  "role_refused",
  "bad_request",
  "approval_needs_person",
  "approval_not_asked",
  "approval_own_request",
  "approval_ended",
  "approval_reassigned",
  "signed_out",
  "session_ended",
]);

const INVALID: Record<string, readonly string[]> = {
  reason: ["blank", "too_long"],
  approver: ["cannot_decide", "already_decides", "own_request"],
};

export function parseApprovalError(body: unknown): ApprovalError | null {
  if (!isObject(body) || typeof body.error !== "string") return null;
  const { error, field, problem } = body;
  if (PLAIN.has(error)) return { error } as ApprovalError;
  if (
    error === "invalid" &&
    typeof field === "string" &&
    INVALID[field]?.includes(String(problem))
  )
    return { error, field, problem } as ApprovalError;
  try {
    if (error === "approval_work_changed")
      return { error, changes: parseApprovalChanges(body.changes) };
    if (error === "approval_decided")
      return { error, decided: parseApprovalDecision(body.decided) };
  } catch {
    return null;
  }
  return null;
}

export function createApprovalsApi(
  fetchImpl: api.Fetch = api.humFetch,
): ApprovalsApi {
  const call = api.createCaller(fetchImpl, parseApprovalError);
  const callAgain = api.createCaller(
    api.automaticReads(fetchImpl),
    parseApprovalError,
  );
  const id = encodeURIComponent;
  return {
    queue: (siteId, scope, automatic = false) =>
      (automatic ? callAgain : call)(
        approvalPaths.queue(id(siteId), scope),
        { method: "GET" },
        parseApprovalQueue,
      ),
    item: (approval, automatic = false) =>
      (automatic ? callAgain : call)(
        approvalPaths.item(id(approval)),
        { method: "GET" },
        parseApprovalItem,
      ),
    evidence: (approval, automatic = false, signal) =>
      (automatic ? callAgain : call)(
        approvalPaths.evidence(id(approval)),
        { method: "GET", ...(signal && { signal }) },
        parseApprovalEvidence,
      ),
    brief: (approval, facts_version, automatic = false, signal) =>
      (automatic ? callAgain : call)(
        approvalPaths.brief(id(approval)),
        { method: "POST", body: { facts_version }, ...(signal && { signal }) },
        parseApprovalBrief,
      ),
    decide: (approval, body) =>
      call(
        approvalPaths.decision(id(approval)),
        { method: "POST", body },
        (answer) =>
          parseApprovalDecision(isObject(answer) ? answer.decided : null),
      ),
    reassign: (approval, body) =>
      call(
        approvalPaths.reassign(id(approval)),
        { method: "POST", body },
        (answer) =>
          parseApprovalReassigned(isObject(answer) ? answer.reassigned : null),
      ),
  };
}
