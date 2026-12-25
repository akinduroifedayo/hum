/**
 * Runs a test command against one throwaway PostgreSQL, so its test files
 * share a cluster instead of starting one each.
 *
 *   node scripts/with-test-postgres.mjs <command> [args...]
 *
 * With DATABASE_URL set, or without PostgreSQL's binaries, it only runs the
 * command. It leaves DATABASE_URL unset, because tests that check throwaway
 * clusters skip when it is there.
 */
import { spawnSync } from "node:child_process";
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
const { status, error } = spawnSync(command, args, {
  stdio: "inherit",
  env: {
    ...process.env,
    ...(postgres && { HUM_TEST_POSTGRES_URL: postgres.databaseUrl }),
  },
});
postgres?.stop();
if (error) throw error;
process.exit(status ?? 1);
