import {
  type EmailUpdates,
  LABEL_PATH_PREFIX,
  MAX_REQUEST_TEXT,
  MEDIA_PART_BYTES,
  type NewRequest,
  partCountOf,
  partLengthOf,
  REQUEST_PATH_PREFIX,
  type RequestDecision,
  type RequestSendError,
  type RequestStatus,
  requestEmailOf,
  requestTokenFromPath,
  siteClock,
} from "@hum/session";
import type { Failure } from "./api-call.ts";
import type { RequestRefusal, RequestRefusals } from "./requests-api.ts";

/** Why a sender's change on their request wasn't applied, as the page says it (#304). */
export type RequestRefusalKind = "text" | "decided" | "role" | "gone" | "other";

const ROLE_REFUSALS: ReadonlySet<string> = new Set([
  "not_allowed",
  "op_not_allowed",
  "field_not_writable",
  "not_a_member",
]);

/**
 * What the request page offers for one refused change (#304, WO rule 21):
 * Correct and resend only for text Hum refused for its value while the
 * request is still Sent; Discard always. Once decided (WO rule 3) the typed
 * text stays readable, with a way to send a new request from the same label.
 */
export function requestRefusalView(
  refusal: RequestRefusal,
  state: RequestRefusals["state"],
): { kind: RequestRefusalKind; correct: boolean; newRequest: boolean } {
  const decided = state !== "sent";
  const kind: RequestRefusalKind =
    refusal.detail === "request_decided" || (decided && refusal.op === "update")
      ? "decided"
      : refusal.detail === "request_description_invalid"
        ? "text"
        : ROLE_REFUSALS.has(refusal.reason)
          ? "role"
          : refusal.reason === "unknown_record" ||
              refusal.reason === "wrong_site"
            ? "gone"
            : "other";
  return {
    kind,
    correct: refusal.correctable && !decided && kind === "text",
    newRequest: decided,
  };
}

/**
 * The public request form at `/q/<label>` and the status page at
 * `/r/<request>` (#167, Roles rule 7, WO rule 3). Plain state, no browser.
 */

export type PublicRoute =
  | { kind: "label"; token: string }
  /** `token` is null when the path can't hold one: the page says Hum can't find it. */
  | { kind: "status"; token: string | null };

export function publicRoute(pathname: string): PublicRoute | null {
  if (pathname.startsWith(LABEL_PATH_PREFIX)) {
    const token = pathname.slice(LABEL_PATH_PREFIX.length).replace(/\/$/, "");
    return token === "" || token.includes("/")
      ? null
      : { kind: "label", token };
  }
  if (pathname.startsWith(REQUEST_PATH_PREFIX))
    return { kind: "status", token: requestTokenFromPath(pathname) };
  return null;
}

// The draft ---------------------------------------------------------------------

/** One photo ready to send: JPEG bytes, their size, part size and digest. */
export interface DraftPhoto {
  id: string;
  name: string;
  file: Blob;
  byte_size: number;
  part_size: number;
  digest: string;
}

export type PhotoNote =
  /** The person picked more than the site takes; Hum kept the first ones (146-17). */
  | { kind: "capped"; picked: number; kept: number }
  /** The form already holds the site's limit. */
  | { kind: "full" }
  | { kind: "unreadable" };

export interface Draft {
  /** The request's id. A retry of the same body sends the same id, so it applies once. */
  id: string;
  text: string;
  /** `Email for updates` as typed (#288); blank sends none. */
  email: string;
  photos: DraftPhoto[];
  /** Photos picked and still being made into JPEG parts. */
  preparing: number;
  note: PhotoNote | null;
  /**
   * The body last sent under `id`, or null when none was. Sending a
   * different body gives the request (and its photos) new ids.
   */
  sentBody: string | null;
}

export type SendProgress =
  | { kind: "creating" }
  | { kind: "uploading"; photos: number; sent: number; total: number };

/** A refusal that replaces the form when the page opens (or arrives on send). */
export type GuardOutcome =
  | "paused"
  | "unknown"
  | "sign_in_required"
  | "no_access";

export type SendProblem =
  | { kind: "no_connection" }
  | { kind: "server_error" }
  | { kind: "invalid" }
  | { kind: "device_limit"; limit: number; free_at: string }
  | { kind: "network_limit"; free_at: string }
  | { kind: "label_limit"; limit: number; free_at: string }
  | { kind: "file_too_large"; max_file_bytes: number }
  | { kind: "guard"; outcome: GuardOutcome };

