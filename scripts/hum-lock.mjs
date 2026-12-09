// Shared locks that keep merges and phone-device runs one at a time across tasks.
//
//   node scripts/hum-lock.mjs acquire <merge|device> <holder> [--pid N] [--main-gated SHA | --fix-red SHA --pr N]
//   node scripts/hum-lock.mjs wait    <merge|device> <holder> [--pid N] [--timeout-min M] [--main-gated SHA | --fix-red SHA --pr N]
//   node scripts/hum-lock.mjs release <merge|device> <holder>
//   node scripts/hum-lock.mjs status  [--json]
//
// Exit codes: 0 ok, 1 busy or gate refused, 2 usage error or refused release,
// 3 wait timed out.
//
// Data shape:
// - Lock names are the closed table LOCKS below, each with staleMin.
// - Root is HUM_LOCK_DIR, else /Volumes/Expansion/Development/Build/.hum-locks.
// - Holding a lock is owning the directory <root>/<name>, taken with a
//   non-recursive mkdir. A directory with no holder file is held by an unknown
//   holder (a bare `mkdir <root>/merge`); its age is the directory's mtime.
// - <root>/<name>/holder.json is { holder, pid, host, acquiredAt (ISO 8601) },
//   plus fixRed: { failedSha, pr, head } for a fix-for-red merge, head being
//   the PR head that holds the PASSes (merge with --match-head-commit it).
// - The merge lock is granted on a gated main: origin/main has a Post-merge
//   main gate PASS receipt (or --main-gated names it). With --fix-red <sha>
//   --pr <N> it is granted on a red main instead: <sha> is origin/main with a
//   FAIL receipt, PR <N> has a Gate PASS and an independent PASS on its head,
//   and <root>/fix-red-<sha>.json ({ pr, holder, claimedAt }) names no other
//   PR. Either way this script's own checkout must be origin/main.
// - The claim is written last, after every check and re-check passed, and
//   stands for a merge: releasing while origin/main is still <sha> removes it.
// - A lock is stale as soon as its holder pid is gone (checked only on this
//   host), at any age, or when it has no holder file and is older than staleMin.
//   A live pid, or a holder on another host, keeps the lock at any age.
//   Breaking one holds the guard directory <root>/<name>.breaking.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseVerdict } from "./gate-rules.mjs";

const LOCKS = {
  merge: { staleMin: Number(process.env.HUM_LOCK_STALE_MERGE_MIN ?? 90) },
  device: { staleMin: Number(process.env.HUM_LOCK_STALE_DEVICE_MIN ?? 60) },
};
const root =
  process.env.HUM_LOCK_DIR ?? "/Volumes/Expansion/Development/Build/.hum-locks";
const pollMs = Number(process.env.HUM_LOCK_POLL_MS ?? 2000);
const pollMaxMs = Number(process.env.HUM_LOCK_POLL_MAX_MS ?? 60000);
const guardStaleMs = 60_000;
const host = os.hostname();
const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const slotCommand =
  process.env.HUM_SLOT_COMMAND ??
  path.join(os.homedir(), "OpenBot", "Shared", "tools", "slot");

