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
const mainSha = "c4b0672d52ab06108fa28355d799f6d035332d21";
const oldSha = "577945103ccbd6ac80cabe8a422c6129dd973e5c";

function freshRoot(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hum-lock-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const bin = path.join(root, "bin");
  fs.mkdirSync(bin);
  fs.writeFileSync(
    path.join(bin, "fake-tool.mjs"),
    `
    import fs from "node:fs";
    import path from "node:path";
    const args = process.argv.slice(2);
    const [command] = args;
    const pages = (rows) => console.log(JSON.stringify(args.includes("--slurp") ? [rows] : rows));
    switch (path.basename(command)) {
      case "git": {
        const moved = path.join(process.env.HUM_LOCK_DIR, "main-moved");
        const sha = fs.existsSync(moved) ? "${oldSha}" : "${mainSha}";
        if (process.env.TEST_MAIN_MOVES === "1") {
          fs.writeFileSync(moved, "");
        }
        console.log(sha + "\\trefs/heads/main");
        break;
      }
      case "gh":
        if (process.env.TEST_GH_DOWN === "1") process.exit(1);
        if (args.some((arg) => arg.includes("/commits/"))) {
          pages([{
            number: 585,
            base: { ref: "main" },
            merged_at: "2026-12-09T01:54:25Z",
            merge_commit_sha: process.env.TEST_MERGE_SHA ?? "${mainSha}",
          }]);
        } else {
          const receipt = process.env.TEST_RECEIPT ?? "${mainSha}";
          pages(receipt ? [{
            body: process.env.TEST_RECEIPT_BODY ??
              "**Post-merge main gate PASS** · \`" + receipt + "\` (main after #585).",
          }] : []);
        }
        break;
      case "slot":
        if (process.env.TEST_MAIN_MOVES_IN_SLOT_CHECK === "1") {
          const checked = path.join(process.env.HUM_LOCK_DIR, "slots-checked");
          if (fs.existsSync(checked)) {
            fs.writeFileSync(path.join(process.env.HUM_LOCK_DIR, "main-moved"), "");
          }
          fs.writeFileSync(checked, "");
        }
        console.log("load 10 (limit 0) · free memory 43% (minimum 25%)");
        console.log(process.env.TEST_SLOTS ?? "no slots held");
        // The real status command exits 1 whenever a slot is held.
        process.exitCode = process.env.TEST_SLOTS ? 1 : 0;
        break;
    }
  `,
  );
  for (const tool of ["git", "gh", "slot"]) {
    fs.writeFileSync(
      path.join(bin, tool),
      '#!/bin/sh\nexec node "$(dirname "$0")/fake-tool.mjs" "$0" "$@"\n',
      { mode: 0o755 },
    );
  }
  return root;
}

