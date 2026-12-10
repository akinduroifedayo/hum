// scripts/main-gate.mjs (batched post-merge main gates) against a real
// throwaway git origin, with fake gh, slot and gate commands, plus the pure
// rules in scripts/main-gate-rules.mjs.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { findCulprit, receipt } from "./main-gate-rules.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const script = path.join(here, "main-gate.mjs");

function sh(cwd, ...args) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
}

// A bare origin, a clone that pushes merges to it, and the clone the runner
// gates from. Merges are commits whose subject ends "(#<pr>)"; a merge that
// adds BROKEN makes the fake gate fail until one removes it.
function world(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-main-gate-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const origin = path.join(dir, "origin.git");
  const pusher = path.join(dir, "pusher");
  const repo = path.join(dir, "repo");
  const locks = path.join(dir, "locks");
  const bin = path.join(dir, "bin");
  fs.mkdirSync(locks);
  fs.mkdirSync(bin);
  sh(dir, "init", "-q", "--bare", "-b", "main", origin);
  sh(dir, "clone", "-q", origin, pusher);
  for (const [k, v] of [
    ["user.email", "t@example.com"],
    ["user.name", "t"],
    ["commit.gpgsign", "false"],
  ])
    sh(pusher, "config", k, v);
  const merge = (pr, change = {}) => {
    if (change.resetTo) sh(pusher, "reset", "-q", "--hard", change.resetTo);
    if (change.broken) fs.writeFileSync(path.join(pusher, "BROKEN"), "");
    if (change.fixed) fs.rmSync(path.join(pusher, "BROKEN"), { force: true });
    fs.writeFileSync(path.join(pusher, `pr-${pr}.txt`), `${pr}\n`);
    sh(pusher, "add", "-A");
    sh(pusher, "commit", "-q", "-m", `change ${pr} (#${pr})`);
    sh(
      pusher,
      "push",
      "-q",
      ...(change.resetTo ? ["-f"] : []),
      "origin",
      "HEAD:main",
    );
    return sh(pusher, "rev-parse", "HEAD");
  };
  const first = merge(1);
  sh(dir, "clone", "-q", origin, repo);

  const log = path.join(dir, "log.jsonl");
  fs.writeFileSync(
    path.join(bin, "fake.mjs"),
    `
    import fs from "node:fs";
    import path from "node:path";
    import { spawnSync } from "node:child_process";
    const [tool, ...args] = process.argv.slice(2);
    const note = (row) => fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(row) + "\\n");
    const git = (...a) => spawnSync("git", a, { cwd: process.cwd(), encoding: "utf8" }).stdout.trim();
    switch (path.basename(tool)) {
      case "gh": {
        const endpoint = args.find((a) => a.startsWith("repos/"));
        if (args[0] === "pr" && args[1] === "comment") {
          if (process.env.TEST_GH_COMMENT_FAIL) process.exit(1);
          const kill = process.env.TEST_GH_KILL_RUNNER;
          const body = args[args.indexOf("--body") + 1];
          const only = process.env.TEST_GH_KILL_ON;
          if (kill && !fs.existsSync(kill) && (!only || body.startsWith(only))) {
            fs.writeFileSync(kill, "");
            process.kill(process.ppid, "SIGKILL");
            process.exit(1);
          }
          note({ comment: Number(args[2]), body: args[args.indexOf("--body") + 1] });
          break;
        }
        const apiFail = process.env.TEST_GH_API_FAIL_ONCE;
        if (endpoint && apiFail && !fs.existsSync(apiFail)) {
          fs.writeFileSync(apiFail, "");
          process.exit(1);
        }
        if (endpoint && endpoint.includes("/issues/")) {
          // Receipts already on the PRs listed in TEST_RECEIPTED_PRS.
          const pr = endpoint.match(/issues\\/(\\d+)\\/comments/)[1];
          const done = (process.env.TEST_RECEIPTED_PRS ?? "").split(",").includes(pr);
          const sha = done ? git("log", "-1", "--format=%H", "--grep", "(#" + pr + ")$", "origin/main") : "";
          const rows = done ? [{ body: "**Post-merge main gate PASS** · \`" + sha + "\` · old" }] : [];
          console.log(JSON.stringify(args.includes("--slurp") ? [rows] : rows));
          break;
        }
        if (endpoint && endpoint.includes("/commits/")) {
          const sha = endpoint.match(/commits\\/([0-9a-f]{40})\\/pulls/)[1];
          const pr = git("log", "-1", "--format=%s", sha).match(/\\(#(\\d+)\\)$/);
          const rows = pr && !process.env.TEST_NO_PR
            ? [{ number: Number(pr[1]), base: { ref: "main" }, merged_at: "2026-12-09T20:00:00Z", merge_commit_sha: sha }]
            : [];
          console.log(JSON.stringify(args.includes("--slurp") ? [rows] : rows));
          break;
        }
        process.exit(1);
      }
      case "slot": {
        // slot run heavy -- <command...>
        const at = args.indexOf("--");
        note({ slot: args[1], what: process.env.SLOT_WHAT ?? "" });
        const slotKill = process.env.TEST_SLOT_KILL_RUNNER;
        if (slotKill && !fs.existsSync(slotKill)) {
          // Kill the runner the moment the slot starts, then hold the slot.
          fs.writeFileSync(slotKill, "");
          const runner = Number(spawnSync("ps", ["-o", "ppid=", "-p", String(process.pid)], { encoding: "utf8" }).stdout.trim());
          process.kill(runner, "SIGKILL");
          spawnSync("sleep", ["2"]);
          note({ slotEnd: true });
          process.exit(0);
        }
        const r = spawnSync(args[at + 1], args.slice(at + 2), { stdio: "inherit", env: process.env });
        process.exit(r.status ?? 1);
      }
      case "gate": {
        const sha = git("rev-parse", "HEAD");
        note({ gate: sha, ci: process.env.CI ?? null });
        if (process.env.TEST_GATE_NO_RESULT) process.exit(127);
        const orphan = process.env.TEST_KILL_RUNNER_DURING_GATE;
        if (orphan && !fs.existsSync(orphan)) {
          // Kill the runner (the slot's parent) and keep gating, orphaned.
          fs.writeFileSync(orphan, "");
          const runner = Number(spawnSync("ps", ["-o", "ppid=", "-p", String(process.ppid)], { encoding: "utf8" }).stdout.trim());
          process.kill(runner, "SIGKILL");
          spawnSync("sleep", ["2"]);
          note({ gateEnd: sha });
          process.exit(0);
        }
        if (process.env.TEST_MERGE_DURING_GATE && !fs.existsSync(process.env.TEST_MERGE_DURING_GATE)) {
          fs.writeFileSync(process.env.TEST_MERGE_DURING_GATE, "");
          const p = ${JSON.stringify(pusher)};
          fs.writeFileSync(path.join(p, "late.txt"), "late\\n");
          spawnSync("git", ["add", "-A"], { cwd: p });
          spawnSync("git", ["commit", "-q", "-m", "late change (#90)"], { cwd: p });
          spawnSync("git", ["push", "-q", "origin", "HEAD:main"], { cwd: p });
        }
        if (fs.existsSync("BROKEN")) {
          console.log("\\n**Gate FAIL** · \`" + sha + "\` · full: pnpm test exited 1");
          process.exit(1);
        }
        console.log("\\n**Gate PASS** · \`" + sha + "\` · full: ran it. Exit 0.");
        break;
      }
    }
  `,
  );
  for (const tool of ["gh", "slot", "gate"]) {
    fs.writeFileSync(
      path.join(bin, tool),
      `#!/bin/sh\nexec node "$(dirname "$0")/fake.mjs" "$0" "$@"\n`,
      { mode: 0o755 },
    );
  }

  const run = (env = {}) => {
    const r = spawnSync(process.execPath, [script], {
      cwd: repo,
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${bin}${path.delimiter}${process.env.PATH}`,
        HUM_LOCK_DIR: locks,
        HUM_SLOT_COMMAND: path.join(bin, "slot"),
        HUM_MAIN_GATE_REPO: repo,
        HUM_MAIN_GATE_WORKTREES: path.join(dir, "worktrees"),
        HUM_MAIN_GATE_COMMAND: path.join(bin, "gate"),
        CI: "",
        ...env,
      },
    });
    return { ...r, output: `${r.stdout}${r.stderr}` };
  };
  const rows = () =>
    fs.existsSync(log)
      ? fs
          .readFileSync(log, "utf8")
          .split("\n")
          .filter(Boolean)
          .map((l) => JSON.parse(l))
      : [];
  const clearLog = () => fs.rmSync(log, { force: true });
  const state = () =>
    JSON.parse(fs.readFileSync(path.join(locks, "main-gate.json"), "utf8"));
  const redPath = path.join(locks, "main-red.json");
  const red = () =>
    fs.existsSync(redPath)
      ? JSON.parse(fs.readFileSync(redPath, "utf8"))
      : null;
  return {
    dir,
    locks,
    repo,
    pusher,
    bin,
    log,
    merge,
    first,
    run,
    rows,
    clearLog,
    state,
    red,
  };
}

const gates = (rows) => rows.filter((r) => r.gate).map((r) => r.gate);
const comments = (rows) => rows.filter((r) => r.comment);

describe("batched main gates", () => {
  test("the first run gates the newest main and posts its receipt on the merged PR", (t) => {
    const w = world(t);
    const r = w.run();
    assert.equal(r.status, 0, r.output);
    assert.deepEqual(gates(w.rows()), [w.first]);
    const posted = comments(w.rows());
    assert.equal(posted.length, 1);
    assert.equal(posted[0].comment, 1);
    assert.ok(
      posted[0].body.startsWith(
        `**Post-merge main gate PASS** · \`${w.first}\``,
      ),
      posted[0].body,
    );
    assert.equal(w.state().sha, w.first);
    assert.equal(w.state().verdict, "PASS");
    assert.equal(w.red(), null);
    // Every gate runs under slot heavy, labelled as a main gate, as CI.
    const slots = w.rows().filter((x) => x.slot);
    assert.equal(slots.length, 1);
    assert.equal(slots[0].slot, "heavy");
    assert.match(slots[0].what, /main gate/);
    assert.equal(w.rows().find((x) => x.gate).ci, "1");
  });

  test("merges since the last gated main share one gate, and every one gets the receipt", (t) => {
    const w = world(t);
    w.run();
    w.clearLog();
    w.merge(2);
    w.merge(3);
    const top = w.merge(4);
    const r = w.run();
    assert.equal(r.status, 0, r.output);
    assert.deepEqual(gates(w.rows()), [top]);
    const posted = comments(w.rows());
    assert.deepEqual(
      posted.map((c) => c.comment),
      [2, 3, 4],
    );
    for (const c of posted) {
      assert.ok(
        c.body.startsWith(`**Post-merge main gate PASS** · \`${top}\``),
        c.body,
      );
      assert.match(c.body, /#2.*#3.*#4/s);
    }
    assert.equal(w.state().sha, top);
  });

  test("nothing to gate when main hasn't moved past the last gated commit", (t) => {
    const w = world(t);
    w.run();
    w.clearLog();
    const r = w.run();
    assert.equal(r.status, 0, r.output);
    assert.match(r.output, /nothing to gate/);
    assert.deepEqual(w.rows(), []);
  });

  test("no second main gate starts while one is running", (t) => {
    const w = world(t);
    const lock = path.join(w.locks, "main-gate");
    fs.mkdirSync(lock);
    fs.writeFileSync(
      path.join(lock, "holder.json"),
      JSON.stringify({
        holder: "main-gate",
        pid: process.pid,
        host: os.hostname(),
        acquiredAt: new Date().toISOString(),
      }),
    );
    const r = w.run();
    assert.equal(r.status, 0, r.output);
    assert.match(r.output, /already running/);
    assert.deepEqual(gates(w.rows()), []);
    assert.ok(fs.existsSync(lock), "the running gate's lock stays");
  });

  test("a running gate left by a dead process doesn't block the next one", (t) => {
    const w = world(t);
    const lock = path.join(w.locks, "main-gate");
    fs.mkdirSync(lock);
    const dead = spawnSync(process.execPath, ["-e", "process.pid"]).pid;
    fs.writeFileSync(
      path.join(lock, "holder.json"),
      JSON.stringify({
        holder: "main-gate",
        pid: dead,
        host: os.hostname(),
        acquiredAt: new Date().toISOString(),
      }),
    );
    const r = w.run();
    assert.equal(r.status, 0, r.output);
    assert.deepEqual(gates(w.rows()), [w.first]);
    assert.ok(!fs.existsSync(lock), "the runner releases its lock");
  });

  test("a red batch sets the red flag, posts FAIL on every merge, and bisects to the culprit under slot heavy", (t) => {
    const w = world(t);
    w.run();
    w.clearLog();
    const good = w.merge(2);
    const bad = w.merge(3, { broken: true });
    const top = w.merge(4);
    const r = w.run();
    assert.equal(r.status, 1, r.output);
    // The batch's gate, then the bisect: the middle merge fails, the one
    // before it passes.
    assert.deepEqual(gates(w.rows()), [top, bad, good]);
    for (const s of w.rows().filter((x) => x.slot)) {
      assert.equal(s.slot, "heavy");
      assert.match(s.what, /main gate/);
    }
    const flag = w.red();
    assert.equal(flag.sha, top);
    assert.equal(flag.culprit.sha, bad);
    assert.equal(flag.culprit.pr, 3);
    const posted = comments(w.rows());
    const receipts = posted.filter((c) =>
      c.body.startsWith(`**Post-merge main gate FAIL** · \`${top}\``),
    );
    assert.deepEqual(
      receipts.map((c) => c.comment),
      [2, 3, 4],
    );
    assert.match(receipts[0].body, /pnpm test exited 1/);
    assert.match(receipts[0].body, new RegExp(`Fix for red · ${top}`));
    const culprit = posted.filter((c) =>
      c.body.startsWith("**Red main culprit**"),
    );
    assert.equal(culprit.length, 1);
    assert.equal(culprit[0].comment, 3);
    assert.ok(culprit[0].body.includes(bad));
    assert.equal(w.state().sha, top);
    assert.equal(w.state().verdict, "FAIL");
  });

  test("a red batch of one merge needs no bisect", (t) => {
    const w = world(t);
    w.run();
    w.clearLog();
    const bad = w.merge(2, { broken: true });
    const r = w.run();
    assert.equal(r.status, 1, r.output);
    assert.deepEqual(gates(w.rows()), [bad]);
    assert.equal(w.red().culprit.sha, bad);
    assert.equal(w.red().culprit.pr, 2);
    const note = comments(w.rows()).filter((c) =>
      c.body.startsWith("**Red main culprit**"),
    );
    assert.deepEqual(
      note.map((c) => c.comment),
      [2],
    );
  });

  test("a passing gate after the fix clears the red flag", (t) => {
    const w = world(t);
    w.run();
    w.merge(2, { broken: true });
    w.run();
    assert.ok(w.red());
    w.clearLog();
    const fix = w.merge(5, { fixed: true });
    const r = w.run();
    assert.equal(r.status, 0, r.output);
    assert.deepEqual(gates(w.rows()), [fix]);
    assert.equal(w.red(), null);
    assert.equal(w.state().verdict, "PASS");
  });

  test("a batch that fails while main is already red keeps the culprit and skips the bisect", (t) => {
    const w = world(t);
    w.run();
    const bad = w.merge(2, { broken: true });
    w.run();
    w.clearLog();
    w.merge(6);
    const top = w.merge(7);
    const r = w.run();
    assert.equal(r.status, 1, r.output);
    assert.deepEqual(gates(w.rows()), [top]);
    assert.equal(w.red().sha, top);
    assert.equal(w.red().culprit.sha, bad);
    const receipts = comments(w.rows()).filter((c) =>
      c.body.startsWith("**Post-merge main gate FAIL**"),
    );
    assert.deepEqual(
      receipts.map((c) => c.comment),
      [6, 7],
    );
    assert.match(receipts[0].body, new RegExp(`Fix for red · ${top}`));
  });

  test("a merge that lands during a gate gets the next gate in the same run", (t) => {
    const w = world(t);
    const r = w.run({
      TEST_MERGE_DURING_GATE: path.join(w.dir, "merged-once"),
    });
    assert.equal(r.status, 0, r.output);
    const gated = gates(w.rows());
    assert.equal(gated.length, 2);
    assert.equal(gated[0], w.first);
    assert.notEqual(gated[1], w.first);
    assert.equal(w.state().sha, gated[1]);
    assert.deepEqual(
      comments(w.rows()).map((c) => c.comment),
      [1, 90],
    );
  });

  test("a merge that lands after the runner's last look, while a second runner bows out, still gets gated", (t) => {
    const w = world(t);
    const hook = path.join(w.dir, "hook.mjs");
    const once = path.join(w.dir, "hook-once");
    fs.writeFileSync(
      hook,
      `
      import fs from "node:fs";
      import path from "node:path";
      import { spawnSync } from "node:child_process";
      if (!fs.existsSync(${JSON.stringify(once)})) {
        fs.writeFileSync(${JSON.stringify(once)}, "");
        const p = ${JSON.stringify(w.pusher)};
        fs.writeFileSync(path.join(p, "pr-91.txt"), "91\\n");
        spawnSync("git", ["add", "-A"], { cwd: p });
        spawnSync("git", ["commit", "-q", "-m", "change 91 (#91)"], { cwd: p });
        spawnSync("git", ["push", "-q", "origin", "HEAD:main"], { cwd: p });
        const second = spawnSync(process.execPath, [${JSON.stringify(script)}], { encoding: "utf8", env: process.env });
        fs.appendFileSync(${JSON.stringify(w.log)}, JSON.stringify({ second: second.stdout + second.stderr }) + "\\n");
      }
      `,
    );
    const r = w.run({
      HUM_MAIN_GATE_TEST_BEFORE_RELEASE: `${process.execPath} ${hook}`,
    });
    assert.equal(r.status, 0, r.output);
    const second = w.rows().find((x) => x.second);
    assert.match(second.second, /already running/);
    const gated = gates(w.rows());
    assert.equal(gated.length, 2, JSON.stringify(w.rows()));
    assert.deepEqual(
      comments(w.rows()).map((c) => c.comment),
      [1, 91],
    );
    assert.equal(w.state().sha, gated[1]);
  });

  test("a runner killed mid-gate leaves no second gate running beside its orphan", (t) => {
    const w = world(t);
    const r1 = w.run({
      TEST_KILL_RUNNER_DURING_GATE: path.join(w.dir, "killed-once"),
    });
    assert.notEqual(r1.status, 0);
    const r2 = w.run({
      TEST_KILL_RUNNER_DURING_GATE: path.join(w.dir, "killed-once"),
    });
    assert.equal(r2.status, 0, r2.output);
    const rows = w.rows();
    const orphanEnd = rows.findIndex((x) => x.gateEnd);
    const starts = rows.map((x, i) => (x.gate ? i : -1)).filter((i) => i >= 0);
    assert.equal(starts.length, 2, JSON.stringify(rows));
    assert.ok(orphanEnd >= 0, "the orphaned gate finished");
    assert.ok(
      starts[1] > orphanEnd,
      "the second gate started only after the orphan ended",
    );
    assert.equal(w.state().sha, w.first);
  });

  test("a runner killed while posting a fix's PASS clears the red flag on restart", (t) => {
    const w = world(t);
    w.run();
    w.merge(2, { broken: true });
    w.run();
    assert.ok(w.red());
    w.merge(5, { fixed: true });
    const killed = w.run({
      TEST_GH_KILL_RUNNER: path.join(w.dir, "gh-killed"),
    });
    assert.notEqual(killed.status, 0);
    w.clearLog();
    const r = w.run();
    assert.equal(r.status, 0, r.output);
    assert.equal(w.red(), null);
    assert.deepEqual(
      comments(w.rows()).map((c) => c.comment),
      [5],
    );
  });

  test("receipts that couldn't be posted are posted on the next run", (t) => {
    const w = world(t);
    const r1 = w.run({ TEST_GH_COMMENT_FAIL: "1" });
    assert.equal(r1.status, 0, r1.output);
    assert.deepEqual(comments(w.rows()), []);
    w.clearLog();
    const r2 = w.run();
    assert.equal(r2.status, 0, r2.output);
    assert.deepEqual(gates(w.rows()), []);
    const posted = comments(w.rows());
    assert.deepEqual(
      posted.map((c) => c.comment),
      [1],
    );
    assert.ok(
      posted[0].body.startsWith(
        `**Post-merge main gate PASS** · \`${w.first}\``,
      ),
    );
  });

  test("after main is rewritten, the batch is the merges since the shared base", (t) => {
    const w = world(t);
    w.run();
    w.merge(2);
    w.run();
    w.clearLog();
    w.merge(3, { resetTo: w.first });
    const top = w.merge(4);
    const r = w.run();
    assert.equal(r.status, 0, r.output);
    assert.deepEqual(gates(w.rows()), [top]);
    assert.deepEqual(
      comments(w.rows()).map((c) => c.comment),
      [3, 4],
    );
  });

  test("a runner killed as its slot starts leaves no second gate beside it", (t) => {
    const w = world(t);
    const marker = path.join(w.dir, "slot-killed");
    w.run({ TEST_SLOT_KILL_RUNNER: marker });
    const r = w.run({ TEST_SLOT_KILL_RUNNER: marker });
    assert.equal(r.status, 0, r.output);
    const rows = w.rows();
    const end = rows.findIndex((x) => x.slotEnd);
    const gate = rows.findIndex((x) => x.gate);
    assert.ok(end >= 0 && gate > end, JSON.stringify(rows));
  });

  test("a PR lookup that fails once loses no receipt", (t) => {
    const w = world(t);
    const r1 = w.run({ TEST_GH_API_FAIL_ONCE: path.join(w.dir, "api-failed") });
    assert.equal(r1.status, 2, r1.output);
    assert.ok(!fs.existsSync(path.join(w.locks, "main-gate.json")));
    w.clearLog();
    const r2 = w.run();
    assert.equal(r2.status, 0, r2.output);
    assert.deepEqual(
      comments(w.rows()).map((c) => c.comment),
      [1],
    );
  });

  test("a runner killed while replaying refused receipts loses none of them", (t) => {
    const w = world(t);
    w.run();
    w.merge(2);
    w.merge(3);
    w.run({ TEST_GH_COMMENT_FAIL: "1" });
    w.run({ TEST_GH_KILL_RUNNER: path.join(w.dir, "flush-killed") });
    w.clearLog();
    const r = w.run();
    assert.equal(r.status, 0, r.output);
    assert.deepEqual(
      comments(w.rows()).map((c) => c.comment),
      [2, 3],
    );
  });

  test("a runner killed before posting the culprit note posts it on restart", (t) => {
    const w = world(t);
    w.run();
    w.merge(2);
    w.merge(3, { broken: true });
    w.merge(4);
    w.run({
      TEST_GH_KILL_RUNNER: path.join(w.dir, "note-killed"),
      TEST_GH_KILL_ON: "**Red main culprit**",
    });
    w.clearLog();
    w.run();
    const notes = comments(w.rows()).filter((c) =>
      c.body.startsWith("**Red main culprit**"),
    );
    assert.deepEqual(
      notes.map((c) => c.comment),
      [3],
    );
  });

  test("the first run batches every merge since the newest one with a receipt", (t) => {
    const w = world(t);
    w.merge(2);
    w.merge(3);
    const r = w.run({ TEST_RECEIPTED_PRS: "1" });
    assert.equal(r.status, 0, r.output);
    assert.deepEqual(
      comments(w.rows()).map((c) => c.comment),
      [2, 3],
    );
  });

  test("a gate that ends without a result doesn't turn main red", (t) => {
    const w = world(t);
    const r1 = w.run({ TEST_GATE_NO_RESULT: "1" });
    assert.equal(r1.status, 2, r1.output);
    assert.equal(w.red(), null);
    assert.ok(!fs.existsSync(path.join(w.locks, "main-gate.json")));
    w.clearLog();
    const r2 = w.run();
    assert.equal(r2.status, 0, r2.output);
    assert.deepEqual(gates(w.rows()), [w.first]);
  });

  test("--status prints the last gated main and the red flag without gating", (t) => {
    const w = world(t);
    w.run();
    w.merge(2, { broken: true });
    w.run();
    w.clearLog();
    const r = w.run();
    assert.equal(r.status, 0, r.output);
    const s = spawnSync(process.execPath, [script, "--status"], {
      cwd: w.repo,
      encoding: "utf8",
      env: { ...process.env, HUM_LOCK_DIR: w.locks },
    });
    assert.equal(s.status, 0, s.stderr);
    assert.match(s.stdout, /red/i);
    assert.match(s.stdout, /#2/);
  });
});

