import { emailProblem } from "./auth.ts";
import { isObject, SessionViewError, str } from "./parse.ts";
import type { Emailing, IssuedLink, PersonAccess } from "./people.ts";
import { type Action, can, type Role } from "./roles.ts";
import { isDay } from "./schedule.ts";
import { nameProblem } from "./sites.ts";
import { type TitleBy, titleByOf } from "./words-by.ts";
import {
  type SaysApproval,
  workOrderApprovalOf,
} from "./work-order-approval.ts";
import {
  isWorkOrderStatus,
  type WorkOrderStatus,
} from "./work-order-lifecycle.ts";

/**
 * Contractor guests (#176; Assets rule 8): a kind of login, never a role. A
 * guest sees only the work orders assigned to them and logs time, photos and
 * close-out there, until the earlier of their end date and the Close of the
 * last work order assigned to them.
 */

export type LoginKind = "staff" | "guest";

/** Why a guest's access ended: Hum's two reasons, or a person ended it. */
export const GUEST_END_REASONS = [
  "end_date",
  "last_work_closed",
  "ended_by_person",
] as const;
export type GuestEndReason = (typeof GUEST_END_REASONS)[number];

export function isGuestEndReason(value: unknown): value is GuestEndReason {
  return GUEST_END_REASONS.some((r) => r === value);
}

/** A guest's access as their session view and person record carry it. */
export interface GuestAccess {
  site_id: string;
  /** YYYY-MM-DD: the last day of access, in the site's time zone. */
  ends_on: string;
}

/** A guest of a site, as the Assign people picker and People list show them. */
export interface SiteGuest {
  /** The person id, the one assignment uses. */
  id: string;
  name: string;
  access: PersonAccess;
  ends_on: string;
  /** Null while their access stands. */
  ended: { at: string; reason: GuestEndReason } | null;
}

/** One work order on a guest's Today, as `GET /api/guest/work-orders` answers it. */
export interface GuestWorkRow extends SaysApproval, TitleBy {
  id: string;
  code: string | null;
  title: string;
  status: WorkOrderStatus;
  priority: number;
  scheduled_day: string | null;
  /** The asset's name, or the place's when the work is on a place. */
  place: string;
}

/** `GET /api/guest/work-orders`: the work orders assigned to the guest, and nothing else. */
export interface GuestWork {
  work_orders: GuestWorkRow[];
}

export function parseGuestWork(body: unknown): GuestWork {
  if (!isObject(body) || !Array.isArray(body.work_orders))
    throw new SessionViewError("work_orders is not a list");
  return {
    work_orders: body.work_orders.map((row, i) => {
      if (!isObject(row))
        throw new SessionViewError(`work_orders[${i}] is not an object`);
      if (!isWorkOrderStatus(row.status) || typeof row.priority !== "number")
        throw new SessionViewError(`work_orders[${i}] does not read`);
      return {
        id: str(row.id, `work_orders[${i}].id`),
        code:
          row.code === null ? null : str(row.code, `work_orders[${i}].code`),
        title: str(row.title, `work_orders[${i}].title`),
        ...titleByOf(row),
        status: row.status,
        priority: row.priority,
        scheduled_day:
          row.scheduled_day === null
            ? null
            : str(row.scheduled_day, `work_orders[${i}].scheduled_day`),
        place: str(row.place, `work_orders[${i}].place`),
        ...(row.approval !== undefined && {
          approval: workOrderApprovalOf(row.approval),
        }),
      };
    }),
  };
}

/** `POST /api/sites/:siteId/guests`. */
export interface InviteGuestRequest {
  name: string;
  email: string;
  ends_on: string;
}

export type GuestField = "name" | "email" | "ends_on";
export type GuestProblem =
  | "blank"
  | "too_long"
  | "bad_email"
  | "bad_date"
  /** The end date is before today at the site. */
  | "date_passed";

/** What inviting a guest answers (201): the guest, and their invite link to copy once. */
export interface GuestInvited {
  guest: SiteGuest;
  link: IssuedLink;
  /** Null when the site has no mail service: copy the link instead (#413). */
  emailing: Emailing | null;
}

/** The `error` of every 4xx answer from the guests API. */
export type GuestError =
  | { error: "not_allowed" }
  | { error: "not_found" }
  | { error: "bad_request" }
  | { error: "invalid"; field: GuestField; problem: GuestProblem }
  /**
   * 409: the email belongs to someone already. `guest` only when they are a
   * guest of this site, to assign instead (one email, one person).
   */
  | { error: "email_taken"; guest?: SiteGuest }
  | { error: "signed_out" }
  | { error: "session_ended" };

/** The first problem with an invite, field by field, judged on the site's today. */
export function inviteGuestProblem(
  request: InviteGuestRequest,
  today: string,
): { field: GuestField; problem: GuestProblem } | null {
  const name = nameProblem(request.name);
  if (name === "blank" || name === "too_long")
    return { field: "name", problem: name };
  const email = emailProblem(request.email);
  if (email === "blank" || email === "bad_email")
    return { field: "email", problem: email };
  if (request.ends_on.trim() === "")
    return { field: "ends_on", problem: "blank" };
  if (!isDay(request.ends_on)) return { field: "ends_on", problem: "bad_date" };
  if (request.ends_on < today)
    return { field: "ends_on", problem: "date_passed" };
  return null;
}