export type FormState =
  | { kind: "editing"; draft: Draft }
  | { kind: "sending"; draft: Draft; progress: SendProgress }
  | { kind: "failed"; draft: Draft; problem: SendProblem }
  | { kind: "sent"; draft: Draft; token: string };

export type FormEvent =
  | { type: "text_changed"; text: string }
  | { type: "email_changed"; email: string }
  /** `picked` files chosen at once; the reducer decides how many to prepare. */
  | { type: "photos_picked"; picked: number; limit: number }
  /** Prepared photos, plus how many of the picked ones couldn't be read. */
  | { type: "photos_ready"; photos: DraftPhoto[]; unreadable: number }
  | { type: "photo_removed"; id: string }
  | { type: "send_started"; newId: () => string; now: number }
  | { type: "progress"; progress: SendProgress }
  | ({ type: "send_failed" } & SendFailure)
  | { type: "send_done"; token: string }
  | { type: "report_another"; id: string };

export function emptyDraft(id: string): Draft {
  return {
    id,
    text: "",
    email: "",
    photos: [],
    preparing: 0,
    note: null,
    sentBody: null,
  };
}

export function initialForm(id: string): FormState {
  return { kind: "editing", draft: emptyDraft(id) };
}

/** How many of `picked` files the form takes, holding `held` with room for `limit`. */
export function photosToTake(
  held: number,
  picked: number,
  limit: number,
): { take: number; note: PhotoNote | null } {
  const room = Math.max(0, limit - held);
  if (picked <= room) return { take: picked, note: null };
  if (room === 0) return { take: 0, note: { kind: "full" } };
  return { take: room, note: { kind: "capped", picked, kept: room } };
}

const editable = (
  state: FormState,
): state is FormState & { kind: "editing" | "failed" } =>
  state.kind === "editing" || state.kind === "failed";

/** An edit after a failure goes back to editing, except a limit that still holds. */
function edited(state: FormState, draft: Draft): FormState {
  if (state.kind === "failed" && holdsAfterEdit(state.problem))
    return { ...state, draft };
  return { kind: "editing", draft };
}

function holdsAfterEdit(problem: SendProblem): boolean {
  return (
    problem.kind === "device_limit" ||
    problem.kind === "network_limit" ||
    problem.kind === "label_limit" ||
    problem.kind === "guard"
  );
}

/** What the server would see for a draft; equal bodies keep the same ids. */
function bodySignature(draft: Draft): string {
  return JSON.stringify([
    draft.text.trim(),
    draft.email.trim(),
    draft.photos.map((p) => [p.digest, p.byte_size, p.part_size]),
  ]);
}

export function formReducer(state: FormState, event: FormEvent): FormState {
  switch (event.type) {
    case "text_changed":
      if (!editable(state)) return state;
      return edited(state, { ...state.draft, text: event.text });
    case "email_changed":
      if (!editable(state)) return state;
      return edited(state, { ...state.draft, email: event.email });
    case "photos_picked": {
      if (!editable(state)) return state;
      const { draft } = state;
      const { take, note } = photosToTake(
        draft.photos.length + draft.preparing,
        event.picked,
        event.limit,
      );
      return edited(state, {
        ...draft,
        preparing: draft.preparing + take,
        note,
      });
    }
    case "photos_ready": {
      if (state.kind === "sent") return state;
      const { draft } = state;
      const done = event.photos.length + event.unreadable;
      const next: Draft = {
        ...draft,
        photos: [...draft.photos, ...event.photos],
        preparing: Math.max(0, draft.preparing - done),
        note: event.unreadable > 0 ? { kind: "unreadable" } : draft.note,
      };
      return { ...state, draft: next };
    }
    case "photo_removed":
      if (!editable(state)) return state;
      return edited(state, {
        ...state.draft,
        photos: state.draft.photos.filter((p) => p.id !== event.id),
        note: null,
      });
    case "send_started": {
      if (!editable(state) || !maySend(state, event.now)) return state;
      const { draft } = state;
      const body = bodySignature(draft);
      const fresh = draft.sentBody !== null && draft.sentBody !== body;
      const next: Draft = fresh
        ? {
            ...draft,
            id: event.newId(),
            photos: draft.photos.map((p) => ({ ...p, id: event.newId() })),
            sentBody: body,
          }
        : { ...draft, sentBody: body };
      return {
        kind: "sending",
        draft: { ...next, note: null },
        progress: { kind: "creating" },
      };
    }
    case "progress":
      return state.kind === "sending"
        ? { ...state, progress: event.progress }
        : state;
    case "send_failed": {
      if (state.kind !== "sending") return state;
      const { draft } = state;
      if (event.photoLimit !== undefined) {
        // The site's photo limit is lower than the form knew: keep the first ones.
        const limit = event.photoLimit;
        return {
          kind: "editing",
          draft: {
            ...draft,
            photos: draft.photos.slice(0, limit),
            note:
              draft.photos.length > limit
                ? { kind: "capped", picked: draft.photos.length, kept: limit }
                : null,
          },
        };
      }
      return {
        kind: "failed",
        draft: event.idTaken ? { ...draft, sentBody: "" } : draft,
        problem: event.problem,
      };
    }
    case "send_done":
      return state.kind === "sending"
        ? { kind: "sent", draft: state.draft, token: event.token }
        : state;
    case "report_another":
      return initialForm(event.id);
  }
}

