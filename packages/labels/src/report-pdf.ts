import fontkit from "@pdf-lib/fontkit";
import { grayscale, PDFDocument } from "pdf-lib";
import { type LabelFont, MM, measure } from "./layout.ts";
import type { LabelFonts } from "./pdf.ts";

export interface ReportPdfBar {
  label: string;
  value: string;
  /** How much of the full width it fills, from 0 to 1. */
  share: number;
}

export type ReportPdfBlock =
  | { kind: "heading" | "text" | "figure"; text: string }
  | { kind: "bars"; bars: readonly ReportPdfBar[] }
  | {
      kind: "table";
      columns: readonly string[];
      rows: readonly (readonly string[])[];
    };

/** A checked picture file: `reportPdf` embeds it as it is. */
export interface ReportPdfLogo {
  format: "png" | "jpeg";
  bytes: Uint8Array;
}

export interface ReportPdfInput {
  /** Printed above the organisation's name on the first page. */
  logo?: ReportPdfLogo | null;
  organisation: string;
  title: string;
  /** Lines under the title, such as the site and the time. */
  facts: readonly string[];
  blocks: readonly ReportPdfBlock[];
  pageText: (page: number, pages: number) => string;
  fonts: LabelFonts;
}

interface Style {
  font: Extract<LabelFont, "semibold" | "bold">;
  size: number;
  leading: number;
}

const WIDTH = 210 * MM;
const HEIGHT = 297 * MM;
const MARGIN = 15 * MM;
const BODY = WIDTH - 2 * MARGIN;
const BOTTOM = HEIGHT - MARGIN - 14;
const GAP = 6;
const BAR_LABEL = BODY * 0.35;
const BAR_VALUE = BODY * 0.2;
const LOGO_WIDTH = 60 * MM;
const LOGO_HEIGHT = 16 * MM;
const BLACK = grayscale(0);
const RULE = grayscale(0.75);

const STYLES = {
  title: { font: "bold", size: 18, leading: 23 },
  heading: { font: "bold", size: 12, leading: 16 },
  figure: { font: "bold", size: 20, leading: 26 },
  text: { font: "semibold", size: 9, leading: 13 },
  head: { font: "bold", size: 7.5, leading: 10 },
  cell: { font: "semibold", size: 7.5, leading: 10 },
} as const satisfies Record<string, Style>;

/** Drops characters that draw nothing but can reorder or hide the rest. */
const printable = (text: string) =>
  text.replace(/[\p{Cf}\p{Cs}]/gu, "").replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, " ");

/** Every character of one paragraph in lines of `width`; a word too long for one line is split. */
export function wrapReportText(
  text: string,
  { font, size }: Pick<Style, "font" | "size">,
  width: number,
): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of printable(text).split(/\s+/).filter(Boolean)) {
    const longer = line ? `${line} ${word}` : word;
    if (measure(longer, font, size) <= width) {
      line = longer;
      continue;
    }
    if (line) lines.push(line);
    line = "";
    for (const char of word) {
      if (line && measure(line + char, font, size) > width) {
        lines.push(line);
        line = "";
      }
      line += char;
    }
  }
  return line ? [...lines, line] : lines;
}

/**
 * A report as one A4 PDF, black on white, with the label fonts embedded. Only
 * the logo keeps its own colours.
 */
