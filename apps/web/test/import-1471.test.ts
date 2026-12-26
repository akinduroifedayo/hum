import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  type ColumnRule,
  type ImportMapping,
  type ImportOutcome,
  type ImportTable,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_COLUMNS,
  MAX_IMPORT_ROWS,
  readImportCsv,
} from "@hum/session";
import { createImportApi } from "../src/import-api.ts";
import { importCopy, importReason } from "../src/import-copy.ts";
import * as model from "../src/import-model.ts";
import {
  cellText,
  choiceOf,
  chooseColumn,
  chooseIdentifier,
  decisionsLeft,
  errorRows,
  fieldChoices,
  identifierChoices,
  importFileName,
  leaveOutRest,
  leftOutColumns,
  mappingOf,
  matchingLayouts,
  moveCell,
  reuseMapping,
  sheetLines,
  startMatching,
  toBase64,
  windowOf,
} from "../src/import-model.ts";

function tableOf(text: string): ImportTable {
  const table = readImportCsv(new TextEncoder().encode(text));
  assert.ok(!("problem" in table));
  return table;
}

const FILE = tableOf(
  "ID,Name,Name,,Parent\n1,Hall,x,,\n2,Bay,y,,Hall\n2,Bay,z,,Hall\n",
);

const outcome = (
  rows: number[],
  result: ImportOutcome["result"],
  more: Partial<ImportOutcome> = {},
): ImportOutcome => ({
  rows,
  source_id: null,
  name: "",
  result,
  reason: null,
  parent: null,
  location: null,
  ...more,
});

describe("matching a file's columns by hand (#1471)", () => {
  it("chooses nothing for the Admin, even for columns named like Hum's fields", () => {
    const start = startMatching(FILE, "location");
    assert.deepEqual(start.columns, ["", "", "", "", ""]);
    assert.equal(decisionsLeft(start), 6);
    assert.equal(mappingOf(start), null);
  });

  it("goes by position, so empty and repeated column names are told apart", () => {
    let matching = startMatching(FILE, "location");
    matching = chooseColumn(matching, 0, "source_id");
    matching = chooseColumn(matching, 1, "name");
    matching = chooseColumn(matching, 4, "parent");
    assert.equal(mappingOf(matching), null, "two columns still have no answer");
    matching = leaveOutRest(matching);
    assert.deepEqual(mappingOf(matching), {
      kind: "location",
      columns: [null, "name", null, null, "parent"],
      identify: 0,
    });
    assert.deepEqual(leftOutColumns(matching), [2, 3]);
    assert.equal(importCopy.columnName(FILE.headers, 3), "Column 4");
  });

  it("needs a name column", () => {
    const none = leaveOutRest(
      chooseIdentifier(startMatching(FILE, "location"), null),
    );
    assert.equal(decisionsLeft(none), 0);
    assert.equal(mappingOf(none), null);
  });

  it("offers a field another column fills as taken", () => {
    const matching = chooseColumn(startMatching(FILE, "location"), 1, "name");
    const taken = (index: number) =>
      fieldChoices(matching, index).find((c) => c.field === "name")?.taken;
    assert.equal(taken(2), true);
    assert.equal(taken(1), false);
  });

  it("lets one column fill a field and identify the record too", () => {
    let matching = chooseColumn(
      startMatching(FILE, "asset"),
      0,
      "serial_number",
    );
    matching = chooseIdentifier(matching, 0);
    assert.equal(choiceOf(matching, 0), "serial_number");
    assert.equal(matching.identify, 0);
  });

  it("asks again about a column that stops being the old number", () => {
    const first = chooseColumn(startMatching(FILE, "asset"), 0, "source_id");
    assert.equal(choiceOf(first, 0), "source_id");
    const moved = chooseIdentifier(first, 4);
    assert.equal(choiceOf(moved, 0), "");
    assert.equal(choiceOf(moved, 4), "source_id");
    assert.equal(chooseColumn(first, 0, "name").identify, undefined);
    assert.equal(chooseIdentifier(first, null).identify, null);
  });

  it("counts what is empty and what repeats over every row, with two real values", () => {
    assert.deepEqual(identifierChoices(FILE), [
      { column: 0, samples: ["1", "2"], empty: 0, repeated: 2 },
      { column: 1, samples: ["Hall", "Bay"], empty: 0, repeated: 2 },
      { column: 2, samples: ["x", "y"], empty: 0, repeated: 0 },
      { column: 4, samples: ["Hall"], empty: 1, repeated: 2 },
    ]);
  });
});

