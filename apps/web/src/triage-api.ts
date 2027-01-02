import {
  isTriageRefusal,
  isWorkOrderRefusal,
  type Priority,
  parseRequestEmail,
  type RequestSuggestion,
  requestSuggestionOf,
  SessionViewError,
  type SiteRequest,
  siteRequestOf,
  type TitleBy,
  type TriageDecision,
  type TriageError,
  type TriageRefusal,
  titleByOf,
  type WorkOrderStatus,
  workOrderStatuses,
} from "@hum/session";
import * as api from "./api-call.ts";

/**
 * The web's triage calls (#168): the site's requests, and one decision.
 * The web never queues a decision: with no connection it answers
 * `no_connection` and nothing is saved.
 */

/** What a decision answers: the request now, and the work order it went to. */
export interface TriageResult {
  request: SiteRequest;
  work_order:
    | ({
        id: string;
        code: string | null;
        title: string;
        status: WorkOrderStatus;
        priority: Priority;
      } & TitleBy)
    | null;
}

/** A refusal; `request_decided` carries who decided first (`147-11`). */
export type TriageRefused =
  | Exclude<TriageError, { error: TriageRefusal }>
  | { error: Exclude<TriageRefusal, "request_decided"> }
  | { error: "request_decided"; current: TriageResult | null };

export type TriageFailure = api.Failure<TriageRefused>;
export type TriageResultOf<T> = api.Result<T, TriageRefused>;

export interface TriageApi {
  list(siteId: string): Promise<TriageResultOf<SiteRequest[]>>;
  suggest?(
    siteId: string,
    requestId: string,
  ): Promise<TriageResultOf<RequestSuggestion | null>>;
  decide(
    requestId: string,
    decision: TriageDecision,
  ): Promise<TriageResultOf<TriageResult>>;
  email?(
    siteId: string,
    requestId: string,
  ): Promise<TriageResultOf<string | null>>;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null;

const STATUSES: ReadonlySet<string> = new Set(workOrderStatuses);

export function triageResultOf(body: unknown): TriageResult | null {
  if (!isObject(body)) return null;
  const request = siteRequestOf(body.request);
  if (!request) return null;
  const order = body.work_order;
  if (order === null || order === undefined)
    return { request, work_order: null };
  if (
    !isObject(order) ||
    typeof order.id !== "string" ||
    typeof order.title !== "string" ||
    typeof order.status !== "string" ||
    !STATUSES.has(order.status) ||
    ![1, 2, 3, 4].includes(order.priority as number)
  )
    return null;
  return {
    request,
    work_order: {
      id: order.id,
      code: typeof order.code === "string" ? order.code : null,
      title: order.title,
      ...titleByOf(order),
      status: order.status as WorkOrderStatus,
      priority: order.priority as Priority,
    },
  };
}

const SIMPLE = new Set([
  "not_found",
  "role_refused",
  "bad_request",
  "id_taken",
]);
const FIELDS = new Set(["title", "reason", "urgency", "work_order_id"]);
const PROBLEMS = new Set(["blank", "too_long", "required"]);

export function parseTriageError(body: unknown): TriageRefused | null {
  if (!isObject(body) || typeof body.error !== "string") return null;
  const { error } = body;
  if (error === "request_decided")
    return { error, current: triageResultOf(body.current) };
  if (SIMPLE.has(error) || isTriageRefusal(error) || isWorkOrderRefusal(error))
    return { error } as TriageRefused;
  if (
    error === "invalid" &&
    typeof body.field === "string" &&
    FIELDS.has(body.field) &&
    typeof body.problem === "string" &&
    PROBLEMS.has(body.problem)
  )
    return { error, field: body.field, problem: body.problem } as TriageRefused;
  return null;
}

function requestsOf(body: unknown): SiteRequest[] {
  if (!isObject(body) || !Array.isArray(body.requests))
    throw new SessionViewError("answer is not a request list");
  return body.requests.flatMap((row) => {
    const request = siteRequestOf(row);
    return request ? [request] : [];
  });
}

export function createTriageApi(
  fetchImpl: api.Fetch = api.humFetch,
): TriageApi {
  const call = api.createCaller(fetchImpl, parseTriageError);
  return {
    list: (siteId) =>
      call(
        `/api/sites/${encodeURIComponent(siteId)}/requests`,
        { method: "GET" },
        requestsOf,
      ),
    suggest: (siteId, requestId) =>
      call(
        `/api/sites/${encodeURIComponent(siteId)}/requests/${encodeURIComponent(requestId)}/suggestion`,
        { method: "POST" },
        (body) =>
          isObject(body) ? requestSuggestionOf(body.suggestion) : null,
      ),
    decide: (requestId, body) =>
      call(
        `/api/requests/${encodeURIComponent(requestId)}/decision`,
        { method: "POST", body },
        (answer) => {
          const result = triageResultOf(answer);
          if (!result) throw new SessionViewError("answer is not a decision");
          return result;
        },
      ),
    email: (siteId, requestId) =>
      call(
        `/api/sites/${encodeURIComponent(siteId)}/requests/${encodeURIComponent(requestId)}/email`,
        { method: "GET" },
        parseRequestEmail,
      ),
  };
}