export async function reportPdf({
  logo,
  organisation,
  title,
  facts,
  blocks,
  pageText,
  fonts: files,
}: ReportPdfInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(printable(title));
  // i18n-ignore: the product name
  doc.setCreator("Hum");
  // i18n-ignore: the product name
  doc.setProducer("Hum");
  const fonts = {
    semibold: await doc.embedFont(files.semibold, { subset: true }),
    bold: await doc.embedFont(files.bold, { subset: true }),
  };
  let page = doc.addPage([WIDTH, HEIGHT]);
  let y = MARGIN;

  /** Starts a new page when `height` doesn't fit on this one. */
  function turned(height: number): boolean {
    if (y + height <= BOTTOM || y === MARGIN) return false;
    page = doc.addPage([WIDTH, HEIGHT]);
    y = MARGIN;
    return true;
  }

  const put = (text: string, x: number, { font, size }: Style, down = 0) =>
    page.drawText(text, {
      x,
      y: HEIGHT - y - down - size,
      size,
      font: fonts[font],
      color: BLACK,
    });

  function rule() {
    page.drawLine({
      start: { x: MARGIN, y: HEIGHT - y },
      end: { x: MARGIN + BODY, y: HEIGHT - y },
      thickness: 0.5,
      color: RULE,
    });
    y += 3;
  }

  function write(text: string, style: Style) {
    for (const paragraph of text.split("\n")) {
      const lines = wrapReportText(paragraph, style, BODY);
      for (const line of lines.length > 0 ? lines : [""]) {
        turned(style.leading);
        if (line) put(line, MARGIN, style);
        y += style.leading;
      }
    }
  }

  function drawBars(bars: readonly ReportPdfBar[]) {
    const { leading } = STYLES.text;
    const full = BODY - BAR_LABEL - BAR_VALUE;
    for (const { label, value, share } of bars) {
      const labels = wrapReportText(label, STYLES.text, BAR_LABEL - GAP);
      const values = wrapReportText(value, STYLES.text, BAR_VALUE - GAP);
      const height = Math.max(1, labels.length, values.length) * leading;
      turned(height + GAP);
      labels.forEach((line, n) => {
        put(line, MARGIN, STYLES.text, n * leading);
      });
      values.forEach((line, n) => {
        put(line, MARGIN + BAR_LABEL + full + GAP, STYLES.text, n * leading);
      });
      const width = full * Math.min(1, Math.max(0, share));
      if (width > 0)
        page.drawRectangle({
          x: MARGIN + BAR_LABEL,
          y: HEIGHT - y - leading + 2,
          width,
          height: leading - 4,
          color: BLACK,
        });
      y += height + GAP;
    }
  }

  function drawTable(
    columns: readonly string[],
    rows: readonly (readonly string[])[],
  ) {
    const width = BODY / columns.length;
    const linesOf = (row: readonly string[], style: Style) =>
      row.map((cell) => wrapReportText(cell, style, width - GAP));
    const heightOf = (cells: string[][], { leading }: Style) =>
      Math.max(1, ...cells.map((lines) => lines.length)) * leading;
    const drawLine = (cells: string[][], n: number, style: Style) => {
      cells.forEach((lines, column) => {
        const line = lines[n];
        if (line) put(line, MARGIN + column * width, style);
      });
      y += style.leading;
    };
    const head = linesOf(columns, STYLES.head);
    const headHeight = heightOf(head, STYLES.head) + 3;
    const drawHead = () => {
      for (let n = 0; n < (headHeight - 3) / STYLES.head.leading; n += 1)
        drawLine(head, n, STYLES.head);
      rule();
    };

    turned(headHeight + STYLES.cell.leading);
    drawHead();
    for (const row of rows) {
      const cells = linesOf(row, STYLES.cell);
      const height = heightOf(cells, STYLES.cell);
      const fitsOnePage = height + headHeight <= BOTTOM - MARGIN;
      if (fitsOnePage && turned(height)) drawHead();
      for (let n = 0; n < height / STYLES.cell.leading; n += 1) {
        if (turned(STYLES.cell.leading)) drawHead();
        drawLine(cells, n, STYLES.cell);
      }
      rule();
    }
    y += GAP;
  }

  async function drawLogo({ format, bytes }: ReportPdfLogo) {
    const ownBytes = new Uint8Array(bytes);
    const image = await (format === "png"
      ? doc.embedPng(ownBytes)
      : doc.embedJpg(ownBytes));
    const { width, height } = image.scale(
      Math.min(1, LOGO_WIDTH / image.width, LOGO_HEIGHT / image.height),
    );
    page.drawImage(image, { x: MARGIN, y: HEIGHT - y - height, width, height });
    y += height + GAP;
  }

  if (logo) await drawLogo(logo);
  write(organisation, STYLES.heading);
  write(title, STYLES.title);
  for (const fact of facts) write(fact, STYLES.text);
  for (const block of blocks) {
    switch (block.kind) {
      case "heading":
        y += 2 * GAP;
        turned(5 * STYLES.heading.leading);
        write(block.text, STYLES.heading);
        break;
      case "bars":
        drawBars(block.bars);
        break;
      case "table":
        drawTable(block.columns, block.rows);
        break;
      default:
        write(block.text, STYLES[block.kind]);
    }
  }

  const pages = doc.getPages();
  pages.forEach((each, n) => {
    each.drawText(printable(pageText(n + 1, pages.length)), {
      x: MARGIN,
      y: MARGIN - STYLES.cell.size,
      size: STYLES.cell.size,
      font: fonts.semibold,
      color: BLACK,
    });
  });
  return doc.save();
}
