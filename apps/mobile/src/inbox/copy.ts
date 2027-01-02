import { t } from "@hum/i18n/mobile";
import { t as partText } from "@hum/i18n/session";
import {
  type ConflictDetail,
  conflictFieldLabel,
  dayWithYear,
  isDay,
  type LateReason,
  nextStatus,
  type Planned,
  parseWorkOrderMove,
  partKitRefusal,
  partMovementRefusal,
  plannedLabel,
  siteDayTime,
  stopStart,
  workOrderStatuses,
  workOrderStatusLabels,
} from "@hum/session";
import type { RefusedChange } from "@hum/sync/device";
import { assetRefusal, lifecycleCopy } from "../assets/copy.ts";
import { locations, refusalText } from "../locations/copy.ts";
import { draftRefusal } from "../work-orders/close-out-draft-model.ts";
import {
  closeOutEntered,
  componentEntered,
} from "../work-orders/close-out-model.ts";
import {
  approvalRefusal,
  checklistCopy,
  closeOutCopy,
  findingRefusal,
  workOrderCopy,
} from "../work-orders/copy.ts";
import {
  stopAction,
  stopEntryAction,
  stopPanels,
  stopTitle,
} from "./stop-review.ts";

/** Every word the phone's Conflict Inbox shows (DESIGN.md "Conflict Inbox (#57)"). */
export const inboxCopy = {
  yourDecision: t("mobile.inbox.copy.inboxCopy.yourDecision"),
  section: t("mobile.inbox.copy.inboxCopy.section"),
  notAppliedYours: t("mobile.inbox.copy.inboxCopy.notAppliedYours"),
  needsReview: t("mobile.inbox.copy.inboxCopy.needsReview"),
  noCode: t("mobile.inbox.copy.inboxCopy.noCode"),
  settledFirstPill: t("mobile.inbox.copy.inboxCopy.settledFirstPill"),
  openRecord: (noun: string) =>
    t("mobile.inbox.copy.inboxCopy.openRecord", { noun }),
  /**
   * Each Waiting for you list's all-done line (#822; Requests from #147 ›
   * States › Empty): the title alone, as the quiet line.
   */
  listEmpty: {
    requests: t("mobile.inbox.copy.inboxCopy.requestsEmptyTitle"),
    conflicts: t("mobile.inbox.copy.inboxCopy.emptyTitle"),
  },
  device: t("mobile.inbox.copy.inboxCopy.device"),
  server: t("mobile.inbox.copy.inboxCopy.server"),
  alreadyInHum: t("mobile.inbox.copy.inboxCopy.alreadyInHum"),
  keepDevice: t("mobile.inbox.copy.inboxCopy.keepDevice"),
  keepServer: t("mobile.inbox.copy.inboxCopy.keepServer"),
  neither: t("mobile.inbox.copy.inboxCopy.neither"),
  enterCorrected: t("mobile.inbox.copy.inboxCopy.enterCorrected"),
  correctedHelp: t("mobile.inbox.copy.inboxCopy.correctedHelp"),
  correctedProblem: t("mobile.inbox.copy.inboxCopy.correctedProblem"),
  cancel: t("mobile.inbox.copy.inboxCopy.cancel"),
  saveCorrected: t("mobile.inbox.copy.inboxCopy.saveCorrected"),
  undo: t("mobile.inbox.copy.inboxCopy.undo"),
  noSignal: t("mobile.inbox.copy.inboxCopy.noSignal"),
  clashFooter: t("mobile.inbox.copy.inboxCopy.clashFooter"),
  chosenWaiting: t("mobile.inbox.copy.inboxCopy.chosenWaiting"),
  chosenSending: t("mobile.inbox.copy.inboxCopy.chosenSending"),
  chosen: (value: string, from: string) =>
    t("mobile.inbox.copy.inboxCopy.chosen", { value, from }),
  fromDevice: t("mobile.inbox.copy.inboxCopy.fromDevice"),
  fromHum: t("mobile.inbox.copy.inboxCopy.fromHum"),
  whatYouEntered: t("mobile.inbox.copy.inboxCopy.whatYouEntered"),
  correctAndResend: t("mobile.inbox.copy.inboxCopy.correctAndResend"),
  correctHelp: t("mobile.inbox.copy.inboxCopy.correctHelp"),
  correctComponentHelp: t("mobile.inbox.copy.inboxCopy.correctComponentHelp"),
  correctComponentCompletes: t(
    "mobile.inbox.copy.inboxCopy.correctComponentCompletes",
  ),
  correctComponentReview: t(
    "mobile.inbox.copy.inboxCopy.correctComponentReview",
  ),
  correctComponentChanged: t(
    "mobile.inbox.copy.inboxCopy.correctComponentChanged",
  ),
  correctComponentGone: t("mobile.inbox.copy.inboxCopy.correctComponentGone"),
  componentNotPicked: t("mobile.inbox.copy.inboxCopy.componentNotPicked"),
  leaveComponentOut: closeOutCopy.ai.leaveOut,
  discard: t("mobile.inbox.copy.inboxCopy.discard"),
  discardHelp: t("mobile.inbox.copy.inboxCopy.discardHelp"),
  resend: t("mobile.inbox.copy.inboxCopy.resend"),
  recordedOnIt: t("mobile.inbox.copy.inboxCopy.recordedOnIt"),
  moveTo: (code: string) => t("mobile.inbox.copy.inboxCopy.moveTo", { code }),
  moveHelp: (
    job: { name: string; locked: "closed" | "cancelled" | null },
    whole: boolean,
  ) =>
    job.locked === "closed"
      ? t("mobile.inbox.copy.inboxCopy.moveHelp.closed", { name: job.name })
      : job.locked === "cancelled"
        ? t("mobile.inbox.copy.inboxCopy.moveHelp.cancelled", {
            name: job.name,
          })
        : whole
          ? t("mobile.inbox.copy.inboxCopy.moveHelp.whole", { name: job.name })
          : t("mobile.inbox.copy.inboxCopy.moveHelp", { name: job.name }),
  noMove: t("mobile.inbox.copy.inboxCopy.noMove"),
  /** Moving to a job the person chooses, when a reason answered the step (#1701). */
  chooseWork: t("mobile.inbox.copy.inboxCopy.chooseWork"),
  chooseWorkHelp: (whole: boolean) =>
    whole
      ? t("mobile.inbox.copy.inboxCopy.chooseWorkHelp.whole")
      : t("mobile.inbox.copy.inboxCopy.chooseWorkHelp"),
  moveToChosen: {
    title: t("mobile.inbox.copy.inboxCopy.moveToChosen.title"),
    intro: t("mobile.inbox.copy.inboxCopy.moveToChosen.intro"),
    confirm: t("mobile.inbox.copy.inboxCopy.moveToChosen.confirm"),
    gone: (work: string) =>
      t("mobile.inbox.copy.inboxCopy.moveToChosen.gone", { work }),
  },
  /** Where what was recorded on a refused follow-up went. */
  movedTo: (code: string) =>
    lifecycleCopy.moved(t("mobile.inbox.copy.inboxCopy.recordedOnIt"), code),
  discardFollowUpHelp: t("mobile.inbox.copy.inboxCopy.discardFollowUpHelp"),
  discardRecordedHelp: t("mobile.inbox.copy.inboxCopy.discardRecordedHelp"),
  notAppliedFooter: t("mobile.inbox.copy.inboxCopy.notAppliedFooter"),
  kept: t("mobile.inbox.copy.inboxCopy.kept"),
  notApplied: t("mobile.inbox.copy.inboxCopy.notApplied"),
  ok: t("mobile.inbox.copy.inboxCopy.ok"),
  editField: (field: string) =>
    t("mobile.inbox.copy.inboxCopy.editField", {
      toLowerCase: field.toLowerCase(),
    }),
  settledFirstFooter: t("mobile.inbox.copy.inboxCopy.settledFirstFooter"),
  none: t("mobile.inbox.copy.inboxCopy.none"),
  clockAhead: t("mobile.inbox.copy.inboxCopy.clockAhead"),
  reviewQueue: t("mobile.inbox.copy.inboxCopy.reviewQueue"),
  sentForReview: t("mobile.inbox.copy.inboxCopy.sentForReview"),
  lateEntry: t("mobile.inbox.copy.inboxCopy.lateEntry"),
  awaitingApproval: t("mobile.inbox.copy.inboxCopy.awaitingApproval"),
  whyApprovalIsNeeded: t("mobile.inbox.copy.inboxCopy.whyApprovalIsNeeded"),
  approvalNeededExplained: t(
    "mobile.inbox.copy.inboxCopy.approvalNeededExplained",
  ),
  guestAccessEnded: t("mobile.meters.held"),
  afterRetired: t("mobile.inbox.copy.inboxCopy.afterRetired"),
  afterAccessEnded: t("mobile.inbox.copy.inboxCopy.afterAccessEnded"),
  afterClosed: t("mobile.inbox.copy.inboxCopy.afterClosed"),
  afterCancelled: t("mobile.inbox.copy.inboxCopy.afterCancelled"),
  countDiscrepancy: t("mobile.inbox.copy.inboxCopy.countDiscrepancy"),
  countTiming: t("mobile.inbox.copy.inboxCopy.countTiming"),
  countReplayed: t("mobile.inbox.copy.inboxCopy.countReplayed"),
  afterCompleted: t("mobile.inbox.copy.inboxCopy.afterCompleted"),
  completedAt: t("mobile.inbox.copy.inboxCopy.completedAt"),
  someone: t("mobile.inbox.copy.inboxCopy.someone"),
  discardedKept: t("mobile.inbox.copy.inboxCopy.discardedKept"),
  afterSignedOff: t("mobile.inbox.copy.inboxCopy.afterSignedOff"),
  lateTitleCompleted: (name: string) =>
    t("mobile.inbox.copy.inboxCopy.lateTitleCompleted", { name }),
  lateTitleAssetRetired: t("mobile.inbox.copy.inboxCopy.lateTitleAssetRetired"),
  lateTitleLocked: (status: "closed" | "cancelled") =>
    t("mobile.inbox.copy.inboxCopy.lateTitleLocked", {
      status:
        status === "closed"
          ? t("mobile.inbox.copy.lockedStatus.closed")
          : t("mobile.inbox.copy.lockedStatus.cancelled"),
    }),
  lateTitleRetired: (noun: string) =>
    t("mobile.inbox.copy.inboxCopy.lateTitleRetired", { noun }),
  lateTitleAccess: (name: string) =>
    t("mobile.inbox.copy.inboxCopy.lateTitleAccess", { name }),
  lateBody: (name: string, made: string, received: string, waiting: boolean) =>
    t("mobile.inbox.copy.inboxCopy.lateBody.2", {
      name,
      made,
      received,
      value: waiting ? t("mobile.inbox.copy.inboxCopy.lateBody") : "",
    }),
  lateChoiceBody: (
    name: string,
    value: string,
    made: string,
    received: string,
    waiting: boolean,
  ) =>
    t("mobile.inbox.copy.inboxCopy.lateChoiceBody.2", {
      name,
      value,
      made,
      received,
      value2: waiting ? t("mobile.inbox.copy.inboxCopy.lateChoiceBody") : "",
    }),
  newRecord: t("mobile.inbox.copy.inboxCopy.newRecord"),
  wasLabel: t("mobile.inbox.copy.inboxCopy.wasLabel"),
  nowLabel: t("mobile.inbox.copy.inboxCopy.nowLabel"),
  currentLabel: t("mobile.inbox.copy.inboxCopy.currentLabel"),
  pickedLabel: (name: string) =>
    t("mobile.inbox.copy.inboxCopy.pickedLabel", { name }),
  whyItsLate: t("mobile.inbox.copy.inboxCopy.whyItsLate"),
  pickedOffline: t("mobile.inbox.copy.inboxCopy.pickedOffline"),
  pickedOnDevice: t("mobile.inbox.copy.inboxCopy.pickedOnDevice"),
  choiceReceived: t("mobile.inbox.copy.inboxCopy.choiceReceived"),
  recordedOffline: t("mobile.inbox.copy.inboxCopy.recordedOffline"),
  recordedOnDevice: t("mobile.inbox.copy.inboxCopy.recordedOnDevice"),
  retiredAt: t("mobile.inbox.copy.inboxCopy.retiredAt"),
  accessEndedAt: t("mobile.inbox.copy.inboxCopy.accessEndedAt"),
  closedAt: t("mobile.inbox.copy.inboxCopy.closedAt"),
  cancelledAt: t("mobile.inbox.copy.inboxCopy.cancelledAt"),
  signedOffAt: t("mobile.inbox.copy.inboxCopy.signedOffAt"),
  receivedByHum: t("mobile.inbox.copy.inboxCopy.receivedByHum"),
  keepAsNote: t("mobile.inbox.copy.inboxCopy.keepAsNote"),
  acceptAndReopen: t("mobile.inbox.copy.inboxCopy.acceptAndReopen"),
  acceptAndAttach: t("mobile.inbox.copy.inboxCopy.acceptAndAttach"),
  accept: t("mobile.inbox.copy.inboxCopy.accept"),
  rejectWithReason: t("mobile.inbox.copy.inboxCopy.rejectWithReason"),
  editedFields: t("mobile.inbox.copy.inboxCopy.editedFields"),
  valuePicked: (field: string) =>
    t("mobile.inbox.copy.inboxCopy.valuePicked", { field }),
  editToRetired: t("mobile.inbox.copy.inboxCopy.editToRetired"),
  editToClosed: t("mobile.inbox.copy.inboxCopy.editToClosed"),
  editToCancelled: t("mobile.inbox.copy.inboxCopy.editToCancelled"),
  resultAfterSignOff: t("mobile.inbox.copy.inboxCopy.resultAfterSignOff"),
  waitingSupervisor: t("mobile.inbox.copy.inboxCopy.waitingSupervisor"),
  sentOutcome: (at: string) =>
    t("mobile.inbox.copy.inboxCopy.sentOutcome", { at }),
  outcomeHere: (at: string) =>
    t("mobile.inbox.copy.inboxCopy.outcomeHere", { at }),
  backTo: (screen: string) =>
    t("mobile.inbox.copy.inboxCopy.backTo", { screen }),
  rejected: t("mobile.inbox.copy.inboxCopy.rejected"),
  accepted: t("mobile.inbox.copy.inboxCopy.accepted"),
  keptAsNote: t("mobile.inbox.copy.inboxCopy.keptAsNote"),
  staysRetired: (name: string) =>
    t("mobile.inbox.copy.inboxCopy.staysRetired", { name }),
  fieldStays: (field: string, value: string) =>
    t("mobile.inbox.copy.inboxCopy.fieldStays", { field, value }),
  sentFinalFooter: t("mobile.inbox.copy.inboxCopy.sentFinalFooter"),
  quotedReason: (reason: string) => `“${reason}”`,
  noteHelp: (name: string) =>
    t("mobile.inbox.copy.inboxCopy.noteHelp", { name }),
  acceptHelp: (name: string) =>
    t("mobile.inbox.copy.inboxCopy.acceptHelp", { name }),
  acceptChoiceHelp: (name: string, field: string, value: string) =>
    t("mobile.inbox.copy.inboxCopy.acceptChoiceHelp", { value, field, name }),
  rejectChoiceEffect: t("mobile.inbox.copy.inboxCopy.rejectChoiceEffect"),
  rejectHelp: (name: string, noun: string) =>
    t("mobile.inbox.copy.inboxCopy.rejectHelp", { name, noun }),
  rejectReason: (name: string) =>
    t("mobile.inbox.copy.inboxCopy.rejectReason", { name }),
  reasonCount: (length: number, max: number) => `${length} / ${max}`,
  rejectEntry: t("mobile.inbox.copy.inboxCopy.rejectEntry"),
  rejectProblem: t("mobile.inbox.copy.inboxCopy.rejectProblem"),
  rejectTooLong: t("mobile.inbox.copy.inboxCopy.rejectTooLong"),
  decidedWaiting: t("mobile.inbox.copy.inboxCopy.decidedWaiting"),
  decidedSending: t("mobile.inbox.copy.inboxCopy.decidedSending"),
  decidedNote: t("mobile.inbox.copy.inboxCopy.decidedNote"),
  decidedAccept: (name: string) =>
    t("mobile.inbox.copy.inboxCopy.decidedAccept", { name }),
  decidedReject: (reason: string) =>
    t("mobile.inbox.copy.inboxCopy.decidedReject", { reason }),
  decisionSends: t("mobile.inbox.copy.inboxCopy.decisionSends"),
  decisionSending: t("mobile.inbox.copy.inboxCopy.decisionSending"),
  waitingForReview: t("mobile.inbox.copy.inboxCopy.waitingForReview"),
  reviewFooter: (name: string) =>
    t("mobile.inbox.copy.inboxCopy.reviewFooter", { name }),
  sentFooter: t("mobile.inbox.copy.inboxCopy.sentFooter"),
  lateWaiting: t("mobile.inbox.copy.inboxCopy.lateWaiting"),
  lateWaitingMany: (n: number) =>
    t("mobile.inbox.copy.inboxCopy.lateWaitingMany", { n }),
  openInReviewQueue: t("mobile.inbox.copy.inboxCopy.openInReviewQueue"),
  yourLateRejected: (reason: string) =>
    t("mobile.inbox.copy.inboxCopy.yourLateRejected", { reason }),
} as const;

