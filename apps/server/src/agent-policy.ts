import { type GrantAction, workOrderMoveKinds } from "@hum/session";

/**
 * What a call made with an outside agent's key may do (#571, AI rule 7).
 * Keyed on the route Hono matched (its registered pattern, `routePath`), so
 * a path spelled another way (a trailing slash, percent-encoding, another
 * case, doubled slashes) is judged as the route that answers it, or as no
 * route at all.
 *
 * - `read`: GET and HEAD, unless listed below.
 * - `write_allowed`: the writes an agent may make: an audit export, a label
 *   print and the phone's pull (A1), the work order create, edit, status move and
 *   priority override, each of which becomes a proposal for a person to
 *   confirm (#572) or is saved under an Admin's grant (#573), the asset and
 *   location create and edit and a request's triage decision, the same way
 *   (#575), a meter reading, the same way (#1472), a new request, the same
 *   way (#1475), what an integration's own machine feed sends (#1735), and the
 *   MCP endpoint (#574).
 * - `person_only`: sign-in, a person's own account, devices, inbox and saved
 *   Backlog and PM compliance views, everything on their Home and Monitor,
 *   report editing and personal runs, chart Insights, their own requests, links,
 *   guests and requesters, managing people and agents, deciding a proposal,
 *   importing records and reading past imports, and the company's saved matches,
 *   which hold values from its files and decide what a later import writes,
 *   setting up webhooks and machine feeds,
 *   making, seeing and downloading a full export, what a restore left off,
 *   what moving outside writes to review would change (#1801),
 *   their first-week list,
 *   the figure Hum suggests to a person typing a work order's estimated cost,
 *   and what a person always does (AI rule 5): choosing or marking readiness checks,
 *   approving a document or safety procedure, and comments. Refused whatever
 *   the method or role.
 * - `not_yet`: every other write. A new write route is refused until it is
 *   added here by name.
 */
export type AgentCall = "read" | "write_allowed" | "person_only" | "not_yet";

/** Each write a key may make. The migration preview (#1801) accounts for every one, or doesn't compile. */
export const WRITES_ALLOWED = [
  // i18n-ignore: a route; a background export the agent then polls and downloads
  "POST /api/sites/:siteId/audit/exports",
  // i18n-ignore: a route
  "POST /api/sites/:siteId/labels",
  // i18n-ignore: a route; it reads the site's records, and its only writes are Hum's own (finalizing due conflicts)
  "POST /api/sync/pull",
  // i18n-ignore: route patterns
  ...([...workOrderMoveKinds, "hold", "resume"] as const).map(
    (kind) => `POST /api/work-orders/:id/${kind}` as const,
  ),
  // i18n-ignore: a route; with an agent's key it makes a proposal (#572)
  "POST /api/sites/:siteId/work-orders",
  // i18n-ignore: a route; with an agent's key it makes a proposal (#572)
  "PATCH /api/work-orders/:id",
  // i18n-ignore: a route; with an agent's key it makes a proposal (#572)
  "POST /api/work-orders/:id/priority",
  // i18n-ignore: a route; with an agent's key it makes a proposal or, under a grant, saves the asset (#575)
  "POST /api/sites/:siteId/assets",
  // i18n-ignore: a route; with an agent's key it makes a proposal or, under a grant, saves the change (#575)
  "PATCH /api/assets/:id",
  // i18n-ignore: a route; with an agent's key it makes a proposal or, under a grant, saves the location (#575)
  "POST /api/sites/:siteId/locations",
  // i18n-ignore: a route; with an agent's key it makes a proposal or, under a grant, saves the change (#575)
  "PATCH /api/locations/:id",
  // i18n-ignore: a route; with an agent's key it makes a proposal, or under a grant saves a merge or reject (#575)
  "POST /api/requests/:id/decision",
  // i18n-ignore: a route; with an agent's key it makes a proposal or, under a grant, saves the reading (#1472)
  "POST /api/sites/:siteId/meters/:id/readings",
  // i18n-ignore: a route; with an agent's key it makes a proposal or, under a grant, posts the comment (#1473)
  "POST /api/work-orders/:id/comments",
  // i18n-ignore: a route; with an agent's key it makes a proposal or, under a grant, edits its own comment (#1473)
  "PATCH /api/work-orders/:id/comments/:commentId",
  // i18n-ignore: a route; with an agent's key it withdraws its own comment (#1473)
  "POST /api/work-orders/:id/comments/:commentId/withdraw",
  // i18n-ignore: a route; with an agent's key it makes a proposal or, under a grant, sends the request to triage (#1475)
  "POST /api/sites/:siteId/requests",
  // i18n-ignore: a route; an integration sends its machine's events, once an Admin turned the feed on (#1735)
  "POST /api/sites/:siteId/machine-events/:feedId",
  // i18n-ignore: a route; an integration sends test events, which reach no record (#1735)
  "POST /api/sites/:siteId/machine-events/:feedId/test",
  // i18n-ignore: a route; an integration shows its sender is there, once an Admin turned the feed on (#1737)
  "POST /api/sites/:siteId/machine-events/:feedId/heartbeat",
  // i18n-ignore: a route; the MCP endpoint writes nothing itself, and each tool call inside it is judged here as its own /api call (#574)
  "POST /api/mcp",
] as const;
export type AllowedWrite = (typeof WRITES_ALLOWED)[number];
const ALLOWED: ReadonlySet<string> = new Set(WRITES_ALLOWED);

