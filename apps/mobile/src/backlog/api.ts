import {
  type Backlog,
  type BacklogLimits,
  parseBacklog,
  parseBacklogLimits,
} from "@hum/session";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";
import {
  type ComplianceError as BacklogError,
  parseError,
} from "../pm-compliance/api.ts";

export type { BacklogError };

export interface BacklogApi {
  read(): Promise<Answer<Backlog, BacklogError>>;
}

export interface BacklogLimitsApi {
  read(): Promise<Answer<BacklogLimits, BacklogError>>;
  /** Sends only the limits named, so another Admin's change to the other stays. */
  save(
    limits: Partial<BacklogLimits>,
  ): Promise<Answer<BacklogLimits, BacklogError>>;
}

export function backlogApi(
  baseUrl: string,
  token: string,
  siteId: string,
  options: ApiOptions = {},
): BacklogApi {
  const call = apiCaller(baseUrl, parseError, options);
  return {
    read: () =>
      call(
        `/api/sites/${encodeURIComponent(siteId)}/backlog`,
        { method: "GET", secret: true, token },
        parseBacklog,
      ),
  };
}

export function backlogLimitsApi(
  baseUrl: string,
  token: string,
  siteId: string,
  options: ApiOptions = {},
): BacklogLimitsApi {
  const call = apiCaller(baseUrl, parseError, options);
  const path = `/api/sites/${encodeURIComponent(siteId)}/backlog-limits`;
  return {
    read: () =>
      call(path, { method: "GET", secret: true, token }, parseBacklogLimits),
    save: (limits) =>
      call(
        path,
        { method: "PATCH", secret: true, token, body: limits },
        parseBacklogLimits,
      ),
  };
}
