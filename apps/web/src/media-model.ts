import {
  durationText,
  isAwaitedMedia,
  isLiveMedia,
  isLocked,
  type Media,
  type MediaKind,
  mayDeleteRecording,
  mayMarkMediaMissing,
  mayPlayRecording,
  mediaProgress,
  type Role,
  siteClock,
  type WorkOrderStatus,
} from "@hum/session";
import { mediaCopy as words } from "./media-copy.ts";
import { reasonError } from "./work-orders-model.ts";

/** One photo or recording as the work sheet shows it (#160, AI rule 9). */
export interface MediaItem {
  id: string;
  kind: MediaKind;
  /** Hum serves its bytes to this person now: verified, kept, and for a recording one they may play. */
  loads: boolean;
  line: string;
  length: string | null;
  /** A recording's saved length in milliseconds (#282: the waveform's clock before the audio loads). */
  durationMs: number | null;
  /** Who may play a recording this person can't. */
  note: string | null;
  deletable: boolean;
  /** A second, muted line: a Missing mark's reason in quotes, or that a file arrived after its mark. */
  detail: string | null;
  /** WO rule 20: shows the `Missing` pill; `line` says who marked it, `detail` why. */
  missing: boolean;
  /** This person may mark it Missing now. */
  markable: boolean;
}

export interface Viewer {
  roles: readonly Role[];
  personId: string;
  timeZone: string;
}

function lineOf(media: Media, timeZone: string): string {
  if (!isLiveMedia(media))
    return media.purge_reason === "deleted"
      ? words.deletedByAdmin
      : words.cleared;
  if (media.missing)
    return words.markedBy(
      media.missing.name,
      media.missing.role,
      siteClock(media.missing.at, timeZone),
    );
  if (media.verified_at === null) return words.uploading;
  return words.verifiedAt(siteClock(media.verified_at, timeZone));
}

function detailOf(media: Media): string | null {
  if (!isLiveMedia(media)) return null;
  if (media.missing) return words.quoted(media.missing.reason);
  return media.arrived_after_missing ? words.arrivedAfterMissing : null;
}

export function mediaItemOf(
  media: Media,
  viewer: Viewer,
  status: WorkOrderStatus,
): MediaItem {
  const live = isLiveMedia(media);
  const recording = media.kind === "recording";
  const plays =
    !recording ||
    mayPlayRecording(viewer.roles, media.created_by, viewer.personId);
  return {
    id: media.id,
    kind: media.kind,
    loads: live && media.verified_at !== null && plays,
    line: lineOf(media, viewer.timeZone),
    detail: detailOf(media),
    length:
      recording && media.duration_ms !== null
        ? durationText(media.duration_ms)
        : null,
    durationMs: recording ? media.duration_ms : null,
    note: recording && live && !plays ? words.playOnly : null,
    deletable: recording && live && mayDeleteRecording(viewer.roles),
    missing: live && media.missing !== null,
    markable:
      isAwaitedMedia(media) &&
      !isLocked(status) &&
      mayMarkMediaMissing(viewer.roles),
  };
}

export function mediaItems(
  media: readonly Media[],
  viewer: Viewer,
  status: WorkOrderStatus,
): { photos: MediaItem[]; recordings: MediaItem[] } {
  const items = media.map((m) => mediaItemOf(m, viewer, status));
  return {
    photos: items.filter((i) => i.kind === "photo"),
    recordings: items.filter((i) => i.kind === "recording"),
  };
}

/** WO rule 20: Close waits while any kept photo or recording is neither verified nor marked Missing. */
export function closeWaits(media: readonly Media[]): boolean {
  const progress = mediaProgress(media);
  return progress !== null && progress.verified < progress.total;
}

export interface UploadCard {
  title: string;
  count: string;
  verified: number;
  total: number;
  /** Why Close waits; none on a Closed or Cancelled work order. */
  waits: string | null;
}

/** The work order's Uploading card (DESIGN #145, `144-09`), or null once Hum has verified everything. */
export function uploadCardOf(
  media: readonly Media[],
  status: WorkOrderStatus,
): UploadCard | null {
  const progress = mediaProgress(media);
  if (!progress || progress.verified === progress.total) return null;
  const waiting = media.filter(isAwaitedMedia);
  return {
    title: words.uploadingTitle(
      waiting.filter((m) => m.kind === "photo").length,
      waiting.filter((m) => m.kind === "recording").length,
    ),
    count: words.verifiedCount(progress.verified, progress.total),
    verified: progress.verified,
    total: progress.total,
    waits: isLocked(status) ? null : words.closeWaits,
  };
}

/** The Mark missing reason's problem, naming the work order its readers open. */
export function markReasonError(text: string, code: string): string | null {
  return text.trim() === "" ? words.markReasonBlank(code) : reasonError(text);
}

/** What the Mark missing dialog says when Hum refuses the mark. */
export function markProblem(error: string): string {
  switch (error) {
    case "not_allowed":
      return words.markRefused;
    case "media_verified":
      return words.markArrived;
    case "media_already_missing":
      return words.markTaken;
    case "work_order_locked":
      return words.markLocked;
    case "no_connection":
      return words.markNoConnection;
    default:
      return words.markFailed;
  }
}
