import { t } from "@hum/i18n/mobile";
import type { LabelSize, LabelStock } from "@hum/session";

const n = (count: number) => count.toLocaleString("en-US");

export const labelCopy = {
  scan: t("mobile.labels.copy.labelCopy.scan"),
  scanAt: (site: string) => t("mobile.labels.copy.labelCopy.scanAt", { site }),
  point: t("mobile.labels.copy.labelCopy.point"),
  opening: t("mobile.labels.copy.labelCopy.opening"),
  opened: (code: string | null) =>
    code
      ? t("mobile.labels.copy.labelCopy.opened", { code })
      : t("mobile.labels.copy.labelCopy.opened.2"),
  openedTyped: (code: string | null) =>
    code
      ? t("mobile.labels.copy.labelCopy.openedTyped", { code })
      : t("mobile.labels.copy.labelCopy.openedTyped.2"),
  openedOffline: t("mobile.labels.copy.labelCopy.openedOffline"),
  scanNext: t("mobile.labels.copy.labelCopy.scanNext"),
  dismiss: t("mobile.labels.copy.labelCopy.dismiss"),
  close: t("mobile.labels.copy.labelCopy.close"),
  typeCode: t("mobile.labels.copy.labelCopy.typeCode"),
  torch: t("mobile.labels.copy.labelCopy.torch"),
  typeTitle: t("mobile.labels.copy.labelCopy.typeTitle"),
  typeHint: t("mobile.labels.copy.labelCopy.typeHint"),
  typePlaceholder: t("mobile.labels.copy.labelCopy.typePlaceholder"),
  noMatch: (code: string) =>
    t("mobile.labels.copy.labelCopy.noMatch", { code }),
  printOne: t("mobile.labels.copy.labelCopy.printOne"),
  printMany: t("mobile.labels.copy.labelCopy.printMany"),
  printTitle: t("mobile.labels.copy.labelCopy.printTitle"),
  back: t("mobile.labels.copy.labelCopy.back"),
  labelSize: t("mobile.labels.copy.labelCopy.labelSize"),
  sizes: {
    small: t("mobile.labels.copy.labelCopy.sizes.small"),
    standard: t("mobile.labels.copy.labelCopy.sizes.standard"),
    sheet: t("mobile.labels.copy.labelCopy.sizes.sheet"),
  } satisfies Record<LabelSize, string>,
  editCode: t("mobile.labels.copy.labelCopy.editCode"),
  code: t("mobile.labels.copy.labelCopy.code"),
  saveCode: t("mobile.labels.copy.labelCopy.saveCode"),
  codeUnavailable: t("mobile.labels.copy.labelCopy.codeUnavailable"),
  addMore: t("mobile.labels.copy.labelCopy.addMore"),
  doneChoosing: t("mobile.labels.copy.labelCopy.doneChoosing"),
  findLabel: t("mobile.labels.copy.labelCopy.findLabel"),
  paperStock: t("mobile.labels.copy.labelCopy.paperStock"),
  stock: {
    avery_5163: t("mobile.labels.copy.labelCopy.stock.avery_5163"),
    avery_l7173: t("mobile.labels.copy.labelCopy.stock.avery_l7173"),
  } satisfies Record<LabelStock, string>,
  cutGuides: t("mobile.labels.copy.labelCopy.cutGuides"),
  copiesOf: (name: string) =>
    t("mobile.labels.copy.labelCopy.copiesOf", { name }),
  fewer: t("mobile.labels.copy.labelCopy.fewer"),
  more: t("mobile.labels.copy.labelCopy.more"),
  fewerMark: "−",
  moreMark: "+",
  copies: (count: number) => `${n(count)}×`,
  remove: (name: string) => t("mobile.labels.copy.labelCopy.remove", { name }),
  noCodeYet: t("mobile.labels.copy.labelCopy.noCodeYet"),
  queued: t("mobile.labels.copy.labelCopy.queued"),
  queuedNote: (name: string) =>
    t("mobile.labels.copy.labelCopy.queuedNote", { name }),
  print: (labels: number) =>
    labels === 1
      ? t("mobile.labels.copy.labelCopy.print")
      : t("mobile.labels.copy.labelCopy.print.2", { n: n(labels) }),
  share: t("mobile.labels.copy.labelCopy.share"),
  preparing: t("mobile.labels.copy.labelCopy.preparing"),
  failed: t("mobile.labels.copy.labelCopy.failed"),
  tryAgain: t("mobile.labels.copy.labelCopy.tryAgain"),
  handedOff: t("mobile.labels.copy.labelCopy.handedOff"),
  shared: t("mobile.labels.copy.labelCopy.shared"),
  nothingChosen: t("mobile.labels.copy.labelCopy.nothingChosen"),
  results: {
    unknownCode: t("mobile.labels.copy.labelCopy.results.unknownCode"),
    unknownCodeBody: t("mobile.labels.copy.labelCopy.results.unknownCodeBody"),
    scanAgain: t("mobile.labels.copy.labelCopy.results.scanAgain"),
    typeInstead: t("mobile.labels.copy.labelCopy.results.typeInstead"),
    notYet: t("mobile.labels.copy.labelCopy.results.notYet"),
    notYetBody: t("mobile.labels.copy.labelCopy.results.notYetBody"),
    needsReview: t("mobile.labels.copy.labelCopy.results.needsReview"),
    noAccess: t("mobile.labels.copy.labelCopy.results.noAccess"),
    noAccessBody: t("mobile.labels.copy.labelCopy.results.noAccessBody"),
    offline: t("mobile.labels.copy.labelCopy.results.offline"),
    offlineBody: t("mobile.labels.copy.labelCopy.results.offlineBody"),
    searchSaved: t("mobile.labels.copy.labelCopy.results.searchSaved"),
    atSite: (kind: "asset" | "location" | "part", site: string) =>
      t("mobile.labels.copy.labelCopy.results.atSite.3", {
        value:
          kind === "asset"
            ? t("mobile.labels.copy.labelCopy.results.atSite")
            : kind === "part"
              ? t("mobile.labels.copy.labelCopy.results.atSite.part")
              : t("mobile.labels.copy.labelCopy.results.atSite.2"),
        site,
      }),
    queuedStays: t("mobile.labels.copy.labelCopy.results.queuedStays"),
    switchOpen: (site: string) =>
      t("mobile.labels.copy.labelCopy.results.switchOpen", { site }),
    closeScanner: t("mobile.labels.copy.labelCopy.results.closeScanner"),
  },
  camera: {
    off: t("mobile.labels.copy.labelCopy.camera.off"),
    offBody: t("mobile.labels.copy.labelCopy.camera.offBody"),
    settings: t("mobile.labels.copy.labelCopy.camera.settings"),
  },
  refusedLabel: t("mobile.labels.copy.labelCopy.refusedLabel"),
};
