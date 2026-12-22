import {
  type Backlog,
  type BacklogCauseAnswer,
  type BacklogChangeAnswer,
  type BacklogFollowUpAnswer,
  type BacklogLimits,
  parseBacklog,
  parseBacklogCauseAnswer,
  parseBacklogChange,
  parseBacklogFollowUpAnswer,
  parseBacklogLimits,
} from "@hum/session";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";
import {
  type ComplianceError as BacklogError,
  parseError,
} from "../pm-compliance/api.ts";

export type { BacklogError };

const CAUSES_TIMEOUT_MS = 65_000;

/** The two instants a Backlog change compares. */
export interface BacklogRange {
  from: string;
  to: string;
}

export interface BacklogChangeApi {
  /** Compares the dates in `range`, or the last 7 days without one. */
  change(
    range?: BacklogRange | null,
  ): Promise<Answer<BacklogChangeAnswer, BacklogError>>;
  dismiss(as_of: string): Promise<Answer<null, BacklogError>>;
  setInsights(hidden: boolean): Promise<Answer<null, BacklogError>>;
  causes(
    from: string,
    to: string,
  ): Promise<Answer<BacklogCauseAnswer, BacklogError>>;
  followUp(
    question: string,
  ): Promise<Answer<BacklogFollowUpAnswer, BacklogError>>;
}

export interface BacklogApi extends BacklogChangeApi {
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
  const ask = apiCaller(baseUrl, parseError, {
    timeoutMs: CAUSES_TIMEOUT_MS,
    ...options,
  });
  const path = `/api/sites/${encodeURIComponent(siteId)}/backlog`;
  return {
    read: () =>
      call(path, { method: "GET", secret: true, token }, parseBacklog),
    change: (range = null) =>
      call(
        range
          ? `${path}/change?from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}`
          : `${path}/change`,
        { method: "GET", secret: true, token },
        parseBacklogChange,
      ),
    dismiss: (as_of) =>
      call(
        `${path}/dismissal`,
        { method: "PUT", secret: true, token, body: { as_of } },
        () => null,
      ),
    setInsights: (hidden) =>
      call(
        `${path}/insights`,
        { method: "PUT", secret: true, token, body: { hidden } },
        () => null,
      ),
    causes: (from, to) =>
      ask(
        `${path}/causes`,
        { method: "POST", secret: true, token, body: { from, to } },
        parseBacklogCauseAnswer,
      ),
    followUp: (question) =>
      call(
        `${path}/follow-up`,
        { method: "POST", secret: true, token, body: { question } },
        parseBacklogFollowUpAnswer,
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
