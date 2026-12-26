import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Worker } from "node:worker_threads";
import { crc32 } from "node:zlib";
import { monitorReader, readXlsx } from "../src/import-xlsx.ts";
import { workbookOf } from "./workbook.ts";

const workbook = readFileSync(
  new URL("./import-fixtures/plant-review.xlsx", import.meta.url),
);
const limits = {
  inputBytes: workbook.length,
  heapMb: 64,
  ms: 5000,
  outputBytes: 8192,
};

test("reads both sheets in order without interpreting the headers or mixed records", async () => {
  assert.deepEqual(await readXlsx(workbook, limits), {
    sheets: [
      {
        name: "People",
        rows: [
          ["Full name", "Email", "Phone", "Hourly rate"],
          [
            "Vexa Quillbeam",
            "vexa@example.invalid",
            "+1 202-555-0104",
            "37.25",
          ],
          ["Vexah Quillbeam", null, null, "32.50"],
        ],
      },
      {
        name: "Mixed",
        rows: [
          ["Record kind", "Name", "Asset", "Unit", "Steps"],
          ["Location", "Resin Annex", null, null, null],
          ["Asset", "Resin tumbler", null, null, null],
          ["Meter", "Tumbler cycles", "Resin tumbler", "cycles", null],
          [
            "PM",
            "Tumbler review",
            "Resin tumbler",
            null,
            "1. Stop tumbler.\n2. Check guard & log result.",
          ],
        ],
      },
    ],
  });
});

// The fixture stores its XML uncompressed. Replace each sheet in place,
// keeping its length and updating both copies of its checksum.
function withRows(...sheets: string[]) {
  const bytes = Buffer.from(workbook);
  let offset = 0;
  for (const rows of sheets) {
    const start = bytes.lastIndexOf(
      "<?xml",
      bytes.indexOf("<worksheet ", offset),
    );
    const end = bytes.indexOf("</worksheet>", start) + "</worksheet>".length;
    const xml = bytes.subarray(start, end);
    const changed = xml
      .toString()
      .replace(/<sheetData>.*<\/sheetData>/s, `<sheetData>${rows}</sheetData>`);
    replaceXml(bytes, xml, changed);
    offset = end;
  }
  return bytes;
}

test("keeps blank sheets and A1 coordinates, literal numbers, dates and only cached formula results", async () => {
  const bytes = withRows(
    "",
    `
    <row r="3"><c r="C3" t="inlineStr"><is><t>  Mill's log  </t></is></c></row>
    <row r="5">
      <c r="A5"><v>9007199254740993</v></c>
      <c r="C5" t="inlineStr"><is><t>000123</t></is></c>
      <c r="D5"><v>32.50</v></c>
    </row>
    <row r="6">
      <c r="A6" t="d"><v>2026-10-01T00:00:00Z</v></c>
      <c r="B6"><f>1+1</f><v>7</v></c>
      <c r="C6"><f>HYPERLINK("https://mill.invalid")</f></c>
      <c r="D6" t="b"><v>1</v></c>
    </row>`,
  );
  const blank = [null, null, null, null];
  assert.deepEqual(await readXlsx(new Uint8Array(bytes), limits), {
    sheets: [
      { name: "People", rows: [] },
      {
        name: "Mixed",
        rows: [
          blank,
          blank,
          [null, null, "  Mill's log  ", null],
          blank,
          ["9007199254740993", null, "000123", "32.50"],
          [new Date("2026-10-01"), "7", null, true],
        ],
      },
    ],
  });
});

test("reports legacy and unreadable input without exposing parser details", async () => {
  assert.deepEqual(
    await readXlsx(Buffer.from("d0cf11e0a1b11ae1", "hex"), limits),
    { problem: "xls" },
  );
  for (const bytes of [
    Buffer.alloc(0),
    Buffer.from("file:///private"),
    workbook.subarray(0, 300),
  ]) {
    assert.deepEqual(await readXlsx(bytes, limits), { problem: "invalid" });
  }
});

test("refuses over-budget input and output without returning partial sheets", async () => {
  for (const budget of [
    { inputBytes: 1 },
    { outputBytes: 1 },
    { ms: 1 },
    { heapMb: 0 },
  ]) {
    assert.deepEqual(await readXlsx(workbook, { ...limits, ...budget }), {
      problem: "limit",
    });
  }
});