/**
 * Each place the server asks whether a key's write is covered by an Admin's
 * grant (`liveGrants`), and the grants that count there. The migration
 * preview (#1801) reads the same list.
 */
export const GRANT_CHECKS = {
  work_order_fields: ["planWorkOrders", "editWorkOrders", "overridePriority"],
  new_asset_or_location: ["editAssetsAndLocations"],
  asset_or_location_fields: ["editAssetsAndLocations"],
  triage: ["triageRequests"],
  work_order_status: ["moveWorkOrderStatus"],
  meter_reading: ["recordMeterReading"],
  new_request: ["sendAppRequest"],
  work_order_comment: ["commentOnWorkOrders"],
} as const satisfies Record<string, readonly GrantAction[]>;
export type GrantCheck = keyof typeof GRANT_CHECKS;

/**
 * The checks where a grant stops counting once an install reviews outside
 * writes (#1792), so the write waits for a person. Off on every install until
 * #1807.
 */
export const REVIEWED_CHECKS: ReadonlySet<GrantCheck> = new Set<GrantCheck>([
  "work_order_comment",
  "work_order_fields",
  "work_order_status",
  "new_asset_or_location",
  "asset_or_location_fields",
  "meter_reading",
  "new_request",
  "triage",
]);

/** Matched against the route pattern, whatever the method. */
const PERSON_ONLY_ROUTES: readonly RegExp[] = [
  /^\/api\/auth\//,
  /^\/api\/setup(?:\/|$)/,
  /^\/api\/session(?:\/|$)/,
  /^\/api\/links\//,
  /^\/api\/notifications(?:\/|$)/,
  /^\/api\/first-week(?:\/|$)/,
  /^\/api\/notification-settings$/,
  /^\/api\/push\/device$/,
  /^\/api\/full-exports(?:\/|$)/,
  /^\/api\/sites\/:siteId\/off-since-restore$/,
  /^\/api\/sites\/:siteId\/outside-write-preview$/,
  /^\/api\/sites\/:siteId\/fixed-reading-approvals(?:\/|$)/,
  /^\/api\/push\/wakes\//,
  /^\/api\/sync\/ended-guest$/,
  /^\/api\/guest\//,
  /^\/api\/requester\//,
  /^\/api\/public\/requests\/:token\/refusals$/,
  /^\/api\/sites\/:siteId\/my-requests(?:\/|$)/,
  /^\/api\/people\/:id\/(?:link|end-access|unlock|restore)$/,
  /^\/api\/sites\/:siteId\/agent-proposals$/,
  /^\/api\/sites\/:siteId\/(?:backlog|pm-compliance|report-overview)-views(?:\/|$)/,
  /^\/api\/sites\/:siteId\/import(?:s|-matches)(?:\/|$)/,
  /^\/api\/sites\/:siteId\/webhooks(?:\/|$)/,
  /^\/api\/sites\/:siteId\/machine-feeds(?:\/|$)/,
  /^\/api\/sites\/:siteId\/assets\/:id\/machine-signals$/,
  /^\/api\/sites\/:siteId\/home-(?:pins|report-pins|filters|widgets|layouts|layout-names|start|starting-layout)(?:\/|$)/,
  /^\/api\/sites\/:siteId\/monitor\//,
  /^\/api\/sites\/:siteId\/report(?:s|-drafts|-templates|-formulas|-combinations|-runs|-handovers|-snapshots|-library|-folders|-transfers|-activity|-trash)(?:\/|$)/,
  /^\/api\/sites\/:siteId\/pm-compliance\/(?:explanation|dismissal)$/,
  /^\/api\/work-orders\/:id\/estimated-cost-suggestion$/,
  // Who recorded each stop, for the person at the machine. An agent reads the
  // asset's current stop, and performance for the hours (#1734).
  /^\/api\/assets\/:id\/downtime$/,
  // Only a person approves, rejects or asks again (Approval rule 12).
  /^\/api\/sites\/:siteId\/work-order-approvals$/,
  /^\/api\/work-order-approvals\//,
  /^\/api\/work-orders\/:id\/submit-approval$/,
  /^\/api\/agent-proposals\/:id\/(?:confirm|reject|undo|undo-hold)$/,
];

