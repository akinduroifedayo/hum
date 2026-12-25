// Runs the tests a branch can affect: the test files it changed, and every
// test that reaches a changed file through imports or by reading it.
//
//   pnpm test:changed                     since the branch left origin/main
//   pnpm test:changed <commit>            since it left that commit
//   pnpm test:changed --list              names the tests without running them
//
// A file belongs to a test when the test, or any file it reaches, imports it
// or names it in a string ("../styles.css", "shell/Shell.tsx", "DESIGN.md").
// In tests, a name with holes (`../src/${file}`) stands for every file it could
// name. A test that lists a folder, itself or through a helper, reaches every
// file of its package and of the packages it names; one that asks Git for the
// repo's files reaches them all. A package.json, tsconfig, lockfile or patch
// runs every test. It prints the changed files no test names or imports.
//
// It reads code, not runs, so a path built some other way can be missed. It
// doesn't replace CI, which runs every test on the pull request.

import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CODE = /\.(?:[cm]?[jt]s|tsx)$/;
const TEST = /^(?:apps|packages)\/[^/]+\/test\/[^/]+\.test\.ts$/;
const SCRIPT_TEST = /^scripts\/[^/]+\.test\.mjs$/;
const PROOF = /^(?:proofs\/|scripts\/run-proofs\.mjs$)/;
const LISTS_A_FOLDER = /\b(?:readdir|readdirSync|glob|globSync)\b/;
/**
 * Loads or starts files it names, or looks for what they import, so what those
 * files import counts too.
 */
