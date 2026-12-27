import type { InboxAnswer, InboxTransport } from "@hum/session";
import { type ApiOptions, apiCaller } from "../auth/api.ts";

/**
 * The notification inbox routes (#413) from a phone. `@hum/session`'s
 * `NotificationInbox` reads every answer, lists `filter=all` and filters on
 * the phone, so Unread and Mentions work offline from the copy it saved.
 */

export type { NotificationView } from "@hum/session";

/** Hum's refusals a phone hears; any other answer is as good as none. */
function parseRefusal(body: unknown): { body: unknown } | null {
  if (body === null || typeof body !== "object") return null;
  const error = (body as { error?: unknown }).error;
  return error === "no_inbox" || error === "bad_request" ? { body } : null;
}

export function notificationsTransport(
  baseUrl: string,
  token: string,
  options: ApiOptions = {},
): InboxTransport {
  const call = apiCaller(baseUrl, parseRefusal, options);
  const ask = async (
    path: string,
    method: "GET" | "POST",
    body?: unknown,
  ): Promise<InboxAnswer> => {
    const answer = await call(
      path,
      { method, secret: true, token, ...(body === undefined ? {} : { body }) },
      (value) => value,
    );
    if (answer.kind === "ok") return { kind: "ok", body: answer.value };
    if (answer.kind === "refused")
      return { kind: "refused", body: answer.error.body };
    return { kind: "unreachable" };
  };
  return {
    list: (site, filter, before, opened) => {
      const query = new URLSearchParams({ filter, site });
      if (before !== null) query.set("before", before);
      if (opened) query.set("opened", "1");
      return ask(`/api/notifications?${query.toString()}`, "GET");
    },
    waiting: (site) =>
      ask(`/api/notifications/waiting?${new URLSearchParams({ site })}`, "GET"),
    markRead: (site, which) =>
      ask(
        "/api/notifications/read",
        "POST",
        which === "all" ? { all: true, site } : { ids: which },
      ),
  };
}
