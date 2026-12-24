import { t } from "@hum/i18n/mobile";

export const fitCopy = {
  heading: t("mobile.parts.fitCopy.heading"),
  loading: t("mobile.parts.fitCopy.loading"),
  technicalDocuments: t("mobile.parts.fitCopy.technicalDocuments"),
  emptyTitle: t("mobile.parts.fitCopy.emptyTitle"),
  emptyAssetBody: t("mobile.parts.fitCopy.emptyAssetBody"),
  emptyTypeBody: t("mobile.parts.fitCopy.emptyTypeBody"),
  add: t("mobile.parts.fitCopy.add"),
  addTitle: t("mobile.parts.fitCopy.addTitle"),
  addTypeHint: t("mobile.parts.fitCopy.addTypeHint"),
  sourceAsset: t("mobile.parts.fitCopy.sourceAsset"),
  sourceType: (typeName: string | null | undefined) =>
    typeName
      ? t("mobile.parts.fitCopy.sourceType", { typeName })
      : t("mobile.parts.fitCopy.sourceTypeFallback"),
  availableLine: (count: number, unit: string) =>
    t("mobile.parts.fitCopy.availableLine", { countText: count, unit }),
  noteAsset: (note: string) => t("mobile.parts.fitCopy.noteAsset", { note }),
  noteType: (typeName: string | null | undefined, note: string) =>
    typeName
      ? t("mobile.parts.fitCopy.noteType", { typeName, note })
      : t("mobile.parts.fitCopy.noteTypeFallback", { note }),
  noteLabel: t("mobile.parts.fitCopy.noteLabel"),
  notePlaceholder: t("mobile.parts.fitCopy.notePlaceholder"),
  removeFromAsset: t("mobile.parts.fitCopy.removeFromAsset"),
  removeFromType: (typeName: string) =>
    t("mobile.parts.fitCopy.removeFromType", { typeName }),
  removing: t("mobile.parts.fitCopy.removing"),
  link: t("mobile.parts.fitCopy.link"),
  linking: t("mobile.parts.fitCopy.linking"),
  choosePart: t("mobile.parts.fitCopy.choosePart"),
  chooseSharedPart: t("mobile.parts.fitCopy.chooseSharedPart"),
  alreadyLinked: t("mobile.parts.fitCopy.alreadyLinked"),
  assetRetired: t("mobile.parts.fitCopy.assetRetired"),
  roleRefused: t("mobile.parts.fitCopy.roleRefused"),
  offlineEditBlocked: t("mobile.parts.fitCopy.offlineEditBlocked"),
  offlineCached: t("mobile.parts.fitCopy.offlineCached"),
  connectionNeeded: t("mobile.parts.fitCopy.connectionNeeded"),
  offlineUnavailableBody: t("mobile.parts.fitCopy.offlineUnavailableBody"),
  loadFailedTitle: t("mobile.parts.fitCopy.loadFailedTitle"),
  loadFailedBody: t("mobile.parts.fitCopy.loadFailedBody"),
  removeFailed: t("mobile.parts.fitCopy.removeFailed"),
  searchFailed: t("mobile.parts.fitCopy.searchFailed"),
  onThisPhone: t("mobile.parts.fitCopy.onThisPhone"),
  savingCopy: (percent: number) =>
    t("mobile.parts.fitCopy.savingCopy", { percent }),
  documentsCount: (count: number) =>
    t("mobile.parts.fitCopy.documentsCount", { count }),
  openPartHint: t("mobile.parts.fitCopy.openPartHint"),
  backTo: (label: string) => t("mobile.parts.fitCopy.backTo", { label }),
} as const;