describe("the sheet", () => {
  const outcomes = [
    outcome([3, 4], "new", { name: "Bay", parent: "Main hall" }),
    outcome([2], "error", { reason: { code: "name_missing" } }),
  ];

  it("shows every row of the file before a check, and each filter's records after it", () => {
    assert.deepEqual(
      sheetLines(FILE, null, "all").map((l) => l.row),
      [2, 3, 4],
    );
    const lines = sheetLines(FILE, outcomes, "all");
    assert.deepEqual(
      lines.map((l) => [l.row, l.first]),
      [
        [3, true],
        [4, false],
        [2, true],
      ],
    );
    assert.deepEqual(
      sheetLines(FILE, outcomes, "error").map((l) => l.row),
      [2],
    );
  });

  it("shows the file's value, then Hum's where a parent is found by another name", () => {
    const matching = chooseColumn(startMatching(FILE, "location"), 4, "parent");
    const [line] = sheetLines(FILE, outcomes, "new");
    assert.ok(line);
    assert.deepEqual(cellText(line, matching, 4), {
      file: "Hall",
      hum: "Main hall",
    });
    assert.deepEqual(cellText(line, matching, 1), { file: "Bay", hum: null });
  });

  it("draws only the rows in view and moves by arrow keys inside the sheet", () => {
    assert.deepEqual(windowOf(0, 400, 2000), { from: 0, to: 20 });
    assert.deepEqual(windowOf(40_000, 400, 2000), { from: 990, to: 1020 });
    assert.deepEqual(windowOf(40_000, 400, 3), { from: 3, to: 3 });
    const at = { line: 0, column: 0 };
    assert.deepEqual(moveCell(at, "ArrowUp", 3, 3), at);
    assert.deepEqual(moveCell(at, "ArrowRight", 3, 3), { line: 0, column: 1 });
    assert.equal(moveCell(at, "Enter", 3, 3), null);
  });
});

describe("the error rows to download", () => {
  it("gives each row its reason and own cells, and no cell runs as a formula", () => {
    const csv = errorRows(
      "asset",
      ["ID", "Name"],
      [
        {
          outcome: outcome([4, 5], "error", {
            reason: { code: "rows_differ", rows: [4, 5] },
          }),
          cells: [
            ["7", '=HYPERLINK("http://example.test")'],
            ["7", " +1"],
          ],
        },
      ],
    );
    const why = "Rows 4 and 5 have the same old number and don’t say the same.";
    assert.equal(
      csv,
      `\uFEFF"Row","Why it can’t come in","ID","Name"\r\n` +
        `"4","${why}","7","'=HYPERLINK(""http://example.test"")"\r\n` +
        `"5","${why}","7","' +1"\r\n`,
    );
  });

  it("names both sides of an unclear parent", () => {
    assert.equal(
      importReason(
        {
          code: "ambiguous",
          field: "parent",
          value: "Coil pump",
          matches: [
            { by: "source", value: "A1" },
            { by: "row", value: 7 },
          ],
        },
        "asset",
      ),
      "Parent asset “Coil pump” could be A1 and row 7.",
    );
  });
});

