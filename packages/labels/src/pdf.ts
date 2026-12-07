import { t } from "@hum/i18n/session";
import type { LabelOptions, LabelRecord } from "@hum/session";
import { labelLink } from "@hum/session";
import fontkit from "@pdf-lib/fontkit";
import {
  fill,
  grayscale,
  PDFDocument,
  type PDFFont,
  type PDFPage,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  setFillingGrayscaleColor,
} from "pdf-lib";
import {
  drawLabel,
  type LabelDrawing,
  type LabelFont,
  pageLayout,
  paginate,
  pinPath,
} from "./layout.ts";
import { qrMatrix, qrRuns } from "./qr.ts";

/** The bytes of each label font in `fonts/`, read however the platform reads files. */
export type LabelFonts = Record<LabelFont, Uint8Array>;

export interface LabelsPdfInput {
  records: ReadonlyArray<LabelRecord & { copies: number }>;
  options: LabelOptions;
  /** The Hum server the links point at, with no trailing slash. */
  server: string;
  fonts: LabelFonts;
}

const BLACK = grayscale(0);

function drawOne(
  page: PDFPage,
  fonts: Record<LabelFont, PDFFont>,
  drawing: LabelDrawing,
  runs: Array<[number, number, number]>,
  originX: number,
  originY: number,
): void {
  const pageH = page.getHeight();
  const { module, x, y } = drawing.qr;
  page.pushOperators(
    pushGraphicsState(),
    setFillingGrayscaleColor(0),
    ...runs.map(([row, col, len]) =>
      rectangle(
        originX + x + col * module,
        pageH - (originY + y + (row + 1) * module),
        len * module,
        module,
      ),
    ),
    fill(),
    popGraphicsState(),
  );
  for (const run of drawing.texts)
    page.drawText(run.text, {
      x: originX + run.x,
      y: pageH - (originY + run.baseline),
      size: run.size,
      font: fonts[run.font],
      color: BLACK,
    });
  if (drawing.divider)
    page.drawLine({
      start: {
        x: originX + drawing.divider.x1,
        y: pageH - (originY + drawing.divider.y),
      },
      end: {
        x: originX + drawing.divider.x2,
        y: pageH - (originY + drawing.divider.y),
      },
      thickness: 1,
      color: BLACK,
    });
  if (drawing.pin)
    page.drawSvgPath(pinPath(drawing.pin), {
      x: originX,
      y: pageH - originY,
      borderColor: BLACK,
      borderWidth: 1.1,
    });
}

/**
 * The labels as one PDF at the exact label size (thermal sizes: one label a
 * page) or on the office sheet's stock. Pure black on white, vector QR codes,
 * fonts embedded. Copies of one record share its QR code.
 */
export async function labelsPdf(input: LabelsPdfInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(t("session.labels.pdfTitle"));
  // i18n-ignore: the product name
  doc.setCreator("Hum");
  // i18n-ignore: the product name
  doc.setProducer("Hum");
  const fonts = {
    semibold: await doc.embedFont(input.fonts.semibold, { subset: true }),
    bold: await doc.embedFont(input.fonts.bold, { subset: true }),
    mono: await doc.embedFont(input.fonts.mono, { subset: true }),
  };
  const { size, stock, cut_guides } = input.options;
  const layout = pageLayout(input.options);
  const drawn = new Map<
    LabelRecord & { copies: number },
    { drawing: LabelDrawing; runs: Array<[number, number, number]> }
  >();
  const drawingOf = (record: LabelRecord & { copies: number }) => {
    let found = drawn.get(record);
    if (!found) {
      const link = labelLink(input.server, record);
      const matrix = qrMatrix(link);
      found = {
        drawing: drawLabel(record, link, size, stock, matrix),
        runs: qrRuns(matrix),
      };
      drawn.set(record, found);
    }
    return found;
  };

  for (const labels of paginate(input.records, size)) {
    const page = doc.addPage([layout.w, layout.h]);
    labels.forEach((record, i) => {
      const slot = layout.slots[i];
      if (!slot) return;
      const { drawing, runs } = drawingOf(record);
      drawOne(page, fonts, drawing, runs, slot.x, slot.y);
    });
    if (size === "sheet" && cut_guides)
      for (const slot of layout.slots)
        page.drawRectangle({
          x: slot.x,
          y: layout.h - slot.y - slot.h,
          width: slot.w,
          height: slot.h,
          borderColor: BLACK,
          borderWidth: 0.5,
          borderDashArray: [3, 2],
        });
  }
  return doc.save();
}
