import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { readImportCsv } from "@hum/session";
import {
  mergePeople,
  type PersonMention,
  previewPeople,
} from "../src/import-people.ts";
import { fixtures } from "./import-fixtures/cases.ts";

function person(
  row: number,
  name: string,
  email: string | null = null,
): PersonMention {
  return {
    source: "crew.csv",
    row,
    source_id: String(row),
    field: "person",
    name,
    email,
  };
}

test("a shared spelling cannot bridge two emails, even through a name-only row", () => {
  const rows = [
    person(2, "Elm", "one@example.invalid"),
    person(3, "Elm"),
    person(4, "Elm", "two@example.invalid"),
  ];
  const result = previewPeople(rows, []);
  assert.deepEqual(result, previewPeople(rows.toReversed(), []));
  assert.deepEqual(
    result.map((p) => [p.email, p.action, p.mentions.length]),
    [
      ["one@example.invalid", "new", 1],
      [null, "ambiguous", 1],
      ["two@example.invalid", "new", 1],
    ],
  );
});

test("the #1452 People sheet and work order columns retain every attribution", () => {
  const source = "atlas-work-order.csv";
  const table = readImportCsv(
    readFileSync(new URL(`./import-fixtures/${source}`, import.meta.url)),
  );
  assert.ok(!("problem" in table));
  const sheet = "plant-review.xlsx › People";
  const people = fixtures["plant-review.xlsx"].sheets.People.map(
    ({ fields }, i) => ({
      ...person(i + 2, fields.name, "email" in fields ? fields.email : null),
      source: sheet,
      source_id: null,
      labourRate: fields.labourRate,
    }),
  );
  const rows: PersonMention[] = [...people];
  for (const { row, cells } of table.rows) {
    for (const [header, field] of [
      ["Assigned To", "assigned_to"],
      ["Completed By", "completed_by"],
    ] as const) {
      for (const name of cells[table.headers.indexOf(header)]?.split(";") ??
        []) {
        if (name)
          rows.push({
            source,
            row,
            field,
            source_id: cells[0] ?? null,
            name,
            email: null,
          });
      }
    }
  }
  const preview = previewPeople(rows, []);
  assert.deepEqual(preview, previewPeople(rows.toReversed(), []));
  assert.deepEqual(
    preview.map((p) => [p.name, p.email, p.action, p.existing]),
    people.map((p) => [p.name, p.email, "new", null]),
  );
  assert.deepEqual(
    preview.map((p) =>
      p.mentions.map((m) => [m.source, m.row, m.source_id, m.field]),
    ),
    [
      [
        [sheet, 2, null, "person"],
        [source, 2, "W1", "completed_by"],
        [source, 3, "W2", "assigned_to"],
      ],
      [
        [sheet, 3, null, "person"],
        [source, 3, "W2", "assigned_to"],
      ],
    ],
  );
  assert.doesNotMatch(JSON.stringify(preview), /labourRate|37\.25|32\.5/);
});

test("email aliases bind exact spellings across files with the people file name first", () => {
  const rows = [
    person(7, "Luma", " LUMA@EXAMPLE.INVALID "),
    {
      ...person(2, "Lum", "luma@example.invalid"),
      source: "a.csv",
      field: "completed_by" as const,
    },
    { ...person(3, " Lum "), field: "assigned_to" as const },
    person(8, "lum"),
    { ...person(5, "Lum"), field: "completed_by" as const },
  ];
  const result = previewPeople(rows, []);
  assert.deepEqual(result, previewPeople(rows.toReversed(), []));
  assert.deepEqual(
    result.map((p) => [p.name, p.email, p.mentions.length]),
    [
      ["Luma", "luma@example.invalid", 4],
      ["lum", null, 1],
    ],
  );
});

test("only site identities can link, and a link supplies no account data or changes", () => {
  const site = [
    { id: "1", name: "Private name", email: "elm@example.invalid", rate: 99 },
    { id: "2", name: "Briar", email: "private@example.invalid" },
  ];
  const rows = [
    person(2, "Elm", "ELM@example.invalid"),
    person(3, "Elm"),
    person(4, "Briar"),
    person(5, "Reed", "hidden@example.invalid"),
  ];
  const preview = previewPeople(rows, site, ["Hidden@example.invalid"]);
  assert.deepEqual(
    preview.map((p) => [
      p.action,
      p.existing,
      p.name,
      p.email,
      p.mentions.length,
    ]),
    [
      ["no_change", "1", "Elm", "elm@example.invalid", 2],
      ["no_change", "2", "Briar", null, 1],
      ["unavailable", null, "Reed", "hidden@example.invalid", 1],
    ],
  );
  assert.doesNotMatch(JSON.stringify(preview), /Private name|private@|rate/);
  assert.equal(site[0]?.name, "Private name");
});

test("multiple site namesakes and duplicate directory emails never pick the first account", () => {
  const site = [
    { id: "1", name: "Elm", email: "one@example.invalid" },
    { id: "2", name: "Elm", email: "two@example.invalid" },
  ];
  const rows = [
    person(2, "Elm"),
    person(3, "Elm", "one@example.invalid"),
    person(4, "Elm", "new@example.invalid"),
  ];
  const preview = previewPeople(rows, site);
  assert.deepEqual(preview, previewPeople(rows, site.toReversed()));
  assert.deepEqual(
    preview.map((p) => [p.action, p.existing]),
    [
      ["ambiguous", null],
      ["no_change", "1"],
      ["new", null],
    ],
  );
  assert.equal(previewPeople([person(2, "Elm")], site)[0]?.action, "ambiguous");
  const duplicates = site.map((p) => ({ ...p, email: "one@example.invalid" }));
  assert.equal(
    previewPeople([person(3, "Elm", "one@example.invalid")], duplicates)[0]
      ?.action,
    "unavailable",
  );
});

test("an invalid email never falls back to spelling, and an email alone works", () => {
  const rows = [
    person(2, "Elm", "bad"),
    person(3, " "),
    person(4, "", "A@EXAMPLE.INVALID"),
  ];
  assert.deepEqual(
    previewPeople(rows, [{ name: "Elm", id: "1", email: null }]).map((p) => [
      p.action,
      p.name,
    ]),
    [
      ["invalid", "Elm"],
      ["invalid", ""],
      ["new", "a@example.invalid"],
    ],
  );
});

test("Admin keeps a chosen spelling and all origins, but cannot replay a stale pair or merge accounts", () => {
  const rows = [
    person(2, "Elm", "one@example.invalid"),
    person(3, "Elma"),
    person(4, "Elmi", "two@example.invalid"),
  ];
  const preview = previewPeople(rows, []);
  const [elm, elma, elmi] = preview;
  assert.ok(elm && elma && elmi);
  const merged = mergePeople(preview, elma, elm);
  assert.ok(Array.isArray(merged));
  assert.deepEqual(merged[0], {
    ...elm,
    name: "Elma",
    mentions: rows.slice(0, 2),
  });
  assert.equal(mergePeople(merged, elma, elm), "stale");
  assert.equal(mergePeople(merged, merged[0], elmi), "different_emails");
  const linked = previewPeople(rows, [
    { id: "1", name: "Other", email: elm.email },
  ]);
  assert.equal(mergePeople(linked, elm, elma), "stale");
  assert.ok(linked[0]);
  assert.equal(mergePeople(linked, linked[0], elma), "unavailable");
  assert.deepEqual(preview, previewPeople(rows, []));
});
