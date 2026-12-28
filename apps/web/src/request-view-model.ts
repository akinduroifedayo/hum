import {
  type CommentView,
  type EmailUpdates,
  isLocked,
  mayHere,
  type RequestRaisedBy,
  type Session,
  type SitePerson,
  type SiteRequest,
  siteClock,
  siteDayTime,
  type WorkOrder,
} from "@hum/session";
import { requestViewCopy as words } from "./request-view-copy.ts";
import type { TriageFailure } from "./triage-api.ts";
import { triageCopy } from "./triage-copy.ts";
import {
  ago,
  openWorkOn,
  placeName,
  type TriageAsset,
  type TriagePlace,
} from "./triage-model.ts";
import { codeOf } from "./work-orders-model.ts";

/**
 * The read-only request page (DESIGN.md "Read-only request view (#706)"):
 * plain logic, no browser. A site reader who doesn't triage reads a request
 * and its internal thread; Planners keep Request Triage.
 */

/**
 * Where a request link opens, judged at the site it opens at: Request Triage
 * for a Planner the shell gives the workbench, this page for any other site
 * reader, the refusal (S5) for a Guest, a Requester or anyone who may not
 * read the site.
 */
export function requestRoute(
  session: Session,
  hasTriage: boolean,
): "triage" | "view" | "refused" {
  if (session.guest || !mayHere(session, "readSiteRecords")) return "refused";
  if (hasTriage && mayHere(session, "triageRequests")) return "triage";
  return "view";
}

/** The head note: a Viewer reads; everyone else who reads may comment. */
export function headNote(session: Session): string {
  return mayHere(session, "commentOnRecords")
    ? words.readAndComment
    : words.readOnly;
}

/** `Drive Motor M-304`, or the place's name for a request with no asset. */
export function subjectName(
  request: Pick<SiteRequest, "asset_id" | "location_id">,
  assets: ReadonlyMap<string, TriageAsset>,
  places: ReadonlyMap<string, TriagePlace>,
): string {
  const asset = request.asset_id ? assets.get(request.asset_id) : undefined;
  return asset?.name ?? places.get(request.location_id)?.name ?? "—";
}

/** `Request · Drive Motor M-304 · 07:38`: the back link after `Notifications /`. */
export function crumbLabel(
  request: SiteRequest,
  assets: ReadonlyMap<string, TriageAsset>,
  places: ReadonlyMap<string, TriagePlace>,
  timeZone: string,
): string {
  return words.crumb(
    subjectName(request, assets, places),
    siteClock(request.created_at, timeZone),
  );
}

/** An anonymous sender is `request:<id>` in Hum and null on the wire. */
const signedIn = (createdBy: string | null): boolean =>
  createdBy !== null && !createdBy.startsWith("request:");

/** `From the QR label on M-304 · no account`. */
export function sourceLine(
  request: SiteRequest,
  assets: ReadonlyMap<string, TriageAsset>,
  places: ReadonlyMap<string, TriagePlace>,
): string {
  const place = placeName(request, assets, places);
  return signedIn(request.created_by)
    ? words.fromLabelSignedIn(place)
    : words.fromLabelNoAccount(place);
}

/**
 * After the name of the agent or integration that raised a request (#1475):
 * `Tue 23 Dec, 07:52 · confirmed by Lena Okafor`, or the time alone when it
 * was sent under a grant.
 */
export function raisedLine(
  raisedBy: RequestRaisedBy,
  createdAt: string,
  timeZone: string,
): string {
  const { confirmed_by_name: name, edited } = raisedBy;
  const at = siteDayTime(createdAt, timeZone);
  if (!name) return at;
  return `${at} · ${edited ? words.raisedEdited(name) : words.raisedConfirmed(name)}`;
}

/**
 * What follows the state: `Last updated 07:44` when the request shown may be
 * old, else how long it has waited. A decided request needs neither.
 */
export function stateLine(
  request: Pick<SiteRequest, "state" | "created_at">,
  staleSince: string | null,
  now: Date,
  timeZone: string,
): string | null {
  if (staleSince !== null)
    return triageCopy.lastUpdated(siteClock(staleSince, timeZone));
  if (request.state !== "sent") return null;
  return triageCopy.waitingSince(
    siteDayTime(request.created_at, timeZone),
    ago(request.created_at, now),
  );
}

