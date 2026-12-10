// Runs scripts/hum-lock.mjs as a child process against a fresh lock root per test.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "hum-lock.mjs",
);
const hoursAgo = (hours) => new Date(Date.now() - hours * 3_600_000);

function freshRoot(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hum-lock-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

function run(root, args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [script, ...args], {
      env: { ...process.env, HUM_LOCK_DIR: root, HUM_LOCK_POLL_MS: "50" },
    });
    let stdout = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stdout += chunk;
    });
    child.on("close", (code) => resolve({ code, stdout }));
  });
}

const readHolder = (root, name = "device") =>
  JSON.parse(fs.readFileSync(path.join(root, name, "holder.json"), "utf8"));

function writeLock(root, record, name = "device") {
  fs.mkdirSync(path.join(root, name), { recursive: true });
  fs.writeFileSync(
    path.join(root, name, "holder.json"),
    JSON.stringify(record),
  );
}

function deadPid() {
  const { pid } = spawnSync(process.execPath, ["-e", ""]);
  return pid;
}

test("there is no merge lock: merging goes through scripts/merge.mjs", async (t) => {
  const root = freshRoot(t);
  for (const args of [
    ["acquire", "merge", "A"],
    ["wait", "merge", "A", "--timeout-min", "0"],
    ["release", "merge", "A"],
    ["acquire", "device", "A", "--main-gated", "c".repeat(40)],
    ["acquire", "device", "A", "--fix-red", "c".repeat(40), "--pr", "790"],
  ]) {
    const result = await run(root, args);
    assert.equal(result.code, 2, args.join(" "));
    assert.match(result.stdout, /usage:/);
    assert.equal(fs.existsSync(path.join(root, "merge")), false);
  }
});

test("of eight racing acquires exactly one wins", async (t) => {
  const root = freshRoot(t);
  const holders = Array.from({ length: 8 }, (_, i) => `task-${i}`);
  const results = await Promise.all(
    holders.map((holder) => run(root, ["acquire", "device", holder])),
  );
  const winners = holders.filter((_, i) => results[i].code === 0);
  assert.equal(winners.length, 1);
  assert.deepEqual(results.map((r) => r.code).sort(), [0, 1, 1, 1, 1, 1, 1, 1]);
  assert.equal(readHolder(root).holder, winners[0]);
});

test("a second holder is busy, times out waiting, then gets the lock on release", async (t) => {
  const root = freshRoot(t);
  assert.equal((await run(root, ["acquire", "device", "A"])).code, 0);
  const busy = await run(root, ["acquire", "device", "B"]);
  assert.equal(busy.code, 1);
  assert.match(busy.stdout, /held by A/);
  const timedOut = await run(root, [
    "wait",
    "device",
    "B",
    "--timeout-min",
    "0.02",
  ]);
  assert.equal(timedOut.code, 3);
  assert.equal(readHolder(root).holder, "A");

  const waiting = run(root, ["wait", "device", "B", "--timeout-min", "1"]);
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal((await run(root, ["release", "device", "A"])).code, 0);
  const got = await waiting;
  assert.equal(got.code, 0);
  assert.match(got.stdout, /waiting/);
  assert.match(got.stdout, /acquired by B/);
  assert.equal(readHolder(root).holder, "B");
});

test("a lock is broken when its pid is gone on this host, at any age", async (t) => {
  const host = os.hostname();
  const cases = [
    { why: "old, dead pid", pid: deadPid(), at: hoursAgo(2), host, code: 0 },
    { why: "old, live pid", pid: process.pid, at: hoursAgo(2), host, code: 1 },
    { why: "fresh, live pid", pid: process.pid, at: new Date(), host, code: 1 },
    // A holder that died without releasing (builder-720, 2026-12-09) must not
    // block the lock for staleMin.
    { why: "fresh, dead pid", pid: deadPid(), at: new Date(), host, code: 0 },
    {
      why: "fresh, dead pid, other host",
      pid: deadPid(),
      at: new Date(),
      host: "other-host.invalid",
      code: 1,
    },
    {
      why: "old, dead pid, other host",
      pid: deadPid(),
      at: hoursAgo(2),
      host: "other-host.invalid",
      code: 1,
    },
  ];
  for (const name of ["device", "main-gate"]) {
    for (const { why, pid, at, host: lockHost, code } of cases) {
      const root = freshRoot(t);
      writeLock(
        root,
        { holder: "A", pid, host: lockHost, acquiredAt: at.toISOString() },
        name,
      );
      const result = await run(root, ["acquire", name, "B"]);
      assert.equal(result.code, code, `${name}: ${why}`);
      assert.equal(readHolder(root, name).holder, code === 0 ? "B" : "A", why);
      if (code === 0)
        assert.match(result.stdout, /broke stale lock.*held by A/);
    }
  }
});

