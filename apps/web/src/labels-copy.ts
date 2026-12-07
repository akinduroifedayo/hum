import { t } from "@hum/i18n/web";
import type { LabelSize, LabelStock } from "@hum/session";
import type {
  BatchSummary,
  LabelFilter,
  PrintProblem,
  QrRequests,
} from "./labels-model.ts";

const n = (count: number) => count.toLocaleString("en-US");
const plural = (count: number, one: string, many: string) =>
  `${n(count)} ${count === 1 ? one : many}`;

export const labelsCopy = {
  printOne: t("web.labels-copy.labelsCopy.printOne"),
  printMany: t("web.labels-copy.labelsCopy.printMany"),
  title: t("web.labels-copy.labelsCopy.title"),
  breadcrumb: t("web.labels-copy.labelsCopy.breadcrumb"),
  pureBw: t("web.labels-copy.labelsCopy.pureBw"),
  pageOf: (page: number, pages: number) =>
    t("web.labels-copy.labelsCopy.pageOf", { n: n(page), n2: n(pages) }),
  prevPage: t("web.labels-copy.labelsCopy.prevPage"),
  nextPage: t("web.labels-copy.labelsCopy.nextPage"),
  openBatch: t("web.labels-copy.labelsCopy.openBatch"),
  chooseLabels: (count: number) =>
    t("web.labels-copy.labelsCopy.chooseLabels", { n: n(count) }),
  pickerTitle: t("web.labels-copy.labelsCopy.pickerTitle"),
  labelCount: (labels: number) =>
    plural(
      labels,
      t("web.labels-copy.labelsCopy.labelCount"),
      t("web.labels-copy.labelsCopy.labelCount.2"),
    ),
  pickedKinds: (locations: number, assets: number) =>
    `${plural(locations, t("web.labels-copy.labelsCopy.pickedKinds"), t("web.labels-copy.labelsCopy.pickedKinds.2"))} · ${plural(assets, t("web.labels-copy.labelsCopy.pickedKinds.3"), t("web.labels-copy.labelsCopy.pickedKinds.4"))}`,
  clearShort: t("web.labels-copy.labelsCopy.clearShort"),
  copiesLabel: t("web.labels-copy.labelsCopy.copiesLabel"),
  singleNote: (code: string | null) =>
    t("web.labels-copy.labelsCopy.singleNote.2", {
      value: code ?? t("web.labels-copy.labelsCopy.singleNote"),
    }),
  pickLocation: (name: string, count: number) =>
    t("web.labels-copy.labelsCopy.pickLocation", { name, n: n(count) }),
  close: t("web.labels-copy.labelsCopy.close"),
  qrCard: t("web.labels-copy.labelsCopy.qrCard"),
  permanentLink: t("web.labels-copy.labelsCopy.permanentLink"),
  publicRequests: t("web.labels-copy.labelsCopy.publicRequests"),
  openRequestLinks: t("web.labels-copy.labelsCopy.openRequestLinks"),
  openRequestLinksLabel: t("web.labels-copy.labelsCopy.openRequestLinksLabel"),
  requestsLine: (state: QrRequests) => {
    switch (state.kind) {
      case "loading":
        return t("web.labels-copy.labelsCopy.requestsLine");
      case "failed":
        return t("web.labels-copy.labelsCopy.requestsLine.2");
      case "loaded":
        if (state.paused) return t("web.labels-copy.labelsCopy.requestsLine.3");
        if (state.signInRequired)
          return t("web.labels-copy.labelsCopy.requestsLine.4");
        return t("web.labels-copy.labelsCopy.requestsLine.5");
    }
  },
  filters: {
    all: t("web.labels-copy.labelsCopy.filters.all"),
    assets: t("web.labels-copy.labelsCopy.filters.assets"),
    locations: t("web.labels-copy.labelsCopy.filters.locations"),
  } satisfies Record<LabelFilter, string>,
  find: t("web.labels-copy.labelsCopy.find"),
  includeChildren: t("web.labels-copy.labelsCopy.includeChildren"),
  choose: (name: string) => t("web.labels-copy.labelsCopy.choose", { name }),
  copiesOf: (name: string) =>
    t("web.labels-copy.labelsCopy.copiesOf", { name }),
  fewer: t("web.labels-copy.labelsCopy.fewer"),
  more: t("web.labels-copy.labelsCopy.more"),
  copies: (count: number) => `${n(count)}×`,
  selected: (s: Pick<BatchSummary, "records" | "locations" | "assets">) => {
    const kinds = [
      s.locations > 0 &&
        plural(
          s.locations,
          t("web.labels-copy.labelsCopy.selected.kinds"),
          t("web.labels-copy.labelsCopy.selected.kinds.2"),
        ),
      s.assets > 0 &&
        plural(
          s.assets,
          t("web.labels-copy.labelsCopy.selected.kinds.3"),
          t("web.labels-copy.labelsCopy.selected.kinds.4"),
        ),
    ].filter(Boolean);
    const selected = t("web.labels-copy.labelsCopy.selected.selected", {
      n: n(s.records),
    });
    return kinds.length ? `${selected} · ${kinds.join(", ")}` : selected;
  },
  clear: t("web.labels-copy.labelsCopy.clear"),
  noLabels: t("web.labels-copy.labelsCopy.noLabels"),
  noResults: (query: string) =>
    t("web.labels-copy.labelsCopy.noResults", { query }),
  resetSearch: t("web.labels-copy.labelsCopy.resetSearch"),
  searchScope: t("web.labels-copy.labelsCopy.searchScope"),
  size: t("web.labels-copy.labelsCopy.size"),
  labelSize: t("web.labels-copy.labelsCopy.labelSize"),
  sizes: {
    small: {
      name: t("web.labels-copy.labelsCopy.sizes.small.name"),
      use: t("web.labels-copy.labelsCopy.sizes.small.use"),
    },
    standard: {
      name: t("web.labels-copy.labelsCopy.sizes.standard.name"),
      use: t("web.labels-copy.labelsCopy.sizes.standard.use"),
    },
    sheet: {
      name: t("web.labels-copy.labelsCopy.sizes.sheet.name"),
      use: t("web.labels-copy.labelsCopy.sizes.sheet.use"),
    },
  } satisfies Record<LabelSize, { name: string; use: string }>,
  rollMeasure: {
    small: {
      metric: t("web.labels-copy.labelsCopy.rollMeasure.small.metric"),
      both: t("web.labels-copy.labelsCopy.rollMeasure.small.both"),
    },
    standard: {
      metric: t("web.labels-copy.labelsCopy.rollMeasure.standard.metric"),
      both: t("web.labels-copy.labelsCopy.rollMeasure.standard.both"),
    },
  } satisfies Record<
    Exclude<LabelSize, "sheet">,
    { metric: string; both: string }
  >,
  sheetMeasure: {
    avery_5163: t("web.labels-copy.labelsCopy.sheetMeasure.avery_5163"),
    avery_l7173: t("web.labels-copy.labelsCopy.sheetMeasure.avery_l7173"),
  } satisfies Record<LabelStock, string>,
  sheetRow: (stock: LabelStock, labels: number) =>
    `${stock === "avery_l7173" ? t("web.labels-copy.labelsCopy.sheetRow") : t("web.labels-copy.labelsCopy.sheetRow.2")} · ${plural(labels, t("web.labels-copy.labelsCopy.sheetRow.3"), t("web.labels-copy.labelsCopy.sheetRow.4"))}`,
  bedHeading: {
    small: t("web.labels-copy.labelsCopy.bedHeading.small"),
    standard: t("web.labels-copy.labelsCopy.bedHeading.standard"),
    avery_5163: t("web.labels-copy.labelsCopy.bedHeading.avery_5163"),
    avery_l7173: t("web.labels-copy.labelsCopy.bedHeading.avery_l7173"),
  } satisfies Record<Exclude<LabelSize, "sheet"> | LabelStock, string>,
  paperGuides: t("web.labels-copy.labelsCopy.paperGuides"),
  stockLabel: t("web.labels-copy.labelsCopy.stockLabel"),
  stocks: {
    avery_5163: t("web.labels-copy.labelsCopy.stocks.avery_5163"),
    avery_l7173: t("web.labels-copy.labelsCopy.stocks.avery_l7173"),
  } satisfies Record<LabelStock, string>,
  stockNote: (units: "us" | "metric") =>
    t("web.labels-copy.labelsCopy.stockNote.3", {
      value:
        units === "metric"
          ? t("web.labels-copy.labelsCopy.stockNote")
          : t("web.labels-copy.labelsCopy.stockNote.2"),
    }),
  cutGuides: t("web.labels-copy.labelsCopy.cutGuides"),
  printedOnEvery: t("web.labels-copy.labelsCopy.printedOnEvery"),
  printedOnEveryBody: t("web.labels-copy.labelsCopy.printedOnEveryBody"),
  batchTotal: t("web.labels-copy.labelsCopy.batchTotal"),
  total: (labels: number, pages: number) =>
    `${plural(labels, t("web.labels-copy.labelsCopy.total"), t("web.labels-copy.labelsCopy.total.2"))} · ${plural(pages, t("web.labels-copy.labelsCopy.total.3"), t("web.labels-copy.labelsCopy.total.4"))}`,
  print: (labels: number) =>
    labels === 1
      ? t("web.labels-copy.labelsCopy.print")
      : t("web.labels-copy.labelsCopy.print.2", { n: n(labels) }),
  download: t("web.labels-copy.labelsCopy.download"),
  preparing: t("web.labels-copy.labelsCopy.preparing"),
  tooMany: t("web.labels-copy.labelsCopy.tooMany"),
  preview: t("web.labels-copy.labelsCopy.preview"),
  problems: {
    no_connection: (count: number) =>
      t("web.labels-copy.labelsCopy.problems.no_connection.3", {
        plural: plural(
          count,
          t("web.labels-copy.labelsCopy.problems.no_connection"),
          t("web.labels-copy.labelsCopy.problems.no_connection.2"),
        ),
      }),
    failed: () => t("web.labels-copy.labelsCopy.problems.failed"),
    role_refused: () => t("web.labels-copy.labelsCopy.problems.role_refused"),
    missing: () => t("web.labels-copy.labelsCopy.problems.missing"),
    signed_out: () => t("web.labels-copy.labelsCopy.problems.signed_out"),
  } satisfies Record<PrintProblem, (count: number) => string>,
  tryAgain: t("web.labels-copy.labelsCopy.tryAgain"),
  printed: (labels: number) =>
    t("web.labels-copy.labelsCopy.printed.3", {
      plural: plural(
        labels,
        t("web.labels-copy.labelsCopy.printed"),
        t("web.labels-copy.labelsCopy.printed.2"),
      ),
    }),
  downloaded: (labels: number) =>
    t("web.labels-copy.labelsCopy.downloaded.3", {
      plural: plural(
        labels,
        t("web.labels-copy.labelsCopy.downloaded"),
        t("web.labels-copy.labelsCopy.downloaded.2"),
      ),
    }),
  editCode: t("web.labels-copy.labelsCopy.editCode"),
  codeLabel: t("web.labels-copy.labelsCopy.codeLabel"),
  codeHelp: t("web.labels-copy.labelsCopy.codeHelp"),
  save: t("web.labels-copy.labelsCopy.save"),
  cancel: t("web.labels-copy.labelsCopy.cancel"),
  codeSaved: (code: string) =>
    t("web.labels-copy.labelsCopy.codeSaved", { code }),
  codeOffline: t("web.labels-copy.labelsCopy.codeOffline"),
  scan: {
    opened: (code: string) =>
      t("web.labels-copy.labelsCopy.scan.opened", { code }),
    otherSite: (site: string) =>
      t("web.labels-copy.labelsCopy.scan.otherSite", { site }),
    switchOpen: (site: string) =>
      t("web.labels-copy.labelsCopy.scan.switchOpen", { site }),
    noAccess: t("web.labels-copy.labelsCopy.scan.noAccess"),
    noAccessBody: t("web.labels-copy.labelsCopy.scan.noAccessBody"),
    unknown: t("web.labels-copy.labelsCopy.scan.unknown"),
    unknownBody: t("web.labels-copy.labelsCopy.scan.unknownBody"),
    offline: t("web.labels-copy.labelsCopy.scan.offline"),
    checking: t("web.labels-copy.labelsCopy.scan.checking"),
  },
};
