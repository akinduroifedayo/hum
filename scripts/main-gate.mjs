// Batched post-merge main gates (AGENTS.md › Every PR › 6).
//
//   node scripts/main-gate.mjs            gate origin/main until caught up
//   node scripts/main-gate.mjs --status   print the last gated main and the red flag
//
// scripts/merge.mjs starts it after every merge. It runs ONE full gate on the
// newest origin/main whenever main has moved past the last gated commit and
// no main gate is running; merges that land meanwhile share the next gate.
// Each gate posts "Post-merge main gate PASS|FAIL · <sha>" on every PR merged
// in its batch. A FAIL sets the red flag, which makes scripts/merge.mjs refuse
// every merge but the fix for red, then bisects the batch with extra gates to
// name the culprit. A PASS clears the flag.
//
// Exit codes: 0 caught up (last gate PASS, or nothing to gate, or another
// runner has it), 1 the last gate this run FAILed, 2 could not run.
//
// Data shape (all under HUM_LOCK_DIR, the hum-lock root):
// - main-gate/          the hum-lock "main-gate" lock: one runner at a time,
//                       broken when its runner's pid is gone.
// - main-gate.json      { sha, verdict: "PASS"|"FAIL", gatedAt }: the last gated main.
// - main-red.json       { sha, since, culprit: { sha, pr } | null, at }: present
//                       only while main is red; sha is the newest failed main.
// - main-gate-pending.json  [{ pr, body }]: comments GitHub refused, posted by
//                       the next run.
// - main-gate-child.json    { pid, host, sha, dir }: the running gate's slot
//                       process; a runner that finds it alive from a dead
//                       runner waits for it before gating.
// main-gate.json is written last for each batch, so a killed runner gates the
// batch again rather than skipping its receipts or red-flag change. The first
// run on a machine (no main-gate.json) gates the newest main as a batch of one.
// Every gate runs in a fresh detached worktree under HUM_MAIN_GATE_WORKTREES,
// as `slot run heavy -- <gate>` with CI=1, the gate being
// HUM_MAIN_GATE_COMMAND or `node scripts/gate.mjs`. Its log stays beside it.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { culpritNote, findCulprit, receipt } from "./main-gate-rules.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const lockRoot =
  process.env.HUM_LOCK_DIR ?? "/Volumes/Expansion/Development/Build/.hum-locks";
const repo = process.env.HUM_MAIN_GATE_REPO ?? path.dirname(here);
const worktrees =
  process.env.HUM_MAIN_GATE_WORKTREES ??
  path.join(os.tmpdir(), "hum-main-gates");
const slotCommand =
  process.env.HUM_SLOT_COMMAND ??
  path.join(os.homedir(), "OpenBot", "Shared", "tools", "slot");
const gateCommand = process.env.HUM_MAIN_GATE_COMMAND
  ? [process.env.HUM_MAIN_GATE_COMMAND]
  : [process.execPath, "scripts/gate.mjs"];
const statePath = path.join(lockRoot, "main-gate.json");
const redPath = path.join(lockRoot, "main-red.json");
const short = (sha) => sha.slice(0, 7);

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

function writeJson(file, value) {
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`);
  fs.renameSync(temp, file);
}

function git(...args) {
  const r = spawnSync("git", args, { cwd: repo, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
}

if (process.argv.includes("--status")) {
  const state = readJson(statePath);
  const red = readJson(redPath);
  console.log(
    state
      ? `last gated main: ${state.sha} ${state.verdict} at ${state.gatedAt ?? "?"}`
      : "last gated main: none",
  );
  if (red) {
    const culprit = red.culprit
      ? `culprit ${red.culprit.pr ? `#${red.culprit.pr} ` : ""}${short(red.culprit.sha)}`
      : "culprit not found yet";
    console.log(`main is red since ${red.sha} (${culprit})`);
  } else console.log("main is green");
  process.exit(0);
} else if (process.argv.length > 2) {
  console.error("usage: node scripts/main-gate.mjs [--status]");
  process.exit(2);
}

// The PR that merged as sha, or null.
function prFor(sha) {
  const r = spawnSync(
    "gh",
    ["api", `repos/{owner}/{repo}/commits/${sha}/pulls`],
    { cwd: repo, encoding: "utf8" },
  );
  if (r.status !== 0) return null;
  try {
    const rows = JSON.parse(r.stdout).flat();
    const row =
      rows.find((p) => p.merge_commit_sha === sha && p.base?.ref === "main") ??
      rows.find((p) => p.merged_at && p.base?.ref === "main");
    return Number.isInteger(row?.number) ? row.number : null;
  } catch {
    return null;
  }
}

const pendingPath = path.join(lockRoot, "main-gate-pending.json");
const childPath = path.join(lockRoot, "main-gate-child.json");

// Posts on a PR; a receipt GitHub refuses waits in main-gate-pending.json for
// the next run.
function comment(pr, body) {
  const r = spawnSync("gh", ["pr", "comment", String(pr), "--body", body], {
    cwd: repo,
    encoding: "utf8",
  });
  if (r.status === 0) return true;
  console.error(
    `main-gate: could not comment on #${pr}, kept for the next run: ${r.stderr}`,
  );
  writeJson(pendingPath, [...(readJson(pendingPath) ?? []), { pr, body }]);
  return false;
}

