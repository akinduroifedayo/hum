import { SessionViewError, UNDO_HOLD_MS } from "@hum/session";
import * as api from "./api-call.ts";
import {
  type ConflictsView,
  type InboxChange,
  type InboxReceipt,
  isObject,
  parseConflictsView,
} from "./conflicts-view.ts";

export type {
  ConflictsView,
  InboxChange,
  InboxReceipt,
  InboxRefusal,
  OpenConflict,
  ReviewEntry,
  SettledFirst,
} from "./conflicts-view.ts";
export { parseConflictsView } from "./conflicts-view.ts";

type ConflictsError = {
  error: "not_found" | "signed_out" | "session_ended" | "undo_unavailable";
};

export type ConflictsResult<T> = api.Result<T, ConflictsError>;

export interface ConflictsApi {
  list(siteId: string): Promise<ConflictsResult<ConflictsView>>;
  /** `list` as a timer asks for it, which isn't the person's activity. */
  poll(siteId: string): Promise<ConflictsResult<ConflictsView>>;
  /**
   * Sends one choice, undo or OK through `POST /api/sync/push`, the phone's
   * path, so Hum applies it the same way (#76).
   */
  send(change: InboxChange): Promise<ConflictsResult<InboxReceipt>>;
  /** Pauses (`hold`) or resumes the Undo time of this browser's choice; Hum answers the time left. */
  holdUndo(
    conflictId: string,
    changeId: string,
    hold: boolean,
  ): Promise<ConflictsResult<{ left_ms: number; held: boolean }>>;
}

function parseReceipt(body: unknown): InboxReceipt {
  const receipt =
    isObject(body) && Array.isArray(body.receipts) ? body.receipts[0] : null;
  if (!isObject(receipt) || typeof receipt.change_id !== "string")
    throw new SessionViewError("push answer has no receipt");
  switch (receipt.outcome) {
    case "refused":
      return {
        change_id: receipt.change_id,
        outcome: "refused",
        reason: String(receipt.reason ?? ""),
        ...(typeof receipt.detail === "string"
          ? { detail: receipt.detail }
          : {}),
      };
    case "applied":
    case "merged":
    case "conflict":
      return {
        change_id: receipt.change_id,
        outcome: receipt.outcome,
      };
    default:
      throw new SessionViewError("push answer has an unknown outcome");
  }
}

function parseError(body: unknown): ConflictsError | null {
  if (!isObject(body)) return null;
  return body.error === "not_found" ||
    body.error === "signed_out" ||
    body.error === "session_ended" ||
    body.error === "undo_unavailable"
    ? { error: body.error }
    : null;
}

export function createConflictsApi(
  fetchImpl: api.Fetch = api.humFetch,
  newId: () => string = () => crypto.randomUUID(),
): ConflictsApi {
  const call = api.createCaller(fetchImpl, parseError);
  const callAgain = api.createCaller(api.automaticReads(fetchImpl), parseError);
  const listWith = (ask: typeof call) => (siteId: string) =>
    ask(
      `/api/sites/${encodeURIComponent(siteId)}/conflicts`,
      { method: "GET" },
      parseConflictsView,
    );
  return {
    list: listWith(call),
    poll: listWith(callAgain),
    send: (change) =>
      call(
        "/api/sync/push",
        {
          method: "POST",
          body: {
            changes: [
              {
                ...change,
                change_id: newId(),
                made_at: new Date().toISOString(),
              },
            ],
          },
        },
        parseReceipt,
      ),
    holdUndo: (conflictId, changeId, hold) =>
      call(
        `/api/conflicts/${encodeURIComponent(conflictId)}/undo-hold`,
        {
          method: "POST",
          body: { change_id: changeId, hold },
          signal: AbortSignal.timeout(UNDO_HOLD_MS / 3),
        },
        (body) => {
          if (
            !isObject(body) ||
            typeof body.left_ms !== "number" ||
            typeof body.held !== "boolean"
          )
            throw new SessionViewError("undo hold answer is malformed");
          return { left_ms: body.left_ms, held: body.held };
        },
      ),
  };
}
