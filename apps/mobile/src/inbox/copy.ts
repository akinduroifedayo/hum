import { type ConflictDetail, conflictFieldLabel } from "@hum/session";
import type { RefusedChange } from "@hum/sync/device";
import { assetRefusal } from "../assets/copy.ts";
import { refusalText } from "../locations/copy.ts";
import { draftRefusal } from "../work-orders/close-out-draft-model.ts";
import { checklistCopy, workOrderCopy } from "../work-orders/copy.ts";

/** Every word the phone's Conflict Inbox shows (DESIGN.md "Conflict Inbox (#57)"). */
export const inboxCopy = {
  yourDecision: "Your decision",
  section: "Needs review",
  notAppliedYours: "Not applied · yours",
  needsReview: "Needs review",
  noCode: "No code yet",
  settledFirstPill: "Settled first by someone else",
  openRecord: (noun: string) => `Open ${noun}`,
  emptyTitle: "Nothing to review",
  emptyBody:
    "When two values clash, or Hum can’t apply a change, it shows here. Nothing changes until someone chooses.",
  device: "Device",
  server: "Server",
  alreadyInHum: "Already in Hum",
  keepDevice: "Keep device",
  keepServer: "Keep server",
  neither: "Neither is right?",
  enterCorrected: "Enter corrected value",
  correctedHelp: "This value replaces both, and both stay in the audit trail.",
  correctedProblem: "Enter a value Hum can keep.",
  cancel: "Cancel",
  saveCorrected: "Save corrected value",
  undo: "Undo",
  noSignal: "no signal",
  clashFooter: "Your choice, both values and your name go in the audit trail.",
  chosenWaiting: "Chosen · sends when this phone syncs",
  chosenSending: "Chosen · sending to Hum",
  chosen: (value: string, from: string) =>
    `Chosen · keeps ${value} from ${from}`,
  fromDevice: "the device",
  fromHum: "Hum",
  whatYouEntered: "What you entered",
  correctAndResend: "Correct and resend",
  correctHelp: "Fix what you entered and send it again.",
  discard: "Discard",
  discardHelp: "Drop your change. Hum keeps what it has.",
  resend: "Send again",
  notAppliedFooter:
    "Only you see this item. Your choice and the reason go in the audit trail.",
  kept: "Kept",
  notApplied: "Not applied",
  ok: "OK",
  editField: (field: string) => `Edit ${field.toLowerCase()}`,
  settledFirstFooter: "Both choices are in the audit trail.",
  none: "None",
  clockAhead: "device clock was ahead",
  reviewQueue: "Review queue",
  sentForReview: "Sent for review",
  lateEntry: "Late entry",
  afterRetired: "After it was Retired",
  afterAccessEnded: "After access ended",
  afterClosed: "After it was Closed",
  afterCancelled: "After it was Cancelled",
  lateTitleLocked: (status: "Closed" | "Cancelled") =>
    `Arrived after this work order was ${status}`,
  lateTitleRetired: (noun: string) => `Arrived after this ${noun} was Retired`,
  lateTitleAccess: (name: string) => `Arrived after ${name}’s access ended`,
  lateBody: (name: string, made: string, received: string, waiting: boolean) =>
    `${name} made this at ${made} and it reached Hum at ${received}.${waiting ? " Nothing changes until someone decides." : ""}`,
  lateChoiceBody: (
    name: string,
    value: string,
    made: string,
    received: string,
    waiting: boolean,
  ) =>
    `${name} picked ${value} in the Conflict Inbox at ${made}. It reached Hum at ${received}.${waiting ? " Nothing changes until someone decides." : ""}`,
  newRecord: "New record",
  wasLabel: "Was",
  nowLabel: "Now",
  currentLabel: "Already in Hum",
  pickedLabel: (name: string) => `${name} picked`,
  whyItsLate: "Why it’s late",
  pickedOffline: "Value picked offline",
  pickedOnDevice: "Value picked on the device",
  choiceReceived: "Choice received by Hum",
  recordedOffline: "Recorded offline",
  recordedOnDevice: "Recorded on the device",
  retiredAt: "Retired",
  accessEndedAt: "Access ended",
  closedAt: "Closed",
  cancelledAt: "Cancelled",
  signedOffAt: "Signed off",
  receivedByHum: "Received by Hum",
  keepAsNote: "Keep as note (fields unchanged)",
  acceptAndReopen: "Accept & reopen",
  acceptAndAttach: "Accept & attach (status unchanged)",
  accept: "Accept",
  rejectWithReason: "Reject with reason",
  editedFields: "Fields edited",
  valuePicked: (field: string) => `${field} value picked in a clash`,
  editToRetired: "edit to a Retired asset",
  editToClosed: "edit to a Closed work order",
  editToCancelled: "edit to a Cancelled work order",
  resultAfterSignOff: "result recorded after sign-off",
  waitingSupervisor: "waiting for a supervisor",
  sentOutcome: (at: string) => `Sent ${at} · you see the outcome here`,
  outcomeHere: (at: string) => `Sent ${at} · decision available`,
  backTo: (screen: string) => `Back to ${screen}`,
  rejected: "Rejected",
  accepted: "Accepted",
  keptAsNote: "Kept as a note",
  staysRetired: (name: string) => `${name} stays Retired.`,
  fieldStays: (field: string, value: string) => `${field} stays ${value}.`,
  sentFinalFooter: "Your entry stays in the audit trail.",
  quotedReason: (reason: string) => `“${reason}”`,
  noteHelp: (name: string) =>
    `${name}’s edit is kept on the asset as a note, with their name and time. The asset’s fields stay unchanged.`,
  acceptHelp: (name: string) =>
    `Hum applies it as ${name}’s change, with the usual checks.`,
  acceptChoiceHelp: (name: string, field: string, value: string) =>
    `Hum keeps ${value} for ${field} and settles the clash as ${name}’s choice.`,
  rejectChoiceEffect: "An open clash stays in Needs review.",
  rejectHelp: (name: string, noun: string) =>
    `${name} sees your reason on the ${noun} and in the Inbox. The entry stays in the audit trail.`,
  rejectReason: (name: string) => `Reason · required, ${name} sees this`,
  reasonCount: (length: number, max: number) => `${length} / ${max}`,
  rejectEntry: "Reject entry",
  rejectProblem: "Enter a reason to reject this entry.",
  rejectTooLong: "Keep the reason to 500 characters.",
  decidedWaiting: "Decided · sends when this phone syncs",
  decidedSending: "Decided · sending to Hum",
  decidedNote: "Kept as note · fields unchanged",
  decidedAccept: (name: string) => `Accepted · applies as ${name}’s change`,
  decidedReject: (reason: string) => `Rejected · ${reason}`,
  decisionSends: "Sends when this phone syncs",
  decisionSending: "Sending to Hum",
  waitingForReview: "Waiting for a Supervisor, Manager or Admin",
  reviewFooter: (name: string) =>
    `Your decision and your name go in the audit trail. ${name} sees what you decided.`,
  sentFooter:
    "Hum kept your entry. A Supervisor, Manager or Admin decides; you see what they decide here and on the record.",
  lateWaiting: "A late entry is waiting in the review queue",
  lateWaitingMany: (n: number) =>
    `${n} late entries are waiting in the review queue`,
  openInReviewQueue: "Open in review queue",
  yourLateRejected: (reason: string) =>
    `Your late entry was rejected: ${reason}`,
} as const;

