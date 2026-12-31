import { t } from "@hum/i18n/mobile";
import {
  type PlanProblem,
  type WorkOrderField,
  type WorkOrderProblem,
  type WorkOrderStatus,
  workOrderStatusLabels,
} from "@hum/session";

/**
 * Which approval reason Hum refused a start or a resume with, or null for any
 * other (Approval rules 5 to 7). The record's card and the Inbox both ask it.
 */
export function approvalRefusal(refusal: {
  reason: string;
  detail?: string | null;
}): "approval" | "approvalRejected" | null {
  if (refusal.reason !== "invalid") return null;
  if (refusal.detail === "work_order_waiting_approval")
    // i18n-ignore: a key into `workOrderCopy.why`
    return "approval";
  return refusal.detail === "work_order_approval_rejected"
    ? "approvalRejected"
    : null;
}

export type RefusalReasonText =
  | "cancelled"
  | "closed"
  | "locked"
  | "moved"
  | "role"
  | "invalid"
  | "gone"
  | "followUpMissing"
  | "stepLinked"
  | "stepDecided"
  | "stepLinkedFirst"
  | "stepDecidedFirst"
  | "media"
  | "priority"
  | "permit"
  | "approval"
  | "approvalRejected"
  | "readiness"
  | "readinessNotAssigned"
  | "shiftOff"
  | "scheduleIncomplete"
  | "needsSchedule"
  | "person"
  | "crew"
  | "shift"
  | "leadTwice"
  | "notAssigned"
  | "stepRemoved"
  | "signedOff"
  | "closeOut"
  | "noChecklist";

