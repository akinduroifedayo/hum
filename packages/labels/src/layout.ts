import {
  type LabelOptions,
  type LabelRecord,
  type LabelSize,
  type LabelStock,
  labelsPerPage,
} from "@hum/session";
import { FONT_METRICS } from "./metrics.ts";
import { type QrMatrix, qrMatrix, qrRuns } from "./qr.ts";

/** Every length here is in PDF points (1/72 in), measured from the top left. */
export const MM = 72 / 25.4;
const IN = 72;

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type LabelFont = keyof typeof FONT_METRICS;

/** One line of text on a label: `baseline` is from the label's top. */
export interface TextRun {
  text: string;
  font: LabelFont;
  size: number;
  x: number;
  baseline: number;
}

/** Where things sit on one label, before any text is set. */
interface Face {
  w: number;
  h: number;
  qr: Box;
  text: Box;
  /** Text block centred in `text` (else from its top). */
  centre: boolean;
  codeSize: number;
  nameSize: number;
  nameLines: number;
  divider: { x1: number; x2: number; y: number } | null;
}

/** A sheet stock's page and the maker's template (DESIGN.md, office sheet). */
interface Stock {
  page: { w: number; h: number };
  label: { w: number; h: number };
  top: number;
  left: number;
  gap: number;
}

export const STOCKS: Record<LabelStock, Stock> = {
  avery_5163: {
    page: { w: 8.5 * IN, h: 11 * IN },
    label: { w: 4 * IN, h: 2 * IN },
    top: 0.5 * IN,
    left: 0.16 * IN,
    gap: 0.1875 * IN,
  },
  avery_l7173: {
    page: { w: 210 * MM, h: 297 * MM },
    label: { w: 99.1 * MM, h: 57 * MM },
    top: 6 * MM,
    left: 4.8 * MM,
    gap: 2.54 * MM,
  },
};

function face(size: LabelSize, stock: LabelStock): Face {
  if (size === "small") {
    // 25 × 50 mm landscape: 20 mm QR left, code over a 2-line name right.
    const qr = { x: 2.5 * MM, y: 2.5 * MM, w: 20 * MM, h: 20 * MM };
    return {
      w: 50 * MM,
      h: 25 * MM,
      qr,
      text: { x: 23.5 * MM, y: 2.5 * MM, w: 24 * MM, h: 20 * MM },
      centre: true,
      codeSize: 9,
      nameSize: 7.5,
      nameLines: 2,
      divider: null,
    };
  }
  if (size === "standard") {
    // 50 × 75 mm: 40 mm QR top, a 1 pt rule, code and a 2-line name below.
    return {
      w: 50 * MM,
      h: 75 * MM,
      qr: { x: 5 * MM, y: 4 * MM, w: 40 * MM, h: 40 * MM },
      text: { x: 5 * MM, y: 49 * MM, w: 40 * MM, h: 23 * MM },
      centre: false,
      codeSize: 13,
      nameSize: 10,
      nameLines: 2,
      divider: { x1: 5 * MM, x2: 45 * MM, y: 46.5 * MM },
    };
  }
  const { label } = STOCKS[stock];
  const pad = 4 * MM;
  const side = Math.min(label.h - 2 * pad, 42 * MM);
  const qr = { x: pad, y: (label.h - side) / 2, w: side, h: side };
  const textX = qr.x + side + 1 * MM;
  return {
    w: label.w,
    h: label.h,
    qr,
    text: { x: textX, y: pad, w: label.w - textX - pad, h: label.h - 2 * pad },
    centre: true,
    codeSize: 14,
    nameSize: 11,
    nameLines: 3,
    divider: null,
  };
}

/**
 * The QR code inside its box: the module size and where the first module
 * sits, keeping a white quiet zone of at least 4 modules and 2 mm.
 */
export function placeQr(
  box: Box,
  count: number,
): { module: number; x: number; y: number } {
  const side = Math.min(box.w, box.h);
  let module = side / (count + 8);
  if (4 * module < 2 * MM) module = (side - 4 * MM) / count;
  const quiet = (side - module * count) / 2;
  return { module, x: box.x + quiet, y: box.y + quiet };
}

const widthTables = new Map<LabelFont, Map<number, number>>();

