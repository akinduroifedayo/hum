import { t } from "@hum/i18n/web";
import type { Priority, RequestState } from "@hum/session";

/** Every word the web's triage workbench shows (DESIGN.md "Request Triage (#147)"). */
export const triageCopy = {
  requests: t("web.triage-copy.triageCopy.requests"),
  workOrders: t("web.triage-copy.triageCopy.workOrders"),
  switchLabel: t("web.triage-copy.triageCopy.switchLabel"),
  queueLabel: (site: string) =>
    t("web.triage-copy.triageCopy.queueLabel", { site }),
  openQueue: t("web.triage-copy.triageCopy.openQueue"),
  closeQueue: t("web.triage-copy.triageCopy.closeQueue"),
  queueButton: (n: number) =>
    t("web.triage-copy.triageCopy.queueButton", { n }),
  search: t("web.triage-copy.triageCopy.search"),
  searchLabel: t("web.triage-copy.triageCopy.searchLabel"),
  waiting: (n: number) => t("web.triage-copy.triageCopy.waiting", { n }),
  oldestFirst: t("web.triage-copy.triageCopy.oldestFirst"),
  footer: (n: number) => t("web.triage-copy.triageCopy.footer", { n }),
  suggestedFooter: (n: number) =>
    t("web.triage-copy.triageCopy.suggestedFooter", { n }),
  likelyDuplicate: (code: string) =>
    t("web.triage-copy.triageCopy.likelyDuplicate", { code }),
  allFilter: (n: number) => t("web.triage-copy.triageCopy.allFilter", { n }),
  filtersLabel: t("web.triage-copy.triageCopy.filtersLabel"),
  likelyFilter: (n: number) =>
    t("web.triage-copy.triageCopy.likelyFilter", { n }),
  suggestion: t("web.triage-copy.triageCopy.suggestion"),
  suggestionHelp: t("web.triage-copy.triageCopy.suggestionHelp"),
  why: (reason: string) => t("web.triage-copy.triageCopy.why", { reason }),
  requestSource: t("web.triage-copy.triageCopy.requestSource"),
  humsMatch: t("web.triage-copy.triageCopy.humsMatch"),
  beforeToday: t("web.triage-copy.triageCopy.beforeToday"),
  today: t("web.triage-copy.triageCopy.today"),
  oldest: (age: string) => t("web.triage-copy.triageCopy.oldest", { age }),
  photos: (n: number) =>
    n === 0
      ? t("web.triage-copy.triageCopy.photos")
      : n === 1
        ? t("web.triage-copy.triageCopy.photos.2")
        : t("web.triage-copy.triageCopy.photos.3", { n }),
  openWork: (code: string) =>
    t("web.triage-copy.triageCopy.openWork", { code }),
  emptyTitle: t("web.triage-copy.triageCopy.emptyTitle"),
  emptyBody: t("web.triage-copy.triageCopy.emptyBody"),
  decidedToday: (n: number) =>
    t("web.triage-copy.triageCopy.decidedToday", { n }),
  decidedLine: (a: number, m: number, r: number) =>
    t("web.triage-copy.triageCopy.decidedLine", { a, m, r }),
  noMatches: (q: string) => t("web.triage-copy.triageCopy.noMatches", { q }),
  resetSearch: t("web.triage-copy.triageCopy.resetSearch"),
  loading: t("web.triage-copy.triageCopy.loading"),
  loadFailedTitle: t("web.triage-copy.triageCopy.loadFailedTitleV2"),
  loadFailedBody: t("web.triage-copy.triageCopy.loadFailedBody"),
  loadOfflineBody: t("web.triage-copy.triageCopy.loadOfflineBody"),
  stillFailing: t("web.triage-copy.triageCopy.stillFailing"),
  lastUpdated: (at: string) =>
    t("web.triage-copy.triageCopy.lastUpdated", { at }),

  states: {
    sent: t("web.triage-copy.triageCopy.states.sent"),
    approved: t("web.triage-copy.triageCopy.states.approved"),
    merged: t("web.triage-copy.triageCopy.states.merged"),
    rejected: t("web.triage-copy.triageCopy.states.rejected"),
  } satisfies Record<RequestState, string>,
  waitingSince: (at: string, ago: string) =>
    t("web.triage-copy.triageCopy.waitingSince", { at, ago }),
  fromLabel: t("web.triage-copy.triageCopy.fromLabel"),
  fromPerson: t("web.triage-copy.triageCopy.signedIn"),
  requesterSees: t("web.triage-copy.triageCopy.requesterSees"),
  photo: (n: number) => t("web.triage-copy.triageCopy.photo", { n }),
  openPhoto: (n: number) => t("web.triage-copy.triageCopy.openPhoto", { n }),
  photoWaiting: t("web.triage-copy.triageCopy.photoWaiting"),

  approve: t("web.triage-copy.triageCopy.approve"),
  merge: t("web.triage-copy.triageCopy.merge"),
  reject: t("web.triage-copy.triageCopy.reject"),
  keyHint: (key: string) => t("web.triage-copy.triageCopy.keyHint", { key }),
  cancel: t("web.triage-copy.triageCopy.cancel"),

  approveTitle: t("web.triage-copy.triageCopy.approveTitle"),
  title: t("web.triage-copy.triageCopy.title"),
  titleHelp: t("web.triage-copy.triageCopy.titleHelp"),
  workType: t("web.triage-copy.triageCopy.workType"),
  urgency: t("web.triage-copy.triageCopy.urgency"),
  urgencyRequired: t("web.triage-copy.triageCopy.urgencyRequired"),
  priorityLine: (p: Priority, level: string, urgency: string) =>
    t("web.triage-copy.triageCopy.priorityLine", { p, level, urgency }),
  finishLine: (within: string, by: string) =>
    t("web.triage-copy.triageCopy.finishLine", { within, by }),
  openWorkNote: (asset: string, code: string, status: string, p: Priority) =>
    t("web.triage-copy.triageCopy.openWorkNote", { asset, code, status, p }),
  startsApproved: t("web.triage-copy.triageCopy.startsApproved"),
  approveAndCreate: t("web.triage-copy.triageCopy.approveAndCreate"),
  titleBlank: t("web.triage-copy.triageCopy.titleBlank"),
  titleTooLong: t("web.triage-copy.triageCopy.titleTooLong"),

  mergeTitle: t("web.triage-copy.triageCopy.mergeTitle"),
  mergeSearch: t("web.triage-copy.triageCopy.mergeSearch"),
  mergeSearchLabel: t("web.triage-copy.triageCopy.mergeSearchLabel"),
  onThisAsset: t("web.triage-copy.triageCopy.onThisAsset"),
  otherOpen: t("web.triage-copy.triageCopy.otherOpen"),
  noOpenWork: t("web.triage-copy.triageCopy.noOpenWork"),
  mergeNote: (code: string, p: Priority) =>
    t("web.triage-copy.triageCopy.mergeNote", { code, p }),
  mergeInto: (code: string) =>
    t("web.triage-copy.triageCopy.mergeInto", { code }),
  mergePair: (code: string) =>
    t("web.triage-copy.triageCopy.mergePair", { code }),
  mergeRelated: (at: string) =>
    t("web.triage-copy.triageCopy.mergeRelated", { at }),
  relatedUnavailable: t("web.triage-copy.triageCopy.relatedUnavailable"),
  pickTarget: t("web.triage-copy.triageCopy.pickTarget"),

  rejectTitle: t("web.triage-copy.triageCopy.rejectTitle"),
  reasonLabel: t("web.triage-copy.triageCopy.reasonLabel"),
  reasonBlank: t("web.triage-copy.triageCopy.reasonBlank"),
  reasonTooLong: t("web.triage-copy.triageCopy.reasonTooLong"),
  starters: t("web.triage-copy.triageCopy.starters"),
  preview: t("web.triage-copy.triageCopy.preview"),
  rejectRequest: t("web.triage-copy.triageCopy.rejectRequest"),

  approved: (code: string, place: string, p: Priority) =>
    t("web.triage-copy.triageCopy.approved", { code, place, p }),
  merged: (place: string, code: string) =>
    t("web.triage-copy.triageCopy.merged", { place, code }),
  rejected: (place: string) =>
    t("web.triage-copy.triageCopy.rejected", { place }),
  openOrder: (code: string) =>
    t("web.triage-copy.triageCopy.openOrder", { code }),

  decidedFirst: (who: string, what: string, at: string) =>
    t("web.triage-copy.triageCopy.decidedFirst", { who, what, at }),
  decidedWhat: {
    approved: (code: string) =>
      t("web.triage-copy.triageCopy.decidedWhat.approved", { code }),
    merged: (code: string) =>
      t("web.triage-copy.triageCopy.decidedWhat.merged", { code }),
    rejected: () => t("web.triage-copy.triageCopy.decidedWhat.rejected"),
  },
  decidedNote: t("web.triage-copy.triageCopy.decidedNote"),
  nextRequest: t("web.triage-copy.triageCopy.nextRequest"),

  noConnection: t("web.triage-copy.triageCopy.noConnection"),
  roleChanged: t("web.triage-copy.triageCopy.roleChanged"),
  gone: t("web.triage-copy.triageCopy.gone"),
  locked: (code: string) => t("web.triage-copy.triageCopy.locked", { code }),
  retired: t("web.triage-copy.triageCopy.retired"),
  failed: t("web.triage-copy.triageCopy.failed"),
  lateNotSaved: (place: string) =>
    t("web.triage-copy.triageCopy.lateNotSaved", { place }),
  lateUnsure: (place: string) =>
    t("web.triage-copy.triageCopy.lateUnsure", { place }),
  lateGone: (place: string) =>
    t("web.triage-copy.triageCopy.lateGone", { place }),
  lateRoleChanged: (place: string) =>
    t("web.triage-copy.triageCopy.lateRoleChanged", { place }),

  railAsset: t("web.triage-copy.triageCopy.railAsset"),
  railPlace: t("web.triage-copy.triageCopy.railPlace"),
  railOpenWork: t("web.triage-copy.triageCopy.railOpenWork"),
  railWaiting: t("web.triage-copy.triageCopy.railWaiting"),
  railHistory: t("web.triage-copy.triageCopy.railHistory"),
  railNone: t("web.triage-copy.triageCopy.railNone"),
  railLabel: t("web.triage-copy.triageCopy.railLabel"),
} as const;
