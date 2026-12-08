import { spawn } from "node:child_process";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { teardownCluster } from "./postgres-teardown.mjs";

/**
 * Stops a throwaway cluster once the process that started it is gone,
 * however it died. Postgres daemonizes, so without this a test process
 * that is signalled or killed leaves its cluster running and holding
 * shared memory. Exits as soon as the cluster's directory is removed.
 *
 * Usage: node postgres-watchdog.mjs [--detach] <owner pid> <bin dir> <root dir>
 *
 * `--detach` starts a second copy and exits, so the copy that watches is
 * no child of the owner: killing the owner's whole process tree (a task
 * runner stopping a job) cannot take the watchdog down with it.
 */
const args = process.argv.slice(2);
if (args[0] === "--detach") {
  spawn(process.execPath, [fileURLToPath(import.meta.url), ...args.slice(1)], {
    detached: true,
    stdio: "ignore",
  }).unref();
  process.exit(0);
}

const [ownerPid, binDir, rootDir] = args;

function ownerAlive() {
  try {
    process.kill(Number(ownerPid), 0);
    return true;
  } catch (err) {
    return /** @type {NodeJS.ErrnoException} */ (err).code === "EPERM";
  }
}

const timer = setInterval(() => {
  if (!fs.existsSync(rootDir)) process.exit(0);
  if (ownerAlive()) return;
  clearInterval(timer);
  teardownCluster(binDir, rootDir);
}, 500);
