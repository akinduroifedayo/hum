// scripts/merge.mjs: merging needs a PASS verdict and a Gate PASS on the PR's
// head, and a red main refuses every merge but the fix for red. Fake gh.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "merge.mjs",
);
const head = "9d1e2f30a4b5c6d7e8f90a1b2c3d4e5f60718293";
const redSha = "c4b0672d52ab06108fa28355d799f6d035332d21";
const gatePass = `**Gate PASS** · \`${head}\` · full: ran it. Exit 0.`;
const verdictPass = `PASS · ${head.slice(0, 7)} · gpt-6.2-sol medium (Codex credits)`;

function setup(
  t,
  {
    comments = [gatePass, verdictPass],
    red = null,
    mergeFails = false,
    cwd: runIn,
    head: prHead = head,
    redOnFetch = null,
  } = {},
) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-merge-"));
  // Outside any checkout unless a test gives one, so no real git fetch runs.
  const cwd = runIn ?? fs.mkdtempSync(path.join(os.tmpdir(), "hum-merge-cwd-"));
  if (!runIn) t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bin = path.join(dir, "bin");
  const locks = path.join(dir, "locks");
  fs.mkdirSync(bin);
  fs.mkdirSync(locks);
  if (red)
    fs.writeFileSync(path.join(locks, "main-red.json"), JSON.stringify(red));
  const log = path.join(dir, "log.jsonl");
  if (redOnFetch) {
    // A fake git whose fetch is the moment main turns red.
    const real = spawnSync("sh", ["-c", "command -v git"], {
      encoding: "utf8",
    }).stdout.trim();
    fs.writeFileSync(
      path.join(bin, "git"),
      `#!/bin/sh\nif [ "$1" = fetch ]; then printf '%s' '${JSON.stringify(redOnFetch)}' > ${JSON.stringify(path.join(locks, "main-red.json"))}; exit 0; fi\nexec ${real} "$@"\n`,
      { mode: 0o755 },
    );
  }
  const view = {
    number: 801,
    state: "OPEN",
    baseRefName: "main",
    headRefOid: prHead,
    comments: comments.map((body, i) => ({
      body,
      createdAt: `2026-12-09T20:0${i}:00Z`,
    })),
  };
  fs.writeFileSync(
    path.join(bin, "gh"),
    `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(args) + "\\n");
if (args[0] === "pr" && args[1] === "view") { console.log(${JSON.stringify(JSON.stringify(view))}); process.exit(0); }
if (args[0] === "pr" && args[1] === "merge") process.exit(${mergeFails ? 1 : 0});
process.exit(1);
`,
    { mode: 0o755 },
  );
  const runner = path.join(dir, "runner.mjs");
  const started = path.join(dir, "runner-started");
  fs.writeFileSync(
    runner,
    `import fs from "node:fs";\nfs.writeFileSync(${JSON.stringify(started)}, "");\n`,
  );
  const run = (args = ["801"]) => {
    const r = spawnSync(process.execPath, [script, ...args], {
      cwd,
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${bin}${path.delimiter}${process.env.PATH}`,
        HUM_LOCK_DIR: locks,
        HUM_MAIN_GATE_RUNNER: runner,
      },
    });
    return { ...r, output: `${r.stdout}${r.stderr}` };
  };
  const calls = () =>
    fs.existsSync(log)
      ? fs
          .readFileSync(log, "utf8")
          .split("\n")
          .filter(Boolean)
          .map((l) => JSON.parse(l))
      : [];
  const merged = () => calls().filter((a) => a[1] === "merge");
  const waitStarted = () => {
    const until = Date.now() + 5000;
    while (!fs.existsSync(started) && Date.now() < until) {
      spawnSync(process.execPath, ["-e", "setTimeout(() => {}, 50)"]);
    }
    return fs.existsSync(started);
  };
  return { run, merged, started: () => fs.existsSync(started), waitStarted };
}

test("a PR with a Gate PASS and a PASS verdict on its head merges at that head and starts the main gate", (t) => {
  const s = setup(t);
  const r = s.run();
  assert.equal(r.status, 0, r.output);
  assert.deepEqual(s.merged(), [
    ["pr", "merge", "801", "--squash", "--match-head-commit", head],
  ]);
  assert.ok(s.waitStarted(), "the batched main gate runner starts");
});

test("no Gate PASS on the head: refused, nothing merged", (t) => {
  const old =
    "**Gate PASS** · `1111111111111111111111111111111111111111` · full: ran it. Exit 0.";
  for (const comments of [[verdictPass], [old, verdictPass]]) {
    const s = setup(t, { comments });
    const r = s.run();
    assert.equal(r.status, 1, r.output);
    assert.match(r.output, /Gate PASS/);
    assert.deepEqual(s.merged(), []);
    assert.ok(!s.started());
  }
  const failed = `**Gate FAIL** · \`${head}\` · full: pnpm test exited 1`;
  const s = setup(t, { comments: [gatePass, verdictPass, failed] });
  assert.equal(s.run().status, 1);
  assert.deepEqual(s.merged(), []);
});

test("no PASS verdict on the head, or a later FAIL: refused", (t) => {
  for (const comments of [
    [gatePass],
    [gatePass, verdictPass, `FAIL · ${head.slice(0, 7)} · gpt-6.2-sol medium`],
  ]) {
    const s = setup(t, { comments });
    const r = s.run();
    assert.equal(r.status, 1, r.output);
    assert.match(r.output, /verdict/i);
    assert.deepEqual(s.merged(), []);
  }
});

test("a wording-only head with a Gate PASS merges without a verifier", (t) => {
  const s = setup(t, {
    comments: [`Wording-only · ${head.slice(0, 7)}: two labels`, gatePass],
  });
  const r = s.run();
  assert.equal(r.status, 0, r.output);
  assert.equal(s.merged().length, 1);
});

test("a red main refuses every merge that isn't marked as its fix", (t) => {
  const red = {
    sha: redSha,
    culprit: { sha: "577945103ccbd6ac80cabe8a422c6129dd973e5c", pr: 790 },
  };
  const s = setup(t, { red });
  const r = s.run();
  assert.equal(r.status, 1, r.output);
  assert.match(r.output, /main is red/i);
  assert.match(r.output, new RegExp(`Fix for red · ${redSha}`));
  assert.match(r.output, /#790/);
  assert.deepEqual(s.merged(), []);

  const other = setup(t, {
    red,
    comments: [
      gatePass,
      verdictPass,
      "Fix for red · 577945103ccbd6ac80cabe8a422c6129dd973e5c",
    ],
  });
  assert.equal(other.run().status, 1);
  assert.deepEqual(other.merged(), []);
});

test("the fix for red merges once it names the red main and has both PASSes", (t) => {
  const red = { sha: redSha, culprit: null };
  const s = setup(t, {
    red,
    comments: [
      `Fix for red · ${redSha.slice(0, 7)}: restores the seed`,
      gatePass,
      verdictPass,
    ],
  });
  const r = s.run();
  assert.equal(r.status, 0, r.output);
  assert.equal(s.merged().length, 1);

  const unverified = setup(t, {
    red,
    comments: [`Fix for red · ${redSha}`, gatePass],
  });
  assert.equal(unverified.run().status, 1);
  assert.deepEqual(unverified.merged(), []);
});

test("a failed gh merge exits 1 and starts no main gate", (t) => {
  const s = setup(t, { mergeFails: true });
  const r = s.run();
  assert.equal(r.status, 1, r.output);
  assert.ok(!s.started());
});

test("bad arguments print usage and exit 2", (t) => {
  const s = setup(t);
  for (const args of [[], ["abc"], ["801", "802"]]) {
    const r = s.run(args);
    assert.equal(r.status, 2, r.output);
    assert.match(r.output, /usage/);
  }
});

test("a wording-only mark doesn't let a fix for red skip the verifier", (t) => {
  const s = setup(t, {
    red: { sha: redSha, culprit: null },
    comments: [
      `Fix for red · ${redSha}`,
      `Wording-only · ${head.slice(0, 7)}`,
      gatePass,
    ],
  });
  const r = s.run();
  assert.equal(r.status, 1, r.output);
  assert.match(r.output, /verdict/i);
  assert.deepEqual(s.merged(), []);
});

test("a verdict on a patch-equal commit before a rebase still counts at merge", (t) => {
  // A real repo: the verdict names A; the head is A's patch rebased onto a
  // newer main. merge.mjs reads patch ids where it runs.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-merge-repo-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const git = (...a) => {
    const r = spawnSync("git", a, { cwd: dir, encoding: "utf8" });
    if (r.status !== 0) throw new Error(r.stderr);
    return r.stdout.trim();
  };
  git("init", "-q", "-b", "main");
  git("config", "user.email", "t@example.com");
  git("config", "user.name", "t");
  git("config", "commit.gpgsign", "false");
  const commit = (file, text, msg) => {
    fs.writeFileSync(path.join(dir, file), text);
    git("add", "-A");
    git("commit", "-q", "-m", msg);
    return git("rev-parse", "HEAD");
  };
  const base = commit("base.txt", "base\n", "base");
  const verified = commit("feature.txt", "feature\n", "feature");
  git("checkout", "-q", "--detach", base);
  const newMain = commit("other.txt", "other\n", "other merge");
  git("update-ref", "refs/remotes/origin/main", newMain);
  const rebased = commit("feature.txt", "feature\n", "feature");
  const verdict = `PASS · ${verified.slice(0, 8)} · gpt-6.2-sol medium (Codex credits)`;
  const gate = `**Gate PASS** · \`${rebased}\` · full: ran it. Exit 0.`;
  const s = setup(t, { comments: [verdict, gate], cwd: dir, head: rebased });
  const r = s.run();
  assert.equal(r.status, 0, r.output);
  assert.equal(s.merged().length, 1);
  assert.equal(s.merged()[0].at(-1), rebased);
});

test("main turning red while merge.mjs checks is caught before the merge", (t) => {
  const s = setup(t, { redOnFetch: { sha: redSha, culprit: null } });
  const r = s.run();
  assert.equal(r.status, 1, r.output);
  assert.match(r.output, /main is red/i);
  assert.deepEqual(s.merged(), []);
});
