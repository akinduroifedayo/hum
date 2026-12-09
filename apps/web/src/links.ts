import {
  type IssuedLink,
  type LinkError,
  type LinkInfo,
  type LinkKind,
  parseLinkError,
  parseLinkInfo,
  parseLinkToken,
  parseSessionView,
  type SessionView,
} from "@hum/session";
import * as api from "./api-call.ts";

/**
 * An invite or reset link opened in the browser. `token` is null when the
 * path can't hold one, so the page says the link no longer works.
 */
export interface LinkRoute {
  kind: LinkKind;
  token: string | null;
}

const LINK_PATH = /^\/(invite|reset)\/([^/]+)\/?$/;

export function linkRoute(pathname: string): LinkRoute | null {
  const match = LINK_PATH.exec(pathname);
  if (!match) return null;
  const kind = match[1] === "invite" ? "invite" : "reset";
  let text = match[2] ?? "";
  try {
    text = decodeURIComponent(text);
  } catch {
    return { kind, token: null };
  }
  return { kind, token: parseLinkToken(text) };
}

/** The address an Admin copies and sends: `<origin>/invite/<token>` or `/reset/<token>`. */
export function linkUrl(origin: string, link: IssuedLink): string {
  return `${origin}/${link.kind}/${link.token}`;
}

/**
 * Where an email's link asks the signed-in web app to go (#413, rule 8):
 * `?notification=<id>` opens that notification's record the way its inbox
 * row does, and `?page=notification-settings` opens the person's settings.
 */
export type EmailLink =
  | { kind: "notification"; id: string }
  | { kind: "notification-settings" };

const NOTIFICATION_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function emailLink(search: string): EmailLink | null {
  const query = new URLSearchParams(search);
  const id = query.get("notification");
  if (id !== null)
    return NOTIFICATION_ID.test(id) ? { kind: "notification", id } : null;
  return query.get("page") === "notification-settings"
    ? { kind: "notification-settings" }
    : null;
}

export type LinkFailure = api.Failure<LinkError>;

export type LinkResult<T> = api.Result<T, LinkError>;

export interface LinksApi {
  info(token: string): Promise<LinkResult<LinkInfo>>;
  /** Sets the password and signs in, answering like sign-in. */
  use(
    token: string,
    request: { password: string; name?: string; device_id: string },
  ): Promise<LinkResult<SessionView>>;
}

export function createLinksApi(fetchImpl: api.Fetch = api.humFetch): LinksApi {
  const call = api.createCaller(fetchImpl, parseLinkError);
  const path = (token: string) => `/api/links/${encodeURIComponent(token)}`;
  return {
    info: (token) => call(path(token), { method: "GET" }, parseLinkInfo),
    use: (token, request) =>
      call(
        path(token),
        { method: "POST", body: { ...request, client: "web" } },
        parseSessionView,
      ),
  };
}
