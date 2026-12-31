import type { MachineFeedView } from "@hum/session";
import type { Result } from "./api-call.ts";
import type { MachineFailure, MachineFeedsApi } from "./machine-feeds-api.ts";
import {
  type ChangeFailure,
  maybeSaved,
  nothingToTurn,
  type Since,
  sameFeed,
  seenFeed,
  type TurnLook,
} from "./machine-feeds-model.ts";
import type { VisitNotices } from "./shell/toast-line.ts";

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
   * When no answer came, the read after it says which of these it is.
   */
  turn(
    to: "on" | "off",
    read: MachineFeedView,
  ): Promise<{
    failure: ChangeFailure | null;
    read: MachineFeedView;
    look: TurnLook;
  }>;
  remove(feed: MachineFeedView): Promise<ChangeFailure | null>;
  /** An answer elsewhere on the page: a role or a session that ended closes it. */
  heard(failure: MachineFailure): void;
}

/**
 * Sends a form's change to a record it opened on. When Hum refuses it because
 * the record has changed or gone, `now` is the record as the read after it found it.
 */
export async function changeOpened<T>(
  desk: Pick<MachineFeedsDesk, "get" | "change">,
  send: Parameters<MachineFeedsDesk["change"]>[0],
  find: (feeds: readonly MachineFeedView[]) => T | undefined,
): Promise<{ failure: MachineFailure | null; now: Since<T> | null }> {
  const before = desk.get().feeds;
  const failure = await desk.change(send);
  if (failure?.error !== "changed" && failure?.error !== "not_found")
    return { failure, now: null };
  const { feeds } = desk.get();
  if (feeds !== before) return { failure, now: find(feeds) ?? "gone" };
  return { failure, now: failure.error === "changed" ? "unread" : "gone" };
}

const empty: MachineFeedsState = { load: "loading", feeds: [], busy: false };

/** What Settings › Machine feeds holds for one site, without the drawing. */
export function createMachineFeedsDesk({
  api,
  notices,
  onRefused,
  onGone,
  onTurned,
}: {
  api: MachineFeedsApi;
  /** The page's messages as they are now. A read or a change takes them as it starts. */
  notices: () => VisitNotices;
  /** The session or the role has ended. */
  onRefused: () => void;
  /** Feeds that were shown and are no longer there. Hum doesn't say who removed them. */
  onGone: (feeds: readonly MachineFeedView[], notices: VisitNotices) => void;
  /**
   * A turn on or off was saved. Called before the feeds show it, so what is said
   * takes the place of an older state, which the feeds would drop.
   */
  onTurned: (feed: MachineFeedView, notices: VisitNotices) => void;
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
  async function read(
    from: Pick<MachineFeedsApi, "list">,
    said = notices(),
  ): Promise<boolean> {
    const mine = visit;
    const seen = changes;
    if (state.load === "failed") set({ load: "loading" });
    const answer = await from.list();
    if (mine !== visit) return false;
    if (seen !== changes) return read(from, said);
    if (answer.ok) {
      const gone = state.feeds.filter(
        ({ id }) => !answer.value.some((feed) => feed.id === id),
      );
      set({ load: "ready", feeds: answer.value });
      if (gone.length > 0) onGone(gone, said);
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
    said = notices(),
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
      (await read(api, said));
    if (mine === visit) set({ busy: false });
    return { failure: answer.error, fresh };
  }

  const send = (
    send: (
      api: MachineFeedsApi,
    ) => Promise<Result<MachineFeedView, MachineFailure>>,
    said?: VisitNotices,
  ) =>
    run(
      () => send(api),
      (feed) =>
        state.feeds.some(({ id }) => id === feed.id)
          ? state.feeds.map((old) => (old.id === feed.id ? feed : old))
          : [...state.feeds, feed],
      said,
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
      const said = notices();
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
      const { failure, fresh } = await send(async (api) => {
        const answer = await (to === "on"
          ? api.turnOn(seen.id, seenFeed(seen))
          : api.turnOff(seen.id, seenFeed(seen)));
        if (answer.ok && mine === visit) onTurned(answer.value, said);
        return answer;
      }, said);
      const latest = fresh && state.feeds.find(({ id }) => id === seen.id);
      if (failure && latest && maybeSaved(failure)) {
        if (nothingToTurn(to, latest))
          return { failure: null, read: latest, look: "changed" };
        if (sameFeed(seen, latest))
          return { failure: { error: "not_yet" }, read: seen, look: "opened" };
      }
      if (failure?.error !== "changed")
        return { failure, read: seen, look: "opened" };
      return latest
        ? { failure, read: latest, look: "changed" }
        : { failure, read: seen, look: "unread" };
    },
    async remove(feed) {
      const { failure, fresh } = await run(
        () => api.remove(feed.id, feed.version),
        () => state.feeds.filter(({ id }) => id !== feed.id),
      );
      return failure &&
        maybeSaved(failure) &&
        fresh &&
        state.feeds.some(({ id }) => id === feed.id)
        ? { error: "not_yet" }
        : failure;
    },
  };
}
