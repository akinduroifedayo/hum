import type { LabelSize, LabelStock } from "@hum/session";
import type {
  BatchSummary,
  LabelFilter,
  PrintProblem,
} from "./labels-model.ts";

const n = (count: number) => count.toLocaleString("en-US");
const plural = (count: number, one: string, many: string) =>
  `${n(count)} ${count === 1 ? one : many}`;

export const labelsCopy = {
  printOne: "Print QR label",
  printMany: "Print QR labels",
  title: "Print QR labels",
  openBatch: "Open batch print",
  chooseLabels: (count: number) => `Choose labels · ${n(count)}`,
  copiesLabel: "Copies",
  pickLocation: (name: string, count: number) => `Select ${name} (${n(count)})`,
  close: "Close",
  qrCard: "QR label",
  permanentLink:
    "Permanent link. Editing the code or name never breaks printed labels.",
  pauseCode: "Pause code",
  comingLater: "Coming later",
  pauseNote: "Pausing a code for public requests is added in a later version.",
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
  selected: (s: Pick<BatchSummary, "records" | "locations" | "assets">) =>
    `${n(s.records)} selected · ${plural(s.locations, "location", "locations")}, ${plural(s.assets, "asset", "assets")}`,
  clear: "Clear selection",
  noLabels: "No labels selected",
  noResults: (query: string) => `No results for “${query}”`,
  resetSearch: "Reset search",
  searchScope: "Search finds names and codes at this site.",
  size: "Size",
  sizes: {
    small: { name: "Small sticker", detail: "25 × 50 mm · 1 × 2 in" },
    standard: { name: "Standard label", detail: "50 × 75 mm · 2 × 3 in" },
    sheet: { name: "Office printer sheet", detail: "10 labels a sheet" },
  } satisfies Record<LabelSize, { name: string; detail: string }>,
  thermal: "Thermal: PDF at exact label size",
  stockLabel: "Paper stock",
  stocks: {
    avery_5163: "5163 · Letter",
    avery_l7173: "L7173 · A4",
  } satisfies Record<LabelStock, string>,
  stockNote: (units: "us" | "metric") =>
    units === "metric"
      ? "Picked because your organisation uses metric units."
      : "Picked because your organisation uses US units.",
  cutGuides: "Print cut guides (plain paper)",
  total: (labels: number, pages: number) =>
    `${plural(labels, "label", "labels")} · ${plural(pages, "page", "pages")}`,
  sheetCaption: (stock: LabelStock, pages: number) =>
    `${stock === "avery_5163" ? "Avery 5163 · Letter" : "Avery L7173 · A4"} · ${plural(pages, "page", "pages")}`,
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
