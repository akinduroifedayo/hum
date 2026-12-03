import type { Connection } from "../shell/sync.ts";

/**
 * Whether the phone may open a site now (50-12). A site's records come down
 * in a pull, so a site this phone has never pulled opens only with a
 * connection; with one, the next pull brings it. `onDevice` is whether the
 * phone's sync store holds the site (`store.record("site", id)`).
 */
export function mayOpenSite(
  site: { onDevice: boolean },
  connection: Connection,
): boolean {
  return site.onDevice || connection === "online";
}
