import type { AgentKind } from "./agents.ts";
import {
  type PublicAssetPicture,
  publicAssetPictureOf,
} from "./asset-picture.ts";
import { isLabelKind, isRecordId, type LabelKind } from "./labels.ts";
import { MAX_MEDIA_PART_BYTES, MIN_MEDIA_PART_BYTES } from "./media.ts";
import { isObject, SessionViewError, str } from "./parse.ts";
import {
  isWorkOrderStatus,
  type WorkOrderStatus,
} from "./work-order-lifecycle.ts";

/**
 * Requests by QR (#167, WO rule 3, Roles rule 7). Anyone who scans a label
 * reports a problem with photos and follows it from a link. A request is its
 * own record; a planner approves, merges or rejects it later (#168).
 */

export const requestStates = [
  "sent",
  "approved",
  "merged",
  "rejected",
] as const;
/** What the requester sees (GLOSSARY "Request state"). */
export type RequestState = (typeof requestStates)[number];

export function isRequestState(value: unknown): value is RequestState {
  return (requestStates as readonly unknown[]).includes(value);
}

/** The most a person may write in `What's wrong?`, after trimming. */
export const MAX_REQUEST_TEXT = 2000;

// Site settings (Roles rule 7) ------------------------------------------------

/** What a site asks of a request; an Admin changes them through the sites API. */
export interface SiteRequestSettings {
  request_sign_in_required: boolean;
  /** Requests an hour from one label. */
  request_limit_per_code: number;
  /** Requests an hour from one device. */
  request_limit_per_device: number;
  request_photo_limit: number;
}

export const DEFAULT_SITE_REQUESTS: SiteRequestSettings = {
  request_sign_in_required: false,
  request_limit_per_code: 10,
  request_limit_per_device: 5,
  request_photo_limit: 5,
};

export const SITE_REQUEST_FIELDS = [
  "request_sign_in_required",
  "request_limit_per_code",
  "request_limit_per_device",
  "request_photo_limit",
] as const;
export type SiteRequestField = (typeof SITE_REQUEST_FIELDS)[number];

/** Each limit's allowed range, the same as the database's checks. */
export const REQUEST_LIMIT_RANGE: Record<
  Exclude<SiteRequestField, "request_sign_in_required">,
  { min: number; max: number }
> = {
  request_limit_per_code: { min: 1, max: 1000 },
  request_limit_per_device: { min: 1, max: 1000 },
  request_photo_limit: { min: 1, max: 20 },
};

export type SiteRequestProblem = "bad_switch" | "bad_limit";

const whole = (v: unknown): number | null =>
  typeof v === "number" && Number.isSafeInteger(v) ? v : null;

/** A site's request settings from its sync row or API answer; defaults where missing. */
export function siteRequestsOf(row: unknown): SiteRequestSettings {
  if (!isObject(row)) return DEFAULT_SITE_REQUESTS;
  const limit = (field: keyof typeof REQUEST_LIMIT_RANGE) => {
    const n = whole(row[field]);
    const { min, max } = REQUEST_LIMIT_RANGE[field];
    return n !== null && n >= min && n <= max
      ? n
      : DEFAULT_SITE_REQUESTS[field];
  };
  return {
    request_sign_in_required: row.request_sign_in_required === true,
    request_limit_per_code: limit("request_limit_per_code"),
    request_limit_per_device: limit("request_limit_per_device"),
    request_photo_limit: limit("request_photo_limit"),
  };
}

/** Reads the request settings a site edit sends, or the first malformed one. */
export function siteRequestChangesOf(
  body: Record<string, unknown>,
):
  | Partial<SiteRequestSettings>
  | { field: SiteRequestField; problem: SiteRequestProblem } {
  const out: Partial<SiteRequestSettings> = {};
  if ("request_sign_in_required" in body) {
    if (typeof body.request_sign_in_required !== "boolean")
      return { field: "request_sign_in_required", problem: "bad_switch" };
    out.request_sign_in_required = body.request_sign_in_required;
  }
  for (const field of Object.keys(REQUEST_LIMIT_RANGE) as Array<
    keyof typeof REQUEST_LIMIT_RANGE
  >) {
    if (!(field in body)) continue;
    const n = whole(body[field]);
    const { min, max } = REQUEST_LIMIT_RANGE[field];
    if (n === null || n < min || n > max)
      return { field, problem: "bad_limit" };
    out[field] = n;
  }
  return out;
}

