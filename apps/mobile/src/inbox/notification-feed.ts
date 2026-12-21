import type { InboxSnapshot, SavedNotifications } from "@hum/session";

/** What the feed shows now. */
export interface FeedState {
  /** The list this phone has: Hum's last answer with its own read marks over it. */
  saved: SavedNotifications | null;
  /** A load is on its way. */
  loading: boolean;
  /** When the load on its way began, by this phone's clock. */
  loadingSince: number | null;
  /** The last load got no list (Hum unreachable or refused). */
  failed: boolean;
  /** Bumps on each new failure, so the Android Snackbar shows once per failure. */
  failures: number;
}

/**
 * The phone's notification list (#413) for the open site, from the person's
 * `NotificationInbox`: the saved copy shows at once, a load replaces it, and
 * a failed load keeps it. Read marks wait on the phone until Hum takes them.
 */
export function feedState(view: InboxSnapshot): FeedState {
  return {
    saved:
      view.savedAt === null
        ? null
        : {
            siteId: view.siteId,
            savedAt: view.savedAt,
            rows: [...view.rows],
            pendingRead: [...view.pendingRead],
          },
    loading: view.loading,
    loadingSince: view.loadingSince,
    failed: view.failed,
    failures: view.failures,
  };
}