/** The server's reading of an invite body, or null when it isn't one. */
export function parseInviteGuestRequest(
  body: unknown,
): InviteGuestRequest | null {
  if (!isObject(body)) return null;
  const { name, email, ends_on } = body;
  if (
    typeof name !== "string" ||
    typeof email !== "string" ||
    typeof ends_on !== "string"
  )
    return null;
  return { name, email, ends_on };
}

/**
 * What a guest may do on a work order assigned to them, and nowhere else:
 * read it, and the technician's row (log their own time, add photos and
 * recordings, enter the close-out, start and complete it), and comment on
 * it (Comments rule 2). The server's grant and the screens' are this one list.
 */
export const GUEST_WORK_ACTIONS: readonly Action[] = [
  "readSiteRecords",
  "startAndCompleteWork",
  "commentOnRecords",
];

/**
 * Whether a viewer may take `action` on a work order they can see: by one
 * of their roles, or as a guest on work assigned to them (#176).
 */
export function viewerMay(
  viewer: { roles: readonly Role[]; guest?: boolean },
  action: Action,
): boolean {
  return viewer.guest
    ? GUEST_WORK_ACTIONS.includes(action)
    : viewer.roles.some((r) => can(r, action));
}

/** Planner, Supervisor, Manager and Admin invite guests (PR #215). */
export function mayInviteGuest(roles: readonly Role[]): boolean {
  return roles.some((r) => can(r, "inviteContractorGuest"));
}

export function parseGuestAccess(value: unknown): GuestAccess | null {
  if (value === null || value === undefined) return null;
  if (!isObject(value)) throw new SessionViewError("guest is not an object");
  return {
    site_id: str(value.site_id, "guest.site_id"),
    ends_on: str(value.ends_on, "guest.ends_on"),
  };
}

function access(value: unknown): PersonAccess {
  if (value === "active" || value === "invited" || value === "ended")
    return value;
  throw new SessionViewError("access is not a person access");
}

export function parseSiteGuest(value: unknown): SiteGuest {
  if (!isObject(value)) throw new SessionViewError("guest is not an object");
  const ended = value.ended;
  if (ended !== null && !isObject(ended))
    throw new SessionViewError("guest.ended is not an object");
  if (ended && !isGuestEndReason(ended.reason))
    throw new SessionViewError("guest.ended.reason is not a reason");
  return {
    id: str(value.id, "guest.id"),
    name: str(value.name, "guest.name"),
    access: access(value.access),
    ends_on: str(value.ends_on, "guest.ends_on"),
    ended: ended
      ? {
          at: str(ended.at, "guest.ended.at"),
          reason: ended.reason as GuestEndReason,
        }
      : null,
  };
}

/** Reads `GET /api/sites/:siteId/guests`. */
export function parseSiteGuests(body: unknown): SiteGuest[] {
  if (!isObject(body) || !Array.isArray(body.guests))
    throw new SessionViewError("guests is not a list");
  return body.guests.map(parseSiteGuest);
}

export function parseGuestInvited(body: unknown): GuestInvited {
  if (!isObject(body) || !isObject(body.link))
    throw new SessionViewError("link is missing");
  const { kind, token, expires_at } = body.link;
  if (kind !== "invite") throw new SessionViewError("link is not an invite");
  return {
    guest: parseSiteGuest(body.guest),
    link: {
      kind,
      token: str(token, "link.token"),
      expires_at: str(expires_at, "link.expires_at"),
    },
    emailing: emailingOf(body.emailing),
  };
}

/** A server from before #413 sends no `emailing`. */
function emailingOf(value: unknown): Emailing | null {
  if (value === undefined || value === null) return null;
  if (!isObject(value)) throw new SessionViewError("emailing is not an object");
  return { to: str(value.to, "emailing.to") };
}

const GUEST_FIELDS: readonly GuestField[] = ["name", "email", "ends_on"];
const GUEST_PROBLEMS: readonly GuestProblem[] = [
  "blank",
  "too_long",
  "bad_email",
  "bad_date",
  "date_passed",
];

/** Reads a guests API 4xx body, or null when it isn't one of ours. */
export function parseGuestError(body: unknown): GuestError | null {
  if (!isObject(body) || typeof body.error !== "string") return null;
  switch (body.error) {
    case "not_allowed":
    case "not_found":
    case "bad_request":
    case "signed_out":
    case "session_ended":
      return { error: body.error };
    case "invalid":
      return GUEST_FIELDS.some((f) => f === body.field) &&
        GUEST_PROBLEMS.some((p) => p === body.problem)
        ? {
            error: "invalid",
            field: body.field as GuestField,
            problem: body.problem as GuestProblem,
          }
        : null;
    case "email_taken":
      return body.guest === undefined
        ? { error: "email_taken" }
        : { error: "email_taken", guest: parseSiteGuest(body.guest) };
    default:
      return null;
  }
}

/**
 * A work order as a guest assigned to it reads it: none of the other people
 * on it, so the guest's list holds only themselves (#176).
 */
export function guestView<
  T extends {
    lead_id: string | null;
    assignee_ids: string[];
    crew_id: string | null;
  },
>(order: T, guestId: string): T {
  return { ...order, lead_id: null, crew_id: null, assignee_ids: [guestId] };
}
