import { type Backlog, parseBacklog } from "@hum/session";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";
import {
  type ComplianceError as BacklogError,
  parseError,
} from "../pm-compliance/api.ts";

export type { BacklogError };

export interface BacklogApi {
  read(): Promise<Answer<Backlog, BacklogError>>;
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
