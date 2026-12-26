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
import type { MouseEvent } from "react";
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
 * A request's link adds `record=request` and, for a mention, `comment=<id>`
 * (#706), so the read-only request page opens and lands on that comment.
 * `?report=<id>&site=<id>` is a scheduled report's link (`reportLink`, #1299).
 */
export type EmailLink =
  | {
      kind: "notification";
      id: string;
      request?: { commentId: string | null };
    }
  | { kind: "report"; id: string; siteId: string }
  | { kind: "notification-settings" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function emailLink(search: string): EmailLink | null {
  const query = new URLSearchParams(search);
  const id = query.get("notification");
  if (id !== null) {
    if (!UUID.test(id)) return null;
    if (query.get("record") !== "request") return { kind: "notification", id };
    const comment = query.get("comment");
    const commentId =
      comment !== null && UUID.test(comment) ? comment.toLowerCase() : null;
    return { kind: "notification", id, request: { commentId } };
  }
  const report = query.get("report");
  if (report !== null) {
    const site = query.get("site") ?? "";
    return UUID.test(report) && UUID.test(site)
      ? {
          kind: "report",
          id: report.toLowerCase(),
          siteId: site.toLowerCase(),
        }
      : null;
  }
  return query.get("page") === "notification-settings"
    ? { kind: "notification-settings" }
    : null;
}

/** A work order's address (#1470). Ids only: it opens through the usual read and grants nothing. */
export interface WorkOrderLink {
  id: string;
  siteId: string;
}

export const workOrderAddress = (siteId: string, id: string): string =>
  `/?work-order=${id}&site=${siteId}`;

/** A link to a work order: a plain press opens it in Hum, any other is the browser's. */
export const orderLink = (
  siteId: string,
  id: string,
  onOpen: (id: string) => void,
) => ({
  href: workOrderAddress(siteId, id),
  onClick: (event: MouseEvent) => {
    if (event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return;
    event.preventDefault();
    onOpen(id);
  },
});

export function workOrderLink(search: string): WorkOrderLink | null {
  const query = new URLSearchParams(search);
  const id = query.get("work-order") ?? "";
  const site = query.get("site") ?? "";
  return UUID.test(id) && UUID.test(site)
    ? { id: id.toLowerCase(), siteId: site.toLowerCase() }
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
