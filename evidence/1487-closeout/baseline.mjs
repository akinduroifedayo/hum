// Stage 1, on unchanged main: the README's backup and restore, then each helper on its own.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { assertEmpty, check, cluster, REPO, ROOT, say, snapshot, startServer, step } from "./lib.mjs";
import { seed } from "./seed.mjs";
import { HELPERS } from "./helpers.mjs";

const git = (...a) => execFileSync("git", a, { cwd: REPO, encoding: "utf8" }).trim();
say(`Run folder ${ROOT}`);
say(`Hum at ${git("rev-parse", "HEAD")}; changes to migrations: ${git("status", "--short", "packages/db/migrations") || "none"}`);

step("Source cluster: migrate, then save invented data through the server");
const source = cluster("source", 55431);
source.start();
source.migrate();
const hum = await startServer(source, 4871);
await seed(source, hum);
await hum.stop();
fs.writeFileSync(`${ROOT}/pre-fix.json`, JSON.stringify(await snapshot(source)));

step("Back up with the README's command");
const archive = `${ROOT}/pre-fix.dump`;
check(source.run("pg_dump", ["-U", "postgres", "-Fc", "-d", "hum"], { stdout: archive }).status === 0, "pg_dump");

step("Restore into an empty database in another cluster with the README's command");
const target = cluster("target", 55432);
target.start();
assertEmpty(target);
const res = target.run("pg_restore", ["--exit-on-error", "-U", "postgres", "-d", "hum"], { stdin: archive });
check(res.status !== 0, "RED: the documented restore fails on unchanged main");

step("Each affected helper alone: the saved rows, into tables restored without triggers, with pg_restore's empty search_path");
target.start();
check(target.run("pg_restore", ["--exit-on-error", "--section=pre-data", "-U", "postgres", "-d", "hum"], { stdin: archive }).status === 0, "tables, functions and CHECKs restored");
const from = await source.connect();
const to = await target.connect();
await to.query("SELECT pg_catalog.set_config('search_path', '', false)");
for (const { helper, what, table, where = "true", keep, json, alone } of HELPERS) {
  const { rows } = await from.query(`SELECT to_jsonb(t) AS row FROM ${table} t WHERE ${where} LIMIT 1`);
  if (!rows[0]) throw new Error(`no saved row for ${helper}`);
  // Only the column under test, so no other CHECK on the row speaks first.
  const row = { ...rows[0].row };
  if (keep) for (const c of json) if (c !== keep) row[c] = null;
  // PostgreSQL prepares every CHECK on a table before it runs one, so on
  // work_order_closeout the cause's helper always fails first. A table with
  // only this column's CHECK shows this one.
  if (alone) {
    const check = await to.query("SELECT pg_catalog.pg_get_constraintdef(oid) AS def FROM pg_catalog.pg_constraint WHERE conname = $1", [`${table}_${keep}_check`]);
    const sql = `CREATE TABLE public.evidence_one_check (${keep} jsonb, ${check.rows[0].def})`;
    say(sql);
    await to.query(sql);
  }
  const into = alone ? "public.evidence_one_check" : `public.${table}`;
  const err = await to.query(`INSERT INTO ${into} SELECT * FROM pg_catalog.jsonb_populate_record(NULL::${into}, $1)`, [row]).then(() => null, (e) => e);
  say(`${helper} <- ${what}\n  ${err ? `ERROR ${err.code}: ${err.message}\n  CONTEXT: ${err.where?.split("\n").slice(0, 3).join(" | ")}` : "stored"}`);
  check(err?.code === "42883" && err.where?.includes(helper), `RED: ${helper} can't find the function it calls`);
}
await from.end();
await to.end();
target.stop();
source.stop();
