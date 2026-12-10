// scripts/gate-rules.mjs against real past PRs. Fixtures in scripts/gate-fixtures/
// are the PRs' comments as GitHub had them (bodies cut to 400 characters).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  gateKind,
  markdownTests,
  parseVerdict,
  ROUND_CAP,
  startProblem,
} from "./gate-rules.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.dirname(here);

function fixture(number) {
  return JSON.parse(
    fs.readFileSync(path.join(here, "gate-fixtures", `pr-${number}.json`)),
  );
}

/** The PR as it stood at `at`: its head then and the comments posted by then. */
function prAt(number, at) {
  const pr = fixture(number);
  const head = pr.commits.filter((c) => c.committedDate <= at).at(-1).oid;
  const comments = pr.comments.filter((c) => c.createdAt <= at);
  return { head, comments };
}

function repoTestSources() {
  const listed = spawnSync("git", ["ls-files", "apps", "packages"], {
    cwd: root,
    encoding: "utf8",
  }).stdout.split("\n");
  const files = new Map();
  for (const file of listed) {
    if (/^(apps|packages)\/[^/]+\/test\/.+\.(ts|tsx|mjs)$/.test(file)) {
      files.set(file, fs.readFileSync(path.join(root, file), "utf8"));
    }
  }
  return files;
}

describe("which gate a diff gets", () => {
  test("#405 (GLOSSARY.md and the spec) gets the docs gate, which runs roles.test.ts", () => {
    assert.equal(gateKind(["GLOSSARY.md", "specs/hum-v1.md"]), "docs");
    const tests = markdownTests(repoTestSources());
    assert.ok(tests.includes("packages/session/test/roles.test.ts"));
  });

  test("the docs gate runs the spec tests #441's hand-kept command left out", () => {
    const tests = markdownTests(repoTestSources());
    // Reads specs/starter-asset-types.md; #441's command ran only tokens,
    // session, web and mobile.
    assert.ok(tests.includes("packages/db/test/asset-types.test.ts"));
    assert.ok(tests.includes("packages/tokens/test/design-md.test.ts"));
    assert.ok(tests.includes("apps/web/test/people-copy.test.ts"));
  });

  test("only Markdown counts as docs; any other file means the full gate", () => {
    assert.equal(gateKind(["DESIGN.md", "specs/hum-v1.md"]), "docs");
    assert.equal(
      gateKind([
        "DESIGN.md",
        "docs/design/atlas-gap/409/409-01-inbox-dark.png",
      ]),
      "full",
    );
    assert.equal(gateKind(["AGENTS.md", "scripts/gate.mjs"]), "full");
    assert.equal(gateKind([]), "full");
  });

  test("a test finds its Markdown through a helper it imports", () => {
    const files = new Map([
      [
        "apps/web/test/words.ts",
        'readFileSync(new URL("../../../DESIGN.md", import.meta.url))',
      ],
      ["apps/web/test/copy.test.ts", 'import { banned } from "./words.ts";'],
      [
        "apps/web/test/plain.test.ts",
        'import { x } from "../src/x.ts"; // see DESIGN.md',
      ],
    ]);
    assert.deepEqual(markdownTests(files), ["apps/web/test/copy.test.ts"]);
  });
});

