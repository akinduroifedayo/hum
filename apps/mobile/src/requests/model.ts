import {
  type CriticalityAnswers,
  can,
  isLocked,
  type Priority,
  type PrioritySetting,
  type ProblemRaisedBy,
  parseTriageDecision,
  type RequestRaisedBy,
  type Role,
  requestPhotoOf,
  type SiteRequest,
  siteRequestOf,
  type TitleBy,
  type TriageDecision,
  titleFromRequest,
  triageFields,
  triageQueue,
  type WorkOrderStatus,
} from "@hum/session";
import type { Json } from "@hum/sync";
import type {
  DeviceStore,
  OutboxState,
  RefusedChange,
  SyncState,
} from "@hum/sync/device";
import { agentRow } from "../agents/copy.ts";
import { requestsCopy as words } from "./copy.ts";

/**
 * Triage on a phone (#168): the Inbox's `Requests` section, for a Planner
 * only. A decision is a `request` sync command, saved on the phone and sent
 * when it syncs; the first decision to reach Hum stands, and a later one
 * comes back refused and shows in the Inbox as Needs review with who
 * decided (WO rule 21).
 */

export type RequestsStore = Pick<DeviceStore, "records" | "outbox">;

/** The Requests section shows only for a role that triages: hidden, not greyed. */
export const maysTriage = (held: readonly Role[]): boolean =>
  held.some((r) => can(r, "triageRequests"));

/** A decision made on this phone that Hum hasn't shown back yet. */
export interface QueuedDecision {
  change_id: string;
  request_id: string;
  decision: TriageDecision;
  state: OutboxState;
  made_at: string;
}

export interface RequestRow {
  request: SiteRequest;
  queued: QueuedDecision | null;
}

export interface RequestsInbox {
  /** Waiting requests, oldest first, each with a decision queued here, if any. */
  rows: RequestRow[];
  /** Waiting with no decision on this phone yet: the section's count. */
  toDecide: number;
}

/** Requests decisions saved on this phone, until Hum's copy shows them. */
export function queuedDecisions(
  store: Pick<DeviceStore, "outbox">,
): Map<string, QueuedDecision> {
  const queued = new Map<string, QueuedDecision>();
  for (const { change, state, receipt, awaitingCopy } of store.outbox()) {
    if (change.table !== "request" || change.op !== "command") continue;
    if (receipt?.outcome === "refused") continue;
    if (state === "sent" && !awaitingCopy) continue;
    const decision = parseTriageDecision(change.fields);
    if (!decision) continue;
    const entry = {
      change_id: change.change_id,
      request_id: change.record_id,
      decision,
      state,
      made_at: change.made_at,
    };
    queued.set(change.record_id, entry);
    if (decision.kind === "merge" && decision.related_request_id)
      queued.set(decision.related_request_id, {
        ...entry,
        request_id: decision.related_request_id,
      });
  }
  return queued;
}

/** The site's requests as this phone holds them, with their photos. */
export function siteRequests(
  store: Pick<DeviceStore, "records">,
  siteId: string,
): SiteRequest[] {
  const photos = new Map<string, SiteRequest["photos"]>();
  for (const row of store.records("media")) {
    const photo = requestPhotoOf(row.data);
    if (!photo) continue;
    photos.set(photo.request_id, [
      ...(photos.get(photo.request_id) ?? []),
      { id: photo.id, verified_at: photo.verified_at },
    ]);
  }
  return store.records("request").flatMap((row) => {
    if (row.site_id !== siteId || row.data.deleted_at) return [];
    const request = siteRequestOf(row.data);
    return request
      ? [{ ...request, photos: photos.get(request.id) ?? request.photos }]
      : [];
  });
}

/** `Raised by Integration Line Watch`, as a row is read out (#1475). */
export const raisedByName = (by: RequestRaisedBy): string =>
  words.raisedByName(agentRow.badge(by.kind), by.agent_name);

/**
 * `Raised by Integration Line Watch · confirmed by Lena Okafor`, with the
 * time where nothing beside it gives one; no person under a grant (#1475).
 */
