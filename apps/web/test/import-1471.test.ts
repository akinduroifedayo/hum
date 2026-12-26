import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  type ImportOutcome,
  type ImportTable,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_COLUMNS,
  MAX_IMPORT_ROWS,
  readImportCsv,
} from "@hum/session";
import { createImportApi } from "../src/import-api.ts";
import { importCopy, importReason } from "../src/import-copy.ts";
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

it("two kinds and two sheets share original bytes and send only the column decisions", async () => {
  const { assignColumn, draftOf, requestOf, startMatching } = await import(
    "../src/import-model.ts"
  );
  const upload = { file_name: "quay.xlsx", file: "AQ==" };
  const drafts = ["Mill", "Annex"].map((sheet) =>
    draftOf({
      upload,
      source: {
        name: `quay.xlsx › ${sheet}`,
        sheet,
        rows: [
          { row: 1, cells: ["Room", "Machine"] },
          { row: 2, cells: ["Yard", "Press"] },
        ],
      },
    }),
  );
  assert.equal(requestOf(drafts), null);
  for (const d of drafts) {
    assert.ok(d.table);
    const matches = [
      startMatching(d.table, "location"),
      startMatching(d.table, "asset"),
    ];
    d.matches = assignColumn(
      assignColumn(matches, 0, "location", "name"),
      1,
      "asset",
      "name",
    ).map((m, i) => ({ ...m, identify: i }));
  }
  const request = requestOf(drafts);
  assert.equal(request?.files.length, 1);
  assert.equal(request?.files[0]?.sources.length, 2);
  assert.deepEqual(
    request?.files[0]?.sources[1]?.mappings.map((m) => m.columns),
    [
      ["name", null],
      [null, "name"],
    ],
  );
  assert.ok(!JSON.stringify(request).includes("Press"));
});

it("one shared column question and one identifying question per kind survive adding a kind", async () => {
  const { addKind, sourceQuestions, assignColumn } = await import(
    "../src/import-model.ts"
  );
  const draft = {
    source: { name: "bay.csv", sheet: null, rows: FILE.rows },
    upload: { file_name: "bay.csv", file: "" },
    table: FILE,
    columnTab: "location" as const,
    matches: [chooseColumn(startMatching(FILE, "location"), 0, "name")],
  };
  draft.matches = addKind(draft, "asset");
  assert.equal(sourceQuestions(draft).length, FILE.headers.length + 1);
  const before = sourceQuestions(draft).filter((q) => q.target !== "identify");
  draft.matches.reverse();
  const shared = sourceQuestions(draft).filter((q) => q.target !== "identify");
  assert.deepEqual(shared, before);
  assert.ok(shared.every((q) => q.kind === "location"));
  assert.equal(shared.length, FILE.headers.length - 1);
  draft.matches = assignColumn(draft.matches, 1, "asset", "name");
  assert.equal(sourceQuestions(draft).length, FILE.headers.length);
});

it("one unanswered kind column replaces all the questions of a two-kind source", async () => {
  const { sourceQuestions } = await import("../src/import-model.ts");
  const draft = {
    columnTab: "asset" as const,
    source: { name: "bay.csv", sheet: null, rows: FILE.rows },
    upload: { file_name: "bay.csv", file: "" },
    table: FILE,
    matches: [startMatching(FILE, "location"), startMatching(FILE, "asset")],
    split: { column: 0, choices: [] },
  };
  assert.deepEqual(sourceQuestions(draft), [{ kind: "asset", target: 0 }]);
});

it("an error download labels each source and each layout", () => {
  const origins = [
    { source: "a.csv", row: 2 },
    { source: "b.xlsx › Bay", row: 4 },
  ];
  const csv = errorRows(
    "asset",
    [],
    [
      {
        outcome: outcome([2, 4], "error", {
          origins,
          reason: { code: "rows_differ", rows: [2, 4], origins },
        }),
        cells: [
          ["P", "Lathe"],
          ["Saw", "P"],
        ],
      },
    ],
    [
      { name: "a.csv", headers: ["ID", "Name"] },
      { name: "b.xlsx › Bay", headers: ["Name", "ID"] },
    ],
  );
  assert.match(csv, /"ID","Name"\r\n"a.csv"/);
  assert.match(csv, /"Name","ID"\r\n"b.xlsx › Bay"/);
  assert.match(csv, /a.csv · 2 and b.xlsx › Bay · 4/);
});

