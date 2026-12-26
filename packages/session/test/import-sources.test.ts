import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type ImportSourceInfo,
  parseImportBatches,
  parseImportReport,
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
    { links_by_number: ["person"] },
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
