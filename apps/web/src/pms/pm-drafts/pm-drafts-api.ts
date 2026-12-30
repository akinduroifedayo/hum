import {
  aiAcceptancePath,
  type PmDraftError,
  parseAiAcceptance,
  parsePmDraftCreated,
  parsePmDraftError,
  parsePmDraftList,
  parsePmDraftReply,
} from "@hum/session";
import {
  createCaller,
  type Fetch,
  humFetch,
  type Result,
} from "../../api-call.ts";
import { readPmDetail } from "../../pms-api.ts";

export type PmDraftResult<T> = Result<T, PmDraftError>;

/** The routes behind `Draft with Hum` and its review (#525). */
export function createPmDraftsApi(fetchImpl: Fetch = humFetch) {
  const call = createCaller(fetchImpl, parsePmDraftError);
  const site = (id: string) => `/api/sites/${encodeURIComponent(id)}`;
  const draft = (siteId: string, id: string) =>
    `${site(siteId)}/pm-drafts/${encodeURIComponent(id)}`;
  return {
    /** Whether drafting is open to this person here, and the drafts waiting. */
    list: (siteId: string) =>
      call(`${site(siteId)}/pm-drafts`, { method: "GET" }, parsePmDraftList),
    /** Asks Hum for a draft; aborting the signal stops it and keeps nothing. */
    create: (
      siteId: string,
      body: Record<string, unknown>,
      signal?: AbortSignal,
    ) =>
      call(
        `${site(siteId)}/pm-drafts`,
        { method: "POST", body, ...(signal && { signal }) },
        parsePmDraftCreated,
      ),
    get: (siteId: string, id: string) =>
      call(draft(siteId, id), { method: "GET" }, parsePmDraftReply),
    /** Confirm, edit, clear or undo one field. */
    decide: (siteId: string, id: string, body: Record<string, unknown>) =>
      call(
        `${draft(siteId, id)}/fields`,
        { method: "POST", body },
        parsePmDraftReply,
      ),
    approve: (siteId: string, id: string, body: Record<string, unknown>) =>
      call(
        `${draft(siteId, id)}/approve`,
        { method: "POST", body },
        readPmDetail,
      ),
    reject: (siteId: string, id: string, revision: number, reason: string) =>
      call(
        `${draft(siteId, id)}/reject`,
        { method: "POST", body: { revision, reason } },
        parsePmDraftReply,
      ),
    /** Takes a linked procedure off a saved PM. */
    unlink: (siteId: string, pmId: string, documentId: string) =>
      call(
        `${site(siteId)}/pms/${encodeURIComponent(pmId)}/procedures/${encodeURIComponent(documentId)}`,
        { method: "DELETE" },
        readPmDetail,
      ),
    /** Each AI feature, on or off, and how often its drafts were kept. */
    acceptance: (siteId: string) =>
      call(
        `${site(siteId)}${aiAcceptancePath}`,
        { method: "GET" },
        parseAiAcceptance,
      ),
  };
}

export type PmDraftsApi = ReturnType<typeof createPmDraftsApi>;

export const pmDraftsApi = createPmDraftsApi();
