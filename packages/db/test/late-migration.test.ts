import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { migrate, migrationsDir } from "../src/migrate.ts";
import { freshDatabase, schemaShape } from "../src/testing.ts";

// Pull requests land in any order, so an install can have 0165 before 0163
// exists. The next start applies 0163 by itself.
const LATE = "0163_full_export.sql";

it("applies a migration that lands after a higher number, and ends the same", async (t) => {
  const before = fs.mkdtempSync(path.join(os.tmpdir(), "hum-migrations-"));
  t.after(() => fs.rmSync(before, { recursive: true, force: true }));
  for (const file of fs.readdirSync(migrationsDir))
    if (file !== LATE)
      fs.copyFileSync(path.join(migrationsDir, file), path.join(before, file));
  const [older, fresh] = await Promise.all([
    freshDatabase(before),
    freshDatabase(),
  ]);
  t.after(() => Promise.all([older.close(), fresh.close()]));
  const applied = await older.pool.query<{ last: string }>(
    "SELECT max(name) AS last FROM schema_migration",
  );
  assert.ok((applied.rows[0]?.last ?? "") > LATE);

  assert.deepEqual(await migrate(older.pool), [LATE]);
  assert.deepEqual(
    await schemaShape(older.pool),
    await schemaShape(fresh.pool),
  );
  assert.deepEqual(await migrate(older.pool), []);
});
