import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const pgEnv = { ...process.env, LC_ALL: "C", LANG: "C" };

/**
 * Stops the throwaway cluster in `rootDir/data`, frees its SysV shared
 * memory segment if the postmaster died without freeing it, and removes
 * `rootDir`. Safe to call more than once and on a cluster that never
 * started.
 *
 * A postmaster that is SIGKILLed leaves its segment behind with nothing
 * attached, and macOS allows only 32 segments (kern.sysv.shmmni), so a
 * few leaked clusters make every later initdb fail with "could not create
 * shared memory segment: No space left on device".
 * @param {string} binDir
 * @param {string} rootDir
 */
export function teardownCluster(binDir, rootDir) {
  const dataDir = path.join(rootDir, "data");
  const postmaster = readPostmaster(dataDir);
  try {
    execFileSync(
      path.join(binDir, "pg_ctl"),
      ["-D", dataDir, "-m", "immediate", "-w", "stop"],
      { stdio: "ignore", env: pgEnv },
    );
  } catch {
    // Not running, or the postmaster is already gone.
  }
  if (postmaster) freeSegment(postmaster);
  fs.rmSync(rootDir, { recursive: true, force: true });
}

/**
 * Line 1 of postmaster.pid is the postmaster's pid; line 7 is the shared
 * memory key and id.
 * @param {string} dataDir
 * @returns {{ pid: number, shmId: number } | null}
 */
function readPostmaster(dataDir) {
  let lines;
  try {
    lines = fs.readFileSync(path.join(dataDir, "postmaster.pid"), "utf8");
  } catch {
    return null;
  }
  const [pidLine, , , , , , shmLine] = lines.split("\n");
  const pid = Number(pidLine);
  const shmId = Number(shmLine?.trim().split(/\s+/)[1]);
  return Number.isInteger(pid) && Number.isInteger(shmId)
    ? { pid, shmId }
    : null;
}

/**
 * Removes the segment only while it is still the one this postmaster made
 * (same id and creator pid), the postmaster is gone and nothing is
 * attached, so a segment id reused by another cluster is never touched.
 * @param {{ pid: number, shmId: number }} postmaster
 */
function freeSegment({ pid, shmId }) {
  if (alive(pid)) return;
  const segment = listSegments().find((s) => s.id === shmId);
  if (!segment || segment.cpid !== pid || segment.nattch !== 0) return;
  spawnSync("ipcrm", ["-m", String(shmId)], { stdio: "ignore" });
}

/** @param {number} pid */
function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return /** @type {NodeJS.ErrnoException} */ (err).code === "EPERM";
  }
}

/**
 * Shared memory segments with their creator pid and attach count. BSD and
 * macOS `ipcs -mop` print all three; util-linux splits them across
 * `ipcs -m` (nattch) and `ipcs -mp` (cpid). Columns are found by header.
 * @returns {{ id: number, cpid: number, nattch: number }[]}
 */
export function listSegments() {
  /** @type {Map<number, { id: number, cpid: number, nattch: number }>} */
  const byId = new Map();
  const runs = process.platform === "linux" ? [["-m"], ["-mp"]] : [["-mop"]];
  for (const args of runs) {
    const out = spawnSync("ipcs", args, { encoding: "utf8", env: pgEnv });
    if (out.status !== 0) return [];
    /** @type {string[] | null} */
    let header = null;
    for (const line of out.stdout.split("\n")) {
      const cols = line.trim().split(/\s+/);
      const lower = cols.map((c) => c.toLowerCase());
      if (lower.includes("cpid") || lower.includes("nattch")) {
        header = lower;
        continue;
      }
      if (!header) continue;
      const at = (/** @type {string} */ name) => {
        const i = header?.indexOf(name) ?? -1;
        return i < 0 ? Number.NaN : Number(cols[i]);
      };
      const id = at(header.includes("id") ? "id" : "shmid");
      if (!Number.isInteger(id)) continue;
      const seg = byId.get(id) ?? { id, cpid: Number.NaN, nattch: Number.NaN };
      const cpid = at("cpid");
      const nattch = at("nattch");
      if (Number.isInteger(cpid)) seg.cpid = cpid;
      if (Number.isInteger(nattch)) seg.nattch = nattch;
      byId.set(id, seg);
    }
  }
  return [...byId.values()];
}
