import { t } from "@hum/i18n/web";
import {
  type Priority,
  type WorkOrderStatus,
  workOrderStatusLabels,
} from "@hum/session";
import type { WorkOrderView } from "./work-orders-model.ts";

export const workOrdersCopy = {
  workOrders: t("web.work-orders-copy.workOrdersCopy.workOrders"),
  queueLabel: (site: string) =>
    t("web.work-orders-copy.workOrdersCopy.queueLabel", { site }),
  jumpTo: t("web.work-orders-copy.workOrdersCopy.jumpTo"),
  overview: t("web.work-orders-copy.workOrdersCopy.overview"),
  openQueue: t("web.work-orders-copy.workOrdersCopy.openQueue"),
  closeQueue: t("web.work-orders-copy.workOrdersCopy.closeQueue"),
  queueButton: (n: number) =>
    t("web.work-orders-copy.workOrdersCopy.queueButton", { n }),
  search: t("web.work-orders-copy.workOrdersCopy.search"),
  searchLabel: t("web.work-orders-copy.workOrdersCopy.searchLabel"),
  open: t("web.work-orders-copy.workOrdersCopy.open"),
  closedAndCancelled: t(
    "web.work-orders-copy.workOrdersCopy.closedAndCancelled",
  ),
  views: t("web.work-orders-copy.workOrdersCopy.views"),
  openCount: (n: number) =>
    t("web.work-orders-copy.workOrdersCopy.openCount", { n }),
  closedCount: (n: number) =>
    t("web.work-orders-copy.workOrdersCopy.closedCount", { n }),
  filteredCount: (shown: number, total: number) =>
    t("web.work-orders-copy.workOrdersCopy.filteredCount", { shown, total }),
  listFooter: (shown: number, total: number, open: boolean, order?: string) => {
    const kind = `${open ? t("web.work-orders-copy.workOrdersCopy.listFooter.kind") : t("web.work-orders-copy.workOrdersCopy.listFooter.kind.2")} ${total === 1 ? t("web.work-orders-copy.workOrdersCopy.listFooter.kind.3") : t("web.work-orders-copy.workOrdersCopy.listFooter.kind.4")}`;
    const sort =
      order ??
      (open
        ? t("web.work-orders-copy.workOrdersCopy.listFooter.sort")
        : t("web.work-orders-copy.workOrdersCopy.listFooter.sort.2"));
    return shown === total
      ? `${total} ${kind} · ${sort}`
      : t("web.work-orders-copy.workOrdersCopy.listFooter", {
          shown,
          total,
          kind,
          sort,
        });
  },
  priorityChip: t("web.work-orders-copy.workOrdersCopy.priorityChip"),
  priorityChipOn: (levels: string) =>
    t("web.work-orders-copy.workOrdersCopy.priorityChipOn", { levels }),
  clearFilters: t("web.work-orders-copy.workOrdersCopy.clearFilters"),
  newWorkOrder: t("web.work-orders-copy.workOrdersCopy.newWorkOrder"),
  columns: {
    id: t("web.work-orders-copy.workOrdersCopy.columns.id"),
    workOrder: t("web.work-orders-copy.workOrdersCopy.columns.workOrder"),
    status: t("web.work-orders-copy.workOrdersCopy.columns.status"),
    type: t("web.work-orders-copy.workOrdersCopy.columns.type"),
    priority: t("web.work-orders-copy.workOrdersCopy.columns.priority"),
    dayAndShift: t("web.work-orders-copy.workOrdersCopy.columns.dayAndShift"),
    lead: t("web.work-orders-copy.workOrdersCopy.columns.lead"),
  },
  backToList: t("web.work-orders-copy.workOrdersCopy.backToList"),
  breadcrumb: t("web.work-orders-copy.workOrdersCopy.breadcrumb"),
  noResults: (query: string) =>
    t("web.work-orders-copy.workOrdersCopy.noResults", { query }),
  searchScope: (view: WorkOrderView, site: string) =>
    view === "open"
      ? t("web.work-orders-copy.workOrdersCopy.searchScope.open", { site })
      : t("web.work-orders-copy.workOrdersCopy.searchScope.closed", { site }),
  clearSearch: t("web.work-orders-copy.workOrdersCopy.clearSearch"),
  noFilterMatches: t("web.work-orders-copy.workOrdersCopy.noFilterMatches"),
  emptyOpenTitle: t("web.work-orders-copy.workOrdersCopy.emptyOpenTitle"),
  emptyOpenBody: (site: string) =>
    t("web.work-orders-copy.workOrdersCopy.emptyOpenToPlan", { site }),
  emptyClosedTitle: t("web.work-orders-copy.workOrdersCopy.emptyClosedTitle"),
  emptyClosedBody: t("web.work-orders-copy.workOrdersCopy.emptyClosedBody"),
  loading: t("web.work-orders-copy.workOrdersCopy.loading"),
  noReadBody: (site: string) =>
    t("web.work-orders-copy.workOrdersCopy.noReadBody", { site }),
  loadFailedTitle: t("web.work-orders-copy.workOrdersCopy.loadFailedTitle"),
  tryAgain: t("web.work-orders-copy.workOrdersCopy.tryAgain"),

  status: t("web.work-orders-copy.workOrdersCopy.status"),
  since: (when: string) =>
    t("web.work-orders-copy.workOrdersCopy.since", { when }),
  locked: t("web.work-orders-copy.workOrdersCopy.locked"),
  stepper: t("web.work-orders-copy.workOrdersCopy.stepper"),
  notReached: "–",
  changeStatus: t("web.work-orders-copy.workOrdersCopy.changeStatus"),
  moreActions: t("web.work-orders-copy.workOrdersCopy.moreActions"),
  priority: (p: Priority) =>
    t("web.work-orders-copy.workOrdersCopy.priority", { p }),
  finishBy: (when: string) =>
    t("web.work-orders-copy.workOrdersCopy.finishBy", { when }),
  urgency: t("web.work-orders-copy.workOrdersCopy.urgency"),
  reopenAction: t("web.work-orders-copy.workOrdersCopy.reopenAction"),
  edit: t("web.work-orders-copy.workOrdersCopy.edit"),
  plan: t("web.work-orders-copy.workOrdersCopy.plan"),
  dayAndShift: t("web.work-orders-copy.workOrdersCopy.dayAndShift"),
  notScheduled: t("web.work-orders-copy.workOrdersCopy.notScheduled"),
  lead: t("web.work-orders-copy.workOrdersCopy.lead"),
  noLead: t("web.work-orders-copy.workOrdersCopy.noLead"),
  with: t("web.work-orders-copy.workOrdersCopy.with"),
  nobodyElse: t("web.work-orders-copy.workOrdersCopy.nobodyElse"),
  crewNamed: (name: string) =>
    t("web.work-orders-copy.workOrdersCopy.crewNamed", { name }),
  eachLogs: t("web.work-orders-copy.workOrdersCopy.eachLogs"),
  notSet: t("web.work-orders-copy.workOrdersCopy.notSet"),
  onlyPlanner: t("web.work-orders-copy.workOrdersCopy.onlyPlanner"),
  assignAction: t("web.work-orders-copy.workOrdersCopy.assignAction"),
  assignTitle: (code: string) =>
    t("web.work-orders-copy.workOrdersCopy.assignTitle", { code }),
  scheduleTitle: (code: string) =>
    t("web.work-orders-copy.workOrdersCopy.scheduleTitle", { code }),
  scheduleIntro: t("web.work-orders-copy.workOrdersCopy.scheduleIntro"),
  backPlanIntro: t("web.work-orders-copy.workOrdersCopy.backPlanIntro"),
  scheduleAction: t("web.work-orders-copy.workOrdersCopy.scheduleAction"),
  pickDayAndShiftFirst: t(
    "web.work-orders-copy.workOrdersCopy.pickDayAndShiftFirst",
  ),
  backPickFirst: t("web.work-orders-copy.workOrdersCopy.backPickFirst"),
  scheduledNeedsBoth: t(
    "web.work-orders-copy.workOrdersCopy.scheduledNeedsBoth",
  ),
  crewsAndShiftsLink: t(
    "web.work-orders-copy.workOrdersCopy.crewsAndShiftsLink",
  ),
  assignIntro: t("web.work-orders-copy.workOrdersCopy.assignIntro"),
  otherTechnicians: t("web.work-orders-copy.workOrdersCopy.otherTechnicians"),
  noWorkers: t("web.work-orders-copy.workOrdersCopy.noWorkers"),
  contractors: t("web.work-orders-copy.workOrdersCopy.contractors"),
  noContractors: t("web.work-orders-copy.workOrdersCopy.noContractors"),
  guestBadge: t("web.work-orders-copy.workOrdersCopy.guestBadge"),
  inviteGuest: t("web.work-orders-copy.workOrdersCopy.inviteGuest"),
  inviteGuestHelp: t("web.work-orders-copy.workOrdersCopy.inviteGuestHelp"),
  guestName: t("web.work-orders-copy.workOrdersCopy.guestName"),
  guestEmail: t("web.work-orders-copy.workOrdersCopy.guestEmail"),
  guestEndsOn: t("web.work-orders-copy.workOrdersCopy.guestEndsOn"),
  guestEndsOnHelp: t("web.work-orders-copy.workOrdersCopy.guestEndsOnHelp"),
  sendGuestInvite: t("web.work-orders-copy.workOrdersCopy.sendGuestInvite"),
  cancelGuestInvite: t("web.work-orders-copy.workOrdersCopy.cancelGuestInvite"),
  copyInviteLink: t("web.work-orders-copy.workOrdersCopy.copyInviteLink"),
  guestEmailing: (email: string) =>
    t("web.work-orders-copy.workOrdersCopy.guestEmailing", { email }),
  guestInvited: (name: string) =>
    t("web.work-orders-copy.workOrdersCopy.guestInvited", { name }),
  guestInvitedMailOn: (name: string) =>
    t("web.work-orders-copy.workOrdersCopy.guestInvitedMailOn", { name }),
  guestAlready: (name: string) =>
    t("web.work-orders-copy.workOrdersCopy.guestAlready", { name }),
  guestEmailTaken: t("web.work-orders-copy.workOrdersCopy.guestEmailTaken"),
  guestNameBlank: t("web.work-orders-copy.workOrdersCopy.guestNameBlank"),
  guestEmailBad: t("web.work-orders-copy.workOrdersCopy.guestEmailBad"),
  guestDateBlank: t("web.work-orders-copy.workOrdersCopy.guestDateBlank"),
  guestDatePassed: t("web.work-orders-copy.workOrdersCopy.guestDatePassed"),
  guestInviteRefused: t(
    "web.work-orders-copy.workOrdersCopy.guestInviteRefused",
  ),
  crew: t("web.work-orders-copy.workOrdersCopy.crew"),
  noCrew: t("web.work-orders-copy.workOrdersCopy.noCrew"),
  day: t("web.work-orders-copy.workOrdersCopy.day"),
  shift: t("web.work-orders-copy.workOrdersCopy.shift"),
  chooseShift: t("web.work-orders-copy.workOrdersCopy.chooseShift"),
  shiftsThatDay: t("web.work-orders-copy.workOrdersCopy.shiftsThatDay"),
  otherShifts: t("web.work-orders-copy.workOrdersCopy.otherShifts"),
  startTime: t("web.work-orders-copy.workOrdersCopy.startTime"),
  optional: t("web.work-orders-copy.workOrdersCopy.optional"),
  startTimeOptional: t("web.work-orders-copy.workOrdersCopy.startTimeOptional"),
  clearSchedule: t("web.work-orders-copy.workOrdersCopy.clearSchedule"),
  offShift: (shift: string, day: string, runs = "") =>
    runs === ""
      ? t("web.work-orders-copy.workOrdersCopy.offShift", { shift, day })
      : t("web.work-orders-copy.workOrdersCopy.offShift.2", {
          shift,
          day,
          runs,
        }),
  shiftArchived: t("web.work-orders-copy.workOrdersCopy.shiftArchived"),
  crewArchived: t("web.work-orders-copy.workOrdersCopy.crewArchived"),
  noLongerHere: t("web.work-orders-copy.workOrdersCopy.noLongerHere"),
  withNoLongerHere: (name: string) =>
    t("web.work-orders-copy.workOrdersCopy.withNoLongerHere", { name }),
  shiftWeekly: (shift: string, days: string, hours: string) =>
    t("web.work-orders-copy.workOrdersCopy.shiftWeekly", {
      shift,
      days,
      hours,
    }),
  shiftEveryDay: (shift: string, hours: string) =>
    t("web.work-orders-copy.workOrdersCopy.shiftEveryDay", { shift, hours }),
  shiftCycle: (shift: string, cycle: string, from: string, hours: string) =>
    t("web.work-orders-copy.workOrdersCopy.shiftCycle", {
      shift,
      cycle,
      from,
      hours,
    }),
  pickShift: t("web.work-orders-copy.workOrdersCopy.pickShift"),
  pickDay: t("web.work-orders-copy.workOrdersCopy.pickDay"),
  startNeedsDay: t("web.work-orders-copy.workOrdersCopy.startNeedsDay"),
  leadTwice: t("web.work-orders-copy.workOrdersCopy.leadTwice"),
  planned: (code: string) =>
    t("web.work-orders-copy.workOrdersCopy.planned", { code }),
  backIntroScheduled: (dayShift: string) =>
    t("web.work-orders-copy.workOrdersCopy.backIntroScheduled", { dayShift }),
  estimatedDuration: t("web.work-orders-copy.workOrdersCopy.estimatedDuration"),
  problem: t("web.work-orders-copy.workOrdersCopy.problem"),
  workIsOn: t("web.work-orders-copy.workOrdersCopy.workIsOn"),
  asset: t("web.work-orders-copy.workOrdersCopy.asset"),
  location: t("web.work-orders-copy.workOrdersCopy.location"),
  none: "—",
  details: t("web.work-orders-copy.workOrdersCopy.details"),
  activity: t("web.work-orders-copy.workOrdersCopy.activity"),
  activityCount: (n: number | null) =>
    n === null
      ? t("web.work-orders-copy.workOrdersCopy.activityCount")
      : t("web.work-orders-copy.workOrdersCopy.activityCount.2", {
          toLocaleString: n.toLocaleString("en-US"),
        }),
  workType: t("web.work-orders-copy.workOrdersCopy.workType"),
  subType: t("web.work-orders-copy.workOrdersCopy.subType"),
  created: t("web.work-orders-copy.workOrdersCopy.created"),
  createdBy: (when: string, name: string) =>
    t("web.work-orders-copy.workOrdersCopy.createdBy", { when, name }),
  railLabel: (code: string) =>
    t("web.work-orders-copy.workOrdersCopy.railLabel", { code }),
  codeOnUpload: t("web.work-orders-copy.workOrdersCopy.codeOnUpload"),

  cancelledBy: (when: string, who: string) =>
    t("web.work-orders-copy.workOrdersCopy.cancelledBy", { when, who }),
  cancelledNote: t("web.work-orders-copy.workOrdersCopy.cancelledNote"),
  quoted: (text: string) => `“${text}”`,
  historyLine: t("web.work-orders-copy.workOrdersCopy.historyLine"),

  refreshTitle: (code: string) =>
    t("web.work-orders-copy.workOrdersCopy.refreshTitle", { code }),
  refreshBody: (time: string) =>
    t("web.work-orders-copy.workOrdersCopy.refreshBody", { time }),
  openFailedTitle: (code: string) =>
    t("web.work-orders-copy.workOrdersCopy.openFailedTitle", { code }),
  openFailedBody: (code: string) =>
    t("web.work-orders-copy.workOrdersCopy.openFailedBody", { code }),
  openOfflineBody: (code: string) =>
    t("web.work-orders-copy.workOrdersCopy.openOfflineBody", { code }),
  listOfflineBody: t("web.work-orders-copy.workOrdersCopy.listOfflineBody"),
  listOfflineBodyAt: (at: string) =>
    t("web.work-orders-copy.workOrdersCopy.listOfflineBodyAt", { at }),
  lastTried: (time: string) =>
    t("web.work-orders-copy.workOrdersCopy.lastTried", { time }),
  thisWorkOrder: t("web.work-orders-copy.workOrdersCopy.thisWorkOrder"),
  noConnectionBanner: t(
    "web.work-orders-copy.workOrdersCopy.noConnectionBanner",
  ),
  gone: t("web.work-orders-copy.workOrdersCopy.gone"),

  moveHeader: (code: string, from: WorkOrderStatus) =>
    t("web.work-orders-copy.workOrdersCopy.moveHeader", {
      code,
      workOrderStatusLabels: workOrderStatusLabels[from],
    }),
  forward: {
    planned: t("web.work-orders-copy.workOrdersCopy.forward.planned"),
    scheduled: t("web.work-orders-copy.workOrdersCopy.forward.scheduled"),
    in_progress: t("web.work-orders-copy.workOrdersCopy.forward.in_progress"),
    complete: t("web.work-orders-copy.workOrdersCopy.forward.complete"),
    closed: t("web.work-orders-copy.workOrdersCopy.forward.closed"),
  } as Partial<Record<WorkOrderStatus, string>>,
  backTo: (status: WorkOrderStatus) =>
    t("web.work-orders-copy.workOrdersCopy.backTo", {
      workOrderStatusLabels: workOrderStatusLabels[status],
    }),
  requiresReason: t("web.work-orders-copy.workOrdersCopy.requiresReason"),
  cancelWorkOrderAction: t(
    "web.work-orders-copy.workOrdersCopy.cancelWorkOrderAction",
  ),
  cancelEffect: t("web.work-orders-copy.workOrdersCopy.cancelEffect"),
  moved: (code: string, status: WorkOrderStatus) =>
    t("web.work-orders-copy.workOrdersCopy.moved", {
      code,
      workOrderStatusLabels: workOrderStatusLabels[status],
    }),

  backTitle: (code: string, status: WorkOrderStatus) =>
    t("web.work-orders-copy.workOrdersCopy.backTitle", {
      code,
      workOrderStatusLabels: workOrderStatusLabels[status],
    }),
  backIntro: t("web.work-orders-copy.workOrdersCopy.backIntro"),
  reason: t("web.work-orders-copy.workOrdersCopy.reason"),
  reasonBlank: t("web.work-orders-copy.workOrdersCopy.reasonBlank"),
  reasonLong: t("web.work-orders-copy.workOrdersCopy.reasonLong"),
  cancel: t("web.work-orders-copy.workOrdersCopy.cancel"),
  moveBack: t("web.work-orders-copy.workOrdersCopy.moveBack"),

  cancelTitle: (code: string) =>
    t("web.work-orders-copy.workOrdersCopy.cancelTitle", { code }),
  cancelIntro: t("web.work-orders-copy.workOrdersCopy.cancelIntro"),
  cancelReason: t("web.work-orders-copy.workOrdersCopy.cancelReason"),
  cancelReasonBlank: (code: string) =>
    t("web.work-orders-copy.workOrdersCopy.cancelReasonBlank", { code }),
  keepWorkOrder: t("web.work-orders-copy.workOrdersCopy.keepWorkOrder"),
  cancelWorkOrder: t("web.work-orders-copy.workOrdersCopy.cancelWorkOrder"),
  cancelled: (code: string) =>
    t("web.work-orders-copy.workOrdersCopy.cancelled", { code }),

  closeTitle: (code: string) =>
    t("web.work-orders-copy.workOrdersCopy.closeTitle", { code }),
  closeIntro: t("web.work-orders-copy.workOrdersCopy.closeIntro"),
  closeWorkOrder: t("web.work-orders-copy.workOrdersCopy.closeWorkOrder"),
  closed: (code: string) =>
    t("web.work-orders-copy.workOrdersCopy.closed", { code }),

  reopenTitle: (code: string) =>
    t("web.work-orders-copy.workOrdersCopy.reopenTitle", { code }),
  reopenIntro: t("web.work-orders-copy.workOrdersCopy.reopenIntro"),
  keepClosed: t("web.work-orders-copy.workOrdersCopy.keepClosed"),
  reopenWorkOrder: t("web.work-orders-copy.workOrdersCopy.reopenWorkOrder"),
  reopened: (code: string) =>
    t("web.work-orders-copy.workOrdersCopy.reopened", { code }),

  newTitle: t("web.work-orders-copy.workOrdersCopy.newTitle"),
  followUpAction: t("web.work-orders-copy.workOrdersCopy.followUpAction"),
  followUpTitle: t("web.work-orders-copy.workOrdersCopy.followUpTitle"),
  raiseFollowUp: t("web.work-orders-copy.workOrdersCopy.raiseFollowUp"),
  followUps: t("web.work-orders-copy.workOrdersCopy.followUps"),
  noFollowUps: t("web.work-orders-copy.workOrdersCopy.noFollowUps"),
  followUpOf: (code: string, title: string) =>
    t("web.work-orders-copy.workOrdersCopy.followUpOf", { code, title }),
  followUpAsset: (code: string) =>
    t("web.work-orders-copy.workOrdersCopy.followUpAsset", { code }),
  followUpLinks: t("web.work-orders-copy.workOrdersCopy.followUpToPlan"),
  newIntro: t("web.work-orders-copy.workOrdersCopy.newIntro"),
  editTitle: (code: string) =>
    t("web.work-orders-copy.workOrdersCopy.editTitle", { code }),
  editIntro: t("web.work-orders-copy.workOrdersCopy.editIntro"),
  anAsset: t("web.work-orders-copy.workOrdersCopy.anAsset"),
  aLocation: t("web.work-orders-copy.workOrdersCopy.aLocation"),
  locationNote: t("web.work-orders-copy.workOrdersCopy.locationNote"),
  chooseAsset: t("web.work-orders-copy.workOrdersCopy.chooseAsset"),
  chooseLocation: t("web.work-orders-copy.workOrdersCopy.chooseLocation"),
  pickAsset: t("web.work-orders-copy.workOrdersCopy.pickAsset"),
  pickLocation: t("web.work-orders-copy.workOrdersCopy.pickLocation"),
  noSubType: t("web.work-orders-copy.workOrdersCopy.noSubType"),
  hours: t("web.work-orders-copy.workOrdersCopy.hours"),
  hoursHelp: t("web.work-orders-copy.workOrdersCopy.hoursHelp"),
  hoursProblem: t("web.work-orders-copy.workOrdersCopy.hoursProblem"),
  title: t("web.work-orders-copy.workOrdersCopy.title"),
  titleBlank: t("web.work-orders-copy.workOrdersCopy.titleBlank"),
  titleLong: t("web.work-orders-copy.workOrdersCopy.titleLong"),
  problemOptional: t("web.work-orders-copy.workOrdersCopy.problemOptional"),
  problemLong: t("web.work-orders-copy.workOrdersCopy.problemLong"),
  urgencyMissing: t("web.work-orders-copy.workOrdersCopy.urgencyMissing"),
  finishWithin: (target: string) =>
    t("web.work-orders-copy.workOrdersCopy.finishWithin", { target }),
  priorityLevels: t("web.work-orders-copy.workOrdersCopy.priorityLevels"),
  priorityChanged: (from: Priority, to: Priority) =>
    t("web.work-orders-copy.workOrdersCopy.priorityChanged", { from, to }),
  usePriority: (p: Priority) =>
    t("web.work-orders-copy.workOrdersCopy.usePriority", { p }),
  overrideHelp: t("web.work-orders-copy.workOrdersCopy.overrideHelp"),
  finishLine: (when: string, target: string) =>
    t("web.work-orders-copy.workOrdersCopy.finishLine", { when, target }),
  alreadyPast: t("web.work-orders-copy.workOrdersCopy.alreadyPast"),
  humGave: (p: Priority) =>
    t("web.work-orders-copy.workOrdersCopy.humGave", { p }),

  changePriorityAction: t(
    "web.work-orders-copy.workOrdersCopy.changePriorityAction",
  ),
  changePriorityTitle: (code: string) =>
    t("web.work-orders-copy.workOrdersCopy.changePriorityTitle", { code }),
  changePriorityIntro: t(
    "web.work-orders-copy.workOrdersCopy.changePriorityIntro",
  ),
  keepPriority: (p: Priority) =>
    t("web.work-orders-copy.workOrdersCopy.keepPriority", { p }),
  changePriority: t("web.work-orders-copy.workOrdersCopy.changePriority"),
  priorityChangedToast: (code: string, p: Priority) =>
    t("web.work-orders-copy.workOrdersCopy.priorityChangedToast", { code, p }),

  startsToPlan: t("web.work-orders-copy.workOrdersCopy.startsToPlan"),
  createWorkOrder: t("web.work-orders-copy.workOrdersCopy.createWorkOrder"),
  saveChanges: t("web.work-orders-copy.workOrdersCopy.saveChanges"),
  saving: t("web.work-orders-copy.workOrdersCopy.saving"),
  createdToast: (code: string) =>
    t("web.work-orders-copy.workOrdersCopy.createdToPlan", { code }),
  saved: (code: string) =>
    t("web.work-orders-copy.workOrdersCopy.saved", { code }),
  findWork: t("web.purchases.findWork"),
  noConnectionNote: t("web.work-orders-copy.workOrdersCopy.noConnectionNote"),
  serverErrorNote: t("web.work-orders-copy.workOrdersCopy.serverErrorNote"),

  refused: {
    work_order_status_changed: (code: string, status: WorkOrderStatus) =>
      t(
        "web.work-orders-copy.workOrdersCopy.refused.work_order_status_changed",
        { code, workOrderStatusLabels: workOrderStatusLabels[status] },
      ),
    work_order_priority_changed: (code: string) =>
      t(
        "web.work-orders-copy.workOrdersCopy.refused.work_order_priority_changed",
        { code },
      ),
    work_order_locked: (code: string) =>
      t("web.work-orders-copy.workOrdersCopy.refused.work_order_locked", {
        code,
      }),
    work_order_media_uploading: t(
      "web.work-orders-copy.workOrdersCopy.refused.work_order_media_uploading",
    ),
    role_refused: t("web.work-orders-copy.workOrdersCopy.refused.role_refused"),
    sub_type: t("web.work-orders-copy.workOrdersCopy.refused.sub_type"),
    asset: t("web.work-orders-copy.workOrdersCopy.refused.asset"),
    location: t("web.work-orders-copy.workOrdersCopy.refused.location"),
    followUp: t("web.work-orders-copy.workOrdersCopy.refused.followUp"),
    stepLinked: t("web.work-orders-copy.workOrdersCopy.refused.stepLinked"),
    stepDecided: t("web.work-orders-copy.workOrdersCopy.refused.stepDecided"),
    other: t("web.work-orders-copy.workOrdersCopy.refused.other"),
    work_order_shift_off: t(
      "web.work-orders-copy.workOrdersCopy.refused.work_order_shift_off",
    ),
    work_order_needs_schedule: (code: string) =>
      t(
        "web.work-orders-copy.workOrdersCopy.refused.work_order_needs_schedule",
        { code },
      ),
    work_order_schedule_incomplete: t(
      "web.work-orders-copy.workOrdersCopy.refused.work_order_schedule_incomplete",
    ),
    work_order_person_invalid: t(
      "web.work-orders-copy.workOrdersCopy.refused.work_order_person_invalid",
    ),
    work_order_crew_invalid: t(
      "web.work-orders-copy.workOrdersCopy.refused.work_order_crew_invalid",
    ),
    work_order_shift_invalid: t(
      "web.work-orders-copy.workOrdersCopy.refused.work_order_shift_invalid",
    ),
    work_order_lead_twice: t(
      "web.work-orders-copy.workOrdersCopy.refused.work_order_lead_twice",
    ),
    work_order_not_assigned: t(
      "web.work-orders-copy.workOrdersCopy.refused.work_order_not_assigned",
    ),
  },

  openWork: t("web.work-orders-copy.workOrdersCopy.openWork"),
  workHistory: t("web.work-orders-copy.workOrdersCopy.workHistory"),
  includesChildren: (n: number) =>
    t("web.work-orders-copy.workOrdersCopy.includesChildren.3", {
      n,
      value:
        n === 1
          ? t("web.work-orders-copy.workOrdersCopy.includesChildren")
          : t("web.work-orders-copy.workOrdersCopy.includesChildren.2"),
    }),
  noOpenWork: t("web.work-orders-copy.workOrdersCopy.noOpenWork"),
  noWorkHistory: t("web.work-orders-copy.workOrdersCopy.noWorkHistory"),
  workLoadFailedTitle: t(
    "web.work-orders-copy.workOrdersCopy.workLoadFailedTitle",
  ),
  openWorkOrder: (code: string) =>
    t("web.work-orders-copy.workOrdersCopy.openWorkOrder", { code }),
} as const;
