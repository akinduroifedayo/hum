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
  printOne: "Print QR label",
  printMany: "Print QR labels",
  title: "Print QR labels",
  breadcrumb: "Assets",
  pureBw: "Pure B&W preview",
  pageOf: (page: number, pages: number) => `Page ${n(page)} of ${n(pages)}`,
  prevPage: "Previous page",
  nextPage: "Next page",
  openBatch: "Open batch print",
  chooseLabels: (count: number) => `Choose labels · ${n(count)}`,
  pickerTitle: "Choose labels",
  labelCount: (labels: number) => plural(labels, "label", "labels"),
  pickedKinds: (locations: number, assets: number) =>
    `${plural(locations, "location", "locations")} · ${plural(assets, "asset", "assets")}`,
  clearShort: "Clear",
  copiesLabel: "Copies",
  singleNote: (code: string | null) =>
    `Carries a permanent link so editing ${code ?? "the code"} or its name never breaks this label. Need many labels?`,
  pickLocation: (name: string, count: number) => `Select ${name} (${n(count)})`,
  close: "Close",
  qrCard: "QR label",
  permanentLink:
    "Permanent link. Editing the code or name never breaks printed labels.",
  publicRequests: "Public requests",
  openRequestLinks: "Open",
  openRequestLinksLabel: "Open Settings › Request links",
  requestsLine: (state: QrRequests) => {
    switch (state.kind) {
      case "loading":
        return "Checking this code…";
      case "failed":
        return "Couldn’t check this code · See Settings › Request links";
      case "loaded":
        if (state.paused)
          return "Paused for this code · Resume in Settings › Request links";
        if (state.signInRequired)
          return "Sign-in required at this site · Change in Settings › Request links";
        return "On for this code · Pause in Settings › Request links";
    }
  },
  filters: {
    all: "All",
    assets: "Assets",
    locations: "Locations",
  } satisfies Record<LabelFilter, string>,
  find: "Find location, asset or code",
  includeChildren: "Include child assets & locations",
  choose: (name: string) => `Choose ${name}`,
  copiesOf: (name: string) => `Copies of ${name}`,
  fewer: "One fewer copy",
  more: "One more copy",
  copies: (count: number) => `${n(count)}×`,
  selected: (s: Pick<BatchSummary, "records" | "locations" | "assets">) => {
    const kinds = [
      s.locations > 0 && plural(s.locations, "location", "locations"),
      s.assets > 0 && plural(s.assets, "asset", "assets"),
    ].filter(Boolean);
    const selected = `${n(s.records)} selected`;
    return kinds.length ? `${selected} · ${kinds.join(", ")}` : selected;
  },
  clear: "Clear selection",
  noLabels: "No labels selected",
  noResults: (query: string) => `No results for “${query}”`,
  resetSearch: "Reset search",
  searchScope: "Search finds names and codes at this site.",
  size: "Size",
  labelSize: "Label size",
  sizes: {
    small: { name: "Small sticker", use: "Thermal: PDF at exact label size" },
    standard: { name: "Standard label", use: "Default plant tag for machines" },
    sheet: {
      name: "Office printer sheet",
      use: "Laser printer, Letter or A4 stock",
    },
  } satisfies Record<LabelSize, { name: string; use: string }>,
  rollMeasure: {
    small: { metric: "25 × 50 mm", both: "25 × 50 mm · 1 × 2 in" },
    standard: { metric: "50 × 75 mm", both: "50 × 75 mm · 2 × 3 in" },
  } satisfies Record<
    Exclude<LabelSize, "sheet">,
    { metric: string; both: string }
  >,
  sheetMeasure: {
    avery_5163:
      "Avery\u00a05163 · 4\u00a0×\u00a02\u00a0in · 10\u00a0/\u00a0page",
    avery_l7173:
      "Avery\u00a0L7173 · 99.1\u00a0×\u00a057\u00a0mm · 10\u00a0/\u00a0page",
  } satisfies Record<LabelStock, string>,
  sheetRow: (stock: LabelStock, labels: number) =>
    `${stock === "avery_l7173" ? "Avery L7173" : "Avery 5163"} · ${plural(labels, "label", "labels")}`,
  bedHeading: {
    small: "Small sticker · 25 × 50 mm · 1 × 2 in · 1 per page",
    standard: "Standard label · 50 × 75 mm · 2 × 3 in · 1 per page",
    avery_5163: "Avery 5163 · US Letter · 4 × 2 in · 10 per sheet",
    avery_l7173: "Avery L7173 · A4 · 99.1 × 57 mm · 10 per sheet",
  } satisfies Record<Exclude<LabelSize, "sheet"> | LabelStock, string>,
  paperGuides: "Paper & guides",
  stockLabel: "Paper stock",
  stocks: {
    avery_5163: "5163 · Letter",
    avery_l7173: "L7173 · A4",
  } satisfies Record<LabelStock, string>,
  stockNote: (units: "us" | "metric") =>
    `Picked because your organisation uses ${units === "metric" ? "metric" : "US"} units. Avery 5163 on Letter, Avery L7173 on A4; both 10 labels a page.`,
  cutGuides: "Print cut guides (plain paper)",
  printedOnEvery: "Printed on every label",
  printedOnEveryBody:
    "QR code (permanent link), code, and name in pure black and white. Editing a code or name later never breaks printed labels.",
  batchTotal: "Batch total",
  total: (labels: number, pages: number) =>
    `${plural(labels, "label", "labels")} · ${plural(pages, "page", "pages")}`,
  print: (labels: number) =>
    labels === 1 ? "Print 1 label" : `Print ${n(labels)} labels`,
  download: "Download PDF",
  preparing: "Preparing PDF…",
  tooMany: "That’s more than one PDF can hold. Print fewer labels at a time.",
  preview: "Label preview",
  problems: {
    no_connection: (count: number) =>
      `No connection. Making the print PDF needs a connection. Your ${plural(count, "label stays", "labels stay")} chosen here. Check Wi‑Fi or the network, then try again.`,
    failed: () => "Couldn’t prepare the print sheet",
    role_refused: () =>
      "Your roles at this site no longer let you print QR labels.",
    missing: () =>
      "Some of these records were removed or moved to another site. Choose again.",
    signed_out: () => "You’re signed out. Sign in again to print.",
  } satisfies Record<PrintProblem, (count: number) => string>,
  tryAgain: "Try again",
  printed: (labels: number) =>
    `Print PDF for ${plural(labels, "label", "labels")} is open.`,
  downloaded: (labels: number) =>
    `PDF for ${plural(labels, "label", "labels")} downloaded.`,
  editCode: "Edit code",
  codeLabel: "Code",
  codeHelp: "Letters, numbers and hyphens. Unique at this site.",
  save: "Save",
  cancel: "Cancel",
  codeSaved: (code: string) => `Code changed to ${code}.`,
  codeOffline: "Editing a code needs a connection.",
  scan: {
    opened: (code: string) => `Opened from QR scan · ${code}`,
    otherSite: (site: string) => `This label is at ${site}`,
    switchOpen: (site: string) => `Switch to ${site} & open`,
    noAccess: "You don’t have access to this site",
    noAccessBody:
      "This label belongs to a site you’re not part of. Ask an Admin if you need it.",
    unknown: "Hum doesn’t know this label yet",
    unknownBody:
      "If it was printed recently on a device with no signal, it opens once that device syncs.",
    offline: "No connection. Opening a label needs a connection on the web.",
    checking: "Opening label…",
  },
};
