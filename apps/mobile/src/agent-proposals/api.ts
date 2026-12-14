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
  parseWorkOrderDetail,
  parseWorkOrderProposals,
  type WorkOrderAgentField,
  type WorkOrderGrantField,
  type WorkOrderProposals,
} from "@hum/session";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";

export type ProposalsAnswer<T> = Answer<T, AgentProposalError>;

/**
 * The proposal calls a phone makes (#572). A decision always goes to Hum at
 * once: it is never queued on the phone, because a stale check needs Hum's
 * current values.
 */
export interface AgentProposalsApi {
  queue(siteId: string): Promise<ProposalsAnswer<AgentProposalQueue>>;
  detail(id: string): Promise<ProposalsAnswer<AgentProposalDetail>>;
  onWorkOrder(
    workOrderId: string,
  ): Promise<ProposalsAnswer<WorkOrderProposals>>;
  /**
   * The work order's fields still holding a confirmed agent value, and those
   * an agent wrote under a grant (#573), for the provenance lines.
   */
  agentFields(workOrderId: string): Promise<
    ProposalsAnswer<{
      confirmed: WorkOrderAgentField[];
      granted: WorkOrderGrantField[];
    }>
  >;
  confirm(
    id: string,
    body: AgentProposalConfirm,
  ): Promise<ProposalsAnswer<AgentProposalDecision>>;
  reject(
    id: string,
    reason: string,
  ): Promise<ProposalsAnswer<AgentProposalDecision>>;
  undo(id: string): Promise<ProposalsAnswer<AgentProposalDecision>>;
  /** Holds the Undo open while the person touches it; Hum keeps it at most a while. */
  hold(
    id: string,
    hold: boolean,
  ): Promise<ProposalsAnswer<{ left_ms: number }>>;
}

function parseHold(body: unknown): { left_ms: number } {
  const left =
    typeof body === "object" && body !== null && "left_ms" in body
      ? body.left_ms
      : undefined;
  if (typeof left !== "number") throw new Error("not an undo hold");
  return { left_ms: left };
}

export function agentProposalsApi(
  baseUrl: string,
  token: string,
  options: ApiOptions = {},
): AgentProposalsApi {
  const call = apiCaller(baseUrl, parseAgentProposalError, options);
  const proposal = (id: string, action = "") =>
    `/api/agent-proposals/${encodeURIComponent(id)}${action}`;
  const post = (body: unknown) =>
    ({ method: "POST", secret: true, token, body }) as const;
  const get = { method: "GET", secret: true, token } as const;
  return {
    queue: (siteId) =>
      call(
        `/api/sites/${encodeURIComponent(siteId)}/agent-proposals`,
        get,
        parseAgentProposalQueue,
      ),
    detail: (id) => call(proposal(id), get, parseAgentProposalDetail),
    onWorkOrder: (workOrderId) =>
      call(
        `/api/work-orders/${encodeURIComponent(workOrderId)}/agent-proposals`,
        get,
        parseWorkOrderProposals,
      ),
    agentFields: (workOrderId) =>
      call(
        `/api/work-orders/${encodeURIComponent(workOrderId)}`,
        get,
        (body) => {
          const detail = parseWorkOrderDetail(body);
          if (!detail) throw new Error("not a work order");
          return {
            confirmed: detail.agent_fields ?? [],
            granted: detail.agent_grant_fields ?? [],
          };
        },
      ),
    confirm: (id, body) =>
      call(proposal(id, "/confirm"), post(body), parseAgentProposalDecision),
    reject: (id, reason) =>
      call(
        proposal(id, "/reject"),
        post({ reason }),
        parseAgentProposalDecision,
      ),
    undo: (id) =>
      call(proposal(id, "/undo"), post({}), parseAgentProposalDecision),
    hold: (id, hold) =>
      call(proposal(id, "/undo-hold"), post({ hold }), parseHold),
  };
}
