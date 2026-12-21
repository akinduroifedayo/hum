import { createNotificationInbox, type NotificationInbox } from "@hum/session";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { type FeedState, feedState } from "./notification-feed.ts";
import { phoneNotificationShelf } from "./notification-shelf.ts";
import { SKELETON_DELAY_MS, visibleNotifications } from "./notifications.ts";
import { notificationsTransport } from "./notifications-api.ts";

export interface Notifications {
  state: FeedState;
  /** The load on its way has run past the skeleton delay. */
  waitedPastDelay: boolean;
  refresh: () => void;
  markRead: (ids: readonly string[]) => void;
}

const idle: FeedState = {
  saved: null,
  loading: false,
  loadingSince: null,
  failed: false,
  failures: 0,
};
const noSubscribe = () => () => {};
const noSnapshot = () => null;

/**
 * The person's notification feed for the open site, kept by SignedIn so the
 * tab badge counts on every tab. It loads on sign in, on a site switch, after
 * each sync, when the phone reconnects and on Try again; `enabled` is false
 * for anyone without an Inbox (a Requester, a guest).
 */
export function useNotifications(options: {
  server: string;
  token: string;
  personId: string;
  /** The open site; null before a session has one. */
  siteId: string | null;
  enabled: boolean;
  mayReadPurchases: boolean;
  online: boolean;
  /** Bumps after each sync. */
  syncedAt: string | number | null;
}): Notifications {
  const {
    server,
    token,
    personId,
    siteId,
    enabled,
    mayReadPurchases,
    online,
    syncedAt,
  } = options;
  const siteRef = useRef(siteId);
  siteRef.current = siteId;
  const hasSite = siteId !== null;
  const [inbox, setInbox] = useState<NotificationInbox | null>(null);
  useLayoutEffect(() => {
    const site = siteRef.current;
    if (!enabled || !hasSite || site === null) {
      setInbox(null);
      return;
    }
    const made = createNotificationInbox({
      siteId: site,
      transport: notificationsTransport(server, token),
      shelf: phoneNotificationShelf(server, personId),
    });
    setInbox(made);
    return () => made.dispose();
  }, [enabled, hasSite, server, token, personId]);
  // A site switch shows that site's saved copy at once.
  useLayoutEffect(() => {
    if (siteId !== null) inbox?.setSite(siteId);
  }, [inbox, siteId]);

  const view = useSyncExternalStore(
    inbox?.subscribe ?? noSubscribe,
    inbox?.snapshot ?? noSnapshot,
  );
  const state = useMemo(() => (view ? feedState(view) : idle), [view]);

  // `syncedAt` is the trigger: each sync, and each reconnect, asks again.
  useEffect(() => {
    if (inbox && online) void inbox.refresh();
  }, [inbox, siteId, online, mayReadPurchases, syncedAt]);

  const [waitedPastDelay, setWaited] = useState(false);
  useEffect(() => {
    setWaited(false);
    if (!state.loading) return;
    const timer = setTimeout(() => setWaited(true), SKELETON_DELAY_MS);
    return () => clearTimeout(timer);
  }, [state.loading]);

  const refresh = useCallback(() => {
    if (inbox) void inbox.refresh();
  }, [inbox]);
  const markRead = useCallback(
    (ids: readonly string[]) => {
      void inbox?.markRead(ids);
    },
    [inbox],
  );
  const saved = visibleNotifications(state.saved, mayReadPurchases);
  return {
    state: saved === state.saved ? state : { ...state, saved },
    waitedPastDelay,
    refresh,
    markRead,
  };
}