/** The trimmed text's problem: blank, or how many characters over. */
export function textProblem(
  text: string,
): { kind: "blank" } | { kind: "too_long"; over: number } | null {
  const trimmed = text.trim();
  if (trimmed === "") return { kind: "blank" };
  if (trimmed.length > MAX_REQUEST_TEXT)
    return { kind: "too_long", over: trimmed.length - MAX_REQUEST_TEXT };
  return null;
}

/** Whether a typed `Email for updates` can't be sent; blank is fine. */
export function emailProblem(email: string): boolean {
  return requestEmailOf(email) === "bad_email";
}

/** What `Request sent` shows under `Updates also go to`: the address typed on the public form, if any. */
export function sentEmail(draft: Draft): string | null {
  const email = requestEmailOf(draft.email);
  return email === "bad_email" ? null : email;
}

/** When a limit on this phone or network frees, as epoch ms; null when none holds. */
export function blockedUntil(state: FormState): number | null {
  if (state.kind !== "failed") return null;
  const { problem } = state;
  if (
    problem.kind === "device_limit" ||
    problem.kind === "network_limit" ||
    problem.kind === "label_limit"
  )
    return Date.parse(problem.free_at);
  return null;
}

/** Whether `Send request` (or `Try again`) does anything at `now`. */
export function maySend(state: FormState, now: number): boolean {
  if (!editable(state)) return false;
  const { draft } = state;
  if (
    textProblem(draft.text) !== null ||
    emailProblem(draft.email) ||
    draft.preparing > 0
  )
    return false;
  if (state.kind === "failed") {
    if (state.problem.kind === "guard") return false;
    const until = blockedUntil(state);
    if (until !== null && now < until) return false;
  }
  return true;
}

/** `withEmail` is false for the signed-in app route, which takes no email; the public form takes one from any sender (#288). */
export function requestBody(
  draft: Draft,
  label: string,
  withEmail = true,
): NewRequest {
  const email = withEmail ? requestEmailOf(draft.email) : null;
  return {
    id: draft.id,
    label,
    description: draft.text.trim(),
    photos: draft.photos.map((p) => ({
      id: p.id,
      byte_size: p.byte_size,
      part_size: p.part_size,
      digest: p.digest,
    })),
    ...(email && email !== "bad_email" ? { email } : {}),
  };
}

/**
 * What a refused or failed send comes to. `too_many_photos` trims the
 * draft (`photoLimit`); every other answer keeps the draft as it is.
 */
export interface SendFailure {
  problem: SendProblem;
  /** The site takes fewer photos than the draft holds. */
  photoLimit?: number;
  /** The id is another request's: the next send gets new ids. */
  idTaken?: boolean;
}

export function sendProblem(failure: Failure<RequestSendError>): SendFailure {
  switch (failure.error) {
    case "no_connection":
      return { problem: { kind: "no_connection" } };
    case "invalid":
      return { problem: { kind: "invalid" } };
    case "device_limit":
    case "label_limit":
      return {
        problem: {
          kind: failure.error,
          limit: failure.limit,
          free_at: failure.free_at,
        },
      };
    case "network_limit":
      return { problem: { kind: "network_limit", free_at: failure.free_at } };
    case "too_many_photos":
      return { problem: { kind: "server_error" }, photoLimit: failure.limit };
    case "file_too_large":
      return {
        problem: {
          kind: "file_too_large",
          max_file_bytes: failure.max_file_bytes,
        },
      };
    case "paused":
    case "unknown":
    case "sign_in_required":
    case "no_access":
      return { problem: { kind: "guard", outcome: failure.error } };
    case "request_id_taken":
      return { problem: { kind: "server_error" }, idTaken: true };
    default:
      return { problem: { kind: "server_error" } };
  }
}