const NOUNS: Record<string, string> = {
  document_note: t("mobile.inbox.copy.NOUNS.document_note"),
  location: t("mobile.inbox.copy.NOUNS.location"),
  asset: t("mobile.inbox.copy.NOUNS.asset"),
  work_order: t("mobile.inbox.copy.NOUNS.work_order"),
  checklist_result: t("mobile.inbox.copy.NOUNS.checklist_result"),
  checklist_signoff: t("mobile.inbox.copy.NOUNS.checklist_signoff"),
  checkpoint_result: t("mobile.inbox.copy.NOUNS.checkpoint_result"),
  work_order_other_cost: t("mobile.inbox.copy.NOUNS.work_order_other_cost"),
  asset_downtime: t("mobile.inbox.copy.NOUNS.asset_downtime"),
  work_order_time: t("mobile.inbox.copy.NOUNS.work_order_time"),
  media: t("mobile.inbox.copy.NOUNS.media"),
  comment: t("mobile.inbox.copy.NOUNS.comment"),
  serial_spare_action: t("mobile.inbox.copy.NOUNS.spareAction"),
  serial_spare_repair_cycle: t("mobile.inbox.copy.NOUNS.spareRepair"),
};

export const noun = (table: string) =>
  table === "part_movement"
    ? partText("session.part-issue.movement")
    : (NOUNS[table] ?? t("mobile.inbox.copy.noun"));

