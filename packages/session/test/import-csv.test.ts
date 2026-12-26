import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type ImportFileProblem,
  type ImportTable,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_COLUMNS,
  MAX_IMPORT_ROWS,
  readImportCsv,
} from "../src/import-csv.ts";

const read = (text: string) => readImportCsv(new TextEncoder().encode(text));

function table(result: ImportTable | ImportFileProblem): ImportTable {
  assert.ok(!("problem" in result), JSON.stringify(result));
  return result;
}

test("a file keeps its text exactly: leading zeroes, quoted separators, line breaks and quotes", () => {
  const got = table(
    read('ID,Name,Note\r\n007,"Pump, north","two\nlines"\r\n008,"5"" pipe",'),
  );
  assert.deepEqual(got.headers, ["ID", "Name", "Note"]);
  assert.deepEqual(got.rows, [
    { row: 2, cells: ["007", "Pump, north", "two\nlines"] },
    { row: 3, cells: ["008", '5" pipe', ""] },
  ]);
});

test("a byte order mark and mixed line endings change nothing", () => {
  const got = table(read("\uFEFFID,Name\r\n1,A\n2,B\r3,C\r\n"));
  assert.deepEqual(got.headers, ["ID", "Name"]);
  assert.deepEqual(
    got.rows.map((r) => [r.row, ...r.cells]),
    [
      [2, "1", "A"],
      [3, "2", "B"],
      [4, "3", "C"],
    ],
  );
});

test("a UTF-16 file with its byte order mark is read", () => {
  const text = "\uFEFFID\tName\n1\tKühler\n";
  const bytes = new Uint8Array(Buffer.from(text, "utf16le"));
  assert.deepEqual(table(readImportCsv(bytes)).rows, [
    { row: 2, cells: ["1", "Kühler"] },
  ]);
});

test("semicolon and tab files are read, whatever stands inside quotes", () => {
  assert.deepEqual(table(read('"A,b,c,d";Name\n1;x,y\n')).headers, [
    "A,b,c,d",
    "Name",
  ]);
  assert.deepEqual(table(read("A\tName\n1\tx,y\n")).rows[0]?.cells, [
    "1",
    "x,y",
  ]);
});

test("blank lines keep their place in the row numbers and are not records", () => {
  const got = table(read("\n , \nID,Name\n\n1,A\n,,\n2,B\n\n"));
  assert.equal(got.header_row, 3);
  assert.deepEqual(
    got.rows.map((r) => r.row),
    [5, 7],
  );
});

test("empty and repeated column names stay as they are", () => {
  assert.deepEqual(table(read("Name,,Name\nA,B,C\n")).headers, [
    "Name",
    "",
    "Name",
  ]);
});

test("a quote inside an unquoted cell is an ordinary character", () => {
  assert.deepEqual(table(read('ID,Name\n1,5" pipe\n')).rows[0]?.cells, [
    "1",
    '5" pipe',
  ]);
});

test("quotes that can't be read refuse the file and name the row", () => {
  assert.deepEqual(read('ID,Name\n1,A\n2,"B\n3,C\n'), {
    problem: "bad_quote",
    row: 3,
  });
  assert.deepEqual(read('ID,Name\n1,"A"x\n'), { problem: "bad_quote", row: 2 });
});

test("a file that is not readable text is refused, never guessed", () => {
  assert.deepEqual(
    readImportCsv(
      new Uint8Array(Buffer.from("ID,Name\n1,K\xfchler", "latin1")),
    ),
    { problem: "not_text" },
  );
  assert.deepEqual(read("ID,Name\n1,A\0B\n"), { problem: "not_text" });
  assert.deepEqual(read("PK\u0003\u0004workbook"), { problem: "excel" });
});

test("empty files and files past a limit say so", () => {
  assert.deepEqual(read(""), { problem: "empty" });
  assert.deepEqual(read("\n,,\n"), { problem: "empty" });
  assert.deepEqual(read("ID,Name\n"), { problem: "no_rows" });
  assert.deepEqual(readImportCsv(new Uint8Array(MAX_IMPORT_BYTES + 1)), {
    problem: "too_large",
  });
  const full = `Name\n${"x\n".repeat(MAX_IMPORT_ROWS)}`;
  assert.equal(table(read(full)).rows.length, MAX_IMPORT_ROWS);
  assert.deepEqual(read(`${full}x\n`), { problem: "too_many_rows" });
  assert.deepEqual(read(`${"x,".repeat(MAX_IMPORT_COLUMNS)}x\n1\n`), {
    problem: "too_many_columns",
  });
});

test("a sure header needs distinct text labels and a second row of the same width", async () => {
  const { readImportRows, importTable, suggestedHeader } = await import(
    "../src/import-csv.ts"
  );
  const rows = readImportRows(Buffer.from("Plant log\n\nID,Name\n1,Mill"));
  assert.ok(Array.isArray(rows));
  assert.equal(suggestedHeader(rows), null);
  assert.equal(suggestedHeader(rows.slice(1)), 3);
  assert.deepEqual(table(importTable(rows, 3)).rows, [
    { row: 4, cells: ["1", "Mill"] },
  ]);
});

test("a title above a semicolon file leaves its columns intact", async () => {
  const { readImportRows } = await import("../src/import-csv.ts");
  assert.deepEqual(
    readImportRows(Buffer.from("Dock export\nID;Name\n1;Press")),
    [
      { row: 1, cells: ["Dock export"] },
      { row: 2, cells: ["ID", "Name"] },
      { row: 3, cells: ["1", "Press"] },
    ],
  );
});
