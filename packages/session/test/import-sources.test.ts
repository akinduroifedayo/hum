import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type ImportSourceInfo,
  MAX_IMPORT_SYSTEM_KEY,
  parseImportBatches,
  parseImportPreview,
  parseImportReport,
  parseImportSourcesNeeded,
  readSystemChoice,
} from "../src/import.ts";

const FIRST = "0b6f7a52-6d0c-4b0e-9a53-6f0f8f1f2a10";
const source: ImportSourceInfo = {
  name: "pumps.csv",
  header_row: 1,
  headers: ["Tag", "Title"],
  mapping: { kind: "asset", columns: [null, "name"], identify: 0 },
};
const batch = (sent: object) => ({
  id: "5d0a4a5e-3b43-4a53-8f0b-0f4c1f1d7c22",
  number: 2,
  kind: "asset",
  file_name: "pumps.csv",
  created_at: "2026-12-26T09:00:00.000Z",
  created_by: "Ada Admin",
  counts: {
    new: 0,
    refreshed: 0,
    no_change: 0,
    skipped: 0,
    left_out: 0,
    error: 0,
  },
  undone: null,
  sources: [sent],
});
/** The source as the list and the report each read it. */
const read = (sent: object) => {
  const listed = parseImportBatches({ imports: [batch(sent)] })[0]?.sources;
  const { sources } = parseImportReport({
    ...batch(sent),
    headers: source.headers,
    outcomes: [],
    missing: [],
    kept: [],
    restored: false,
    undo_first: null,
  });
  assert.deepEqual(listed, sources);
  return sources?.[0];
};

test("an import's source keeps the ID column the Admin confirmed", () => {
  for (const confirmed_id_column of [0, 1]) {
    const sent = { ...source, continues: FIRST, confirmed_id_column };
    assert.deepEqual(read(sent), sent);
  }
});

test("a source without a confirmed ID column reads as it did", () => {
  for (const sent of [
    source,
    { ...source, continues: null },
    { ...source, continues: FIRST },
  ])
    assert.deepEqual(read(sent), sent);
});

test("an import's source keeps the first import it was from", () => {
  for (const first_import of [FIRST, null])
    for (const choice of [{}, { continues: null }, { continues: FIRST }]) {
      const sent = { ...source, ...choice, first_import };
      assert.deepEqual(read(sent), sent);
    }
  for (const first_import of ["", "1", 7, true])
    assert.throws(() => read({ ...source, first_import }));
});

test("an import's source keeps the file it goes with and what it named by number", () => {
  for (const kept of [
    { first_file: "assets.csv", links_by_number: [] },
    { first_file: null, links_by_number: ["location"] },
  ]) {
    const sent = { ...source, first_import: FIRST, ...kept };
    assert.deepEqual(read(sent), sent);
  }
  for (const wrong of [
    { first_file: 7 },
    { links_by_number: null },
    { links_by_number: ["unknown"] },
  ])
    assert.throws(() => read({ ...source, ...wrong }));
});

test("a confirmed ID column that can't be one is refused", () => {
  for (const confirmed_id_column of [null, -1, 0.5, 2, "0", true])
    assert.throws(() =>
      read({ ...source, continues: FIRST, confirmed_id_column }),
    );
  assert.throws(() => read({ ...source, confirmed_id_column: 0 }));
  assert.throws(() =>
    read({ ...source, continues: null, confirmed_id_column: 0 }),
  );
});

test("which system a source is from survives a round trip, and choices that contradict each other are unreadable", () => {
  const key = "x".repeat(MAX_IMPORT_SYSTEM_KEY);
  for (const choice of [
    {},
    { continues: null },
    { continues: null, system: "Old system" },
    { continues: null, system: key },
    { continues: FIRST },
    { continues: FIRST, continues_file: null },
    { continues: FIRST, continues_file: "pumps.xlsx › Pumps" },
  ]) {
    assert.deepEqual(readSystemChoice(choice), choice);
    for (const first_system of ["pumps.csv", null]) {
      const sent = { ...source, ...choice, first_system };
      assert.deepEqual(read(sent), sent);
    }
  }
  for (const choice of [
    { continues: "1" },
    { continues: 7 },
    { system: "x" },
    { continues: FIRST, system: "x" },
    { continues: null, system: "" },
    { continues: null, system: " " },
    { continues: null, system: null },
    { continues: null, system: 1 },
    { continues: null, system: "a\0b" },
    { continues: null, system: `${key}x` },
    { continues_file: "pumps.csv" },
    { continues_file: null },
    { continues: null, continues_file: "pumps.csv" },
    { continues: null, continues_file: null },
    { continues: FIRST, continues_file: "" },
    { continues: FIRST, continues_file: 1 },
  ]) {
    assert.equal(readSystemChoice(choice), null, JSON.stringify(choice));
    assert.throws(() => read({ ...source, ...choice }));
  }
  assert.throws(() => read({ ...source, first_system: 1 }));
});

const at = { import: { id: FIRST, number: 1 }, file: "pumps.csv" };

test("a preview and a report say what each file was read as", () => {
  const read_as = [
    { source: "a.csv", kinds: ["asset"], continues: null, files: ["a.csv"] },
    { source: "crew.csv", kinds: ["person"], continues: null, files: [] },
    {
      source: "b.csv",
      kinds: ["location", "asset"],
      continues: at,
      files: ["pumps.csv", "pumps-2.csv"],
    },
    {
      source: "c.csv",
      kinds: ["asset"],
      continues: { ...at, file: null },
      files: [],
    },
  ];
  const preview = { outcomes: [], counts: batch({}).counts, digest: "d" };
  const report = {
    ...batch(source),
    headers: [],
    outcomes: [],
    kept: [],
    restored: false,
    undo_first: null,
  };
  assert.deepEqual(
    parseImportPreview({ ...preview, read_as }).read_as,
    read_as,
  );
  assert.deepEqual(parseImportReport({ ...report, read_as }).read_as, read_as);
  assert.equal("read_as" in parseImportPreview(preview), false);
  assert.equal("read_as" in parseImportReport(report), false);
  for (const wrong of [
    null,
    [{ ...read_as[0], kinds: ["unknown"] }],
    [{ ...read_as[0], continues: undefined }],
    [{ ...read_as[1], continues: { file: "pumps.csv" } }],
  ])
    assert.throws(() => parseImportPreview({ ...preview, read_as: wrong }));
});

test("the files that need an answer are read with everything each could be", () => {
  const files = [
    {
      source: "pumps.csv",
      kinds: ["asset"],
      group: false,
      suggested: at,
      could_be: [
        { ...at, files: ["pumps.csv"], kinds: ["asset"], fits: true },
        { ...at, file: null, files: ["x", "y"], kinds: [], fits: false },
      ],
    },
    {
      source: "halls.csv",
      kinds: ["location"],
      group: true,
      suggested: null,
      could_be: [],
    },
  ];
  const refusal = { error: "sources_needed", files };
  assert.deepEqual(parseImportSourcesNeeded(refusal), refusal);
  const [first] = files;
  for (const wrong of [
    { ...refusal, error: "source_unclear" },
    { error: "sources_needed" },
    { ...refusal, files: [{ ...first, group: undefined }] },
    { ...refusal, files: [{ ...first, suggested: { file: "pumps.csv" } }] },
    { ...refusal, files: [{ ...first, could_be: [at] }] },
  ])
    assert.throws(() => parseImportSourcesNeeded(wrong));
});