describe("what is sent", () => {
  it("sends the file's exact bytes and a name the server takes", () => {
    const bytes = new Uint8Array(100_000).map((_, i) => i % 256);
    assert.deepEqual(
      new Uint8Array(Buffer.from(toBase64(bytes), "base64")),
      bytes,
    );
    assert.equal(importFileName("a\nb.csv"), "a b.csv");
    assert.equal([...importFileName("x".repeat(300))].length, 200);
    assert.equal(importFileName("\n"), "import.csv");
  });

  it("reads a changed preview and a file's problem out of a refusal", async () => {
    const preview = {
      outcomes: [],
      counts: { new: 0, no_change: 0, skipped: 0, left_out: 0, error: 0 },
      digest: "d",
    };
    const answer = (body: unknown) =>
      createImportApi(async () => Response.json(body, { status: 409 })).preview(
        "site",
        {
          file: "",
          file_name: "a.csv",
          mapping: { kind: "asset", columns: ["name"], identify: null },
        },
      );
    assert.deepEqual(await answer({ error: "preview_changed", preview }), {
      ok: false,
      error: { error: "preview_changed", preview },
    });
    assert.deepEqual(
      await answer({ error: "file", problem: "bad_quote", row: 3 }),
      { ok: false, error: { error: "file", problem: "bad_quote", row: 3 } },
    );
  });
});

it("the page's words name the same limits Hum holds a file to", () => {
  const words = readFileSync(
    new URL("../../../packages/i18n/src/messages/en/web.ts", import.meta.url),
    "utf8",
  );
  const said = (key: string) =>
    new RegExp(`"web\\.import\\.${key}":\\s*"([^"]*)"`).exec(words)?.[1] ?? "";
  const rows = MAX_IMPORT_ROWS.toLocaleString("en-US");
  assert.match(said("dropBody"), new RegExp(rows));
  assert.match(said("file\\.too_many_rows"), new RegExp(rows));
  assert.match(
    said("file\\.too_many_columns"),
    new RegExp(String(MAX_IMPORT_COLUMNS)),
  );
  assert.match(
    said("file\\.too_large"),
    new RegExp(`${MAX_IMPORT_BYTES / 1024 / 1024} MB`),
  );
});

it("reuses only the ordered layout, including blanks, and clears decisions on a reassigned column", () => {
  const mapping = {
    kind: "location" as const,
    columns: [null, "name" as const, null, null, "parent" as const],
    identify: 0,
    rules: [{ column: 4, matches: [{ from: "Hall", to: "North" }] }],
  };
  const set = {
    name: "Areas",
    headers: FILE.headers,
    mapping,
    id: "1",
    updated_at: "",
  };
  assert.deepEqual(
    matchingLayouts(
      [
        set,
        { ...set, headers: ["ID", "Name", "", "Name", "Parent"] },
        { ...set, headers: ["ID"] },
      ],
      FILE,
    ),
    [set],
  );
  const matching = reuseMapping(mapping);
  assert.deepEqual(mappingOf(matching), mapping);
  assert.deepEqual(chooseColumn(matching, 4, "left_out").rules, []);
  assert.equal(choiceOf(matching, 0), "source_id");
  const lines = sheetLines(
    FILE,
    [
      outcome([3, 4], "left_out", {
        reason: { code: "left_out", value: "Hall" },
      }),
    ],
    "left_out",
  );
  assert.deepEqual(
    lines.map((line) => line.first),
    [true, false],
  );
});

it("the sheet shows the same calendar day as the preview", () => {
  const table = tableOf("Name,Date\nBelt,03/04/2026");
  const matching = reuseMapping({
    kind: "asset",
    columns: ["name", "installed_on"],
    identify: null,
    rules: [{ column: 1, order: "day" }],
  });
  const [line] = sheetLines(table, [outcome([2], "new")], "all");
  assert.ok(line);
  assert.deepEqual(cellText(line, matching, 1), {
    file: "03/04/2026",
    hum: "2026-04-03",
  });
});

