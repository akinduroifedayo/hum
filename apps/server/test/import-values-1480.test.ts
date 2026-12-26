import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  columnExamples,
  importDate,
  importTokens,
  mapCell,
  readImportCsv,
  readImportMapping,
} from "@hum/session";

test("the work order fixture exercises choices and multiple people without importing work orders", () => {
  const file = readImportCsv(
    readFileSync(
      new URL("./import-fixtures/atlas-work-order.csv", import.meta.url),
    ),
  );
  if ("problem" in file) assert.fail(file.problem);
  const single = { multiple: false } as const;
  for (const [field, choices, expected] of [
    [
      "Status",
      [
        ["Signed off", "Closed"],
        ["Wrenching", "In progress"],
      ],
      ["Closed", "In progress", undefined, "In progress"],
    ],
    [
      "Priority",
      [
        ["Red", "High"],
        ["Routine", "Normal"],
      ],
      ["High", "Normal", "Normal", "Normal"],
    ],
    [
      "Category",
      [
        ["Break-fix", "Corrective"],
        ["Walkaround", "Inspection"],
      ],
      ["Corrective", "Inspection", "Inspection", "Inspection"],
    ],
  ] as const) {
    const column = file.headers.indexOf(field);
    const targets = new Map<string, string>(choices);
    const allowed = new Set(targets.values());
    const outcomes: ReturnType<typeof mapCell>[] = file.rows.map(({ cells }) =>
      mapCell(cells[column] ?? "", single, targets, allowed),
    );
    assert.deepEqual(
      outcomes.map((outcome) => outcome.values?.[0]),
      expected,
    );
    if (field === "Status") {
      assert.equal(outcomes[2]?.error, "Mystery");
      assert.deepEqual(columnExamples(file, column, 0), [
        { value: "Signed off", count: 1 },
        { value: "Wrenching", count: 2 },
        { value: "Mystery", count: 1 },
      ]);
      assert.equal(
        mapCell("Signed off", single, targets, new Set()).error,
        "Signed off",
      );
    }
  }
  const assigned = file.headers.indexOf("Assigned To");
  const field = { multiple: true, separator: ";" } as const;
  const names =
    columnExamples(file, assigned, 0, field)?.map((e) => e.value) ?? [];
  assert.equal(names.length, 2);
  const raw = file.rows[1]?.cells[assigned] ?? "";
  const matches = new Map<string, string | null>(
    names.map((name, i) => [name, String(i)]),
  );
  assert.deepEqual(mapCell(raw, field, matches), { values: ["0", "1"] });
  assert.equal(mapCell(raw, single, matches).error, raw);
  assert.equal(
    mapCell(raw, { multiple: true, separator: null }, matches).error,
    raw,
  );
  assert.deepEqual(mapCell("", field, matches), { values: [] });
  matches.set(names[1] ?? "", null);
  assert.equal(mapCell(raw, field, matches).leftOut, names[1]);
  for (const separator of [";", ",", "/", "\n"] as const)
    assert.deepEqual(
      importTokens([" A ", "B", "A"].join(separator), {
        multiple: true,
        separator,
      }),
      ["A", "B"],
    );
  assert.deepEqual(importTokens(raw, { multiple: true, separator: "none" }), [
    raw,
  ]);
  const dates = columnExamples(
    file,
    file.headers.indexOf("Due Date"),
    0,
    single,
    true,
  );
  assert.deepEqual(
    dates?.map(({ value, count }) => [importDate(value).iso, count]),
    [
      ["2026-09-29", 1],
      [null, 1],
      ["2026-05-05", 2],
    ],
  );
});

test("dates never overflow or infer the order of an ambiguous day", () => {
  assert.equal(importDate("04/05/2026", "day").iso, "2026-05-04");
  assert.equal(importDate("04/05/2026", "month").iso, "2026-04-05");
  assert.equal(importDate("30/09/2026").iso, "2026-09-30");
  assert.equal(importDate("2/29/2024").iso, "2024-02-29");
  for (const raw of [
    "2025-02-29",
    "31/04/2026",
    "April 31, 2026",
    "0000-01-01",
    "2026-13-01",
    "01/02/03",
    "",
  ])
    assert.equal(importDate(raw, "day").iso, null);
});

test("rules bind once to an active field by position and reject splitting a scalar", () => {
  const mapping = {
    kind: "asset",
    columns: [null, "name", "installed_on"],
    identify: 0,
  };
  const match = { column: 1, matches: [{ from: "Old", to: null }] };
  for (const rules of [
    [match, match],
    [{ ...match, column: 0 }],
    [{ ...match, separator: ";" }],
    [{ ...match, column: 2 }],
    [{ column: 2, order: "guess" }],
    [{ column: 1, matches: [{ from: "", to: null }] }],
  ])
    assert.equal(readImportMapping({ ...mapping, rules }, 3), null);
});
