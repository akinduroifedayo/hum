import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it, type TestContext } from "node:test";
import type pg from "pg";
import { migrate, migrationsDir } from "../src/migrate.ts";
import { freshDatabase } from "../src/testing.ts";

// Pull requests land in any order, so an install can have 0165 before 0163
// exists. The next start applies 0163 by itself.
const LATE = "0163_full_export.sql";
/** Automation rules (#1494), reading triggers (#1502), their reader (#1504) and decisions on drafted ones (#1505), which landed after 0195. */
const AUTOMATION = [
  "0189_automation_rules.sql",
  "0190_automation_rule_runs.sql",
  "0193_automation_rule_state_seq.sql",
  "0204_reading_confirmed.sql",
  "0205_automation_reader.sql",
  "0221_automation_rule_draft_decisions.sql",
];

/** A rule's planning actions (#1501), whose first file has a lower number than 0205. */
const PLANNING = ["0203_rule_readiness.sql", "0216_rule_planning.sql"];

/**
 * Import undo (#1478, #1466) and what outside programs record (#1472, #1473),
 * which reached `main` while the rules above were on their own branch.
 */
const IMPORTS_AND_PROGRAMS = [
  "0169_import_undo.sql",
  "0171_import_sources.sql",
  "0172_meter_readings_from_keys.sql",
  "0173_work_order_comments_from_keys.sql",
];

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
     UNION ALL SELECT 'migration ' || name FROM schema_migration
     ORDER BY 1`,
  );
  return rows.map(({ what }) => what);
}

async function landsLate(t: TestContext, late: readonly string[]) {
  const before = fs.mkdtempSync(path.join(os.tmpdir(), "hum-migrations-"));
  t.after(() => fs.rmSync(before, { recursive: true, force: true }));
  for (const file of fs.readdirSync(migrationsDir))
    if (!late.includes(file))
      fs.copyFileSync(path.join(migrationsDir, file), path.join(before, file));
  const [older, fresh] = await Promise.all([
    freshDatabase(before),
    freshDatabase(),
  ]);
  t.after(() => Promise.all([older.close(), fresh.close()]));
  const applied = await older.pool.query<{ last: string }>(
    "SELECT max(name) AS last FROM schema_migration",
  );
  assert.ok((applied.rows[0]?.last ?? "") > (late[0] ?? ""));

  assert.deepEqual(await migrate(older.pool), late);
  assert.deepEqual(await shape(older.pool), await shape(fresh.pool));
  assert.deepEqual(await migrate(older.pool), []);
  return older.pool;
}

it("applies a migration that lands after a higher number, and ends the same", async (t) => {
  await landsLate(t, [LATE]);
});

it("applies the automation migrations after 0195, and the engine's reader with them", async (t) => {
  const pool = await landsLate(t, AUTOMATION);
  const { rows } = await pool.query("SELECT name FROM hum_event_reader");
  assert.deepEqual(rows, [{ name: "automation_rules" }]);
});

it("applies the planning migrations to an install that has 0205 already", async (t) => {
  await landsLate(t, PLANNING);
});

it("applies 0204 to an install that already has 0205", async (t) => {
  await landsLate(t, ["0204_reading_confirmed.sql"]);
});

it("applies 0203, 0204 and 0205 to an install that already has 0216", async (t) => {
  await landsLate(t, [
    "0203_rule_readiness.sql",
    "0204_reading_confirmed.sql",
    "0205_automation_reader.sql",
  ]);
});

it("applies 0169 to 0173 to an install that already has every automation file", async (t) => {
  await landsLate(t, IMPORTS_AND_PROGRAMS);
});

it("applies every automation file to an install that already has 0169 to 0173", async (t) => {
  await landsLate(t, [...AUTOMATION, ...PLANNING].sort());
});
