import { createHash, createHmac, randomBytes } from "node:crypto";
import {
  type ActorTx,
  createRecord,
  type RecordFields,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import { recordText, t as sessionText } from "@hum/i18n/session";
import {
  type AppRequestSender,
  appRequestSender,
  type EmailUpdates,
  isMediaRefusal,
  type LabelKind,
  type LabelRef,
  labelToken,
  type MatchDraft,
  type MediaError,
  type MediaParts,
  type MyRequestDecision,
  type MyRequests,
  type NewRequest,
  type PublicAssetPicture,
  type PublicLabel,
  parseLabelToken,
  partCountOf,
  partLengthOf,
  type RequestAgentDecision,
  type RequestAgentWaiting,
  type RequestCode,
  type RequestDecision,
  type RequestForm,
  type RequestMatch,
  type RequestPlace,
  type RequestRaisedBy,
  type RequestSendError,
  type RequestSent,
  type RequestState,
  type RequestStatus,
  type Role,
  requestDescriptionProblem,
  type SiteRequest,
  type SiteRequestSettings,
  type TriageDecision,
  type WorkOrderStatus,
} from "@hum/session";
import pg, { type Pool, type PoolClient } from "pg";
import {
  actAs,
  actingRole,
  type HeldRoles,
  heldList,
  mayDo,
  mayEditSite,
  rolesAt,
  siteVisibleTo,
} from "./access.ts";
import {
  agentDecisionsOf,
  agentWaitingOf,
  raisedByOf,
} from "./agent-fields.ts";
import { requesterMessages, requesterMessagesOf } from "./comments.ts";
import { emitEvent } from "./events.ts";
import { dropWaitingMail, lockSiteMail } from "./mail-delivery.ts";
import {
  type MainPhotoFile,
  mainPhotoFile,
  readMainPhoto,
} from "./main-photo.ts";
import type { MediaFile, MediaService } from "./media.ts";
import {
  emailUpdatesOf,
  requestEmailAddress,
  type SiteCanEmail,
} from "./request-email.ts";
import { requestsLikeDraft } from "./request-suggestions.ts";
import {
  createTriageService,
  type TriageRefused,
  type TriageResult,
} from "./triage.ts";

/**
 * Requests by QR (#167). The public routes take a label token or a request
 * token and nothing else that names a record, and answer only what the form
 * or the status page shows.
 *
 * Actor: someone with no account sends as `request:<request id>`, so the
 * request, its photos and every part of them carry that author, and the
 * database's "only the author adds a part" rule keeps one request's photos
 * apart from another's. A person signed in at the site sends as themselves.
 */

/** Requests an hour from one address at one site, across all its labels. Fixed, not a setting. */
export const REQUESTS_PER_ADDRESS = 30;

/** The cookie that counts one browser's requests (`request_limit_per_device`). */
export const DEVICE_COOKIE = "hum_requester";

const HOUR_MS = 60 * 60 * 1000;
const DEVICE = /^[A-Za-z0-9_-]{22}$/;

/** Who sent a public request, as far as Hum can tell. */
export interface RequestCaller {
  /** The signed-in person, when the request carried a live session. */
  personId: string | null;
  /** The device cookie's value (`newDevice()` made one when it was missing). */
  device: string;
  /** The client's address: the socket's, or a trusted proxy's word. */
  address: string;
}

export type AppRequestLabel =
  | {
      outcome: "requester_form" | "requester_paused";
      site_id: string;
      form: RequestForm;
    }
  | { outcome: "public_form" | "no_access" | "unknown" };

export type RequestsError =
  | { error: "not_found" }
  | { error: "not_allowed" }
  | { error: "bad_request" };

/** One refused change on a request, as its sender sees it (#304). */
export interface RequestRefusal {
  change_id: string;
  table_name: "request" | "media";
  record_id: string;
  op: string;
  /** What they entered: the request's text, or a photo; never a file's digest. */
  fields: { description?: string; kind?: string };
  reason: string;
  detail: string | null;
  received_at: string;
  /**
   * Correct and resend: a text edit refused for its value, on a request
   * still Sent. A role refusal, a request gone or decided is Discard only.
   */
  correctable: boolean;
}

export interface RequestRefusals {
  request_id: string;
  site_id: string;
  state: "sent" | "approved" | "merged" | "rejected";
  /** The description's field version now: a corrected resend's base. */
  description_version: number;
  refusals: RequestRefusal[];
}

/** Refusals of a value the sender can correct; any other is Discard only. */
const CORRECTABLE_DETAILS: ReadonlySet<string> = new Set([
  "request_description_invalid",
]);

export interface RequestsService {
  /** What opening a label comes to for this caller. */
  label(personId: string | null, ref: LabelRef): Promise<PublicLabel>;
  appLabel(personId: string, ref: LabelRef): Promise<AppRequestLabel>;
  /**
   * Open requests like a staff member's draft (#1693), before they send it.
   * Anyone else gets what a label Hum doesn't know gets.
   */
  matches(
    personId: string,
    ref: LabelRef,
    draft: MatchDraft,
  ): Promise<RequestMatch[] | { error: "not_found" }>;
  /**
   * An asset label's main photo (#298), wherever its form shows: that one
   * picture, by the label alone, and nothing that names its file.
   */
  labelPhoto(
    personId: string | null,
    ref: LabelRef,
  ): Promise<{ file: MainPhotoFile; bytes: Uint8Array } | null>;
  /** Sends a request; the same id and words again answer the same, once. */
  send(
    caller: RequestCaller,
    input: NewRequest,
  ): Promise<RequestSent | RequestSendError>;
  sendApp(
    personId: string,
    address: string,
    input: NewRequest,
  ): Promise<RequestSent | RequestSendError>;
  /** The request a token names, or null for any token Hum doesn't hold. */
  status(token: string): Promise<RequestStatus | null>;
  stopEmails(token: string): Promise<EmailUpdates | null>;
  /**
   * The signed-in sender's own refused changes on the request a token
   * names (#304, Foundation rule 14), still waiting for them to correct
   * or discard. Null when the token names no request, or the person isn't
   * its sender or no longer reaches its site: the token alone shows none.
   */
  refusals(personId: string, token: string): Promise<RequestRefusals | null>;
  photoParts(token: string, id: string): Promise<MediaParts | MediaError>;
  putPhotoPart(
    token: string,
    id: string,
    index: number,
    bytes: Uint8Array,
    sha256: string,
  ): Promise<MediaParts | MediaError>;
  /** A verified photo of the token's own request. */
  photo(token: string, id: string): Promise<MediaFile | MediaError>;
  /** Bytes `start` to `end` inclusive of a photo `photo` answered. */
  read(id: string, start: number, end: number): Promise<Uint8Array>;
  /** The site's requests for its readers; a Requester's own only. */
  list(
    personId: string,
    siteId: string,
    id?: string,
  ): Promise<SiteRequest[] | RequestsError>;
  /** A Requester's own requests at the site as they read them (#1309). */
  mine(personId: string, siteId: string): Promise<MyRequests | RequestsError>;
  /** The labels a Requester may report from now: not paused, not retired. */
  myLabels(
    personId: string,
    siteId: string,
  ): Promise<RequestCode[] | RequestsError>;
  emailAddress(
    personId: string,
    siteId: string,
    requestId: string,
  ): Promise<{ address: string | null } | RequestsError>;
  /** Every label at the site, for its Admin's `QR codes` list. */
  codes(
    personId: string,
    siteId: string,
  ): Promise<RequestCode[] | RequestsError>;
  /** An Admin pauses or resumes one label. */
  pause(
    personId: string,
    ref: LabelRef,
    paused: boolean,
  ): Promise<RequestCode | RequestsError>;
  /** A Planner approves, merges or rejects a waiting request (#168). */
  decide(
    personId: string,
    requestId: string,
    decision: TriageDecision,
  ): Promise<TriageResult | TriageRefused>;
}

/** A fresh device id for a browser with no device cookie. */
export function newDevice(): string {
  return randomBytes(16).toString("base64url");
}

export function isDevice(value: string | undefined): value is string {
  return value !== undefined && DEVICE.test(value);
}

type Db = Pool | PoolClient;

/** A label's answer that opens no form, as `PublicLabel` and `RequestSendError` both say it. */
type Closed =
  | { outcome: "unknown" | "sign_in_required" | "no_access" }
  | { outcome: "paused"; form: RequestForm };

interface LabelRow extends SiteRequestSettings {
  name_message_key: string | null;
  id: string;
  site_id: string;
  site_name: string;
  time_zone: string;
  name: string;
  code: string;
  location_id: string;
  parent_id: string | null;
  requests_paused: boolean;
  retired: boolean;
  has_photo: boolean;
  /** The asset's type's icon; `typed` is false with no type, and on a location. */
  typed: boolean;
  drawing: string | null;
}

/** The live record a label names, with its site's request settings. */
async function labelRow(
  db: Db,
  ref: LabelRef,
  appSite?: string,
  changing = false,
): Promise<LabelRow | null> {
  const asset = ref.kind === "asset";
  const place = asset ? "r.location_id" : "r.id AS location_id";
  const picture = asset
    ? "r.main_photo IS NOT NULL AS has_photo, t.id IS NOT NULL AS typed, t.drawing"
    : "false AS has_photo, false AS typed, NULL::text AS drawing";
  // i18n-ignore: SQL predicate
  const activeAsset = asset ? "AND r.state <> 'retired'" : "";
  // NO KEY UPDATE, the lock the UPDATE itself takes: a write under this
  // record holds a key share on it while it waits for the site's tree lock.
  // i18n-ignore: PostgreSQL row lock mode
  const lock = changing ? "FOR NO KEY UPDATE OF r" : "";
  const res = await db.query<LabelRow>(
    `SELECT r.id::text, r.site_id::text, s.name AS site_name, s.time_zone,
            r.name, ${asset ? "NULL::text" : "r.name_message_key"} AS name_message_key, r.code, ${place}, r.parent_id::text, r.requests_paused,
            ${asset ? "r.state = 'retired'" : "false"} AS retired,
            s.request_sign_in_required, s.request_limit_per_code,
            s.request_limit_per_device, s.request_photo_limit, ${picture}
     FROM ${asset ? "asset" : "location"} r
     JOIN site s ON s.id = r.site_id
     ${asset ? "LEFT JOIN asset_type t ON t.id = r.asset_type_id" : ""}
     WHERE r.id = $1::uuid AND r.deleted_at IS NULL AND s.deleted_at IS NULL AND r.undone_at IS NULL
     ${appSite === undefined ? "" : `AND r.site_id = $2::uuid ${activeAsset} FOR SHARE OF r`}
     ${lock}`,
    appSite === undefined ? [ref.id] : [ref.id, appSite],
  );
  const row = res.rows[0];
  if (row) row.name = recordText(row.name_message_key, row.name);
  return row ?? null;
}

/** The names above a label's record, outermost first: locations, then parent assets. */
async function pathOf(
  db: Db,
  kind: LabelKind,
  row: { location_id: string; parent_id: string | null },
): Promise<string[]> {
  const res = await db.query<{ names: string[] }>(
    `WITH RECURSIVE
       places AS (
         SELECT id, parent_id, hum_location_name(location,$3) AS name, 0 AS depth FROM location
         WHERE id = $1::uuid
         UNION ALL
         SELECT l.id, l.parent_id, hum_location_name(l,$3), p.depth + 1
         FROM location l JOIN places p ON l.id = p.parent_id),
       owners AS (
         SELECT id, parent_id, name, 0 AS depth FROM asset WHERE id = $2::uuid
         UNION ALL
         SELECT a.id, a.parent_id, a.name, o.depth + 1
         FROM asset a JOIN owners o ON a.id = o.parent_id)
     SELECT array(SELECT name FROM places ORDER BY depth DESC)
            || array(SELECT name FROM owners ORDER BY depth DESC) AS names`,
    [
      kind === "asset" ? row.location_id : row.parent_id,
      kind === "asset" ? row.parent_id : null,
      sessionText("session.records.unplacedAssets"),
    ],
  );
  return res.rows[0]?.names ?? [];
}

function pictureOf(row: LabelRow): PublicAssetPicture {
  if (row.has_photo)
    return row.typed
      ? { kind: "photo", fallback: { drawing: row.drawing } }
      : { kind: "photo" };
  if (row.typed) return { kind: "icon", drawing: row.drawing };
  return { kind: "none" };
}

async function formOf(
  db: Db,
  ref: LabelRef,
  row: LabelRow,
  emails = false,
): Promise<RequestForm> {
  return {
    site: row.site_name,
    place: {
      kind: ref.kind,
      name: row.name,
      code: row.code,
      path: await pathOf(db, ref.kind, row),
      ...(ref.kind === "asset" ? { picture: pictureOf(row) } : {}),
    },
    photo_limit: row.request_photo_limit,
    emails,
  };
}

/**
 * How a caller stands at a label's site: `reader` reads its records,
 * `member` holds some role there (a Requester), `outsider` holds none.
 */
async function standing(
  db: Db,
  personId: string | null,
  siteId: string,
): Promise<
  { kind: "reader" | "member"; held: HeldRoles } | { kind: "outsider" }
> {
  if (personId === null) return { kind: "outsider" };
  const visible = await db.query(
    `SELECT 1 FROM site s WHERE s.id = $2::uuid AND ${siteVisibleTo("$1")}`,
    [personId, siteId],
  );
  if (visible.rows.length === 0) return { kind: "outsider" };
  const held = await rolesAt(db, personId, siteId);
  if (mayDo(held, "readSiteRecords")) return { kind: "reader", held };
  return heldList(held).length > 0
    ? { kind: "member", held }
    : { kind: "outsider" };
}

/** How the actor may send from the app at a site, and the role they send in. */
export interface AppSender {
  kind: AppRequestSender;
  role: { role: Role; company: boolean };
}

/** Role changes and ending access take the person's lock first. */
async function lockActor(tx: ActorTx): Promise<void> {
  await tx.client.query("SELECT 1 FROM person WHERE id = $1 FOR SHARE", [
    tx.actor,
  ]);
}

/**
 * Who may send a request in Hum at the site (Roles rule 7): staff at any
 * site, a Requester only where it requires sign-in. The site lock keeps the
 * sign-in requirement in force through creation.
 */
export async function appSender(
  tx: ActorTx,
  siteId: string,
): Promise<AppSender | null> {
  const site = await tx.client.query<{ request_sign_in_required: boolean }>(
    `SELECT s.request_sign_in_required FROM site s
     WHERE s.id = $2 AND ${siteVisibleTo("$1")}
     FOR SHARE OF s`,
    [tx.actor, siteId],
  );
  const found = site.rows[0];
  if (!found) return null;
  const held = await rolesAt(tx.client, tx.actor, siteId);
  const kind = appRequestSender(heldList(held), found.request_sign_in_required);
  const role = kind && actingRole(held, "sendAppRequest");
  return kind && role ? { kind, role } : null;
}

/**
 * Whether the site requires sign-in and the actor may not send there from the
 * app, so the open link refuses them too (Roles rule 7). The person and site
 * locks keep the answer in force through creation.
 */
async function signInSiteRefuses(
  tx: ActorTx,
  siteId: string,
): Promise<boolean> {
  await lockActor(tx);
  const site = await tx.client.query<{ request_sign_in_required: boolean }>(
    "SELECT request_sign_in_required FROM site WHERE id = $1 FOR SHARE",
    [siteId],
  );
  return (
    site.rows[0]?.request_sign_in_required === true &&
    (await appSender(tx, siteId)) === null
  );
}

/**
 * Rows a label, device or address sent in the last hour, oldest first.
 * Staff requests never count against the open link limits (#905).
 */
async function sentInLastHour(
  db: Db,
  where: string,
  params: unknown[],
): Promise<Date[]> {
  const res = await db.query<{ created_at: Date }>(
    `SELECT created_at FROM request
     WHERE ${where} AND NOT from_staff AND created_at > now() - interval '1 hour'
     ORDER BY created_at`,
    params,
  );
  return res.rows.map((r) => r.created_at);
}

/** When `limit` is reached, the time the oldest counted send turns an hour old. */
function freeAt(sent: Date[], limit: number): string | null {
  if (sent.length < limit) return null;
  const oldest = sent[sent.length - limit] as Date;
  return new Date(oldest.getTime() + HOUR_MS).toISOString();
}

function labelWhere(ref: LabelRef): string {
  return ref.kind === "asset"
    ? "asset_id = $1::uuid"
    : "location_id = $1::uuid AND asset_id IS NULL";
}

/** The open request link limit a send would pass, read under its locks. */
async function limitReached(
  tx: ActorTx,
  ref: LabelRef,
  siteId: string,
  device: string,
  address: string,
): Promise<RequestSendError | null> {
  // Read again under the locks: an Admin may have just changed them.
  const settings = await tx.client.query<SiteRequestSettings>(
    `SELECT request_limit_per_code, request_limit_per_device
     FROM site WHERE id = $1`,
    [siteId],
  );
  const limits = settings.rows[0] as SiteRequestSettings;
  const label = freeAt(
    await sentInLastHour(tx.client, labelWhere(ref), [ref.id]),
    limits.request_limit_per_code,
  );
  if (label)
    return {
      error: "label_limit",
      limit: limits.request_limit_per_code,
      free_at: label,
    };
  const phone = freeAt(
    await sentInLastHour(tx.client, "site_id = $1::uuid AND device_hash = $2", [
      siteId,
      device,
    ]),
    limits.request_limit_per_device,
  );
  if (phone)
    return {
      error: "device_limit",
      limit: limits.request_limit_per_device,
      free_at: phone,
    };
  const network = freeAt(
    await sentInLastHour(tx.client, "site_id = $1::uuid AND ip_hash = $2", [
      siteId,
      address,
    ]),
    REQUESTS_PER_ADDRESS,
  );
  return network ? { error: "network_limit", free_at: network } : null;
}

async function lock(tx: ActorTx, key: string): Promise<void> {
  await tx.client.query(
    "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
    [key],
  );
}

const sha256Hex = (text: string | Uint8Array) =>
  createHash("sha256").update(text).digest("hex");

/** The install's own secret, from its identity: the key for links and hashes. */
export async function installKey(db: Db): Promise<string> {
  const res = await db.query<{ id: string }>("SELECT id::text FROM sync_epoch");
  const id = res.rows[0]?.id;
  if (!id) throw new Error("sync_epoch is empty; run the migrations");
  return id;
}

/** A request's link token: unguessable without the key, the same for the same id. */
export function tokenFor(key: string, requestId: string): string {
  return createHmac("sha256", key)
    .update(`request-link:${requestId}`)
    .digest()
    .subarray(0, 16)
    .toString("base64url");
}

export async function requestTokenOf(
  db: Db,
  requestId: string,
): Promise<string> {
  return tokenFor(await installKey(db), requestId);
}

/** A salted hash of a device id or address; the raw value is never stored. */
function keyedHash(key: string, purpose: string, value: string): string {
  return createHmac("sha256", key).update(`${purpose}:${value}`).digest("hex");
}

function refusal(err: unknown): string | null {
  return err instanceof pg.DatabaseError && err.code === "P0001"
    ? err.message
    : null;
}

function insertRequest(
  tx: ActorTx,
  input: Pick<NewRequest, "id" | "description">,
  place: Pick<LabelRow, "site_id" | "location_id">,
  ref: LabelRef,
  hashes: { token: string; device: string; address: string },
  fromStaff: boolean,
): Promise<RecordFields> {
  return createRecord(tx, "request", {
    id: input.id,
    site_id: place.site_id,
    asset_id: ref.kind === "asset" ? ref.id : null,
    location_id: place.location_id,
    description: input.description,
    token_hash: sha256Hex(hashes.token),
    device_hash: hashes.device,
    ip_hash: hashes.address,
    from_staff: fromStaff,
  });
}

// Keep #584's namespace so every phone and both app paths use one budget.
const appDevice = (key: string, person: string) =>
  keyedHash(key, "offline-request-device", person);

type AppReplay = Pick<RecordFields, "version" | "field_versions"> & {
  same: boolean;
};

/** The create audit entry keeps the submitted words even after an edit. */
async function appReplay(
  tx: ActorTx,
  siteId: string,
  input: Pick<NewRequest, "id" | "description">,
  ref: LabelRef,
  device: string,
): Promise<AppReplay | undefined> {
  const existing = await tx.client.query<AppReplay>(
    `SELECT r.version, r.field_versions,
            (r.created_by = $2 AND r.site_id = $3 AND r.device_hash = $4
             AND r.deleted_at IS NULL AND r.asset_id IS NOT DISTINCT FROM $5::uuid
             AND ($5::uuid IS NOT NULL OR r.location_id = $6::uuid)
             AND EXISTS (SELECT 1 FROM audit_entry e WHERE e.table_name = 'request'
                         AND e.record_id = r.id AND e.action = 'create'
                         AND e.after_value ->> 'description' = $7)) AS same
     FROM request r WHERE r.id = $1`,
    [
      input.id,
      tx.actor,
      siteId,
      device,
      ref.kind === "asset" ? ref.id : null,
      ref.id,
      input.description,
    ],
  );
  return existing.rows[0];
}

type SentRecord = {
  record: Pick<RecordFields, "version" | "field_versions">;
};

type OfflineRequestResult =
  | SentRecord
  | {
      error:
        | "not_allowed"
        | "request_description_invalid"
        | "request_paused"
        | "request_place_missing";
    };

/** The database's refusal of a request's place, in case it changed since the check. */
export function requestRefusal(
  err: unknown,
): "request_paused" | "request_place_missing" | null {
  const code = refusal(err);
  return code === "request_paused" || code === "request_place_missing"
    ? code
    : null;
}

/**
 * Writes a request with no photos as `tx.actor`, for the label `ref`: a
 * phone's queued report, or one an agent or integration raises (#1475). The
 * caller has checked the sender and the words. `limited` applies the hourly
 * limits a Requester's own send meets.
 */
export async function sendAsActor(
  tx: ActorTx,
  siteId: string,
  input: Pick<NewRequest, "id" | "description">,
  ref: LabelRef,
  sender: AppSender,
  limited = false,
): Promise<
  | SentRecord
  | {
      error:
        | "not_allowed"
        | "request_paused"
        | "request_place_missing"
        | "request_limit_reached";
    }
> {
  const key = await installKey(tx.client);
  const device = appDevice(key, tx.actor);
  await lock(tx, `request-id:${input.id}`);
  const prior = await appReplay(tx, siteId, input, ref, device);
  if (prior) return prior.same ? { record: prior } : { error: "not_allowed" };

  await lock(tx, `request-label:${ref.kind}:${ref.id}`);
  await lock(tx, `request-device:${siteId}:${device}`);
  const place = await labelRow(tx.client, ref, siteId);
  if (!place) return { error: "request_place_missing" };
  if (place.requests_paused) return { error: "request_paused" };

  // A Requester's hashes count toward the hourly budgets; staff reports
  // never do (#905). There is no sender address here, so the actor stands in.
  const address = keyedHash(key, "offline-request-address", tx.actor);
  const staff = sender.kind === "staff";
  if (
    limited &&
    !staff &&
    (await limitReached(tx, ref, siteId, device, address))
  )
    return { error: "request_limit_reached" };
  await setAuditContext(tx, { role: sender.role });
  const record = await insertRequest(
    tx,
    input,
    place,
    ref,
    { token: tokenFor(key, input.id), device, address },
    staff,
  );
  await emitEvent(tx, {
    kind: "request_waiting",
    siteId,
    recordId: input.id,
  });
  return { record };
}

/** Writes a queued report as the authenticated actor, inside sync's savepoint. */
export async function sendOfflineRequest(
  tx: ActorTx,
  siteId: string,
  id: string,
  fields: { description?: unknown; label_token?: unknown },
): Promise<OfflineRequestResult> {
  const sender = await appSender(tx, siteId);
  if (!sender) return { error: "not_allowed" };

  const ref =
    typeof fields.label_token === "string"
      ? parseLabelToken(fields.label_token)
      : null;
  if (!ref) return { error: "request_place_missing" };
  const { description } = fields;
  if (
    typeof description !== "string" ||
    description !== description.trim() ||
    requestDescriptionProblem(description) !== null
  )
    return { error: "request_description_invalid" };

  try {
    // Queued reports bypass admission limits.
    return (await sendAsActor(
      tx,
      siteId,
      { id, description },
      ref,
      sender,
    )) as OfflineRequestResult;
  } catch (err) {
    // The caller rolls back the savepoint before recording the refusal.
    const code = requestRefusal(err);
    if (code) return { error: code };
    if (
      refusal(err) === "request_sign_in_required" ||
      (err instanceof pg.DatabaseError && err.code === "23505")
    )
      return { error: "not_allowed" };
    throw err;
  }
}

interface PhotoRow {
  id: string;
  site_id: string;
  byte_size: string;
  part_size: number;
  part_count: number;
  mime_type: string;
  digest: string;
  verified_at: Date | null;
  created_by: string;
}

async function received(db: Db, id: string): Promise<number[]> {
  const res = await db.query<{ part_index: number }>(
    "SELECT part_index FROM media_part WHERE media_id = $1 AND data IS NOT NULL ORDER BY part_index",
    [id],
  );
  return res.rows.map((r) => r.part_index);
}

/** The photo `id` of the request a token names, or null. */
async function photoOf(
  db: Db,
  token: string,
  id: string,
  lockRow = "",
): Promise<PhotoRow | null> {
  const res = await db.query<PhotoRow>(
    `SELECT m.id::text, m.site_id::text, m.byte_size, m.part_size, m.part_count,
            m.mime_type, m.digest, m.verified_at, m.created_by
     FROM media m JOIN request r ON r.id = m.request_id
     WHERE r.token_hash = $1 AND m.id = $2::uuid
       AND m.deleted_at IS NULL AND m.purged_at IS NULL ${lockRow}`,
    [sha256Hex(token), id],
  );
  return res.rows[0] ?? null;
}

/** A JPEG starts with its Start Of Image marker. */
function isJpegStart(bytes: Uint8Array): boolean {
  return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

interface RequestRow {
  id: string;
  asset_id: string | null;
  location_id: string;
  description: string;
  state: RequestState;
  work_order_id: string | null;
  reject_reason: string | null;
  decided_at: Date | null;
  decided_by: string | null;
  decided_by_name: string | null;
  created_at: Date;
  created_by: string;
}

const REQUEST_COLUMNS = `r.id::text, r.asset_id::text, r.location_id::text,
  r.description, r.state, r.work_order_id::text, r.reject_reason,
  r.decided_at, r.decided_by, r.decided_by_name, r.created_at, r.created_by`;

export function createRequestsService({
  pool,
  media,
  mail,
}: {
  pool: Pool;
  /** Reads a photo's bytes once this service has checked the token. */
  media: Pick<MediaService, "read">;
  mail?: SiteCanEmail;
}): RequestsService {
  const triage = createTriageService({ pool });
  const emails = async (siteId: string) => (await mail?.(siteId)) === true;
  /** The label's answer before any limit: who may send, and whether it is paused. */
  async function gate(
    db: Db,
    personId: string | null,
    ref: LabelRef,
  ): Promise<
    | { open: false; answer: Closed }
    | {
        open: true;
        row: LabelRow;
        form: RequestForm;
        as: string | null;
        reader: boolean;
      }
  > {
    const row = await labelRow(db, ref);
    if (!row) return { open: false, answer: { outcome: "unknown" } };
    const who = await standing(db, personId, row.site_id);
    if (who.kind === "outsider" && row.request_sign_in_required)
      return {
        open: false,
        answer: {
          outcome: personId === null ? "sign_in_required" : "no_access",
        },
      };
    const form = await formOf(db, ref, row, await emails(row.site_id));
    if (row.requests_paused)
      return { open: false, answer: { outcome: "paused", form } };
    return {
      open: true,
      row,
      form,
      as: who.kind === "outsider" ? null : (personId as string),
      reader: who.kind === "reader",
    };
  }

  async function existing(
    tx: ActorTx,
    key: string,
    input: NewRequest,
    ref: LabelRef,
  ): Promise<RequestSent | RequestSendError | null> {
    const found = await tx.client.query<{
      token_hash: string;
      description: string;
      asset_id: string | null;
      location_id: string;
      created_by: string;
      device_hash: string;
    }>(
      `SELECT token_hash, description, asset_id::text, location_id::text, created_by, device_hash
       FROM request WHERE id = $1`,
      [input.id],
    );
    const row = found.rows[0];
    if (!row) return null;
    const token = tokenFor(key, input.id);
    const same =
      // Only a public send can replay through the public receipt path.
      row.device_hash !== appDevice(key, row.created_by) &&
      row.token_hash === sha256Hex(token) &&
      row.description === input.description &&
      (ref.kind === "asset"
        ? row.asset_id === ref.id
        : row.asset_id === null && row.location_id === ref.id);
    if (!same) return { error: "request_id_taken" };
    return sentReceipt(tx, input.id, token);
  }

  async function sentReceipt(
    tx: ActorTx,
    id: string,
    token: string,
  ): Promise<RequestSent> {
    const photos = await tx.client.query<{
      id: string;
      verified_at: Date | null;
    }>(
      "SELECT id::text, verified_at FROM media WHERE request_id = $1 ORDER BY created_at, id",
      [id],
    );
    return {
      token,
      photos: await Promise.all(
        photos.rows.map(async (p) => ({
          id: p.id,
          received: await received(tx.client, p.id),
          verified_at: p.verified_at?.toISOString() ?? null,
        })),
      ),
    };
  }

  async function photoProblem(
    db: Db,
    row: LabelRow,
    input: NewRequest,
  ): Promise<RequestSendError | null> {
    if (input.photos.length > row.request_photo_limit)
      return { error: "too_many_photos", limit: row.request_photo_limit };
    const sizes = await db.query<{ max_file_bytes: string }>(
      "SELECT max_file_bytes FROM site WHERE id = $1",
      [row.site_id],
    );
    const largest = Number(sizes.rows[0]?.max_file_bytes);
    if (input.photos.some((p) => p.byte_size > largest))
      return { error: "file_too_large", max_file_bytes: largest };
    return null;
  }

  async function send(
    caller: RequestCaller | { personId: string; address: string },
    input: NewRequest,
  ): Promise<RequestSent | RequestSendError> {
    const ref = parseLabelToken(input.label);
    if (!ref) return { error: "unknown" };
    const app = !("device" in caller);
    const opened = app ? null : await gate(pool, caller.personId, ref);
    if (opened?.open === false) return { error: opened.answer.outcome };
    const labelRowBeforeSend = opened?.row ?? (await labelRow(pool, ref));
    if (!labelRowBeforeSend) return { error: "unknown" };
    if (!app) {
      const problem = await photoProblem(pool, labelRowBeforeSend, input);
      if (problem) return problem;
    }

    const siteId = labelRowBeforeSend.site_id;
    const actor = app ? caller.personId : (opened?.as ?? `request:${input.id}`);
    const email =
      !app && input.email && (await emails(siteId)) ? input.email : null;
    return withActor<RequestSent | RequestSendError>(
      pool,
      actor,
      async (tx) => {
        let sender: AppSender | null = null;
        if (app) {
          await lockActor(tx);
          sender = await appSender(tx, siteId);
          if (!sender) return { error: "no_access" };
        } else if (opened?.as && (await signInSiteRefuses(tx, siteId)))
          return { error: "no_access" };
        // Staff are outside the open request link limits (Roles rule 7).
        const staff = sender?.kind === "staff";
        const key = await installKey(tx.client);
        const device = app
          ? appDevice(key, actor)
          : keyedHash(key, "device", caller.device);
        const address = keyedHash(key, "address", caller.address);
        // One send of an id at a time, then one per label, device and address,
        // always in this order, so two sends can never both pass a limit.
        await lock(tx, `request-id:${input.id}`);
        if (app) {
          const prior = await appReplay(tx, siteId, input, ref, device);
          if (prior)
            return prior.same
              ? sentReceipt(tx, input.id, tokenFor(key, input.id))
              : { error: "no_access" };
        } else {
          const again = await existing(tx, key, input, ref);
          if (again) return again;
        }
        await lock(tx, `request-label:${ref.kind}:${ref.id}`);
        await lock(tx, `request-device:${siteId}:${device}`);
        await lock(tx, `request-address:${siteId}:${address}`);

        const row = app
          ? await labelRow(tx.client, ref, siteId)
          : labelRowBeforeSend;
        if (!row) return { error: "unknown" };
        if (app) {
          if (row.requests_paused) return { error: "paused" };
          const problem = await photoProblem(tx.client, row, input);
          if (problem) return problem;
        }

        const limited = staff
          ? null
          : await limitReached(tx, ref, siteId, device, address);
        if (limited) return limited;

        const token = tokenFor(key, input.id);
        if (sender) await setAuditContext(tx, { role: sender.role });
        try {
          await tx.client.query("SAVEPOINT request_send");
          await insertRequest(
            tx,
            input,
            row,
            ref,
            { token, device, address },
            staff,
          );
          if (email)
            await createRecord(tx, "request_email", {
              site_id: siteId,
              request_id: input.id,
              address: email,
            });
          for (const photo of input.photos)
            await createRecord(tx, "media", {
              id: photo.id,
              site_id: siteId,
              request_id: input.id,
              kind: "photo",
              mime_type: "image/jpeg",
              byte_size: photo.byte_size,
              part_size: photo.part_size,
              part_count: partCountOf(photo.byte_size, photo.part_size),
              digest: photo.digest,
            });
          // Counted under Requests in Waiting for you (rule 4).
          await emitEvent(tx, {
            kind: "request_waiting",
            siteId,
            recordId: input.id,
            changed: input.photos.map(({ id }) => ({ table: "media", id })),
          });
        } catch (err) {
          await tx.client.query("ROLLBACK TO SAVEPOINT request_send");
          if (err instanceof pg.DatabaseError && err.code === "23505")
            return {
              error: "invalid",
              field: "photos",
              problem: "bad_photo",
            } as const;
          const code = refusal(err);
          if (code === "request_paused") return { error: "paused" } as const;
          if (code === "request_sign_in_required")
            return { error: "sign_in_required" } as const;
          if (code === "request_place_missing")
            return { error: "unknown" } as const;
          throw err;
        }
        return {
          token,
          photos: input.photos.map((p) => ({
            id: p.id,
            received: [],
            verified_at: null,
          })),
        };
      },
    );
  }

  return {
    async label(personId, ref) {
      const opened = await gate(pool, personId, ref);
      if (!opened.open) return opened.answer;
      if (opened.reader) return { outcome: "open" };
      const limit = opened.row.request_limit_per_code;
      const free = freeAt(
        await sentInLastHour(pool, labelWhere(ref), [ref.id]),
        limit,
      );
      return free
        ? { outcome: "label_limit", form: opened.form, limit, free_at: free }
        : {
            outcome: "form",
            form: opened.form,
            allows_anonymous: !opened.row.request_sign_in_required,
          };
    },

    async appLabel(personId, ref) {
      const row = await labelRow(pool, ref);
      if (!row) return { outcome: "unknown" };
      const who = await standing(pool, personId, row.site_id);
      if (
        who.kind === "outsider" &&
        !row.request_sign_in_required &&
        !row.requests_paused
      )
        return { outcome: "public_form" };
      // Staff at any site, a Requester only where it requires sign-in.
      const sender =
        who.kind !== "outsider" &&
        appRequestSender(heldList(who.held), row.request_sign_in_required);
      if (!sender) return { outcome: "no_access" };
      if (row.retired) return { outcome: "unknown" };
      return {
        outcome: row.requests_paused ? "requester_paused" : "requester_form",
        site_id: row.site_id,
        form: await formOf(pool, ref, row),
      };
    },

    async matches(personId, ref, draft) {
      const row = await labelRow(pool, ref);
      if (!row || row.retired) return { error: "not_found" };
      const who = await standing(pool, personId, row.site_id);
      const staff =
        who.kind === "reader" &&
        appRequestSender(heldList(who.held), row.request_sign_in_required) ===
          "staff";
      return staff
        ? requestsLikeDraft(pool, row.site_id, ref, draft)
        : { error: "not_found" };
    },

    async labelPhoto(personId, ref) {
      if (ref.kind !== "asset") return null;
      const opened = await gate(pool, personId, ref);
      if (!opened.open && opened.answer.outcome !== "paused") return null;
      const file = await mainPhotoFile(pool, ref.id);
      const bytes = file && (await readMainPhoto(pool, file));
      return file && bytes ? { file, bytes } : null;
    },

    send,
    sendApp: (personId, address, input) =>
      input.email !== undefined
        ? Promise.resolve({
            error: "invalid",
            field: "email",
            problem: "bad_email",
          })
        : send({ personId, address }, input),

    async status(token) {
      const found = await pool.query<
        RequestRow & {
          site_name: string;
          time_zone: string;
          work_order_status: WorkOrderStatus | null;
        }
      >(
        `SELECT ${REQUEST_COLUMNS}, s.name AS site_name, s.time_zone,
                w.status AS work_order_status
         FROM request r JOIN site s ON s.id = r.site_id
         LEFT JOIN work_order w ON w.id = r.work_order_id
         WHERE r.token_hash = $1 AND r.deleted_at IS NULL`,
        [sha256Hex(token)],
      );
      const r = found.rows[0];
      if (!r) return null;
      const ref: LabelRef = r.asset_id
        ? { kind: "asset", id: r.asset_id }
        : { kind: "location", id: r.location_id };
      const place = await pool.query<{
        name: string;
        code: string;
        location_id: string;
        parent_id: string | null;
      }>(
        ref.kind === "asset"
          ? "SELECT name, code, location_id::text, parent_id::text FROM asset WHERE id = $1"
          : "SELECT hum_location_name(location,$2) AS name, code, id::text AS location_id, parent_id::text FROM location WHERE id = $1",
        ref.kind === "asset"
          ? [ref.id]
          : [ref.id, sessionText("session.records.unplacedAssets")],
      );
      const p = place.rows[0];
      if (!p) return null;
      const photos = await pool.query<{ id: string; verified: boolean }>(
        `SELECT id::text, verified_at IS NOT NULL AS verified FROM media
         WHERE request_id = $1 AND deleted_at IS NULL AND purged_at IS NULL
         ORDER BY created_at, id`,
        [r.id],
      );
      const placeOf: RequestPlace = {
        kind: ref.kind,
        name: p.name,
        code: p.code,
        path: await pathOf(pool, ref.kind, p),
      };
      return {
        site: { name: r.site_name, time_zone: r.time_zone },
        place: placeOf,
        label: labelToken(ref),
        description: r.description,
        sent_at: r.created_at.toISOString(),
        photos: photos.rows,
        messages: await requesterMessages(pool, r.id),
        decision: decisionOf(r),
        email_updates: (await emailUpdatesOf(pool, [r.id])).get(r.id) ?? "none",
      };
    },

    async stopEmails(token) {
      const found = await pool.query<{ id: string; site_id: string }>(
        `SELECT id::text, site_id::text FROM request
         WHERE token_hash = $1 AND deleted_at IS NULL`,
        [sha256Hex(token)],
      );
      const request = found.rows[0];
      if (!request) return null;
      return withActor(pool, `request:${request.id}`, async (tx) => {
        const row = (
          await tx.client.query<{ id: string; stopped: boolean }>(
            `SELECT id::text, stopped_at IS NOT NULL AS stopped FROM request_email
             WHERE request_id = $1 AND deleted_at IS NULL FOR UPDATE`,
            [request.id],
          )
        ).rows[0];
        if (!row) return "none";
        if (row.stopped) return "stopped";
        await updateRecord(tx, "request_email", row.id, {
          stopped_at: new Date(),
        });
        await lockSiteMail(tx.client, request.site_id);
        await dropWaitingMail(tx.client, request.site_id, request.id);
        return "stopped";
      });
    },

    async refusals(personId, token) {
      const found = await pool.query<{
        id: string;
        site_id: string;
        state: RequestRefusals["state"];
        description_version: number;
      }>(
        `SELECT r.id::text, r.site_id::text, r.state,
                coalesce((r.field_versions ->> 'description')::int, 1) AS description_version
         FROM request r JOIN site s ON s.id = r.site_id
         WHERE r.token_hash = $1 AND r.deleted_at IS NULL
           AND r.created_by = $2::text AND ${siteVisibleTo("$3")}`,
        [sha256Hex(token), personId, personId],
      );
      const r = found.rows[0];
      if (!r) return null;
      const held = await rolesAt(pool, personId, r.site_id);
      const mayCorrect = heldList(held).some((role) => role !== "Viewer");
      // The Conflict Inbox's rule for a refusal still waiting: no discard
      // or corrected resend of it yet (`hum_refusal_target`).
      const refused = await pool.query<{
        change_id: string;
        table_name: "request" | "media";
        record_id: string;
        op: string;
        fields: Record<string, unknown>;
        reason: string;
        detail: string | null;
        received_at: Date;
      }>(
        `SELECT ch.change_id, ch.table_name, ch.record_id::text, ch.payload ->> 'op' AS op,
                ch.payload -> 'fields' AS fields, ch.response ->> 'reason' AS reason,
                ch.response ->> 'detail' AS detail, ch.created_at AS received_at
         FROM sync_change ch
         WHERE ch.site_id = $1 AND ch.person_id = $2 AND ch.outcome = 'refused'
           AND ch.payload ->> 'op' IN ('create', 'update', 'command')
           AND ch.response ->> 'detail' IS DISTINCT FROM 'not_resendable'
           AND ((ch.table_name = 'request' AND ch.record_id = $3::uuid)
                OR (ch.table_name = 'media'
                    AND ch.payload -> 'fields' ->> 'request_id' = $3::text))
           AND NOT EXISTS (
             SELECT 1 FROM sync_change action
             WHERE action.site_id = ch.site_id AND action.person_id = ch.person_id
               AND action.table_name = ch.table_name AND action.record_id = ch.record_id
               AND hum_refusal_target(action) = ch.change_id)
         ORDER BY ch.created_at, ch.change_id`,
        [r.site_id, personId, r.id],
      );
      return {
        request_id: r.id,
        site_id: r.site_id,
        state: r.state,
        description_version: r.description_version,
        refusals: refused.rows.map((ch) => {
          const text = ch.fields?.description;
          const kind = ch.fields?.kind;
          return {
            change_id: ch.change_id,
            table_name: ch.table_name,
            record_id: ch.record_id,
            op: ch.op,
            fields:
              ch.table_name === "media"
                ? { kind: typeof kind === "string" ? kind : "photo" }
                : typeof text === "string"
                  ? { description: text }
                  : {},
            reason: ch.reason,
            detail: ch.detail,
            received_at: ch.received_at.toISOString(),
            correctable:
              mayCorrect &&
              ch.table_name === "request" &&
              ch.op === "update" &&
              r.state === "sent" &&
              ch.reason === "invalid" &&
              CORRECTABLE_DETAILS.has(ch.detail ?? ""),
          };
        }),
      };
    },

    async photoParts(token, id) {
      const photo = await photoOf(pool, token, id);
      if (!photo) return { error: "not_found" };
      return {
        received: await received(pool, id),
        verified_at: photo.verified_at?.toISOString() ?? null,
      };
    },

    async putPhotoPart(token, id, index, bytes, sha256) {
      const found = await photoOf(pool, token, id);
      if (!found) return { error: "not_found" };
      try {
        // As the photo's own author, so the database's author rule holds.
        return await withActor(pool, found.created_by, async (tx) => {
          const row = await photoOf(tx.client, token, id, "FOR UPDATE OF m");
          if (!row) return { error: "not_found" } as const;
          if (
            !Number.isSafeInteger(index) ||
            index < 0 ||
            index >= row.part_count
          )
            return { error: "part_out_of_range" } as const;
          if (
            bytes.length !==
            partLengthOf(index, Number(row.byte_size), row.part_size)
          )
            return { error: "part_size_wrong" } as const;
          if (sha256Hex(bytes) !== sha256)
            return { error: "part_hash_wrong" } as const;
          if (index === 0 && !isJpegStart(bytes))
            return { error: "media_invalid" } as const;
          const stored = await tx.client.query<{ sha256: string }>(
            "SELECT sha256 FROM media_part WHERE media_id = $1 AND part_index = $2",
            [id, index],
          );
          const held = stored.rows[0];
          if (held && held.sha256 !== sha256)
            return { error: "part_mismatch" } as const;
          if (!held && !row.verified_at)
            await tx.client.query(
              `INSERT INTO media_part (site_id, media_id, part_index, byte_size, sha256, data)
               VALUES ($1, $2, $3, $4, $5, $6)`,
              [row.site_id, id, index, bytes.length, sha256, bytes],
            );
          const parts = await received(tx.client, id);
          if (row.verified_at || parts.length < row.part_count)
            return {
              received: parts,
              verified_at: row.verified_at?.toISOString() ?? null,
            };
          const verified = await updateRecord<
            RecordFields & { verified_at: Date }
          >(tx, "media", id, { verified_at: new Date() });
          return {
            received: parts,
            verified_at: verified.verified_at.toISOString(),
          };
        });
      } catch (err) {
        const code = refusal(err);
        if (code && isMediaRefusal(code)) return { error: code };
        throw err;
      }
    },

    async photo(token, id) {
      const row = await photoOf(pool, token, id);
      if (!row) return { error: "not_found" };
      if (!row.verified_at) return { error: "media_not_verified" };
      return {
        id: row.id,
        kind: "photo",
        mime_type: row.mime_type,
        byte_size: Number(row.byte_size),
        digest: row.digest,
        verified_at: row.verified_at.toISOString(),
      };
    },

    read: (id, start, end) => media.read(id, start, end),

    async list(personId, siteId, id) {
      const visible = await pool.query(
        `SELECT 1 FROM site s WHERE s.id = $2::uuid AND ${siteVisibleTo("$1")}`,
        [personId, siteId],
      );
      if (visible.rows.length === 0) return { error: "not_found" };
      const held = await rolesAt(pool, personId, siteId);
      const all = mayDo(held, "readSiteRecords");
      if (!all && !heldList(held).includes("Requester"))
        return { error: "not_found" };
      const res = await pool.query<
        RequestRow & { photos: { id: string; verified_at: string | null }[] }
      >(
        `SELECT ${REQUEST_COLUMNS},
                coalesce((SELECT json_agg(json_build_object('id', m.id, 'verified_at', m.verified_at)
                                          ORDER BY m.created_at, m.id)
                          FROM media m WHERE m.request_id = r.id
                            AND m.deleted_at IS NULL AND m.purged_at IS NULL), '[]') AS photos
         FROM request r
         WHERE r.site_id = $1::uuid AND r.deleted_at IS NULL
           AND ($2::boolean OR r.created_by = $3) AND ($4::uuid IS NULL OR r.id = $4)
         ORDER BY r.created_at DESC, r.id`,
        [siteId, all, personId, id ?? null],
      );
      const marks = all
        ? await agentDecisionsOf(
            pool,
            res.rows.filter((r) => r.state !== "sent").map((r) => r.id),
          )
        : new Map<string, RequestAgentDecision>();
      const waiting = all
        ? await agentWaitingOf(
            pool,
            res.rows.filter((r) => r.state === "sent").map((r) => r.id),
          )
        : new Map<string, RequestAgentWaiting>();
      const raised = all
        ? await raisedByOf(
            pool,
            res.rows.map((r) => r.id),
          )
        : new Map<string, RequestRaisedBy>();
      const states = (await emails(siteId))
        ? await emailUpdatesOf(
            pool,
            res.rows.map((r) => r.id),
          )
        : new Map<string, EmailUpdates>();
      return res.rows.map((r) => ({
        id: r.id,
        site_id: siteId,
        asset_id: r.asset_id,
        location_id: r.location_id,
        description: r.description,
        state: r.state,
        work_order_id: all ? r.work_order_id : null,
        reject_reason: r.reject_reason,
        decided_at: r.decided_at?.toISOString() ?? null,
        decided_by: all ? r.decided_by : null,
        decided_by_name: all ? r.decided_by_name : null,
        created_at: r.created_at.toISOString(),
        created_by: r.created_by.startsWith("request:") ? null : r.created_by,
        photos: r.photos.map((p) => ({
          id: p.id,
          verified_at:
            p.verified_at === null
              ? null
              : new Date(p.verified_at).toISOString(),
        })),
        ...(states.has(r.id) ? { email_updates: states.get(r.id) } : {}),
        ...(marks.has(r.id) ? { agent_decision: marks.get(r.id) } : {}),
        ...(waiting.has(r.id) ? { agent_waiting: waiting.get(r.id) } : {}),
        ...(raised.has(r.id) ? { raised_by: raised.get(r.id) } : {}),
      }));
    },

    async mine(personId, siteId) {
      const access = await requesterAt(pool, personId, siteId);
      if (!access) return { error: "not_found" };
      const { rows } = await pool.query<
        RequestRow & {
          place_name: string;
          place_code: string;
          work_order_status: WorkOrderStatus | null;
          photos: { id: string; verified: boolean }[];
        }
      >(
        `SELECT ${REQUEST_COLUMNS},
                coalesce(a.name, hum_location_name(l, $3)) AS place_name,
                coalesce(a.code, l.code) AS place_code, w.status AS work_order_status,
                coalesce((SELECT json_agg(json_build_object('id', m.id, 'verified', m.verified_at IS NOT NULL)
                                          ORDER BY m.created_at, m.id)
                          FROM media m WHERE m.request_id = r.id
                            AND m.deleted_at IS NULL AND m.purged_at IS NULL), '[]') AS photos
         FROM request r JOIN location l ON l.id = r.location_id
         LEFT JOIN asset a ON a.id = r.asset_id
         LEFT JOIN work_order w ON w.id = r.work_order_id
           AND w.site_id = r.site_id AND w.deleted_at IS NULL
         WHERE r.site_id = $1::uuid AND r.created_by = $2 AND r.deleted_at IS NULL
         ORDER BY r.created_at DESC, r.id`,
        [siteId, personId, sessionText("session.records.unplacedAssets")],
      );
      const messages = await requesterMessagesOf(
        pool,
        rows.map((r) => r.id),
      );
      return {
        site_id: siteId,
        may_report: access.mayReport,
        requests: rows.map((r) => {
          const read = messages.filter((m) => m.request_id === r.id);
          const ref: LabelRef = r.asset_id
            ? { kind: "asset", id: r.asset_id }
            : { kind: "location", id: r.location_id };
          return {
            id: r.id,
            place: { kind: ref.kind, name: r.place_name, code: r.place_code },
            label: labelToken(ref),
            description: r.description,
            sent_at: r.created_at.toISOString(),
            photos: r.photos,
            messages: read.map((m) => m.message),
            decision: myDecisionOf(r),
            updates: [
              ...(r.decided_at ? [r.decided_at.toISOString()] : []),
              ...read.map((m) => m.version_id),
            ],
          };
        }),
      };
    },

    async myLabels(personId, siteId) {
      const access = await requesterAt(pool, personId, siteId);
      if (!access) return { error: "not_found" };
      if (!access.mayReport) return { error: "not_allowed" };
      return codesAt(pool, siteId, "open");
    },

    async emailAddress(personId, siteId, requestId) {
      const held = await adminAt(pool, personId, siteId);
      if ("error" in held) return held;
      const request = await pool.query(
        "SELECT 1 FROM request WHERE id = $1 AND site_id = $2 AND deleted_at IS NULL",
        [requestId, siteId],
      );
      if (request.rows.length === 0) return { error: "not_found" };
      return { address: await requestEmailAddress(pool, siteId, requestId) };
    },

    async codes(personId, siteId) {
      const held = await adminAt(pool, personId, siteId);
      if ("error" in held) return held;
      return codesAt(pool, siteId, "every");
    },

    decide: (personId, requestId, decision) =>
      triage.decide(personId, requestId, decision),

    async pause(personId, ref, paused) {
      return withActor(pool, personId, async (tx) => {
        const row = await labelRow(tx.client, ref, undefined, true);
        if (!row) return { error: "not_found" } as const;
        const held = await adminAt(tx.client, personId, row.site_id);
        if ("error" in held) return held;
        if (row.requests_paused !== paused) {
          await actAs(tx, held, "editSites");
          await updateRecord(tx, ref.kind, ref.id, { requests_paused: paused });
        }
        return {
          kind: ref.kind,
          id: ref.id,
          name: row.name,
          code: row.code,
          paused,
        };
      });
    },
  };
}

async function codesAt(
  db: Db,
  siteId: string,
  which: "every" | "open",
): Promise<RequestCode[]> {
  const res = await db.query<RequestCode>(
    `SELECT 'asset' AS kind, id::text, name, code, requests_paused AS paused
     FROM asset WHERE site_id = $1::uuid AND deleted_at IS NULL AND undone_at IS NULL
       AND ($3::boolean OR (NOT requests_paused AND state <> 'retired'))
     UNION ALL
     SELECT 'location', id::text, hum_location_name(location,$2), code, requests_paused
     FROM location WHERE site_id = $1::uuid AND deleted_at IS NULL AND undone_at IS NULL
       AND ($3::boolean OR NOT requests_paused)
     ORDER BY code, id`,
    [siteId, sessionText("session.records.unplacedAssets"), which === "every"],
  );
  return res.rows;
}

async function requesterAt(
  db: Db,
  personId: string,
  siteId: string,
): Promise<{ mayReport: boolean } | null> {
  const found = await db.query<{ request_sign_in_required: boolean }>(
    `SELECT s.request_sign_in_required FROM site s
     WHERE s.id = $2::uuid AND ${siteVisibleTo("$1")}`,
    [personId, siteId],
  );
  const site = found.rows[0];
  if (!site) return null;
  const held = heldList(await rolesAt(db, personId, siteId));
  if (!held.includes("Requester")) return null;
  const sender = appRequestSender(held, site.request_sign_in_required);
  return { mayReport: sender !== null };
}

/** An Admin of the site: who may change its request settings and pause its labels. */
async function adminAt(
  db: Db,
  personId: string,
  siteId: string,
): Promise<HeldRoles | RequestsError> {
  const visible = await db.query(
    `SELECT 1 FROM site s WHERE s.id = $2::uuid AND ${siteVisibleTo("$1")}`,
    [personId, siteId],
  );
  if (visible.rows.length === 0) return { error: "not_found" };
  const held = await rolesAt(db, personId, siteId);
  if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };
  return mayEditSite(held) ? held : { error: "not_allowed" };
}

function decisionOf(
  r: RequestRow & { work_order_status: WorkOrderStatus | null },
): RequestDecision {
  if (r.state === "sent" || !r.decided_at) return { state: "sent" };
  if (r.state === "rejected")
    return {
      state: "rejected",
      decided_at: r.decided_at.toISOString(),
      reason: r.reject_reason ?? "",
    };
  return {
    state: r.state,
    decided_at: r.decided_at.toISOString(),
    work_order_status: r.work_order_status ?? "approved",
  };
}

function myDecisionOf(
  r: RequestRow & { work_order_status: WorkOrderStatus | null },
): MyRequestDecision {
  const decision = decisionOf(r);
  return "work_order_status" in decision
    ? { ...decision, work_order_status: r.work_order_status }
    : decision;
}
