// Invented one-page PDFs, small enough to read here, for the checks a
// safety procedure passes before Approve vN shows.

const PAGE_TEXT = "BT /F1 18 Tf 20 100 Td (Lock out the drive motor) Tj ET";
const NOT_A_JPEG = "not a picture, invented";
const FONT = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";

function pdfOf(content: string, resources: string, extra: string[]): string {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R /Resources << ${resources} >> >>`,
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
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

const whole = pdfOf(PAGE_TEXT, "/Font << /F1 5 0 R >>", [FONT]);
const body = whole.indexOf("xref\n0");

export const pdfs = {
  whole: bytesOf(whole),
  cutInBody: bytesOf(whole.slice(0, whole.indexOf("endstream") - 10)),
  /** A whole file, then the start of a later save that was cut off. */
  cutInLaterSave: bytesOf(
    `${whole}6 0 obj\n<< /Length 9000 >>\nstream\n${"0 0 m 9 9 l S\n".repeat(200)}`,
  ),
  withoutEofLine: bytesOf(whole.replace(/%%EOF\n$/, "")),
  /** `%PDF-` and `%%EOF` in place, every object between them overwritten. */
  brokenBody: bytesOf(`%PDF-1.4\n${"#".repeat(body - 9)}${whole.slice(body)}`),
  /** Opens and has one page, which draws a picture its resources don't hold. */
  pageWithError: bytesOf(
    pdfOf(
      `${PAGE_TEXT} q 100 0 0 100 0 0 cm /Im1 Do Q`,
      "/Font << /F1 5 0 R >>",
      [FONT],
    ),
  ),
  /** Opens and has one page, whose only picture isn't a JPEG at all. */
  pictureThatFails: bytesOf(
    pdfOf("q 100 0 0 100 50 50 cm /Im1 Do Q", "/XObject << /Im1 5 0 R >>", [
      `<< /Type /XObject /Subtype /Image /Width 2 /Height 2 /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /DCTDecode /Length ${NOT_A_JPEG.length} >>\nstream\n${NOT_A_JPEG}\nendstream`,
    ]),
  ),
};
