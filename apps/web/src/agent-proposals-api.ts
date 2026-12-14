import {
  type AgentProposalConfirm,
  type AgentProposalDecision,
  type AgentProposalDetail,
  type AgentProposalError,
  type AgentProposalQueue,
  parseAgentProposalDecision,
  parseAgentProposalDetail,
  parseAgentProposalError,
  parseAgentProposalQueue,
  parseWorkOrderProposals,
  SessionViewError,
  UNDO_HOLD_MS,
  type WorkOrderProposals,
} from "@hum/session";
import * as api from "./api-call.ts";
import type { UndoAnswer } from "./conflicts-model.ts";
import { isObject } from "./conflicts-view.ts";

export type ProposalFailure = api.Failure<AgentProposalError>;

export type ProposalResult<T> = api.Result<T, AgentProposalError>;

/** Outside agents' proposals as a person reads and decides them (#572). */
export interface AgentProposalsApi {
  queue(siteId: string): Promise<ProposalResult<AgentProposalQueue>>;
  detail(id: string): Promise<ProposalResult<AgentProposalDetail>>;
  onWorkOrder(id: string): Promise<ProposalResult<WorkOrderProposals>>;
  confirm(
    id: string,
    body: AgentProposalConfirm,
  ): Promise<ProposalResult<AgentProposalDecision>>;
  reject(
    id: string,
    reason: string,
  ): Promise<ProposalResult<AgentProposalDecision>>;
  undo(id: string): Promise<ProposalResult<AgentProposalDecision>>;
  holdUndo(id: string, hold: boolean): Promise<UndoAnswer>;
}

export function createAgentProposalsApi(
  fetchImpl: api.Fetch = api.humFetch,
): AgentProposalsApi {
  const call = api.createCaller(fetchImpl, parseAgentProposalError);
  const proposal = (id: string, action = "") =>
    `/api/agent-proposals/${encodeURIComponent(id)}${action}`;
  return {
    queue: (siteId) =>
      call(
        `/api/sites/${encodeURIComponent(siteId)}/agent-proposals`,
        { method: "GET" },
        parseAgentProposalQueue,
      ),
    detail: (id) =>
      call(proposal(id), { method: "GET" }, parseAgentProposalDetail),
    onWorkOrder: (id) =>
      call(
        `/api/work-orders/${encodeURIComponent(id)}/agent-proposals`,
        { method: "GET" },
        parseWorkOrderProposals,
      ),
    confirm: (id, body) =>
      call(
        proposal(id, "/confirm"),
        { method: "POST", body },
        parseAgentProposalDecision,
      ),
    reject: (id, reason) =>
      call(
        proposal(id, "/reject"),
        { method: "POST", body: { reason } },
        parseAgentProposalDecision,
      ),
    undo: (id) =>
      call(
        proposal(id, "/undo"),
        { method: "POST", body: {} },
        parseAgentProposalDecision,
      ),
    holdUndo: async (id, hold) => {
      const result = await call(
        proposal(id, "/undo-hold"),
        {
          method: "POST",
          body: { hold },
          signal: AbortSignal.timeout(UNDO_HOLD_MS / 3),
        },
        (body) => {
          if (
            !isObject(body) ||
            typeof body.left_ms !== "number" ||
            typeof body.held !== "boolean"
          )
            throw new SessionViewError("undo hold answer is malformed");
          return { left_ms: body.left_ms, held: body.held };
        },
      );
      if (result.ok) return result.value;
      return result.error.error === "undo_unavailable"
        ? "unavailable"
        : "no_answer";
    },
  };
}
