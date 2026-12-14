import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { SKELETON_DELAY_MS } from "../inbox/notifications.ts";
import { type AgentProposalsApi, agentProposalsApi } from "./api.ts";
import { emptyQueue, type QueueState } from "./model.ts";
import { type ProposalQueue, proposalQueue } from "./queue-store.ts";

export interface AgentProposals {
  api: AgentProposalsApi;
  state: QueueState;
  /** The load on its way has run past the skeleton delay. */
  waitedPastDelay: boolean;
  online: boolean;
  refresh: () => void;
  decided: (id: string, until: number) => void;
  undone: (id: string) => void;
}

const noQueue = {
  state: () => emptyQueue,
  subscribe: () => () => {},
};

/**
 * Outside agents' proposals at the open site (#572), kept by SignedIn so the
 * Inbox row and badge count on every tab. It loads on sign in, on a site
 * switch, after each sync, when the phone reconnects and on Try again.
 */
export function useAgentProposals(options: {
  server: string;
  token: string;
  siteId: string | null;
  enabled: boolean;
  online: boolean;
  syncedAt: string | number | null;
}): AgentProposals {
  const { server, token, siteId, enabled, online, syncedAt } = options;
  const api = useMemo(() => agentProposalsApi(server, token), [server, token]);
  const queue: ProposalQueue | null = useMemo(
    () => (enabled && siteId ? proposalQueue({ api, siteId }) : null),
    [enabled, api, siteId],
  );
  useLayoutEffect(() => {
    queue?.setActive(true);
    return () => queue?.setActive(false);
  }, [queue]);
  const source = queue ?? noQueue;
  const state = useSyncExternalStore(source.subscribe, source.state);

  useEffect(() => {
    if (queue && online) void queue.refresh();
  }, [queue, online, syncedAt]);

  const [waitedPastDelay, setWaited] = useState(false);
  useEffect(() => {
    setWaited(false);
    if (!state.loading) return;
    const timer = setTimeout(() => setWaited(true), SKELETON_DELAY_MS);
    return () => clearTimeout(timer);
  }, [state.loading]);

  const refresh = useCallback(() => {
    if (queue) void queue.refresh();
  }, [queue]);
  // Hum's list catches up a second after the Undo closes.
  const decided = useCallback(
    (id: string, until: number) => {
      if (!queue) return;
      queue.decided(id, until);
      setTimeout(
        () => void queue.refresh(),
        Math.max(0, until - Date.now()) + 1000,
      );
    },
    [queue],
  );
  const undone = useCallback(
    (id: string) => {
      if (!queue) return;
      queue.undone(id);
      void queue.refresh();
    },
    [queue],
  );
  return { api, state, waitedPastDelay, online, refresh, decided, undone };
}
