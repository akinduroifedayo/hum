import { randomBytes } from "node:crypto";
import pg from "pg";
import { startEphemeralPostgres } from "../../../scripts/postgres.mjs";
import { migrate } from "../src/migrate.ts";

/**
 * A new, empty, migrated database for one test file, dropped afterwards.
 * Uses DATABASE_URL's server when set (CI), else a throwaway local cluster.
 * Test files run in parallel, so each gets its own database.
 */
export async function freshDatabase(): Promise<{
  pool: pg.Pool;
  close: () => Promise<void>;
}> {
  let serverUrl = process.env.DATABASE_URL;
  let stopPostgres = () => {};
  if (!serverUrl) {
    const postgres = await startEphemeralPostgres();
    serverUrl = postgres.databaseUrl;
    stopPostgres = postgres.stop;
  }
  const name = `hum_db_test_${randomBytes(6).toString("hex")}`;
  const admin = new pg.Client({ connectionString: serverUrl });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.end();

  const url = new URL(serverUrl);
  url.pathname = `/${name}`;
  const pool = new pg.Pool({ connectionString: url.toString() });
  await migrate(pool);

  return {
    pool,
    close: async () => {
      await pool.end();
      const dropper = new pg.Client({ connectionString: serverUrl });
      await dropper.connect();
      await dropper.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await dropper.end();
      stopPostgres();
    },
  };
}