// Links -----------------------------------------------------------------------

/** The opaque part of a request link: 22 base64url characters (128 bits). */
const TOKEN = /^[A-Za-z0-9_-]{22}$/;

export function isRequestToken(value: unknown): value is string {
  return typeof value === "string" && TOKEN.test(value);
}

export const REQUEST_PATH_PREFIX = "/r/";

/** The status page hash that opens its `Stop emails` card. */
export const STOP_EMAILS_HASH = "#stop-emails";

/** `<server>/r/<token>`: the link a requester keeps. `server` has no trailing slash. */
export function requestLink(server: string, token: string): string {
  return `${server}${REQUEST_PATH_PREFIX}${token}`;
}

/** The token in a path like `/r/<token>`; null for anything else. */
export function requestTokenFromPath(path: string): string | null {
  if (!path.startsWith(REQUEST_PATH_PREFIX)) return null;
  const token = path.slice(REQUEST_PATH_PREFIX.length).replace(/\/$/, "");
  return isRequestToken(token) ? token : null;
}

// The public form ---------------------------------------------------------------

/** All the public form says about a label's record. */
export interface RequestPlace {
  kind: LabelKind;
  name: string;
  code: string;
  /** The names above it, outermost first: locations, then parent assets. */
  path: string[];
  /** An asset label's picture (#298): its main photo, its type's icon or none. */
  picture?: PublicAssetPicture;
}

/** What the open form shows: the site's name, the record, and the photo limit. */
export interface RequestForm {
  site: string;
  place: RequestPlace;
  photo_limit: number;
  /** The site has a mail service, so the form offers `Email for updates` (#288). */
  emails: boolean;
}

/**
 * `GET /api/public/labels/:token`: what opening a label comes to.
 * - `open`: a signed-in person who reads the site's records; open the record.
 * - `form`: the public request form.
 * - `paused`: an Admin paused this label (`146-14`).
 * - `label_limit`: the label had the site's limit in the last hour (`146-15`).
 * - `sign_in_required`: the site takes requests only from its people (`146-13`).
 * - `no_access`: signed in, not one of that site's people, and the site takes
 *   requests only from them (`146-18`); names nothing.
 * - `unknown`: Hum doesn't know this label (`146-19`).
 */
export type PublicLabel =
  | { outcome: "open" }
  | { outcome: "form"; form: RequestForm; allows_anonymous: boolean }
  | { outcome: "paused"; form: RequestForm }
  | {
      outcome: "label_limit";
      form: RequestForm;
      limit: number;
      /** When the oldest counted request turns an hour old (ISO 8601). */
      free_at: string;
    }
  | { outcome: "sign_in_required" }
  | { outcome: "no_access" }
  | { outcome: "unknown" };

function placeOf(body: unknown, path: string): RequestPlace {
  if (!isObject(body) || !isLabelKind(body.kind) || !Array.isArray(body.path))
    throw new SessionViewError(`${path} is not a place`);
  return {
    kind: body.kind,
    name: str(body.name, `${path}.name`),
    code: str(body.code, `${path}.code`),
    path: body.path.map((p, i) => str(p, `${path}.path[${i}]`)),
    ...(body.picture !== undefined
      ? { picture: publicAssetPictureOf(body.picture) }
      : {}),
  };
}

function count(value: unknown, path: string): number {
  const n = whole(value);
  if (n === null || n < 0) throw new SessionViewError(`${path} is not a count`);
  return n;
}

function time(value: unknown, path: string): string {
  const text = str(value, path);
  if (Number.isNaN(Date.parse(text)))
    throw new SessionViewError(`${path} is not a time`);
  return text;
}

