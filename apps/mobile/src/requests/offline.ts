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

export function discardQueuedRequest(
  store: Pick<DeviceStore, "discard" | "notApplied" | "outbox" | "withdraw">,
  request: QueuedRequest,
): void {
  const refusal = request.refusal;
  if (!refusal) return;
  const refused = new Set(
    store.notApplied().map(({ change }) => change.change_id),
  );
  for (const { change } of store.outbox()) {
    if (change.table !== "media" || change.fields.request_id !== request.id)
      continue;
    if (refused.has(change.change_id)) store.discard(change.change_id);
    else store.withdraw(change.change_id);
  }
  store.discard(refusal.change.change_id);
}
