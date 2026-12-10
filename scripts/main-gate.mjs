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
// runner has it), 1 the last gate this run FAILed, 2 could not run (including
// a gate that ended without a Gate PASS/FAIL line, or a PR lookup GitHub
// refused: the batch is left ungated and the next run starts it again).
//
// Data shape (all under HUM_LOCK_DIR, the hum-lock root):
// - main-gate/          the hum-lock "main-gate" lock: one runner at a time,
//                       broken when its runner's pid is gone.
// - main-gate.json      { sha, verdict: "PASS"|"FAIL", gatedAt }: the last gated main.
// - main-red.json       { sha, since, culprit: { sha, pr } | null, at }: present
//                       only while main is red; sha is the newest failed main.
// - main-gate-pending.json  [{ pr, body }]: comments GitHub refused, posted by
//                       the next run.
// - main-gate-child.json    { host, sha, dir, pidFile }: written before the
//                       gate starts; the gate's own shell writes its pid to
//                       pidFile before it execs slot. A runner that finds a
//                       live one from a dead runner waits for it before gating.
// Nothing outward happens before it is recorded, and every step can run twice:
// main-gate.json is written last for each batch, so a killed runner gates the
// batch again rather than skipping its receipts or red-flag change; the
// pending queue is rewritten after each post; the culprit is saved only after
// its note is posted (or queued). Only a real "**Gate FAIL**" line turns main
// red. The first run on a machine (no main-gate.json) batches every merge
// after the newest one (within the last 30) whose PR already has a
// "Post-merge main gate" receipt naming it, or the newest main alone.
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

// GET a GitHub API list (all pages). Throws when GitHub refuses, so the batch
// aborts before its checkpoint instead of losing a receipt.
function ghList(endpoint) {
  const r = spawnSync("gh", ["api", "--paginate", "--slurp", endpoint], {
    cwd: repo,
    encoding: "utf8",
  });
  if (r.status !== 0)
    throw new Error(`gh api ${endpoint} failed, will retry: ${r.stderr}`);
  return JSON.parse(r.stdout).flat();
}

// The PR that merged as sha, or null when it merged without one.
function prFor(sha) {
  const rows = ghList(`repos/{owner}/{repo}/commits/${sha}/pulls`);
  const row =
    rows.find((p) => p.merge_commit_sha === sha && p.base?.ref === "main") ??
    rows.find((p) => p.merged_at && p.base?.ref === "main");
  return Number.isInteger(row?.number) ? row.number : null;
}

// True when sha's PR already has a post-merge main gate receipt naming it.
function hasReceipt(sha) {
  const pr = prFor(sha);
  if (!pr) return false;
  return ghList(`repos/{owner}/{repo}/issues/${pr}/comments`).some(
    (c) =>
      /^\*\*Post-merge main gate (PASS|FAIL)\*\*/.test(c.body ?? "") &&
      c.body.includes(short(sha)),
  );
}

const pendingPath = path.join(lockRoot, "main-gate-pending.json");
const childPath = path.join(lockRoot, "main-gate-child.json");

// Posts on a PR; a receipt GitHub refuses waits in main-gate-pending.json for
// the next run.
function post(pr, body) {
  const r = spawnSync("gh", ["pr", "comment", String(pr), "--body", body], {
    cwd: repo,
    encoding: "utf8",
  });
  if (r.status === 0) return true;
  console.error(
    `main-gate: could not comment on #${pr}, kept for the next run: ${r.stderr}`,
  );
  return false;
}

function comment(pr, body) {
  if (!post(pr, body))
    writeJson(pendingPath, [...(readJson(pendingPath) ?? []), { pr, body }]);
}