describe("reading verdicts", () => {
  test("verifier verdicts in the shapes Hum PRs used", () => {
    const shapes = {
      "FAIL — Hum PR #430 at `4be8bf3`, independently verified": [
        "FAIL",
        "4be8bf3",
      ],
      "Round-3 verifier at `c116252` (requested): **FAIL**, judged": [
        "FAIL",
        "c116252",
      ],
      "## FAIL · Hum #430 · `cbef2fe`": ["FAIL", "cbef2fe"],
      "**PASS** · `d93c6db9bae6c202c0e59621ebf12cd44c431e7e`": [
        "PASS",
        "d93c6db9bae6c202c0e59621ebf12cd44c431e7e",
      ],
      "PASS on `bc6bd68`. Independent Shipping verification": [
        "PASS",
        "bc6bd68",
      ],
      "PASS+NOTES at head 1aa47f5d (verifier: claude-sonnet-5-5)": [
        "PASS",
        "1aa47f5d",
      ],
      "**Independent Shipping verdict: FAIL** on `342bdb5`.": [
        "FAIL",
        "342bdb5",
      ],
    };
    for (const [body, [verdict, sha]] of Object.entries(shapes)) {
      assert.deepEqual(parseVerdict(body), { verdict, sha }, body);
    }
  });

  test("gate, model, design and escalation comments are not verdicts", () => {
    for (const body of [
      "**Gate PASS** at `b953b0e39785d9158415a2384fa64f3a57bc22ba`: ...",
      "**verify-sync-model PASS** at `c116252`.",
      "**Design: PASS WITH NOTES** · `4be8bf3` · from the PR-body captures",
      "**Builder escalated** (pstack-models.md). #430 failed ... FAIL",
      "**Verdict for landing at `7863eba`** ... FAIL",
      "Local gate: **PASS** at head `b0c7b0a`.",
      "PASS criteria below\n\nThe head `9d1e2f30a4b5` must ...",
      "FAILs so far: two\n\nat `9d1e2f30a4b5`",
      "PASS — pending verification\n\n`9d1e2f30a4b5`",
    ]) {
      assert.equal(parseVerdict(body), null, body);
    }
  });
});

