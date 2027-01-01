import {
  type PmCoverageAnswer,
  type PmExceptionFailure,
  type PmExceptionRequest,
  pmCoverageHolds,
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
  /** Replaced when what was read stops being now: nothing from before counts. */
  let life = {};
  /** Loads and saves in the order they were sent. */
  let sent = 0;
  let newest = 0;
  /** What sent the view on show. */
  let shown = 0;
  /** The last save's own view, to check a load that was out at the time. */
  let landed: PmCoverageAnswer | null = null;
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
    if (closed) return null;
    const at = life;
    sent += 1;
    const turn = sent;
    newest = turn;
    if (view === null) set(null, "loading");
    for (;;) {
      const before = landed;
      const answer = await api.read();
      if (closed || at !== life || turn !== newest) return null;
      if (answer.kind !== "ok") {
        signedOut(answer);
        // `gone`: this person may not read it any more.
        set(null, readStatus(answer) === "gone" ? "gone" : "failed");
        return null;
      }
      // A save landed while this was out, and it may have been read before it.
      if (landed && landed !== before && !pmCoverageHolds(answer.value, landed))
        continue;
      shown = turn;
      set(answer.value, "ok");
      return answer.value;
    }
  };
  return {
    view: () => view,
    status: () => status,
    load: async () => {
      await read();
      return status;
    },
    forget: () => {
      life = {};
      set(null, "idle");
    },
    write: async (request) => {
      const at = life;
      sent += 1;
      const turn = sent;
      const answer = await api.write(request);
      if (answer.kind === "ok") {
        if (closed) return { ok: true };
        landed = answer.value;
        if (at === life && shown < turn) {
          shown = turn;
          set(answer.value, "ok");
        } else if (view && !pmCoverageHolds(view, answer.value)) {
          // The newer load on show is from before this save, so it is repeated.
          set(null, "loading");
          void read();
        }
        return { ok: true };
      }
      const error: PmExceptionFailure =
        answer.kind === "refused" ? answer.error : { error: "no_connection" };
      const refused = { ok: false as const, error, now: null };
      if (closed || signedOut(answer) || !pmExceptionRereads(error))
        return refused;
      // The view it was about is gone, and the way back reads its own.
      if (at !== life) return refused;
      if (error.error === "role_refused") set(null, "loading");
      return { ...refused, now: await read() };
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