export const workOrderCopy = {
  workOrders: t("mobile.work-orders.copy.workOrderCopy.workOrders"),
  back: t("mobile.work-orders.copy.workOrderCopy.back"),
  resumeWork: t("mobile.work-orders.copy.workOrderCopy.resumeWork"),
  startWork: t("mobile.work-orders.copy.workOrderCopy.startWork"),
  startWorkNote: (code: string) =>
    t("mobile.work-orders.copy.workOrderCopy.startWorkNote", { code }),
  search: t("mobile.work-orders.copy.workOrderCopy.search"),
  open: (n: number) => t("mobile.work-orders.copy.workOrderCopy.open", { n }),
  closedAndCancelled: (n: number) =>
    t("mobile.work-orders.copy.workOrderCopy.closedAndCancelled", { n }),
  views: t("mobile.work-orders.copy.workOrderCopy.views"),
  codeOnUpload: t("mobile.work-orders.copy.workOrderCopy.codeOnUpload"),
  noCodeYet: t("mobile.work-orders.copy.workOrderCopy.noCodeYet"),
  noOpenTitle: t("mobile.work-orders.copy.workOrderCopy.noOpenTitle"),
  noOpenBody: (site: string) =>
    t("mobile.work-orders.copy.workOrderCopy.noOpenBodyToPlan", { site }),
  noClosedTitle: t("mobile.work-orders.copy.workOrderCopy.noClosedTitle"),
  noClosedBody: t("mobile.work-orders.copy.workOrderCopy.noClosedBody"),
  noMatches: (query: string) =>
    t("mobile.work-orders.copy.workOrderCopy.noMatches", { query }),
  noReadTitle: t("mobile.work-orders.copy.workOrderCopy.noReadTitle"),
  noReadBody: (site: string) =>
    t("mobile.work-orders.copy.workOrderCopy.noReadBody", { site }),
  newWorkOrder: t("mobile.work-orders.copy.workOrderCopy.newWorkOrder"),
  followUpTitle: t("mobile.work-orders.copy.workOrderCopy.followUpTitle"),
  raiseFollowUp: t("mobile.work-orders.copy.workOrderCopy.raiseFollowUp"),
  followUps: t("mobile.work-orders.copy.workOrderCopy.followUps"),
  noFollowUps: t("mobile.work-orders.copy.workOrderCopy.noFollowUps"),
  followUpOf: (code: string, title: string) =>
    t("mobile.work-orders.copy.workOrderCopy.followUpOf", { code, title }),
  followUpAsset: (code: string) =>
    t("mobile.work-orders.copy.workOrderCopy.followUpAsset", { code }),
  followUpLinks: t("mobile.work-orders.copy.workOrderCopy.followUpLinksToPlan"),

  status: t("mobile.work-orders.copy.workOrderCopy.status"),
  since: (when: string) =>
    t("mobile.work-orders.copy.workOrderCopy.since", { when }),
  locked: t("mobile.work-orders.copy.workOrderCopy.locked"),
  history: t("mobile.work-orders.copy.workOrderCopy.history"),
  notReached: "–",
  plan: t("mobile.work-orders.copy.workOrderCopy.plan"),
  asset: t("mobile.work-orders.copy.workOrderCopy.asset"),
  location: t("mobile.work-orders.copy.workOrderCopy.location"),
  estimatedDuration: t(
    "mobile.work-orders.copy.workOrderCopy.estimatedDuration",
  ),
  problem: t("mobile.work-orders.copy.workOrderCopy.problem"),
  none: "—",
  changeStatus: t("mobile.work-orders.copy.workOrderCopy.changeStatus"),
  reopenAction: t("mobile.work-orders.copy.workOrderCopy.reopenAction"),
  edit: t("mobile.work-orders.copy.workOrderCopy.edit"),
  activity: t("mobile.work-orders.copy.workOrderCopy.activity"),
  madeOffline: t("mobile.work-orders.copy.workOrderCopy.madeOffline"),
  cancelledBy: (when: string, who: string) =>
    t("mobile.work-orders.copy.workOrderCopy.cancelledBy", { when, who }),
  cancelledNote: t("mobile.work-orders.copy.workOrderCopy.cancelledNote"),
  cancelledForGood: t("mobile.work-orders.copy.workOrderCopy.cancelledForGood"),
  quoted: (text: string) => `“${text}”`,

  noSignal: t("mobile.work-orders.copy.workOrderCopy.noSignal"),

  refusedTitle: t("mobile.work-orders.copy.workOrderCopy.refusedTitle"),
  refusedMove: (code: string, to: WorkOrderStatus, time: string, why: string) =>
    t("mobile.work-orders.copy.workOrderCopy.refusedMove", {
      code,
      workOrderStatusLabels: workOrderStatusLabels[to],
      time,
      why,
    }),
  refusedPriority: (code: string, to: number, time: string, why: string) =>
    t("mobile.work-orders.copy.workOrderCopy.refusedPriority", {
      code,
      to,
      time,
      why,
    }),
  refusedReadiness: (
    code: string,
    check: string,
    met: boolean | null,
    time: string,
    why: string,
  ) =>
    met === null
      ? t("mobile.work-orders.copy.workOrderCopy.refusedReadiness", {
          code,
          time,
          why,
        })
      : t("mobile.work-orders.copy.workOrderCopy.refusedReadiness.4", {
          check,
          value: met
            ? t("mobile.work-orders.copy.workOrderCopy.refusedReadiness.2")
            : t("mobile.work-orders.copy.workOrderCopy.refusedReadiness.3"),
          code,
          time,
          why,
        }),
  refusedEdit: (code: string, time: string, why: string) =>
    t("mobile.work-orders.copy.workOrderCopy.refusedEdit", { code, time, why }),
  discard: t("mobile.work-orders.copy.workOrderCopy.discard"),
  why: {
    cancelled: t("mobile.work-orders.copy.workOrderCopy.why.cancelled"),
    closed: t("mobile.work-orders.copy.workOrderCopy.why.closed"),
    locked: t("mobile.work-orders.copy.workOrderCopy.why.locked"),
    moved: t("mobile.work-orders.copy.workOrderCopy.why.moved"),
    role: t("mobile.work-orders.copy.workOrderCopy.why.role"),
    invalid: t("mobile.work-orders.copy.workOrderCopy.why.invalid"),
    gone: t("mobile.work-orders.copy.workOrderCopy.why.gone"),
    followUpMissing: t(
      "mobile.work-orders.copy.workOrderCopy.why.followUpMissing",
    ),
    stepLinked: t("mobile.work-orders.copy.workOrderCopy.why.stepLinked"),
    stepDecided: t("mobile.work-orders.copy.workOrderCopy.why.stepDecided"),
    stepLinkedFirst: t(
      "mobile.work-orders.copy.workOrderCopy.why.stepLinkedFirst",
    ),
    stepDecidedFirst: t(
      "mobile.work-orders.copy.workOrderCopy.why.stepDecidedFirst",
    ),
    media: t("mobile.work-orders.copy.workOrderCopy.why.media"),
    priority: t("mobile.work-orders.copy.workOrderCopy.why.priority"),
    permit: t("mobile.work-orders.copy.workOrderCopy.why.permit"),
    approval: t("mobile.work-orders.copy.workOrderCopy.why.approval"),
    approvalRejected: t(
      "mobile.work-orders.copy.workOrderCopy.why.approvalRejected",
    ),
    readiness: t("mobile.work-orders.copy.workOrderCopy.why.readiness"),
    readinessNotAssigned: t(
      "mobile.work-orders.copy.workOrderCopy.why.readinessNotAssigned",
    ),
    shiftOff: t("mobile.work-orders.copy.workOrderCopy.why.shiftOff"),
    scheduleIncomplete: t(
      "mobile.work-orders.copy.workOrderCopy.why.scheduleIncomplete",
    ),
    needsSchedule: t("mobile.work-orders.copy.workOrderCopy.why.needsSchedule"),
    person: t("mobile.work-orders.copy.workOrderCopy.why.person"),
    crew: t("mobile.work-orders.copy.workOrderCopy.why.crew"),
    shift: t("mobile.work-orders.copy.workOrderCopy.why.shift"),
    leadTwice: t("mobile.work-orders.copy.workOrderCopy.why.leadTwice"),
    notAssigned: t("mobile.work-orders.copy.workOrderCopy.why.notAssigned"),
    stepRemoved: t("mobile.work-orders.copy.workOrderCopy.why.stepRemoved"),
    signedOff: t("mobile.work-orders.copy.workOrderCopy.why.signedOff"),
    closeOut: t("mobile.work-orders.copy.workOrderCopy.why.closeOut"),
    // `noChecklist` names the work type: `closeOutCopy.needsChecklist` (#400).
  } satisfies Record<Exclude<RefusalReasonText, "noChecklist">, string>,

  // Readiness (#159): beside the status, never a status, never "Blocked".
  readiness: t("mobile.work-orders.copy.workOrderCopy.readiness"),
  ready: t("mobile.work-orders.copy.workOrderCopy.ready"),
  notReady: t("mobile.work-orders.copy.workOrderCopy.notReady"),
  readinessNone: t("mobile.work-orders.copy.workOrderCopy.readinessNone"),
  met: t("mobile.work-orders.copy.workOrderCopy.met"),
  notMet: t("mobile.work-orders.copy.workOrderCopy.notMet"),
  metBy: (name: string, role: string, time: string) =>
    t("mobile.work-orders.copy.workOrderCopy.metBy", { name, role, time }),
  setBackBy: (name: string, role: string, time: string) =>
    t("mobile.work-orders.copy.workOrderCopy.setBackBy", { name, role, time }),
  addedBy: (name: string, role: string, time: string) =>
    t("mobile.work-orders.copy.workOrderCopy.addedBy", { name, role, time }),
  markMet: t("mobile.work-orders.copy.workOrderCopy.markMet"),
  setBack: t("mobile.work-orders.copy.workOrderCopy.setBack"),
  chooseChecks: t("mobile.work-orders.copy.workOrderCopy.chooseChecks"),
  chooseTitle: (code: string) =>
    t("mobile.work-orders.copy.workOrderCopy.chooseTitle", { code }),
  chooseIntro: t("mobile.work-orders.copy.workOrderCopy.chooseIntro"),
  saveChecks: t("mobile.work-orders.copy.workOrderCopy.saveChecks"),
  checksSaved: (code: string) =>
    t("mobile.work-orders.copy.workOrderCopy.checksSaved", { code }),
  setBackTitle: (check: string) =>
    t("mobile.work-orders.copy.workOrderCopy.setBackTitle", { check }),
  setBackIntro: (code: string) =>
    t("mobile.work-orders.copy.workOrderCopy.setBackIntro", { code }),
  note: t("mobile.work-orders.copy.workOrderCopy.note"),
  noteHelp: t("mobile.work-orders.copy.workOrderCopy.noteHelp"),
  noteLong: t("mobile.work-orders.copy.workOrderCopy.noteLong"),
  markedMet: (check: string) =>
    t("mobile.work-orders.copy.workOrderCopy.markedMet", { check }),
  setBackDone: (check: string) =>
    t("mobile.work-orders.copy.workOrderCopy.setBackDone", { check }),
  startTitle: (code: string) =>
    t("mobile.work-orders.copy.workOrderCopy.startTitle", { code }),
  startWarn: (checks: string) =>
    t("mobile.work-orders.copy.workOrderCopy.startWarn", { checks }),
  startAnyway: t("mobile.work-orders.copy.workOrderCopy.startAnyway"),
  dontStart: t("mobile.work-orders.copy.workOrderCopy.dontStart"),
  startHeldTitle: (code: string) =>
    t("mobile.work-orders.copy.workOrderCopy.startHeldTitle", { code }),
  startHeld: (others: string | null) =>
    t("mobile.work-orders.copy.workOrderCopy.startHeld.2", {
      value: others
        ? t("mobile.work-orders.copy.workOrderCopy.startHeld", { others })
        : "",
    }),
  ok: t("mobile.work-orders.copy.workOrderCopy.ok"),

  moveTitle: t("mobile.work-orders.copy.workOrderCopy.moveTitle"),
  moveHeader: (code: string, from: WorkOrderStatus) =>
    t("mobile.work-orders.copy.workOrderCopy.moveHeader", {
      code,
      workOrderStatusLabels: workOrderStatusLabels[from],
    }),
  moveMeta: (code: string, from: WorkOrderStatus, since: string) =>
    t("mobile.work-orders.copy.workOrderCopy.moveMeta", {
      code,
      workOrderStatusLabels: workOrderStatusLabels[from],
      since,
    }),
  forward: {
    planned: t("mobile.work-orders.copy.workOrderCopy.forward.planned"),
    scheduled: t("mobile.work-orders.copy.workOrderCopy.forward.scheduled"),
    in_progress: t("mobile.work-orders.copy.workOrderCopy.forward.in_progress"),
    complete: t("mobile.work-orders.copy.workOrderCopy.forward.complete"),
    closed: t("mobile.work-orders.copy.workOrderCopy.forward.closed"),
  } as Partial<Record<WorkOrderStatus, string>>,
  backTo: (status: WorkOrderStatus) =>
    t("mobile.work-orders.copy.workOrderCopy.backTo", {
      workOrderStatusLabels: workOrderStatusLabels[status],
    }),
  requiresReason: t("mobile.work-orders.copy.workOrderCopy.requiresReason"),
  cancelAction: t("mobile.work-orders.copy.workOrderCopy.cancelAction"),
  cancelEffect: t("mobile.work-orders.copy.workOrderCopy.cancelEffect"),
  sheetFooter: t("mobile.work-orders.copy.workOrderCopy.sheetFooter"),
  cancel: t("mobile.work-orders.copy.workOrderCopy.cancel"),
  moved: (code: string, status: WorkOrderStatus) =>
    t("mobile.work-orders.copy.workOrderCopy.moved", {
      code,
      workOrderStatusLabels: workOrderStatusLabels[status],
    }),

  backTitle: (code: string, status: WorkOrderStatus) =>
    t("mobile.work-orders.copy.workOrderCopy.backTitle", {
      code,
      workOrderStatusLabels: workOrderStatusLabels[status],
    }),
  backIntro: t("mobile.work-orders.copy.workOrderCopy.backIntro"),
  backOffDay: (dayShift: string) =>
    t("mobile.work-orders.copy.workOrderCopy.backOffDay", { dayShift }),
  reason: t("mobile.work-orders.copy.workOrderCopy.reason"),
  reasonPlaceholder: t(
    "mobile.work-orders.copy.workOrderCopy.reasonPlaceholder",
  ),
  moveBack: t("mobile.work-orders.copy.workOrderCopy.moveBack"),
  cancelTitle: (code: string) =>
    t("mobile.work-orders.copy.workOrderCopy.cancelTitle", { code }),
  cancelIntro: t("mobile.work-orders.copy.workOrderCopy.cancelIntro"),
  cancelReason: t("mobile.work-orders.copy.workOrderCopy.cancelReason"),
  cancelReasonBlank: (code: string) =>
    t("mobile.work-orders.copy.workOrderCopy.cancelReasonBlank", { code }),
  keepWorkOrder: t("mobile.work-orders.copy.workOrderCopy.keepWorkOrder"),
  cancelWorkOrder: t("mobile.work-orders.copy.workOrderCopy.cancelWorkOrder"),
  cancelled: (code: string) =>
    t("mobile.work-orders.copy.workOrderCopy.cancelled", { code }),
  closeTitle: (code: string) =>
    t("mobile.work-orders.copy.workOrderCopy.closeTitle", { code }),
  closeBody: t("mobile.work-orders.copy.workOrderCopy.closeBody"),
  closeWorkOrder: t("mobile.work-orders.copy.workOrderCopy.closeWorkOrder"),
  closed: (code: string) =>
    t("mobile.work-orders.copy.workOrderCopy.closed", { code }),
  reopenTitle: (code: string) =>
    t("mobile.work-orders.copy.workOrderCopy.reopenTitle", { code }),
  reopenIntro: t("mobile.work-orders.copy.workOrderCopy.reopenIntro"),
  keepClosed: t("mobile.work-orders.copy.workOrderCopy.keepClosed"),
  reopenWorkOrder: t("mobile.work-orders.copy.workOrderCopy.reopenWorkOrder"),
  reopened: (code: string) =>
    t("mobile.work-orders.copy.workOrderCopy.reopened", { code }),
  reasonBlank: t("mobile.work-orders.copy.workOrderCopy.reasonBlank"),
  reasonLong: t("mobile.work-orders.copy.workOrderCopy.reasonLong"),

  newTitle: t("mobile.work-orders.copy.workOrderCopy.newTitle"),
  editTitle: (code: string) =>
    t("mobile.work-orders.copy.workOrderCopy.editTitle", { code }),
  create: t("mobile.work-orders.copy.workOrderCopy.create"),
  save: t("mobile.work-orders.copy.workOrderCopy.save"),
  close: t("mobile.work-orders.copy.workOrderCopy.close"),
  workIsOn: t("mobile.work-orders.copy.workOrderCopy.workIsOn"),
  anAsset: t("mobile.work-orders.copy.workOrderCopy.anAsset"),
  aLocation: t("mobile.work-orders.copy.workOrderCopy.aLocation"),
  locationNote: t("mobile.work-orders.copy.workOrderCopy.locationNote"),
  chooseAsset: t("mobile.work-orders.copy.workOrderCopy.chooseAsset"),
  chooseLocation: t("mobile.work-orders.copy.workOrderCopy.chooseLocation"),
  pickAsset: t("mobile.work-orders.copy.workOrderCopy.pickAsset"),
  pickLocation: t("mobile.work-orders.copy.workOrderCopy.pickLocation"),
  workType: t("mobile.work-orders.copy.workOrderCopy.workType"),
  subType: t("mobile.work-orders.copy.workOrderCopy.subType"),
  noSubType: t("mobile.work-orders.copy.workOrderCopy.noSubType"),
  title: t("mobile.work-orders.copy.workOrderCopy.title"),
  hoursLabel: t("mobile.work-orders.copy.workOrderCopy.hoursLabel"),
  hoursHelp: t("mobile.work-orders.copy.workOrderCopy.hoursHelp"),
  problemOptional: t("mobile.work-orders.copy.workOrderCopy.problemOptional"),
  urgency: t("mobile.work-orders.copy.workOrderCopy.urgency"),
  pickUrgency: t("mobile.work-orders.copy.workOrderCopy.pickUrgency"),
  priority: (n: number) =>
    t("mobile.work-orders.copy.workOrderCopy.priority", { n }),
  priorityLevel: t("mobile.work-orders.copy.workOrderCopy.priorityLevel"),
  finishWithin: (target: string) =>
    t("mobile.work-orders.copy.workOrderCopy.finishWithin", { target }),
  finishBy: (when: string) =>
    t("mobile.work-orders.copy.workOrderCopy.finishBy", { when }),
  priorityChanged: (from: number, to: number) =>
    t("mobile.work-orders.copy.workOrderCopy.priorityChanged", { from, to }),
  usePriority: (n: number) =>
    t("mobile.work-orders.copy.workOrderCopy.usePriority", { n }),
  overrideNote: t("mobile.work-orders.copy.workOrderCopy.overrideNote"),
  humGave: (n: number) =>
    t("mobile.work-orders.copy.workOrderCopy.humGave", { n }),
  changePriorityAction: t(
    "mobile.work-orders.copy.workOrderCopy.changePriorityAction",
  ),
  changePriorityTitle: (code: string) =>
    t("mobile.work-orders.copy.workOrderCopy.changePriorityTitle", { code }),
  changePriority: t("mobile.work-orders.copy.workOrderCopy.changePriority"),
  keepPriority: (n: number) =>
    t("mobile.work-orders.copy.workOrderCopy.keepPriority", { n }),
  finishByLine: (when: string, target: string) =>
    t("mobile.work-orders.copy.workOrderCopy.finishByLine", { when, target }),
  alreadyPast: t("mobile.work-orders.copy.workOrderCopy.alreadyPast"),
  priorityToast: (code: string, n: number) =>
    t("mobile.work-orders.copy.workOrderCopy.priorityToast", { code, n }),
  formFooter: t("mobile.work-orders.copy.workOrderCopy.formFooterToPlan"),
  editFooter: t("mobile.work-orders.copy.workOrderCopy.editFooter"),
  createdToast: t("mobile.work-orders.copy.workOrderCopy.createdToast"),
  savedToast: (code: string) =>
    t("mobile.work-orders.copy.workOrderCopy.savedToast", { code }),
  problems: {
    title_blank: t(
      "mobile.work-orders.copy.workOrderCopy.problems.title_blank",
    ),
    title_too_long: t(
      "mobile.work-orders.copy.workOrderCopy.problems.title_too_long",
    ),
    description_too_long: t(
      "mobile.work-orders.copy.workOrderCopy.problems.description_too_long",
    ),
    estimated_hours_not_hours: t(
      "mobile.work-orders.copy.workOrderCopy.problems.estimated_hours_not_hours",
    ),
    reason_blank: t(
      "mobile.work-orders.copy.workOrderCopy.problems.reason_blank",
    ),
    reason_too_long: t(
      "mobile.work-orders.copy.workOrderCopy.problems.reason_too_long",
    ),
  } as Partial<Record<`${WorkOrderField}_${WorkOrderProblem}`, string>>,

  // Assignment and scheduling (#157, WO rules 7 and 8; DESIGN.md #144, #150).
  dayAndShift: t("mobile.work-orders.copy.workOrderCopy.dayAndShift"),
  notScheduled: t("mobile.work-orders.copy.workOrderCopy.notScheduled"),
  /** Screen-reader text for Day and shift with no day (DESIGN.md, #502). */
  daySpokenUnset: (value: string) =>
    t("mobile.work-orders.copy.workOrderCopy.daySpokenUnset", { value }),
  lead: t("mobile.work-orders.copy.workOrderCopy.lead"),
  noLead: t("mobile.work-orders.copy.workOrderCopy.noLead"),
  with: t("mobile.work-orders.copy.workOrderCopy.with"),
  nobodyElse: t("mobile.work-orders.copy.workOrderCopy.nobodyElse"),
  ownTime: t("mobile.work-orders.copy.workOrderCopy.ownTime"),
  plannerOnly: t("mobile.work-orders.copy.workOrderCopy.plannerOnly"),
  planAction: t("mobile.work-orders.copy.workOrderCopy.planAction"),
  planTitle: (code: string) =>
    t("mobile.work-orders.copy.workOrderCopy.planTitle", { code }),
  savePlan: t("mobile.work-orders.copy.workOrderCopy.savePlan"),
  keepPlan: t("mobile.work-orders.copy.workOrderCopy.keepPlan"),
  planFooter: t("mobile.work-orders.copy.workOrderCopy.planFooter"),
  planToast: (code: string) =>
    t("mobile.work-orders.copy.workOrderCopy.planToast", { code }),
  // WO rule 7: every route into Scheduled picks a day and shift first.
  scheduleTitle: (code: string) =>
    t("mobile.work-orders.copy.workOrderCopy.scheduleTitle", { code }),
  scheduleAct: t("mobile.work-orders.copy.workOrderCopy.scheduleAct"),
  scheduleIntro: t("mobile.work-orders.copy.workOrderCopy.scheduleIntro"),
  pickDayFirst: (code: string) =>
    t("mobile.work-orders.copy.workOrderCopy.pickDayFirst", { code }),
  pickLead: t("mobile.work-orders.copy.workOrderCopy.pickLead"),
  leadHelp: t("mobile.work-orders.copy.workOrderCopy.leadHelp"),
  otherTechnicians: t("mobile.work-orders.copy.workOrderCopy.otherTechnicians"),
  crew: t("mobile.work-orders.copy.workOrderCopy.crew"),
  noCrew: t("mobile.work-orders.copy.workOrderCopy.noCrew"),
  day: t("mobile.work-orders.copy.workOrderCopy.day"),
  noDay: t("mobile.work-orders.copy.workOrderCopy.noDay"),
  typedDay: t("mobile.work-orders.copy.workOrderCopy.typedDay"),
  shift: t("mobile.work-orders.copy.workOrderCopy.shift"),
  pickShift: t("mobile.work-orders.copy.workOrderCopy.pickShift"),
  offShift: t("mobile.work-orders.copy.workOrderCopy.offShift"),
  startTime: t("mobile.work-orders.copy.workOrderCopy.startTime"),
  startTimeHelp: t("mobile.work-orders.copy.workOrderCopy.startTimeHelp"),
  shiftOffDay: (shift: string, day: string, runs = "") =>
    runs === ""
      ? t("mobile.work-orders.copy.workOrderCopy.shiftOffDay", { shift, day })
      : t("mobile.work-orders.copy.workOrderCopy.shiftOffDay.2", {
          shift,
          day,
          runs,
        }),
  shiftArchived: t("mobile.work-orders.copy.workOrderCopy.shiftArchived"),
  crewArchived: t("mobile.work-orders.copy.workOrderCopy.crewArchived"),
  noLongerHere: t("mobile.work-orders.copy.workOrderCopy.noLongerHere"),
  guestBadge: t("mobile.work-orders.copy.workOrderCopy.guestBadge"),
  contractors: t("mobile.work-orders.copy.workOrderCopy.contractors"),
  inviteGuest: t("mobile.work-orders.copy.workOrderCopy.inviteGuest"),
  inviteGuestHelp: t("mobile.work-orders.copy.workOrderCopy.inviteGuestHelp"),
  guestName: t("mobile.work-orders.copy.workOrderCopy.guestName"),
  guestEmail: t("mobile.work-orders.copy.workOrderCopy.guestEmail"),
  sendGuestInvite: t("mobile.work-orders.copy.workOrderCopy.sendGuestInvite"),
  copyGuestInvite: t("mobile.work-orders.copy.workOrderCopy.copyGuestInvite"),
  guestEmailing: (email: string) =>
    t("mobile.work-orders.copy.workOrderCopy.guestEmailing", { email }),
  guestInviteShared: t(
    "mobile.work-orders.copy.workOrderCopy.guestInviteShared",
  ),
  guestInvited: (name: string) =>
    t("mobile.work-orders.copy.workOrderCopy.guestInvited", { name }),
  guestInvitedMailOn: (name: string) =>
    t("mobile.work-orders.copy.workOrderCopy.guestInvitedMailOn", { name }),
  guestAlready: (name: string) =>
    t("mobile.work-orders.copy.workOrderCopy.guestAlready", { name }),
  guestEmailTaken: t("mobile.work-orders.copy.workOrderCopy.guestEmailTaken"),
  guestNameBlank: t("mobile.work-orders.copy.workOrderCopy.guestNameBlank"),
  guestEmailBad: t("mobile.work-orders.copy.workOrderCopy.guestEmailBad"),
  guestDateBlank: t("mobile.work-orders.copy.workOrderCopy.guestDateBlank"),
  guestDateBad: t("mobile.work-orders.copy.workOrderCopy.guestDateBad"),
  guestDatePassed: t("mobile.work-orders.copy.workOrderCopy.guestDatePassed"),
  guestInviteOffline: t(
    "mobile.work-orders.copy.workOrderCopy.guestInviteOffline",
  ),
  guestInviteRefused: t(
    "mobile.work-orders.copy.workOrderCopy.guestInviteRefused",
  ),
  guestShareTitle: t("mobile.work-orders.copy.workOrderCopy.guestShareTitle"),
  withNoLongerHere: (name: string) =>
    t("mobile.work-orders.copy.workOrderCopy.withNoLongerHere", { name }),
  noShiftThatDay: (day: string) =>
    t("mobile.work-orders.copy.workOrderCopy.noShiftThatDay", { day }),
  noShiftsYet: t("mobile.work-orders.copy.workOrderCopy.noShiftsYet"),
  planProblems: {
    not_day: t("mobile.work-orders.copy.workOrderCopy.planProblems.not_day"),
    not_time: t("mobile.work-orders.copy.workOrderCopy.planProblems.not_time"),
    schedule_incomplete: t(
      "mobile.work-orders.copy.workOrderCopy.planProblems.schedule_incomplete",
    ),
    needs_schedule: t(
      "mobile.work-orders.copy.workOrderCopy.planProblems.needs_schedule",
    ),
    lead_twice: t(
      "mobile.work-orders.copy.workOrderCopy.planProblems.lead_twice",
    ),
    duplicate_person: t(
      "mobile.work-orders.copy.workOrderCopy.planProblems.duplicate_person",
    ),
  } satisfies Record<PlanProblem, string>,
  leadMeta: (name: string) =>
    t("mobile.work-orders.copy.workOrderCopy.leadMeta", { name }),

  openWork: t("mobile.work-orders.copy.workOrderCopy.openWork"),
  workHistory: t("mobile.work-orders.copy.workOrderCopy.workHistory"),
  includesChildren: (n: number) =>
    t("mobile.work-orders.copy.workOrderCopy.includesChildren.3", {
      n,
      value:
        n === 1
          ? t("mobile.work-orders.copy.workOrderCopy.includesChildren")
          : t("mobile.work-orders.copy.workOrderCopy.includesChildren.2"),
    }),
  noOpenWork: t("mobile.work-orders.copy.workOrderCopy.noOpenWork"),
  noWorkHistory: t("mobile.work-orders.copy.workOrderCopy.noWorkHistory"),
  noAssetWork: t("mobile.work-orders.copy.workOrderCopy.noAssetWork"),

  // Photos and recordings (#160, DESIGN.md #145).
  photosAndRecordings: t(
    "mobile.work-orders.copy.workOrderCopy.photosAndRecordings",
  ),
  photo: t("mobile.work-orders.copy.workOrderCopy.photo"),
  voiceNote: t("mobile.work-orders.copy.workOrderCopy.voiceNote"),
  stopRecording: t("mobile.work-orders.copy.workOrderCopy.stopRecording"),
  recordingNow: t("mobile.work-orders.copy.workOrderCopy.recordingNow"),
  stoppedAfter: (seconds: number) =>
    t("mobile.work-orders.copy.workOrderCopy.stoppedAfter.3", {
      seconds,
      value:
        Number(seconds) === 1
          ? t("mobile.work-orders.copy.workOrderCopy.stoppedAfter")
          : t("mobile.work-orders.copy.workOrderCopy.stoppedAfter.2"),
    }),
  voiceNoteRow: (length: string) =>
    t("mobile.work-orders.copy.workOrderCopy.voiceNoteRow", { length }),
  restrictedRecording: (length: string) =>
    t("mobile.work-orders.copy.workOrderCopy.restrictedRecording", { length }),
  recordingPermission: t(
    "mobile.work-orders.copy.workOrderCopy.recordingPermission",
  ),
  playVoiceNote: (length: string) =>
    t("mobile.work-orders.copy.workOrderCopy.playVoiceNote", { length }),
  pauseVoiceNote: t("mobile.work-orders.copy.workOrderCopy.pauseVoiceNote"),
  playbackPosition: (position: string, length: string) =>
    t("mobile.work-orders.copy.workOrderCopy.playbackPosition", {
      position,
      length,
    }),
  uploadingVerified: (verified: number, total: number) =>
    t("mobile.work-orders.copy.workOrderCopy.uploadingVerified.3", {
      verified,
      total,
      value:
        total === 1
          ? t("mobile.work-orders.copy.workOrderCopy.uploadingVerified")
          : t("mobile.work-orders.copy.workOrderCopy.uploadingVerified.2"),
    }),
  closeWaits: t("mobile.work-orders.copy.workOrderCopy.closeWaits"),
  tooLarge: (what: string, size: string, site: string, max: string) =>
    t("mobile.work-orders.copy.workOrderCopy.tooLarge", {
      what,
      size,
      site,
      max,
    }),
  notSaved: (what: string) =>
    t("mobile.work-orders.copy.workOrderCopy.notSaved", { what }),
  aPhoto: t("mobile.work-orders.copy.workOrderCopy.aPhoto"),
  aVoiceNote: t("mobile.work-orders.copy.workOrderCopy.aVoiceNote"),
  takePhoto: t("mobile.work-orders.copy.workOrderCopy.takePhoto"),
  cameraDenied: t("mobile.work-orders.copy.workOrderCopy.cameraDenied"),
  microphoneDenied: t("mobile.work-orders.copy.workOrderCopy.microphoneDenied"),
  allowCamera: t("mobile.work-orders.copy.workOrderCopy.allowCamera"),
  openSettings: t("mobile.work-orders.copy.workOrderCopy.openSettings"),
  fileNotWhole: t("mobile.work-orders.copy.workOrderCopy.fileNotWhole"),
  fileMissing: t("mobile.work-orders.copy.workOrderCopy.fileMissing"),
  fileChanged: t("mobile.work-orders.copy.workOrderCopy.fileChanged"),
  fileLimit: (site: string, max: string) =>
    t("mobile.work-orders.copy.workOrderCopy.fileLimit", { site, max }),
  fileRole: t("mobile.work-orders.copy.workOrderCopy.fileRole"),
  fileLocked: t("mobile.work-orders.copy.workOrderCopy.fileLocked"),
  fileRefused: t("mobile.work-orders.copy.workOrderCopy.fileRefused"),
  missing: t("mobile.work-orders.copy.workOrderCopy.missing"),
  markedBy: (name: string, role: string, time: string) =>
    t("mobile.work-orders.copy.workOrderCopy.markedBy", { name, role, time }),
} as const;

