import { useCallback, useEffect, useState } from "react";
import { emailLink, workOrderAddress, workOrderLink } from "../links.ts";
import { clearAddress, followAddress } from "../order-address.ts";

const linkedOrder = () =>
  emailLink(window.location.search)
    ? null
    : (workOrderLink(window.location.search)?.id ?? null);

/**
 * The work order open on a guest's web, and its address once a link opened it
 * (#1470). `covered` is another page over it. `onLand` runs when Back, Forward
 * or a link opens one.
 */
export function useGuestOrder(
  siteId: string,
  covered: boolean,
  onLand: () => void,
) {
  const [open, setOpen] = useState(linkedOrder);
  useEffect(() => {
    const onPop = () => {
      const id = linkedOrder();
      setOpen(id);
      if (id) onLand();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [onLand]);
  useEffect(() => {
    clearAddress(open && !covered ? workOrderAddress(siteId, open) : null);
  }, [siteId, open, covered]);
  const follow = useCallback(
    (source: string, id: string) => {
      followAddress(
        workOrderAddress(siteId, source),
        workOrderAddress(siteId, id),
      );
      setOpen(id);
    },
    [siteId],
  );
  return { open, setOpen, follow };
}
