import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type LabelRecord,
  labelLink,
  labelSizes,
  pageCount,
} from "@hum/session";
import { PDFDocument } from "pdf-lib";
import {
  drawLabel,
  MM,
  measure,
  pageLayout,
  paginate,
  placeQr,
  wrapName,
} from "../src/layout.ts";
import { nodeLabelFonts } from "../src/node-fonts.ts";
import { labelsPdf } from "../src/pdf.ts";
import { qrMatrix } from "../src/qr.ts";

const SERVER = "https://hum.example.test";
const asset: LabelRecord = {
  kind: "asset",
  id: "0f8e9764-1b2c-4d3e-8f90-a1b2c3d4e5f6",
  name: "Drive Motor M-304",
  code: "AST-0304",
};
const location: LabelRecord = {
  kind: "location",
  id: "1f8e9764-1b2c-4d3e-8f90-a1b2c3d4e5f6",
  name: "Line 3 Packaging",
  code: "LOC-0213",
};
const queued: LabelRecord = {
  kind: "asset",
  id: "2f8e9764-1b2c-4d3e-8f90-a1b2c3d4e5f6",
  name: "Case Sealer",
  code: null,
};

const close = (a: number, b: number) => Math.abs(a - b) < 0.01;

describe("label sizes match DESIGN.md exactly", () => {
  it("prints thermal labels one a page at 25 × 50 mm and 50 × 75 mm", () => {
    const small = pageLayout({ size: "small", stock: "avery_5163" });
    assert.ok(close(small.w, 50 * MM) && close(small.h, 25 * MM));
    const standard = pageLayout({ size: "standard", stock: "avery_5163" });
    assert.ok(close(standard.w, 50 * MM) && close(standard.h, 75 * MM));
    assert.equal(small.slots.length, 1);
  });

  it("matches Avery 5163 on Letter", () => {
    const sheet = pageLayout({ size: "sheet", stock: "avery_5163" });
    assert.deepEqual([sheet.w, sheet.h], [612, 792]);
    assert.equal(sheet.slots.length, 10);
    const [first, second, , , , , , , , last] = sheet.slots;
    assert.deepEqual(first, { x: 0.16 * 72, y: 36, w: 288, h: 144 });
    assert.ok(close(second?.x ?? 0, 0.16 * 72 + 288 + 0.1875 * 72));
    assert.ok(close((last?.y ?? 0) + (last?.h ?? 0), 792 - 36));
  });

  it("matches Avery L7173 on A4", () => {
    const sheet = pageLayout({ size: "sheet", stock: "avery_l7173" });
    assert.ok(close(sheet.w, 210 * MM) && close(sheet.h, 297 * MM));
    const [first, second] = sheet.slots;
    assert.ok(close(first?.x ?? 0, 4.8 * MM) && close(first?.y ?? 0, 6 * MM));
    assert.ok(close(first?.w ?? 0, 99.1 * MM) && close(first?.h ?? 0, 57 * MM));
    assert.ok(close(second?.x ?? 0, (4.8 + 99.1 + 2.54) * MM));
  });

  it("counts pages: one label a page, ten a sheet", () => {
    assert.equal(pageCount("sheet", 1248), 125);
    assert.equal(pageCount("small", 1248), 1248);
    assert.deepEqual(
      paginate([{ copies: 3 }, { copies: 9 }], "sheet").map((p) => p.length),
      [10, 2],
    );
  });
});

describe("QR codes keep a quiet zone of 4 modules and 2 mm", () => {
  const boxLeft = { small: 2.5 * MM, standard: 5 * MM, sheet: 4 * MM };
  for (const size of labelSizes)
    for (const server of [
      SERVER,
      "https://maintenance.plant-04.example-organisation.test/hum",
    ])
      it(`${size}, ${server}`, () => {
        const drawing = drawLabel(
          asset,
          labelLink(server, asset),
          size,
          "avery_5163",
        );
        const { module, x } = drawing.qr;
        const quiet = x - boxLeft[size];
        assert.ok(quiet >= 4 * module - 1e-9, `${quiet / module} modules`);
        assert.ok(quiet >= 2 * MM - 1e-9, `${quiet / MM} mm`);
      });

  it("holds for any module count in a 20 mm box", () => {
    for (let count = 21; count <= 57; count += 4) {
      const { module, x } = placeQr(
        { x: 0, y: 0, w: 20 * MM, h: 20 * MM },
        count,
      );
      assert.ok(x >= 4 * module - 1e-9 && x >= 2 * MM - 1e-9, `${count}`);
    }
  });

  it("encodes the link itself", () => {
    const link = labelLink(SERVER, location);
    const drawing = drawLabel(location, link, "standard", "avery_5163");
    assert.deepEqual(drawing.qr.dark, qrMatrix(link).dark);
  });
});

