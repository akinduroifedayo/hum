import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type ImportKind,
  type ImportOutcome,
  type ImportPreview,
  type ImportReason,
  type ImportTable,
  importFields,
  noImportCounts,
  readImportCsv,
} from "@hum/session";
import { importFieldName, importReason } from "../src/import-copy.ts";
import {
  cellText,
  chooseColumn,
  chooseIdentifier,
  chooseMeterKind,
  chosenMeterKind,
  columnsLeftOut,
  type Draft,
  errorRows,
  leaveOutRest,
  type Matching,
  mappingOf,
  missingField,
  sameMapping,
  startMatching,
  stockQuestions,
  undecidedColumns,
  valueDecisions,
} from "../src/import-model.ts";

// #1484: meters and PMs in the import on the web.

const table = (...cells: string[][]): ImportTable => ({
  header_row: 1,
  headers: cells[0] ?? [],
  rows: cells.slice(1).map((c, i) => ({ row: i + 2, cells: c })),
});
const matched = (kind: ImportKind, ...fields: Matching["columns"][number][]) =>
  chooseIdentifier(
    fields.reduce(
      (matching, field, index) => chooseColumn(matching, index, field),
      startMatching(table(fields.map((f) => f)), kind),
    ),
    null,
  );
const outcome = (more: Partial<ImportOutcome>): ImportOutcome => ({
  kind: "pm",
  rows: [2],
  source_id: null,
  name: "Grease",
  result: "error",
  reason: null,
  parent: null,
  location: null,
  ...more,
});
const draft = (kind: ImportKind, matches: Matching[]): Draft => ({
  source: { name: `${kind}.csv`, sheet: null, rows: [] },
  upload: { file: "", file_name: `${kind}.csv` },
  table: table(["Name"], ["x"]),
  matches,
});

describe("matching meters and PMs", () => {
  it("a PM needs its title before anything can be checked, and says which field is missing", () => {
    const pm = matched("pm", "asset", "steps");
    assert.equal(mappingOf(pm), null);
    assert.equal(
      missingField([
        draft("asset", [matched("asset", "name")]),
        draft("pm", [pm]),
      ]),
      "PMs: match one column to Title first.",
    );
    assert.ok(mappingOf(matched("pm", "title", "asset")));
  });

  it("no column is matched to safety text, or to anything, until a person chooses", () => {
    const start = startMatching(
      table(["Steps", "Checklist", "Procedure"]),
      "pm",
    );
    assert.deepEqual(start.columns, ["", "", ""]);
  });

  it("a PM file's people columns match nothing, wait for an answer, and are then listed as left out", () => {
    const people = ["Assigned To", "Team", "Additional Workers"];
    const file = table(["Title", ...people], ["Grease", "Ann", "Nights", "Bo"]);
    const start = chooseIdentifier(startMatching(file, "pm"), null);
    assert.deepEqual(start.columns.slice(1), ["", "", ""]);
    const titled = chooseColumn(start, 0, "title");
    assert.deepEqual(undecidedColumns(titled), [1, 2, 3]);
    assert.equal(mappingOf(titled), null);
    const of = (matching: Matching) =>
      columnsLeftOut([{ ...draft("pm", [matching]), table: file }]).map(
        ({ column }) => file.headers[column],
      );
    assert.deepEqual(of(titled), []);
    const left = leaveOutRest(titled);
    assert.deepEqual(mappingOf(left)?.columns, ["title", null, null, null]);
    assert.deepEqual(of(left), people);
  });

  it("asks for each word that isn't Hum's own, and for dates that read two ways", () => {
    const pms = table(
      ["Title", "Mode", "Due"],
      ["A", "fixed", "2026-10-01"],
      ["B", "Every time", "03/04/2026"],
      ["C", "Rolling", "17/04/2026"],
    );
    const matching = matched("pm", "title", "mode", "first_due");
    assert.deepEqual(
      [...valueDecisions(matching, pms)],
      [
        [1, 2],
        [2, 1],
      ],
    );
    const answered: Matching = {
      ...matching,
      rules: [
        {
          column: 1,
          matches: [
            { from: "fixed", to: "fixed" },
            { from: "Every time", to: "fixed" },
            { from: "Rolling", to: "floating" },
          ],
        },
        { column: 2, order: "day" },
      ],
    };
    assert.equal(valueDecisions(answered, pms).size, 0);
    const line = (at: number) => ({
      ...(pms.rows[at] ?? { row: 0, cells: [] }),
      outcome: outcome({ result: "new" }),
      first: true,
    });
    assert.deepEqual(cellText(line(2), answered, 1), {
      file: "Rolling",
      hum: "Floating",
    });
    assert.deepEqual(cellText(line(1), answered, 2), {
      file: "03/04/2026",
      hum: "2026-04-03",
    });
    assert.equal(cellText(line(2), matching, 1).noMatch, true);
    assert.equal(cellText(line(0), matching, 1).noMatch, undefined);
  });

  it("shows safety text as the file has it, whatever is around it", () => {
    const cells = [" Stop. \r\n"];
    const line = { row: 2, cells, outcome: null, first: true };
    assert.deepEqual(cellText(line, matched("pm", "steps"), 0), {
      file: " Stop. \r\n",
      hum: null,
    });
  });

  it("asks once what meters count when their rows don't say, for every file", () => {
    const one = draft("meter", [matched("meter", "name")]);
    const two = {
      ...one,
      source: { ...one.source, name: "more.csv" },
    };
    const preview: ImportPreview = {
      outcomes: [
        outcome({
          kind: "meter",
          reason: { code: "blank", field: "meter_kind" },
          origins: [{ source: "more.csv", row: 2 }],
        }),
      ],
      counts: { ...noImportCounts(), error: 1 },
      missing: [],
      digest: "d",
      meters: { no_kind: 1 },
    };
    const questions = stockQuestions([one, two], preview);
    assert.deepEqual(
      questions.map(({ d, kind, target, values }) => [
        d.source.name,
        kind,
        target,
        values,
      ]),
      [["more.csv", "meter", "meter_kind", 1]],
    );
    assert.equal(chosenMeterKind([one, two]), undefined);
    const chosen = chooseMeterKind([one, two], "hours");
    assert.equal(chosenMeterKind(chosen), "hours");
    const [first] = chosen.map((d) => d.matches[0] && mappingOf(d.matches[0]));
    const before = one.matches[0] && mappingOf(one.matches[0]);
    assert.equal(first?.meter_kind, "hours");
    assert.ok(first && before);
    assert.equal(sameMapping(first, before), false);
  });
});

