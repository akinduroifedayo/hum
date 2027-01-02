import {
  type AgentAnswer,
  type AgentDetail,
  type AgentError,
  parseAgentAnswer,
  parseAgentDetail,
  parseAgentError,
} from "@hum/session";
import { phoneAgentWritesHeaders } from "../agent-proposals/api.ts";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";

export type AgentsAnswer<T> = Answer<T, AgentError>;

/**
 * The agent calls a phone makes: read an agent, revoke a key and switch
 * read-only. A phone never adds an agent, issues a key or sets a grant, so
 * it never receives a key.
 */
export interface AgentsApi {
  detail(id: string): Promise<AgentsAnswer<AgentDetail>>;
  revoke(id: string, keyId: string): Promise<AgentsAnswer<AgentAnswer>>;
  readOnly(id: string, on: boolean): Promise<AgentsAnswer<AgentAnswer>>;
}

export function agentsApi(
  baseUrl: string,
  token: string,
  options: ApiOptions = {},
): AgentsApi {
  const call = apiCaller(baseUrl, parseAgentError, {
    ...options,
    headers: { ...options.headers, ...phoneAgentWritesHeaders },
  });
  const agent = (id: string, action = "") =>
    `/api/agents/${encodeURIComponent(id)}${action}`;
  return {
    detail: (id) =>
      call(agent(id), { method: "GET", secret: true, token }, (body) =>
        parseAgentDetail(body),
      ),
    revoke: (id, keyId) =>
      call(
        agent(id, `/keys/${encodeURIComponent(keyId)}/revoke`),
        { method: "POST", secret: true, token, body: {} },
        parseAgentAnswer,
      ),
    readOnly: (id, on) =>
      call(
        agent(id, "/read-only"),
        { method: "PUT", secret: true, token, body: { on } },
        parseAgentAnswer,
      ),
  };
}
