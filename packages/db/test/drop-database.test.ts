import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../..",
);
const helper = "packages/db/src/testing.ts";
const self = "packages/db/test/drop-database.test.ts";

// A bare `DROP DATABASE ... WITH (FORCE)` right after `Pool.end()` kills a
// backend that is still closing, and its FATAL fails an unrelated test at
// random (main went red on work-order-priority.test.ts this way).
test("tests drop a database only through dropDatabase()", () => {
  const files = execFileSync("git", ["ls-files", "*.ts", "*.tsx", "*.mjs"], {
    cwd: repoRoot,
    encoding: "utf8",
  })
    .split("\n")
    .filter((file) => file && file !== helper && file !== self);
  const offenders = files.filter((file) =>
    /DROP\s+DATABASE/i.test(fs.readFileSync(path.join(repoRoot, file), "utf8")),
  );
  assert.deepEqual(
    offenders,
    [],
    `Use dropDatabase(pool, name) from ${helper} instead of DROP DATABASE in: ${offenders.join(", ")}`,
  );
});