export const recordPageCopy = {
  nextStep: t("mobile.work-orders.record-page.nextStep"),
  startBlocked: t("mobile.work-orders.record-page.startBlocked"),
  notReadyOne: (check: string) =>
    t("mobile.work-orders.record-page.notReadyOne", { check }),
  notReadyMany: (n: number) =>
    t("mobile.work-orders.record-page.notReadyMany", { n }),
  readyToStart: t("mobile.work-orders.record-page.readyToStart"),
  step: (number: number, total: number, text: string) =>
    t("mobile.work-orders.record-page.step", { number, total, text }),
  completeWhenDone: t("mobile.work-orders.record-page.completeWhenDone"),
  checkCloseOut: t("mobile.work-orders.record-page.checkCloseOut"),
  startTimer: t("mobile.work-orders.record-page.startTimer"),
} as const;

/** Close-out by hand on the phone (#162; DESIGN.md, boards P1 to P13). */
export const closeOutCopy = {
  title: t("mobile.work-orders.copy.closeOutCopy.title"),
  cancel: t("mobile.work-orders.copy.closeOutCopy.cancel"),
  back: t("mobile.work-orders.copy.closeOutCopy.back"),
  done: t("mobile.work-orders.copy.closeOutCopy.done"),
  metaLine: (type: string, asset: string | null, priority: number | null) =>
    [
      type,
      asset,
      priority === null
        ? null
        : t("mobile.work-orders.copy.closeOutCopy.metaLine", { priority }),
    ]
      .filter((part): part is string => part !== null)
      .join(" · "),
  aiOff: (site: string) =>
    t("mobile.work-orders.copy.closeOutCopy.aiOff", { site }),
  voice: {
    holdToTalk: t("mobile.work-orders.copy.closeOutCopy.voice.holdToTalk"),
    tapToTalk: t("mobile.work-orders.copy.closeOutCopy.voice.tapToTalk"),
    hint: t("mobile.work-orders.copy.closeOutCopy.voice.hint"),
    release: t("mobile.work-orders.copy.closeOutCopy.voice.release"),
    tapToStop: t("mobile.work-orders.copy.closeOutCopy.voice.tapToStop"),
    recording: t("mobile.work-orders.copy.closeOutCopy.voice.recording"),
    saving: t("mobile.work-orders.copy.closeOutCopy.voice.saving"),
    toggle: t("mobile.work-orders.copy.closeOutCopy.voice.toggle"),
    on: t("mobile.work-orders.copy.closeOutCopy.voice.on"),
    off: t("mobile.work-orders.copy.closeOutCopy.voice.off"),
    preferenceFailed: t(
      "mobile.work-orders.copy.closeOutCopy.voice.preferenceFailed",
    ),
    livePreview: t("mobile.work-orders.copy.closeOutCopy.voice.livePreview"),
    liveNeedsConnection: t(
      "mobile.work-orders.copy.closeOutCopy.voice.liveNeedsConnection",
    ),
    liveOff: t("mobile.work-orders.copy.closeOutCopy.voice.liveOff"),
    openSettings: t("mobile.work-orders.copy.closeOutCopy.voice.openSettings"),
  },
  ai: {
    proposal: t("mobile.work-orders.copy.closeOutCopy.ai.proposal"),
    confirm: t("mobile.work-orders.copy.closeOutCopy.ai.confirm"),
    confirmAllFor: (first: string) =>
      t("mobile.work-orders.copy.closeOutCopy.ai.confirmAllFor", { first }),
    confirmTyped: t("mobile.work-orders.copy.closeOutCopy.ai.confirmTyped"),
    dismiss: t("mobile.work-orders.copy.closeOutCopy.ai.dismiss"),
    dismissHelp: t("mobile.work-orders.copy.closeOutCopy.ai.dismissHelp"),
    showOriginal: t("mobile.work-orders.copy.closeOutCopy.ai.showOriginal"),
    hideOriginal: t("mobile.work-orders.copy.closeOutCopy.ai.hideOriginal"),
    spoken: (spoken: string, fields: string) =>
      t("mobile.work-orders.copy.closeOutCopy.ai.spoken", { spoken, fields }),
    followUp: (title: string) =>
      t("mobile.work-orders.copy.closeOutCopy.ai.followUp", { title }),
    leftOut: t("mobile.work-orders.copy.closeOutCopy.ai.leftOut"),
    edited: t("mobile.work-orders.copy.closeOutCopy.ai.edited"),
    drafting: (length: string | null) =>
      length
        ? t("mobile.work-orders.copy.closeOutCopy.ai.drafting", { length })
        : t("mobile.work-orders.copy.closeOutCopy.ai.drafting.2"),
    failed: t("mobile.work-orders.copy.closeOutCopy.ai.failed"),
    retry: t("mobile.work-orders.copy.closeOutCopy.ai.retry"),
    retryFailed: t("mobile.work-orders.copy.closeOutCopy.ai.retryFailed"),
    titleBlank: t("mobile.work-orders.copy.closeOutCopy.ai.titleBlank"),
    titleLong: t("mobile.work-orders.copy.closeOutCopy.ai.titleLong"),
    leaveOut: t("mobile.work-orders.copy.closeOutCopy.ai.leaveOut"),
    leaveOutFollowUp: t(
      "mobile.work-orders.copy.closeOutCopy.ai.leaveOutFollowUp",
    ),
    restoreFollowUp: t(
      "mobile.work-orders.copy.closeOutCopy.ai.restoreFollowUp",
    ),
    standInFollowUp: t(
      "mobile.work-orders.copy.closeOutCopy.ai.standInFollowUp",
    ),
    needsConnection: t(
      "mobile.work-orders.copy.closeOutCopy.ai.needsConnection",
    ),
    offline: (photos: number, notes: number) => {
      if (!photos && !notes)
        return t("mobile.work-orders.copy.closeOutCopy.ai.offline");
      const photo =
        photos === 1
          ? t("mobile.work-orders.copy.closeOutCopy.ai.offline.photo")
          : t("mobile.work-orders.copy.closeOutCopy.ai.offline.photo.2");
      const note =
        notes === 1
          ? t("mobile.work-orders.copy.closeOutCopy.ai.offline.note")
          : t("mobile.work-orders.copy.closeOutCopy.ai.offline.note.2");
      if (notes && photos)
        return t("mobile.work-orders.copy.closeOutCopy.ai.offline.2", {
          note,
          photo,
        });
      return notes
        ? t("mobile.work-orders.copy.closeOutCopy.ai.offline.5", {
            note,
            value:
              notes === 1
                ? t("mobile.work-orders.copy.closeOutCopy.ai.offline.3")
                : t("mobile.work-orders.copy.closeOutCopy.ai.offline.4"),
          })
        : t("mobile.work-orders.copy.closeOutCopy.ai.offline.6", {
            photo,
            value:
              photos === 1
                ? t("mobile.work-orders.copy.closeOutCopy.ai.offline.3")
                : t("mobile.work-orders.copy.closeOutCopy.ai.offline.4"),
          });
    },
    saved: t("mobile.work-orders.copy.closeOutCopy.ai.saved"),
    afterSyncTitle: t("mobile.work-orders.copy.closeOutCopy.ai.afterSyncTitle"),
    afterSync: (length: string | null, at: string, who: string | null) =>
      t("mobile.work-orders.copy.closeOutCopy.ai.afterSync.4", {
        value:
          length === null
            ? t("mobile.work-orders.copy.closeOutCopy.ai.afterSync")
            : t("mobile.work-orders.copy.closeOutCopy.ai.afterSync.2", {
                length,
              }),
        at,
        value2: who
          ? t("mobile.work-orders.copy.closeOutCopy.ai.afterSync.3", { who })
          : "",
      }),
    review: t("mobile.work-orders.copy.closeOutCopy.ai.review"),
    waiting: t("mobile.work-orders.copy.closeOutCopy.ai.waiting"),
    refused: t("mobile.work-orders.copy.closeOutCopy.ai.refused"),
    inbox: t("mobile.work-orders.copy.closeOutCopy.ai.inbox"),
    discard: t("mobile.work-orders.copy.closeOutCopy.ai.discard"),
    refusalMissing: t("mobile.work-orders.copy.closeOutCopy.ai.refusalMissing"),
    refusalDecided: t("mobile.work-orders.copy.closeOutCopy.ai.refusalDecided"),
    refusalNotReady: t(
      "mobile.work-orders.copy.closeOutCopy.ai.refusalNotReady",
    ),
    refusalChanged: t("mobile.work-orders.copy.closeOutCopy.ai.refusalChanged"),
    refusalOff: t("mobile.work-orders.copy.closeOutCopy.ai.refusalOff"),
  },
  noConnection: t("mobile.work-orders.copy.closeOutCopy.noConnection"),
  noLists: (site: string) =>
    t("mobile.work-orders.copy.closeOutCopy.noLists", { site }),
  gettingLists: (site: string) =>
    t("mobile.work-orders.copy.closeOutCopy.gettingLists", { site }),
  whatHappened: t("mobile.work-orders.copy.closeOutCopy.whatHappened"),
  requiredCount: (filled: number, of: number) =>
    t("mobile.work-orders.copy.closeOutCopy.requiredCount", { filled, of }),
  required: t("mobile.work-orders.copy.closeOutCopy.required"),
  optional: t("mobile.work-orders.copy.closeOutCopy.optional"),
  noteOptional: t("mobile.work-orders.copy.closeOutCopy.noteOptional"),
  reasonOptional: t("mobile.work-orders.copy.closeOutCopy.reasonOptional"),
  other: t("mobile.work-orders.copy.closeOutCopy.other"),
  keptAsOther: t("mobile.work-orders.copy.closeOutCopy.keptAsOther"),
  chooseFromList: t("mobile.work-orders.copy.closeOutCopy.chooseFromList"),
  typePlaceholder: {
    problem: t("mobile.work-orders.copy.closeOutCopy.typePlaceholder.problem"),
    cause: t("mobile.work-orders.copy.closeOutCopy.typePlaceholder.cause"),
    remedy: t("mobile.work-orders.copy.closeOutCopy.typePlaceholder.remedy"),
  },
  fieldName: {
    problem: t("mobile.work-orders.copy.closeOutCopy.fieldName.problem"),
    cause: t("mobile.work-orders.copy.closeOutCopy.fieldName.cause"),
    remedy: t("mobile.work-orders.copy.closeOutCopy.fieldName.remedy"),
    time: t("mobile.work-orders.copy.closeOutCopy.fieldName.time"),
    parts: t("mobile.work-orders.copy.closeOutCopy.fieldName.parts"),
    checklist: t("mobile.work-orders.copy.closeOutCopy.fieldName.checklist"),
  },
  /** The failed component (#1725). */
  chooseComponent: t("mobile.failedComponent.choose"),
  componentIntro: (asset: string | null, site: string) =>
    asset
      ? t("mobile.failedComponent.intro", { asset, site })
      : t("mobile.failedComponent.introList", { site }),
  listIntro: (site: string, types: string) =>
    t("mobile.work-orders.copy.closeOutCopy.listIntro", { site, types }),
  otherPlaceholder: t("mobile.work-orders.copy.closeOutCopy.otherPlaceholder"),
  partsUsed: t("mobile.work-orders.copy.closeOutCopy.partsUsed"),
  partCount: (n: number) =>
    n === 1
      ? t("mobile.work-orders.copy.closeOutCopy.partCount")
      : t("mobile.work-orders.copy.closeOutCopy.partCount.2", { n }),
  addPart: t("mobile.work-orders.copy.closeOutCopy.addPart"),
  partNamePlaceholder: t(
    "mobile.work-orders.copy.closeOutCopy.partNamePlaceholder",
  ),
  addThisPart: t("mobile.work-orders.copy.closeOutCopy.addThisPart"),
  noPartsUsed: t("mobile.work-orders.copy.closeOutCopy.noPartsUsed"),
  typedBefore: (siteCode: string) =>
    t("mobile.work-orders.copy.closeOutCopy.typedBefore", { siteCode }),
  suggestion: (name: string) =>
    t("mobile.work-orders.copy.closeOutCopy.suggestion", { name }),
  fewer: (name: string) =>
    t("mobile.work-orders.copy.closeOutCopy.fewer", { name }),
  removePart: (name: string) =>
    t("mobile.work-orders.copy.closeOutCopy.removePart", { name }),
  more: (name: string) =>
    t("mobile.work-orders.copy.closeOutCopy.more", { name }),
  quantityOf: (name: string, n: number) =>
    t("mobile.work-orders.copy.closeOutCopy.quantityOf", { name, n }),
  time: t("mobile.work-orders.copy.closeOutCopy.time"),
  fromTimer: t("mobile.work-orders.copy.closeOutCopy.fromTimer"),
  myTime: t("mobile.work-orders.copy.closeOutCopy.myTime"),
  noneLogged: t("mobile.work-orders.copy.closeOutCopy.noneLogged"),
  downtimeOn: (asset: string) =>
    t("mobile.work-orders.copy.closeOutCopy.downtimeOn", { asset }),
  noneRecorded: t("mobile.work-orders.copy.closeOutCopy.noneRecorded"),
  stillStopped: t("mobile.work-orders.copy.closeOutCopy.stillStopped"),
  checklist: t("mobile.work-orders.copy.closeOutCopy.checklist"),
  noChecklist: t("mobile.work-orders.copy.closeOutCopy.noChecklist"),
  /**
   * The work type requires Checklist and the work order has none (#400).
   * Phones can't add steps, so this always asks a planner; also Hum's refusal.
   */
  needsChecklist: (type: string) =>
    t("mobile.work-orders.copy.closeOutCopy.needsChecklist", { type }),
  note: t("mobile.work-orders.copy.closeOutCopy.note"),
  notePlaceholder: t("mobile.work-orders.copy.closeOutCopy.notePlaceholder"),
  routineNote: (type: string) =>
    t("mobile.work-orders.copy.closeOutCopy.routineNote", { type }),
  routineTimeOnly: t("mobile.work-orders.copy.closeOutCopy.routineTimeOnly"),
  closesItself: (site: string) =>
    t("mobile.work-orders.copy.closeOutCopy.closesItself", { site }),
  slide: t("mobile.work-orders.copy.closeOutCopy.slide"),
  completeButton: t("mobile.work-orders.copy.closeOutCopy.completeButton"),
  completeA11y: (code: string) =>
    t("mobile.work-orders.copy.closeOutCopy.completeA11y", { code }),
  slideHint: t("mobile.work-orders.copy.closeOutCopy.slideHint"),
  confirmTitle: (code: string) =>
    t("mobile.work-orders.copy.closeOutCopy.confirmTitle", { code }),
  confirmBody: t("mobile.work-orders.copy.closeOutCopy.completeDialogBody"),
  confirmAct: t("mobile.work-orders.copy.closeOutCopy.confirmAct"),
  completed: (code: string) =>
    t("mobile.work-orders.copy.closeOutCopy.completed", { code }),
  completeFailed: t("mobile.work-orders.copy.closeOutCopy.completeFailed"),
  gapsTitle: (n: number) =>
    t("mobile.work-orders.copy.closeOutCopy.gapsTitle.3", {
      n,
      value:
        n === 1
          ? t("mobile.work-orders.copy.closeOutCopy.gapsTitle")
          : t("mobile.work-orders.copy.closeOutCopy.gapsTitle.2"),
    }),
  gapsBody: (type: string, list: string) =>
    t("mobile.work-orders.copy.closeOutCopy.gapsBody", { type, list }),
  goTo: (field: string) =>
    t("mobile.work-orders.copy.closeOutCopy.goTo", { field }),
  gapWord: {
    problem: t("mobile.work-orders.copy.closeOutCopy.gapWord.problem"),
    cause: t("mobile.work-orders.copy.closeOutCopy.gapWord.cause"),
    remedy: t("mobile.work-orders.copy.closeOutCopy.gapWord.remedy"),
    time: t("mobile.work-orders.copy.closeOutCopy.gapWord.time"),
    parts: t("mobile.work-orders.copy.closeOutCopy.gapWord.parts"),
    checklist: t("mobile.work-orders.copy.closeOutCopy.gapWord.checklist"),
  },
  fieldError: {
    problem: t("mobile.work-orders.copy.closeOutCopy.fieldError.problem"),
    cause: t("mobile.work-orders.copy.closeOutCopy.fieldError.cause"),
    remedy: t("mobile.work-orders.copy.closeOutCopy.fieldError.remedy"),
    time: t("mobile.work-orders.copy.closeOutCopy.fieldError.time"),
    parts: t("mobile.work-orders.copy.closeOutCopy.fieldError.parts"),
    checklist: t("mobile.work-orders.copy.closeOutCopy.fieldError.checklist"),
  },
  otherBlank: t("mobile.work-orders.copy.closeOutCopy.otherBlank"),
  tooLong: (max: number) =>
    t("mobile.work-orders.copy.closeOutCopy.tooLong", {
      toLocaleString: max.toLocaleString("en-US"),
    }),
  entryUnknown: t("mobile.work-orders.copy.closeOutCopy.entryUnknown"),
  partNameBlank: t("mobile.work-orders.copy.closeOutCopy.partNameBlank"),
  quantity: t("mobile.work-orders.copy.closeOutCopy.quantity"),
  tooManyParts: (max: number) =>
    t("mobile.work-orders.copy.closeOutCopy.tooManyParts", { max }),
  savedOnDevice: (time: string) =>
    t("mobile.work-orders.copy.closeOutCopy.savedOnDevice", { time }),
  madeOffline: (closesItself: boolean) =>
    t("mobile.work-orders.copy.closeOutCopy.madeOffline.3", {
      value: closesItself
        ? t("mobile.work-orders.copy.closeOutCopy.madeOffline")
        : t("mobile.work-orders.copy.closeOutCopy.madeOffline.2"),
    }),
  parts: t("mobile.work-orders.copy.closeOutCopy.parts"),
  partLine: (name: string, quantity: number) => `${name} × ${quantity}`,
  savedNotConfirmed: t(
    "mobile.work-orders.copy.closeOutCopy.savedNotConfirmed",
  ),
  continueCloseOut: t("mobile.work-orders.copy.closeOutCopy.continueCloseOut"),
  waitingFor: (name: string) =>
    t("mobile.work-orders.copy.closeOutCopy.waitingFor", { name }),
  cantCloseYet: t("mobile.work-orders.copy.closeOutCopy.cantCloseYet"),
  lockNote: (first: string) =>
    t("mobile.work-orders.copy.closeOutCopy.lockNote", { first }),
  lockNoteNoConfirm: t(
    "mobile.work-orders.copy.closeOutCopy.lockNoteNoConfirm",
  ),
  confirmFor: (first: string) =>
    t("mobile.work-orders.copy.closeOutCopy.confirmFor", { first }),
  confirmForLine: (first: string) =>
    t("mobile.work-orders.copy.closeOutCopy.confirmForLine", { first }),
  confirmForTitle: (name: string) =>
    t("mobile.work-orders.copy.closeOutCopy.confirmForTitle", { name }),
  confirmForIntro: (first: string) =>
    t("mobile.work-orders.copy.closeOutCopy.confirmForIntro", { first }),
  whyCant: (first: string) =>
    t("mobile.work-orders.copy.closeOutCopy.whyCant", { first }),
  chooseWhy: (first: string) =>
    t("mobile.work-orders.copy.closeOutCopy.chooseWhy", { first }),
  reason: t("mobile.work-orders.copy.closeOutCopy.reason"),
  reasonHelp: (first: string) =>
    t("mobile.work-orders.copy.closeOutCopy.reasonHelp", { first }),
  recordedAs: (me: string, name: string, why: string | null) =>
    t("mobile.work-orders.copy.closeOutCopy.recordedAs", {
      me,
      name,
      value: why ? ` · ${why}` : "",
    }),
  confirmForAct: (first: string) =>
    t("mobile.work-orders.copy.closeOutCopy.confirmForAct", { first }),
  confirmedFor: (name: string) =>
    t("mobile.work-orders.copy.closeOutCopy.confirmedFor", { name }),
  confirmChanged: t("mobile.work-orders.copy.closeOutCopy.confirmChanged"),
  cantDecide: t("mobile.work-orders.copy.closeOutCopy.cantDecide"),
  cantConfirmFor: (first: string) =>
    t("mobile.work-orders.copy.closeOutCopy.cantConfirmFor", { first }),
  nothingFilledIn: t("mobile.work-orders.copy.closeOutCopy.nothingFilledIn"),
  lateTitle: t("mobile.work-orders.copy.closeOutCopy.lateTitle"),
  lateBody: t("mobile.work-orders.copy.closeOutCopy.lateBody"),
} as const;