export function raisedByLine(
  by: RequestRaisedBy,
  at: string | null = null,
): string {
  const name = by.confirmed_by_name;
  return [
    raisedByName(by),
    at,
    name &&
      (by.edited ? words.raisedEdited(name) : words.raisedConfirmed(name)),
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The programs' requests that became a work order, by its id (#1475). */
export function raisedOrders(
  store: Pick<DeviceStore, "confirmedRecords">,
  siteId: string,
): Map<string, { description: string; by: ProblemRaisedBy }> {
  const raised = new Map<
    string,
    { description: string; by: ProblemRaisedBy }
  >();
  for (const row of store.confirmedRecords("request")) {
    if (row.site_id !== siteId || row.data.deleted_at || !row.data.raised_by)
      continue;
    const request = siteRequestOf(row.data);
    if (
      request?.state === "approved" &&
      request.work_order_id &&
      request.raised_by
    )
      raised.set(request.work_order_id, {
        description: request.description,
        by: { ...request.raised_by, raised_at: request.created_at },
      });
  }
  return raised;
}

/**
 * The program whose words a work order's title still is: while it is what Hum
 * fills in from the request, by the server's own rule.
 */
export const quotedTitle = (
  source: { description: string; by: ProblemRaisedBy } | undefined,
  title: string,
): TitleBy =>
  source && titleFromRequest(source.description) === title
    ? {
        title_by: { agent_name: source.by.agent_name, kind: source.by.kind },
      }
    : {};

/** Only the server-confirmed link carries photos. An offline merge can still be refused. */
export function reportPhotoIds(
  store: Pick<DeviceStore, "confirmedRecords" | "mediaOn">,
  siteId: string,
  orderId: string,
): string[] {
  return store
    .confirmedRecords("request")
    .filter(
      (row) =>
        row.site_id === siteId &&
        !row.data.deleted_at &&
        row.data.work_order_id === orderId,
    )
    .flatMap((row) => store.mediaOn("request", row.id))
    .filter(
      ({ verified, data }) =>
        verified &&
        data.site_id === siteId &&
        data.kind === "photo" &&
        !data.comment_id &&
        !data.deleted_at &&
        !data.purged_at,
    )
    .sort(
      (a, b) =>
        String(a.data.created_at).localeCompare(String(b.data.created_at)) ||
        a.id.localeCompare(b.id),
    )
    .map(({ id }) => id);
}

/** The Requests section for one site, or null for a person who doesn't triage. */
export function requestsOf(
  store: RequestsStore,
  siteId: string,
  held: readonly Role[],
  now: Date,
  timeZone: string,
): RequestsInbox | null {
  if (!maysTriage(held)) return null;
  const queued = queuedDecisions(store);
  const { waiting } = triageQueue(siteRequests(store, siteId), now, timeZone);
  const rows = waiting.map((request) => ({
    request,
    queued: queued.get(request.id) ?? null,
  }));
  return { rows, toDecide: rows.filter((r) => !r.queued).length };
}

/** A queued decision's state in the sync words the rest of the phone uses. */
export function queuedState(
  state: OutboxState,
): Exclude<SyncState, "synced" | "needs_review"> {
  return state === "sent" ? "uploading" : state;
}

/** A decision not yet on its way can be taken back on this phone. */
export const mayTakeBack = (q: Pick<QueuedDecision, "state">): boolean =>
  q.state === "saved_on_device" || q.state === "queued";

/**
 * Who decided a request first, from this phone's pulled copy, for a
 * refused decision's Needs review (WO rule 21). Null when the copy still
 * shows it waiting (the next pull brings who).
 */
export function decidedFirst(
  store: Pick<DeviceStore, "record">,
  refusal: RefusedChange,
): { state: SiteRequest["state"]; by: string | null } | null {
  if (refusal.change.table !== "request") return null;
  const request = siteRequestOf(
    store.record("request", refusal.change.record_id)?.data,
  );
  if (!request || request.state === "sent") return null;
  return { state: request.state, by: request.decided_by_name };
}

// Merge targets and the approve preview ------------------------------------------

export interface TriageOrder extends TitleBy {
  id: string;
  code: string | null;
  title: string;
  status: WorkOrderStatus;
  priority: Priority;
  asset_id: string | null;
}

/** Open work orders, those on the request's asset first. */
export function mergeChoices(
  orders: readonly TriageOrder[],
  request: Pick<SiteRequest, "asset_id">,
): TriageOrder[] {
  const open = orders.filter((w) => !isLocked(w.status));
  const mine = open.filter(
    (w) => request.asset_id !== null && w.asset_id === request.asset_id,
  );
  return [...mine, ...open.filter((w) => !mine.includes(w))];
}

/** The command a decision sends, its text trimmed. */
export function decisionFields(decision: TriageDecision): Record<string, Json> {
  return triageFields(decision);
}

export interface TriageContext {
  setting: PrioritySetting;
  criticalityOf: (assetId: string | null) => CriticalityAnswers | null;
}