function formOf(body: unknown): RequestForm {
  if (!isObject(body)) throw new SessionViewError("form is not an object");
  return {
    site: str(body.site, "form.site"),
    place: placeOf(body.place, "form.place"),
    photo_limit: count(body.photo_limit, "form.photo_limit"),
    emails: body.emails === true,
  };
}

export function parsePublicLabel(body: unknown): PublicLabel {
  if (!isObject(body)) throw new SessionViewError("label is not an object");
  switch (body.outcome) {
    case "open":
    case "sign_in_required":
    case "no_access":
    case "unknown":
      return { outcome: body.outcome };
    case "form":
      return {
        outcome: "form",
        form: formOf(body.form),
        allows_anonymous: body.allows_anonymous === true,
      };
    case "paused":
      return { outcome: body.outcome, form: formOf(body.form) };
    case "label_limit":
      return {
        outcome: "label_limit",
        form: formOf(body.form),
        limit: count(body.limit, "limit"),
        free_at: time(body.free_at, "free_at"),
      };
    default:
      throw new SessionViewError("label.outcome is not one we know");
  }
}

// Sending -----------------------------------------------------------------------

/** One photo a request carries: its details now, its bytes in parts after. */
export interface RequestPhotoInput {
  /** Made by the sender, like the request's own id. */
  id: string;
  byte_size: number;
  part_size: number;
  /** Lower-case hex SHA-256 of the parts' raw SHA-256s, in order (#160). */
  digest: string;
}

/** `POST /api/public/requests`. */
export interface NewRequest {
  id: string;
  /** The label token from `/q/<token>`. */
  label: string;
  description: string;
  photos: RequestPhotoInput[];
  /** Where updates go (#288), trimmed; absent when left blank. */
  email?: string;
}

export type NewRequestField =
  | "id"
  | "label"
  | "description"
  | "photos"
  | "email";
export type NewRequestProblem =
  | "bad_id"
  | "bad_label"
  | "blank"
  | "too_long"
  | "bad_photo"
  | "bad_email";

const DIGEST = /^[0-9a-f]{64}$/;

/** The longest address a mail server takes (RFC 5321). */
export const MAX_REQUEST_EMAIL = 254;
const EMAIL = /^[^\s@\p{Cc}]+@[^\s@\p{Cc}]+\.[^\s@\p{Cc}]+$/u;

/**
 * An `Email for updates` entry as Hum keeps it: trimmed, null when blank, or
 * `bad_email` when it isn't one address of at most MAX_REQUEST_EMAIL characters.
 */
export function requestEmailOf(text: string): string | null | "bad_email" {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  return trimmed.length <= MAX_REQUEST_EMAIL && EMAIL.test(trimmed)
    ? trimmed
    : "bad_email";
}

/**
 * Why a request's text can't be kept, or null: trimmed, it is 1 to
 * MAX_REQUEST_TEXT characters with no NUL. The form, a send and a sender's
 * later edit (#304) all judge it so.
 */
export function requestDescriptionProblem(
  text: string,
): "blank" | "too_long" | null {
  if (text.includes("\0")) return "blank";
  const trimmed = text.trim();
  if (trimmed === "") return "blank";
  return trimmed.length > MAX_REQUEST_TEXT ? "too_long" : null;
}

/**
 * Reads a create's body at the boundary: ids are UUIDs, the text is trimmed
 * and 1 to MAX_REQUEST_TEXT characters, photos are well formed. The photo
 * count and size limits are the site's, so the server checks those next.
 */