/** What a refused new record is: a reason or a link, a photo or a recording. */
function nounOf({ table, fields }: RefusedChange["change"]): string {
  if (table === "checklist_finding_response")
    return typeof fields.reason === "string"
      ? t("mobile.inbox.copy.NOUNS.findingReason")
      : t("mobile.inbox.copy.NOUNS.findingLink");
  if (table === "media" && fields.kind === "photo")
    return t("mobile.inbox.copy.NOUNS.photo");
  if (table === "media" && fields.kind === "recording")
    return t("mobile.inbox.copy.NOUNS.recording");
  if (table === "part_movement")
    return t("mobile.inbox.copy.NOUNS.stockMovement");
  return noun(table);
}

/** `On this phone`, `On Pia's phone`, `On the web`: where the device value was entered. */
export function deviceLabel(
  conflict: ConflictDetail,
  thisDevice: string,
): string {
  if (conflict.client_device_id === thisDevice)
    return t("mobile.inbox.copy.deviceLabel");
  const name = conflict.client_name ?? t("mobile.inbox.copy.deviceLabel.name");
  return conflict.client_device === "web"
    ? t("mobile.inbox.copy.deviceLabel.2", { name })
    : t("mobile.inbox.copy.deviceLabel.3", { name });
}

export const clashTitle = (c: ConflictDetail) =>
  t("mobile.inbox.copy.clashTitle", {
    conflictFieldLabel: conflictFieldLabel(c.table_name, c.field),
  });

