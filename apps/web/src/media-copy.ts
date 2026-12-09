import { t } from "@hum/i18n/web";

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

export const mediaCopy = {
  headingCount: (n: number) =>
    t("web.media-copy.mediaCopy.headingCount", { n }),
  photo: (n: number) => t("web.media-copy.mediaCopy.photo", { n }),
  openPhoto: (n: number) => t("web.media-copy.mediaCopy.openPhoto", { n }),
  recording: t("web.media-copy.mediaCopy.recording"),
  verifiedAt: (time: string) =>
    t("web.media-copy.mediaCopy.verifiedAt", { time }),
  uploading: t("web.media-copy.mediaCopy.uploading"),
  cleared: t("web.media-copy.mediaCopy.cleared"),
  deletedByAdmin: t("web.media-copy.mediaCopy.deletedByAdmin"),
  playOnly: t("web.media-copy.mediaCopy.playOnly"),

  uploadingTitle: (photos: number, recordings: number) => {
    const parts = [
      photos > 0
        ? plural(
            photos,
            t("web.media-copy.mediaCopy.uploadingTitle.parts"),
            t("web.media-copy.mediaCopy.uploadingTitle.parts.2"),
          )
        : "",
      recordings > 0
        ? plural(
            recordings,
            t("web.media-copy.mediaCopy.uploadingTitle.parts.3"),
            t("web.media-copy.mediaCopy.uploadingTitle.parts.4"),
          )
        : "",
    ].filter(Boolean);
    return t("web.media-copy.mediaCopy.uploadingTitle.2", {
      join: parts.join(t("web.media-copy.mediaCopy.uploadingTitle")),
    });
  },
  verifiedCount: (verified: number, total: number) =>
    t("web.media-copy.mediaCopy.verifiedCount.3", {
      verified,
      total,
      value:
        total === 1
          ? t("web.media-copy.mediaCopy.verifiedCount")
          : t("web.media-copy.mediaCopy.verifiedCount.2"),
    }),
  closeWaits: t("web.media-copy.mediaCopy.closeWaits"),

  deleteRecording: t("web.media-copy.mediaCopy.deleteRecording"),
  deleteTitle: t("web.media-copy.mediaCopy.deleteTitle"),
  deleteIntro: t("web.media-copy.mediaCopy.deleteIntro"),
  keepRecording: t("web.media-copy.mediaCopy.keepRecording"),
  confirmDelete: t("web.media-copy.mediaCopy.confirmDelete"),
  deleting: t("web.media-copy.mediaCopy.deleting"),
  deleted: t("web.media-copy.mediaCopy.deleted"),
  deleteRefused: t("web.media-copy.mediaCopy.deleteRefused"),
  deleteFailed: t("web.media-copy.mediaCopy.deleteFailed"),
  noConnection: t("web.media-copy.mediaCopy.noConnection"),

  /** #282: the voice note's round button and its mono time while playing or scrubbed. */
  playVoiceNote: (length: string) =>
    t("web.media-copy.mediaCopy.playVoiceNote", { length }),
  pauseVoiceNote: t("web.media-copy.mediaCopy.pauseVoiceNote"),
  playbackPosition: (position: string, length: string) =>
    t("web.media-copy.mediaCopy.playbackPosition", { position, length }),

  markMissing: t("web.media-copy.mediaCopy.markMissing"),
  markTitle: (kind: "photo" | "recording") =>
    t("web.media-copy.mediaCopy.markTitle", { kind }),
  markIntro: t("web.media-copy.mediaCopy.markIntro"),
  reason: t("web.media-copy.mediaCopy.reason"),
  markReasonHelp: (code: string) =>
    t("web.media-copy.mediaCopy.markReasonHelp", { code }),
  markReasonBlank: (code: string) =>
    t("web.media-copy.mediaCopy.markReasonBlank", { code }),
  keepWaiting: t("web.media-copy.mediaCopy.keepWaiting"),
  confirmMark: t("web.media-copy.mediaCopy.confirmMark"),
  marking: t("web.media-copy.mediaCopy.marking"),
  marked: t("web.media-copy.mediaCopy.marked"),
  missing: t("web.media-copy.mediaCopy.missing"),
  markedBy: (name: string, role: string, time: string) =>
    t("web.media-copy.mediaCopy.markedBy", { name, role, time }),
  quoted: (reason: string) => `“${reason}”`,
  arrivedAfterMissing: t("web.media-copy.mediaCopy.arrivedAfterMissing"),
  markRefused: t("web.media-copy.mediaCopy.markRefused"),
  markArrived: t("web.media-copy.mediaCopy.markArrived"),
  markTaken: t("web.media-copy.mediaCopy.markTaken"),
  markLocked: t("web.media-copy.mediaCopy.markLocked"),
  markFailed: t("web.media-copy.mediaCopy.markFailed"),
  markNoConnection: t("web.media-copy.mediaCopy.markNoConnection"),
} as const;
