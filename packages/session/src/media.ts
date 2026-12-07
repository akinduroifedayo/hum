import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/session";
import { viewerMay } from "./guests.ts";
import { isObject } from "./parse.ts";
import { type Action, isRole, type Role } from "./roles.ts";
import type { ReasonProblem } from "./work-order-lifecycle.ts";

/**
 * Photos and recordings on a work order (#160, WO rule 20, AI rule 9, Doc
 * rule 9). A file's details sync as a small `media` record; its bytes go up
 * in parts over their own resumable channel, and only Hum says when it is
 * verified.
 */

export const mediaKinds = ["photo", "recording"] as const;
export type MediaKind = (typeof mediaKinds)[number];

/** The one file type each kind is stored as. */
export const MEDIA_MIME_TYPES: Record<MediaKind, string> = {
  photo: "image/jpeg",
  recording: "audio/mp4",
};

/** The part size phones send. Hum accepts any part size in the bounds below. */
export const MEDIA_PART_BYTES = 1024 * 1024;
export const MIN_MEDIA_PART_BYTES = 64 * 1024;
export const MAX_MEDIA_PART_BYTES = 4 * 1024 * 1024;

/** Doc rule 9: the proposed default for a site's largest file. */
export const DEFAULT_MAX_FILE_BYTES = 100 * 1024 * 1024;

export const recordingKeeps = ["days", "forever", "until_confirmed"] as const;
export type RecordingKeep = (typeof recordingKeeps)[number];
export const DEFAULT_RECORDING_KEEP_DAYS = 90;
export const MAX_RECORDING_KEEP_DAYS = 3650;

/**
 * The languages Hum fills close-out drafts in (AI rule 9, #165): a site
 * picks one, English by default. A technician may speak any language; the
 * transcript stays in it.
 */
export const siteLanguages = [
  "en",
  "es",
  "fr",
  "de",
  "pt",
  "it",
  "nl",
  "pl",
] as const;
export type SiteLanguage = (typeof siteLanguages)[number];

export const siteLanguageLabels: Record<SiteLanguage, string> = perLanguage(
  () => ({
    en: t("session.media.siteLanguageLabels.en"),
    es: t("session.media.siteLanguageLabels.es"),
    fr: t("session.media.siteLanguageLabels.fr"),
    de: t("session.media.siteLanguageLabels.de"),
    pt: t("session.media.siteLanguageLabels.pt"),
    it: t("session.media.siteLanguageLabels.it"),
    nl: t("session.media.siteLanguageLabels.nl"),
    pl: t("session.media.siteLanguageLabels.pl"),
  }),
);

export const DEFAULT_SITE_LANGUAGE: SiteLanguage = "en";

export function isSiteLanguage(value: unknown): value is SiteLanguage {
  return (siteLanguages as readonly unknown[]).includes(value);
}

/**
 * What a site keeps and accepts, and the language its close-out drafts are
 * filled in (AI rule 9's site settings): carried on its sync row and the
 * sites API.
 */
export interface SiteMediaSettings {
  max_file_bytes: number;
  recording_keep: RecordingKeep;
  /** Days a recording is kept when `recording_keep` is `days`. */
  recording_keep_days: number | null;
  language: SiteLanguage;
}

export const DEFAULT_SITE_MEDIA: SiteMediaSettings = {
  max_file_bytes: DEFAULT_MAX_FILE_BYTES,
  recording_keep: "days",
  recording_keep_days: DEFAULT_RECORDING_KEEP_DAYS,
  language: DEFAULT_SITE_LANGUAGE,
};

export const SITE_MEDIA_FIELDS = [
  "max_file_bytes",
  "recording_keep",
  "recording_keep_days",
  "language",
] as const;
export type SiteMediaField = (typeof SITE_MEDIA_FIELDS)[number];

const isKeep = (v: unknown): v is RecordingKeep =>
  (recordingKeeps as readonly unknown[]).includes(v);

