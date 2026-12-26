import { useEffect, useState } from "react";
import type { PhoneApprovals } from "./useApprovals.ts";

/**
 * Opens the approval a tapped push names, once the open site's store can take
 * it: on a cold start the tap comes before the site's approvals do. Someone
 * who has gone elsewhere meanwhile, or to another site, stays there.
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
    if (tapped === null || !store) return;
    setTapped(null);
    if (tapped.siteId !== siteId || !atInbox) return;
    store.open(tapped.id);
    show(tapped.id);
  }, [tapped, store]);
  return (id) => setTapped(id === null ? null : { siteId, id });
}
