// Hum's gate: the one way to run CI's checks on a head (AGENTS.md › Every PR › 2).
//
//   node scripts/gate.mjs [--post] [--dry-run]
//
// Run it from a clean checkout of the head. It finds the head's open PR, picks
// the gate from the diff against origin/main (rules in scripts/gate-rules.mjs),
// refuses to start a gate that can't land, runs it, and prints one summary line
// with the SHA. --post also posts that line on the PR. --dry-run stops before
// running anything. On main's head (or with CI set) it runs the full gate with
// no PR checks.
//
// Exit codes: 0 pass, 1 a check failed, 2 refused before running.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gateKind, markdownTests, startProblem } from "./gate-rules.mjs";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const flags = new Set(process.argv.slice(2));
const post = flags.has("--post");
const dryRun = flags.has("--dry-run");

function git(...args) {
  const r = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
}

function gh(...args) {
  const r = spawnSync("gh", args, { cwd: root, encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : null;
}

function refuse(message) {
  console.error(`Gate refused: ${message}`);
  process.exit(2);
}

if (git("status", "--porcelain") !== "") {
  refuse(
    "the checkout has uncommitted or untracked files. The gate checks a commit: commit or remove them, or gate a fresh checkout of the head.",
  );
}

const head = git("rev-parse", "HEAD");
git("fetch", "-q", "origin", "main");
const main = git("rev-parse", "origin/main");
const base = git("merge-base", main, head);
const onMain = head === main || Boolean(process.env.CI);

let pr = null;
if (!onMain) {
  const open = JSON.parse(
    gh(
      "pr",
      "list",
      "--state",
      "open",
      "--search",
      head,
      "--json",
      "number,headRefOid",
    ) ?? "[]",
  );
  const branch = JSON.parse(
    gh("pr", "view", "--json", "number,headRefOid,state") ?? "null",
  );
  const found =
    open.find((p) => p.headRefOid === head) ??
    (branch?.state === "OPEN" ? branch : null);
  if (!found) {
    refuse(
      `no open PR has ${head.slice(0, 12)} as its head. Open the PR first (pstack's Opening a PR), then gate its head.`,
    );
  }
  const view = JSON.parse(
    gh("pr", "view", String(found.number), "--json", "headRefOid,comments") ??
      "null",
  );
  if (!view) refuse(`could not read PR #${found.number} with gh.`);
  pr = {
    number: found.number,
    head: view.headRefOid,
    comments: view.comments.map((c) => ({
      body: c.body,
      createdAt: c.createdAt,
    })),
  };
}

const changed = git("diff", "--name-only", base, head)
  .split("\n")
  .filter(Boolean);
const kind = onMain ? "full" : gateKind(changed);

function patchId(sha) {
  const r = spawnSync(
    "sh",
    [
      "-c",
      `git diff "$(git merge-base origin/main ${sha})" ${sha} | git patch-id --stable`,
    ],
    { cwd: root, encoding: "utf8" },
  );
  return r.status === 0 ? r.stdout.split(" ")[0] : "";
}
const headPatch = patchId(head);
const samePatch = (sha) => {
  if (!/^[0-9a-f]{7,40}$/.test(sha)) return false;
  const known = spawnSync("git", ["cat-file", "-e", `${sha}^{commit}`], {
    cwd: root,
  });
  return known.status === 0 && headPatch !== "" && patchId(sha) === headPatch;
};

const problem = startProblem({ kind, head, pr, samePatch });
if (problem) refuse(problem);

function sources() {
  const files = new Map();
  const listed = git("ls-files", "apps", "packages").split("\n");
  for (const file of listed) {
    if (/^(apps|packages)\/[^/]+\/test\/.+\.(ts|tsx|mjs)$/.test(file)) {
      files.set(file, fs.readFileSync(path.join(root, file), "utf8"));
    }
  }
  return files;
}
const mdTests = markdownTests(sources());

const steps = [["pnpm", ["install", "--frozen-lockfile"], root]];
const mdLog = path.join(
  fs.mkdtempSync(path.join(os.tmpdir(), "hum-gate-")),
  "md-reads.tsv",
);
if (kind === "docs") {
  const byPackage = new Map();
  for (const file of mdTests) {
    const dir = file.split("/").slice(0, 2).join("/");
    byPackage.set(dir, [
      ...(byPackage.get(dir) ?? []),
      file.slice(dir.length + 1),
    ]);
  }
  for (const [dir, files] of byPackage) {
    steps.push(["node", ["--test", ...files], path.join(root, dir)]);
  }
} else {
  steps.push(
    ["pnpm", ["lint"], root],
    ["pnpm", ["typecheck"], root],
    ["pnpm", ["build"], root],
    ["pnpm", ["test"], root, { guard: true }],
  );
}

const label = `${head.slice(0, 7)} · ${kind}${pr ? ` · #${pr.number}` : " · main"}`;
console.log(`Gate ${label}: ${steps.length} steps`);
for (const [cmd, args, cwd] of steps) {
  console.log(
    `  (${path.relative(root, cwd) || "."}) ${cmd} ${args.join(" ")}`,
  );
}
if (dryRun) process.exit(0);

let failed = null;
for (const [cmd, args, cwd, options] of steps) {
  const env = { ...process.env };
  if (options?.guard) {
    const guard = path.join(root, "scripts", "md-read-guard.mjs");
    env.NODE_OPTIONS = `${env.NODE_OPTIONS ?? ""} --import=${guard}`.trim();
    env.HUM_MD_READS = mdLog;
  }
  console.log(`\n▶ ${cmd} ${args.join(" ")}`);
  const r = spawnSync(cmd, args, { cwd, env, stdio: "inherit" });
  if (r.status !== 0) {
    failed = `${cmd} ${args.join(" ")} exited ${r.status ?? r.signal}`;
    break;
  }
}

if (!failed && kind === "full") {
  const reads = fs.existsSync(mdLog)
    ? fs.readFileSync(mdLog, "utf8").split("\n").filter(Boolean)
    : [];
  const missed = [
    ...new Set(
      reads
        .map((line) => line.split("\t"))
        .filter(([file]) => !mdTests.includes(file))
        .map(([file, md]) => `${file} reads ${md}`),
    ),
  ];
  if (missed.length > 0) {
    failed = `these tests read Markdown that the docs-only gate can't see, so a Markdown-only PR would skip them:\n  ${missed.join("\n  ")}\nName the file as a string literal ending in .md in the test or a test helper it imports, e.g. readFileSync(new URL("../../../DESIGN.md", import.meta.url)) (markdownTests in scripts/gate-rules.mjs).`;
  }
}

if (pr) {
  const now = JSON.parse(
    gh("pr", "view", String(pr.number), "--json", "headRefOid") ?? "null",
  );
  if (now && now.headRefOid !== head) {
    console.error(
      `\nPR #${pr.number}'s head moved to ${now.headRefOid.slice(0, 12)} while this ran: this result is for a head that won't land. Not posted.`,
    );
    process.exit(failed ? 1 : 2);
  }
}

const summary = failed
  ? `**Gate FAIL** · \`${head}\` · ${kind}: ${failed}`
  : `**Gate PASS** · \`${head}\` · ${kind}: \`node scripts/gate.mjs\` ran ${steps
      .map(([cmd, args]) => `\`${cmd} ${args.join(" ")}\``)
      .join(
        ", ",
      )}${kind === "full" ? ", with the Markdown-read guard" : ""}. Exit 0.`;
console.log(`\n${summary}`);
if (post && pr) {
  gh("pr", "comment", String(pr.number), "--body", summary);
}
process.exit(failed ? 1 : 0);