function widths(font: LabelFont): Map<number, number> {
  let table = widthTables.get(font);
  if (!table) {
    table = new Map(
      FONT_METRICS[font].widths.split(",").map((pair) => {
        const [cp = "0", w = "0"] = pair.split(":");
        return [parseInt(cp, 36), parseInt(w, 36)];
      }),
    );
    widthTables.set(font, table);
  }
  return table;
}

/** The text's width in points, from the same font files the PDF embeds. */
export function measure(text: string, font: LabelFont, size: number): number {
  const table = widths(font);
  const metrics = FONT_METRICS[font];
  let units = 0;
  for (const char of text)
    units += table.get(char.codePointAt(0) ?? 0) ?? metrics.missing;
  return (units * size) / metrics.unitsPerEm;
}

const ELLIPSIS = "…";

function clip(
  text: string,
  font: LabelFont,
  size: number,
  width: number,
): string {
  if (measure(text, font, size) <= width) return text;
  const chars = [...text];
  while (
    chars.length > 0 &&
    measure(`${chars.join("")}${ELLIPSIS}`, font, size) > width
  )
    chars.pop();
  return `${chars.join("").trimEnd()}${ELLIPSIS}`;
}

/**
 * A name in at most `lines` lines of `width`: breaks only at spaces, so a
 * hyphenated name (`C-3`, `M-304`) or a code never splits; what doesn't fit
 * ends in `…`.
 */
export function wrapName(
  name: string,
  font: LabelFont,
  size: number,
  width: number,
  lines: number,
): string[] {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let i = 0;
  while (i < words.length && out.length < lines) {
    let line = words[i] ?? "";
    i++;
    if (measure(line, font, size) > width) {
      out.push(clip(line, font, size, width));
      if (i < words.length && out.length === lines) break;
      continue;
    }
    while (
      i < words.length &&
      measure(`${line} ${words[i]}`, font, size) <= width
    ) {
      line = `${line} ${words[i]}`;
      i++;
    }
    out.push(line);
  }
  if (i < words.length && out.length > 0) {
    const last = out.length - 1;
    out[last] = clip(`${out[last]}${ELLIPSIS}`, font, size, width);
    if (!out[last]?.endsWith(ELLIPSIS)) out[last] = `${out[last]}${ELLIPSIS}`;
  }
  return out;
}

/** Everything one label prints, from its own top left. */
export interface LabelDrawing {
  w: number;
  h: number;
  qr: QrMatrix & { module: number; x: number; y: number };
  texts: TextRun[];
  /** A location's pin mark; assets have none. */
  pin: Box | null;
  divider: { x1: number; x2: number; y: number } | null;
}

const LEADING = 1.2;

/**
 * One label. A coded record prints its QR code, mono code and name. A record
 * with no code yet (made on a phone, not uploaded) prints the QR code and its
 * name in the code's place: bold, the code's size, up to 3 lines. Nothing
 * stands in for the missing code (DESIGN.md, Printed before upload).
 */
export function drawLabel(
  record: LabelRecord,
  link: string,
  size: LabelSize,
  stock: LabelStock,
  matrix: QrMatrix = qrMatrix(link),
): LabelDrawing {
  const f = face(size, stock);
  const pinW = record.kind === "location" ? f.codeSize * 0.62 : 0;
  const pinGap = pinW > 0 ? f.codeSize * 0.3 : 0;
  const head = record.code ?? null;
  const headFont: LabelFont = head === null ? "bold" : "mono";
  const headLines =
    head === null
      ? wrapName(record.name, "bold", f.codeSize, f.text.w - pinW - pinGap, 3)
      : [head];
  const nameLines =
    head === null
      ? []
      : wrapName(record.name, "semibold", f.nameSize, f.text.w, f.nameLines);

  const headLead = f.codeSize * LEADING;
  const nameLead = f.nameSize * LEADING;
  const gap = nameLines.length > 0 ? f.codeSize * 0.25 : 0;
  const blockH =
    headLines.length * headLead + gap + nameLines.length * nameLead;
  const top = f.centre
    ? f.text.y + Math.max(0, (f.text.h - blockH) / 2)
    : f.text.y;

  // Where CSS puts the baseline in a line box of `lead`.
  const baseline = (
    font: LabelFont,
    s: number,
    lead: number,
    lineTop: number,
  ) => {
    const m = FONT_METRICS[font];
    const content = ((m.ascent - m.descent) / m.unitsPerEm) * s;
    return lineTop + (lead - content) / 2 + (m.ascent / m.unitsPerEm) * s;
  };
  const texts: TextRun[] = [];
  let y = top;
  for (const text of headLines) {
    texts.push({
      text,
      font: headFont,
      size: f.codeSize,
      x: f.text.x,
      baseline: baseline(headFont, f.codeSize, headLead, y),
    });
    y += headLead;
  }
  y += gap;
  for (const text of nameLines) {
    texts.push({
      text,
      font: "semibold",
      size: f.nameSize,
      x: f.text.x,
      baseline: baseline("semibold", f.nameSize, nameLead, y),
    });
    y += nameLead;
  }

  let pin: Box | null = null;
  const first = texts[0];
  if (pinW > 0 && first) {
    const cap =
      (FONT_METRICS[headFont].capHeight / FONT_METRICS[headFont].unitsPerEm) *
      f.codeSize;
    const firstWidth = measure(first.text, headFont, f.codeSize);
    pin = {
      x: first.x + firstWidth + pinGap,
      y: first.baseline - cap,
      w: pinW,
      h: cap,
    };
  }

  return {
    w: f.w,
    h: f.h,
    qr: { ...matrix, ...placeQr(f.qr, matrix.count) },
    texts,
    pin,
    divider: f.divider,
  };
}

