// Every word the Cost section shows (#416, DESIGN.md "Labour and other cost").
import { t } from "@hum/i18n/web";

export const costCopy = {
  title: t("web.cost.title"),
  total: t("web.cost.total"),
  excludingLabour: t("web.cost.excludingLabour"),
  kinds: {
    labour: t("web.cost.kind.labour"),
    parts: t("web.cost.kind.parts"),
    services: t("web.cost.kind.services"),
    other: t("web.cost.kind.other"),
  },
  noKindLines: {
    labour: t("web.cost.noKindLines.labour"),
    parts: t("web.cost.noKindLines.parts"),
    services: t("web.cost.noKindLines.services"),
    other: t("web.cost.noKindLines.other"),
  },
  lines: (count: number) => t("web.cost.lines", { count }),
  kindLines: (kind: string, count: number) =>
    t("web.cost.kindLines", { kind, count }),
  removeFilter: (chip: string) => t("web.cost.removeFilter", { chip }),
  filterByKind: t("web.cost.filterByKind"),
  all: t("web.cost.all"),
  notShown: t("web.cost.notShown"),
  noRate: t("web.cost.noRate"),
  noCost: t("web.cost.noCost"),
  ledger: t("web.cost.ledger"),
  receipt: t("web.cost.receipt"),
  timerRunning: t("web.cost.timerRunning"),
  notCosted: t("web.cost.notCosted"),
  timeCategory: (name: string, multiplier: string) =>
    t("web.cost.timeCategory", { name, multiplier }),
  loading: t("web.cost.loading"),
  loadFailed: t("web.cost.loadFailed"),
  tryAgain: t("web.cost.tryAgain"),
  periods: {
    "30d": t("web.cost.period.30d"),
    year: t("web.cost.period.year"),
  },
  periodLabel: t("web.cost.periodLabel"),
  periodWithChildren: (period: string, count: number) =>
    t("web.cost.periodWithChildren", { period, count }),
  allAssets: t("web.cost.allAssets"),
  filterByAsset: t("web.cost.filterByAsset"),
  ledgerNewestFirst: (count: number) =>
    t("web.cost.ledgerNewestFirst", { count }),
  groupTitle: (kind: string, code: string, count: number) =>
    t("web.cost.groupTitle", { kind, code, count }),
  andMore: (first: string, count: number) =>
    t("web.cost.andMore", { first, count }),
  showMore: t("web.cost.showMore"),
  noAssetLines: (asset: string) => t("web.cost.noAssetLines", { asset }),
  openWorkOrder: (code: string) => t("web.cost.openWorkOrder", { code }),
};