export function notAppliedTitle(refusal: RefusedChange): string {
  const { change } = refusal;
  const action = stopAction(refusal);
  if (action) return stopTitle(action);
  if (change.table === "sync_conflict")
    return t("mobile.inbox.copy.notAppliedTitle");
  if (change.table === "request")
    return t("mobile.inbox.copy.notAppliedTitle.2");
  if (change.table === "work_order_closeout")
    return change.op === "command"
      ? t("mobile.inbox.copy.notAppliedTitle.closeOutConfirm")
      : t("mobile.inbox.copy.notAppliedTitle.closeOut");
  if (change.op === "create")
    return t("mobile.inbox.copy.notAppliedTitle.3", {
      noun: nounOf(change),
    });
  const fields = Object.keys(change.fields);
  if (change.op === "update" && fields.length === 1 && fields[0])
    return t("mobile.inbox.copy.notAppliedTitle.4", {
      toLowerCase: conflictFieldLabel(change.table, fields[0]).toLowerCase(),
    });
  return t("mobile.inbox.copy.notAppliedTitle.5");
}

/**
 * An item's title in the list: its record, or what wasn't added. Everything
 * recorded on a refused follow-up shares that job's name, so each entry says
 * what it is instead (#1701).
 */
export function notAppliedRowTitle(item: {
  refusal: RefusedChange;
  record: { name: string } | null;
  move?: unknown;
}): string {
  if (stopAction(item.refusal)) return notAppliedTitle(item.refusal);
  const entry = item.move && item.refusal.change.table !== "work_order";
  return (!entry && item.record?.name) || notAppliedTitle(item.refusal);
}