export function parseNewRequest(
  body: unknown,
):
  | NewRequest
  | { error: "invalid"; field: NewRequestField; problem: NewRequestProblem } {
  const bad = (field: NewRequestField, problem: NewRequestProblem) =>
    ({ error: "invalid", field, problem }) as const;
  if (!isObject(body)) return bad("id", "bad_id");
  const keys = ["id", "label", "description", "photos", "email"];
  if (Object.keys(body).some((k) => !keys.includes(k)))
    return bad("id", "bad_id");
  const id = typeof body.id === "string" ? body.id.toLowerCase() : null;
  if (!isRecordId(id)) return bad("id", "bad_id");
  if (typeof body.label !== "string" || body.label.length > 64)
    return bad("label", "bad_label");
  if (typeof body.description !== "string" || body.description.includes("\0"))
    return bad("description", "blank");
  const description = body.description.trim();
  if (description === "") return bad("description", "blank");
  if (description.length > MAX_REQUEST_TEXT)
    return bad("description", "too_long");
  if (!Array.isArray(body.photos) || body.photos.length > 100)
    return bad("photos", "bad_photo");
  const photos: RequestPhotoInput[] = [];
  for (const photo of body.photos) {
    if (!isObject(photo)) return bad("photos", "bad_photo");
    const photoId =
      typeof photo.id === "string" ? photo.id.toLowerCase() : null;
    const byteSize = whole(photo.byte_size);
    const partSize = whole(photo.part_size);
    if (
      !isRecordId(photoId) ||
      photoId === id ||
      photos.some((p) => p.id === photoId) ||
      byteSize === null ||
      byteSize <= 0 ||
      partSize === null ||
      partSize < MIN_MEDIA_PART_BYTES ||
      partSize > MAX_MEDIA_PART_BYTES ||
      typeof photo.digest !== "string" ||
      !DIGEST.test(photo.digest)
    )
      return bad("photos", "bad_photo");
    photos.push({
      id: photoId,
      byte_size: byteSize,
      part_size: partSize,
      digest: photo.digest,
    });
  }
  let email: string | null = null;
  if (body.email !== undefined && body.email !== null) {
    if (typeof body.email !== "string") return bad("email", "bad_email");
    const read = requestEmailOf(body.email);
    if (read === "bad_email") return bad("email", "bad_email");
    email = read;
  }
  return {
    id,
    label: body.label,
    description,
    photos,
    ...(email !== null ? { email } : {}),
  };
}

/** What a sent request answers: its token, and the parts Hum holds of each photo. */
export interface RequestSent {
  token: string;
  photos: { id: string; received: number[]; verified_at: string | null }[];
}

export function parseRequestSent(body: unknown): RequestSent {
  if (!isObject(body) || !Array.isArray(body.photos))
    throw new SessionViewError("sent is not an object");
  const token = str(body.token, "token");
  if (!isRequestToken(token)) throw new SessionViewError("token is malformed");
  return {
    token,
    photos: body.photos.map((p, i) => {
      if (!isObject(p) || !Array.isArray(p.received))
        throw new SessionViewError(`photos[${i}] is not a photo`);
      return {
        id: str(p.id, `photos[${i}].id`),
        received: p.received.map((n, j) =>
          count(n, `photos[${i}].received[${j}]`),
        ),
        verified_at:
          p.verified_at === null
            ? null
            : time(p.verified_at, `photos[${i}].verified_at`),
      };
    }),
  };
}

/**
 * Why a send was refused. The limits carry the site's number and when the
 * label, device or address can send again; the draft stays on screen.
 */
export type RequestSendError =
  | { error: "invalid"; field: NewRequestField; problem: NewRequestProblem }
  | { error: "unknown" }
  | { error: "paused" }
  | { error: "sign_in_required" }
  | { error: "no_access" }
  | { error: "label_limit"; limit: number; free_at: string }
  | { error: "device_limit"; limit: number; free_at: string }
  /** The fixed backstop per address and site; not a site setting. */
  | { error: "network_limit"; free_at: string }
  | { error: "too_many_photos"; limit: number }
  | { error: "file_too_large"; max_file_bytes: number }
  /** The id is another request's: the sender makes a new id. */
  | { error: "request_id_taken" };

