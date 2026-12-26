import {
  type AddAgentRequest,
  type AgentAnswer,
  type AgentDetail,
  type AgentError,
  type AgentGrantRequest,
  type AgentReadOnlyRequest,
  type AgentWithKey,
  parseAgentAnswer,
  parseAgentDetail,
  parseAgentError,
  parseAgentWithKey,
  type RoleChange,
} from "@hum/session";
import * as api from "./api-call.ts";

export type AgentFailure = api.Failure<AgentError>;

export type AgentResult<T> = api.Result<T, AgentError>;

/**
 * Outside agents (#571). The list comes with the people
 * (`PeopleApi.list`); adding and issuing answer the key, which the page
 * shows once and never keeps.
 */
export interface AgentsApi {
  detail(id: string): Promise<AgentResult<AgentDetail>>;
  add(request: AddAgentRequest): Promise<AgentResult<AgentWithKey>>;
  changeRoles(
    id: string,
    change: RoleChange,
  ): Promise<AgentResult<AgentAnswer>>;
  issueKey(id: string): Promise<AgentResult<AgentWithKey>>;
  revokeKey(id: string, keyId: string): Promise<AgentResult<AgentAnswer>>;
  /** One grant switch (#573); answers the agent as it now stands. */
  setGrant(
    id: string,
    request: AgentGrantRequest,
  ): Promise<AgentResult<AgentAnswer>>;
  setReadOnly(
    id: string,
    request: AgentReadOnlyRequest,
  ): Promise<AgentResult<AgentAnswer>>;
}

export function createAgentsApi(
  fetchImpl: api.Fetch = api.humFetch,
): AgentsApi {
  const call = api.createCaller(
    api.readingAgentWrites(fetchImpl),
    parseAgentError,
  );
  const agent = (id: string, action = "") =>
    `/api/agents/${encodeURIComponent(id)}${action}`;
  return {
    detail: (id) =>
      call(agent(id), { method: "GET" }, (body) => parseAgentDetail(body)),
    add: (request) =>
      call("/api/agents", { method: "POST", body: request }, parseAgentWithKey),
    changeRoles: (id, change) =>
      call(
        agent(id, "/roles"),
        { method: "PATCH", body: change },
        parseAgentAnswer,
      ),
    issueKey: (id) =>
      call(agent(id, "/keys"), { method: "POST" }, parseAgentWithKey),
    revokeKey: (id, keyId) =>
      call(
        agent(id, `/keys/${encodeURIComponent(keyId)}/revoke`),
        { method: "POST" },
        parseAgentAnswer,
      ),
    setGrant: (id, request) =>
      call(
        agent(id, "/grants"),
        { method: "PUT", body: request },
        parseAgentAnswer,
      ),
    setReadOnly: (id, request) =>
      call(
        agent(id, "/read-only"),
        { method: "PUT", body: request },
        parseAgentAnswer,
      ),
  };
}
