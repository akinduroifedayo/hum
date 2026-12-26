import { migrate } from "@hum/db";
import pg from "pg";
import { startEphemeralPostgres } from "../../../scripts/postgres.mjs";

// Dedicated trust-authenticated cluster, with the two self-host logins.
export async function restoreDatabase(
  dir?: string,
  setup: "compose" | "readme" = "compose",
) {
  const cluster = await startEphemeralPostgres();
  const root = new pg.Client({ connectionString: cluster.databaseUrl });
  await root.connect();
  await root.query(
    "CREATE ROLE hum_owner LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE; CREATE ROLE hum_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE",
  );
  await root.query("CREATE DATABASE target OWNER hum_owner");
  const url = new URL(cluster.databaseUrl);
  url.pathname = "/target";
  const admin = new pg.Pool({ connectionString: url.href });
  await grantAccess(admin, setup);
  url.username = "hum_owner";
  const owner = new pg.Pool({ connectionString: url.href });
  url.username = "hum_app";
  const app = new pg.Pool({ connectionString: url.href });
  await migrate(owner, dir);
  return {
    owner,
    app,
    admin,
    url: url.href,
    async close() {
      await Promise.all([app.end(), owner.end(), admin.end(), root.end()]);
      cluster.stop();
    },
  };
}

export async function grantAccess(admin: pg.Pool, setup: "compose" | "readme") {
  if (setup === "compose")
    await admin.query(`REVOKE CREATE ON SCHEMA public FROM PUBLIC;
    GRANT USAGE, CREATE ON SCHEMA public TO hum_owner`);
  await admin.query(`
    GRANT USAGE ON SCHEMA public TO hum_app;
    ALTER DEFAULT PRIVILEGES FOR ROLE hum_owner IN SCHEMA public GRANT SELECT, INSERT, UPDATE ON TABLES TO hum_app;
    ALTER DEFAULT PRIVILEGES FOR ROLE hum_owner IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO hum_app`);
}
