import {
  type SiteRequest,
  type WorkOrderStatus,
  workOrderStatuses,
} from "@hum/session";
import type { DeviceStore } from "@hum/sync/device";
import { linkedStatus } from "./place.ts";

// The one decision on a request's `Work order status` line (#861), for the
// Today row and the request's own page alike: only from a fresh pull, only
// for Approved and Merged, and only from data this person may read.

export interface LinkedAccess {
  /** Online, and the last refresh didn't fail: access is current. */
  fresh: boolean;
  /** May read site records at the request's site (a regular pull). */
  readsSite: boolean;
  siteId: string;
}

const STATUSES: ReadonlySet<string> = new Set(workOrderStatuses);

/**
 * The linked work order's status to show, or null. A Requester-only phone
 * reads it from the restricted `request_work_order` projection; a person who
 * also reads the site gets the regular pull instead, so it falls back to the
 * confirmed `work_order` row at the same site. Only the status leaves here.
 */
export function shownLinkedStatus(
  store: Pick<DeviceStore, "confirmedRecords">,
  request: Pick<SiteRequest, "state" | "work_order_id">,
  access: LinkedAccess,
): WorkOrderStatus | null {
  if (!access.fresh) return null;
  if (request.state !== "approved" && request.state !== "merged") return null;
  const projected = linkedStatus(store, request.work_order_id);
  if (projected || !access.readsSite || !request.work_order_id)
    return projected;
  const row = store
    .confirmedRecords("work_order")
    .find((r) => r.id === request.work_order_id);
  if (!row || row.site_id !== access.siteId || row.data.deleted_at) return null;
  const status = row.data.status;
  return typeof status === "string" && STATUSES.has(status)
    ? (status as WorkOrderStatus)
    : null;
}
