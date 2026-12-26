import type { Failure } from "./api-call.ts";
import type {
  AskedBy,
  FullExportError,
  Restored,
  RestoredApi,
} from "./full-export-api.ts";
import { browserTimers, strongest } from "./full-export-watch.ts";
import { toFinish } from "./restored-model.ts";

/** Between reads while the list is on screen. */
export const LIST_POLL_MS = 10_000;

export interface RestoredState {
  /** The list as Hum last had it; null when there is none, or nothing is left. */
  list: Restored | null;
  /** Whether Hum has said if there is one. */
  known: boolean;
  /** Whether the last read failed. */
  failed: boolean;
  closing: boolean;
  closeFailed: boolean;
}

const EMPTY: RestoredState = {
  list: null,
  known: false,
  failed: false,
  closing: false,
  closeFailed: false,
};

export interface Seen {
  /** Whether this person may see it. */
  enabled: boolean;
  online: boolean;
  /** Whether the tab is in view. */
  visible: boolean;
  /** The settings page that shows, its menu's count with it; null elsewhere. */
  page: string | null;
}

/**
 * Keeps the list after a restore true: read when settings open, and again
 * whenever a line may have been settled. Once Hum says there is no list, only
 * opening the page asks again.
 */
export function createRestoredWatch({
  api,
  tell,
  timers = browserTimers,
}: {
  api: RestoredApi;
  tell: { signedOut: () => void; refused: () => void };
  timers?: typeof browserTimers;
}) {
  let state = EMPTY;
  const listeners = new Set<() => void>();
  let seen: Seen = {
    enabled: false,
    online: false,
    visible: true,
    page: null,
  };

  let timer: unknown = null;
  let reading = false;
  /** Raised to drop the answer to the read or the close under way. */
  let readNo = 0;
  let closeNo = 0;
  let due: AskedBy | null = null;

  const active = () =>
    seen.enabled && seen.online && seen.visible && seen.page !== null;
  const open = () => seen.page === "full-export";

  function update(change: Partial<RestoredState>) {
    state = change === EMPTY ? EMPTY : { ...state, ...change };
    for (const listener of listeners) listener();
  }

  function next() {
    timers.clear(timer);
    if (!active() || reading || state.closing) return;
    if (due) void read(due);
    else if (open() && (state.list || !state.known))
      timer = timers.set(() => {
        due = "timer";
        next();
      }, LIST_POLL_MS);
  }

  function ask(by: AskedBy) {
    due = strongest(due, by);
    next();
  }

  async function read(by: AskedBy) {
    due = null;
    reading = true;
    const mine = ++readNo;
    const result = await api.read(by);
    reading = false;
    if (mine === readNo) {
      if (result.ok) land(result.value);
      else if (!refused(result.error)) update({ failed: true });
    }
    next();
  }

  function land(answer: Restored | null) {
    const list = toFinish(answer) > 0 ? answer : null;
    update({
      list,
      known: true,
      failed: false,
      closeFailed: state.closeFailed && list?.id === state.list?.id,
    });
  }

  // A Hum without this address answers 404 in words of its own.
  const isMissing = (error: Failure<FullExportError>) =>
    error.error === "not_found" ||
    (error.error === "server_error" && error.status === 404);

  /** Clears the list when Hum says no; false when it didn't answer that. */
  function refused(error: Failure<FullExportError>): boolean {
    const status = isMissing(error)
      ? 404
      : error.error === "server_error"
        ? error.status
        : null;
    if (status !== 401 && status !== 403 && status !== 404) return false;
    const had = state.list !== null;
    due = null;
    land(null);
    if (status === 401) tell.signedOut();
    // A 404 to someone who had no list only says there is none.
    else if (had || status === 403) tell.refused();
    return true;
  }

  return {
    snapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    set(change: Partial<Seen>) {
      const was = { page: seen.page, active: active(), open: open() };
      seen = { ...seen, ...change };
      if (!seen.enabled) {
        readNo++;
        closeNo++;
        due = null;
        if (state !== EMPTY) update(EMPTY);
      } else if (open() && !was.open) return ask("person");
      else if (
        active() &&
        (!was.active || seen.page !== was.page) &&
        (state.list || !state.known)
      )
        return ask("timer");
      next();
    },

    /** Something was saved in Hum, which may have settled a line. */
    saved() {
      if (active() && state.list) ask("timer");
    },

    reload: () => ask("person"),

    async close(): Promise<void> {
      const { list } = state;
      if (!list || state.closing) return;
      readNo++;
      const mine = ++closeNo;
      update({ closing: true, closeFailed: false });
      const result = await api.close(list.id);
      if (mine !== closeNo) return;
      update({ closing: false });
      if (result.ok) {
        due = null;
        land(null);
      } else if (refused(result.error)) {
        // Gone, or a later restore's by now: one more read tells which.
        if (isMissing(result.error)) due = "timer";
      } else {
        update({ closeFailed: true });
        // It may be closed all the same, or be another restore's by now.
        due = strongest(due, "timer");
      }
      next();
    },
  };
}
