import { type LabelRef, type NewRequest, parseLabelToken } from "@hum/session";
import type { DeviceStore, RefusedChange, SyncState } from "@hum/sync/device";
import { RETRY_MS } from "../sync/lane.ts";
import type { requesterReportApi } from "./report-api.ts";

export interface QueuedRequest {
  id: string;
  label: LabelRef;
  description: string;
  madeAt: string;
  formerSite: boolean;
  sync: SyncState;
  refusal: RefusedChange | { detail: string } | null;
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
  const listed = new Set(queued.map(({ id }) => id));
  for (const copy of store.requestCopies()) {
    const formerSite = !memberSites.has(copy.site_id);
    // An accepted offline report's copy waits behind its own outbox row.
    if (listed.has(copy.id)) continue;
    if (
      !formerSite &&
      (copy.site_id !== siteId ||
        (!copy.awaiting_receipt && confirmed.has(copy.id)))
    )
      continue;
    const label = parseLabelToken(copy.label_token);
    if (label)
      queued.push({
        id: copy.id,
        label,
        description: copy.description,
        madeAt: copy.made_at,
        formerSite,
        sync: formerSite || copy.refusal ? "needs_review" : "queued",
        refusal: copy.refusal
          ? {
              detail:
                copy.refusal === "paused" ? "request_paused" : copy.refusal,
            }
          : null,
        copyPaths: copy.paths,
      });
  }
  return queued;
}

/**
 * Discards a refused report, or a kept report copy, with its photos. A photo
 * still being sent can't be withdrawn, so the discard stops and changes
 * nothing: the report and its photo stay until the send ends (#606). Returns
 * whether it discarded.
 */
export function discardQueuedRequest(
  store: Pick<
    DeviceStore,
    | "discard"
    | "discardRequestCopy"
    | "mayWithdraw"
    | "notApplied"
    | "outbox"
    | "withdraw"
  >,
  request: QueuedRequest,
): boolean {
  const photoCreates = store
    .outbox()
    .filter(
      ({ change }) =>
        change.table === "media" && change.fields.request_id === request.id,
    );
  if (request.copyPaths) {
    if (
      photoCreates.some(
        ({ change, state }) =>
          state !== "sent" && !store.mayWithdraw(change.change_id),
      )
    )
      return false;
    store.discardRequestCopy(request.id);
    return true;
  }
  const refusal = request.refusal;
  if (!refusal || !("change" in refusal)) return false;
  const refused = new Set(
    store.notApplied().map(({ change }) => change.change_id),
  );
  const photos = photoCreates.map(({ change }) => change);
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

/** Take over sends interrupted in a previous session. A live form hands over only an unanswered POST. */
export function resumeRequestSends(
  store: DeviceStore,
  personId: string,
  send: ReturnType<typeof requesterReportApi>["send"],
  sync: () => void,
  lost: (reason: "signed_out" | "session_ended") => void,
) {
  const pending = new Set(store.interruptedRequestIds(personId));
  const posts = new Set<AbortController>();
  let stopped = false;
  let recovering = false;
  let retry: ReturnType<typeof setTimeout> | undefined;

  function stop() {
    stopped = true;
    clearTimeout(retry);
    for (const post of posts) post.abort();
  }

  async function postCopy(report: NewRequest) {
    if (stopped) return { kind: "unreachable" } as const;
    const post = new AbortController();
    posts.add(post);
    try {
      const answer = await send(report, post.signal);
      if (stopped) return answer;
      if (answer.kind === "unreachable") {
        pending.add(report.id);
      } else {
        if (answer.kind === "ok") store.requestCopyReceived(report.id);
        else {
          const reason = answer.error.error;
          if (reason === "signed_out" || reason === "session_ended") {
            stop();
            lost(reason);
          } else store.refuseRequestCopy(report.id, reason);
        }
        pending.delete(report.id);
      }
      return answer;
    } finally {
      post.abort();
      posts.delete(post);
    }
  }

  return {
    postCopy,
    async afterSync() {
      if (stopped || recovering || retry !== undefined || !pending.size) return;
      recovering = true;
      let changed = false;
      try {
        for (const id of pending) {
          const report = store.pendingRequest(id);
          if (!report) {
            pending.delete(id);
            continue;
          }
          const answer = await postCopy(report);
          if (stopped) return;
          if (answer.kind !== "unreachable") changed = true;
        }
        if (pending.size)
          retry = setTimeout(() => {
            retry = undefined;
            sync();
          }, RETRY_MS);
        if (changed) sync();
      } finally {
        recovering = false;
      }
    },
    stop,
  };
}