const RUNS_WHAT_IT_NAMES =
  /\bimport\(\s*[^"'\s]|(?<!\.)\b(?:spawn|spawnSync|fork|exec\w*|Worker|existsSync)\(/;
const LISTS_THE_REPO = /\bls-files\b/;
const RUNS_EVERYTHING =
  /(?:^|\/)(?:package\.json|tsconfig[^/]*\.json)$|^pnpm-|^patches\//;

/**
 * @typedef {object} Repo
 * @property {string[]} files Every tracked file, relative to the root.
 * @property {(file: string) => string} read
 */

/** @param {string} file */
const packageOf = (file) =>
  /^(?:apps|packages)\/[^/]+(?=\/)/.exec(file)?.[0] ?? "";

/**
 * A file's package, or its top folder outside the packages ("brand").
 * @param {string} file
 */
const areaOf = (file) =>
  packageOf(file) || /^[^/]+(?=\/)/.exec(file)?.[0] || "";

/**
 * Every string and import in a code file, and each template's fixed parts
 * around its holes.
 * @param {string} file
 * @param {string} text
 */
export function strings(file, text) {
  const source = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    false,
    file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  /** @type {Set<string>} */
  const whole = new Set();
  /** @type {string[][]} */
  const holed = [];
  /** @param {ts.Node} node */
  const visit = (node) => {
    if (ts.isStringLiteralLike(node)) whole.add(node.text);
    else if (ts.isTemplateExpression(node)) {
      const parts = [
        node.head.text,
        ...node.templateSpans.map((span) => span.literal.text),
      ];
      for (const part of parts) whole.add(part);
      holed.push(parts);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { whole, holed };
}

/** @param {string} text */
const withoutDots = (text) => text.replace(/^(?:\.{0,2}\/)+/, "");

/**
 * Matches the paths a template could make, or null when its fixed parts don't
 * look like a path. `folder` is where a path starting with a dot counts from.
 * @param {string[]} parts
 * @param {string} folder
 */
function pathPattern([head = "", ...rest], folder) {
  const fixed = [
    folder ? path.posix.join(folder, head) : withoutDots(head),
    ...rest,
  ];
  if (
    fixed.some((part) => /[^\w./@-]/.test(part)) ||
    !/[./]/.test(fixed.join(""))
  )
    return null;
  const body = fixed.map((part) => part.replaceAll(".", "\\.")).join(".*");
  return new RegExp(`${folder ? "^" : "(?:^|/)"}${body}$`);
}

/**
 * What each file reaches directly: `links` are the files it imports or runs,
 * `reads` those it only reads as text, so their own imports don't count,
 * `areas` its own area and those it names, and `lists` what it lists files of.
 * @param {Repo} repo
 * @returns {(file: string) => { links: Set<string>, reads: Set<string>, areas: Set<string>, lists: "nothing" | "areas" | "repo" }}
 */
export function linksOf({ files, read }) {
  const known = new Set(files);
  /** @type {Map<string, string[]>} */
  const byName = new Map();
  for (const file of files) {
    const name = path.posix.basename(file);
    byName.set(name, [...(byName.get(name) ?? []), file]);
  }
  /** @type {Map<string, string>} */
  const workspace = new Map();
  /** @type {Map<string, Record<string, string>>} */
  const exported = new Map();
  for (const file of files) {
    if (!/^(?:apps|packages)\/[^/]+\/package\.json$/.test(file)) continue;
    const { name, exports } = JSON.parse(read(file));
    workspace.set(name, packageOf(file));
    exported.set(name, exports ?? {});
  }

  const areas = new Set(files.map(areaOf).filter(Boolean));

  /** @param {string} base */
  const asFile = (base) =>
    [
      base,
      ...[".ts", ".tsx", ".mjs", ".js", "/index.ts", "/index.tsx"].map(
        (end) => base + end,
      ),
    ].filter((candidate) => known.has(candidate));

  return (file) => {
    /** @type {Set<string>} */
    const links = new Set();
    /** @type {Set<string>} */
    const reads = new Set();
    if (!CODE.test(file))
      return { links, reads, areas: new Set(), lists: "nothing" };
    const text = read(file);
    const named = RUNS_WHAT_IT_NAMES.test(text) ? links : reads;
    const here = path.posix.dirname(file);
    const home = packageOf(file);
    const reached = new Set([areaOf(file)]);
    /** @type {Set<string>} */
    const packages = new Set();
    const { whole, holed } = strings(file, text);
    for (const value of whole) {
      if (!value || value.length > 200 || /\s/.test(value)) continue;
      const scoped = /^(@hum\/[^/]+)(\/.*)?$/.exec(value);
      const target = scoped && workspace.get(scoped[1]);
      if (scoped && target !== undefined) {
        packages.add(target);
        const entry = exported.get(scoped[1])?.[`.${scoped[2] ?? ""}`];
        for (const f of entry
          ? [path.posix.join(target, entry)]
          : files.filter((f) => f.startsWith(`${target}/`)))
          links.add(f);
        continue;
      }
      if (value.startsWith(".")) {
        const direct = asFile(path.posix.join(here, value));
        for (const f of direct) links.add(f);
        if (direct.length > 0) continue;
      }
      if (value.startsWith("@/"))
        for (const f of asFile(`${home}/src/ui/${value.slice(2)}`))
          links.add(f);
      const tail = withoutDots(value);
      const name = path.posix.basename(tail);
      for (const f of byName.get(name) ?? [])
        if (f === tail || f.endsWith(`/${tail}`)) named.add(f);
      const area =
        /(?:^|\/)((?:apps|packages)\/[^/]+)(?:\/|$)/.exec(value)?.[1] ??
        tail.split("/")[0];
      if (area && areas.has(area)) reached.add(area);
    }
    if (text.includes("@hum/web-jsx"))
      for (const f of files)
        if (f.startsWith("apps/web/src/jsx/")) links.add(f);
    if (!file.includes("/src/"))
      for (const parts of holed) {
        const head = parts[0] ?? "";
        const start = path.posix.join(here, head);
        const local =
          head.startsWith(".") && files.some((f) => f.startsWith(start));
        const pattern = pathPattern(parts, local ? here : "");
        if (!pattern) continue;
        const anywhere = withoutDots(head) !== "";
        for (const f of files)
          if (
            (local || anywhere || reached.has(areaOf(f))) &&
            !TEST.test(f) &&
            pattern.test(f)
          )
            named.add(f);
      }
    const lists = LISTS_THE_REPO.test(text)
      ? "repo"
      : LISTS_A_FOLDER.test(text)
        ? "areas"
        : "nothing";
    // What a file lists itself can come from a package it imports, such as
    // `migrationsDir`.
    const listed = lists === "areas" ? reached.union(packages) : reached;
    return { links, reads, areas: listed, lists };
  };
}

/**
 * The tests a set of changed files can affect.
 * @param {Repo} repo
 * @param {string[]} changed
 * @param {ReturnType<typeof linksOf>} [links] Read once, to ask about many changes.
 */
export function affectedTests(repo, changed, links) {
  const tests = repo.files.filter((f) => TEST.test(f) || SCRIPT_TEST.test(f));
  const proofs = changed.some((f) => PROOF.test(f));
  if (changed.some((f) => RUNS_EVERYTHING.test(f)))
    return { tests, proofs: true, unreached: [] };
  // A deleted file still has readers, so it stays in the list with no text.
  const files = [...new Set([...repo.files, ...changed])];
  const linked = links ?? linksOf({ files, read: repo.read });
  /** @type {Map<string, string[]>} */
  const reachedFrom = new Map();
  /** @type {Map<string, Set<string>>} */
  const areas = new Map();
  const isChanged = new Set(changed);
  /** @type {string[]} */
  const readers = [];
  /** @type {Set<string>} */
  const read = new Set();
  /** @type {string[]} */
  const listers = [];
  /** @type {string[]} */
  const repoListers = [];
  for (const file of repo.files) {
    const found = linked(file);
    areas.set(file, found.areas);
    if (found.lists === "areas") listers.push(file);
    if (found.lists === "repo") repoListers.push(file);
    for (const next of found.reads)
      if (isChanged.has(next)) {
        readers.push(file);
        read.add(next);
      }
    for (const next of found.links) {
      const from = reachedFrom.get(next);
      if (from) from.push(file);
      else reachedFrom.set(next, [file]);
    }
  }
  /** @param {Iterable<string>} start */
  const everythingReaching = (start) => {
    const all = new Set(start);
    for (const file of all)
      for (const from of reachedFrom.get(file) ?? []) all.add(from);
    return all;
  };

  const changedAreas = new Set(changed.map(areaOf));
  const listing = [...everythingReaching(listers)].filter((file) =>
    [...(areas.get(file) ?? [])].some((area) => changedAreas.has(area)),
  );
  const affected = everythingReaching([
    ...changed,
    ...readers,
    ...listing,
    ...repoListers,
  ]);
  return {
    proofs,
    tests: tests.filter((test) => affected.has(test)),
    unreached: changed.filter(
      (file) =>
        !PROOF.test(file) &&
        !read.has(file) &&
        ![...everythingReaching([file])].some((f) => tests.includes(f)),
    ),
  };
}

/** @param {string[]} args */
function git(...args) {
  return execFileSync("git", args, { cwd: ROOT, encoding: "utf8" })
    .split(/[\n\0]/)
    .filter(Boolean);
}

function main() {
  const args = process.argv.slice(2);
  const list = args.includes("--list");
  const since = args.find((a) => !a.startsWith("--")) ?? "origin/main";
  const [base] = git("merge-base", since, "HEAD");
  const untracked = git("ls-files", "-z", "--others", "--exclude-standard");
  const changed = [
    ...git("diff", "-z", "--name-only", "--no-renames", base),
    ...untracked,
  ];
  const files = [...git("ls-files", "-z"), ...untracked].filter((f) =>
    fs.existsSync(path.join(ROOT, f)),
  );
  const { tests, proofs, unreached } = affectedTests(
    { files, read: (f) => fs.readFileSync(path.join(ROOT, f), "utf8") },
    changed,
  );
  console.log(
    `${changed.length} changed files reach ${tests.length} test files${proofs ? " and the proofs" : ""}.`,
  );
  if (unreached.length > 0)
    console.log(`No test names or imports: ${unreached.join(", ")}`);
  if (list) {
    for (const test of tests) console.log(test);
    return 0;
  }

  /** @type {Map<string, string[]>} */
  const byPackage = new Map();
  for (const test of tests) {
    const home = packageOf(test);
    byPackage.set(home, [...(byPackage.get(home) ?? []), test]);
  }
  let failed = false;
  for (const [home, group] of byPackage) {
    console.log(`\n=== ${home || "scripts"}: ${group.length} test files ===`);
    const { status } = spawnSync(
      process.execPath,
      [
        "--test",
        "--test-concurrency=4",
        ...group.map((t) => (home ? path.posix.relative(home, t) : t)),
      ],
      { cwd: path.join(ROOT, home), stdio: "inherit" },
    );
    if (status !== 0) failed = true;
  }
  if (proofs) {
    const { status } = spawnSync(process.execPath, ["scripts/run-proofs.mjs"], {
      cwd: ROOT,
      stdio: "inherit",
    });
    if (status !== 0) failed = true;
  }
  return failed ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(main());
