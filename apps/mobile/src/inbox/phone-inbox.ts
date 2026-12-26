import {
  createNotificationInbox,
  type InboxShelf,
  type InboxSnapshot,
  type InboxTransport,
  type WaitingRow,
} from "@hum/session";

/**
 * One person's inbox on this phone, on one server (#1488, #1523).
 *
 * Hum refuses a late offline start against a rejection only once it has told
 * the person, and `opened=1` on the list is how the phone says they looked.
 * So `open` is for a person who opened the feed, and nothing else sends it.
 */
export interface PhoneInbox {
  snapshot(): InboxSnapshot;
  subscribe(listener: () => void): () => void;
  setSite(siteId: string): void;
  /** Signal lost: an opening that hasn't left the phone never will. */
  setOnline(online: boolean): void;
  /** The person opened the feed. With no signal it sends nothing, then or later. */
  open(): void;
  /** Everything else that reads: a sync, a reconnect, a site switch. */
  refresh(): void;
  /** Only the counts, after a decision or a reassignment. */
  recount(): void;
  markRead(ids: readonly string[]): void;
  /**
   * What waits for this person's approval at the open site, as Hum counts it.
   * Null where Hum says they have no Approvals, or before it has said. A read
   * that fails keeps the site's last count.
   */
  approvals(): WaitingRow | null;
  dispose(): void;
}

export function createPhoneInbox(options: {
  siteId: string;
  transport: InboxTransport;
  shelf: InboxShelf;
}): PhoneInbox {
  const { transport } = options;
  let online = false;
  /** The last opening may still tell Hum. Its list waits behind read marks. */
  let opening = false;
  const inbox = createNotificationInbox({
    siteId: options.siteId,
    shelf: options.shelf,
    transport: {
      ...transport,
      list: (site, filter, before, opened) =>
        transport.list(site, filter, before, opened === true && opening),
    },
  });
  // The inbox drops its counts on a site switch; these are each site's last.
  const last = new Map<string, WaitingRow | null>();
  const stop = inbox.subscribe(() => {
    const { siteId, waiting } = inbox.snapshot();
    if (waiting) last.set(siteId, waiting.approvals ?? null);
  });
  return {
    snapshot: inbox.snapshot,
    subscribe: inbox.subscribe,
    setSite(siteId) {
      if (siteId === inbox.snapshot().siteId) return;
      opening = false;
      inbox.setSite(siteId);
    },
    setOnline(next) {
      online = next;
      if (!next) opening = false;
    },
    open() {
      if (!online) return;
      opening = true;
      void inbox.refresh("feed");
      void inbox.refresh("counts");
    },
    refresh: () => void inbox.refresh(),
    recount: () => void inbox.refresh("counts"),
    markRead: (ids) => void inbox.markRead(ids),
    approvals() {
      const { siteId, access } = inbox.snapshot();
      return access === "open" ? (last.get(siteId) ?? null) : null;
    },
    dispose() {
      opening = false;
      stop();
      inbox.dispose();
    },
  };
}
