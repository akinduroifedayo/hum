// Close-out by hand on the web (#162; WO rules 10, 11, 18 and 23; DESIGN
// boards W1–W4, P12 and P13).
import { t } from "@hum/i18n/web";

export const closeOutCopy = {
  heading: t("web.close-out-copy.closeOutCopy.heading"),
  /** `Corrective needs problem, cause, remedy, parts used and time worked`. */
  needs: (type: string, fields: readonly string[]) =>
    fields.length === 0
      ? t("web.close-out-copy.closeOutCopy.needs", { type })
      : t("web.close-out-copy.closeOutCopy.needs.2", {
          type,
          listOf: listOf(fields),
        }),
  required: t("web.close-out-copy.closeOutCopy.required"),
  optional: t("web.close-out-copy.closeOutCopy.optional"),
  pickCount: (filled: number, of: number) =>
    t("web.close-out-copy.closeOutCopy.pickCount", { filled, of }),
  choose: t("web.close-out-copy.closeOutCopy.choose"),
  otherLabel: (field: string) =>
    t("web.close-out-copy.closeOutCopy.otherLabel", { field }),
  otherPlaceholder: t("web.close-out-copy.closeOutCopy.otherPlaceholder"),
  retiredOption: (name: string) =>
    t("web.close-out-copy.closeOutCopy.retiredOption", { name }),
  partsHelp: (siteCode: string) =>
    t("web.close-out-copy.closeOutCopy.partsHelp", { siteCode }),
  partName: t("web.close-out-copy.closeOutCopy.partName"),
  partNameLabel: (n: number) =>
    t("web.close-out-copy.closeOutCopy.partNameLabel", { n }),
  quantityLabel: (n: number) =>
    t("web.close-out-copy.closeOutCopy.quantityLabel", { n }),
  removePart: (name: string, n: number) =>
    name.trim()
      ? t("web.close-out-copy.closeOutCopy.removePart", { trim: name.trim() })
      : t("web.close-out-copy.closeOutCopy.removePart.2", { n }),
  addPart: t("web.close-out-copy.closeOutCopy.addPart"),
  noPartsUsed: t("web.close-out-copy.closeOutCopy.noPartsUsed"),
  checklist: t("web.close-out-copy.closeOutCopy.checklist"),
  noChecklist: t("web.close-out-copy.closeOutCopy.noChecklist"),
  /**
   * The work type requires Checklist and the work order has none (#400): a
   * Planner can add one, everyone else asks; also Hum's refusal.
   */
  needsChecklist: (type: string, mayAuthor: boolean) =>
    mayAuthor
      ? t("web.close-out-copy.closeOutCopy.needsChecklist", { type })
      : t("web.close-out-copy.closeOutCopy.needsChecklist.2", { type }),
  goToChecklist: t("web.close-out-copy.closeOutCopy.goToChecklist"),
  note: t("web.close-out-copy.closeOutCopy.note"),
  notePlaceholder: t("web.close-out-copy.closeOutCopy.notePlaceholder"),
  myTime: t("web.close-out-copy.closeOutCopy.myTime"),
  fromYourTimer: t("web.close-out-copy.closeOutCopy.fromYourTimer"),
  teamTime: t("web.close-out-copy.closeOutCopy.teamTime"),
  everyone: t("web.close-out-copy.closeOutCopy.everyone"),
  eachTimer: t("web.close-out-copy.closeOutCopy.eachTimer"),
  notEditable: t("web.close-out-copy.closeOutCopy.notEditable"),
  downtimeOn: (asset: string) =>
    t("web.close-out-copy.closeOutCopy.downtimeOn", { asset }),
  stoppedAndRestarted: t("web.close-out-copy.closeOutCopy.stoppedAndRestarted"),
  stillStopped: t("web.close-out-copy.closeOutCopy.stillStopped"),
  stillStoppedValue: t("web.close-out-copy.closeOutCopy.stillStoppedValue"),
  complete: t("web.close-out-copy.closeOutCopy.complete"),
  completing: t("web.close-out-copy.closeOutCopy.completing"),
  cancel: t("web.close-out-copy.closeOutCopy.cancel"),
  reviewer: (name: string) =>
    t("web.close-out-copy.closeOutCopy.reviewer", { name }),
  aSupervisor: t("web.close-out-copy.closeOutCopy.aSupervisor"),
  autoClose: (type: string) =>
    t("web.close-out-copy.closeOutCopy.autoClose", { type }),
  completed: (code: string) =>
    t("web.close-out-copy.closeOutCopy.completed", { code }),
  loadingLists: (site: string) =>
    t("web.close-out-copy.closeOutCopy.loadingLists", { site }),
  listsFailed: (site: string) =>
    t("web.close-out-copy.closeOutCopy.listsFailed", { site }),

  // Validation (#145-14, W3).
  needed: (n: number) =>
    n === 1
      ? t("web.close-out-copy.closeOutCopy.needed")
      : t("web.close-out-copy.closeOutCopy.needed.2", { n }),
  neededBody: (type: string, nouns: readonly string[]) =>
    nouns.length === 0
      ? t("web.close-out-copy.closeOutCopy.neededBody")
      : t("web.close-out-copy.closeOutCopy.neededBody.2", {
          type,
          listOf: listOf(nouns),
        }),
  goTo: (field: string) => t("web.close-out-copy.closeOutCopy.goTo", { field }),
  nouns: {
    problem: t("web.close-out-copy.closeOutCopy.nouns.problem"),
    cause: t("web.close-out-copy.closeOutCopy.nouns.cause"),
    remedy: t("web.close-out-copy.closeOutCopy.nouns.remedy"),
    time: t("web.close-out-copy.closeOutCopy.nouns.time"),
    parts: t("web.close-out-copy.closeOutCopy.nouns.parts"),
    checklist: t("web.close-out-copy.closeOutCopy.nouns.checklist"),
  },
  missingPick: (noun: string) =>
    t("web.close-out-copy.closeOutCopy.missingPick", { noun }),
  otherBlank: t("web.close-out-copy.closeOutCopy.otherBlank"),
  otherLong: t("web.close-out-copy.closeOutCopy.otherLong"),
  entryGone: t("web.close-out-copy.closeOutCopy.entryGone"),
  missingParts: t("web.close-out-copy.closeOutCopy.missingParts"),
  partBlank: t("web.close-out-copy.closeOutCopy.partBlank"),
  partLong: t("web.close-out-copy.closeOutCopy.partLong"),
  quantity: t("web.close-out-copy.closeOutCopy.quantity"),
  tooManyParts: t("web.close-out-copy.closeOutCopy.tooManyParts"),
  missingTime: t("web.close-out-copy.closeOutCopy.missingTime"),
  noteLong: t("web.close-out-copy.closeOutCopy.noteLong"),

  // No connection (W4, #145-36). The web never reads Queued.
  offlineBody: t("web.close-out-copy.closeOutCopy.offlineBody"),
  offlineTitle: t("web.close-out-copy.closeOutCopy.offlineTitle"),
  needsConnection: t("web.close-out-copy.closeOutCopy.needsConnection"),
  tryAgain: t("web.close-out-copy.closeOutCopy.tryAgain"),

  // Someone who can't edit (P12, #145-34).
  waitingFor: (name: string) =>
    t("web.close-out-copy.closeOutCopy.waitingFor", { name }),
  waitingForSomeone: t("web.close-out-copy.closeOutCopy.waitingForSomeone"),
  confirmFor: (first: string) =>
    t("web.close-out-copy.closeOutCopy.confirmFor", { first }),
  confirmForLine: (first: string) =>
    t("web.close-out-copy.closeOutCopy.confirmForLine", { first }),
  panelTitle: (name: string) =>
    t("web.close-out-copy.closeOutCopy.panelTitle", { name }),
  panelIntro: (first: string) =>
    t("web.close-out-copy.closeOutCopy.panelIntro", { first }),
  confirmingFor: t("web.close-out-copy.closeOutCopy.confirmingFor"),
  why: (first: string) => t("web.close-out-copy.closeOutCopy.why", { first }),
  reason: t("web.close-out-copy.closeOutCopy.reason"),
  reasonHelp: (first: string) =>
    t("web.close-out-copy.closeOutCopy.reasonHelp", { first }),
  reasonBlank: (first: string) =>
    t("web.close-out-copy.closeOutCopy.reasonBlank", { first }),
  reasonLong: t("web.close-out-copy.closeOutCopy.reasonLong"),
  recorded: (line: string) =>
    t("web.close-out-copy.closeOutCopy.recorded", { line }),
  confirmedForLine: (
    by: string,
    forName: string,
    reason: string,
    note: string | null,
  ) =>
    t("web.close-out-copy.closeOutCopy.confirmedForLine", {
      by,
      forName,
      reason,
      value: note ? `: ${note}` : "",
    }),
  confirmAllFor: (first: string) =>
    t("web.close-out-copy.closeOutCopy.confirmAllFor", { first }),
  confirming: t("web.close-out-copy.closeOutCopy.confirming"),
  confirmNeedsConnection: t(
    "web.close-out-copy.closeOutCopy.confirmNeedsConnection",
  ),
  confirmedToast: (name: string) =>
    t("web.close-out-copy.closeOutCopy.confirmedToast", { name }),
  confirmedBy: (name: string, at: string) =>
    t("web.close-out-copy.closeOutCopy.confirmedBy", { name, at }),
  notConfirmed: t("web.close-out-copy.closeOutCopy.notConfirmed"),
  someone: t("web.close-out-copy.closeOutCopy.someone"),
  confirmOwn: t("web.close-out-copy.closeOutCopy.confirmOwn"),
  confirmedOwnToast: t("web.close-out-copy.closeOutCopy.confirmedOwnToast"),
  notGiven: t("web.close-out-copy.closeOutCopy.notGiven"),
  partLine: (name: string, quantity: number) => `${name} × ${quantity}`,

  // Late after Close (P13, WO rule 18).
  late: {
    confirm: t("web.close-out-copy.closeOutCopy.late.confirm"),
    confirm_for: t("web.close-out-copy.closeOutCopy.late.confirm_for"),
    confirm_draft: t("web.close-out-copy.closeOutCopy.late.confirm_draft"),
    confirm_draft_for: t(
      "web.close-out-copy.closeOutCopy.late.confirm_draft_for",
    ),
    dismiss_draft: t("web.close-out-copy.closeOutCopy.late.dismiss_draft"),
    edit: t("web.close-out-copy.closeOutCopy.late.edit"),
  },
  lateWhen: (reason: string) =>
    reason === "cancelled"
      ? t("web.close-out-copy.closeOutCopy.lateWhen")
      : reason === "access_ended"
        ? t("web.close-out-copy.closeOutCopy.lateWhen.2")
        : t("web.close-out-copy.closeOutCopy.lateWhen.3"),
  lateKept: t("web.close-out-copy.closeOutCopy.lateKept"),
  lateOpen: t("web.close-out-copy.closeOutCopy.lateOpen"),
  lateDecided: {
    accepted: t("web.close-out-copy.closeOutCopy.lateDecided.accepted"),
    noted: t("web.close-out-copy.closeOutCopy.lateDecided.noted"),
    rejected: t("web.close-out-copy.closeOutCopy.lateDecided.rejected"),
  },

  // Refusals.
  refused: {
    work_order_closeout_incomplete: t(
      "web.close-out-copy.closeOutCopy.refused.work_order_closeout_incomplete",
    ),
    work_order_closeout_unconfirmed: t(
      "web.close-out-copy.closeOutCopy.refused.work_order_closeout_unconfirmed",
    ),
    work_order_closeout_changed: t(
      "web.close-out-copy.closeOutCopy.refused.work_order_closeout_changed",
    ),
    work_order_closeout_entry_invalid: t(
      "web.close-out-copy.closeOutCopy.refused.work_order_closeout_entry_invalid",
    ),
    work_order_closeout_confirm_for_invalid: t(
      "web.close-out-copy.closeOutCopy.refused.work_order_closeout_confirm_for_invalid",
    ),
    work_order_closeout_invalid: t(
      "web.close-out-copy.closeOutCopy.refused.work_order_closeout_invalid",
    ),
    work_order_closeout_kept: t(
      "web.close-out-copy.closeOutCopy.refused.work_order_closeout_kept",
    ),
  },
} as const;

function listOf(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return t("web.close-out-copy.listOf", {
    join: items.slice(0, -1).join(", "),
    at: String(items.at(-1)),
  });
}
