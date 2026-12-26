import { workOrderAddress, workOrderLink } from "./links.ts";

// The tab's address names a work order only while that work order is on
// screen (#1470). Writing it keeps the entry's own state, so Going back
// (#768) still finds its stamps.

/** The work order the tab's address names, as `workOrderAddress` writes it. */
export function addressedOrder(): string | null {
  const link = workOrderLink(window.location.search);
  return link && workOrderAddress(link.siteId, link.id);
}

export const setAddress = (
  address: string | undefined,
  state: unknown = window.history.state,
) => window.history.replaceState(state, "", address);

/** A link followed: this entry names the source, and one new entry the target. */
export function followAddress(source: string, destination: string) {
  setAddress(source);
  window.history.pushState(null, "", destination);
}

/** Plain again, unless the address names what is `shown`. */
export function clearAddress(shown: string | null = null) {
  if (
    new URLSearchParams(window.location.search).has("work-order") &&
    (shown === null || addressedOrder() !== shown)
  )
    setAddress("/");
}
