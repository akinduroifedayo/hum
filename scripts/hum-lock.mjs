// Shared locks that keep phone-device runs, and post-merge main gates, one at
// a time across tasks. Merges take no lock: scripts/merge.mjs merges and
// scripts/main-gate.mjs gates main in batches (AGENTS.md › Every PR › 6).
//
//   node scripts/hum-lock.mjs acquire <device|main-gate> <holder> [--pid N]
//   node scripts/hum-lock.mjs wait    <device|main-gate> <holder> [--pid N] [--timeout-min M]
//   node scripts/hum-lock.mjs release <device|main-gate> <holder>
//   node scripts/hum-lock.mjs status  [--json]
//
// Exit codes: 0 ok, 1 busy, 2 usage error or refused release, 3 wait timed out.
//
// Data shape:
// - Lock names are the closed table LOCKS below, each with staleMin.
// - Root is HUM_LOCK_DIR, else /Volumes/Expansion/Development/Build/.hum-locks.
// - Holding a lock is owning the directory <root>/<name>, taken with a
//   non-recursive mkdir. A directory with no holder file is held by an unknown
//   holder (a bare `mkdir <root>/device`); its age is the directory's mtime.
// - <root>/<name>/holder.json is { holder, pid, host, acquiredAt (ISO 8601) }.
// - A lock is stale as soon as its holder pid is gone (checked only on this
//   host), at any age, or when it has no holder file and is older than staleMin.
//   A live pid, or a holder on another host, keeps the lock at any age.
//   Breaking one holds the guard directory <root>/<name>.breaking.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const LOCKS = {
  device: { staleMin: Number(process.env.HUM_LOCK_STALE_DEVICE_MIN ?? 60) },
  "main-gate": {
    staleMin: Number(process.env.HUM_LOCK_STALE_MAIN_GATE_MIN ?? 180),
  },
};
const root =
  process.env.HUM_LOCK_DIR ?? "/Volumes/Expansion/Development/Build/.hum-locks";
const pollMs = Number(process.env.HUM_LOCK_POLL_MS ?? 2000);
const pollMaxMs = Number(process.env.HUM_LOCK_POLL_MAX_MS ?? 60000);
const guardStaleMs = 60_000;
const host = os.hostname();

const USAGE = `usage:
  node scripts/hum-lock.mjs acquire <device|main-gate> <holder> [--pid N]
  node scripts/hum-lock.mjs wait    <device|main-gate> <holder> [--pid N] [--timeout-min M]
  node scripts/hum-lock.mjs release <device|main-gate> <holder>
  node scripts/hum-lock.mjs status  [--json]`;

function usage(message) {
  if (message) console.error(`hum-lock: ${message}`);
  console.error(USAGE);
  process.exit(2);
}

const lockDir = (name) => path.join(root, name);

// The lock as it is now: free, or held with whatever the holder file says.
function inspect(name) {
  const dir = lockDir(name);
  const { staleMin } = LOCKS[name];
  let stat;
  try {
    stat = fs.statSync(dir);
  } catch (error) {
    if (error.code === "ENOENT") return { name, state: "free", staleMin };
    throw error;
  }
  let file = null;
  try {
    file = JSON.parse(fs.readFileSync(path.join(dir, "holder.json"), "utf8"));
  } catch {
    // Missing or unreadable: an unknown holder, aged by the directory.
  }
  const acquiredAt = file?.acquiredAt ?? stat.mtime.toISOString();
  const ageMin = (Date.now() - Date.parse(acquiredAt)) / 60_000;
  const info = {
    name,
    state: "held",
    holder: file?.holder ?? null,
    pid: file?.pid ?? null,
    host: file?.host ?? null,
    acquiredAt,
    ageMin: Math.round(ageMin * 10) / 10,
    staleMin,
  };
  info.stale = holderGone(info) || (file === null && ageMin > staleMin);
  return info;
}

function holderGone({ pid, host: lockHost }) {
  if (lockHost !== host || !Number.isInteger(pid)) return false;
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return error.code === "ESRCH";
  }
}

function heldBy(info) {
  const who = info.holder ?? "unknown holder";
  const where = info.pid ? ` (pid ${info.pid} on ${info.host})` : "";
  const stale = info.stale ? ", stale: breakable" : "";
  return `held by ${who}${where} since ${info.acquiredAt}, ${Math.floor(info.ageMin)}m, stale after ${info.staleMin}m${stale}`;
}

const describe = (info) =>
  `${info.name}: ${info.state === "free" ? "free" : heldBy(info)}`;

function writeHolder(name, holder, pid) {
  const dir = lockDir(name);
  const temp = path.join(dir, `.holder-${process.pid}-${Date.now()}.tmp`);
  const record = { holder, pid, host, acquiredAt: new Date().toISOString() };
  fs.writeFileSync(temp, `${JSON.stringify(record, null, 2)}\n`);
  fs.renameSync(temp, path.join(dir, "holder.json"));
}

function tryMkdir(dir) {
  try {
    fs.mkdirSync(dir);
    return true;
  } catch (error) {
    if (error.code === "EEXIST") return false;
    throw error;
  }
}