export function parseRequestSendError(body: unknown): RequestSendError | null {
  if (!isObject(body) || typeof body.error !== "string") return null;
  try {
    switch (body.error) {
      case "unknown":
      case "paused":
      case "sign_in_required":
      case "no_access":
      case "request_id_taken":
        return { error: body.error };
      case "invalid":
        return typeof body.field === "string" &&
          typeof body.problem === "string"
          ? {
              error: "invalid",
              field: body.field as NewRequestField,
              problem: body.problem as NewRequestProblem,
            }
          : null;
      case "label_limit":
      case "device_limit":
        return {
          error: body.error,
          limit: count(body.limit, "limit"),
          free_at: time(body.free_at, "free_at"),
        };
      case "network_limit":
        return {
          error: "network_limit",
          free_at: time(body.free_at, "free_at"),
        };
      case "too_many_photos":
        return { error: "too_many_photos", limit: count(body.limit, "limit") };
      case "file_too_large":
        return {
          error: "file_too_large",
          max_file_bytes: count(body.max_file_bytes, "max_file_bytes"),
        };
      default:
        return null;
    }
  } catch {
    return null;
  }
}

// Following -----------------------------------------------------------------------

/**
 * Whether a public requester gets email (#288): `on`, `stopped` from their
 * status page, or `none` when they left no address. Never the address.
 */
export type EmailUpdates = "on" | "stopped" | "none";

export function isEmailUpdates(value: unknown): value is EmailUpdates {
  return value === "on" || value === "stopped" || value === "none";
}

/**
 * What a decided request says. After approval or merge, the work order's
 * status (Q9); never its names, time worked or parts.
 */
export type RequestDecision =
  | { state: "sent" }
  | {
      state: "approved" | "merged";
      decided_at: string;
      work_order_status: WorkOrderStatus;
    }
  | { state: "rejected"; decided_at: string; reason: string };

/** A Planner's message to the requester (Comments rule 8), without who wrote it. */
export interface RequestMessage {
  id: string;
  body: string;
  sent_at: string;
  edited: boolean;
}

/** `GET /api/public/requests/:token`: the requester's own request, nothing else. */
export interface RequestStatus {
  site: { name: string; time_zone: string };
  place: RequestPlace;
  /** The label it came from, for `Still happening? Report it again`. */
  label: string;
  description: string;
  sent_at: string;
  photos: { id: string; verified: boolean }[];
  decision: RequestDecision;
  messages?: RequestMessage[];
  /** Read from the request's own address row, so a stop link works after the mail service goes. */
  email_updates: EmailUpdates;
}

function decisionOf(body: unknown): RequestDecision {
  if (!isObject(body) || !isRequestState(body.state))
    throw new SessionViewError("decision is not a request state");
  switch (body.state) {
    case "sent":
      return { state: "sent" };
    case "rejected":
      return {
        state: "rejected",
        decided_at: time(body.decided_at, "decision.decided_at"),
        reason: str(body.reason, "decision.reason"),
      };
    default: {
      if (!isWorkOrderStatus(body.work_order_status))
        throw new SessionViewError("decision.work_order_status is unknown");
      return {
        state: body.state,
        decided_at: time(body.decided_at, "decision.decided_at"),
        work_order_status: body.work_order_status,
      };
    }
  }
}

function sentPhotosOf(photos: unknown[]): RequestStatus["photos"] {
  return photos.map((p, i) => {
    if (!isObject(p) || typeof p.verified !== "boolean")
      throw new SessionViewError(`photos[${i}] is not a photo`);
    return { id: str(p.id, `photos[${i}].id`), verified: p.verified };
  });
}

function messagesOf(messages: unknown[]): RequestMessage[] {
  return messages.map((message, i) => {
    if (!isObject(message) || typeof message.edited !== "boolean")
      throw new SessionViewError(`messages[${i}] is not a message`);
    return {
      id: str(message.id, `messages[${i}].id`),
      body: str(message.body, `messages[${i}].body`),
      sent_at: time(message.sent_at, `messages[${i}].sent_at`),
      edited: message.edited,
    };
  });
}