const USAGE = `usage:
  node scripts/hum-lock.mjs acquire <merge|device> <holder> [--pid N] [--main-gated SHA | --fix-red SHA --pr N]
  node scripts/hum-lock.mjs wait    <merge|device> <holder> [--pid N] [--timeout-min M] [--main-gated SHA | --fix-red SHA --pr N]
  node scripts/hum-lock.mjs release <merge|device> <holder>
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
  if (file?.fixRed) info.fixRed = file.fixRed;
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
  return `held by ${who}${where}${fixRedNote(info.fixRed)} since ${info.acquiredAt}, ${Math.floor(info.ageMin)}m, stale after ${info.staleMin}m${stale}`;
}

const fixRedNote = (fixRed) =>
  fixRed
    ? ` (fix-for-red of ${fixRed.failedSha.slice(0, 7)}, PR #${fixRed.pr} at ${fixRed.head.slice(0, 7)})`
    : "";

const describe = (info) =>
  `${info.name}: ${info.state === "free" ? "free" : heldBy(info)}`;

function writeHolder(name, holder, pid, fixRed) {
  const dir = lockDir(name);
  const temp = path.join(dir, `.holder-${process.pid}-${Date.now()}.tmp`);
  const record = { holder, pid, host, acquiredAt: new Date().toISOString() };
  if (fixRed) record.fixRed = fixRed;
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

function lookup(command, args) {
  return spawnSync(command, args, { encoding: "utf8", timeout: 30_000 });
}

function checkGateSlots() {
  const { stdout, stderr, status, error } = lookup(slotCommand, ["status"]);
  const lines = (stdout ?? "").split(/\r?\n/);
  const holders = lines
    .map((line) => line.match(/^\S+ {2,}pid \d+ {2,}since .+? {2,}(.+)$/)?.[1])
    .filter(Boolean);
  // slot status ends with a shell test that returns 1 when slots are held.
  const listed = holders.length > 0;
  const normalExit =
    status === 0 || (status === 1 && listed && lines[0].startsWith("load "));
  if (
    error ||
    stderr ||
    !normalExit ||
    (!listed && !lines.includes("no slots held"))
  ) {
    throw new Error("could not read slot status");
  }
  const active = holders.find((label) =>
    /\b(?:main|post[\s-]+merge)[\s-]+gate\b/i.test(label),
  );
  if (active) throw new Error(`active main gate in slot: ${active}`);
}

function remoteMain() {
  const { stdout, status, error } = lookup("git", [
    "ls-remote",
    "--exit-code",
    "origin",
    "refs/heads/main",
  ]);
  const sha = stdout
    ?.trim()
    .match(/^([a-f0-9]{40})[ \t]+refs\/heads\/main$/)?.[1];
  if (error || status !== 0 || !sha)
    throw new Error("could not read current origin/main");
  return sha;
}

function github(endpoint, pages = true) {
  const { stdout, status, error } = lookup("gh", [
    "api",
    `repos/{owner}/{repo}/${endpoint}`,
    ...(pages ? ["--paginate", "--slurp"] : []),
  ]);
  if (error || status !== 0)
    throw new Error(`could not read main gate evidence from ${endpoint}`);
  return JSON.parse(stdout);
}

function githubPages(endpoint) {
  const pages = github(endpoint);
  if (!Array.isArray(pages))
    throw new Error(`invalid response for ${endpoint}`);
  return pages.flat();
}

// A first line `**<title>** · `<sha>``, bold and backticks optional, naming sha.
function namesSha(body, title, sha) {
  const receipt = body?.match(
    new RegExp(
      `^(?:\\*\\*${title}\\*\\*|${title})[ \\t]+(?:·[ \\t]+)?(\`?)([a-f0-9]{40})\\1(?=\\s|$)`,
    ),
  );
  return receipt?.[2] === sha;
}

// verdict is PASS or FAIL: the post-merge main gate's receipt for sha, posted
// on the PR that merged as sha.
function hasMainGateReceipt(sha, verdict = "PASS") {
  const title =
    verdict === "PASS"
      ? "Post-merge main gate PASS"
      : "Post-merge main gate FAIL(?:ED)?";
  return githubPages(`commits/${sha}/pulls`).some((pr) => {
    if (
      !pr?.merged_at ||
      pr.base?.ref !== "main" ||
      pr.merge_commit_sha !== sha ||
      !Number.isInteger(pr.number)
    )
      return false;
    return githubPages(`issues/${pr.number}/comments`).some(({ body }) =>
      namesSha(body, title, sha),
    );
  });
}

// The PR that fixes a red main: open against main, with a Gate PASS and an
// independent PASS (its latest verdict) on its head. Returns that head.
function checkFixReady(pr) {
  const { state, base, head } = github(`pulls/${pr}`, false);
  if (state !== "open" || base?.ref !== "main")
    throw new Error(`PR #${pr} is not open against main`);
  const sha = head?.sha;
  if (!/^[a-f0-9]{40}$/.test(sha ?? ""))
    throw new Error(`could not read PR #${pr}'s head`);
  const comments = githubPages(`issues/${pr}/comments`);
  if (!comments.some(({ body }) => namesSha(body, "Gate PASS", sha)))
    throw new Error(`no Gate PASS for PR #${pr}'s head ${sha}`);
  const latest = comments
    .map(({ body }) => parseVerdict(body ?? ""))
    .filter((parsed) => parsed && sha.startsWith(parsed.sha))
    .at(-1);
  if (latest?.verdict !== "PASS")
    throw new Error(
      `no independent PASS for PR #${pr}'s head ${sha}${latest ? " (its latest verdict is FAIL)" : ""}`,
    );
  return sha;
}

const claimPath = (failedSha) => path.join(root, `fix-red-${failedSha}.json`);

// Takes the one fix-for-red merge of failedSha for pr. True when this call
// made the claim; a claim by the same PR is a retry. Only the merge lock's
// holder calls it, so claims never race each other.
function claimFixRed({ failedSha, pr }, holder) {
  const file = claimPath(failedSha);
  const claim = { pr, holder, claimedAt: new Date().toISOString() };
  try {
    fs.writeFileSync(file, `${JSON.stringify(claim, null, 2)}\n`, {
      flag: "wx",
    });
    return true;
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
  let used;
  try {
    used = JSON.parse(fs.readFileSync(file, "utf8")).pr;
  } catch {}
  if (used === pr) return false;
  throw new Error(
    `PR #${used ?? "?"} already used the fix-for-red merge of ${failedSha}`,
  );
}

function checkCheckout(main) {
  const { stdout, status, error } = lookup("git", [
    "-C",
    scriptDir,
    "rev-parse",
    "HEAD",
  ]);
  const head = stdout?.trim();
  if (error || status !== 0 || !head)
    throw new Error("could not read this checkout's HEAD");
  if (head !== main)
    throw new Error(
      `this checkout is ${head.slice(0, 12)}, not origin/main ${main.slice(0, 12)}: run hum-lock from a dedicated checkout of current main (git fetch -q origin && git checkout -q --detach origin/main)`,
    );
}

// permit is { mainGated } (a gated main) or { fixRed: { failedSha, pr } }.
// Only verifies; for fix-red returns the PR head that holds the PASSes.
function verifyMainGate({ mainGated, fixRed }) {
  checkGateSlots();
  const sha = remoteMain();
  checkCheckout(sha);
  let head;
  if (fixRed) {
    if (fixRed.failedSha !== sha)
      throw new Error(
        `--fix-red ${fixRed.failedSha} is not origin/main ${sha}`,
      );
    if (!hasMainGateReceipt(sha, "FAIL"))
      throw new Error(
        `no Post-merge main gate FAIL receipt for origin/main ${sha}`,
      );
    head = checkFixReady(fixRed.pr);
  } else if (mainGated !== sha && !hasMainGateReceipt(sha)) {
    throw new Error(
      `no Post-merge main gate PASS receipt for origin/main ${sha}`,
    );
  }
  checkGateSlots();
  // Re-read everything checked after the slot lookup, which can race an
  // outside merge, a checkout switch or a push to the PR.
  if (remoteMain() !== sha)
    throw new Error("origin/main changed during verification");
  checkCheckout(sha);
  if (fixRed && github(`pulls/${fixRed.pr}`, false).head?.sha !== head)
    throw new Error(`PR #${fixRed.pr}'s head changed during verification`);
  return head;
}

// One attempt. Returns true when this holder now holds the lock.
function acquire(name, holder, pid, permit, quiet = false) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const reserved = tryMkdir(lockDir(name));
    const info = reserved ? null : inspect(name);
    if (reserved || info.holder === holder) {
      let fixRed;
      let claimed = false;
      try {
        if (name === "merge") {
          // Protect the reservation from stale cleanup while verifying.
          if (reserved) writeHolder(name, null, process.pid);
          const head = verifyMainGate(permit);
          if (!reserved) {
            const current = inspect(name);
            if (
              current.holder !== holder ||
              current.acquiredAt !== info.acquiredAt
            )
              throw new Error("lock changed during verification");
          }
          // Claim last: no refusal path ever leaves a claim behind.
          if (permit.fixRed) {
            fixRed = { ...permit.fixRed, head };
            claimed = claimFixRed(fixRed, holder);
          }
        }
        writeHolder(name, holder, pid, fixRed);
      } catch (error) {
        if (claimed) fs.rmSync(claimPath(fixRed.failedSha), { force: true });
        if (reserved)
          fs.rmSync(lockDir(name), { recursive: true, force: true });
        throw error;
      }
      const note = fixRedNote(fixRed);
      console.log(
        reserved
          ? `${name}: acquired by ${holder}${note}`
          : `${name}: already held by ${holder}${note}, refreshed`,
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

async function wait(name, holder, pid, timeoutMin, permit) {
  const deadline =
    timeoutMin === undefined ? Infinity : Date.now() + timeoutMin * 60_000;
  let delay = pollMs;
  let announced = false;
  while (!acquire(name, holder, pid, permit, announced)) {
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

// A claim means a merge: while origin/main is still the failed SHA, none
// landed, so another PR may use it. Unsure means kept.
function freeUnusedClaim({ failedSha, pr }) {
  const short = failedSha.slice(0, 7);
  let main;
  try {
    main = remoteMain();
  } catch (error) {
    console.log(
      `merge: kept the fix-for-red claim of ${short}: ${error.message}`,
    );
    return;
  }
  if (main !== failedSha) return;
  let claim;
  try {
    claim = JSON.parse(fs.readFileSync(claimPath(failedSha), "utf8"));
  } catch {}
  if (claim?.pr !== pr) return;
  fs.rmSync(claimPath(failedSha), { force: true });
  console.log(
    `merge: freed the fix-for-red of ${short}: origin/main is still that SHA`,
  );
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
  // Freed while still held, so no other holder can be refused by it meanwhile.
  if (info.fixRed) freeUnusedClaim(info.fixRed);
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
    else if (
      arg === "--pid" ||
      arg === "--timeout-min" ||
      arg === "--main-gated" ||
      arg === "--fix-red" ||
      arg === "--pr"
    ) {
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
  if (
    positional.length ||
    flags.pid ||
    flags["timeout-min"] ||
    flags["main-gated"] !== undefined ||
    flags["fix-red"] !== undefined ||
    flags.pr !== undefined
  )
    usage();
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
const mainGated = flags["main-gated"];
const failedSha = flags["fix-red"];
const fixPr = flags.pr;
const merging = name === "merge" && command !== "release";
if (mainGated !== undefined && !merging)
  usage("--main-gated is only for acquiring or waiting for merge");
if (failedSha !== undefined || fixPr !== undefined) {
  if (!merging) usage("--fix-red is only for acquiring or waiting for merge");
  if (failedSha === undefined || fixPr === undefined)
    usage("--fix-red and --pr go together");
  if (mainGated !== undefined)
    usage("--fix-red and --main-gated can't be used together");
  if (!/^[a-f0-9]{40}$/.test(failedSha))
    usage("--fix-red needs the failed main's full 40-character SHA");
  if (!/^[1-9]\d*$/.test(fixPr)) usage("--pr must be a PR number");
}
const permit =
  failedSha === undefined
    ? { mainGated }
    : { fixRed: { failedSha, pr: Number(fixPr) } };

const pid = flags.pid === undefined ? process.ppid : Number(flags.pid);
if (!Number.isInteger(pid) || pid <= 0) usage("--pid must be a process id");
const timeoutMin =
  flags["timeout-min"] === undefined ? undefined : Number(flags["timeout-min"]);
if (timeoutMin !== undefined && !(timeoutMin >= 0))
  usage("--timeout-min must be a number of minutes");

try {
  if (command === "acquire")
    process.exit(acquire(name, holder, pid, permit) ? 0 : 1);
  if (command === "wait") await wait(name, holder, pid, timeoutMin, permit);
  else process.exit(release(name, holder));
} catch (error) {
  console.error(
    `${name}: ${name === "merge" ? "merge lock refused" : "lock failed"}: ${error.message}`,
  );
  process.exit(1);
}
