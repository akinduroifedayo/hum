import type { AgentProposalsApi } from "./api.ts";
import { emptyQueue, heldAfterLoad, type QueueState } from "./model.ts";

export interface ProposalQueue {
  state: () => QueueState;
  subscribe: (listener: () => void) => () => void;
  refresh: () => Promise<void>;
  /** This person decided it here: it leaves every count until `until`, when Hum's list has caught up. */
  decided: (id: string, until: number) => void;
  /** The decision was undone: it waits again. */
  undone: (id: string) => void;
  setActive: (active: boolean) => void;
}

/**
 * The open site's proposal queue (#572), held in memory while signed in: it
 * feeds the Inbox row, the neutral badge and the pushed list. A decision is
 * never queued here; only the list Hum sent is kept.
 */
export function proposalQueue(options: {
  api: AgentProposalsApi;
  siteId: string;
  now?: () => number;
}): ProposalQueue {
  const now = options.now ?? Date.now;
  const listeners = new Set<() => void>();
  let active = true;
  let state: QueueState = emptyQueue;
  let loading: Promise<void> | null = null;

  const set = (next: Partial<QueueState>) => {
    state = { ...state, ...next };
    for (const listener of listeners) listener();
  };

  async function load(): Promise<void> {
    if (!active) return;
    const began = now();
    set({ loading: true, loadingSince: began });
    const answer = await options.api.queue(options.siteId);
    if (!active) return;
    if (answer.kind === "ok") {
      set({
        rows: answer.value.proposals,
        hidden: false,
        loading: false,
        loadingSince: null,
        failed: false,
        loadedAt: now(),
        held: heldAfterLoad(state.held, began),
      });
      return;
    }
    // A person who could confirm none here gets no row, no list and no count.
    if (answer.kind === "refused" && answer.error.error === "role_refused") {
      set({
        rows: [],
        hidden: true,
        loading: false,
        loadingSince: null,
        failed: false,
      });
      return;
    }
    set({
      loading: false,
      loadingSince: null,
      failed: true,
      failures: state.failures + 1,
    });
  }

  return {
    state: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    refresh: () => {
      if (!loading)
        loading = load().finally(() => {
          loading = null;
        });
      return loading;
    },
    decided: (id, until) => set({ held: { ...state.held, [id]: until } }),
    undone: (id) =>
      set({
        held: Object.fromEntries(
          Object.entries(state.held).filter(([held]) => held !== id),
        ),
      }),
    setActive: (next) => {
      active = next;
    },
  };
}
