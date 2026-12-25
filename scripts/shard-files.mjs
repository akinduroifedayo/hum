// Prints the test files an app's `test` script runs. HUM_TEST_SHARD ("2/8")
// picks one share. Shares are split by the seconds in test-times.json, so CI
// doesn't wait for one job that drew all the slow files. An app with no times
// there (web, whose files all take about as long) is split by file count.
//
//   node scripts/with-test-postgres.mjs node scripts/shard-files.mjs --record apps/server
//
// runs that app's tests and writes their times. Old times only make the
// shares less even: every file still runs, in exactly one share.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { run } from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const timesFile = path.join(root, "scripts/test-times.json");

/** Starting Node and loading one file, which no test's own time includes. */
const START_SECONDS = 0.5;

/**
 * The files of share `index` (from 1) of `count`. `times` holds seconds by
 * file; a file without one counts as the median file.
 * @param {string[]} files
 * @param {Record<string, number>} times
 * @param {string | undefined} shard
 */
export function shardFiles(files, times, shard) {
  if (!shard) return files;
  const [, index, count] = (/^(\d+)\/(\d+)$/.exec(shard) ?? []).map(Number);
  if (!index || !count || index > count)
    throw new Error(`HUM_TEST_SHARD must look like 2/8, not ${shard}`);
  const known = files
    .flatMap((file) => times[file] ?? [])
    .sort((a, b) => a - b);
  const median = known[Math.floor(known.length / 2)] ?? 1;
  const cost = (/** @type {string} */ file) =>
    START_SECONDS + (times[file] ?? median);
  const shares = Array.from({ length: count }, () => ({
    longest: 0,
    rest: 0,
    files: /** @type {string[]} */ ([]),
  }));
  // The longest a share can take: Node runs four files at once, in name order,
  // so a share's longest file may start only when the others are done.
  const seconds = (/** @type {typeof shares[number]} */ share) =>
    share.longest + share.rest / 4;
  // Longest file first, each to the share with the least so far.
  for (const file of files.toSorted(
    (a, b) => cost(b) - cost(a) || a.localeCompare(b),
  )) {
    const share = shares.reduce((least, next) =>
      seconds(next) < seconds(least) ? next : least,
    );
    if (share.longest === 0) share.longest = cost(file);
    else share.rest += cost(file);
    share.files.push(file);
  }
  return shares[index - 1].files;
}

/** @param {string} app such as `apps/server` */
export const testFiles = (app) =>
  readdirSync(path.join(root, app, "test"))
    .filter((name) => name.endsWith(".test.ts"))
    .sort()
    .map((name) => `${app}/test/${name}`);

const readTimes = () => JSON.parse(readFileSync(timesFile, "utf8"));

/** @param {string} app */
async function record(app) {
  process.chdir(path.join(root, app));
  /** @type {Record<string, number>} */
  const seconds = {};
  const files = testFiles(app).map((file) => path.join(root, file));
  for await (const { type, data } of run({ files, concurrency: 4 })) {
    if (type === "test:fail")
      throw new Error(`${data.file}: ${data.name} failed, so no times saved`);
    if (type !== "test:pass" || data.nesting > 0 || !data.file) continue;
    const file = path.relative(root, data.file);
    seconds[file] = (seconds[file] ?? 0) + data.details.duration_ms / 1000;
  }
  const others = Object.entries(readTimes()).filter(
    ([file]) => !file.startsWith(`${app}/`),
  );
  const rounded = Object.entries(seconds).map(([file, s]) => [
    file,
    Math.round(s * 10) / 10,
  ]);
  const all = Object.fromEntries([...others, ...rounded].sort());
  writeFileSync(timesFile, `${JSON.stringify(all, null, 2)}\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === "--record") await record(process.argv[3]);
  else {
    const app = path.relative(root, process.cwd());
    const files = shardFiles(
      testFiles(app),
      readTimes(),
      process.env.HUM_TEST_SHARD,
    );
    console.log(files.map((file) => path.relative(app, file)).join("\n"));
  }
}
