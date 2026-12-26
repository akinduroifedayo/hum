import {
  type ApprovalDecisionInput,
  type ApprovalQueue,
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
import { type ApiOptions, apiCaller } from "../auth/api.ts";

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
  const get = { method: "GET", secret: true, token } as const;
  const post = (body: unknown) => ({ ...get, method: "POST", body }) as const;
  return {
    queue: (site: string, scope: ApprovalQueue["scope"]) =>
      call(approvalPaths.queue(site, scope), get, parseApprovalQueue),
    item: (id: string) => call(approvalPaths.item(id), get, parseApprovalItem),
    evidence: (id: string, signal: AbortSignal) =>
      call(
        approvalPaths.evidence(id),
        { ...get, signal },
        parseApprovalEvidence,
      ),
    brief: (id: string, facts_version: string, signal: AbortSignal) =>
      call(
        approvalPaths.brief(id),
        { ...post({ facts_version }), signal },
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