/** Running a work order's checklist on the phone (#171; DESIGN.md "Checklists (#148)"). */
export const checklistCopy = {
  title: t("mobile.work-orders.copy.checklistCopy.title"),
  required: t("mobile.work-orders.copy.checklistCopy.required"),
  pass: t("mobile.work-orders.copy.checklistCopy.pass"),
  fail: t("mobile.work-orders.copy.checklistCopy.fail"),
  outsideLimits: t("mobile.work-orders.copy.checklistCopy.outsideLimits"),
  stepA11y: (n: number, title: string, required: boolean) =>
    t("mobile.work-orders.copy.checklistCopy.stepA11y.2", {
      n,
      title,
      value: required
        ? t("mobile.work-orders.copy.checklistCopy.stepA11y")
        : "",
    }),
  passA11y: (title: string) =>
    t("mobile.work-orders.copy.checklistCopy.passA11y", { title }),
  failA11y: (title: string) =>
    t("mobile.work-orders.copy.checklistCopy.failA11y", { title }),
  readingLabel: (title: string, unit: string | null) =>
    unit
      ? t("mobile.work-orders.copy.checklistCopy.readingLabel", { title, unit })
      : t("mobile.work-orders.copy.checklistCopy.readingLabel.2", { title }),
  readingPlaceholder: t(
    "mobile.work-orders.copy.checklistCopy.readingPlaceholder",
  ),
  readingInvalid: t("mobile.work-orders.copy.checklistCopy.readingInvalid"),
  readingTooBig: t("mobile.work-orders.copy.checklistCopy.readingTooBig"),
  noteLabel: (title: string) =>
    t("mobile.work-orders.copy.checklistCopy.noteLabel", { title }),
  notePlaceholder: t("mobile.work-orders.copy.checklistCopy.notePlaceholder"),
  noteRequired: t("mobile.work-orders.copy.checklistCopy.noteRequired"),
  noteTooLong: (max: number) =>
    t("mobile.work-orders.copy.checklistCopy.noteTooLong", {
      toLocaleString: max.toLocaleString("en-US"),
    }),
  recorded: (title: string, what: string) =>
    t("mobile.work-orders.copy.checklistCopy.recorded", { title, what }),
  none: t("mobile.work-orders.copy.checklistCopy.none"),
  unavailableTitle: t("mobile.work-orders.copy.checklistCopy.unavailableTitle"),
  unavailableBody: t("mobile.work-orders.copy.checklistCopy.unavailableBody"),
  loading: t("mobile.work-orders.copy.checklistCopy.loading"),
  errorTitle: t("mobile.work-orders.copy.checklistCopy.errorTitle"),
  errorBody: t("mobile.work-orders.copy.checklistCopy.errorBody"),
  tryAgain: t("mobile.work-orders.copy.checklistCopy.tryAgain"),
  signOff: t("mobile.work-orders.copy.checklistCopy.signOff"),
  signoffRefused: t("mobile.work-orders.copy.checklistCopy.signoffRefused"),
  signoffByFinisher: t(
    "mobile.work-orders.copy.checklistCopy.signoffByFinisher",
  ),
  signoffLate: t("mobile.work-orders.copy.checklistCopy.signoffLate"),
  saveReading: t("mobile.work-orders.copy.checklistCopy.saveReading"),
  saveNote: t("mobile.work-orders.copy.checklistCopy.saveNote"),
  stepChanged: t("mobile.work-orders.copy.checklistCopy.stepChanged"),
  signOffChanged: t("mobile.work-orders.copy.checklistCopy.signOffChanged"),
  followUpSaved: t("mobile.work-orders.copy.checklistCopy.followUpSaved"),
  reviewAccepted: t("mobile.work-orders.copy.checklistCopy.reviewAccepted"),
  reviewNoted: t("mobile.work-orders.copy.checklistCopy.reviewNoted"),
  reviewRejected: t("mobile.work-orders.copy.checklistCopy.reviewRejected"),
  lateRecord: t("mobile.work-orders.copy.checklistCopy.lateRecord"),
  afterAccessEnded: t("mobile.work-orders.copy.checklistCopy.afterAccessEnded"),
  signOffNote: (name: string) =>
    t("mobile.work-orders.copy.checklistCopy.signOffNote", { name }),
  signedOffAt: (line: string, time: string) => `${line} · ${time}`,
  signedOffToast: t("mobile.work-orders.copy.checklistCopy.signedOffToast"),
  recordedAfterSignOff: t(
    "mobile.work-orders.copy.checklistCopy.recordedAfterSignOff",
  ),
  inReview: t("mobile.work-orders.copy.checklistCopy.inReview"),
  raiseFollowUp: t("mobile.work-orders.copy.checklistCopy.raiseFollowUp"),
  openInInbox: t("mobile.work-orders.copy.checklistCopy.openInInbox"),
  refused: {
    result: (why: string) =>
      t("mobile.work-orders.copy.checklistCopy.refused", { why }),
    no_action: (why: string) =>
      t("mobile.work-orders.copy.checklistCopy.refusedReason", { why }),
    link: (why: string) =>
      t("mobile.work-orders.copy.checklistCopy.refusedLink", { why }),
    work: (why: string) =>
      t("mobile.work-orders.copy.checklistCopy.refusedWork", { why }),
  },
  goToStep: (n: number) =>
    t("mobile.work-orders.copy.checklistCopy.goToStep", { n }),
  stepsLeft: (n: number) =>
    n === 1
      ? t("mobile.work-orders.copy.checklistCopy.stepsLeft")
      : t("mobile.work-orders.copy.checklistCopy.stepsLeft.2", { n }),
  holdsComplete: t(
    "mobile.work-orders.copy.checklistCopy.holdsComplete.summary",
  ),
  missingAnnounce: (n: number, step: number) =>
    t("mobile.work-orders.copy.checklistCopy.missingAnnounce.3", {
      value:
        n === 1
          ? t("mobile.work-orders.copy.checklistCopy.missingAnnounce")
          : t("mobile.work-orders.copy.checklistCopy.missingAnnounce.2", { n }),
      step,
    }),
} as const;

/**
 * Why Hum refused an answer to a finding (#1701), true whatever answers the
 * step since, or null for a refusal any change can meet. It names no job, no
 * person and no decision.
 */
export function findingRefusal(refusal: {
  reason: string;
  detail?: string | null | undefined;
}): string | null {
  switch (refusal.detail) {
    case "checklist_finding_linked":
      return workOrderCopy.why.stepLinkedFirst;
    case "checklist_finding_decided":
      return workOrderCopy.why.stepDecidedFirst;
    case "checklist_finding_needs_recheck":
      return t("mobile.inbox.copy.notAppliedReason.findingNeedsRecheck");
    case "checklist_finding_work_missing":
      return t("mobile.inbox.copy.notAppliedReason.findingWorkUnlinkable");
    case "checklist_finding_invalid":
      return t("mobile.inbox.copy.notAppliedReason.findingInvalid");
  }
  return refusal.detail === "work_order_not_assigned" ||
    refusal.reason === "not_allowed"
    ? t("mobile.inbox.copy.notAppliedReason.findingNotYours")
    : null;
}
