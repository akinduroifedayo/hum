import {
  durationText,
  fileSizeText,
  isLocked,
  MEDIA_MIME_TYPES,
  MEDIA_PART_BYTES,
  type MediaKind,
  mayAttachMedia,
  mayPlayRecording,
  mediaOf,
  partCountOf,
  peaksOf,
  type Role,
  siteClock,
  type WorkOrderStatus,
} from "@hum/session";
import { mediaDigest, sha256 } from "@hum/sync";
import type {
  DeviceStore,
  MediaItem,
  ReadPart,
  SyncState,
} from "@hum/sync/device";
import { type Pill, recordPill, stateTag } from "../locations/view.ts";
import { workOrderCopy as words } from "./copy.ts";

/** The site as a file's size is judged against it (Doc rule 9), and its clock for a Missing mark. */
export interface FileLimit {
  name: string;
  max_file_bytes: number;
  time_zone: string;
}

const noun = (kind: MediaKind) =>
  kind === "photo" ? words.aPhoto : words.aVoiceNote;

export type FilePlan =
  | { ok: true; part_size: number; part_count: number }
  | { ok: false; problem: string };

/** How a file goes up in parts, or why it can't: the site's own limit, never a law (DESIGN.md #146). */
export function planFile(
  kind: MediaKind,
  byteSize: number,
  site: FileLimit,
): FilePlan {
  if (!(byteSize > 0))
    return { ok: false, problem: words.notSaved(noun(kind)) };
  if (byteSize > site.max_file_bytes)
    return {
      ok: false,
      problem: words.tooLarge(
        noun(kind),
        fileSizeText(byteSize),
        site.name,
        fileSizeText(site.max_file_bytes),
      ),
    };
  return {
    ok: true,
    part_size: MEDIA_PART_BYTES,
    part_count: partCountOf(byteSize, MEDIA_PART_BYTES),
  };
}

/** The file's digest as Hum checks it: read part by part, never whole. */
export async function fileDigest(
  path: string,
  byteSize: number,
  partSize: number,
  readPart: ReadPart,
): Promise<string> {
  const hashes: Uint8Array[] = [];
  for (let at = 0; at < byteSize; at += partSize) {
    const length = Math.min(partSize, byteSize - at);
    const bytes = await readPart(path, at, length);
    if (bytes.length !== length) throw new Error("file shorter than its size");
    hashes.push(sha256(bytes));
  }
  return mediaDigest(hashes);
}

export type Taken = (
  | { workOrderId: string; commentId?: string }
  | { requestId: string }
) & {
  siteId: string;
  kind: MediaKind;
  /** The file in the person's media folder. */
  path: string;
  byteSize: number;
  durationMs: number | null;
  /** A recording's 48 peaks from its meter levels (#282); none for a photo. */
  peaks?: number[] | null;
};

export type AttachResult =
  | { ok: true; media_id: string }
  | { ok: false; problem: string };

/**
 * Attaches a photo or recording taken on this phone: checks the site's
 * largest file first, then stores its details and the file to upload.
 */
export async function attachTaken(
  store: DeviceStore,
  taken: Taken,
  site: FileLimit,
  readPart: ReadPart,
  mayQueue?: () => boolean,
): Promise<AttachResult> {
  const plan = planFile(taken.kind, taken.byteSize, site);
  if (!plan.ok) return plan;
  let digest: string;
  try {
    digest = await fileDigest(
      taken.path,
      taken.byteSize,
      plan.part_size,
      readPart,
    );
  } catch {
    return { ok: false, problem: words.notSaved(noun(taken.kind)) };
  }
  if (mayQueue && !mayQueue())
    return { ok: false, problem: words.notSaved(noun(taken.kind)) };
  const { media_id } = store.attachMedia({
    siteId: taken.siteId,
    ...("requestId" in taken
      ? { recordTable: "request", recordId: taken.requestId }
      : taken.commentId
        ? {
            recordTable: "comment",
            recordId: taken.commentId,
            workOrderId: taken.workOrderId,
          }
        : { recordTable: "work_order", recordId: taken.workOrderId }),
    path: taken.path,
    fields: {
      kind: taken.kind,
      mime_type: MEDIA_MIME_TYPES[taken.kind],
      byte_size: taken.byteSize,
      part_size: plan.part_size,
      part_count: plan.part_count,
      duration_ms: taken.kind === "recording" ? taken.durationMs : null,
      digest,
      ...(taken.kind === "recording" && taken.peaks
        ? { peaks: taken.peaks }
        : {}),
    },
  });
  return { ok: true, media_id };
}

/** Why a photo or recording needs review, in plain words. */
export function mediaReason(item: MediaItem, site: FileLimit): string | null {
  if (item.sync !== "needs_review") return null;
  if (item.failure === "file_missing") return words.fileMissing;
  if (item.failure === "file_changed") return words.fileChanged;
  if (item.failure) return words.fileNotWhole;
  const refusal = item.refusal;
  if (refusal?.detail === "file_too_large")
    return words.fileLimit(site.name, fileSizeText(site.max_file_bytes));
  if (refusal?.reason === "not_allowed") return words.fileRole;
  if (refusal?.detail === "work_order_locked") return words.fileLocked;
  if (
    refusal?.reason === "unknown_record" ||
    refusal?.reason === "wrong_site" ||
    refusal?.detail === "media_work_order_missing"
  )
    return words.why.gone;
  return words.fileRefused;
}

