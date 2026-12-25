/**
 * Runs a test command against one throwaway PostgreSQL, so its test files
 * share a cluster instead of starting one each.
 *
 *   node scripts/with-test-postgres.mjs <command> [args...]
 *
 * It passes the cluster on as DATABASE_URL. With DATABASE_URL already set, or
 * without PostgreSQL's binaries, it only runs the command.
 */
import { spawn } from "node:child_process";
import { findPostgresBin, startEphemeralPostgres } from "./postgres.mjs";

const [command, ...args] = process.argv.slice(2);
if (!command) {
  console.error(
    "Usage: node scripts/with-test-postgres.mjs <command> [args...]",
  );
  process.exit(2);
}

const postgres =
  process.env.DATABASE_URL || !findPostgresBin()
    ? null
    : await startEphemeralPostgres();
const child = spawn(command, args, {
  stdio: "inherit",
  env: {
    ...process.env,
    ...(postgres && { DATABASE_URL: postgres.databaseUrl }),
  },
});
for (const signal of /** @type {const} */ (["SIGTERM", "SIGINT"]))
  process.on(signal, () => child.kill(signal));
child.on("error", (err) => {
  console.error(err.message);
  process.exit(1);
});
child.on("exit", (status) => process.exit(status ?? 1));