const NOUNS: Record<string, string> = {
  location: "location",
  asset: "asset",
  work_order: "work order",
  checklist_result: "checklist result",
  checklist_signoff: "checklist sign-off",
  asset_downtime: "downtime record",
};

export const noun = (table: string) => NOUNS[table] ?? "record";

/** `On this phone`, `On Pia's phone`, `On the web`: where the device value was entered. */
export function deviceLabel(
  conflict: ConflictDetail,
  thisDevice: string,
): string {
  if (conflict.client_device_id === thisDevice) return "On this phone";
  const name = conflict.client_name ?? "Someone";
  return conflict.client_device === "web"
    ? `On ${name}’s web browser`
    : `On ${name}’s phone`;
}

export const clashTitle = (c: ConflictDetail) =>
  `${conflictFieldLabel(c.table_name, c.field)} was changed in two places`;

export function notAppliedTitle(refusal: RefusedChange): string {
  const { change } = refusal;
  if (change.table === "sync_conflict") return "Your choice wasn’t applied";
  if (change.table === "request") return "Your decision wasn’t applied";
  if (change.op === "create") return `This ${noun(change.table)} wasn’t added`;
  const fields = Object.keys(change.fields);
  if (change.op === "update" && fields.length === 1 && fields[0])
    return `Your change to ${conflictFieldLabel(change.table, fields[0]).toLowerCase()} wasn’t applied`;
  return "Your change wasn’t applied";
}

