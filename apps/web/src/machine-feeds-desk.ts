import type { MachineFeedView } from "@hum/session";
import type { Result } from "./api-call.ts";
import type { MachineFailure, MachineFeedsApi } from "./machine-feeds-api.ts";
import { seenFeed } from "./machine-feeds-model.ts";

export interface MachineFeedsState {
  load: "loading" | "ready" | "failed" | "refused";
  feeds: readonly MachineFeedView[];
  /** A change is on its way. */
  busy: boolean;
}

export interface MachineFeedsDesk {
  get(): MachineFeedsState;
  subscribe(listener: () => void): () => void;
  start(): void;
  /** Leaving, signing out, or another site: everything is dropped, and so is every answer still on its way. */
  stop(): void;
  /** `from` is how to ask: a page reading by itself asks quietly. */
  load(from?: Pick<MachineFeedsApi, "list">): Promise<void>;
  /**
   * Sends one change and shows the feed Hum answers with. Null means saved.
   * One made on an older look also reads the feeds again.
   */
  change(
    send: (
      api: MachineFeedsApi,
    ) => Promise<Result<MachineFeedView, MachineFailure>>,
  ): Promise<MachineFailure | null>;
  /**
   * Turns on or off the feed as the Admin `read` it in the open dialog. The
   * answer's `read` is what the dialog shows next: the same look, until Hum
   * refuses it as old and the dialog says so.
   */
  turn(
    to: "on" | "off",
    read: MachineFeedView,
  ): Promise<{ failure: MachineFailure | null; read: MachineFeedView }>;
  remove(feed: MachineFeedView): Promise<MachineFailure | null>;
  /** An answer elsewhere on the page: a role or a session that ended closes it. */
  heard(failure: MachineFailure): void;
}

const empty: MachineFeedsState = { load: "loading", feeds: [], busy: false };

/** What Settings › Machine feeds holds for one site, without the drawing. */
export function createMachineFeedsDesk({
  api,
  onRefused,
}: {
  api: MachineFeedsApi;
  /** The session or the role has ended. */
  onRefused: () => void;
}): MachineFeedsDesk {
  let state = empty;
  let visit = 0;
  // Counts changes, so a list read before one never replaces what it saved.
  let changes = 0;
  const listeners = new Set<() => void>();
  const set = (patch: Partial<MachineFeedsState>) => {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  };
  const heard = (failure: MachineFailure) => {
    if (
      failure.error === "role_refused" ||
      (failure.error === "server_error" && failure.status === 401)
    ) {
      set({ load: "refused", feeds: [] });
      onRefused();
    }
  };

  async function load(
    from: Pick<MachineFeedsApi, "list"> = api,
  ): Promise<void> {
    const mine = visit;
    const seen = changes;
    if (state.load === "failed") set({ load: "loading" });
    const answer = await from.list();
    if (mine !== visit) return;
    if (seen !== changes) return load(from);
    if (answer.ok) return set({ load: "ready", feeds: answer.value });
    heard(answer.error);
    if (state.load === "loading") set({ load: "failed" });
  }

  async function run<T>(
    send: () => Promise<Result<T, MachineFailure>>,
    saved: (value: T) => readonly MachineFeedView[],
  ): Promise<MachineFailure | null> {
    const mine = visit;
    set({ busy: true });
    const answer = await send();
    if (mine !== visit) return null;
    changes += 1;
    if (answer.ok) {
      set({ busy: false, feeds: saved(answer.value) });
      return null;
    }
    set({ busy: false });
    heard(answer.error);
    if (
      ["changed", "not_found", "no_connection", "server_error"].includes(
        answer.error.error,
      ) &&
      state.load === "ready"
    )
      await load();
    return answer.error;
  }

  const change: MachineFeedsDesk["change"] = (send) =>
    run(
      () => send(api),
      (feed) =>
        state.feeds.some(({ id }) => id === feed.id)
          ? state.feeds.map((old) => (old.id === feed.id ? feed : old))
          : [...state.feeds, feed],
    );

  return {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start() {
      void load();
    },
    stop() {
      visit += 1;
      set(empty);
    },
    load,
    heard,
    change,
    async turn(to, read) {
      const failure = await change((api) =>
        to === "on"
          ? api.turnOn(read.id, seenFeed(read))
          : api.turnOff(read.id, read.version),
      );
      const latest = state.feeds.find(({ id }) => id === read.id);
      return {
        failure,
        read: failure?.error === "changed" && latest ? latest : read,
      };
    },
    remove: (feed) =>
      run(
        () => api.remove(feed.id, feed.version),
        () => state.feeds.filter(({ id }) => id !== feed.id),
      ),
  };
}