export function parseRequestStatus(body: unknown): RequestStatus {
  if (!isObject(body) || !isObject(body.site) || !Array.isArray(body.photos))
    throw new SessionViewError("status is not an object");
  return {
    site: {
      name: str(body.site.name, "site.name"),
      time_zone: str(body.site.time_zone, "site.time_zone"),
    },
    place: placeOf(body.place, "place"),
    label: str(body.label, "label"),
    description: str(body.description, "description"),
    sent_at: time(body.sent_at, "sent_at"),
    photos: sentPhotosOf(body.photos),
    decision: decisionOf(body.decision),
    messages: Array.isArray(body.messages) ? messagesOf(body.messages) : [],
    email_updates: isEmailUpdates(body.email_updates)
      ? body.email_updates
      : "none",
  };
}

/** `POST /api/public/requests/:token/stop-emails`: the state after. */
export function parseStopEmails(body: unknown): EmailUpdates {
  if (!isObject(body) || !isEmailUpdates(body.email_updates))
    throw new SessionViewError("stop is not an email state");
  return body.email_updates;
}

/** As the status page's decision, with a null status when the work order is gone. */
export type MyRequestDecision =
  | Exclude<RequestDecision, { state: "approved" | "merged" }>
  | {
      state: "approved" | "merged";
      decided_at: string;
      work_order_status: WorkOrderStatus | null;
    };

export interface MyRequest {
  id: string;
  place: Pick<RequestPlace, "kind" | "name" | "code">;
  /** The label it came from, to report the same place again. */
  label: string;
  description: string;
  sent_at: string;
  photos: { id: string; verified: boolean }[];
  messages: RequestMessage[];
  decision: MyRequestDecision;
  /** One id for the decision and for each message's current words, for unread marks. */
  updates: string[];
}

/**
 * `GET /api/sites/:siteId/my-requests` (#1309): the signed-in Requester's own
 * requests, newest first. Never the work order, who decided or a private note.
 */
export interface MyRequests {
  site_id: string;
  /** Whether they may send a request in Hum here now (Roles rule 7). */
  may_report: boolean;
  requests: MyRequest[];
}

function myDecisionOf(body: unknown): MyRequestDecision {
  return isObject(body) &&
    (body.state === "approved" || body.state === "merged") &&
    body.work_order_status === null
    ? {
        state: body.state,
        decided_at: time(body.decided_at, "decision.decided_at"),
        work_order_status: null,
      }
    : decisionOf(body);
}

export function parseMyRequests(body: unknown, site: string): MyRequests {
  if (
    !isObject(body) ||
    body.site_id !== site ||
    typeof body.may_report !== "boolean" ||
    !Array.isArray(body.requests)
  )
    throw new SessionViewError("requests are not this site's list");
  return {
    site_id: site,
    may_report: body.may_report,
    requests: body.requests.map((r, i) => {
      if (
        !isObject(r) ||
        !isObject(r.place) ||
        !isLabelKind(r.place.kind) ||
        !Array.isArray(r.photos) ||
        !Array.isArray(r.messages) ||
        !Array.isArray(r.updates)
      )
        throw new SessionViewError(`requests[${i}] is not a request`);
      return {
        id: str(r.id, `requests[${i}].id`),
        place: {
          kind: r.place.kind,
          name: str(r.place.name, `requests[${i}].place.name`),
          code: str(r.place.code, `requests[${i}].place.code`),
        },
        label: str(r.label, `requests[${i}].label`),
        description: str(r.description, `requests[${i}].description`),
        sent_at: time(r.sent_at, `requests[${i}].sent_at`),
        photos: sentPhotosOf(r.photos),
        messages: messagesOf(r.messages),
        decision: myDecisionOf(r.decision),
        updates: r.updates.map((id, j) =>
          str(id, `requests[${i}].updates[${j}]`),
        ),
      };
    }),
  };
}

// Staff -----------------------------------------------------------------------------

/**
 * `GET /api/sites/:siteId/requests`: a request as the site's people read it
 * (#167 item 3). `created_by` is the person who sent it signed in, or null
 * for someone with no account.
 */
