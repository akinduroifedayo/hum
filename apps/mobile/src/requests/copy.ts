import { t } from "@hum/i18n/mobile";
import type { Priority, TriageKind } from "@hum/session";

/** Every word the phone's triage shows (DESIGN.md "Request Triage (#147)", `147-13`–`147-16`). */
export const requestsCopy = {
  section: t("mobile.requests.copy.requestsCopy.section"),
  backTo: t("mobile.requests.copy.requestsCopy.backTo"),
  photos: (n: number) =>
    n === 0
      ? t("mobile.requests.copy.requestsCopy.photos")
      : n === 1
        ? t("mobile.requests.copy.requestsCopy.photos.2")
        : t("mobile.requests.copy.requestsCopy.photos.3", { n }),
  openWork: (code: string) =>
    t("mobile.requests.copy.requestsCopy.openWork", { code }),
  sent: (at: string) => t("mobile.requests.copy.requestsCopy.sent", { at }),
  fromLabel: t("mobile.requests.copy.requestsCopy.fromLabel"),
  raisedBy: t("mobile.requests.copy.requestsCopy.raisedBy"),
  raisedByName: (badge: string, name: string) =>
    t("mobile.requests.copy.requestsCopy.raisedByName", { badge, name }),
  raisedConfirmed: (name: string) =>
    t("mobile.requests.copy.requestsCopy.raisedConfirmed", { name }),
  raisedEdited: (name: string) =>
    t("mobile.requests.copy.requestsCopy.raisedEdited", { name }),
  photoNote: t("mobile.requests.copy.requestsCopy.photoNote"),
  approve: t("mobile.requests.copy.requestsCopy.approve"),
  merge: t("mobile.requests.copy.requestsCopy.merge"),
  reject: t("mobile.requests.copy.requestsCopy.reject"),
  cancel: t("mobile.requests.copy.requestsCopy.cancel"),
  title: t("mobile.requests.copy.requestsCopy.title"),
  titleHelp: t("mobile.requests.copy.requestsCopy.titleHelp"),
  titleBlank: t("mobile.requests.copy.requestsCopy.titleBlank"),
  titleTooLong: t("mobile.requests.copy.requestsCopy.titleTooLong"),
  workType: t("mobile.requests.copy.requestsCopy.workType"),
  urgencyRequired: t("mobile.requests.copy.requestsCopy.urgencyRequired"),
  priorityLine: (p: Priority, level: string, urgency: string) =>
    t("mobile.requests.copy.requestsCopy.priorityLine", { p, level, urgency }),
  startsApproved: t("mobile.requests.copy.requestsCopy.startsApproved"),
  approveAndCreate: t("mobile.requests.copy.requestsCopy.approveAndCreate"),
  pickTarget: t("mobile.requests.copy.requestsCopy.pickTarget"),
  noOpenWork: t("mobile.requests.copy.requestsCopy.noOpenWork"),
  mergeInto: (code: string, count = 1) =>
    count === 1
      ? t("mobile.requests.copy.requestsCopy.mergeInto", { code })
      : t("mobile.requests.copy.requestsCopy.mergeInto.2", {
          countText: count,
          code,
        }),
  suggestion: t("mobile.requests.copy.requestsCopy.suggestion"),
  suggestionHelp: t("mobile.requests.copy.requestsCopy.suggestionHelp"),
  ai: t("mobile.requests.copy.requestsCopy.ai"),
  aiValue: (value: string) =>
    t("mobile.requests.copy.requestsCopy.aiValue", { value }),
  aiUrgency: (urgency: string) =>
    t("mobile.requests.copy.requestsCopy.aiUrgency", { urgency }),
  likely: (code: string) =>
    t("mobile.requests.copy.requestsCopy.likely", { code }),
  humsMatch: t("mobile.requests.copy.requestsCopy.humsMatch"),
  sources: (place: string) =>
    place
      ? t("mobile.requests.copy.requestsCopy.sources", { place })
      : t("mobile.requests.copy.requestsCopy.sources.2"),
  alsoMerge: (at: string) =>
    t("mobile.requests.copy.requestsCopy.alsoMerge", { at }),
  mergeNote: (code: string, p: Priority) =>
    t("mobile.requests.copy.requestsCopy.mergeNote", { code, p }),
  reasonLabel: t("mobile.requests.copy.requestsCopy.reasonLabel"),
  reasonBlank: t("mobile.requests.copy.requestsCopy.reasonBlank"),
  reasonTooLong: t("mobile.requests.copy.requestsCopy.reasonTooLong"),
  rejectRequest: t("mobile.requests.copy.requestsCopy.rejectRequest"),
  queued: {
    approve: t("mobile.requests.copy.requestsCopy.queued.approve"),
    merge: t("mobile.requests.copy.requestsCopy.queued.merge"),
    reject: t("mobile.requests.copy.requestsCopy.queued.reject"),
  } satisfies Record<TriageKind, string>,
  takeBack: t("mobile.requests.copy.requestsCopy.takeBack"),
  offlineNote: t("mobile.requests.copy.requestsCopy.offlineNote"),
} as const;
