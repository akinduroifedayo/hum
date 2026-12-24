import { t } from "@hum/i18n/web";
export const plannerWeekCopy = {
  view: t("web.planner.view"),
  capacityView: t("web.planner.capacity"),
  countOrders: (count: number) => t("web.planner.loadCount", { count }),
  countWarnings: (count: number) => t("web.planner.loadWarnings", { count }),
  countUnknown: (count: number) => t("web.planner.loadUnknown", { count }),
  dayView: t("web.planner.day"),
  weekView: t("web.planner.week"),
  focusDay: (day: string) => t("web.planner.focusDay", { day }),
  emptyShift: t("web.planner.emptyShift"),
  title: t("web.planner-week-copy.plannerWeekCopy.title"),
  tabLabel: t("web.planner-week-copy.plannerWeekCopy.tabLabel"),
  siteTime: (siteName: string, zone: string) =>
    t("web.planner-week-copy.plannerWeekCopy.siteTime", { siteName, zone }),
  prevWeek: t("web.planner-week-copy.plannerWeekCopy.prevWeek"),
  nextWeek: t("web.planner-week-copy.plannerWeekCopy.nextWeek"),
  today: t("web.planner-week-copy.plannerWeekCopy.today"),
  plannedAvailable: t("web.planner-week-copy.plannerWeekCopy.plannedAvailable"),
  crewsCount: (n: number) =>
    `${n} ${n === 1 ? t("web.planner-week-copy.plannerWeekCopy.crewsCount") : t("web.planner-week-copy.plannerWeekCopy.crewsCount.2")}`,
  allCrews: t("web.planner-week-copy.plannerWeekCopy.allCrews"),
  allShifts: t("web.planner-week-copy.plannerWeekCopy.allShifts"),
  crewFilterLabel: t("web.planner-week-copy.plannerWeekCopy.crewFilterLabel"),
  shiftFilterLabel: t("web.planner-week-copy.plannerWeekCopy.shiftFilterLabel"),
  backlogTitle: t("web.planner-week-copy.plannerWeekCopy.backlogTitle"),
  closeBacklog: t("web.planner-week-copy.plannerWeekCopy.closeBacklog"),
  backlogToggle: (count: number) =>
    t("web.planner-week-copy.plannerWeekCopy.backlogToggle", {
      countText: count,
    }),
  backlogSearch: t("web.planner-week-copy.plannerWeekCopy.backlogSearch"),
  backlogFilterAll: t("web.planner-week-copy.plannerWeekCopy.backlogFilterAll"),
  backlogFilterReady: t(
    "web.planner-week-copy.plannerWeekCopy.backlogFilterReady",
  ),
  backlogFilterNotReady: t(
    "web.planner-week-copy.plannerWeekCopy.backlogFilterNotReady",
  ),
  resetSearch: t("web.planner-week-copy.plannerWeekCopy.resetSearch"),
  noBacklogTitle: t("web.planner-week-copy.plannerWeekCopy.noBacklogTitle"),
  noBacklogBody: t("web.planner-week-copy.plannerWeekCopy.noBacklogBody"),
  noFilteredBacklogTitle: t(
    "web.planner-week-copy.plannerWeekCopy.noFilteredBacklogTitle",
  ),
  noFilteredBacklogBody: t(
    "web.planner-week-copy.plannerWeekCopy.noFilteredBacklogBody",
  ),
  emptyWeekTitle: t("web.planner-week-copy.plannerWeekCopy.emptyWeekTitle"),
  emptyWeekBody: t("web.planner-week-copy.plannerWeekCopy.emptyWeekBody"),
  openCrewsAndShifts: t(
    "web.planner-week-copy.plannerWeekCopy.openCrewsAndShifts",
  ),
  crewHeaderTitle: t("web.planner-week-copy.plannerWeekCopy.crewHeaderTitle"),
  crewHeaderSub: t("web.planner-week-copy.plannerWeekCopy.crewHeaderSub"),
  capacityLegend: t("web.planner-week-copy.plannerWeekCopy.capacityLegend"),
  offShift: t("web.planner-week-copy.plannerWeekCopy.offShift"),
  offShiftCrews: t("web.planner-week-copy.plannerWeekCopy.offShiftCrews"),
  notReady: t("web.planner-week-copy.plannerWeekCopy.notReady"),
  /** A shift's block names a missing check in one word, and says it in full. */
  shortChecks: {
    permit_or_lockout: t("web.planner.shortCheck.permit"),
    parts_kitted: t("web.planner.shortCheck.parts"),
    machine_available: t("web.planner.shortCheck.machine"),
    tools_or_contractor_booked: t("web.planner.shortCheck.tools"),
  },
  notReadyChecks: (checks: string) =>
    t("web.planner.notReadyChecks", { checks }),
  chooseShift: t("web.planner-week-copy.plannerWeekCopy.chooseShift"),
  planWorkOrder: t("web.planner-week-copy.plannerWeekCopy.planWorkOrder"),
  openWorkOrder: t("web.planner-week-copy.plannerWeekCopy.openWorkOrder"),
  reschedule: t("web.planner-week-copy.plannerWeekCopy.reschedule"),
  readOnlyHint: t("web.planner-week-copy.plannerWeekCopy.readOnlyHint"),
  offline: t("web.week-pm.offline"),
  asLoaded: (day: string, time: string) =>
    t("web.week-pm.asLoaded", { day, time }),
  tryAgain: t("web.planner-week-copy.plannerWeekCopy.tryAgain"),
  loadFailedTitle: t("web.week-pm.loadFailedTitle"),
  loadFailedBody: t("web.week-pm.loadFailedBody"),
  loadOfflineBody: t("web.week-pm.loadOfflineBody"),
  roleChanged: t("web.planner-week-copy.plannerWeekCopy.roleChanged"),
  placementTitle: (code: string) =>
    t("web.planner-week-copy.plannerWeekCopy.placementTitle", { code }),
  placementPlanTitle: (code: string) =>
    t("web.planner-week-copy.plannerWeekCopy.placementPlanTitle", { code }),
  placementGroupApprovedNote: t(
    "web.planner-week-copy.plannerWeekCopy.placementGroupApprovedNote",
  ),
  placementApprovedNote: t(
    "web.planner-week-copy.plannerWeekCopy.placementApprovedNote",
  ),
  saveAsPlanned: t("web.planner-week-copy.plannerWeekCopy.saveAsPlanned"),
  confirmSchedule: t("web.planner-week-copy.plannerWeekCopy.confirmSchedule"),
  cancel: t("web.planner-week-copy.plannerWeekCopy.cancel"),
  dayLabel: t("web.planner-week-copy.plannerWeekCopy.dayLabel"),
  shiftLabel: t("web.planner-week-copy.plannerWeekCopy.shiftLabel"),
  crewLabel: t("web.planner-week-copy.plannerWeekCopy.crewLabel"),
  noCrew: t("web.planner-week-copy.plannerWeekCopy.noCrew"),
  leadLabel: t("web.planner-week-copy.plannerWeekCopy.leadLabel"),
  noLead: t("web.planner-week-copy.plannerWeekCopy.noLead"),
  startTimeLabel: t("web.planner-week-copy.plannerWeekCopy.startTimeLabel"),
  capacityPreviewLabel: t(
    "web.planner-week-copy.plannerWeekCopy.capacityPreviewLabel",
  ),
  readinessWarningTitle: t(
    "web.planner-week-copy.plannerWeekCopy.readinessWarningTitle",
  ),
  readinessPermitNote: t(
    "web.planner-week-copy.plannerWeekCopy.readinessPermitNote",
  ),
  readinessOtherNote: t(
    "web.planner-week-copy.plannerWeekCopy.readinessOtherNote",
  ),
  offShiftDropTitle: t(
    "web.planner-week-copy.plannerWeekCopy.offShiftDropTitle",
  ),
  availableShiftsPrompt: t(
    "web.planner-week-copy.plannerWeekCopy.availableShiftsPrompt",
  ),
  pickWorkingShift: (shiftName: string, hours: string) =>
    t("web.planner-week-copy.plannerWeekCopy.pickWorkingShift", {
      shiftName,
      hours,
    }),
  dismiss: t("web.planner-week-copy.plannerWeekCopy.dismiss"),
  scheduledToast: (code: string, day: string, shift: string) =>
    t("web.planner-week-copy.plannerWeekCopy.scheduledToast", {
      code,
      day,
      shift,
    }),
  movedToast: (code: string, day: string, shift: string) =>
    t("web.planner-week-copy.plannerWeekCopy.movedToast", { code, day, shift }),
  plannedToast: (code: string) =>
    t("web.planner-week-copy.plannerWeekCopy.plannedToast", { code }),
  saveFailed: t("web.planner-week-copy.plannerWeekCopy.saveFailed"),
  versionChanged: t("web.planner-week-copy.plannerWeekCopy.versionChanged"),
};