describe("what a label prints", () => {
  it("prints the mono code and the name; a location adds its pin", () => {
    const drawn = drawLabel(
      location,
      labelLink(SERVER, location),
      "standard",
      "avery_5163",
    );
    assert.deepEqual(
      drawn.texts.map((t) => [t.text, t.font]),
      [
        ["LOC-0213", "mono"],
        ["Line 3 Packaging", "semibold"],
      ],
    );
    assert.ok(drawn.pin);
    assert.equal(
      drawLabel(asset, labelLink(SERVER, asset), "standard", "avery_5163").pin,
      null,
    );
  });

  it("prints a record with no code as QR code and bold name only (55-43)", () => {
    for (const size of labelSizes) {
      const drawn = drawLabel(
        queued,
        labelLink(SERVER, queued),
        size,
        "avery_5163",
      );
      assert.deepEqual(
        drawn.texts.map((t) => t.font),
        ["bold"],
      );
      assert.equal(drawn.texts[0]?.text, "Case Sealer");
      assert.ok(!drawn.texts.some((t) => /code|—|-$/i.test(t.text)));
    }
  });

  it("keeps every line inside the label", () => {
    const long: LabelRecord = {
      ...asset,
      code: "PUMP-0000001",
      name: "Hydraulic Power Unit for Palletiser Cell C-3 Upstream Discharge Conveyor",
    };
    for (const size of labelSizes)
      for (const record of [long, { ...long, code: null }]) {
        const drawn = drawLabel(
          record,
          labelLink(SERVER, record),
          size,
          "avery_5163",
        );
        for (const t of drawn.texts) {
          assert.ok(
            t.x + measure(t.text, t.font, t.size) <= drawn.w + 0.01,
            `${size} ${t.text}`,
          );
          assert.ok(t.baseline <= drawn.h, `${size} ${t.text}`);
        }
      }
  });
});

describe("names wrap at spaces only", () => {
  it("never splits a hyphenated word", () => {
    const lines = wrapName(
      "Palletiser C-3 Infeed M-304",
      "semibold",
      10,
      60,
      3,
    );
    assert.ok(lines.every((l) => !l.endsWith("-")));
    assert.ok(lines.join(" ").includes("C-3"));
    assert.ok(lines.join(" ").includes("M-304"));
  });

  it("ends a name that doesn't fit in …", () => {
    const lines = wrapName(
      "one two three four five six seven eight nine ten",
      "semibold",
      10,
      40,
      2,
    );
    assert.equal(lines.length, 2);
    assert.ok(lines[1]?.endsWith("…"));
    assert.ok(lines.every((l) => measure(l, "semibold", 10) <= 40.01));
  });
});

describe("the PDF", () => {
  it("has one exact-size page per thermal label and ten labels per sheet", async () => {
    const fonts = await nodeLabelFonts();
    const records = [
      { ...asset, copies: 2 },
      { ...location, copies: 1 },
      { ...queued, copies: 1 },
    ];
    const small = await PDFDocument.load(
      await labelsPdf({
        records,
        options: { size: "small", stock: "avery_5163", cut_guides: false },
        server: SERVER,
        fonts,
      }),
    );
    assert.equal(small.getPageCount(), 4);
    const { width, height } = small.getPage(0).getSize();
    assert.ok(close(width, 50 * MM) && close(height, 25 * MM));

    const sheet = await PDFDocument.load(
      await labelsPdf({
        records: [{ ...asset, copies: 11 }],
        options: { size: "sheet", stock: "avery_l7173", cut_guides: true },
        server: SERVER,
        fonts,
      }),
    );
    assert.equal(sheet.getPageCount(), 2);
    assert.ok(close(sheet.getPage(0).getWidth(), 210 * MM));
  });

  it("makes a label for a name in any script, without failing", async () => {
    const pdf = await labelsPdf({
      records: [
        {
          ...location,
          name: "Склад № 2 — 東京 🛠 Ünïcödé",
          code: null,
          copies: 1,
        },
      ],
      options: { size: "standard", stock: "avery_5163", cut_guides: false },
      server: SERVER,
      fonts: await nodeLabelFonts(),
    });
    assert.ok(pdf.length > 1000);
  });
});