export interface AttachmentRow {
  id: string;
  kind: MediaKind;
  /** The file on this phone, or null when it comes from Hum. */
  path: string | null;
  verified: boolean;
  /** `0:42` for a recording. */
  length: string | null;
  /** A recording's saved length, shown until the audio loads. */
  durationMs: number | null;
  /**
   * A recording's waveform as this phone sent it (#282), while Hum's copy of
   * the row hasn't come back; Hum's copy never carries it, so after that the
   * page asks Hum for it.
   */
  peaks: number[] | null;
  /** AI rule 9: the speaker and the site's Supervisors, Managers and Admins. */
  mayPlay: boolean;
  playRestricted: boolean;
  pill: Pill;
  /** WO rule 20: `Marked missing by Sam Kim, Supervisor · 15:40`, while the mark stands. */
  missing: string | null;
  /** The mark's reason in quotes. */
  missingReason: string | null;
  label: string;
}

export interface AttachmentsView {
  /** The `Photo` and `Voice note` tiles. */
  capture: boolean;
  rows: AttachmentRow[];
}

export function attachmentsOf(
  items: readonly MediaItem[],
  who: { roles: readonly Role[]; personId: string; guest?: boolean },
  status: WorkOrderStatus,
  site: FileLimit,
): AttachmentsView {
  const rows = items.flatMap((item): AttachmentRow[] => {
    const media = mediaOf(item.data);
    if (!media) return [];
    const recording = media.kind === "recording";
    const length = recording ? durationText(media.duration_ms ?? 0) : null;
    const missing = item.missing
      ? words.markedBy(
          item.missing.name,
          item.missing.role,
          siteClock(item.missing.at, site.time_zone),
        )
      : null;
    const missingReason = item.missing
      ? words.quoted(item.missing.reason)
      : null;
    const pill =
      missing && item.sync === "synced"
        ? { label: words.missing, tone: "slate" as const, reason: null }
        : recordPill(
            item.sync === "synced"
              ? null
              : { ...stateTag(item.sync), reason: mediaReason(item, site) },
          );
    // A row with no author yet is this person's own, not yet sent.
    const speaker = media.created_by || who.personId;
    const playRestricted =
      recording && !mayPlayRecording(who.roles, speaker, who.personId);
    return [
      {
        id: item.id,
        kind: media.kind,
        path: item.path,
        verified: item.verified,
        length,
        durationMs: recording ? (media.duration_ms ?? null) : null,
        peaks: recording && !playRestricted ? peaksOf(item.data.peaks) : null,
        mayPlay:
          recording && (item.path !== null || item.verified) && !playRestricted,
        playRestricted,
        pill,
        missing,
        missingReason,
        label: [
          length
            ? playRestricted
              ? words.restrictedRecording(length)
              : words.voiceNoteRow(length)
            : words.photo,
          pill.label,
          pill.reason,
          missing,
          missingReason,
        ]
          .filter(Boolean)
          .join(", "),
      },
    ];
  });
  return {
    capture: mayAttachMedia(who.roles, who.guest) && !isLocked(status),
    rows,
  };
}

/**
 * WO rule 20: a work order's photos and recordings that Hum hasn't
 * verified. A refused one never reached Hum, and a Supervisor, Manager or
 * Admin may mark one that can't arrive Missing; neither holds Close.
 */
export function mediaWaiting(
  items: readonly Pick<MediaItem, "verified" | "refusal" | "missing">[],
): number {
  return items.filter(
    (m) => !m.verified && m.refusal === null && m.missing === null,
  ).length;
}

/** A work order's sync tag: `Uploading · 1 of 3 files verified` while its files are on their way. */
export function workOrderPill(
  sync: SyncState,
  media: { verified: number; total: number } | null,
): Pill | null {
  if (sync === "synced") return null;
  if (sync === "uploading" && media && media.verified < media.total)
    return {
      label: words.uploadingVerified(media.verified, media.total),
      tone: "focus",
      reason: null,
    };
  return { ...stateTag(sync), reason: null };
}

/**
 * A recording row's mono time (DESIGN.md *Recording row*): `0:12 / 0:40`
 * while it plays or waits paused part way, else its length. `player` is the
 * player's status when this row is the one loaded, else null.
 */
export function playbackText(
  length: string,
  player: {
    currentTime: number;
    duration: number;
    didJustFinish: boolean;
  } | null,
): string {
  if (
    !player ||
    player.currentTime <= 0 ||
    player.didJustFinish ||
    player.currentTime > player.duration
  )
    return length;
  return words.playbackPosition(
    durationText(Math.floor(player.currentTime) * 1000),
    length,
  );
}

/** What assistive tech hears when a recording stops: `Stopped, 42 seconds`. */
export function stoppedText(ms: number): string {
  return words.stoppedAfter(Math.max(0, Math.round(ms / 1000)));
}