const DECIDED_WORDS: Record<string, string> = {
  approved: t("mobile.inbox.copy.DECIDED_WORDS.approved"),
  merged: t("mobile.inbox.copy.DECIDED_WORDS.merged"),
  rejected: t("mobile.inbox.copy.DECIDED_WORDS.rejected"),
};

/**
 * Why Hum didn't apply a triage decision (#168). `decided` is who decided
 * first, from this phone's pulled copy; the first decision stands.
 */
export function requestRefusal(
  refusal: RefusedChange,
  decided?: { state: string; by: string | null } | null,
): string {
  switch (refusal.detail) {
    case "request_decided": {
      const who = decided?.by ?? t("mobile.inbox.copy.requestRefusal.who");
      const what = decided
        ? (DECIDED_WORDS[decided.state] ??
          t("mobile.inbox.copy.requestRefusal.what"))
        : t("mobile.inbox.copy.requestRefusal.what");
      return t("mobile.inbox.copy.requestRefusal", { who, what });
    }
    case "related_request_unavailable":
      return t("mobile.inbox.copy.requestRefusal.jointMerge");
    // Only Hum's suggestion had filled it in, and it is withdrawn.
    case "urgency_invalid":
      return t("mobile.requests.copy.requestsCopy.urgencyRequired");
    case "work_order_id_invalid":
      return t("mobile.requests.copy.requestsCopy.pickTarget");
    case "request_work_order_locked":
      return t("mobile.inbox.copy.requestRefusal.3");
    case "request_work_order_missing":
      return t("mobile.inbox.copy.requestRefusal.4");
    case "work_order_asset_retired":
      return t("mobile.inbox.copy.requestRefusal.5");
    default:
      return refusal.reason === "not_allowed"
        ? t("mobile.inbox.copy.requestRefusal.6")
        : t("mobile.inbox.copy.requestRefusal.7");
  }
}

/** A refused triage decision as the person made it. */
export function decisionText(fields: Record<string, unknown>): string {
  switch (fields.kind) {
    case "approve":
      return t("mobile.inbox.copy.decisionText", {
        trim: String(fields.title ?? "").trim(),
      });
    case "merge":
      return t("mobile.inbox.copy.decisionText.2");
    case "reject":
      return t("mobile.inbox.copy.decisionText.3", {
        trim: String(fields.reason ?? "").trim(),
      });
    default:
      return "";
  }
}

/** Why Hum didn't take a close-out, its confirm or the Complete that needed it (#1725). */
function closeOutReason(refusal: RefusedChange): string | null {
  switch (refusal.detail) {
    case "work_order_closeout_entry_invalid": {
      const component = componentEntered(refusal.change);
      return component
        ? t("mobile.inbox.copy.notAppliedReason.component", {
            name: component.text,
          })
        : closeOutCopy.entryUnknown;
    }
    case "work_order_closeout_changed":
      return t("mobile.inbox.copy.notAppliedReason.closeOutChanged");
    case "work_order_closeout_incomplete":
    case "work_order_closeout_unconfirmed":
      return workOrderCopy.why.closeOut;
    default:
      return null;
  }
}

