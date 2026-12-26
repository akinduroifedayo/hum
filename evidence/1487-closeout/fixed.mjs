// Stage 2, with 0195: the same data through the README's normal steps.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { assertEmpty, check, cluster, compare, finish, REPO, ROOT, say, schema, snapshot, startServer, step } from "./lib.mjs";
import { readBack, refusals } from "./refusals.mjs";

say(`Run folder ${ROOT}`);
say(`Hum at ${execFileSync("git", ["rev-parse", "HEAD"], { cwd: REPO, encoding: "utf8" }).trim()}`);
step("The same source, upgraded in place, then backed up");
const source = cluster("source", 55431);
source.resume();
source.migrate();
const saved = await snapshot(source);
const archive = `${ROOT}/post-fix.dump`;
check(source.run("pg_dump", ["-U", "postgres", "-Fc", "-d", "hum"], { stdout: archive }).status === 0, "pg_dump");

step("Restore into an empty database in another cluster with the README's command");
const target = cluster("target", 55432);
target.start();
assertEmpty(target);
check(target.run("pg_restore", ["--exit-on-error", "-U", "postgres", "-d", "hum"], { stdin: archive }).status === 0, "GREEN: the documented restore finishes");
compare(saved, await snapshot(target), []);
check(schema(source) === schema(target), "the restored schema, grants and settings match the source");

step("README order: migrate, new sync identity");
await finish(saved, target, []);

step("Constraints after the restore");
await refusals(target);

step("Hum on the restored database, as hum_app, against Hum on the source");
const restored = await startServer(target, 4872);
const live = await startServer(source, 4871);
const [a, b] = [await readBack(restored, target), await readBack(live, source)];
for (const key of Object.keys(b)) {
  let same = true;
  try { assert.deepEqual(a[key], b[key]); } catch { same = false; }
  check(same && b[key] != null, `the API gives the same ${key}`);
}
await restored.stop();
await live.stop();
target.stop();
source.stop();
