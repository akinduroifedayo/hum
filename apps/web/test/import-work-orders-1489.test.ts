import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/web";
import type {
  ImportKept,
  ImportMapping,
  ImportOutcome,
  ImportReason,
  ImportTable,
} from "@hum/session";
import { importFieldName, importReason, keptWhy } from "../src/import-copy.ts";
import {
  blankChoices,
  cellText,
  type Draft,
  type Matching,
  mappingOf,
  repeatedRows,
  requestOf,
  rowsIn,
  sameMapping,
  sheetLines,
  sourceQuestions,
  valueDecisions,
} from "../src/import-model.ts";
import {
  choosePeople,
  peopleChoice,
  peopleQuestions,
} from "../src/import-people.ts";

const heads = ["ID", "Title", "Asset", "Status", "Who", "Due"];
const table: ImportTable = {
  headers: heads,
  header_row: 1,
  rows: [
    ["W1", "Fit seal", "Fan", "Open", "Moss;Sage", "03/04/2027"],
    ["W2", "Check fan", "Fan", "Done", "Moss", "2027-04-05"],
    ["W3", "Grease", "Fan", "", "", ""],
  ].map((cells, i) => ({ row: i + 2, cells })),
};
const matching = (over: Partial<Matching> = {}): Matching => ({
  kind: "work_order",
  columns: ["left_out", "name", "asset", "status", "assigned_to", "due"],
  identify: 0,
  ...over,
});
const words = {
  column: 3,
  matches: [
    { from: "Open", to: "approved" },
    { from: "Done", to: "closed" },
  ],
};
const answered = matching({
  rules: [words, { column: 4, separator: ";" }, { column: 5, order: "day" }],
  blanks: { status: "planned", priority: "normal", work_type: null },
});
const draft = (m: Matching, name = "orders.csv"): Draft => ({
  source: { name, sheet: null, rows: [] },
  upload: { file_name: name, file: "" },
  table,
  matches: [m],
});
const outcome = (over: Partial<ImportOutcome>): ImportOutcome => ({
  kind: "work_order",
  origins: [{ source: "orders.csv", row: 2 }],
  rows: [2],
  source_id: "W1",
  name: "Fit seal",
  result: "new",
  reason: null,
  parent: "Quench fan",
  location: "Coil Bay",
  ...over,
});