const count = (v: unknown): number | null => {
  const n = typeof v === "string" && /^\d+$/.test(v) ? Number(v) : v;
  return typeof n === "number" && Number.isSafeInteger(n) ? n : null;
};

/** A site's media settings from its sync row or API answer; the defaults where a field is missing. */
export function siteMediaOf(row: unknown): SiteMediaSettings {
  if (!isObject(row)) return DEFAULT_SITE_MEDIA;
  const max = count(row.max_file_bytes);
  return {
    max_file_bytes: max !== null && max > 0 ? max : DEFAULT_MAX_FILE_BYTES,
    recording_keep: isKeep(row.recording_keep)
      ? row.recording_keep
      : DEFAULT_SITE_MEDIA.recording_keep,
    recording_keep_days:
      "recording_keep_days" in row
        ? count(row.recording_keep_days)
        : DEFAULT_RECORDING_KEEP_DAYS,
    language: isSiteLanguage(row.language)
      ? row.language
      : DEFAULT_SITE_LANGUAGE,
  };
}

export type SiteMediaProblem =
  | "bad_size"
  | "bad_keep"
  | "bad_days"
  | "bad_language";

/** Reads the media settings a site edit sends, or the first malformed one. */
export function siteMediaChangesOf(
  body: Record<string, unknown>,
):
  | Partial<SiteMediaSettings>
  | { field: SiteMediaField; problem: SiteMediaProblem } {
  const out: Partial<SiteMediaSettings> = {};
  if ("max_file_bytes" in body) {
    const n = body.max_file_bytes;
    if (typeof n !== "number" || !Number.isSafeInteger(n) || n <= 0)
      return { field: "max_file_bytes", problem: "bad_size" };
    out.max_file_bytes = n;
  }
  if ("recording_keep" in body) {
    if (!isKeep(body.recording_keep))
      return { field: "recording_keep", problem: "bad_keep" };
    out.recording_keep = body.recording_keep;
  }
  if ("recording_keep_days" in body) {
    const n = body.recording_keep_days;
    if (
      n !== null &&
      (typeof n !== "number" ||
        !Number.isInteger(n) ||
        n < 1 ||
        n > MAX_RECORDING_KEEP_DAYS)
    )
      return { field: "recording_keep_days", problem: "bad_days" };
    out.recording_keep_days = n;
  }
  if ("language" in body) {
    if (!isSiteLanguage(body.language))
      return { field: "language", problem: "bad_language" };
    out.language = body.language;
  }
  return out;
}

/**
 * Who may attach a photo or recording to a work order: anyone holding one
 * of the work order rows of the role table. No row of its own exists in the
 * spec yet; this list is the one place that decides it.
 */
export const ATTACH_MEDIA_ACTIONS = [
  "startAndCompleteWork",
  "editWorkOrders",
  "planWorkOrders",
  "closeWorkOrders",
  "moveBackOrCancelWorkOrders",
] as const satisfies readonly [Action, ...Action[]];

export function mayAttachMedia(
  roles: readonly Role[],
  /** A guest, on work assigned to them (#176). */
  guest = false,
): boolean {
  return ATTACH_MEDIA_ACTIONS.some((action) =>
    viewerMay({ roles, guest }, action),
  );
}

/** AI rule 9: besides the speaker, these roles at the site may play a recording. */
export const PLAY_ANY_RECORDING_ROLES: readonly Role[] = [
  "Supervisor",
  "Manager",
  "Admin",
];

export function mayPlayRecording(
  roles: readonly Role[],
  speaker: string,
  personId: string,
): boolean {
  return (
    speaker === personId ||
    roles.some((role) => PLAY_ANY_RECORDING_ROLES.includes(role))
  );
}

/** AI rule 9: an Admin at the site deletes a recording. */
export const DELETE_RECORDING_ROLES: readonly Role[] = ["Admin"];

export function mayDeleteRecording(roles: readonly Role[]): boolean {
  return roles.some((role) => DELETE_RECORDING_ROLES.includes(role));
}

