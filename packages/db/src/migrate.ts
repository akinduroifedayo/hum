import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Pool } from "pg";

export const migrationsDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "migrations",
);

/** Bookkeeping for applied migrations. Not a record table. */
export const MIGRATIONS_TABLE = "schema_migration";

// Any fixed number; serialises concurrent migrate() calls on one database.
const MIGRATE_LOCK = 5_901_059;
const COMMENTS = "0173_work_order_comments_from_keys.sql";
const MOVES = "0174_work_order_status_from_keys.sql";
const COMBINED = "0196_agent_write_kinds.sql";

/**
 * Applies pending migrations in name order, one transaction per file except
 * for the paired upgrade below. Returns the names it applied.
 */
export async function migrate(
  pool: Pool,
  dir: string = migrationsDir,
): Promise<string[]> {
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  const client = await pool.connect();
  try {
    await client.query("SELECT pg_advisory_lock($1)", [MIGRATE_LOCK]);
    await client.query(
      `CREATE TABLE IF NOT EXISTS ${MIGRATIONS_TABLE} (
         name text PRIMARY KEY,
         applied_at timestamptz NOT NULL DEFAULT now()
       )`,
    );
    const done = new Set(
      (
        await client.query<{ name: string }>(
          `SELECT name FROM ${MIGRATIONS_TABLE}`,
        )
      ).rows.map((r) => r.name),
    );
    const applied: string[] = [];
    for (const file of files) {
      if (done.has(file)) continue;
      let sql = fs.readFileSync(path.join(dir, file), "utf8");
      // A database that already took one branch can have rows the other
      // branch's temporary lists reject. Defer those two scans only, then
      // validate the combined lists in the same transaction before commit.
      const join =
        files.includes(COMBINED) &&
        !done.has(COMBINED) &&
        ((file === COMMENTS && done.has(MOVES)) ||
          (file === MOVES && done.has(COMMENTS)));
      if (join) {
        sql = sql.replace(
          /ADD CONSTRAINT agent_(?:grant_action|proposal_kind)_check CHECK \(.*?\)\)/gs,
          "$& NOT VALID",
        );
        sql += "\n" + fs.readFileSync(path.join(dir, COMBINED), "utf8");
      }
      await client.query("BEGIN");
      try {
        await client.query("SELECT set_config('hum.quiet', 'true', true)");
        await client.query(sql);
        const batch = join ? [file, COMBINED] : [file];
        for (const name of batch)
          await client.query(
            `INSERT INTO ${MIGRATIONS_TABLE} (name) VALUES ($1)`,
            [name],
          );
        await client.query("COMMIT");
        if (join) done.add(COMBINED);
        applied.push(...batch);
      } catch (err) {
        await client.query("ROLLBACK");
        throw new Error(
          `migration ${file} failed: ${err instanceof Error ? err.message : err}`,
        );
      }
    }
    return applied;
  } finally {
    await client
      .query("SELECT pg_advisory_unlock($1)", [MIGRATE_LOCK])
      .catch(() => {});
    client.release();
  }
}