describe("when a gate may start", () => {
  test("#397's gate at b953b0e started before any verdict, and the verdict was FAIL: refused", () => {
    const pr = prAt(397, "2026-12-07T14:52:00Z");
    assert.ok(pr.head.startsWith("b953b0e"));
    const problem = startProblem({ kind: "full", head: pr.head, pr });
    assert.match(problem, /No independent PASS or PASS\+NOTES names b953b0e/);
  });

  test("#397 after its second FAIL, at 36fbc33 (the superseded gate): refused, a third round isn't allowed", () => {
    const pr = prAt(397, "2026-12-07T15:05:00Z");
    assert.ok(pr.head.startsWith("36fbc33"));
    assert.equal(startProblem({ kind: "full", head: pr.head, pr }), ROUND_CAP);
    assert.match(ROUND_CAP, /third verifier round isn't allowed/);
    assert.match(ROUND_CAP, /product lead/);
  });

  test("#430 after its third FAIL: refused for docs and full gates alike", () => {
    const pr = prAt(430, "2026-12-07T16:22:00Z");
    assert.equal(startProblem({ kind: "full", head: pr.head, pr }), ROUND_CAP);
    assert.equal(startProblem({ kind: "docs", head: pr.head, pr }), ROUND_CAP);
  });

  test("a premise note no longer reopens a capped PR", () => {
    const pr = prAt(430, "2026-12-07T16:22:00Z");
    const note = {
      createdAt: "2026-12-07T16:23:00Z",
      body: "Premise: the client can tell from viewer state that vN's file was seen\nTest: aborted the content request; Approve stayed\nSeat: claude claude-opus-5-5 xhigh",
    };
    const noted = { ...pr, comments: [...pr.comments, note] };
    assert.equal(
      startProblem({ kind: "full", head: pr.head, pr: noted }),
      ROUND_CAP,
    );
  });

  test("#434 passed only in its third round: under the cap it goes to the product lead instead; #431 at d93c6db starts", () => {
    const p434 = prAt(434, "2026-12-07T16:41:00Z");
    assert.ok(p434.head.startsWith("bc6bd68"));
    assert.equal(
      startProblem({ kind: "full", head: p434.head, pr: p434 }),
      ROUND_CAP,
    );
    const p431 = prAt(431, "2026-12-07T16:30:00Z");
    assert.ok(p431.head.startsWith("d93c6db"));
    assert.equal(
      startProblem({ kind: "full", head: p431.head, pr: p431 }),
      null,
    );
  });

  test("one FAIL then a PASS at the fixed head starts; a FAIL posted twice for one head counts as one round", () => {
    const fixed = "b".repeat(40);
    const comments = [
      {
        createdAt: "2026-12-09T10:00:00Z",
        body: "FAIL · aaaaaaa · gpt-6.2-sol medium",
      },
      {
        createdAt: "2026-12-09T10:01:00Z",
        body: "FAIL · aaaaaaa · gpt-6.2-sol medium (reposted)",
      },
      {
        createdAt: "2026-12-09T11:00:00Z",
        body: `PASS · ${fixed.slice(0, 7)} · gpt-6.2-sol medium`,
      },
    ];
    const pr = { head: fixed, comments };
    assert.equal(startProblem({ kind: "full", head: fixed, pr }), null);
    const second = {
      head: fixed,
      comments: [
        ...comments.slice(0, 1),
        {
          createdAt: "2026-12-09T10:30:00Z",
          body: "FAIL · ccccccc · gpt-6.2-sol medium",
        },
        comments[2],
      ],
    };
    assert.equal(
      startProblem({ kind: "full", head: fixed, pr: second }),
      ROUND_CAP,
    );
  });

  test("a PASS on an earlier SHA with the same patch counts; another head is refused", () => {
    const pr = prAt(431, "2026-12-07T16:30:00Z");
    const rebased = "1".repeat(40);
    const moved = { ...pr, head: rebased };
    assert.equal(
      startProblem({
        kind: "full",
        head: rebased,
        pr: moved,
        samePatch: (sha) => pr.head.startsWith(sha),
      }),
      null,
    );
    assert.match(
      startProblem({ kind: "full", head: rebased, pr: moved }),
      /No independent PASS/,
    );
    assert.match(
      startProblem({ kind: "full", head: rebased, pr }),
      /The PR's head is d93c6db9bae6 but this checkout is 111111111111/,
    );
  });

  test("docs and wording-only heads need no verdict; the main gate has no PR checks", () => {
    const pr = { head: "a".repeat(40), comments: [] };
    assert.equal(startProblem({ kind: "docs", head: pr.head, pr }), null);
    const worded = {
      ...pr,
      comments: [
        {
          createdAt: "2026-12-07T10:00:00Z",
          body: "Wording-only · aaaaaaa: two labels",
        },
      ],
    };
    assert.equal(
      startProblem({ kind: "full", head: pr.head, pr: worded }),
      null,
    );
    assert.equal(startProblem({ kind: "full", head: pr.head, pr: null }), null);
  });
});

test("the Markdown-read guard logs a test's computed-path Markdown read", () => {
  // A throwaway repo shape: <tmp>/scripts/{guard,rules}, <tmp>/packages/demo/test/.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hum-md-guard-"));
  try {
    fs.mkdirSync(path.join(tmp, "scripts"));
    for (const file of ["md-read-guard.mjs", "gate-rules.mjs"]) {
      fs.copyFileSync(path.join(here, file), path.join(tmp, "scripts", file));
    }
    const testDir = path.join(tmp, "packages", "demo", "test");
    fs.mkdirSync(testDir, { recursive: true });
    fs.writeFileSync(path.join(tmp, "DESIGN.md"), "# Design\n");
    const source =
      'import { readFileSync } from "node:fs";\nconst name = ["DESIGN", "md"].join(".");\nreadFileSync(new URL("../../../" + name, import.meta.url), "utf8");\n';
    fs.writeFileSync(path.join(testDir, "copy.test.mjs"), source);
    const log = path.join(tmp, "reads.tsv");
    // Run it as the gate does, not as a subtest of this runner.
    const { NODE_TEST_CONTEXT, ...env } = process.env;
    const r = spawnSync(process.execPath, ["--test", "copy.test.mjs"], {
      cwd: testDir,
      encoding: "utf8",
      env: {
        ...env,
        NODE_OPTIONS: `--import=${path.join(tmp, "scripts", "md-read-guard.mjs")}`,
        HUM_MD_READS: log,
      },
    });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal(
      fs.readFileSync(log, "utf8"),
      "packages/demo/test/copy.test.mjs\tDESIGN.md\n",
    );
    // The static scan can't see it, so the full gate fails on it.
    const sources = new Map([["packages/demo/test/copy.test.mjs", source]]);
    assert.deepEqual(markdownTests(sources), []);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
