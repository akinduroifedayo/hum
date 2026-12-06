import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { freshDatabase } from "@hum/db/testing";
import type pg from "pg";
import { AUDIT_COLUMNS } from "../src/audit-columns.ts";

// The audit trail words every stored value through AUDIT_COLUMNS (#238,
// #255). This file is the check that a new column, or a new value in a
// column's fixed set, gets its words before it can reach an entry.

const FILE = "apps/server/src/audit-columns.ts";
const tables = Object.keys(AUDIT_COLUMNS) as (keyof typeof AUDIT_COLUMNS)[];
const columnsOf = (table: keyof typeof AUDIT_COLUMNS) =>
  AUDIT_COLUMNS[table] as Record<
    string,
    "hidden" | { words?: Readonly<Record<string, string>> }
  >;

describe("audit columns", () => {
  let pool: pg.Pool;
  let close = async () => {};

  before(async () => {
    ({ pool, close } = await freshDatabase());
  });
  after(() => close());

  /** Each trail table's keys in its entries: its columns, or what its audit trigger writes. */
  async function storedKeys(): Promise<Map<string, Set<string>>> {
    const keys = new Map<string, Set<string>>();
    const res = await pool.query<{ table_name: string; column_name: string }>(
      `SELECT table_name, column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = ANY ($1)`,
      [tables.filter((t) => t !== "sync_change")],
    );
    for (const row of res.rows)
      keys.set(
        row.table_name,
        (keys.get(row.table_name) ?? new Set()).add(row.column_name),
      );
    const trigger = await pool.query<{ source: string }>(
      "SELECT pg_get_functiondef('hum_sync_change_audit'::regproc) AS source",
    );
    const built = /jsonb_build_object\(([\s\S]*?)\),\s*NEW\.sync_seq/.exec(
      trigger.rows[0]?.source ?? "",
    );
    assert.ok(built, "hum_sync_change_audit() builds its entry");
    keys.set(
      "sync_change",
      new Set(
        [...(built[1] ?? "").matchAll(/'([a-z_]+)',\s/g)].map(
          (m) => m[1] ?? "",
        ),
      ),
    );
    return keys;
  }

  it("gives every stored column of every table the trail shows an entry, and none it doesn't have", async () => {
    const keys = await storedKeys();
    const problems: string[] = [];
    for (const table of tables) {
      const stored = keys.get(table);
      if (!stored) {
        problems.push(`${table} is in AUDIT_COLUMNS (${FILE}) but not a table`);
        continue;
      }
      const listed = columnsOf(table);
      for (const column of [...stored].sort())
        if (!Object.hasOwn(listed, column))
          problems.push(
            `${table}.${column} has no entry in AUDIT_COLUMNS (${FILE}): add { name, show } with literal(), reference(), person(), siteTime(), yesNo(), count() or oneOf(), or "hidden"`,
          );
      for (const column of Object.keys(listed))
        if (!stored.has(column))
          problems.push(
            `${table}.${column} is in AUDIT_COLUMNS (${FILE}) but not stored: remove it`,
          );
    }
    assert.deepEqual(problems, []);
  });

  it("words every value of a column with a fixed set, never as stored", async () => {
    const res = await pool.query<{ table_name: string; definition: string }>(
      `SELECT c.conrelid::regclass::text AS table_name, pg_get_constraintdef(c.oid) AS definition
       FROM pg_constraint c
       WHERE c.contype = 'c' AND c.conrelid::regclass::text = ANY ($1)`,
      [tables],
    );
    // Every value a check names for a column: `col = ANY (ARRAY[...])`, `col = '...'`.
    const sets = new Map<string, Set<string>>();
    const add = (table: string, column: string, value: string) => {
      const key = `${table}.${column}`;
      sets.set(key, (sets.get(key) ?? new Set()).add(value));
    };
    for (const { table_name, definition } of res.rows) {
      for (const [, column, list] of definition.matchAll(
        /\((\w+) = ANY \(ARRAY\[([^\]]*)\]\)\)/g,
      ))
        for (const [, value] of (list ?? "").matchAll(/'([^']*)'/g))
          add(table_name, column ?? "", value ?? "");
      for (const [, column, value] of definition.matchAll(
        /\((\w+) = '([^']*)'::text\)/g,
      ))
        add(table_name, column ?? "", value ?? "");
    }
    assert.ok(sets.has("sync_conflict.resolution"), "reads the checks");
    const problems: string[] = [];
    for (const [key, values] of sets) {
      const [table, column] = key.split(".") as [string, string];
      const shown = columnsOf(table as keyof typeof AUDIT_COLUMNS)[column];
      if (shown === undefined || shown === "hidden") continue;
      if (!shown.words) {
        problems.push(
          `${key} holds a fixed set (${[...values].join(", ")}): show it with oneOf() in AUDIT_COLUMNS (${FILE}), never as stored`,
        );
        continue;
      }
      for (const value of values)
        if (!Object.hasOwn(shown.words, value))
          problems.push(
            `${key} can hold '${value}' with no words in AUDIT_COLUMNS (${FILE}): add it to its oneOf()`,
          );
    }
    assert.deepEqual(problems, []);
  });
});