it("marks a new value in a reused column and an unreadable date without marking a blank", () => {
  const matching = reuseMapping({
    kind: "asset",
    columns: ["name", "make", "installed_on"],
    identify: null,
    rules: [{ column: 1, matches: [{ from: "Former", to: "Current" }] }],
  });
  const [line, blank] = sheetLines(
    tableOf("Name,Make,Date\nFan,Other,31/04/2026\nBelt,,"),
    null,
    "all",
  );
  assert.ok(line && blank);
  assert.ok(cellText(line, matching, 1).noMatch);
  assert.ok(cellText(line, matching, 2).noMatch);
  assert.ok(!cellText(blank, matching, 1).noMatch);
  assert.ok(!cellText(blank, matching, 2).noMatch);
});

describe("saved layout review", () => {
  const table = tableOf(
    "ID,Name,Parent\n1,Fan,Yard\n2,Belt,Hall\n2,Belt,Hall\n3,Pump, West \n4,Door,\n5,Beam,Out",
  );
  const mapping: ImportMapping = {
    kind: "location",
    columns: [null, "name", "parent"],
    identify: 0,
    rules: [
      {
        column: 2,
        matches: [
          { from: "Yard", to: "Yard" },
          { from: "Out", to: null },
        ],
      },
    ],
  };
  const set = {
    id: "1",
    name: "Rooms",
    updated_at: "",
    headers: table.headers,
    mapping,
  };
  it("applies one fitting set and asks before choosing among several", () => {
    const other = { ...set, id: "2", name: "Places" };
    assert.deepEqual(
      model.fileLayouts([set, { ...other, headers: ["Name"] }], table),
      { sets: [set], initial: set },
    );
    assert.deepEqual(model.fileLayouts([set, other], table), {
      sets: [set, other],
      initial: undefined,
    });
    assert.deepEqual(model.fileLayouts([], table), { sets: [], initial: null });
  });
  it("keeps pending and failed loads distinct from an empty list", () => {
    assert.equal(model.fileLayouts("loading", table), "loading");
    assert.equal(model.fileLayouts("failed", table), "failed");
  });
  it("counts only distinct new values in a reused column and one missing date order", () => {
    const matching = reuseMapping(mapping);
    const pending = model.valueDecisions(matching, table);
    assert.deepEqual([...pending], [[2, 2]]);
    assert.equal(decisionsLeft(matching, pending), 2);
    const asset = reuseMapping({
      kind: "asset",
      columns: [null, "name", "installed_on"],
      identify: 0,
    });
    const dates = tableOf("ID,Name,Date\n1,Belt,01/02/2026\n2,Fan,02/03/2026");
    assert.deepEqual([...model.valueDecisions(asset, dates)], [[2, 1]]);
    assert.equal(
      model.valueDecisions(
        { ...asset, rules: [{ column: 2, order: "month" }] },
        dates,
      ).size,
      0,
    );
  });
  it("compares the mapping by content, including identifiers, exclusions and date order", () => {
    const rules: ColumnRule[] = [
      {
        column: 2,
        matches: [
          { from: "Out", to: null },
          { from: "Yard", to: "Yard" },
        ],
      },
    ];
    assert.ok(model.sameMapping(mapping, { ...mapping, rules }));
    assert.ok(!model.sameMapping(mapping, { ...mapping, identify: null }));
    assert.ok(
      !model.sameMapping(mapping, {
        ...mapping,
        rules: [
          {
            column: 2,
            matches: [
              { from: "Out", to: "Hall" },
              { from: "Yard", to: "Yard" },
            ],
          },
        ],
      }),
    );
    const dates: ImportMapping = {
      kind: "asset",
      columns: ["name", "installed_on"],
      identify: null,
      rules: [{ column: 1, order: "day" }],
    };
    assert.ok(
      !model.sameMapping(dates, {
        ...dates,
        rules: [{ column: 1, order: "month" }],
      }),
    );
  });
  it("names the records covered by this question, ignoring blank cells and repeated ids", () => {
    assert.equal(model.coveredRecords(table, 2, 0), 4);
    assert.equal(model.coveredRecords(table, 2, null), 5);
    assert.equal(
      importCopy.confirmValues("location", 4),
      "Confirm for 4 locations",
    );
    assert.equal(importCopy.confirmValues("asset", 1), "Confirm for 1 asset");
  });
});
