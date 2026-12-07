import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";

/** The parts of pdf.js this needs, so a test can pass the build that runs in Node. */
export type PdfJs = Pick<typeof import("pdfjs-dist"), "getDocument" | "OPS">;

/**
 * Whether the bytes end the way a PDF ends: a `startxref` that points at a
 * cross-reference section. A file cut inside its body has lost it, and
 * pdf.js would still piece together whatever pages survive. The `%%EOF`
 * line after it isn't needed to read the file.
 */
export function endsWhole(bytes: Uint8Array): boolean {
  const text = (part: Uint8Array) => new TextDecoder("latin1").decode(part);
  const tail = text(bytes.subarray(-2048));
  const pointer = /^startxref\s+(\d+)/.exec(
    tail.slice(Math.max(0, tail.lastIndexOf("startxref"))),
  );
  if (!pointer) return false;
  const at = Number(pointer[1]);
  return /^\s*(xref|\d+\s+\d+\s+obj)/.test(text(bytes.subarray(at, at + 64)));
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
  if (stopped.fnArray.length !== list.fnArray.length)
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
 * Opens a safety procedure's PDF for the person approving it, or throws
 * when pdf.js can't read all of it: the bytes stop early, the document
 * doesn't open, or a page holds something pdf.js would skip. pdf.js is
 * built to show what it can of a damaged file, which is right for reading
 * and wrong for approving. The document that comes back is the forgiving
 * one, to draw; the caller destroys its `loadingTask`.
 */
export async function openForApproval(
  pdfjs: PdfJs,
  bytes: Uint8Array,
): Promise<PDFDocumentProxy> {
  if (!endsWhole(bytes)) throw new Error("The PDF ends early");
  const open = (stopAtErrors: boolean) =>
    pdfjs.getDocument({
      data: bytes.slice(),
      stopAtErrors,
      useWasm: false,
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
