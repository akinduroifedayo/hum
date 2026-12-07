import { t } from "@hum/i18n/mobile";
import type { FlagStatus } from "@hum/session";
import type { FlagProblem } from "./store.ts";

/**
 * Every word the phone shows for equipment flags (DESIGN.md, Equipment
 * Flags #97). "Equipment" appears only in the flag's own phrases.
 */
export const flagCopy = {
  flagEquipment: t("mobile.flags.copy.flagCopy.flagEquipment"),
  flagNotInHum: t("mobile.flags.copy.flagCopy.flagNotInHum"),
  flagQuery: (query: string) =>
    t("mobile.flags.copy.flagCopy.flagQuery", { query }),
  noHitsOffer: t("mobile.flags.copy.flagCopy.noHitsOffer"),
  noHitsOfferHandler: t("mobile.flags.copy.flagCopy.noHitsOfferHandler"),

  toHandle: t("mobile.flags.copy.flagCopy.toHandle"),
  yours: t("mobile.flags.copy.flagCopy.yours"),
  status: {
    waiting: t("mobile.flags.copy.flagCopy.status.waiting"),
    added: t("mobile.flags.copy.flagCopy.status.added"),
    dismissed: t("mobile.flags.copy.flagCopy.status.dismissed"),
  } as Record<FlagStatus, string>,
  waitingGroup: (n: number) =>
    t("mobile.flags.copy.flagCopy.waitingGroup", { n }),
  handledGroup: (n: number) =>
    t("mobile.flags.copy.flagCopy.handledGroup", { n }),
  showHandled: t("mobile.flags.copy.flagCopy.showHandled"),
  showWaiting: t("mobile.flags.copy.flagCopy.showWaiting"),
  rowLine: (location: string, when: string) => `${location} · ${when}`,
  handlerLine: (location: string, who: string, when: string) =>
    `${location} · ${who} · ${when}`,
  emptyTitle: t("mobile.flags.copy.flagCopy.emptyTitle"),
  emptyBody: t("mobile.flags.copy.flagCopy.emptyBody"),
  emptyYours: t("mobile.flags.copy.flagCopy.emptyYours"),
  back: t("mobile.flags.copy.flagCopy.back"),
  close: t("mobile.flags.copy.flagCopy.close"),

  formTitle: t("mobile.flags.copy.flagCopy.formTitle"),
  editTitle: t("mobile.flags.copy.flagCopy.editTitle"),
  formIntro: (site: string) =>
    t("mobile.flags.copy.flagCopy.formIntro", { site }),
  editIntro: t("mobile.flags.copy.flagCopy.editIntro"),
  name: t("mobile.flags.copy.flagCopy.name"),
  nameHelp: t("mobile.flags.copy.flagCopy.nameHelp"),
  location: t("mobile.flags.copy.flagCopy.location"),
  whereIsIt: t("mobile.flags.copy.flagCopy.whereIsIt"),
  useLocation: (name?: string) =>
    name
      ? t("mobile.flags.copy.flagCopy.useLocation", { name })
      : t("mobile.flags.copy.flagCopy.useLocation.2"),
  scanLocation: t("mobile.flags.copy.flagCopy.scanLocation"),
  scanNotLocation: (site: string) =>
    t("mobile.flags.copy.flagCopy.scanNotLocation", { site }),
  near: t("mobile.flags.copy.flagCopy.near"),
  nearDetail: t("mobile.flags.copy.flagCopy.nearDetail"),
  nearNone: t("mobile.flags.copy.flagCopy.nearNone"),
  nearFooter: (asset: string) =>
    t("mobile.flags.copy.flagCopy.nearFooter", { asset }),
  photo: t("mobile.flags.copy.flagCopy.photo"),
  takePhoto: t("mobile.flags.copy.flagCopy.takePhoto"),
  retake: t("mobile.flags.copy.flagCopy.retake"),
  removePhoto: t("mobile.flags.copy.flagCopy.removePhoto"),
  shoot: t("mobile.flags.copy.flagCopy.shoot"),
  cameraDenied: t("mobile.flags.copy.flagCopy.cameraDenied"),
  openSettings: t("mobile.flags.copy.flagCopy.openSettings"),
  note: t("mobile.flags.copy.flagCopy.note"),
  noteDetail: t("mobile.flags.copy.flagCopy.noteDetail"),
  submit: t("mobile.flags.copy.flagCopy.submit"),
  saveChanges: t("mobile.flags.copy.flagCopy.saveChanges"),
  cancel: t("mobile.flags.copy.flagCopy.cancel"),
  footnote: t("mobile.flags.copy.flagCopy.footnote"),
  savedTitle: t("mobile.flags.copy.flagCopy.savedTitle"),
  savedOffline: t("mobile.flags.copy.flagCopy.savedOffline"),
  edited: t("mobile.flags.copy.flagCopy.edited"),
  view: t("mobile.flags.copy.flagCopy.view"),

  tipBody: (asset: string, location: string) =>
    t("mobile.flags.copy.flagCopy.tipBody", { asset, asset2: asset, location }),

  youFlagged: (date: string) =>
    t("mobile.flags.copy.flagCopy.youFlagged", { date }),
  whatYouSent: t("mobile.flags.copy.flagCopy.whatYouSent"),
  whatRaiserSent: (name: string) =>
    t("mobile.flags.copy.flagCopy.whatRaiserSent", { name }),
  whyDismissed: t("mobile.flags.copy.flagCopy.whyDismissed"),
  withdrawnBy: (name: string) =>
    t("mobile.flags.copy.flagCopy.withdrawnBy", { name }),
  addedAs: (asset: string) =>
    t("mobile.flags.copy.flagCopy.addedAs", { asset }),
  kept: t("mobile.flags.copy.flagCopy.kept"),
  editFlag: t("mobile.flags.copy.flagCopy.editFlag"),
  withdrawFlag: t("mobile.flags.copy.flagCopy.withdrawFlag"),
  changeHint: t("mobile.flags.copy.flagCopy.changeHint"),
  withdrawTitle: t("mobile.flags.copy.flagCopy.withdrawTitle"),
  withdrawBody: t("mobile.flags.copy.flagCopy.withdrawBody"),
  withdraw: t("mobile.flags.copy.flagCopy.withdraw"),

  addFromFlag: t("mobile.flags.copy.flagCopy.addFromFlag"),
  attach: t("mobile.flags.copy.flagCopy.attach"),
  dismissWithReason: t("mobile.flags.copy.flagCopy.dismissWithReason"),
  wherePut: (name: string) =>
    t("mobile.flags.copy.flagCopy.wherePut", { name }),
  parent: t("mobile.flags.copy.flagCopy.parent"),
  parentNone: t("mobile.flags.copy.flagCopy.parentNone"),
  parentFromFlag: t("mobile.flags.copy.flagCopy.parentFromFlag"),
  codeNext: t("mobile.flags.copy.flagCopy.codeNext"),
  addSummary: (note: string | null, name: string, when: string) =>
    [note ? `“${note}”` : null, name, when].filter(Boolean).join(" · "),
  keepPhoto: t("mobile.flags.copy.flagCopy.keepPhoto"),
  addNote: t("mobile.flags.copy.flagCopy.addNote"),
  addFooter: (name: string) =>
    t("mobile.flags.copy.flagCopy.addFooter", { name }),
  addAsset: t("mobile.flags.copy.flagCopy.addAsset"),

  dismissTitle: t("mobile.flags.copy.flagCopy.dismissTitle"),
  dismissBody: (name: string) =>
    t("mobile.flags.copy.flagCopy.dismissBody", { name }),
  reason: t("mobile.flags.copy.flagCopy.reason"),
  reasonPlaceholder: t("mobile.flags.copy.flagCopy.reasonPlaceholder"),
  dismissFlag: t("mobile.flags.copy.flagCopy.dismissFlag"),

  attachSearch: (site: string) =>
    t("mobile.flags.copy.flagCopy.attachSearch", { site }),
  attachHere: (location: string, name: string, n: number) =>
    t("mobile.flags.copy.flagCopy.attachHere", { location, name, n }),
  attachElsewhere: (site: string, n: number) =>
    t("mobile.flags.copy.flagCopy.attachElsewhere", { site, n }),
  attachedAssetOrigin: (name: string, date: string) =>
    t("mobile.flags.copy.flagCopy.attachedAssetOrigin", { date, name }),
  attachNone: t("mobile.flags.copy.flagCopy.attachNone"),
  attachNote: t("mobile.flags.copy.flagCopy.attachNote"),
  attachTo: (code: string | null) =>
    t("mobile.flags.copy.flagCopy.attachTo.2", {
      value: code ?? t("mobile.flags.copy.flagCopy.attachTo"),
    }),

  needsReview: t("mobile.flags.copy.flagCopy.needsReview"),
  refusedTitle: t("mobile.flags.copy.flagCopy.refusedTitle"),
  refusedBody: (name: string, what: string, when: string) =>
    t("mobile.flags.copy.flagCopy.refusedBody", { name, what, when }),
  refusedWhat: (status: FlagStatus) =>
    status === "added"
      ? t("mobile.flags.copy.flagCopy.refusedWhat")
      : status === "dismissed"
        ? t("mobile.flags.copy.flagCopy.refusedWhat.2")
        : t("mobile.flags.copy.flagCopy.refusedWhat.3"),
  refusedNotAllowed: t("mobile.flags.copy.flagCopy.refusedNotAllowed"),
  refusedAssetStays: t("mobile.flags.copy.flagCopy.refusedAssetStays"),
  attachThis: (code: string | null) =>
    t("mobile.flags.copy.flagCopy.attachThis.2", {
      value: code ?? t("mobile.flags.copy.flagCopy.attachThis"),
    }),
  leaveIt: t("mobile.flags.copy.flagCopy.leaveIt"),
  photoAlt: (name: string) =>
    t("mobile.flags.copy.flagCopy.photoAlt", { name }),

  assetFlags: t("mobile.flags.copy.flagCopy.assetFlags"),
  assetFlagLine: (name: string, addedNew: boolean) =>
    addedNew
      ? t("mobile.flags.copy.flagCopy.assetFlagLine", { name })
      : t("mobile.flags.copy.flagCopy.assetFlagLine.2", { name }),
  keptPhotoAlt: t("mobile.flags.copy.flagCopy.keptPhotoAlt"),
};

/** What a person reads when the phone can't queue their change. */
export function flagProblemText(
  problem: FlagProblem,
  raiser = t("mobile.flags.copy.flagProblemText"),
): string {
  switch (problem) {
    case "name_blank":
      return t("mobile.flags.copy.flagProblemText.2");
    case "name_too_long":
      return t("mobile.flags.copy.flagProblemText.3");
    case "note_too_long":
      return t("mobile.flags.copy.flagProblemText.4");
    case "reason_blank":
      return t("mobile.flags.copy.flagProblemText.5", { raiser });
    case "reason_too_long":
      return t("mobile.flags.copy.flagProblemText.6");
    case "flag_place_missing":
      return t("mobile.flags.copy.flagProblemText.7");
    case "flag_handled":
      return t("mobile.flags.copy.flagProblemText.8");
    default:
      return t("mobile.flags.copy.flagProblemText.9");
  }
}
