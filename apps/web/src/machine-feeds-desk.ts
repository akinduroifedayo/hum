import type { MachineFeedView } from "@hum/session";
import type { Result } from "./api-call.ts";
import type { MachineFailure, MachineFeedsApi } from "./machine-feeds-api.ts";
import {
  nothingToTurn,
  seenFeed,
  type TurnLook,
} from "./machine-feeds-model.ts";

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
   * answer's `read` is what the dialog shows next, and `look` says how it came
   * by it. It is done only when nothing failed and the look is still `opened`:
   * a feed that has nothing left to turn is `changed`, and nothing is sent.
   */
  turn(
    to: "on" | "off",
    read: MachineFeedView,
  ): Promise<{
    failure: MachineFailure | null;
    read: MachineFeedView;
    look: TurnLook;
  }>;
  remove(feed: MachineFeedView): Promise<MachineFailure | null>;
  /** An answer elsewhere on the page: a role or a session that ended closes it. */
  heard(failure: MachineFailure): void;
}

const empty: MachineFeedsState = { load: "loading", feeds: [], busy: false };

/** What Settings › Machine feeds holds for one site, without the drawing. */
export function createMachineFeedsDesk({
  api,
  onRefused,
  onGone,
}: {
  api: MachineFeedsApi;
  /** The session or the role has ended. */
  onRefused: () => void;
  /** Feeds that were shown and that someone else has removed. */
  onGone: (feeds: readonly MachineFeedView[]) => void;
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

  /** True once the feeds shown are the ones Hum has now. */
  async function read(from: Pick<MachineFeedsApi, "list">): Promise<boolean> {
    const mine = visit;
    const seen = changes;
    if (state.load === "failed") set({ load: "loading" });
    const answer = await from.list();
    if (mine !== visit) return false;
    if (seen !== changes) return read(from);
    if (answer.ok) {
      const gone = state.feeds.filter(
        ({ id }) => !answer.value.some((feed) => feed.id === id),
      );
      set({ load: "ready", feeds: answer.value });
      if (gone.length > 0) onGone(gone);
      return true;
    }
    heard(answer.error);
    if (state.load === "loading") set({ load: "failed" });
    return false;
  }
  const load: MachineFeedsDesk["load"] = async (from = api) => {
    await read(from);
  };

  async function run<T>(
    send: () => Promise<Result<T, MachineFailure>>,
    saved: (value: T) => readonly MachineFeedView[],
  ): Promise<{ failure: MachineFailure | null; fresh: boolean }> {
    const mine = visit;
    set({ busy: true });
    const answer = await send();
    if (mine !== visit) return { failure: null, fresh: false };
    changes += 1;
    if (answer.ok) {
      set({ busy: false, feeds: saved(answer.value) });
      return { failure: null, fresh: true };
    }
    heard(answer.error);
    // Busy until the feeds are in, so nobody answers the look Hum just refused.
    const fresh =
      ["changed", "not_found", "no_connection", "server_error"].includes(
        answer.error.error,
      ) &&
      state.load === "ready" &&
      (await read(api));
    if (mine === visit) set({ busy: false });
    return { failure: answer.error, fresh };
  }

  const send = (
    send: (
      api: MachineFeedsApi,
    ) => Promise<Result<MachineFeedView, MachineFailure>>,
  ) =>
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
    change: async (sent) => (await send(sent)).failure,
    async turn(to, seen) {
      const mine = visit;
      // Hum answers a turn that is done already as if this one did it, so look
      // first. A look that fails decides nothing: the send does.
      set({ busy: true });
      const first = await api.list();
      if (mine !== visit) return { failure: null, read: seen, look: "opened" };
      const now = first.ok && first.value.find((feed) => feed.id === seen.id);
      if (now && nothingToTurn(to, now)) {
        changes += 1;
        set({
          busy: false,
          feeds: state.feeds.map((old) => (old.id === now.id ? now : old)),
        });
        return { failure: null, read: now, look: "changed" };
      }
      const { failure, fresh } = await send((api) =>
        to === "on"
          ? api.turnOn(seen.id, seenFeed(seen))
          : api.turnOff(seen.id, seen.version),
      );
      if (failure?.error !== "changed")
        return { failure, read: seen, look: "opened" };
      const latest = fresh && state.feeds.find(({ id }) => id === seen.id);
      return latest
        ? { failure, read: latest, look: "changed" }
        : { failure, read: seen, look: "unread" };
    },
    remove: async (feed) =>
      (
        await run(
          () => api.remove(feed.id, feed.version),
          () => state.feeds.filter(({ id }) => id !== feed.id),
        )
      ).failure,
  };
}