// Replays refused comments. The queue on disk shrinks only after each post
// succeeds, so a runner killed midway loses none (one may post twice).
function flushPending() {
  const pending = readJson(pendingPath) ?? [];
  const kept = [];
  pending.forEach((item, i) => {
    if (!post(item.pr, item.body)) kept.push(item);
    const left = [...kept, ...pending.slice(i + 1)];
    if (left.length) writeJson(pendingPath, left);
    else fs.rmSync(pendingPath, { force: true });
  });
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
  const pid = child.host === os.hostname() ? await gatePid(child) : null;
  if (pid) {
    let said = false;
    while (alive(pid)) {
      if (!said) {
        console.log(
          `main-gate: waiting for gate pid ${pid} (${short(child.sha)}) left by a dead runner`,
        );
        said = true;
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
  spawnSync("git", ["worktree", "remove", "--force", child.dir], { cwd: repo });
  fs.rmSync(child.pidFile, { force: true });
  fs.rmSync(childPath, { force: true });
}

// The pid an orphaned gate's shell wrote, or null when it never started. A
// runner killed right after spawning gives the shell a moment to write it.
async function gatePid(child) {
  for (let tries = 0; tries < 50; tries++) {
    const pid = Number.parseInt(
      fs.existsSync(child.pidFile)
        ? fs.readFileSync(child.pidFile, "utf8")
        : "",
      10,
    );
    if (Number.isInteger(pid) && pid > 0) return pid;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return null;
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
    // Recorded before the spawn; the shell writes its pid, then becomes slot.
    const pidFile = path.join(lockRoot, "main-gate-child.pid");
    fs.rmSync(pidFile, { force: true });
    writeJson(childPath, { host: os.hostname(), sha, dir, pidFile });
    const wrapper = 'echo $$ > "$0" && exec "$@"';
    const argv = [pidFile, slotCommand, "run", "heavy", "--", ...gateCommand];
    const child = spawn("/bin/sh", ["-c", wrapper, ...argv], {
      cwd: dir,
      stdio: ["ignore", fd, fd],
      env: {
        ...process.env,
        CI: "1",
        SLOT_WHAT: `hum main gate ${short(sha)} (${why})`,
      },
    });
    const status = await new Promise((resolve) => {
      child.on("error", () => resolve(127));
      child.on("exit", (code, signal) => resolve(code ?? signal));
    });
    fs.closeSync(fd);
    fs.rmSync(childPath, { force: true });
    fs.rmSync(pidFile, { force: true });
    const out = fs.readFileSync(log, "utf8");
    const line = out
      .split("\n")
      .filter((l) => /^\*\*Gate (PASS|FAIL)\*\*/.test(l))
      .at(-1);
    const pass = status === 0 && Boolean(line?.startsWith("**Gate PASS**"));
    // No verdict (the gate couldn't run, or PASS with a failing exit) is not
    // red: abort the batch so the next run gates it again.
    if (!pass && !line?.startsWith("**Gate FAIL**"))
      throw new Error(
        `the gate on ${short(sha)} ended without a result (exit ${status}, log ${log})`,
      );
    const failure = pass ? null : line;
    console.log(
      `main-gate: ${short(sha)} ${pass ? "PASS" : `FAIL: ${failure}`}`,
    );
    return { pass, failure };
  } finally {
    spawnSync("git", ["worktree", "remove", "--force", dir], { cwd: repo });
  }
}

// The newest first-parent ancestor of top (within 30) that already has a
// receipt, or null: where the first run on a machine starts its batch.
function lastReceipted(top) {
  const older = git("rev-list", "--first-parent", "--max-count=30", `${top}~`)
    .split("\n")
    .filter(Boolean);
  return older.find(hasReceipt) ?? null;
}

// The merges after since up to top (first parent, oldest first). When main
// was rewritten past since, they start at the shared base. With no since the
// batch is top alone.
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
  const hasParent =
    spawnSync("git", ["rev-parse", "-q", "--verify", `${top}~`], { cwd: repo })
      .status === 0;
  const since = state ? state.sha : hasParent ? lastReceipted(top) : null;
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
    // Note first: a runner killed in between bisects again on restart.
    if (culprit.pr)
      comment(culprit.pr, culpritNote({ culprit, red: top, gated }));
    writeJson(redPath, { ...readJson(redPath), culprit });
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
