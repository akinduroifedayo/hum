import { t } from "@hum/i18n/web";
export const partsCopy = {
  pageTitle: t("web.parts-copy.partsCopy.pageTitle"),
  searchLabel: t("web.parts-copy.partsCopy.searchLabel"),
  searchPlaceholder: t("web.parts-copy.partsCopy.searchPlaceholder"),
  clearSearch: t("web.parts-copy.partsCopy.clearSearch"),
  addPart: t("web.parts-copy.partsCopy.addPart"),
  addBin: t("web.parts-copy.partsCopy.addBin"),
  qrLabel: t("web.parts-copy.partsCopy.qrLabel"),
  backToList: t("web.parts-copy.partsCopy.backToList"),
  scopeLocal: t("web.parts-copy.partsCopy.scopeLocal"),
  scopeShared: t("web.parts-copy.partsCopy.scopeShared"),
  availableShort: (count: number, unit: string) =>
    t("web.parts-copy.partsCopy.availableShort", { countText: count, unit }),
  siteTotalsHeading: (siteName: string) =>
    t("web.parts-copy.partsCopy.siteTotalsHeading", { siteName }),
  metricOnHand: t("web.parts-copy.partsCopy.metricOnHand"),
  metricReserved: t("web.parts-copy.partsCopy.metricReserved"),
  metricAvailable: t("web.parts-copy.partsCopy.metricAvailable"),
  metricOnOrder: t("web.parts-copy.partsCopy.metricOnOrder"),
  binsHeading: t("web.parts-copy.partsCopy.binsHeading"),
  colStoreroom: t("web.parts-copy.partsCopy.colStoreroom"),
  colBin: t("web.parts-copy.partsCopy.colBin"),
  emptyCatalogueTitle: t("web.parts-copy.partsCopy.emptyCatalogueTitle"),
  emptyCatalogueBody: t("web.parts-copy.partsCopy.emptyCatalogueBody"),
  noMatchesTitle: t("web.parts-copy.partsCopy.noMatchesTitle"),
  noMatchesBody: t("web.parts-copy.partsCopy.noMatchesBody"),
  noBinsTitle: t("web.parts-copy.partsCopy.noBinsTitle"),
  noBinsBody: t("web.parts-copy.partsCopy.noBinsBody"),
  selectPromptTitle: t("web.parts-copy.partsCopy.selectPromptTitle"),
  selectPromptBody: t("web.parts-copy.partsCopy.selectPromptBody"),
  loadFailedTitle: t("web.parts-copy.partsCopy.loadFailedTitle"),
  loadFailedBody: t("web.parts-copy.partsCopy.loadFailedBody"),
  tryAgain: t("web.parts-copy.partsCopy.tryAgain"),
  offlineBanner: t("web.parts-copy.partsCopy.offlineBanner"),
  offlineSaveBlocked: t("web.parts-copy.partsCopy.offlineSaveBlocked"),
  qrLabelUnavailable: t("web.parts-copy.partsCopy.qrLabelUnavailable"),
  retryLabel: t("web.parts-copy.partsCopy.retryLabel"),
  tabsDetails: t("web.parts-copy.partsCopy.tabsDetails"),
  tabsActivity: t("web.parts-copy.partsCopy.tabsActivity"),
  partAdded: (name: string) =>
    t("web.parts-copy.partsCopy.partAdded", { name }),
  binPlaced: (binName: string) =>
    t("web.parts-copy.partsCopy.binPlaced", { binName }),
  addPartDialog: {
    title: t("web.parts-copy.partsCopy.addPartDialog.title"),
    nameLabel: t("web.parts-copy.partsCopy.addPartDialog.nameLabel"),
    namePlaceholder: t(
      "web.parts-copy.partsCopy.addPartDialog.namePlaceholder",
    ),
    stockUnitLabel: t("web.parts-copy.partsCopy.addPartDialog.stockUnitLabel"),
    stockUnitPlaceholder: t(
      "web.parts-copy.partsCopy.addPartDialog.stockUnitPlaceholder",
    ),
    scopeLabel: t("web.parts-copy.partsCopy.addPartDialog.scopeLabel"),
    scopeLocalHelp: t("web.parts-copy.partsCopy.addPartDialog.scopeLocalHelp"),
    scopeSharedHelp: t(
      "web.parts-copy.partsCopy.addPartDialog.scopeSharedHelp",
    ),
    manufacturerLabel: t(
      "web.parts-copy.partsCopy.addPartDialog.manufacturerLabel",
    ),
    mpnLabel: t("web.parts-copy.partsCopy.addPartDialog.mpnLabel"),
    descriptionLabel: t(
      "web.parts-copy.partsCopy.addPartDialog.descriptionLabel",
    ),
    submit: t("web.parts-copy.partsCopy.addPartDialog.submit"),
    saving: t("web.parts-copy.partsCopy.addPartDialog.saving"),
    cancel: t("web.parts-copy.partsCopy.addPartDialog.cancel"),
    nameRequired: t("web.parts-copy.partsCopy.addPartDialog.nameRequired"),
    stockUnitRequired: t(
      "web.parts-copy.partsCopy.addPartDialog.stockUnitRequired",
    ),
    sharedDenied: t("web.parts-copy.partsCopy.addPartDialog.sharedDenied"),
    duplicateName: t("web.parts-copy.partsCopy.addPartDialog.duplicateName"),
    saveFailed: t("web.parts-copy.partsCopy.addPartDialog.saveFailed"),
  },
  addBinDialog: {
    title: t("web.parts-copy.partsCopy.addBinDialog.title"),
    siteLabel: t("web.parts-copy.partsCopy.addBinDialog.siteLabel"),
    storeroomLabel: t("web.parts-copy.partsCopy.addBinDialog.storeroomLabel"),
    newStoreroomOption: t(
      "web.parts-copy.partsCopy.addBinDialog.newStoreroomOption",
    ),
    newStoreroomNameLabel: t(
      "web.parts-copy.partsCopy.addBinDialog.newStoreroomNameLabel",
    ),
    newStoreroomPlaceholder: t(
      "web.parts-copy.partsCopy.addBinDialog.newStoreroomPlaceholder",
    ),
    binLabel: t("web.parts-copy.partsCopy.addBinDialog.binLabel"),
    newBinOption: t("web.parts-copy.partsCopy.addBinDialog.newBinOption"),
    newBinNameLabel: t("web.parts-copy.partsCopy.addBinDialog.newBinNameLabel"),
    newBinPlaceholder: t(
      "web.parts-copy.partsCopy.addBinDialog.newBinPlaceholder",
    ),
    submit: t("web.parts-copy.partsCopy.addBinDialog.submit"),
    saving: t("web.parts-copy.partsCopy.addBinDialog.saving"),
    cancel: t("web.parts-copy.partsCopy.addBinDialog.cancel"),
    storeroomRequired: t(
      "web.parts-copy.partsCopy.addBinDialog.storeroomRequired",
    ),
    binRequired: t("web.parts-copy.partsCopy.addBinDialog.binRequired"),
    alreadyPlaced: t("web.parts-copy.partsCopy.addBinDialog.alreadyPlaced"),
    duplicateName: t("web.parts-copy.partsCopy.addBinDialog.duplicateName"),
    saveFailed: t("web.parts-copy.partsCopy.addBinDialog.saveFailed"),
  },
  fit: {
    assetHeading: t("web.parts-copy.partsCopy.fit.assetHeading"),
    typeHeading: t("web.parts-copy.partsCopy.fit.typeHeading"),
    empty: t("web.parts-copy.partsCopy.fit.empty"),
    addAction: t("web.parts-copy.partsCopy.fit.addAction"),
    sourceAsset: t("web.parts-copy.partsCopy.fit.sourceAsset"),
    sourceType: (typeName: string) =>
      t("web.parts-copy.partsCopy.fit.sourceType", { typeName }),
    availableLine: (count: number, unit: string) =>
      t("web.parts-copy.partsCopy.fit.availableLine", {
        countText: count,
        unit,
      }),
    removeFromAsset: t("web.parts-copy.partsCopy.fit.removeFromAsset"),
    removeFromType: (typeName: string) =>
      t("web.parts-copy.partsCopy.fit.removeFromType", { typeName }),
    removing: t("web.parts-copy.partsCopy.fit.removing"),
    openPartAria: (name: string, code: string) =>
      t("web.parts-copy.partsCopy.fit.openPartAria", { name, code }),
    backToOrigin: (name: string) =>
      t("web.parts-copy.partsCopy.fit.backToOrigin", { name }),
    loading: t("web.parts-copy.partsCopy.fit.loading"),
    loadFailed: t("web.parts-copy.partsCopy.fit.loadFailed"),
    refreshFailed: t("web.parts-copy.partsCopy.fit.refreshFailed"),
    offlineCached: t("web.parts-copy.partsCopy.fit.offlineCached"),
    offlineUnavailable: t("web.parts-copy.partsCopy.fit.offlineUnavailable"),
    accessLost: t("web.parts-copy.partsCopy.fit.accessLost"),
    managedOnType: (typeName: string) =>
      t("web.parts-copy.partsCopy.fit.managedOnType", { typeName }),
    addedToast: (partName: string, targetName: string) =>
      t("web.parts-copy.partsCopy.fit.addedToast", { partName, targetName }),
    removedToast: (partName: string, targetName: string) =>
      t("web.parts-copy.partsCopy.fit.removedToast", { partName, targetName }),
    removeFailed: (partName: string) =>
      t("web.parts-copy.partsCopy.fit.removeFailed", { partName }),
    dialogAssetTitle: (name: string) =>
      t("web.parts-copy.partsCopy.fit.dialogAssetTitle", { name }),
    dialogTypeTitle: (name: string) =>
      t("web.parts-copy.partsCopy.fit.dialogTypeTitle", { name }),
    dialogTypeHint: t("web.parts-copy.partsCopy.fit.dialogTypeHint"),
    searchLabel: t("web.parts-copy.partsCopy.fit.searchLabel"),
    searchPlaceholder: t("web.parts-copy.partsCopy.fit.searchPlaceholder"),
    noMatches: (query: string) =>
      t("web.parts-copy.partsCopy.fit.noMatches", { query }),
    emptyCatalogue: t("web.parts-copy.partsCopy.fit.emptyCatalogue"),
    searchFailed: t("web.parts-copy.partsCopy.fit.searchFailed"),
    choosePartRequired: t("web.parts-copy.partsCopy.fit.choosePartRequired"),
    chooseSharedPart: t("web.parts-copy.partsCopy.fit.chooseSharedPart"),
    alreadyLinkedBadge: t("web.parts-copy.partsCopy.fit.alreadyLinkedBadge"),
    alreadyLinkedError: t("web.parts-copy.partsCopy.fit.alreadyLinkedError"),
    assetRetiredError: t("web.parts-copy.partsCopy.fit.assetRetiredError"),
    roleRefusedError: t("web.parts-copy.partsCopy.fit.roleRefusedError"),
    notFoundError: t("web.parts-copy.partsCopy.fit.notFoundError"),
    offlineEditBlocked: t("web.parts-copy.partsCopy.fit.offlineEditBlocked"),
    saveFailed: t("web.parts-copy.partsCopy.fit.saveFailed"),
    noteLabel: t("web.parts-copy.partsCopy.fit.noteLabel"),
    notePlaceholder: t("web.parts-copy.partsCopy.fit.notePlaceholder"),
    submit: t("web.parts-copy.partsCopy.fit.submit"),
    saving: t("web.parts-copy.partsCopy.fit.saving"),
  },
} as const;