test("malformed numeric cells are invalid", async () => {
  assert.deepEqual(
    await readXlsx(
      withRows('<row r="1"><c r="A1"><v>abc</v></c></row>'),
      limits,
    ),
    { problem: "invalid" },
  );
});

test("Excel errors are indistinguishable from blanks", async () => {
  const result = await readXlsx(
    withRows(
      '<row r="1"><c r="A1" t="e"><v>#REF!</v></c><c r="B1" t="e"><v>#DIV/0!</v></c><c r="C1"><v>4</v></c></row>',
    ),
    limits,
  );
  assert.deepEqual("sheets" in result && result.sheets[0]?.rows, [
    [null, null, "4"],
  ]);
});

test("chart-only relationships make the workbook unreadable", async () => {
  const bytes = Buffer.from(workbook);
  const start = bytes.lastIndexOf(
    "<?xml",
    bytes.lastIndexOf("<Relationships "),
  );
  const xml = bytes.subarray(
    start,
    bytes.indexOf("</Relationships>", start) + 16,
  );
  replaceXml(
    bytes,
    xml,
    xml
      .toString()
      .replace('/worksheet"', '/chartsheet"')
      .replace(' encoding="UTF-8"', ""),
  );
  assert.deepEqual(await readXlsx(bytes, limits), { problem: "invalid" });
});

function replaceXml(bytes: Buffer, xml: Buffer, changed: string) {
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32LE(crc32(xml));
  assert.ok(changed.length <= xml.length);
  xml.write(changed.padEnd(xml.length));
  const sum = crc32(xml);
  bytes.writeUInt32LE(sum, bytes.indexOf(checksum));
  bytes.writeUInt32LE(sum, bytes.lastIndexOf(checksum));
}

test("sparse and impossible rows cannot exhaust the caller", async () => {
  for (const row of [
    '<row r="1048576"><c r="XFD1048576"><v>1</v></c></row>',
    '<row r="999999999999"/>',
  ]) {
    const result = await readXlsx(withRows(row), {
      ...limits,
      heapMb: 32,
      ms: 1500,
    });
    assert.ok("problem" in result && result.problem !== "xls");
  }
  assert.ok("sheets" in (await readXlsx(workbook, limits)));
});

test("Excel dates and booleans have the same text in both time zones", async () => {
  const { excelText } = await import("../src/import-sources.ts");
  const was = process.env.TZ;
  try {
    for (const zone of ["America/New_York", "Pacific/Auckland"]) {
      process.env.TZ = zone;
      assert.deepEqual(
        [
          new Date("2026-10-01"),
          new Date("2026-10-01T06:12:30Z"),
          true,
          false,
          null,
          "32.50",
        ].map(excelText),
        [
          "2026-10-01",
          "2026-10-01T06:12:30.000Z",
          "TRUE",
          "FALSE",
          "",
          "32.50",
        ],
      );
    }
  } finally {
    if (was === undefined) delete process.env.TZ;
    else process.env.TZ = was;
  }
});

test("an empty sheet stays visible while the chosen mixed sheet maps a titled workbook", async () => {
  const { readSources, readRequest } = await import("../src/import-sources.ts");
  const { planImportSet } = await import("../src/import-plan.ts");
  const upload = {
    file_name: "quay.xlsx",
    file: withRows(
      "",
      `
 <row r="1"><c r="A1" t="inlineStr"><is><t>Quay inventory</t></is></c></row>
 <row r="3"><c r="B3" t="inlineStr"><is><t>Place</t></is></c><c r="C3" t="inlineStr"><is><t>Machine</t></is></c></row>
 <row r="4"><c r="B4" t="inlineStr"><is><t>Dock</t></is></c><c r="C4" t="inlineStr"><is><t>Press</t></is></c></row>
 <row r="6"><c r="B6" t="inlineStr"><is><t>Dock</t></is></c><c r="C6" t="inlineStr"><is><t>Lathe</t></is></c></row>
 `,
    ).toString("base64"),
  };
  const read = await readSources(upload);
  assert.ok("sources" in read);
  assert.deepEqual(read.sources[0], {
    name: "quay.xlsx › People",
    sheet: "People",
    rows: [],
  });
  const request = await readRequest({
    files: [
      {
        ...upload,
        sources: [
          {
            sheet: "Mixed",
            header_row: 3,
            mappings: [
              {
                kind: "location",
                identify: null,
                columns: [null, "name", null],
              },
              { kind: "asset", identify: null, columns: [null, null, "name"] },
            ],
          },
        ],
      },
    ],
  });
  assert.ok("files" in request);
  const plan = planImportSet(request.files, { locations: [], assets: [] });
  assert.deepEqual(
    plan.outcomes.map((o) => [o.name, o.rows, o.location]),
    [
      ["Dock", [4, 6], null],
      ["Press", [4], "Dock"],
      ["Lathe", [6], "Dock"],
    ],
  );
});

