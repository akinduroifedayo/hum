import { t } from "@hum/i18n/web";
import type { NotReadReason, UnreadableReason } from "@hum/session";

const fields = (n: number) =>
  `${n} ${n === 1 ? t("web.nameplate-copy.fields") : t("web.nameplate-copy.fields.2")}`;

const notReadBecause: Record<NotReadReason, string> = {
  glare: t("web.nameplate-copy.notReadBecause.glare"),
  out_of_focus: t("web.nameplate-copy.notReadBecause.out_of_focus"),
  cut_off: t("web.nameplate-copy.notReadBecause.cut_off"),
  worn: t("web.nameplate-copy.notReadBecause.worn"),
  covered: t("web.nameplate-copy.notReadBecause.covered"),
};

const unreadableBecause: Record<
  Exclude<UnreadableReason, "no_plate">,
  string
> = {
  out_of_focus: t("web.nameplate-copy.unreadableBecause.out_of_focus"),
  glare: t("web.nameplate-copy.unreadableBecause.glare"),
  cut_off: t("web.nameplate-copy.unreadableBecause.cut_off"),
};

/** New Asset from Nameplate Photo (DESIGN.md #154, web). */
export const nameplateCopy = {
  panel: t("web.nameplate-copy.nameplateCopy.panel"),
  startTitle: t("web.nameplate-copy.nameplateCopy.startTitle"),
  startBody: t("web.nameplate-copy.nameplateCopy.startBody"),
  choosePhoto: t("web.nameplate-copy.nameplateCopy.choosePhoto"),
  orDrop: t("web.nameplate-copy.nameplateCopy.orDrop"),
  hint: t("web.nameplate-copy.nameplateCopy.hint"),
  noPhoto: t("web.nameplate-copy.nameplateCopy.noPhoto"),
  undecodable: t("web.nameplate-copy.nameplateCopy.undecodable"),
  photoAlt: t("web.nameplate-copy.nameplateCopy.photoAlt"),

  reading: t("web.nameplate-copy.nameplateCopy.reading"),
  stopReading: t("web.nameplate-copy.nameplateCopy.stopReading"),
  readingNote: t("web.nameplate-copy.nameplateCopy.readingNote"),
  readNameplate: t("web.nameplate-copy.nameplateCopy.readNameplate"),
  readingUnavailable: t("web.nameplate-copy.nameplateCopy.readingUnavailable"),
  stopped: t("web.nameplate-copy.nameplateCopy.stopped"),

  bannerTitle: (read: number) =>
    t("web.nameplate-copy.nameplateCopy.bannerTitle", { fields: fields(read) }),
  bannerBody: t("web.nameplate-copy.nameplateCopy.bannerBody"),
  bannerMarked: (marked: number) =>
    marked === 0
      ? t("web.nameplate-copy.nameplateCopy.bannerMarked")
      : t("web.nameplate-copy.nameplateCopy.bannerMarked.4", {
          marked,
          value:
            marked === 1
              ? t("web.nameplate-copy.nameplateCopy.bannerMarked.2")
              : t("web.nameplate-copy.nameplateCopy.bannerMarked.3"),
        }),
  clear: t("web.nameplate-copy.nameplateCopy.clear"),
  clearedTitle: t("web.nameplate-copy.nameplateCopy.clearedTitle"),
  clearedBody: t("web.nameplate-copy.nameplateCopy.clearedBody"),
  pairing: t("web.nameplate-copy.nameplateCopy.pairing"),
  retake: t("web.nameplate-copy.nameplateCopy.retake"),
  remove: t("web.nameplate-copy.nameplateCopy.remove"),
  keepPhoto: t("web.nameplate-copy.nameplateCopy.keepPhoto"),
  keepPhotoFailed: t("web.nameplate-copy.nameplateCopy.keepPhotoFailed"),
  aiChip: (n: number) => t("web.nameplate-copy.nameplateCopy.aiChip", { n }),
  aiChipLabel: (n: number) =>
    t("web.nameplate-copy.nameplateCopy.aiChipLabel", { n }),
  notReadChip: (n: number) =>
    t("web.nameplate-copy.nameplateCopy.notReadChip", { n }),
  notReadPlaceholder: t("web.nameplate-copy.nameplateCopy.notReadPlaceholder"),
  notReadHelp: (field: string, reason: NotReadReason) =>
    t("web.nameplate-copy.nameplateCopy.notReadHelp", {
      field,
      notReadBecause: notReadBecause[reason],
    }),
  editedHelp: (read: string) =>
    t("web.nameplate-copy.nameplateCopy.editedHelp", { read }),
  alsoTitle: t("web.nameplate-copy.nameplateCopy.alsoTitle"),
  alsoBody: (type: string | null) =>
    type
      ? t("web.nameplate-copy.nameplateCopy.alsoBody", { type })
      : t("web.nameplate-copy.nameplateCopy.alsoBody.2"),

  confirm: t("web.nameplate-copy.nameplateCopy.confirm"),
  confirmNote: (marked: number) =>
    t("web.nameplate-copy.nameplateCopy.confirmNote", {
      fields: fields(marked),
    }),

  unreadableTitle: t("web.nameplate-copy.nameplateCopy.unreadableTitle"),
  unreadableBody: (reason: Exclude<UnreadableReason, "no_plate">) =>
    t("web.nameplate-copy.nameplateCopy.unreadableBody", {
      unreadableBecause: unreadableBecause[reason],
    }),
  noPlateTitle: t("web.nameplate-copy.nameplateCopy.noPlateTitle"),
  noPlateBody: t("web.nameplate-copy.nameplateCopy.noPlateBody"),
  tip: t("web.nameplate-copy.nameplateCopy.tip"),
  retakePhoto: t("web.nameplate-copy.nameplateCopy.retakePhoto"),
  removePhoto: t("web.nameplate-copy.nameplateCopy.removePhoto"),
  nothingRead: t("web.nameplate-copy.nameplateCopy.nothingRead"),
  failedTitle: t("web.nameplate-copy.nameplateCopy.failedTitle"),
  failedBody: t("web.nameplate-copy.nameplateCopy.failedBody"),
  readAgain: t("web.nameplate-copy.nameplateCopy.readAgain"),

  aiOffTitle: (site: string) =>
    t("web.nameplate-copy.nameplateCopy.aiOffTitle", { site }),
  aiOffBody: t("web.nameplate-copy.nameplateCopy.aiOffBody"),

  offlineTitle: t("web.nameplate-copy.nameplateCopy.offlineTitle"),
  offlineBody: t("web.nameplate-copy.nameplateCopy.offlineBody"),
  offlineIntro: t("web.nameplate-copy.nameplateCopy.offlineIntro"),
} as const;
