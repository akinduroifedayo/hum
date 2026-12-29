import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import {
  type ColumnRule,
  type ImportMapping,
  type ImportOutcome,
  type ImportPreview,
  type ImportReason,
  type ImportRef,
  type ImportTable,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_COLUMNS,
  MAX_IMPORT_FILLED_ROWS,
  MAX_IMPORT_ROWS,
  readImportCsv,
} from "@hum/session";
import { createImportApi } from "../src/import-api.ts";
import {
  importCopy,
  importReason,
  importReasonParts,
} from "../src/import-copy.ts";
import * as model from "../src/import-model.ts";
import {
  cellText,
  choiceOf,
  chooseColumn,
  chooseIdentifier,
  decisionsLeft,
  errorRows,
  type FileRefusal,
  fieldChoices,
  identifierChoices,
  importFileName,
  leaveOutRest,
  leftOutColumns,
  type Matching,
  mappingOf,
  matchingLayouts,
  moveCell,
  pinsWide,
  reuseMapping,
  revealShift,
  sheetLines,
  startMatching,
  tabLineOf,
  toBase64,
  windowOf,
} from "../src/import-model.ts";
import { noSupply } from "../src/import-supply.ts";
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

  it("lets the old number scroll where the pinned columns leave no room to read another", () => {
    const sheet = (onImport: number) =>
      [
        { width: 56, pinned: "always" },
        { width: onImport, pinned: "always" },
        { width: 184, pinned: "wide" },
        { width: 280 },
      ] as const;
    // The sheet beside Ask Hum at 1280, 1366 and 1440, then without it at 1280.
    assert.deepEqual(
      [792, 878, 952, 1204].map((width) => pinsWide(sheet(492), width)),
      [false, false, true, true],
    );
    // `All` has a narrow second column, so nothing has to give way.
    assert.ok(pinsWide(sheet(112), 792));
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
      "Parent asset “Coil pump” could be A1, row 7 or AST-0002. If you mean one in Hum, use its Hum code.",
    );
    assert.equal(
      importReason(
        { code: "source_id_ambiguous", matches: [a1, row] },
        "asset",
      ),
      "Its old number matches A1 and row 7 in Hum.",
    );
  });

  it("distinguishes a parent the Admin left out from one with an error", () => {
    assert.equal(
      importReason(
        {
          code: "parent_error",
          parent: { by: "source", value: "L81" },
          value: "L81",
          left_out: "Pine Yard",
        },
        "asset",
      ),
      "It goes under “Pine Yard”, which you left out.",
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
      counts: {
        new: 0,
        refreshed: 0,
        no_change: 0,
        skipped: 0,
        left_out: 0,
        error: 0,
      },
      missing: [],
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
  assert.match(
    said("file\\.over_rows"),
    new RegExp(MAX_IMPORT_FILLED_ROWS.toLocaleString("en-US")),
  );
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
      counts: {
        new: 0,
        refreshed: 0,
        no_change: 0,
        skipped: 0,
        left_out: 0,
        error: 1,
      },
      missing: [],
      digest: "d",
    };
    const api = createImportApi(async () => Response.json(preview));
    const moves: string[] = [];
    const page = mount(
      OpenImport as Drawn["type"],
      {
        siteId: "site",
        siteName: "Plant",
        supplied: noSupply,
        sets: [],
        open: {
          issues: [],
          items: [
            {
              upload: { file_name: "a.csv", file: "" },
              source: {
                name: "a.csv",
                sheet: null,
                rows: [{ row: 1, cells: FILE.headers }, ...FILE.rows],
              },
            },
          ],
        },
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
    one(page.tree(), "HeaderQuestion").props.onChoose(1);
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
    choose("What ID holds", "location.source_id");
    choose("What Name holds", "location.name");
    button(page.tree(), "Leave out the other 3 columns").props.onClick();
    page.tree();
    await new Promise((done) => setTimeout(done));

    moves.length = 0;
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
    missing: [],
    digest: "",
    locations: [{ name: "Dock", id: "id", code: "LOC-1" }],
  });
  assert.notEqual(opts[0]?.label, opts[1]?.label);
  assert.deepEqual(
    opts.map((o) => o.target),
    [{ source, row: 2 }, { id: "id" }],
  );
});