test("a wide sheet is refused by name only when selected, leaving the other sheet usable", async () => {
  const { readSources, readRequest } = await import("../src/import-sources.ts");
  const { parseImportSources } = await import("@hum/session");
  const upload = {
    file_name: "plant.xlsx",
    file: withRows(
      '<row r="1"><c r="A1" t="inlineStr"><is><t>Place</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>Yard</t></is></c></row>',
      '<row r="1"><c r="GS1"><v>1</v></c></row>',
    ).toString("base64"),
  };
  const sources = parseImportSources(await readSources(upload));
  assert.deepEqual(sources[1], {
    name: "plant.xlsx › Mixed",
    sheet: "Mixed",
    rows: [],
    problem: "too_many_columns",
  });
  assert.equal(sources[0]?.rows.length, 2);
  const select = (sheet: string) => ({
    files: [
      {
        ...upload,
        sources: [
          {
            sheet,
            header_row: 1,
            mappings: [{ kind: "location", identify: 0, columns: ["name"] }],
          },
        ],
      },
    ],
  });
  for (const run of [false, true]) {
    assert.deepEqual(await readRequest(select("Mixed"), run), {
      error: "file",
      source: "plant.xlsx › Mixed",
      problem: "too_many_columns",
    });
    assert.ok("files" in (await readRequest(select("People"), run)));
  }
});

const ids = (n: number, columns = 2) =>
  Array.from({ length: n }, (_, i) =>
    [`L${i + 1}`, `Bay ${i + 1}`, "Yard"].slice(0, columns),
  );
const csvOf = (rows: string[][]) =>
  Buffer.from(rows.map((r) => r.join(",")).join("\n"));
/** These rows on Mixed, and a small sheet that always reads. */
const mixedOf = (rows: string[][]) =>
  workbookOf({
    People: [
      ["ID", "Name"],
      ["1", "Yard"],
    ],
    Mixed: rows,
  });

