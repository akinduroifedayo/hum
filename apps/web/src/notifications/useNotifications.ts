import {
  createNotificationInbox,
  type InboxSnapshot,
  type NotificationFilter,
  type NotificationInbox,
  type NotificationView,
  type WaitingCounts,
} from "@hum/session";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { NotificationsApi } from "../notifications-api.ts";
import { POLL_MS, SKELETON_DELAY_MS } from "../notifications-model.ts";

/** The feed for one filter: its rows, Hum's cursor, and how the latest ask went. */
export type FeedState = Pick<
  InboxSnapshot,
  "filter" | "load" | "next" | "more"
> & { rows: readonly NotificationView[] };

export interface Notifications {
  /** False for a Requester: Hum answered `no_inbox`, or this browser knows they have none. */
  inbox: boolean;
  unread: { count: number; more: boolean };
  waiting: WaitingCounts | null;
  feed: FeedState;
  ordersCheck: string;
  upgradeReturn?: { notificationId: string; orderId: string };
  reopenUpgrade: (notificationId: string, orderId: string) => void;
  roles: string;
  refreshAutomatically: () => void;
  upgradeOrders: NotificationsApi["upgradeOrders"] | undefined;
  /** The first load has taken longer than 300ms: show the skeleton. */
  skeleton: boolean;
  /** This device is connected: offline, a load error has no Try again. */
  online: boolean;
  setFilter: (filter: NotificationFilter) => void;
  retry: () => void;
  loadMore: () => void;
  markRead: (row: NotificationView) => void;
  markAllRead: () => void;
  /** Asks for the badge and Waiting for you counts again now; `automatic` when a timer led to it. */
  reloadCounts: (automatic?: boolean) => void;
  /**
   * Call it as the person's answer to an approval goes, and what it gives once
   * Hum took it: the count is one less at once, and nothing asked for before
   * raises it again.
   */
  answeringApproval: () => () => void;
}

const noUnread = { count: 0, more: false };
const noSubscribe = () => () => {};
const noSnapshot = () => null;

/**
 * The person's inbox for the shell: the sidebar badge and Waiting for you
 * are asked every 15 seconds while the page is visible; the feed loads while
 * the panel or the page shows it. All of it follows the site switcher: the
 * open site's rows plus rows with no site.
 */
