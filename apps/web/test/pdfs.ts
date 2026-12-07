// Invented PDFs, small enough to read here, for the checks a safety
// procedure passes before Approve vN shows.

const PAGE_TEXT = "BT /F1 18 Tf 20 100 Td (Lock out the drive motor) Tj ET";
const DRAW_PICTURE = "q 100 0 0 100 50 50 cm /Im1 Do Q";
const NOT_A_JPEG = "not a picture, invented";
const FONT = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";

interface Page {
  content: string;
  resources: string;
}

/** Pages are objects 3 and 4, 5 and 6, and so on; `extra` objects follow the last page. */
function pdfOf(pages: Page[], extra: string[]): string {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pages.map((_, index) => `${3 + 2 * index} 0 R`).join(" ")}] /Count ${pages.length} >>`,
    ...pages.flatMap((page, index) => [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents ${4 + 2 * index} 0 R /Resources << ${page.resources} >> >>`,
      `<< /Length ${page.content.length} >>\nstream\n${page.content}\nendstream`,
    ]),
    ...extra,
  ];
  let text = "%PDF-1.4\n";
  const offsets = objects.map((body, index) => {
    const at = text.length;
    text += `${index + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = text.length;
  text += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const at of offsets)
    text += `${String(at).padStart(10, "0")} 00000 n \n`;
  return `${text}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
}

const bytesOf = (text: string) =>
  Uint8Array.from(text, (char) => char.charCodeAt(0));

/** A page of text in the font at object `font`. */
const words = (font: number): Page => ({
  content: PAGE_TEXT,
  resources: `/Font << /F1 ${font} 0 R >>`,
});

/** A page that draws the picture at object `picture`. */
const drawing = (picture: number): Page => ({
  content: DRAW_PICTURE,
  resources: `/XObject << /Im1 ${picture} 0 R >>`,
});

const picture = (filter: string, bits: number, data: string, size = 8) =>
  `<< /Type /XObject /Subtype /Image /Width ${size} /Height ${size} /ColorSpace /DeviceGray /BitsPerComponent ${bits} /Filter /${filter} /Length ${data.length} >>\nstream\n${data}\nendstream`;

const fromHex = (hex: string) =>
  hex.replace(/(..)/g, (_, byte) =>
    String.fromCharCode(Number.parseInt(byte, 16)),
  );

/** An 8 by 8 picture with one dark quarter, as an embedded JBIG2 stream: a page segment, then one generic region. */
const JBIG2_PICTURE = fromHex(
  "000000003000010000001300000008000000080000000000000000000000" +
    "000000012600010000001900000008000000080000000000000000000126afff1f001001",
);

/** The same picture as a JPEG 2000 file. */
const JPX_PICTURE = atob(
  "AAAADGpQICANCocKAAAAFGZ0eXBqcDIgAAAAAGpwMiAAAAAtanAyaAAAABZpaGRyAAAACAAAAAgAAQcHAAAAAAAPY29scgEAAAAAABEAAACtanAyY/9P/1EAKQAAAAAACAAAAAgAAAAAAAAAAAAAAAgAAAAIAAAAAAAAAAAAAQcBAf9SAAwAAAABAAAEBAAB/1wABEBA/2QAJQABQ3JlYXRlZCBieSBPcGVuSlBFRyB2ZXJzaW9uIDIuNS40/5AACgAAAAAAOwAB/5PfgVARUEIMzWE/QxDRCEhE2ZgGEg1J3gprSEAH8YHlTIJQAwPKmQSgBgeVMj//2Q==",
);

const whole = pdfOf([words(5)], [FONT]);
const twoPages = pdfOf([words(7), words(7)], [FONT]);
const body = whole.indexOf("xref\n0");

export const pdfs = {
  whole: bytesOf(whole),
  twoPages: bytesOf(twoPages),
  cutInBody: bytesOf(whole.slice(0, whole.indexOf("endstream") - 10)),
  /** A whole file, then the start of a later save that was cut off. */
  cutInLaterSave: bytesOf(
    `${whole}6 0 obj\n<< /Length 9000 >>\nstream\n${"0 0 m 9 9 l S\n".repeat(200)}`,
  ),
  /** The same, with only a few bytes of the later save: pdf.js draws the save before it. */
  cutEarlyInLaterSave: bytesOf(
    `${whole}6 0 obj\n<< /Length 9000 >>\nstream\n0 0 m`,
  ),
  withoutEofLine: bytesOf(whole.replace(/%%EOF\n$/, "")),
  /** `%PDF-` and `%%EOF` in place, every object between them overwritten. */
  brokenBody: bytesOf(`%PDF-1.4\n${"#".repeat(body - 9)}${whole.slice(body)}`),
  /** Opens and has one page, which draws a picture its resources don't hold. */
  pageWithError: bytesOf(
    pdfOf([{ ...words(5), content: `${PAGE_TEXT} ${DRAW_PICTURE}` }], [FONT]),
  ),
  /** Opens and has one page, whose only picture isn't a JPEG at all. */
  pictureThatFails: bytesOf(
    pdfOf([drawing(5)], [picture("DCTDecode", 8, NOT_A_JPEG, 2)]),
  ),
  /** Two pages, cut inside the second one. */
  cutInLaterPage: bytesOf(
    twoPages.slice(0, twoPages.lastIndexOf("endstream") - 10),
  ),
  /** Page 1 is fine; page 2 draws a picture its resources don't hold. */
  laterPageWithError: bytesOf(
    pdfOf(
      [words(7), { ...words(7), content: `${PAGE_TEXT} ${DRAW_PICTURE}` }],
      [FONT],
    ),
  ),
  /** Page 1 is fine; page 2's only picture isn't a JPEG at all. */
  laterPageWithPictureThatFails: bytesOf(
    pdfOf(
      [words(7), drawing(8)],
      [FONT, picture("DCTDecode", 8, NOT_A_JPEG, 2)],
    ),
  ),
  /** One page whose picture is JBIG2, as scanners save black and white. */
  jbig2Picture: bytesOf(
    pdfOf([drawing(5)], [picture("JBIG2Decode", 1, JBIG2_PICTURE)]),
  ),
  /** One page whose picture is JPEG 2000. */
  jpxPicture: bytesOf(
    pdfOf([drawing(5)], [picture("JPXDecode", 8, JPX_PICTURE)]),
  ),
};
