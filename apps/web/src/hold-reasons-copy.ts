import { t } from "@hum/i18n/web";
export const holdReasonsCopy = {
  title: t("web.hold-reasons-copy.holdReasonsCopy.title"),
  navLabel: t("web.hold-reasons-copy.holdReasonsCopy.navLabel"),
  navHelper: t("web.hold-reasons-copy.holdReasonsCopy.navHelper"),
  scope: (siteName: string) =>
    t("web.hold-reasons-copy.holdReasonsCopy.scope", { siteName }),
  addLabel: t("web.hold-reasons-copy.holdReasonsCopy.addLabel"),
  addPlaceholder: t("web.hold-reasons-copy.holdReasonsCopy.addPlaceholder"),
  addButton: t("web.hold-reasons-copy.holdReasonsCopy.addButton"),
  iconLegend: t("web.hold-reasons-copy.holdReasonsCopy.iconLegend"),
  iconLabels: {
    hold: t("web.hold-reasons-copy.holdReasonsCopy.iconLabels.hold"),
    part: t("web.hold-reasons-copy.holdReasonsCopy.iconLabels.part"),
    "machine-access": t(
      "web.hold-reasons-copy.holdReasonsCopy.iconLabels.machine-access",
    ),
    vendor: t("web.hold-reasons-copy.holdReasonsCopy.iconLabels.vendor"),
    approval: t("web.hold-reasons-copy.holdReasonsCopy.iconLabels.approval"),
    information: t(
      "web.hold-reasons-copy.holdReasonsCopy.iconLabels.information",
    ),
  },
  activeHeading: t("web.hold-reasons-copy.holdReasonsCopy.activeHeading"),
  retiredHeading: t("web.hold-reasons-copy.holdReasonsCopy.retiredHeading"),
  retiredNote: t("web.hold-reasons-copy.holdReasonsCopy.retiredNote"),
  usedCount: (n: number) =>
    n === 0
      ? t("web.hold-reasons-copy.holdReasonsCopy.usedCount")
      : n === 1
        ? t("web.hold-reasons-copy.holdReasonsCopy.usedCount.2")
        : t("web.hold-reasons-copy.holdReasonsCopy.usedCount.3", { n }),
  rename: t("web.hold-reasons-copy.holdReasonsCopy.rename"),
  renameLabel: (name: string) =>
    t("web.hold-reasons-copy.holdReasonsCopy.renameLabel", { name }),
  saveName: t("web.hold-reasons-copy.holdReasonsCopy.saveName"),
  cancelName: t("web.hold-reasons-copy.holdReasonsCopy.cancelName"),
  retire: t("web.hold-reasons-copy.holdReasonsCopy.retire"),
  restore: t("web.hold-reasons-copy.holdReasonsCopy.restore"),
  moveUp: (name: string) =>
    t("web.hold-reasons-copy.holdReasonsCopy.moveUp", { name }),
  moveDown: (name: string) =>
    t("web.hold-reasons-copy.holdReasonsCopy.moveDown", { name }),
  save: t("web.hold-reasons-copy.holdReasonsCopy.save"),
  saving: t("web.hold-reasons-copy.holdReasonsCopy.saving"),
  discard: t("web.hold-reasons-copy.holdReasonsCopy.discard"),
  savedToast: (siteName: string) =>
    t("web.hold-reasons-copy.holdReasonsCopy.savedToast", { siteName }),
  loadingLabel: t("web.hold-reasons-copy.holdReasonsCopy.loadingLabel"),
  loadOfflineBody: t("web.hold-reasons-copy.holdReasonsCopy.loadOfflineBody"),
  loadFailedTitle: t("web.hold-reasons-copy.holdReasonsCopy.loadFailedTitle"),
  loadFailedBody: t("web.hold-reasons-copy.holdReasonsCopy.loadFailedBody"),
  offlineNote: t("web.hold-reasons-copy.holdReasonsCopy.offlineNote"),
  staleError: t("web.hold-reasons-copy.holdReasonsCopy.staleError"),
  reload: t("web.hold-reasons-copy.holdReasonsCopy.reload"),
  blankError: t("web.hold-reasons-copy.holdReasonsCopy.blankError"),
  tooLongError: t("web.hold-reasons-copy.holdReasonsCopy.tooLongError"),
  duplicateError: t("web.hold-reasons-copy.holdReasonsCopy.duplicateError"),
  noneLiveError: t("web.hold-reasons-copy.holdReasonsCopy.noneLiveError"),
  genericError: t("web.hold-reasons-copy.holdReasonsCopy.genericError"),
  unsavedTitle: t("web.hold-reasons-copy.holdReasonsCopy.unsavedTitle"),
  unsavedBody: t("web.hold-reasons-copy.holdReasonsCopy.unsavedBody"),
  keepEditing: t("web.hold-reasons-copy.holdReasonsCopy.keepEditing"),
  discardAndLeave: t("web.hold-reasons-copy.holdReasonsCopy.discardAndLeave"),
} as const;