/** WO rule 20: who marks a file that can never arrive Missing, at the file's site, highest first. */
export const MARK_MEDIA_MISSING_ROLES: readonly Role[] = [
  "Admin",
  "Manager",
  "Supervisor",
];

/** The role a mark is made in: the highest of the three the person holds, or null. */
export function markMissingRole(roles: readonly Role[]): Role | null {
  return MARK_MEDIA_MISSING_ROLES.find((role) => roles.includes(role)) ?? null;
}

export function mayMarkMediaMissing(roles: readonly Role[]): boolean {
  return markMissingRole(roles) !== null;
}

export function partCountOf(byteSize: number, partSize: number): number {
  return Math.ceil(byteSize / partSize);
}

/** The length of part `index`: the part size, and the remainder for the last. */
export function partLengthOf(
  index: number,
  byteSize: number,
  partSize: number,
): number {
  return Math.min(partSize, byteSize - index * partSize);
}

/** WO rule 20: a file marked Missing, by whom (their name then), in which role, and why. */
export interface MediaMissing {
  at: string;
  by: string;
  name: string;
  role: Role;
  reason: string;
}

export interface Media {
  id: string;
  site_id: string;
  work_order_id: string;
  kind: MediaKind;
  mime_type: string;
  byte_size: number;
  part_size: number;
  part_count: number;
  duration_ms: number | null;
  digest: string;
  verified_at: string | null;
  purged_at: string | null;
  purge_reason: "retention" | "deleted" | null;
  deleted_at: string | null;
  missing: MediaMissing | null;
  /** Hum verified it after it was marked Missing; only the work order's own answer says so. */
  arrived_after_missing: boolean;
  /** The person who took it: for a recording, the speaker. */
  created_by: string;
  created_at: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id = (v: unknown): string | null =>
  typeof v === "string" && UUID.test(v) ? v.toLowerCase() : null;
const time = (v: unknown): string | null => {
  if (v instanceof Date) return v.toISOString();
  return typeof v === "string" && !Number.isNaN(Date.parse(v))
    ? new Date(v).toISOString()
    : null;
};

/** The Missing mark on a media row (database columns or serialized `Media.missing`), or null. */
export function mediaMissingOf(
  row: Record<string, unknown>,
): MediaMissing | null {
  const nested = row.missing;
  if (isObject(nested)) {
    const at = time(nested.at);
    const { by, name, role, reason } = nested;
    return at &&
      typeof by === "string" &&
      typeof name === "string" &&
      typeof role === "string" &&
      isRole(role) &&
      typeof reason === "string"
      ? { at, by, name, role, reason }
      : null;
  }
  const at = time(row.missing_at);
  const {
    missing_by: by,
    missing_by_name: name,
    missing_by_role: role,
    missing_reason: reason,
  } = row;
  return at &&
    typeof by === "string" &&
    typeof name === "string" &&
    typeof role === "string" &&
    isRole(role) &&
    typeof reason === "string"
    ? { at, by, name, role, reason }
    : null;
}

/** A media row from sync or the API; `created_by` and `created_at` may be absent on a phone's own unsent one. */
export function mediaOf(row: unknown): Media | null {
  if (!isObject(row)) return null;
  const mediaId = id(row.id);
  const site = id(row.site_id);
  const order = id(row.work_order_id);
  const byteSize = count(row.byte_size);
  const partSize = count(row.part_size);
  const partCount = count(row.part_count);
  const kind = row.kind;
  if (
    !mediaId ||
    !site ||
    !order ||
    (kind !== "photo" && kind !== "recording") ||
    typeof row.mime_type !== "string" ||
    byteSize === null ||
    partSize === null ||
    partCount === null ||
    typeof row.digest !== "string"
  )
    return null;
  const reason = row.purge_reason;
  return {
    id: mediaId,
    site_id: site,
    work_order_id: order,
    kind,
    mime_type: row.mime_type,
    byte_size: byteSize,
    part_size: partSize,
    part_count: partCount,
    duration_ms: count(row.duration_ms),
    digest: row.digest,
    verified_at: time(row.verified_at),
    purged_at: time(row.purged_at),
    purge_reason:
      reason === "retention" || reason === "deleted" ? reason : null,
    deleted_at: time(row.deleted_at),
    missing: mediaMissingOf(row),
    arrived_after_missing: row.arrived_after_missing === true,
    created_by: typeof row.created_by === "string" ? row.created_by : "",
    created_at: time(row.created_at),
  };
}

/** Still attached and its bytes kept: it counts toward Uploading and the Close gate. */
export function isLiveMedia(media: Media): boolean {
  return media.deleted_at === null && media.purged_at === null;
}

/** WO rule 20: live, not verified and not marked Missing, so Close waits for it. */
export function isAwaitedMedia(media: Media): boolean {
  return (
    isLiveMedia(media) && media.verified_at === null && media.missing === null
  );
}

/**
 * How many of a record's live photos and recordings Hum has verified; null
 * with none. A file marked Missing and not verified counts in neither.
 */
export function mediaProgress(
  media: readonly Media[],
): { verified: number; total: number } | null {
  const live = media.filter(
    (m) => isLiveMedia(m) && (m.verified_at !== null || m.missing === null),
  );
  if (live.length === 0) return null;
  return {
    verified: live.filter((m) => m.verified_at !== null).length,
    total: live.length,
  };
}

/** `42 MB`, `1.5 GB`, `800 KB`: a file size in decimal-free MB where it can. */
export function fileSizeText(bytes: number): string {
  const MB = 1024 * 1024;
  if (bytes >= 1024 * MB) {
    const gb = bytes / (1024 * MB);
    return t("session.media.fileSizeText", {
      value: Number.isInteger(gb) ? gb : gb.toFixed(1),
    });
  }
  if (bytes >= MB) {
    const mb = bytes / MB;
    return t("session.media.fileSizeText.2", {
      value: Number.isInteger(mb) ? mb : mb.toFixed(1),
    });
  }
  return t("session.media.fileSizeText.3", {
    max: Math.max(1, Math.round(bytes / 1024)),
  });
}

/** `0:42`, `12:05`, `1:02:09`: a recording's length. */
export function durationText(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/** The refusals a media create, part upload, play or delete can answer. */
export const MEDIA_REFUSALS = [
  "file_too_large",
  "media_unknown",
  "media_invalid",
  "media_fixed",
  "media_work_order_missing",
  "part_out_of_range",
  "part_size_wrong",
  "part_hash_wrong",
  "part_mismatch",
  "media_digest_mismatch",
  "media_not_verified",
  "media_gone",
  "media_verified",
  "media_already_missing",
] as const;
export type MediaRefusal = (typeof MEDIA_REFUSALS)[number];

export function isMediaRefusal(value: unknown): value is MediaRefusal {
  return (MEDIA_REFUSALS as readonly unknown[]).includes(value);
}

export type MediaError =
  | { error: "not_found" }
  | { error: "not_allowed" }
  | { error: "bad_request" }
  | { error: "work_order_locked" }
  | { error: "invalid"; field: "reason"; problem: ReasonProblem }
  | { error: MediaRefusal };

/** `GET /api/media/:id/parts`: the parts Hum holds, and when it verified the whole file. */
export interface MediaParts {
  received: number[];
  verified_at: string | null;
}

export function parseMediaParts(body: unknown): MediaParts | null {
  if (
    !isObject(body) ||
    !Array.isArray(body.received) ||
    !body.received.every((n) => Number.isSafeInteger(n) && n >= 0)
  )
    return null;
  const verified = body.verified_at;
  if (verified !== null && time(verified) === null) return null;
  return {
    received: body.received as number[],
    verified_at: verified === null ? null : time(verified),
  };
}
