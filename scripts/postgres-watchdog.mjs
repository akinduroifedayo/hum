import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

/**
 * Stops a throwaway cluster once the process that started it is gone,
 * however it died. Postgres daemonizes, so without this a test process
 * that is signalled or killed leaves its cluster running and holding
 * shared memory. Exits as soon as the cluster's directory is removed.
 *
 * Usage: node postgres-watchdog.mjs <owner pid> <bin dir> <root dir>
 */
const [ownerPid, binDir, rootDir] = process.argv.slice(2);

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
  try {
    execFileSync(
      path.join(binDir, "pg_ctl"),
      ["-D", path.join(rootDir, "data"), "-m", "immediate", "-w", "stop"],
      { stdio: "ignore", env: { ...process.env, LC_ALL: "C", LANG: "C" } },
    );
  } catch {
    // Not running.
  }
  fs.rmSync(rootDir, { recursive: true, force: true });
}, 500);