/** A value from a change as words: a pick, component or part by name, never its keys or ids. */
export function valueInWords(
  value: unknown,
  nameOf: (id: string) => string | undefined,
): string {
  if (value === null || value === undefined || value === "")
    return inboxCopy.none;
  if (typeof value === "string")
    return nameOf(value) ?? (isDay(value) ? dayWithYear(value) : value);
  // A list of people (#157): their names, in order.
  if (Array.isArray(value))
    return value.length === 0
      ? inboxCopy.none
      : value.map((v) => valueInWords(v, nameOf)).join(", ");
  if (typeof value !== "object") return String(value);
  if ("text" in value && typeof value.text === "string") return value.text;
  if (
    "name" in value &&
    "quantity" in value &&
    typeof value.name === "string" &&
    typeof value.quantity === "number"
  )
    return closeOutCopy.partLine(value.name, value.quantity);
  return Object.entries(value)
    .map(([k, v]) => `${nameOf(k) ?? k}: ${valueInWords(v, nameOf)}`)
    .join("\n");
}

/** Why Hum didn't apply it, in one plain sentence (WO rule 21). */
export function notAppliedReason(
  refusal: RefusedChange,
  decided?: { state: string; by: string | null } | null,
): string {
  if (refusal.change.table === "request")
    return requestRefusal(refusal, decided);
  const approval = approvalRefusal(refusal);
  if (approval) return workOrderCopy.why[approval];
  const movement = partMovementRefusal(refusal.detail);
  if (movement) return movement;
  const draft = draftRefusal(refusal.detail);
  if (draft) return draft;
  const kit = partKitRefusal(refusal.detail);
  if (kit) return kit;
  const shown = { reason: refusal.reason, detail: refusal.detail ?? null };
  if (
    refusal.change.table === "checklist_result" ||
    refusal.change.table === "checklist_signoff" ||
    refusal.change.table === "work_order_other_cost"
  ) {
    if (refusal.detail === "checklist_step_removed")
      return workOrderCopy.why.stepRemoved;
    if (refusal.detail === "checklist_signed_off")
      return workOrderCopy.why.signedOff;
    if (refusal.detail === "checklist_signer_required")
      return checklistCopy.signoffByFinisher;
    if (refusal.detail === "work_order_not_assigned")
      return workOrderCopy.why.notAssigned;
  }
  // Sent again from the status the phone saw then, so the job has moved since.
  // A first try can be refused because the step before it was.
  if (
    refusal.detail === "work_order_move_invalid" ||
    (refusal.detail === "work_order_status_changed" && refusal.change.resends)
  )
    return t("mobile.inbox.copy.notAppliedReason.jobMoved");
  const closeOut = closeOutReason(refusal);
  if (closeOut) return closeOut;
  if (refusal.change.table === "asset_downtime") {
    const why = stopRefusal(refusal);
    if (why) return why;
  }
  // The work order raised from a step can lose to an earlier answer too (#1701).
  const finding =
    refusal.change.table === "checklist_finding_response" ||
    refusal.detail?.startsWith("checklist_finding_")
      ? findingRefusal(refusal)
      : null;
  if (finding) return finding;
  if (refusal.change.table === "checkpoint_result")
    switch (refusal.detail) {
      case "work_order_not_assigned":
        return workOrderCopy.why.notAssigned;
      case "checkpoint_left_out":
        return t("mobile.inbox.copy.notAppliedReason.checkpointLeftOut");
      case "checkpoint_incomplete":
        return t("mobile.inbox.copy.notAppliedReason.checkpointIncomplete");
      case "work_order_locked":
        return t("mobile.inbox.copy.notAppliedReason.checkpointLocked");
    }
  if (refusal.change.table === "sync_conflict")
    switch (refusal.detail) {
      case "conflict_changed":
        return t("mobile.inbox.copy.notAppliedReason");
      case "undo_unavailable":
        return t("mobile.inbox.copy.notAppliedReason.2");
      default:
        if (refusal.reason === "unknown_record")
          return t("mobile.inbox.copy.notAppliedReason.gone");
        return refusal.reason === "not_allowed"
          ? t("mobile.inbox.copy.notAppliedReason.3")
          : t("mobile.inbox.copy.notAppliedReason.4");
    }
  return refusal.change.table === "asset"
    ? assetRefusal(shown)
    : refusalText(shown);
}

