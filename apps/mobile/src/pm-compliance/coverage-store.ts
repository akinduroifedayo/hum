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
  /** `lost`: access ended while it was out, and its form with it. */
  | { ok: true; lost?: true }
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
  /**
   * `onRefused` hears of a refused role before the read that follows it. Sends
   * nothing once `right`, which the form was opened with, has ended.
   */
  write(
    request: PmExceptionRequest,
    onRefused?: () => void,
    right?: object,
  ): Promise<ExceptionResult>;
  /** Who reads coverage, and where: the same for each store of `coverageAt`. */
  reader: object;
  /**
   * The right an exception form is opened with. It outlives other roles that
   * keep it, and a right that returns is a new one.
   */
  right(): object;
  /** No answer to these roles yet, so nothing may be sent. */
  waiting(): boolean;
  subscribe(listener: () => void): () => void;
  version(): number;
  close(): void;
}

interface CoverageSource {
  api: CoverageApi;
  onLost: (error: "signed_out" | "session_ended") => void;
}

/** What one person's sign-in at one site keeps while their roles change. */
interface Line {
  reader: object;
  right: object;
  able: boolean;
  /** Loads and saves in the order they were sent, whatever the roles. */
  sent: number;
  /** What was sent when access was last denied, also by a late answer. */
  denied: number;
  /** The store for the roles held now. */
  now: { store: CoverageStore; saved(by: PmCoverageAnswer): void } | null;
}

/**
 * Coverage for one person's sign-in at one site. Each set of roles gets a store
 * of its own, so no view outlives them; what they share is no view.
 */
export function coverageAt(source: CoverageSource) {
  const line: Line = {
    reader: {},
    right: {},
    able: true,
    sent: 0,
    denied: 0,
    now: null,
  };
  return (mayExcept: boolean): CoverageStore => {
    if (line.able && !mayExcept) line.right = {};
    line.able = mayExcept;
    return storeIn(line, source);
  };
}

export const coverageStore = (source: CoverageSource): CoverageStore =>
  coverageAt(source)(true);

function storeIn(line: Line, { api, onLost }: CoverageSource): CoverageStore {
  const listeners = new Set<() => void>();
  let view: PmCoverageAnswer | null = null;
  let status: LoadStatus = "idle";
  let version = 0;
  /** Replaced by `end` alone: nothing asked for before then counts. */
  let life = {};
  /** Replaced with it when access is what was lost. */
  let access = {};
  let newest = 0;
  /** What sent the view on show. */
  let shown = 0;
  /** The last save's own view, to check a load that was out at the time. */
  let landed: PmCoverageAnswer | null = null;
  let waiting = true;
  let closed = false;
  /** The page may draw with the next roles before this store is closed. */
  const over = () => closed || line.now?.store !== store;
  /**
   * The view stops being valid, for any reason: every answer still out was
   * asked for before, so none of them may bring a view back.
   */
  const end = (as: LoadStatus, lostAccess = false) => {
    life = {};
    if (lostAccess) access = {};
    set(null, as);
  };
  const set = (next: PmCoverageAnswer | null, as: LoadStatus) => {
    view = next;
    status = as;
    if (closed) return;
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
    if (over()) return null;
    let at = life;
    line.sent += 1;
    const turn = line.sent;
    newest = turn;
    if (view === null) set(null, "loading");
    for (;;) {
      const before = landed;
      const answer = await api.read();
      if (answer.kind !== "ok" && readStatus(answer) !== "failed")
        line.denied = line.sent;
      if (over() || at !== life) return null;
      if (answer.kind !== "ok") {
        const said = readStatus(answer);
        // A newer read speaks for one that failed, but not for lost access.
        if (said === "failed" && turn !== newest) return null;
        signedOut(answer);
        waiting = false;
        if (said === "gone") line.right = {};
        // `gone`: this person may not read it any more.
        end(said === "gone" ? "gone" : "failed", said !== "failed");
        return null;
      }
      if (turn !== newest) return null;
      // First the right: it ends here whatever becomes of the rows.
      if (!answer.value.may_except) line.right = {};
      // Then the rows. A save landed while this was out, and it may have been
      // read before it.
      if (
        landed &&
        landed !== before &&
        !pmCoverageHolds(answer.value, landed)
      ) {
        // What is on show still offers what was just denied.
        if (!answer.value.may_except) {
          end("loading");
          at = life;
        }
        continue;
      }
      shown = turn;
      waiting = false;
      set(answer.value, "ok");
      return answer.value;
    }
  };
  /** A save landed: a view from before it is read again, never shown as now. */
  const saved = (by: PmCoverageAnswer) => {
    landed = by;
    if (!view || pmCoverageHolds(view, by)) return;
    end("loading");
    void read();
  };
  const store: CoverageStore = {
    reader: line.reader,
    right: () => line.right,
    waiting: () => waiting,
    view: () => view,
    status: () => status,
    load: async () => {
      await read();
      return status;
    },
    forget: () => end("idle"),
    write: async (request, onRefused, right = line.right) => {
      // The form is about to close with the right it was opened with.
      if (right !== line.right)
        return { ok: false, error: { error: "role_refused" }, now: null };
      const at = life;
      const may = access;
      line.sent += 1;
      const turn = line.sent;
      const answer = await api.write(request);
      if (answer.kind === "ok") {
        const done: ExceptionResult =
          right === line.right ? { ok: true } : { ok: true, lost: true };
        if (over()) {
          if (!line.now || line.now.store === store)
            return { ok: true, lost: true };
          // Other roles since then: it only tells whether their own answer may
          // be from before it, and not even that once anything was denied.
          if (line.denied < turn) line.now.saved(answer.value);
          return done;
        }
        // Access since then starts from its own read, and owes this nothing.
        if (may !== access) return { ok: true, lost: true };
        // Once the right has ended, a reply to what was sent before is none to
        // whether it is back.
        if (at === life && shown < turn && !done.lost) {
          if (!answer.value.may_except) line.right = {};
          landed = answer.value;
          shown = turn;
          set(answer.value, "ok");
        } else saved(answer.value);
        return done;
      }
      const error: PmExceptionFailure =
        answer.kind === "refused" ? answer.error : { error: "no_connection" };
      const refused = { ok: false as const, error, now: null };
      if (error.error === "role_refused") onRefused?.();
      if (readStatus(answer) === "signed_out") line.denied = line.sent;
      if (over()) return refused;
      const out = signedOut(answer);
      // The view it was about is gone, and the way back reads its own.
      if (at !== life) return refused;
      if (out) end("failed", true);
      if (out || !pmExceptionRereads(error)) return refused;
      if (error.error === "role_refused") end("loading");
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
      if (line.now?.store === store) line.now = null;
      listeners.clear();
      end("idle", true);
    },
  };
  line.now = { store, saved };
  return store;
}