export function useNotifications({
  api,
  personId,
  roles = "",
  siteId,
  enabled,
  open,
  online,
  onSignedOut,
}: {
  api: NotificationsApi | undefined;
  personId: string;
  roles?: string;
  /** The open site; a switch starts the counts and the feed again. */
  siteId: string;
  /** Whether this person has an inbox, as far as the session tells. */
  enabled: boolean;
  /** Where the feed shows: going from one to the other opens it again. */
  open: "panel" | "page" | null;
  online: boolean;
  onSignedOut: () => void;
}): Notifications {
  const siteRef = useRef(siteId);
  siteRef.current = siteId;
  const [inbox, setInbox] = useState<NotificationInbox | null>(null);
  // Refresh preserves older pages. Start fresh when the roles that allowed
  // those rows change, retiring pending reads and actions with the old inbox.
  useLayoutEffect(() => {
    if (!api || !enabled) {
      setInbox(null);
      return;
    }
    const made = createNotificationInbox({
      siteId: siteRef.current,
      transport: api.transport,
    });
    setInbox(made);
    return () => made.dispose();
  }, [api, enabled, personId, roles]);

  // Another site's rows and counts never show here: clear them on a switch,
  // before the asks below go out for the new site.
  useLayoutEffect(() => {
    inbox?.setSite(siteId);
  }, [inbox, siteId]);

  const view = useSyncExternalStore(
    inbox?.subscribe ?? noSubscribe,
    inbox?.snapshot ?? noSnapshot,
  );
  const access = view?.access ?? "open";
  const live = inbox !== null && access === "open";

  const signedOut = useRef(onSignedOut);
  signedOut.current = onSignedOut;
  useEffect(() => {
    if (access === "signed_out") signedOut.current();
  }, [access]);

  // A site switch asks again.
  useEffect(() => {
    if (live) void inbox.refresh("counts");
  }, [inbox, live, siteId]);

  const filter = view?.filter ?? "all";
  // A new filter or site asks again.
  useEffect(() => {
    if (open && live) void inbox.refresh("feed");
  }, [inbox, live, open, filter, siteId]);

  useEffect(() => {
    if (!live || !online) return;
    const timer = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      void inbox.refresh(open ? undefined : "counts", api?.automatic);
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [api, inbox, live, online, open]);

  // Try again shows the list loading until its answer lands.
  const [retrying, setRetrying] = useState(false);
  const asking = view?.loading ?? false;
  useEffect(() => {
    if (!asking) setRetrying(false);
  }, [asking]);
  const load =
    view === null
      ? "loading"
      : view.load === "failed" && retrying
        ? "loading"
        : view.load;

  // Static skeleton rows only after 300ms, and only online (DESIGN.md › States).
  const [skeleton, setSkeleton] = useState(false);
  const waitingForFirst = open && load === "loading";
  useEffect(() => {
    setSkeleton(false);
    if (!waitingForFirst || !online) return;
    const timer = setTimeout(() => setSkeleton(true), SKELETON_DELAY_MS);
    return () => clearTimeout(timer);
  }, [waitingForFirst, online]);

  const rows = live ? view?.shown : undefined;
  const next = view?.next ?? null;
  const more = view?.more ?? "idle";
  const feed = useMemo<FeedState>(
    () => ({ filter, load, rows: rows ?? [], next, more }),
    [filter, load, rows, next, more],
  );

  const setFilter = useCallback(
    (filter: NotificationFilter) => inbox?.setFilter(filter),
    [inbox],
  );
  // One arrival, consumed as soon as the feed can mount the row. The order
  // was just read, so it may have left the Unread filter.
  const [arrival, setArrival] = useState<{
    inbox: NotificationInbox;
    siteId: string;
    roles: string;
    personId: string;
    notificationId: string;
    orderId: string;
  } | null>(null);
  const reopenUpgrade = (notificationId: string, orderId: string) => {
    if (!live) return;
    inbox.setFilter("all");
    setArrival({ inbox, personId, siteId, roles, notificationId, orderId });
  };
  const upgradeReturn =
    open &&
    live &&
    arrival?.inbox === inbox &&
    arrival.personId === personId &&
    arrival.siteId === siteId &&
    arrival.roles === roles &&
    filter === "all"
      ? arrival
      : undefined;
  useEffect(() => {
    if (!arrival) return;
    if (upgradeReturn) {
      if (load === "loading") return;
      // A notice opened from Unread can be on a later page of All.
      if (
        load === "loaded" &&
        next &&
        more !== "failed" &&
        !rows?.some((row) => row.id === arrival.notificationId)
      ) {
        if (more === "idle") void arrival.inbox.loadMore();
        return;
      }
    }
    setArrival(null);
  }, [arrival, upgradeReturn, load, next, more, rows]);

  const retry = useCallback(() => {
    if (!inbox || !live) return;
    setRetrying(true);
    void inbox.refresh("feed");
    void inbox.refresh("counts");
  }, [inbox, live]);
  // A detail read found the notice gone. No opened=1 or rejection receipt.
  const refreshAutomatically = useCallback(() => {
    if (live) void inbox.refresh(undefined, api?.automatic);
  }, [live, inbox, api]);
  const loadMore = useCallback(() => {
    void inbox?.loadMore();
  }, [inbox]);
  const markRead = useCallback(
    (row: NotificationView) => {
      if (row.unread) void inbox?.markRead([row.id]);
    },
    [inbox],
  );
  const markAllRead = useCallback(() => {
    void inbox?.markRead("all");
  }, [inbox]);
  const reloadCounts = useCallback(
    (automatic = false) => {
      if (live)
        void inbox.refresh("counts", automatic ? api?.automatic : undefined);
    },
    [api, inbox, live],
  );
  const answeringApproval = useCallback(() => {
    const from = inbox?.snapshot();
    return () => {
      const now = inbox?.snapshot();
      const was = from?.waiting?.approvals;
      const waiting = now?.waiting;
      if (!was || !waiting?.approvals || now?.siteId !== from.siteId) return;
      // From the count before the answer: one read since may already leave it out.
      const count = Math.min(
        waiting.approvals.count,
        Math.max(0, was.count - 1),
      );
      inbox?.reconcileWaiting({
        ...waiting,
        approvals:
          count === 0
            ? { count, oldest_at: null, oldest_age_seconds: null }
            : { ...waiting.approvals, count },
      });
    };
  }, [inbox]);

  return {
    inbox: api !== undefined && enabled && access !== "no_inbox",
    unread: view?.unread ?? noUnread,
    waiting: view?.waiting ?? null,
    feed,
    roles,
    upgradeReturn,
    reopenUpgrade,
    ordersCheck: `${view?.savedAt}:${view?.failures}`,
    refreshAutomatically,
    upgradeOrders: api?.upgradeOrders,
    skeleton,
    online,
    setFilter,
    retry,
    loadMore,
    markRead,
    markAllRead,
    reloadCounts,
    answeringApproval,
  };
}