test("status marks a fresh dead holder breakable and wait takes it at once", async (t) => {
  const root = freshRoot(t);
  writeLock(root, {
    holder: "verify-hum-720",
    pid: deadPid(),
    host: os.hostname(),
    acquiredAt: new Date().toISOString(),
  });
  const status = await run(root, ["status", "--json"]);
  assert.equal(JSON.parse(status.stdout)[0].stale, true);
  const got = await run(root, ["wait", "device", "B", "--timeout-min", "0"]);
  assert.equal(got.code, 0, got.stdout);
  assert.match(got.stdout, /broke stale lock.*held by verify-hum-720/);
  assert.equal(readHolder(root).holder, "B");
});

test("a bare lock directory is broken once its mtime is past staleMin", async (t) => {
  const old = freshRoot(t);
  fs.mkdirSync(path.join(old, "device"));
  fs.utimesSync(path.join(old, "device"), hoursAgo(2), hoursAgo(2));
  const broken = await run(old, ["acquire", "device", "B"]);
  assert.equal(broken.code, 0);
  assert.match(broken.stdout, /unknown holder/);
  assert.equal(readHolder(old).holder, "B");

  const fresh = freshRoot(t);
  fs.mkdirSync(path.join(fresh, "device"));
  const busy = await run(fresh, ["acquire", "device", "B"]);
  assert.equal(busy.code, 1);
  assert.match(busy.stdout, /held by unknown holder/);
  assert.equal(fs.existsSync(path.join(fresh, "device", "holder.json")), false);
});

test("a release by another holder is refused and the lock stays", async (t) => {
  const root = freshRoot(t);
  await run(root, ["acquire", "device", "A"]);
  const refused = await run(root, ["release", "device", "B"]);
  assert.equal(refused.code, 2);
  assert.match(refused.stdout, /held by A/);
  assert.match((await run(root, ["status"])).stdout, /device: held by A/);

  const absent = await run(root, ["release", "main-gate", "B"]);
  assert.equal(absent.code, 0);
  assert.match(absent.stdout, /not held/);
});

test("status shows free locks, holder details and matching JSON", async (t) => {
  const root = freshRoot(t);
  const free = await run(root, ["status"]);
  assert.equal(free.code, 0);
  assert.equal(free.stdout, "device: free\nmain-gate: free\n");

  // A live pid: a dead one would be breakable at once.
  await run(root, [
    "acquire",
    "device",
    "hum#301 device run",
    "--pid",
    String(process.pid),
  ]);
  const held = await run(root, ["status"]);
  assert.match(
    held.stdout,
    new RegExp(
      `device: held by hum#301 device run \\(pid ${process.pid} on ${os.hostname().replace(/\./g, "\\.")}\\) since \\S+, 0m, stale after 60m`,
    ),
  );
  assert.match(held.stdout, /^main-gate: free$/m);

  const json = JSON.parse((await run(root, ["status", "--json"])).stdout);
  const record = readHolder(root, "device");
  assert.deepEqual(json[0], {
    name: "device",
    state: "held",
    holder: "hum#301 device run",
    pid: process.pid,
    host: os.hostname(),
    acquiredAt: record.acquiredAt,
    ageMin: 0,
    staleMin: 60,
    stale: false,
  });
  assert.deepEqual(json[1], {
    name: "main-gate",
    state: "free",
    staleMin: 180,
  });
});

test("the same holder acquiring again succeeds and refreshes acquiredAt", async (t) => {
  const root = freshRoot(t);
  writeLock(root, {
    holder: "A",
    pid: process.pid,
    host: os.hostname(),
    acquiredAt: hoursAgo(1).toISOString(),
  });
  const again = await run(root, ["acquire", "device", "A"]);
  assert.equal(again.code, 0);
  assert.match(again.stdout, /already held by A, refreshed/);
  const age = Date.now() - Date.parse(readHolder(root).acquiredAt);
  assert.ok(age < 60_000, `acquiredAt refreshed, ${age}ms old`);
});

test("bad arguments print usage and exit 2", async (t) => {
  const root = freshRoot(t);
  for (const args of [
    [],
    ["acquire", "deploy", "A"],
    ["acquire", "device"],
    ["acquire", "device", ""],
    ["acquire", "device", "A", "--pid", "x"],
    ["wait", "device", "A", "--timeout-min"],
    ["acquire", "device", "A", "--timeout-min", "1"],
    ["release", "device", "A", "--pid", "1"],
    ["status", "extra"],
    ["acquire", "device", "A", "--json"],
  ]) {
    const result = await run(root, args);
    assert.equal(result.code, 2, args.join(" "));
    assert.match(result.stdout, /usage:/);
  }
});
