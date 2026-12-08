import {
  freshList,
  type SavedNotifications,
  withRead,
} from "./notifications.ts";
import type { NotificationsApi } from "./notifications-api.ts";
import { MAX_READ_IDS } from "./notifications-api.ts";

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

export interface FeedShelf {
  read(): SavedNotifications | null;
  write(saved: SavedNotifications): void;
}

export interface NotificationFeed {
  /** Only the open feed can replace its site's saved copy. */
  setActive(active: boolean): void;
  state(): FeedState;
  subscribe(listener: () => void): () => void;
  /** Loads the newest page; Hum is told the read marks it hasn't heard first. */
  refresh(): Promise<void>;
  /** Marks rows read here at once and tells Hum when it can be reached. */
  markRead(ids: readonly string[]): void;
}

/**
 * The phone's notification list (#413) for the open site: that site's rows
 * and rows with no site, asked of Hum with `site`. The saved copy shows at
 * once, a load replaces it, and a failed load keeps it. Read marks land here
 * first and wait on the phone until Hum takes them, so a row read offline
 * stays read. A site switch makes a new feed over that site's shelf.
 */
export function notificationFeed(options: {
  api: NotificationsApi;
  /** The open site. */
  siteId: string;
  /** This site's saved copy. */
  shelf: FeedShelf;
  now?: () => number;
}): NotificationFeed {
  const { siteId } = options;
  const now = options.now ?? Date.now;
  const listeners = new Set<() => void>();
  const readShelf = () => {
    const saved = options.shelf.read();
    return saved?.siteId === siteId ? saved : null;
  };
  let active = true;
  let state: FeedState = {
    saved: readShelf(),
    loading: false,
    loadingSince: null,
    failed: false,
    failures: 0,
  };
  let loading: Promise<void> | null = null;
  let telling = false;

  const set = (next: Partial<FeedState>) => {
    state = { ...state, ...next };
    for (const listener of listeners) listener();
  };
  const keep = (saved: SavedNotifications) => {
    options.shelf.write(saved);
    set({ saved });
  };

  /** Tells Hum the read marks it hasn't heard; they stay on the phone if it can't take them. */
  async function tell(): Promise<void> {
    if (!active || telling) return;
    telling = true;
    try {
      for (;;) {
        const pending = state.saved?.pendingRead ?? [];
        if (pending.length === 0) return;
        const batch = pending.slice(0, MAX_READ_IDS);
        const answer = await options.api.markRead(batch);
        if (!active || answer.kind === "unreachable") return;
        // A refusal won't change on a retry: drop those marks, keep the rows read here.
        const sent = new Set(batch);
        const saved = state.saved;
        if (!saved) return;
        keep({
          ...saved,
          pendingRead: saved.pendingRead.filter((id) => !sent.has(id)),
        });
      }
    } finally {
      telling = false;
    }
  }

  async function load(): Promise<void> {
    set({ loading: true, loadingSince: now() });
    await tell();
    if (!active) return;
    const answer = await options.api.list(siteId);
    if (!active) return;
    if (answer.kind === "ok") {
      keep(
        freshList(
          siteId,
          answer.value.notifications,
          state.saved?.pendingRead ?? [],
          now(),
        ),
      );
      set({ loading: false, loadingSince: null, failed: false });
    } else {
      set({
        loading: false,
        loadingSince: null,
        failed: true,
        failures: state.failures + 1,
      });
    }
  }

  return {
    setActive(next) {
      active = next;
      if (active) set({ saved: readShelf() ?? state.saved });
    },
    state: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    refresh() {
      if (!active) return Promise.resolve();
      if (!loading)
        loading = load().finally(() => {
          loading = null;
        });
      return loading;
    },
    markRead(ids) {
      const saved = state.saved;
      if (!active || !saved || ids.length === 0) return;
      const marking = new Set(
        ids.filter((id) => saved.rows.some((r) => r.id === id && r.unread)),
      );
      if (marking.size === 0) return;
      keep({
        ...saved,
        rows: withRead(saved.rows, marking),
        pendingRead: [
          ...saved.pendingRead,
          ...[...marking].filter((id) => !saved.pendingRead.includes(id)),
        ],
      });
      void tell();
    },
  };
}
