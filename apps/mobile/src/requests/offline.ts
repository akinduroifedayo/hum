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
  copyPaths?: readonly string[];
}

/** Before the real request arrives in a pull, the phone shows its own saved report. */
export function queuedRequests(
  store: Pick<DeviceStore, "outbox" | "recordsWithSync" | "requestCopies">,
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
  const records = store.recordsWithSync("request");
  const confirmed = new Set(
    records
      .filter(({ record }) => record.version > 0)
      .map(({ record }) => record.id),
  );
  const queued = records.flatMap<QueuedRequest>(({ record, sync, refusal }) => {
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
  for (const copy of store.requestCopies()) {
    const formerSite = !memberSites.has(copy.site_id);
    if (!formerSite && (copy.site_id !== siteId || confirmed.has(copy.id)))
      continue;
    const label = parseLabelToken(copy.label_token);
    if (label)
      queued.push({
        id: copy.id,
        label,
        description: copy.description,
        madeAt: copy.made_at,
        formerSite,
        sync: formerSite ? "needs_review" : "queued",
        refusal: null,
        copyPaths: copy.paths,
      });
  }
  return queued;
}

export function discardQueuedRequest(
  store: Pick<
    DeviceStore,
    "discard" | "notApplied" | "outbox" | "withdraw" | "discardRequestCopy"
  >,
  request: QueuedRequest,
): void {
  if (request.copyPaths) {
    store.discardRequestCopy(request.id);
    return;
  }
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