function run(root, args, overrides) {
  return new Promise((resolve) => {
    const bin = path.join(root, "bin");
    const child = spawn(process.execPath, [script, ...args], {
      env: {
        ...process.env,
        PATH: `${bin}${path.delimiter}${process.env.PATH}`,
        HUM_LOCK_DIR: root,
        HUM_LOCK_POLL_MS: "50",
        HUM_SLOT_COMMAND: path.join(bin, "slot"),
        ...overrides,
      },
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

const readHolder = (root, name = "merge") =>
  JSON.parse(fs.readFileSync(path.join(root, name, "holder.json"), "utf8"));

test("an active main gate blocks acquire and wait, even with the exact SHA", async (t) => {
  const root = freshRoot(t);
  for (const verb of ["acquire", "wait"]) {
    for (const flags of [[], ["--main-gated", mainSha]]) {
      const args = [verb, "merge", "A", ...flags];
      if (verb === "wait") args.push("--timeout-min", "0");
      const result = await run(root, args, {
        TEST_SLOTS: "heavy.1  pid 124  since 8:00 PM  hum main gate post-#585",
      });
      assert.notEqual(result.code, 0);
      assert.match(result.stdout, /main gate/i);
      assert.equal(fs.existsSync(path.join(root, "merge")), false);
    }
  }
});

test("missing and wrong-head receipts leave the merge lock free", async (t) => {
  const root = freshRoot(t);
  for (const overrides of [
    { TEST_RECEIPT: "" },
    { TEST_RECEIPT: oldSha },
    { TEST_MERGE_SHA: oldSha },
    {
      TEST_RECEIPT_BODY: `Post-merge main gate FAIL ${mainSha}\nPrevious: Post-merge main gate PASS ${mainSha}`,
    },
    { TEST_GH_DOWN: "1" },
  ]) {
    const result = await run(root, ["acquire", "merge", "A"], overrides);
    assert.notEqual(result.code, 0, JSON.stringify(overrides));
    assert.match(result.stdout, /main/i);
    assert.equal(fs.existsSync(path.join(root, "merge")), false);
  }
});

test("acquire accepts the exact main SHA by receipt or explicit confirmation", async (t) => {
  const root = freshRoot(t);
  const unrelated = {
    TEST_SLOTS: "medium.1  pid 123  since 8:00 PM  hum PR gate",
  };
  assert.equal((await run(root, ["acquire", "merge", "A"], unrelated)).code, 0);
  await run(root, ["release", "merge", "A"]);
  const noReceipt = { TEST_RECEIPT: "" };
  const stale = await run(
    root,
    ["acquire", "merge", "A", "--main-gated", oldSha],
    noReceipt,
  );
  assert.notEqual(stale.code, 0);
  assert.equal(fs.existsSync(path.join(root, "merge")), false);
  const confirmed = await run(
    root,
    ["acquire", "merge", "A", "--main-gated", mainSha],
    noReceipt,
  );
  assert.equal(confirmed.code, 0, confirmed.stdout);
});

test("a moving main invalidates an otherwise matching receipt", async (t) => {
  const root = freshRoot(t);
  const result = await run(root, ["acquire", "merge", "A"], {
    TEST_MAIN_MOVES: "1",
  });
  assert.notEqual(result.code, 0);
  assert.match(result.stdout, /origin\/main changed/);
  assert.equal(fs.existsSync(path.join(root, "merge")), false);
});

test("a head change during the final slot check blocks both merge commands", async (t) => {
  for (const verb of ["acquire", "wait"]) {
    for (const flags of [[], ["--main-gated", mainSha]]) {
      const root = freshRoot(t);
      const result = await run(root, [verb, "merge", "A", ...flags], {
        TEST_MAIN_MOVES_IN_SLOT_CHECK: "1",
      });
      assert.notEqual(result.code, 0);
      assert.match(result.stdout, /origin\/main changed/);
      assert.equal(fs.existsSync(path.join(root, "merge")), false);
    }
  }
});

function writeLock(root, record) {
  fs.mkdirSync(path.join(root, "merge"), { recursive: true });
  fs.writeFileSync(
    path.join(root, "merge", "holder.json"),
    JSON.stringify(record),
  );
}

function deadPid() {
  const { pid } = spawnSync(process.execPath, ["-e", ""]);
  return pid;
}

test("of eight racing acquires exactly one wins", async (t) => {
  const root = freshRoot(t);
  const holders = Array.from({ length: 8 }, (_, i) => `task-${i}`);
  const results = await Promise.all(
    holders.map((holder) => run(root, ["acquire", "merge", holder])),
  );
  const winners = holders.filter((_, i) => results[i].code === 0);
  assert.equal(winners.length, 1);
  assert.deepEqual(results.map((r) => r.code).sort(), [0, 1, 1, 1, 1, 1, 1, 1]);
  assert.equal(readHolder(root).holder, winners[0]);
});

test("a second holder is busy, times out waiting, then gets the lock on release", async (t) => {
  const root = freshRoot(t);
  assert.equal((await run(root, ["acquire", "merge", "A"])).code, 0);
  const busy = await run(root, ["acquire", "merge", "B"]);
  assert.equal(busy.code, 1);
  assert.match(busy.stdout, /held by A/);
  const timedOut = await run(root, [
    "wait",
    "merge",
    "B",
    "--timeout-min",
    "0.02",
  ]);
  assert.equal(timedOut.code, 3);
  assert.equal(readHolder(root).holder, "A");

  const waiting = run(root, ["wait", "merge", "B", "--timeout-min", "1"]);
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal((await run(root, ["release", "merge", "A"])).code, 0);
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
    // block every merge for staleMin.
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
  for (const { why, pid, at, host: lockHost, code } of cases) {
    const root = freshRoot(t);
    writeLock(root, {
      holder: "A",
      pid,
      host: lockHost,
      acquiredAt: at.toISOString(),
    });
    const result = await run(root, ["acquire", "merge", "B"]);
    assert.equal(result.code, code, why);
    assert.equal(readHolder(root).holder, code === 0 ? "B" : "A", why);
    if (code === 0) assert.match(result.stdout, /broke stale lock.*held by A/);
  }
});

test("status marks a fresh dead holder breakable and wait takes it at once", async (t) => {
  const root = freshRoot(t);
  writeLock(root, {
    holder: "builder-720",
    pid: deadPid(),
    host: os.hostname(),
    acquiredAt: new Date().toISOString(),
  });
  const status = await run(root, ["status", "--json"]);
  assert.equal(JSON.parse(status.stdout)[0].stale, true);
  const got = await run(root, ["wait", "merge", "B", "--timeout-min", "0"]);
  assert.equal(got.code, 0, got.stdout);
  assert.match(got.stdout, /broke stale lock.*held by builder-720/);
  assert.equal(readHolder(root).holder, "B");
});

test("a bare lock directory is broken once its mtime is past staleMin", async (t) => {
  const old = freshRoot(t);
  fs.mkdirSync(path.join(old, "merge"));
  fs.utimesSync(path.join(old, "merge"), hoursAgo(2), hoursAgo(2));
  const broken = await run(old, ["acquire", "merge", "B"]);
  assert.equal(broken.code, 0);
  assert.match(broken.stdout, /unknown holder/);
  assert.equal(readHolder(old).holder, "B");

  const fresh = freshRoot(t);
  fs.mkdirSync(path.join(fresh, "merge"));
  const busy = await run(fresh, ["acquire", "merge", "B"]);
  assert.equal(busy.code, 1);
  assert.match(busy.stdout, /held by unknown holder/);
  assert.equal(fs.existsSync(path.join(fresh, "merge", "holder.json")), false);
});

test("a release by another holder is refused and the lock stays", async (t) => {
  const root = freshRoot(t);
  await run(root, ["acquire", "merge", "A"]);
  const refused = await run(root, ["release", "merge", "B"]);
  assert.equal(refused.code, 2);
  assert.match(refused.stdout, /held by A/);
  assert.match((await run(root, ["status"])).stdout, /merge: held by A/);

  const absent = await run(root, ["release", "device", "B"]);
  assert.equal(absent.code, 0);
  assert.match(absent.stdout, /not held/);
});

test("status shows free locks, holder details and matching JSON", async (t) => {
  const root = freshRoot(t);
  const free = await run(root, ["status"]);
  assert.equal(free.code, 0);
  assert.equal(free.stdout, "merge: free\ndevice: free\n");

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
  assert.match(held.stdout, /^merge: free$/m);

  const json = JSON.parse((await run(root, ["status", "--json"])).stdout);
  const record = readHolder(root, "device");
  assert.deepEqual(json[0], { name: "merge", state: "free", staleMin: 90 });
  assert.deepEqual(json[1], {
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
});

test("the same holder acquiring again succeeds and refreshes acquiredAt", async (t) => {
  const root = freshRoot(t);
  writeLock(root, {
    holder: "A",
    pid: process.pid,
    host: os.hostname(),
    acquiredAt: hoursAgo(1).toISOString(),
  });
  const again = await run(root, ["acquire", "merge", "A"]);
  assert.equal(again.code, 0);
  const age = Date.now() - Date.parse(readHolder(root).acquiredAt);
  assert.ok(age < 60_000, `acquiredAt refreshed, ${age}ms old`);
});

test("a holder cannot refresh the merge lock if main becomes ungated", async (t) => {
  const root = freshRoot(t);
  assert.equal((await run(root, ["acquire", "merge", "A"])).code, 0);
  const original = readHolder(root);
  const refused = await run(root, ["acquire", "merge", "A"], {
    TEST_RECEIPT: "",
  });
  assert.notEqual(refused.code, 0);
  assert.match(refused.stdout, /Post-merge main gate PASS/);
  assert.deepEqual(readHolder(root), original);
});

test("bad arguments print usage and exit 2", async (t) => {
  const root = freshRoot(t);
  for (const args of [
    [],
    ["acquire", "deploy", "A"],
    ["acquire", "merge"],
    ["acquire", "merge", ""],
    ["acquire", "merge", "A", "--pid", "x"],
    ["wait", "merge", "A", "--timeout-min"],
  ]) {
    const result = await run(root, args);
    assert.equal(result.code, 2, args.join(" "));
    assert.match(result.stdout, /usage:/);
  }
});
