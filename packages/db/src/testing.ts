import { randomBytes } from "node:crypto";
import pg from "pg";
import {
  ensureAppLogin,
  startEphemeralPostgres,
} from "../../../scripts/postgres.mjs";
import { migrate } from "./migrate.ts";

/**
 * A new, empty, migrated database for one test file, dropped afterwards.
 * Uses DATABASE_URL's server when set (CI), else the one
 * `scripts/with-test-postgres.mjs` started for the whole run, else its own
 * throwaway local cluster.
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
  let serverUrl = process.env.DATABASE_URL ?? process.env.HUM_TEST_POSTGRES_URL;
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
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.end();

  const url = new URL(serverUrl);
  url.pathname = `/${name}`;
  const pool = new pg.Pool({ connectionString: url.toString() });
  await migrate(pool, migrationDirectory);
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
  for (let waited = 0; waited < 5000; waited += 10) {
    const { rowCount } = await db.query(
      "SELECT 1 FROM pg_stat_activity WHERE datname = $1",
      [name],
    );
    if (rowCount === 0) break;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  await db.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
}
