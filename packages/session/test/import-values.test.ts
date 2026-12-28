import assert from "node:assert/strict";
import { test } from "node:test";
import { readImportCsv } from "../src/import-csv.ts";
import * as values from "../src/import-values.ts";

test("date hints count records with only one possible order, excluding equal, invalid and ambiguous days", () => {
  const table = readImportCsv(
    new TextEncoder().encode(
      "ID,Date\n1,03/04/2026\n2,17/04/2026\n2,17/04/2026\n3,20-04-2026\n4,04/18/2026\n5,04/04/2026\n6,31/02/2026\n7,2026-04-20\n8,",
    ),
  );
  if ("problem" in table) assert.fail(table.problem);
  assert.deepEqual(values.dateHints(table, 1, 0), [
    { order: "day", count: 2, value: "17/04/2026" },
    { order: "month", count: 1, value: "04/18/2026" },
  ]);
  assert.equal(values.dateHints(table, 1, null)[0]?.count, 3);
});

test("a slash separates file names but stays inside a web address", () => {
  const link = "www.example.test/manuals/pump.pdf";
  assert.equal(values.mayHoldSeveral(link), false);
  assert.equal(values.mayHoldSeveral("https://example.test/a/b"), false);
  const mixed = `guide.pdf/${link}`;
  assert.equal(values.mayHoldSeveral(mixed), true);
  assert.deepEqual(values.attachmentNames(mixed, "/"), [link, "guide.pdf"]);
  assert.deepEqual(values.attachmentNames(`${link} / guide.pdf`, "/"), [
    link,
    "guide.pdf",
  ]);
});