describe("the words for meters and PMs", () => {
  it("names every field a file can fill", () => {
    for (const kind of ["meter", "pm"] as const) {
      const names = importFields[kind].map((f) => importFieldName(f, kind));
      assert.equal(new Set(names).size, names.length, names.join());
      assert.ok(names.every((name) => name && !name.includes("web.import")));
    }
    assert.equal(importFieldName("parent", "pm"), "Asset");
  });

  it("says each reason in a sentence", () => {
    const reasons: [ImportReason, string][] = [
      [
        { code: "invalid", field: "steps", value: " \t" },
        "Steps holds only spaces or characters that don’t show. Write its text, or empty the cell.",
      ],
      [
        { code: "invalid", field: "last_done_on", value: "2027-01-01" },
        "Hum can’t use “2027-01-01” for Last done on.",
      ],
      [
        { code: "conflict", field: "last_done_reading", value: "41" },
        "It was last done at 41, and the meter’s latest reading is lower.",
      ],
      [{ code: "blank", field: "asset" }, "Asset is blank."],
      [
        { code: "too_long", field: "procedure" },
        "Procedure is larger than 4 MB.",
      ],
      [
        { code: "too_long", field: "name" },
        "Name in the old system is longer than 160 characters.",
      ],
      [
        {
          code: "invalid_pm",
          problems: { title: "blank", interval_days: "interval_not_positive" },
          meter_problems: { start_reading: "blank" },
        },
        "Title: Enter a title. Interval (days): Enter at least 1 day. Reading when last done: Enter the reading this PM counts from.",
      ],
      [
        {
          code: "link_error",
          field: "meter",
          parent: { by: "source", value: "M2" },
        },
        "Meter M2 has an error, so this record can’t come in.",
      ],
      [
        {
          code: "link_error",
          field: "asset",
          parent: { by: "source", value: "A9" },
          left_out: "Ghost",
        },
        "Asset “Ghost” is left out, so this record can’t come in.",
      ],
      [
        {
          code: "differs",
          differences: [
            { field: "interval_days", hum: "7", file: "14" },
            { field: "steps", hum: null, file: null, text: true },
          ],
        },
        "Hum’s stays: Interval (days) is 7 in Hum and 14 in the file and Steps isn’t the same text as in Hum.",
      ],
    ];
    for (const [reason, text] of reasons)
      assert.equal(importReason(reason, "pm"), text);
  });
});

it("the error rows give safety text back exactly, and still guard every other cell", () => {
  const cells = ["=1+1", "- Isolate\r\n\t“Ω” ", "\tcafe\u0301", '"=2'];
  const headers = ["Title", "Steps", "Checklist", "Unit"];
  const file = errorRows(
    "pm",
    headers,
    [
      {
        outcome: outcome({
          origins: [{ source: "pm.csv", row: 2 }],
          reason: { code: "blank", field: "asset" },
        }),
        cells: [cells],
      },
    ],
    [
      { name: "pm.csv", headers, mapping: mappingOf(matched("asset", "name")) },
      {
        name: "pm.csv",
        headers,
        mapping: mappingOf(
          matched("pm", "title", "steps", "checklist", "left_out"),
        ),
      },
    ],
  );
  const back = readImportCsv(new TextEncoder().encode(file));
  assert.ok("rows" in back);
  assert.deepEqual(back.rows[0]?.cells.slice(4), ["'=1+1", ...cells.slice(1)]);
});
