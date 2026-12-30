import {
  type ApprovalDecisionInput,
  type ApprovalQueue,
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
import { type ApiOptions, apiCaller } from "../auth/api.ts";
import { automaticReads, humFetch } from "../auth/server.ts";

function refusal(body: unknown) {
  if (body && typeof body === "object" && "error" in body) {
    if (body.error === "approval_work_changed" && "changes" in body)
      return {
        kind: "changed" as const,
        changes: parseApprovalChanges(body.changes),
      };
    if (body.error === "approval_decided" && "decided" in body)
      return {
        kind: "decided" as const,
        decision: parseApprovalDecision(body.decided),
      };
    if (
      [
        "approval_ended",
        "approval_reassigned",
        "approval_not_asked",
        "approval_own_request",
        "invalid",
      ].includes(String(body.error))
    )
      return { kind: "refresh" as const };
    if (
      [
        "signed_out",
        "session_ended",
        "guest_access_ended",
        "role_refused",
        "not_found",
        "approval_needs_person",
      ].includes(String(body.error))
    )
      return { kind: "denied" as const };
  }
  return null;
}

export function approvalApi(
  server: string,
  token: string,
  options: ApiOptions = {},
) {
  const call = apiCaller(server, refusal, options);
  const again = apiCaller(server, refusal, {
    ...options,
    fetch: automaticReads(options.fetch ?? humFetch),
  });
  const get = { method: "GET", secret: true, token } as const;
  const post = (body: unknown) => ({ ...get, method: "POST", body }) as const;
  return {
    queue: (site: string, scope: ApprovalQueue["scope"], automatic = false) =>
      (automatic ? again : call)(
        approvalPaths.queue(site, scope),
        get,
        parseApprovalQueue,
      ),
    /** `automatic` when no person asked, so it tells them of no rejection. */
    item: (id: string, automatic = false) =>
      (automatic ? again : call)(
        approvalPaths.item(id),
        get,
        parseApprovalItem,
      ),
    pastWork: (id: string, signal: AbortSignal) =>
      again(
        approvalPaths.pastWork(encodeURIComponent(id)),
        { ...get, signal },
        parseApprovalPastWork,
      ),
    brief: (id: string, signal: AbortSignal, write = false) =>
      again(
        approvalPaths.brief(encodeURIComponent(id)),
        { ...get, method: write ? "POST" : "GET", signal },
        parseApprovalBrief,
      ),
    decide: (id: string, input: ApprovalDecisionInput) =>
      call(approvalPaths.decision(id), post(input), (body) =>
        parseApprovalDecision((body as { decided: unknown }).decided),
      ),
    reassign: (id: string, input: ApprovalReassignInput) =>
      call(approvalPaths.reassign(id), post(input), (body) =>
        parseApprovalReassigned((body as { reassigned: unknown }).reassigned),
      ),
  };
}
export type ApprovalApi = ReturnType<typeof approvalApi>;
