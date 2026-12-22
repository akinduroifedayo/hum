import assert from "node:assert/strict";
import { it } from "node:test";
import { PDFDocument } from "pdf-lib";
import { measure } from "../src/layout.ts";
import { nodeLabelFonts } from "../src/node-fonts.ts";
import {
  type ReportPdfBlock,
  reportPdf,
  wrapReportText,
} from "../src/report-pdf.ts";

const style = { font: "semibold", size: 9 } as const;

it("keeps every character within the width, splitting only a word too long", () => {
  const word = "W".repeat(40);
  const lines = wrapReportText(`Sample repair ${word} done`, style, 80);
  assert.equal(lines.join("").replaceAll(" ", ""), `Samplerepair${word}done`);
  for (const line of lines)
    assert.ok(measure(line, style.font, style.size) <= 80, line);
  assert.deepEqual(wrapReportText("  ", style, 80), []);
});

it("drops characters that would reorder or hide what is printed", () => {
  assert.deepEqual(
    wrapReportText("Filler\u202e F-1\u200b\u0007 ok", style, 500),
    ["Filler F-1 ok"],
  );
});

it("runs a long table and one very tall row over several pages", async () => {
  const fonts = await nodeLabelFonts();
  const make = async (blocks: ReportPdfBlock[]) =>
    PDFDocument.load(
      await reportPdf({
        organisation: "Example Foods Ltd",
        title: "Weekly backlog",
        facts: ["Example Bottling 1"],
        blocks,
        pageText: (page, pages) => `${page} / ${pages}`,
        fonts,
      }),
    );
  const short = await make([{ kind: "text", text: "First\n\nSecond" }]);
  assert.equal(short.getPageCount(), 1);
  assert.equal(short.getTitle(), "Weekly backlog");
  const columns = ["Work order", "Title"];
  const rows = Array.from({ length: 200 }, (_, n) => [`WO-${n}`, "Repair"]);
  const long = await make([{ kind: "table", columns, rows }]);
  assert.ok(long.getPageCount() > 2);
  const tall = await make([
    { kind: "table", columns, rows: [["WO-1", "word ".repeat(4000)]] },
  ]);
  assert.ok(tall.getPageCount() > 1);
});
