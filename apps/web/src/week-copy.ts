import { t } from "@hum/i18n/web";
/** Draft week and locked week (#175): DESIGN.md "Draft week and locked week: build spec". */
export const weekCopy = {
  draftWeek: t("web.week-copy.weekCopy.draftWeek"),
  drafting: t("web.week-copy.weekCopy.drafting"),
  lockWeek: t("web.week-copy.weekCopy.lockWeek"),
  unlockWeek: t("web.week-copy.weekCopy.unlockWeek"),
  locked: t("web.week-copy.weekCopy.locked"),
  unlocked: t("web.week-copy.weekCopy.unlocked"),
  weekOptions: t("web.week-copy.weekCopy.weekOptions"),
  scheduleChanges: (n: number) =>
    t("web.week-copy.weekCopy.scheduleChanges", { n }),
  proposal: t("web.week-copy.weekCopy.proposal"),
  needsConnection: t("web.week-copy.weekCopy.needsConnection"),
  cancel: t("web.week-copy.weekCopy.cancel"),
  tryAgain: t("web.week-copy.weekCopy.tryAgain"),
  dismiss: t("web.week-copy.weekCopy.dismiss"),
  close: t("web.week-copy.weekCopy.close"),

  lockTitle: (week: number) => t("web.week-copy.weekCopy.lockTitle", { week }),
  weekSpan: (span: string, zone: string) =>
    t("web.week-copy.weekCopy.weekSpan", { span, zone }),
  inBaseline: (n: number) =>
    n === 0
      ? t("web.week-copy.weekCopy.inBaseline")
      : t("web.week-copy.weekCopy.inBaseline.4", {
          n,
          value:
            n === 1
              ? t("web.week-copy.weekCopy.inBaseline.2")
              : t("web.week-copy.weekCopy.inBaseline.3"),
        }),
  crewsHours: (crews: number, hours: string) =>
    `${crews} ${crews === 1 ? t("web.week-copy.weekCopy.crewsHours") : t("web.week-copy.weekCopy.crewsHours.2")} · ${hours}`,
  leftInBacklogCount: (n: number) =>
    t("web.week-copy.weekCopy.leftInBacklogCount", { n }),
  lockBody: t("web.week-copy.weekCopy.lockBody"),
  lockNote: t("web.week-copy.weekCopy.lockNote"),
  emptyBaselineNote: t("web.week-copy.weekCopy.emptyBaselineNote"),
  lockAction: t("web.week-copy.weekCopy.lockAction"),
  locking: t("web.week-copy.weekCopy.locking"),
  lockFailed: t("web.week-copy.weekCopy.lockFailed"),

  unlockTitle: (week: number) =>
    t("web.week-copy.weekCopy.unlockTitle", { week }),
  unlockBody: (lockedAt: string) =>
    t("web.week-copy.weekCopy.unlockBody", { lockedAt }),
  reasonLabel: t("web.week-copy.weekCopy.reasonLabel"),
  unlockReasonMissing: t("web.week-copy.weekCopy.unlockReasonMissing"),
  keepLocked: t("web.week-copy.weekCopy.keepLocked"),
  unlockAction: t("web.week-copy.weekCopy.unlockAction"),
  unlocking: t("web.week-copy.weekCopy.unlocking"),
  unlockFailed: t("web.week-copy.weekCopy.unlockFailed"),

  bandLabel: t("web.week-copy.weekCopy.bandLabel"),
  compliance: t("web.week-copy.weekCopy.compliance"),
  complianceQualifier: (percent: number) =>
    t("web.week-copy.weekCopy.complianceQualifier", { percent }),
  noBaselineWork: t("web.week-copy.weekCopy.noBaselineWork"),
  breakInWork: t("web.week-copy.weekCopy.breakInWork"),
  breakInQualifier: t("web.week-copy.weekCopy.breakInQualifier"),
  baseline: t("web.week-copy.weekCopy.baseline"),
  baselineNumber: (number: number) =>
    t("web.week-copy.weekCopy.baselineNumber", { number }),
  lockedBy: (at: string, name: string) =>
    t("web.week-copy.weekCopy.lockedBy", { at, name }),
  unlockedBy: (at: string, name: string) =>
    t("web.week-copy.weekCopy.unlockedBy", { at, name }),
  bandFailed: t("web.week-copy.weekCopy.bandFailed"),

  breakIn: t("web.week-copy.weekCopy.breakIn"),
  breakInName: t("web.week-copy.weekCopy.breakInName"),

  changeReasonLabel: t("web.week-copy.weekCopy.changeReasonLabel"),
  changeReasonHelper: t("web.week-copy.weekCopy.changeReasonHelper"),
  changeReasonMissing: t("web.week-copy.weekCopy.changeReasonMissing"),
  notInBaseline: t("web.week-copy.weekCopy.notInBaseline"),

  changesSubtitle: (week: number, site: string, zone: string) =>
    t("web.week-copy.weekCopy.changesSubtitle", { week, site, zone }),
  baselines: t("web.week-copy.weekCopy.baselines"),
  currentBaseline: (number: number) =>
    t("web.week-copy.weekCopy.currentBaseline", { number }),
  complete: (done: number, total: number) =>
    t("web.week-copy.weekCopy.complete", { done, total }),
  changesSince: (number: number) =>
    t("web.week-copy.weekCopy.changesSince", { number }),
  changesDuring: (number: number, count: number) =>
    t("web.week-copy.weekCopy.changesDuring", { number, countText: count }),
  backlog: t("web.week-copy.weekCopy.backlog"),
  byAt: (name: string, at: string) => `${name} · ${at}`,
  byRule: (name: string, at: string) =>
    t("web.week-copy.weekCopy.byRule", { name, at }),
  reasonLine: (reason: string) =>
    t("web.week-copy.weekCopy.reasonLine", { reason }),
  quoted: (reason: string) => `“${reason}”`,
  noChanges: t("web.week-copy.weekCopy.noChanges"),
  changesFailed: t("web.week-copy.weekCopy.changesFailed"),

  draftingRow: (week: number) =>
    t("web.week-copy.weekCopy.draftingRow", { week }),
  keepPlanning: t("web.week-copy.weekCopy.keepPlanning"),
  stopDrafting: t("web.week-copy.weekCopy.stopDrafting"),
  nothingToDraft: t("web.week-copy.weekCopy.nothingToDraft"),
  draftFailed: t("web.week-copy.weekCopy.draftFailed"),
  draftFailedBody: t("web.week-copy.weekCopy.draftFailedBody"),
  draftRejected: t("web.week-copy.weekCopy.draftRejected"),
  draftNote: t("web.week-copy.weekCopy.draftNote.summary"),
  draftSummary: (n: number, hours: string) =>
    t("web.week-copy.weekCopy.draftSummary.3", {
      n,
      value:
        n === 1
          ? t("web.week-copy.weekCopy.draftSummary")
          : t("web.week-copy.weekCopy.draftSummary.2"),
      hours,
    }),
  placements: (n: number) => t("web.week-copy.weekCopy.placements", { n }),
  leftInBacklog: (n: number) =>
    t("web.week-copy.weekCopy.leftInBacklog", { n }),
  noCrewHours: t("web.week-copy.weekCopy.noCrewHours"),
  leftByYou: t("web.week-copy.weekCopy.leftByYou"),
  finishPlacement: t("web.week-copy.weekCopy.finishPlacement"),
  editPlacement: t("web.week-copy.weekCopy.editPlacement"),
  leaveInBacklog: t("web.week-copy.weekCopy.leaveInBacklog"),
  confirmDraft: t("web.week-copy.weekCopy.confirmDraft"),
  confirming: t("web.week-copy.weekCopy.confirming"),
  dayLabel: t("web.week-copy.weekCopy.dayLabel"),
  shiftAndCrew: t("web.week-copy.weekCopy.shiftAndCrew"),
  noCrew: t("web.week-copy.weekCopy.noCrew"),
  changesProposalOnly: t("web.week-copy.weekCopy.changesProposalOnly"),
  updateProposal: t("web.week-copy.weekCopy.updateProposal"),
  invalidSummary: (n: number) =>
    t("web.week-copy.weekCopy.invalidSummary.3.summary", {
      n,
      value:
        n === 1
          ? t("web.week-copy.weekCopy.invalidSummary")
          : t("web.week-copy.weekCopy.invalidSummary.2"),
    }),
  confirmFailed: t("web.week-copy.weekCopy.confirmFailed"),
  discardTitle: t("web.week-copy.weekCopy.discardTitle"),
  discardBody: t("web.week-copy.weekCopy.discardBody"),
  keepEditing: t("web.week-copy.weekCopy.keepEditing"),
  discard: t("web.week-copy.weekCopy.discard"),
  confirmedToast: (scheduled: number, left: number) =>
    t("web.week-copy.weekCopy.confirmedToast.5", {
      scheduled,
      value:
        scheduled === 1
          ? t("web.week-copy.weekCopy.confirmedToast")
          : t("web.week-copy.weekCopy.confirmedToast.2"),
      left,
      value2:
        left === 1
          ? t("web.week-copy.weekCopy.confirmedToast.3")
          : t("web.week-copy.weekCopy.confirmedToast.4"),
    }),
  openBacklog: t("web.week-copy.weekCopy.openBacklog"),
  lead: (name: string) => t("web.week-copy.weekCopy.lead", { name }),
};
