// The rules `scripts/gate.mjs` applies, as pure functions so the tests can
// replay real past PRs (scripts/gate.test.mjs, fixtures in scripts/gate-fixtures/).
//
// - gateKind: which gate a diff gets. Docs-only diffs skip lint, typecheck and
//   build but still run every test that reads Markdown (#405 broke roles.test.ts).
// - markdownTests: the test files that read Markdown, found from the source, so
//   nobody keeps that list by hand.
// - startProblem: why a gate must not start on this head yet, or null.
// - mergeProblem: why scripts/merge.mjs must not merge this head yet, or null.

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
 * `c116252` (...): **FAIL**") are read too. The SHA must be on that line.
 */
export function parseVerdict(body) {
  const line = firstLine(body);
  if (NOT_A_VERDICT.test(line)) return null;
  const word = line.match(VERDICT_WORD);
  if (!word) return null;
  // A leading word is a verdict only when a separator or the end follows it,
  // so prose like "PASS criteria below" isn't one.
  const leads =
    (line.indexOf(word[0]) === 0 &&
      /^\S+(?:\s*$|\s*[·—–:\-(]|\s+at\b|\s+[0-9a-f]{7,40}\b)/.test(line)) ||
    /^independent\b/i.test(line);
  if (!leads && !/verif/i.test(line)) return null;
  // The commit belongs on the verdict line itself: a later line can name any
  // commit ("PASS — pending verification" then a SHA is no verdict).
  const sha = line.match(SHA);
  if (!sha) return null;
  const verdict = word[1] === "FAIL" ? "FAIL" : "PASS";
  return { verdict, sha: sha[0] };
}

const sameCommit = (a, b) => a.startsWith(b) || b.startsWith(a);

/** Most independent FAIL rounds a PR may have (AGENTS.md › Every PR › 3). */
export const MAX_FAIL_ROUNDS = 2;

export const ROUND_CAP = `This PR has had ${MAX_FAIL_ROUNDS} independent FAIL verdicts, so a third verifier round isn't allowed (AGENTS.md › Every PR › 3). Stop fix rounds: hand the PR and its open findings to the product lead, who decides what happens next.`;

const byTime = (comments) =>
  [...comments].sort((a, b) => a.createdAt.localeCompare(b.createdAt));

function verdictsOf(comments) {
  return byTime(comments)
    .map((c) => ({ ...c, parsed: parseVerdict(c.body) }))
    .filter((c) => c.parsed);
}

/** The FAIL rounds: distinct commits with a FAIL verdict (a repost is one round). */
export function failRounds(comments) {
  const rounds = [];
  for (const v of verdictsOf(comments)) {
    if (v.parsed.verdict !== "FAIL") continue;
    if (!rounds.some((sha) => sameCommit(sha, v.parsed.sha)))
      rounds.push(v.parsed.sha);
  }
  return rounds;
}

/**
 * Why `head` lacks an independent PASS, or null: the latest verdict naming
 * it (or its patch) is PASS/PASS+NOTES, or the owner marked it wording-only
 * and no verdict names it.
 */
export function verdictProblem({
  head,
  comments,
  samePatch = () => false,
  wordingOnlyCounts = true,
}) {
  const atHead = verdictsOf(comments).filter(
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
  if (wordingOnlyCounts && wordingOnly && !latest) return null;
  if (latest?.parsed.verdict === "PASS") return null;
  return `No independent PASS or PASS+NOTES names ${head.slice(0, 12)}${latest ? " (its latest verdict is FAIL)" : ""}.`;
}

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
  if (failRounds(pr.comments).length >= MAX_FAIL_ROUNDS) return ROUND_CAP;
  if (kind === "docs") return null;
  const missing = verdictProblem({ head, comments: pr.comments, samePatch });
  if (missing) {
    return `${missing} The full gate runs only on a head that will land: get the verifier's verdict on this head first, posted with the first line \`PASS · ${head.slice(0, 7)}\` (or PASS+NOTES / FAIL), then gate it.`;
  }
  return null;
}

/** The latest `**Gate PASS|FAIL** · <sha>` comment naming the full head: "PASS", "FAIL" or null. */
export function gateAtHead({ head, comments }) {
  const gate = new RegExp(
    `^(?:\\*\\*)?Gate (PASS|FAIL)(?:\\*\\*)?[ \\t]+·[ \\t]+\`?${head}\`?(?=\\s|$)`,
  );
  return (
    byTime(comments)
      .map((c) => c.body.match(gate)?.[1] ?? null)
      .filter(Boolean)
      .at(-1) ?? null
  );
}

/** A `Fix for red · <sha>` comment naming the red main `sha` (7+ characters). */
export function marksFixForRed({ sha, comments }) {
  return comments.some((c) => {
    const m = firstLine(c.body).match(
      /^fix for red\s+·\s+`?([0-9a-f]{7,40})`?/i,
    );
    return m && sha.startsWith(m[1]);
  });
}

/**
 * Why scripts/merge.mjs must not merge, or null.
 * - pr: { head, comments }; red: the main-red.json flag ({ sha, culprit }) or null.
 */
export function mergeProblem({ pr, red, samePatch = () => false }) {
  const { head, comments } = pr;
  if (red && !marksFixForRed({ sha: red.sha, comments })) {
    const culprit = red.culprit
      ? `, culprit ${red.culprit.pr ? `#${red.culprit.pr}` : red.culprit.sha.slice(0, 7)}`
      : "";
    return `main is red since ${red.sha.slice(0, 12)} (Post-merge main gate FAIL${culprit}). Only the fix for red merges: post \`Fix for red · ${red.sha}\` on that PR, then merge it here.`;
  }
  // The fix for a red main always gets a verifier: wording-only doesn't count.
  const missing = verdictProblem({
    head,
    comments,
    samePatch,
    wordingOnlyCounts: !red,
  });
  if (missing)
    return `${missing} Merging needs a PASS verdict on the PR's head${red ? " (a fix for red needs one even when its change is wording-only)" : ""}.`;
  const gate = gateAtHead({ head, comments });
  if (gate !== "PASS")
    return `No Gate PASS names ${head}${gate ? " (its latest Gate verdict is FAIL)" : ""}. Run \`node scripts/gate.mjs --post\` on the head first.`;
  return null;
}