const DECIDED_WORDS: Record<string, string> = {
  approved: "approved it into a work order",
  merged: "merged it into a work order",
  rejected: "rejected it",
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
      const who = decided?.by ?? "Someone";
      const what = decided
        ? (DECIDED_WORDS[decided.state] ?? "decided it")
        : "decided it";
      return `${who} ${what} before your decision reached Hum. The first decision stands.`;
    }
    case "related_request_unavailable":
      return "The related request was already decided. Decide again on the remaining request.";
    case "request_work_order_locked":
      return "That work order is Closed or Cancelled now. Decide again on the request.";
    case "request_work_order_missing":
      return "That work order isn’t at this site any more. Decide again on the request.";
    case "work_order_asset_retired":
      return "The asset is Retired, so it can’t take new work. Reject or merge instead.";
    default:
      return refusal.reason === "not_allowed"
        ? "Your role doesn’t allow triaging requests."
        : "Hum couldn’t apply this decision.";
  }
}

/** A refused triage decision as the person made it. */
export function decisionText(fields: Record<string, unknown>): string {
  switch (fields.kind) {
    case "approve":
      return `Approve into a new work order: ${String(fields.title ?? "").trim()}`;
    case "merge":
      return "Merge into a work order";
    case "reject":
      return `Reject: ${String(fields.reason ?? "").trim()}`;
    default:
      return "";
  }
}

/** Why Hum didn't apply it, in one plain sentence (WO rule 21). */
export function notAppliedReason(
  refusal: RefusedChange,
  decided?: { state: string; by: string | null } | null,
): string {
  if (refusal.change.table === "request")
    return requestRefusal(refusal, decided);
  const draft = draftRefusal(refusal.detail);
  if (draft) return draft;
  const shown = { reason: refusal.reason, detail: refusal.detail ?? null };
  if (
    refusal.change.table === "checklist_result" ||
    refusal.change.table === "checklist_signoff"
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
  if (refusal.change.table === "sync_conflict")
    switch (refusal.detail) {
      case "conflict_changed":
        return "The value in Hum changed after you chose. Choose again with what’s there now.";
      case "undo_unavailable":
        return "Too late to undo: the choice was kept.";
      default:
        return refusal.reason === "not_allowed"
          ? "Your role doesn’t allow settling this conflict."
          : "Hum couldn’t apply this choice.";
    }
  return refusal.change.table === "asset"
    ? assetRefusal(shown)
    : refusalText(shown);
}

export function settledFirstTitle(c: ConflictDetail | null): string {
  return `${c?.resolved_name ?? "Someone"} settled this first`;
}

/** `choice` is the button the person pressed; `value` what it would have kept. */
export function settledFirstBody(
  c: ConflictDetail | null,
  choice: string,
  value: string,
): string {
  const who = c?.resolved_name ?? "Someone";
  return `You chose ${choice} on this phone. ${who} chose before your choice reached Hum, so yours wasn’t applied. If ${value} is right, edit the field as normal.`;
}

/** The record banner's title: `<Field> needs review`, or that a change wasn't applied. */
export function reviewTitle(table: string, fields: string[]): string {
  const [first] = fields;
  if (!first) return "Your change wasn’t applied";
  return fields.length === 1
    ? `${conflictFieldLabel(table, first)} needs review`
    : `${fields.length} fields need review`;
}

export const settleInInbox = "Settle in Conflict Inbox";

export const clashCopy = {
  mark: "Needs review · 2 values",
  markLabel: (field: string) =>
    `${field} needs review, 2 values. Show in Activity`,
  clashed: "Two values clashed",
  review: "Review in Conflict Inbox",
} as const;
