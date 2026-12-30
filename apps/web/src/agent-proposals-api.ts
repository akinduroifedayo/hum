import {
  type AgentProposalConfirm,
  type AgentProposalDecision,
  type AgentProposalDetail,
  type AgentProposalError,
  type AgentProposalQueue,
  type ProposalTarget,
  parseAgentProposalDecision,
  parseAgentProposalDetail,
  parseAgentProposalError,
  parseAgentProposalQueue,
  parseRecordProposals,
  type RecordProposals,
  SessionViewError,
  UNDO_HOLD_MS,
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
  /** The proposals on a work order, asset, location or request (#575). */
  onRecord(
    target: ProposalTarget,
    id: string,
  ): Promise<ProposalResult<RecordProposals>>;
  confirm(
    id: string,
    body: AgentProposalConfirm,
  ): Promise<ProposalResult<AgentProposalDecision>>;
  /** `seenDecision`: the `decision_version` on the card the form opened on, where Hum sent one. */
  reject(
    id: string,
    reason: string,
    seenDecision?: number,
  ): Promise<ProposalResult<AgentProposalDecision>>;
  undo(id: string): Promise<ProposalResult<AgentProposalDecision>>;
  holdUndo(id: string, hold: boolean): Promise<UndoAnswer>;
}

const RECORD_PATH: Record<ProposalTarget, string> = {
  work_order: "work-orders",
  asset: "assets",
  location: "locations",
  request: "requests",
};

export function createAgentProposalsApi(
  fetchImpl: api.Fetch = api.humFetch,
): AgentProposalsApi {
  const call = api.createCaller(
    api.readingAgentWrites(fetchImpl),
    parseAgentProposalError,
  );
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
    onRecord: (target, id) =>
      call(
        `/api/${RECORD_PATH[target]}/${encodeURIComponent(id)}/agent-proposals`,
        { method: "GET" },
        parseRecordProposals,
      ),
    confirm: (id, body) =>
      call(
        proposal(id, "/confirm"),
        { method: "POST", body },
        parseAgentProposalDecision,
      ),
    reject: (id, reason, seen_decision) =>
      call(
        proposal(id, "/reject"),
        { method: "POST", body: { reason, seen_decision } },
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
