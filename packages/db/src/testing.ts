import { randomBytes } from "node:crypto";
import pg from "pg";
import {
  ensureAppLogin,
  startEphemeralPostgres,
} from "../../../scripts/postgres.mjs";
import { migrate } from "./migrate.ts";

/**
 * A new, empty, migrated database for one test file, dropped afterwards.
 * Uses DATABASE_URL's server when set (CI), else a throwaway local cluster.
 * Test files run in parallel, so each gets its own database.
 *
 * `pool` connects as the server's superuser and is for setup. `appPool`
 * connects as a fresh non-superuser login role with only SELECT, INSERT and
 * UPDATE, the way the app must run: a superuser could bypass the triggers.
 */
export async function freshDatabase(): Promise<{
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
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.end();

  const url = new URL(serverUrl);
  url.pathname = `/${name}`;
  const pool = new pg.Pool({ connectionString: url.toString() });
  await migrate(pool);
  await ensureAppLogin(url.toString(), appRole, appPassword);

  const appUrl = new URL(url);
  appUrl.username = appRole;
  appUrl.password = appPassword;
  const appPool = new pg.Pool({ connectionString: appUrl.toString() });

  return {
    pool,
    appPool,
    close: async () => {
      await endPool(appPool);
      await endPool(pool);
      const dropper = new pg.Client({ connectionString: serverUrl });
      await dropper.connect();
      // Pool.end() resolves before its backends exit; FORCE would kill one
      // mid-close and its FATAL would surface as an uncaughtException.
      for (let waited = 0; waited < 5000; waited += 10) {
        const { rowCount } = await dropper.query(
          "SELECT 1 FROM pg_stat_activity WHERE datname = $1",
          [name],
        );
        if (rowCount === 0) break;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      await dropper.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await dropper.query(`DROP ROLE IF EXISTS ${appRole}`);
      await dropper.end();
      stopPostgres();
    },
  };
}

/**
 * pool.end() resolves once it has asked its idle clients to end, before
 * their connections close. Waits for each client's "remove" (its connection
 * closed), so the forced drop can't terminate one still open: that client
 * would emit 57P01 on a pool with no error listener and crash the test file.
 */
async function endPool(pool: pg.Pool): Promise<void> {
  let open = pool.totalCount;
  const closed = new Promise<void>((resolve) => {
    if (open === 0) resolve();
    pool.on("remove", () => {
      if (--open === 0) resolve();
    });
  });
  await pool.end();
  await closed;
}