/** What a person entered about a stop, in the words and the site's time its form used (#1734). */
export function stopEntered(
  fields: RefusedChange["change"]["fields"],
  timeZone: string,
  show: (value: unknown) => string,
): { label: string; value: string }[] {
  const { stopped_at, restarted_at, planned, work_order_id, reason } = fields;
  const action = stopEntryAction(fields);
  if (action) {
    const work = typeof work_order_id === "string" ? show(work_order_id) : null;
    return stopPanels(
      action,
      fields,
      timeZone,
      work === work_order_id ? null : work,
    ).entered;
  }
  const rows: { label: string; value: string }[] = [];
  if (typeof stopped_at === "string")
    rows.push({
      label: t("mobile.assets.DowntimePanel.DowntimeForm.2"),
      value: stopStart(
        { stopped_at, start_uncertain: fields.start_uncertain === true },
        timeZone,
      ),
    });
  if (typeof restarted_at === "string")
    rows.push({
      label: t("mobile.assets.DowntimePanel.DowntimeForm.3"),
      value: siteDayTime(restarted_at, timeZone),
    });
  if (typeof planned === "string")
    rows.push({
      label: t("mobile.stops.planned"),
      value: plannedLabel(planned as Planned),
    });
  if (typeof work_order_id === "string") {
    const name = show(work_order_id);
    // One this phone no longer holds has no name to give, only its ID.
    if (name !== work_order_id)
      rows.push({ label: t("mobile.stops.workOrder"), value: name });
  }
  if (typeof reason === "string")
    rows.push({ label: t("mobile.stops.reason"), value: reason });
  return rows;
}

/** Why Hum refused a stop, its restart, an answer, a correction or a link (#1734, #1736). */
function stopRefusal({
  reason,
  detail,
  change,
}: Parameters<typeof notAppliedReason>[0]): string | null {
  switch (detail) {
    case "downtime_asset_retired":
      return t("mobile.stops.refused.asset_retired");
    case "downtime_not_assigned":
      return t("mobile.stops.refused.not_assigned");
    case "downtime_already_stopped":
      return t("mobile.stops.refused.already_stopped");
    case "downtime_already_restarted":
      return t("mobile.stops.refused.already_restarted");
    case "downtime_restart_before_stop":
      return t("mobile.stops.refused.before_stop");
    case "downtime_already_linked":
      return t("mobile.stops.refused.already_linked");
    case "downtime_changed":
      return t("mobile.stops.refused.changed");
    case "downtime_already_answered":
      return t("mobile.stops.refused.already_answered");
    case "downtime_reason_invalid":
      return t("mobile.stops.refused.reason_invalid");
    case "downtime_component_invalid":
      return t("mobile.stops.refused.component_invalid");
  }
  if (change.fields.kind === "downtime_link" && reason !== "not_a_member")
    return t("mobile.stops.refused.link");
  return reason === "not_allowed" && !change.fields.kind
    ? t("mobile.stops.refused.not_assigned")
    : null;
}

export function settledFirstTitle(c: ConflictDetail | null): string {
  return t("mobile.inbox.copy.settledFirstTitle.2", {
    value: c?.resolved_name ?? t("mobile.inbox.copy.settledFirstTitle"),
  });
}

/** `choice` is the button the person pressed; `value` what it would have kept. */
export function settledFirstBody(
  c: ConflictDetail | null,
  choice: string,
  value: string,
): string {
  const who = c?.resolved_name ?? t("mobile.inbox.copy.settledFirstBody.who");
  return t("mobile.inbox.copy.settledFirstBody", { choice, who, value });
}

/** The record banner's title: `<Field> needs review`, or that a change wasn't applied. */
export function reviewTitle(table: string, fields: string[]): string {
  const [first] = fields;
  if (!first) return t("mobile.inbox.copy.reviewTitle");
  return fields.length === 1
    ? t("mobile.inbox.copy.reviewTitle.2", {
        conflictFieldLabel: conflictFieldLabel(table, first),
      })
    : t("mobile.inbox.copy.reviewTitle.3", { length: fields.length });
}

/**
 * `What you entered` in the words its own screen uses, for what a list of
 * raw fields can't say: a close-out, its confirm, and a move (#1725). Null
 * leaves the change's fields as they are.
 */
export function enteredRows(
  refusal: RefusedChange,
): { label: string; value: string }[] | null {
  const { change } = refusal;
  if (change.table === "work_order_closeout") return closeOutEntered(change);
  const move =
    change.table === "work_order" && change.op === "command"
      ? parseWorkOrderMove(change.fields)
      : null;
  // A move that never fit where it started still names where it was going.
  const to =
    move &&
    [move.from, ...workOrderStatuses]
      .map((from) => nextStatus(from, move.kind)?.to)
      .find(Boolean);
  return to
    ? [
        {
          // i18n-ignore: a field's name, not words
          label: conflictFieldLabel("work_order", "status"),
          value: workOrderStatusLabels[to],
        },
      ]
    : null;
}

export const settleInInbox = t("mobile.inbox.copy.settleInInbox");

export const clashCopy = {
  mark: t("mobile.inbox.copy.clashCopy.mark"),
  markLabel: (field: string) =>
    t("mobile.inbox.copy.clashCopy.markLabel", { field }),
  clashed: t("mobile.inbox.copy.clashCopy.clashed"),
  review: t("mobile.inbox.copy.clashCopy.review"),
} as const;

export function lateReasonWords(reason: LateReason): string {
  return {
    retired: inboxCopy.afterRetired,
    access_ended: inboxCopy.afterAccessEnded,
    closed: inboxCopy.afterClosed,
    cancelled: inboxCopy.afterCancelled,
    completed: inboxCopy.afterCompleted,
    signed_off: inboxCopy.afterSignedOff,
    count_discrepancy: inboxCopy.countDiscrepancy,
    count_timing: inboxCopy.countTiming,
    count_replayed: inboxCopy.countReplayed,
  }[reason];
}

