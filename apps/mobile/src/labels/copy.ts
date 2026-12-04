import type { LabelSize, LabelStock } from "@hum/session";

const n = (count: number) => count.toLocaleString("en-US");

export const labelCopy = {
  scan: "Scan QR label",
  scanAt: (site: string) => `Scan QR label · ${site}`,
  point: "Point at a Hum QR label",
  opening: "Opening label…",
  opened: (code: string | null) =>
    code ? `Opened from QR scan · ${code}` : "Opened from QR scan",
  openedTyped: (code: string | null) =>
    code ? `Opened from saved record · ${code}` : "Opened from saved record",
  openedOffline: "No connection · Opened from saved record",
  scanNext: "Scan next",
  dismiss: "Dismiss scan message",
  close: "Close scanner",
  typeCode: "Type code",
  torch: "Torch",
  typeTitle: "Type code",
  typeHint: "Find a saved asset or location by code or name.",
  typePlaceholder: "AST-0304",
  noMatch: (code: string) => `No saved record here has “${code}”.`,
  printOne: "Print QR label",
  printMany: "Print QR labels",
  printTitle: "Print QR labels",
  back: "Back",
  sizes: {
    small: "Small",
    standard: "Standard",
    sheet: "Office sheet",
  } satisfies Record<LabelSize, string>,
  editCode: "Edit code",
  code: "Code",
  saveCode: "Save code",
  codeUnavailable: "This record’s code can’t be changed here.",
  addMore: "Add more",
  doneChoosing: "Done choosing labels",
  findLabel: "Find a label by code or name",
  stock: {
    avery_5163: "5163 · Letter",
    avery_l7173: "L7173 · A4",
  } satisfies Record<LabelStock, string>,
  cutGuides: "Print cut guides (plain paper)",
  copiesOf: (name: string) => `Copies of ${name}`,
  fewer: "One fewer copy",
  more: "One more copy",
  fewerMark: "−",
  moreMark: "+",
  copies: (count: number) => `${n(count)}×`,
  remove: (name: string) => `Remove ${name}`,
  noCodeYet: "No code yet",
  queued: "Queued",
  queuedNote: (name: string) =>
    `${name} hasn’t uploaded yet, so its label prints with the QR code and name, no code. It opens the record once it reaches Hum; no need to reprint.`,
  print: (labels: number) =>
    labels === 1 ? "Print 1 label" : `Print ${n(labels)} labels`,
  share: "Share PDF",
  preparing: "Preparing PDF…",
  failed: "Couldn’t prepare PDF for print.",
  tryAgain: "Try again",
  handedOff: "PDF sent to the print dialog.",
  shared: "PDF shared.",
  nothingChosen: "No labels selected",
  results: {
    unknownCode: "Code not recognised",
    unknownCodeBody: "This QR code isn’t a Hum label for this server.",
    scanAgain: "Scan again",
    typeInstead: "Type code instead",
    notYet: "Hum doesn’t know this label yet",
    notYetBody:
      "If it was printed recently on a device with no signal, it opens once that device syncs.",
    needsReview: "Needs review",
    noAccess: "You don’t have access to this site",
    noAccessBody: "This label belongs to a site you’re not part of.",
    offline: "Can’t look up this code offline",
    offlineBody:
      "This phone has no connection and no saved record for this label yet.",
    searchSaved: "Search saved records",
    atSite: (kind: "asset" | "location", site: string) =>
      `${kind === "asset" ? "Asset" : "Location"} is at ${site}`,
    queuedStays: "Anything queued at this site stays saved on the phone.",
    switchOpen: (site: string) => `Switch to ${site} & open`,
    closeScanner: "Close",
  },
  camera: {
    off: "Camera access is turned off",
    offBody: "Turn on camera access for Hum in Settings to scan QR labels.",
    settings: "Open Settings",
  },
  refusedLabel:
    "A QR label may have been printed for it. That label opens nothing. Take it off the machine.",
};
