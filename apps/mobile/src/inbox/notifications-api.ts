import {
  isNotificationKind,
  isWorkOrderStatus,
  type NotificationKind,
  type NotificationWhatParams,
} from "@hum/session";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";

/**
 * The notification inbox routes (#413) from a phone. The list is read with
 * `filter=all` and filtered here, so Unread and Mentions work offline from
 * the copy this phone saved.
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
}

export interface NotificationView {
  id: string;
  site_id: string | null;
  kind: NotificationKind;
  record_table: string;
  record_id: string;
  allocated_order_id?: string;
  comment_id?: string;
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
}

export interface NotificationPage {
  notifications: NotificationView[];
  next: string | null;
}

export type NotificationsRefusal = { error: "no_inbox" | "bad_request" };

class BadAnswer extends Error {}

function object(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new BadAnswer();
  return value as Record<string, unknown>;
}

function text(value: unknown): string {
  if (typeof value !== "string") throw new BadAnswer();
  return value;
}

function instant(value: unknown): string {
  const at = text(value);
  if (Number.isNaN(Date.parse(at))) throw new BadAnswer();
  return at;
}

function maybeText(value: unknown): string | null {
  return value === null || value === undefined ? null : text(value);
}

function whatOf(value: unknown): NotificationWhat {
  const v = object(value);
  if (!isNotificationKind(v.kind)) throw new BadAnswer();
  const p = v.params === undefined ? {} : object(v.params);
  const params: NotificationWhatParams = {};
  if (typeof p.crew === "string") params.crew = p.crew;
  if (isWorkOrderStatus(p.status)) params.status = p.status;
  if (typeof p.day === "string") params.day = p.day;
  if (typeof p.shift === "string") params.shift = p.shift;
  if (p.due === "today" || p.due === "overdue") params.due = p.due;
  if (typeof p.more === "number") params.more = p.more;
  if (typeof p.count === "number") params.count = p.count;
  return { kind: v.kind, key: text(v.key), params };
}

function actorOf(value: unknown): NotificationActor | null {
  if (value === null || value === undefined) return null;
  const v = object(value);
  return { name: text(v.name), role: maybeText(v.role) };
}

function entryOf(value: unknown): NotificationEntry {
  const v = object(value);
  return { what: whatOf(v.what), actor: actorOf(v.actor), at: instant(v.at) };
}

/** One notification row, or throws on anything that isn't one. */
export function parseNotification(value: unknown): NotificationView {
  const v = object(value);
  if (!isNotificationKind(v.kind)) throw new BadAnswer();
  if (typeof v.unread !== "boolean") throw new BadAnswer();
  const count = v.update_count;
  if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 1)
    throw new BadAnswer();
  if (v.items !== undefined && !Array.isArray(v.items)) throw new BadAnswer();
  return {
    id: text(v.id),
    site_id: maybeText(v.site_id),
    kind: v.kind,
    record_table: text(v.record_table),
    record_id: text(v.record_id),
    ...(typeof v.allocated_order_id === "string" && {
      allocated_order_id: v.allocated_order_id,
    }),
    ...(typeof v.comment_id === "string" && { comment_id: v.comment_id }),
    code: maybeText(v.code),
    title: maybeText(v.title),
    what: whatOf(v.what),
    actor: actorOf(v.actor),
    at: instant(v.at),
    first_at: instant(v.first_at),
    unread: v.unread,
    update_count: count,
    items: ((v.items as unknown[] | undefined) ?? []).map(entryOf),
  };
}

/**
 * A page of the list. A row of a kind this build doesn't know yet (a newer
 * server) is left out rather than failing the page.
 */
export function parseNotificationPage(body: unknown): NotificationPage {
  const v = object(body);
  if (!Array.isArray(v.notifications)) throw new BadAnswer();
  const notifications = v.notifications.flatMap((row) => {
    try {
      return [parseNotification(row)];
    } catch {
      return [];
    }
  });
  return { notifications, next: maybeText(v.next) };
}

function parseRefusal(body: unknown): NotificationsRefusal | null {
  if (body === null || typeof body !== "object") return null;
  const error = (body as { error?: unknown }).error;
  return error === "no_inbox" || error === "bad_request" ? { error } : null;
}

function parseRead(body: unknown): number {
  const read = object(body).read;
  if (typeof read !== "number") throw new BadAnswer();
  return read;
}

/** The most `POST /api/notifications/read` takes at once. */
export const MAX_READ_IDS = 500;

export interface NotificationsApi {
  /**
   * The newest page of the open site's notifications and those with no site
   * (`filter=all`); Hum keeps another site's rows out.
   */
  list(site: string): Promise<Answer<NotificationPage, NotificationsRefusal>>;
  /** Marks these rows read; at most MAX_READ_IDS. */
  markRead(
    ids: readonly string[],
  ): Promise<Answer<number, NotificationsRefusal>>;
}

export function notificationsApi(
  baseUrl: string,
  token: string,
  options: ApiOptions = {},
): NotificationsApi {
  const call = apiCaller(baseUrl, parseRefusal, options);
  return {
    list: (site) =>
      call(
        `/api/notifications?${new URLSearchParams({ filter: "all", site }).toString()}`,
        { method: "GET", secret: true, token },
        parseNotificationPage,
      ),
    markRead: (ids) =>
      call(
        "/api/notifications/read",
        {
          method: "POST",
          secret: true,
          token,
          body: { ids: ids.slice(0, MAX_READ_IDS) },
        },
        parseRead,
      ),
  };
}
