import { readFile } from "node:fs/promises";
import { FONT_METRICS } from "./metrics.ts";
import type { LabelFonts } from "./pdf.ts";

/** The label fonts read from `fonts/`, for the server and tests. */
export async function nodeLabelFonts(): Promise<LabelFonts> {
  const read = (font: keyof typeof FONT_METRICS) =>
    readFile(
      new URL(`../fonts/${FONT_METRICS[font].file}`, import.meta.url),
    ).then((b) => new Uint8Array(b));
  return {
    semibold: await read("semibold"),
    bold: await read("bold"),
    mono: await read("mono"),
  };
}