for (const [format, sheet, bytesOf] of [
  ["CSV", null, csvOf],
  ["Excel", "Mixed", mixedOf],
] as const) {
  const file_name = sheet ? "plant.xlsx" : "plant.csv";
  const name = sheet ? `${file_name} › ${sheet}` : file_name;
  const at = async (
    rows: string[][],
    header_row: number,
    of: string | null = sheet,
  ) => {
    const { readRequest, readSources } = await import(
      "../src/import-sources.ts"
    );
    const upload = { file_name, file: bytesOf(rows).toString("base64") };
    const sources = [
      {
        sheet: of,
        header_row,
        mappings: [
          {
            kind: "location",
            identify: null,
            columns: (rows[header_row - 1] ?? []).map((_, i) =>
              i === 0 ? "name" : null,
            ),
          },
        ],
      },
    ];
    const read = await readSources(upload);
    return {
      read:
        "sources" in read ? read.sources.find((s) => s.sheet === sheet) : read,
      preview: await readRequest({ files: [{ ...upload, sources }] }),
      run: await readRequest({ files: [{ ...upload, sources }] }, true),
    };
  };
  const refusal = { error: "file", source: name, problem: "too_many_rows" };

  const title = ["Plant register"];
  const words = (n: number, columns = 2) =>
    ids(n).map((_, i) =>
      [`Yard ${"x".repeat((i % 50) + 1)}`, "Dallas"].slice(0, columns),
    );

  test(`${format}: over 2,001 filled rows are refused by name, whatever row is sent`, async () => {
    const cases: [string, string[][]][] = [
      ["a repeated name", [["Name", "Name"], ...ids(2001)]],
      ["a digit for a name", [["ID", "Name", "2"], ...ids(2005, 3)]],
      ["one column", [["Name"], ...ids(2001, 1)]],
      ["one column, far over", [["Name"], ...ids(2009, 1)]],
      ["one column under a title", [title, ["Name"], ...ids(2000, 1)]],
      ["one name for two columns", [["Name", ""], ...ids(2001)]],
      ["one name above words", [["Name", ""], ...words(2001)]],
      ["two names for three columns", [["ID", "Name", ""], ...ids(2001, 3)]],
      ["names cut short", [["ID", "Name"], ...ids(2005, 3)]],
      [
        "a first record that is all words",
        [["Name", ""], ["Main", "Dallas"], ...words(2000)],
      ],
      [
        "one-cell records before the first pair",
        [["Name", ""], ["Bay A"], ["Main", "Office"], ...ids(1999, 1)],
      ],
      [
        "a pair above two columns",
        [["Site", "Quay"], ["ID", "Name"], ...ids(2000)],
      ],
      [
        "a pair above three columns",
        [["Site", "Quay"], ["ID", "Name", "Area"], ...ids(2000, 3)],
      ],
      ["a title above words", [title, ["Place", "City"], ...words(2000)]],
      // The first two rows could be a title and names, or a name and a record.
      [
        "one name, then a record in words",
        [["Name", ""], ["Main", "Office"], ...ids(2000)],
      ],
      ["a title and 2,000 records", [title, ["ID", "Name"], ...ids(2000)]],
      ["a title and too many", [title, ["ID", "Name"], ...ids(2001)]],
      ...[2001, 2005, 2009].map((n): [string, string[][]] => [
        `${n} records`,
        [["ID", "Name"], ...ids(n)],
      ]),
    ];
    for (const [said, rows] of cases)
      for (const row of [1, 2, 10]) {
        const got = await at(rows, row);
        assert.deepEqual(
          got.read,
          sheet ? { name, sheet, problem: "too_many_rows", rows: [] } : refusal,
          said,
        );
        assert.deepEqual(got.preview, refusal, said);
        assert.deepEqual(got.run, refusal, said);
      }
    if (sheet)
      assert.ok(
        "files" in (await at([["ID", "Name"], ...ids(2005)], 1, "People")).run,
        "the other sheet still reads",
      );
  });

  test(`${format}: up to 2,001 filled rows come in, titles and column names included`, async () => {
    const cases: [string, string[][], number, number][] = [
      ["no title", [["ID", "Name"], ...ids(2000)], 1, 2000],
      ["one column", [["Name"], ...ids(2000, 1)], 1, 2000],
      ["one name for two columns", [["Name", ""], ...words(2000)], 1, 2000],
      ["a blank line", [["ID", "Name"], [""], ...ids(2000)], 1, 2000],
      ["a title", [title, ["ID", "Name"], ...ids(1999)], 2, 1999],
      [
        "two titles and a blank line",
        [title, ["", "Printed 3 May"], [""], ["ID", "Name"], ...ids(1998)],
        4,
        1998,
      ],
      ["one column under a title", [title, ["Name"], ...ids(1999, 1)], 2, 1999],
      [
        "a pair above the names",
        [["Site", "Quay"], ["ID", "Name"], ...ids(1999)],
        2,
        1999,
      ],
    ];
    for (const [said, rows, row, records] of cases) {
      const got = await at(rows, row);
      assert.ok(got.read && "rows" in got.read, said);
      assert.ok(!("problem" in got.read), said);
      for (const set of [got.preview, got.run]) {
        assert.ok("files" in set, said);
        assert.equal(set.files[0]?.table.rows.length, records, said);
      }
    }
  });
}

test("the reader budget counts live buffers outside the JavaScript heap", async () => {
  const thread = new Worker(
    `
    const { parentPort } = require("node:worker_threads");
    const bytes = Buffer.alloc(20 * 1024 * 1024, 1);
    setTimeout(() => parentPort.postMessage({ sheets: [], length: bytes.length }), 1000);
  `,
    { eval: true },
  );
  try {
    assert.deepEqual(await monitorReader(thread, 16), { problem: "limit" });
  } finally {
    await thread.terminate();
  }
});
