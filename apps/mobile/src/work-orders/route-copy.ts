import { t } from "@hum/i18n/mobile";

/** The words of a route's run on its work order (#522). */
export const routeRunCopy = {
  line: (location: string, date: string | null) =>
    date
      ? t("mobile.route-run.line", { location, date })
      : t("mobile.route-run.lineNoDate", { location }),
  next: (number: number, total: number) =>
    t("mobile.route-run.next", { number, total }),
  position: (number: number, total: number) =>
    t("mobile.route-run.position", { number, total }),
  work: (steps: string, readings: string) =>
    t("mobile.route-run.work", { steps, readings }),
  noSteps: t("mobile.route-run.noSteps"),
  noReadings: t("mobile.route-run.noReadings"),
  doneOf: (done: number, total: number) =>
    t("mobile.route-run.doneOf", { done, total }),
  doneCount: (count: number) => t("mobile.route-run.doneCount", { count }),
  skippedCount: (count: number) =>
    t("mobile.route-run.skippedCount", { count }),
  leftOutCount: (count: number) =>
    t("mobile.route-run.leftOutCount", { count }),
  allHandled: t("mobile.route-run.allHandled"),
  allCheckpoints: t("mobile.route-run.allCheckpoints"),
  toDo: t("mobile.route-run.toDo"),
  done: t("mobile.route-run.done"),
  stepsFailed: (count: number) => t("mobile.route-run.stepsFailed", { count }),
  readingsOutside: (count: number) =>
    t("mobile.route-run.readingsOutside", { count }),
  readingSaved: (reading: string) =>
    t("mobile.route-run.readingSaved", { reading }),
  skipped: t("mobile.route-run.skipped"),
  dropped: t("mobile.route-run.dropped"),
  notSaved: t("mobile.route-run.notSaved"),
  continueRoute: t("mobile.route-run.continue"),
  complete: t("mobile.route-run.complete"),
  completeOrder: t("mobile.route-run.completeOrder"),
  skip: t("mobile.route-run.skip"),
  skipBody: (asset: string) => t("mobile.route-run.skipBody", { asset }),
  reason: t("mobile.route-run.reason"),
  reasonRequired: t("mobile.route-run.reasonRequired"),
  reasonTooLong: (max: number) =>
    t("mobile.route-run.reasonTooLong", { max: String(max) }),
  requiredLeft: (count: number) =>
    t("mobile.route-run.requiredLeft", { count }),
  offline: t("mobile.route-run.offline"),
  queued: (count: number) => t("mobile.route-run.queued", { count: count }),
  lastConfirmed: (reading: string, date: string) =>
    t("mobile.route-run.lastConfirmed", { reading, date }),
  meterMissing: t("mobile.route-run.meterMissing"),
  changeReading: t("mobile.route-run.changeReading"),
  recorded: (what: string, value: string) =>
    t("mobile.route-run.recorded", { what, value }),
  /** Someone who may only raise a follow-up hears only that. */
  stepFailed: (mayAnswer: boolean) =>
    mayAnswer
      ? t("mobile.route-run.stepFailedAnswers")
      : t("mobile.route-run.stepFailed"),
  followUp: t("mobile.route-run.followUp"),
  savedAndFlagged: t("mobile.route-run.savedAndFlagged"),
  lateEntry: t("mobile.route-run.lateEntry"),
  lateWaiting: t("mobile.route-run.lateWaiting"),
  lateBody: t("mobile.route-run.lateBody"),
  lateBodyOther: (name: string) =>
    t("mobile.route-run.lateBodyOther", { name }),
  lateRejected: t("mobile.route-run.lateRejected"),
  rejectReason: (reason: string) =>
    t("mobile.route-run.rejectReason", { reason }),
  lateKept: t("mobile.route-run.lateKept"),
  lateKeptOther: t("mobile.route-run.lateKeptOther"),
  recordedAt: (when: string) => t("mobile.route-run.recordedAt", { when }),
  sentAt: (when: string) => t("mobile.route-run.sentAt", { when }),
  loading: t("mobile.route-run.loading"),
  errorTitle: t("mobile.route-run.errorTitle"),
  errorBody: t("mobile.route-run.errorBody"),
  savedDone: (asset: string) => t("mobile.route-run.savedDone", { asset }),
  savedSkipped: (asset: string) =>
    t("mobile.route-run.savedSkipped", { asset }),
  problems: {
    locked: t("mobile.route-run.problemLocked"),
    handled: t("mobile.route-run.problemHandled"),
    recorded: t("mobile.route-run.problemRecorded"),
  },
  unnamedAsset: t("mobile.route-run.unnamedAsset"),
  assigned: t("mobile.route-run.assigned"),
  fromPm: t("mobile.route-run.fromPm"),
  fromPmValue: (code: string) => t("mobile.route-run.fromPmValue", { code }),
};
