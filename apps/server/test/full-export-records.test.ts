import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { freshDatabase } from "@hum/db/testing";
import type pg from "pg";
import { csvCell } from "../src/csv.ts";
import { cellText } from "../src/full-export-build.ts";
import {
  CSV_COPIES,
  csvQuery,
  EXPORT_RECORDS,
  LEFT_OUT,
  NOT_CREDENTIALS,
} from "../src/full-export-records.ts";

// A full export holds everything but what is written down (Import, export and
// restore rule 29). A new table or a column that may be a credential fails
// here until someone says which it is.

const FILE = "apps/server/src/full-export-records.ts";
const CREDENTIAL =
  /hash|secret|token|password|cipher|key|credential|digest|sha256|seal|session|fingerprint|last_?4|last_four|private|certificate|signature/i;

describe("a full export's CSV cell", () => {
  const by = { agent_name: "Line gateway", kind: "integration" } as const;
  const tail = " · by Integration Line gateway";

  it("is cut at 32,000 characters: a program's words, never its name", () => {
    const long = "=".padEnd(40_000, "x");
    assert.equal(cellText(long, undefined), long.slice(0, 32_000));
    const cut = cellText(long, by) ?? "";
    assert.equal(cut.length, 32_000);
    assert.equal(cut, `${long.slice(0, 31_999 - tail.length)}…${tail}`);
    assert.equal(csvCell(cut), `"'${cut}"`);
  });

  it("is a person's words, or nothing, as they are", () => {
    assert.equal(cellText("Oil leak", undefined), "Oil leak");
    assert.equal(cellText("Oil leak", by), `Oil leak${tail}`);
    assert.equal(cellText(null, undefined), null);
  });
});

describe("full export records", () => {
  let pool: pg.Pool;
  let close = async () => {};
  let columns: { table: string; column: string; type: string }[] = [];

  before(async () => {
    ({ pool, close } = await freshDatabase());
    columns = (
      await pool.query(
        `SELECT c.relname AS table, a.attname AS column, format_type(a.atttypid, NULL) AS type
         FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid
         WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p', 'm')
           AND a.attnum > 0 AND NOT a.attisdropped
         ORDER BY c.relname, a.attnum`,
      )
    ).rows;
  });
  after(() => close());

  it("says of every table Hum stores whether the package holds it", () => {
    const stored = [...new Set(columns.map(({ table }) => table))];
    assert.ok(stored.length > 150);
    const problems = [
      ...stored
        .filter((t) => !(t in EXPORT_RECORDS) && !(t in LEFT_OUT))
        .map(
          (t) =>
            `${t} is new: add it to EXPORT_RECORDS, or to LEFT_OUT with why (${FILE}), and to docs/full-export.md if restore needs to know`,
        ),
      ...stored
        .filter((t) => t in EXPORT_RECORDS && t in LEFT_OUT)
        .map((t) => `${t} is both in the package and left out`),
      ...[...Object.keys(EXPORT_RECORDS), ...Object.keys(LEFT_OUT)]
        .filter((t) => !stored.includes(t))
        .map((t) => `${t} is no table: remove it from ${FILE}`),
    ];
    assert.deepEqual(problems, []);
  });

  it("withholds every column that may hold a credential, or says what it holds", async () => {
    const redacted = await pool.query<{ table: string; columns: string[] }>(
      `SELECT t AS table, hum_redacted_columns(t) AS columns FROM unnest($1::text[]) t`,
      [[...Object.keys(EXPORT_RECORDS), ...Object.keys(LEFT_OUT)]],
    );
    const hidden = new Set(
      redacted.rows.flatMap((r) => r.columns.map((c) => `${r.table}.${c}`)),
    );
    const known = new Set(columns.map((c) => `${c.table}.${c.column}`));
    const problems: string[] = [];
    for (const { table, column, type } of columns) {
      if (table === "full_export_part") continue;
      const rule = EXPORT_RECORDS[table];
      const name = `${table}.${column}`;
      const settled =
        column in (rule?.withheld ?? {}) ||
        column in (rule?.inFiles ?? {}) ||
        LEFT_OUT[table]?.secrets?.includes(column) ||
        name in NOT_CREDENTIALS;
      if (
        !settled &&
        (hidden.has(name) || type === "bytea" || CREDENTIAL.test(column))
      )
        problems.push(
          `${name}: withhold it in EXPORT_RECORDS, or say what it holds in NOT_CREDENTIALS (${FILE})`,
        );
    }
    // `hum_hide_keys` leaves numbers, so no credential may be one.
    for (const { table, column, type } of columns)
      if (
        (column in (EXPORT_RECORDS[table]?.withheld ?? {}) ||
          LEFT_OUT[table]?.secrets?.includes(column)) &&
        type !== "text"
      )
        problems.push(
          `${table}.${column} is ${type}: keep a credential as text`,
        );
    for (const [table, { withheld, inFiles }] of Object.entries(EXPORT_RECORDS))
      for (const column of Object.keys({ ...withheld, ...inFiles }))
        if (!known.has(`${table}.${column}`))
          problems.push(`${table}.${column} is no column: remove it`);
    for (const name of Object.keys(NOT_CREDENTIALS))
      if (!known.has(name)) problems.push(`${name} is no column: remove it`);
    assert.deepEqual(problems, []);
  });

  it("copies to CSV each record type the importer accepts", async () => {
    assert.deepEqual(
      CSV_COPIES.map(({ name }) => name),
      [
        "people",
        "locations",
        "assets",
        "meters",
        "pms",
        "parts",
        "work-orders",
      ],
    );
    for (const copy of CSV_COPIES) await pool.query(csvQuery(copy));
  });
});
