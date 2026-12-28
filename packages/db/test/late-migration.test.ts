import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import type pg from "pg";
import { migrate, migrationsDir } from "../src/migrate.ts";
import { freshDatabase } from "../src/testing.ts";

// Pull requests land in any order, so an install can have 0165 before 0163
// exists, or 0195 before 0191. The next start applies the late one by itself.
// A migration that builds on the late one waits with it.
const LATE = [
  ["0163_full_export.sql"],
  ["0182_import_person.sql"],
  // An install at 0224 takes the meter and PM import this way.
  [
    "0191_imported_pm_procedures.sql",
    "0214_import_meters_and_pms.sql",
    "0225_imported_pm_replacements.sql",
  ],
] as const;

/** Everything migrations make, by name and text. */
async function shape(pool: pg.Pool) {
  const { rows } = await pool.query<{ what: string }>(
    `SELECT 'column ' || a.attrelid::regclass || '.' || a.attname || ' ' ||
         format_type(a.atttypid, a.atttypmod) || ' ' || a.attnotnull || ' ' ||
         coalesce(pg_get_expr(d.adbin, d.adrelid), '') AS what
       FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
       LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
       WHERE c.relnamespace = 'public'::regnamespace AND a.attnum > 0 AND NOT a.attisdropped
     UNION ALL SELECT 'constraint ' || conrelid::regclass || ' ' || conname || ' ' || pg_get_constraintdef(oid)
       FROM pg_constraint WHERE connamespace = 'public'::regnamespace AND conrelid <> 0
     UNION ALL SELECT 'trigger ' || pg_get_triggerdef(t.oid)
       FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
       WHERE c.relnamespace = 'public'::regnamespace AND NOT t.tgisinternal
     UNION ALL SELECT 'function ' || pg_get_functiondef(oid)
       FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND prokind = 'f'
     UNION ALL SELECT 'index ' || indexdef FROM pg_indexes WHERE schemaname = 'public'
     UNION ALL SELECT 'migration ' || name FROM schema_migration
     ORDER BY 1`,
  );
  return rows.map(({ what }) => what);
}

for (const files of LATE)
  it(`applies ${files[0]} when it lands after a higher number, and ends the same`, async (t) => {
    const before = fs.mkdtempSync(path.join(os.tmpdir(), "hum-migrations-"));
    t.after(() => {
      for (const file of fs.readdirSync(before))
        fs.unlinkSync(path.join(before, file));
      fs.rmdirSync(before);
    });
    for (const file of fs.readdirSync(migrationsDir))
      if (!files.some((held) => held === file))
        fs.copyFileSync(
          path.join(migrationsDir, file),
          path.join(before, file),
        );
    const [older, fresh] = await Promise.all([
      freshDatabase(before),
      freshDatabase(),
    ]);
    t.after(() => Promise.all([older.close(), fresh.close()]));
    const applied = await older.pool.query<{ last: string }>(
      "SELECT max(name) AS last FROM schema_migration",
    );
    assert.ok((applied.rows[0]?.last ?? "") > files[0]);

    assert.deepEqual(await migrate(older.pool), [...files]);
    assert.deepEqual(await shape(older.pool), await shape(fresh.pool));
    assert.deepEqual(await migrate(older.pool), []);
  });