describe("work orders on the import screen (#1489)", () => {
  it("asks for every word, split, date and blank before it can import", () => {
    assert.deepEqual(
      [...valueDecisions(matching(), table)],
      [
        [3, 2],
        [4, 1],
        [5, 1],
      ],
    );
    assert.deepEqual(blankChoices(matching(), table).fields, [
      { field: "status", count: 1 },
      { field: "priority", count: 3 },
      { field: "work_type", count: 3 },
    ]);
    assert.deepEqual(
      sourceQuestions(draft(matching())).map((q) => q.target),
      [3, 4, 5, "blanks"],
    );
    assert.deepEqual(sourceQuestions(draft(answered)), []);
    const some = matching({ ...answered, blanks: { status: "planned" } });
    assert.deepEqual(
      sourceQuestions(draft(some)).map((q) => q.target),
      ["blanks"],
    );
  });

  it("counts one order once for three defaults and sends every answer", () => {
    const single = { ...table, rows: table.rows.slice(2) };
    const blanks = blankChoices(answered, single);
    assert.equal(blanks.records, 1);
    assert.equal(blanks.fields.length, 3);
    assert.deepEqual(
      sourceQuestions({ ...draft(answered), table: single }),
      [],
    );
    assert.deepEqual(mappingOf(answered)?.blanks, {
      status: "planned",
      priority: "normal",
      work_type: null,
    });
  });

  it("counts overlapping blanks once per ID and keeps unnamed rows distinct", () => {
    const m = matching({
      columns: ["left_out", "status", "priority", "work_type"],
    });
    const rows = [
      ["W1", "", "", "Repair"],
      [" W1 ", "", "", ""],
      ["W2", "Open", "", ""],
      ["W3", "Open", "Normal", "Repair"],
      ["", "", "Normal", "Repair"],
      ["", "", "Normal", "Repair"],
    ].map((cells, i) => ({ row: i + 2, cells }));
    assert.deepEqual(blankChoices(m, { ...table, rows }), {
      records: 4,
      fields: [
        { field: "status", count: 3 },
        { field: "priority", count: 2 },
        { field: "work_type", count: 1 },
      ],
    });
  });

  it("asks nothing about blanks where one row of an order gives the value", () => {
    const rows = [
      ...table.rows.slice(0, 2),
      { row: 4, cells: ["W1", "", "", "", "", ""] },
    ];
    assert.deepEqual(
      blankChoices(matching(), { ...table, rows }).fields.map((b) => b.field),
      ["priority", "work_type"],
    );
  });

  it("sends and compares every answer", () => {
    const mapping = mappingOf(answered) as ImportMapping;
    assert.deepEqual(mapping.blanks, answered.blanks);
    assert.deepEqual(mapping.rules, answered.rules);
    assert.ok(sameMapping(mapping, structuredClone(mapping)));
    assert.ok(!sameMapping(mapping, { ...mapping, blanks: {} }));
    assert.ok(
      !sameMapping(mapping, {
        ...mapping,
        rules: mapping.rules?.map((r) =>
          "separator" in r ? { ...r, separator: "," } : r,
        ),
      }),
    );
  });

  it("shows what a cell becomes in Hum's own words, or that nothing is chosen", () => {
    const line = {
      row: 2,
      cells: table.rows[0]?.cells ?? [],
      outcome: outcome({}),
      first: true,
    };
    assert.deepEqual(
      [2, 3, 4, 5].map((c) => cellText(line, answered, c).hum),
      ["Quench fan", "To plan", null, "2027-04-03"],
    );
    for (const column of [3, 4, 5])
      assert.equal(cellText(line, matching(), column).noMatch, true);
  });

  it("shows the mapped date saved by a refresh without claiming to save status or placement", () => {
    const line = {
      row: 2,
      cells: table.rows[0]?.cells ?? [],
      first: true,
      outcome: outcome({
        result: "refreshed",
        reason: {
          code: "refreshed",
          revived: false,
          differences: [
            { field: "due", hum: "2027-03-01", file: "2027-04-03" },
          ],
        },
      }),
    };
    assert.deepEqual(
      [2, 3, 5].map((c) => cellText(line, answered, c).hum),
      [null, null, "2027-04-03"],
    );
  });

  it("never shows a file's words as saved on a Cancelled order that comes back", () => {
    const reason: ImportReason = {
      code: "refreshed",
      revived: true,
      differences: [],
    };
    const line = {
      row: 2,
      cells: table.rows[0]?.cells ?? [],
      outcome: outcome({ result: "refreshed", reason }),
      first: true,
    };
    assert.deepEqual(
      [2, 3, 5].map((c) => cellText(line, answered, c).hum),
      [null, null, null],
    );
    assert.equal(
      importReason(reason, "work_order"),
      "It comes back into everyday lists. An undone import had kept it.",
    );
  });

  it("asks to confirm people whom only work orders name, and sends it with that file", () => {
    const drafts = [draft(answered)];
    const preview = {
      outcomes: [
        outcome({
          kind: "person",
          name: "Moss",
          origins: [{ source: "orders.csv", row: 2, field: "assigned_to" }],
        }),
      ],
      counts: {
        new: 1,
        refreshed: 0,
        no_change: 0,
        skipped: 0,
        left_out: 0,
        error: 0,
      },
      missing: [],
      digest: "",
    };
    assert.equal(peopleQuestions(drafts, preview)[0]?.target, "people");
    const said = choosePeople(drafts, { confirmed: true, merges: [] });
    assert.ok(peopleChoice(said).confirmed);
    assert.deepEqual(peopleQuestions(said, preview), []);
    assert.deepEqual(requestOf(said)?.files[0]?.sources[0]?.people, {
      confirmed: true,
      merges: [],
    });
    // Named by a work order, they are no row of a people sheet.
    assert.deepEqual(
      rowsIn(preview.outcomes, "person", "orders.csv", drafts),
      [],
    );
  });

  describe("an order whose rows hold different work", () => {
    const north: Draft = {
      ...draft(
        matching({
          columns: ["left_out", "name", "remedy", "time_taken", "left_out"],
        }),
        "north.csv",
      ),
      table: {
        headers: ["ID", "Title", "Remedy", "Time", "Extra"],
        header_row: 1,
        rows: [
          ["W1", "Fit seal", "Replaced the seal", "1.5 h", ""],
          ["W2", "Check fan", "Cleaned", "", ""],
          ["W1", "Fit seal", "Realigned the shaft", "0.5 h", ""],
          ["W1", "Fit seal ", "Replaced the seal", "1.5 h", "left out"],
        ].map((cells, i) => ({ row: i + 2, cells })),
      },
    };
    // Other columns, in another order.
    const south: Draft = {
      ...draft(
        matching({
          columns: ["time_taken", "left_out", "remedy", "name"],
          identify: 1,
        }),
        "south.csv",
      ),
      table: {
        headers: ["Time", "ID", "Remedy", "Title"],
        header_row: 1,
        rows: [
          ["1.5 h", "W1", "Replaced the seal", "Fit seal"],
          ["0.7 h", "W1", "Tested under load", "Fit seal"],
        ].map((cells, i) => ({ row: i + 2, cells })),
      },
    };
    const drafts = [north, south];
    const at = (source: string, ...rows: number[]) =>
      rows.map((row) => ({ source, row }));
    const record = (
      origins: ImportOutcome["origins"] & object,
      over: Partial<ImportOutcome> = {},
    ) => outcome({ origins, rows: origins.map((o) => o.row), ...over });
    const w1 = record([...at("north.csv", 2, 4, 5), ...at("south.csv", 2, 3)]);
    const w2 = record(at("north.csv", 3), { source_id: "W2" });
    const rows = (
      outcomes: ImportOutcome[],
      name: string,
      kind: "work_order" | "asset" = "work_order",
    ) => rowsIn(outcomes, kind, name, drafts).map((o) => o.rows);

    it("shows each different row in its own file, as one record", () => {
      assert.deepEqual(rows([w1, w2], "north.csv"), [[2, 4], [3]]);
      assert.deepEqual(rows([w1, w2], "south.csv"), [[3]]);
      assert.ok(north.table);
      assert.deepEqual(
        sheetLines(
          north.table,
          rowsIn([w1, w2], "work_order", "north.csv", drafts),
          "new",
        ).map(({ row, cells, first }) => [row, cells[2], first]),
        [
          [2, "Replaced the seal", true],
          [4, "Realigned the shaft", false],
          [3, "Cleaned", true],
        ],
      );
    });

    it("does the same whatever happens to the record", () => {
      for (const result of ["no_change", "skipped", "left_out"] as const)
        assert.deepEqual(rows([{ ...w1, result }], "north.csv"), [[2, 4]]);
      const error = { ...w1, result: "error" as const };
      assert.deepEqual(rows([error], "north.csv"), [[2, 4, 5]]);
      assert.deepEqual(rows([error], "south.csv"), [[2, 3]]);
    });

    it("counts only rows that say the same as repeats", () => {
      assert.equal(repeatedRows([w1, w2], drafts), 2);
      assert.equal(repeatedRows([{ ...w1, result: "error" }], drafts), 0);
    });

    it("still shows any other kind of record once", () => {
      const asset = { ...w1, kind: "asset" as const };
      assert.deepEqual(rows([asset], "north.csv", "asset"), [[2]]);
      assert.deepEqual(rows([asset], "south.csv", "asset"), []);
      assert.equal(repeatedRows([asset], drafts), 4);
    });
  });

  it("never blames a Retired asset for what a Cancelled order keeps", () => {
    const kept = (kind: ImportKept["kind"], reason: ImportKept["reason"]) => ({
      id: "1",
      code: null,
      name: "Moss",
      kind,
      reason,
    });
    const order = kept("work_order", "cancelled");
    const place = kept("location", "linked");
    const person = kept("person", "linked");
    const why = (k: ImportKept, all: ImportKept[]) => t(keptWhy(k, all));
    const led = "A Cancelled work order or a Retired asset leads to it";
    assert.equal(why(person, [person]), led);
    assert.equal(why(place, [order, place]), led);
    assert.equal(why(place, [place]), "A Retired asset sits under it");
    assert.equal(why(order, [order]), "Cancelled");
  });

  it("says why an order stays out, by its own field names", () => {
    const say = (reason: ImportReason) => importReason(reason, "work_order");
    assert.equal(importFieldName("name", "work_order"), "Title");
    assert.equal(
      say({ code: "person_error", field: "assigned_to" }),
      "Someone in Assigned to can’t come in. People says why.",
    );
    assert.equal(
      say({ code: "unknown", field: "location", value: "Hall" }),
      "Location “Hall” isn’t in the file or in Hum.",
    );
    assert.equal(
      say({
        code: "differs",
        differences: [{ field: "status", hum: "approved", file: "closed" }],
      }),
      "Hum’s stays: Status is To plan in Hum and Closed in the file.",
    );
  });
});
