import {
  type PmCoverageAnswer,
  type PmExceptionFailure,
  type PmExceptionRequest,
  pmExceptionRereads,
} from "@hum/session";
import type { Answer } from "../auth/api.ts";
import { readStatus } from "../pms/contents.ts";
import type { CoverageApi, CoverageError } from "./coverage-api.ts";
import type { LoadStatus } from "./model.ts";

export type ExceptionResult =
  | { ok: true }
  | {
      ok: false;
      error: PmExceptionFailure;
      /** Coverage read after the refusal; null when it wasn't or couldn't be. */
      now: PmCoverageAnswer | null;
    };

/**
 * Coverage is only ever about now, so the phone never saves it. Without a
 * connection, or after a read that failed, there is no view at all, never an
 * earlier one.
 */
export interface CoverageStore {
  view(): PmCoverageAnswer | null;
  status(): LoadStatus;
  /** Reads it again, over the view on show. */
  load(): Promise<LoadStatus>;
  /** The connection went, or the page is new: what was read is not now. */
  forget(): void;
  write(request: PmExceptionRequest): Promise<ExceptionResult>;
  subscribe(listener: () => void): () => void;
  version(): number;
  close(): void;
}

export function coverageStore({
  api,
  onLost,
}: {
  api: CoverageApi;
  onLost: (error: "signed_out" | "session_ended") => void;
}): CoverageStore {
  const listeners = new Set<() => void>();
  let view: PmCoverageAnswer | null = null;
  let status: LoadStatus = "idle";
  let version = 0;
  /** An answer counts only while nothing newer was asked or forgotten. */
  let asked = 0;
  let closed = false;
  const set = (next: PmCoverageAnswer | null, as: LoadStatus) => {
    view = next;
    status = as;
    version += 1;
    for (const listener of listeners) listener();
  };
  const signedOut = (answer: Answer<unknown, CoverageError>) => {
    if (readStatus(answer) !== "signed_out") return false;
    onLost(
      answer.kind === "refused" && answer.error.error === "session_ended"
        ? "session_ended"
        : "signed_out",
    );
    return true;
  };
  const read = async (): Promise<PmCoverageAnswer | null> => {
    const turn = ++asked;
    if (view === null) set(null, "loading");
    const answer = await api.read();
    if (closed || turn !== asked) return null;
    if (answer.kind === "ok") {
      set(answer.value, "ok");
      return answer.value;
    }
    signedOut(answer);
    set(null, "failed");
    return null;
  };
  return {
    view: () => view,
    status: () => status,
    load: async () => {
      await read();
      return status;
    },
    forget: () => {
      asked += 1;
      set(null, "idle");
    },
    write: async (request) => {
      const turn = ++asked;
      const answer = await api.write(request);
      if (closed)
        return { ok: false, error: { error: "no_connection" }, now: null };
      if (answer.kind === "ok") {
        // A view forgotten meanwhile stays gone: it is read on the way back.
        if (turn === asked) set(answer.value, "ok");
        return { ok: true };
      }
      const error: PmExceptionFailure =
        answer.kind === "refused" ? answer.error : { error: "no_connection" };
      if (signedOut(answer) || !pmExceptionRereads(error))
        return { ok: false, error, now: null };
      return { ok: false, error, now: await read() };
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    version: () => version,
    close: () => {
      closed = true;
      listeners.clear();
    },
  };
}
