import {
  type PmDraftCreated,
  type PmDraftError,
  type PmDraftList,
  type PmDraftView,
  parsePmDraftCreated,
  parsePmDraftError,
  parsePmDraftList,
  parsePmDraftReply,
} from "@hum/session";
import { type Answer, type ApiOptions, apiCaller } from "../../auth/api.ts";
import { type PmDetail, parsePmDetail } from "../api.ts";

/**
 * AI PM drafts over REST (#525). Online only: a draft and each decision on it
 * live on the server, so nothing here is queued.
 */

export type SignedOut = "signed_out" | "session_ended";
export type PmDraftsError = PmDraftError | { error: SignedOut };
type DraftAnswer<T> = Answer<T, PmDraftsError>;

export interface PmDraftDecisionBody {
  revision: number;
  field: string;
  decision: string;
  value?: unknown;
}

export interface PmDraftsApi {
  /** Whether Hum may draft here now, and the drafts already made. */
  list(): Promise<DraftAnswer<PmDraftList>>;
  /** Aborting `signal` is `Stop`: the server counts the call as stopped. */
  create(
    body: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<DraftAnswer<PmDraftCreated>>;
  detail(id: string): Promise<DraftAnswer<PmDraftView>>;
  decide(
    id: string,
    body: PmDraftDecisionBody,
  ): Promise<DraftAnswer<PmDraftView>>;
  approve(
    id: string,
    body: Record<string, unknown>,
  ): Promise<DraftAnswer<PmDetail>>;
  reject(
    id: string,
    body: { revision: number; reason: string },
  ): Promise<DraftAnswer<PmDraftView>>;
}

// The server gives the AI provider 60 seconds; the phone waits a little longer.
const CREATE_TIMEOUT_MS = 90_000;

export function parsePmDraftsError(body: unknown): PmDraftsError | null {
  const draft = parsePmDraftError(body);
  if (draft) return draft;
  const error =
    typeof body === "object" && body !== null && "error" in body
      ? body.error
      : undefined;
  return error === "signed_out" || error === "session_ended" ? { error } : null;
}

export function pmDraftsApi(
  baseUrl: string,
  token: string,
  siteId: string,
  options: ApiOptions = {},
): PmDraftsApi {
  const call = apiCaller(baseUrl, parsePmDraftsError, options);
  const slow = apiCaller(baseUrl, parsePmDraftsError, {
    ...options,
    timeoutMs: options.timeoutMs ?? CREATE_TIMEOUT_MS,
  });
  const drafts = `/api/sites/${encodeURIComponent(siteId)}/pm-drafts`;
  const one = (id: string, rest = "") =>
    `${drafts}/${encodeURIComponent(id)}${rest}`;
  return {
    list: () =>
      call(drafts, { method: "GET", secret: true, token }, parsePmDraftList),
    create: (body, signal) =>
      slow(
        drafts,
        { method: "POST", secret: true, token, body, signal },
        parsePmDraftCreated,
      ),
    detail: (id) =>
      call(one(id), { method: "GET", secret: true, token }, parsePmDraftReply),
    decide: (id, body) =>
      call(
        one(id, "/fields"),
        { method: "POST", secret: true, token, body },
        parsePmDraftReply,
      ),
    approve: (id, body) =>
      call(
        one(id, "/approve"),
        { method: "POST", secret: true, token, body },
        parsePmDetail,
      ),
    reject: (id, body) =>
      call(
        one(id, "/reject"),
        { method: "POST", secret: true, token, body },
        parsePmDraftReply,
      ),
  };
}