describe("main gate rules", () => {
  test("findCulprit gates the fewest merges and returns the first failing one", async () => {
    const shas = ["a1", "a2", "a3", "a4", "a5", "a6"];
    for (let bad = 0; bad < shas.length; bad++) {
      const asked = [];
      const result = await findCulprit(shas, async (sha) => {
        asked.push(sha);
        return shas.indexOf(sha) < bad;
      });
      assert.equal(result.culprit, shas[bad], `bad at ${bad}`);
      assert.ok(
        !asked.includes(shas.at(-1)),
        "the batch's head already failed",
      );
      assert.ok(asked.length <= 3, `${asked.length} gates for 6 merges`);
      assert.deepEqual(
        result.gated.map((g) => g.sha),
        asked,
      );
    }
    assert.deepEqual(await findCulprit(["only"], async () => true), {
      culprit: "only",
      gated: [],
    });
  });

  test("receipt names the gated SHA first, then the batch", () => {
    const body = receipt({
      verdict: "PASS",
      sha: "f".repeat(40),
      since: "e".repeat(40),
      batch: [
        { sha: "1".repeat(40), pr: 11 },
        { sha: "2".repeat(40), pr: null },
      ],
    });
    assert.ok(
      body.startsWith(`**Post-merge main gate PASS** · \`${"f".repeat(40)}\``),
    );
    assert.match(body, /#11/);
    assert.match(body, /2222222/);
    assert.match(body, /eeeeeee/);
  });
});
