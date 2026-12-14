import { writeFile } from "node:fs/promises";
import { pdfOf } from "../test/pdfs.ts";

// An invented manual and description for drafting a PM with the development
// fake (#525). `node apps/server/dev/sample-manual.ts sample-manual.pdf`
// writes the manual as a PDF to upload as a technical document. Page 41 is a
// safety step Hum leaves out; page 42 drafts the schedule; page 44 drafts the
// steps, one a reading with a limit, and two parts. Mode and urgency find no
// support.

export const SAMPLE_MANUAL_PAGES = [
  "Contents\nSafety 41\nInlet filter service 42\nSteps and parts 44",
  "Safety\n- Lock out and isolate the compressor before opening the housing",
  "Inlet filter service\nReplace the inlet air filter every 3 months.\nOrder parts 14 days ahead of the service.\nThe service takes about 1.5 hours.",
  "Notes\nKeep the service log with the compressor.",
  "Steps and parts\n- Check drive belt tension\n- Read the filter pressure drop, at most 0.5 bar\n- Wipe the filter housing\nUse filter element AF-220 (1 off) and hose clamp HC-40 (2 off).",
];
/** The page number each entry of `SAMPLE_MANUAL_PAGES` prints as. */
export const SAMPLE_FIRST_PAGE = 40;

export const SAMPLE_DESCRIPTION =
  "Belt and filter check every month.\n- Check drive belt tension\n- Read the filter pressure drop, at most 0.5 bar\nUse filter element AF-220 (1 off).";

if (import.meta.main) {
  const out = process.argv[2];
  if (!out) throw new Error("Give the PDF's path");
  // Blank pages before the manual's own, so its page numbers read true.
  const blank = Array.from({ length: SAMPLE_FIRST_PAGE - 1 }, () => " ");
  await writeFile(out, await pdfOf([...blank, ...SAMPLE_MANUAL_PAGES]));
}