it("an empty sheet or a header beyond the first ten is refused separately", async () => {
  const { sourceProblem } = await import("../src/import-model.ts");
  const blank = { name: "plant.xlsx › Blank", sheet: "Blank", rows: [] };
  assert.equal(sourceProblem(blank, []), "empty");
  assert.equal(
    sourceProblem({ ...blank, problem: "too_many_columns" }, []),
    "too_many_columns",
  );
  assert.equal(
    sourceProblem(
      {
        ...blank,
        rows: [
          { row: 11, cells: ["Name"] },
          { row: 12, cells: ["Press"] },
        ],
      },
      [],
    ),
    "no_header",
  );
});

it("the kind question has no guesses, counts trimmed and blank values and blocks incomplete choices", async () => {
  const {
    kindTable,
    kindValues,
    splitMatches,
    sourceQuestions,
    requestOf,
    draftOf,
    startMatching,
  } = await import("../src/import-model.ts");
  const source = {
    name: "Yard",
    sheet: null,
    rows: [
      ["Type", "Name"],
      [" Asset ", "Press"],
      ["Asset", "Roller"],
      ["", "Dock"],
      ["PM", "Oil"],
    ].map((cells, i) => ({ row: i + 1, cells })),
  };
  const d = draftOf({ source, upload: { file_name: "yard.csv", file: "" } }, 1);
  assert.ok(d.table);
  d.matches = [startMatching(d.table, "asset")];
  const values = kindValues(d.table, 0);
  assert.deepEqual(values, [
    { value: "Asset", count: 2 },
    { value: "", count: 1 },
    { value: "PM", count: 1 },
  ]);
  assert.equal(requestOf([{ ...d, split: { column: 0, choices: [] } }]), null);
  const split = {
    column: 0,
    choices: [
      { value: "Asset", kind: "asset" },
      { value: "", kind: "location" },
      { value: "PM", kind: "left_out" },
    ],
  } as const;
  assert.deepEqual(
    splitMatches(d.table, split).map((m) => m.kind),
    ["location", "asset"],
  );

  const independent = splitMatches(d.table, split);
  const questions = sourceQuestions({ ...d, split, matches: independent });
  assert.deepEqual(questions, [
    { kind: "location", target: "identify" },
    { kind: "location", target: 1 },
    { kind: "asset", target: "identify" },
    { kind: "asset", target: 1 },
  ]);
  const matches = splitMatches(d.table, split).map((m) =>
    chooseIdentifier(chooseColumn(m, 1, "name"), 1),
  );
  const ready = { ...d, split, matches };
  assert.deepEqual(
    kindTable(ready, "asset")?.rows.map((r) => r.row),
    [2, 3],
  );
  assert.deepEqual(
    kindTable(ready, "location")?.rows.map((r) => r.row),
    [4],
  );
  const selection = requestOf([ready])?.files[0]?.sources[0];
  assert.deepEqual(selection?.split, split);
  assert.deepEqual(
    selection?.mappings.map((m) => [m.identify, m.columns]),
    [
      [1, [null, "name"]],
      [1, [null, "name"]],
    ],
  );
  assert.equal(
    requestOf([
      { ...ready, split: { column: 0, choices: split.choices.slice(0, 2) } },
    ]),
    null,
  );
});

it("locations sharing a name keep separate targets and left-out labels reconcile", async () => {
  const { locationOptions, omittedGroups } = await import(
    "../src/import-model.ts"
  );
  const { countImport, importTotal } = await import("@hum/session");
  const source = "quay.csv";
  const outcomes: ImportOutcome[] = ["Dock", "Meter", "PM"].map((name, i) => ({
    name,
    kind: i ? undefined : "location",
    source_id: null,
    rows: [i + 2],
    origins: [{ source, row: i + 2 }],
    result: i ? "left_out" : "new",
    reason: i ? { code: "left_out" } : null,
    location: null,
    parent: null,
  }));
  const counts = countImport(outcomes);
  assert.equal(importTotal(counts), 3);
  assert.equal(counts.left_out, 2);
  assert.match(importCopy.sum(counts, 3), /2 left out/);
  assert.deepEqual(
    omittedGroups(outcomes).map((g) => g.label),
    ["Meter", "PM"],
  );
  const opts = locationOptions({
    outcomes,
    counts,
    digest: "",
    locations: [{ name: "Dock", id: "id", code: "LOC-1" }],
  });
  assert.notEqual(opts[0]?.label, opts[1]?.label);
  assert.deepEqual(
    opts.map((o) => o.target),
    [{ source, row: 2 }, { id: "id" }],
  );
});
