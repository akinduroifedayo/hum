/**
 * What a call made with an outside agent's key may do (#571, AI rule 7).
 * Keyed on the route Hono matched (its registered pattern, `routePath`), so
 * a path spelled another way (a trailing slash, percent-encoding, another
 * case, doubled slashes) is judged as the route that answers it, or as no
 * route at all.
 *
 * - `read`: GET and HEAD, unless listed below.
 * - `write_allowed`: the three writes an agent may make in A1.
 * - `person_only`: sign-in, a person's own account, devices and inbox, links,
 *   guests and requesters, and managing people and agents. Refused whatever
 *   the method or role.
 * - `not_yet`: every other write. A new write route is refused until it is
 *   added here by name.
 */
export type AgentCall = "read" | "write_allowed" | "person_only" | "not_yet";

const WRITES_ALLOWED: ReadonlySet<string> = new Set([
  // i18n-ignore: a route; a background export the agent then polls and downloads
  "POST /api/sites/:siteId/audit/exports",
  // i18n-ignore: a route
  "POST /api/sites/:siteId/labels",
  // i18n-ignore: a route; it reads the site's records, and its only writes are Hum's own (finalizing due conflicts)
  "POST /api/sync/pull",
]);

/** Matched against the route pattern, whatever the method. */
const PERSON_ONLY_ROUTES: readonly RegExp[] = [
  /^\/api\/auth\//,
  /^\/api\/setup$/,
  /^\/api\/session(?:\/|$)/,
  /^\/api\/links\//,
  /^\/api\/notifications(?:\/|$)/,
  /^\/api\/notification-settings$/,
  /^\/api\/push\/device$/,
  /^\/api\/push\/wakes\//,
  /^\/api\/sync\/ended-guest$/,
  /^\/api\/guest\//,
  /^\/api\/requester\//,
  /^\/api\/people\/:id\/(?:link|end-access|unlock|restore)$/,
];

/** Matched as `METHOD pattern`: person-only for these methods alone. */
const PERSON_ONLY_CALLS: readonly RegExp[] = [
  /^POST \/api\/people$/,
  /^POST \/api\/sites\/:siteId\/guests$/,
  // Agents cannot manage agents.
  /^(?:POST|PATCH|PUT|DELETE) \/api\/agents(?:\/|$)/,
];

/** `route` is the matched pattern, or null when no route answers the path. */
export function agentCall(method: string, route: string | null): AgentCall {
  const verb = method.toUpperCase();
  const read = verb === "GET" || verb === "HEAD";
  if (route !== null) {
    if (PERSON_ONLY_ROUTES.some((r) => r.test(route))) return "person_only";
    if (PERSON_ONLY_CALLS.some((r) => r.test(`${verb} ${route}`)))
      return "person_only";
    if (read) return "read";
    return WRITES_ALLOWED.has(`${verb} ${route}`) ? "write_allowed" : "not_yet";
  }
  return read ? "read" : "not_yet";
}
