import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import {
  ensureAppLogin,
  startEphemeralPostgres,
} from "../../../scripts/postgres.mjs";
import { migrate, migrationsDir } from "./migrate.ts";

// Any fixed number; copying a template takes it shared, building one alone.
// PostgreSQL keeps these locks per database, so templates are per database too.
const TEMPLATE_LOCK = 5_901_060;

/**
 * A new, empty, migrated database for one test file, dropped afterwards.
 * Uses DATABASE_URL's server when set (CI), else a throwaway local cluster.
 * On DATABASE_URL's server it copies one migrated template instead of applying
 * every migration again. The template stays on that server for the next run.
 * Test files run in parallel, so each gets its own database.
 *
 * `pool` connects as the server's superuser and is for setup. `appPool`
 * connects as a fresh non-superuser login role with only SELECT, INSERT and
 * UPDATE, the way the app must run: a superuser could bypass the triggers.
 */
export async function freshDatabase(migrationDirectory?: string): Promise<{
  pool: pg.Pool;
  appPool: pg.Pool;
  close: () => Promise<void>;
}> {
  let serverUrl = process.env.DATABASE_URL;
  let stopPostgres = () => {};
  if (!serverUrl) {
    const postgres = await startEphemeralPostgres();
    serverUrl = postgres.databaseUrl;
    stopPostgres = postgres.stop;
  }
  const suffix = randomBytes(6).toString("hex");
  const name = `hum_db_test_${suffix}`;
  const appRole = `hum_app_${suffix}`;
  const appPassword = randomBytes(12).toString("hex");
  const admin = new pg.Client({ connectionString: serverUrl });
  await admin.connect();
  const copied = Boolean(process.env.DATABASE_URL) && !migrationDirectory;
  try {
    if (copied) await copyTemplate(admin, serverUrl, name);
    else await admin.query(`CREATE DATABASE ${name}`);
  } finally {
    await admin.end();
  }

  const url = databaseUrl(serverUrl, name);
  const pool = new pg.Pool({ connectionString: url.toString() });
  if (copied) await pool.query("UPDATE sync_epoch SET id = gen_random_uuid()");
  else await migrate(pool, migrationDirectory);
  await ensureAppLogin(url.toString(), appRole, appPassword);

  const appUrl = new URL(url);
  appUrl.username = appRole;
  appUrl.password = appPassword;
  const appPool = new pg.Pool({ connectionString: appUrl.toString() });

  return {
    pool,
    appPool,
    close: async () => {
      await appPool.end();
      await pool.end();
      const dropper = new pg.Client({ connectionString: serverUrl });
      await dropper.connect();
      await dropDatabase(dropper, name);
      await dropper.query(`DROP ROLE IF EXISTS ${appRole}`);
      await dropper.end();
      stopPostgres();
    },
  };
}

/** Everything migrations make, by name and text. */
export async function schemaShape(pool: pg.Pool): Promise<string[]> {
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

function databaseUrl(serverUrl: string, name: string): URL {
  const url = new URL(serverUrl);
  url.pathname = `/${name}`;
  return url;
}

/**
 * Creates `name` as a copy of the template for today's migrations. The
 * template's name holds a hash of those files, so a changed migration gets a
 * new template and the old one is dropped.
 */
async function copyTemplate(
  admin: pg.Client,
  serverUrl: string,
  name: string,
): Promise<void> {
  const prefix = `hum_test_template_${shortHash(new URL(serverUrl).pathname)}_`;
  const template = `${prefix}${migrationsHash()}`;
  for (;;) {
    await admin.query("SELECT pg_advisory_lock_shared($1)", [TEMPLATE_LOCK]);
    try {
      if (await databaseExists(admin, template)) {
        await admin.query(`CREATE DATABASE ${name} TEMPLATE ${template}`);
        return;
      }
    } finally {
      await admin.query("SELECT pg_advisory_unlock_shared($1)", [
        TEMPLATE_LOCK,
      ]);
    }
    await buildTemplate(admin, serverUrl, prefix, template);
  }
}

async function buildTemplate(
  admin: pg.Client,
  serverUrl: string,
  prefix: string,
  template: string,
): Promise<void> {
  await admin.query("SELECT pg_advisory_lock($1)", [TEMPLATE_LOCK]);
  try {
    if (await databaseExists(admin, template)) return;
    const { rows } = await admin.query<{ datname: string }>(
      "SELECT datname FROM pg_database WHERE starts_with(datname, $1)",
      [prefix],
    );
    for (const { datname } of rows) await dropDatabase(admin, datname);

    // Renamed once migrated, so an interrupted build is never copied.
    const building = `${prefix}building`;
    await admin.query(`CREATE DATABASE ${building}`);
    const pool = new pg.Pool({
      connectionString: databaseUrl(serverUrl, building).toString(),
    });
    try {
      await migrate(pool);
    } finally {
      await pool.end();
    }
    await waitUntilUnused(admin, building);
    // An open connection to a template blocks every copy of it.
    await admin.query(`ALTER DATABASE ${building} ALLOW_CONNECTIONS false`);
    await admin.query(`ALTER DATABASE ${building} RENAME TO ${template}`);
  } finally {
    await admin.query("SELECT pg_advisory_unlock($1)", [TEMPLATE_LOCK]);
  }
}

function shortHash(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 8);
}

function migrationsHash(): string {
  const hash = createHash("sha256");
  for (const file of fs.readdirSync(migrationsDir).sort()) {
    if (!file.endsWith(".sql")) continue;
    hash.update(`${file}\0`);
    hash.update(fs.readFileSync(path.join(migrationsDir, file)));
  }
  return hash.digest("hex").slice(0, 16);
}

async function databaseExists(db: pg.Client, name: string): Promise<boolean> {
  const { rowCount } = await db.query(
    "SELECT 1 FROM pg_database WHERE datname = $1",
    [name],
  );
  return rowCount === 1;
}

/**
 * Drops a test database after the pools you closed on it have let go.
 * `Pool.end()` resolves before its backends exit, so dropping `WITH (FORCE)`
 * at once kills one mid-close and its FATAL surfaces as an uncaughtException
 * in whichever test is running. End every pool on the database first.
 */
export async function dropDatabase(
  db: pg.Pool | pg.Client,
  name: string,
): Promise<void> {
  await waitUntilUnused(db, name);
  await db.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
}

async function waitUntilUnused(
  db: pg.Pool | pg.Client,
  name: string,
): Promise<void> {
  for (let waited = 0; waited < 5000; waited += 10) {
    const { rowCount } = await db.query(
      "SELECT 1 FROM pg_stat_activity WHERE datname = $1",
      [name],
    );
    if (rowCount === 0) break;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