export interface SiteRequest {
  id: string;
  /** Null from the API, which lists one site's; a pulled row carries it. */
  site_id: string | null;
  asset_id: string | null;
  location_id: string;
  description: string;
  state: RequestState;
  work_order_id: string | null;
  reject_reason: string | null;
  decided_at: string | null;
  /** Who decided (#168): the person's id and their name then. */
  decided_by: string | null;
  decided_by_name: string | null;
  created_at: string;
  created_by: string | null;
  photos: { id: string; verified_at: string | null }[];
  /**
   * From the API only, and only when the site has a mail service (#288): a
   * pulled row has none, and no list ever carries the address.
   */
  email_updates?: EmailUpdates;
  /**
   * From the API only, for the site's people: the outside agent whose
   * proposal or granted call made the decision (#575). A Requester's answer
   * and a pulled row never carry it.
   */
  agent_decision?: RequestAgentDecision;
  /**
   * For the site's people, from the API and on a pulled row: the agent or
   * integration that raised it (#1475). A Requester's answer never carries it.
   */
  raised_by?: RequestRaisedBy;
  /**
   * From the API only, for the site's people: on a Sent request, the oldest
   * outside agent's triage proposal still waiting for a person, not one
   * inside its Undo (#575). A Requester's answer and a pulled row never
   * carry it.
   */
  agent_waiting?: RequestAgentWaiting;
}

/** An agent's triage proposal waiting on a Sent request (#575). */
export interface RequestAgentWaiting {
  proposal_id: string;
  agent_id: string;
  agent_name: string;
  decision: "approve" | "merge" | "reject";
}

/**
 * One mark for an agent's triage decision: `Proposed by Plant Copilot ·
 * confirmed by Priya Nair`, or `Plant Copilot · direct write`.
 */
export interface RequestAgentDecision {
  agent_id: string;
  agent_name: string;
  /** The proposal a person confirmed; null for a granted merge or reject. */
  proposal_id: string | null;
  /** Who confirmed it; null under a grant. */
  confirmed_by_name: string | null;
}

/** The agent or integration that raised a request, and who confirmed it (#1475). */
export interface RequestRaisedBy {
  agent_id: string;
  agent_name: string;
  kind: AgentKind;
  /** Null when it was sent under a grant. */
  confirmed_by_name: string | null;
  /** The person changed its words before they confirmed it. */
  edited: boolean;
}

/** Which program raised a request, or undefined when absent or off-shape (#1475). */
export function requestRaisedByOf(value: unknown): RequestRaisedBy | undefined {
  if (
    !isObject(value) ||
    !isRecordId(value.agent_id) ||
    typeof value.agent_name !== "string" ||
    (value.kind !== "agent" && value.kind !== "integration")
  )
    return undefined;
  return {
    agent_id: value.agent_id.toLowerCase(),
    agent_name: value.agent_name,
    kind: value.kind,
    confirmed_by_name:
      typeof value.confirmed_by_name === "string"
        ? value.confirmed_by_name
        : null,
    edited: value.edited === true,
  };
}

/** `GET /api/sites/:siteId/requests/:id/email`: the address, for an Admin's triage only. */
export function parseRequestEmail(body: unknown): string | null {
  if (!isObject(body)) throw new SessionViewError("email is not an object");
  if (body.address === null) return null;
  return str(body.address, "address");
}

// Pausing a label ---------------------------------------------------------------------

/** One label of the site, for the Admin's `QR codes` list. */
export interface RequestCode {
  kind: LabelKind;
  id: string;
  name: string;
  code: string;
  paused: boolean;
}

export function parseRequestCodes(body: unknown): RequestCode[] {
  if (!isObject(body) || !Array.isArray(body.codes))
    throw new SessionViewError("codes is not a list");
  return body.codes.map((c, i) => {
    if (
      !isObject(c) ||
      !isLabelKind(c.kind) ||
      !isRecordId(c.id) ||
      typeof c.paused !== "boolean"
    )
      throw new SessionViewError(`codes[${i}] is not a code`);
    return {
      kind: c.kind,
      id: c.id,
      name: str(c.name, `codes[${i}].name`),
      code: str(c.code, `codes[${i}].code`),
      paused: c.paused,
    };
  });
}
