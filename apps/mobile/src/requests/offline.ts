import { type LabelRef, parseLabelToken } from "@hum/session";
import type { DeviceStore, RefusedChange, SyncState } from "@hum/sync/device";

export interface QueuedRequest {
  id: string;
  label: LabelRef;
  description: string;
  madeAt: string;
  formerSite: boolean;
  sync: SyncState;
  refusal: RefusedChange | null;
}

/** Before the real request arrives in a pull, the phone shows its own saved report. */
export function queuedRequests(
  store: Pick<DeviceStore, "outbox" | "recordsWithSync">,
  siteId: string | null,
  memberSites: ReadonlySet<string>,
): QueuedRequest[] {
  const created = new Map(
    store
      .outbox()
      .filter(
        ({ change }) =>
          (change.site_id === siteId || !memberSites.has(change.site_id)) &&
          change.table === "request" &&
          change.op === "create",
      )
      .map(({ change }) => [change.record_id, change.made_at]),
  );
  if (!created.size) return [];

  return store
    .recordsWithSync("request")
    .flatMap(({ record, sync, refusal }) => {
      const madeAt = created.get(record.id);
      const { description, label_token } = record.data;
      if (
        record.version !== 0 ||
        !madeAt ||
        typeof description !== "string" ||
        typeof label_token !== "string"
      )
        return [];
      const label = parseLabelToken(label_token);
      return label
        ? [
            {
              id: record.id,
              label,
              description,
              madeAt,
              formerSite: record.site_id !== siteId,
              sync,
              refusal,
            },
          ]
        : [];
    });
}

/**
 * Discards a refused report with its photos. A photo still being sent can't
 * be withdrawn, so the discard stops and changes nothing: the report and its
 * photo stay until the send ends (#606). Returns whether it discarded.
 */
export function discardQueuedRequest(
  store: Pick<
    DeviceStore,
    "discard" | "mayWithdraw" | "notApplied" | "outbox" | "withdraw"
  >,
  request: QueuedRequest,
): boolean {
  const refusal = request.refusal;
  if (!refusal) return false;
  const refused = new Set(
    store.notApplied().map(({ change }) => change.change_id),
  );
  const photos = store
    .outbox()
    .map(({ change }) => change)
    .filter(
      (change) =>
        change.table === "media" && change.fields.request_id === request.id,
    );
  if (
    photos.some(
      ({ change_id }) =>
        !refused.has(change_id) && !store.mayWithdraw(change_id),
    )
  )
    return false;
  for (const { change_id } of photos) {
    if (refused.has(change_id)) store.discard(change_id);
    else store.withdraw(change_id);
  }
  store.discard(refusal.change.change_id);
  return true;
}
