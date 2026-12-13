import {
  type AgentAnswer,
  type AgentDetail,
  type AgentError,
  parseAgentAnswer,
  parseAgentDetail,
  parseAgentError,
} from "@hum/session";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";

export type AgentsAnswer<T> = Answer<T, AgentError>;

/**
 * The agent calls a phone makes: read an agent and revoke a key. A phone
 * never adds an agent or issues a key, so it never receives one.
 */
export interface AgentsApi {
  detail(id: string): Promise<AgentsAnswer<AgentDetail>>;
  revoke(id: string, keyId: string): Promise<AgentsAnswer<AgentAnswer>>;
}

export function agentsApi(
  baseUrl: string,
  token: string,
  options: ApiOptions = {},
): AgentsApi {
  const call = apiCaller(baseUrl, parseAgentError, options);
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
  };
}
