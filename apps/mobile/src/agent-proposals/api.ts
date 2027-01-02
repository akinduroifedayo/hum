import {
  AGENT_WRITES_HEADER,
  type AgentProposalConfirm,
  type AgentProposalDecision,
  type AgentProposalDetail,
  type AgentProposalError,
  type AgentProposalQueue,
  type LaterWrite,
  type ProposalTarget,
  parseAgentProposalDecision,
  parseAgentProposalDetail,
  parseAgentProposalError,
  parseAgentProposalQueue,
  parseAssetDetail,
  parseLocationsView,
  parseRecordProposals,
  parseWorkOrderDetail,
  type RecordProposals,
  type WorkOrderAgentField,
  type WorkOrderGrantField,
} from "@hum/session";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";
import { automaticReads, humFetch } from "../auth/server.ts";

/**
 * The later kinds of proposal this phone draws and decides. Hum leaves out
 * any other, so add a kind here only with its rows, words and actions.
 */
export const phoneAgentWrites: readonly LaterWrite[] = [
  "meter_reading",
  "comment",
  "comment_edit",
  "comment_withdraw",
  "status_move",
  "request_create",
];
export const phoneAgentWritesHeaders = {
  [AGENT_WRITES_HEADER]: phoneAgentWrites.join(","),
};

export type ProposalsAnswer<T> = Answer<T, AgentProposalError>;

/**
 * The proposal calls a phone makes (#572). A decision always goes to Hum at
 * once: it is never queued on the phone, because a stale check needs Hum's
 * current values.
 */
export interface AgentProposalsApi {
  queue(siteId: string): Promise<ProposalsAnswer<AgentProposalQueue>>;
  detail(id: string): Promise<ProposalsAnswer<AgentProposalDetail>>;
  /** A record's waiting proposals (#575); a request's ends with one a person's decision closed. */
  onRecord(
    target: ProposalTarget,
    id: string,
  ): Promise<ProposalsAnswer<RecordProposals>>;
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
  /** The same for an asset, or a location from its site's list (#575). */
  recordMarks(
    target: "asset" | "location",
    id: string,
    siteId: string,
  ): Promise<ProposalsAnswer<AgentMarks>>;
  confirm(
    id: string,
    body: AgentProposalConfirm,
  ): Promise<ProposalsAnswer<AgentProposalDecision>>;
  /** `seenDecision`: the `decision_version` on the card the form opened on, where Hum sent one. */
  reject(
    id: string,
    reason: string,
    seenDecision?: number,
  ): Promise<ProposalsAnswer<AgentProposalDecision>>;
  undo(id: string): Promise<ProposalsAnswer<AgentProposalDecision>>;
  /** Holds the Undo open while the person touches it; Hum keeps it at most a while. */
  hold(
    id: string,
    hold: boolean,
  ): Promise<ProposalsAnswer<{ left_ms: number }>>;
}

export interface AgentMarks {
  confirmed: WorkOrderAgentField[];
  granted: WorkOrderGrantField[];
}

const RECORD_PATH: Record<ProposalTarget, string> = {
  work_order: "work-orders",
  asset: "assets",
  location: "locations",
  request: "requests",
};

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
  const reads = {
    ...options,
    headers: { ...options.headers, ...phoneAgentWritesHeaders },
  };
  const call = apiCaller(baseUrl, parseAgentProposalError, reads);
  // Reads one field, showing nothing of the approval, so Hum takes it for no look at it.
  const callQuietly = apiCaller(baseUrl, parseAgentProposalError, {
    ...reads,
    fetch: automaticReads(options.fetch ?? humFetch),
  });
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
    onRecord: (target, id) =>
      call(
        `/api/${RECORD_PATH[target]}/${encodeURIComponent(id)}/agent-proposals`,
        get,
        parseRecordProposals,
      ),
    recordMarks: (target, id, siteId) =>
      target === "asset"
        ? call(`/api/assets/${encodeURIComponent(id)}`, get, (body) => {
            const asset = parseAssetDetail(
              typeof body === "object" && body !== null && "asset" in body
                ? body.asset
                : body,
            );
            return {
              confirmed: asset.agent_fields ?? [],
              granted: asset.agent_grant_fields ?? [],
            };
          })
        : call(
            `/api/sites/${encodeURIComponent(siteId)}/locations`,
            get,
            (body) => {
              const row = parseLocationsView(body).locations.find(
                (l) => l.id === id,
              );
              return {
                confirmed: row?.agent_fields ?? [],
                granted: row?.agent_grant_fields ?? [],
              };
            },
          ),
    agentFields: (workOrderId) =>
      callQuietly(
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
    reject: (id, reason, seen_decision) =>
      call(
        proposal(id, "/reject"),
        post({ reason, seen_decision }),
        parseAgentProposalDecision,
      ),
    undo: (id) =>
      call(proposal(id, "/undo"), post({}), parseAgentProposalDecision),
    hold: (id, hold) =>
      call(proposal(id, "/undo-hold"), post({ hold }), parseHold),
  };
}