/** `By Priya Nair · Tue 23 Dec, 07:52`: who decided and when, beside the state. */
export function decidedBy(
  request: Pick<SiteRequest, "decided_by_name" | "decided_at">,
  timeZone: string,
): string {
  return words.decidedBy(
    request.decided_by_name ?? "—",
    request.decided_at ? siteDayTime(request.decided_at, timeZone) : "—",
  );
}

/**
 * `Line 3 · Packaging Hall`: the place, then the places it sits in. A deep
 * path keeps the place, its parent and the top, cut in the middle (DESIGN.md
 * *Long text*).
 */
export function placeLine(
  locationId: string,
  places: ReadonlyMap<string, TriagePlace>,
  max = 4,
): string {
  const place = places.get(locationId);
  if (!place) return "—";
  const parents = place.path ? place.path.split(" › ").reverse() : [];
  const line = [place.name, ...parents];
  if (line.length <= max) return line.join(" · ");
  return [...line.slice(0, max - 2), "…", ...line.slice(-1)].join(" · ");
}

export function emailLine(updates: EmailUpdates | undefined): string | null {
  if (updates === undefined) return null;
  if (updates === "on") return words.emailOn;
  return updates === "stopped" ? words.emailStopped : words.emailNone;
}

export function saysNothingSent(
  updates: EmailUpdates | undefined,
  raisedBy?: RequestRaisedBy,
): boolean {
  // A program has no link to follow its request on (#1475).
  return !raisedBy && (updates === undefined || updates === "none");
}

export function seesRequesterAddress(session: Session): boolean {
  return mayHere(session, "editSites");
}

export function leftAddress(updates: EmailUpdates | undefined): boolean {
  return updates !== undefined && updates !== "none";
}

type Photo = SiteRequest["photos"][number];

/** `2 photos · click to open full size`, only when at least one can open. */
export function photoCaption(
  photos: readonly Photo[],
  narrow: boolean,
): string | null {
  if (!photos.some((p) => p.verified_at)) return null;
  return narrow
    ? words.photoCaptionTap(photos.length)
    : words.photoCaption(photos.length);
}

/** The site's planners by name: live, with the Planner role, never a guest. */
export function plannersHere(people: readonly SitePerson[]): string[] {
  return people
    .filter((p) => p.active && !p.guest && p.roles.includes("Planner"))
    .map((p) => p.name);
}

/** A place request's open work: the place's own work orders, not its assets'. */
function openWorkAt(
  orders: readonly WorkOrder[],
  request: Pick<SiteRequest, "asset_id" | "location_id">,
): WorkOrder[] {
  if (request.asset_id) return openWorkOn(orders, request.asset_id);
  return orders
    .filter(
      (w) =>
        w.asset_id === null &&
        w.location_id === request.location_id &&
        !isLocked(w.status),
    )
    .sort(
      (a, b) =>
        a.priority - b.priority || a.created_at.localeCompare(b.created_at),
    );
}

export type RequestCard =
  /** Sent: `Where it stands`. */
  | { kind: "stands"; place: string; open: WorkOrder[] }
  /**
   * Approved or merged: `Where it went`. `order` is null when the reader
   * can't open it (not in the site's list), and it stays as text.
   */
  | {
      kind: "went";
      place: string;
      order: WorkOrder | null;
      code: string;
      also: WorkOrder[];
    }
  /** Rejected: the read-only `Reason the requester sees`. */
  | { kind: "rejected"; reason: string };

export function requestCard(
  request: SiteRequest,
  orders: readonly WorkOrder[],
  assets: ReadonlyMap<string, TriageAsset>,
  places: ReadonlyMap<string, TriagePlace>,
): RequestCard {
  if (request.state === "rejected")
    return { kind: "rejected", reason: request.reject_reason ?? "" };
  const place = subjectName(request, assets, places);
  const open = openWorkAt(orders, request);
  if (request.state === "sent") return { kind: "stands", place, open };
  const order = orders.find((w) => w.id === request.work_order_id) ?? null;
  return {
    kind: "went",
    place,
    order,
    code: order ? codeOf(order) : "—",
    also: open.filter((w) => w.id !== request.work_order_id),
  };
}

