import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import {
  type FeedState,
  type NotificationFeed,
  notificationFeed,
} from "./notification-feed.ts";
import { phoneNotificationShelf } from "./notification-shelf.ts";
import { SKELETON_DELAY_MS, visibleNotifications } from "./notifications.ts";
import { notificationsApi } from "./notifications-api.ts";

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
const noFeed = {
  state: () => idle,
  subscribe: () => () => {},
};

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
  // A site switch makes a new feed over that site's saved copy.
  const feed: NotificationFeed | null = useMemo(
    () =>
      enabled && siteId
        ? notificationFeed({
            api: notificationsApi(server, token),
            siteId,
            shelf: phoneNotificationShelf(server, personId, siteId),
          })
        : null,
    [enabled, server, token, personId, siteId],
  );
  useLayoutEffect(() => {
    feed?.setActive(true);
    return () => feed?.setActive(false);
  }, [feed]);
  const source = feed ?? noFeed;
  const state = useSyncExternalStore(source.subscribe, source.state);

  // `syncedAt` is the trigger: each sync, and each reconnect, asks again.
  useEffect(() => {
    if (feed && online) void feed.refresh();
  }, [feed, online, mayReadPurchases, syncedAt]);

  const [waitedPastDelay, setWaited] = useState(false);
  useEffect(() => {
    setWaited(false);
    if (!state.loading) return;
    const timer = setTimeout(() => setWaited(true), SKELETON_DELAY_MS);
    return () => clearTimeout(timer);
  }, [state.loading]);

  const refresh = useCallback(() => {
    if (feed) void feed.refresh();
  }, [feed]);
  const markRead = useCallback(
    (ids: readonly string[]) => feed?.markRead(ids),
    [feed],
  );
  const saved = visibleNotifications(state.saved, mayReadPurchases);
  return {
    state: saved === state.saved ? state : { ...state, saved },
    waitedPastDelay,
    refresh,
    markRead,
  };
}
