import { useEffect, useState } from "react";
import type { PhoneApprovals } from "./useApprovals.ts";

/**
 * Opens the approval a tapped push names, once the open site's store can take
 * it: on a cold start the tap comes before the site's approvals do. Someone
 * who goes elsewhere meanwhile, or to another site, drops the tap: it never
 * opens once they are back.
 */
export function useTappedApproval({
  store,
  siteId,
  atInbox,
  show,
}: {
  store: PhoneApprovals["store"] | undefined;
  siteId: string;
  /** The Inbox is open with nothing over it. */
  atInbox: boolean;
  show: (id: string) => void;
}): (id: string | null) => void {
  const [tapped, setTapped] = useState<{ siteId: string; id: string } | null>(
    null,
  );
  useEffect(() => {
    if (tapped === null) return;
    const stays = tapped.siteId === siteId && atInbox;
    if (stays && !store) return;
    setTapped(null);
    if (!stays || !store) return;
    store.open(tapped.id);
    show(tapped.id);
  }, [tapped, store, siteId, atInbox]);
  return (id) => setTapped(id === null ? null : { siteId, id });
}
