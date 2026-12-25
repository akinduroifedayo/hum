import { spawn } from "node:child_process";
import { Socket } from "node:net";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { stopCluster } from "./postgres.mjs";

/**
 * Stops what `pnpm dev` started when dev.mjs dies without its own shutdown
 * (SIGKILL, a crash, an agent's session ending). Otherwise the server, Vite
 * and the repo-local PostgreSQL keep running and holding memory. A Docker
 * PostgreSQL is left running.
 *
 * dev.mjs holds a pipe to this process open and writes one JSON line for each
 * thing to stop. The pipe closes when dev.mjs dies, however it dies.
 * `--detach` hands the pipe to a second copy that is no child of dev.mjs, so
 * killing dev.mjs's whole process tree can't take the watchdog down with it.
 * The pipe isn't stdin, because Node closes a child's stdin when it exits.
 *
 * @typedef {{ group: number } | import("./postgres.mjs").Cluster | { done: true }} Entry
 */

const script = fileURLToPath(import.meta.url);
const PIPE = 3;

/** @returns {(entry: Entry) => void} */
export function startDevWatchdog() {
  const child = spawn(process.execPath, [script, "--detach"], {
    detached: true,
    stdio: ["ignore", "ignore", "ignore", "pipe"],
  });
  child.unref();
  const pipe = /** @type {Socket} */ (child.stdio[PIPE]);
  pipe.on("error", () => {});
  pipe.unref();
  return (entry) => {
    pipe.write(`${JSON.stringify(entry)}\n`);
  };
}

async function watch() {
  /** @type {number[]} */
  const groups = [];
  /** @type {import("./postgres.mjs").Cluster | null} */
  let cluster = null;
  for await (const line of createInterface({
    input: new Socket({ fd: PIPE }),
  })) {
    const entry = JSON.parse(line);
    if (entry.done) return;
    if (entry.group) groups.push(entry.group);
    else cluster = entry;
  }
  for (const signal of /** @type {const} */ (["SIGTERM", "SIGKILL"])) {
    for (const group of groups) signalGroup(group, signal);
    for (let i = 0; i < 50 && groups.some((g) => signalGroup(g, 0)); i++)
      await new Promise((resolve) => setTimeout(resolve, 100));
  }
  if (!cluster) return;
  // dev.mjs can die while pg_ctl is still starting the cluster, so a stop that
  // finds nothing is tried again. Kept short, so it is unlikely to meet the
  // cluster of a new dev run.
  for (let i = 0; i < 6; i++) {
    if (stopCluster(cluster.binDir, cluster.dataDir, "fast")) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

/**
 * @param {number} group
 * @param {NodeJS.Signals | 0} signal
 * @returns {boolean} False once the group is gone.
 */
function signalGroup(group, signal) {
  try {
    process.kill(-group, signal);
    return true;
  } catch {
    return false;
  }
}

if (process.argv[1] === script) {
  if (process.argv[2] === "--detach")
    spawn(process.execPath, [script], {
      detached: true,
      stdio: ["ignore", "ignore", "ignore", PIPE],
    }).unref();
  else await watch();
}
