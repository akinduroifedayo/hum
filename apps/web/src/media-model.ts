import {
  durationText,
  isLiveMedia,
  isLocked,
  type Media,
  type MediaKind,
  mayDeleteRecording,
  mayPlayRecording,
  mediaProgress,
  type Role,
  siteClock,
  type WorkOrderStatus,
} from "@hum/session";
import { mediaCopy as words } from "./media-copy.ts";

/** One photo or recording as the work sheet shows it (#160, AI rule 9). */
export interface MediaItem {
  id: string;
  kind: MediaKind;
  /** Hum serves its bytes to this person now: verified, kept, and for a recording one they may play. */
  loads: boolean;
  line: string;
  length: string | null;
  /** Who may play a recording this person can't. */
  note: string | null;
  deletable: boolean;
}

export interface Viewer {
  roles: readonly Role[];
  personId: string;
  timeZone: string;
}

export function mediaItemOf(media: Media, viewer: Viewer): MediaItem {
  const live = isLiveMedia(media);
  const recording = media.kind === "recording";
  const plays =
    !recording ||
    mayPlayRecording(viewer.roles, media.created_by, viewer.personId);
  return {
    id: media.id,
    kind: media.kind,
    loads: live && media.verified_at !== null && plays,
    line: !live
      ? media.purge_reason === "deleted"
        ? words.deletedByAdmin
        : words.cleared
      : media.verified_at === null
        ? words.uploading
        : words.verifiedAt(siteClock(media.verified_at, viewer.timeZone)),
    length:
      recording && media.duration_ms !== null
        ? durationText(media.duration_ms)
        : null,
    note: recording && live && !plays ? words.playOnly : null,
    deletable: recording && live && mayDeleteRecording(viewer.roles),
  };
}

export function mediaItems(
  media: readonly Media[],
  viewer: Viewer,
): { photos: MediaItem[]; recordings: MediaItem[] } {
  const items = media.map((m) => mediaItemOf(m, viewer));
  return {
    photos: items.filter((i) => i.kind === "photo"),
    recordings: items.filter((i) => i.kind === "recording"),
  };
}

/** WO rule 20: Close waits while any kept photo or recording isn't verified. */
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
  const waiting = media.filter((m) => isLiveMedia(m) && m.verified_at === null);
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