/** The pin mark as an SVG path inside its box: a drop with a hole. */
export function pinPath(box: Box): string {
  const r = box.w / 2;
  const cx = box.x + r;
  const cy = box.y + r;
  const tip = box.y + box.h;
  const hole = r * 0.38;
  return [
    `M ${cx} ${tip}`,
    `C ${cx - r * 0.35} ${tip - r * 0.6} ${cx - r} ${cy + r * 0.55} ${cx - r} ${cy}`,
    `A ${r} ${r} 0 1 1 ${cx + r} ${cy}`,
    `C ${cx + r} ${cy + r * 0.55} ${cx + r * 0.35} ${tip - r * 0.6} ${cx} ${tip} Z`,
    `M ${cx + hole} ${cy} A ${hole} ${hole} 0 1 0 ${cx - hole} ${cy} A ${hole} ${hole} 0 1 0 ${cx + hole} ${cy} Z`,
  ].join(" ");
}

/** A page: its size, and where each label on it goes. */
export interface PagePlan {
  w: number;
  h: number;
  slots: Box[];
}

/** One page's label positions for a size; a thermal page is the label itself. */
export function pageLayout(
  options: Pick<LabelOptions, "size" | "stock">,
): PagePlan {
  if (options.size !== "sheet") {
    const f = face(options.size, options.stock);
    return { w: f.w, h: f.h, slots: [{ x: 0, y: 0, w: f.w, h: f.h }] };
  }
  const s = STOCKS[options.stock];
  const slots: Box[] = [];
  for (let row = 0; row < 5; row++)
    for (let col = 0; col < 2; col++)
      slots.push({
        x: s.left + col * (s.label.w + s.gap),
        y: s.top + row * s.label.h,
        w: s.label.w,
        h: s.label.h,
      });
  return { w: s.page.w, h: s.page.h, slots };
}

/** Each label to print, in order, copies side by side, split into pages. */
export function paginate<T extends { copies: number }>(
  entries: readonly T[],
  size: LabelSize,
): T[][] {
  const perPage = labelsPerPage(size);
  const pages: T[][] = [];
  let page: T[] = [];
  for (const entry of entries)
    for (let n = 0; n < entry.copies; n++) {
      page.push(entry);
      if (page.length === perPage) {
        pages.push(page);
        page = [];
      }
    }
  if (page.length > 0) pages.push(page);
  return pages;
}

/** Label print colours: pure black on white, also what previews draw (DESIGN.md, 55-01). */
export const PRINT_INK = "#000000";
export const PRINT_PAPER = "#FFFFFF";
/** The die-cut outline a sheet preview draws; preview chrome only, never printed. */
export const PREVIEW_DIE_CUT = "#D5D8DD";

/** A label's QR code as one SVG path, in its label's points. */
export function qrPath(drawing: LabelDrawing): string {
  const { module, x, y } = drawing.qr;
  return qrRuns(drawing.qr)
    .map(
      ([row, col, len]) =>
        `M${x + col * module} ${y + row * module}h${len * module}v${module}h${-len * module}z`,
    )
    .join("");
}