/** Every word the Inbox's notification part shows (DESIGN.md "Notifications (#409)"). */
export const notificationCopy = {
  orderCount: (count: number) => partText("session.backlog.count", { count }),
  moreOrders: t("mobile.cost.rollup.showMore"),
  waitingHeading: t("mobile.inbox.notifications.waitingHeading"),
  feedHeading: t("mobile.inbox.notifications.feedHeading"),
  requests: t("mobile.inbox.notifications.requests"),
  conflicts: t("mobile.inbox.notifications.conflicts"),
  waitingLine: (count: number, age: string) =>
    t("mobile.inbox.notifications.waitingLine", { count, age }),
  needReview: (count: number) =>
    t("mobile.inbox.notifications.needReview", { count }),
  nothingToReview: t("mobile.inbox.notifications.nothingToReview"),
  ageMinutes: (count: number) =>
    t("mobile.inbox.notifications.ageMinutes", { count }),
  ageHours: (count: number) =>
    t("mobile.inbox.notifications.ageHours", { count }),
  ageDays: (count: number) =>
    t("mobile.inbox.notifications.ageDays", { count }),
  today: t("mobile.inbox.notifications.today"),
  earlier: t("mobile.inbox.notifications.earlier"),
  filters: {
    all: t("mobile.inbox.notifications.filterAll"),
    unread: t("mobile.inbox.notifications.filterUnread"),
    mentions: t("mobile.inbox.notifications.filterMentions"),
  },
  filterLabel: t("mobile.inbox.notifications.filterLabel"),
  markAllRead: t("mobile.inbox.notifications.markAllRead"),
  /** Swipe to mark read's action and its button backup (#824 G2). */
  markRead: t("mobile.inbox.notifications.markRead"),
  /** The toast or Snackbar after a swipe; it doesn't repeat the title (#824 G2). */
  markedRead: t("mobile.inbox.notifications.markedRead"),
  /** A feed row's `⋯` menu button: the phone's row-menu name, as on location rows. */
  rowMenu: (title: string) => locations.actions(title),
  updatesLatest: (count: number, what: string) =>
    t("mobile.inbox.notifications.updatesLatest", { count, what }),
  updatesWithin: (count: number, minutes: number) =>
    t("mobile.inbox.notifications.updatesWithin", {
      count,
      span: t("mobile.inbox.notifications.minutes", { count: minutes }),
    }),
  hum: t("mobile.inbox.notifications.hum"),
  whoRole: (name: string, role: string) =>
    t("mobile.inbox.notifications.whoRole", { name, role }),
  unread: t("mobile.inbox.notifications.unread"),
  showUpdates: t("mobile.inbox.notifications.showUpdates"),
  hideUpdates: t("mobile.inbox.notifications.hideUpdates"),
  nouns: {
    work_order: t("mobile.inbox.notifications.nounWorkOrder"),
    equipment_flag: t("mobile.inbox.notifications.nounFlag"),
    document: t("mobile.inbox.notifications.nounDocument"),
    request: t("mobile.inbox.notifications.nounRequest"),
    asset: t("mobile.inbox.notifications.nounAsset"),
    location: t("mobile.inbox.notifications.nounLocation"),
    pm: t("mobile.inbox.notifications.nounPm"),
  } as Readonly<Record<string, string>>,
  emptyMentions: t("mobile.inbox.notifications.emptyMentions"),
  noUnread: t("mobile.inbox.notifications.noUnread"),
  showAll: t("mobile.inbox.notifications.showAll"),
  mentionsHint: t("mobile.inbox.notifications.mentionsHint"),
  readHint: t("mobile.inbox.notifications.readHint"),
  emptyTitle: t("mobile.inbox.notifications.emptyTitle"),
  emptyBody: t("mobile.inbox.notifications.emptyBody"),
  offline: (time: string) => t("mobile.inbox.notifications.offline", { time }),
  offlineNothingSaved: t("mobile.inbox.notifications.offlineNothingSaved"),
  errorTitle: t("mobile.inbox.notifications.loadFailedTitle"),
  errorBody: t("mobile.inbox.notifications.errorBody"),
  tryAgain: t("mobile.inbox.notifications.tryAgain"),
  snackbar: t("mobile.inbox.notifications.snackbar"),
  loading: t("mobile.inbox.notifications.loading"),
  fetchingTitle: (code: string) =>
    t("mobile.inbox.notifications.fetchingTitle", { code }),
  fetchingBody: t("mobile.inbox.notifications.fetchingBody"),
  fetchingPill: (code: string) =>
    t("mobile.inbox.notifications.fetchingPill", { code }),
  fetchingWord: t("mobile.inbox.notifications.fetchingWord"),
  backToInbox: t("mobile.inbox.notifications.backToInbox"),
  inbox: t("mobile.inbox.notifications.inbox"),
} as const;
