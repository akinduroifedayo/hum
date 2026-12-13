import type { NotificationFilter } from "@hum/session";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
} from "react";
import type {
  NotificationsApi,
  NotificationView,
  WaitingCounts,
} from "../notifications-api.ts";
import {
  type FeedState,
  failureOutcome,
  feedReducer,
  initialFeed,
  POLL_MS,
  SKELETON_DELAY_MS,
  unreadAfterRead,
  unreadCount,
  withReadMarks,
} from "../notifications-model.ts";

export interface Notifications {
  /** False for a Requester: Hum answered `no_inbox`, or this browser knows they have none. */
  inbox: boolean;
  unread: { count: number; more: boolean };
  waiting: WaitingCounts | null;
  feed: FeedState;
  /** The first load has taken longer than 300ms: show the skeleton. */
  skeleton: boolean;
  /** This device is connected: offline, a load error has no Try again. */
  online: boolean;
  setFilter: (filter: NotificationFilter) => void;
  retry: () => void;
  loadMore: () => void;
  markRead: (row: NotificationView) => void;
  markAllRead: () => void;
  /** Asks for the badge and Waiting for you counts again now. */
  reloadCounts: () => void;
}

/**
 * The person's inbox for the shell: the sidebar badge and Waiting for you
 * are asked every 15 seconds while the page is visible; the feed loads while
 * the panel or the page shows it. All of it follows the site switcher: the
 * open site's rows plus rows with no site.
 */
export function useNotifications({
  api,
  siteId,
  enabled,
  open,
  online,
  onSignedOut,
}: {
  api: NotificationsApi | undefined;
  /** The open site; a switch starts the counts and the feed again. */
  siteId: string;
  /** Whether this person has an inbox, as far as the session tells. */
  enabled: boolean;
  /** The panel or the page is showing the feed. */
  open: boolean;
  online: boolean;
  onSignedOut: () => void;
}): Notifications {
  const [refused, setRefused] = useState(false);
  const live = api !== undefined && enabled && !refused;
  const [unread, setUnread] = useState({ count: 0, more: false });
  const [waiting, setWaiting] = useState<WaitingCounts | null>(null);
  const [feed, dispatch] = useReducer(feedReducer, undefined, () =>
    initialFeed(),
  );
  const feedRef = useRef(feed);
  feedRef.current = feed;
  const siteRef = useRef({ id: siteId });

  // Another site's rows and counts never show here: clear them on a switch,
  // before the asks below go out for the new site.
  useLayoutEffect(() => {
    if (siteRef.current.id === siteId) return;
    siteRef.current = { id: siteId };
    setUnread({ count: 0, more: false });
    setWaiting(null);
    dispatch({ type: "site" });
  }, [siteId]);

  const handle = useCallback(
    (error: Parameters<typeof failureOutcome>[0]) => {
      const outcome = failureOutcome(error);
      if (outcome === "signed_out") onSignedOut();
      else if (outcome === "no_inbox") setRefused(true);
      return outcome;
    },
    [onSignedOut],
  );

  const countsAsked = useRef(0);
  const reloadCounts = useCallback(() => {
    const site = siteRef.current;
    if (!api || !live || site.id !== siteId) return;
    const ask = ++countsAsked.current;
    void api.list(siteId, "unread", null).then((result) => {
      if (ask !== countsAsked.current || siteRef.current !== site) return;
      if (result.ok) setUnread(unreadCount(result.value));
      else handle(result.error);
    });
    void api.waiting(siteId).then((result) => {
      if (ask !== countsAsked.current || siteRef.current !== site) return;
      if (result.ok) setWaiting(result.value);
      else handle(result.error);
    });
  }, [api, live, handle, siteId]);

  const feedAsked = useRef(0);
  const reloadFeed = useCallback(() => {
    const site = siteRef.current;
    if (!api || !live || site.id !== siteId) return;
    const ask = ++feedAsked.current;
    const { filter } = feedRef.current;
    void api.list(siteId, filter, null).then((result) => {
      if (
        ask !== feedAsked.current ||
        feedRef.current.filter !== filter ||
        siteRef.current !== site
      )
        return;
      if (result.ok)
        dispatch({
          type: "loaded",
          page: withReadMarks(result.value, feedRef.current.rows),
        });
      else if (handle(result.error) === "failed") dispatch({ type: "failed" });
    });
  }, [api, live, handle, siteId]);

  useEffect(() => {
    reloadCounts();
  }, [reloadCounts]);

  // A new filter asks again.
  useEffect(() => {
    if (open) reloadFeed();
  }, [open, reloadFeed, feed.filter]);

  useEffect(() => {
    if (!live || !online) return;
    const timer = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      reloadCounts();
      if (open) reloadFeed();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [live, online, open, reloadCounts, reloadFeed]);

  // Static skeleton rows only after 300ms, and only online (DESIGN.md › States).
  const [skeleton, setSkeleton] = useState(false);
  const waitingForFirst = open && feed.load === "loading";
  useEffect(() => {
    setSkeleton(false);
    if (!waitingForFirst || !online) return;
    const timer = setTimeout(() => setSkeleton(true), SKELETON_DELAY_MS);
    return () => clearTimeout(timer);
  }, [waitingForFirst, online]);

  const setFilter = useCallback(
    (filter: NotificationFilter) => dispatch({ type: "filter", filter }),
    [],
  );
  const retry = useCallback(() => {
    dispatch({ type: "retry" });
    reloadFeed();
    reloadCounts();
  }, [reloadFeed, reloadCounts]);

  const loadMore = useCallback(() => {
    const { next, filter, more } = feedRef.current;
    if (!api || next === null || more === "loading") return;
    const site = siteRef.current;
    dispatch({ type: "more" });
    void api.list(site.id, filter, next).then((result) => {
      if (feedRef.current.filter !== filter || siteRef.current !== site) return;
      if (result.ok) dispatch({ type: "moreLoaded", page: result.value });
      else if (handle(result.error) === "failed")
        dispatch({ type: "moreFailed" });
    });
  }, [api, handle]);

  const markRead = useCallback(
    (row: NotificationView) => {
      if (!api || !row.unread) return;
      const site = siteRef.current;
      setUnread((was) => unreadAfterRead(was, [row], [row.id]));
      dispatch({ type: "read", ids: [row.id] });
      void api.markRead(site.id, [row.id]).then((result) => {
        if (siteRef.current !== site) return;
        if (!result.ok) handle(result.error);
        reloadCounts();
      });
    },
    [api, handle, reloadCounts],
  );

  const markAllRead = useCallback(() => {
    if (!api) return;
    const site = siteRef.current;
    setUnread({ count: 0, more: false });
    dispatch({ type: "readAll" });
    void api.markRead(site.id, "all").then((result) => {
      if (siteRef.current !== site) return;
      if (!result.ok) handle(result.error);
      reloadCounts();
      if (!result.ok) reloadFeed();
    });
  }, [api, handle, reloadCounts, reloadFeed]);

  return {
    inbox: api !== undefined && enabled && !refused,
    unread,
    waiting,
    feed,
    skeleton,
    online,
    setFilter,
    retry,
    loadMore,
    markRead,
    markAllRead,
    reloadCounts,
  };
}
