import type { WaitingRow } from "@hum/session";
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
import { createPhoneInbox, type PhoneInbox } from "./phone-inbox.ts";

export interface Notifications {
  state: FeedState;
  accessLost?: boolean;
  /** The load on its way has run past the skeleton delay. */
  waitedPastDelay: boolean;
  /** What waits for this person's approval here, as Hum counts it (#1523). */
  approvals: WaitingRow | null;
  /** The person opened the feed: only then does Hum count them as told. */
  open: () => void;
  refresh: () => void;
  /** Reads the counts again, and not the feed. */
  recount: () => void;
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
 * each sync and when the phone reconnects, none of which tells Hum the person
 * looked; `open` does. `enabled` is false for anyone without an Inbox (a
 * Requester, a guest).
 */
export function useNotifications(options: {
  server: string;
  token: string;
  personId: string;
  /** The open site; null before a session has one. */
  siteId: string | null;
  enabled: boolean;
  mayReadPurchases: boolean;
  mayPreparePurchases: boolean;
  /** Hum tells only these people at the site that a webhook was switched off. */
  maySetUpWebhooks: boolean;
  /** Hum tells only these people at the site that it paused a rule. */
  mayBuildRules: boolean;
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
    mayPreparePurchases,
    maySetUpWebhooks,
    mayBuildRules,
    online,
    syncedAt,
  } = options;
  const siteRef = useRef(siteId);
  siteRef.current = siteId;
  const hasSite = siteId !== null;
  const [inbox, setInbox] = useState<PhoneInbox | null>(null);
  useLayoutEffect(() => {
    const site = siteRef.current;
    if (!enabled || !hasSite || site === null) {
      setInbox(null);
      return;
    }
    const made = createPhoneInbox({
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
  useLayoutEffect(() => inbox?.setOnline(online), [inbox, online]);

  const view = useSyncExternalStore(
    inbox?.subscribe ?? noSubscribe,
    inbox?.snapshot ?? noSnapshot,
  );
  const state = useMemo(() => (view ? feedState(view) : idle), [view]);

  // `syncedAt` is the trigger: each sync, and each reconnect, asks again.
  useEffect(() => {
    if (online) inbox?.refresh();
  }, [
    inbox,
    siteId,
    online,
    mayReadPurchases,
    mayPreparePurchases,
    maySetUpWebhooks,
    mayBuildRules,
    syncedAt,
  ]);

  const [waitedPastDelay, setWaited] = useState(false);
  useEffect(() => {
    setWaited(false);
    if (!state.loading) return;
    const timer = setTimeout(() => setWaited(true), SKELETON_DELAY_MS);
    return () => clearTimeout(timer);
  }, [state.loading]);

  const open = useCallback(() => inbox?.open(), [inbox]);
  const refresh = useCallback(() => inbox?.refresh(), [inbox]);
  const recount = useCallback(() => inbox?.recount(), [inbox]);
  const markRead = useCallback(
    (ids: readonly string[]) => inbox?.markRead(ids),
    [inbox],
  );
  const saved = visibleNotifications(
    state.saved,
    mayReadPurchases,
    mayPreparePurchases,
    // One draw can still hold the site just left, where the role may differ.
    maySetUpWebhooks && state.saved?.siteId === siteId,
    mayBuildRules && state.saved?.siteId === siteId,
  );
  return {
    accessLost: view?.siteId === siteId && view.access !== "open",
    state: saved === state.saved ? state : { ...state, saved },
    waitedPastDelay,
    // One draw can still hold the site just left.
    approvals: view?.siteId === siteId ? (inbox?.approvals() ?? null) : null,
    open,
    refresh,
    recount,
    markRead,
  };
}
