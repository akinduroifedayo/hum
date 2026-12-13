import { randomBytes } from "node:crypto";
import { Readable } from "node:stream";
import { createDeflate } from "node:zlib";
import { PDFDocument, rgb, StandardFonts } from "pdf-lib";

// Invented PDFs for the page reader (#525).

/** One PDF page per text, and `extra` bytes that don't pack, as photos do. */
export async function pdfOf(
  pages: readonly string[],
  extra = 0,
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (const text of pages) {
    const page = pdf.addPage();
    for (const [at, line] of text.split("\n").entries())
      page.drawText(line, { x: 40, y: 780 - at * 14, size: 10, font });
  }
  if (extra) await pdf.attach(randomBytes(extra), "photos.bin");
  return pdf.save();
}

/** Pages with a picture on them and no text, as a scanner makes them. */
export async function scanOf(count: number): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  for (let at = 0; at < count; at += 1)
    pdf.addPage().drawRectangle({
      x: 40,
      y: 40,
      width: 400,
      height: 600,
      color: rgb(0.9, 0.9, 0.9),
    });
  return pdf.save();
}

function rawPdf(content: Buffer, filter: string, trailer = ""): Buffer {
  const objects = [
    Buffer.from("<< /Type /Catalog /Pages 2 0 R >>"),
    Buffer.from("<< /Type /Pages /Kids [3 0 R] /Count 1 >>"),
    Buffer.from(
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Contents 4 0 R >>",
    ),
    Buffer.concat([
      Buffer.from(`<< /Length ${content.length}${filter} >>\nstream\n`),
      content,
      Buffer.from("\nendstream"),
    ]),
  ];
  const parts = [Buffer.from("%PDF-1.4\n")];
  const starts: number[] = [];
  let at = 9;
  for (const [index, body] of objects.entries()) {
    const whole = Buffer.concat([
      Buffer.from(`${index + 1} 0 obj\n`),
      body,
      Buffer.from("\nendobj\n"),
    ]);
    starts.push(at);
    at += whole.length;
    parts.push(whole);
  }
  const rows = starts
    .map((start) => `${String(start).padStart(10, "0")} 00000 n \n`)
    .join("");
  parts.push(
    Buffer.from(
      `xref\n0 5\n0000000000 65535 f \n${rows}trailer\n<< /Size 5 /Root 1 0 R ${trailer} >>\nstartxref\n${at}\n%%EOF\n`,
    ),
  );
  return Buffer.concat(parts);
}

/** A PDF that opens only with a password nobody gave. */
export const lockedPdf = () =>
  rawPdf(
    Buffer.from("BT ET"),
    "",
    `/ID [<${"01".repeat(16)}> <${"01".repeat(16)}>] /Encrypt << /Filter /Standard /V 1 /R 2 /P -4 /O <${"ab".repeat(32)}> /U <${"cd".repeat(32)}> >>`,
  );

/** A small file whose one page unpacks to `megabytes` of blanks. */
export async function bombPdf(megabytes: number): Promise<Buffer> {
  const blank = Buffer.alloc(1024 * 1024, " ");
  const packed = Readable.from(
    (function* () {
      for (let at = 0; at < megabytes; at += 1) yield blank;
    })(),
  ).pipe(createDeflate());
  return rawPdf(Buffer.concat(await packed.toArray()), " /Filter /FlateDecode");
}