describe("narrow whole import", () => {
  afterEach(unmountAll);
  for (const report of [false, true])
    it(`lists both kinds, Meter and Total in a ${report ? "report" : "preview"} without a table`, async () => {
      const { ImportCountsTable } = await import(
        "../src/import/ImportParts.tsx"
      );
      const counts = {
        new: 1,
        refreshed: 0,
        no_change: 0,
        skipped: 0,
        left_out: 0,
        error: 0,
      };
      const page = mount(ImportCountsTable as Drawn["type"], {
        narrow: true,
        groups: ["location", "asset"].map((kind) => ({
          kind,
          file: kind + ".csv",
          counts,
          ...(report ? {} : { left: 0 }),
        })),
        total: { ...counts, new: 2, left_out: 1 },
        outcomes: [
          outcome([4], "left_out", {
            name: "Meter",
            origins: [{ source: "Plant", row: 4 }],
          }),
        ],
        onOpen: () => {},
      });
      const nodes = elements(page.tree());
      assert.deepEqual(
        nodes.filter((e) => e.type === "h2").map((e) => e.props.children),
        ["Locations", "Assets", "Meter", "Total"],
      );
      const facts = nodes.filter((e) => e.type === "dl");
      assert.equal(facts.length, 4);
      assert.equal(
        nodes.filter((e) => e.type === "dt").length,
        4 * (report ? 8 : 9),
      );
      const total = facts.at(-1);
      const buttons = elements(total).filter((e) => e.type === "button");
      assert.equal(buttons.length, 1);
      buttons[0]?.props.onClick();
      assert.equal(
        elements(page.tree()).some((e) => e.type === "table"),
        false,
      );
      assert.ok(
        elements(page.tree()).some((e) => e.props.children === "Plant · row 4"),
      );
    });

  it("names the value that left a record out in the combined list, as the wide view does (#1480)", async () => {
    const { ImportCountsTable } = await import("../src/import/ImportParts.tsx");
    const why = { code: "left_out", value: "Scrapped" } as const;
    const page = mount(ImportCountsTable as Drawn["type"], {
      narrow: true,
      groups: [],
      total: {
        new: 0,
        refreshed: 0,
        no_change: 0,
        skipped: 0,
        left_out: 1,
        error: 0,
      },
      outcomes: [
        outcome([3], "left_out", {
          name: "Old fan",
          kind: "asset",
          origins: [{ source: "Plant", row: 3 }],
          reason: why,
        }),
      ],
      onOpen: () => {},
    });
    const [count] = elements(page.tree()).filter((e) => e.type === "button");
    count?.props.onClick();
    const said = importReason(why, "asset");
    assert.match(said, /Scrapped/);
    assert.ok(
      elements(page.tree()).some((e) => e.props.children === said),
      said,
    );
  });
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
    mappings: [mapping],
    id: "1",
    updated_at: "",
    version: 1,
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
    version: 1,
    headers: table.headers,
    mappings: [mapping],
  };
  const matched = ["Yard", "Hall", "West"].map((from) => ({ from, to: from }));
  const savedMapping = {
    ...mapping,
    rules: [{ column: 2, matches: [...matched, { from: "Out", to: "Yard" }] }],
  } satisfies ImportMapping;
  const counts = {
    new: 5,
    refreshed: 0,
    no_change: 0,
    skipped: 0,
    left_out: 0,
    error: 0,
  };
  const item = (rows: ImportTable, name = "rooms.csv") => ({
    source: {
      name,
      sheet: null,
      rows: [{ row: 1, cells: [...rows.headers] }, ...rows.rows],
    },
    upload: { file_name: name, file: "" },
  });
  const openSaved = (narrow = false) =>
    mount(OpenImport as Drawn["type"], {
      siteId: "site",
      siteName: "Plant",
      supplied: noSupply,
      sets: [set],
      open: { items: [item(table)], issues: [] },
      online: false,
      narrow,
      heading: { current: null },
    });
  it("separates the column name from the count on a narrow screen", (t) => {
    t.after(unmountAll);
    const page = openSaved(true);
    const head = elements(page.tree()).find(
      ({ props }) => props["data-column"] === 2,
    );
    const label = one(head, "button")
      .props.children.map((part: Drawn | string) =>
        typeof part === "string" ? part : part.props.children,
      )
      .join("");
    assert.equal(label, "Parent 2 values");
  });

  it("names each saved layout's fields by its files, shown only when there are several", async (t) => {
    t.after(unmountAll);
    const { SaveSets } = await import("../src/import/SaveSets.tsx");
    const offer = (...sources: string[]) => ({ sources, saved: null });
    const legends = (offers: ReturnType<typeof offer>[]) =>
      elements(
        mount(SaveSets as Drawn["type"], {
          offers,
          saves: offers.map(({ sources }) => ({ sources, name: "Set" })),
          typed: () => undefined,
          save: true,
          taken: null,
          changed: () => undefined,
          busy: false,
        }).tree(),
      )
        .filter((e) => e.type === "fieldset")
        .map((e) => one(e, "legend").props)
        .map(({ className, children }) => [className, children]);
    assert.deepEqual(legends([offer("a.csv")]), [["sr-only", "a.csv"]]);
    assert.deepEqual(legends([offer("a.csv", "b.csv"), offer("c.csv")]), [
      ["import-file", "a.csv, b.csv"],
      ["import-file", "c.csv"],
    ]);
  });

  it("says a value has no match only when the confirmed matches miss it", async (t) => {
    t.after(unmountAll);
    const { ValueQuestion } = await import("../src/import/ValueQuestion.tsx");
    const areas: ImportTable = {
      header_row: 1,
      headers: ["ID", "Area"],
      rows: [
        { row: 2, cells: ["X1", "Coil Bay"] },
        { row: 3, cells: ["X2", "Out"] },
      ],
    };
    const shown = (rules?: Matching["rules"]) =>
      elements(
        mount(ValueQuestion as Drawn["type"], {
          table: areas,
          matching: {
            kind: "asset",
            columns: ["left_out", "location"],
            identify: 0,
            ...(rules ? { rules } : {}),
          },
          column: 1,
          onClose: () => undefined,
          onConfirm: () => undefined,
        }).tree(),
      )
        .filter((e) => e.type === "option" && e.props.value === "")
        .map((e) => e.props.children);
    assert.deepEqual(shown(), ["Choose", "Choose"]);
    assert.deepEqual(
      shown([{ column: 1, matches: [{ from: "Coil Bay", to: "Coil Bay" }] }]),
      ["No match", "No match"],
    );
  });

  it("says a failed rename didn't go through, and waits for the connection", async (t) => {
    t.after(unmountAll);
    const { SavedList } = await import("../src/import/SavedList.tsx");
    const props = { sets: [set], when: () => "today", online: true };
    const list = mount(SavedList as Drawn["type"], {
      ...props,
      edit: async () => "failed",
    });
    button(list.tree(), "Rename").props.onClick();
    await one(list.tree(), "form").props.onSubmit({
      preventDefault: () => undefined,
    });
    const alert = elements(list.tree()).find((e) => e.props.role === "alert");
    assert.equal(
      alert?.props.children,
      "Hum couldn’t confirm that change. Try again.",
    );
    assert.equal(button(list.tree(), "Confirm").props.disabled, false);
    list.update({ ...props, online: false });
    assert.equal(button(list.tree(), "Confirm").props.disabled, true);
  });

  it("returns focus to the form each time a rename or delete fails", async (t) => {
    t.after(unmountAll);
    const { SavedList } = await import("../src/import/SavedList.tsx");
    for (const name of ["Rename", "Delete"]) {
      let focused = 0;
      const list = mount(
        SavedList as Drawn["type"],
        {
          sets: [set],
          when: () => "today",
          online: true,
          edit: async () => "failed",
        },
        (e) =>
          e.type === "form"
            ? { querySelector: () => ({ focus: () => focused++ }) }
            : null,
      );
      button(list.tree(), name).props.onClick();
      list.tree();
      for (const times of [1, 2, 3]) {
        assert.equal(focused, times, `${name}, after ${times - 1} failures`);
        const sent = one(list.tree(), "form").props.onSubmit({
          preventDefault: () => undefined,
        });
        list.tree();
        await sent;
        list.tree();
      }
    }
  });

  describe("the import dialog", () => {
    const settle = () => new Promise((done) => setImmediate(done));
    /** An open file whose set the Admin has changed, and what each Import answers. */
    async function changedFile(...answers: unknown[]) {
      const known = { ...set, version: 3, mappings: [savedMapping] };
      const runs: { save?: { name: string; update?: unknown }[] }[] = [];
      const found: unknown[] = [];
      const page = mount(OpenImport as Drawn["type"], {
        siteId: "site",
        siteName: "Plant",
        supplied: noSupply,
        sets: [known],
        open: { items: [item(table)], issues: [] },
        api: {
          preview: async () => ({
            ok: true,
            value: { digest: "d", counts, outcomes: [], missing: [] },
          }),
          run: async (_: string, request: (typeof runs)[number]) => {
            runs.push(request);
            return { ok: false, error: answers.shift() };
          },
        },
        online: true,
        narrow: true,
        heading: { current: null },
        onSetChanged: (...change: unknown[]) => found.push(change),
      });
      const values = async (out: string) => {
        elements(page.tree())
          .find((e) => e.props.className?.includes("import-value-button"))
          ?.props.onClick();
        const question = one(page.tree(), "ValueQuestion");
        question.props.onConfirm({
          column: 2,
          matches: (savedMapping.rules[0]?.matches ?? []).map((m) =>
            m.from === "Out" ? { from: "Out", to: out } : m,
          ),
        });
        page.tree();
        await settle();
      };
      const modal = () => one(page.tree(), "Modal").props;
      const press = async () => {
        await modal().onSubmit({ preventDefault: () => undefined });
        page.tree();
      };
      const open = () =>
        elements(page.tree())
          .find(
            (e) =>
              e.type === "button" &&
              /^Import \d/.test(String(e.props.children)),
          )
          ?.props.onClick();
      const sets = () =>
        elements(modal().body).find((e) => e.props.offers)?.props;
      const off = () =>
        elements(modal().actions).find((e) => e.props.busyLabel)?.props
          .disabled;
      page.tree();
      await settle();
      return {
        page,
        known,
        runs,
        found,
        values,
        press,
        open,
        sets,
        off,
        modal,
      };
    }

    it("keeps Save as a new set when the Admin chooses Not yet", async (t) => {
      t.after(unmountAll);
      const file = await changedFile();
      await file.values("Hall");
      file.open();
      const offer = file.sets()?.offers[0];
      file.sets()?.onName(offer, { update: false, name: "Annex" });
      file.modal().onClose();
      file.page.tree();
      file.open();
      assert.deepEqual(file.sets()?.saves, [
        { sources: ["rooms.csv"], name: "Annex" },
      ]);
    });

    it("forgets a refused name once nothing on screen uses it", async (t) => {
      t.after(unmountAll);
      const file = await changedFile({ error: "matches_taken", name: "Used" });
      await file.values("Hall");
      file.open();
      const offer = file.sets()?.offers[0];
      file.sets()?.onName(offer, { update: false, name: "Used" });
      await file.press();
      assert.equal(file.off(), true, "refused while the name is there");
      file.modal().onClose();
      await file.values("Yard");
      file.open();
      assert.equal(file.sets(), undefined, "nothing to save");
      assert.equal(file.off(), false, "so nothing holds the import up");
    });

    it("keeps a refusal when another file stops updating the set of that name", async (t) => {
      t.after(unmountAll);
      const file = await changedFile({ error: "matches_taken", name: "Used" });
      await file.values("Hall");
      file.open();
      const offer = file.sets()?.offers[0];
      file.sets()?.onName(offer, { update: false, name: "Used" });
      await file.press();
      file
        .sets()
        ?.onName(
          { sources: ["other.csv"], saved: { ...set, name: "Used" } },
          { update: false },
        );
      assert.equal(file.off(), true, "the first file still has that name");
      file.sets()?.onName(offer, { name: "Free" });
      assert.equal(file.off(), false);
    });

    it("puts focus in the refused name", async (t) => {
      t.after(unmountAll);
      const { SaveSets } = await import("../src/import/SaveSets.tsx");
      const focused: string[] = [];
      const props = (taken: string | null) => ({
        offers: ["one.csv", "two.csv"].map((name) => ({
          sources: [name],
          saved: null,
        })),
        saves: ["Used", "Free"].map((name) => ({ sources: [], name })),
        typed: () => undefined,
        changed: () => undefined,
        save: true,
        busy: false,
        taken,
      });
      const names = mount(SaveSets as Drawn["type"], props(null), (e) => ({
        focus: () => focused.push(e.props.value),
      }));
      names.tree();
      assert.deepEqual(focused, []);
      names.update(props("Used"));
      names.tree();
      assert.deepEqual(focused, ["Used"]);
      names.update(props("Used"));
      names.tree();
      assert.deepEqual(focused, ["Used"], "only once for each refusal");
    });

    it("drops the changed set's message when the preview closes the dialog", async (t) => {
      t.after(unmountAll);
      const newer = { ...set, version: 4 };
      const file = await changedFile(
        { error: "matches_changed", id: "1", set: newer },
        {
          error: "preview_changed",
          preview: { digest: "e", counts, outcomes: [], missing: [] },
        },
      );
      await file.values("Hall");
      file.open();
      await file.press();
      const offer = file.sets()?.offers[0];
      assert.match(file.sets()?.changed(offer), /changed while/);
      await file.press();
      file.open();
      assert.equal(file.sets()?.changed(offer), undefined);
    });

    it("says so when someone else saved the same change first", async (t) => {
      t.after(unmountAll);
      const rules = savedMapping.rules.map((rule) => ({
        ...rule,
        matches: rule.matches.map((m) =>
          m.from === "Out" ? { from: "Out", to: "Hall" } : m,
        ),
      }));
      const same = {
        ...set,
        version: 4,
        mappings: [{ ...savedMapping, rules }],
      };
      const file = await changedFile({
        error: "matches_changed",
        id: "1",
        set: same,
      });
      await file.values("Hall");
      file.open();
      await file.press();
      assert.equal(file.sets(), undefined);
      assert.equal(file.off(), false);
      const said = elements(file.modal().body).find(
        (e) => e.props.role === "alert",
      );
      assert.match(String(said?.props.children), /same matches in “Rooms”/);
    });

    it("keeps the Admin's file open when someone else changed the set", async (t) => {
      t.after(unmountAll);
      const newer = { ...set, id: "1", name: "Halls", version: 4 };
      const file = await changedFile(
        { error: "matches_changed", id: "1", set: newer },
        { error: "matches_changed", id: "1", set: null },
      );
      await file.values("Hall");
      file.open();
      await file.press();
      assert.deepEqual(file.runs[0]?.save?.[0]?.update, {
        id: "1",
        version: 3,
      });
      assert.deepEqual(file.found, [["1", newer]]);
      assert.equal(file.sets()?.offers[0]?.saved, newer);
      assert.equal(file.sets()?.saves[0]?.update, undefined, "a new set first");
      assert.equal(file.off(), false);
      file.sets()?.onName(file.sets()?.offers[0], { update: true });
      await file.press();
      assert.deepEqual(file.runs[1]?.save?.[0]?.update, {
        id: "1",
        version: 4,
      });
      assert.equal(file.sets()?.offers[0]?.saved, null, "the set is gone");
      assert.equal(file.off(), false);
    });
  });

  it("reapplies the fitting set when the column names row is chosen again", (t) => {
    t.after(unmountAll);
    const page = openSaved();
    button(page.tree(), "Change").props.onClick();
    one(page.tree(), "HeaderQuestion").props.onChoose(1);
    const saved = elements(page.tree()).find(
      ({ props }) => props["aria-label"] === "Saved matches",
    );
    assert.equal(saved?.props.value, set.id);
  });
  it("applies one fitting set and asks before choosing among several", () => {
    const other = { ...set, id: "2", name: "Places" };
    const one = model.draftOf(item(table), 1, [
      set,
      { ...other, headers: ["Name"] },
    ]);
    assert.equal(one.saved, set);
    assert.deepEqual(one.matches.map(mappingOf), [mapping]);
    const several = model.draftOf(item(table), 1, [set, other]);
    assert.equal(several.saved, undefined);
    assert.deepEqual(several.matches, []);
    assert.equal(model.draftOf(item(table), 1).saved, null);
    const none = model.applySet(one, null);
    assert.equal(none.saved, null);
    assert.deepEqual(none.matches, []);
  });
  it("offers to save only what changed, one name for files of one layout", () => {
    const ready = (rows: string, name: string, saved = [set]) => {
      const draft = model.draftOf(item(tableOf(rows), name), 1, saved);
      return draft;
    };
    const same = ready("ID,Name,Parent\n1,Fan,Yard", "same.csv");
    assert.deepEqual(model.saveOffers([same]), []);
    const matched = (name: string, from: string, to: string) => {
      const draft = ready(`ID,Name,Parent\n1,Fan,${from}`, name, []);
      return {
        ...draft,
        matches: [
          reuseMapping({
            ...mapping,
            rules: [{ column: 2, matches: [{ from, to }] }],
          }),
        ],
      };
    };
    assert.deepEqual(
      model.saveOffers([
        same,
        matched("a.csv", "East", "Yard"),
        matched("b.csv", "West", "Yard"),
        matched("c.csv", "East", "Hall"),
      ]),
      [
        { sources: ["a.csv", "b.csv"], saved: null },
        { sources: ["c.csv"], saved: null },
      ],
    );
    const update = (name: string, to: string) => ({
      ...matched(name, "East", to),
      saved: set,
    });
    assert.deepEqual(
      model
        .saveOffers([update("a.csv", "Yard"), update("b.csv", "Hall")])
        .map((offer) => offer.saved?.id),
      ["1", undefined],
    );
  });
  it("reuses a kind column, asks only about its new values and keeps what this file lacks", () => {
    const columns = (field: "name" | null) => [null, field, null];
    const mixed = {
      ...set,
      headers: ["What", "Name", "Note"],
      mappings: [
        { kind: "location", columns: columns("name"), identify: 1 },
        { kind: "asset", columns: columns("name"), identify: 1 },
      ] as ImportMapping[],
      split: {
        column: 0,
        choices: [
          { value: "Room", kind: "location" },
          { value: "Machine", kind: "asset" },
          { value: "Meter", kind: "left_out" },
        ],
      } as const,
    };
    const open = (rows: string) =>
      model.draftOf(item(tableOf(`What,Name,Note\n${rows}`)), 1, [mixed]);
    const rooms = open("Room,Hall,\nMeter,Dial,");
    assert.deepEqual(
      rooms.matches.map((m) => m.kind),
      ["location"],
    );
    assert.deepEqual(model.sourceQuestions(rooms), []);
    assert.deepEqual(
      model
        .requestOf([rooms])
        ?.files[0]?.sources[0]?.split?.choices.map((c) => c.value),
      ["Room", "Meter"],
    );
    assert.deepEqual(model.saveOffers([rooms]), []);
    const fresh = open("Room,Hall,\nPump,P-1,");
    assert.equal(model.requestOf([fresh]), null);
    assert.deepEqual(model.sourceQuestions(fresh), [
      { kind: "location", target: 0 },
    ]);
    assert.equal(fresh.split?.choices.length, 3);
  });
  it("asks about each kind's own values and counts every one", () => {
    const draft = model.draftOf(item(table), 1, [set]);
    const questions = model.sourceQuestions(draft);
    assert.deepEqual(questions, [{ kind: "location", target: 2, values: 2 }]);
    assert.equal(model.questionCount(questions), 2);
  });
  it("counts only distinct new values in a reused column and one missing date order", () => {
    const matching = reuseMapping(mapping);
    const pending = model.valueDecisions(matching, table);
    assert.deepEqual([...pending], [[2, 2]]);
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

it("names the kind when a source in a set was identified another way", () => {
  assert.match(
    importCopy.refusal(
      {
        error: "identified_by_other_column",
        batch: 1,
        column: 0,
        kind: "asset",
        source: "press.csv",
      },
      "asset",
      "Bay",
      ["ID"],
    ),
    /Assets/,
  );
});

describe("a file Hum can’t tie to one source", () => {
  const where = { source: "press.csv", kind: "asset" } as const;
  const refusals: [FileRefusal, RegExp][] = [
    [{ error: "no_shared_ids", batch: 2 }, /Import 2/],
    [{ error: "imported_without_ids", batch: 1 }, /no identifying column/],
    [
      { error: "identified_by_other_column", batch: 1, column: 1 },
      /used Ref to identify/,
    ],
    [
      {
        error: "identified_by_other_column",
        batch: 1,
        column: null,
        heading: "ID",
      },
      /used ID to identify each record, and the column chosen here was another/,
    ],
    [
      {
        error: "identifier_unconfirmed",
        batch: 1,
        heading: "ID",
        value: "L9",
      },
      /none had L9\..*check that the column holds the same IDs/,
    ],
  ];
  for (const [refusal, words] of refusals)
    it(`reads ${refusal.error} from the server and says what it needs`, async () => {
      const answer = { ...where, ...refusal };
      const api = createImportApi(async () =>
        Response.json(answer, { status: 409 }),
      );
      const seen = await api.preview("site", { files: [] });
      assert.deepEqual(seen, { ok: false, error: answer });
      assert.match(
        importCopy.refusal(answer, "asset", "Bay", ["Tag", "Ref"]),
        words,
      );
    });
});

it("only calls a missing identifier a repeat when a previous import requires it", () => {
  const refusal = {
    error: "needs_identifying_column",
    source: "good.csv",
    kind: "location",
  } as const;
  assert.equal(
    importCopy.refusalTitle(refusal, "other.csv", true),
    "good.csv needs a column that identifies each record",
  );
  assert.equal(
    importCopy.refusalTitle(refusal, "other.csv", false),
    "good.csv can’t be imported again",
  );
});
