import {
  isNotificationKind,
  type NotificationFilter,
  type NotificationKind,
  type NotificationWhatParams,
} from "@hum/session";
import * as api from "./api-call.ts";

/**
 * The notification inbox (#413, Notifications rules 1–6): the feed, the
 * Waiting for you counts and read marks. Mirrors the server's
 * `notification-inbox.ts` shapes.
 */

export interface NotificationWhat {
  kind: NotificationKind;
  key: string;
  params: NotificationWhatParams;
}

export interface NotificationActor {
  name: string;
  role: string | null;
}

export interface NotificationEntry {
  what: NotificationWhat;
  actor: NotificationActor | null;
  at: string;
  /** The comment a mention points at (#706); null for any other update. */
  comment_id?: string | null;
}

export interface NotificationView {
  id: string;
  site_id: string | null;
  kind: NotificationKind;
  record_table: string;
  record_id: string;
  allocated_order_id?: string;
  /** The tag chip: a work order's code; null for records with none. */
  code: string | null;
  title: string | null;
  what: NotificationWhat;
  actor: NotificationActor | null;
  at: string;
  first_at: string;
  unread: boolean;
  update_count: number;
  /** Each update, newest first, when the row groups more than one. */
  items: NotificationEntry[];
  /** The comment the newest update mentions the reader in (#706); null otherwise. */
  comment_id?: string | null;
}

export interface NotificationPage {
  notifications: NotificationView[];
  /** Pass as `before` for the next page; null at the end. */
  next: string | null;
}

export interface WaitingRow {
  count: number;
  oldest_at: string | null;
  oldest_age_seconds: number | null;
}

export interface WaitingCounts {
  /** Requests waiting for triage, for roles that triage; null hides the row. */
  requests: WaitingRow | null;
  /** The person's own conflicts, late changes and changes not applied. */
  conflicts: WaitingRow | null;
  /** The review queue, for Supervisors, Managers and Admins. */
  review: WaitingRow | null;
  /** Outside agents' proposals the person could confirm (#572); null hides the segment. */
  agent_proposals?: WaitingRow | null;
}

export type NotificationsError = {
  /** `no_inbox`: a Requester (rule 1), answered 403. `not_found`: no such notification of theirs, or its record is gone from them. */
  error:
    | "no_inbox"
    | "bad_request"
    | "not_found"
    | "signed_out"
    | "session_ended";
};

export type NotificationsResult<T> = api.Result<T, NotificationsError>;

/**
 * Every call names the open site: the feed, the counts and mark-all keep to
 * its rows plus rows with no site (DESIGN.md Notifications, design lead).
 */
