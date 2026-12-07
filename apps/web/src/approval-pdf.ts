import type { PDFDocumentProxy, PDFPageProxy, PDFWorker } from "pdfjs-dist";

/** The parts of pdf.js this needs, so a test can pass the build that runs in Node. */
export type PdfJs = Pick<typeof import("pdfjs-dist"), "getDocument" | "OPS">;

/** What the PDF format counts as white space. */
const SPACE = "[\\0\\t\\n\\f\\r ]";
const LAST_POINTER = new RegExp(
  `startxref${SPACE}+(\\d+)${SPACE}*(?:%%EOF${SPACE}*)?$`,
);
const CROSS_REFERENCE = new RegExp(
  `^${SPACE}*(?:xref${SPACE}+\\d|\\d+${SPACE}+\\d+${SPACE}+obj\\b(?:(?!endobj)[\\s\\S])*?/Type${SPACE}*/XRef\\b)`,
);

/**
 * Whether the bytes end the way a PDF ends: the last thing in the file is a
 * `startxref` that points at a cross-reference section, with at most the
 * `%%EOF` line after it (pdf.js reads the file without that line). A file
 * cut inside its body has lost the pointer. One cut inside a later save, or
 * with anything else after its last whole save, still holds the earlier
 * save's pointer, and pdf.js would quietly draw that earlier save.
 */
export function endsWhole(bytes: Uint8Array): boolean {
  const text = (part: Uint8Array) => new TextDecoder("latin1").decode(part);
  const pointer = LAST_POINTER.exec(text(bytes.subarray(-2048)));
  if (!pointer) return false;
  const at = Number(pointer[1]);
  return CROSS_REFERENCE.test(text(bytes.subarray(at, at + 2048)));
}

/**
 * Refuses a page pdf.js didn't read whole. Told to stop at errors, pdf.js
 * ends the page's operator list at the first one without failing, so that
 * list comes out shorter than the one it builds when it skips them. A
 * picture that didn't decode arrives as nothing, in both.
 */
async function readPage(
  pdfjs: PdfJs,
  page: PDFPageProxy,
  stopping: PDFPageProxy,
): Promise<void> {
  const [list, stopped] = await Promise.all([
    page.getOperatorList(),
    stopping.getOperatorList(),
  ]);
  if (
    stopped.fnArray.length !== list.fnArray.length ||
    list.fnArray.some((op, index) => op !== stopped.fnArray[index])
  )
    throw new Error("pdf.js skipped part of a page");
  for (const [index, fn] of list.fnArray.entries()) {
    if (
      fn !== pdfjs.OPS.paintImageXObject &&
      fn !== pdfjs.OPS.paintImageXObjectRepeat
    )
      continue;
    const id: string = list.argsArray[index][0];
    const held = id.startsWith("g_") ? page.commonObjs : page.objs;
    const picture = await new Promise((resolve) => held.get(id, resolve));
    if (!picture) throw new Error("A picture on a page didn't decode");
  }
}

/**
 * What pdf.js reads with: the folder its JBIG2 and JPEG 2000 decoders load
 * from (with the trailing slash), and in a browser the worker to read in.
 */
export interface PdfReading {
  wasmUrl: string;
  worker?: PDFWorker;
}

/**
 * Opens a safety procedure's PDF for the person approving it, or throws
 * when pdf.js can't read all of it: the bytes stop early, the document
 * doesn't open, or any page holds something pdf.js would skip. pdf.js is
 * built to show what it can of a damaged file, which is right for reading
 * and wrong for approving. The document that comes back is the forgiving
 * one, to draw; the caller destroys its `loadingTask`.
 */
export async function openForApproval(
  pdfjs: PdfJs,
  bytes: Uint8Array,
  reading: PdfReading,
): Promise<PDFDocumentProxy> {
  if (!endsWhole(bytes)) throw new Error("The PDF ends early");
  const open = (stopAtErrors: boolean) =>
    pdfjs.getDocument({
      data: bytes.slice(),
      stopAtErrors,
      disableWorkerRendering: true,
      ...reading,
    });
  const shown = open(false);
  const stopping = open(true);
  try {
    const [pdf, check] = await Promise.all([shown.promise, stopping.promise]);
    for (let n = 1; n <= pdf.numPages; n++)
      await readPage(pdfjs, await pdf.getPage(n), await check.getPage(n));
    return pdf;
  } catch (error) {
    await shown.destroy();
    throw error;
  } finally {
    await stopping.destroy();
  }
}
