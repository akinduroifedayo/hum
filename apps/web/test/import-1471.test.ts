import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import {
  type ImportOutcome,
  type ImportPreview,
  type ImportReason,
  type ImportRef,
  type ImportTable,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_COLUMNS,
  MAX_IMPORT_ROWS,
  readImportCsv,
} from "@hum/session";
import { createImportApi } from "../src/import-api.ts";
import {
  importCopy,
  importReason,
  importReasonParts,
} from "../src/import-copy.ts";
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
  moveCell,
  revealShift,
  sheetLines,
  startMatching,
  tabLineOf,
  toBase64,
  windowOf,
} from "../src/import-model.ts";
import {
  button,
  type Drawn,
  elements,
  mount,
  one,
  unmountAll,
} from "./drive-component.ts";

const { OpenImport } = await import("../src/import/OpenImport.tsx");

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

  it("puts the old number in place of the field a column's own head had", () => {
    let matching = chooseColumn(startMatching(FILE, "asset"), 0, "name");
    matching = chooseColumn(matching, 0, "source_id");
    assert.equal(choiceOf(matching, 0), "source_id");
    assert.equal(matching.identify, 0);
    assert.equal(
      fieldChoices(matching, 1).find((c) => c.field === "name")?.taken,
      false,
    );
    matching = leaveOutRest(chooseColumn(matching, 1, "name"));
    assert.deepEqual(mappingOf(matching)?.columns, [
      null,
      "name",
      null,
      null,
      null,
    ]);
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
    assert.equal(tabLineOf(3, 100, windowOf(100, 400, 2000)), 3);
    assert.equal(tabLineOf(0, 40_010, windowOf(40_010, 400, 2000)), 1001);
    assert.equal(tabLineOf(1999, 0, windowOf(0, 400, 2000)), 0);
    const at = { line: 0, column: 0 };
    assert.deepEqual(moveCell(at, "ArrowUp", 3, 3), at);
    assert.deepEqual(moveCell(at, "ArrowRight", 3, 3), { line: 0, column: 1 });
    assert.equal(moveCell(at, "Enter", 3, 3), null);
  });

  it("brings a focused cell clear of the pinned columns, and no further", () => {
    const view = { left: 352, right: 980 };
    const at = (left: number, width = 200) => ({
      left,
      right: left + width,
    });
    const shift = (left: number, width = 200) =>
      revealShift(at(left, width), at(left + 12, width - 24), view);
    assert.equal(shift(400), 0);
    assert.equal(shift(352), 0);
    assert.equal(shift(780), 0);
    assert.equal(shift(165), 165 - 352, "behind them");
    assert.equal(shift(351), -1, "one pixel behind them");
    assert.equal(shift(976), 976 + 200 - 980, "past the right edge");
    // A cell wider than the room left shows its control, from its start.
    assert.equal(shift(300, 640), 312 - 352);
    assert.equal(shift(500, 700), 512 - 352);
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

  const unclear = (matches: ImportRef[]): ImportReason => ({
    code: "ambiguous",
    field: "parent",
    value: "Coil pump",
    matches,
  });
  const a1: ImportRef = { by: "source", value: "A1" };
  const row: ImportRef = { by: "row", value: 7 };

  it("says an unclear parent is one of its matches, not all of them", () => {
    assert.equal(
      importReason(unclear([a1, row]), "asset"),
      "Parent asset “Coil pump” could be A1 or row 7.",
    );
    assert.equal(
      importReason(
        unclear([a1, row, { by: "code", value: "AST-0002" }]),
        "asset",
      ),
      "Parent asset “Coil pump” could be A1, row 7 or AST-0002.",
    );
    assert.equal(
      importReason(
        { code: "source_id_ambiguous", matches: [a1, row] },
        "asset",
      ),
      "Its old number matches A1 and row 7 in Hum.",
    );
  });

  it("sets apart the value a reason quotes, and only that", () => {
    assert.deepEqual(importReasonParts(unclear([a1, row]), "asset"), {
      before: "Parent asset “",
      value: "Coil pump",
      after: "” could be A1 or row 7.",
    });
    const plain: ImportReason = {
      code: "parent_error",
      value: "Sample valve",
      parent: { by: "source", value: "A3" },
    };
    assert.deepEqual(importReasonParts(plain, "asset"), {
      before: "It goes under A3, which has an error.",
      value: "",
      after: "",
    });
    // The field's own name holds the same letters as the value.
    assert.deepEqual(
      importReasonParts(
        { code: "unknown", field: "parent", value: "asset" },
        "asset",
      ),
      {
        before: "Parent asset “",
        value: "asset",
        after: "” isn’t in the file or in Hum.",
      },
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

describe("below 768", () => {
  afterEach(unmountAll);

  it("opens a count's list: its records come into view with focus", async () => {
    const preview: ImportPreview = {
      outcomes: [outcome([2], "error", { reason: { code: "name_missing" } })],
      counts: { new: 0, no_change: 0, skipped: 0, left_out: 0, error: 1 },
      digest: "d",
    };
    const api = createImportApi(async () => Response.json(preview));
    const moves: string[] = [];
    const page = mount(
      OpenImport as Drawn["type"],
      {
        siteId: "site",
        siteName: "Plant",
        open: { name: "a.csv", file: "", table: FILE },
        api,
        online: true,
        compact: true,
        narrow: true,
        heading: { current: null },
      },
      ({ props }) => ({
        querySelector: () => null,
        scrollIntoView: () => moves.push(`${props.className} in view`),
        focus: () => moves.push(`${props.className} focused`),
      }),
    );
    one(page.tree(), "KindQuestion").props.onKind("location");
    const head = (label: string) => {
      const found = elements(page.tree()).find(
        ({ props }) => props["aria-label"] === label,
      );
      assert.ok(found, label);
      return found;
    };
    const choose = (label: string, value: string) =>
      head(label).props.onChange({ target: { value } });
    choose("What ID holds", "source_id");
    choose("What Name holds", "name");
    button(page.tree(), "Leave out the other 3 columns").props.onClick();
    page.tree();
    await new Promise((done) => setTimeout(done));

    choose("Show", "whole");
    one(page.tree(), "ImportCountsTable").props.onOpen("error");
    const drawn = page.tree();
    assert.equal(one(drawn, "RecordList").props.filter, "error");
    assert.deepEqual(moves, [
      "import-records in view",
      "import-records focused",
    ]);
  });
});
