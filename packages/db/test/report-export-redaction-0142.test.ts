import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { migrate, migrationsDir } from "../src/migrate.ts";
import { freshDatabase } from "../src/testing.ts";

const HANDOVERS = "0142_report_handovers.sql";

it("0142 keeps report export content redacted before later migrations run", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-migrations-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const copyMigration = (file: string) =>
    fs.copyFileSync(path.join(migrationsDir, file), path.join(dir, file));
  for (const file of fs.readdirSync(migrationsDir)) {
    if (file.endsWith(".sql") && file < HANDOVERS) copyMigration(file);
  }

  const { pool, close } = await freshDatabase(dir);
  t.after(close);
  const redactedExportColumns = async () => {
    const { rows } = await pool.query<{ columns: string[] }>(
      "SELECT hum_redacted_columns('report_export') AS columns",
    );
    return rows[0]?.columns;
  };

  assert.deepEqual(await redactedExportColumns(), ["content"]);
  copyMigration(HANDOVERS);
  assert.deepEqual(await migrate(pool, dir), [HANDOVERS]);
  assert.deepEqual(await redactedExportColumns(), ["content"]);
});