// Takes the breaking guard, judges the lock again under it, and moves a stale
// lock aside. Returns the broken lock's info, or null when it left it alone.
function breakStale(name) {
  const guard = `${lockDir(name)}.breaking`;
  if (!tryMkdir(guard)) {
    let guardAge = 0;
    try {
      guardAge = Date.now() - fs.statSync(guard).mtimeMs;
    } catch {}
    if (guardAge <= guardStaleMs) return null;
    fs.rmSync(guard, { recursive: true, force: true });
    if (!tryMkdir(guard)) return null;
  }
  try {
    const info = inspect(name);
    if (info.state !== "held" || !info.stale) return null;
    const aside = `${lockDir(name)}.stale-${Date.now()}-${process.pid}`;
    fs.renameSync(lockDir(name), aside);
    fs.rmSync(aside, { recursive: true, force: true });
    return info;
  } finally {
    fs.rmSync(guard, { recursive: true, force: true });
  }
}

// One attempt. Returns true when this holder now holds the lock.
function acquire(name, holder, pid, quiet = false) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const reserved = tryMkdir(lockDir(name));
    const info = reserved ? null : inspect(name);
    if (reserved || info.holder === holder) {
      try {
        writeHolder(name, holder, pid);
      } catch (error) {
        if (reserved)
          fs.rmSync(lockDir(name), { recursive: true, force: true });
        throw error;
      }
      console.log(
        reserved
          ? `${name}: acquired by ${holder}`
          : `${name}: already held by ${holder}, refreshed`,
      );
      return true;
    }
    if (info.state === "free") continue;
    if (attempt === 0 && info.stale) {
      const broken = breakStale(name);
      if (broken)
        console.log(`${name}: broke stale lock (${describe(broken)})`);
      continue;
    }
    if (!quiet) console.log(describe(info));
    return false;
  }
  if (!quiet) console.log(describe(inspect(name)));
  return false;
}

async function wait(name, holder, pid, timeoutMin) {
  const deadline =
    timeoutMin === undefined ? Infinity : Date.now() + timeoutMin * 60_000;
  let delay = pollMs;
  let announced = false;
  while (!acquire(name, holder, pid, announced)) {
    if (!announced) {
      console.log(`${name}: waiting for the lock as ${holder}`);
      announced = true;
    }
    const left = deadline - Date.now();
    if (left <= 0) {
      console.log(`${name}: timed out waiting (${describe(inspect(name))})`);
      process.exit(3);
    }
    await new Promise((resolve) => setTimeout(resolve, Math.min(delay, left)));
    delay = Math.min(delay * 2, pollMaxMs);
  }
}

function release(name, holder) {
  const info = inspect(name);
  if (info.state === "free") {
    console.log(`${name}: not held`);
    return 0;
  }
  if (info.holder !== holder) {
    console.log(`${name}: not released, ${heldBy(info)}`);
    return 2;
  }
  fs.rmSync(path.join(lockDir(name), "holder.json"), { force: true });
  fs.rmdirSync(lockDir(name));
  console.log(`${name}: released by ${holder}`);
  return 0;
}

// Splits argv into positionals and --flag values.
function parse(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--json") flags.json = true;
    else if (arg === "--pid" || arg === "--timeout-min") {
      if (i + 1 >= argv.length) usage(`${arg} needs a value`);
      flags[arg.slice(2)] = argv[++i];
    } else if (arg.startsWith("--")) usage(`unknown flag ${arg}`);
    else positional.push(arg);
  }
  return { positional, flags };
}

const [command, ...rest] = process.argv.slice(2);
const { positional, flags } = parse(rest);
fs.mkdirSync(root, { recursive: true });

if (command === "status") {
  if (positional.length || flags.pid || flags["timeout-min"]) usage();
  const infos = Object.keys(LOCKS).map(inspect);
  if (flags.json) console.log(JSON.stringify(infos, null, 2));
  else for (const info of infos) console.log(describe(info));
  process.exit(0);
}

if (!["acquire", "wait", "release"].includes(command)) usage();
const [name, holder] = positional;
if (positional.length !== 2) usage();
if (!Object.hasOwn(LOCKS, name)) usage(`unknown lock ${name}`);
if (!holder.trim() || /[\r\n]/.test(holder))
  usage("holder must be a non-empty single line");
if (flags.json || (command === "release" && flags.pid)) usage();
if (command !== "wait" && flags["timeout-min"]) usage();
const pid = flags.pid === undefined ? process.ppid : Number(flags.pid);
if (!Number.isInteger(pid) || pid <= 0) usage("--pid must be a process id");
const timeoutMin =
  flags["timeout-min"] === undefined ? undefined : Number(flags["timeout-min"]);
if (timeoutMin !== undefined && !(timeoutMin >= 0))
  usage("--timeout-min must be a number of minutes");

try {
  if (command === "acquire") process.exit(acquire(name, holder, pid) ? 0 : 1);
  if (command === "wait") await wait(name, holder, pid, timeoutMin);
  else process.exit(release(name, holder));
} catch (error) {
  console.error(`${name}: lock failed: ${error.message}`);
  process.exit(1);
}
