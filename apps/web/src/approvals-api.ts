import {
  type ApprovalBrief,
  type ApprovalDecision,
  type ApprovalDecisionError,
  type ApprovalDecisionInput,
  type ApprovalItem,
  type ApprovalPastWork,
  type ApprovalQueue,
  type ApprovalReassignError,
  type ApprovalReassigned,
  type ApprovalReassignInput,
  approvalPaths,
  parseApprovalBrief,
  parseApprovalChanges,
  parseApprovalDecision,
  parseApprovalItem,
  parseApprovalPastWork,
  parseApprovalQueue,
  parseApprovalReassigned,
} from "@hum/session";
import * as api from "./api-call.ts";
import { isObject } from "./conflicts-view.ts";

type SignedOut = { error: "signed_out" | "session_ended" };
/** Every approval route answers a key or an agent this way. */
export type PersonOnly = { error: "person_only" };

export type ApprovalError =
  | ApprovalDecisionError
  | ApprovalReassignError
  | PersonOnly
  | SignedOut;
export type ApprovalFailure = api.Failure<ApprovalError>;
export type ApprovalResult<T> = api.Result<T, ApprovalError>;

/**
 * Whether the write may have been recorded all the same: no answer came, or
 * none that can be read. A refusal is an answer, also in a word not known here.
 */
export const mayBeRecorded = (
  failure: api.Failure<{ error: string }>,
): boolean =>
  failure.error === "no_connection" ||
  (failure.error === "server_error" &&
    !("status" in failure && failure.status >= 400 && failure.status < 500));

/** Hum says this isn't the reader's to read or answer any more. */
export const accessGone = ({ error }: { error: string }): boolean =>
  [
    "role_refused",
    "not_found",
    "person_only",
    "approval_needs_person",
    "approval_not_asked",
  ].includes(error);

/** Work orders waiting for a person's approval (#1488). */
export interface ApprovalsApi {
  /** `automatic` when a timer asks, which isn't the person's activity. */
  queue(
    siteId: string,
    scope: ApprovalQueue["scope"],
    automatic?: boolean,
  ): Promise<ApprovalResult<ApprovalQueue>>;
  item(id: string, automatic?: boolean): Promise<ApprovalResult<ApprovalItem>>;
  /**
   * Similar past fixes, with what each took and cost (#1492). This and the
   * brief always follow a read of the item, which alone is the person's
   * activity, so they go out as automatic.
   */
  pastWork(id: string): Promise<ApprovalResult<ApprovalPastWork>>;
  /** The brief that is already written. Asks the AI nothing. */
  brief(id: string): Promise<ApprovalResult<ApprovalBrief>>;
  /** Has the AI write it, and waits for it. */
  writeBrief(id: string): Promise<ApprovalResult<ApprovalBrief>>;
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
  "person_only",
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
    pastWork: (approval) =>
      callAgain(
        approvalPaths.pastWork(id(approval)),
        { method: "GET" },
        parseApprovalPastWork,
      ),
    brief: (approval) =>
      callAgain(
        approvalPaths.brief(id(approval)),
        { method: "GET" },
        parseApprovalBrief,
      ),
    writeBrief: (approval) =>
      callAgain(
        approvalPaths.brief(id(approval)),
        { method: "POST" },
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
