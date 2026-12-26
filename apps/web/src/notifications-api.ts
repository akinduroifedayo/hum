import {
  type InboxAnswer,
  type InboxReads,
  type InboxTransport,
  type NotificationView,
  parseNotification,
  parseUpgradeOrdersPage,
  type UpgradeOrdersPage,
  upgradeOrdersPath,
} from "@hum/session";
import * as api from "./api-call.ts";

/**
 * The notification inbox routes (#413, Notifications rules 1–6) from the
 * browser. `@hum/session`'s `NotificationInbox` reads every answer; this
 * only reaches Hum.
 */

export type { NotificationView } from "@hum/session";

type NotificationsError = {
  /** `not_found`: no such notification of theirs, or its record is gone from them. */
  error:
    | "no_inbox"
    | "bad_request"
    | "not_found"
    | "signed_out"
    | "session_ended";
};

type NotificationsResult<T> = api.Result<T, NotificationsError>;

export type OrdersPage = UpgradeOrdersPage & { version?: string };

export interface NotificationsApi {
  /**
   * Every call names the open site: the feed, the counts and mark-all keep to
   * its rows plus rows with no site (DESIGN.md Notifications, design lead).
   */
  transport: InboxTransport;
  /** The same reads as a timer asks for them, which aren't the person's activity. */
  automatic: InboxReads;
  upgradeOrders(
    id: string,
    site: string,
    after: string | null,
    automatic?: boolean,
  ): Promise<NotificationsResult<OrdersPage>>;
  /** One notification, as its row in the list: an email's Open in Hum button names it. */
  get(id: string): Promise<NotificationsResult<NotificationView>>;
}

function parseError(body: unknown, status: number): NotificationsError | null {
  if (status >= 500) return null;
  if (status === 401) return { error: "signed_out" };
  if (status === 403) return { error: "no_inbox" };
  if (typeof body !== "object" || body === null) return null;
  const { error } = body as { error?: unknown };
  return error === "no_inbox" ||
    error === "bad_request" ||
    (status === 404 && error === "not_found") ||
    error === "signed_out" ||
    error === "session_ended"
    ? { error }
    : null;
}

// Keep each response's status and projection version local to that request.
function notificationsCaller(
  net: api.Fetch,
  version?: (value: string) => void,
) {
  let status = 0;
  return api.createCaller(
    async (input, init) => {
      const response = await net(input, init);
      status = response.status;
      const tag = response.headers.get("X-Hum-Orders-Version");
      if (tag) version?.(tag);
      return response;
    },
    (body) => parseError(body, status),
  );
}

const askerWith =
  (net: api.Fetch) =>
  async (path: string, init: api.Request): Promise<InboxAnswer> => {
    const result = await notificationsCaller(net)(path, init, (body) => body);
    if (result.ok) return { kind: "ok", body: result.value };
    return result.error.error === "no_connection"
      ? { kind: "unreachable" }
      : { kind: "refused", body: result.error };
  };

const readsWith = (ask: ReturnType<typeof askerWith>): InboxReads => ({
  list: (site, filter, before, opened) => {
    const query = new URLSearchParams({ site, filter });
    if (before !== null) query.set("before", before);
    if (opened) query.set("opened", "1");
    return ask(`/api/notifications?${query.toString()}`, { method: "GET" });
  },
  waiting: (site) =>
    ask(
      `/api/notifications/waiting?${new URLSearchParams({ site }).toString()}`,
      { method: "GET" },
    ),
});

export function createNotificationsApi(
  net: api.Fetch = api.humFetch,
): NotificationsApi {
  const fetchImpl = api.readingAgentWrites(net);
  const automatic = api.automaticReads(fetchImpl);
  const ask = askerWith(fetchImpl);
  return {
    automatic: readsWith(askerWith(automatic)),
    transport: {
      ...readsWith(ask),
      markRead: (site, which) =>
        ask("/api/notifications/read", {
          method: "POST",
          body: which === "all" ? { all: true, site } : { ids: which },
        }),
    },
    upgradeOrders: (id, site, after, background) => {
      let version: string | undefined;
      const call = notificationsCaller(
        background ? automatic : fetchImpl,
        (tag) => {
          version = tag;
        },
      );
      return call(
        upgradeOrdersPath(id, site, after),
        { method: "GET" },
        (body) => ({
          ...parseUpgradeOrdersPage(body),
          ...(version && { version }),
        }),
      );
    },
    get: (id) =>
      notificationsCaller(fetchImpl)(
        `/api/notifications/${encodeURIComponent(id)}`,
        { method: "GET" },
        parseNotification,
      ),
  };
}
