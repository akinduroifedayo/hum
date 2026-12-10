// The one way to merge a PR (AGENTS.md › Every PR › 6).
//
//   node scripts/merge.mjs <pr>
//
// Merges when the PR's head has a PASS (or PASS+NOTES) verdict, or a
// wording-only mark, and a Gate PASS, and main isn't red; on a red main only a
// PR marked `Fix for red · <red main sha>` merges. It squash-merges with
// --match-head-commit, so a push after the checks can't land unchecked, and
// GitHub orders concurrent merges. Then it starts scripts/main-gate.mjs
// detached, which gates main in batches. Rules: mergeProblem in
// scripts/gate-rules.mjs; red flag: <HUM_LOCK_DIR>/main-red.json.
//
// Exit codes: 0 merged, 1 refused or the merge failed, 2 usage error.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mergeProblem } from "./gate-rules.mjs";
import { samePatchAs } from "./patch-id.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const lockRoot =
  process.env.HUM_LOCK_DIR ?? "/Volumes/Expansion/Development/Build/.hum-locks";
const runner =
  process.env.HUM_MAIN_GATE_RUNNER ?? path.join(here, "main-gate.mjs");

const args = process.argv.slice(2);
if (args.length !== 1 || !/^[1-9]\d*$/.test(args[0])) {
  console.error("usage: node scripts/merge.mjs <pr>");
  process.exit(2);
}
const number = args[0];

function refuse(message) {
  console.error(`merge #${number} refused: ${message}`);
  process.exit(1);
}

const view = spawnSync(
  "gh",
  [
    "pr",
    "view",
    number,
    "--json",
    "number,state,baseRefName,headRefOid,comments",
  ],
  { encoding: "utf8" },
);
if (view.status !== 0) refuse(`could not read the PR: ${view.stderr}`);
const pr = JSON.parse(view.stdout);
if (pr.state !== "OPEN" || pr.baseRefName !== "main")
  refuse("the PR is not open against main.");
const head = pr.headRefOid;

// A verdict on a patch-equal commit from before a rebase still counts. Patch
// ids are read in the checkout this runs from; fetching the head is best effort.
spawnSync("git", ["fetch", "-q", "origin", "main", `pull/${number}/head`], {
  stdio: "ignore",
});
const samePatch = samePatchAs(process.cwd(), head);

// Read the red flag last, after the slow steps above, so a main gate that
// fails while this runs still blocks the merge.
let red = null;
try {
  red = JSON.parse(
    fs.readFileSync(path.join(lockRoot, "main-red.json"), "utf8"),
  );
} catch (error) {
  if (error.code !== "ENOENT")
    refuse(`could not read the red flag: ${error.message}`);
}

const problem = mergeProblem({
  pr: {
    head,
    comments: pr.comments.map((c) => ({
      body: c.body ?? "",
      createdAt: c.createdAt,
    })),
  },
  red,
  samePatch,
});
if (problem) refuse(problem);

const merged = spawnSync(
  "gh",
  ["pr", "merge", number, "--squash", "--match-head-commit", head],
  { stdio: "inherit" },
);
if (merged.status !== 0) refuse(`gh pr merge exited ${merged.status}.`);
console.log(`merged #${number} at ${head}`);

fs.mkdirSync(lockRoot, { recursive: true });
const log = fs.openSync(path.join(lockRoot, "main-gate.log"), "a");
const child = spawn(process.execPath, [runner], {
  cwd: path.dirname(here),
  detached: true,
  stdio: ["ignore", log, log],
});
child.unref();
console.log(
  `started the batched main gate (pid ${child.pid}, log ${path.join(lockRoot, "main-gate.log")})`,
);
