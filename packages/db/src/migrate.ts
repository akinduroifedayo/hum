import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Pool, PoolClient } from "pg";

export const migrationsDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "migrations",
);

/** Bookkeeping for applied migrations. Not a record table. */
export const MIGRATIONS_TABLE = "schema_migration";

// Any fixed number; serialises concurrent migrate() calls on one database.
export const MIGRATE_LOCK = 5_901_059;

/**
 * Applies every `migrations/*.sql` file not yet applied, in name order, each
 * in its own transaction. Returns the names it applied.
 */
export async function migrate(
  pool: Pool,
  dir: string = migrationsDir,
): Promise<string[]> {
  const files = migrationFiles(dir);
  const client = await pool.connect();
  try {
    await client.query("SELECT pg_advisory_lock($1)", [MIGRATE_LOCK]);
    await ensureMigrationTable(client);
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
      const sql = migrationSql(file, dir);
      await client.query("BEGIN");
      try {
        await runMigration(client, file, sql);
        await client.query("COMMIT");
      } catch (err) {
        await client.query("ROLLBACK");
        throw new Error(
          `migration ${file} failed: ${err instanceof Error ? err.message : err}`,
        );
      }
      applied.push(file);
    }
    return applied;
  } finally {
    await client
      .query("SELECT pg_advisory_unlock($1)", [MIGRATE_LOCK])
      .catch(() => {});
    client.release();
  }
}

export function migrationFiles(dir = migrationsDir) {
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
}

function migrationSql(file: string, dir: string) {
  return fs.readFileSync(path.join(dir, file), "utf8");
}

export async function ensureMigrationTable(client: PoolClient) {
  await client.query(
    `CREATE TABLE IF NOT EXISTS ${MIGRATIONS_TABLE} (
         name text PRIMARY KEY,
         applied_at timestamptz NOT NULL DEFAULT now()
       )`,
  );
}

async function runMigration(client: PoolClient, file: string, sql: string) {
  await client.query("SELECT set_config('hum.quiet', 'true', true)");
  await client.query(sql);
  await client.query(`INSERT INTO ${MIGRATIONS_TABLE} (name) VALUES ($1)`, [
    file,
  ]);
}

/** Restore owns the outer transaction. Only read files shipped here. */
export async function applyMigrations(
  client: PoolClient,
  names: ReadonlySet<string>,
) {
  for (const file of migrationFiles())
    if (names.has(file))
      await runMigration(client, file, migrationSql(file, migrationsDir));
}