export interface NotificationsApi {
  list(
    site: string,
    filter: NotificationFilter,
    before: string | null,
  ): Promise<NotificationsResult<NotificationPage>>;
  waiting(site: string): Promise<NotificationsResult<WaitingCounts>>;
  /** One notification, as its row in the list: an email's Open in Hum button names it. */
  get(id: string): Promise<NotificationsResult<NotificationView>>;
  /** Marks these notifications read, or all of the open site's; Hum answers how many changed. */
  markRead(
    site: string,
    which: readonly string[] | "all",
  ): Promise<NotificationsResult<number>>;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function text(v: unknown): string {
  if (typeof v !== "string") throw new Error("bad notification");
  return v;
}

function textOrNull(v: unknown): string | null {
  return v === null || v === undefined ? null : text(v);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A mention's comment id, or null: an older Hum sends none and a bad one lands nowhere. */
function commentId(v: unknown): string | null {
  return typeof v === "string" && UUID.test(v) ? v.toLowerCase() : null;
}

function parseKind(v: unknown): NotificationKind {
  if (!isNotificationKind(v)) throw new Error("bad notification kind");
  return v;
}

function parseParams(v: unknown): NotificationWhatParams {
  if (!isObject(v)) return {};
  const params: NotificationWhatParams = {};
  if (typeof v.crew === "string") params.crew = v.crew;
  if (typeof v.status === "string")
    params.status = v.status as NotificationWhatParams["status"];
  if (typeof v.day === "string") params.day = v.day;
  if (typeof v.shift === "string") params.shift = v.shift;
  if (v.due === "today" || v.due === "overdue") params.due = v.due;
  if (typeof v.more === "number") params.more = v.more;
  if (typeof v.count === "number") params.count = v.count;
  return params;
}

function parseWhat(v: unknown): NotificationWhat {
  if (!isObject(v)) throw new Error("bad notification what");
  return {
    kind: parseKind(v.kind),
    key: text(v.key),
    params: parseParams(v.params),
  };
}

function parseActor(v: unknown): NotificationActor | null {
  if (v === null || v === undefined) return null;
  if (!isObject(v)) throw new Error("bad notification actor");
  return { name: text(v.name), role: textOrNull(v.role) };
}

function parseEntry(v: unknown): NotificationEntry {
  if (!isObject(v)) throw new Error("bad notification entry");
  return {
    what: parseWhat(v.what),
    actor: parseActor(v.actor),
    at: text(v.at),
    comment_id: commentId(v.comment_id),
  };
}

export function parseNotification(v: unknown): NotificationView {
  if (!isObject(v)) throw new Error("bad notification");
  const count = v.update_count;
  if (typeof count !== "number" || !Number.isInteger(count) || count < 1)
    throw new Error("bad notification count");
  if (typeof v.unread !== "boolean") throw new Error("bad notification unread");
  return {
    id: text(v.id),
    site_id: textOrNull(v.site_id),
    kind: parseKind(v.kind),
    record_table: text(v.record_table),
    record_id: text(v.record_id),
    ...(typeof v.allocated_order_id === "string" && {
      allocated_order_id: v.allocated_order_id,
    }),
    code: textOrNull(v.code),
    title: textOrNull(v.title),
    what: parseWhat(v.what),
    actor: parseActor(v.actor),
    at: text(v.at),
    first_at: text(v.first_at),
    unread: v.unread,
    update_count: count,
    items: Array.isArray(v.items) ? v.items.map(parseEntry) : [],
    comment_id: commentId(v.comment_id),
  };
}

export function parseNotificationPage(v: unknown): NotificationPage {
  if (!isObject(v) || !Array.isArray(v.notifications))
    throw new Error("bad notification page");
  return {
    notifications: v.notifications.map(parseNotification),
    next: textOrNull(v.next),
  };
}

function parseWaitingRow(v: unknown): WaitingRow | null {
  if (v === null || v === undefined) return null;
  if (!isObject(v) || typeof v.count !== "number")
    throw new Error("bad waiting row");
  return {
    count: v.count,
    oldest_at: textOrNull(v.oldest_at),
    oldest_age_seconds:
      typeof v.oldest_age_seconds === "number" ? v.oldest_age_seconds : null,
  };
}

export function parseWaitingCounts(v: unknown): WaitingCounts {
  if (!isObject(v)) throw new Error("bad waiting counts");
  return {
    requests: parseWaitingRow(v.requests),
    conflicts: parseWaitingRow(v.conflicts),
    review: parseWaitingRow(v.review),
    agent_proposals: parseWaitingRow(v.agent_proposals),
  };
}

function parseRead(v: unknown): number {
  if (!isObject(v) || typeof v.read !== "number") throw new Error("bad read");
  return v.read;
}

function parseError(body: unknown): NotificationsError | null {
  if (!isObject(body)) return null;
  return body.error === "no_inbox" ||
    body.error === "bad_request" ||
    body.error === "not_found" ||
    body.error === "signed_out" ||
    body.error === "session_ended"
    ? { error: body.error }
    : null;
}

/** Hum takes up to 500 ids in one read mark. */
export const READ_BATCH = 500;

export function createNotificationsApi(
  fetchImpl: api.Fetch = api.humFetch,
): NotificationsApi {
  const call = api.createCaller(fetchImpl, parseError);
  return {
    list: (site, filter, before) => {
      const query = new URLSearchParams({ site, filter });
      if (before !== null) query.set("before", before);
      return call(
        `/api/notifications?${query.toString()}`,
        { method: "GET" },
        parseNotificationPage,
      );
    },
    waiting: (site) =>
      call(
        `/api/notifications/waiting?${new URLSearchParams({ site }).toString()}`,
        { method: "GET" },
        parseWaitingCounts,
      ),
    get: (id) =>
      call(
        `/api/notifications/${encodeURIComponent(id)}`,
        { method: "GET" },
        parseNotification,
      ),
    markRead: (site, which) =>
      call(
        "/api/notifications/read",
        {
          method: "POST",
          body:
            which === "all"
              ? { all: true, site }
              : { ids: which.slice(0, READ_BATCH) },
        },
        parseRead,
      ),
  };
}
