import { randomBytes } from "node:crypto";
import pg from "pg";
import { startEphemeralPostgres } from "../../../scripts/postgres.mjs";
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
  await admin.query(
    `CREATE ROLE ${appRole} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD '${appPassword}'`,
  );
  await admin.end();

  const url = new URL(serverUrl);
  url.pathname = `/${name}`;
  const pool = new pg.Pool({ connectionString: url.toString() });
  await migrate(pool);
  await pool.query(`
    GRANT USAGE ON SCHEMA public TO ${appRole};
    GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO ${appRole};
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${appRole};
    ALTER DEFAULT PRIVILEGES IN SCHEMA public
      GRANT SELECT, INSERT, UPDATE ON TABLES TO ${appRole};
  `);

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
      await dropper.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await dropper.query(`DROP ROLE IF EXISTS ${appRole}`);
      await dropper.end();
      stopPostgres();
    },
  };
}
