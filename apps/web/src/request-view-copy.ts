import { t } from "@hum/i18n/web";

/** Every new word on the read-only request page (DESIGN.md "Read-only request view (#706)"). */
export const requestViewCopy = {
  notifications: t("web.requestView.notifications"),
  request: t("web.requestView.request"),
  crumb: (name: string, time: string) =>
    t("web.requestView.crumb", { name, time }),
  readAndComment: t("web.requestView.readAndComment"),
  readOnly: t("web.requestView.readOnly"),
  fromLabelNoAccount: (place: string) =>
    t("web.requestView.fromLabelNoAccount", { place }),
  fromLabelSignedIn: (place: string) =>
    t("web.requestView.fromLabelSignedIn", { place }),
  approvedLine: (code: string, name: string, time: string) =>
    t("web.requestView.approvedLine", { code, name, time }),
  mergedLine: (code: string, name: string, time: string) =>
    t("web.requestView.mergedLine", { code, name, time }),
  rejectedLine: (name: string, time: string) =>
    t("web.requestView.rejectedLine", { name, time }),
  decision: t("web.requestView.decision"),
  decidedBy: (name: string, time: string) =>
    t("web.requestView.decidedBy", { name, time }),
  whereItStands: t("web.requestView.whereItStands"),
  nextStep: t("web.requestView.nextStep"),
  nextStepBody: t("web.requestView.nextStepBody"),
  plannersHere: (names: string) => t("web.requestView.plannersHere", { names }),
  openWorkOn: (place: string) => t("web.requestView.openWorkOn", { place }),
  noOtherOpenWork: t("web.requestView.noOtherOpenWork"),
  whereItWent: t("web.requestView.whereItWent"),
  workOrder: t("web.requestView.workOrder"),
  alsoOpenOn: (place: string) => t("web.requestView.alsoOpenOn", { place }),
  carryPhotoAndComments: (count: number) =>
    t("web.requestView.carryPhotoAndComments", { count }),
  carryComments: t("web.requestView.carryComments"),
  carryPhotos: (count: number) => t("web.requestView.carryPhotos", { count }),
  helper: t("web.requestView.helper"),
  helperCarried: (code: string, place: string) =>
    t("web.requestView.helperCarried", { code, place }),
  emailOn: t("web.requestView.emailOn"),
  emailStopped: t("web.requestView.emailStopped"),
  emailNone: t("web.requestView.emailNone"),
  emailWithAddress: (line: string, address: string) =>
    t("web.requestView.emailWithAddress", { line, address }),
  photoCaption: (count: number) => t("web.requestView.photoCaption", { count }),
  photoCaptionTap: (count: number) =>
    t("web.requestView.photoCaptionTap", { count }),
  loading: t("web.requestView.loading"),
  failedTitle: t("web.requestView.failedTitle"),
  failedBody: t("web.requestView.failedBody"),
  draftKept: t("web.comments.draftKept"),
  stillFailingNarrow: t("web.requestView.stillFailingNarrow"),
  connect: t("web.requestView.connect"),
  offlineShowing: (time: string) =>
    t("web.requestView.offlineShowing", { time }),
  offlineDraft: t("web.requestView.offlineDraft"),
  closeActivity: t("web.requestView.closeActivity"),
  mentionLanded: (author: string) =>
    t("web.requestView.mentionLanded", { author }),
  back: t("web.requestView.back"),
};
