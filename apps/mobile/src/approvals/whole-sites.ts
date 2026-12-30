import type { DeviceStore } from "@hum/sync/device";

/**
 * Tells `changed` which sites this phone holds whole: none as it opens its
 * database, then every site with a cursor each time a sync finishes. A cursor
 * alone isn't enough, as it moves with each page of a site's first download.
 */
export function trackWholeSites(
  store: Pick<DeviceStore, "cursors">,
  changed: (sites: readonly string[]) => void,
) {
  changed([]);
  return { synced: () => changed(Object.keys(store.cursors())) };
}
