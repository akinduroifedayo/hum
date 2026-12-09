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
const prHead = "9d1e2f30a4b5c6d7e8f90a1b2c3d4e5f60718293";
const newHead = "e0f1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3";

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
        if (args.includes("rev-parse")) {
          // Only the script's own checkout counts.
          if (args[args.indexOf("-C") + 1] !== process.env.TEST_SCRIPT_DIR) process.exit(128);
          const switched = fs.existsSync(path.join(process.env.HUM_LOCK_DIR, "checkout-moved"));
          console.log(switched ? "${oldSha}" : process.env.TEST_CHECKOUT_SHA ?? "${mainSha}");
          break;
        }
        if (process.env.TEST_MAIN_DOWN === "1") process.exit(1);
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
        const endpoint = args.find((arg) => arg.startsWith("repos/"));
        const pull = endpoint.match(/\\/pulls\\/(\\d+)$/);
        if (endpoint.includes("/commits/")) {
          pages([{
            number: 585,
            base: { ref: "main" },
            merged_at: "2026-12-09T01:54:25Z",
            merge_commit_sha: process.env.TEST_MERGE_SHA ?? "${mainSha}",
          }]);
        } else if (pull) {
          console.log(JSON.stringify({
            number: Number(pull[1]),
            state: process.env.TEST_PR_STATE ?? "open",
            base: { ref: "main" },
            head: {
              sha: fs.existsSync(path.join(process.env.HUM_LOCK_DIR, "pr-head-moved"))
                ? "${newHead}"
                : "${prHead}",
            },
          }));
        } else if (!endpoint.includes("/issues/585/")) {
          pages(JSON.parse(process.env.TEST_PR_COMMENTS ?? "null") ?? [
            { body: "**Gate PASS** · \`${prHead}\` · full: ran it. Exit 0." },
            { body: "PASS · ${prHead.slice(0, 7)} · claude-opus-5-5" },
          ]);
        } else {
          const receipt = process.env.TEST_RECEIPT ?? "${mainSha}";
          pages(receipt ? [{
            body: process.env.TEST_RECEIPT_BODY ??
              "**Post-merge main gate PASS** · \`" + receipt + "\` (main after #585).",
          }] : []);
        }
        break;
      case "slot":
        // What changes outside during the final slot check: a marker the other
        // fakes read, or lock-released (another process frees the merge lock).
        const does = process.env.TEST_SLOT_CHECK_DOES ??
          (process.env.TEST_MAIN_MOVES_IN_SLOT_CHECK === "1" ? "main-moved" : null);
        if (does) {
          const checked = path.join(process.env.HUM_LOCK_DIR, "slots-checked");
          if (fs.existsSync(checked)) {
            if (does === "lock-released") {
              fs.rmSync(path.join(process.env.HUM_LOCK_DIR, "merge"), { recursive: true });
            } else {
              fs.writeFileSync(path.join(process.env.HUM_LOCK_DIR, does), "");
            }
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
        TEST_SCRIPT_DIR: path.dirname(script),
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

// main went red: the PR that fixes it can't wait for a PASS receipt (#755).
const red = {
  TEST_RECEIPT_BODY: `**Post-merge main gate FAILED** · \`${mainSha}\` · see the gate log.`,
};
const fixRed = (pr, failed = mainSha) => [
  "acquire",
  "merge",
  `builder-${pr}`,
  "--fix-red",
  failed,
  "--pr",
  String(pr),
];
const claimFile = (root, sha = mainSha) =>
  path.join(root, `fix-red-${sha}.json`);
const prComments = (...bodies) =>
  JSON.stringify(bodies.map((body) => ({ body })));
const gatePass = (sha) => `**Gate PASS** · \`${sha}\` · full: ran it. Exit 0.`;

test("a fix-for-red merge is allowed on a FAIL receipt and recorded", async (t) => {
  const root = freshRoot(t);
  const got = await run(root, fixRed(790), red);
  assert.equal(got.code, 0, got.stdout);
  assert.match(
    got.stdout,
    /merge: acquired by builder-790 \(fix-for-red of c4b0672, PR #790 at 9d1e2f3\)/,
  );
  const authorized = { failedSha: mainSha, pr: 790, head: prHead };
  assert.deepEqual(readHolder(root).fixRed, authorized);
  assert.equal(JSON.parse(fs.readFileSync(claimFile(root), "utf8")).pr, 790);
  const status = await run(root, ["status"]);
  assert.match(
    status.stdout,
    /merge: held by builder-790.*fix-for-red of c4b0672, PR #790 at 9d1e2f3/,
  );
  const json = JSON.parse((await run(root, ["status", "--json"])).stdout);
  assert.deepEqual(json[0].fixRed, authorized);

  // The plain FAIL shape, without bold or backticks, counts too.
  await run(root, ["release", "merge", "builder-790"]);
  const plain = await run(root, fixRed(790), {
    TEST_RECEIPT_BODY: `Post-merge main gate FAIL ${mainSha}`,
  });
  assert.equal(plain.code, 0, plain.stdout);
});

test("fix-for-red is refused without a FAIL receipt or on a stale SHA", async (t) => {
  const root = freshRoot(t);
  for (const [args, overrides, why] of [
    [fixRed(790), {}, "PASS receipt only"],
    [fixRed(790), { TEST_RECEIPT: "" }, "no receipt"],
    [fixRed(790), { ...red, TEST_MERGE_SHA: oldSha }, "FAIL on another PR"],
    [fixRed(790, oldSha), red, "failed SHA is not origin/main"],
    [
      fixRed(790),
      { TEST_RECEIPT_BODY: `**Post-merge main gate FAILED** · \`${oldSha}\`` },
      "FAIL names another SHA",
    ],
  ]) {
    const result = await run(root, args, overrides);
    assert.equal(result.code, 1, `${why}: ${result.stdout}`);
    assert.match(result.stdout, /merge lock refused/, why);
    assert.equal(fs.existsSync(path.join(root, "merge")), false, why);
    assert.equal(fs.existsSync(claimFile(root)), false, why);
    assert.equal(fs.existsSync(claimFile(root, oldSha)), false, why);
  }
});

test("fix-for-red is refused without a PR gate PASS on the PR's head", async (t) => {
  const root = freshRoot(t);
  const verifierPass = `PASS · ${prHead.slice(0, 7)} · claude-opus-5-5`;
  for (const [comments, why] of [
    [prComments(verifierPass), "no gate PASS"],
    [prComments(gatePass(oldSha), verifierPass), "gate PASS on an older head"],
    [
      prComments(
        `**Gate FAIL** · \`${prHead}\` · full: pnpm test`,
        verifierPass,
      ),
      "gate FAIL",
    ],
  ]) {
    const result = await run(root, fixRed(790), {
      ...red,
      TEST_PR_COMMENTS: comments,
    });
    assert.equal(result.code, 1, `${why}: ${result.stdout}`);
    assert.match(result.stdout, /Gate PASS/, why);
    assert.equal(fs.existsSync(path.join(root, "merge")), false, why);
    assert.equal(fs.existsSync(claimFile(root)), false, why);
  }
  const closed = await run(root, fixRed(790), {
    ...red,
    TEST_PR_STATE: "closed",
  });
  assert.equal(closed.code, 1, closed.stdout);
  assert.equal(fs.existsSync(claimFile(root)), false);
});

test("fix-for-red is refused without an independent PASS on the PR's head", async (t) => {
  const root = freshRoot(t);
  const gate = gatePass(prHead);
  for (const [comments, why] of [
    [prComments(gate), "no verdict"],
    [prComments(gate, `PASS · ${oldSha.slice(0, 7)}`), "PASS on an older head"],
    [prComments(gate, `FAIL · ${prHead.slice(0, 7)}`), "FAIL at the head"],
    [
      prComments(
        gate,
        `PASS · ${prHead.slice(0, 7)}`,
        `FAIL · ${prHead.slice(0, 7)} · found a regression`,
      ),
      "latest verdict at the head is FAIL",
    ],
  ]) {
    const result = await run(root, fixRed(790), {
      ...red,
      TEST_PR_COMMENTS: comments,
    });
    assert.equal(result.code, 1, `${why}: ${result.stdout}`);
    assert.match(result.stdout, /independent PASS/, why);
    assert.equal(fs.existsSync(path.join(root, "merge")), false, why);
    assert.equal(fs.existsSync(claimFile(root)), false, why);
  }
});

test("one fix-for-red merge per failed SHA; the same PR may retry", async (t) => {
  const root = freshRoot(t);
  // A release that can't read main keeps the claim, as if it merged.
  const mainDown = { TEST_MAIN_DOWN: "1" };
  assert.equal((await run(root, fixRed(790), red)).code, 0);
  await run(root, ["release", "merge", "builder-790"], mainDown);

  const retry = await run(root, fixRed(790), red);
  assert.equal(retry.code, 0, retry.stdout);
  await run(root, ["release", "merge", "builder-790"], mainDown);

  const second = await run(root, fixRed(791), red);
  assert.equal(second.code, 1, second.stdout);
  assert.match(second.stdout, /PR #790/);
  assert.equal(fs.existsSync(path.join(root, "merge")), false);
  assert.equal(JSON.parse(fs.readFileSync(claimFile(root), "utf8")).pr, 790);
});

test("a fix-for-red claim is given back when main moves during verification", async (t) => {
  const root = freshRoot(t);
  const result = await run(root, fixRed(790), {
    ...red,
    TEST_MAIN_MOVES_IN_SLOT_CHECK: "1",
  });
  assert.equal(result.code, 1, result.stdout);
  assert.match(result.stdout, /origin\/main changed/);
  assert.equal(fs.existsSync(claimFile(root)), false);
  assert.equal(fs.existsSync(path.join(root, "merge")), false);
});

test("a refresh refused because the lock changed leaves no claim", async (t) => {
  const root = freshRoot(t);
  assert.equal((await run(root, ["acquire", "merge", "lane"])).code, 0);
  const refresh = await run(
    root,
    ["acquire", "merge", "lane", "--fix-red", mainSha, "--pr", "101"],
    { ...red, TEST_SLOT_CHECK_DOES: "lock-released" },
  );
  assert.equal(refresh.code, 1, refresh.stdout);
  assert.match(refresh.stdout, /lock changed during verification/);
  assert.equal(fs.existsSync(claimFile(root)), false);

  const other = await run(root, fixRed(102), red);
  assert.equal(other.code, 0, other.stdout);
  assert.equal(JSON.parse(fs.readFileSync(claimFile(root), "utf8")).pr, 102);
});

test("a PR head or checkout change during the final slot check refuses fix-for-red", async (t) => {
  for (const [does, pattern] of [
    ["pr-head-moved", /PR #790's head changed during verification/],
    ["checkout-moved", /git checkout -q --detach origin\/main/],
  ]) {
    const root = freshRoot(t);
    const result = await run(root, fixRed(790), {
      ...red,
      TEST_SLOT_CHECK_DOES: does,
    });
    assert.equal(result.code, 1, `${does}: ${result.stdout}`);
    assert.match(result.stdout, pattern, does);
    assert.equal(fs.existsSync(claimFile(root)), false, does);
    assert.equal(fs.existsSync(path.join(root, "merge")), false, does);
  }
});

test("a checkout change during the final slot check refuses a normal merge too", async (t) => {
  const root = freshRoot(t);
  const result = await run(root, ["acquire", "merge", "A"], {
    TEST_SLOT_CHECK_DOES: "checkout-moved",
  });
  assert.equal(result.code, 1, result.stdout);
  assert.match(result.stdout, /git checkout -q --detach origin\/main/);
  assert.equal(fs.existsSync(path.join(root, "merge")), false);
});

test("releasing a fix-for-red lock with no merge frees the failed SHA", async (t) => {
  const root = freshRoot(t);
  assert.equal((await run(root, fixRed(790), red)).code, 0);
  const released = await run(root, ["release", "merge", "builder-790"]);
  assert.equal(released.code, 0, released.stdout);
  assert.match(released.stdout, /freed the fix-for-red of c4b0672/);
  assert.equal(fs.existsSync(claimFile(root)), false);
  const other = await run(root, fixRed(791), red);
  assert.equal(other.code, 0, other.stdout);

  // main moved: the merge landed, so the claim stays.
  fs.writeFileSync(path.join(root, "main-moved"), "");
  const merged = await run(root, ["release", "merge", "builder-791"]);
  assert.equal(merged.code, 0, merged.stdout);
  assert.equal(JSON.parse(fs.readFileSync(claimFile(root), "utf8")).pr, 791);
});

test("a release that can't read main keeps the fix-for-red claim and still releases", async (t) => {
  const root = freshRoot(t);
  assert.equal((await run(root, fixRed(790), red)).code, 0);
  const released = await run(root, ["release", "merge", "builder-790"], {
    TEST_MAIN_DOWN: "1",
  });
  assert.equal(released.code, 0, released.stdout);
  assert.match(released.stdout, /released by builder-790/);
  assert.match(released.stdout, /kept the fix-for-red claim/);
  assert.equal(fs.existsSync(path.join(root, "merge")), false);
  assert.equal(JSON.parse(fs.readFileSync(claimFile(root), "utf8")).pr, 790);
});

test("the merge lock refuses a checkout that isn't current origin/main", async (t) => {
  const root = freshRoot(t);
  const stale = { TEST_CHECKOUT_SHA: oldSha };
  for (const args of [
    ["acquire", "merge", "A"],
    ["acquire", "merge", "A", "--main-gated", mainSha],
    ["wait", "merge", "A", "--timeout-min", "0"],
    fixRed(790),
  ]) {
    const result = await run(root, args, { ...red, ...stale });
    assert.equal(result.code, 1, `${args.join(" ")}: ${result.stdout}`);
    assert.match(result.stdout, /git checkout -q --detach origin\/main/);
    assert.equal(fs.existsSync(path.join(root, "merge")), false);
    assert.equal(fs.existsSync(claimFile(root)), false);
  }

  // A trap's release and the device lock work from any checkout.
  assert.equal((await run(root, ["acquire", "merge", "A"])).code, 0);
  assert.equal((await run(root, ["release", "merge", "A"], stale)).code, 0);
  const device = await run(
    root,
    ["acquire", "device", "D", "--pid", String(process.pid)],
    stale,
  );
  assert.equal(device.code, 0, device.stdout);
  assert.equal((await run(root, ["release", "device", "D"], stale)).code, 0);
  assert.match((await run(root, ["status"], stale)).stdout, /merge: free/);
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
    ["acquire", "merge", "A", "--fix-red", mainSha],
    ["acquire", "merge", "A", "--pr", "790"],
    ["acquire", "merge", "A", "--fix-red", mainSha.slice(0, 7), "--pr", "790"],
    ["acquire", "merge", "A", "--fix-red", mainSha, "--pr", "x"],
    ["acquire", "merge", "A", "--fix-red", mainSha, "--pr", "0"],
    [...fixRed(790), "--main-gated", mainSha],
    ["acquire", "device", "A", "--fix-red", mainSha, "--pr", "790"],
    ["release", "merge", "A", "--fix-red", mainSha, "--pr", "790"],
    ["status", "--fix-red", mainSha, "--pr", "790"],
    ["acquire", "merge", "A", "--fix-red"],
  ]) {
    const result = await run(root, args);
    assert.equal(result.code, 2, args.join(" "));
    assert.match(result.stdout, /usage:/);
  }
});
