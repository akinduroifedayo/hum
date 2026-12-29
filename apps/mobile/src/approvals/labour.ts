import { labourAccess, type Role } from "@hum/session";
import type { DeviceStore } from "@hum/sync/device";

/**
 * Whether this person sees labour cost here, by what this phone last synced,
 * and the version of the site's setting that says so. Null while it isn't
 * known, which is never a reason to take anything away.
 */
export type LabourSeen = { cost: boolean; version: number } | null;

/**
 * `whole` is whether every page of the site has come in. A site with no row
 * has labour cost closed, but until then the row may only be on its way: the
 * cursor moves with each page, so it can't tell the two apart.
 */
export function labourSeen(
  store: Pick<DeviceStore, "confirmedRecords">,
  siteId: string,
  viewer: { roles: readonly Role[]; guest?: boolean },
  whole: boolean,
): LabourSeen {
  if (labourAccess(viewer, false).cost) return { cost: true, version: 0 };
  const row = store
    .confirmedRecords("site_labour_setting")
    .find((r) => r.site_id === siteId);
  if (!row && !whole) return null;
  const open = row?.data.labour_cost_open === true;
  return {
    cost: labourAccess(viewer, open).cost,
    version: row?.version ?? 0,
  };
}