// Photos in parts (#160) ------------------------------------------------------------

export const PHOTO_PART_BYTES = MEDIA_PART_BYTES;

function digestBytes(data: Uint8Array): Promise<Uint8Array> {
  return crypto.subtle
    .digest("SHA-256", data as Uint8Array<ArrayBuffer>)
    .then((hash) => new Uint8Array(hash));
}

const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

/** Lower-case hex SHA-256: what `x-hum-part-sha256` carries for a part. */
export async function sha256Hex(data: Uint8Array): Promise<string> {
  return hex(await digestBytes(data));
}

/** One part's bytes: its slice of the file. */
export function partOf(
  bytes: Uint8Array,
  index: number,
  partSize: number,
): Uint8Array {
  const start = index * partSize;
  return bytes.subarray(
    start,
    start + partLengthOf(index, bytes.length, partSize),
  );
}

/** The #160 digest: SHA-256 over the parts' raw SHA-256s, in order. */
export async function photoDigest(
  bytes: Uint8Array,
  partSize: number,
): Promise<string> {
  const count = partCountOf(bytes.length, partSize);
  const joined = new Uint8Array(count * 32);
  for (let i = 0; i < count; i++)
    joined.set(await digestBytes(partOf(bytes, i, partSize)), i * 32);
  return hex(await digestBytes(joined));
}

/** The parts Hum doesn't hold yet, in order. */
export function missingParts(
  byteSize: number,
  partSize: number,
  received: readonly number[],
): number[] {
  const held = new Set(received);
  const out: number[] = [];
  for (let i = 0; i < partCountOf(byteSize, partSize); i++)
    if (!held.has(i)) out.push(i);
  return out;
}

/** Bytes of the parts Hum holds. */
export function receivedBytes(
  byteSize: number,
  partSize: number,
  received: readonly number[],
): number {
  return [...new Set(received)].reduce(
    (sum, i) =>
      i < partCountOf(byteSize, partSize)
        ? sum + partLengthOf(i, byteSize, partSize)
        : sum,
    0,
  );
}

// Times ---------------------------------------------------------------------------

/** `10:41`: when a limit frees, in the site's zone when known, else this browser's. */
export function clockTime(
  iso: string,
  locale: string,
  timeZone?: string,
): string {
  return new Intl.DateTimeFormat(locale, {
    hour: "numeric",
    minute: "2-digit",
    ...(timeZone ? { timeZone } : {}),
  }).format(new Date(iso));
}

/** `Sat 5 Dec · 10:41`: a status time in the site's zone. */
export function stampText(iso: string, timeZone: string): string {
  const day = new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone,
  }).format(new Date(iso));
  return `${day} · ${siteClock(iso, timeZone)}`;
}

// The status page -------------------------------------------------------------------

export interface TimelineStep {
  state: RequestDecision["state"];
  at: string;
  current: boolean;
}

/** Where a requester's email links land: the status page's stop card (#288). */
export const STOP_EMAILS_HASH = "#stop-emails";

/**
 * The stop card at the top of the status page (#288): only on an email's
 * link, and never for a request that has no email. Opening it stops nothing.
 */
export function stopCard(
  hash: string,
  updates: EmailUpdates,
): "ask" | "stopped" | null {
  if (hash !== STOP_EMAILS_HASH || updates === "none") return null;
  return updates === "stopped" ? "stopped" : "ask";
}

/** Oldest first: `Sent`, then the decision when there is one. */
export function timeline(status: RequestStatus): TimelineStep[] {
  const { decision } = status;
  if (decision.state === "sent")
    return [{ state: "sent", at: status.sent_at, current: true }];
  return [
    { state: "sent", at: status.sent_at, current: false },
    { state: decision.state, at: decision.decided_at, current: true },
  ];
}

/** `hum.app/r/7Kq2…`: the link as the card shows it, without the scheme. */
export function shownLink(url: string): string {
  return url.replace(/^https?:\/\//, "");
}

/** `Line 3 › Packing › Filler 2`: the path, with deep ones cut in the middle. */
export function shownPath(path: readonly string[], max = 4): string {
  if (path.length <= max) return path.join(" › ");
  const head = path.slice(0, 1);
  const tail = path.slice(path.length - (max - 2));
  return [...head, "…", ...tail].join(" › ");
}
