// The rules `scripts/gate.mjs` applies, as pure functions so the tests can
// replay real past PRs (scripts/gate.test.mjs, fixtures in scripts/gate-fixtures/).
//
// - gateKind: which gate a diff gets. Docs-only diffs skip lint, typecheck and
//   build but still run every test that reads Markdown (#405 broke roles.test.ts).
// - markdownTests: the test files that read Markdown, found from the source, so
//   nobody keeps that list by hand.
// - startProblem: why a gate must not start on this head yet, or null.

/** Docs-only files: Markdown (AGENTS.md › Every PR › 2, Ife, 2026-12-06). */
export function isDocsFile(file) {
  return file.endsWith(".md");
}

/** "docs" when every changed file is a docs file, else "full". */
export function gateKind(changedFiles) {
  return changedFiles.length > 0 && changedFiles.every(isDocsFile)
    ? "docs"
    : "full";
}

const TEST_FILE = /^(apps|packages)\/[^/]+\/test\/[^/]+\.test\.(ts|mjs)$/;
// A string literal that names a Markdown file: "../../../DESIGN.md".
const MD_LITERAL = /["'`][^"'`\n]*\.md["'`]/;
const RELATIVE_IMPORT = /from\s+["'](\.{1,2}\/[^"']+)["']/g;

function joinPath(dir, rel) {
  const parts = dir.split("/");
  for (const piece of rel.split("/")) {
    if (piece === "..") parts.pop();
    else if (piece !== ".") parts.push(piece);
  }
  return parts.join("/");
}

/**
 * Test files that read Markdown: the file, or a relative module it imports
 * (one level, like test/glossary.ts), holds a string literal ending in `.md`.
 * `files` maps repo-relative paths to their text.
 */
export function markdownTests(files) {
  const readsMd = (path) => MD_LITERAL.test(files.get(path) ?? "");
  const found = [];
  for (const [path, text] of files) {
    if (!TEST_FILE.test(path)) continue;
    const dir = path.slice(0, path.lastIndexOf("/"));
    const helpers = [...text.matchAll(RELATIVE_IMPORT)].map((m) =>
      joinPath(dir, m[1]),
    );
    if (readsMd(path) || helpers.some(readsMd)) found.push(path);
  }
  return found.sort();
}

/** True for a test file path the md-read guard should judge. */
export function isTestFile(path) {
  return TEST_FILE.test(path);
}

const NOT_A_VERDICT =
  /^(gate|local gate|full local gate|post-merge|verify-sync-model|design|markdown tests|shipping receipt|decision trail|builder escalated|verdict for landing|rebased|premise|wording-only)/i;
const VERDICT_WORD = /\b(PASS\+NOTES|PASS WITH NOTES|PASS|FAIL)\b/;
const SHA = /\b[0-9a-f]{7,40}\b/;

function firstLine(body) {
  const line = body.split("\n").find((l) => l.trim() !== "") ?? "";
  return line
    .replace(/^#+\s*/, "")
    .replaceAll("*", "")
    .trim();
}

/**
 * An independent verifier's verdict comment, or null. The canonical first line
 * is `PASS · <sha>`, `PASS+NOTES · <sha>` or `FAIL · <sha>`; the older shapes
 * Hum PRs used ("FAIL — Hum PR #430 at `4be8bf3`", "Round-3 verifier at
 * `c116252` (...): **FAIL**") are read too.
 */
export function parseVerdict(body) {
  const line = firstLine(body);
  if (NOT_A_VERDICT.test(line)) return null;
  const word = line.match(VERDICT_WORD);
  if (!word) return null;
  const leads = line.indexOf(word[0]) === 0 || /^independent\b/i.test(line);
  if (!leads && !/verif/i.test(line)) return null;
  const sha = line.match(SHA) ?? body.match(SHA);
  if (!sha) return null;
  const verdict = word[1] === "FAIL" ? "FAIL" : "PASS";
  return { verdict, sha: sha[0] };
}

/**
 * A premise note (poteto-mode's Attack the Premise): first line starts with
 * `Premise:`, and the comment has a `Test:` line (how the premise was tested
 * directly) and a `Seat:` line (the builder seat and effort for the next fix).
 */
export function isPremiseNote(body) {
  return (
    /^premise:/i.test(firstLine(body)) &&
    /^\W*test:/im.test(body) &&
    /^\W*seat:/im.test(body)
  );
}

const sameCommit = (a, b) => a.startsWith(b) || b.startsWith(a);

export const PREMISE_FIX = `Two or more fixes on this PR failed independent verification. poteto-mode's Attack the Premise applies before another fix or gate: write down the premise the failed fixes share and test it directly, then follow the Bug-fix playbook (reproduce, binary-search the cause with evidence, architect across a function boundary, failing test first) with a fresh worker one effort step higher on the model sheet. Record it as a PR comment:
  Premise: <what every failed fix assumed>
  Test: <how you tested that assumption directly, and the result>
  Seat: <builder route, model and effort for the next fix>
Post a new one after each further FAIL.`;

/**
 * Why the gate must not start, or null.
 * - pr: { head, comments: [{ body, createdAt }] }, or null for the main gate.
 * - samePatch(sha): true when `sha`'s patch equals this head's (Shipping step 3).
 */
export function startProblem({ kind, head, pr, samePatch = () => false }) {
  if (!pr) return null;
  if (!sameCommit(pr.head, head)) {
    return `The PR's head is ${pr.head.slice(0, 12)} but this checkout is ${head.slice(0, 12)}. Gate the head that will land: check out the PR's head, or push this commit first.`;
  }
  const comments = [...pr.comments].sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt),
  );
  const verdicts = comments
    .map((c) => ({ ...c, parsed: parseVerdict(c.body) }))
    .filter((c) => c.parsed);
  const fails = verdicts.filter((v) => v.parsed.verdict === "FAIL");
  if (fails.length >= 2) {
    const lastFail = fails.at(-1).createdAt;
    const noted = comments.some(
      (c) => c.createdAt > lastFail && isPremiseNote(c.body),
    );
    if (!noted) return PREMISE_FIX;
  }
  if (kind === "docs") return null;
  const atHead = verdicts.filter(
    (v) => sameCommit(v.parsed.sha, head) || samePatch(v.parsed.sha),
  );
  const latest = atHead.at(-1);
  // AGENTS.md › Every PR › 3: wording-only changes need no verifier. The
  // owner says so on the PR, naming the head.
  const wordingOnly = comments.some((c) => {
    const line = firstLine(c.body);
    const sha = line.match(SHA);
    return /^wording-only\b/i.test(line) && sha && sameCommit(sha[0], head);
  });
  if (wordingOnly && !latest) return null;
  if (latest?.parsed.verdict !== "PASS") {
    return `No independent PASS or PASS+NOTES names ${head.slice(0, 12)}${latest ? " (its latest verdict is FAIL)" : ""}. The full gate runs only on a head that will land: get the verifier's verdict on this head first, posted with the first line \`PASS · ${head.slice(0, 7)}\` (or PASS+NOTES / FAIL), then gate it.`;
  }
  return null;
}
