/**
 * The process that restores an export at first run (#1487). It alone holds the
 * database owner's login and it listens on no port: the server only leaves it
 * orders (`restore-orders.ts`). Once Hum is set up it stays and does nothing,
 * since Compose and `pnpm dev` take a process that ends for one that failed.
 */
import { setTimeout as sleep } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import pg from "pg";
import {
  databaseDisk,
  NO_DISK,
  RESTORE_LIMITS,
  RestoreConfigError,
  restoreBuild,
  restoreDiskSettings,
} from "./restore-config.ts";
import { restoreRoom } from "./restore-room.ts";
import { createRestoreRunner, RUNNER_CONNECTIONS } from "./restore-runner.ts";

const RETRY_MS = 2000;
const stopping = new AbortController();
const { signal } = stopping;
for (const name of ["SIGINT", "SIGTERM"] as const)
  process.on(name, () => stopping.abort());
const pause = (ms: number) =>
  sleep(ms, undefined, { signal }).catch(() => undefined);

/** A message can hold the login, so only its kind and code are logged. */
function kindOf(err: unknown) {
  const { name, code } = err as { name?: string; code?: string };
  return [name, code].filter(Boolean).join(" ");
}

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error("DATABASE_URL must be the database owner's login.");
  process.exit(1);
}
const settings = await restoreDiskSettings(process.env).catch((err) => {
  if (!(err instanceof RestoreConfigError)) throw err;
  console.error(err.message);
  process.exit(1);
});
const build = restoreBuild();
const owner = new pg.Pool({
  connectionString,
  connectionTimeoutMillis: 5000,
  max: RUNNER_CONNECTIONS,
});
owner.on("error", (err) => console.error("postgres pool error:", kindOf(err)));

/** Why the restore can't start yet, or whether first run is over. */
async function firstRun(): Promise<
  { over: boolean } | { wait: string } | { off: string }
> {
  const { rows } = await owner.query<{ owns: boolean; made: boolean }>(
    `SELECT d.datdba = r.oid AND NOT (r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolbypassrls) AS owns,
       to_regclass('public.organisation') IS NOT NULL
         AND to_regclass('public.schema_migration') IS NOT NULL AS made
     FROM pg_database d, pg_roles r
     WHERE d.datname = current_database() AND r.rolname = current_user`,
  );
  // The loader refuses any other login (restore-stage.ts), after the upload.
  if (!rows[0]?.owns)
    return {
      // i18n-ignore: a log line for whoever runs the server
      off: "Restore from an export is off: DATABASE_URL must be the login that owns the database, and not a superuser or one that can make databases or roles.",
    };
  // i18n-ignore: a log line
  const wait = "waiting for the migrations";
  if (!rows[0].made) return { wait };
  if ((await owner.query("SELECT FROM organisation LIMIT 1")).rowCount)
    return { over: true };
  const applied = await owner.query<{ name: string }>(
    'SELECT name FROM schema_migration ORDER BY name COLLATE "C"',
  );
  return isDeepStrictEqual(
    applied.rows.map((r) => r.name),
    build.migrations,
  )
    ? { over: false }
    : { wait };
}

async function restores() {
  let said = "";
  while (!signal.aborted) {
    const found = await firstRun().catch((err) => ({
      wait: `waiting for the database: ${kindOf(err)}`,
    }));
    if ("off" in found) return console.log(found.off);
    if ("over" in found) {
      if (found.over) return;
      const disk = await databaseDisk(owner, settings);
      if (!disk) return console.log(NO_DISK);
      console.log("ready to restore an export at first run");
      return createRestoreRunner({
        owner,
        build,
        limits: RESTORE_LIMITS,
        async room(manifest) {
          const { free, log } = await disk.look();
          return { needed: restoreRoom(manifest, log), free };
        },
      }).run(signal);
    }
    // Once for each reason, however long it takes.
    if (found.wait !== said) console.log(found.wait);
    said = found.wait;
    await pause(RETRY_MS);
  }
}

await restores();
await owner.end();
if (!signal.aborted) console.log("nothing left to restore here; idle");
while (!signal.aborted) await pause(2 ** 31 - 1);