function flushPending() {
  const pending = readJson(pendingPath);
  if (!pending?.length) return;
  fs.rmSync(pendingPath, { force: true });
  for (const { pr, body } of pending) comment(pr, body);
}

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
};

// A gate whose runner died keeps running in its slot. Wait for it before
// starting another, then remove its worktree.
async function waitForOrphan() {
  const child = readJson(childPath);
  if (!child) return;
  if (child.host === os.hostname() && Number.isInteger(child.pid)) {
    let said = false;
    while (alive(child.pid)) {
      if (!said) {
        console.log(
          `main-gate: waiting for gate pid ${child.pid} (${short(child.sha)}) left by a dead runner`,
        );
        said = true;
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
  spawnSync("git", ["worktree", "remove", "--force", child.dir], { cwd: repo });
  fs.rmSync(childPath, { force: true });
}

// Runs the full gate on sha in a fresh worktree under slot heavy.
async function gate(sha, why) {
  await waitForOrphan();
  fs.mkdirSync(worktrees, { recursive: true });
  const dir = path.join(worktrees, `${short(sha)}-${process.pid}`);
  const log = path.join(worktrees, `main-gate-${short(sha)}-${Date.now()}.log`);
  git("worktree", "add", "-q", "--detach", dir, sha);
  try {
    console.log(`main-gate: gating ${sha} (${why}), log ${log}`);
    const fd = fs.openSync(log, "w");
    const child = spawn(slotCommand, ["run", "heavy", "--", ...gateCommand], {
      cwd: dir,
      stdio: ["ignore", fd, fd],
      env: {
        ...process.env,
        CI: "1",
        SLOT_WHAT: `hum main gate ${short(sha)} (${why})`,
      },
    });
    writeJson(childPath, { pid: child.pid, host: os.hostname(), sha, dir });
    const status = await new Promise((resolve) => {
      child.on("error", () => resolve(127));
      child.on("exit", (code, signal) => resolve(code ?? signal));
    });
    fs.closeSync(fd);
    fs.rmSync(childPath, { force: true });
    const out = fs.readFileSync(log, "utf8");
    const line = out
      .split("\n")
      .filter((l) => /^\*\*Gate (PASS|FAIL)\*\*/.test(l))
      .at(-1);
    const pass = status === 0 && Boolean(line?.startsWith("**Gate PASS**"));
    const failure = pass
      ? null
      : (line ?? `the gate exited ${status} (log ${log})`);
    console.log(
      `main-gate: ${short(sha)} ${pass ? "PASS" : `FAIL: ${failure}`}`,
    );
    return { pass, failure };
  } finally {
    spawnSync("git", ["worktree", "remove", "--force", dir], { cwd: repo });
  }
}

// The merges after since up to top (first parent, oldest first). When main
// was rewritten past since, they start at the shared base. With no since (the
// first run on this machine) the batch is top alone.
function batchOf(since, top) {
  const base =
    since &&
    spawnSync("git", ["merge-base", since, top], {
      cwd: repo,
      encoding: "utf8",
    }).stdout?.trim();
  const shas = base
    ? git("rev-list", "--first-parent", "--reverse", `${base}..${top}`)
        .split("\n")
        .filter(Boolean)
    : [top];
  return (shas.length ? shas : [top]).map((sha) => ({ sha, pr: prFor(sha) }));
}

const fetchMain = () => {
  git("fetch", "-q", "origin", "main");
  return git("rev-parse", "origin/main");
};

// Gates the newest main once. Returns its verdict, or null when caught up.
// The checkpoint (main-gate.json) is written last, so a runner killed midway
// gates the batch again instead of losing receipts or a red-flag change.
async function gateBatch() {
  const top = fetchMain();
  const state = readJson(statePath);
  if (state?.sha === top) return null;
  const since = state?.sha ?? null;
  const batch = batchOf(since, top);
  const { pass, failure } = await gate(top, `batch of ${batch.length}`);
  const verdict = pass ? "PASS" : "FAIL";
  const wasRed = readJson(redPath);
  if (!pass) {
    // Block merges before anything slower happens.
    writeJson(redPath, {
      sha: top,
      since: wasRed?.since ?? since,
      culprit: wasRed?.culprit ?? null,
      at: new Date().toISOString(),
    });
  }
  const body = receipt({ verdict, sha: top, since, batch, failure });
  for (const pr of new Set(batch.map((m) => m.pr).filter(Boolean)))
    comment(pr, body);
  if (pass) {
    fs.rmSync(redPath, { force: true });
  } else if (!wasRed?.culprit) {
    // A batch failing while main is already red keeps the culprit it has.
    // The bisect finds the merge after which main stayed red.
    let culprit = batch.at(-1);
    let gated = [];
    if (batch.length > 1) {
      const found = await findCulprit(
        batch.map((m) => m.sha),
        async (sha) => (await gate(sha, "bisect")).pass,
      );
      culprit = batch.find((m) => m.sha === found.culprit);
      gated = found.gated;
    }
    writeJson(redPath, { ...readJson(redPath), culprit });
    if (culprit.pr)
      comment(culprit.pr, culpritNote({ culprit, red: top, gated }));
  }
  writeJson(statePath, {
    sha: top,
    verdict,
    gatedAt: new Date().toISOString(),
  });
  return verdict;
}

const holder = `main-gate runner ${process.pid}`;
const lock = (command) =>
  spawnSync(
    process.execPath,
    [
      path.join(here, "hum-lock.mjs"),
      command,
      "main-gate",
      holder,
      ...(command === "acquire" ? ["--pid", String(process.pid)] : []),
    ],
    { encoding: "utf8", env: { ...process.env, HUM_LOCK_DIR: lockRoot } },
  );

let last = null;
let code = 0;
let first = true;
// After releasing the lock, look at main once more: a merge that landed after
// the last look, while another runner saw the lock busy and left, is gated
// here rather than missed.
for (;;) {
  const taken = lock("acquire");
  if (taken.status === 1) {
    if (first) {
      console.log(`main gate already running: ${taken.stdout.trim()}`);
      process.exit(0);
    }
    break;
  }
  if (taken.status !== 0) {
    console.error(`main-gate: could not take the lock: ${taken.stderr}`);
    code = 2;
    break;
  }
  first = false;
  try {
    flushPending();
    for (;;) {
      const verdict = await gateBatch();
      if (verdict === null) break;
      last = verdict;
    }
    if (process.env.HUM_MAIN_GATE_TEST_BEFORE_RELEASE) {
      // Test seam: lands a merge and starts a second runner at the worst moment.
      spawnSync("sh", ["-c", process.env.HUM_MAIN_GATE_TEST_BEFORE_RELEASE], {
        stdio: "inherit",
      });
    }
  } catch (error) {
    console.error(`main-gate: ${error.message}`);
    code = 2;
  } finally {
    lock("release");
  }
  if (code === 2) break;
  let top;
  try {
    top = fetchMain();
  } catch (error) {
    console.error(`main-gate: ${error.message}`);
    code = 2;
    break;
  }
  if (readJson(statePath)?.sha === top) break;
}
if (code !== 2) {
  console.log(
    last === null
      ? "main-gate: nothing to gate, origin/main is the last gated commit"
      : `main-gate: caught up, last gate ${last}`,
  );
  code = last === "FAIL" ? 1 : 0;
}
process.exit(code);