/** What the receiving work order shows of the request (#147 Approve, #410 Carry-over). */
export function carryOver(
  photos: readonly Photo[],
  hasComments: boolean,
): string | null {
  if (photos.length > 0 && hasComments)
    return words.carryPhotoAndComments(photos.length);
  if (photos.length > 0) return words.carryPhotos(photos.length);
  return hasComments ? words.carryComments : null;
}

/** The line under the composer: who sees a comment, and where it carries. */
export function requestHelper(
  request: Pick<SiteRequest, "state">,
  code: string | null,
  place: string,
): string {
  return code && (request.state === "approved" || request.state === "merged")
    ? words.helperCarried(code, place)
    : words.helper;
}

/**
 * The comment a mention lands on: live, and still mentioning the reader or
 * one of their crews. Anything else opens the page at the top.
 */
export function mentionTarget(
  comments: readonly CommentView[],
  commentId: string | null,
  personId: string,
  crewIds: readonly string[],
): CommentView | null {
  if (!commentId) return null;
  const comment = comments.find((c) => c.id === commentId);
  if (!comment || comment.withdrawn) return null;
  const mentionsMe = comment.mentions.some((m) =>
    m.kind === "person" ? m.id === personId : crewIds.includes(m.id),
  );
  return mentionsMe ? comment : null;
}

/**
 * An email link's notification that didn't come back: one that points to
 * nothing, or that the person may no longer read, is S5 like any refusal, so
 * links can't be probed; no connection is S3's nothing-loaded state; anything
 * else is S2, whose `Try again` repeats the whole open.
 */
export function emailOpenState(failure: {
  error: string;
}): "refused" | "offline" | "failed" {
  if (failure.error === "not_found" || failure.error === "no_inbox")
    return "refused";
  return failure.error === "no_connection" ? "offline" : "failed";
}

/** #147's third-failure line shows from the third load in a row that failed. */
export const STILL_FAILING_AFTER = 3;

/** The line under S2's body after 3 failures; the narrow layout has no status bar to point to. */
export function stillFailingLine(
  failures: number,
  narrow: boolean,
): string | null {
  if (failures < STILL_FAILING_AFTER) return null;
  return narrow ? words.stillFailingNarrow : triageCopy.stillFailing;
}

/** The crews a person is in, so a crew mention lands for its members. */
export function crewsWith(
  crews: readonly { id: string; member_ids: readonly string[] }[],
  personId: string,
): string[] {
  return crews.filter((c) => c.member_ids.includes(personId)).map((c) => c.id);
}

export type RequestViewState =
  | { kind: "loading" }
  /** S5: unknown, another site's, or a site the person may not read. */
  | { kind: "refused" }
  /** S3 with nothing loaded: no `Try again`, loads by itself on reconnect. */
  | { kind: "offline" }
  /**
   * S2: only the error shows ("Nothing old is shown in its place"). `kept` is
   * the request that was on screen, kept out of sight so a typed draft stays.
   */
  | { kind: "failed"; kept: { request: SiteRequest; at: string } | null }
  /** `stale` with no connection: the S3 note and `Last updated`. */
  | { kind: "shown"; request: SiteRequest; at: string; stale: boolean };

export function requestViewState({
  list,
  failure,
  online,
  requestId,
}: {
  list: { requests: readonly SiteRequest[]; at: string } | null;
  failure: TriageFailure | null;
  online: boolean;
  requestId: string | null;
}): RequestViewState {
  if (
    failure &&
    (failure.error === "not_found" || failure.error === "role_refused")
  )
    return { kind: "refused" };
  const offline = !online || failure?.error === "no_connection";
  if (list) {
    const request = requestId
      ? list.requests.find((r) => r.id === requestId)
      : undefined;
    if (!request) return { kind: "refused" };
    if (failure && !offline)
      return { kind: "failed", kept: { request, at: list.at } };
    return { kind: "shown", request, at: list.at, stale: offline };
  }
  if (failure)
    return offline ? { kind: "offline" } : { kind: "failed", kept: null };
  return { kind: "loading" };
}
