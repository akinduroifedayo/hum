import { type ConflictDetail, conflictFieldLabel } from "@hum/session";
import type { RefusedChange } from "@hum/sync/device";
import { assetRefusal } from "../assets/copy.ts";
import { refusalText } from "../locations/copy.ts";

/** Every word the phone's Conflict Inbox shows (DESIGN.md "Conflict Inbox (#57)"). */
export const inboxCopy = {
  section: "Needs review",
  needsReview: "Needs review",
  settledFirstPill: "Settled first by someone else",
  back: "Inbox",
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
} as const;

const NOUNS: Record<string, string> = { location: "location", asset: "asset" };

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
  if (change.op === "create") return `This ${noun(change.table)} wasn’t added`;
  const fields = Object.keys(change.fields);
  if (change.op === "update" && fields.length === 1 && fields[0])
    return `Your change to ${conflictFieldLabel(change.table, fields[0]).toLowerCase()} wasn’t applied`;
  return "Your change wasn’t applied";
}

/** Why Hum didn't apply it, in one plain sentence (WO rule 21). */
export function notAppliedReason(refusal: RefusedChange): string {
  const shown = { reason: refusal.reason, detail: refusal.detail ?? null };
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
