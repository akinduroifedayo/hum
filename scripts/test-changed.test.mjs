import assert from "node:assert/strict";
import { test } from "node:test";
import { affectedTests } from "./test-changed.mjs";

/** @param {Record<string, string>} contents */
const repo = (contents) => ({
  files: Object.keys(contents),
  read: (/** @type {string} */ file) => contents[file] ?? "",
});

const hum = repo({
  "packages/session/package.json":
    '{"name":"@hum/session","exports":{".":"./src/index.ts","./marks":"./src/marks.ts"}}',
  "packages/session/src/index.ts": 'export * from "./hours.ts";',
  "packages/session/src/hours.ts": "export const hours = 1;",
  "packages/session/src/marks.ts": "export const marks = 1;",
  "packages/session/test/hours.test.ts": 'import "../src/hours.ts";',
  "apps/web/src/parts/model.ts": 'import { hours } from "@hum/session";',
  "apps/web/src/flags/model.ts": 'import { marks } from "@hum/session/marks";',
  "apps/web/src/flags/flags.css": ".flag {}",
  "apps/web/src/ui/button.tsx": "export const Button = 1;",
  "apps/web/src/flags/Flags.tsx": 'import { Button } from "@/button";',
  "apps/web/test/parts.test.ts": 'import "../src/parts/model.ts";',
  "apps/web/test/flags.test.ts": 'import "../src/flags/model.ts";',
  "apps/web/test/flags-css.test.ts":
    'const src = new URL("../src/", import.meta.url); read(new URL("flags/flags.css", src));',
  "apps/web/test/button.test.ts": 'import "../src/flags/Flags.tsx";',
  "apps/web/test/every-file.test.ts": 'import { readdirSync } from "node:fs";',
  "scripts/lint.mjs": "",
  "scripts/lint.test.mjs": 'import "./lint.mjs";',
  "DESIGN.md": "",
  "apps/web/test/design.test.ts":
    'read(new URL("../../../DESIGN.md", import.meta.url));',
});

/** @param {string[]} changed */
const tests = (...changed) => affectedTests(hum, changed).tests;

test("a changed file runs the tests that import it, across packages", () => {
  assert.deepEqual(tests("packages/session/src/hours.ts"), [
    "packages/session/test/hours.test.ts",
    "apps/web/test/parts.test.ts",
  ]);
});

test("a package's narrow entry reaches only what it exports", () => {
  assert.deepEqual(tests("packages/session/src/marks.ts"), [
    "apps/web/test/flags.test.ts",
  ]);
});

test("two files with one name don't stand in for each other", () => {
  assert.ok(
    !tests("apps/web/src/parts/model.ts").includes(
      "apps/web/test/flags.test.ts",
    ),
  );
});

test("a test runs for a file it reads as text, and for every file when it lists a folder", () => {
  assert.deepEqual(tests("apps/web/src/flags/flags.css"), [
    "apps/web/test/flags-css.test.ts",
    "apps/web/test/every-file.test.ts",
  ]);
  assert.deepEqual(tests("DESIGN.md"), ["apps/web/test/design.test.ts"]);
});

test("the web's @/ alias points at its copied parts", () => {
  assert.ok(
    tests("apps/web/src/ui/button.tsx").includes(
      "apps/web/test/button.test.ts",
    ),
  );
});

test("a changed test runs itself, and a deleted file its readers", () => {
  assert.deepEqual(tests("scripts/lint.test.mjs"), ["scripts/lint.test.mjs"]);
  const { "scripts/lint.mjs": _, ...rest } = Object.fromEntries(
    hum.files.map((f) => [f, hum.read(f)]),
  );
  assert.deepEqual(affectedTests(repo(rest), ["scripts/lint.mjs"]).tests, [
    "scripts/lint.test.mjs",
  ]);
});

test("a lockfile, manifest or tsconfig runs every test and the proofs", () => {
  for (const file of [
    "pnpm-lock.yaml",
    "apps/web/package.json",
    "tsconfig.base.json",
  ]) {
    const all = affectedTests(hum, [file]);
    assert.equal(all.tests.length, 8);
    assert.equal(all.proofs, true);
  }
});

test("names with holes, bare names and helpers that list folders all count", () => {
  const more = repo({
    Dockerfile: "",
    "brand/icons/gear.svg": "",
    "apps/web/src/jsx/jsx-runtime.ts": "",
    "apps/web/src/people.css": "",
    "apps/server/relay-migrations/0001_relay.sql": "",
    "apps/server/src/store.ts": "",
    "packages/db/src/migrate.ts": "fs.readdirSync(dir);",
    "apps/web/test/holes.test.ts": "read(new URL(`../src/${name}.css`, here));",
    "apps/web/test/icons.test.ts": "read(`brand/icons/${name}.svg`);",
    "apps/web/test/jsx.test.ts": 'const jsxImportSource = "@hum/web-jsx";',
    "apps/server/test/relay.test.ts":
      'import "../../../packages/db/src/migrate.ts";',
    "apps/server/test/image.test.ts": 'read(join(root, "Dockerfile"));',
    "packages/db/test/all-files.test.ts":
      'execFileSync("git", ["ls-files", "*.ts"]);',
  });
  /** @type {[string, string][]} */
  const cases = [
    ["apps/web/src/people.css", "apps/web/test/holes.test.ts"],
    ["brand/icons/gear.svg", "apps/web/test/icons.test.ts"],
    ["apps/web/src/jsx/jsx-runtime.ts", "apps/web/test/jsx.test.ts"],
    [
      "apps/server/relay-migrations/0001_relay.sql",
      "apps/server/test/relay.test.ts",
    ],
    ["Dockerfile", "apps/server/test/image.test.ts"],
    ["apps/server/src/store.ts", "packages/db/test/all-files.test.ts"],
  ];
  for (const [file, reader] of cases)
    assert.ok(affectedTests(more, [file]).tests.includes(reader), file);
});

test("a file read as text doesn't bring in what that file imports", () => {
  const { tests, unreached } = affectedTests(
    repo({
      "apps/web/src/Shell.tsx": 'import "./clock.ts";',
      "apps/web/src/clock.ts": "",
      "apps/web/test/shell.test.ts":
        'readFileSync(join(src, "Shell.tsx"), "utf8");',
    }),
    ["apps/web/src/clock.ts"],
  );
  assert.deepEqual(tests, []);
  assert.deepEqual(unreached, ["apps/web/src/clock.ts"]);
});
