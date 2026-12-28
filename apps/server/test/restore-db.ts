import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { migrate } from "@hum/db";
import pg from "pg";
import {
  findPostgresBin,
  startEphemeralPostgres,
} from "../../../scripts/postgres.mjs";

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

/** Use the cluster's own tools so a newer client cannot write SQL it rejects. */
export function restoreUtility(
  name: "pg_dump" | "pg_restore",
  ...args: string[]
) {
  const path = join(findPostgresBin(true) ?? "", name);
  execFileSync(existsSync(path) ? path : name, args);
}

export async function copyDatabase(
  t: TestContext,
  h: Awaited<ReturnType<typeof restoreDatabase>>,
  path: string,
) {
  const url = new URL(h.url);
  url.username = "postgres";
  restoreUtility("pg_dump", "-Fc", "-f", path, "-d", url.href);
  await h.admin.query("CREATE DATABASE duplicate OWNER hum_owner");
  url.pathname = "/duplicate";
  const pool = (username: string) => {
    url.username = username;
    const p = new pg.Pool({ connectionString: url.href });
    t.after(() => p.end());
    return p;
  };
  await grantAccess(pool("postgres"), "compose");
  restoreUtility("pg_restore", "--exit-on-error", "-d", url.href, path);
  const owner = pool("hum_owner");
  assert.deepEqual(await migrate(owner), []);
  await owner.query("UPDATE sync_epoch SET id=gen_random_uuid()");
  const app = pool("hum_app");
  return app;
}