/** Matched as `METHOD pattern`: person-only for these methods alone. */
const PERSON_ONLY_CALLS: readonly RegExp[] = [
  /^POST \/api\/people$/,
  /^POST \/api\/sites\/:siteId\/people\/invite$/,
  /^PUT \/api\/sites\/:siteId\/people\/:id\/email$/,
  /^POST \/api\/sites\/:siteId\/guests$/,
  /^(?:POST|PATCH|PUT|DELETE) \/api\/agents(?:\/|$)/,
  // A person always does this (AI rule 5).
  /^PUT \/api\/work-orders\/:id\/readiness\/:check$/,
  /^POST \/api\/work-orders\/:id\/readiness\/:check\/mark$/,
  /^POST \/api\/document-versions\/:id\/approve$/,
  /^POST \/api\/comments$/,
  /^POST \/api\/comments\/:id\/versions$/,
  // Who could give a part, for the Planner's own Fill shortage review (#1704).
  /^(?:GET|HEAD) \/api\/work-orders\/:id\/part-shortage-fills$/,
  // What fits an opening, for the Planner's own choice (#1705).
  /^(?:GET|HEAD) \/api\/sites\/:siteId\/weeks\/:weekStart\/ready-alternatives$/,
];

/** Allowed calls that change nothing for the caller, or carry an ID in each event, so they need no request ID (#1456). */
const NO_REQUEST_ID: ReadonlySet<string> = new Set([
  // i18n-ignore: a route
  "POST /api/sync/pull",
  // i18n-ignore: a route; each event carries its own ID, checked against its own feed (#1735)
  "POST /api/sites/:siteId/machine-events/:feedId",
  // i18n-ignore: a route; a test is never saved as an event
  "POST /api/sites/:siteId/machine-events/:feedId/test",
  // i18n-ignore: a route; a heartbeat sent again moves nothing, and each period carries its own ID (#1737)
  "POST /api/sites/:siteId/machine-events/:feedId/heartbeat",
  // i18n-ignore: a route; each tool call inside it carries its own
  "POST /api/mcp",
]);

/** Whether an allowed call is a write that must carry the caller's own request ID (API rule 5). */
export function needsRequestId(method: string, route: string): boolean {
  return (
    agentCall(method, route) === "write_allowed" &&
    !NO_REQUEST_ID.has(`${method.toUpperCase()} ${route}`)
  );
}

/** `route` is the matched pattern, or null when no route answers the path. */
export function agentCall(method: string, route: string | null): AgentCall {
  const verb = method.toUpperCase();
  const read = verb === "GET" || verb === "HEAD";
  if (route !== null) {
    if (
      read &&
      /^\/api\/sites\/:siteId\/reports(?:\/:id(?:\/numbers)?)?$/.test(route)
    )
      return "read";
    if (PERSON_ONLY_ROUTES.some((r) => r.test(route))) return "person_only";
    if (PERSON_ONLY_CALLS.some((r) => r.test(`${verb} ${route}`)))
      return "person_only";
    if (read) return "read";
    return ALLOWED.has(`${verb} ${route}`) ? "write_allowed" : "not_yet";
  }
  return read ? "read" : "not_yet";
}
