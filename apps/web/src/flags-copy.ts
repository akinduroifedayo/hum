import { t } from "@hum/i18n/web";
import type { FlagError, FlagStatus } from "@hum/session";

/**
 * Every word the web shows for equipment flags (DESIGN.md, Equipment Flags
 * #97). "Equipment" appears only in the flag's own phrases.
 */
export const flagsCopy = {
  flagEquipment: t("web.flags-copy.flagsCopy.flagEquipment"),
  flagHere: t("web.flags-copy.flagsCopy.flagHere"),
  flagNotInHum: t("web.flags-copy.flagsCopy.flagNotInHum"),
  flagQuery: (query: string) =>
    t("web.flags-copy.flagsCopy.flagQuery", { query }),
  noHitsOffer: t("web.flags-copy.flagsCopy.noHitsOffer"),
  noHitsOfferHandler: t("web.flags-copy.flagsCopy.noHitsOfferHandler"),

  toHandle: t("web.flags-copy.flagsCopy.toHandle"),
  yours: t("web.flags-copy.flagsCopy.yours"),
  status: {
    waiting: t("web.flags-copy.flagsCopy.status.waiting"),
    added: t("web.flags-copy.flagsCopy.status.added"),
    dismissed: t("web.flags-copy.flagsCopy.status.dismissed"),
  } as Record<FlagStatus, string>,
  statusChip: (status: "waiting" | "all") =>
    status === "waiting"
      ? t("web.flags-copy.flagsCopy.statusChip")
      : t("web.flags-copy.flagsCopy.statusChip.2"),
  locationChip: (name: string | null) =>
    t("web.flags-copy.flagsCopy.locationChip.2", {
      value: name ?? t("web.flags-copy.flagsCopy.locationChip"),
    }),
  showHandled: t("web.flags-copy.flagsCopy.showHandled"),
  waitingGroup: (n: number) =>
    t("web.flags-copy.flagsCopy.waitingGroup", { n }),
  handledGroup: (n: number) =>
    t("web.flags-copy.flagsCopy.handledGroup", { n }),
  columns: {
    name: t("web.flags-copy.flagsCopy.columns.name"),
    location: t("web.flags-copy.flagsCopy.columns.location"),
    by: t("web.flags-copy.flagsCopy.columns.by"),
    when: t("web.flags-copy.flagsCopy.columns.when"),
    photo: t("web.flags-copy.flagsCopy.columns.photo"),
    status: t("web.flags-copy.flagsCopy.columns.status"),
  },
  emptyTitle: t("web.flags-copy.flagsCopy.emptyTitle"),
  emptyBody: t("web.flags-copy.flagsCopy.emptyBody"),
  emptyYours: t("web.flags-copy.flagsCopy.emptyYours"),
  emptyYoursBody: t("web.flags-copy.flagsCopy.emptyYoursBody"),
  noFilterMatches: t("web.flags-copy.flagsCopy.noFilterMatches"),
  /** Filtered to nothing's hint: the two chips' own words, as they read. */
  filterHint: (status: "waiting" | "all", place: string | null): string =>
    [flagsCopy.statusChip(status), flagsCopy.locationChip(place)].join(" · "),
  clearFilters: t("web.work-orders-copy.workOrdersCopy.clearFilters"),
  loadFailedTitle: t("web.flags-copy.flagsCopy.loadFailedTitle"),
  loadOfflineBody: t("web.flags-copy.flagsCopy.loadOfflineBody"),
  tryAgain: t("web.flags-copy.flagsCopy.tryAgain"),

  formTitle: t("web.flags-copy.flagsCopy.formTitle"),
  editTitle: t("web.flags-copy.flagsCopy.editTitle"),
  formIntro: (site: string) =>
    t("web.flags-copy.flagsCopy.formIntro", { site }),
  editIntro: t("web.flags-copy.flagsCopy.editIntro"),
  name: t("web.flags-copy.flagsCopy.name"),
  nameHelp: t("web.flags-copy.flagsCopy.nameHelp"),
  nameBlank: t("web.flags-copy.flagsCopy.nameBlank"),
  nameLong: t("web.flags-copy.flagsCopy.nameLong"),
  location: t("web.flags-copy.flagsCopy.location"),
  near: t("web.flags-copy.flagsCopy.near"),
  nearAsset: t("web.flags-copy.flagsCopy.nearAsset"),
  nearNone: t("web.flags-copy.flagsCopy.nearNone"),
  photo: t("web.flags-copy.flagsCopy.photo"),
  takePhoto: t("web.flags-copy.flagsCopy.takePhoto"),
  retake: t("web.flags-copy.flagsCopy.retake"),
  removePhoto: t("web.flags-copy.flagsCopy.removePhoto"),
  photoBad: t("web.flags-copy.flagsCopy.photoBad"),
  note: t("web.flags-copy.flagsCopy.note"),
  noteLong: t("web.flags-copy.flagsCopy.noteLong"),
  submit: t("web.flags-copy.flagsCopy.submit"),
  saveChanges: t("web.flags-copy.flagsCopy.saveChanges"),
  saving: t("web.flags-copy.flagsCopy.saving"),
  cancel: t("web.flags-copy.flagsCopy.cancel"),
  raised: t("web.flags-copy.flagsCopy.raised"),
  edited: t("web.flags-copy.flagsCopy.edited"),

  youFlagged: (date: string) =>
    t("web.flags-copy.flagsCopy.youFlagged", { date }),
  you: t("web.flags-copy.flagsCopy.you"),
  noteDetail: t("web.flags-copy.flagsCopy.noteDetail"),
  whatYouSent: t("web.flags-copy.flagsCopy.whatYouSent"),
  whyDismissed: t("web.flags-copy.flagsCopy.whyDismissed"),
  handledLine: (name: string, role: string | null, when: string) =>
    [name, role, when].filter(Boolean).join(" · "),
  withdrawnBy: (name: string) =>
    t("web.flags-copy.flagsCopy.withdrawnBy", { name }),
  addedAs: (code: string | null, name: string) =>
    t("web.flags-copy.flagsCopy.addedAs", {
      join: [code, name].filter(Boolean).join(" "),
    }),
  kept: t("web.flags-copy.flagsCopy.kept"),
  editFlag: t("web.flags-copy.flagsCopy.editFlag"),
  withdrawFlag: t("web.flags-copy.flagsCopy.withdrawFlag"),
  changeHint: t("web.flags-copy.flagsCopy.changeHint"),
  withdrawTitle: t("web.flags-copy.flagsCopy.withdrawTitle"),
  withdrawBody: t("web.flags-copy.flagsCopy.withdrawBody"),
  withdraw: t("web.flags-copy.flagsCopy.withdraw"),
  withdrawn: t("web.flags-copy.flagsCopy.withdrawn"),

  addFromFlag: t("web.flags-copy.flagsCopy.addFromFlag"),
  attach: t("web.flags-copy.flagsCopy.attach"),
  dismissWithReason: t("web.flags-copy.flagsCopy.dismissWithReason"),
  addTitle: t("web.flags-copy.flagsCopy.addTitle"),
  wherePut: (name: string) => t("web.flags-copy.flagsCopy.wherePut", { name }),
  parent: t("web.flags-copy.flagsCopy.parent"),
  parentNone: t("web.flags-copy.flagsCopy.parentNone"),
  parentFromFlag: t("web.flags-copy.flagsCopy.parentFromFlag"),
  addSummary: (note: string | null, name: string, when: string) =>
    [note ? `“${note}”` : null, name, when].filter(Boolean).join(" · "),
  keepPhoto: t("web.flags-copy.flagsCopy.keepPhoto"),
  addNote: t("web.flags-copy.flagsCopy.addNote"),
  addFooter: (name: string) =>
    t("web.flags-copy.flagsCopy.addFooter", { name }),
  addAsset: t("web.flags-copy.flagsCopy.addAsset"),
  added: t("web.flags-copy.flagsCopy.added"),

  dismissTitle: t("web.flags-copy.flagsCopy.dismissTitle"),
  dismissBody: (name: string) =>
    t("web.flags-copy.flagsCopy.dismissBody", { name }),
  reason: t("web.flags-copy.flagsCopy.reason"),
  reasonPlaceholder: t("web.flags-copy.flagsCopy.reasonPlaceholder"),
  reasonBlank: (name: string) =>
    t("web.flags-copy.flagsCopy.reasonBlank", { name }),
  reasonLong: t("web.flags-copy.flagsCopy.reasonLong"),
  dismissFlag: t("web.flags-copy.flagsCopy.dismissFlag"),
  dismissed: t("web.flags-copy.flagsCopy.dismissed"),

  attachTitle: t("web.flags-copy.flagsCopy.attachTitle"),
  attachSearch: (site: string) =>
    t("web.flags-copy.flagsCopy.attachSearch", { site }),
  attachHere: (location: string, name: string, n: number) =>
    t("web.flags-copy.flagsCopy.attachHere", { location, name, n }),
  attachElsewhere: (site: string, n: number) =>
    t("web.flags-copy.flagsCopy.attachElsewhere", { site, n }),
  attachedAssetOrigin: (name: string, date: string) =>
    t("web.flags-copy.flagsCopy.attachedAssetOrigin", { date, name }),
  attachNote: t("web.flags-copy.flagsCopy.attachNote"),
  attachTo: (code: string | null) =>
    t("web.flags-copy.flagsCopy.attachTo.2", {
      value: code ?? t("web.flags-copy.flagsCopy.attachTo"),
    }),
  attachNone: t("web.flags-copy.flagsCopy.attachNone"),
  attached: t("web.flags-copy.flagsCopy.attached"),

  needsReview: t("web.flags-copy.flagsCopy.needsReview"),
  refusedTitle: t("web.flags-copy.flagsCopy.refusedTitle"),
  refusedBody: (name: string, what: string, when: string) =>
    t("web.flags-copy.flagsCopy.refusedBody", { name, what, when }),
  refusedWhat: {
    added: t("web.flags-copy.flagsCopy.refusedWhat.added"),
    dismissed: t("web.flags-copy.flagsCopy.refusedWhat.dismissed"),
  } as Record<"added" | "dismissed", string>,
  refusedAsset: (asset: string) =>
    t("web.flags-copy.flagsCopy.refusedAsset", { asset }),
  refusedAssetStays: t("web.flags-copy.flagsCopy.refusedAssetStays"),
  attachThis: (code: string | null) =>
    t("web.flags-copy.flagsCopy.attachThis.2", {
      value: code ?? t("web.flags-copy.flagsCopy.attachThis"),
    }),
  leaveIt: t("web.flags-copy.flagsCopy.leaveIt"),

  assetFlags: t("web.flags-copy.flagsCopy.assetFlags"),
  assetFlagLine: (name: string, addedNew: boolean) =>
    addedNew
      ? t("web.flags-copy.flagsCopy.assetFlagLine", { name })
      : t("web.flags-copy.flagsCopy.assetFlagLine.2", { name }),
  photoAlt: (name: string) => t("web.flags-copy.flagsCopy.photoAlt", { name }),
  keptPhotoAlt: t("web.flags-copy.flagsCopy.keptPhotoAlt"),
  noConnection: t("web.flags-copy.flagsCopy.noConnection"),
};

/** What a person reads when a flag call fails. */
export function flagErrorText(
  error: FlagError | { error: "no_connection" } | { error: "server_error" },
  raiser = t("web.flags-copy.flagErrorText"),
): string {
  switch (error.error) {
    case "no_connection":
      return flagsCopy.noConnection;
    case "invalid":
      if (error.field === "name")
        return error.problem === "blank"
          ? flagsCopy.nameBlank
          : flagsCopy.nameLong;
      if (error.field === "reason")
        return error.problem === "blank"
          ? flagsCopy.reasonBlank(raiser)
          : flagsCopy.reasonLong;
      if (error.field === "note") return flagsCopy.noteLong;
      return flagsCopy.photoBad;
    case "flag_handled":
    case "flag_not_dismissed":
    case "flag_withdrawn":
      return t("web.flags-copy.flagErrorText.2");
    case "flag_location_missing":
      return t("web.flags-copy.flagErrorText.3");
    case "flag_asset_missing":
      return t("web.flags-copy.flagErrorText.4");
    case "flag_photo_invalid":
      return flagsCopy.photoBad;
    default:
      return t("web.flags-copy.flagErrorText.5");
  }
}
