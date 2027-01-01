// Settings › Close-out (#162, DESIGN #151 Close-out row; b7-05 rows and lane).
import { t } from "@hum/i18n/web";

export const closeOutSettingsCopy = {
  title: t("web.close-out-settings-copy.closeOutSettingsCopy.title"),
  navLabel: t("web.close-out-settings-copy.closeOutSettingsCopy.navLabel"),
  navHelper: t("web.close-out-settings-copy.closeOutSettingsCopy.navHelper"),
  scope: (siteName: string) =>
    t("web.close-out-settings-copy.closeOutSettingsCopy.scope", { siteName }),
  workTypes: t("web.close-out-settings-copy.closeOutSettingsCopy.workTypes"),
  requiredHeading: t(
    "web.close-out-settings-copy.closeOutSettingsCopy.requiredHeading",
  ),
  requiredHelp: t(
    "web.close-out-settings-copy.closeOutSettingsCopy.requiredHelp",
  ),
  closeAutomatically: t(
    "web.close-out-settings-copy.closeOutSettingsCopy.closeAutomatically",
  ),
  closeAutomaticallyHelp: t(
    "web.close-out-settings-copy.closeOutSettingsCopy.closeAutomaticallyHelp",
  ),
  closeAutomaticallyLater: t(
    "web.close-out-settings-copy.closeOutSettingsCopy.closeAutomaticallyLater",
  ),
  humDefault: t("web.close-out-settings-copy.closeOutSettingsCopy.humDefault"),
  changed: t("web.close-out-settings-copy.closeOutSettingsCopy.changed"),
  reset: t("web.close-out-settings-copy.closeOutSettingsCopy.reset"),
  resetLabel: (type: string) =>
    t("web.close-out-settings-copy.closeOutSettingsCopy.resetLabel", { type }),
  listHeading: {
    problem: t(
      "web.close-out-settings-copy.closeOutSettingsCopy.listHeading.problem",
    ),
    cause: t(
      "web.close-out-settings-copy.closeOutSettingsCopy.listHeading.cause",
    ),
    remedy: t(
      "web.close-out-settings-copy.closeOutSettingsCopy.listHeading.remedy",
    ),
    component: t("web.failedComponent.list"),
  },
  listCount: (live: number, max: number) =>
    t("web.close-out-settings-copy.closeOutSettingsCopy.listCount", {
      value: live + 1,
      max,
    }),
  otherRow: t("web.close-out-settings-copy.closeOutSettingsCopy.otherRow"),
  otherHelp: t("web.close-out-settings-copy.closeOutSettingsCopy.otherHelp"),
  addLabel: {
    problem: t(
      "web.close-out-settings-copy.closeOutSettingsCopy.addLabel.problem",
    ),
    cause: t("web.close-out-settings-copy.closeOutSettingsCopy.addLabel.cause"),
    remedy: t(
      "web.close-out-settings-copy.closeOutSettingsCopy.addLabel.remedy",
    ),
    component: t("web.failedComponent.add"),
  },
  addPlaceholder: {
    problem: t(
      "web.close-out-settings-copy.closeOutSettingsCopy.addPlaceholder.problem",
    ),
    cause: t(
      "web.close-out-settings-copy.closeOutSettingsCopy.addPlaceholder.cause",
    ),
    remedy: t(
      "web.close-out-settings-copy.closeOutSettingsCopy.addPlaceholder.remedy",
    ),
    component: t("web.failedComponent.example"),
  },
  add: t("web.close-out-settings-copy.closeOutSettingsCopy.add"),
  listFull: (max: number) =>
    t("web.close-out-settings-copy.closeOutSettingsCopy.listFull", { max }),
  moveUp: (name: string) =>
    t("web.close-out-settings-copy.closeOutSettingsCopy.moveUp", { name }),
  moveDown: (name: string) =>
    t("web.close-out-settings-copy.closeOutSettingsCopy.moveDown", { name }),
  rename: t("web.close-out-settings-copy.closeOutSettingsCopy.rename"),
  renameLabel: (name: string) =>
    t("web.close-out-settings-copy.closeOutSettingsCopy.renameLabel", { name }),
  saveName: t("web.close-out-settings-copy.closeOutSettingsCopy.saveName"),
  cancelName: t("web.close-out-settings-copy.closeOutSettingsCopy.cancelName"),
  finishName: t("web.close-out-settings-copy.closeOutSettingsCopy.finishName"),
  retire: t("web.close-out-settings-copy.closeOutSettingsCopy.retire"),
  retireLabel: (name: string) =>
    t("web.close-out-settings-copy.closeOutSettingsCopy.retireLabel", { name }),
  restore: t("web.close-out-settings-copy.closeOutSettingsCopy.restore"),
  restoreLabel: (name: string) =>
    t("web.close-out-settings-copy.closeOutSettingsCopy.restoreLabel", {
      name,
    }),
  retiredNote: t(
    "web.close-out-settings-copy.closeOutSettingsCopy.retiredNote",
  ),
  save: t("web.close-out-settings-copy.closeOutSettingsCopy.save"),
  saving: t("web.close-out-settings-copy.closeOutSettingsCopy.saving"),
  discard: t("web.close-out-settings-copy.closeOutSettingsCopy.discard"),
  reload: t("web.close-out-settings-copy.closeOutSettingsCopy.reload"),
  savedToast: (siteName: string) =>
    t("web.close-out-settings-copy.closeOutSettingsCopy.savedToast", {
      siteName,
    }),
  loadingLabel: t(
    "web.close-out-settings-copy.closeOutSettingsCopy.loadingLabel",
  ),
  loadOfflineBody: t(
    "web.close-out-settings-copy.closeOutSettingsCopy.loadOfflineBody",
  ),
  loadFailedTitle: t(
    "web.close-out-settings-copy.closeOutSettingsCopy.loadFailedTitle",
  ),
  offlineNote: t(
    "web.close-out-settings-copy.closeOutSettingsCopy.offlineNote",
  ),
  staleError: t("web.close-out-settings-copy.closeOutSettingsCopy.staleError"),
  blankError: (list: string, type: string) =>
    t("web.close-out-settings-copy.closeOutSettingsCopy.blankError", {
      type,
      list,
    }),
  tooLongError: (list: string, type: string) =>
    t("web.close-out-settings-copy.closeOutSettingsCopy.tooLongError", {
      type,
      list,
    }),
  duplicateError: (list: string, type: string) =>
    t("web.close-out-settings-copy.closeOutSettingsCopy.duplicateError", {
      type,
      list,
    }),
  fullError: (list: string, type: string, max: number) =>
    t("web.close-out-settings-copy.closeOutSettingsCopy.fullError", {
      type,
      list,
      max,
    }),
  nameTakenError: t(
    "web.close-out-settings-copy.closeOutSettingsCopy.nameTakenError",
  ),
  /** The failed component list (#1725). */
  componentHelp: t("web.failedComponent.listHelp"),
  componentFull: (max: number) => t("web.failedComponent.listFull", { max }),
  componentBlank: t("web.failedComponent.listBlank"),
  componentLong: t("web.failedComponent.listLong"),
  componentDuplicate: t("web.failedComponent.listDuplicate"),
  unknownHelp: t("web.failedComponent.unknownHelp"),
  unknownTaken: (type: string) =>
    t("web.failedComponent.unknownTaken", { type }),
  keptError: t("web.close-out-settings-copy.closeOutSettingsCopy.keptError"),
  genericError: t(
    "web.close-out-settings-copy.closeOutSettingsCopy.genericError",
  ),
} as const;
