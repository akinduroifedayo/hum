import { t } from "@hum/i18n/web";
import {
  type RequestState,
  type WorkOrderStatus,
  workOrderStatusLabels,
} from "@hum/session";

/** `1 photo`, `5 photos`: every limit reads its number and handles 1. */
export function count(
  n: number,
  one: string,
  many = t("web.requests-copy.count", { one }),
): string {
  return `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
}

const MB = 1024 * 1024;

/** `1.3 / 2.1 MB`: bytes sent of the total, one decimal. */
export function uploadedText(sent: number, total: number): string {
  return t("web.requests-copy.uploadedText", {
    toFixed: (sent / MB).toFixed(1),
    toFixed2: (total / MB).toFixed(1),
  });
}

/** The request form and status page a requester sees (#146, #167). */
export const requestsCopy = {
  hum: t("web.requests-copy.requestsCopy.hum"),
  noAccount: t("web.requests-copy.requestsCopy.noAccount"),
  title: t("web.requests-copy.requestsCopy.title"),
  steps: [
    t("web.requests-copy.requestsCopy.steps"),
    t("web.requests-copy.requestsCopy.steps.2"),
    t("web.requests-copy.requestsCopy.steps.3"),
  ],
  addPhoto: t("web.requests-copy.requestsCopy.addPhoto"),
  photoCount: (n: number, limit: number) =>
    t("web.requests-copy.requestsCopy.photoCount", { n, limit }),
  removePhoto: (name: string) =>
    t("web.requests-copy.requestsCopy.removePhoto", { name }),
  preparingPhoto: t("web.requests-copy.requestsCopy.preparingPhoto"),
  unreadablePhoto: t("web.requests-copy.requestsCopy.unreadablePhoto"),
  required: t("web.requests-copy.requestsCopy.required"),
  whatsWrong: t("web.requests-copy.requestsCopy.whatsWrong"),
  whatsWrongHint: t("web.requests-copy.requestsCopy.whatsWrongHint"),
  tooLong: (max: number, over: number) =>
    t("web.requests-copy.requestsCopy.tooLong.2", {
      max: max.toLocaleString("en-US"),
      countText: count(over, t("web.requests-copy.requestsCopy.tooLong")),
    }),
  send: t("web.requests-copy.requestsCopy.send"),
  sending: t("web.requests-copy.requestsCopy.sending"),
  sendFrom: (time: string) =>
    t("web.requests-copy.requestsCopy.sendFrom", { time }),
  sendHint: t("web.requests-copy.requestsCopy.sendHint"),
  followRequestHint: t("web.requests-copy.requestsCopy.followRequestHint"),
  emptyHint: t("web.requests-copy.requestsCopy.emptyHint"),
  creating: t("web.requests-copy.requestsCopy.creating"),
  uploading: (photos: number, sent: number, total: number) =>
    t("web.requests-copy.requestsCopy.uploading.3", {
      value:
        photos === 1
          ? t("web.requests-copy.requestsCopy.uploading")
          : t("web.requests-copy.requestsCopy.uploading.2"),
      uploadedText: uploadedText(sent, total),
    }),
  finding: t("web.requests-copy.requestsCopy.finding"),
  tryAgain: t("web.requests-copy.requestsCopy.tryAgain"),

  // Sent (146-08)
  sentTitle: t("web.requests-copy.requestsCopy.sentTitle"),
  sentBody: (site: string) =>
    t("web.requests-copy.requestsCopy.sentBody", { site }),
  keepLink: t("web.requests-copy.requestsCopy.keepLink"),
  copyLink: t("web.requests-copy.requestsCopy.copyLink"),
  anyoneWithLink: t("web.requests-copy.requestsCopy.anyoneWithLink"),
  reportAnother: t("web.requests-copy.requestsCopy.reportAnother"),

  // Error (146-12) and limits on send (146-16, 146-17)
  noConnection: t("web.requests-copy.requestsCopy.noConnection"),
  serverError: t("web.requests-copy.requestsCopy.serverError"),
  browserKeeps: t("web.requests-copy.requestsCopy.browserKeeps"),
  deviceLimitTitle: (limit: number) =>
    t("web.requests-copy.requestsCopy.deviceLimitTitle.2", {
      countText: count(
        limit,
        t("web.requests-copy.requestsCopy.deviceLimitTitle"),
      ),
    }),
  deviceLimitBody: (time: string) =>
    t("web.requests-copy.requestsCopy.deviceLimitBody", { time }),
  networkLimitTitle: t("web.requests-copy.requestsCopy.networkLimitTitle"),
  networkLimitBody: (time: string) =>
    t("web.requests-copy.requestsCopy.networkLimitBody", { time }),
  urgentShort: t("web.requests-copy.requestsCopy.urgentShort"),
  tooManyPhotos: (limit: number, picked: number, kept: number) =>
    t("web.requests-copy.requestsCopy.tooManyPhotos.2", {
      countText: count(
        limit,
        t("web.requests-copy.requestsCopy.tooManyPhotos"),
      ),
      picked,
      kept,
    }),
  photoLimitReached: (limit: number) =>
    t("web.requests-copy.requestsCopy.photoLimitReached.2", {
      countText: count(
        limit,
        t("web.requests-copy.requestsCopy.photoLimitReached"),
      ),
    }),
  fileTooLarge: (size: string) =>
    t("web.requests-copy.requestsCopy.fileTooLarge", { size }),
  invalid: t("web.requests-copy.requestsCopy.invalid"),

  // Guards (146-13, 146-14, 146-15, 146-18, 146-19)
  signInTitle: t("web.requests-copy.requestsCopy.signInTitle"),
  signInBody: t("web.requests-copy.requestsCopy.signInBody"),
  signIn: t("web.requests-copy.requestsCopy.signIn"),
  signInHelp: t("web.requests-copy.requestsCopy.signInHelp"),
  pausedTitle: t("web.requests-copy.requestsCopy.pausedTitle"),
  pausedBody: (site: string, place: string) =>
    t("web.requests-copy.requestsCopy.pausedBody", { site, place }),
  pausedOther: t("web.requests-copy.requestsCopy.pausedOther"),
  labelLimitTitle: t("web.requests-copy.requestsCopy.labelLimitTitle"),
  labelLimitBody: (limit: number, time: string) =>
    t("web.requests-copy.requestsCopy.labelLimitBody", { limit, time }),
  urgent: t("web.requests-copy.requestsCopy.urgent"),
  noAccessTitle: t("web.requests-copy.requestsCopy.noAccessTitle"),
  noAccessBody: t("web.requests-copy.requestsCopy.noAccessBody"),
  openMySite: t("web.requests-copy.requestsCopy.openMySite"),
  unknownTitle: t("web.requests-copy.requestsCopy.unknownTitle"),
  unknownBody: t("web.requests-copy.requestsCopy.unknownBody"),
  lookupFailedTitle: t("web.requests-copy.requestsCopy.lookupFailedTitle"),
  lookupOffline: t("web.requests-copy.requestsCopy.lookupOffline"),
  lookupError: t("web.requests-copy.requestsCopy.lookupError"),

  // Status page (146-09 to 146-11)
  requestAbout: t("web.requests-copy.requestsCopy.requestAbout"),
  states: {
    sent: t("web.requests-copy.requestsCopy.states.sent"),
    approved: t("web.requests-copy.requestsCopy.states.approved"),
    merged: t("web.requests-copy.requestsCopy.states.merged"),
    rejected: t("web.requests-copy.requestsCopy.states.rejected"),
  } satisfies Record<RequestState, string>,
  headline: {
    sent: t("web.requests-copy.requestsCopy.headline.sent"),
    approved: t("web.requests-copy.requestsCopy.headline.approved"),
    merged: t("web.requests-copy.requestsCopy.headline.merged"),
    rejected: t("web.requests-copy.requestsCopy.headline.rejected"),
  } satisfies Record<RequestState, string>,
  workStatus: t("web.requests-copy.requestsCopy.workStatus"),
  workStatusLabel: (status: WorkOrderStatus) => workOrderStatusLabels[status],
  rejectedAt: (when: string, site: string) =>
    t("web.requests-copy.requestsCopy.rejectedAt", { when, site }),
  reportAgain: t("web.requests-copy.requestsCopy.reportAgain"),
  youWrote: t("web.requests-copy.requestsCopy.youWrote"),
  // A sender's refused changes on their request (#304).
  notApplied: t("web.requests-copy.requestsCopy.notApplied"),
  needsReview: t("web.requests-copy.requestsCopy.needsReview"),
  whatYouEntered: t("web.requests-copy.requestsCopy.whatYouEntered"),
  enteredPhoto: t("web.requests-copy.requestsCopy.enteredPhoto"),
  enteredRecording: t("web.requests-copy.requestsCopy.enteredRecording"),
  copyText: t("web.requests-copy.requestsCopy.copyText"),
  correctAndResend: t("web.requests-copy.requestsCopy.correctAndResend"),
  resend: t("web.requests-copy.requestsCopy.resend"),
  cancel: t("web.requests-copy.requestsCopy.cancel"),
  discard: t("web.requests-copy.requestsCopy.discard"),
  discarded: t("web.requests-copy.requestsCopy.discarded"),
  resent: t("web.requests-copy.requestsCopy.resent"),
  actionFailed: t("web.requests-copy.requestsCopy.actionFailed"),
  emailLabel: t("web.requests-copy.requestsCopy.emailLabel"),
  optional: t("web.requests-copy.requestsCopy.optional"),
  emailHint: t("web.requests-copy.requestsCopy.emailHint"),
  emailHelper: t("web.requests-copy.requestsCopy.emailHelper"),
  emailBad: t("web.requests-copy.requestsCopy.emailBad"),
  updatesAlsoGoTo: t("web.requests-copy.requestsCopy.updatesAlsoGoTo"),
  stopEmailsTitle: t("web.requests-copy.requestsCopy.stopEmailsTitle"),
  stopEmailsBody: t("web.requests-copy.requestsCopy.stopEmailsBody"),
  stopEmails: t("web.requests-copy.requestsCopy.stopEmails"),
  emailsStoppedTitle: t("web.requests-copy.requestsCopy.emailsStoppedTitle"),
  emailsStoppedBody: t("web.requests-copy.requestsCopy.emailsStoppedBody"),
  sendNewRequest: t("web.requests-copy.requestsCopy.sendNewRequest"),
  sendNewRequestLink: (name: string) =>
    t("web.requests-copy.requestsCopy.sendNewRequestLink", { name }),
  notSavedAt: (at: string) =>
    t("web.requests-copy.requestsCopy.notSavedAt", { at }),
  notAppliedCount: (count: number) =>
    t("web.requests-copy.requestsCopy.notAppliedCount", { count }),
  refusalPrivate: t("web.requests-copy.requestsCopy.refusalPrivate"),
  refusalLeaves: t("web.requests-copy.requestsCopy.refusalLeavesChange"),
  copied: t("web.requests-copy.requestsCopy.copied"),
  refusedEditTitle: t("web.requests-copy.requestsCopy.refusedEditTitle"),
  refusedPhotosTitle: t("web.requests-copy.requestsCopy.refusedPhotosTitle"),
  stillOnRequest: t("web.requests-copy.requestsCopy.stillOnRequest"),
  refusedConnection: t("web.requests-copy.requestsCopy.refusedConnection"),
  decidedEdit: {
    approved: t("web.requests-copy.requestsCopy.editApproved"),
    merged: t("web.requests-copy.requestsCopy.editMerged"),
    rejected: t("web.requests-copy.requestsCopy.editRejected"),
  },
  refusedText: t("web.requests-copy.requestsCopy.refusedText"),
  refusedDecided: t("web.requests-copy.requestsCopy.refusedDecided"),
  refusedRole: t("web.requests-copy.requestsCopy.refusedRole"),
  refusedGone: t("web.requests-copy.requestsCopy.refusedGone"),
  refusedOther: t("web.requests-copy.requestsCopy.refusedOther"),
  photos: t("web.requests-copy.requestsCopy.photos"),
  photoUploading: t("web.requests-copy.requestsCopy.photoUploading"),
  photoOf: (n: number, total: number) =>
    t("web.requests-copy.requestsCopy.photoOf", { n, total }),
  timeline: t("web.requests-copy.requestsCopy.timeline"),
  timesAre: (site: string) =>
    t("web.requests-copy.requestsCopy.timesAre", { site }),
  statusLoading: t("web.requests-copy.requestsCopy.statusLoading"),
  notFoundTitle: t("web.requests-copy.requestsCopy.notFoundTitle"),
  notFoundBody: t("web.requests-copy.requestsCopy.notFoundBody"),
  statusFailedTitle: t("web.requests-copy.requestsCopy.statusFailedTitle"),
} as const;
