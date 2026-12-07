// Close-out by hand on the web (#162; WO rules 10, 11, 18 and 23; DESIGN
// boards W1–W4, P12 and P13).

export const closeOutCopy = {
  heading: "Close out",
  /** `Corrective needs problem, cause, remedy, parts used and time worked`. */
  needs: (type: string, fields: readonly string[]) =>
    fields.length === 0
      ? `${type} needs nothing more to complete`
      : `${type} needs ${listOf(fields)}`,
  required: "Required",
  optional: "optional",
  pickCount: (filled: number, of: number) => `${filled} of ${of} required`,
  choose: "Choose…",
  otherLabel: (field: string) => `${field} in your own words`,
  otherPlaceholder: "Say it in your own words",
  retiredOption: (name: string) => `${name} (no longer on the list)`,
  partsHelp: (siteCode: string) =>
    `Typed until the parts catalogue arrives · suggestions from parts typed at ${siteCode}`,
  partName: "Part name",
  partNameLabel: (n: number) => `Part ${n} name`,
  quantityLabel: (n: number) => `Part ${n} quantity`,
  removePart: (name: string, n: number) =>
    name.trim() ? `Remove ${name.trim()}` : `Remove part ${n}`,
  addPart: "Add a part",
  noPartsUsed: "No parts used",
  checklist: "Checklist",
  noChecklist: "No checklist on this work order",
  /**
   * The work type requires Checklist and the work order has none (#400): a
   * Planner can add one, everyone else asks; also Hum's refusal.
   */
  needsChecklist: (type: string, mayAuthor: boolean) =>
    mayAuthor
      ? `${type} work needs a checklist first. Add one in Checklist.`
      : `${type} work needs a checklist first. Ask a planner to add one.`,
  goToChecklist: "Go to Checklist",
  note: "Note",
  notePlaceholder: "Anything the next person should know",
  myTime: "My time worked",
  fromYourTimer: "from your timer",
  teamTime: "Time worked",
  everyone: "everyone on it",
  eachTimer: "from each person’s timer",
  notEditable: "From each timer · not editable here",
  downtimeOn: (asset: string) => `Downtime on ${asset}`,
  stoppedAndRestarted: "stopped and restarted",
  stillStopped: "stopped",
  stillStoppedValue: "now",
  complete: "Complete",
  completing: "Completing…",
  cancel: "Cancel",
  reviewer: (name: string) => `${name} reviews and closes it after.`,
  aSupervisor: "A supervisor reviews and closes it after.",
  autoClose: (type: string) =>
    `${type} work closes automatically once it’s complete.`,
  completed: (code: string) => `${code} marked Complete.`,
  loadingLists: (site: string) => `Getting ${site}’s lists…`,
  listsFailed: (site: string) => `Couldn’t get ${site}’s lists.`,

  // Validation (#145-14, W3).
  needed: (n: number) =>
    n === 1 ? "1 field needed to complete" : `${n} fields needed to complete`,
  neededBody: (type: string, nouns: readonly string[]) =>
    nouns.length === 0
      ? "Fix the fields marked below."
      : `${type} work needs ${listOf(nouns)}.`,
  goTo: (field: string) => `Go to ${field}`,
  nouns: {
    problem: "a problem",
    cause: "a cause",
    remedy: "a remedy",
    time: "time worked",
    parts: "the parts used",
    checklist: "the checklist",
  },
  missingPick: (noun: string) =>
    `Add ${noun}. Pick one, or choose Other and say it in your own words.`,
  otherBlank: "Say it in your own words, or pick from the list.",
  otherLong: "Keep it under 200 characters.",
  entryGone: "That choice is no longer on the list. Pick again.",
  missingParts: "Add a part, or choose No parts used.",
  partBlank: "Name each part, or remove the row.",
  partLong: "Keep each part name under 200 characters.",
  quantity: "Enter a quantity above 0, with up to 3 decimals.",
  tooManyParts: "Up to 100 parts on one work order.",
  missingTime: "Log your time with the timer before completing.",
  noteLong: "Keep the note under 2000 characters.",

  // No connection (W4, #145-36). The web never reads Queued.
  offlineBody:
    "You can read this work order. Completing needs a connection; the web keeps nothing on this computer. Your phone can complete with no signal.",
  offlineTitle: "No connection.",
  needsConnection:
    "Needs a connection. Your phone can complete with no signal.",
  tryAgain: "Try again",

  // Waiting for confirmation (P12, #145-34).
  waitingForYou: "Waiting for you to confirm",
  waitingFor: (name: string) => `Waiting for ${name} to confirm`,
  waitingForSomeone: "Waiting for the technician to confirm",
  confirmFor: (first: string) => `Confirm for ${first}…`,
  confirmForLine: (first: string) =>
    `Only when ${first} can’t · your name and reason are recorded`,
  panelTitle: (name: string) => `Confirm for ${name}`,
  panelIntro: (first: string) =>
    `Only when ${first} can’t confirm. Your name and the reason are recorded.`,
  confirmingFor: "Confirming for",
  why: (first: string) => `Why ${first} can’t`,
  reason: "Reason",
  reasonHelp: (first: string) =>
    `Required with Other. Type why ${first} can’t confirm.`,
  reasonBlank: (first: string) => `Type why ${first} can’t confirm.`,
  reasonLong: "Keep the reason under 500 characters.",
  recorded: (line: string) =>
    `Recorded as “${line}” in Activity and the audit trail`,
  confirmedForLine: (
    by: string,
    forName: string,
    reason: string,
    note: string | null,
  ) =>
    `Confirmed by ${by} for ${forName} · ${reason}${note ? `: ${note}` : ""}`,
  confirmAllFor: (first: string) => `Confirm for ${first}`,
  confirming: "Confirming…",
  confirmNeedsConnection: "Needs a connection.",
  confirmedToast: (name: string) => `Close-out confirmed for ${name}.`,
  confirmedBy: (name: string, at: string) => `Confirmed by ${name} · ${at}`,
  notConfirmed: "Not confirmed yet",
  someone: "Someone",
  confirmOwn: "Confirm close-out",
  confirmedOwnToast: "Close-out confirmed.",
  notGiven: "Not given",
  partLine: (name: string, quantity: number) => `${name} × ${quantity}`,

  // Close-out from a spoken note (#165; DESIGN "AI proposal", "Close-out
  // states for the build"). The AI chip is the nameplate's `AI · N`.
  draft: {
    chipLabel: (n: number) =>
      n === 1 ? "Hum filled 1 field" : `Hum filled ${n} fields`,
    heading: "Proposal from voice · Fields aren’t saved until you confirm",
    mark: "AI",
    markLabel: "Drafted by Hum, not confirmed yet",
    edited: "Edited",
    leftOut: "Left out",
    spoken: (spoken: string, fields: string) =>
      `Spoken in ${spoken} · fields in ${fields}`,
    showOriginal: "Show original",
    hideOriginal: "Hide original",
    transcript: "Transcript",
    followUp: (title: string) =>
      `New work order: ${title} · Goes to the planner’s queue`,
    confirmAll: "Confirm all",
    dismiss: "Dismiss and type instead",
    dismissing: "Dismissing…",
    dismissHelp: "Dismissing keeps the recording and photos.",
    drafting: (length: string | null, own: boolean) =>
      `Drafting from ${own ? "your" : "the"} ${length ? `${length} ` : ""}note…`,
    failed: (own: boolean) =>
      `Hum couldn’t draft from ${own ? "your" : "the"} note. Type the fields, or try again.`,
    tryAgain: "Try again",
    trying: "Trying again…",
    edit: (label: string) => `Edit ${label}`,
    done: "Done",
    cancel: "Cancel",
    leaveOut: "Leave out",
    followUpTitle: "Follow-up title",
    titleBlank: "Give the follow-up a title, or leave it out.",
    titleLong: "Keep the title under 200 characters.",
    confirmedToast: "Hum’s draft confirmed.",
    dismissedToast: "Draft dismissed. Type the fields instead.",
    /** Complete goes ahead while Hum drafts; Close waits (WO rules 10 and 11). */
    completeLine:
      "You can complete now. Close waits until the drafted fields are confirmed.",
    closeWaits: "It can’t close until the drafted fields are confirmed.",
    typeFields: "Type the fields",
    saveAndConfirm: "Save and confirm",
    saving: "Saving…",
    savedToast: "Close-out saved and confirmed.",
  },

  // Late after Close (P13, WO rule 18).
  late: {
    confirm: "Confirmed",
    confirm_for: "Confirmed for someone",
    confirm_draft: "AI draft confirmed",
    confirm_draft_for: "AI draft confirmed for someone",
    dismiss_draft: "AI draft dismissed",
    edit: "Changed",
  },
  lateWhen: (reason: string) =>
    reason === "cancelled"
      ? "after it was cancelled"
      : reason === "access_ended"
        ? "after their access ended"
        : "after it was closed",
  lateKept: "kept as recorded",
  lateOpen: "sent to the supervisor review queue",
  lateDecided: {
    accepted: "accepted in the supervisor review queue",
    noted: "kept as a note in the supervisor review queue",
    rejected: "rejected in the supervisor review queue",
  },

  // Refusals.
  refused: {
    work_order_closeout_incomplete:
      "Fill in the required close-out fields first.",
    work_order_closeout_unconfirmed:
      "The close-out needs confirming before this can move on.",
    work_order_closeout_changed:
      "The close-out changed while you were looking. Check it again, then confirm.",
    work_order_closeout_entry_invalid:
      "A choice is no longer on the site’s list. Pick again.",
    work_order_closeout_confirm_for_invalid:
      "That person isn’t on this work order, so you can’t confirm for them.",
    work_order_closeout_invalid: "Hum couldn’t read the close-out. Try again.",
    work_order_closeout_kept: "Hum couldn’t read the close-out. Try again.",
    work_order_closeout_draft_missing:
      "Hum has no draft for this work order. Type the fields instead.",
    work_order_closeout_draft_not_ready:
      "Hum is still drafting. Wait for the proposal, or type the fields.",
    work_order_closeout_draft_changed:
      "Hum’s draft changed while you were looking. Check it again, then confirm.",
    work_order_closeout_draft_decided:
      "Someone already confirmed or dismissed this draft.",
    work_order_closeout_draft_ai_off:
      "AI drafting is off at this site. Type the fields instead.",
    work_order_closeout_draft_invalid:
      "Hum couldn’t read the draft. Try again.",
    work_order_closeout_draft_kept:
      "Hum keeps every draft. Dismiss it instead.",
    work_order_closeout_draft_needs_person:
      "Only a person can confirm or dismiss a draft.",
  },
} as const;

function listOf(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}
